"""/api/proxy: busca o vídeo (ou a lista) por quem não libera CORS ou exige Referer/User-Agent.

Mesmo contrato do app (src/utils/streamUrl.ts): ?url=...&referer=...&ua=...&raw=1.
Playlists HLS são reescritas para que segmentos e chaves também passem por aqui.
Por padrão só atende quem está logado com assinatura ativa (cookie da sessão).
"""
from __future__ import annotations

import asyncio
import ipaddress
import socket
from urllib.parse import quote, urljoin, urlsplit

import httpx
from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from sqlalchemy.orm import Session
from starlette.background import BackgroundTask

from .. import config as cfg
from ..db import obter_db
from ..deps import Erro, token_do_pedido
from ..servicos import liberado, sessao_do_token

rotas = APIRouter(tags=["proxy"])

AGENTE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
REPASSA = ("content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag",
           "cache-control", "content-disposition")
MAX_PLAYLIST = 8 * 1024 * 1024

_cliente: httpx.AsyncClient | None = None


def cliente() -> httpx.AsyncClient:
    global _cliente
    if _cliente is None:
        _cliente = httpx.AsyncClient(timeout=httpx.Timeout(20.0, read=60.0), follow_redirects=False,
                                     limits=httpx.Limits(max_connections=200, max_keepalive_connections=50))
    return _cliente


async def fechar_cliente() -> None:
    global _cliente
    if _cliente is not None:
        await _cliente.aclose()
        _cliente = None


async def _endereco_interno(host: str) -> bool:
    try:
        ip = ipaddress.ip_address(host.strip("[]"))
        ips = [ip]
    except ValueError:
        try:
            infos = await asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM)
        except OSError:
            return False  # o pedido falha sozinho depois
        ips = [ipaddress.ip_address(i[4][0]) for i in infos]
    return any(i.is_private or i.is_loopback or i.is_link_local or i.is_reserved or i.is_multicast
               or i.is_unspecified for i in ips)


async def _conferir_destino(url: str) -> None:
    partes = urlsplit(url)
    if partes.scheme not in ("http", "https") or not partes.hostname:
        raise Erro(400, "Endereço inválido", "url")
    if not cfg.config.proxy_rede_interna and await _endereco_interno(partes.hostname):
        raise Erro(403, "Endereço da rede interna não é permitido", "rede-interna")


def _tipo_perigoso(tipo: str) -> bool:
    t = tipo.split(";")[0].strip().lower()
    return "html" in t or "svg" in t or "javascript" in t or "ecmascript" in t


def _eh_playlist(url: str, tipo: str) -> bool:
    tipo = tipo.lower()
    return "mpegurl" in tipo or urlsplit(url).path.lower().endswith(".m3u8")


def _proxificar(alvo: str, base: str, referer: str, ua: str) -> str:
    u = f"/api/proxy?url={quote(alvo, safe='')}"
    if referer:
        u += f"&referer={quote(referer, safe='')}"
    if ua:
        u += f"&ua={quote(ua, safe='')}"
    return u


def reescrever_playlist(texto: str, base: str, referer: str, ua: str) -> str:
    saida = []
    for linha in texto.splitlines():
        crua = linha.strip()
        if not crua:
            saida.append(linha)
        elif crua.startswith("#"):
            if 'URI="' in crua:
                ini = crua.index('URI="') + 5
                fim = crua.index('"', ini)
                alvo = urljoin(base, crua[ini:fim])
                crua = crua[:ini] + _proxificar(alvo, base, referer, ua) + crua[fim:]
            saida.append(crua)
        else:
            saida.append(_proxificar(urljoin(base, crua), base, referer, ua))
    return "\n".join(saida) + "\n"


def _cors(r: Response) -> Response:
    r.headers["access-control-allow-origin"] = "*"
    r.headers["access-control-expose-headers"] = "Content-Length, Content-Range, Accept-Ranges"
    return r


@rotas.options("/api/proxy")
def proxy_options() -> Response:
    r = Response(status_code=204)
    r.headers["access-control-allow-methods"] = "GET, HEAD, OPTIONS"
    r.headers["access-control-allow-headers"] = "Range, Content-Type, Authorization"
    r.headers["access-control-max-age"] = "86400"
    return _cors(r)


@rotas.api_route("/api/proxy", methods=["GET", "HEAD"])
async def proxy(req: Request, db: Session = Depends(obter_db)) -> Response:
    url = req.query_params.get("url", "")
    if not url:
        return _cors(JSONResponse({"erro": "url", "mensagem": "Informe ?url="}, status_code=400))
    if not cfg.config.proxy_aberto:
        s = sessao_do_token(db, token_do_pedido(req))
        if s is None:
            raise Erro(401, "Entre na sua conta", "sessao")
        if not liberado(db, s.usuario):
            raise Erro(402, "Assinatura inativa", "assinatura")
    db.close()  # o vídeo pode durar horas: não segura a conexão com o banco

    referer = req.query_params.get("referer", "")
    ua = req.query_params.get("ua", "")
    cab = {"user-agent": ua or AGENTE, "accept": "*/*"}
    if referer:
        cab["referer"] = referer
        try:
            p = urlsplit(referer)
            cab["origin"] = f"{p.scheme}://{p.netloc}"
        except ValueError:
            pass
    if req.headers.get("range"):
        cab["range"] = req.headers["range"]

    c = cliente()
    atual = url
    resp: httpx.Response | None = None
    for _ in range(6):
        await _conferir_destino(atual)
        pedido = c.build_request(req.method, atual, headers=cab)
        try:
            resp = await c.send(pedido, stream=True)
        except httpx.HTTPError as e:
            return _cors(JSONResponse({"erro": "origem", "mensagem": f"Origem não respondeu: {type(e).__name__}"},
                                      status_code=502))
        if resp.is_redirect and resp.headers.get("location"):
            atual = urljoin(atual, resp.headers["location"])
            await resp.aclose()
            continue
        break
    assert resp is not None

    tipo = resp.headers.get("content-type", "")
    if req.method == "GET" and resp.status_code < 400 and _eh_playlist(atual, tipo) and req.query_params.get("raw") != "1":
        corpo = bytearray()
        async for parte in resp.aiter_bytes():
            corpo.extend(parte)
            if len(corpo) > MAX_PLAYLIST:
                break
        await resp.aclose()
        texto = corpo.decode("utf-8", errors="replace")
        if texto.lstrip().startswith("#EXTM3U"):
            texto = reescrever_playlist(texto, atual, referer, ua)
        r = Response(texto, status_code=resp.status_code, media_type="application/vnd.apple.mpegurl")
        r.headers["cache-control"] = "no-cache"
        r.headers["content-security-policy"] = "default-src 'none'; sandbox"
        return _cors(r)

    cabecalhos = {k: v for k, v in resp.headers.items() if k.lower() in REPASSA}
    # O proxy responde no endereço do site: uma página HTML/SVG de fora rodaria
    # aqui como se fosse do Ovion (XSS). Só passa como dado, nunca como página.
    if _tipo_perigoso(tipo):
        cabecalhos["content-type"] = "application/octet-stream"
    cabecalhos["content-security-policy"] = "default-src 'none'; sandbox"
    cabecalhos["x-content-type-options"] = "nosniff"
    if urlsplit(atual).path.lower().endswith(".ts") and "video" not in tipo:
        cabecalhos["content-type"] = "video/mp2t"
    r = StreamingResponse(resp.aiter_raw(), status_code=resp.status_code, headers=cabecalhos,
                          background=BackgroundTask(resp.aclose))
    return _cors(r)

"""/api/proxy: busca o vídeo (ou a lista) por quem não libera CORS ou exige Referer/User-Agent.

Mesmo contrato do app (src/utils/streamUrl.ts): ?url=...&referer=...&ua=...&raw=1.
Playlists HLS são reescritas para que segmentos e chaves também passem por aqui.
Por padrão só atende quem está logado com assinatura ativa (cookie da sessão).
"""
from __future__ import annotations

import asyncio
import ipaddress
import re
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
from ..servicos import liberado, pode_usar_proxy, sessao_do_token
from ..provedores.balancer import chave_host
from ..provedores.base import host_de
from ..provedores.saude import placar
from ..uso import somar_trafego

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


#: Primeira variante da lista mestra: a melhor até ~8 Mbps (1080p na maioria das fontes).
BANDA_INICIAL_MAX = 8_000_000


def _banda(linha: str) -> int:
    m = re.search(r"(?:^|[:,])BANDWIDTH=(\d+)", linha)
    return int(m.group(1)) if m else 0


def ordenar_variantes(texto: str) -> str:
    """Lista mestra: a melhor qualidade primeiro, para o player nativo abrir nela.

    O Safari (iPhone, iPad, Mac), o Android nativo e as TVs começam pela primeira
    variante da lista, e muitas origens publicam a pior em primeiro. Nada é
    recodificado: só a ordem das linhas muda. Fica em primeiro a melhor que cabe
    em BANDA_INICIAL_MAX (abre rápido); as outras seguem da maior para a menor.
    """
    linhas = texto.splitlines()
    variantes: list[tuple[str, str]] = []
    resto: list[str | None] = []
    i = 0
    while i < len(linhas):
        linha = linhas[i]
        if linha.strip().startswith("#EXT-X-STREAM-INF"):
            j = i + 1
            while j < len(linhas) and (not linhas[j].strip() or linhas[j].strip().startswith("#")):
                j += 1
            if j >= len(linhas):
                return texto  # lista malformada: não mexe
            if not variantes:
                resto.append(None)  # lugar onde as variantes entram
            variantes.append((linha, linhas[j]))
            i = j + 1
            continue
        resto.append(linha)
        i += 1
    if len(variantes) < 2:
        return texto
    ordenadas = sorted(variantes, key=lambda v: _banda(v[0]), reverse=True)
    cabem = [v for v in ordenadas if _banda(v[0]) <= BANDA_INICIAL_MAX]
    inicial = cabem[0] if cabem else ordenadas[-1]
    ordenadas.remove(inicial)
    bloco = [x for v in [inicial, *ordenadas] for x in v]
    saida: list[str] = []
    for linha in resto:
        if linha is None:
            saida.extend(bloco)
        else:
            saida.append(linha)
    return "\n".join(saida) + "\n"


def reescrever_playlist(texto: str, base: str, referer: str, ua: str) -> str:
    if "#EXT-X-STREAM-INF" in texto:
        texto = ordenar_variantes(texto)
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


async def _contando(resp: httpx.Response, dono: int | None):
    """Repassa o vídeo e soma os bytes para o cliente (em memória; uso.py grava a cada minuto)."""
    if dono is None:
        async for parte in resp.aiter_raw():
            yield parte
        return
    total = 0
    try:
        async for parte in resp.aiter_raw():
            total += len(parte)
            if total >= 4 * 1024 * 1024:  # vídeo longo: vai somando de 4 em 4 MB
                somar_trafego(dono, total)
                total = 0
            yield parte
    finally:
        somar_trafego(dono, total, 1)


def _anotar_saude(url: str, ok: bool, motivo: str, dono: int | None) -> None:
    """O proxy também vê quando um servidor de vídeo cai: conta para o placar (ver provedores/saude.py).

    Uma vez a cada 30 s por conta e servidor, para um vídeo com milhares de pedaços não pesar."""
    host = host_de(url)
    if host:
        placar.registrar(chave_host(host), ok, motivo=motivo, relator=f"proxy:{dono}")
        # Um link do servidor fica lembrado: a sonda testa o servidor sozinha (provedores/servidores.py).
        from ..provedores.balancer import balancer
        balancer.lembrar_amostra(url)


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
    s = sessao_do_token(db, token_do_pedido(req))
    if not cfg.config.proxy_aberto:
        if s is None:
            raise Erro(401, "Entre na sua conta", "sessao")
        if not liberado(db, s.usuario):
            raise Erro(402, "Assinatura inativa", "assinatura")
        if not pode_usar_proxy(db, s.usuario):
            raise Erro(402, "No plano grátis este vídeo não abre. Assine para assistir.", "gratis")
    # De quem é o tráfego (o "entrar como" do super admin não conta para o cliente).
    dono = s.usuario_id if s is not None and s.por_admin_id is None else None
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
            _anotar_saude(atual, False, f"{type(e).__name__}", dono)
            return _cors(JSONResponse({"erro": "origem", "mensagem": f"Origem não respondeu: {type(e).__name__}"},
                                      status_code=502))
        if resp.is_redirect and resp.headers.get("location"):
            atual = urljoin(atual, resp.headers["location"])
            await resp.aclose()
            continue
        break
    assert resp is not None
    if resp.status_code >= 500:
        _anotar_saude(atual, False, f"HTTP {resp.status_code}", dono)
    elif resp.status_code < 400 and req.headers.get("range", "bytes=0-").startswith("bytes=0-"):
        _anotar_saude(atual, True, "", dono)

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
        if dono is not None:
            somar_trafego(dono, len(corpo), 1)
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
    r = StreamingResponse(_contando(resp, dono), status_code=resp.status_code, headers=cabecalhos,
                          background=BackgroundTask(resp.aclose))
    return _cors(r)

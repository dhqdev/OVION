"""Sonda dos servidores de vídeo (os hosts dos links do catálogo).

O placar dos servidores (saude.py) vinha só do que os aparelhos contavam: alguém precisava esperar
um link falhar para o servidor ir para o fim da fila. Em dez/2026, numa amostra de 65 links do
acervo, dois servidores inteiros (encontreaquix.org e dbonline.tech-cdn.top) respondiam 503 em
todos: 28% dos links, muitas vezes os primeiros do título.

Agora o servidor do Ovion guarda um link de cada servidor (o último que alguém abriu, ver
Balancer.lembrar_amostra) e, a cada 5 min, pede os primeiros 2 KB de cada um:

- 2xx de vídeo: o servidor está de pé (e volta sozinho para a frente da fila).
- 5xx, sem conexão, tempo esgotado ou uma página HTML no lugar do vídeo: caiu.
- 4xx (link assinado vencido, arquivo apagado): não diz nada do servidor, não conta.

Cada endereço, e cada redirecionamento, passa pela mesma conferência do /api/proxy (nada da rede
interna): os links vêm dos aparelhos.
"""
from __future__ import annotations

import asyncio
import logging
import time
from urllib.parse import urljoin

import httpx

from .base import host_de

log = logging.getLogger("ovion.servidores")

AGENTE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
TEMPO_S = 8.0
AO_MESMO_TEMPO = 8
RELATOR = "sonda-servidores"


async def testar(cliente: httpx.AsyncClient, url: str) -> tuple[bool | None, str, float]:
    """(de pé?, motivo, ms). None = a resposta não diz nada sobre o servidor."""
    from ..rotas.proxy import _conferir_destino
    from ..deps import Erro

    t0 = time.monotonic()
    atual = url
    for _ in range(6):
        try:
            await _conferir_destino(atual)
        except Erro:
            return None, "endereço recusado", 0.0
        try:
            pedido = cliente.build_request("GET", atual, headers={"range": "bytes=0-2047", "user-agent": AGENTE,
                                                                   "accept": "*/*"})
            r = await cliente.send(pedido, stream=True)
        except (httpx.TimeoutException, httpx.NetworkError, httpx.RemoteProtocolError) as e:
            return False, type(e).__name__, (time.monotonic() - t0) * 1000
        except httpx.HTTPError as e:
            return None, type(e).__name__, 0.0
        try:
            if r.is_redirect and r.headers.get("location"):
                atual = urljoin(atual, r.headers["location"])
                continue
            ms = (time.monotonic() - t0) * 1000
            if r.status_code >= 500:
                return False, f"HTTP {r.status_code}", ms
            if r.status_code >= 400:
                return None, f"HTTP {r.status_code}", ms
            tipo = r.headers.get("content-type", "").lower()
            if "html" in tipo:
                return False, "página no lugar do vídeo", ms
            return True, "", ms
        finally:
            await r.aclose()
    return None, "redirecionamentos demais", 0.0


_cliente: httpx.AsyncClient | None = None


def _http() -> httpx.AsyncClient:
    global _cliente
    if _cliente is None:
        _cliente = httpx.AsyncClient(timeout=httpx.Timeout(TEMPO_S, connect=5.0), follow_redirects=False,
                                     limits=httpx.Limits(max_connections=AO_MESMO_TEMPO * 2))
    return _cliente


async def fechar() -> None:
    global _cliente
    if _cliente is not None:
        await _cliente.aclose()
        _cliente = None


async def sondar_servidores(balancer, cliente: httpx.AsyncClient | None = None) -> list[dict]:  # noqa: ANN001
    """Testa os servidores lembrados e anota no placar. Devolve o resultado de cada um."""
    from .balancer import chave_host

    alvos = balancer.amostras_para_sondar()
    if not alvos:
        return []
    c = cliente or _http()
    vez = asyncio.Semaphore(AO_MESMO_TEMPO)
    saida: list[dict] = []

    async def um(host: str, url: str) -> None:
        async with vez:
            ok, motivo, ms = await testar(c, url)
        if ok is not None and host_de(url) == host:
            balancer.placar.registrar(chave_host(host), ok, ms if ok else None, motivo, relator=RELATOR)
        saida.append({"host": host, "ok": ok, "motivo": motivo, "ms": round(ms)})

    await asyncio.gather(*(um(h, u) for h, u in alvos))
    caidos = [s["host"] for s in saida if s["ok"] is False]
    if caidos:
        log.info("sonda: %d de %d servidores de vídeo sem resposta: %s", len(caidos), len(saida), ", ".join(caidos[:10]))
    return saida

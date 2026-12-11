"""Aviso na hora para os aparelhos de uma conta (sincronia em tempo real).

Cada aparelho com o app aberto deixa um pedido aberto em /v1/dados/aovivo
(text/event-stream). Quando um aparelho manda dados (PUT /v1/dados), os outros
recebem a versão nova e baixam o que mudou. Tudo em memória, num processo só
(o servidor roda um uvicorn por imagem); se cair, os apps reconectam sozinhos
e, enquanto isso, conferem de tempos em tempos.
"""
from __future__ import annotations

import asyncio
import json
from typing import Any, AsyncIterator

# Pedidos abertos por conta: uma fila por aparelho.
_ouvintes: dict[int, set[asyncio.Queue[dict[str, Any]]]] = {}
# Teto por conta (aparelhos abertos ao mesmo tempo): acima disso o mais antigo sai.
MAX_POR_CONTA = 20
# Comentário a cada 25 s: proxies (Cloudflare, nginx) fecham pedido calado.
BATIDA_S = 25.0
# O pedido fecha sozinho de tempos em tempos (o app reconecta e confere a sessão de novo).
VIDA_S = 30 * 60.0


_laco: asyncio.AbstractEventLoop | None = None


def avisar(usuario_id: int, evento: dict[str, Any]) -> None:
    """Pode ser chamado de rota async (no laço) ou de rota comum (numa thread)."""
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        if _laco is not None and _laco.is_running():
            _laco.call_soon_threadsafe(_entregar, usuario_id, evento)
        return
    _entregar(usuario_id, evento)


def _entregar(usuario_id: int, evento: dict[str, Any]) -> None:
    for fila in list(_ouvintes.get(usuario_id, ())):
        try:
            fila.put_nowait(evento)
        except asyncio.QueueFull:
            pass


def abertos(usuario_id: int) -> int:
    return len(_ouvintes.get(usuario_id, ()))


async def ouvir(usuario_id: int, primeiro: dict[str, Any]) -> AsyncIterator[bytes]:
    global _laco
    _laco = asyncio.get_running_loop()
    fila: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=50)
    grupo = _ouvintes.setdefault(usuario_id, set())
    if len(grupo) >= MAX_POR_CONTA:
        # Sobrou pedido de aparelho que sumiu sem fechar: o mais antigo cede a vaga.
        velho = next(iter(grupo))
        grupo.discard(velho)
        try:
            velho.put_nowait({"t": "fim"})
        except asyncio.QueueFull:
            pass
    grupo.add(fila)
    laco = asyncio.get_running_loop()
    fim = laco.time() + VIDA_S
    try:
        # "retry": quanto o navegador espera para reconectar; o primeiro evento leva a versão atual.
        yield f"retry: 3000\ndata: {json.dumps(primeiro)}\n\n".encode()
        while True:
            resta = fim - laco.time()
            if resta <= 0:
                return
            try:
                ev = await asyncio.wait_for(fila.get(), timeout=min(BATIDA_S, resta))
            except asyncio.TimeoutError:
                yield b": ok\n\n"
                continue
            if ev.get("t") == "fim":
                return
            yield f"data: {json.dumps(ev)}\n\n".encode()
    finally:
        grupo.discard(fila)
        if not grupo:
            _ouvintes.pop(usuario_id, None)

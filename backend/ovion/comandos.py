"""Pedidos de um aparelho para outro da mesma conta ("abrir na TV").

A TV com o Ovion aberto deixa um pedido esperando em GET /v1/comandos (até
~25 s, e pede de novo). Funciona até na TV antiga, que não lê eventos em
pedaços. O celular manda o pedido para a TV escolhida; ela recebe na hora.

Tudo em memória, num processo só, como os avisos: se o servidor reiniciar,
a TV volta a esperar sozinha e o celular tenta de novo.
"""
from __future__ import annotations

import asyncio
import itertools
import time
from typing import Any

# Pedido que a TV não buscou em 60 s não vale mais (o celular já desistiu).
VALE_S = 60.0
# A TV conta como "com o Ovion aberto" até este tempo depois do último pedido dela.
LIGADA_S = 40.0

_fila: dict[int, list[dict[str, Any]]] = {}
_acordar: dict[int, asyncio.Event] = {}
_visto: dict[int, float] = {}
_numero = itertools.count(1)
_laco: asyncio.AbstractEventLoop | None = None


def ligada(sessao_id: int) -> bool:
    """A TV desta sessão está com o Ovion aberto, esperando pedidos."""
    return sessao_id in _acordar or time.monotonic() - _visto.get(sessao_id, -1e9) < LIGADA_S


def mandar(sessao_id: int, pedido: dict[str, Any]) -> int:
    n = next(_numero)
    _fila.setdefault(sessao_id, []).append({**pedido, "id": n, "_ate": time.monotonic() + VALE_S})
    ev = _acordar.get(sessao_id)
    if ev is not None:
        try:
            asyncio.get_running_loop()
            ev.set()
        except RuntimeError:
            if _laco is not None and _laco.is_running():
                _laco.call_soon_threadsafe(ev.set)
    return n


def _tirar(sessao_id: int) -> list[dict[str, Any]]:
    agora = time.monotonic()
    lista = [{k: v for k, v in p.items() if k != "_ate"} for p in _fila.pop(sessao_id, []) if p["_ate"] > agora]
    return lista


async def esperar(sessao_id: int, segundos: float) -> list[dict[str, Any]]:
    global _laco
    _laco = asyncio.get_running_loop()
    _visto[sessao_id] = time.monotonic()
    prontos = _tirar(sessao_id)
    if prontos:
        return prontos
    ev = asyncio.Event()
    _acordar[sessao_id] = ev  # o pedido mais novo da TV é o que vale
    try:
        await asyncio.wait_for(ev.wait(), timeout=segundos)
    except asyncio.TimeoutError:
        pass
    finally:
        if _acordar.get(sessao_id) is ev:
            del _acordar[sessao_id]
        _visto[sessao_id] = time.monotonic()
    return _tirar(sessao_id)


def esquecer(sessao_id: int) -> None:
    """A sessão saiu da conta."""
    _fila.pop(sessao_id, None)
    _visto.pop(sessao_id, None)
    ev = _acordar.pop(sessao_id, None)
    if ev is not None:
        ev.set()

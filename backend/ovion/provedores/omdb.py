"""OMDb: reserva de dados do título (nota, sinopse, pôster) para quando o TMDB falha.

Não tem vídeo. Só funciona com chave (OVION_OMDB_CHAVE, grátis em omdbapi.com/apikey.aspx,
1.000 pedidos por dia); sem chave, a rota responde 404 e o app segue sem a reserva.
"""
from __future__ import annotations

import time
from collections import OrderedDict

import httpx

from .. import config as cfg
from .saude import placar

BASE = "https://www.omdbapi.com/"
VALIDADE_S = 24 * 3600
MAX_GUARDADOS = 3000
CHAVE_SAUDE = "meta:omdb"

_guardados: OrderedDict[str, tuple[float, dict | None]] = OrderedDict()
_cliente: httpx.AsyncClient | None = None


def configurado() -> bool:
    return bool(cfg.config.omdb_chave)


def _cli() -> httpx.AsyncClient:
    global _cliente
    if _cliente is None:
        _cliente = httpx.AsyncClient(timeout=httpx.Timeout(6.0, connect=3.0))
    return _cliente


async def fechar() -> None:
    global _cliente
    if _cliente is not None:
        await _cliente.aclose()
        _cliente = None


def _numero(v: str) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _normalizar(d: dict) -> dict:
    """Do formato do OMDb para o que o app usa (campos vazios ou "N/A" saem)."""
    def v(campo: str) -> str:
        x = str(d.get(campo) or "").strip()
        return "" if x == "N/A" else x
    nota = _numero(v("imdbRating"))
    return {k: val for k, val in {
        "imdb": v("imdbID"), "titulo": v("Title"), "ano": v("Year")[:4], "tipo": "serie" if v("Type") == "series" else "filme",
        "sinopse": v("Plot"), "poster": v("Poster"), "nota": nota, "generos": v("Genre"), "duracao": v("Runtime"),
        "classificacao": v("Rated"), "direcao": v("Director"), "elenco": v("Actors"), "temporadas": v("totalSeasons"),
    }.items() if val not in ("", None)}


async def buscar(imdb: str | None = None, titulo: str | None = None, ano: str | None = None) -> dict | None:
    """Ficha do título, ou None quando o OMDb não tem. Levanta httpx.HTTPError se ele não respondeu."""
    if not configurado():
        return None
    params: dict[str, str] = {"apikey": cfg.config.omdb_chave, "plot": "short"}
    if imdb:
        params["i"] = imdb
    elif titulo:
        params["t"] = titulo
        if ano:
            params["y"] = ano
    else:
        return None
    chave = f"{imdb or ''}|{(titulo or '').lower()}|{ano or ''}"
    guardado = _guardados.get(chave)
    if guardado and guardado[0] > time.time():
        return guardado[1]
    t0 = time.monotonic()
    try:
        r = await _cli().get(BASE, params=params)
    except httpx.HTTPError as e:
        placar.registrar(CHAVE_SAUDE, False, motivo=type(e).__name__)
        raise
    if r.status_code >= 500 or r.status_code in (401, 403, 429):
        placar.registrar(CHAVE_SAUDE, False, motivo=f"HTTP {r.status_code}")
        raise httpx.HTTPStatusError(f"OMDb {r.status_code}", request=r.request, response=r)
    placar.registrar(CHAVE_SAUDE, True, (time.monotonic() - t0) * 1000)
    try:
        d = r.json()
    except ValueError:
        d = {}
    ficha = _normalizar(d) if isinstance(d, dict) and d.get("Response") == "True" else None
    _guardados[chave] = (time.time() + VALIDADE_S, ficha)
    _guardados.move_to_end(chave)
    while len(_guardados) > MAX_GUARDADOS:
        _guardados.popitem(last=False)
    return ficha

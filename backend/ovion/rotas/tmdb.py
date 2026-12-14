"""/api/tmdb/*: consulta o TMDB pelo servidor, para a chave nunca ir para o navegador.

O app pede `/api/tmdb/movie/123?language=pt-BR` e o servidor repassa ao TMDB com
a chave (OVION_TMDB_CHAVE). Só para quem está logado, só leitura (GET) e só os
caminhos que o app usa. Respostas iguais ficam um tempo em memória.
"""
from __future__ import annotations

import re
import time
from collections import OrderedDict

import httpx
from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy.orm import Session

from .. import config as cfg
from ..db import obter_db
from ..deps import Erro, token_do_pedido
from ..servicos import sessao_do_token

rotas = APIRouter(tags=["tmdb"])

BASE = "https://api.themoviedb.org/3/"

# Só leitura de catálogo: busca, detalhes, temporadas, pessoas, listas populares.
_PERMITIDO = re.compile(
    r"^(?:"
    r"search/(?:movie|tv|multi|person|collection)"
    r"|find/tt\d{1,12}"
    r"|(?:movie|tv)/(?:popular|top_rated|now_playing|upcoming|on_the_air|airing_today)"
    r"|(?:movie|tv)/\d{1,10}(?:/(?:season/\d{1,4}(?:/episode/\d{1,5})?|credits|aggregate_credits|videos|images"
    r"|external_ids|recommendations|similar|watch/providers|release_dates|content_ratings|keywords|translations))?"
    r"|person/\d{1,10}(?:/(?:combined_credits|movie_credits|tv_credits|external_ids|images))?"
    r"|trending/(?:all|movie|tv|person)/(?:day|week)"
    r"|discover/(?:movie|tv)"
    r"|genre/(?:movie|tv)/list"
    r"|collection/\d{1,10}"
    r")$"
)
_PARAMS = {"query", "language", "page", "include_adult", "year", "first_air_date_year", "primary_release_year",
           "append_to_response", "external_source", "region", "sort_by", "with_genres", "include_image_language"}

_TTL = 6 * 3600
_MAX_CACHE = 3000
_cache: OrderedDict[str, tuple[float, int, bytes]] = OrderedDict()
_cliente: httpx.AsyncClient | None = None


def _http() -> httpx.AsyncClient:
    global _cliente
    if _cliente is None:
        _cliente = httpx.AsyncClient(timeout=httpx.Timeout(10.0), follow_redirects=False)
    return _cliente


async def fechar_cliente() -> None:
    global _cliente
    if _cliente is not None:
        await _cliente.aclose()
        _cliente = None


# Chave que respondeu por último: as próximas buscas começam por ela.
_preferida = 0
# Recusa da chave (inválida, suspensa) ou limite: vale tentar a próxima.
_TROCAR = {401, 403, 429}


async def _pedir_com_reserva(caminho: str, params: dict[str, str], chaves: list[str]) -> httpx.Response | None:
    """Tenta a chave que funcionou por último; se ela cair, passa para a outra (e volta depois)."""
    global _preferida
    ultima: httpx.Response | None = None
    inicio = _preferida % len(chaves)
    for i in range(len(chaves)):
        n = (inicio + i) % len(chaves)
        try:
            r = await _http().get(BASE + caminho, params=params | {"api_key": chaves[n]})
        except httpx.HTTPError:
            continue
        ultima = r
        if r.status_code in _TROCAR or r.status_code >= 500:
            continue
        _preferida = n
        return r
    return ultima


_imdbs: OrderedDict[str, str] = OrderedDict()


async def imdb_de(tmdb: int, serie: bool) -> str | None:
    """O id do IMDb de um título do TMDB (alguns players só acham o título pelo IMDb)."""
    chave = f"{'tv' if serie else 'movie'}/{tmdb}"
    if chave in _imdbs:
        return _imdbs[chave] or None
    chaves = cfg.config.tmdb_chaves
    if not chaves:
        return None
    r = await _pedir_com_reserva(f"{chave}/external_ids", {}, chaves)
    if r is None or r.status_code not in (200, 404):
        return None
    achado = ""
    if r.status_code == 200:
        try:
            v = r.json().get("imdb_id") or ""
        except ValueError:
            v = ""
        achado = v if isinstance(v, str) and v.startswith("tt") and v[2:].isdigit() else ""
    _imdbs[chave] = achado
    while len(_imdbs) > 5000:
        _imdbs.popitem(last=False)
    return achado or None


@rotas.get("/api/tmdb/{caminho:path}")
async def tmdb(caminho: str, req: Request, db: Session = Depends(obter_db)) -> Response:
    if sessao_do_token(db, token_do_pedido(req)) is None:
        raise Erro(401, "Entre na sua conta", "sessao")
    db.close()
    caminho = caminho.strip("/")
    if not _PERMITIDO.match(caminho):
        raise Erro(404, "Rota não encontrada", "rota")
    chaves = cfg.config.tmdb_chaves
    if not chaves:
        raise Erro(503, "Catálogo indisponível", "tmdb")

    params = {k: v[:200] for k, v in req.query_params.items() if k in _PARAMS}
    id_cache = caminho + "?" + "&".join(f"{k}={params[k]}" for k in sorted(params))
    agora = time.time()
    guardado = _cache.get(id_cache)
    if guardado and agora - guardado[0] < _TTL:
        _cache.move_to_end(id_cache)
        status, corpo = guardado[1], guardado[2]
    else:
        r = await _pedir_com_reserva(caminho, params, chaves)
        if r is None:
            return JSONResponse({"erro": "origem", "mensagem": "Catálogo não respondeu"}, status_code=502)
        status, corpo = r.status_code, r.content
        if status == 200:
            _cache[id_cache] = (agora, status, corpo)
            while len(_cache) > _MAX_CACHE:
                _cache.popitem(last=False)
        elif status != 404:
            # Não repassa a mensagem do TMDB (ela pode citar a chave ou a conta).
            return JSONResponse({"erro": "origem", "mensagem": "Catálogo indisponível"}, status_code=502)
    return Response(corpo, status_code=status, media_type="application/json",
                    headers={"cache-control": "private, max-age=3600"})

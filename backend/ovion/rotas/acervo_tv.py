"""/api/acervo/tv/*: Filmes e séries prontos para a TV (ver ovion/catalogo.py).

    GET secao?nome=filmes                    as fileiras da seção (nome vazio = a entrada)
    GET lista?nome=filmes&genero=&letra=A    a grade, aos pedaços
    GET buscar?q=batman                      a busca no acervo todo
    GET titulo?tipo=f&titulo=...&letra=D     as fontes do filme ou os episódios da série

Só para quem está logado e só para o acervo padrão do servidor (OVION_LISTA_FILMES). `idade` é a
faixa do perfil Kids. As fontes vão como estão no arquivo do acervo: quem monta os endereços e
tira os servidores desligados continua sendo o app.
"""
from __future__ import annotations

import asyncio
import gzip
import json
import logging
import time
from collections import OrderedDict
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from sqlalchemy.orm import Session

from .. import catalogo
from ..db import obter_db
from ..deps import Erro, token_do_pedido
from ..servicos import sessao_do_token
from . import acervo

log = logging.getLogger("ovion.acervo")

rotas = APIRouter(prefix="/api/acervo/tv", tags=["acervo"])

VALIDADE = 30 * 60
# Arquivos por letra (filmes-A.txt...), para abrir um título. Até uns 40 MB de texto guardados.
MAX_ARQUIVOS = 40 * 1024 * 1024

_catalogo: catalogo.Catalogo | None = None
_montando: asyncio.Task | None = None
_falhou_em = 0.0
_arquivos: OrderedDict[str, tuple[float, str]] = OrderedDict()


async def _montar() -> None:
    global _catalogo, _falhou_em
    nomes = list(catalogo.ARQUIVOS)

    async def baixar(c: httpx.AsyncClient, nome: str) -> str:
        try:
            return await acervo._baixar(c, catalogo.ARQUIVOS[nome])
        except httpx.HTTPError as e:
            # Sem o índice de nomes não há catálogo; o resto só enriquece.
            if nome == "busca":
                raise
            log.warning("acervo da TV: sem %s (%s)", catalogo.ARQUIVOS[nome], e)
            return ""

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=10.0), follow_redirects=True) as c:
            textos = await asyncio.gather(*(baixar(c, n) for n in nomes))
        novo = await asyncio.to_thread(catalogo.montar, dict(zip(nomes, textos)))
        if novo.vazio:
            raise ValueError("acervo vazio")
        _catalogo = novo
        _falhou_em = 0.0
    except (httpx.HTTPError, ValueError) as e:
        _falhou_em = time.time()
        log.warning("acervo da TV: não deu para montar (%s)", e)


def aquecer() -> asyncio.Task | None:
    """Começa a montar o catálogo em segundo plano, se ele falta ou está velho."""
    global _montando
    if _montando and not _montando.done():
        return _montando
    if _catalogo and time.time() - _catalogo.em < VALIDADE:
        return None
    if time.time() - _falhou_em < 30 or not acervo._base().startswith(("https://", "http://")):
        return None
    _montando = asyncio.create_task(_montar())
    return _montando


async def _pronto() -> catalogo.Catalogo:
    tarefa = aquecer()
    # O catálogo velho serve enquanto o novo se monta: ninguém espera.
    if _catalogo is None and tarefa is not None:
        await asyncio.shield(tarefa)
    if _catalogo is None:
        raise Erro(503, "Acervo indisponível", "acervo")
    return _catalogo


async def _arquivo(nome: str) -> str:
    guardado = _arquivos.get(nome)
    if guardado and time.time() - guardado[0] < VALIDADE:
        _arquivos.move_to_end(nome)
        return guardado[1]
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0), follow_redirects=True) as c:
            texto = await acervo._baixar(c, quote(nome))
    except httpx.HTTPStatusError as e:
        if e.response.status_code != 404:
            raise Erro(503, "Acervo indisponível", "acervo") from e
        texto = ""
    except httpx.HTTPError as e:
        if guardado:
            return guardado[1]
        raise Erro(503, "Acervo indisponível", "acervo") from e
    _arquivos[nome] = (time.time(), texto)
    _arquivos.move_to_end(nome)
    while len(_arquivos) > 1 and sum(len(t) for _, t in _arquivos.values()) > MAX_ARQUIVOS:
        _arquivos.popitem(last=False)
    return texto


def _logado(req: Request, db: Session = Depends(obter_db)) -> None:
    if sessao_do_token(db, token_do_pedido(req)) is None:
        raise Erro(401, "Entre na sua conta", "sessao")
    db.close()


def _json(req: Request, dados: dict) -> Response:
    """JSON compacto e comprimido: as fileiras têm uns 70 KB, que viram 20 no Wi-Fi da TV."""
    corpo = json.dumps(dados, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    cabecalhos = {"cache-control": "private, max-age=600", "vary": "accept-encoding"}
    if len(corpo) > 2048 and "gzip" in req.headers.get("accept-encoding", "").lower():
        corpo = gzip.compress(corpo, compresslevel=5)
        cabecalhos["content-encoding"] = "gzip"
    return Response(corpo, media_type="application/json", headers=cabecalhos)


def _secao(nome: str) -> str:
    if nome not in catalogo.SECOES:
        raise Erro(400, "Seção desconhecida", "secao")
    return nome


async def permitido(tipo: str, titulo: str, idade: int) -> bool:
    """O título é liberado para o perfil Kids desta idade?"""
    cat = await _pronto()
    if tipo in ("a", "d"):
        par = cat.episodios.get(tipo, {}).get(titulo)
        return par is not None and catalogo.liberado(par[0], idade)
    t = cat.por_titulo.get((tipo, titulo))
    return t is not None and catalogo.liberado(t, idade)


@rotas.get("/secao", dependencies=[Depends(_logado)])
async def secao(req: Request, nome: str = Query("", max_length=20), idade: int | None = Query(None, ge=0, le=18)) -> Response:
    cat = await _pronto()
    return _json(req, await asyncio.to_thread(catalogo.secao, cat, _secao(nome), idade))


@rotas.get("/lista", dependencies=[Depends(_logado)])
async def lista(req: Request, nome: str = Query("", max_length=20), genero: str = Query("", max_length=40),
                colecao: str = Query("", max_length=40), letra: str = Query("", max_length=1),
                pular: int = Query(0, ge=0, le=100_000), quantos: int = Query(60, ge=1, le=120),
                idade: int | None = Query(None, ge=0, le=18)) -> Response:
    cat = await _pronto()
    itens = await asyncio.to_thread(catalogo.lista, cat, _secao(nome), genero, colecao, letra.upper(), idade)
    return _json(req, {"capa": cat.capa_base, "total": len(itens),
                       "itens": [t.curto() for t in itens[pular:pular + quantos]]})


@rotas.get("/buscar", dependencies=[Depends(_logado)])
async def buscar(req: Request, q: str = Query(..., min_length=1, max_length=80),
                 idade: int | None = Query(None, ge=0, le=18)) -> Response:
    cat = await _pronto()
    achados = await asyncio.to_thread(catalogo.buscar, cat, q, idade)
    return _json(req, {"capa": cat.capa_base, "itens": [t.curto() for t in achados]})


@rotas.get("/titulo", dependencies=[Depends(_logado)])
async def titulo(req: Request, tipo: str = Query(..., pattern="^[fsad]$"), titulo: str = Query(..., min_length=1, max_length=300),
                 letra: str = Query("", max_length=1), ano: str = Query("", max_length=10),
                 idade: int | None = Query(None, ge=0, le=18)) -> Response:
    if idade is not None and not await permitido(tipo, titulo, idade):
        raise Erro(404, "Título não encontrado no acervo", "titulo")
    achado: dict | None = None
    if tipo in ("a", "d"):
        cat = await _pronto()
        blocos = cat.episodios.get(tipo, {})
        par = blocos.get(titulo)
        if par is None:
            nome = catalogo.nome_de_busca(catalogo.sem_ano(titulo))
            par = next((p for p in blocos.values() if p[0].nome == nome), None)
        if par:
            achado = {"titulo": par[0].titulo, "ano": par[0].ano, "id": par[0].id, "linhas": par[1]}
    else:
        gaveta = letra.upper() if letra.isascii() and letra.isalpha() else "#"
        if tipo == "f":
            for arquivo in (f"filmes-{gaveta}.txt", f"reservado-{gaveta}.txt"):
                linha = catalogo.linha_do_filme(await _arquivo(arquivo), titulo)
                if linha:
                    achado = {"titulo": linha.split("\t", 1)[0], "ano": ano, "linhas": linha}
                    break
        else:
            serie = catalogo.achar_serie(await _arquivo(f"series-{gaveta}.txt"), titulo, ano)
            if serie:
                texto = await _arquivo(f"series-{gaveta}-{serie[2]}.txt")
                achado = {"titulo": serie[0], "ano": serie[1], "pedaco": serie[2], "episodios": serie[3],
                          "linhas": await asyncio.to_thread(catalogo.linhas_da_serie, texto, serie[0], serie[1])}
    if achado is None:
        raise Erro(404, "Título não encontrado no acervo", "titulo")
    return _json(req, achado)

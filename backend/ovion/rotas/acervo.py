"""/api/acervo/casar: casa títulos do TMDB com o acervo de filmes, no servidor.

O Início mostra os filmes e as séries em alta no TMDB que existem no acervo. Para saber
quais existem, o app lia o acervo inteiro (busca.txt e fichas.txt: 4,5 MB, 40 mil títulos)
e normalizava cada nome. No computador leva um instante; numa TV antiga (LG webOS 3,
Chromium 38) eram dezenas de segundos com a tela travada: nem o controle respondia.

Aqui o servidor faz esse trabalho uma vez (o acervo fica 30 min em memória) e a TV manda só
os títulos que quer mostrar. As regras são as mesmas do app (src/services/populares.ts,
criarCasador, e src/utils/casarTitulo.ts): mudou lá, muda aqui.

Só para o acervo padrão do servidor (OVION_LISTA_FILMES): quem trocou o endereço em
Ajustes continua casando no próprio aparelho.
"""
from __future__ import annotations

import asyncio
import logging
import math
import re
import time
import unicodedata
from dataclasses import dataclass, field

import httpx
from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from .. import config as cfg
from ..db import obter_db
from ..deps import Erro, token_do_pedido
from ..servicos import sessao_do_token

log = logging.getLogger("ovion.acervo")

rotas = APIRouter(tags=["acervo"])

VALIDADE = 30 * 60
MAX_TITULOS = 2000
_TIMEOUT = httpx.Timeout(30.0, connect=10.0)


# ───────── Regras de nome (iguais a src/utils/casarTitulo.ts) ─────────

_MARCAS = re.compile("[̀-ͯ]")
_ANO_ENTRE_PARENTESES = re.compile(r"\([0-9]{4}\)")
_NAO_ALFANUM = re.compile(r"[^a-z0-9]+")


def normalizar_nome(s: str) -> str:
    """Nome sem acento, caixa e pontuação, para casar "Duna: Parte Dois" com "Duna - Parte Dois"."""
    s = _MARCAS.sub("", unicodedata.normalize("NFD", s)).lower()
    s = _ANO_ENTRE_PARENTESES.sub("", s).replace("&", "e")
    return _NAO_ALFANUM.sub(" ", s).strip()


def _numero(s: str) -> float:
    """Number() do JavaScript para os anos: vazio é 0, texto que não é número é NaN."""
    s = s.strip()
    if not s:
        return 0.0
    try:
        return float(s)
    except ValueError:
        return math.nan


def anos_brigam(a: str | None, b: str | None) -> bool:
    x = _numero(str(a or "")[:4])
    y = _numero(str(b or "")[:4])
    if not x or not y or math.isnan(x) or math.isnan(y):
        return False
    return abs(x - y) > 1


def _prefixo_um_do_outro(a: str, b: str) -> bool:
    if not a or not b or a == b:
        return False
    return a.startswith(b + " ") or b.startswith(a + " ")


def id_confere(acervo_titulo: str, acervo_ano: str, titulo: str, original: str, ano: str) -> bool:
    if anos_brigam(acervo_ano, ano):
        return False
    local = normalizar_nome(acervo_titulo)
    if not local:
        return False
    nomes = [n for n in (normalizar_nome(titulo), normalizar_nome(original or "")) if n]
    if local in nomes:
        return True
    if any(_prefixo_um_do_outro(local, n) for n in nomes):
        return False
    return True


# ───────── O acervo em memória ─────────

# Um título do acervo: (título, letra, ano).
Achado = tuple[str, str, str]


@dataclass
class Indice:
    em: float = 0.0
    # "f|título" -> achado (o último do arquivo vale, como no Map do app).
    por_titulo: dict[str, Achado] = field(default_factory=dict)
    # "f|nome normalizado" -> achados, na ordem do arquivo.
    por_nome: dict[str, list[Achado]] = field(default_factory=dict)
    # id do TMDB (negativo para série) -> título do acervo (o primeiro do arquivo).
    por_id: dict[int, str] = field(default_factory=dict)
    vazio: bool = True


def montar_indice(busca: str, fichas: str) -> Indice:
    ind = Indice(em=time.time())
    filmes: list[Achado] = []
    series: list[Achado] = []
    for linha in busca.split("\n"):
        campos = linha.split("\t")
        if len(campos) < 3:
            continue
        ano = campos[3] if len(campos) > 3 else ""
        (series if campos[1] == "s" else filmes).append((campos[0], campos[2], ano))
    for marca, lista in (("f", filmes), ("s", series)):
        for a in lista:
            ind.por_titulo[f"{marca}|{a[0]}"] = a
            ind.por_nome.setdefault(f"{marca}|{normalizar_nome(a[0])}", []).append(a)
    for linha in fichas.split("\n"):
        if not linha or linha.startswith("#") or linha.startswith("capa:"):
            continue
        campos = linha.split("\t")
        if len(campos) < 5:
            continue
        try:
            n = int(campos[2])
        except ValueError:
            continue
        if n <= 0:
            continue
        chave = -n if campos[0] == "s" else n
        ind.por_id.setdefault(chave, campos[1])
    ind.vazio = not filmes and not series
    return ind


def casar(ind: Indice, id_tmdb: int, serie: bool, titulo: str, original: str, ano: str) -> Achado | None:
    m = "s" if serie else "f"
    do_id = ind.por_id.get(-id_tmdb if serie else id_tmdb)
    if do_id:
        a = ind.por_titulo.get(f"{m}|{do_id}")
        # O id das fichas só vale quando o nome também confere ("Cara" x "Cara de Barro").
        if a and id_confere(a[0], a[2], titulo, original, ano):
            return a
    for nome in (titulo, original):
        if not nome:
            continue
        candidatos = ind.por_nome.get(f"{m}|{normalizar_nome(nome)}")
        if not candidatos:
            continue
        # Mesmo nome, anos diferentes (refilmagens): só o do ano (±1) ou o único.
        for a in candidatos:
            if not a[2] or not ano:
                return a
            x, y = _numero(a[2]), _numero(ano)
            if not math.isnan(x) and not math.isnan(y) and abs(x - y) <= 1:
                return a
        if len(candidatos) == 1 and not ano:
            return candidatos[0]
    return None


_indice: Indice | None = None
_trava = asyncio.Lock()


def _base() -> str:
    b = cfg.config.lista_filmes.strip()
    return b if b.endswith("/") else b + "/"


async def _baixar(cliente: httpx.AsyncClient, nome: str) -> str:
    r = await cliente.get(_base() + nome, params={"v": str(int(time.time() // 300))})
    r.raise_for_status()
    return r.text


async def indice() -> Indice | None:
    """O acervo padrão em memória; baixa de novo a cada 30 min. None quando não deu para baixar."""
    global _indice
    if _indice and time.time() - _indice.em < VALIDADE:
        return _indice
    async with _trava:
        if _indice and time.time() - _indice.em < VALIDADE:
            return _indice
        if not _base().startswith(("https://", "http://")):
            return None
        try:
            async with httpx.AsyncClient(timeout=_TIMEOUT, follow_redirects=True) as c:
                busca, fichas = await asyncio.gather(_baixar(c, "busca.txt"), _baixar(c, "fichas.txt"))
        except httpx.HTTPError as e:
            log.warning("acervo: não deu para baixar o acervo (%s)", e)
            # Sem acervo novo, o velho (se houver) ainda serve.
            return _indice
        novo = await asyncio.to_thread(montar_indice, busca, fichas)
        if novo.vazio:
            return _indice
        _indice = novo
        return _indice


@rotas.post("/api/acervo/casar")
async def casar_titulos(req: Request, db: Session = Depends(obter_db)) -> JSONResponse:
    if sessao_do_token(db, token_do_pedido(req)) is None:
        raise Erro(401, "Entre na sua conta", "sessao")
    db.close()
    try:
        corpo = await req.json()
    except ValueError:
        raise Erro(400, "Pedido inválido", "pedido")
    titulos = corpo.get("titulos") if isinstance(corpo, dict) else None
    if not isinstance(titulos, list) or len(titulos) > MAX_TITULOS:
        raise Erro(400, "Pedido inválido", "pedido")
    # Quem pergunta é a TV, no Início: Filmes e séries já fica pronto para quando ela entrar lá.
    from . import acervo_tv
    acervo_tv.aquecer()
    # Perfil Kids: só o que é liberado para a idade dele.
    idade = corpo.get("idade")
    if not isinstance(idade, int) or isinstance(idade, bool):
        idade = None
    ind = await indice()
    if ind is None or ind.vazio:
        return JSONResponse({"erro": "acervo", "mensagem": "Acervo indisponível"}, status_code=503)
    r: dict[str, list[str] | int] = {}
    for t in titulos:
        if not isinstance(t, dict):
            continue
        try:
            id_tmdb = int(t.get("id") or 0)
        except (TypeError, ValueError):
            continue
        if id_tmdb <= 0:
            continue
        serie = bool(t.get("serie"))
        a = casar(ind, id_tmdb, serie, str(t.get("titulo") or "")[:300], str(t.get("original") or "")[:300],
                  str(t.get("ano") or "")[:10])
        if a and idade is not None and not await acervo_tv.permitido("s" if serie else "f", a[0], idade):
            a = None
        r[f"{'s' if serie else 'f'}{id_tmdb}"] = list(a) if a else 0
    return JSONResponse({"r": r, "base": _base()}, headers={"cache-control": "no-store"})

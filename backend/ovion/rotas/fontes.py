"""/api/fontes: o balancer de provedores de vídeo (ver ovion/provedores).

    GET  /api/fontes?tipo=filme&tmdb=550            fontes de reserva dos provedores, já em ordem
    GET  /api/fontes?tipo=serie&tmdb=1396&temporada=1&episodio=1
    GET  /api/fontes?tipo=canal&canal=Globo SP
    POST /api/fontes/ordenar   {"urls": [...]}       reordena links pela saúde de cada servidor
    POST /api/fontes/relato    {"url", "ok", ...}    o player conta se tocou ou falhou
    GET  /api/fontes/servidores                      servidores fora agora e instáveis (para os canais)
    POST /api/fontes/disponiveis {"tipo", "tmdbs"}   quais títulos tocam no player parceiro
    GET  /api/info/omdb?imdb=tt0137523               reserva de dados do título (precisa de chave)

E, para o super admin, /api/admin/provedores: estado, ligar/desligar, prioridade e domínios.
"""
from __future__ import annotations

import asyncio
import re
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import config as cfg
from ..db import obter_db
from ..deps import Erro, super_admin_atual, token_do_pedido
from ..modelos import Sessao, Usuario
from ..provedores import abertos, omdb
from ..provedores.balancer import balancer, chave_dominio, chave_host, chave_provedor
from ..provedores.base import Pedido
from ..servicos import liberado, sessao_do_token
from .tmdb import imdb_de

rotas = APIRouter(tags=["fontes"])
admin = APIRouter(prefix="/api/admin", tags=["admin"])

MAX_URLS = 300
_IMDB = re.compile(r"^tt\d{5,10}$")
_DOMINIO = re.compile(r"^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$")


def _assinante(req: Request, db: Session = Depends(obter_db)) -> Sessao:
    s = sessao_do_token(db, token_do_pedido(req))
    if s is None:
        raise Erro(401, "Entre na sua conta", "sessao")
    if not liberado(db, s.usuario):
        raise Erro(402, "Assinatura inativa", "assinatura")
    db.close()
    return s


def _relator(s: Sessao) -> str:
    # Quem relata é a conta (e não o aparelho): um cliente só não derruba um servidor para todos.
    return f"u{s.usuario_id}"


@rotas.get("/api/fontes")
async def fontes(tipo: str = Query(..., pattern="^(filme|serie|canal)$"), tmdb: int | None = Query(None, ge=1, le=10**9),
                 imdb: str | None = Query(None, max_length=12), temporada: int | None = Query(None, ge=0, le=500),
                 episodio: int | None = Query(None, ge=0, le=10000), canal: str | None = Query(None, max_length=120),
                 _: Sessao = Depends(_assinante)) -> dict:
    if imdb and not _IMDB.match(imdb):
        raise Erro(400, "IMDb inválido", "imdb")
    if tipo == "serie":
        # Os players de série sempre abrem num episódio: sem dizer qual, o primeiro.
        temporada = 1 if temporada is None else temporada
        episodio = 1 if episodio is None else episodio
    if tmdb and not imdb and tipo in ("filme", "serie"):
        # Alguns players só acham o título pelo IMDb: descobre pelo TMDB (guardado depois).
        try:
            imdb = await asyncio.wait_for(imdb_de(tmdb, tipo == "serie"), timeout=2.5)
        except (asyncio.TimeoutError, httpx.HTTPError):
            imdb = None
    pedido = Pedido(tipo, tmdb=tmdb, imdb=imdb or None, temporada=temporada, episodio=episodio,
                    canal=(canal or "").strip() or None)
    achadas, resumo = await balancer.fontes(pedido)
    return {"fontes": [f.json() for f in achadas], "provedores": resumo}


class Ordenar(BaseModel):
    urls: list[str] = Field(max_length=MAX_URLS)


@rotas.post("/api/fontes/ordenar")
def ordenar(d: Ordenar, _: Sessao = Depends(_assinante)) -> dict:
    urls = [u[:2048] for u in d.urls if isinstance(u, str)]
    ordenadas, fora = balancer.ordenar(urls)
    return {"urls": ordenadas, "fora": fora}


class Disponiveis(BaseModel):
    tipo: str = Field(pattern="^(filme|serie)$")
    tmdbs: list[int] = Field(max_length=500)


@rotas.post("/api/fontes/disponiveis")
async def disponiveis(d: Disponiveis, _: Sessao = Depends(_assinante)) -> dict:
    """Dos ids do TMDB pedidos, os que tocam no player parceiro (títulos fora do acervo)."""
    catalogo = await balancer.catalogo(d.tipo)
    return {"tem": [i for i in dict.fromkeys(d.tmdbs) if str(i) in catalogo]}


@rotas.get("/api/fontes/canais")
async def canais_automaticos(_: Sessao = Depends(_assinante)) -> dict:
    """O Ao vivo de quem não adicionou lista: canais abertos (link direto) e os dos parceiros
    (só página; o app esconde esses na TV)."""
    try:
        parceiros = await asyncio.wait_for(balancer.canais_parceiros(), timeout=8)
    except asyncio.TimeoutError:
        parceiros = []
    return {"canais": await abertos.canais(parceiros)}


@rotas.get("/api/fontes/radios")
async def radios_automaticas(_: Sessao = Depends(_assinante)) -> dict:
    """As Rádios de quem não adicionou lista: Radio Browser, Brasil e Portugal."""
    return {"radios": await abertos.radios()}


@rotas.get("/api/fontes/servidores")
def servidores(_: Sessao = Depends(_assinante)) -> dict:
    """Os servidores de vídeo com problema agora (o app reordena os canais com isso, sem esperar)."""
    return balancer.servidores_com_problema()


class Relato(BaseModel):
    url: str = Field(default="", max_length=2048)
    ok: bool
    motivo: str = Field(default="", max_length=200)
    ms: int | None = Field(default=None, ge=0, le=600_000)
    provedor: str | None = Field(default=None, max_length=40)


@rotas.post("/api/fontes/relato")
def relato(d: Relato, s: Sessao = Depends(_assinante)) -> dict:
    # O "entrar como" do super admin não conta: ele testando não derruba ninguém.
    if s.por_admin_id is not None:
        return {"ok": True, "contou": False}
    contou = balancer.relatar(d.url, d.ok, d.motivo, d.ms, relator=_relator(s), provedor=d.provedor)
    return {"ok": True, "contou": contou}


@rotas.get("/api/info/omdb")
async def info_omdb(imdb: str | None = Query(None, max_length=12), titulo: str | None = Query(None, max_length=200),
                    ano: str | None = Query(None, max_length=4), _: Sessao = Depends(_assinante)) -> dict:
    if not omdb.configurado():
        raise Erro(404, "OMDb não configurado", "omdb")
    if imdb and not _IMDB.match(imdb):
        raise Erro(400, "IMDb inválido", "imdb")
    if not imdb and not (titulo or "").strip():
        raise Erro(400, "Informe imdb ou titulo", "pedido")
    try:
        ficha = await omdb.buscar(imdb=imdb, titulo=(titulo or "").strip() or None, ano=ano)
    except httpx.HTTPError:
        raise Erro(503, "OMDb indisponível", "omdb")
    if ficha is None:
        raise Erro(404, "Título não encontrado no OMDb", "titulo")
    return {"ficha": ficha}


# ───────────── painel do super admin ─────────────

def _provedor_json(pid: str) -> dict:
    p = balancer.provedor(pid)
    assert p is not None
    estado = balancer.placar.estado(chave_provedor(p.id))
    decisao = balancer.decisao(p)
    return {
        "id": p.id, "nome": p.nome, "tipos": sorted(p.tipos), "modo": p.modo, "idioma": p.idioma,
        "observacao": p.observacao, "ligado": decisao["ativo"], "motivo": decisao["motivo"],
        "controle": balancer.modo(p), "papel": p.regra.papel, "regra": p.regra.texto(),
        "dominios": balancer.dominios(p), "dominiosPadrao": list(p.dominios),
        "dominiosAprendidos": list(balancer.config.get(p.id, {}).get("aprendidos", [])),
        "saude": estado.json() if estado else None,
        "saudeDominios": [{"dominio": d, **(e.json() if (e := balancer.placar.estado(chave_dominio(d))) else
                                           {"situacao": "sem dados"})} for d in balancer.dominios(p)],
    }


@admin.get("/provedores")
def ver_provedores(_: Usuario = Depends(super_admin_atual)) -> dict:
    servidores = [e.json() for k in balancer.placar.chaves("host:") if (e := balancer.placar.estado(k))]
    # Os que estão com problema primeiro; depois os mais usados.
    peso = {"fora": 0, "testando": 1, "instavel": 2, "ok": 3, "sem dados": 4}
    servidores.sort(key=lambda s: (peso.get(s["situacao"], 5), -s["tentativas"]))
    meta = balancer.placar.estado(omdb.CHAVE_SAUDE)
    return {
        "ligadosNoServidor": cfg.config.provedores,
        # Na ordem automática de agora (a mesma que o app recebe).
        "provedores": [_provedor_json(p.id) for p in sorted(balancer.provedores, key=balancer.ordem)],
        "servidores": [s | {"host": s["chave"].removeprefix("host:")} for s in servidores[:200]],
        "omdb": {"configurado": omdb.configurado(), "saude": meta.json() if meta else None},
        # Onde assistir (serviços oficiais do Brasil): vem junto da ficha do TMDB, com a mesma chave.
        "ondeAssistir": {"configurado": bool(cfg.config.tmdb_chaves)},
        "listas": [_lista_json("canais", "Canais abertos (iptv-org)", abertos.canais_abertos,
                               cfg.config.canais_abertos_ligados),
                   _lista_json("radios", "Rádios (Radio Browser)", abertos.radios_abertas, cfg.config.radios_abertas)],
    }


def _lista_json(lid: str, nome: str, lista: abertos._Lista, ligada: bool) -> dict:
    e = balancer.placar.estado(lista.chave)
    return {"id": lid, "nome": nome, "ligada": ligada, "itens": len(lista.dados),
            "atualizadoEm": int(lista.atualizado_em * 1000) or None, "saude": e.json() if e else None}


class EditarProvedor(BaseModel):
    #: "auto" segue a regra; "ligado"/"desligado" fixam (só para emergência).
    controle: Literal["auto", "ligado", "desligado"] | None = None
    dominios: list[str] | None = Field(default=None, max_length=10)


@admin.patch("/provedores/{pid}")
def editar_provedor(pid: str, d: EditarProvedor, _: Usuario = Depends(super_admin_atual),
                    db: Session = Depends(obter_db)) -> dict:
    p = balancer.provedor(pid)
    if p is None:
        raise Erro(404, "Provedor não encontrado", "provedor")
    atual = dict(balancer.config.get(pid, {}))
    if d.controle == "auto":
        atual.pop("modo", None)
    elif d.controle is not None:
        atual["modo"] = d.controle
    if d.dominios is not None:
        doms: list[str] = []
        for bruto in d.dominios:
            dom = bruto.strip().lower().removeprefix("https://").removeprefix("http://").split("/")[0]
            if not dom:
                continue
            if not _DOMINIO.match(dom):
                raise Erro(400, f"Domínio inválido: {bruto[:60]}", "dominio")
            if dom not in doms:
                doms.append(dom)
        if doms and doms != list(p.dominios):
            atual["dominios"] = doms
        else:
            atual.pop("dominios", None)  # vazio ou igual ao padrão: volta ao padrão
        if not doms:
            atual.pop("aprendidos", None)  # e esquece os que o balancer achou sozinho
    balancer.config[pid] = atual
    balancer.gravar(db, so_config=True)
    balancer.limpar_cache()
    return {"provedor": _provedor_json(pid)}


@admin.post("/provedores/{pid}/testar")
async def testar_provedor(pid: str, _: Usuario = Depends(super_admin_atual)) -> dict:
    if balancer.provedor(pid) is None:
        raise Erro(404, "Provedor não encontrado", "provedor")
    balancer.placar.religar(chave_provedor(pid))
    await balancer.sondar_um(pid)
    return {"provedor": _provedor_json(pid)}


class Religar(BaseModel):
    host: str = Field(min_length=1, max_length=253)


@admin.post("/provedores/servidores/religar")
def religar_servidor(d: Religar, _: Usuario = Depends(super_admin_atual)) -> dict:
    if not balancer.placar.religar(chave_host(d.host.strip().lower())):
        raise Erro(404, "Servidor sem registro", "servidor")
    return {"ok": True}

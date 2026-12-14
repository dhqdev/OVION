"""Plano grátis com anúncios: o que o player precisa (/v1/anuncios) e o painel (/api/admin/anuncios)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import anuncios
from ..db import obter_db
from ..deps import Erro, sessao_atual, super_admin_atual
from ..modelos import AnuncioDia, Sessao, Usuario
from ..seguranca import Limitador
from ..servicos import assinatura_vigente, no_plano_gratis

rotas = APIRouter(tags=["anuncios"])

# Eventos por sessão: um app em laço não infla a contagem.
limite_eventos = Limitador(maximo=120, janela_s=60 * 60)


@rotas.get("/v1/anuncios")
def para_o_app(s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> dict:
    gratis = s.por_admin_id is None and no_plano_gratis(db, s.usuario)
    return anuncios.config_do_app(anuncios.ler(db), gratis)


class Evento(BaseModel):
    evento: str = Field(max_length=20)


@rotas.post("/v1/anuncios/evento")
def evento(d: Evento, s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> dict:
    chave = f"anuncio:{s.id}"
    if limite_eventos.bloqueado(chave):
        return {"ok": False}
    limite_eventos.errou(chave)
    anuncios.contar(db, d.evento)
    return {"ok": True}


class AjustesAnuncio(BaseModel):
    gratisLigado: bool | None = None
    gratisTelas: int | None = Field(None, ge=1, le=10)
    gratisPerfis: int | None = Field(None, ge=1, le=10)
    gratisProxy: bool | None = None
    vast: str | None = Field(None, max_length=2000)
    video: str | None = Field(None, max_length=2000)
    link: str | None = Field(None, max_length=2000)
    primeiroMin: int | None = Field(None, ge=1, le=180)
    intervaloMin: int | None = Field(None, ge=5, le=180)


def _painel(db: Session) -> dict[str, Any]:
    aj = anuncios.ler(db)
    desde = (datetime.now(timezone.utc) - timedelta(days=30)).strftime("%Y-%m-%d")
    dias = db.scalars(select(AnuncioDia).where(AnuncioDia.dia >= desde).order_by(AnuncioDia.dia)).all()
    clientes = db.scalars(select(Usuario).where(Usuario.papel == "usuario", Usuario.ativo.is_(True))).all()
    gratis = sum(1 for u in clientes if assinatura_vigente(db, u) is None) if aj["gratis_ligado"] == "1" else 0
    return {
        "ajustes": {
            "gratisLigado": aj["gratis_ligado"] == "1", "gratisTelas": anuncios.telas_gratis(aj),
            "gratisPerfis": anuncios.perfis_gratis(aj), "gratisProxy": aj["gratis_proxy"] == "1",
            "vast": aj["anuncio_vast"], "video": aj["anuncio_video"], "link": aj["anuncio_link"],
            "primeiroMin": anuncios.config_do_app(aj, True)["primeiroMin"],
            "intervaloMin": anuncios.config_do_app(aj, True)["intervaloMin"],
        },
        "clientesNoGratis": gratis,
        "dias": [{"dia": d.dia, "pedidos": d.pedidos, "exibidos": d.exibidos, "completos": d.completos,
                  "cliques": d.cliques, "falhas": d.falhas} for d in dias],
    }


@rotas.get("/api/admin/anuncios")
def ver(_: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    return _painel(db)


@rotas.put("/api/admin/anuncios")
def salvar(d: AjustesAnuncio, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    novos: dict[str, str] = {}
    for campo, chave in (("vast", "anuncio_vast"), ("video", "anuncio_video"), ("link", "anuncio_link")):
        v = getattr(d, campo)
        if v is not None:
            v = v.strip()
            if not anuncios.url_valida(v):
                raise Erro(400, "Use um endereço que comece com https://", "url")
            novos[chave] = v
    for campo, chave in (("gratisLigado", "gratis_ligado"), ("gratisProxy", "gratis_proxy")):
        v = getattr(d, campo)
        if v is not None:
            novos[chave] = "1" if v else "0"
    for campo, chave in (("gratisTelas", "gratis_telas"), ("gratisPerfis", "gratis_perfis"),
                         ("primeiroMin", "anuncio_primeiro_min"), ("intervaloMin", "anuncio_intervalo_min")):
        v = getattr(d, campo)
        if v is not None:
            novos[chave] = str(v)
    anuncios.gravar(db, novos)
    return _painel(db)

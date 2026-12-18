"""Addons do super admin: o painel (/api/admin/addons) e o que os apps recebem (/v1/addons)."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import addons_globais
from ..db import obter_db
from ..deps import Erro, sessao_atual, super_admin_atual
from ..modelos import Sessao, Usuario

rotas = APIRouter(tags=["addons"])


@rotas.get("/v1/addons")
def para_o_app(_: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> dict:
    return {"addons": addons_globais.lista_do_app(db)}


@rotas.get("/api/admin/addons")
def ver(_: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    return {"addons": addons_globais.lista_do_painel(db)}


class NovoAddon(BaseModel):
    url: str = Field(min_length=8, max_length=4000)


@rotas.post("/api/admin/addons")
def adicionar(d: NovoAddon, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    try:
        addons_globais.adicionar(db, d.url)
    except addons_globais.AddonRecusado as e:
        raise Erro(400, str(e), "url") from e
    return {"addons": addons_globais.lista_do_painel(db)}


class MudarAddon(BaseModel):
    id: str = Field(min_length=1, max_length=300)
    ligado: bool | None = None
    posicao: int | None = Field(None, ge=0, le=100)


@rotas.put("/api/admin/addons")
def mudar(d: MudarAddon, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    if not addons_globais.mudar(db, d.id, d.ligado, d.posicao):
        raise Erro(404, "Addon não encontrado", "id")
    return {"addons": addons_globais.lista_do_painel(db)}


class TirarAddon(BaseModel):
    id: str = Field(min_length=1, max_length=300)


@rotas.post("/api/admin/addons/remover")
def remover(d: TirarAddon, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    if not addons_globais.remover(db, d.id):
        raise Erro(404, "Addon não encontrado", "id")
    return {"addons": addons_globais.lista_do_painel(db)}

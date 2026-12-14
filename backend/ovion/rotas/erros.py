"""Erros dos aparelhos: o app manda (/v1/erros) e o super admin vê (/api/admin/erros)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import erros
from ..db import agora_ms, obter_db
from ..deps import Erro, agente_do_pedido, ip_do_pedido, super_admin_atual, token_do_pedido
from ..modelos import ErroDoApp, Usuario
from ..seguranca import Limitador
from ..servicos import sessao_do_token

rotas = APIRouter(tags=["erros"])

# Um aparelho com problema em laço não enche o banco: 40 envios por IP a cada 10 min.
limite_erros = Limitador(maximo=40, janela_s=10 * 60)


class Relato(BaseModel):
    tipo: str = Field("js", max_length=20)
    mensagem: str = Field("", max_length=2000)
    detalhe: str = Field("", max_length=8000)
    plataforma: str = Field("", max_length=60)
    versao: str = Field("", max_length=60)
    tela: str = Field("", max_length=400)
    aparelho: str = Field("", max_length=80)


class Relatos(BaseModel):
    erros: list[Relato] = Field(default_factory=list, max_length=10)


@rotas.post("/v1/erros")
def receber(d: Relatos, req: Request, db: Session = Depends(obter_db)) -> dict:
    ip = ip_do_pedido(req)
    if limite_erros.bloqueado(ip):
        return {"ok": False, "guardados": 0}
    s = sessao_do_token(db, token_do_pedido(req))
    agente = agente_do_pedido(req)
    guardados = 0
    for r in d.erros:
        limite_erros.errou(ip)
        if limite_erros.bloqueado(ip):
            break
        erros.registrar(db, r.tipo, r.mensagem, r.detalhe, r.plataforma, r.versao, r.tela, agente,
                        s.usuario_id if s else None, r.aparelho)
        guardados += 1
    return {"ok": True, "guardados": guardados}


@rotas.get("/api/admin/erros")
def listar(dias: int = Query(7, ge=1, le=30), tipo: str = "", plataforma: str = "",
           _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict[str, Any]:
    erros.apagar_velhos(db)
    desde = agora_ms() - dias * erros.DIA_MS
    q = select(ErroDoApp).where(ErroDoApp.ultimo_em >= desde)
    if tipo:
        q = q.where(ErroDoApp.tipo == tipo)
    if plataforma:
        q = q.where(ErroDoApp.plataforma == plataforma)
    lista = db.scalars(q.order_by(ErroDoApp.ultimo_em.desc()).limit(300)).all()
    por_plataforma = db.execute(
        select(ErroDoApp.plataforma, func.sum(ErroDoApp.contagem)).where(ErroDoApp.ultimo_em >= desde)
        .group_by(ErroDoApp.plataforma)).all()
    emails = {u.id: u.email for u in db.scalars(select(Usuario).where(
        Usuario.id.in_({e.usuario_id for e in lista if e.usuario_id})))} if lista else {}
    return {
        "erros": [{**erros.erro_json(e), "email": emails.get(e.usuario_id or 0, "")} for e in lista],
        "porPlataforma": {p or "Outro": int(n or 0) for p, n in por_plataforma},
        "total": int(sum(int(n or 0) for _, n in por_plataforma)),
    }


@rotas.delete("/api/admin/erros")
def limpar_tudo(_: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    n = db.query(ErroDoApp).delete()
    db.commit()
    return {"ok": True, "apagados": n}


@rotas.delete("/api/admin/erros/{eid}")
def apagar(eid: int, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    e = db.get(ErroDoApp, eid)
    if e is None:
        raise Erro(404, "Erro não encontrado", "nao_encontrado")
    db.delete(e)
    db.commit()
    return {"ok": True}

"""Quem está chamando: token, sessão, papel."""
from __future__ import annotations

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .db import obter_db
from .modelos import Sessao, Usuario
from .servicos import sessao_do_token

COOKIE = "ovion_sessao"


class Erro(HTTPException):
    """Erro no formato que o app entende: {"erro": codigo, "mensagem": texto}."""

    def __init__(self, status: int, mensagem: str, codigo: str = "erro") -> None:
        super().__init__(status_code=status, detail={"erro": codigo, "mensagem": mensagem})


def token_do_pedido(req: Request) -> str | None:
    auth = req.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip() or None
    # Token nunca pela URL (?t=): ficaria em logs, histórico e no Referer.
    return req.cookies.get(COOKIE) or None


def ip_do_pedido(req: Request) -> str:
    # Não lê X-Forwarded-For aqui: qualquer um escreve esse cabeçalho e fugiria do
    # limite de tentativas. O uvicorn já troca o client pelo IP real, mas só quando o
    # pedido vem de um proxy confiável (FORWARDED_ALLOW_IPS, ver Dockerfile).
    return req.client.host if req.client else ""


def agente_do_pedido(req: Request) -> str:
    return req.headers.get("user-agent", "")


def sessao_atual(req: Request, db: Session = Depends(obter_db)) -> Sessao:
    s = sessao_do_token(db, token_do_pedido(req))
    if s is None:
        raise Erro(401, "Entre na sua conta", "sessao")
    return s


def usuario_atual(s: Sessao = Depends(sessao_atual)) -> Usuario:
    return s.usuario


def admin_atual(u: Usuario = Depends(usuario_atual)) -> Usuario:
    if not u.eh_admin:
        raise Erro(403, "Só administradores", "permissao")
    return u


def super_admin_atual(u: Usuario = Depends(usuario_atual)) -> Usuario:
    if u.papel != "superadmin":
        raise Erro(403, "Só o super admin", "permissao")
    return u

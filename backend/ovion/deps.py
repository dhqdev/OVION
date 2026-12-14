"""Quem está chamando: token, sessão, papel."""
from __future__ import annotations

import time

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from . import config as cfg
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


def dois_fatores_em_dia(s: Sessao) -> bool:
    """Esta sessão passou pelo código do app autenticador há menos de OVION_ADMIN_2FA_HORAS?"""
    if not s.dois_fatores_em:
        return False
    return time.time() * 1000 - s.dois_fatores_em < cfg.config.admin_2fa_horas * 3600_000


def exigir_dois_fatores(s: Sessao) -> None:
    """Painel do admin: com OVION_ADMIN_2FA (padrão), só com a verificação em duas etapas ativa
    na conta e o código digitado nesta sessão. O app mostra a tela certa pelo código do erro."""
    if not cfg.config.admin_2fa:
        return
    if not s.usuario.totp_ativo:
        raise Erro(403, "Ative a verificação em duas etapas para usar o painel", "2fa_configurar")
    if not dois_fatores_em_dia(s):
        raise Erro(403, "Digite o código do app autenticador", "2fa")


def admin_atual(s: Sessao = Depends(sessao_atual)) -> Usuario:
    u = s.usuario
    if not u.eh_admin:
        raise Erro(403, "Só administradores", "permissao")
    exigir_dois_fatores(s)
    return u


def super_admin_atual(s: Sessao = Depends(sessao_atual)) -> Usuario:
    u = s.usuario
    if u.papel != "superadmin":
        raise Erro(403, "Só o super admin", "permissao")
    exigir_dois_fatores(s)
    return u

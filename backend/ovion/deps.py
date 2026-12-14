"""Quem está chamando: token, sessão, papel."""
from __future__ import annotations

import time

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import config as cfg
from .db import agora_ms, obter_db
from .modelos import AparelhoConfiavel, Sessao, Usuario
from .seguranca import hash_token
from .servicos import sessao_do_token

# Cookie do aparelho lembrado no 2FA do painel (só o hash do valor fica no banco).
COOKIE_APARELHO = "ovion_2fa_aparelho"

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


def aparelho_lembrado(db: Session, s: Sessao, req: Request) -> AparelhoConfiavel | None:
    """O aparelho deste pedido já passou pelo 2FA desta conta e pediu para não perguntar de novo
    (cookie COOKIE_APARELHO), usado nos últimos OVION_ADMIN_2FA_LEMBRAR_DIAS?"""
    dias = cfg.config.admin_2fa_lembrar_dias
    token = req.cookies.get(COOKIE_APARELHO, "")
    if dias <= 0 or not token or len(token) > 200 or s.por_admin_id:
        return None
    a = db.scalars(select(AparelhoConfiavel).where(AparelhoConfiavel.token_hash == hash_token(token),
                                                   AparelhoConfiavel.usuario_id == s.usuario_id)).first()
    if a is None or agora_ms() - a.usado_em > dias * 86_400_000:
        return None
    return a


def dois_fatores_ok(db: Session, s: Sessao, req: Request) -> bool:
    """Código digitado nesta sessão há pouco, ou aparelho lembrado: aí a sessão passa a valer
    (e o aparelho renova o prazo)."""
    if dois_fatores_em_dia(s):
        return True
    a = aparelho_lembrado(db, s, req)
    if a is None:
        return False
    a.usado_em = s.dois_fatores_em = agora_ms()
    db.commit()
    return True


def exigir_dois_fatores(s: Sessao, req: Request, db: Session) -> None:
    """Painel do admin: com OVION_ADMIN_2FA (padrão), só com a verificação em duas etapas ativa
    na conta e o código digitado nesta sessão (ou num aparelho lembrado). O app mostra a tela
    certa pelo código do erro."""
    if not cfg.config.admin_2fa:
        return
    if not s.usuario.totp_ativo:
        raise Erro(403, "Ative a verificação em duas etapas para usar o painel", "2fa_configurar")
    if not dois_fatores_ok(db, s, req):
        raise Erro(403, "Digite o código do app autenticador", "2fa")


def admin_atual(req: Request, s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> Usuario:
    u = s.usuario
    if not u.eh_admin:
        raise Erro(403, "Só administradores", "permissao")
    exigir_dois_fatores(s, req, db)
    return u


def super_admin_atual(req: Request, s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> Usuario:
    u = s.usuario
    if u.papel != "superadmin":
        raise Erro(403, "Só o super admin", "permissao")
    exigir_dois_fatores(s, req, db)
    return u

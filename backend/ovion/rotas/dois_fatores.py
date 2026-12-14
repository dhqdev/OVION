"""Verificação em duas etapas do painel (app autenticador: Google Authenticator, Authy, 1Password...).

O painel pede o código quando uma rota de admin responde 403 com erro "2fa" (digitar o código)
ou "2fa_configurar" (ativar primeiro). Estas rotas ficam de fora dessa exigência, mas só
respondem a quem é super admin.

Desligar a verificação de uma conta só pelo servidor:
    python -m ovion.cli desligar-2fa EMAIL
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import config as cfg
from ..db import agora_ms, obter_db
from ..deps import Erro, dois_fatores_em_dia, sessao_atual
from ..modelos import Sessao
from ..seguranca import (codigos_de_recuperacao, conferir_totp, limite_2fa, novo_segredo_totp, recuperacoes_restantes,
                         uri_totp, usar_recuperacao)

rotas = APIRouter(prefix="/api/admin/2fa", tags=["admin"])


class Codigo(BaseModel):
    codigo: str = Field(min_length=6, max_length=20)


def _admin(s: Sessao = Depends(sessao_atual)) -> Sessao:
    if s.usuario.papel != "superadmin" or s.por_admin_id:
        raise Erro(403, "Só o super admin", "permissao")
    return s


def _estado(s: Sessao) -> dict:
    u = s.usuario
    return {
        "obrigatorio": cfg.config.admin_2fa,
        "ativo": bool(u.totp_ativo),
        "verificada": bool(u.totp_ativo) and dois_fatores_em_dia(s),
        "recuperacoesRestantes": recuperacoes_restantes(u.totp_recuperacao) if u.totp_ativo else 0,
        "validadeHoras": cfg.config.admin_2fa_horas,
    }


@rotas.get("")
def estado(s: Sessao = Depends(_admin)) -> dict:
    return _estado(s)


@rotas.post("/iniciar")
def iniciar(s: Sessao = Depends(_admin), db: Session = Depends(obter_db)) -> dict:
    """Gera o segredo (ainda não vale) e devolve o endereço otpauth:// para o QR."""
    u = s.usuario
    if u.totp_ativo:
        raise Erro(409, "A verificação em duas etapas já está ativa", "2fa_ativo")
    u.totp_segredo = novo_segredo_totp()
    db.commit()
    return {"segredo": u.totp_segredo, "uri": uri_totp(u.totp_segredo, u.email)}


def _conferir_limite(s: Sessao) -> str:
    chave = f"2fa:{s.usuario_id}"
    if limite_2fa.bloqueado(chave):
        raise Erro(429, "Muitos códigos errados. Espere 15 minutos.", "limite")
    return chave


@rotas.post("/ativar")
def ativar(d: Codigo, s: Sessao = Depends(_admin), db: Session = Depends(obter_db)) -> dict:
    """Confere o primeiro código do app: daí a verificação passa a valer e saem os códigos de recuperação."""
    u = s.usuario
    if u.totp_ativo:
        raise Erro(409, "A verificação em duas etapas já está ativa", "2fa_ativo")
    if not u.totp_segredo:
        raise Erro(400, "Comece pelo QR code", "2fa_sem_segredo")
    chave = _conferir_limite(s)
    passo = conferir_totp(u.totp_segredo, d.codigo, u.totp_ultimo or 0)
    if passo is None:
        limite_2fa.errou(chave)
        raise Erro(400, "Código errado. Confira o horário do celular e tente o código novo.", "2fa_codigo")
    limite_2fa.acertou(chave)
    codigos, hashes = codigos_de_recuperacao()
    u.totp_ativo, u.totp_ultimo, u.totp_recuperacao = True, passo, hashes
    s.dois_fatores_em = agora_ms()
    db.commit()
    return {**_estado(s), "codigosDeRecuperacao": codigos}


@rotas.post("/verificar")
def verificar(d: Codigo, s: Sessao = Depends(_admin), db: Session = Depends(obter_db)) -> dict:
    """Código do app (6 números) ou um código de recuperação (xxxxx-xxxxx, vale uma vez)."""
    u = s.usuario
    if not u.totp_ativo:
        raise Erro(400, "A verificação em duas etapas não está ativa", "2fa_inativo")
    chave = _conferir_limite(s)
    passo = conferir_totp(u.totp_segredo, d.codigo, u.totp_ultimo or 0)
    usou_recuperacao = False
    if passo is not None:
        u.totp_ultimo = passo
    else:
        restantes = usar_recuperacao(d.codigo, u.totp_recuperacao)
        if restantes is None:
            limite_2fa.errou(chave)
            raise Erro(400, "Código errado", "2fa_codigo")
        u.totp_recuperacao, usou_recuperacao = restantes, True
    limite_2fa.acertou(chave)
    s.dois_fatores_em = agora_ms()
    db.commit()
    return {**_estado(s), "usouRecuperacao": usou_recuperacao}


@rotas.post("/novos-codigos")
def novos_codigos(s: Sessao = Depends(_admin), db: Session = Depends(obter_db)) -> dict:
    """Troca os códigos de recuperação (os antigos deixam de valer). Só com o código digitado nesta sessão."""
    u = s.usuario
    if not u.totp_ativo or not dois_fatores_em_dia(s):
        raise Erro(403, "Digite o código do app autenticador", "2fa")
    codigos, hashes = codigos_de_recuperacao()
    u.totp_recuperacao = hashes
    db.commit()
    return {**_estado(s), "codigosDeRecuperacao": codigos}

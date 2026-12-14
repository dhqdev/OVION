"""Verificação em duas etapas do painel (app autenticador: Google Authenticator, Authy, 1Password...).

O painel pede o código quando uma rota de admin responde 403 com erro "2fa" (digitar o código)
ou "2fa_configurar" (ativar primeiro). Estas rotas ficam de fora dessa exigência, mas só
respondem a quem é super admin.

Aparelho lembrado: quem marca "não perguntar de novo neste aparelho" ao digitar o código ganha um
cookie (COOKIE_APARELHO, só o hash fica no banco). Nesse aparelho o painel não pede mais o código
enquanto ele for usado ao menos uma vez a cada OVION_ADMIN_2FA_LEMBRAR_DIAS (padrão 30; 0 desliga).
Trocar a senha, encerrar as sessões, bloquear a conta ou desligar o 2FA esquece os aparelhos.

Desligar a verificação de uma conta só pelo servidor:
    python -m ovion.cli desligar-2fa EMAIL
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import config as cfg
from ..db import agora_ms, obter_db
from ..deps import (COOKIE_APARELHO, Erro, agente_do_pedido, aparelho_lembrado, dois_fatores_em_dia, dois_fatores_ok,
                    ip_do_pedido, sessao_atual)
from ..erros import plataforma_do_agente
from ..modelos import AparelhoConfiavel, Sessao
from ..seguranca import (codigos_de_recuperacao, conferir_totp, hash_token, limite_2fa, novo_segredo_totp, novo_token,
                         recuperacoes_restantes, uri_totp, usar_recuperacao)
from ..servicos import esquecer_aparelhos

rotas = APIRouter(prefix="/api/admin/2fa", tags=["admin"])

# O cookie só vai para as rotas do painel. O navegador guarda por até 400 dias; quem manda é o
# prazo do banco (OVION_ADMIN_2FA_LEMBRAR_DIAS desde o último uso).
CAMINHO_DO_COOKIE = "/api/admin"
COOKIE_DIAS = 400
# Aparelhos lembrados por conta: passando disso, sai o usado há mais tempo.
MAX_APARELHOS = 10


class Codigo(BaseModel):
    codigo: str = Field(min_length=6, max_length=20)
    # "Não perguntar de novo neste aparelho".
    lembrar: bool = False


def _admin(s: Sessao = Depends(sessao_atual)) -> Sessao:
    if s.usuario.papel != "superadmin" or s.por_admin_id:
        raise Erro(403, "Só o super admin", "permissao")
    return s


_NAVEGADORES = (("edg/", "Edge"), ("edgios", "Edge"), ("opr/", "Opera"), ("samsungbrowser", "Samsung Internet"),
                ("firefox", "Firefox"), ("fxios", "Firefox"), ("crios", "Chrome"), ("chrome", "Chrome"),
                ("safari", "Safari"))


def nome_do_aparelho(agente: str) -> str:
    """"Chrome no Android", "Safari no iPhone/iPad"... (só para o admin reconhecer na lista)."""
    a = agente.lower()
    navegador = next((nome for marca, nome in _NAVEGADORES if marca in a), "")
    plataforma = plataforma_do_agente(agente)
    if not navegador:
        return plataforma
    return navegador if plataforma == "Outro" else f"{navegador} no {plataforma}"


def _aparelhos(db: Session, s: Sessao, este: AparelhoConfiavel | None) -> list[dict]:
    lista = db.scalars(select(AparelhoConfiavel).where(AparelhoConfiavel.usuario_id == s.usuario_id)
                       .order_by(AparelhoConfiavel.usado_em.desc())).all()
    return [{"id": a.id, "nome": a.nome, "ip": a.ip, "criadoEm": a.criado_em, "usadoEm": a.usado_em,
             "este": este is not None and a.id == este.id} for a in lista]


def _estado(s: Sessao, db: Session, req: Request, este: AparelhoConfiavel | None = None) -> dict:
    """este: o aparelho que acabou de ser lembrado (o cookie novo ainda não veio no pedido)."""
    u = s.usuario
    verificada = bool(u.totp_ativo) and dois_fatores_ok(db, s, req)
    if este is None and verificada:
        este = aparelho_lembrado(db, s, req)
    return {
        "obrigatorio": cfg.config.admin_2fa,
        "ativo": bool(u.totp_ativo),
        "verificada": verificada,
        "recuperacoesRestantes": recuperacoes_restantes(u.totp_recuperacao) if u.totp_ativo else 0,
        "validadeHoras": cfg.config.admin_2fa_horas,
        "lembrarDias": max(0, cfg.config.admin_2fa_lembrar_dias),
        "esteAparelhoLembrado": este is not None,
        # A lista só depois do código (ou num aparelho já lembrado).
        "aparelhos": _aparelhos(db, s, este) if verificada else [],
    }


def _cookie_seguro(req: Request) -> bool:
    return req.url.scheme == "https" or req.headers.get("x-forwarded-proto") == "https"


def _lembrar(db: Session, s: Sessao, req: Request) -> tuple[AparelhoConfiavel | None, str]:
    """Grava o aparelho como confiável. Devolve o aparelho e o token do cookie novo
    ("" quando o aparelho já era lembrado: só renova o prazo)."""
    if cfg.config.admin_2fa_lembrar_dias <= 0 or s.por_admin_id:
        return None, ""
    agora = agora_ms()
    ja = aparelho_lembrado(db, s, req)
    if ja is not None:
        ja.usado_em = agora
        db.commit()
        return ja, ""
    token = novo_token()
    nome = nome_do_aparelho(agente_do_pedido(req))
    if nome == "Outro":
        nome = s.aparelho or "Aparelho"
    novo = AparelhoConfiavel(usuario_id=s.usuario_id, token_hash=hash_token(token), nome=nome[:120],
                             ip=ip_do_pedido(req)[:64], criado_em=agora, usado_em=agora)
    db.add(novo)
    db.flush()
    sobra = db.scalars(select(AparelhoConfiavel.id).where(AparelhoConfiavel.usuario_id == s.usuario_id)
                       .order_by(AparelhoConfiavel.usado_em.desc(), AparelhoConfiavel.id.desc())
                       .offset(MAX_APARELHOS)).all()
    if sobra:
        db.execute(delete(AparelhoConfiavel).where(AparelhoConfiavel.id.in_(sobra)))
    db.commit()
    return novo, token


def _responder(req: Request, corpo: dict, token: str) -> JSONResponse:
    r = JSONResponse(corpo)
    if token:
        r.set_cookie(COOKIE_APARELHO, token, max_age=COOKIE_DIAS * 86400, httponly=True, samesite="lax",
                     secure=_cookie_seguro(req), path=CAMINHO_DO_COOKIE)
    return r


@rotas.get("")
def estado(req: Request, s: Sessao = Depends(_admin), db: Session = Depends(obter_db)) -> dict:
    return _estado(s, db, req)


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
def ativar(d: Codigo, req: Request, s: Sessao = Depends(_admin), db: Session = Depends(obter_db)) -> JSONResponse:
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
    este, token = _lembrar(db, s, req) if d.lembrar else (None, "")
    return _responder(req, {**_estado(s, db, req, este), "codigosDeRecuperacao": codigos}, token)


@rotas.post("/verificar")
def verificar(d: Codigo, req: Request, s: Sessao = Depends(_admin), db: Session = Depends(obter_db)) -> JSONResponse:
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
    este, token = _lembrar(db, s, req) if d.lembrar else (None, "")
    return _responder(req, {**_estado(s, db, req, este), "usouRecuperacao": usou_recuperacao}, token)


@rotas.post("/novos-codigos")
def novos_codigos(req: Request, s: Sessao = Depends(_admin), db: Session = Depends(obter_db)) -> dict:
    """Troca os códigos de recuperação (os antigos deixam de valer). Só com o código digitado nesta sessão."""
    u = s.usuario
    if not u.totp_ativo or not dois_fatores_em_dia(s):
        raise Erro(403, "Digite o código do app autenticador", "2fa")
    codigos, hashes = codigos_de_recuperacao()
    u.totp_recuperacao = hashes
    db.commit()
    return {**_estado(s, db, req), "codigosDeRecuperacao": codigos}


def _verificada(s: Sessao, db: Session, req: Request) -> None:
    if not s.usuario.totp_ativo or not dois_fatores_ok(db, s, req):
        raise Erro(403, "Digite o código do app autenticador", "2fa")


@rotas.delete("/aparelhos/{aid}")
def esquecer_aparelho(aid: int, req: Request, s: Sessao = Depends(_admin), db: Session = Depends(obter_db)) -> JSONResponse:
    """Esse aparelho volta a pedir o código na próxima sessão."""
    _verificada(s, db, req)
    este = aparelho_lembrado(db, s, req)
    a = db.get(AparelhoConfiavel, aid)
    if a is None or a.usuario_id != s.usuario_id:
        raise Erro(404, "Aparelho não encontrado", "aparelho")
    era_este = este is not None and este.id == a.id
    db.delete(a)
    db.commit()
    r = JSONResponse(_estado(s, db, req))
    if era_este:
        r.delete_cookie(COOKIE_APARELHO, path=CAMINHO_DO_COOKIE)
    return r


@rotas.delete("/aparelhos")
def esquecer_todos(req: Request, s: Sessao = Depends(_admin), db: Session = Depends(obter_db)) -> JSONResponse:
    """Todos os aparelhos (este também) voltam a pedir o código na próxima sessão."""
    _verificada(s, db, req)
    esquecer_aparelhos(db, s.usuario_id)
    db.commit()
    r = JSONResponse(_estado(s, db, req))
    r.delete_cookie(COOKIE_APARELHO, path=CAMINHO_DO_COOKIE)
    return r

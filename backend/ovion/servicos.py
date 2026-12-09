"""Regras de negócio: assinatura vigente, sessões, super admin."""
from __future__ import annotations

import logging

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import config as cfg
from .db import agora_ms
from .modelos import Acesso, Assinatura, Plano, Sessao, Usuario
from .seguranca import hash_senha, hash_token, novo_token

log = logging.getLogger("ovion")
DIA_MS = 86_400_000


def normalizar_email(email: str) -> str:
    return (email or "").strip().lower()


def email_valido(email: str) -> bool:
    if not email or len(email) > 254 or " " in email or email.count("@") != 1:
        return False
    local, dominio = email.split("@")
    return bool(local) and "." in dominio and not dominio.startswith(".") and not dominio.endswith(".")


def assinatura_vigente(db: Session, usuario: Usuario, agora: int | None = None) -> Assinatura | None:
    """A assinatura que libera o uso agora (a que vence por último, se houver várias)."""
    agora = agora or agora_ms()
    melhor: Assinatura | None = None
    for a in db.scalars(select(Assinatura).where(Assinatura.usuario_id == usuario.id)):
        if not a.vigente(agora):
            continue
        if melhor is None or (a.expira_em is None) or (melhor.expira_em is not None and a.expira_em > melhor.expira_em):
            melhor = a
            if a.expira_em is None:
                break
    return melhor


def ultima_assinatura(db: Session, usuario: Usuario) -> Assinatura | None:
    return db.scalars(
        select(Assinatura).where(Assinatura.usuario_id == usuario.id).order_by(Assinatura.criado_em.desc()).limit(1)
    ).first()


def plano_json(p: Plano | None) -> dict | None:
    if p is None:
        return None
    return {
        "id": p.id, "nome": p.nome, "descricao": p.descricao, "precoCentavos": p.preco_centavos,
        "duracaoDias": p.duracao_dias, "maxAparelhos": p.max_aparelhos, "ativo": p.ativo, "criadoEm": p.criado_em,
    }


def assinatura_json(a: Assinatura | None, agora: int | None = None) -> dict | None:
    if a is None:
        return None
    agora = agora or agora_ms()
    vigente = a.vigente(agora)
    if a.status != "ativa":
        situacao = a.status
    elif a.inicio_em > agora:
        situacao = "agendada"
    elif a.expira_em is not None and a.expira_em <= agora:
        situacao = "vencida"
    else:
        situacao = "ativa"
    dias = None
    if a.expira_em is not None:
        dias = max(0, -(-(a.expira_em - agora) // DIA_MS)) if a.expira_em > agora else 0
    return {
        "id": a.id, "usuarioId": a.usuario_id, "plano": plano_json(a.plano), "status": a.status, "situacao": situacao,
        "vigente": vigente, "inicioEm": a.inicio_em, "expiraEm": a.expira_em, "diasRestantes": dias,
        "valorCentavos": a.valor_centavos, "observacao": a.observacao, "criadoEm": a.criado_em,
        "atualizadoEm": a.atualizado_em,
    }


def liberado(db: Session, usuario: Usuario) -> bool:
    """Pode usar o app? Admins sempre; os demais com conta ativa e assinatura vigente."""
    if not usuario.ativo:
        return False
    return usuario.eh_admin or assinatura_vigente(db, usuario) is not None


def conta_json(db: Session, u: Usuario) -> dict:
    vig = assinatura_vigente(db, u)
    return {
        "id": u.id, "email": u.email, "nome": u.nome, "papel": u.papel, "ativo": u.ativo,
        "liberado": liberado(db, u),
        "assinatura": assinatura_json(vig or ultima_assinatura(db, u)),
    }


def max_aparelhos(db: Session, u: Usuario) -> int | None:
    if u.eh_admin:
        return None
    vig = assinatura_vigente(db, u)
    if vig and vig.plano and vig.plano.max_aparelhos > 0:
        return vig.plano.max_aparelhos
    return None


def criar_sessao(db: Session, u: Usuario, aparelho: str, ip: str, agente: str) -> str:
    """Abre uma sessão. Passando do limite de aparelhos do plano, a mais antiga sai."""
    token = novo_token()
    limite = max_aparelhos(db, u)
    if limite:
        abertas = list(db.scalars(select(Sessao).where(Sessao.usuario_id == u.id).order_by(Sessao.vista_em.asc())))
        excesso = len(abertas) - limite + 1
        for s in abertas[:max(0, excesso)]:
            db.delete(s)
    agora = agora_ms()
    db.add(Sessao(usuario_id=u.id, token_hash=hash_token(token), aparelho=(aparelho or "")[:80],
                  ip=ip[:64], agente=agente[:300], criada_em=agora, vista_em=agora))
    u.ultimo_acesso_em = agora
    db.commit()
    return token


def sessao_do_token(db: Session, token: str | None) -> Sessao | None:
    if not token:
        return None
    s = db.scalars(select(Sessao).where(Sessao.token_hash == hash_token(token))).first()
    if s is None:
        return None
    agora = agora_ms()
    if agora - s.vista_em > cfg.config.sessao_dias * DIA_MS or not s.usuario.ativo:
        db.delete(s)
        db.commit()
        return None
    # Grava o "visto" no máximo a cada minuto (o proxy chama muito).
    if agora - s.vista_em > 60_000:
        s.vista_em = agora
        s.usuario.ultimo_acesso_em = agora
        db.commit()
    return s


def registrar_acesso(db: Session, *, email: str, usuario: Usuario | None, sucesso: bool, metodo: str,
                     motivo: str = "", aparelho: str = "", ip: str = "", agente: str = "") -> None:
    db.add(Acesso(usuario_id=usuario.id if usuario else None, email=email[:254], sucesso=sucesso, metodo=metodo,
                  motivo=motivo[:120], aparelho=(aparelho or "")[:80], ip=ip[:64], agente=agente[:300]))
    db.commit()


def garantir_super_admin(db: Session) -> None:
    """Cria o super admin do .env (ou sobe o papel e troca a senha se ele já existir)."""
    c = cfg.config
    if not c.admin_email:
        total = db.scalar(select(func.count()).select_from(Usuario).where(Usuario.papel == "superadmin")) or 0
        if total == 0:
            log.warning("Nenhum super admin: defina OVION_ADMIN_EMAIL e OVION_ADMIN_SENHA ou rode "
                        "`python -m ovion.cli criar-admin`.")
        return
    u = db.scalars(select(Usuario).where(Usuario.email == c.admin_email)).first()
    if u is None:
        if not c.admin_senha:
            log.warning("OVION_ADMIN_EMAIL definido sem OVION_ADMIN_SENHA: super admin não criado.")
            return
        db.add(Usuario(email=c.admin_email, nome=c.admin_nome, senha_hash=hash_senha(c.admin_senha),
                       papel="superadmin", ativo=True))
        db.commit()
        log.info("Super admin criado: %s", c.admin_email)
        return
    mudou = False
    if u.papel != "superadmin":
        u.papel, mudou = "superadmin", True
    if not u.ativo:
        u.ativo, mudou = True, True
    if c.admin_senha and not _mesma_senha(c.admin_senha, u.senha_hash):
        u.senha_hash, mudou = hash_senha(c.admin_senha), True
    if mudou:
        db.commit()
        log.info("Super admin atualizado: %s", c.admin_email)


def _mesma_senha(senha: str, guardado: str) -> bool:
    from .seguranca import conferir_senha
    return bool(guardado) and conferir_senha(senha, guardado)


def garantir_planos_iniciais(db: Session) -> None:
    if db.scalar(select(func.count()).select_from(Plano)):
        return
    db.add_all([
        Plano(nome="Mensal", descricao="Acesso completo por 30 dias", preco_centavos=2990, duracao_dias=30, max_aparelhos=2),
        Plano(nome="Trimestral", descricao="Acesso completo por 90 dias", preco_centavos=7990, duracao_dias=90, max_aparelhos=3),
        Plano(nome="Anual", descricao="Acesso completo por 365 dias", preco_centavos=29990, duracao_dias=365, max_aparelhos=4),
    ])
    db.commit()

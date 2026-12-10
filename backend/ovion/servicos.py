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
# "Entrar como" o cliente vale por 4 horas.
SESSAO_DO_ADMIN_MS = 4 * 3_600_000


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
        "duracaoDias": p.duracao_dias, "maxAparelhos": p.max_aparelhos,
        "valorTelaExtraCentavos": p.valor_tela_extra_centavos, "ativo": p.ativo, "criadoEm": p.criado_em,
    }


def telas_da_assinatura(a: Assinatura) -> int | None:
    """Telas ao mesmo tempo: as do plano + as extras. None = sem limite."""
    if a.plano is None:
        return a.telas_extras or None
    if a.plano.max_aparelhos <= 0:
        return None
    return a.plano.max_aparelhos + (a.telas_extras or 0)


def valor_da_assinatura(p: Plano | None, telas_extras: int) -> int:
    if p is None:
        return 0
    return p.preco_centavos + max(0, telas_extras) * (p.valor_tela_extra_centavos or 0)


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
        "valorCentavos": a.valor_centavos, "telasExtras": a.telas_extras or 0, "telas": telas_da_assinatura(a),
        "observacao": a.observacao, "criadoEm": a.criado_em,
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
    return telas_da_assinatura(vig) if vig else None


def criar_sessao(db: Session, u: Usuario, aparelho: str, ip: str, agente: str, por_admin: Usuario | None = None) -> str:
    """Abre uma sessão. Passando do limite de telas da assinatura, a mais antiga sai.
    A do super admin ("entrar como") não conta nem derruba as do cliente."""
    token = novo_token()
    limite = None if por_admin else max_aparelhos(db, u)
    if limite:
        abertas = list(db.scalars(select(Sessao).where(Sessao.usuario_id == u.id, Sessao.por_admin_id.is_(None))
                                  .order_by(Sessao.vista_em.asc())))
        excesso = len(abertas) - limite + 1
        for s in abertas[:max(0, excesso)]:
            db.delete(s)
    agora = agora_ms()
    db.add(Sessao(usuario_id=u.id, token_hash=hash_token(token), aparelho=(aparelho or "")[:80],
                  ip=ip[:64], agente=agente[:300], criada_em=agora, vista_em=agora,
                  por_admin_id=por_admin.id if por_admin else None))
    if not por_admin:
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
    vencida = agora - s.vista_em > cfg.config.sessao_dias * DIA_MS
    if s.por_admin_id is not None:
        vencida = agora - s.criada_em > SESSAO_DO_ADMIN_MS
    if vencida or not s.usuario.ativo:
        db.delete(s)
        db.commit()
        return None
    # Grava o "visto" no máximo a cada minuto (o proxy chama muito).
    if agora - s.vista_em > 60_000:
        s.vista_em = agora
        if s.por_admin_id is None:
            s.usuario.ultimo_acesso_em = agora
        db.commit()
    return s


def registrar_acesso(db: Session, *, email: str, usuario: Usuario | None, sucesso: bool, metodo: str,
                     motivo: str = "", aparelho: str = "", ip: str = "", agente: str = "") -> None:
    db.add(Acesso(usuario_id=usuario.id if usuario else None, email=email[:254], sucesso=sucesso, metodo=metodo,
                  motivo=motivo[:120], aparelho=(aparelho or "")[:80], ip=ip[:64], agente=agente[:300]))
    db.commit()


def extinguir_papel_admin(db: Session) -> None:
    """Não existe mais "admin": só o super admin e o usuário. Quem era admin vira usuário
    (sem poder no painel; o super admin pode promover de novo se quiser)."""
    antigos = list(db.scalars(select(Usuario).where(Usuario.papel == "admin")))
    for u in antigos:
        u.papel = "usuario"
        log.warning("Papel admin extinto: %s agora é usuário", u.email)
    if antigos:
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


# Preço padrão: R$ 4,99 por mês com 3 telas; cada tela a mais, R$ 10 por mês.
PLANOS_PADRAO = (
    ("Mensal", "3 telas ao mesmo tempo por 30 dias · R$ 10 por tela extra", 499, 30, 3, 1000),
    ("Trimestral", "3 telas ao mesmo tempo por 90 dias · R$ 30 por tela extra", 1497, 90, 3, 3000),
    ("Anual", "3 telas ao mesmo tempo por 365 dias · R$ 120 por tela extra", 5988, 365, 3, 12000),
)
# Os planos que a versão 1.0.0 criava sozinha (nome, preço): trocados pelos novos ao atualizar.
_PLANOS_DA_1_0 = {("Mensal", 2990): 0, ("Trimestral", 7990): 1, ("Anual", 29990): 2}


def garantir_planos_iniciais(db: Session) -> None:
    if db.scalar(select(func.count()).select_from(Plano)):
        return
    db.add_all([Plano(nome=n, descricao=d, preco_centavos=p, duracao_dias=dias, max_aparelhos=t,
                      valor_tela_extra_centavos=extra) for n, d, p, dias, t, extra in PLANOS_PADRAO])
    db.commit()


def atualizar_planos_da_1_0(db: Session) -> None:
    """Banco que veio da 1.0.0: os planos padrão antigos passam aos preços novos (os editados ficam)."""
    mudou = False
    for p in db.scalars(select(Plano)):
        i = _PLANOS_DA_1_0.get((p.nome, p.preco_centavos))
        if i is None:
            continue
        _, d, preco, dias, telas, extra = PLANOS_PADRAO[i]
        p.descricao, p.preco_centavos, p.duracao_dias, p.max_aparelhos, p.valor_tela_extra_centavos = d, preco, dias, telas, extra
        mudou = True
    if mudou:
        db.commit()
        log.info("Planos padrão atualizados para os preços novos")

"""Regras de negócio: assinatura vigente, sessões, super admin."""
from __future__ import annotations

import logging

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from . import config as cfg
from .db import agora_ms
from .modelos import (Acesso, AparelhoConfiavel, Assinatura, CodigoEmail, DadosDaConta, Pagamento, PedidoTv, Plano,
                      Reproducao, Sessao, UsoDiario, Usuario, MensagemChat, AnexoChat, Conversa)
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
        "valorTelaExtraCentavos": p.valor_tela_extra_centavos, "maxPerfis": p.max_perfis,
        "valorPerfilExtraCentavos": p.valor_perfil_extra_centavos, "ativo": p.ativo, "criadoEm": p.criado_em,
    }


def telas_da_assinatura(a: Assinatura) -> int | None:
    """Telas ao mesmo tempo: as do plano + as extras. None = sem limite."""
    if a.plano is None:
        return a.telas_extras or None
    if a.plano.max_aparelhos <= 0:
        return None
    return a.plano.max_aparelhos + (a.telas_extras or 0)


def perfis_da_assinatura(a: Assinatura) -> int | None:
    """Perfis que a conta pode ter: os do plano + os extras. None = sem limite."""
    if a.plano is None:
        return (PERFIS_INCLUSOS + a.perfis_extras) if a.perfis_extras else None
    if a.plano.max_perfis <= 0:
        return None
    return a.plano.max_perfis + (a.perfis_extras or 0)


def valor_da_assinatura(p: Plano | None, telas_extras: int, perfis_extras: int = 0) -> int:
    if p is None:
        return 0
    return (p.preco_centavos + max(0, telas_extras) * (p.valor_tela_extra_centavos or 0)
            + max(0, perfis_extras) * (p.valor_perfil_extra_centavos or 0))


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
        "perfisExtras": a.perfis_extras or 0, "perfis": perfis_da_assinatura(a), "teste": bool(a.teste),
        "observacao": a.observacao, "criadoEm": a.criado_em,
        "atualizadoEm": a.atualizado_em,
    }


def no_plano_gratis(db: Session, usuario: Usuario) -> bool:
    """Usa o plano grátis com anúncios: conta ativa, sem assinatura vigente e o grátis ligado no painel."""
    from . import anuncios
    return (usuario.ativo and not usuario.eh_admin and assinatura_vigente(db, usuario) is None
            and anuncios.gratis_ligado(db))


def liberado(db: Session, usuario: Usuario) -> bool:
    """Pode usar o app? Admins sempre; os demais com conta ativa e assinatura vigente, ou no plano grátis."""
    if not usuario.ativo:
        return False
    return usuario.eh_admin or assinatura_vigente(db, usuario) is not None or no_plano_gratis(db, usuario)


def conta_json(db: Session, u: Usuario) -> dict:
    vig = assinatura_vigente(db, u)
    return {
        "id": u.id, "email": u.email, "nome": u.nome, "papel": u.papel, "ativo": u.ativo,
        "liberado": liberado(db, u),
        "assinatura": assinatura_json(vig or ultima_assinatura(db, u)),
        # Sem assinatura paga, no plano grátis (com anúncios).
        "gratis": vig is None and no_plano_gratis(db, u),
        # Quantos perfis o app deixa criar (None = sem limite).
        "maxPerfis": max_perfis(db, u),
    }


def max_aparelhos(db: Session, u: Usuario) -> int | None:
    if u.eh_admin:
        return None
    vig = assinatura_vigente(db, u)
    if vig:
        return telas_da_assinatura(vig)
    if no_plano_gratis(db, u):
        from . import anuncios
        return anuncios.telas_gratis(anuncios.ler(db))
    return None


PERFIS_INCLUSOS = 3


def max_perfis(db: Session, u: Usuario) -> int | None:
    if u.eh_admin:
        return None
    vig = assinatura_vigente(db, u)
    if vig:
        return perfis_da_assinatura(vig)
    if no_plano_gratis(db, u):
        from . import anuncios
        return anuncios.perfis_gratis(anuncios.ler(db))
    return PERFIS_INCLUSOS


def pode_usar_proxy(db: Session, usuario: Usuario) -> bool:
    """O proxy de vídeo gasta a banda do servidor: no plano grátis, só se o super admin liberar."""
    if not liberado(db, usuario):
        return False
    if no_plano_gratis(db, usuario):
        from . import anuncios
        return anuncios.ler(db)["gratis_proxy"] == "1"
    return True


def dar_teste_gratis(db: Session, u: Usuario) -> Assinatura | None:
    """Primeiro acesso de um cliente que nunca teve assinatura: N dias grátis (painel > Pagamentos,
    ou OVION_DIAS_DE_TESTE; padrão 1). Um teste por conta: depois dele, só com assinatura paga."""
    from .pix import dias_de_teste
    dias = dias_de_teste(db)
    if dias <= 0 or u.eh_admin or not u.ativo or u.teste_em is not None:
        return None
    if db.scalar(select(func.count()).select_from(Assinatura).where(Assinatura.usuario_id == u.id)):
        return None
    # O teste segue o plano mais barato (telas e perfis dele), sem cobrar.
    plano = db.scalars(select(Plano).where(Plano.ativo.is_(True), Plano.preco_centavos > 0)
                       .order_by(Plano.preco_centavos)).first()
    agora = agora_ms()
    a = Assinatura(usuario_id=u.id, plano_id=plano.id if plano else None, status="ativa", inicio_em=agora,
                   expira_em=agora + dias * DIA_MS, valor_centavos=0, teste=True,
                   observacao=f"Teste grátis de {dias} dia{'s' if dias > 1 else ''}")
    db.add(a)
    u.teste_em = agora
    db.commit()
    log.info("Teste grátis liberado: %s", u.email)
    return a


# Renovação: o comprovante só entra quando faltam 2 dias ou menos para a assinatura paga vencer
# (o mesmo número está em src/conta/conta.ts: Ajustes > Assinatura mostra a data em que o envio abre).
DIAS_PARA_RENOVAR = 2


def motivo_para_esperar_comprovante(db: Session, u: Usuario, agora: int | None = None,
                                    plano_id: int | None = None) -> str | None:
    """None se o cliente já pode mandar o comprovante; senão, o porquê. O teste grátis, quem venceu,
    quem não tem assinatura e quem está trocando de plano (plano_id diferente do atual) mandam quando quiserem."""
    agora = agora or agora_ms()
    vig = assinatura_vigente(db, u, agora)
    if vig is None or vig.teste:
        return None
    if vig.expira_em is None:
        return "Sua assinatura não vence: não precisa mandar comprovante."
    if plano_id is not None and vig.plano_id is not None and plano_id != vig.plano_id:
        return None
    if vig.expira_em - agora > DIAS_PARA_RENOVAR * DIA_MS:
        return (f"Ainda não é hora de renovar: o comprovante pode ser mandado quando faltarem "
                f"{DIAS_PARA_RENOVAR} dias ou menos para a assinatura vencer.")
    return None


def aprovar_pagamento(db: Session, pag: Pagamento) -> Assinatura:
    """Pix aprovado: soma os dias do plano à assinatura paga que está valendo, ou abre uma nova.
    Quem estava no teste grátis ou vencido conta a partir do pagamento (quando mandou o comprovante):
    os dias grátis que sobravam não entram na conta."""
    agora = agora_ms()
    u = pag.usuario
    vig = assinatura_vigente(db, u, agora)
    dias = pag.dias or 30
    if vig is not None and not vig.teste:
        if vig.expira_em is not None:
            vig.expira_em = max(vig.expira_em, agora) + dias * DIA_MS
        # Pagou outro plano (ex.: estava no Mensal e pagou o Anual): a assinatura passa a ser desse plano,
        # com os limites e o valor dele; as telas e perfis extras que já tinha continuam.
        if pag.plano_id and pag.plano_id != vig.plano_id:
            novo = db.get(Plano, pag.plano_id)
            if novo is not None:
                vig.plano_id = novo.id
                vig.valor_centavos = valor_da_assinatura(novo, vig.telas_extras or 0, vig.perfis_extras or 0)
        vig.atualizado_em = agora
        a = vig
    else:
        inicio = min(agora, pag.criado_em or agora)
        a = Assinatura(usuario_id=u.id, plano_id=pag.plano_id, status="ativa", inicio_em=inicio,
                       expira_em=inicio + dias * DIA_MS, valor_centavos=pag.valor_centavos,
                       observacao="Pago por Pix")
        db.add(a)
        if vig is not None:  # o teste acaba aqui: a paga passa a valer
            vig.expira_em = agora
        db.flush()
    pag.status, pag.decidido_em, pag.assinatura_id, pag.motivo = "aprovado", agora, a.id, ""
    db.commit()
    log.info("Pix aprovado: %s +%d dias", u.email, dias)
    return a


# ───────────── trava de telas ─────────────

# O app renova a cada 30 s enquanto toca; sem renovar por 75 s, a tela fica livre.
REPRODUCAO_VALE_MS = 75_000


class TelaRecusada(Exception):
    def __init__(self, codigo: str, mensagem: str) -> None:
        super().__init__(mensagem)
        self.codigo, self.mensagem = codigo, mensagem


def reservar_tela(db: Session, s: Sessao, perfil: str, perfil_nome: str, titulo: str) -> None:
    """Este aparelho quer tocar um vídeo. Recusa (TelaRecusada) se a assinatura acabou, se todas as telas
    da conta já estão tocando em outros aparelhos ou se o mesmo perfil já assiste em outro aparelho."""
    u = s.usuario
    if not liberado(db, u):
        raise TelaRecusada("assinatura", "Seu acesso terminou. Renove a assinatura para continuar assistindo.")
    agora = agora_ms()
    db.execute(delete(Reproducao).where(Reproducao.usuario_id == u.id, Reproducao.vista_em <= agora - REPRODUCAO_VALE_MS))
    minha = db.scalars(select(Reproducao).where(Reproducao.sessao_id == s.id)).first()
    # O super admin "entrando como" o cliente não ocupa nem é barrado.
    if s.por_admin_id is None and not u.eh_admin:
        outras = [r for r in db.scalars(select(Reproducao).where(Reproducao.usuario_id == u.id, Reproducao.sessao_id != s.id))
                  if r.sessao is not None and r.sessao.por_admin_id is None]
        perfil = perfil or "principal"
        mesmo = next((r for r in outras if r.perfil == perfil), None)
        if mesmo is not None:
            db.commit()
            raise TelaRecusada("perfil-em-uso", f"O perfil {perfil_nome or mesmo.perfil_nome or 'principal'} já está assistindo "
                                                f"em {mesmo.sessao.aparelho or 'outro aparelho'}. Cada perfil assiste em uma tela por vez.")
        limite = max_aparelhos(db, u)
        if limite is not None and len(outras) >= limite:
            onde = ", ".join(sorted({r.sessao.aparelho or "outro aparelho" for r in outras}))
            db.commit()
            raise TelaRecusada("telas", f"Suas {limite} tela{'s' if limite > 1 else ''} já estão em uso ({onde}). "
                                        "Pare em um deles ou peça uma tela extra.")
    # Tempo assistido: o que passou desde o aviso anterior deste aparelho (o "entrar como" do admin não conta).
    assistido_s = (agora - minha.vista_em) // 1000 if minha is not None and s.por_admin_id is None else 0
    if minha is None:
        minha = Reproducao(sessao_id=s.id, usuario_id=u.id, iniciada_em=agora)
        db.add(minha)
    elif minha.perfil != (perfil or "principal") or minha.titulo != titulo[:200]:
        minha.iniciada_em = agora
    minha.perfil, minha.perfil_nome, minha.titulo, minha.vista_em = (perfil or "principal")[:64], perfil_nome[:40], titulo[:200], agora
    db.commit()
    if assistido_s > 0:
        from .uso import somar_assistido
        somar_assistido(db, u.id, assistido_s)


def soltar_tela(db: Session, s: Sessao) -> None:
    db.execute(delete(Reproducao).where(Reproducao.sessao_id == s.id))
    db.commit()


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


# Tabelas com dono: ao apagar um usuário, tudo dele sai junto (sem depender do ON DELETE do banco).
_TABELAS_DO_USUARIO = (Reproducao, Sessao, UsoDiario, DadosDaConta, PedidoTv, Pagamento, Assinatura,
                       MensagemChat, AnexoChat, Conversa, AparelhoConfiavel)


def esquecer_aparelhos(db: Session, usuario_id: int) -> int:
    """Os aparelhos lembrados no 2FA do painel voltam a pedir o código. Não faz commit."""
    return db.execute(delete(AparelhoConfiavel).where(AparelhoConfiavel.usuario_id == usuario_id)).rowcount or 0


def apagar_usuario_e_rastros(db: Session, u: Usuario) -> None:
    """Apaga o usuário e qualquer rastro dele que o painel mostra (acessos, sessões, uso, pagamentos...)."""
    email = normalizar_email(u.email)
    for tabela in _TABELAS_DO_USUARIO:
        db.execute(delete(tabela).where(tabela.usuario_id == u.id))
    db.execute(delete(Acesso).where((Acesso.usuario_id == u.id) | (func.lower(Acesso.email) == email)))
    db.execute(delete(CodigoEmail).where(func.lower(CodigoEmail.email) == email))
    db.delete(u)
    db.commit()


def limpar_rastros_de_apagados(db: Session) -> None:
    """Usuários apagados antes desta versão deixaram acessos (e às vezes outras linhas) para trás: some com eles.
    Tentativas com e-mails que nunca tiveram conta ficam (servem para ver quem tenta entrar)."""
    ids = select(Usuario.id)
    total = 0
    for tabela in _TABELAS_DO_USUARIO:
        total += db.execute(delete(tabela).where(tabela.usuario_id.is_not(None), tabela.usuario_id.not_in(ids))).rowcount or 0
    total += db.execute(delete(Acesso).where(Acesso.usuario_id.is_not(None), Acesso.usuario_id.not_in(ids))).rowcount or 0
    # Acesso sem dono mas que só existe com conta (entrou, senha errada, conta suspensa): era de quem foi apagado.
    atuais = select(func.lower(Usuario.email))
    apagados = select(func.lower(Acesso.email)).where(
        Acesso.usuario_id.is_(None), func.lower(Acesso.email).not_in(atuais),
        Acesso.sucesso.is_(True) | Acesso.motivo.in_(("senha", "bloqueada"))).distinct()
    emails = [e for e in db.scalars(apagados) if e]
    if emails:
        total += db.execute(delete(Acesso).where(Acesso.usuario_id.is_(None),
                                                 func.lower(Acesso.email).in_(emails))).rowcount or 0
    if total:
        db.commit()
        log.info("Limpeza: %d registro(s) de usuários já apagados removidos", total)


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
    """Cria o super admin do .env (ou sobe o papel se ele já existir; a senha só com OVION_ADMIN_SENHA_REDEFINIR=1)."""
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
    # A senha do .env só volta com OVION_ADMIN_SENHA_REDEFINIR=1: a trocada no app fica.
    if c.admin_senha and c.admin_senha_redefinir and not _mesma_senha(c.admin_senha, u.senha_hash):
        u.senha_hash, mudou = hash_senha(c.admin_senha), True
    if mudou:
        db.commit()
        log.info("Super admin atualizado: %s", c.admin_email)


def _mesma_senha(senha: str, guardado: str) -> bool:
    from .seguranca import conferir_senha
    return bool(guardado) and conferir_senha(senha, guardado)


# Preço padrão: R$ 9,90 por mês com 3 telas e 3 perfis; cada tela ou perfil a mais, R$ 10 por mês.
PLANOS_PADRAO = (
    ("Mensal", "3 telas e 3 perfis por 30 dias · R$ 10 por tela ou perfil extra", 990, 30, 3, 1000, 3, 1000),
    ("Trimestral", "3 telas e 3 perfis por 90 dias · R$ 30 por tela ou perfil extra", 2970, 90, 3, 3000, 3, 3000),
    ("Anual", "3 telas e 3 perfis por 365 dias · R$ 120 por tela ou perfil extra", 11880, 365, 3, 12000, 3, 12000),
)
# Planos padrão de versões anteriores (nome, preço): passam aos preços de hoje ao subir.
# Um plano editado à mão (outro preço) fica como está.
_PLANOS_ANTIGOS = {
    ("Mensal", 2990): 0, ("Trimestral", 7990): 1, ("Anual", 29990): 2,  # 1.0
    ("Mensal", 499): 0, ("Trimestral", 1497): 1, ("Anual", 5988): 2,    # R$ 4,99 com 3 telas
}


def garantir_planos_iniciais(db: Session) -> None:
    if db.scalar(select(func.count()).select_from(Plano)):
        return
    db.add_all([Plano(nome=n, descricao=d, preco_centavos=p, duracao_dias=dias, max_aparelhos=t,
                      valor_tela_extra_centavos=extra, max_perfis=perfis, valor_perfil_extra_centavos=extra_perfil)
                for n, d, p, dias, t, extra, perfis, extra_perfil in PLANOS_PADRAO])
    db.commit()


def atualizar_planos_padrao(db: Session) -> None:
    """Os planos padrão de versões anteriores passam aos preços de hoje (os editados à mão ficam)."""
    mudou = False
    for p in db.scalars(select(Plano)):
        i = _PLANOS_ANTIGOS.get((p.nome, p.preco_centavos))
        if i is None:
            continue
        _, d, preco, dias, telas, extra, perfis, extra_perfil = PLANOS_PADRAO[i]
        p.descricao, p.preco_centavos, p.duracao_dias, p.max_aparelhos = d, preco, dias, telas
        p.valor_tela_extra_centavos, p.max_perfis, p.valor_perfil_extra_centavos = extra, perfis, extra_perfil
        mudou = True
    if mudou:
        db.commit()
        log.info("Planos padrão atualizados para os preços novos")

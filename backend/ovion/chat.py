"""Chat entre o cliente e o suporte (o super admin).

Uma conversa por cliente. Mensagens de texto, fotos, áudios, vídeos curtos, PDFs
e qualquer documento. Entrega na hora pelo mesmo canal da sincronia
(/v1/dados/aovivo, ver avisos.py): o cliente recebe {"t": "chat", ...} e os
super admins recebem {"t": "chat-adm", ...}. O comprovante de Pix mandado pela
tela de pagamento também aparece na conversa, com aprovar/recusar no painel.
"""
from __future__ import annotations

import logging
import re
from datetime import datetime
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from . import avisos
from .db import agora_ms
from .modelos import AnexoChat, Conversa, MensagemChat, Pagamento, Usuario

log = logging.getLogger("ovion.chat")

MAX_TEXTO = 4000
MAX_ANEXO = 15 * 1024 * 1024
# Por cliente: anexos por dia e mensagens por minuto (o painel não tem limite).
MAX_ANEXOS_DIA = 60
MAX_MENSAGENS_MINUTO = 30
DIA_MS = 86_400_000

# Mostrados dentro da página (imagem, áudio, vídeo, PDF). O resto só baixa:
# HTML ou SVG de um cliente nunca abrem na mesma origem do site.
_ASSINATURAS = {
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/png": (b"\x89PNG",),
    "image/gif": (b"GIF8",),
    "image/webp": (b"RIFF",),
    "application/pdf": (b"%PDF",),
}
TIPOS_NA_PAGINA = {
    "image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf",
    "audio/mp4", "audio/mpeg", "audio/aac", "audio/webm", "audio/ogg", "audio/wav", "audio/x-m4a",
    "video/mp4", "video/webm", "video/quicktime",
}


def tipo_seguro(tipo: str, dados: bytes) -> str:
    """O tipo que o servidor vai declarar ao devolver o arquivo."""
    t = (tipo or "").split(";")[0].strip().lower()
    if t == "image/jpg":
        t = "image/jpeg"
    if t in _ASSINATURAS:
        return t if dados.startswith(_ASSINATURAS[t]) else "application/octet-stream"
    if t in TIPOS_NA_PAGINA:
        return t
    # Documentos comuns guardam o tipo para o ícone, mas descem como download.
    return t if re.fullmatch(r"[a-z0-9.+-]+/[a-z0-9.+-]+", t or "") else "application/octet-stream"


def nome_seguro(nome: str) -> str:
    n = re.sub(r"[\x00-\x1f/\\\"]+", "", (nome or "").strip())[:160]
    return n or "arquivo"


# ───────────── JSON ─────────────

def anexo_json(a: AnexoChat | None) -> dict | None:
    if a is None:
        return None
    return {"id": a.id, "tipo": a.tipo, "nome": a.nome, "tamanho": a.tamanho, "duracaoMs": a.duracao_ms,
            "largura": a.largura, "altura": a.altura}


def _pagamento_curto(p: Pagamento | None) -> dict | None:
    if p is None:
        return None
    return {"id": p.id, "status": p.status, "planoNome": p.plano.nome if p.plano else "", "valorCentavos": p.valor_centavos,
            "dias": p.dias, "motivo": p.motivo, "comprovanteTipo": p.comprovante_tipo, "comprovanteNome": p.comprovante_nome}


def mensagem_json(db: Session, m: MensagemChat, pagamentos: dict[int, Pagamento] | None = None) -> dict:
    pag = None
    if m.pagamento_id:
        pag = (pagamentos or {}).get(m.pagamento_id) or db.get(Pagamento, m.pagamento_id)
    return {"id": m.id, "usuarioId": m.usuario_id, "de": m.de, "texto": "" if m.apagada else m.texto,
            "anexo": None if m.apagada else anexo_json(m.anexo), "pagamento": None if m.apagada else _pagamento_curto(pag),
            "idLocal": m.id_local, "apagada": m.apagada, "criadoEm": m.criado_em}


def lista_json(db: Session, msgs: list[MensagemChat]) -> list[dict]:
    ids = {m.pagamento_id for m in msgs if m.pagamento_id}
    pags = {p.id: p for p in db.scalars(select(Pagamento).where(Pagamento.id.in_(ids)))} if ids else {}
    return [mensagem_json(db, m, pags) for m in msgs]


def previa(m: MensagemChat | None) -> str:
    if m is None:
        return ""
    if m.apagada:
        return "Mensagem apagada"
    if m.texto:
        return m.texto[:140]
    if m.pagamento_id:
        return "🧾 Comprovante de pagamento"
    a = m.anexo
    if a is None:
        return ""
    if a.tipo.startswith("image/"):
        return "📷 Foto"
    if a.tipo.startswith("audio/"):
        s = round(a.duracao_ms / 1000)
        return f"🎤 Áudio ({s // 60}:{s % 60:02d})" if s else "🎤 Áudio"
    if a.tipo.startswith("video/"):
        return "🎬 Vídeo"
    return f"📎 {a.nome}"


# ───────────── conversa ─────────────

def conversa(db: Session, uid: int) -> Conversa:
    c = db.get(Conversa, uid)
    if c is None:
        c = Conversa(usuario_id=uid, ultima_em=0, lida_cliente_ate=0, lida_admin_ate=0, zap_avisado_em=0)
        db.add(c)
        db.flush()
    return c


def nao_lidas(db: Session, uid: int, para: str, ate: int) -> int:
    """Quantas mensagens o `para` ("cliente" ou "admin") ainda não viu."""
    outro = ("admin", "sistema") if para == "cliente" else ("cliente",)
    return db.scalar(select(func.count()).select_from(MensagemChat).where(
        MensagemChat.usuario_id == uid, MensagemChat.id > ate, MensagemChat.de.in_(outro),
        MensagemChat.apagada.is_(False))) or 0


def nao_lidas_admin_total(db: Session) -> int:
    """Mensagens de clientes que o suporte ainda não leu, somando todas as conversas."""
    return db.scalar(select(func.count()).select_from(MensagemChat).join(
        Conversa, Conversa.usuario_id == MensagemChat.usuario_id).where(
        MensagemChat.de == "cliente", MensagemChat.apagada.is_(False), MensagemChat.id > Conversa.lida_admin_ate)) or 0


def ids_super_admins(db: Session) -> list[int]:
    return list(db.scalars(select(Usuario.id).where(Usuario.papel == "superadmin")))


def suporte_online(db: Session) -> bool:
    return any(avisos.abertos(i) for i in ids_super_admins(db))


def mensagens(db: Session, uid: int, antes: int = 0, depois: int = 0, limite: int = 40) -> tuple[list[MensagemChat], bool]:
    """Página de mensagens em ordem de envio. `antes`: as mais antigas que esse id; `depois`: as novas."""
    q = select(MensagemChat).where(MensagemChat.usuario_id == uid)
    limite = max(1, min(limite, 100))
    if depois:
        lista = list(db.scalars(q.where(MensagemChat.id > depois).order_by(MensagemChat.id).limit(200)))
        return lista, False
    if antes:
        q = q.where(MensagemChat.id < antes)
    lista = list(db.scalars(q.order_by(MensagemChat.id.desc()).limit(limite + 1)))
    tem_mais = len(lista) > limite
    return list(reversed(lista[:limite])), tem_mais


# ───────────── avisos na hora ─────────────

def avisar_nova(db: Session, m: MensagemChat) -> None:
    j = mensagem_json(db, m)
    avisos.avisar(m.usuario_id, {"t": "chat", "m": j})
    for adm in ids_super_admins(db):
        if adm != m.usuario_id:
            avisos.avisar(adm, {"t": "chat-adm", "usuarioId": m.usuario_id, "m": j})


def avisar_lida(db: Session, uid: int, quem: str, ate: int) -> None:
    if quem == "admin":
        avisos.avisar(uid, {"t": "chat-lida", "ate": ate})
    for adm in ids_super_admins(db):
        avisos.avisar(adm, {"t": "chat-adm-lida", "usuarioId": uid, "quem": quem, "ate": ate})


def avisar_digitando(db: Session, uid: int, quem: str) -> None:
    if quem == "admin":
        avisos.avisar(uid, {"t": "chat-digitando"})
    else:
        for adm in ids_super_admins(db):
            avisos.avisar(adm, {"t": "chat-adm-digitando", "usuarioId": uid})


# ───────────── mandar ─────────────

def registrar(db: Session, uid: int, de: str, texto: str = "", anexo: AnexoChat | None = None,
              pagamento_id: int | None = None, autor_id: int | None = None, id_local: str = "") -> MensagemChat:
    """Grava a mensagem, marca como lida por quem mandou e avisa os dois lados."""
    agora = agora_ms()
    c = conversa(db, uid)
    m = MensagemChat(usuario_id=uid, de=de, texto=texto[:MAX_TEXTO], anexo_id=anexo.id if anexo else None,
                     pagamento_id=pagamento_id, autor_id=autor_id, id_local=id_local[:40], criado_em=agora)
    if anexo is not None:
        anexo.usado = True
    db.add(m)
    db.flush()
    c.ultima_em = agora
    # Quem responde já viu tudo até aqui.
    if de == "cliente":
        c.lida_cliente_ate = m.id
    elif de == "admin":
        c.lida_admin_ate = m.id
    db.commit()
    db.refresh(m)
    avisar_nova(db, m)
    if de == "cliente":
        _talvez_avisar_whatsapp(db, c, m)
    return m


def _talvez_avisar_whatsapp(db: Session, c: Conversa, m: MensagemChat) -> None:
    """Sem o painel aberto, a primeira mensagem (e depois de 15 min calado) vai para o WhatsApp do super admin."""
    if m.pagamento_id:
        return  # o comprovante já tem o próprio aviso
    if suporte_online(db):
        return
    agora = agora_ms()
    if agora - (c.zap_avisado_em or 0) < 15 * 60_000:
        return
    from . import whatsapp
    if whatsapp.avisar_chat(m.usuario_id, previa(m)):
        c.zap_avisado_em = agora
        db.commit()


def pode_mandar(db: Session, uid: int) -> str | None:
    """None se o cliente pode mandar agora; senão, o porquê."""
    n = db.scalar(select(func.count()).select_from(MensagemChat).where(
        MensagemChat.usuario_id == uid, MensagemChat.de == "cliente", MensagemChat.criado_em > agora_ms() - 60_000)) or 0
    if n >= MAX_MENSAGENS_MINUTO:
        return "Muitas mensagens seguidas. Espere um minuto."
    return None


def pode_anexar(db: Session, uid: int) -> str | None:
    n = db.scalar(select(func.count()).select_from(AnexoChat).where(
        AnexoChat.usuario_id == uid, AnexoChat.enviado_por == "cliente", AnexoChat.criado_em > agora_ms() - DIA_MS)) or 0
    if n >= MAX_ANEXOS_DIA:
        return "Você chegou ao limite de anexos de hoje. Tente amanhã."
    return None


def guardar_anexo(db: Session, uid: int, por: str, dados: bytes, tipo: str, nome: str,
                  duracao_ms: int = 0, largura: int = 0, altura: int = 0) -> AnexoChat:
    # Anexo que subiu e nunca foi mandado (o cliente desistiu) não fica ocupando o banco.
    db.execute(delete(AnexoChat).where(AnexoChat.usado.is_(False), AnexoChat.criado_em < agora_ms() - DIA_MS))
    a = AnexoChat(usuario_id=uid, dados=dados, tipo=tipo_seguro(tipo, dados), nome=nome_seguro(nome), tamanho=len(dados),
                  duracao_ms=max(0, min(duracao_ms, 3_600_000)), largura=max(0, min(largura, 20000)),
                  altura=max(0, min(altura, 20000)), enviado_por=por)
    db.add(a)
    db.commit()
    return a


def apagar(db: Session, m: MensagemChat) -> None:
    m.apagada = True
    m.texto = ""
    if m.anexo_id:
        a = db.get(AnexoChat, m.anexo_id)
        m.anexo_id = None
        if a is not None:
            db.delete(a)
    db.commit()
    avisar_nova(db, m)


# ───────────── comprovante de Pix ─────────────

def comprovante_enviado(db: Session, p: Pagamento, texto: str = "") -> None:
    """O cliente mandou (ou trocou) o comprovante: aparece na conversa com o cartão do pagamento."""
    try:
        registrar(db, p.usuario_id, "cliente", texto=texto, pagamento_id=p.id)
    except Exception:  # noqa: BLE001  (o comprovante já foi gravado; o chat não derruba o pagamento)
        log.exception("Comprovante %s não entrou no chat", p.id)


def pagamento_decidido(db: Session, p: Pagamento, expira_em: int | None = None) -> None:
    """Aprovado ou recusado: uma mensagem do sistema avisa o cliente e atualiza o cartão do comprovante."""
    try:
        if p.status == "aprovado":
            ate = f", acesso até {datetime.fromtimestamp(expira_em / 1000).strftime('%d/%m/%Y')}" if expira_em else ""
            texto = f"Pagamento aprovado: +{p.dias} dias{ate}. Bom proveito!"
        else:
            texto = "Comprovante recusado" + (f": {p.motivo}" if p.motivo else ".")
        registrar(db, p.usuario_id, "sistema", texto=texto)
        # O cartão do comprovante (mensagens antigas) muda de estado na tela.
        for m in db.scalars(select(MensagemChat).where(MensagemChat.pagamento_id == p.id)):
            avisar_nova(db, m)
    except Exception:  # noqa: BLE001
        log.exception("Aviso do pagamento %s não entrou no chat", p.id)

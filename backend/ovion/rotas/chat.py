"""Chat do cliente com o suporte: /v1/chat (cliente) e /api/admin/chat (super admin)."""
from __future__ import annotations

from typing import Any
from urllib.parse import unquote

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .. import chat
from ..db import agora_ms, obter_db
from ..deps import Erro, sessao_atual, super_admin_atual
from ..modelos import AnexoChat, Conversa, MensagemChat, Pagamento, Sessao, Usuario
from ..servicos import assinatura_json, liberado, ultima_assinatura
from .conta import corpo

rotas = APIRouter(tags=["chat"])


# ───────────── comum ─────────────

def _int(v: Any, padrao: int = 0) -> int:
    try:
        return int(v)
    except (TypeError, ValueError):
        return padrao


async def _ler_anexo(req: Request) -> tuple[bytes, str, str, int, int, int]:
    """O arquivo vem cru no corpo (sem base64: 1/3 menor e sem travar o celular montando o texto)."""
    tam = _int(req.headers.get("content-length"), -1)
    if tam > chat.MAX_ANEXO:
        raise Erro(413, "Arquivo grande demais (máximo 15 MB)", "tamanho")
    dados = await req.body()
    if not dados:
        raise Erro(400, "Arquivo vazio", "arquivo")
    if len(dados) > chat.MAX_ANEXO:
        raise Erro(413, "Arquivo grande demais (máximo 15 MB)", "tamanho")
    h = req.headers
    return (dados, h.get("content-type", ""), unquote(h.get("x-nome", ""))[:300], _int(h.get("x-duracao")),
            _int(h.get("x-largura")), _int(h.get("x-altura")))


def _resposta_anexo(a: AnexoChat, baixar: bool) -> Response:
    na_pagina = a.tipo in chat.TIPOS_NA_PAGINA and not baixar
    nome = a.nome.encode("ascii", "ignore").decode() or "arquivo"
    from urllib.parse import quote
    disp = f"{'inline' if na_pagina else 'attachment'}; filename=\"{nome}\"; filename*=UTF-8''{quote(a.nome)}"
    return Response(bytes(a.dados), media_type=a.tipo if na_pagina else "application/octet-stream", headers={
        # O arquivo nunca muda (id novo a cada envio): o aparelho guarda.
        "cache-control": "private, max-age=31536000, immutable",
        "content-disposition": disp,
        "x-content-type-options": "nosniff",
        # Mesmo aberto direto, um arquivo de cliente não roda script nem lê a sessão.
        "content-security-policy": "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'",
    })


def _texto(j: dict) -> str:
    return str(j.get("texto") or "").replace("\r\n", "\n").strip()[:chat.MAX_TEXTO]


def _pegar_anexo(db: Session, uid: int, anexo_id: Any, por: str) -> AnexoChat | None:
    if not anexo_id:
        return None
    a = db.get(AnexoChat, _int(anexo_id))
    if a is None or a.usuario_id != uid or a.usado or a.enviado_por != por:
        raise Erro(400, "Anexo não encontrado. Mande de novo.", "anexo")
    return a


def _repetida(db: Session, uid: int, id_local: str) -> MensagemChat | None:
    """Mandou de novo depois de a rede cair no meio: devolve a que já chegou."""
    if not id_local:
        return None
    return db.scalars(select(MensagemChat).where(MensagemChat.usuario_id == uid, MensagemChat.id_local == id_local)).first()


# ───────────── cliente ─────────────

def _cliente(s: Sessao = Depends(sessao_atual)) -> Sessao:
    return s


def _so_o_cliente(s: Sessao) -> None:
    if s.por_admin_id is not None:
        raise Erro(403, "Entrando como o cliente, não dá para mandar mensagem por ele", "admin")


@rotas.get("/v1/chat")
def ver_chat(antes: int = 0, depois: int = 0, limite: int = 40, s: Sessao = Depends(_cliente),
             db: Session = Depends(obter_db)) -> dict:
    uid = s.usuario_id
    c = db.get(Conversa, uid)
    msgs, tem_mais = chat.mensagens(db, uid, antes, depois, limite)
    return {"mensagens": chat.lista_json(db, msgs), "temMais": tem_mais,
            "lidaAdminAte": c.lida_admin_ate if c else 0, "lidaClienteAte": c.lida_cliente_ate if c else 0,
            "naoLidas": chat.nao_lidas(db, uid, "cliente", c.lida_cliente_ate if c else 0),
            "suporteOnline": chat.suporte_online(db)}


@rotas.get("/v1/chat/resumo")
def resumo_chat(s: Sessao = Depends(_cliente), db: Session = Depends(obter_db)) -> dict:
    c = db.get(Conversa, s.usuario_id)
    r = {"naoLidas": chat.nao_lidas(db, s.usuario_id, "cliente", c.lida_cliente_ate) if c else 0,
         "suporteOnline": chat.suporte_online(db), "suporte": False}
    if s.usuario.eh_admin and s.por_admin_id is None:
        # O próprio suporte no app: o balão leva à caixa de entrada do painel.
        r |= {"suporte": True, "naoLidas": chat.nao_lidas_admin_total(db)}
    return r


@rotas.post("/v1/chat/anexos")
async def subir_anexo_cliente(req: Request, s: Sessao = Depends(_cliente), db: Session = Depends(obter_db)) -> dict:
    _so_o_cliente(s)
    if (motivo := chat.pode_anexar(db, s.usuario_id)):
        raise Erro(429, motivo, "limite")
    dados, tipo, nome, dur, larg, alt = await _ler_anexo(req)
    a = chat.guardar_anexo(db, s.usuario_id, "cliente", dados, tipo, nome, dur, larg, alt)
    return {"anexo": chat.anexo_json(a)}


@rotas.post("/v1/chat/mensagens")
async def mandar_cliente(req: Request, s: Sessao = Depends(_cliente), db: Session = Depends(obter_db)) -> dict:
    _so_o_cliente(s)
    j = await corpo(req, 64 * 1024)
    uid = s.usuario_id
    id_local = str(j.get("idLocal") or "")[:40]
    if (ja := _repetida(db, uid, id_local)):
        return {"mensagem": chat.mensagem_json(db, ja)}
    if (motivo := chat.pode_mandar(db, uid)):
        raise Erro(429, motivo, "limite")
    texto = _texto(j)
    anexo = _pegar_anexo(db, uid, j.get("anexoId"), "cliente")
    if not texto and anexo is None:
        raise Erro(400, "Escreva uma mensagem", "vazia")
    m = chat.registrar(db, uid, "cliente", texto, anexo, id_local=id_local)
    return {"mensagem": chat.mensagem_json(db, m)}


@rotas.post("/v1/chat/lida")
async def li_cliente(req: Request, s: Sessao = Depends(_cliente), db: Session = Depends(obter_db)) -> dict:
    if s.por_admin_id is not None:
        return {"ok": True}  # o admin olhando a conta do cliente não marca como lida por ele
    j = await corpo(req, 1024)
    c = chat.conversa(db, s.usuario_id)
    ultima = db.scalar(select(func.max(MensagemChat.id)).where(MensagemChat.usuario_id == s.usuario_id)) or 0
    ate = min(_int(j.get("ate")), ultima)
    if ate > c.lida_cliente_ate:
        c.lida_cliente_ate = ate
        db.commit()
        chat.avisar_lida(db, s.usuario_id, "cliente", ate)
    else:
        db.commit()
    return {"ok": True, "ate": c.lida_cliente_ate}


@rotas.post("/v1/chat/digitando")
def digitando_cliente(s: Sessao = Depends(_cliente), db: Session = Depends(obter_db)) -> dict:
    if s.por_admin_id is None:
        chat.avisar_digitando(db, s.usuario_id, "cliente")
    return {"ok": True}


@rotas.get("/v1/chat/anexos/{aid}")
def baixar_anexo_cliente(aid: int, baixar: int = 0, s: Sessao = Depends(_cliente), db: Session = Depends(obter_db)) -> Response:
    a = db.get(AnexoChat, aid)
    if a is None or a.usuario_id != s.usuario_id:
        raise Erro(404, "Arquivo não encontrado", "anexo")
    return _resposta_anexo(a, bool(baixar))


@rotas.delete("/v1/chat/mensagens/{mid}")
def apagar_cliente(mid: int, s: Sessao = Depends(_cliente), db: Session = Depends(obter_db)) -> dict:
    _so_o_cliente(s)
    m = db.get(MensagemChat, mid)
    if m is None or m.usuario_id != s.usuario_id or m.de != "cliente" or m.pagamento_id:
        raise Erro(404, "Mensagem não encontrada", "mensagem")
    if agora_ms() - m.criado_em > 24 * 3600_000:
        raise Erro(409, "Só dá para apagar mensagens de até 24 horas", "antiga")
    chat.apagar(db, m)
    return {"mensagem": chat.mensagem_json(db, m)}


# ───────────── super admin ─────────────

def _cliente_json(db: Session, u: Usuario) -> dict:
    a = ultima_assinatura(db, u)
    return {"id": u.id, "nome": u.nome, "email": u.email, "telefone": u.telefone, "ativo": u.ativo,
            "liberado": liberado(db, u), "assinatura": assinatura_json(a) if a else None,
            "ultimoAcessoEm": u.ultimo_acesso_em, "online": chat.avisos.abertos(u.id) > 0}


@rotas.get("/api/admin/chat/conversas")
def conversas(q: str = "", _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    consulta = select(Conversa, Usuario).join(Usuario, Usuario.id == Conversa.usuario_id).where(Conversa.ultima_em > 0)
    if q.strip():
        termo = f"%{q.strip().lower()}%"
        consulta = consulta.where(or_(func.lower(Usuario.nome).like(termo), func.lower(Usuario.email).like(termo)))
    linhas = list(db.execute(consulta.order_by(Conversa.ultima_em.desc()).limit(300)))
    uids = [c.usuario_id for c, _u in linhas]
    # Última mensagem e não lidas de cada conversa, em duas consultas.
    ultimas: dict[int, MensagemChat] = {}
    if uids:
        ids = select(func.max(MensagemChat.id)).where(MensagemChat.usuario_id.in_(uids)).group_by(MensagemChat.usuario_id)
        for m in db.scalars(select(MensagemChat).where(MensagemChat.id.in_(ids))):
            ultimas[m.usuario_id] = m
    nao: dict[int, int] = {}
    if uids:
        for uid, n in db.execute(select(MensagemChat.usuario_id, func.count()).join(
                Conversa, Conversa.usuario_id == MensagemChat.usuario_id).where(
                MensagemChat.usuario_id.in_(uids), MensagemChat.de == "cliente", MensagemChat.apagada.is_(False),
                MensagemChat.id > Conversa.lida_admin_ate).group_by(MensagemChat.usuario_id)):
            nao[uid] = n
    pend = {uid for uid in db.scalars(select(Pagamento.usuario_id).where(Pagamento.status == "enviado", Pagamento.usuario_id.in_(uids)))} if uids else set()
    lista = []
    for c, u in linhas:
        m = ultimas.get(c.usuario_id)
        lista.append({"usuarioId": u.id, "nome": u.nome, "email": u.email, "ultimaEm": c.ultima_em,
                      "previa": chat.previa(m), "ultimaDe": m.de if m else "", "naoLidas": nao.get(u.id, 0),
                      "lidaClienteAte": c.lida_cliente_ate, "ultimaId": m.id if m else 0,
                      "online": chat.avisos.abertos(u.id) > 0, "comprovantePendente": u.id in pend})
    return {"conversas": lista, "naoLidas": chat.nao_lidas_admin_total(db)}


@rotas.get("/api/admin/chat/resumo")
def resumo_admin(_: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    return {"naoLidas": chat.nao_lidas_admin_total(db)}


def _usuario(db: Session, uid: int) -> Usuario:
    u = db.get(Usuario, uid)
    if u is None:
        raise Erro(404, "Cliente não encontrado", "usuario")
    return u


@rotas.get("/api/admin/chat/{uid}")
def conversa_admin(uid: int, antes: int = 0, depois: int = 0, limite: int = 40, _: Usuario = Depends(super_admin_atual),
                   db: Session = Depends(obter_db)) -> dict:
    u = _usuario(db, uid)
    c = db.get(Conversa, uid)
    msgs, tem_mais = chat.mensagens(db, uid, antes, depois, limite)
    return {"cliente": _cliente_json(db, u), "mensagens": chat.lista_json(db, msgs), "temMais": tem_mais,
            "lidaClienteAte": c.lida_cliente_ate if c else 0, "lidaAdminAte": c.lida_admin_ate if c else 0}


@rotas.post("/api/admin/chat/{uid}/anexos")
async def subir_anexo_admin(uid: int, req: Request, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    _usuario(db, uid)
    dados, tipo, nome, dur, larg, alt = await _ler_anexo(req)
    a = chat.guardar_anexo(db, uid, "admin", dados, tipo, nome, dur, larg, alt)
    return {"anexo": chat.anexo_json(a)}


@rotas.post("/api/admin/chat/{uid}/mensagens")
async def mandar_admin(uid: int, req: Request, adm: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    _usuario(db, uid)
    j = await corpo(req, 64 * 1024)
    id_local = str(j.get("idLocal") or "")[:40]
    if (ja := _repetida(db, uid, id_local)):
        return {"mensagem": chat.mensagem_json(db, ja)}
    texto = _texto(j)
    anexo = _pegar_anexo(db, uid, j.get("anexoId"), "admin")
    if not texto and anexo is None:
        raise Erro(400, "Escreva uma mensagem", "vazia")
    m = chat.registrar(db, uid, "admin", texto, anexo, autor_id=adm.id, id_local=id_local)
    return {"mensagem": chat.mensagem_json(db, m)}


@rotas.post("/api/admin/chat/{uid}/lida")
async def li_admin(uid: int, req: Request, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    j = await corpo(req, 1024)
    c = chat.conversa(db, uid)
    ultima = db.scalar(select(func.max(MensagemChat.id)).where(MensagemChat.usuario_id == uid)) or 0
    ate = min(_int(j.get("ate")) or ultima, ultima)
    if ate > c.lida_admin_ate:
        c.lida_admin_ate = ate
        db.commit()
        chat.avisar_lida(db, uid, "admin", ate)
    else:
        db.commit()
    return {"ok": True, "ate": c.lida_admin_ate}


@rotas.post("/api/admin/chat/{uid}/digitando")
def digitando_admin(uid: int, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    chat.avisar_digitando(db, uid, "admin")
    return {"ok": True}


@rotas.get("/api/admin/chat/anexos/{aid}")
def baixar_anexo_admin(aid: int, baixar: int = 0, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> Response:
    a = db.get(AnexoChat, aid)
    if a is None:
        raise Erro(404, "Arquivo não encontrado", "anexo")
    return _resposta_anexo(a, bool(baixar))


@rotas.delete("/api/admin/chat/mensagens/{mid}")
def apagar_admin(mid: int, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    m = db.get(MensagemChat, mid)
    if m is None or m.de != "admin":
        raise Erro(404, "Mensagem não encontrada", "mensagem")
    chat.apagar(db, m)
    return {"mensagem": chat.mensagem_json(db, m)}

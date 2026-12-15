"""/v1/*: a conta do app (entrar, sair, sincronizar, outro aparelho pelo QR).

Mesmo contrato que o app já usa em src/conta/conta.ts, agora servido pelo
servidor do Ovion e amarrado às assinaturas.
"""
from __future__ import annotations

import base64
import binascii
import json
import logging
import smtplib
from email.message import EmailMessage
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from starlette.concurrency import run_in_threadpool
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .. import config as cfg
from ..db import agora_ms, obter_db, sessao as abrir_sessao
from ..deps import COOKIE, Erro, agente_do_pedido, ip_do_pedido, sessao_atual, token_do_pedido, usuario_atual
from ..juntar import juntar
from .. import anuncios, avisos, chat, comandos, mercadopago, pix, whatsapp
from ..modelos import Acesso, CodigoEmail, DadosDaConta, Pagamento, Plano, PedidoTv, Reproducao, Sessao, Usuario
from ..seguranca import (codigo_email, codigo_tv, conferir_senha, hash_senha, hash_token, limite_aprovar_tv, limite_login,
                         limite_por_email, limite_tv,
                         novo_token, senha_fraca)
from ..servicos import (REPRODUCAO_VALE_MS, TelaRecusada, apagar_usuario_e_rastros, aprovar_pagamento, conta_json, criar_sessao, dar_teste_gratis,
                        email_valido, esquecer_aparelhos, liberado, max_aparelhos, max_perfis, motivo_para_esperar_comprovante, normalizar_email, registrar_acesso, reservar_tela,
                        sessao_do_token, soltar_tela)

log = logging.getLogger("ovion")
rotas = APIRouter(prefix="/v1", tags=["conta"])

MAX_DADOS = 4 * 1024 * 1024


async def corpo(req: Request, limite: int = MAX_DADOS) -> dict[str, Any]:
    """O app manda JSON como text/plain (sem token) para não gerar OPTIONS."""
    bruto = await req.body()
    if not bruto:
        return {}
    if len(bruto) > limite:
        raise Erro(413, "Dados grandes demais", "tamanho")
    try:
        j = json.loads(bruto)
    except ValueError:
        raise Erro(400, "Pedido inválido", "json")
    return j if isinstance(j, dict) else {}


def _resposta_login(req: Request, db: Session, u: Usuario, token: str) -> JSONResponse:
    r = JSONResponse({"token": token, "conta": conta_json(db, u)})
    seguro = req.url.scheme == "https" or req.headers.get("x-forwarded-proto") == "https"
    r.set_cookie(COOKIE, token, max_age=cfg.config.sessao_dias * 86400, httponly=True, samesite="lax",
                 secure=seguro, path="/")
    return r


def _entrar(req: Request, db: Session, u: Usuario, metodo: str, aparelho: str) -> JSONResponse:
    ip, agente = ip_do_pedido(req), agente_do_pedido(req)
    # Primeiro acesso de um cliente: começa o teste grátis (um por conta).
    dar_teste_gratis(db, u)
    token = criar_sessao(db, u, aparelho, ip, agente)
    registrar_acesso(db, email=u.email, usuario=u, sucesso=True, metodo=metodo, aparelho=aparelho, ip=ip, agente=agente)
    return _resposta_login(req, db, u, token)


def _recusar(req: Request, db: Session, email: str, u: Usuario | None, metodo: str, motivo: str, aparelho: str,
             mensagem: str, status: int = 401) -> Erro:
    registrar_acesso(db, email=email, usuario=u, sucesso=False, metodo=metodo, motivo=motivo, aparelho=aparelho,
                     ip=ip_do_pedido(req), agente=agente_do_pedido(req))
    return Erro(status, mensagem, motivo)


@rotas.get("/info")
def info(db: Session = Depends(obter_db)) -> dict:
    """O que este servidor oferece (a tela de entrada mostra ou esconde opções)."""
    c = cfg.config
    aj = pix.ler_ajustes(db)
    # Sem telefone do administrador à mostra: o cliente fala com o suporte pelo chat do app.
    return {"nome": "Ovion", "cadastroAberto": c.cadastro_aberto, "codigoPorEmail": c.tem_smtp or c.dev,
            "diasDeTeste": pix.dias_de_teste(db), "contato": c.contato, "chat": True,
            "pix": pix.pix_configurado(aj) or bool(aj["mp_token"]), "pixAutomatico": bool(aj["mp_token"]),
            "planoGratis": anuncios.gratis_ligado(db)}


@rotas.post("/senha/entrar")
async def entrar_com_senha(req: Request, db: Session = Depends(obter_db)) -> JSONResponse:
    j = await corpo(req)
    email, senha, aparelho = normalizar_email(j.get("email", "")), str(j.get("senha", "")), str(j.get("aparelho", ""))
    chave = f"{ip_do_pedido(req)}|{email}"
    # Além do limite por IP, um limite só pelo e-mail: trocar de IP não libera mais tentativas.
    if limite_login.bloqueado(chave) or limite_por_email.bloqueado(email):
        raise _recusar(req, db, email, None, "senha", "bloqueado", aparelho,
                       "Muitas tentativas. Espere alguns minutos e tente de novo.", 429)
    u = db.scalars(select(Usuario).where(Usuario.email == email)).first()
    if u is None or not u.senha_hash or not conferir_senha(senha, u.senha_hash):
        limite_login.errou(chave)
        limite_por_email.errou(email)
        raise _recusar(req, db, email, u, "senha", "senha", aparelho, "E-mail ou senha incorretos")
    if not u.ativo:
        raise _recusar(req, db, email, u, "senha", "bloqueada", aparelho, "Esta conta está suspensa. Fale com o administrador.", 403)
    limite_login.acertou(chave)
    return _entrar(req, db, u, "senha", aparelho)


@rotas.post("/senha/cadastrar")
async def cadastrar(req: Request, db: Session = Depends(obter_db)) -> JSONResponse:
    c = cfg.config
    if not c.cadastro_aberto:
        raise Erro(403, "O cadastro está fechado. Peça o seu acesso ao administrador.", "cadastro")
    j = await corpo(req)
    email, senha, aparelho = normalizar_email(j.get("email", "")), str(j.get("senha", "")), str(j.get("aparelho", ""))
    if not email_valido(email):
        raise Erro(400, "E-mail inválido", "email")
    if (fraca := senha_fraca(senha)):
        raise Erro(400, fraca, "senha")
    if db.scalars(select(Usuario).where(Usuario.email == email)).first():
        raise Erro(409, "Já existe uma conta com este e-mail. Use Entrar.", "existe")
    u = Usuario(email=email, nome=str(j.get("nome", ""))[:120], senha_hash=hash_senha(senha))
    db.add(u)
    db.commit()
    whatsapp.avisar_cadastro(u.id)
    # O teste grátis começa no _entrar (o mesmo de quem o admin cadastrou e entra pela primeira vez).
    return _entrar(req, db, u, "cadastro", aparelho)


@rotas.post("/senha/trocar")
async def trocar_senha(req: Request, s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> dict:
    j = await corpo(req)
    if s.por_admin_id is not None:
        raise Erro(403, "Entrando como o cliente, a senha dele não pode ser trocada", "admin")
    u = db.get(Usuario, s.usuario_id)
    assert u is not None
    chave = f"trocar|{u.id}"
    if limite_login.bloqueado(chave):
        raise Erro(429, "Muitas tentativas. Espere alguns minutos.", "bloqueado")
    if not conferir_senha(str(j.get("senhaAtual", "")), u.senha_hash):
        limite_login.errou(chave)
        raise Erro(400, "A senha atual não confere", "senha")
    nova = str(j.get("senhaNova", ""))
    if (fraca := senha_fraca(nova)):
        raise Erro(400, fraca, "senha")
    u.senha_hash = hash_senha(nova)
    # Os outros aparelhos saem; este fica. No painel, todos voltam a pedir o código do 2FA uma vez.
    db.execute(delete(Sessao).where(Sessao.usuario_id == u.id, Sessao.id != s.id))
    esquecer_aparelhos(db, u.id)
    db.commit()
    return {"ok": True}


@rotas.post("/sair")
def sair(req: Request, db: Session = Depends(obter_db)) -> JSONResponse:
    s = sessao_do_token(db, token_do_pedido(req))
    if s is not None:
        db.delete(s)
        db.commit()
    r = JSONResponse({"ok": True})
    r.delete_cookie(COOKIE, path="/")
    return r


@rotas.get("/eu")
def eu(s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> dict:
    # Quem entrou antes do teste existir (ou com ele desligado) ganha o dia grátis ao abrir o app.
    if s.por_admin_id is None:
        dar_teste_gratis(db, s.usuario)
    return {"conta": conta_json(db, s.usuario) | {"peloAdmin": s.por_admin_id is not None}}


@rotas.get("/planos")
def planos_publicos(db: Session = Depends(obter_db)) -> dict:
    lista = db.scalars(select(Plano).where(Plano.ativo.is_(True)).order_by(Plano.preco_centavos)).all()
    return {"planos": [{"id": p.id, "nome": p.nome, "descricao": p.descricao, "precoCentavos": p.preco_centavos,
                        "duracaoDias": p.duracao_dias, "maxAparelhos": p.max_aparelhos,
                        "valorTelaExtraCentavos": p.valor_tela_extra_centavos, "maxPerfis": p.max_perfis,
                        "valorPerfilExtraCentavos": p.valor_perfil_extra_centavos} for p in lista]}


@rotas.delete("/conta")
def apagar_conta(s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> JSONResponse:
    u = s.usuario
    if s.por_admin_id is not None:
        raise Erro(403, "Entrando como o cliente, a conta dele não pode ser apagada por aqui", "admin")
    if u.papel == "superadmin":
        raise Erro(400, "O super admin não pode apagar a própria conta por aqui", "superadmin")
    apagar_usuario_e_rastros(db, u)
    r = JSONResponse({"ok": True})
    r.delete_cookie(COOKIE, path="/")
    return r


# ───────────── pagamento por Pix ─────────────

# Comprovante: foto (o app reduz antes de mandar) ou PDF do banco.
MAX_COMPROVANTE = 4 * 1024 * 1024
TIPOS_COMPROVANTE = {"image/jpeg": b"\xff\xd8", "image/png": b"\x89PNG", "image/webp": b"RIFF", "application/pdf": b"%PDF"}


def _plano_para_pagar(db: Session, plano_id: Any) -> Plano:
    p = None
    if isinstance(plano_id, int) or (isinstance(plano_id, str) and plano_id.isdigit()):
        p = db.get(Plano, int(plano_id))
    if p is None:
        # Sem escolha: o plano mais barato (o mensal).
        p = db.scalars(select(Plano).where(Plano.ativo.is_(True), Plano.preco_centavos > 0).order_by(Plano.preco_centavos)).first()
    if p is None or not p.ativo or p.preco_centavos <= 0:
        raise Erro(400, "Plano indisponível", "plano")
    return p


def pagamento_json(p: Pagamento) -> dict:
    return {"id": p.id, "usuarioId": p.usuario_id, "planoId": p.plano_id, "planoNome": p.plano.nome if p.plano else "",
            "valorCentavos": p.valor_centavos, "dias": p.dias, "status": p.status, "txid": p.txid,
            "comprovanteTipo": p.comprovante_tipo, "comprovanteNome": p.comprovante_nome, "mensagem": p.mensagem,
            "motivo": p.motivo, "criadoEm": p.criado_em, "decididoEm": p.decidido_em}


@rotas.get("/pix")
def gerar_pix(req: Request, planoId: int | None = None, u: Usuario = Depends(usuario_atual),
              db: Session = Depends(obter_db)) -> dict:
    """O Pix do plano escolhido, com o valor certo. Com o Mercado Pago configurado, é uma cobrança
    que se confirma sozinha (automatico: true); sem ele, o copia e cola estático e o comprovante."""
    aj = pix.ler_ajustes(db)
    p = _plano_para_pagar(db, planoId)
    if aj["mp_token"]:
        return _pix_automatico(req, db, u, p, aj)
    if not pix.pix_configurado(aj):
        raise Erro(503, "O pagamento por Pix ainda não foi configurado. Fale com o administrador.", "pix")
    txid = f"OVION{u.id}"
    return {"planoId": p.id, "planoNome": p.nome, "dias": p.duracao_dias or 30, "valorCentavos": p.preco_centavos,
            "copiaECola": pix.copia_e_cola(aj["pix_chave"], aj["pix_nome"], aj["pix_cidade"], p.preco_centavos, txid),
            "recebedor": aj["pix_nome"], "chave": aj["pix_chave"], "tipoChave": aj["pix_tipo"], "txid": txid,
            "automatico": False}


def _pix_automatico(req: Request, db: Session, u: Usuario, p: Plano, aj: dict[str, str]) -> dict:
    agora = agora_ms()
    # Reaproveita a cobrança aberta do mesmo plano (o cliente trocou de tela e voltou).
    aberta = db.scalars(select(Pagamento).where(
        Pagamento.usuario_id == u.id, Pagamento.status == "aguardando", Pagamento.plano_id == p.id,
        Pagamento.valor_centavos == p.preco_centavos, Pagamento.expira_em > agora + 5 * 60_000)).first()
    if aberta is None:
        if db.scalar(select(func.count()).select_from(Pagamento).where(
                Pagamento.usuario_id == u.id, Pagamento.gateway == "mercadopago",
                Pagamento.criado_em > agora - 86_400_000)) >= 20:
            raise Erro(429, "Muitos Pix gerados hoje. Fale com o suporte.", "limite")
        aberta = Pagamento(usuario_id=u.id, plano_id=p.id, valor_centavos=p.preco_centavos, dias=p.duracao_dias or 30,
                           status="aguardando", gateway="mercadopago", criado_em=agora)
        db.add(aberta)
        db.flush()
        try:
            c = mercadopago.criar_pix(aj["mp_token"], p.preco_centavos, f"Ovion {p.nome}", u.email,
                                      f"ovion-{aberta.id}", f"{_url_base(req)}/api/pagamentos/mercadopago")
        except mercadopago.FalhaMercadoPago as e:
            db.rollback()
            raise Erro(502, str(e), "pix")
        aberta.gateway_id, aberta.copia_e_cola, aberta.expira_em = c["id"], c["copiaECola"], c["expiraEm"]
        aberta.txid = c["id"][:25]
        db.commit()
    return {"planoId": p.id, "planoNome": p.nome, "dias": p.duracao_dias or 30, "valorCentavos": p.preco_centavos,
            "copiaECola": aberta.copia_e_cola, "recebedor": aj["pix_nome"] or "Ovion", "chave": "", "tipoChave": "",
            "txid": aberta.txid, "automatico": True, "pagamentoId": aberta.id, "expiraEm": aberta.expira_em}


def conferir_cobranca(db: Session, pag: Pagamento) -> Pagamento:
    """Pergunta ao Mercado Pago se a cobrança foi paga; paga e certa, libera os dias."""
    if pag.status != "aguardando" or pag.gateway != "mercadopago" or not pag.gateway_id:
        return pag
    token = pix.ler_ajustes(db)["mp_token"]
    if not token:
        return pag
    try:
        mp = mercadopago.consultar(token, pag.gateway_id)
    except mercadopago.FalhaMercadoPago as e:
        log.warning("Não consegui conferir o Pix %s: %s", pag.id, e)
        return pag
    if mp["status"] == "approved":
        if mp["referencia"] != f"ovion-{pag.id}" or mp["valorCentavos"] != pag.valor_centavos:
            log.warning("Pix %s pago com valor ou referência diferente (%s)", pag.id, mp)
            pag.status, pag.motivo, pag.decidido_em = "recusado", "Valor ou referência diferente no banco", agora_ms()
            db.commit()
            return pag
        aprovar_pagamento(db, pag)
        pag.mensagem = "Pix confirmado pelo banco (automático)"
        db.commit()
        log.info("Pix automático aprovado: %s", pag.usuario.email)
    elif mp["status"] in ("cancelled", "rejected", "refunded", "charged_back", "expired"):
        pag.status, pag.decidido_em = "expirado", agora_ms()
        db.commit()
    return pag


@rotas.get("/pix/{pid}/situacao")
def situacao_do_pix(pid: int, u: Usuario = Depends(usuario_atual), db: Session = Depends(obter_db)) -> dict:
    """O app pergunta a cada poucos segundos enquanto mostra o QR: pagou, libera na hora."""
    pag = db.get(Pagamento, pid)
    if pag is None or pag.usuario_id != u.id:
        raise Erro(404, "Pagamento não encontrado", "pagamento")
    conferir_cobranca(db, pag)
    return {"pagamento": pagamento_json(pag), "liberado": liberado(db, u)}


@rotas.get("/pagamentos")
def meus_pagamentos(u: Usuario = Depends(usuario_atual), db: Session = Depends(obter_db)) -> dict:
    lista = db.scalars(select(Pagamento).where(Pagamento.usuario_id == u.id, Pagamento.status.notin_(("aguardando", "expirado")))
                       .order_by(Pagamento.criado_em.desc()).limit(20))
    return {"pagamentos": [pagamento_json(p) for p in lista]}


@rotas.get("/pagamentos/{pid}/comprovante")
def meu_comprovante(pid: int, u: Usuario = Depends(usuario_atual), db: Session = Depends(obter_db)) -> Response:
    p = db.get(Pagamento, pid)
    if p is None or p.usuario_id != u.id or not p.comprovante:
        raise Erro(404, "Comprovante não encontrado", "pagamento")
    return Response(p.comprovante, media_type=p.comprovante_tipo or "application/octet-stream",
                    headers={"cache-control": "private, no-store", "content-disposition": "inline",
                             "content-security-policy": "sandbox; default-src 'none'"})


@rotas.post("/pagamentos")
async def mandar_comprovante(req: Request, s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> dict:
    """O cliente pagou o Pix e manda o comprovante; o super admin aprova ou recusa no painel."""
    if s.por_admin_id is not None:
        raise Erro(403, "Entrando como o cliente, não dá para mandar comprovante por ele", "admin")
    u = s.usuario
    j = await corpo(req, MAX_COMPROVANTE * 4 // 3 + 64 * 1024)
    p = _plano_para_pagar(db, j.get("planoId"))
    # Trocar de plano não espera a janela da renovação.
    if (espera := motivo_para_esperar_comprovante(db, u, plano_id=p.id)):
        raise Erro(409, espera, "cedo")
    tipo = str(j.get("tipo", "")).lower()
    if tipo == "image/jpg":
        tipo = "image/jpeg"
    if tipo not in TIPOS_COMPROVANTE:
        raise Erro(400, "Mande uma foto (JPG, PNG) ou o PDF do comprovante", "tipo")
    try:
        arquivo = base64.b64decode(str(j.get("arquivo", "")).split(",")[-1], validate=True)
    except (binascii.Error, ValueError):
        raise Erro(400, "Não consegui ler o arquivo", "arquivo")
    if not arquivo:
        raise Erro(400, "Anexe o comprovante", "arquivo")
    if len(arquivo) > MAX_COMPROVANTE:
        raise Erro(413, "Arquivo grande demais (máximo 4 MB)", "tamanho")
    if not arquivo.startswith(TIPOS_COMPROVANTE[tipo]):
        raise Erro(400, "O arquivo não parece uma foto ou PDF", "tipo")
    if db.scalar(select(func.count()).select_from(Pagamento).where(
            Pagamento.usuario_id == u.id, Pagamento.criado_em > agora_ms() - 86_400_000)) >= 10:
        raise Erro(429, "Muitos comprovantes hoje. Fale com o administrador.", "limite")
    # Um comprovante esperando por vez: mandar outro troca o anterior.
    pend = db.scalars(select(Pagamento).where(Pagamento.usuario_id == u.id, Pagamento.status == "enviado")).first()
    if pend is None:
        pend = Pagamento(usuario_id=u.id)
        db.add(pend)
    pend.plano_id, pend.valor_centavos, pend.dias = p.id, p.preco_centavos, p.duracao_dias or 30
    pend.txid = f"OVION{u.id}"
    pend.comprovante, pend.comprovante_tipo = arquivo, tipo
    pend.comprovante_nome = str(j.get("nome", ""))[:120]
    pend.mensagem = str(j.get("mensagem", ""))[:500]
    pend.criado_em = agora_ms()
    db.commit()
    log.info("Comprovante de Pix recebido: %s (%s)", u.email, p.nome)
    whatsapp.avisar_comprovante(pend.id)
    chat.comprovante_enviado(db, pend, pend.mensagem)
    return {"pagamento": pagamento_json(pend)}


# ───────────── dados sincronizados ─────────────

def _perfis_ativos(dados: Any) -> int:
    """Perfis que existem no pacote (o principal conta; os apagados, não)."""
    if not isinstance(dados, dict) or not isinstance(dados.get("perfis"), list):
        return 1
    removidos: dict[str, float] = {}
    for r in dados.get("perfisRemovidos") or []:
        if isinstance(r, dict) and isinstance(r.get("id"), str):
            removidos[r["id"]] = max(removidos.get(r["id"], 0.0), float(r.get("em") or 0))
    ids = set()
    for p in dados["perfis"]:
        if not isinstance(p, dict) or not isinstance(p.get("id"), str) or not p["id"]:
            continue
        if p["id"] != "principal" and removidos.get(p["id"], -1) >= float(p.get("em") or 0):
            continue
        ids.add(p["id"])
    ids.add("principal")
    return len(ids)


# ───────────── trava de telas ─────────────

@rotas.post("/assistindo")
async def assistindo(req: Request, s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> dict:
    """O app chama ao começar a tocar e a cada 30 s. Recusado = o app para o vídeo."""
    j = await corpo(req)
    try:
        reservar_tela(db, s, str(j.get("perfil") or ""), str(j.get("perfilNome") or ""), str(j.get("titulo") or ""))
    except TelaRecusada as e:
        raise Erro(402 if e.codigo == "assinatura" else 409, e.mensagem, e.codigo) from None
    return {"ok": True, "intervalo": 30}


@rotas.delete("/assistindo")
def parou(s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> dict:
    soltar_tela(db, s)
    return {"ok": True}


# ───────────── aparelhos e acessos (o dono da conta cuida pelo celular) ─────────────

def _sessoes_do_cliente(db: Session, uid: int) -> list[Sessao]:
    """Os aparelhos do próprio cliente: o "entrar como" do super admin fica de fora."""
    return list(db.scalars(select(Sessao).where(Sessao.usuario_id == uid, Sessao.por_admin_id.is_(None))
                           .order_by(Sessao.vista_em.desc())))


@rotas.get("/aparelhos")
def meus_aparelhos(s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> dict:
    """Onde a conta está aberta, o que cada aparelho assiste agora e o limite do plano."""
    vendo = {r.sessao_id: r for r in db.scalars(select(Reproducao).where(
        Reproducao.usuario_id == s.usuario_id, Reproducao.vista_em > agora_ms() - REPRODUCAO_VALE_MS))}
    lista = []
    for x in _sessoes_do_cliente(db, s.usuario_id):
        r = vendo.get(x.id)
        lista.append({"id": x.id, "aparelho": x.aparelho or "Aparelho", "criadaEm": x.criada_em, "vistaEm": x.vista_em,
                      "este": x.id == s.id, "naTv": comandos.ligada(x.id),
                      "assistindo": {"titulo": r.titulo, "perfil": r.perfil_nome, "desde": r.iniciada_em} if r else None})
    return {"aparelhos": lista, "limite": max_aparelhos(db, s.usuario)}


@rotas.delete("/aparelhos/{sid}")
def tirar_aparelho(sid: int, s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> dict:
    """Tira a conta de um aparelho: ele sai na próxima chamada e o vídeo dele para."""
    if s.por_admin_id is not None:
        raise Erro(403, "Entrando como o cliente, os aparelhos dele não podem ser tirados daqui", "admin")
    alvo = db.get(Sessao, sid)
    if alvo is None or alvo.usuario_id != s.usuario_id or alvo.por_admin_id is not None:
        raise Erro(404, "Esse aparelho já saiu da conta", "aparelho")
    if alvo.id == s.id:
        raise Erro(400, "Para tirar este aparelho, use Sair da conta", "este")
    db.execute(delete(Reproducao).where(Reproducao.sessao_id == alvo.id))
    db.delete(alvo)
    db.commit()
    comandos.esquecer(sid)
    return {"ok": True}


# ───────────── abrir na TV (o celular manda, a TV com o Ovion aberto abre) ─────────────

_TIPOS_VOD = {"f", "s", "a", "d"}


def _texto(v: Any, n: int) -> str:
    return str(v)[:n] if isinstance(v, (str, int, float)) else ""


def _numero(v: Any, maximo: float) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v <= maximo else None


def _pedido_de_abrir(j: dict) -> dict:
    """Só o que a TV precisa para abrir o título ou o canal; o resto do corpo fica de fora."""
    if j.get("tipo") == "canal":
        canal = _texto(j.get("canal"), 200)
        if not canal:
            raise Erro(400, "Faltou o canal", "pedido")
        return {"t": "abrir", "tipo": "canal", "canal": canal}
    item = j.get("item")
    if j.get("tipo") != "vod" or not isinstance(item, dict) or item.get("tipo") not in _TIPOS_VOD or not _texto(item.get("titulo"), 200):
        raise Erro(400, "Faltou o título", "pedido")
    limpo = {"tipo": item["tipo"], "titulo": _texto(item.get("titulo"), 200), "letra": _texto(item.get("letra"), 8),
             "ano": _texto(item.get("ano"), 8), "capa": _texto(item.get("capa"), 500)}
    for k in ("tmdbId", "imdbId", "addonMetaId"):
        if item.get(k) not in (None, ""):
            limpo[k] = _texto(item.get(k), 120)
    pedido: dict[str, Any] = {"t": "abrir", "tipo": "vod", "item": limpo, "rotulo": _texto(j.get("rotulo"), 200)}
    for k, teto in (("pos", 6 * 3600 * 1000), ("dur", 6 * 3600 * 1000), ("temporada", 999), ("episodio", 9999)):
        n = _numero(j.get(k), teto)
        if n is not None:
            pedido[k] = int(n)
    return pedido


@rotas.post("/aparelhos/{sid}/abrir")
async def abrir_na_tv(sid: int, req: Request, s: Sessao = Depends(sessao_atual), db: Session = Depends(obter_db)) -> dict:
    """O celular pede para a TV abrir o que ele está vendo. A TV precisa estar com o Ovion aberto."""
    j = await corpo(req, 8 * 1024)
    pedido = _pedido_de_abrir(j)
    alvo = db.get(Sessao, sid)
    if alvo is None or alvo.usuario_id != s.usuario_id or alvo.por_admin_id is not None or alvo.id == s.id:
        raise Erro(404, "Essa TV não está mais na conta", "aparelho")
    if not comandos.ligada(sid):
        raise Erro(409, f"Abra o Ovion em {alvo.aparelho or 'na TV'} e tente de novo", "tv-fechada")
    # O celular para aqui: a tela e o perfil passam para a TV.
    soltar_tela(db, s)
    comandos.mandar(sid, {**pedido, "de": (s.aparelho or "Celular")[:80]})
    return {"ok": True, "aparelho": alvo.aparelho}


def _sessao_da_tv(token: str | None) -> int | None:
    db = abrir_sessao()
    try:
        s = sessao_do_token(db, token)
        return s.id if s is not None else None
    finally:
        db.close()


@rotas.get("/comandos")
async def esperar_comandos(req: Request, espera: float = 25) -> dict:
    """A TV fica esperando aqui (até `espera` segundos) o que o celular mandar abrir."""
    sid = await run_in_threadpool(_sessao_da_tv, token_do_pedido(req))
    if sid is None:
        raise Erro(401, "Entre na sua conta", "sessao")
    return {"comandos": await comandos.esperar(sid, max(0.0, min(espera, 25.0)))}


@rotas.get("/acessos")
def meus_acessos(u: Usuario = Depends(usuario_atual), db: Session = Depends(obter_db)) -> dict:
    """As últimas tentativas de entrar na conta (certas e erradas), para o dono conferir."""
    acessos = db.scalars(select(Acesso).where(Acesso.usuario_id == u.id).order_by(Acesso.em.desc()).limit(30))
    return {"acessos": [{"id": a.id, "em": a.em, "sucesso": a.sucesso, "metodo": a.metodo, "motivo": a.motivo,
                         "aparelho": a.aparelho, "ip": a.ip} for a in acessos]}


@rotas.get("/dados")
def baixar_dados(desde: int = 0, u: Usuario = Depends(usuario_atual), db: Session = Depends(obter_db)) -> dict:
    """`desde`: a versão que o aparelho já tem. Sem mudança, volta só a versão (conferência barata)."""
    d = db.get(DadosDaConta, u.id)
    if d and desde and d.atualizado_em <= desde:
        return {"dados": None, "atualizadoEm": d.atualizado_em, "igual": True}
    return {"dados": json.loads(d.dados) if d else None, "atualizadoEm": d.atualizado_em if d else 0}


@rotas.put("/dados")
async def mandar_dados(req: Request, u: Usuario = Depends(usuario_atual), db: Session = Depends(obter_db)) -> dict:
    j = await corpo(req)
    novo = j.get("dados")
    if not isinstance(novo, dict):
        raise Erro(400, "Pacote inválido", "dados")
    d = db.get(DadosDaConta, u.id)
    antes = json.loads(d.dados) if d else {}
    junto = juntar(antes, novo) if d else novo
    # Trava de perfis: a conta não passa dos perfis do plano. Quem já tinha mais (de antes da trava)
    # continua sincronizando, mas não cria outro.
    limite = max_perfis(db, u)
    if limite is not None:
        agora_n, antes_n = _perfis_ativos(junto), _perfis_ativos(antes)
        if agora_n > limite and agora_n > antes_n:
            raise Erro(403, f"Seu plano tem {limite} perfis. Para criar outro, peça um perfil extra (R$ 10).", "limite-perfis")
    texto = json.dumps(junto, ensure_ascii=False, separators=(",", ":"))
    if len(texto) > MAX_DADOS:
        raise Erro(413, "A conta passou do limite de dados", "tamanho")
    # A versão sempre sobe (dois envios no mesmo milissegundo não ficam com a mesma).
    versao = max(agora_ms(), (d.atualizado_em + 1) if d else 0)
    if d is None:
        db.add(DadosDaConta(usuario_id=u.id, dados=texto, atualizado_em=versao))
    else:
        d.dados, d.atualizado_em = texto, versao
    db.commit()
    # Os outros aparelhos abertos baixam na hora (o que mandou já tem esta versão).
    avisos.avisar(u.id, {"t": "dados", "versao": versao})
    return {"dados": junto, "atualizadoEm": versao}


def _quem_ouve(token: str | None) -> tuple[int, int] | None:
    """Confere a sessão e solta o banco na hora (o pedido fica aberto por minutos)."""
    db = abrir_sessao()
    try:
        s = sessao_do_token(db, token)
        if s is None:
            return None
        d = db.get(DadosDaConta, s.usuario_id)
        return s.usuario_id, (d.atualizado_em if d else 0)
    finally:
        db.close()


@rotas.get("/dados/aovivo")
async def dados_ao_vivo(req: Request) -> StreamingResponse:
    """Tempo real: o app deixa este pedido aberto e recebe a versão nova a cada envio de outro aparelho."""
    quem = await run_in_threadpool(_quem_ouve, token_do_pedido(req))
    if quem is None:
        raise Erro(401, "Entre na sua conta", "sessao")
    uid, versao = quem
    return StreamingResponse(
        avisos.ouvir(uid, {"t": "dados", "versao": versao}),
        media_type="text/event-stream",
        # Sem guardar nem juntar pedaços no caminho (nginx, Cloudflare): cada aviso sai na hora.
        headers={"cache-control": "no-cache, no-transform", "x-accel-buffering": "no"},
    )


# ───────────── TV entra pelo celular ─────────────

def _url_base(req: Request) -> str:
    if cfg.config.url_publica:
        return cfg.config.url_publica
    # O uvicorn já ajusta o esquema quando o proxy é confiável; X-Forwarded-Host não
    # é lido (qualquer um o forja). Para fixar o endereço use OVION_URL_PUBLICA.
    return f"{req.url.scheme}://{req.url.netloc}"


@rotas.post("/tv/pedir")
async def tv_pedir(req: Request, db: Session = Depends(obter_db)) -> dict:
    chave = f"tv|{ip_do_pedido(req)}"
    if limite_tv.bloqueado(chave):
        raise Erro(429, "Muitos pedidos. Espere alguns minutos.", "bloqueado")
    limite_tv.errou(chave)  # conta cada pedido
    j = await corpo(req)
    agora = agora_ms()
    db.execute(delete(PedidoTv).where(PedidoTv.expira_em < agora - 3_600_000))
    codigo = codigo_tv()
    p = PedidoTv(aparelho_codigo=novo_token(), codigo=codigo, aparelho=str(j.get("aparelho", "TV"))[:80] or "TV",
                 expira_em=agora + 600_000)
    db.add(p)
    db.commit()
    return {"aparelhoCodigo": p.aparelho_codigo, "codigo": f"{codigo[:4]}-{codigo[4:]}",
            "url": f"{_url_base(req)}/conectar?c={codigo}", "expiraEm": p.expira_em, "intervalo": 5}


@rotas.post("/tv/estado")
async def tv_estado(req: Request, db: Session = Depends(obter_db)) -> dict:
    j = await corpo(req)
    p = db.scalars(select(PedidoTv).where(PedidoTv.aparelho_codigo == str(j.get("aparelhoCodigo", "")))).first()
    if p is None or (p.estado == "pendente" and p.expira_em < agora_ms()):
        return {"estado": "vencido"}
    if p.estado == "aprovado" and p.token and p.usuario_id:
        u = db.get(Usuario, p.usuario_id)
        token = p.token
        db.delete(p)  # o token é entregue uma vez só
        db.commit()
        return {"estado": "aprovado", "token": token, "conta": conta_json(db, u) if u else None}
    return {"estado": p.estado}


@rotas.post("/tv/aprovar")
async def tv_aprovar(req: Request, u: Usuario = Depends(usuario_atual), db: Session = Depends(obter_db)) -> dict:
    chave = f"aprovar|{u.id}"
    if limite_aprovar_tv.bloqueado(chave):
        raise Erro(429, "Muitas tentativas. Espere alguns minutos.", "bloqueado")
    j = await corpo(req)
    codigo = "".join(ch for ch in str(j.get("codigo", "")).upper() if ch.isalnum())
    p = db.scalars(select(PedidoTv).where(PedidoTv.codigo == codigo, PedidoTv.estado == "pendente")).first()
    if p is None or p.expira_em < agora_ms():
        limite_aprovar_tv.errou(chave)
        raise Erro(404, "Código não encontrado ou vencido. Gere outro no aparelho que mostra o QR.", "codigo")
    p.token = criar_sessao(db, u, p.aparelho, ip_do_pedido(req), "pelo QR")
    p.estado, p.usuario_id = "aprovado", u.id
    db.commit()
    registrar_acesso(db, email=u.email, usuario=u, sucesso=True, metodo="qr", aparelho=p.aparelho,
                     ip=ip_do_pedido(req), agente=agente_do_pedido(req))
    return {"ok": True, "aparelho": p.aparelho}


# ───────────── código por e-mail (opcional) ─────────────

def _mandar_email(destino: str, codigo: str) -> None:
    c = cfg.config
    msg = EmailMessage()
    msg["Subject"] = f"Seu código do Ovion: {codigo}"
    msg["From"] = c.smtp_remetente
    msg["To"] = destino
    msg.set_content(f"Seu código para entrar no Ovion é {codigo}.\n\nEle vale por 15 minutos. "
                    "Se não foi você, ignore este e-mail.")
    with smtplib.SMTP(c.smtp_host, c.smtp_porta, timeout=15) as s:
        if c.smtp_tls:
            s.starttls()
        if c.smtp_usuario:
            s.login(c.smtp_usuario, c.smtp_senha)
        s.send_message(msg)


@rotas.post("/email/codigo")
async def pedir_codigo(req: Request, db: Session = Depends(obter_db)) -> dict:
    c = cfg.config
    if not (c.tem_smtp or c.dev):
        raise Erro(400, "Entrar com código não está ativado neste servidor. Use e-mail e senha.", "smtp")
    j = await corpo(req)
    email = normalizar_email(j.get("email", ""))
    if not email_valido(email):
        raise Erro(400, "E-mail inválido", "email")
    chave = f"codigo|{ip_do_pedido(req)}"
    if limite_login.bloqueado(chave):
        raise Erro(429, "Muitos pedidos de código. Espere alguns minutos.", "bloqueado")
    limite_login.errou(chave)  # conta cada pedido
    existe = db.scalars(select(Usuario).where(Usuario.email == email)).first()
    if existe is None and not c.cadastro_aberto:
        # Não revela se o e-mail existe: só não manda nada.
        return {"ok": True}
    codigo = codigo_email()
    db.execute(delete(CodigoEmail).where(CodigoEmail.email == email))
    db.add(CodigoEmail(email=email, codigo_hash=hash_token(codigo), expira_em=agora_ms() + 15 * 60_000))
    db.commit()
    if c.tem_smtp:
        try:
            _mandar_email(email, codigo)
        except Exception as e:  # noqa: BLE001
            log.error("Falha ao mandar e-mail: %s", e)
            raise Erro(502, "Não consegui mandar o e-mail agora", "smtp")
        return {"ok": True}
    return {"ok": True, "codigoDev": codigo}


def _conferir_codigo(db: Session, email: str, codigo: str) -> bool:
    reg = db.scalars(select(CodigoEmail).where(CodigoEmail.email == email)).first()
    if reg is None or reg.expira_em < agora_ms() or reg.tentativas >= 5:
        return False
    if reg.codigo_hash != hash_token(codigo.strip()):
        reg.tentativas += 1
        db.commit()
        return False
    db.delete(reg)
    db.commit()
    return True


def _usuario_do_codigo(req: Request, db: Session, j: dict, metodo: str) -> Usuario:
    email = normalizar_email(j.get("email", ""))
    aparelho = str(j.get("aparelho", ""))
    if not _conferir_codigo(db, email, str(j.get("codigo", ""))):
        raise _recusar(req, db, email, None, metodo, "codigo", aparelho, "Código errado ou vencido", 400)
    u = db.scalars(select(Usuario).where(Usuario.email == email)).first()
    if u is None:
        if not cfg.config.cadastro_aberto:
            raise _recusar(req, db, email, None, metodo, "sem-conta", aparelho, "Não há conta com este e-mail", 404)
        u = Usuario(email=email)
        db.add(u)
        db.commit()
        whatsapp.avisar_cadastro(u.id)
    if not u.ativo:
        raise _recusar(req, db, email, u, metodo, "bloqueada", aparelho, "Esta conta está suspensa. Fale com o administrador.", 403)
    return u


@rotas.post("/email/entrar")
async def entrar_com_codigo(req: Request, db: Session = Depends(obter_db)) -> JSONResponse:
    j = await corpo(req)
    u = _usuario_do_codigo(req, db, j, "codigo")
    return _entrar(req, db, u, "codigo", str(j.get("aparelho", "")))


@rotas.post("/senha/definir")
async def definir_senha(req: Request, db: Session = Depends(obter_db)) -> JSONResponse:
    j = await corpo(req)
    senha = str(j.get("senha", ""))
    if (fraca := senha_fraca(senha)):
        raise Erro(400, fraca, "senha")
    u = _usuario_do_codigo(req, db, j, "codigo")
    u.senha_hash = hash_senha(senha)
    db.execute(delete(Sessao).where(Sessao.usuario_id == u.id))
    esquecer_aparelhos(db, u.id)
    db.commit()
    return _entrar(req, db, u, "codigo", str(j.get("aparelho", "")))

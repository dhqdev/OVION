"""/v1/*: a conta do app (entrar, sair, sincronizar, TV pelo QR).

Mesmo contrato que o app já usa em src/conta/conta.ts, agora servido pelo
servidor do Ovion e amarrado às assinaturas.
"""
from __future__ import annotations

import json
import logging
import smtplib
from email.message import EmailMessage
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import config as cfg
from ..db import agora_ms, obter_db
from ..deps import COOKIE, Erro, agente_do_pedido, ip_do_pedido, sessao_atual, token_do_pedido, usuario_atual
from ..juntar import juntar
from ..modelos import CodigoEmail, DadosDaConta, Plano, PedidoTv, Sessao, Usuario
from ..seguranca import (codigo_email, codigo_tv, conferir_senha, hash_senha, hash_token, limite_aprovar_tv, limite_login,
                         limite_por_email, limite_tv,
                         novo_token, senha_fraca)
from ..servicos import (TelaRecusada, conta_json, criar_sessao, dar_teste_gratis, email_valido, max_perfis,
                        normalizar_email, registrar_acesso, reservar_tela, sessao_do_token, soltar_tela)

log = logging.getLogger("ovion")
rotas = APIRouter(prefix="/v1", tags=["conta"])

MAX_DADOS = 4 * 1024 * 1024


async def corpo(req: Request) -> dict[str, Any]:
    """O app manda JSON como text/plain (sem token) para não gerar OPTIONS."""
    bruto = await req.body()
    if not bruto:
        return {}
    if len(bruto) > MAX_DADOS:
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
def info() -> dict:
    """O que este servidor oferece (a tela de entrada mostra ou esconde opções)."""
    c = cfg.config
    return {"nome": "Ovion", "cadastroAberto": c.cadastro_aberto, "codigoPorEmail": c.tem_smtp or c.dev,
            "diasDeTeste": c.dias_de_teste, "contato": c.contato}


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
        raise _recusar(req, db, email, u, "senha", "bloqueada", aparelho, "Esta conta está bloqueada. Fale com o suporte.", 403)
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
    # Os outros aparelhos saem; este fica.
    db.execute(delete(Sessao).where(Sessao.usuario_id == u.id, Sessao.id != s.id))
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
    db.delete(u)
    db.commit()
    r = JSONResponse({"ok": True})
    r.delete_cookie(COOKIE, path="/")
    return r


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


@rotas.get("/dados")
def baixar_dados(u: Usuario = Depends(usuario_atual), db: Session = Depends(obter_db)) -> dict:
    d = db.get(DadosDaConta, u.id)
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
    if d is None:
        db.add(DadosDaConta(usuario_id=u.id, dados=texto, atualizado_em=agora_ms()))
    else:
        d.dados, d.atualizado_em = texto, agora_ms()
    db.commit()
    return {"dados": junto, "atualizadoEm": agora_ms()}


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
        raise Erro(404, "Código não encontrado ou vencido. Gere outro na TV.", "codigo")
    p.token = criar_sessao(db, u, p.aparelho, ip_do_pedido(req), "TV pelo QR")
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
    if not u.ativo:
        raise _recusar(req, db, email, u, metodo, "bloqueada", aparelho, "Esta conta está bloqueada", 403)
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
    db.commit()
    return _entrar(req, db, u, "codigo", str(j.get("aparelho", "")))

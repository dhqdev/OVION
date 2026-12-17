"""/api/admin/*: painel do super admin (usuários, planos, assinaturas, acessos)."""
from __future__ import annotations

import json
import os
import shutil
import time
from datetime import date, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from .. import atualizacao, avisos, chat, mercadopago, pix, uso, telegram
from .. import config as cfg
from ..db import agora_ms, obter_db
from ..deps import Erro, admin_atual, agente_do_pedido, ip_do_pedido, super_admin_atual
from ..modelos import PAPEIS, STATUS_ASSINATURA, Acesso, Assinatura, DadosDaConta, Pagamento, Plano, Reproducao, Sessao, TelegramArquivo, UsoDiario, Usuario
from ..seguranca import hash_senha, senha_fraca
from ..servicos import (DIA_MS, REPRODUCAO_VALE_MS, apagar_usuario_e_rastros, aprovar_pagamento, assinatura_json, assinatura_vigente, conta_json, criar_sessao, email_valido, esquecer_aparelhos, liberado,
                        normalizar_email, plano_json, registrar_acesso, ultima_assinatura, valor_da_assinatura)

rotas = APIRouter(prefix="/api/admin", tags=["admin"])


# ───────────── modelos de entrada ─────────────

class NovoUsuario(BaseModel):
    email: str
    nome: str = ""
    senha: str
    papel: str = "usuario"
    telefone: str = ""
    observacao: str = ""
    planoId: int | None = None
    dias: int | None = None
    telasExtras: int = Field(ge=0, le=50, default=0)
    perfisExtras: int = Field(ge=0, le=20, default=0)


class EditarUsuario(BaseModel):
    email: str | None = None
    nome: str | None = None
    senha: str | None = None
    papel: str | None = None
    ativo: bool | None = None
    telefone: str | None = None
    observacao: str | None = None


class DadosPlano(BaseModel):
    nome: str = Field(min_length=1, max_length=80)
    descricao: str = ""
    precoCentavos: int = Field(ge=0, default=0)
    duracaoDias: int = Field(ge=0, default=30)
    maxAparelhos: int = Field(ge=0, default=3)
    valorTelaExtraCentavos: int = Field(ge=0, default=0)
    maxPerfis: int = Field(ge=0, le=20, default=3)
    valorPerfilExtraCentavos: int = Field(ge=0, default=1000)
    ativo: bool = True


class EditarPlano(BaseModel):
    nome: str | None = None
    descricao: str | None = None
    precoCentavos: int | None = Field(default=None, ge=0)
    duracaoDias: int | None = Field(default=None, ge=0)
    maxAparelhos: int | None = Field(default=None, ge=0)
    valorTelaExtraCentavos: int | None = Field(default=None, ge=0)
    maxPerfis: int | None = Field(default=None, ge=0, le=20)
    valorPerfilExtraCentavos: int | None = Field(default=None, ge=0)
    ativo: bool | None = None


class NovaAssinatura(BaseModel):
    usuarioId: int
    planoId: int | None = None
    inicioEm: int | None = None
    dias: int | None = None
    expiraEm: int | None = None
    vitalicia: bool = False
    valorCentavos: int | None = None
    telasExtras: int = Field(ge=0, le=50, default=0)
    perfisExtras: int = Field(ge=0, le=20, default=0)
    observacao: str = ""


class EditarAssinatura(BaseModel):
    status: str | None = None
    planoId: int | None = None
    inicioEm: int | None = None
    expiraEm: int | None = None
    vitalicia: bool | None = None
    valorCentavos: int | None = None
    telasExtras: int | None = Field(default=None, ge=0, le=50)
    perfisExtras: int | None = Field(default=None, ge=0, le=20)
    observacao: str | None = None


class Renovar(BaseModel):
    dias: int | None = None


class Ajustes(BaseModel):
    pixTipo: str | None = None
    pixChave: str | None = Field(default=None, max_length=120)
    pixNome: str | None = Field(default=None, max_length=60)
    pixCidade: str | None = Field(default=None, max_length=40)
    whatsapp: str | None = Field(default=None, max_length=30)
    diasDeTeste: int | None = Field(default=None, ge=0, le=30)
    mpToken: str | None = Field(default=None, max_length=200)
    mpSegredo: str | None = Field(default=None, max_length=200)


class ArquivarTelegram(BaseModel):
    conteudoId: str | None = Field(default=None, max_length=180)
    titulo: str = Field(min_length=1, max_length=300)
    categoria: str = Field(default="Filmes", max_length=80)
    origemUrl: str = Field(min_length=8, max_length=4000)
    temporada: int = Field(default=0, ge=0, le=99)
    episodio: int = Field(default=0, ge=0, le=999)


class Recusar(BaseModel):
    motivo: str = Field(default="", max_length=300)


# ───────────── ajudantes ─────────────

def _usuario_json(db: Session, u: Usuario, agora: int) -> dict[str, Any]:
    vig = assinatura_vigente(db, u, agora)
    sessoes = db.scalar(select(func.count()).select_from(Sessao).where(Sessao.usuario_id == u.id)) or 0
    return {
        "id": u.id, "email": u.email, "nome": u.nome, "papel": u.papel, "ativo": u.ativo, "telefone": u.telefone,
        "observacao": u.observacao, "criadoEm": u.criado_em, "ultimoAcessoEm": u.ultimo_acesso_em,
        "liberado": liberado(db, u), "sessoes": sessoes,
        "assinatura": assinatura_json(vig or ultima_assinatura(db, u), agora),
    }


def _pode_mexer(quem: Usuario, alvo: Usuario) -> None:
    """Só o super admin chega aqui; a guarda fica caso outro papel apareça um dia."""
    if quem.papel != "superadmin" and alvo.eh_admin and alvo.id != quem.id:
        raise Erro(403, "Só o super admin altera o super admin", "permissao")


def _papel_valido(quem: Usuario, papel: str) -> None:
    """Só existem dois papéis: usuário (cliente) e super admin."""
    if papel not in PAPEIS:
        raise Erro(400, "Papel inválido: escolha usuário ou super admin", "papel")
    if papel != "usuario" and quem.papel != "superadmin":
        raise Erro(403, "Só o super admin promove alguém", "permissao")


def _lista(v: Any) -> list[dict]:
    return [x for x in v if isinstance(x, dict)] if isinstance(v, list) else []


def _perfis_vivos(dados: dict) -> list[dict]:
    """Os perfis do pacote sincronizado que ainda existem (os apagados viajam em perfisRemovidos)."""
    removidos: dict[str, float] = {}
    for r in _lista(dados.get("perfisRemovidos")):
        if isinstance(r.get("id"), str):
            removidos[r["id"]] = max(removidos.get(r["id"], 0), float(r.get("em") or 0))
    crus = _lista(dados.get("perfis")) or [{"id": "principal", "nome": "", **dados}]
    saida: list[dict] = []
    vistos: set[str] = set()
    for p in crus:
        pid = p.get("id")
        if not isinstance(pid, str) or not pid or pid in vistos:
            continue
        if pid != "principal" and pid in removidos and removidos[pid] >= float(p.get("em") or 0):
            continue
        vistos.add(pid)
        saida.append(p)
    return saida


NOTAS = ("nao", "gostei", "amei")


def _curtidas_do_perfil(p: dict) -> list[dict]:
    """As avaliações (Não é pra mim, Gostei, Amei) que o perfil deu, da mais nova à mais antiga.

    Tirar a nota deixa o item com nota null no pacote: esse não conta."""
    saida = []
    for c in _lista(p.get("curtidas")):
        if c.get("nota") not in NOTAS or not c.get("titulo"):
            continue
        saida.append({"tipo": "f" if c.get("tipo") == "f" else "s", "titulo": str(c["titulo"]), "ano": str(c.get("ano") or ""),
                      "nota": c["nota"], "em": int(c.get("em") or 0) if isinstance(c.get("em"), (int, float)) else 0})
    saida.sort(key=lambda x: x["em"], reverse=True)
    return saida


def _perfis_da_conta(db: Session, uid: int) -> tuple[list[dict], int | None]:
    """Os perfis (sub-usuários) que o cliente criou no app, com o que cada um está assistindo.

    Saem do pacote sincronizado (DadosDaConta); perfis apagados viajam em perfisRemovidos."""
    d = db.get(DadosDaConta, uid)
    if d is None:
        return [], None
    try:
        dados = json.loads(d.dados)
    except ValueError:
        return [], d.atualizado_em
    if not isinstance(dados, dict):
        return [], d.atualizado_em
    saida: list[dict] = []
    for p in _perfis_vivos(dados):
        pid = p["id"]
        em = float(p.get("em") or 0)
        curtidas = _curtidas_do_perfil(p)
        progresso = sorted(_lista(p.get("progresso")), key=lambda x: float(x.get("em") or 0), reverse=True)
        assistindo = [{
            "tipo": "s" if x.get("tipo") == "s" else "f", "titulo": str(x.get("titulo") or ""), "ano": str(x.get("ano") or ""),
            "temporada": int(x.get("temporada") or 0), "episodio": int(x.get("episodio") or 0),
            "pos": int(x.get("pos") or 0), "dur": int(x.get("dur") or 0), "em": int(x.get("em") or 0),
        } for x in progresso if x.get("titulo")]
        saida.append({
            "id": pid, "nome": str(p.get("nome") or ""), "avatar": str(p.get("avatar") or ""),
            "principal": pid == "principal", "kids": bool(p.get("kids")),
            "idadeMax": p.get("idadeMax") if isinstance(p.get("idadeMax"), int) else None,
            "temPin": bool(p.get("codigo")), "em": int(em),
            "assistindo": assistindo[:8], "totalAssistindo": len(assistindo),
            "favoritos": len(_lista(p.get("favTitulos"))),
            "canaisFavoritos": len(p.get("favCanais") or []) if isinstance(p.get("favCanais"), list) else 0,
            "curtidas": curtidas[:12], "totalCurtidas": len(curtidas),
        })
    # O principal sempre primeiro, como no app.
    saida.sort(key=lambda x: (not x["principal"],))
    return saida, d.atualizado_em


def _plano(db: Session, plano_id: int | None) -> Plano | None:
    if plano_id is None:
        return None
    p = db.get(Plano, plano_id)
    if p is None:
        raise Erro(404, "Plano não encontrado", "plano")
    return p


# ───────────── inteligência e monitoramento ─────────────

_INICIO_PROCESSO = time.monotonic()


@rotas.get("/monitoramento")
def monitoramento(_: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    """Indicadores operacionais observáveis sem instalar agentes externos."""
    agora = agora_ms()
    inicio = agora - 24 * 60 * 60 * 1000
    t0 = time.perf_counter()
    db.execute(select(func.count()).select_from(Usuario)).scalar()
    latencia_db = round((time.perf_counter() - t0) * 1000, 2)
    online = db.scalar(select(func.count()).select_from(Sessao).where(Sessao.vista_em > agora - 15 * 60_000)) or 0
    reproduzindo = db.scalar(select(func.count()).select_from(Reproducao).where(Reproducao.vista_em > agora - 75_000)) or 0
    titulos_ativos = db.execute(
        select(Reproducao.titulo, func.count().label("quantidade"))
        .where(Reproducao.vista_em > agora - 75_000, Reproducao.titulo != "")
        .group_by(Reproducao.titulo).order_by(func.count().desc()).limit(8)
    ).all()
    bytes_24h = db.scalar(select(func.coalesce(func.sum(UsoDiario.bytes), 0)).where(UsoDiario.dia >= _dia_local(inicio))) or 0
    falhas = db.scalar(select(func.count()).select_from(Acesso).where(Acesso.em >= inicio, Acesso.sucesso.is_(False))) or 0
    disco = shutil.disk_usage("/data" if os.path.isdir("/data") else ".")
    memoria = {}
    try:
        with open("/proc/meminfo", encoding="ascii") as f:
            for linha in f:
                chave, valor = linha.split(":", 1)
                if chave in {"MemTotal", "MemAvailable"}:
                    memoria[chave] = int(valor.strip().split()[0]) * 1024
    except (OSError, ValueError):
        pass
    memoria_total = memoria.get("MemTotal", 0)
    memoria_uso = max(0, memoria_total - memoria.get("MemAvailable", memoria_total)) if memoria_total else 0
    try:
        carga = [round(x, 2) for x in os.getloadavg()]
    except (AttributeError, OSError):
        carga = []
    return {
        "coletadoEm": agora, "status": "operacional", "latenciaBancoMs": latencia_db,
        "sessoesAtivas": online, "reproducoesAtivas": reproduzindo, "titulosAtivos": [{"titulo": x[0], "quantidade": x[1]} for x in titulos_ativos], "trafego24hBytes": int(bytes_24h),
        "falhasLogin24h": falhas, "uptimeSegundos": int(time.monotonic() - _INICIO_PROCESSO),
        "cpuCarga": carga, "memoria": {"totalBytes": memoria_total, "usadaBytes": memoria_uso},
        "disco": {"totalBytes": disco.total, "usadoBytes": disco.used, "livreBytes": disco.free,
                  "percentual": round(disco.used / disco.total * 100, 1) if disco.total else 0},
    }




@rotas.post("/telegram/{arquivo_id}/retry")
def telegram_repetir(arquivo_id: int, _: Usuario = Depends(admin_atual),
                     db: Session = Depends(obter_db)) -> dict:
    item = db.get(TelegramArquivo, arquivo_id)
    if not item:
        raise Erro(404, "Vídeo não encontrado no arquivo.", "telegram_nao_encontrado")
    # Falhou: tenta de novo. No canal: envia de novo (o antigo sai do canal quando o novo ficar pronto).
    if item.status not in ("falhou", "concluido"):
        raise Erro(409, "Este filme já está na fila ou sendo enviado.", "telegram_status")
    item.status, item.erro, item.atualizado_em = "pendente", "", agora_ms()
    db.commit()
    return {"ok": True, "status": item.status}


@rotas.get("/telegram")
def telegram_painel(_: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    return telegram.resumo(db)


class AjustesTelegram(BaseModel):
    ligado: bool | None = None
    limiteMbps: int | None = Field(default=None, ge=0, le=10_000)
    soOcioso: bool | None = None


@rotas.post("/telegram/ajustes")
async def telegram_ajustes(d: AjustesTelegram, _: Usuario = Depends(admin_atual),
                     db: Session = Depends(obter_db)) -> dict:
    """Liga/pausa os envios para o Telegram e define a velocidade máxima de envio."""
    telegram.ajustar(db, ligado=d.ligado, limite=d.limiteMbps, so_ocioso=d.soOcioso)
    return telegram.resumo(db)


@rotas.post("/telegram/arquivar")
def telegram_arquivar(d: ArquivarTelegram, _: Usuario = Depends(admin_atual),
                      db: Session = Depends(obter_db)) -> dict:
    if not telegram.configurado():
        raise Erro(400, "Configure OVION_TELEGRAM_BOT_TOKEN e OVION_TELEGRAM_CHANNEL_ID no servidor.", "telegram_config")
    from urllib.parse import urlsplit
    p = urlsplit(d.origemUrl)
    if p.scheme not in ("http", "https") or not p.hostname or p.username or p.password:
        raise Erro(400, "A origem precisa ser uma URL http(s) pública de um vídeo autorizado.", "origem_url")
    conteudo_id = telegram.gerar_id_conteudo(d.titulo, d.categoria, d.temporada, d.episodio, d.conteudoId)
    item = db.scalar(select(TelegramArquivo).where(TelegramArquivo.conteudo_id == conteudo_id))
    if item and item.status == "concluido":
        return {"ok": True, "existente": True, "item": {"id": item.id, "conteudoId": item.conteudo_id, "status": item.status}}
    if item:
        item.titulo, item.categoria, item.origem_url = d.titulo, d.categoria, d.origemUrl
        item.temporada, item.episodio = d.temporada, d.episodio
        item.status, item.erro, item.atualizado_em = "pendente", "", agora_ms()
    else:
        item = TelegramArquivo(conteudo_id=conteudo_id, titulo=d.titulo, categoria=d.categoria,
                               origem_url=d.origemUrl, temporada=d.temporada, episodio=d.episodio,
                               status="pendente")
        db.add(item)
    db.commit()
    db.refresh(item)
    return {"ok": True, "existente": False, "item": {"id": item.id, "conteudoId": item.conteudo_id, "status": item.status}}


# ───────────── painel ─────────────

@rotas.get("/resumo")
def resumo(_: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    agora = agora_ms()
    usuarios = list(db.scalars(select(Usuario)))
    ativas = [a for a in db.scalars(select(Assinatura).where(Assinatura.status == "ativa")) if a.vigente(agora)]
    vencendo = [a for a in ativas if a.expira_em is not None and a.expira_em - agora <= 7 * DIA_MS]
    receita_mensal = 0.0
    for a in ativas:
        if a.teste:
            continue
        dias = a.plano.duracao_dias if a.plano and a.plano.duracao_dias else 0
        valor = a.valor_centavos or (a.plano.preco_centavos if a.plano else 0)
        if dias:
            receita_mensal += valor * 30 / dias
    logins_24h = db.scalar(select(func.count()).select_from(Acesso).where(Acesso.em > agora - DIA_MS, Acesso.sucesso.is_(True))) or 0
    falhas_24h = db.scalar(select(func.count()).select_from(Acesso).where(Acesso.em > agora - DIA_MS, Acesso.sucesso.is_(False))) or 0
    online = db.scalar(select(func.count(func.distinct(Sessao.usuario_id))).where(Sessao.vista_em > agora - 15 * 60_000)) or 0
    com_assinatura = {a.usuario_id for a in ativas}
    clientes = [u for u in usuarios if not u.eh_admin]
    novos_30d = sum(1 for u in clientes if u.criado_em > agora - 30 * DIA_MS)
    ultimos = db.scalars(select(Acesso).order_by(Acesso.em.desc()).limit(8)).all()
    return {
        "usuarios": len(clientes), "admins": len(usuarios) - len(clientes),
        "bloqueados": sum(1 for u in usuarios if not u.ativo),
        "assinaturasAtivas": len(ativas), "semAssinatura": sum(1 for u in clientes if u.id not in com_assinatura),
        "vencendoEm7Dias": len(vencendo), "receitaMensalCentavos": round(receita_mensal),
        "logins24h": logins_24h, "falhas24h": falhas_24h, "online": online, "novos30Dias": novos_30d,
        "vencendo": [assinatura_json(a, agora) | {"email": a.usuario.email, "nome": a.usuario.nome}
                     for a in sorted(vencendo, key=lambda a: a.expira_em or 0)[:10]],
        "ultimosAcessos": [_acesso_json(x) for x in ultimos],
        "uso30Dias": uso.trafego_total(db, 30),
        "pagamentosPendentes": db.scalar(select(func.count()).select_from(Pagamento).where(Pagamento.status == "enviado")) or 0,
        "chatNaoLidas": chat.nao_lidas_admin_total(db),
    }


def _dia_local(ms: int) -> str:
    """AAAA-MM-DD no fuso do servidor (o mesmo de uso.hoje e de UsoDiario.dia)."""
    return time.strftime("%Y-%m-%d", time.localtime(ms / 1000))


@rotas.get("/graficos")
def graficos(dias: int = Query(30, ge=7, le=180), _: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    """Séries por dia para os gráficos do Painel: os últimos `dias` dias e o período anterior, para comparar.

    Receita = Pix aprovados no dia (pela data da aprovação). Novos = contas de clientes criadas no dia.
    Logins/falhas = tabela de acessos. Uso = dados pelo servidor e tempo assistido (UsoDiario).
    """
    agora = agora_ms()
    hoje_d = date.fromisoformat(uso.hoje())
    todos = [(hoje_d - timedelta(days=2 * dias - 1 - i)).isoformat() for i in range(2 * dias)]
    serie = {d: {"dia": d, "receitaCentavos": 0, "pagamentos": 0, "novos": 0, "logins": 0, "falhas": 0, "bytes": 0, "segundos": 0}
             for d in todos}
    # Uma margem de um dia cobre a diferença entre meia-noite local e o corte em ms.
    desde_ms = int(datetime.combine(hoje_d - timedelta(days=2 * dias), datetime.min.time()).timestamp() * 1000)

    def somar(ms: int | None, campo: str, valor: int = 1) -> None:
        if ms is None:
            return
        linha = serie.get(_dia_local(ms))
        if linha is not None:
            linha[campo] += valor

    for em, valor in db.execute(select(Pagamento.decidido_em, Pagamento.valor_centavos)
                                .where(Pagamento.status == "aprovado", Pagamento.decidido_em >= desde_ms)):
        somar(em, "receitaCentavos", int(valor or 0))
        somar(em, "pagamentos")
    for em, papel in db.execute(select(Usuario.criado_em, Usuario.papel).where(Usuario.criado_em >= desde_ms)):
        if papel != "superadmin":
            somar(em, "novos")
    for em, ok in db.execute(select(Acesso.em, Acesso.sucesso).where(Acesso.em >= desde_ms)):
        somar(em, "logins" if ok else "falhas")
    uso.gravar_pendentes(db)
    for dia, b, s in db.execute(select(UsoDiario.dia, func.coalesce(func.sum(UsoDiario.bytes), 0), func.coalesce(func.sum(UsoDiario.segundos), 0))
                                .where(UsoDiario.dia >= todos[0]).group_by(UsoDiario.dia)):
        if dia in serie:
            serie[dia]["bytes"] = int(b)
            serie[dia]["segundos"] = int(s)

    linhas = [serie[d] for d in todos]
    anterior, atual = linhas[:dias], linhas[dias:]

    def total(parte: list[dict]) -> dict:
        return {k: sum(x[k] for x in parte) for k in ("receitaCentavos", "pagamentos", "novos", "logins", "falhas", "bytes", "segundos")}

    # Assinaturas vigentes por plano (teste grátis à parte) e vencimentos dos próximos 14 dias.
    por_plano: dict[str, int] = {}
    vencimentos = {(hoje_d + timedelta(days=i)).isoformat(): 0 for i in range(14)}
    for a in db.scalars(select(Assinatura).where(Assinatura.status == "ativa")):
        if not a.vigente(agora):
            continue
        nome = "Teste grátis" if a.teste else (a.plano.nome if a.plano else "Personalizada")
        por_plano[nome] = por_plano.get(nome, 0) + 1
        if a.expira_em is not None:
            d = _dia_local(a.expira_em)
            if d in vencimentos:
                vencimentos[d] += 1
    return {
        "dias": dias, "porDia": atual, "totais": total(atual), "anterior": total(anterior),
        "porPlano": sorted(({"nome": n, "quantidade": q} for n, q in por_plano.items()), key=lambda x: -x["quantidade"]),
        "vencimentos": [{"dia": d, "quantidade": q} for d, q in vencimentos.items()],
    }


# ───────────── atualização ─────────────

@rotas.get("/atualizacao")
async def ver_atualizacao(forcar: bool = False, _: Usuario = Depends(super_admin_atual)) -> dict:
    return await atualizacao.verificar(forcar)


@rotas.post("/atualizacao/aplicar")
async def aplicar_atualizacao(_: Usuario = Depends(super_admin_atual)) -> dict:
    if atualizacao.modo_aplicar() is None:
        raise Erro(400, "Atualização com um clique não configurada: falta o serviço ovion-atualizador na stack",
                   "sem-atualizador")
    try:
        await atualizacao.aplicar()
    except Exception as e:  # noqa: BLE001
        raise Erro(502, f"Não consegui disparar a atualização: {e}", "webhook") from None
    return {"ok": True}


# ───────────── usuários ─────────────

@rotas.get("/usuarios")
def listar_usuarios(q: str = "", situacao: str = "", _: Usuario = Depends(admin_atual),
                    db: Session = Depends(obter_db)) -> dict:
    agora = agora_ms()
    consulta = select(Usuario).order_by(Usuario.criado_em.desc())
    if q.strip():
        termo = f"%{q.strip().lower()}%"
        consulta = consulta.where(or_(func.lower(Usuario.email).like(termo), func.lower(Usuario.nome).like(termo),
                                      Usuario.telefone.like(termo)))
    uso.gravar_pendentes(db)
    trafego = uso.trafego_por_usuario(db, 30)
    lista = [_usuario_json(db, u, agora) | {"trafego30Dias": trafego.get(u.id, 0)} for u in db.scalars(consulta)]
    if situacao == "ativos":
        lista = [x for x in lista if x["liberado"]]
    elif situacao == "sem-assinatura":
        lista = [x for x in lista if not x["liberado"] and x["papel"] == "usuario"]
    elif situacao == "bloqueados":
        lista = [x for x in lista if not x["ativo"]]
    elif situacao == "vencendo":
        lista = [x for x in lista if x["papel"] == "usuario" and x["assinatura"] and x["assinatura"]["vigente"]
                 and x["assinatura"]["diasRestantes"] is not None and x["assinatura"]["diasRestantes"] <= 7]
    elif situacao == "teste":
        lista = [x for x in lista if x["assinatura"] and x["assinatura"]["teste"]]
    elif situacao in ("superadmin", "admins"):
        lista = [x for x in lista if x["papel"] == "superadmin"]
    return {"usuarios": lista}


@rotas.post("/usuarios")
def criar_usuario(d: NovoUsuario, quem: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    email = normalizar_email(d.email)
    if not email_valido(email):
        raise Erro(400, "E-mail inválido", "email")
    if (fraca := senha_fraca(d.senha)):
        raise Erro(400, fraca, "senha")
    _papel_valido(quem, d.papel)
    if db.scalars(select(Usuario).where(Usuario.email == email)).first():
        raise Erro(409, "Já existe um usuário com este e-mail", "existe")
    u = Usuario(email=email, nome=d.nome[:120], senha_hash=hash_senha(d.senha), papel=d.papel,
                telefone=d.telefone[:40], observacao=d.observacao)
    db.add(u)
    db.flush()
    if d.planoId is not None:
        p = _plano(db, d.planoId)
        agora = agora_ms()
        dias = d.dias if d.dias is not None else (p.duracao_dias if p else 30)
        db.add(Assinatura(usuario_id=u.id, plano_id=p.id if p else None, inicio_em=agora,
                          expira_em=agora + dias * DIA_MS if dias else None, telas_extras=d.telasExtras,
                          perfis_extras=d.perfisExtras,
                          valor_centavos=valor_da_assinatura(p, d.telasExtras, d.perfisExtras)))
    db.commit()
    return {"usuario": _usuario_json(db, u, agora_ms())}


@rotas.get("/usuarios/{uid}")
def ver_usuario(uid: int, _: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    u = db.get(Usuario, uid)
    if u is None:
        raise Erro(404, "Usuário não encontrado", "usuario")
    agora = agora_ms()
    assinaturas = db.scalars(select(Assinatura).where(Assinatura.usuario_id == uid).order_by(Assinatura.criado_em.desc()))
    sessoes = db.scalars(select(Sessao).where(Sessao.usuario_id == uid).order_by(Sessao.vista_em.desc()))
    acessos = db.scalars(select(Acesso).where(Acesso.usuario_id == uid).order_by(Acesso.em.desc()).limit(50))
    perfis, dados_em = _perfis_da_conta(db, uid)
    return {
        "usuario": _usuario_json(db, u, agora),
        "perfis": perfis,
        "dadosAtualizadosEm": dados_em,
        "assinaturas": [assinatura_json(a, agora) for a in assinaturas],
        "sessoes": [_sessao_json(s, _assistindo_agora(db, uid)) for s in sessoes],
        "acessos": [_acesso_json(a) for a in acessos],
        "uso": _uso_do_cliente(db, uid),
    }


def _uso_do_cliente(db: Session, uid: int) -> dict:
    """Quanto o cliente usa: dados pelo proxy, tempo assistido e o que a conta ocupa no servidor."""
    from .conta import MAX_DADOS
    d = db.get(DadosDaConta, uid)
    contar = lambda m: db.scalar(select(func.count()).select_from(m).where(m.usuario_id == uid)) or 0  # noqa: E731
    dados_bytes = len(d.dados.encode("utf-8")) if d else 0
    registros = {"sessoes": contar(Sessao), "acessos": contar(Acesso), "assinaturas": contar(Assinatura),
                 "diasDeUso": contar(UsoDiario)}
    # Estimativa do que as linhas das tabelas ocupam (fora o pacote sincronizado, que é medido exato).
    outros = registros["sessoes"] * 600 + registros["acessos"] * 400 + registros["assinaturas"] * 200 + registros["diasDeUso"] * 60
    return uso.resumo_do_usuario(db, uid, 30) | {
        "armazenamento": {"dadosBytes": dados_bytes, "limiteDadosBytes": MAX_DADOS, "outrosBytes": outros,
                          "totalBytes": dados_bytes + outros, **registros},
        "telasAgora": len(_assistindo_agora(db, uid)),
    }


@rotas.patch("/usuarios/{uid}")
def editar_usuario(uid: int, d: EditarUsuario, quem: Usuario = Depends(admin_atual),
                   db: Session = Depends(obter_db)) -> dict:
    u = db.get(Usuario, uid)
    if u is None:
        raise Erro(404, "Usuário não encontrado", "usuario")
    _pode_mexer(quem, u)
    if d.email is not None:
        email = normalizar_email(d.email)
        if not email_valido(email):
            raise Erro(400, "E-mail inválido", "email")
        outro = db.scalars(select(Usuario).where(Usuario.email == email, Usuario.id != uid)).first()
        if outro:
            raise Erro(409, "Outro usuário já usa este e-mail", "existe")
        u.email = email
    if d.nome is not None:
        u.nome = d.nome[:120]
    if d.telefone is not None:
        u.telefone = d.telefone[:40]
    if d.observacao is not None:
        u.observacao = d.observacao
    if d.papel is not None and d.papel != u.papel:
        _papel_valido(quem, d.papel)
        if u.id == quem.id:
            raise Erro(400, "Você não pode mudar o seu próprio papel", "papel")
        u.papel = d.papel
    if d.ativo is not None and d.ativo != u.ativo:
        if u.id == quem.id:
            raise Erro(400, "Você não pode bloquear a si mesmo", "ativo")
        u.ativo = d.ativo
        if not d.ativo:
            db.execute(delete(Sessao).where(Sessao.usuario_id == u.id))
            esquecer_aparelhos(db, u.id)
    if d.senha:
        if (fraca := senha_fraca(d.senha)):
            raise Erro(400, fraca, "senha")
        u.senha_hash = hash_senha(d.senha)
        db.execute(delete(Sessao).where(Sessao.usuario_id == u.id))
        esquecer_aparelhos(db, u.id)
    db.commit()
    avisos.avisar(u.id, {"t": "conta"})
    return {"usuario": _usuario_json(db, u, agora_ms())}


@rotas.delete("/usuarios/{uid}")
def apagar_usuario(uid: int, quem: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    u = db.get(Usuario, uid)
    if u is None:
        raise Erro(404, "Usuário não encontrado", "usuario")
    if u.id == quem.id:
        raise Erro(400, "Você não pode apagar a si mesmo", "usuario")
    _pode_mexer(quem, u)
    if u.papel == "superadmin":
        if u.email == cfg.config.admin_email:
            raise Erro(400, "Este é o super admin principal (do .env): ele volta sozinho ao reiniciar. "
                            "Troque o OVION_ADMIN_EMAIL para apagar.", "superadmin")
        outros = db.scalar(select(func.count()).select_from(Usuario).where(
            Usuario.papel == "superadmin", Usuario.ativo.is_(True), Usuario.id != u.id)) or 0
        if outros == 0:
            raise Erro(400, "É o último super admin: crie outro antes de apagar este", "superadmin")
    apagar_usuario_e_rastros(db, u)
    return {"ok": True}


@rotas.post("/usuarios/{uid}/encerrar-sessoes")
def encerrar_sessoes(uid: int, quem: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    u = db.get(Usuario, uid)
    if u is None:
        raise Erro(404, "Usuário não encontrado", "usuario")
    _pode_mexer(quem, u)
    n = db.execute(delete(Sessao).where(Sessao.usuario_id == uid)).rowcount
    esquecer_aparelhos(db, uid)
    db.commit()
    avisos.avisar(uid, {"t": "conta"})
    return {"ok": True, "encerradas": n}


# ───────────── planos ─────────────

@rotas.post("/usuarios/{uid}/entrar-como")
def entrar_como(uid: int, req: Request, quem: Usuario = Depends(super_admin_atual),
                db: Session = Depends(obter_db)) -> dict:
    """O super admin entra na conta do cliente (sessão de 4 h que não ocupa tela dele)."""
    u = db.get(Usuario, uid)
    if u is None:
        raise Erro(404, "Usuário não encontrado", "usuario")
    if u.eh_admin:
        raise Erro(403, "Não dá para entrar como outro administrador", "permissao")
    ip, agente = ip_do_pedido(req), agente_do_pedido(req)
    token = criar_sessao(db, u, f"Admin ({quem.email})", ip, agente, por_admin=quem)
    registrar_acesso(db, email=u.email, usuario=u, sucesso=True, metodo="admin", motivo=f"por {quem.email}",
                     aparelho="Super admin", ip=ip, agente=agente)
    return {"token": token, "conta": conta_json(db, u)}


@rotas.get("/planos")
def listar_planos(_: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    agora = agora_ms()
    saida = []
    for p in db.scalars(select(Plano).order_by(Plano.preco_centavos)):
        n = sum(1 for a in db.scalars(select(Assinatura).where(Assinatura.plano_id == p.id)) if a.vigente(agora))
        saida.append((plano_json(p) or {}) | {"assinantes": n})
    return {"planos": saida}


@rotas.post("/planos")
def criar_plano(d: DadosPlano, _: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    p = Plano(nome=d.nome, descricao=d.descricao, preco_centavos=d.precoCentavos, duracao_dias=d.duracaoDias,
              max_aparelhos=d.maxAparelhos, valor_tela_extra_centavos=d.valorTelaExtraCentavos,
              max_perfis=d.maxPerfis, valor_perfil_extra_centavos=d.valorPerfilExtraCentavos, ativo=d.ativo)
    db.add(p)
    db.commit()
    return {"plano": plano_json(p)}


@rotas.patch("/planos/{pid}")
def editar_plano(pid: int, d: EditarPlano, _: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    p = _plano(db, pid)
    assert p is not None
    for campo, attr in (("nome", "nome"), ("descricao", "descricao"), ("precoCentavos", "preco_centavos"),
                        ("duracaoDias", "duracao_dias"), ("maxAparelhos", "max_aparelhos"),
                        ("valorTelaExtraCentavos", "valor_tela_extra_centavos"), ("maxPerfis", "max_perfis"),
                        ("valorPerfilExtraCentavos", "valor_perfil_extra_centavos"), ("ativo", "ativo")):
        v = getattr(d, campo)
        if v is not None:
            setattr(p, attr, v)
    db.commit()
    return {"plano": plano_json(p)}


@rotas.delete("/planos/{pid}")
def apagar_plano(pid: int, _: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    p = _plano(db, pid)
    em_uso = db.scalar(select(func.count()).select_from(Assinatura).where(Assinatura.plano_id == pid)) or 0
    if em_uso:
        # Com histórico: só desativa, para não perder de qual plano era cada assinatura.
        assert p is not None
        p.ativo = False
        db.commit()
        return {"ok": True, "desativado": True}
    db.delete(p)
    db.commit()
    return {"ok": True}


# ───────────── assinaturas ─────────────

@rotas.get("/assinaturas")
def listar_assinaturas(situacao: str = "", usuarioId: int | None = None, _: Usuario = Depends(admin_atual),
                       db: Session = Depends(obter_db)) -> dict:
    agora = agora_ms()
    consulta = select(Assinatura).order_by(Assinatura.criado_em.desc())
    if usuarioId is not None:
        consulta = consulta.where(Assinatura.usuario_id == usuarioId)
    lista = []
    for a in db.scalars(consulta):
        j = assinatura_json(a, agora) or {}
        if situacao and j["situacao"] != situacao and not (situacao == "vencendo" and j["vigente"]
                                                            and a.expira_em and a.expira_em - agora <= 7 * DIA_MS):
            continue
        lista.append(j | {"email": a.usuario.email, "nome": a.usuario.nome})
    return {"assinaturas": lista}


@rotas.post("/assinaturas")
def criar_assinatura(d: NovaAssinatura, _: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    u = db.get(Usuario, d.usuarioId)
    if u is None:
        raise Erro(404, "Usuário não encontrado", "usuario")
    p = _plano(db, d.planoId)
    inicio = d.inicioEm or agora_ms()
    if d.vitalicia:
        expira = None
    elif d.expiraEm:
        expira = d.expiraEm
    else:
        dias = d.dias if d.dias is not None else (p.duracao_dias if p else 30)
        expira = inicio + dias * DIA_MS if dias else None
    if expira is not None and expira <= inicio:
        raise Erro(400, "O vencimento precisa ser depois do início", "datas")
    valor = d.valorCentavos if d.valorCentavos is not None else valor_da_assinatura(p, d.telasExtras, d.perfisExtras)
    a = Assinatura(usuario_id=u.id, plano_id=p.id if p else None, inicio_em=inicio, expira_em=expira,
                   valor_centavos=valor, telas_extras=d.telasExtras, perfis_extras=d.perfisExtras, observacao=d.observacao)
    db.add(a)
    db.commit()
    avisos.avisar(u.id, {"t": "conta"})
    return {"assinatura": assinatura_json(a)}


@rotas.patch("/assinaturas/{aid}")
def editar_assinatura(aid: int, d: EditarAssinatura, _: Usuario = Depends(admin_atual),
                      db: Session = Depends(obter_db)) -> dict:
    a = db.get(Assinatura, aid)
    if a is None:
        raise Erro(404, "Assinatura não encontrada", "assinatura")
    if d.status is not None:
        if d.status not in STATUS_ASSINATURA:
            raise Erro(400, "Status inválido", "status")
        a.status = d.status
    if d.planoId is not None:
        p = _plano(db, d.planoId)
        a.plano_id = p.id if p else None
    if d.inicioEm is not None:
        a.inicio_em = d.inicioEm
    if d.vitalicia:
        a.expira_em = None
    elif d.expiraEm is not None:
        a.expira_em = d.expiraEm
    if d.telasExtras is not None or d.perfisExtras is not None:
        if d.telasExtras is not None:
            a.telas_extras = d.telasExtras
        if d.perfisExtras is not None:
            a.perfis_extras = d.perfisExtras
        if d.valorCentavos is None:
            a.valor_centavos = valor_da_assinatura(db.get(Plano, a.plano_id) if a.plano_id else None,
                                                   a.telas_extras or 0, a.perfis_extras or 0)
    if d.valorCentavos is not None:
        a.valor_centavos = d.valorCentavos
    if d.observacao is not None:
        a.observacao = d.observacao
    if a.expira_em is not None and a.expira_em <= a.inicio_em:
        raise Erro(400, "O vencimento precisa ser depois do início", "datas")
    a.atualizado_em = agora_ms()
    db.commit()
    avisos.avisar(a.usuario_id, {"t": "conta"})
    return {"assinatura": assinatura_json(a)}


@rotas.post("/assinaturas/{aid}/renovar")
def renovar_assinatura(aid: int, d: Renovar, _: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    a = db.get(Assinatura, aid)
    if a is None:
        raise Erro(404, "Assinatura não encontrada", "assinatura")
    dias = d.dias if d.dias is not None else (a.plano.duracao_dias if a.plano and a.plano.duracao_dias else 30)
    if dias <= 0:
        raise Erro(400, "Informe quantos dias", "dias")
    agora = agora_ms()
    if a.expira_em is not None:
        a.expira_em = max(a.expira_em, agora) + dias * DIA_MS
    a.status = "ativa"
    a.atualizado_em = agora
    db.commit()
    avisos.avisar(a.usuario_id, {"t": "conta"})
    return {"assinatura": assinatura_json(a)}


@rotas.delete("/assinaturas/{aid}")
def apagar_assinatura(aid: int, _: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    a = db.get(Assinatura, aid)
    if a is None:
        raise Erro(404, "Assinatura não encontrada", "assinatura")
    uid = a.usuario_id
    db.delete(a)
    db.commit()
    avisos.avisar(uid, {"t": "conta"})
    return {"ok": True}


# ───────────── sessões e acessos ─────────────

def _sessao_json(s: Sessao, assistindo: dict[int, Reproducao] | None = None) -> dict:
    r = (assistindo or {}).get(s.id)
    return {"id": s.id, "usuarioId": s.usuario_id, "email": s.usuario.email, "aparelho": s.aparelho, "ip": s.ip,
            "agente": s.agente, "criadaEm": s.criada_em, "vistaEm": s.vista_em, "porAdmin": s.por_admin_id is not None,
            "assistindo": {"titulo": r.titulo, "perfil": r.perfil_nome, "desde": r.iniciada_em} if r else None}


def _assistindo_agora(db: Session, usuario_id: int | None = None) -> dict[int, Reproducao]:
    consulta = select(Reproducao).where(Reproducao.vista_em > agora_ms() - REPRODUCAO_VALE_MS)
    if usuario_id is not None:
        consulta = consulta.where(Reproducao.usuario_id == usuario_id)
    return {r.sessao_id: r for r in db.scalars(consulta)}


def _acesso_json(a: Acesso) -> dict:
    return {"id": a.id, "usuarioId": a.usuario_id, "email": a.email, "sucesso": a.sucesso, "metodo": a.metodo,
            "motivo": a.motivo, "aparelho": a.aparelho, "ip": a.ip, "agente": a.agente, "em": a.em}


@rotas.get("/sessoes")
def listar_sessoes(usuarioId: int | None = None, _: Usuario = Depends(admin_atual),
                   db: Session = Depends(obter_db)) -> dict:
    consulta = select(Sessao).order_by(Sessao.vista_em.desc()).limit(500)
    if usuarioId is not None:
        consulta = consulta.where(Sessao.usuario_id == usuarioId)
    agora_vendo = _assistindo_agora(db, usuarioId)
    return {"sessoes": [_sessao_json(s, agora_vendo) for s in db.scalars(consulta)]}


@rotas.delete("/sessoes/{sid}")
def encerrar_sessao(sid: int, quem: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    s = db.get(Sessao, sid)
    if s is None:
        raise Erro(404, "Sessão não encontrada", "sessao")
    _pode_mexer(quem, s.usuario)
    db.delete(s)
    db.commit()
    return {"ok": True}


@rotas.get("/acessos")
def listar_acessos(usuarioId: int | None = None, falhas: bool = False, limite: int = Query(200, le=1000),
                   _: Usuario = Depends(admin_atual), db: Session = Depends(obter_db)) -> dict:
    consulta = select(Acesso).order_by(Acesso.em.desc()).limit(limite)
    if usuarioId is not None:
        consulta = consulta.where(Acesso.usuario_id == usuarioId)
    if falhas:
        consulta = consulta.where(Acesso.sucesso.is_(False))
    return {"acessos": [_acesso_json(a) for a in db.scalars(consulta)]}


# ───────────── curtidas ─────────────

@rotas.get("/curtidas")
def listar_curtidas(limite: int = Query(500, ge=1, le=5000), _: Usuario = Depends(admin_atual),
                    db: Session = Depends(obter_db)) -> dict:
    """O que os clientes avaliaram nos títulos: as mais recentes (quem, qual perfil, quando) e o total por título.

    As avaliações moram no pacote sincronizado de cada conta (perfis[].curtidas)."""
    recentes: list[dict] = []
    por_titulo: dict[str, dict] = {}
    linhas = db.execute(select(DadosDaConta, Usuario).join(Usuario, Usuario.id == DadosDaConta.usuario_id))
    for d, u in linhas:
        try:
            dados = json.loads(d.dados)
        except ValueError:
            continue
        if not isinstance(dados, dict):
            continue
        for p in _perfis_vivos(dados):
            for c in _curtidas_do_perfil(p):
                recentes.append({**c, "usuarioId": u.id, "email": u.email, "nome": u.nome,
                                 "perfil": p["id"], "perfilNome": str(p.get("nome") or "")})
                k = f"{c['tipo']}|{c['titulo'].strip().lower()}|{c['ano']}"
                t = por_titulo.setdefault(k, {"tipo": c["tipo"], "titulo": c["titulo"], "ano": c["ano"],
                                              "nao": 0, "gostei": 0, "amei": 0, "ultimaEm": 0})
                t[c["nota"]] += 1
                t["ultimaEm"] = max(t["ultimaEm"], c["em"])
    recentes.sort(key=lambda x: x["em"], reverse=True)
    titulos = sorted(por_titulo.values(), key=lambda t: (t["gostei"] + t["amei"] + t["nao"], t["ultimaEm"]), reverse=True)
    totais = {n: sum(t[n] for t in titulos) for n in NOTAS}
    return {"recentes": recentes[:limite], "titulos": titulos, "totais": totais, "total": len(recentes)}


# ───────────── Pix: configurações e comprovantes ─────────────

def _ajustes_json(db: Session) -> dict:
    aj = pix.ler_ajustes(db)
    return {"pixTipo": aj["pix_tipo"], "pixChave": aj["pix_chave"], "pixNome": aj["pix_nome"], "pixCidade": aj["pix_cidade"],
            "whatsapp": aj["whatsapp"], "diasDeTeste": pix.dias_de_teste(db), "pixPronto": pix.pix_configurado(aj),
            # Pix automático: o token nunca volta inteiro para o navegador, só o fim dele.
            "mercadoPago": bool(aj["mp_token"]), "mpTokenFim": aj["mp_token"][-6:] if aj["mp_token"] else "",
            "mpTokenInicio": aj["mp_token"].split("-", 1)[0] + "-" if aj["mp_token"] else "",
            "mpSegredoSalvo": bool(aj["mp_segredo"]),
            # Resultado da última conferência no Mercado Pago (vazio = nunca conferido).
            "mpConta": aj["mp_conta"], "mpConferidoEm": int(aj["mp_conferido_em"]) if aj["mp_conferido_em"].isdigit() else None,
            "mpErro": aj["mp_erro"], "mpPublicKey": mercadopago.parece_public_key(aj["mp_token"]),
            "mpTeste": aj["mp_token"].startswith("TEST-"),
            # Exemplo do copia e cola com R$ 1,00 para o super admin testar no app do banco.
            "exemplo": pix.copia_e_cola(aj["pix_chave"], aj["pix_nome"], aj["pix_cidade"], 100, "TESTEOVION")
            if pix.pix_configurado(aj) else ""}


@rotas.get("/ajustes")
def ver_ajustes(_: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    return {"ajustes": _ajustes_json(db)}


@rotas.put("/ajustes")
def salvar_ajustes(d: Ajustes, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    novos: dict[str, str] = {}
    atual = pix.ler_ajustes(db)
    tipo = d.pixTipo if d.pixTipo is not None else atual["pix_tipo"]
    if d.pixChave is not None or d.pixTipo is not None:
        bruta = d.pixChave if d.pixChave is not None else atual["pix_chave"]
        chave = pix.normalizar_chave(tipo, bruta)
        if chave:
            if (erro := pix.conferir_chave(tipo, chave)):
                raise Erro(400, erro, "pix")
        novos["pix_tipo"], novos["pix_chave"] = tipo, chave
    if d.pixNome is not None:
        novos["pix_nome"] = d.pixNome.strip()
    if d.pixCidade is not None:
        novos["pix_cidade"] = d.pixCidade.strip()
    if d.whatsapp is not None:
        novos["whatsapp"] = "".join(ch for ch in d.whatsapp if ch.isdigit())
    if d.diasDeTeste is not None:
        novos["dias_de_teste"] = str(d.diasDeTeste)
    if d.mpToken is not None:
        token = d.mpToken.strip()
        if token and not token.startswith(("APP_USR-", "TEST-")):
            raise Erro(400, "O Access Token do Mercado Pago começa com APP_USR-", "mercadopago")
        if token and mercadopago.parece_public_key(token):
            raise Erro(400, "Isso é a Public Key, não o Access Token. No Mercado Pago, em Credenciais de produção, "
                            "copie o campo Access Token (é bem mais comprido, com números no começo).", "mercadopago")
        novos["mp_token"] = token
        novos.update(_conferir_mp(token) if token else {"mp_conta": "", "mp_conferido_em": "", "mp_erro": ""})
    if d.mpSegredo is not None:
        novos["mp_segredo"] = d.mpSegredo.strip()
    pix.gravar_ajustes(db, novos)
    return {"ajustes": _ajustes_json(db)}


def _conferir_mp(token: str) -> dict[str, str]:
    """Confere o token no Mercado Pago. Token recusado não é salvo; sem resposta, salva e guarda o aviso."""
    try:
        conta = mercadopago.conferir_token(token)
    except mercadopago.TokenRecusado as e:
        raise Erro(400, str(e), "mercadopago") from e
    except mercadopago.FalhaMercadoPago:
        return {"mp_conta": "", "mp_conferido_em": "",
                "mp_erro": "Salvo, mas não deu para falar com o Mercado Pago agora. Use Testar conexão daqui a pouco."}
    nome = " · ".join(x for x in (conta["apelido"], conta["email"]) if x) or f"conta {conta['id']}"
    return {"mp_conta": nome, "mp_conferido_em": str(agora_ms()), "mp_erro": ""}


@rotas.post("/ajustes/mercadopago/testar")
def testar_mercado_pago(_: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    """Confere de novo o token salvo e guarda o resultado (erro inclusive, para a tela mostrar)."""
    token = pix.ler_ajustes(db)["mp_token"]
    if not token:
        raise Erro(400, "O Mercado Pago está desligado", "mercadopago")
    if mercadopago.parece_public_key(token):
        novos = {"mp_conta": "", "mp_conferido_em": "", "mp_erro": "O que está salvo é a Public Key, não o Access Token."}
    else:
        try:
            novos = _conferir_mp(token)
        except Erro as e:
            novos = {"mp_conta": "", "mp_conferido_em": "", "mp_erro": e.detail["mensagem"]}
    pix.gravar_ajustes(db, novos)
    return {"ajustes": _ajustes_json(db)}


@rotas.post("/ajustes/mercadopago/pix-teste")
def pix_de_teste(quem: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    """Cobrança Pix real de R$ 1,00 para o super admin testar o caminho inteiro. Não libera dias para ninguém."""
    token = pix.ler_ajustes(db)["mp_token"]
    if not token:
        raise Erro(400, "Ligue o Mercado Pago primeiro", "mercadopago")
    try:
        c = mercadopago.criar_pix(token, 100, "Ovion teste R$ 1,00", quem.email, f"ovion-teste-{agora_ms()}", None)
    except mercadopago.FalhaMercadoPago as e:
        raise Erro(502, str(e), "mercadopago") from e
    return {"pix": c}


@rotas.get("/ajustes/mercadopago/pix-teste/{pid}")
def situacao_pix_de_teste(pid: str, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    token = pix.ler_ajustes(db)["mp_token"]
    try:
        p = mercadopago.consultar(token, pid)
    except mercadopago.FalhaMercadoPago as e:
        raise Erro(502, str(e), "mercadopago") from e
    if not p["referencia"].startswith("ovion-teste-"):
        raise Erro(404, "Não é um Pix de teste", "mercadopago")
    return {"status": p["status"]}


def _pagamento_adm(p: Pagamento) -> dict:
    from .conta import pagamento_json
    return pagamento_json(p) | {"email": p.usuario.email, "nome": p.usuario.nome, "telefone": p.usuario.telefone,
                                "tamanho": len(p.comprovante or b"")}


@rotas.get("/pagamentos")
def listar_pagamentos(status: str = "", usuarioId: int | None = None, _: Usuario = Depends(super_admin_atual),
                      db: Session = Depends(obter_db)) -> dict:
    consulta = select(Pagamento).order_by(Pagamento.criado_em.desc()).limit(300)
    if status:
        consulta = consulta.where(Pagamento.status == status)
    else:  # Pix automático ainda não pago (ou que venceu) não interessa à lista
        consulta = consulta.where(Pagamento.status.notin_(("aguardando", "expirado")))
    if usuarioId is not None:
        consulta = consulta.where(Pagamento.usuario_id == usuarioId)
    return {"pagamentos": [_pagamento_adm(p) for p in db.scalars(consulta)]}


@rotas.get("/pagamentos/{pid}/comprovante")
def ver_comprovante(pid: int, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> Response:
    p = db.get(Pagamento, pid)
    if p is None or not p.comprovante:
        raise Erro(404, "Comprovante não encontrado", "pagamento")
    return Response(p.comprovante, media_type=p.comprovante_tipo or "application/octet-stream",
                    headers={"cache-control": "private, no-store",
                             "content-disposition": "inline"})


def _pendente(db: Session, pid: int) -> Pagamento:
    p = db.get(Pagamento, pid)
    if p is None:
        raise Erro(404, "Pagamento não encontrado", "pagamento")
    if p.status != "enviado":
        raise Erro(409, "Este comprovante já foi decidido", "decidido")
    return p


@rotas.post("/pagamentos/{pid}/aprovar")
def aprovar(pid: int, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    p = _pendente(db, pid)
    a = aprovar_pagamento(db, p)
    avisos.avisar(p.usuario_id, {"t": "conta"})
    chat.pagamento_decidido(db, p, a.expira_em)
    return {"pagamento": _pagamento_adm(p), "assinatura": assinatura_json(a)}


@rotas.post("/pagamentos/{pid}/recusar")
def recusar(pid: int, d: Recusar, _: Usuario = Depends(super_admin_atual), db: Session = Depends(obter_db)) -> dict:
    p = _pendente(db, pid)
    p.status, p.motivo, p.decidido_em = "recusado", d.motivo.strip(), agora_ms()
    db.commit()
    avisos.avisar(p.usuario_id, {"t": "conta"})
    chat.pagamento_decidido(db, p)
    return {"pagamento": _pagamento_adm(p)}

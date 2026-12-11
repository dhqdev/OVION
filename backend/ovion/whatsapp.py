"""WhatsApp do super admin (Baileys): avisos de comprovante e de cadastro, e liberar acesso por lá.

O servidor sobe a ponte em Node (pasta whatsapp/ na raiz; /app/whatsapp na imagem) como um
processo filho e fala com ela só por 127.0.0.1, com um token sorteado a cada subida. A sessão
do WhatsApp (o pareamento pelo QR code) fica em /data/whatsapp, no mesmo volume do banco.

Os avisos saem em segundo plano: se o WhatsApp não estiver conectado, nada trava nem falha
para o cliente; o painel continua sendo o caminho de sempre.
"""
from __future__ import annotations

import asyncio
import base64
import logging
import os
import re
import secrets
import shutil
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import select

from . import db as banco
from . import pix
from .modelos import Pagamento, Usuario

log = logging.getLogger("ovion.whatsapp")

PORTA = int(os.getenv("OVION_ZAP_PORTA", "8091") or 8091)
PORTA_APP = int(os.getenv("OVION_PORTA_INTERNA", "8000") or 8000)

_token = ""
_processo: asyncio.subprocess.Process | None = None
_vigia: asyncio.Task | None = None
_tarefas: set[asyncio.Task] = set()


# ───────────── onde está cada coisa ─────────────

def ligado() -> bool:
    return os.getenv("OVION_WHATSAPP", "1").strip().lower() not in {"0", "false", "nao", "não", "off"}


def pasta_ponte() -> Path | None:
    """A pasta da ponte em Node, já com as dependências instaladas."""
    candidatas = [os.getenv("OVION_ZAP_DIR", "")] + [str(Path(__file__).resolve().parents[i] / "whatsapp") for i in (1, 2)]
    for c in candidatas:
        if c and (Path(c) / "index.mjs").is_file() and (Path(c) / "node_modules").is_dir():
            return Path(c)
    return None


def pasta_sessao() -> str:
    if (v := os.getenv("OVION_ZAP_PASTA", "").strip()):
        return v
    return "/data/whatsapp" if Path("/data").is_dir() and os.access("/data", os.W_OK) else str(Path("data/whatsapp").resolve())


def disponivel() -> bool:
    return ligado() and bool(shutil.which("node")) and pasta_ponte() is not None


# ───────────── o processo da ponte ─────────────

async def _rodar_ponte() -> None:
    global _processo
    espera = 2
    while True:
        node, pasta = shutil.which("node"), pasta_ponte()
        if not node or pasta is None:
            return
        env = {**os.environ, "OVION_ZAP_TOKEN": _token, "OVION_ZAP_PORTA": str(PORTA),
               "OVION_ZAP_PASTA": pasta_sessao(),
               "OVION_ZAP_RETORNO": f"http://127.0.0.1:{PORTA_APP}/api/whatsapp/interno/mensagem"}
        inicio = asyncio.get_running_loop().time()
        try:
            _processo = await asyncio.create_subprocess_exec(node, str(pasta / "index.mjs"), cwd=str(pasta), env=env)
            codigo = await _processo.wait()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001
            log.exception("Não consegui subir a ponte do WhatsApp")
            codigo = -1
        _processo = None
        # Ficou de pé um tempo: volta a esperar pouco. Caindo direto: espera cada vez mais (até 5 min).
        espera = 2 if asyncio.get_running_loop().time() - inicio > 120 else min(espera * 2, 300)
        log.warning("A ponte do WhatsApp parou (código %s); subo de novo em %d s", codigo, espera)
        await asyncio.sleep(espera)


def iniciar() -> None:
    """Chamado ao subir o servidor."""
    global _token, _vigia
    if not disponivel():
        if ligado():
            log.info("WhatsApp indisponível neste servidor (sem Node ou sem a pasta whatsapp/ instalada).")
        return
    _token = secrets.token_urlsafe(32)
    _vigia = asyncio.get_running_loop().create_task(_rodar_ponte())


async def parar() -> None:
    global _vigia
    if _vigia:
        _vigia.cancel()
        _vigia = None
    p = _processo
    if p and p.returncode is None:
        p.terminate()
        try:
            await asyncio.wait_for(p.wait(), 5)
        except (asyncio.TimeoutError, ProcessLookupError):
            p.kill()


def token_confere(t: str) -> bool:
    return bool(_token) and secrets.compare_digest(t or "", _token)


async def _pedir(metodo: str, caminho: str, corpo: dict | None = None, tempo: float = 15) -> dict:
    if not _token:
        raise RuntimeError("WhatsApp indisponível neste servidor")
    async with httpx.AsyncClient(timeout=tempo) as c:
        r = await c.request(metodo, f"http://127.0.0.1:{PORTA}{caminho}", json=corpo,
                            headers={"x-ovion-token": _token})
    j = r.json() if r.content else {}
    if r.status_code >= 400:
        raise RuntimeError(j.get("mensagem") or j.get("erro") or f"HTTP {r.status_code}")
    return j


async def estado() -> dict:
    if not disponivel() or not _token:
        return {"estado": "indisponivel", "qrSvg": "", "erro": "", "numero": "", "nome": ""}
    try:
        return await _pedir("GET", "/estado", tempo=5)
    except Exception:  # noqa: BLE001
        return {"estado": "iniciando", "qrSvg": "", "erro": "", "numero": "", "nome": ""}


async def conectar() -> dict:
    return await _pedir("POST", "/conectar", tempo=30)


async def desconectar() -> dict:
    return await _pedir("POST", "/desconectar", tempo=30)


async def enviar(texto: str, para: str = "", arquivo: bytes | None = None, tipo: str = "", nome_arquivo: str = "") -> str:
    """Manda para `para` (número) ou, vazio, para o próprio número conectado. Devolve o id da mensagem."""
    corpo: dict[str, Any] = {"para": para or "eu", "texto": texto}
    if arquivo:
        corpo |= {"arquivo": base64.b64encode(arquivo).decode(), "tipo": tipo, "nomeArquivo": nome_arquivo}
    return str((await _pedir("POST", "/enviar", corpo, tempo=60)).get("id", ""))


# ───────────── configurações (painel) ─────────────

def numero_br(n: str) -> str:
    """Só dígitos, com 55 na frente quando vier só DDD + número."""
    d = re.sub(r"\D", "", n or "")
    if len(d) in (10, 11):
        d = "55" + d
    return d


def _mesmo_numero(a: str, b: str) -> bool:
    """Compara dois números do Brasil com ou sem o 9 da frente (o WhatsApp às vezes usa sem)."""
    a, b = numero_br(a), numero_br(b)
    if not a or not b:
        return False
    if a == b:
        return True
    tira9 = lambda n: n[:4] + n[5:] if n.startswith("55") and len(n) == 13 and n[4] == "9" else n  # noqa: E731
    return tira9(a) == tira9(b)


def destinos(aj: dict[str, str]) -> list[str]:
    """Números que recebem os avisos. Vazio: o próprio número conectado (chat "Mensagem para mim")."""
    return [numero_br(x) for x in re.split(r"[,;\s]+", aj.get("zap_destino", "")) if numero_br(x)]


def config_json(aj: dict[str, str]) -> dict:
    return {"destino": aj.get("zap_destino", ""), "avisarComprovante": aj.get("zap_comprovante", "1") == "1",
            "avisarCadastro": aj.get("zap_cadastro", "1") == "1", "avisarChat": aj.get("zap_chat", "1") == "1"}


# ───────────── avisos ─────────────

def _quando(ms: int | None) -> str:
    if not ms:
        return "—"
    return datetime.fromtimestamp(ms / 1000).strftime("%d/%m/%Y às %H:%M")


def _reais(centavos: int) -> str:
    return "R$ " + f"{(centavos or 0) / 100:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def disparar(coro) -> None:
    """Roda em segundo plano sem segurar a resposta do cliente."""
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        coro.close()
        return
    t = loop.create_task(coro)
    _tarefas.add(t)
    t.add_done_callback(_tarefas.discard)


async def _mandar_para_todos(texto: str, aj: dict[str, str], **kw) -> list[str]:
    """Manda para cada destino; se o WhatsApp estiver reconectando, tenta de novo por alguns minutos."""
    ids = []
    for para in destinos(aj) or [""]:
        for espera in (0, 20, 60, 180, 600):
            await asyncio.sleep(espera)
            try:
                ids.append(await enviar(texto, para, **kw))
                break
            except Exception as e:  # noqa: BLE001
                log.warning("Aviso no WhatsApp não saiu (%s): %s", para or "próprio número", e)
                if (await estado())["estado"] in ("desligado", "indisponivel"):
                    break  # ninguém pareou o WhatsApp: não adianta insistir
    return ids


def texto_comprovante(p: Pagamento) -> str:
    u = p.usuario
    linhas = [f"🧾 *Novo comprovante de Pix* (nº {p.id})", "",
              f"👤 *{u.nome or u.email}*"]
    if u.nome:
        linhas.append(f"✉️ {u.email}")
    if u.telefone:
        linhas.append(f"📱 {u.telefone}")
    linhas += [f"💳 {p.plano.nome if p.plano else 'Plano'} · {_reais(p.valor_centavos)} · +{p.dias} dias",
               f"🕒 Pagou e enviou em {_quando(p.criado_em)}"]
    if p.mensagem:
        linhas.append(f"💬 “{p.mensagem}”")
    linhas += ["", f"Para *liberar +{p.dias} dias*, responda esta mensagem com *ok* (ou mande *liberar {p.id}*).",
               f"Para recusar: *recusar {p.id} motivo*."]
    return "\n".join(linhas)


async def _avisar_comprovante(pid: int) -> None:
    def carregar():
        s = banco.sessao()
        try:
            aj = pix.ler_ajustes(s)
            p = s.get(Pagamento, pid)
            if p is None or aj.get("zap_comprovante", "1") != "1":
                return None
            return texto_comprovante(p), bytes(p.comprovante or b""), p.comprovante_tipo, p.comprovante_nome, aj
        finally:
            s.close()
    dados = await asyncio.to_thread(carregar)
    if not dados:
        return
    texto, arquivo, tipo, nome, aj = dados
    ext = {"application/pdf": ".pdf", "image/png": ".png", "image/webp": ".webp"}.get(tipo, ".jpg")
    ids = await _mandar_para_todos(texto, aj, arquivo=arquivo or None, tipo=tipo,
                                   nome_arquivo=nome or f"comprovante-{pid}{ext}")
    if ids:
        def gravar():
            s = banco.sessao()
            try:
                p = s.get(Pagamento, pid)
                if p is not None:
                    p.zap_msg_id = ",".join(i for i in ids if i)[:200]
                    s.commit()
            finally:
                s.close()
        await asyncio.to_thread(gravar)


def avisar_comprovante(pid: int) -> None:
    if _token:
        disparar(_avisar_comprovante(pid))


async def _avisar_cadastro(uid: int) -> None:
    def carregar():
        s = banco.sessao()
        try:
            aj = pix.ler_ajustes(s)
            u = s.get(Usuario, uid)
            if u is None or aj.get("zap_cadastro", "1") != "1":
                return None
            dias = pix.dias_de_teste(s)
            total = s.query(Usuario).count()
            linhas = ["🎉 *Novo cadastro no Ovion*", "", f"👤 *{u.nome or 'Sem nome'}*", f"✉️ {u.email}"]
            if u.telefone:
                linhas.append(f"📱 {u.telefone}")
            linhas.append(f"🕒 {_quando(u.criado_em)}")
            linhas.append(f"🎁 Teste grátis: {dias} dia{'s' if dias != 1 else ''}" if dias else "🔒 Sem teste grátis: espera o pagamento")
            linhas.append(f"👥 Agora são {total} contas")
            return "\n".join(linhas), aj
        finally:
            s.close()
    dados = await asyncio.to_thread(carregar)
    if dados:
        await _mandar_para_todos(*dados)


def avisar_cadastro(uid: int) -> None:
    if _token:
        disparar(_avisar_cadastro(uid))


async def _avisar_chat(uid: int, texto: str) -> None:
    def carregar():
        s = banco.sessao()
        try:
            aj = pix.ler_ajustes(s)
            u = s.get(Usuario, uid)
            if u is None or aj.get("zap_chat", "1") != "1":
                return None
            return (f"💬 *Mensagem nova no chat do Ovion*\n\n👤 *{u.nome or u.email}*\n“{texto[:300]}”\n\n"
                    "Responda pelo painel, aba Mensagens."), aj
        finally:
            s.close()
    dados = await asyncio.to_thread(carregar)
    if dados:
        await _mandar_para_todos(*dados)


def avisar_chat(uid: int, texto: str) -> bool:
    """Mensagem nova de cliente com o painel fechado. True se o aviso saiu para a fila."""
    if not _token:
        return False
    disparar(_avisar_chat(uid, texto))
    return True


# ───────────── comandos que chegam pelo WhatsApp ─────────────

AJUDA = ("🤖 *Comandos do Ovion*\n\n"
         "• Responda o aviso do comprovante com *ok* para liberar\n"
         "• *liberar 12*: aprova o comprovante nº 12 (soma os dias do plano)\n"
         "• *liberar 12 30*: aprova somando 30 dias\n"
         "• *recusar 12 motivo*: recusa o comprovante nº 12\n"
         "• *pendentes*: comprovantes esperando você")

_APROVAR = {"ok", "sim", "liberar", "libera", "aprovar", "aprova", "✅", "👍"}
_RECUSAR = {"recusar", "recusa"}


def autorizado(de: str, chat_proprio: bool, aj: dict[str, str]) -> bool:
    if chat_proprio:
        return True
    return any(_mesmo_numero(de, n) for n in destinos(aj))


def tratar_comando(s, de: str, chat_proprio: bool, texto: str, citada: str) -> str | None:
    """Devolve a resposta para mandar no WhatsApp, ou None para ficar quieto."""
    from .servicos import aprovar_pagamento  # evita import circular
    aj = pix.ler_ajustes(s)
    if not autorizado(de, chat_proprio, aj):
        return None
    t = (texto or "").strip()
    partes = t.split()
    if not partes:
        return None
    palavra = partes[0].lower().rstrip(".,!:")
    dias_extra = None
    if palavra.startswith("+") and palavra[1:].isdigit():  # "+30" respondendo o aviso
        dias_extra, palavra = int(palavra[1:]), "liberar"

    if palavra in {"ajuda", "menu", "comandos"}:
        return AJUDA

    if palavra == "pendentes":
        lista = s.scalars(select(Pagamento).where(Pagamento.status == "enviado").order_by(Pagamento.criado_em)).all()
        if not lista:
            return "Nenhum comprovante esperando. 👌"
        linhas = [f"⏳ *{len(lista)} comprovante(s) esperando:*", ""]
        for p in lista[:20]:
            linhas.append(f"nº {p.id} · {p.usuario.nome or p.usuario.email} · {_reais(p.valor_centavos)} · {_quando(p.criado_em)}")
        linhas += ["", "Mande *liberar nº* ou *recusar nº motivo*."]
        return "\n".join(linhas)

    if palavra not in _APROVAR and palavra not in _RECUSAR:
        return None

    # Qual comprovante: o número escrito ou o aviso que foi respondido.
    pid = None
    resto = partes[1:]
    if resto and resto[0].lstrip("nº#").isdigit():
        pid = int(resto[0].lstrip("nº#"))
        resto = resto[1:]
    elif citada:
        p = s.scalars(select(Pagamento).where(Pagamento.zap_msg_id.contains(citada))).first()
        pid = p.id if p else None
    if pid is None:
        if citada:
            return "Não achei o comprovante desta mensagem. Mande *pendentes* para ver os números."
        return None  # "ok" solto no chat: não é com a gente

    p = s.get(Pagamento, pid)
    if p is None:
        return f"Não existe comprovante nº {pid}."
    nome = p.usuario.nome or p.usuario.email
    if p.status != "enviado":
        return f"O comprovante nº {pid} de {nome} já foi {'aprovado' if p.status == 'aprovado' else 'recusado'}."

    if palavra in _RECUSAR:
        from .db import agora_ms
        p.status, p.motivo, p.decidido_em = "recusado", " ".join(resto)[:300], agora_ms()
        s.commit()
        from . import avisos, chat
        avisos.avisar(p.usuario_id, {"t": "conta"})
        chat.pagamento_decidido(s, p)
        return f"❌ Recusado o comprovante nº {pid} de {nome}." + (f"\nMotivo: {p.motivo}" if p.motivo else "")

    if resto and resto[0].isdigit():
        dias_extra = int(resto[0])
    if dias_extra is not None and 1 <= dias_extra <= 3650:
        p.dias = dias_extra
    a = aprovar_pagamento(s, p)
    from . import avisos, chat
    avisos.avisar(p.usuario_id, {"t": "conta"})
    chat.pagamento_decidido(s, p, a.expira_em)
    ate = datetime.fromtimestamp(a.expira_em / 1000).strftime("%d/%m/%Y") if a.expira_em else "sem vencimento"
    return f"✔️ Liberado! {nome} ganhou +{p.dias} dias.\nAcesso válido até {ate}."

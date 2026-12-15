"""Arquivamento de mídia autorizada no Telegram e menu de catálogo do bot.

A Bot API não permite listar o histórico do canal. Por isso o OVION mantém
um índice no banco e usa message_id/file_id para resolver cada conteúdo.
A primeira versão aceita arquivos MP4 progressivos; HLS precisa ser remuxado
para um arquivo antes de entrar nesta fila.
"""
from __future__ import annotations

import asyncio
import hashlib
import unicodedata
import ipaddress
import logging
import os
import socket
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from sqlalchemy import select, func, update

from . import config as cfg
from .db import sessao, agora_ms
from .modelos import Ajuste, TelegramArquivo

log = logging.getLogger("ovion.telegram")
_CLIENTE: httpx.AsyncClient | None = None
_OFFSET = 0
_LIMITE_BYTES = int(os.getenv("OVION_TELEGRAM_MAX_BYTES", str(2 * 1024**3)))


def gerar_id_conteudo(titulo: str, categoria: str, temporada: int = 0, episodio: int = 0,
                      informado: str | None = None) -> str:
    """Gera chave estável quando o catálogo de origem não fornece um ID."""
    if informado and informado.strip():
        return informado.strip()
    normal = unicodedata.normalize("NFKD", titulo).encode("ascii", "ignore").decode().casefold()
    identidade = "|".join((normal.strip(), categoria.casefold().strip(), str(temporada), str(episodio)))
    digest = hashlib.sha256(identidade.encode("utf-8")).hexdigest()[:20]
    prefixo = "SER" if temporada or episodio or "série" in categoria.casefold() or "serie" in categoria.casefold() else "MOV"
    return f"{prefixo}-{digest}"


def configurado() -> bool:
    return bool(cfg.config.telegram_bot_token and cfg.config.telegram_channel_id)


def _api(metodo: str) -> str:
    return f"{cfg.config.telegram_local_api}/bot{cfg.config.telegram_bot_token}/{metodo}"


def _cliente() -> httpx.AsyncClient:
    global _CLIENTE
    if _CLIENTE is None:
        _CLIENTE = httpx.AsyncClient(timeout=httpx.Timeout(30, read=180), follow_redirects=False)
    return _CLIENTE


async def fechar() -> None:
    global _CLIENTE
    if _CLIENTE:
        await _CLIENTE.aclose()
        _CLIENTE = None


def _url_publica(url: str) -> bool:
    try:
        p = urlsplit(url)
        if p.scheme != "https" or not p.hostname or p.username or p.password:
            return False
        ips = [ipaddress.ip_address(x[4][0]) for x in socket.getaddrinfo(p.hostname, p.port or 443, type=socket.SOCK_STREAM)]
        return bool(ips) and all(ip.is_global for ip in ips)
    except (ValueError, OSError):
        return False


async def bot(metodo: str, dados: dict | None = None) -> dict:
    if not cfg.config.telegram_bot_token:
        raise RuntimeError("Configure OVION_TELEGRAM_BOT_TOKEN.")
    r = await _cliente().post(_api(metodo), json=dados or {})
    r.raise_for_status()
    corpo = r.json()
    if not corpo.get("ok"):
        raise RuntimeError(str(corpo.get("description") or "Telegram recusou a operação")[:300])
    return corpo.get("result") or {}


def _remux_hls(url: str, destino: Path, limite: int) -> int:
    """Converte uma playlist HLS autorizada em MP4 sem recodificação."""
    try:
        import av
    except ImportError as exc:  # pragma: no cover - a dependência é obrigatória no Docker
        raise RuntimeError("PyAV não está instalado; não é possível arquivar HLS.") from exc
    entrada = None
    saida = None
    try:
        entrada = av.open(url, mode="r", options={"user_agent": "OVION-Media-Archive/1.0"})
        saida = av.open(str(destino), mode="w", format="mp4", options={"movflags": "+faststart"})
        mapa = {}
        for stream in entrada.streams:
            if stream.type not in {"video", "audio", "subtitle"}:
                continue
            try:
                mapa[stream.index] = saida.add_stream_from_template(stream)
            except Exception:
                if stream.type in {"video", "audio"}:
                    raise
        if not mapa:
            raise RuntimeError("A playlist HLS não contém faixas de áudio ou vídeo compatíveis.")
        for packet in entrada.demux():
            if packet.stream.index not in mapa or packet.size <= 0:
                continue
            packet.stream = mapa[packet.stream.index]
            saida.mux(packet)
            try:
                tamanho = destino.stat().st_size
            except OSError:
                tamanho = 0
            if tamanho > limite:
                raise RuntimeError(f"Arquivo excede o limite configurado ({limite // 1024**2} MB).")
        saida.close()
        saida = None
        tamanho = destino.stat().st_size
        if tamanho <= 0:
            raise RuntimeError("A origem HLS não produziu um arquivo de vídeo.")
        return tamanho
    except Exception as exc:
        if isinstance(exc, RuntimeError):
            raise
        raise RuntimeError(f"Não foi possível remuxar a playlist HLS: {str(exc)[:300]}") from exc
    finally:
        if entrada is not None:
            entrada.close()
        if saida is not None:
            saida.close()


async def _processar(id_: int) -> None:
    db = sessao()
    arquivo = None
    try:
        reivindicado = db.execute(
            update(TelegramArquivo)
            .where(TelegramArquivo.id == id_, TelegramArquivo.status == "pendente")
            .values(status="baixando", erro="", atualizado_em=agora_ms())
        )
        db.commit()
        if reivindicado.rowcount != 1:
            return
        item = db.get(TelegramArquivo, id_)
        if not item:
            return
        url = item.origem_url
        if not _url_publica(url):
            raise RuntimeError("A origem precisa ser HTTPS pública; endereços privados não são aceitos.")
        p = urlsplit(url)
        fd, nome = tempfile.mkstemp(prefix="ovion-telegram-", suffix=".mp4")
        os.close(fd)
        arquivo = Path(nome)
        limite = min(_LIMITE_BYTES, 2 * 1024**3 if cfg.config.telegram_local_api != "https://api.telegram.org" else 50 * 1024**2)
        if p.path.lower().endswith((".m3u8", ".m3u")):
            # PyAV usa as bibliotecas FFmpeg já incluídas na dependência `av`.
            # Faz remux (sem recodificar) para um MP4 progressivo que o Telegram
            # e os players suportem. O processamento roda fora do event loop.
            total = await asyncio.to_thread(_remux_hls, url, arquivo, limite)
        else:
            total = 0
            async with _cliente().stream("GET", url, headers={"user-agent": "OVION-Media-Archive/1.0"}) as resp:
                resp.raise_for_status()
                tipo = resp.headers.get("content-type", "").lower()
                if "text/" in tipo or "mpegurl" in tipo or "json" in tipo:
                    raise RuntimeError("A origem não retornou um arquivo de vídeo.")
                with arquivo.open("wb") as f:
                    async for bloco in resp.aiter_bytes(1024 * 1024):
                        total += len(bloco)
                        if total > limite:
                            raise RuntimeError(f"Arquivo excede o limite configurado ({limite // 1024**2} MB).")
                        f.write(bloco)
        item = db.get(TelegramArquivo, id_)
        item.status = "enviando"
        item.tamanho_bytes = total
        item.atualizado_em = agora_ms()
        db.commit()
        dados = {"chat_id": cfg.config.telegram_channel_id, "caption": item.titulo[:900],
                 "supports_streaming": True}
        with arquivo.open("rb") as f:
            resposta = await _cliente().post(
                _api("sendVideo"), data=dados,
                files={"video": (arquivo.name, f, "video/mp4")},
                timeout=httpx.Timeout(60, read=600),
            )
        resposta.raise_for_status()
        corpo = resposta.json()
        if not corpo.get("ok"):
            raise RuntimeError(str(corpo.get("description") or "Falha ao enviar para o Telegram")[:300])
        msg = corpo["result"]
        video = msg.get("video") or msg.get("document") or {}
        item = db.get(TelegramArquivo, id_)
        item.telegram_file_id = str(video.get("file_id") or "")
        item.telegram_message_id = int(msg["message_id"])
        item.tamanho_bytes = int(video.get("file_size") or total)
        item.status = "concluido"
        item.atualizado_em = agora_ms()
        item.erro = ""
        db.commit()
        log.info("Mídia arquivada no Telegram: %s (%s bytes)", item.conteudo_id, item.tamanho_bytes)
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        item = db.get(TelegramArquivo, id_)
        if item:
            item.status = "falhou"
            item.erro = str(exc)[:1000]
            item.atualizado_em = agora_ms()
            db.commit()
        log.warning("Falha no arquivamento Telegram #%s: %s", id_, exc)
    finally:
        if arquivo:
            try:
                arquivo.unlink(missing_ok=True)
            except OSError:
                pass
        db.close()


async def fila() -> None:
    """Worker persistente: uma tarefa por vez, sem bloquear a reprodução do cliente."""
    while True:
        db = sessao()
        try:
            agora = agora_ms()
            limite = agora - 6 * 60 * 60_000
            # Recupera tarefas deixadas em estado intermediário por reinício abrupto.
            antigas = db.scalars(select(TelegramArquivo).where(
                TelegramArquivo.status.in_(["baixando", "enviando"]),
                TelegramArquivo.atualizado_em < limite,
            )).all()
            for antiga in antigas:
                antiga.status = "pendente"
                antiga.atualizado_em = agora
            if antigas:
                db.commit()
            pendente = db.scalar(select(TelegramArquivo.id).where(
                TelegramArquivo.status == "pendente").order_by(TelegramArquivo.criado_em).limit(1))
        finally:
            db.close()
        if pendente and configurado():
            await _processar(pendente)
        else:
            await asyncio.sleep(5)


async def _menu(chat_id: int, texto: str, botoes: list[list[dict]]) -> None:
    await bot("sendMessage", {"chat_id": chat_id, "text": texto, "reply_markup": {"inline_keyboard": botoes}})


async def _callback(query: dict) -> None:
    data = str(query.get("data") or "")
    chat_id = query.get("message", {}).get("chat", {}).get("id")
    if not chat_id:
        return
    await bot("answerCallbackQuery", {"callback_query_id": query["id"]})
    db = sessao()
    try:
        if data == "catalogo":
            cats = list(db.scalars(select(TelegramArquivo.categoria).where(
                TelegramArquivo.status == "concluido").distinct().order_by(TelegramArquivo.categoria)))
            botoes = [[{"text": c[:55], "callback_data": f"cat:{i}"}] for i, c in enumerate(cats)]
            await _menu(chat_id, "🎬 Catálogo OVION\\nEscolha uma categoria:", botoes or [[{"text": "Catálogo vazio", "callback_data": "catalogo"}]])
        elif data.startswith("cat:"):
            partes = data.split(":")
            if len(partes) not in (2, 3) or not partes[1].isdigit() or (len(partes) == 3 and not partes[2].isdigit()):
                return
            cats = list(db.scalars(select(TelegramArquivo.categoria).where(
                TelegramArquivo.status == "concluido").distinct().order_by(TelegramArquivo.categoria)))
            indice = int(partes[1])
            pagina = int(partes[2]) if len(partes) == 3 else 0
            if indice >= len(cats):
                await _menu(chat_id, "A lista mudou. Abra o catálogo novamente.", [[{"text": "Atualizar", "callback_data": "catalogo"}]])
                return
            cat = cats[indice]
            total_cat = db.scalar(select(func.count()).select_from(TelegramArquivo).where(
                TelegramArquivo.status == "concluido", TelegramArquivo.categoria == cat)) or 0
            itens = list(db.scalars(select(TelegramArquivo).where(
                TelegramArquivo.status == "concluido", TelegramArquivo.categoria == cat)
                .order_by(TelegramArquivo.titulo).offset(pagina * 30).limit(30)))
            botoes = [[{"text": (x.titulo[:55] or x.conteudo_id),
                        "callback_data": f"ver:{x.id}"}] for x in itens]
            navegacao = []
            if pagina > 0:
                navegacao.append({"text": "⬅ Anterior", "callback_data": f"cat:{indice}:{pagina - 1}"})
            if (pagina + 1) * 30 < total_cat:
                navegacao.append({"text": "Próxima ➡", "callback_data": f"cat:{indice}:{pagina + 1}"})
            if navegacao:
                botoes.append(navegacao)
            botoes.append([{"text": "⬅ Categorias", "callback_data": "catalogo"}])
            await _menu(chat_id, f"📂 {cat}\\nPágina {pagina + 1} · {total_cat} títulos:", botoes)
        elif data.startswith("ver:") and data[4:].isdigit():
            item = db.get(TelegramArquivo, int(data[4:]))
            if item and item.status == "concluido" and item.telegram_message_id:
                await bot("forwardMessage", {"chat_id": chat_id, "from_chat_id": cfg.config.telegram_channel_id,
                                             "message_id": item.telegram_message_id})
            else:
                await _menu(chat_id, "Este vídeo não está disponível no arquivo.", [[{"text": "Voltar", "callback_data": "catalogo"}]])
    finally:
        db.close()


async def menu_bot() -> None:
    """Long polling para /start e navegação por categorias. Use apenas sem webhook configurado."""
    global _OFFSET
    if not cfg.config.telegram_bot_token:
        return
    while True:
        try:
            atualizacoes = await bot("getUpdates", {"offset": _OFFSET, "timeout": 25,
                                                     "allowed_updates": ["message", "callback_query"]})
            for u in atualizacoes:
                _OFFSET = max(_OFFSET, int(u["update_id"]) + 1)
                if "callback_query" in u:
                    await _callback(u["callback_query"])
                else:
                    m = u.get("message") or {}
                    texto = str(m.get("text") or "")
                    chat_id = (m.get("chat") or {}).get("id")
                    if chat_id and texto.split("@", 1)[0] in {"/start", "/catalogo", "/menu"}:
                        await _menu(chat_id, "Bem-vindo ao catálogo OVION. Escolha uma opção:",
                                    [[{"text": "🎬 Ver catálogo", "callback_data": "catalogo"}]])
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            log.warning("Menu do bot Telegram: %s", exc)
            await asyncio.sleep(8)


def resumo(db) -> dict:
    total = db.scalar(select(func.count()).select_from(TelegramArquivo)) or 0
    concluidos = db.scalar(select(func.count()).select_from(TelegramArquivo).where(TelegramArquivo.status == "concluido")) or 0
    pendentes = db.scalar(select(func.count()).select_from(TelegramArquivo).where(TelegramArquivo.status.in_(["pendente", "baixando", "enviando"]))) or 0
    falhas = db.scalar(select(func.count()).select_from(TelegramArquivo).where(TelegramArquivo.status == "falhou")) or 0
    itens = list(db.scalars(select(TelegramArquivo).order_by(TelegramArquivo.atualizado_em.desc()).limit(100)))
    return {"configurado": configurado(), "botConfigurado": bool(cfg.config.telegram_bot_token),
            "canalConfigurado": bool(cfg.config.telegram_channel_id),
            "dominiosPermitidosConfigurados": bool(cfg.config.telegram_allowed_hosts),
            "total": total,
            "concluidos": concluidos, "pendentes": pendentes, "falhas": falhas,
            "itens": [{"id": x.id, "conteudoId": x.conteudo_id, "titulo": x.titulo, "categoria": x.categoria,
                       "status": x.status, "tamanhoBytes": x.tamanho_bytes, "erro": x.erro,
                       "telegramMessageId": x.telegram_message_id, "atualizadoEm": x.atualizado_em} for x in itens]}

"""Arquivamento de mídia autorizada no Telegram e menu de catálogo do bot.

A Bot API não permite listar o histórico do canal. Por isso o OVION mantém
um índice no banco e usa message_id/file_id para resolver cada conteúdo.
Aceita MP4 progressivo e HLS (remuxado para MP4), por http ou https, seguindo
redirecionamentos. Os servidores da lista de filmes do servidor entram sozinhos na lista
de hosts permitidos (hosts_permitidos).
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
from urllib.parse import urljoin, urlsplit

import httpx
from sqlalchemy import select, func, update

from . import config as cfg
from .db import sessao, agora_ms
from .modelos import Ajuste, TelegramArquivo

log = logging.getLogger("ovion.telegram")
_CLIENTE: httpx.AsyncClient | None = None
_OFFSET = 0
_LIMITE_BYTES = int(os.getenv("OVION_TELEGRAM_MAX_BYTES", str(2 * 1024**3)))
# Servidor IPTV costuma recusar quem não parece um navegador: o download usa o mesmo agente do proxy.
_AGENTE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
_MAX_REDIRECIONAMENTOS = 5
# Servidores das linhas "base:" da lista de filmes do servidor (OVION_LISTA_FILMES): (quando leu, hosts).
_HOSTS_DA_LISTA: tuple[float, set[str]] = (0.0, set())
_VALIDADE_HOSTS = 30 * 60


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
    """http ou https, sem usuário/senha na URL e só para IPs públicos (nada da rede interna)."""
    try:
        p = urlsplit(url)
        if p.scheme not in ("http", "https") or not p.hostname or p.username or p.password:
            return False
        porta = p.port or (443 if p.scheme == "https" else 80)
        ips = [ipaddress.ip_address(x[4][0]) for x in socket.getaddrinfo(p.hostname, porta, type=socket.SOCK_STREAM)]
        return bool(ips) and all(ip.is_global for ip in ips)
    except (ValueError, OSError):
        return False


def hosts_da_lista(texto: str) -> set[str]:
    """Hosts das linhas "base: N endereço" do indice.txt (os desativados, *.invalid, ficam de fora)."""
    hosts: set[str] = set()
    for linha in texto.splitlines():
        if not linha.startswith("base:"):
            continue
        partes = linha[len("base:"):].split()
        if len(partes) < 2:
            continue
        host = (urlsplit(partes[1]).hostname or "").lower()
        if host and not host.endswith(".invalid"):
            hosts.add(host)
    return hosts


async def hosts_permitidos() -> set[str]:
    """OVION_TELEGRAM_ALLOWED_HOSTS mais os servidores da lista de filmes do servidor.

    Só a lista do servidor entra (não a que cada cliente põe em Ajustes): assim ninguém faz o
    servidor baixar um endereço qualquer. A lista é relida a cada 30 min; se não der para ler,
    os hosts da última leitura continuam valendo e tenta de novo em 5 min.
    """
    global _HOSTS_DA_LISTA
    fixos = set(cfg.config.telegram_allowed_hosts)
    lido_em, hosts = _HOSTS_DA_LISTA
    if time.time() - lido_em < _VALIDADE_HOSTS:
        return fixos | hosts
    base = cfg.config.lista_filmes.strip()
    proxima = time.time()
    if base.startswith(("http://", "https://")):
        base = base if base.endswith("/") else base + "/"
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(20, connect=10), follow_redirects=True) as c:
                r = await c.get(base + "indice.txt", params={"v": str(int(time.time() // 300))})
                r.raise_for_status()
            novos = hosts_da_lista(r.text)
            if novos:
                hosts = novos
        except httpx.HTTPError as exc:
            log.warning("telegram: não deu para ler os servidores da lista de filmes (%s)", exc)
            proxima = time.time() - _VALIDADE_HOSTS + 5 * 60
    _HOSTS_DA_LISTA = (proxima, hosts)
    return fixos | hosts


def host_permitido(url: str, permitidos: set[str]) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return bool(host) and any(host == d or host.endswith("." + d) for d in permitidos)


def _eh_hls(url: str) -> bool:
    return urlsplit(url).path.lower().endswith((".m3u8", ".m3u"))


def _sem_token(texto: str) -> str:
    token = cfg.config.telegram_bot_token
    return texto.replace(token, "<token>") if token else texto


def _resultado(r: httpx.Response, metodo: str) -> dict:
    """Corpo de uma resposta da Bot API, ou um erro com o motivo que o Telegram deu.

    Nunca usa raise_for_status: a mensagem dele traz a URL, e a URL traz o token do bot
    (que acabaria no painel e no banco).
    """
    try:
        corpo = r.json()
    except ValueError:
        corpo = {}
    if r.is_success and corpo.get("ok"):
        return corpo.get("result") or {}
    motivo = str(corpo.get("description") or f"HTTP {r.status_code}")[:300]
    if r.status_code == 401:
        motivo += (" — o servidor do Telegram recusou o bot: confira o OVION_TELEGRAM_BOT_TOKEN no @BotFather"
                   " e o TELEGRAM_API_ID/TELEGRAM_API_HASH do ovion-telegram (veja os logs dele).")
    raise RuntimeError(f"Telegram {metodo}: {motivo}")


async def bot(metodo: str, dados: dict | None = None) -> dict:
    if not cfg.config.telegram_bot_token:
        raise RuntimeError("Configure OVION_TELEGRAM_BOT_TOKEN.")
    r = await _cliente().post(_api(metodo), json=dados or {})
    return _resultado(r, metodo)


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


async def _baixar(url: str, arquivo: Path, limite: int) -> int:
    """Baixa a origem para `arquivo`, seguindo redirecionamentos (cada salto conferido de novo).

    Servidor IPTV costuma responder /movie/... com um redirecionamento para onde o arquivo está.
    HLS (pela extensão ou pelo content-type) é remuxado para MP4 sem recodificar.
    """
    cabecalhos = {"user-agent": _AGENTE, "accept": "*/*"}
    atual = url
    for _ in range(_MAX_REDIRECIONAMENTOS + 1):
        if not await asyncio.to_thread(_url_publica, atual):
            raise RuntimeError("A origem precisa ser um endereço http(s) público; endereços internos não são aceitos.")
        if _eh_hls(atual):
            # PyAV usa as bibliotecas FFmpeg já incluídas na dependência `av`.
            # Faz remux (sem recodificar) para um MP4 progressivo que o Telegram
            # e os players suportem. O processamento roda fora do event loop.
            return await asyncio.to_thread(_remux_hls, atual, arquivo, limite)
        async with _cliente().stream("GET", atual, headers=cabecalhos) as resp:
            if resp.is_redirect:
                destino = resp.headers.get("location", "").strip()
                if not destino:
                    raise RuntimeError("A origem redirecionou sem dizer para onde.")
                atual = urljoin(atual, destino)
                continue
            resp.raise_for_status()
            tipo = resp.headers.get("content-type", "").lower()
            if "mpegurl" in tipo:
                return await asyncio.to_thread(_remux_hls, atual, arquivo, limite)
            if "text/" in tipo or "json" in tipo:
                raise RuntimeError("A origem não retornou um arquivo de vídeo.")
            total = 0
            with arquivo.open("wb") as f:
                async for bloco in resp.aiter_bytes(1024 * 1024):
                    total += len(bloco)
                    if total > limite:
                        raise RuntimeError(f"Arquivo excede o limite configurado ({limite // 1024**2} MB).")
                    f.write(bloco)
            return total
    raise RuntimeError(f"A origem redirecionou mais de {_MAX_REDIRECIONAMENTOS} vezes.")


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
        fd, nome = tempfile.mkstemp(prefix="ovion-telegram-", suffix=".mp4")
        os.close(fd)
        arquivo = Path(nome)
        limite = min(_LIMITE_BYTES, 2 * 1024**3 if cfg.config.telegram_local_api != "https://api.telegram.org" else 50 * 1024**2)
        total = await _baixar(url, arquivo, limite)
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
        msg = _resultado(resposta, "sendVideo")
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
            item.erro = _sem_token(str(exc))[:1000]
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
            "dominiosPermitidosConfigurados": bool(cfg.config.telegram_allowed_hosts or _HOSTS_DA_LISTA[1]
                                                    or cfg.config.lista_filmes.strip()),
            "total": total,
            "concluidos": concluidos, "pendentes": pendentes, "falhas": falhas,
            "itens": [{"id": x.id, "conteudoId": x.conteudo_id, "titulo": x.titulo, "categoria": x.categoria,
                       "status": x.status, "tamanhoBytes": x.tamanho_bytes, "erro": x.erro,
                       "telegramMessageId": x.telegram_message_id, "atualizadoEm": x.atualizado_em} for x in itens]}

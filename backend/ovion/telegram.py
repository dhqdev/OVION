"""Arquivamento de mídia autorizada no Telegram e menu de catálogo do bot.

Envio e reprodução vão pela conexão direta (telegram_mt, MTProto), sem gravar em disco.
A Bot API (api.telegram.org) fica só para o menu do bot (/start, /catalogo).

A Bot API não permite listar o histórico do canal. Por isso o OVION mantém
um índice no banco e usa message_id/file_id para resolver cada conteúdo.
Aceita arquivos de vídeo (não HLS), por http ou https, seguindo redirecionamentos. Os servidores da lista de filmes do servidor entram sozinhos na lista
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
import time
from urllib.parse import urljoin, urlsplit

import httpx
from sqlalchemy import select, func, update

from . import config as cfg, mp4_rapido, telegram_mt
from .db import sessao, agora_ms
from .modelos import Ajuste, TelegramArquivo

log = logging.getLogger("ovion.telegram")
_CLIENTE: httpx.AsyncClient | None = None
_OFFSET = 0
# Bot no Telegram envia arquivos de até 2 GB (2000 MB).
_LIMITE_BYTES = int(os.getenv("OVION_TELEGRAM_MAX_BYTES", str(2000 * 1024**2)))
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
    return telegram_mt.configurado()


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
    await telegram_mt.fechar()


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


# Progresso dos envios em andamento: id -> (bytes enviados, total). Só em memória.
PROGRESSO: dict[int, tuple[int, int]] = {}

# Ajustes do painel (tabela ajustes): ligar/pausar os envios e a velocidade máxima de envio.
_CHAVE_LIGADO = "telegram_envio_ligado"
_CHAVE_LIMITE = "telegram_envio_limite_mbps"
_CHAVE_OCIOSO = "telegram_envio_so_ocioso"
_AJUSTES: tuple[float, bool, int, bool] = (0.0, True, 0, True)
_ENVIO_ATUAL: asyncio.Task | None = None
_VISTO_ASSISTINDO = -1e9  # time.monotonic() da última vez que alguém estava assistindo
_FOLGA_OCIOSO = float(os.getenv("OVION_TELEGRAM_FOLGA_S", "20"))
# Recusa passageira da origem (conta IPTV ocupada, limite, servidor engasgado): tenta de novo.
_RECUSAS_PASSAGEIRAS = {403, 408, 425, 429, 456, 458, 500, 502, 503, 504, 509, 520, 521, 522, 524}
_ESPERAS_ORIGEM = (5, 15, 30)


def _ler_ajustes() -> tuple[bool, int, bool]:
    global _AJUSTES
    if time.time() - _AJUSTES[0] < 5:
        return _AJUSTES[1], _AJUSTES[2], _AJUSTES[3]
    db = sessao()
    try:
        lig = db.get(Ajuste, _CHAVE_LIGADO)
        lim = db.get(Ajuste, _CHAVE_LIMITE)
        oci = db.get(Ajuste, _CHAVE_OCIOSO)
        ligado = (lig.valor if lig else "1") != "0"
        so_ocioso = (oci.valor if oci else "1") != "0"
        try:
            limite = max(0, int(lim.valor)) if lim else 0
        except ValueError:
            limite = 0
    finally:
        db.close()
    _AJUSTES = (time.time(), ligado, limite, so_ocioso)
    return ligado, limite, so_ocioso


def envio_ligado() -> bool:
    return _ler_ajustes()[0]


def limite_mbps() -> int:
    """Velocidade máxima de envio em megabits por segundo (0 = sem limite)."""
    return _ler_ajustes()[1]


def so_quando_ocioso() -> bool:
    """Enviar só com ninguém assistindo (o padrão): não divide a conta IPTV nem a VM com quem assiste."""
    return _ler_ajustes()[2]


def alguem_assistindo() -> bool:
    """Algum aparelho avisou nos últimos 75 s que está tocando um vídeo (a trava de telas)."""
    from .modelos import Reproducao
    from .servicos import REPRODUCAO_VALE_MS
    db = sessao()
    try:
        return bool(db.scalar(select(func.count()).select_from(Reproducao)
                              .where(Reproducao.vista_em > agora_ms() - REPRODUCAO_VALE_MS)))
    finally:
        db.close()


def ajustar(db, ligado: bool | None = None, limite: int | None = None, so_ocioso: bool | None = None) -> None:
    """Muda os ajustes pelo painel. Desligar interrompe o envio em andamento (ele volta para a fila)."""
    global _AJUSTES
    for chave, valor in ((_CHAVE_LIGADO, None if ligado is None else ("1" if ligado else "0")),
                         (_CHAVE_LIMITE, None if limite is None else str(max(0, int(limite)))),
                         (_CHAVE_OCIOSO, None if so_ocioso is None else ("1" if so_ocioso else "0"))):
        if valor is None:
            continue
        a = db.get(Ajuste, chave)
        if a:
            a.valor = valor
        else:
            db.add(Ajuste(chave=chave, valor=valor))
    db.commit()
    _AJUSTES = (0.0, True, 0, True)
    if ligado is False:
        if _ENVIO_ATUAL is not None and not _ENVIO_ATUAL.done():
            _ENVIO_ATUAL.cancel()
        # Solta a conexão com o Telegram; ela volta sozinha quando ligar de novo.
        try:
            asyncio.get_running_loop().create_task(telegram_mt.fechar())
        except RuntimeError:
            pass


async def _origem_final(url: str) -> str:
    """Segue os redirecionamentos da origem (conferindo cada salto) até o endereço do arquivo."""
    atual = url
    cabecalhos = {"user-agent": _AGENTE, "accept": "*/*", "range": "bytes=0-0"}
    for _ in range(_MAX_REDIRECIONAMENTOS + 1):
        if not await asyncio.to_thread(_url_publica, atual):
            raise RuntimeError("A origem precisa ser um endereço http(s) público; endereços internos não são aceitos.")
        if _eh_hls(atual):
            raise RuntimeError("Origem HLS (.m3u8) não é arquivada: o envio direto, sem disco, precisa de um arquivo de vídeo.")
        resp = await _abrir(atual, cabecalhos, "pedido do vídeo")
        try:
            if resp.is_redirect:
                destino = resp.headers.get("location", "").strip()
                if not destino:
                    raise RuntimeError("A origem redirecionou sem dizer para onde.")
                atual = urljoin(atual, destino)
                continue
            if resp.status_code >= 400:
                raise RuntimeError(f"A origem respondeu HTTP {resp.status_code}.")
            tipo = resp.headers.get("content-type", "").lower()
            if "mpegurl" in tipo:
                raise RuntimeError("Origem HLS (.m3u8) não é arquivada: o envio direto, sem disco, precisa de um arquivo de vídeo.")
            if "text/" in tipo or "json" in tipo:
                raise RuntimeError("A origem não retornou um arquivo de vídeo.")
            return atual
        finally:
            await resp.aclose()
    raise RuntimeError(f"A origem redirecionou mais de {_MAX_REDIRECIONAMENTOS} vezes.")


def _nome_arquivo(titulo: str, url: str) -> str:
    base = unicodedata.normalize("NFKD", titulo).encode("ascii", "ignore").decode()
    base = "".join(ch if ch.isalnum() or ch in " -_" else " " for ch in base).strip() or "video"
    ext = urlsplit(url).path.rsplit(".", 1)[-1].lower()
    return f"{' '.join(base.split())[:80]}.{ext if ext in ('mp4', 'mkv', 'mov', 'm4v', 'avi', 'webm') else 'mp4'}"


class OrigemRecusou(RuntimeError):
    """A origem recusou mesmo depois de esperar e tentar de novo."""


async def _abrir(url: str, cab: dict, descricao: str, timeout: httpx.Timeout | None = None) -> httpx.Response:
    """Abre o pedido à origem só até os cabeçalhos (o corpo fica para quem chamou ler ou fechar).

    Recusa passageira (403, 429, 5xx, falha de rede) espera e tenta de novo: logo depois de alguém
    fechar o filme, a conta IPTV ainda conta as conexões dele por alguns segundos.
    """
    tentativas = (0, *_ESPERAS_ORIGEM)
    for i, espera in enumerate(tentativas):
        if espera:
            await asyncio.sleep(espera)
        ultima = i == len(tentativas) - 1
        try:
            c = _cliente()
            r = await c.send(c.build_request("GET", url, headers=cab, timeout=timeout or httpx.Timeout(30, read=180)),
                             stream=True)
        except httpx.TransportError as exc:
            if ultima:
                raise OrigemRecusou(f"A origem não respondeu ao {descricao} ({exc.__class__.__name__}).") from exc
            continue
        if r.status_code not in _RECUSAS_PASSAGEIRAS:
            return r
        await r.aclose()
        if ultima:
            raise OrigemRecusou(f"A origem recusou o {descricao} (HTTP {r.status_code}) mesmo depois de esperar "
                                f"{sum(_ESPERAS_ORIGEM)} s. Conta IPTV ocupada (limite de conexões)?")
    raise AssertionError("inalcançável")


async def _tamanho_da_origem(url: str) -> int:
    resp = await _abrir(url, {"user-agent": _AGENTE, "accept": "*/*", "range": "bytes=0-0"}, "pedido do tamanho do vídeo")
    try:
        if resp.status_code >= 400:
            raise RuntimeError(f"A origem respondeu HTTP {resp.status_code}.")
        intervalo = resp.headers.get("content-range", "")
        if resp.status_code == 206 and "/" in intervalo:
            try:
                return int(intervalo.rsplit("/", 1)[1])
            except ValueError:
                pass
        try:
            total = int(resp.headers.get("content-length") or 0)
        except ValueError:
            total = 0
        if resp.status_code == 200 and total > 0:
            return total
    finally:
        await resp.aclose()  # só os cabeçalhos: o corpo nem é lido
    raise RuntimeError("A origem não informou o tamanho do vídeo; sem ele não dá para enviar sem gravar em disco.")


async def _ler_trecho(url: str, inicio: int, fim: int) -> bytes:
    """Os bytes [inicio, fim] da origem (só serve se ela aceitar Range)."""
    resp = await _abrir(url, {"user-agent": _AGENTE, "accept": "*/*", "range": f"bytes={inicio}-{fim}"},
                        "pedido do índice do vídeo", httpx.Timeout(30, read=120))
    try:
        if resp.status_code == 200:
            raise mp4_rapido.SemFaststart("a origem não aceita leitura por trechos (respondeu o arquivo inteiro)")
        if resp.status_code != 206:
            raise RuntimeError(f"A origem respondeu HTTP {resp.status_code} ao pedir o índice do vídeo.")
        return await resp.aread()
    finally:
        await resp.aclose()


async def _abrir_trecho(url: str, inicio: int, fim: int):
    """Os bytes [inicio, fim] da origem, aos poucos. O arquivo inteiro (0 até o fim) vale sem Range."""
    cab = {"user-agent": _AGENTE, "accept": "*/*"}
    inteiro = inicio == 0
    if not inteiro:
        cab["range"] = f"bytes={inicio}-{fim}"
    resp = await _abrir(url, cab, "download do vídeo")
    try:
        if resp.status_code >= 400 or (not inteiro and resp.status_code != 206):
            raise RuntimeError(f"A origem respondeu HTTP {resp.status_code} ao pedir o trecho {inicio}-{fim}.")
        faltam = fim - inicio + 1
        async for bloco in resp.aiter_bytes(512 * 1024):
            if len(bloco) >= faltam:
                yield bloco[:faltam]
                return
            faltam -= len(bloco)
            yield bloco
    finally:
        await resp.aclose()


def voltar_para_fila(id_: int, motivo: str = "", esquecer_mensagem: bool = True) -> None:
    """O filme volta para a fila (reenviar). Sem mensagem antiga quando ela já sumiu do canal."""
    db = sessao()
    try:
        item = db.get(TelegramArquivo, id_)
        if item is None:
            return
        item.status = "pendente"
        item.erro = motivo[:1000]
        if esquecer_mensagem:
            item.telegram_message_id = None
            item.telegram_file_id = ""
        item.atualizado_em = agora_ms()
        db.commit()
        log.info("telegram: #%s de volta para a fila (%s)", id_, motivo or "reenviar")
    finally:
        db.close()


async def _processar(id_: int) -> None:
    """Envia direto da origem para o canal, em pedaços: nada do vídeo é gravado em disco."""
    db = sessao()
    try:
        reivindicado = db.execute(
            update(TelegramArquivo)
            .where(TelegramArquivo.id == id_, TelegramArquivo.status == "pendente")
            .values(status="enviando", erro="", atualizado_em=agora_ms())
        )
        db.commit()
        if reivindicado.rowcount != 1:
            return
        item = db.get(TelegramArquivo, id_)
        if not item:
            return
        titulo = item.titulo
        # Reenvio: o vídeo antigo fica no canal até o novo ficar pronto, e aí sai.
        antigo = item.telegram_message_id
        url = await _origem_final(item.origem_url)
        total = await _tamanho_da_origem(url)
        if total > _LIMITE_BYTES:
            raise RuntimeError(f"O vídeo tem {total // 1024**2} MB; o Telegram aceita até {_LIMITE_BYTES // 1024**2} MB por bot.")
        # MP4: lê só o índice (moov), põe ele no começo (o Telegram toca sem baixar) e tira dele a
        # largura/altura de exibição e a duração (a proporção certa). Outro formato vai como está.
        try:
            plano = await mp4_rapido.planejar(lambda a, b: _ler_trecho(url, a, b), total)
        except mp4_rapido.SemFaststart as exc:
            log.info("telegram: #%s vai sem reorganizar (%s)", id_, exc)
            plano = mp4_rapido.Plano(total=total, partes=[("src", 0, total - 1)])
        # Miniatura (e as medidas, se o índice não deu): um quadro lido pela rede.
        try:
            info = await asyncio.wait_for(asyncio.to_thread(telegram_mt.sondar, url, _AGENTE, total), timeout=120)
        except Exception as exc:  # noqa: BLE001
            log.warning("telegram: sem miniatura para #%s (%s)", id_, exc)
            info = telegram_mt.InfoVideo()
        if plano.largura and plano.altura:
            info.largura, info.altura = plano.largura, plano.altura
        if plano.duracao:
            info.duracao = plano.duracao
        if not (info.largura and info.altura):
            raise RuntimeError("Não deu para ler a largura e a altura do vídeo; sem elas ele chegaria distorcido no Telegram.")
        item.tamanho_bytes = total
        item.atualizado_em = agora_ms()
        db.commit()
        PROGRESSO[id_] = (0, total)
        partes = mp4_rapido.montar(plano, lambda a, b: _abrir_trecho(url, a, b))
        leitor = telegram_mt.LeitorDaOrigem(partes, total,
                                           lambda lidos: PROGRESSO.__setitem__(id_, (lidos, total)),
                                           limite=lambda: limite_mbps() * 125_000)
        message_id, tamanho = await telegram_mt.enviar(leitor, info, titulo, _nome_arquivo(titulo, url))
        item = db.get(TelegramArquivo, id_)
        item.telegram_file_id = "mtproto"
        item.telegram_message_id = message_id
        item.tamanho_bytes = tamanho
        item.status = "concluido"
        item.atualizado_em = agora_ms()
        item.erro = ""
        db.commit()
        if antigo and antigo != message_id:
            try:
                await telegram_mt.apagar(antigo)
            except Exception as exc:  # noqa: BLE001
                log.warning("telegram: não deu para apagar o vídeo antigo #%s do canal (%s)", antigo, exc)
        log.info("Mídia arquivada no Telegram: %s (%s bytes, %sx%s, %s)", item.conteudo_id, tamanho, info.largura,
                 info.altura, "índice no começo" if plano.reorganizado else "como veio")
    except asyncio.CancelledError:
        # Envio pausado pelo painel (ou app desligando): volta para a fila, do começo.
        db.rollback()
        item = db.get(TelegramArquivo, id_)
        if item and item.status != "concluido":
            item.status = "pendente"
            item.atualizado_em = agora_ms()
            db.commit()
        raise
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        item = db.get(TelegramArquivo, id_)
        if item:
            item.status = "falhou"
            item.erro = _sem_token(str(exc) or exc.__class__.__name__)[:1000]
            item.atualizado_em = agora_ms()
            db.commit()
        log.warning("Falha no arquivamento Telegram #%s: %s", id_, _sem_token(str(exc)))
    finally:
        PROGRESSO.pop(id_, None)
        db.close()


async def fila() -> None:
    """Worker persistente: uma tarefa por vez, sem bloquear a reprodução do cliente."""
    global _ENVIO_ATUAL
    while True:
        db = sessao()
        try:
            agora = agora_ms()
            # A fila é uma só e sequencial: quando ela chega aqui, nada está sendo enviado. O que
            # ficou "enviando" é de um reinício no meio do envio e volta para a fila.
            antigas = db.scalars(select(TelegramArquivo).where(
                TelegramArquivo.status.in_(["baixando", "enviando"]))).all()
            for antiga in antigas:
                antiga.status = "pendente"
                antiga.atualizado_em = agora
            if antigas:
                db.commit()
            pendente = db.scalar(select(TelegramArquivo.id).where(
                TelegramArquivo.status == "pendente").order_by(TelegramArquivo.criado_em).limit(1))
        finally:
            db.close()
        ocupado = False
        if pendente and so_quando_ocioso():
            global _VISTO_ASSISTINDO
            assistindo = await asyncio.to_thread(alguem_assistindo)
            if assistindo:
                _VISTO_ASSISTINDO = time.monotonic()
            # Logo depois de fechar o filme, as conexões do aparelho com a origem ainda estão se
            # encerrando (e conta IPTV recusa a mais): espera um pouco com tudo parado.
            ocupado = assistindo or time.monotonic() - _VISTO_ASSISTINDO < _FOLGA_OCIOSO
        if pendente and configurado() and envio_ligado() and not ocupado:
            _ENVIO_ATUAL = asyncio.create_task(_processar(pendente))
            vigia = asyncio.create_task(_vigiar_quem_assiste(_ENVIO_ATUAL))
            try:
                await _ENVIO_ATUAL
            except asyncio.CancelledError:
                # Pausado pelo painel: a fila segue (parada). Se quem foi cancelado é a própria
                # fila (app desligando), sai.
                tarefa = asyncio.current_task()
                if tarefa is not None and tarefa.cancelling():
                    raise
            finally:
                vigia.cancel()
                _ENVIO_ATUAL = None
        else:
            await asyncio.sleep(5)


async def _vigiar_quem_assiste(envio: asyncio.Task) -> None:
    """Alguém começou a assistir no meio do envio: interrompe (volta para a fila e recomeça depois)."""
    while not envio.done():
        await asyncio.sleep(5)
        if so_quando_ocioso() and await asyncio.to_thread(alguem_assistindo) and not envio.done():
            log.info("telegram: alguém começou a assistir; o envio para e volta para a fila")
            envio.cancel()
            return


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
        if not envio_ligado():
            await asyncio.sleep(10)  # Telegram desligado no painel: o bot também fica parado.
            continue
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
    """Painel: o que está sendo enviado (com progresso), o que já está no canal e o que falhou."""
    def contar(*status: str) -> int:
        return db.scalar(select(func.count()).select_from(TelegramArquivo)
                         .where(TelegramArquivo.status.in_(status))) or 0

    def lista(status: tuple[str, ...], limite: int) -> list[dict]:
        itens = db.scalars(select(TelegramArquivo).where(TelegramArquivo.status.in_(status))
                           .order_by(TelegramArquivo.atualizado_em.desc()).limit(limite))
        saida = []
        for x in itens:
            enviados, total = PROGRESSO.get(x.id, (0, x.tamanho_bytes or 0))
            saida.append({"id": x.id, "conteudoId": x.conteudo_id, "titulo": x.titulo, "categoria": x.categoria,
                          "temporada": x.temporada, "episodio": x.episodio, "status": x.status,
                          "tamanhoBytes": total or x.tamanho_bytes, "enviadosBytes": enviados, "erro": x.erro,
                          "criadoEm": x.criado_em, "atualizadoEm": x.atualizado_em})
        return saida

    c = cfg.config
    ligado, limite, so_ocioso = _ler_ajustes()
    return {"configurado": configurado(), "ligado": ligado, "limiteMbps": limite, "soOcioso": so_ocioso,
            "alguemAssistindo": alguem_assistindo(),
            "faltando": [nome for nome, valor in (
                ("OVION_TELEGRAM_BOT_TOKEN", c.telegram_bot_token), ("OVION_TELEGRAM_CHANNEL_ID", c.telegram_channel_id),
                ("OVION_TELEGRAM_API_ID", c.telegram_api_id), ("OVION_TELEGRAM_API_HASH", c.telegram_api_hash)) if not valor],
            "concluidos": contar("concluido"), "emAndamento": contar("pendente", "baixando", "enviando"),
            "naFila": contar("pendente"), "enviandoAgora": contar("baixando", "enviando"),
            "falhas": contar("falhou"),
            "bytesNoCanal": int(db.scalar(select(func.coalesce(func.sum(TelegramArquivo.tamanho_bytes), 0))
                                          .where(TelegramArquivo.status == "concluido")) or 0),
            "andamento": lista(("enviando", "baixando", "pendente"), 50),
            "arquivados": lista(("concluido",), 200),
            "falhados": lista(("falhou",), 50)}

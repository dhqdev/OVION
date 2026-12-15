"""Conexão direta com o Telegram (MTProto, via Telethon) para enviar e tocar os vídeos sem disco.

Envio: o vídeo sai da origem em pedaços e cada pedaço já vai para o Telegram; nada é gravado
na VM. Reprodução: cada pedido do player (com Range) é atendido puxando só aquele trecho do
Telegram. Antes de enviar, o servidor lê só o cabeçalho do vídeo (largura, altura, duração) e
tira uma miniatura, para o Telegram mostrar o vídeo na proporção certa.

O bot entra com o mesmo token da Bot API, mais o api_id e o api_hash de my.telegram.org. A
sessão fica no banco (tabela ajustes), para não refazer o login a cada reinício.
"""
from __future__ import annotations

import asyncio
import io
import logging
import time
from dataclasses import dataclass
from fractions import Fraction
from typing import AsyncIterator, Callable

from . import config as cfg
from .db import sessao
from .modelos import Ajuste

log = logging.getLogger("ovion.telegram")

_CHAVE_SESSAO = "telegram_mtproto_sessao"
_TRECHO = 512 * 1024  # tamanho de cada pedaço pedido ao Telegram (múltiplo de 4096, divide 1 MB)
_cliente = None
_canal = None
_trava = asyncio.Lock()
_documentos: dict[int, tuple[float, object]] = {}
_VALIDADE_DOC = 30 * 60


def configurado() -> bool:
    c = cfg.config
    return bool(c.telegram_bot_token and c.telegram_channel_id and c.telegram_api_id and c.telegram_api_hash)


def _ler_sessao() -> str:
    db = sessao()
    try:
        a = db.get(Ajuste, _CHAVE_SESSAO)
        return a.valor if a else ""
    finally:
        db.close()


def _gravar_sessao(valor: str) -> None:
    db = sessao()
    try:
        a = db.get(Ajuste, _CHAVE_SESSAO)
        if a:
            a.valor = valor
        else:
            db.add(Ajuste(chave=_CHAVE_SESSAO, valor=valor))
        db.commit()
    finally:
        db.close()


async def cliente():
    """O cliente conectado e logado como o bot (um só para o processo todo)."""
    global _cliente
    if _cliente is not None and _cliente.is_connected():
        return _cliente
    async with _trava:
        if _cliente is not None and _cliente.is_connected():
            return _cliente
        from telethon import TelegramClient
        from telethon.sessions import StringSession
        c = cfg.config
        salvo = await asyncio.to_thread(_ler_sessao)
        novo = TelegramClient(StringSession(salvo), int(c.telegram_api_id), c.telegram_api_hash,
                              receive_updates=False)
        await novo.connect()
        if not await novo.is_user_authorized():
            await novo.sign_in(bot_token=c.telegram_bot_token)
        else:
            # Token trocado no BotFather: a sessão salva é de outro token e precisa sair.
            eu = await novo.get_me()
            if str(getattr(eu, "id", "")) != c.telegram_bot_token.split(":", 1)[0]:
                await novo.log_out()
                novo = TelegramClient(StringSession(), int(c.telegram_api_id), c.telegram_api_hash,
                                      receive_updates=False)
                await novo.connect()
                await novo.sign_in(bot_token=c.telegram_bot_token)
        atual = novo.session.save()
        if atual != salvo:
            await asyncio.to_thread(_gravar_sessao, atual)
        _cliente = novo
        return _cliente


async def fechar() -> None:
    global _cliente, _canal
    if _cliente is not None:
        try:
            await _cliente.disconnect()
        except Exception:  # noqa: BLE001
            pass
    _cliente, _canal = None, None


def _id_do_canal() -> int:
    bruto = cfg.config.telegram_channel_id.strip()
    n = int(bruto)
    texto = str(abs(n))
    # -100xxxxxxxxxx é o formato da Bot API; o MTProto quer só o xxxxxxxxxx.
    return int(texto[3:]) if bruto.startswith("-100") else abs(n)


async def canal():
    """O canal de arquivo. Bot dentro do canal pode pedir com access_hash 0."""
    global _canal
    if _canal is not None:
        return _canal
    from telethon import functions, types
    c = await cliente()
    r = await c(functions.channels.GetChannelsRequest([types.InputChannel(_id_do_canal(), 0)]))
    if not r.chats:
        raise RuntimeError("O bot não está no canal. Adicione-o como administrador com permissão de publicar.")
    _canal = r.chats[0]
    return _canal


# ───────── Leitura do cabeçalho (proporção, duração, miniatura) ─────────

@dataclass
class InfoVideo:
    largura: int = 0
    altura: int = 0
    duracao: float = 0.0
    miniatura: bytes | None = None


def _rotacao(stream) -> int:
    try:
        for dado in stream.side_data or []:
            if "rotation" in str(type(dado)).lower() or getattr(dado, "type", None) == "DISPLAYMATRIX":
                return int(round(float(getattr(dado, "rotation", 0) or 0)))
    except Exception:  # noqa: BLE001
        pass
    try:
        return int(stream.metadata.get("rotate", 0))
    except (TypeError, ValueError):
        return 0


class LeitorRemoto(io.RawIOBase):
    """Arquivo da origem lido por trechos (HTTP Range), uma conexão por vez, fechada logo depois.

    O FFmpeg, lendo direto pela rede, abre uma conexão nova para pular para o meio do filme antes
    de fechar a anterior; conta IPTV com limite de conexões recusa. Aqui quem pede é o OVION, um
    bloco de cada vez, e o que já veio fica em memória (poucos MB).
    """

    _BLOCO = 1024 * 1024

    def __init__(self, url: str, total: int, agente: str):
        import httpx
        self._url, self.total = url, total
        self._http = httpx.Client(headers={"user-agent": agente, "accept": "*/*"},
                                  timeout=httpx.Timeout(30, read=60), follow_redirects=False)
        self._pos = 0
        self._blocos: dict[int, bytes] = {}

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def tell(self) -> int:
        return self._pos

    def seek(self, deslocamento: int, de_onde: int = 0) -> int:
        base = {0: 0, 1: self._pos, 2: self.total}[de_onde]
        self._pos = max(0, min(self.total, base + deslocamento))
        return self._pos

    def _bloco(self, n: int) -> bytes:
        if n not in self._blocos:
            inicio = n * self._BLOCO
            fim = min(self.total, inicio + self._BLOCO) - 1
            for espera in (0, 2, 5, 10):
                if espera:
                    time.sleep(espera)
                r = self._http.get(self._url, headers={"range": f"bytes={inicio}-{fim}"})
                if r.status_code == 206:
                    break
                if r.status_code not in (403, 429, 503):
                    raise OSError(f"a origem respondeu HTTP {r.status_code} ao ler o vídeo")
            else:
                raise OSError(f"a origem recusou a leitura (HTTP {r.status_code})")
            if len(self._blocos) > 24:  # até ~24 MB guardados; o mais antigo sai
                self._blocos.pop(next(iter(self._blocos)))
            self._blocos[n] = r.content
        return self._blocos[n]

    def readinto(self, destino) -> int:
        if self._pos >= self.total:
            return 0
        n, dentro = divmod(self._pos, self._BLOCO)
        dados = self._bloco(n)[dentro:dentro + len(destino)]
        destino[:len(dados)] = dados
        self._pos += len(dados)
        return len(dados)

    def close(self) -> None:
        self._http.close()
        super().close()


def sondar(url: str, agente: str, total: int = 0) -> InfoVideo:
    """Abre o vídeo pela rede e lê só o necessário: cabeçalho e um quadro para a miniatura.

    Com o tamanho (total), a leitura passa pelo LeitorRemoto (uma conexão por vez)."""
    import av
    info = InfoVideo()
    if total > 0:
        alvo, opcoes = LeitorRemoto(url, total, agente), {}
    else:
        alvo, opcoes = url, {"user_agent": agente, "rw_timeout": "20000000", "timeout": "20000000"}
    with av.open(alvo, options=opcoes, timeout=(20, 20)) as entrada:
        video = next((s for s in entrada.streams if s.type == "video"), None)
        if video is None:
            raise RuntimeError("A origem não tem faixa de vídeo.")
        largura, altura = int(video.codec_context.width or 0), int(video.codec_context.height or 0)
        # Pixel não quadrado (anamórfico): a largura que aparece é largura × SAR.
        sar = video.sample_aspect_ratio or video.codec_context.sample_aspect_ratio
        if sar and Fraction(sar) not in (0, 1):
            largura = int(round(largura * Fraction(sar)))
        if abs(_rotacao(video)) in (90, 270):
            largura, altura = altura, largura
        info.largura, info.altura = largura, altura
        if entrada.duration:
            info.duracao = entrada.duration / 1_000_000
        elif video.duration and video.time_base:
            info.duracao = float(video.duration * video.time_base)
        info.miniatura = _miniatura(entrada, video, info)
    return info


def _miniatura(entrada, video, info: InfoVideo) -> bytes | None:
    """Um quadro de uns 10% do filme, em JPEG de até 320 px (o limite do Telegram)."""
    import av
    try:
        if info.duracao > 30:
            entrada.seek(int(info.duracao * 0.1 * 1_000_000), any_frame=False, backward=True)
        quadro = None
        for pacote in entrada.demux(video):
            for q in pacote.decode():
                quadro = q
                break
            if quadro is not None:
                break
        if quadro is None or not info.largura or not info.altura:
            return None
        escala = 320 / max(info.largura, info.altura)
        w = max(2, int(info.largura * escala) // 2 * 2)
        h = max(2, int(info.altura * escala) // 2 * 2)
        pequeno = quadro.reformat(width=w, height=h, format="yuvj420p")
        jpeg = av.CodecContext.create("mjpeg", "w")
        jpeg.width, jpeg.height, jpeg.pix_fmt = w, h, "yuvj420p"
        jpeg.time_base = Fraction(1, 25)
        dados = b"".join(bytes(p) for p in jpeg.encode(pequeno)) + b"".join(bytes(p) for p in jpeg.encode(None))
        return dados if 0 < len(dados) < 200_000 else None
    except Exception as exc:  # noqa: BLE001
        log.info("telegram: sem miniatura (%s)", exc)
        return None


# ───────── Envio em pedaços ─────────

class LeitorDaOrigem:
    """Arquivo "de mentira" para o Telethon: cada read() puxa o próximo trecho da resposta HTTP."""

    def __init__(self, partes: AsyncIterator[bytes], tamanho: int, progresso: Callable[[int], None],
                 limite: Callable[[], int] | None = None):
        self._partes = partes
        self._buffer = bytearray()
        self._lidos = 0
        self.tamanho = tamanho
        self._progresso = progresso
        # Bytes por segundo (0 = sem limite); lido a cada pedaço, então mudar no painel vale na hora.
        self._limite = limite or (lambda: 0)
        self._marco = (time.monotonic(), 0)
        self.name = "video.mp4"

    async def _segurar(self) -> None:
        """Segura o envio para não passar da velocidade máxima escolhida no painel."""
        limite = self._limite()
        inicio, lidos_no_inicio = self._marco
        if limite <= 0:
            self._marco = (time.monotonic(), self._lidos)
            return
        esperado = (self._lidos - lidos_no_inicio) / limite
        passou = time.monotonic() - inicio
        if esperado > passou:
            await asyncio.sleep(esperado - passou)

    async def read(self, n: int = -1) -> bytes:
        while (n < 0 or len(self._buffer) < n):
            try:
                self._buffer.extend(await self._partes.__anext__())
            except StopAsyncIteration:
                break
        if n < 0:
            n = len(self._buffer)
        saida = bytes(self._buffer[:n])
        del self._buffer[:n]
        self._lidos += len(saida)
        self._progresso(self._lidos)
        await self._segurar()
        return saida


async def enviar(leitor: LeitorDaOrigem, info: InfoVideo, legenda: str, nome: str) -> tuple[int, int]:
    """Sobe o vídeo direto da origem e publica no canal. Devolve (message_id, tamanho)."""
    from telethon import types
    c = await cliente()
    destino = await canal()
    arquivo = await c.upload_file(leitor, file_size=leitor.tamanho, file_name=nome, part_size_kb=512)
    atributos = [types.DocumentAttributeVideo(duration=info.duracao, w=info.largura, h=info.altura,
                                              supports_streaming=True),
                 types.DocumentAttributeFilename(nome)]
    mensagem = await c.send_file(destino, arquivo, caption=legenda[:900], attributes=atributos,
                                 mime_type="video/mp4", force_document=False, supports_streaming=True,
                                 thumb=info.miniatura or None)
    tamanho = getattr(getattr(mensagem, "document", None), "size", 0) or leitor.tamanho
    return int(mensagem.id), int(tamanho)


# ───────── Reprodução por trechos ─────────

class VideoSumiu(RuntimeError):
    """A mensagem do vídeo não existe mais no canal (apagada)."""


async def apagar(message_id: int) -> None:
    """Apaga uma mensagem do canal (o vídeo antigo, depois de reenviado). Precisa de permissão de apagar."""
    c = await cliente()
    await c.delete_messages(await canal(), [message_id])
    _documentos.pop(message_id, None)


async def documento(message_id: int, renovar: bool = False):
    """A mensagem do vídeo no canal (com a referência do arquivo, que expira de tempos em tempos)."""
    agora = time.time()
    guardado = _documentos.get(message_id)
    if guardado and not renovar and agora - guardado[0] < _VALIDADE_DOC:
        return guardado[1]
    c = await cliente()
    mensagem = await c.get_messages(await canal(), ids=message_id)
    if not mensagem or not getattr(mensagem, "document", None):
        raise VideoSumiu("O vídeo não está mais no canal do Telegram.")
    _documentos[message_id] = (agora, mensagem)
    return mensagem


async def trecho(message_id: int, inicio: int, quantidade: int) -> AsyncIterator[bytes]:
    """Os bytes [inicio, inicio+quantidade) do vídeo, puxados do Telegram aos poucos."""
    from telethon.errors import FileReferenceExpiredError
    c = await cliente()
    alinhado = inicio - inicio % _TRECHO
    pular = inicio - alinhado
    faltam = quantidade
    for tentativa in range(2):
        mensagem = await documento(message_id, renovar=tentativa > 0)
        try:
            async for bloco in c.iter_download(mensagem.document, offset=alinhado, request_size=_TRECHO):
                if pular:
                    bloco = bloco[pular:]
                    pular = 0
                if not bloco:
                    continue
                if len(bloco) >= faltam:
                    yield bytes(bloco[:faltam])
                    return
                faltam -= len(bloco)
                yield bytes(bloco)
            return
        except FileReferenceExpiredError:
            if tentativa:
                raise
            # A referência do arquivo venceu: pega a mensagem de novo e continua de onde parou.
            feito = quantidade - faltam
            alinhado = (inicio + feito) - (inicio + feito) % _TRECHO
            pular = (inicio + feito) - alinhado


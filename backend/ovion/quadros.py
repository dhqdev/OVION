"""Miniaturas das cenas para a trilha de quadros da TV (/api/quadro).

Na TV a seta para o lado abre uma trilha de quadros, de 10 em 10 segundos, como a da Netflix. As
TVs (LG webOS antiga, Samsung) desenham o vídeo direto no hardware: copiar o quadro para um canvas
sai preto, e um segundo <video> para o primeiro (só há um decodificador). Então quem tira a foto
da cena é o servidor, com o FFmpeg (PyAV):

- Arquivo (MP4, MKV...): fica aberto uns minutos, então o índice (o "moov" do MP4) é lido uma vez
  só. Cada miniatura é um pulo até o quadro-chave do ponto e um JPEG pequeno (400 px, 10-25 KB).
- HLS: a lista é lida uma vez, na menor qualidade, e cada miniatura baixa só o pedaço (segmento)
  daquele ponto.

Tudo em memória: as miniaturas prontas (as mais recentes, até MAX_CACHE_BYTES), os vídeos abertos
(fecham sozinhos depois de parados) e os que não abriram (não tenta de novo por um minuto). O
trabalho pesado roda em poucas threads, longe do laço do servidor.

Segurança: cada endereço (e cada redirecionamento) passa pela mesma conferência do /api/proxy
(nada da rede interna), e o FFmpeg só fala http/https.
"""
from __future__ import annotations

import asyncio
import bisect
import io
import ipaddress
import logging
import re
import socket
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from fractions import Fraction
from urllib.parse import urljoin, urlsplit

import httpx

from . import config as cfg

try:  # PyAV traz o FFmpeg dentro do pacote (wheel manylinux, amd64 e arm64).
    import av
except ImportError:  # pragma: no cover - sem o pacote, a trilha mostra só os tempos
    av = None  # type: ignore[assignment]

log = logging.getLogger("ovion.quadros")

#: Largura da miniatura. O quadro do meio da trilha tem 576 px na área de 1920 da TV
#: (os dos lados, 400): 480 fica nítido nos dois sem pesar (uns 15 a 30 KB cada).
LARGURA = 480
#: Qualidade do JPEG (qscale do FFmpeg: 2 é a melhor, 31 a pior).
QUALIDADE = 5
MAX_CACHE_BYTES = 48 * 1024 * 1024
MAX_ABERTOS = 16
#: Vídeo aberto e parado por mais que isto fecha (a pessoa voltou a assistir).
PARADO_FECHA_S = 150.0
#: Não abriu: não tenta de novo por este tempo (a TV mostra só os tempos).
ESPERA_DEPOIS_DE_FALHA_S = 60.0
TEMPO_ABRIR_S = 10.0
#: Quanto o pedido espera a miniatura antes de desistir (a TV já pediu a do próximo ponto).
TEMPO_QUADRO_S = 14.0
MAX_SEGMENTO = 8 * 1024 * 1024
MAX_PLAYLIST = 4 * 1024 * 1024
#: Pacotes lidos depois do pulo, no máximo, à procura do quadro-chave.
MAX_PACOTES = 900
TRABALHADORES = 4
AGENTE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"


class Falha(Exception):
    """Não deu para tirar a miniatura deste vídeo (ou deste ponto)."""


def disponivel() -> bool:
    return av is not None and cfg.config.miniaturas


# ───────── conferência do endereço (a mesma regra do /api/proxy) ─────────

def _rede_interna(host: str) -> bool:
    try:
        ips = [ipaddress.ip_address(host.strip("[]"))]
    except ValueError:
        try:
            infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
        except OSError:
            return False  # o pedido falha sozinho depois
        ips = [ipaddress.ip_address(i[4][0]) for i in infos]
    return any(i.is_private or i.is_loopback or i.is_link_local or i.is_reserved or i.is_multicast
               or i.is_unspecified for i in ips)


def conferir(url: str) -> None:
    p = urlsplit(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise Falha("endereço inválido")
    if not cfg.config.proxy_rede_interna and _rede_interna(p.hostname):
        raise Falha("endereço da rede interna")


_cliente: httpx.Client | None = None
_trava_cliente = threading.Lock()


def _http() -> httpx.Client:
    global _cliente
    with _trava_cliente:
        if _cliente is None:
            _cliente = httpx.Client(timeout=httpx.Timeout(TEMPO_ABRIR_S, connect=6.0), follow_redirects=False,
                                    limits=httpx.Limits(max_connections=40, max_keepalive_connections=20))
        return _cliente


def pedir(url: str, cab: dict[str, str], faixa: str | None = None, limite: int = MAX_SEGMENTO) -> tuple[str, int, str, bytes]:
    """GET seguindo os redirecionamentos à mão (cada destino conferido).

    Devolve (endereço final, status, content-type, até `limite` bytes do corpo)."""
    atual = url
    for _ in range(6):
        conferir(atual)
        h = dict(cab)
        if faixa:
            h["range"] = faixa
        try:
            with _http().stream("GET", atual, headers=h) as r:
                if r.is_redirect and r.headers.get("location"):
                    atual = urljoin(atual, r.headers["location"])
                    continue
                corpo = bytearray()
                for parte in r.iter_bytes():
                    corpo.extend(parte)
                    if len(corpo) >= limite:
                        break
                return atual, r.status_code, r.headers.get("content-type", ""), bytes(corpo[:limite])
        except httpx.HTTPError as e:
            raise Falha(f"rede: {type(e).__name__}") from e
    raise Falha("redirecionamentos demais")


# ───────── o quadro e o JPEG ─────────

def jpeg(quadro: "av.VideoFrame", largura: int = LARGURA) -> bytes:
    if quadro.width <= 0 or quadro.height <= 0:
        raise Falha("quadro vazio")
    altura = max(2, int(round(largura * quadro.height / quadro.width / 2)) * 2)
    imagem = quadro.reformat(width=largura, height=altura, format="yuvj420p")
    enc = av.CodecContext.create("mjpeg", "w")
    enc.width, enc.height, enc.pix_fmt = largura, altura, "yuvj420p"
    enc.time_base = Fraction(1, 25)
    enc.options = {"qmin": str(QUALIDADE), "qmax": str(QUALIDADE)}
    pacotes = list(enc.encode(imagem)) + list(enc.encode(None))
    dados = b"".join(bytes(p) for p in pacotes)
    if not dados:
        raise Falha("JPEG vazio")
    return dados


def primeiro_quadro_chave(container: "av.container.InputContainer", video: "av.video.stream.VideoStream") -> "av.VideoFrame":
    """O primeiro quadro-chave a partir de onde o container está (logo depois de um seek)."""
    lidos = 0
    for pacote in container.demux(video):
        lidos += 1
        if lidos > MAX_PACOTES:
            break
        if pacote.dts is None and pacote.size == 0:
            continue
        for quadro in pacote.decode():
            return quadro
    raise Falha("sem quadro-chave")


def _preparar(video: "av.video.stream.VideoStream") -> None:
    cc = video.codec_context
    cc.skip_frame = "NONKEY"  # só os quadros-chave: um por pulo, quase sem processador
    cc.thread_count = 1  # sem a fila do decodificador em threads (o quadro sai na hora)


# ───────── vídeos abertos ─────────

class Midia:
    def __init__(self) -> None:
        self.trava = threading.Lock()
        self.usado_em = time.monotonic()

    def quadro(self, t: float) -> bytes:
        raise NotImplementedError

    def fechar(self) -> None:
        pass


class Arquivo(Midia):
    """MP4, MKV e afins, lidos pelo FFmpeg por Range: o container fica aberto entre os pulos."""

    def __init__(self, url: str, cab: dict[str, str], protocolos: str = "http,https,tcp,tls") -> None:
        super().__init__()
        opcoes = {"user_agent": cab.get("user-agent", AGENTE), "protocol_whitelist": protocolos,
                  "reconnect": "1", "reconnect_streamed": "0"}
        extras = "".join(f"{k.title()}: {v}\r\n" for k, v in cab.items() if k in ("referer", "origin"))
        if extras:
            opcoes["headers"] = extras
        try:
            self.c = av.open(url, options=opcoes, timeout=(TEMPO_ABRIR_S, TEMPO_ABRIR_S))
        except av.error.FFmpegError as e:  # type: ignore[union-attr]
            raise Falha(f"não abriu: {e}") from e
        if not self.c.streams.video:
            self.c.close()
            raise Falha("sem vídeo")
        self.v = self.c.streams.video[0]
        _preparar(self.v)

    def quadro(self, t: float) -> bytes:
        with self.trava:
            self.usado_em = time.monotonic()
            alvo = int(max(0.0, t) / self.v.time_base) + int(self.v.start_time or 0)
            try:
                self.c.seek(alvo, stream=self.v, backward=True, any_frame=False)
                return jpeg(primeiro_quadro_chave(self.c, self.v))
            except av.error.FFmpegError as e:  # type: ignore[union-attr]
                raise Falha(f"pulo: {e}") from e
            finally:
                self.usado_em = time.monotonic()

    def fechar(self) -> None:
        try:
            self.c.close()
        except Exception:  # noqa: BLE001
            pass


@dataclass
class Segmento:
    inicio: float
    duracao: float
    url: str
    faixa: str | None = None


_ATRIBUTO = re.compile(r'([A-Z0-9-]+)=("[^"]*"|[^,]*)')


def _atributos(linha: str) -> dict[str, str]:
    return {k: v.strip('"') for k, v in _ATRIBUTO.findall(linha.split(":", 1)[1] if ":" in linha else "")}


def variante_menor(texto: str, base: str) -> str | None:
    """Da lista mestra, o endereço da variante de vídeo mais leve (a miniatura tem 400 px)."""
    linhas = [x.strip() for x in texto.splitlines()]
    opcoes: list[tuple[int, int, str]] = []
    for i, linha in enumerate(linhas):
        if not linha.startswith("#EXT-X-STREAM-INF"):
            continue
        a = _atributos(linha)
        uri = next((x for x in linhas[i + 1:] if x and not x.startswith("#")), None)
        if not uri:
            continue
        codecs = a.get("CODECS", "")
        so_audio = bool(codecs) and all(c.strip().startswith(("mp4a", "ac-3", "ec-3", "opus")) for c in codecs.split(","))
        if so_audio:
            continue
        altura = 0
        m = re.match(r"(\d+)x(\d+)", a.get("RESOLUTION", ""))
        if m:
            altura = int(m.group(2))
        banda = int(a.get("BANDWIDTH", "0") or 0) if a.get("BANDWIDTH", "0").isdigit() else 0
        # Abaixo de 240p a imagem fica borrada demais: a menor a partir de 240p, senão a menor.
        opcoes.append((0 if altura == 0 or altura >= 240 else 1, banda, urljoin(base, uri)))
    if not opcoes:
        return None
    opcoes.sort(key=lambda o: (o[0], o[1]))
    return opcoes[0][2]


def segmentos(texto: str, base: str) -> tuple[list[Segmento], Segmento | None]:
    """Os pedaços de uma lista de mídia HLS, com o início de cada um, e o de inicialização (EXT-X-MAP)."""
    lista: list[Segmento] = []
    mapa: Segmento | None = None
    duracao: float | None = None
    faixa: str | None = None
    proximo_byte = 0
    inicio = 0.0
    for bruta in texto.splitlines():
        linha = bruta.strip()
        if not linha:
            continue
        if linha.startswith("#EXT-X-KEY"):
            metodo = _atributos(linha).get("METHOD", "NONE").upper()
            if metodo != "NONE":
                raise Falha("vídeo criptografado")
        elif linha.startswith("#EXT-X-MAP"):
            a = _atributos(linha)
            if a.get("URI"):
                fx = None
                if a.get("BYTERANGE"):
                    n, _, off = a["BYTERANGE"].partition("@")
                    fx = f"bytes={int(off or 0)}-{int(off or 0) + int(n) - 1}"
                mapa = Segmento(0.0, 0.0, urljoin(base, a["URI"]), fx)
        elif linha.startswith("#EXTINF:"):
            try:
                duracao = float(linha[8:].split(",")[0])
            except ValueError:
                duracao = None
        elif linha.startswith("#EXT-X-BYTERANGE:"):
            n, _, off = linha[17:].partition("@")
            try:
                comeco = int(off) if off else proximo_byte
                tamanho = int(n)
            except ValueError:
                continue
            faixa = f"bytes={comeco}-{comeco + tamanho - 1}"
            proximo_byte = comeco + tamanho
        elif not linha.startswith("#") and duracao is not None:
            lista.append(Segmento(inicio, duracao, urljoin(base, linha), faixa))
            inicio += duracao
            duracao = None
            faixa = None
    return lista, mapa


def segmento_em(lista: list[Segmento], t: float) -> Segmento:
    if not lista:
        raise Falha("lista vazia")
    i = bisect.bisect_right([s.inicio for s in lista], t) - 1
    return lista[max(0, min(i, len(lista) - 1))]


class Hls(Midia):
    """HLS: lista lida uma vez (na menor qualidade); cada miniatura baixa só o pedaço do ponto."""

    def __init__(self, url: str, texto: str, cab: dict[str, str]) -> None:
        super().__init__()
        self.cab = cab
        if "#EXT-X-STREAM-INF" in texto:
            variante = variante_menor(texto, url)
            if not variante:
                raise Falha("lista mestra sem vídeo")
            url, st, _, corpo = pedir(variante, cab, limite=MAX_PLAYLIST)
            if st >= 400:
                raise Falha(f"variante: HTTP {st}")
            texto = corpo.decode("utf-8", errors="replace")
        self.lista, mapa = segmentos(texto, url)
        if not self.lista:
            raise Falha("lista sem pedaços")
        self.inicio_bytes = b""
        if mapa is not None:
            _, st, _, self.inicio_bytes = pedir(mapa.url, cab, faixa=mapa.faixa, limite=MAX_SEGMENTO)
            if st >= 400:
                raise Falha(f"inicialização: HTTP {st}")
        self._trava_pedacos = threading.Semaphore(2)

    def quadro(self, t: float) -> bytes:
        self.usado_em = time.monotonic()
        seg = segmento_em(self.lista, t)
        with self._trava_pedacos:
            _, st, _, dados = pedir(seg.url, self.cab, faixa=seg.faixa, limite=MAX_SEGMENTO)
        self.usado_em = time.monotonic()
        if st >= 400 or not dados:
            raise Falha(f"pedaço: HTTP {st}")
        try:
            with av.open(io.BytesIO(self.inicio_bytes + dados), mode="r") as c:
                if not c.streams.video:
                    raise Falha("pedaço sem vídeo")
                v = c.streams.video[0]
                _preparar(v)
                return jpeg(primeiro_quadro_chave(c, v))
        except av.error.FFmpegError as e:  # type: ignore[union-attr]
            raise Falha(f"pedaço ilegível: {e}") from e


def abrir(url: str, referer: str = "", ua: str = "") -> Midia:
    cab = {"user-agent": ua or AGENTE, "accept": "*/*"}
    if referer:
        cab["referer"] = referer
        p = urlsplit(referer)
        if p.scheme and p.netloc:
            cab["origin"] = f"{p.scheme}://{p.netloc}"
    final, st, tipo, comeco = pedir(url, cab, faixa="bytes=0-4095", limite=4096)
    if st >= 400:
        raise Falha(f"HTTP {st}")
    if comeco.lstrip().startswith(b"#EXTM3U"):
        final, st, _, corpo = pedir(final, cab, limite=MAX_PLAYLIST)
        if st >= 400:
            raise Falha(f"lista: HTTP {st}")
        return Hls(final, corpo.decode("utf-8", errors="replace"), cab)
    cabeca = comeco[:512].lower()
    if "html" in tipo.lower() or b"<html" in cabeca or b"<!doctype" in cabeca:
        raise Falha("página, não vídeo")
    return Arquivo(final, cab)


# ───────── memória: miniaturas prontas, vídeos abertos e os que falharam ─────────

class Guarda:
    """As miniaturas mais recentes, até um total de bytes."""

    def __init__(self, maximo: int = MAX_CACHE_BYTES) -> None:
        self.maximo = maximo
        self._itens: OrderedDict[tuple[str, int], bytes] = OrderedDict()
        self._total = 0
        self._trava = threading.Lock()

    def obter(self, chave: tuple[str, int]) -> bytes | None:
        with self._trava:
            v = self._itens.get(chave)
            if v is not None:
                self._itens.move_to_end(chave)
            return v

    def guardar(self, chave: tuple[str, int], dados: bytes) -> None:
        with self._trava:
            antigo = self._itens.pop(chave, None)
            if antigo is not None:
                self._total -= len(antigo)
            self._itens[chave] = dados
            self._total += len(dados)
            while self._total > self.maximo and self._itens:
                _, velho = self._itens.popitem(last=False)
                self._total -= len(velho)

    def zerar(self) -> None:
        with self._trava:
            self._itens.clear()
            self._total = 0

    def __len__(self) -> int:
        return len(self._itens)


class Abertos:
    """Os vídeos abertos (os mais recentes), os que estão abrindo e os que falharam há pouco."""

    def __init__(self) -> None:
        self._midias: OrderedDict[str, Midia] = OrderedDict()
        self._falhas: dict[str, tuple[float, str]] = {}
        self._abrindo: dict[str, threading.Lock] = {}
        self._trava = threading.Lock()

    def _limpar(self, agora: float) -> list[Midia]:
        fechar = []
        for chave, m in list(self._midias.items()):
            if agora - m.usado_em > PARADO_FECHA_S and m.trava.acquire(blocking=False):
                try:
                    del self._midias[chave]
                    fechar.append(m)
                finally:
                    m.trava.release()
        for chave in [k for k, (ate, _) in self._falhas.items() if ate <= agora]:
            del self._falhas[chave]
        return fechar

    def obter(self, chave: str, criar) -> Midia:  # noqa: ANN001
        agora = time.monotonic()
        trava: threading.Lock | None = None
        with self._trava:
            velhos = self._limpar(agora)
            falha = self._falhas.get(chave)
            m = self._midias.get(chave)
            if m is not None:
                self._midias.move_to_end(chave)
            elif falha is None:
                trava = self._abrindo.setdefault(chave, threading.Lock())
        for v in velhos:
            v.fechar()
        if m is not None:
            return m
        if falha is not None or trava is None:
            raise Falha(f"falhou há pouco: {falha[1] if falha else '?'}")
        with trava:
            with self._trava:
                m = self._midias.get(chave)
            if m is not None:
                return m
            try:
                m = criar()
            except Falha as e:
                with self._trava:
                    self._falhas[chave] = (time.monotonic() + ESPERA_DEPOIS_DE_FALHA_S, str(e))
                    self._abrindo.pop(chave, None)
                raise
            sobra: list[Midia] = []
            with self._trava:
                self._midias[chave] = m
                self._abrindo.pop(chave, None)
                while len(self._midias) > MAX_ABERTOS:
                    sobra.append(self._midias.popitem(last=False)[1])
            for v in sobra:
                v.fechar()
            return m

    def esquecer(self, chave: str, motivo: str) -> None:
        """Abriu, mas não entrega quadro nenhum: sai, e não abre de novo por um tempo."""
        with self._trava:
            m = self._midias.pop(chave, None)
            self._falhas[chave] = (time.monotonic() + ESPERA_DEPOIS_DE_FALHA_S, motivo)
        if m is not None:
            m.fechar()

    def fechar_todos(self) -> None:
        with self._trava:
            midias = list(self._midias.values())
            self._midias.clear()
            self._falhas.clear()
        for m in midias:
            m.fechar()

    def __len__(self) -> int:
        return len(self._midias)


guarda = Guarda()
abertos = Abertos()
_executor: ThreadPoolExecutor | None = None
_em_curso: dict[tuple[str, int], asyncio.Future] = {}
#: Falhas seguidas de quadro por vídeo aberto: três e ele sai (não adianta insistir).
_falhas_de_quadro: dict[str, int] = {}


def _trabalhadores() -> ThreadPoolExecutor:
    global _executor
    if _executor is None:
        _executor = ThreadPoolExecutor(max_workers=TRABALHADORES, thread_name_prefix="quadros")
    return _executor


def _gerar(chave: str, url: str, t: int, referer: str, ua: str) -> bytes:
    pronto = guarda.obter((chave, t))
    if pronto is not None:
        return pronto
    midia = abertos.obter(chave, lambda: abrir(url, referer, ua))
    try:
        dados = midia.quadro(float(t))
    except Falha as e:
        n = _falhas_de_quadro.get(chave, 0) + 1
        _falhas_de_quadro[chave] = n
        if n >= 3:
            _falhas_de_quadro.pop(chave, None)
            abertos.esquecer(chave, str(e))
        raise
    _falhas_de_quadro.pop(chave, None)
    guarda.guardar((chave, t), dados)
    return dados


async def miniatura(url: str, t: float, referer: str = "", ua: str = "") -> bytes | None:
    """O JPEG da cena em `t` segundos (arredondado para o segundo), ou None quando não deu."""
    if not disponivel():
        return None
    segundo = max(0, int(round(t)))
    chave = f"{url}\n{referer}\n{ua}"
    k = (chave, segundo)
    pronto = guarda.obter(k)
    if pronto is not None:
        return pronto
    fut = _em_curso.get(k)
    if fut is None:
        fut = asyncio.get_running_loop().run_in_executor(_trabalhadores(), _gerar, chave, url, segundo, referer, ua)
        _em_curso[k] = fut
        fut.add_done_callback(lambda _f, k=k: _em_curso.pop(k, None))
    try:
        return await asyncio.wait_for(asyncio.shield(fut), TEMPO_QUADRO_S)
    except Falha as e:
        log.debug("miniatura de %s em %ss: %s", urlsplit(url).hostname, segundo, e)
        return None
    except asyncio.TimeoutError:
        return None
    except Exception:  # noqa: BLE001 - um vídeo esquisito não derruba o pedido
        log.exception("miniatura de %s em %ss", urlsplit(url).hostname, segundo)
        return None


def fechar() -> None:
    global _executor, _cliente
    abertos.fechar_todos()
    guarda.zerar()
    if _executor is not None:
        _executor.shutdown(wait=False, cancel_futures=True)
        _executor = None
    with _trava_cliente:
        if _cliente is not None:
            _cliente.close()
            _cliente = None


def estado() -> dict:
    """Para o painel: quantos vídeos abertos e quantas miniaturas na memória."""
    return {"ligado": disponivel(), "abertos": len(abertos), "miniaturas": len(guarda), "bytes": guarda._total}

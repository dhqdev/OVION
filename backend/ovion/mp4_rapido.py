"""MP4 "faststart" pela rede, sem disco: o índice (moov) vai para o começo durante o envio.

A maioria dos MP4 de IPTV tem o moov no fim. O Telegram (e o navegador) só toca sem baixar
o arquivo inteiro quando o moov vem antes dos dados (mdat). Aqui a origem é lida por trechos
(HTTP Range): o moov, que tem poucos MB, vem para a memória, os endereços dos pedaços de vídeo
(stco/co64) são deslocados pelo tamanho dele, e a saída fica:

    [átomos antes do mdat] + moov ajustado + mdat + [o resto, sem o moov antigo]

O tamanho final é o mesmo da origem, então o envio em partes do Telegram funciona igual.
Do moov também saem a largura e a altura de exibição (tkhd) e a duração (mvhd): é com elas
que o Telegram mostra o vídeo na proporção certa.
"""
from __future__ import annotations

import struct
from dataclasses import dataclass, field
from typing import AsyncIterator, Awaitable, Callable

# Containers que podem ter stco/co64 lá dentro (o resto é copiado como está).
_CONTAINERS = {b"moov", b"trak", b"mdia", b"minf", b"stbl", b"edts", b"dinf", b"udta", b"mvex"}
_MOOV_MAXIMO = 64 * 1024 * 1024

LerTrecho = Callable[[int, int], Awaitable[bytes]]
"""ler(inicio, fim) devolve os bytes [inicio, fim] (inclusive) da origem."""


@dataclass
class Plano:
    """Como montar o arquivo de saída: pedaços da origem ("src", início, fim) ou da memória."""
    total: int
    partes: list[tuple] = field(default_factory=list)
    reorganizado: bool = False
    largura: int = 0
    altura: int = 0
    duracao: float = 0.0


class SemFaststart(Exception):
    """O arquivo não dá para reorganizar (não é MP4, moov comprimido, origem sem Range...)."""


async def _atomos(ler: LerTrecho, total: int) -> list[tuple[bytes, int, int]]:
    """Átomos do nível de cima: (tipo, início, tamanho). Lê só os cabeçalhos."""
    saida = []
    pos = 0
    while pos < total and len(saida) < 64:
        cab = await ler(pos, min(total - 1, pos + 15))
        if len(cab) < 8:
            raise SemFaststart("cabeçalho de átomo incompleto")
        tamanho, tipo = struct.unpack(">I4s", cab[:8])
        if tamanho == 1:
            if len(cab) < 16:
                raise SemFaststart("cabeçalho de 64 bits incompleto")
            tamanho = struct.unpack(">Q", cab[8:16])[0]
        elif tamanho == 0:
            tamanho = total - pos
        if tamanho < 8 or pos + tamanho > total:
            raise SemFaststart(f"átomo {tipo!r} com tamanho inválido")
        saida.append((tipo, pos, tamanho))
        pos += tamanho
    return saida


def _filhos(dados: bytes | bytearray, inicio: int, fim: int):
    pos = inicio
    while pos + 8 <= fim:
        tamanho, tipo = struct.unpack(">I4s", dados[pos:pos + 8])
        cab = 8
        if tamanho == 1:
            tamanho = struct.unpack(">Q", dados[pos + 8:pos + 16])[0]
            cab = 16
        elif tamanho == 0:
            tamanho = fim - pos
        if tamanho < cab or pos + tamanho > fim:
            raise SemFaststart(f"átomo {tipo!r} quebrado dentro do moov")
        yield tipo, pos, pos + cab, pos + tamanho
        pos += tamanho


def _ajustar(moov: bytearray, inicio: int, fim: int, delta: int) -> None:
    """Soma `delta` a todos os endereços de pedaços (stco/co64) dentro do moov."""
    for tipo, _pos, corpo, fim_filho in _filhos(moov, inicio, fim):
        if tipo == b"cmov":
            raise SemFaststart("moov comprimido")
        if tipo in _CONTAINERS:
            _ajustar(moov, corpo, fim_filho, delta)
        elif tipo == b"stco":
            n = struct.unpack(">I", moov[corpo + 4:corpo + 8])[0]
            base = corpo + 8
            for i in range(n):
                p = base + 4 * i
                novo = struct.unpack(">I", moov[p:p + 4])[0] + delta
                if novo >= 2**32:
                    raise SemFaststart("endereço passa de 4 GB no stco")
                moov[p:p + 4] = struct.pack(">I", novo)
        elif tipo == b"co64":
            n = struct.unpack(">I", moov[corpo + 4:corpo + 8])[0]
            base = corpo + 8
            for i in range(n):
                p = base + 8 * i
                moov[p:p + 8] = struct.pack(">Q", struct.unpack(">Q", moov[p:p + 8])[0] + delta)


def _medidas(moov: bytes | bytearray) -> tuple[int, int, float]:
    """Largura e altura de exibição da faixa de vídeo (tkhd) e duração do filme (mvhd)."""
    largura = altura = 0
    duracao = 0.0
    for tipo, _pos, corpo, fim in _filhos(moov, 8, len(moov)):
        if tipo == b"mvhd":
            versao = moov[corpo]
            if versao == 1:
                escala, dur = struct.unpack(">IQ", moov[corpo + 20:corpo + 32])
            else:
                escala, dur = struct.unpack(">II", moov[corpo + 12:corpo + 20])
            if escala:
                duracao = dur / escala
        elif tipo == b"trak" and not largura:
            tkhd = None
            video = False
            for t2, _p2, c2, f2 in _filhos(moov, corpo, fim):
                if t2 == b"tkhd":
                    tkhd = c2
                elif t2 == b"mdia":
                    for t3, _p3, c3, _f3 in _filhos(moov, c2, f2):
                        if t3 == b"hdlr" and moov[c3 + 8:c3 + 12] == b"vide":
                            video = True
            if video and tkhd is not None:
                versao = moov[tkhd]
                matriz = tkhd + (4 + 32 + 16 if versao == 1 else 4 + 20 + 16)
                a, b = struct.unpack(">ii", moov[matriz:matriz + 8])
                medidas = matriz + 36
                w, h = struct.unpack(">II", moov[medidas:medidas + 8])
                largura, altura = w >> 16, h >> 16
                # Matriz de rotação de 90°/270° (a = 0, b = ±1): o vídeo aparece em pé.
                if a == 0 and b != 0:
                    largura, altura = altura, largura
    return largura, altura, duracao


async def planejar(ler: LerTrecho, total: int) -> Plano:
    """Lê os cabeçalhos e o moov da origem e decide como montar a saída."""
    atomos = await _atomos(ler, total)
    tipos = [a[0] for a in atomos]
    if b"moov" not in tipos or b"mdat" not in tipos:
        raise SemFaststart("não é um MP4 com moov e mdat")
    _, pos_moov, tam_moov = next(a for a in atomos if a[0] == b"moov")
    i_mdat = tipos.index(b"mdat")
    pos_mdat = atomos[i_mdat][1]
    if tam_moov > _MOOV_MAXIMO:
        raise SemFaststart("moov grande demais")
    moov = bytearray(await ler(pos_moov, pos_moov + tam_moov - 1))
    if len(moov) != tam_moov:
        raise SemFaststart("a origem não entregou o moov inteiro")
    largura, altura, duracao = _medidas(moov)
    plano = Plano(total=total, largura=largura, altura=altura, duracao=duracao)
    if pos_moov < pos_mdat:
        plano.partes = [("src", 0, total - 1)]  # já está no começo: vai como está
        return plano
    _ajustar(moov, 8, len(moov), tam_moov)
    partes: list[tuple] = []
    for tipo, pos, tam in atomos:
        if tipo == b"moov":
            continue
        if pos == pos_mdat:
            partes.append(("mem", bytes(moov)))
        if partes and partes[-1][0] == "src" and partes[-1][2] == pos - 1:
            partes[-1] = ("src", partes[-1][1], pos + tam - 1)
        else:
            partes.append(("src", pos, pos + tam - 1))
    plano.partes = partes
    plano.reorganizado = True
    return plano


async def montar(plano: Plano, abrir: Callable[[int, int], AsyncIterator[bytes]]) -> AsyncIterator[bytes]:
    """Os bytes da saída, na ordem: memória direto, origem por trechos (abrir(inicio, fim))."""
    for parte in plano.partes:
        if parte[0] == "mem":
            yield parte[1]
        else:
            async for bloco in abrir(parte[1], parte[2]):
                yield bloco

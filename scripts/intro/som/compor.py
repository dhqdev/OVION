"""
Compõe o som de cada época da intro (public/sons/intro/<época>.mp3).

Música original, marcada nas batidas da animação (src/ovion/intro/roteiro.ts):
os pousos no "n", no "o" e no "i" sobem um arpejo; o "!" é um plim agudo; o
agachar é um rufar que cresce; o mortal é uma escala subindo; a pancada no "i"
é um baque com acorde; a perna devolve com um "boing"; o pingo trava com um
acorde brilhante e faíscas; e o aceno fecha com três notas. Cada época troca
os instrumentos, a escala e a percussão (samba no Carnaval, baião na Junina,
sininhos no Natal...).

As notas viram MIDI e o FluidSynth toca com o banco FluidR3_GM (licença MIT);
os efeitos (vento, boing, baque, brilhos, fogos) são sintetizados aqui com
numpy. Precisa de: fluidsynth, o FluidR3_GM.sf2, ffmpeg (libmp3lame), mido.

    python3 scripts/intro/som/compor.py            # todas as épocas
    python3 scripts/intro/som/compor.py natal      # só uma
"""
import os
import subprocess
import sys
import tempfile
import wave

import mido
import numpy as np

TAXA = 44100
DURACAO = 4.4
BANCO = os.environ.get('SF2', '/usr/share/sounds/sf2/FluidR3_GM.sf2')
SAIDA = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'public', 'sons', 'intro')

# Ritmo da animação: [tempo de roteiro, tempo real], igual a RITMO em roteiro.ts. Os momentos
# abaixo estão em tempo de roteiro; real() converte para o instante em que tocam.
RITMO = [(0, 0), (1.44, 1.08), (2.5, 1.76), (3.64, 2.72), (4.7, 3.42)]


def real(t):
    for (r0, t0), (r1, t1) in zip(RITMO, RITMO[1:]):
        if t <= r1 or (r1, t1) == RITMO[-1]:
            return t0 + (t - r0) * (t1 - t0) / (r1 - r0)
    return t


def entre(a, b):
    """Duração real entre dois tempos de roteiro."""
    return real(b) - real(a)


# Momentos da animação (tempo de roteiro), iguais aos de roteiro.ts.
POUSOS = [0.46, 0.94, 1.44]
OLHA_BAIXO = 1.56
EXCLAMA = 1.82
PULINHO = (1.96, 2.2)
AGACHA = (2.2, 2.5)
SALTO = 2.5
MORTAL = (2.58, 2.97)
PANCADA = 3.04
MOLA = 3.17
PINGO = 3.43
ACENO = [4.02, 4.14, 4.26]

MAIOR = [0, 2, 4, 5, 7, 9, 11]
MENOR = [0, 2, 3, 5, 7, 8, 10]

# Bateria (canal 10 do General MIDI).
BUMBO, BUMBO2, CAIXA, PRATO, SPLASH, CHIMBAL, PANDEIRO_GM, GUIZO = 36, 35, 38, 49, 55, 42, 54, 83
TRIANGULO, TRIANGULO_ABAFADO, CUICA_ABERTA, CUICA, APITO_CURTO, APITO_LONGO = 81, 80, 79, 78, 71, 72
AGOGO_AGUDO, AGOGO_GRAVE, CLAVES, BLOCO_AGUDO, BLOCO_GRAVE, CHOCALHO, SURDO = 67, 68, 75, 76, 77, 70, 41

# ───────────── as épocas ─────────────
# Programas do General MIDI (0 = piano): 8 celesta, 9 glockenspiel, 10 caixinha de música,
# 11 vibrafone, 12 marimba, 13 xilofone, 4 piano elétrico, 19 órgão, 21 acordeão, 24/25 violão,
# 45 pizzicato, 46 harpa, 47 tímpano, 48/49 cordas, 52 coro, 56 trompete, 60 trompa,
# 61 metais, 68 oboé, 71 clarinete, 73 flauta, 79 ocarina, 88/89/91 pads, 98 cristal, 112 sino.

EPOCAS = {
    'padrao': dict(tom=62, escala=MAIOR, pulo=8, corrida=46, baque=48, pad=89, fecho=8, baixo=45, brilho=98,
                   sfx=['vento', 'boing', 'baque', 'faiscas']),
    'natal': dict(tom=60, escala=MAIOR, pulo=9, corrida=8, baque=48, pad=52, fecho=10, baixo=45, brilho=112,
                  guizos=True, sfx=['vento', 'boing', 'baque', 'faiscas']),
    'ano-novo': dict(tom=58, escala=MAIOR, pulo=11, corrida=46, baque=61, pad=48, fecho=56, baixo=47, brilho=98,
                     relogio=True, sfx=['vento', 'boing', 'baque', 'rolha', 'fogos']),
    'carnaval': dict(tom=62, escala=MAIOR, pulo=13, corrida=13, baque=61, pad=61, fecho=56, baixo=33, brilho=11,
                     samba=True, sfx=['vento', 'boing', 'baque', 'faiscas']),
    'pascoa': dict(tom=65, escala=MAIOR, pulo=12, corrida=73, baque=45, pad=49, fecho=73, baixo=45, brilho=9,
                   blocos=True, sfx=['vento', 'boing', 'baque', 'faiscas']),
    'maes': dict(tom=63, escala=MAIOR, pulo=46, corrida=46, baque=49, pad=49, fecho=10, baixo=45, brilho=8,
                 sfx=['vento', 'boing', 'baque', 'faiscas']),
    'namorados': dict(tom=56, escala=MAIOR, pulo=4, corrida=4, baque=49, pad=89, fecho=11, baixo=33, brilho=8,
                      coracao=True, sfx=['vento', 'boing', 'baque', 'faiscas']),
    'junina': dict(tom=55, escala=MAIOR, pulo=21, corrida=21, baque=21, pad=21, fecho=21, baixo=32, brilho=9,
                   baiao=True, sfx=['vento', 'boing', 'baque', 'fogos']),
    'pais': dict(tom=62, escala=MAIOR, pulo=25, corrida=24, baque=60, pad=48, fecho=60, baixo=32, brilho=11,
                 sfx=['vento', 'boing', 'baque', 'faiscas']),
    'criancas': dict(tom=60, escala=MAIOR, pulo=13, corrida=13, baque=61, pad=88, fecho=79, baixo=45, brilho=9,
                     blocos=True, sfx=['apito_sobe', 'boing', 'baque', 'corneta', 'faiscas']),
    'halloween': dict(tom=62, escala=MENOR, pulo=8, corrida=45, baque=19, pad=52, fecho=8, baixo=47, brilho=98,
                      assombrado=True, sfx=['vento', 'boing', 'baque', 'fantasma', 'faiscas']),
}


def grau(cfg, g, oitava=0):
    """Nota do grau `g` (0 = tônica) da escala da época; graus negativos ou acima de 6 mudam de oitava."""
    esc = cfg['escala']
    o, i = divmod(g, len(esc))
    return cfg['tom'] + 12 * (o + oitava) + esc[i]


class Partitura:
    def __init__(self):
        self.eventos = []  # (tempo, canal, nota, força, duração, já em tempo real?)
        self.programas = {}

    def instrumento(self, canal, programa):
        self.programas[canal] = programa

    def nota(self, t, canal, nota, forca=90, dur=0.3, ja_real=False):
        """Uma nota em tempo de roteiro (ou já em tempo real, para os ritmos do fim não mudarem de andamento)."""
        self.eventos.append((t, canal, int(nota), int(max(1, min(127, forca))), dur, ja_real))

    def acorde(self, t, canal, notas, forca=90, dur=0.5, arpejo=0.0):
        for k, n in enumerate(notas):
            self.nota(t + k * arpejo, canal, n, forca, dur)

    def midi(self, caminho):
        arq = mido.MidiFile(ticks_per_beat=960)
        faixa = mido.MidiTrack()
        arq.tracks.append(faixa)
        faixa.append(mido.MetaMessage('set_tempo', tempo=1_000_000))  # 1 batida = 1 s: tick = 1/960 s
        msgs = []
        for canal, prog in self.programas.items():
            msgs.append((0, 0, mido.Message('program_change', channel=canal, program=prog)))
            msgs.append((0, 0, mido.Message('control_change', channel=canal, control=91, value=70)))  # reverberação
        for t, canal, nota, forca, dur, ja_real in self.eventos:
            t = t if ja_real else real(t)
            msgs.append((t, 1, mido.Message('note_on', channel=canal, note=nota, velocity=forca)))
            msgs.append((t + dur, 0, mido.Message('note_off', channel=canal, note=nota, velocity=0)))
        msgs.sort(key=lambda m: (m[0], m[1]))
        agora = 0
        for t, _, m in msgs:
            tick = int(round(t * 960))
            faixa.append(m.copy(time=max(0, tick - agora)))
            agora = max(agora, tick)
        arq.save(caminho)


def compor(nome, cfg):
    p = Partitura()
    PULO, CORRIDA, BAQUE, PAD, FECHO, BAIXO, BRILHO, BAT = 0, 1, 2, 3, 4, 5, 6, 9
    p.instrumento(PULO, cfg['pulo'])
    p.instrumento(CORRIDA, cfg['corrida'])
    p.instrumento(BAQUE, cfg['baque'])
    p.instrumento(PAD, cfg['pad'])
    p.instrumento(FECHO, cfg['fecho'])
    p.instrumento(BAIXO, cfg['baixo'])
    p.instrumento(BRILHO, cfg['brilho'])
    g = lambda n, o=0: grau(cfg, n, o)

    # Entrada: um "pré" bem baixinho enquanto ele vem pulando.
    p.nota(0.02, PULO, g(4, 1), 46, 0.2)
    # Pousos no "n", no "o" e no "i": arpejo subindo (tônica, terça, quinta).
    for t, n in zip(POUSOS, [0, 2, 4]):
        p.nota(t, PULO, g(n, 1), 96, 0.35)
        p.nota(t, BAIXO, g(n, -1), 70, 0.25)
    # Olha para baixo: duas notinhas curiosas.
    p.nota(OLHA_BAIXO, PULO, g(1, 1), 60, 0.15)
    p.nota(OLHA_BAIXO + 0.1, PULO, g(0, 1), 56, 0.2)
    # O "!": plim agudo com apojatura.
    p.nota(EXCLAMA - 0.035, BRILHO, g(4, 2), 80, 0.06)
    p.nota(EXCLAMA, BRILHO, g(0, 3), 112, 0.5)
    # Pulinho de teste.
    p.nota(PULINHO[1], PULO, g(4, 1), 84, 0.2)
    # Agachando: rufar subindo e crescendo.
    passos = 7
    for k in range(passos):
        t = AGACHA[0] + 0.02 + k * (AGACHA[1] - AGACHA[0] - 0.04) / passos
        p.nota(t, PULO, g(k, 1), 50 + k * 8, 0.08)
    # Mortal: escala subindo duas oitavas.
    corrida = 14
    for k in range(corrida):
        t = MORTAL[0] + k * (MORTAL[1] - MORTAL[0]) / corrida
        p.nota(t, CORRIDA, g(k, 1), 62 + k * 3, 0.14)
    # Pancada: baque grave e acorde do quarto grau, curto e forte.
    p.acorde(PANCADA, BAQUE, [g(3, 0), g(5, 0), g(7, 0)], 112, 0.22)
    p.nota(PANCADA, BAIXO, g(3, -1), 112, 0.3)
    # A mola devolve: duas notas rápidas subindo.
    p.nota(MOLA, PULO, g(4, 1), 92, 0.1)
    p.nota(MOLA + 0.07, PULO, g(0, 2), 100, 0.12)
    # Trava no pingo: acorde da tônica com nona, brilho agudo em arpejo.
    p.acorde(PINGO, PAD, [g(0, 0), g(2, 0), g(4, 0), g(8, 0)], 92, 1.9)
    p.nota(PINGO, BAIXO, g(0, -1), 100, 1.2)
    p.acorde(PINGO, BRILHO, [g(0, 2), g(4, 2), g(7, 2), g(9, 2)], 88, 0.9, arpejo=0.045)
    # O aceno: três notas, "tchau!", e o acorde final.
    for t, n in zip(ACENO, [4, 2, 7]):
        p.nota(t, FECHO, g(n, 1), 98 if n == 7 else 88, 0.9 if n == 7 else 0.16)
    p.acorde(ACENO[2], PAD, [g(0, 0), g(4, 0), g(6, 0), g(8, 0)], 70, 1.1)

    # ── percussão da época ── (depois do pingo, em tempo real: o ritmo não pode mudar de andamento)
    P = real(PINGO)
    fim = lambda t, nota, forca, dur=0.1: p.nota(P + t, BAT, nota, forca, dur, ja_real=True)
    if cfg.get('guizos'):
        for k in range(12):
            fim(k * 0.11, GUIZO, 92 if k % 2 == 0 else 62)
        for t in POUSOS:
            p.nota(t, BAT, GUIZO, 70, 0.1)
        fim(0, SPLASH, 70, 0.6)
    if cfg.get('samba'):
        p.nota(EXCLAMA, BAT, CUICA_ABERTA, 110, 0.3)
        fim(0, APITO_CURTO, 100, 0.12)
        fim(0.13, APITO_CURTO, 100, 0.12)
        for k in range(14):
            fim(0.04 + k * 0.09, AGOGO_AGUDO if k % 4 in (0, 3) else CHOCALHO, 96 if k % 4 == 0 else 70, 0.08)
        for t in [0, 0.36, 0.54, 0.9, 1.26]:
            fim(t, SURDO, 118, 0.3)
        p.nota(PANCADA, BAT, SURDO, 127, 0.3)
        fim(0, PRATO, 80, 0.8)
    if cfg.get('baiao'):
        # Baião: zabumba (pontuado) e triângulo nos oito tempos.
        for k in range(14):
            fim(k * 0.09, TRIANGULO if k % 2 else TRIANGULO_ABAFADO, 80 if k % 2 else 60, 0.08)
        for t in [0, 0.27, 0.72, 0.99]:
            fim(t, BUMBO, 116, 0.2)
        for t in POUSOS:
            p.nota(t, BAT, TRIANGULO, 70, 0.1)
        # Sanfona fazendo o acorde no ritmo.
        for t in [0.36, 0.54, 0.9]:
            for n in [g(0, 0), g(2, 0), g(4, 0)]:
                p.nota(P + t, PAD, n, 70, 0.12, ja_real=True)
    if cfg.get('blocos'):
        for t in POUSOS + [PULINHO[1]]:
            p.nota(t, BAT, BLOCO_AGUDO, 90, 0.08)
        fim(0, SPLASH, 60, 0.5)
    if cfg.get('coracao'):
        # Batida de coração: tum-tum depois do pingo.
        for t in [0.02, 0.2, 0.68, 0.86]:
            fim(t, BUMBO2, 104, 0.2)
    if cfg.get('relogio'):
        for k in range(4):
            p.nota(AGACHA[0] - 0.24 + k * 0.12, BAT, CLAVES, 70 + k * 10, 0.06)
        fim(0, PRATO, 96, 1.2)
        fim(0, BUMBO, 120, 0.3)
    if cfg.get('assombrado'):
        p.nota(PANCADA, BAT, BUMBO, 120, 0.3)
        fim(0, SPLASH, 50, 0.6)
    if not any(cfg.get(k) for k in ('samba', 'baiao', 'relogio', 'assombrado', 'coracao')):
        p.nota(PANCADA, BAT, BUMBO, 110, 0.3)
        fim(0, SPLASH, 64, 0.6)
    return p


# ───────────── efeitos sintetizados ─────────────

def _t(dur):
    return np.arange(int(dur * TAXA)) / TAXA


def _env(n, ataque=0.005, queda=6.0):
    t = np.arange(n) / TAXA
    a = np.clip(t / max(ataque, 1e-4), 0, 1)
    return a * np.exp(-queda * t)


def _ruido(n, semente):
    return np.random.default_rng(semente).standard_normal(n)


def _passa_banda(x, centro_hz, q=1.2):
    """Filtro passa-banda (biquad) com a frequência central variando amostra a amostra."""
    y = np.zeros_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i in range(len(x)):
        w0 = 2 * np.pi * min(centro_hz[i], TAXA * 0.45) / TAXA
        alfa = np.sin(w0) / (2 * q)
        b0, b2 = alfa, -alfa
        a0, a1, a2 = 1 + alfa, -2 * np.cos(w0), 1 - alfa
        yi = (b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2) / a0
        x2, x1 = x1, x[i]
        y2, y1 = y1, yi
        y[i] = yi
    return y


def vento(dur, f0, f1, semente=1):
    n = int(dur * TAXA)
    u = np.linspace(0, 1, n)
    centro = f0 * (f1 / f0) ** u
    som = _passa_banda(_ruido(n, semente), centro, q=1.6)
    return som * np.sin(np.pi * u) ** 1.5 * 0.9


def boing(dur, f0, f1, vibrato=9.0):
    t = _t(dur)
    u = t / dur
    f = f0 * (f1 / f0) ** u * (1 + 0.06 * np.sin(2 * np.pi * vibrato * t) * (1 - u))
    fase = 2 * np.pi * np.cumsum(f) / TAXA
    return (np.sin(fase) + 0.25 * np.sin(2 * fase)) * _env(len(t), 0.004, 5.5) * 0.55


def baque():
    t = _t(0.45)
    f = 95 * np.exp(-t * 9) + 42
    corpo = np.sin(2 * np.pi * np.cumsum(f) / TAXA) * np.exp(-t * 9)
    estalo = _ruido(len(t), 5) * np.exp(-t * 60) * 0.35
    return (corpo + estalo) * 0.95


def faiscas(semente=3, quantas=9, dur=0.7):
    rng = np.random.default_rng(semente)
    saida = np.zeros(int(dur * TAXA))
    for k in range(quantas):
        ini = int(rng.uniform(0, dur * 0.6) * TAXA)
        f = rng.uniform(2400, 6200)
        t = _t(0.18)
        ping = np.sin(2 * np.pi * f * t) * _env(len(t), 0.002, 26) * rng.uniform(0.12, 0.25)
        fim = min(len(saida), ini + len(ping))
        saida[ini:fim] += ping[: fim - ini]
    return saida


def fogos(semente=7, dur=1.6):
    rng = np.random.default_rng(semente)
    saida = np.zeros(int(dur * TAXA))
    # Um "pum" grave e depois o crepitar.
    t = _t(0.5)
    saida[: len(t)] += np.sin(2 * np.pi * np.cumsum(70 * np.exp(-t * 4) + 30) / TAXA) * np.exp(-t * 7) * 0.7
    for k in range(70):
        ini = int((0.12 + rng.uniform(0, dur - 0.3)) * TAXA)
        n = int(rng.uniform(0.004, 0.012) * TAXA)
        estalo = _ruido(n, k) * np.exp(-np.arange(n) / (n / 4)) * rng.uniform(0.15, 0.4)
        fim = min(len(saida), ini + n)
        saida[ini:fim] += estalo[: fim - ini]
    return saida


def rolha():
    t = _t(0.18)
    pop = _ruido(len(t), 11) * np.exp(-t * 90) * 0.6
    tom = np.sin(2 * np.pi * np.cumsum(900 * np.exp(-t * 20) + 300) / TAXA) * np.exp(-t * 30) * 0.4
    return pop + tom


def apito(dur, f0, f1):
    t = _t(dur)
    u = t / dur
    f = f0 + (f1 - f0) * (u ** 0.8) + 12 * np.sin(2 * np.pi * 6 * t)
    som = np.sin(2 * np.pi * np.cumsum(f) / TAXA) + 0.03 * _ruido(len(t), 4)
    return som * np.sin(np.pi * u) ** 0.6 * 0.32


def corneta():
    """Língua de sogra: um "prrrr" rasgado e agudo."""
    t = _t(0.55)
    f = 520 + 40 * np.sin(2 * np.pi * 22 * t)
    fase = 2 * np.pi * np.cumsum(f) / TAXA
    serra = 2 * ((fase / (2 * np.pi)) % 1) - 1
    return serra * np.clip(t / 0.02, 0, 1) * np.exp(-t * 3) * 0.22


def fantasma(dur=1.3):
    """Um "uuuu" de teremim: seno com vibrato largo, subindo e descendo."""
    t = _t(dur)
    u = t / dur
    f = 520 + 260 * np.sin(np.pi * u) + 18 * np.sin(2 * np.pi * 5.5 * t)
    return np.sin(2 * np.pi * np.cumsum(f) / TAXA) * np.sin(np.pi * u) ** 1.2 * 0.22


def efeitos(nome, cfg):
    """Os efeitos da época: (tempo real, som, pan) para mixar por cima da música."""
    lista = []
    s = cfg['sfx']
    if 'vento' in s:
        lista.append((real(0.0), vento(entre(0, 0.42), 500, 2200, 1) * 0.35, 0.6))
        lista.append((real(SALTO - 0.04), vento(entre(SALTO - 0.04, SALTO + 0.46), 400, 3200, 2) * 0.55, 0.0))
    if 'apito_sobe' in s:
        lista.append((real(0.02), apito(entre(0.02, 0.42), 700, 1300), 0.5))
        lista.append((real(SALTO - 0.02), apito(entre(SALTO - 0.02, SALTO + 0.44), 600, 2000), 0.0))
        lista.append((real(PANCADA - 0.2), apito(entre(PANCADA - 0.2, PANCADA - 0.02), 1800, 700), 0.0))
    if 'boing' in s:
        for t in POUSOS:
            lista.append((real(t), boing(0.2, 300, 520) * 0.4, 0.0))
        lista.append((real(PULINHO[0]), boing(0.17, 360, 600) * 0.45, 0.0))
        lista.append((real(MOLA), boing(0.34, 220, 760, vibrato=14) * 0.7, 0.0))
    if 'baque' in s:
        lista.append((real(PANCADA), baque(), 0.0))
    if 'faiscas' in s:
        lista.append((real(PINGO), faiscas(3, dur=0.6), 0.0))
        lista.append((real(PANCADA + 0.02), faiscas(9, quantas=5, dur=0.35) * 0.7, 0.0))
    if 'fogos' in s:
        lista.append((real(PINGO + 0.05), fogos(7, dur=1.4) * 0.8, -0.4))
        lista.append((real(PINGO + 0.55), fogos(13, dur=1.0) * 0.55, 0.5))
    if 'rolha' in s:
        lista.append((real(MOLA), rolha(), 0.0))
    if 'corneta' in s:
        lista.append((real(PINGO + 0.05), corneta(), 0.3))
    if 'fantasma' in s:
        lista.append((real(PINGO + 0.2), fantasma(1.1), -0.2))
    return lista


# ───────────── montar e gravar ─────────────

def ler_wav(caminho):
    with wave.open(caminho) as w:
        dados = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768
        return dados.reshape(-1, w.getnchannels())


def gerar(nome):
    cfg = EPOCAS[nome]
    with tempfile.TemporaryDirectory() as pasta:
        mid, wav = os.path.join(pasta, 'm.mid'), os.path.join(pasta, 'm.wav')
        compor(nome, cfg).midi(mid)
        subprocess.run(['fluidsynth', '-ni', '-q', '-g', '0.9', '-r', str(TAXA), '-F', wav, BANCO, mid], check=True)
        musica = ler_wav(wav)
    total = int(DURACAO * TAXA)
    mix = np.zeros((total, 2))
    n = min(total, len(musica))
    mix[:n] += musica[:n]
    pico_musica = np.abs(mix).max() or 1
    mix *= 0.8 / pico_musica
    for t, som, pan in efeitos(nome, cfg):
        ini = int(t * TAXA)
        fim = min(total, ini + len(som))
        if fim <= ini:
            continue
        esq, dir_ = np.sqrt((1 - pan) / 2), np.sqrt((1 + pan) / 2)
        mix[ini:fim, 0] += som[: fim - ini] * esq * 0.75
        mix[ini:fim, 1] += som[: fim - ini] * dir_ * 0.75
    # Some no fim e normaliza (pico em -1 dB).
    queda = int(0.5 * TAXA)
    mix[-queda:] *= np.linspace(1, 0, queda)[:, None] ** 2
    mix *= 0.89 / (np.abs(mix).max() or 1)
    os.makedirs(SAIDA, exist_ok=True)
    destino = os.path.join(SAIDA, f'{nome}.mp3')
    pcm = (mix * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(TAXA), '-ac', '2', '-i', '-',
                    '-codec:a', 'libmp3lame', '-b:a', '112k', destino], input=pcm, check=True)
    return destino


if __name__ == '__main__':
    nomes = sys.argv[1:] or list(EPOCAS)
    for nome in nomes:
        print(gerar(nome))

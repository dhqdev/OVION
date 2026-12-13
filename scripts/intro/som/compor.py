"""
Compõe o som de cada época da intro (public/sons/intro/<época>.mp3).

Música e efeitos originais, sintetizados aqui do zero (numpy + scipy, sem
banco de sons): sinos por FM, cordas e metais por serras filtradas, violão e
harpa por Karplus-Strong, coro por formantes, tudo num reverb de sala grande.
O desenho é o de uma vinheta de cinema, curta e marcante:

  chegada da época  →  pousos em arpejo  →  "!" num sino  →  subida (riser e
  rufar) no salto e no mortal  →  a pancada no "i" ("TA": impacto grave)  →
  o pingo ("DUM": acorde cheio que abre, com brilho)  →  o aceno, três notas
  que são a assinatura do Ovion, e a cauda do reverb.

Cada época troca instrumentos, tom, percussão e a chegada: sinos de trenó no
Natal, samba no Carnaval, baião na Junina, teremim e órgão no Halloween...

Os momentos batem com a animação: a chegada (src/ovion/intro/chegada.ts,
PRELUDIO e SONS_DA_CHEGADA) e o roteiro (src/ovion/intro/roteiro.ts, RITMO).

    pip install numpy scipy       # e ffmpeg com libmp3lame
    python3 scripts/intro/som/compor.py            # todas as épocas
    python3 scripts/intro/som/compor.py natal      # só uma
    python3 scripts/intro/som/compor.py natal --wav   # grava também um .wav em /tmp
"""
import os
import subprocess
import sys

import numpy as np
from scipy import signal

TAXA = 44100
SAIDA = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'public', 'sons', 'intro')

# ───────────── tempo (igual a chegada.ts e roteiro.ts) ─────────────

PRELUDIO = 0.82
RITMO = [(0, 0), (1.44, 1.08), (2.5, 1.76), (3.64, 2.72), (4.7, 3.42)]
DURACAO = PRELUDIO + RITMO[-1][1] + 1.25


def real(t):
    """Instante real (desde o começo da intro, com a chegada) de um tempo de roteiro."""
    for (r0, t0), (r1, t1) in zip(RITMO, RITMO[1:]):
        if t <= r1 or (r1, t1) == RITMO[-1]:
            return PRELUDIO + t0 + (t - r0) * (t1 - t0) / (r1 - r0)
    return PRELUDIO + t


POUSOS = [0.46, 0.94, 1.44]
OLHA_BAIXO = 1.56
EXCLAMA = 1.82
PULINHO = 2.2
AGACHA = (2.2, 2.5)
SALTO = 2.5
MORTAL = (2.58, 2.97)
PANCADA = 3.04
MOLA = 3.17
PINGO = 3.43
PULO_ALEGRE = 3.94
ACENO = [4.02, 4.14, 4.26]

# Quando a chegada "estoura" (tempo real), igual a SONS_DA_CHEGADA em chegada.ts.
POP = {'cometa': 0.5, 'presente': 0.56, 'foguete': 0.46, 'canhao': 0.6, 'ovo': 0.62, 'flor': 0.56,
       'balao-coracao': PRELUDIO, 'balao-junino': PRELUDIO, 'aviao': PRELUDIO, 'bolha': 0.7, 'fumaca': 0.4}

MAIOR = [0, 2, 4, 5, 7, 9, 11]
MENOR = [0, 2, 3, 5, 7, 8, 10]


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


# ───────────── blocos básicos ─────────────

def _t(dur):
    return np.arange(int(dur * TAXA)) / TAXA


def ruido(n, semente):
    return np.random.default_rng(semente).uniform(-1, 1, n)


def envelope(n, ataque=0.005, queda=0.5, sustenta=0.0, solta=0.05, dur=None):
    """Ataque linear, queda exponencial até `sustenta` e soltura no fim."""
    t = np.arange(n) / TAXA
    a = np.clip(t / max(ataque, 1e-4), 0, 1)
    d = sustenta + (1 - sustenta) * np.exp(-np.maximum(0, t - ataque) / max(queda, 1e-4))
    e = a * d
    fim = dur if dur is not None else n / TAXA
    r = np.clip((fim - t) / max(solta, 1e-4), 0, 1)
    return e * r


def passa_baixa(x, fc, ordem=2):
    fc = min(fc, TAXA * 0.45)
    return signal.sosfilt(signal.butter(ordem, fc, 'low', fs=TAXA, output='sos'), x)


def passa_alta(x, fc, ordem=2):
    return signal.sosfilt(signal.butter(ordem, fc, 'high', fs=TAXA, output='sos'), x)


def passa_banda(x, f0, largura, ordem=2):
    lo, hi = max(20, f0 - largura / 2), min(TAXA * 0.45, f0 + largura / 2)
    return signal.sosfilt(signal.butter(ordem, [lo, hi], 'band', fs=TAXA, output='sos'), x)


def filtro_que_anda(x, cortes, tipo='low', bloco=256, banda=None):
    """Filtro com corte que muda no tempo (`cortes`: um valor por amostra), em blocos."""
    y = np.zeros_like(x)
    zi = None
    for i in range(0, len(x), bloco):
        fc = float(np.clip(cortes[min(i, len(cortes) - 1)], 40, TAXA * 0.45))
        if tipo == 'band':
            lo, hi = max(30, fc - banda / 2), min(TAXA * 0.45, fc + banda / 2)
            sos = signal.butter(2, [lo, hi], 'band', fs=TAXA, output='sos')
        else:
            sos = signal.butter(2, fc, tipo, fs=TAXA, output='sos')
        if zi is None or zi.shape[0] != sos.shape[0]:
            zi = np.zeros((sos.shape[0], 2))
        y[i:i + bloco], zi = signal.sosfilt(sos, x[i:i + bloco], zi=zi)
    return y


def serra(f, t, fase=0.0):
    """Serra com menos serrilhado (soma de harmônicos até ~12 kHz)."""
    f = np.atleast_1d(f)
    fase_t = 2 * np.pi * np.cumsum(np.broadcast_to(f, t.shape)) / TAXA + fase
    f0 = float(np.max(f))
    n = max(1, min(40, int(12000 / max(f0, 1))))
    s = np.zeros_like(t)
    for k in range(1, n + 1):
        s += np.sin(k * fase_t) / k
    return s * (2 / np.pi)


def vibrato(t, f, prof=0.004, vel=5.2, atraso=0.15):
    return f * (1 + prof * np.clip(t / max(atraso, 1e-3), 0, 1) * np.sin(2 * np.pi * vel * t))


# ───────────── instrumentos ─────────────

def sino(f, dur=2.4, brilho=1.0, razao=3.5):
    """Sino de FM: o brilho do ataque vai sumindo e fica a nota limpa."""
    t = _t(dur)
    ind = brilho * 2.2 * np.exp(-t * 5)
    mod = np.sin(2 * np.pi * f * razao * t) * ind
    som = np.sin(2 * np.pi * f * t + mod) + 0.25 * np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t * 3)
    return som * envelope(len(t), 0.002, dur * 0.32, solta=0.08) * 0.5


def celesta(f, dur=1.4):
    """Celesta / caixinha de música: parciais de lâmina metálica, ataque de martelinho."""
    t = _t(dur)
    som = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * f * 4.0 * t) * np.exp(-t * 9)
           + 0.12 * np.sin(2 * np.pi * f * 9.9 * t) * np.exp(-t * 20))
    return som * envelope(len(t), 0.0015, 0.5, solta=0.05) * 0.45


def glock(f, dur=1.6):
    t = _t(dur)
    som = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * d) for r, a, d in [(1, 1, 2.2), (2.76, 0.4, 6), (5.4, 0.22, 12), (8.93, 0.1, 20)])
    return som * envelope(len(t), 0.001, 0.9, solta=0.05) * 0.42


def marimba(f, dur=0.9, brilho=1.0):
    """Marimba / xilofone: madeira, parcial 4x e um toque de baqueta."""
    t = _t(dur)
    som = np.sin(2 * np.pi * f * t) * np.exp(-t * 5) + 0.3 * brilho * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t * 14)
    clique = passa_banda(ruido(len(t), int(f)), f * 4, f * 3) * np.exp(-t * 200) * 0.4
    return (som + clique) * envelope(len(t), 0.001, 1, solta=0.04) * 0.55


def rhodes(f, dur=1.6):
    """Piano elétrico (FM): ataque de sininho que vira um timbre quente."""
    t = _t(dur)
    mod = np.sin(2 * np.pi * f * t) * 1.6 * np.exp(-t * 3)
    tine = 0.18 * np.sin(2 * np.pi * f * 14 * t) * np.exp(-t * 25)
    som = np.sin(2 * np.pi * f * t + mod) + tine
    trem = 1 + 0.08 * np.sin(2 * np.pi * 4.5 * t)
    return som * trem * envelope(len(t), 0.003, 0.9, solta=0.1) * 0.42


def corda_dedilhada(f, dur=1.2, brilho=0.5, semente=1):
    """Violão / harpa por Karplus-Strong."""
    n = int(dur * TAXA)
    p = max(2, int(round(TAXA / f)))
    exc = passa_baixa(ruido(p, semente), 1500 + 6000 * brilho)
    x = np.zeros(n)
    x[:p] = exc
    g = 0.996
    a = np.zeros(p + 2)
    a[0] = 1
    a[p] -= g * 0.5
    a[p + 1] -= g * 0.5
    y = signal.lfilter([1], a, x)
    return y * envelope(n, 0.001, dur, solta=0.08) * 0.6


def pad(freqs, dur, ataque=0.25, solta=0.6, brilho=1.0, abre=None, vozes=5, desafina=0.12, semente=0):
    """Supersaw macio: serras desafinadas, filtro que abre (`abre`: corte de, para)."""
    t = _t(dur)
    rng = np.random.default_rng(semente)
    s = np.zeros_like(t)
    for f in freqs:
        for v in range(vozes):
            d = (v - (vozes - 1) / 2) / max(1, (vozes - 1) / 2) * desafina
            s += serra(f * 2 ** (d / 12), t, rng.uniform(0, 6.28)) / vozes
    de, para = abre if abre else (800 * brilho, 3500 * brilho)
    cortes = de + (para - de) * (1 - np.exp(-t / max(0.08, dur * 0.25)))
    s = filtro_que_anda(s, cortes)
    return s * envelope(len(t), ataque, 99, sustenta=1, solta=solta) / max(1, len(freqs)) ** 0.6 * 0.6


def cordas(freqs, dur, ataque=0.12, solta=0.5, brilho=1.0, semente=0):
    t = _t(dur)
    s = np.zeros_like(t)
    for k, f in enumerate(freqs):
        for d in (-0.06, 0.07):
            fv = vibrato(t, f * 2 ** (d / 12), 0.005, 5.3 + k * 0.2, 0.25)
            s += serra(fv, t, k + d) / 2
    s = passa_baixa(s, 2600 * brilho, 2)
    s = passa_alta(s, 120)
    return s * envelope(len(t), ataque, 99, sustenta=1, solta=solta) / max(1, len(freqs)) ** 0.6 * 0.6


def metais(freqs, dur, ataque=0.05, solta=0.25, forca=1.0):
    """Naipe de metais: serra com o filtro abrindo no ataque (o "bláá")."""
    t = _t(dur)
    s = np.zeros_like(t)
    for k, f in enumerate(freqs):
        fv = vibrato(t, f, 0.004, 5.5, 0.3)
        s += serra(fv, t, k) + 0.6 * serra(fv * 1.003, t, k + 1)
    cortes = 600 + 3800 * forca * np.exp(-t * 3) + 900
    s = filtro_que_anda(s, cortes)
    return s * envelope(len(t), ataque, 99, sustenta=1, solta=solta) / max(1, len(freqs)) ** 0.6 * 0.35


def coro(freqs, dur, ataque=0.3, solta=0.6, vogal='a'):
    """Coro "aah"/"ooh": pad passado em formantes."""
    base = pad(freqs, dur, ataque, solta, abre=(5000, 5000), vozes=4, desafina=0.18, semente=3)
    form = {'a': [(800, 1), (1150, 0.6), (2900, 0.25)], 'o': [(450, 1), (800, 0.5), (2830, 0.15)]}[vogal]
    s = sum(a * passa_banda(base, f, f * 0.22) for f, a in form)
    return s * 2.2


def acordeao(freqs, dur, ataque=0.04, solta=0.12):
    """Sanfona: palhetas (ondas quadradas) desafinadas, com fole (tremolo)."""
    t = _t(dur)
    s = np.zeros_like(t)
    for f in freqs:
        for d in (-0.08, 0.0, 0.09):
            fase = 2 * np.pi * np.cumsum(np.full_like(t, f * 2 ** (d / 12))) / TAXA
            s += sum(np.sin(k * fase) / k for k in (1, 3, 5, 7, 9))
    s = passa_baixa(s, 3200)
    trem = 1 + 0.12 * np.sin(2 * np.pi * 6 * t)
    return s * trem * envelope(len(t), ataque, 99, sustenta=1, solta=solta) / len(freqs) ** 0.6 * 0.18


def flauta(f, dur, ataque=0.05):
    t = _t(dur)
    fv = vibrato(t, f, 0.006, 5, 0.12)
    fase = 2 * np.pi * np.cumsum(fv) / TAXA
    s = np.sin(fase) + 0.12 * np.sin(2 * fase) + 0.05 * np.sin(3 * fase)
    sopro = passa_banda(ruido(len(t), int(f)), f * 2, f * 2) * 0.12
    return (s + sopro) * envelope(len(t), ataque, 99, sustenta=1, solta=0.08) * 0.35


def orgao(freqs, dur, ataque=0.03, solta=0.3):
    t = _t(dur)
    s = np.zeros_like(t)
    for f in freqs:
        for r, a in [(0.5, 0.5), (1, 1), (2, 0.6), (3, 0.3), (4, 0.25), (8, 0.1)]:
            s += a * np.sin(2 * np.pi * f * r * t)
    leslie = 1 + 0.15 * np.sin(2 * np.pi * 6.5 * t)
    return s * leslie * envelope(len(t), ataque, 99, sustenta=1, solta=solta) / len(freqs) ** 0.6 * 0.16


def teremim(f0, f1, dur):
    t = _t(dur)
    u = t / dur
    f = f0 * (f1 / f0) ** (np.sin(np.pi * u * 0.5) ** 2)
    f = f * (1 + 0.018 * np.sin(2 * np.pi * 5.8 * t))
    s = np.sin(2 * np.pi * np.cumsum(f) / TAXA)
    s += 0.15 * np.sin(2 * 2 * np.pi * np.cumsum(f) / TAXA)
    return s * np.sin(np.pi * u) ** 0.8 * 0.3


def baixo(f, dur=0.6):
    t = _t(dur)
    s = np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t) * np.exp(-t * 6)
    return s * envelope(len(t), 0.004, dur * 0.6, solta=0.06) * 0.6


# ───────────── percussão e efeitos ─────────────

def impacto(forca=1.0, grave=48, semente=1):
    """O "TA": queda de grave (sub), corpo de tambor, ar e um estalo de cima."""
    t = _t(2.2)
    f = grave * 2.6 * np.exp(-t * 18) + grave
    sub = np.sin(2 * np.pi * np.cumsum(f) / TAXA) * np.exp(-t * 2.6)
    corpo = passa_baixa(ruido(len(t), semente), 900) * np.exp(-t * 14) * 0.9
    ar = passa_banda(ruido(len(t), semente + 1), 3500, 5000) * np.exp(-t * 7) * 0.22
    estalo = passa_alta(ruido(len(t), semente + 2), 2500) * np.exp(-t * 60) * 0.5
    return (sub * 1.2 + corpo + ar + estalo) * forca * 0.7


def riser(dur, f0=300, f1=4000, semente=2, tom=True):
    """Subida: ruído com filtro subindo e um tom que sobe junto, crescendo."""
    t = _t(dur)
    u = t / dur
    cortes = f0 * (f1 / f0) ** (u ** 1.6)
    s = filtro_que_anda(ruido(len(t), semente), cortes, 'band', banda=900) * 1.3
    if tom:
        ft = (f0 * 0.6) * (f1 * 0.3 / (f0 * 0.6)) ** (u ** 1.8)
        s += 0.22 * np.sin(2 * np.pi * np.cumsum(ft) / TAXA)
    return s * u ** 2.2 * 0.5


def whoosh(dur, f0=500, f1=2500, semente=3):
    t = _t(dur)
    u = t / dur
    cortes = f0 + (f1 - f0) * np.sin(np.pi * u) ** 1.5
    s = filtro_que_anda(ruido(len(t), semente), cortes, 'band', banda=1200)
    return s * np.sin(np.pi * u) ** 1.4 * 0.45


def brilhos(dur, n=24, fmin=2500, fmax=7000, semente=4, forca=1.0):
    """Faíscas: pings agudos espalhados, cada um com seu lado."""
    rng = np.random.default_rng(semente)
    tot = int(dur * TAXA)
    e, d = np.zeros(tot), np.zeros(tot)
    for _ in range(n):
        ini = int(rng.uniform(0, dur * 0.85) * TAXA) if n > 1 else 0
        f = rng.uniform(fmin, fmax)
        t = _t(rng.uniform(0.15, 0.45))
        p = np.sin(2 * np.pi * f * t) * np.exp(-t * rng.uniform(12, 30)) * rng.uniform(0.3, 1) * (1 - ini / tot) ** 0.7
        lado = rng.uniform(0, 1)
        fim = min(tot, ini + len(p))
        e[ini:fim] += p[: fim - ini] * (1 - lado)
        d[ini:fim] += p[: fim - ini] * lado
    return np.stack([e, d], 1) * 0.22 * forca


def guizos(dur, golpes, semente=5):
    """Sinos de trenó: chacoalhadas de guizos (ruído agudo ressonante em rajadas)."""
    tot = int(dur * TAXA)
    s = np.zeros(tot)
    rng = np.random.default_rng(semente)
    for tg, forca in golpes:
        for k in range(7):
            ini = int((tg + k * 0.012 + rng.uniform(0, 0.006)) * TAXA)
            t = _t(0.25)
            p = sum(np.sin(2 * np.pi * f * t) for f in rng.uniform(4800, 9200, 3)) * np.exp(-t * 28)
            p += passa_alta(ruido(len(t), k + semente), 6000) * np.exp(-t * 45) * 0.6
            fim = min(tot, ini + len(p))
            if ini < tot:
                s[ini:fim] += p[: fim - ini] * forca * (1 - k / 9)
    return s * 0.05


def surdo(forca=1.0):
    t = _t(0.6)
    f = 70 + 40 * np.exp(-t * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / TAXA) * np.exp(-t * 6) * forca * 0.8


def zabumba(forca=1.0):
    t = _t(0.4)
    f = 85 + 60 * np.exp(-t * 40)
    s = np.sin(2 * np.pi * np.cumsum(f) / TAXA) * np.exp(-t * 9)
    s += passa_baixa(ruido(len(t), 9), 1500) * np.exp(-t * 40) * 0.4
    return s * forca * 0.7


def tamborim(forca=1.0, semente=6):
    t = _t(0.12)
    s = np.sin(2 * np.pi * 900 * t) * np.exp(-t * 60) + passa_alta(ruido(len(t), semente), 3000) * np.exp(-t * 70) * 0.7
    return s * forca * 0.32


def agogo(f, forca=1.0):
    t = _t(0.35)
    s = np.sin(2 * np.pi * f * t) + 0.5 * np.sin(2 * np.pi * f * 2.7 * t) * np.exp(-t * 12)
    return s * np.exp(-t * 9) * forca * 0.22


def chocalho(dur, passo, semente=7, forca=1.0):
    tot = int(dur * TAXA)
    s = np.zeros(tot)
    for k in range(int(dur / passo)):
        ini = int(k * passo * TAXA)
        t = _t(0.07)
        p = passa_alta(ruido(len(t), semente + k), 5000) * np.exp(-t * 55) * (1.0 if k % 4 == 0 else 0.55)
        fim = min(tot, ini + len(p))
        s[ini:fim] += p[: fim - ini]
    return s * 0.12 * forca


def triangulo(forca=1.0, aberto=True):
    t = _t(0.8 if aberto else 0.08)
    s = sum(np.sin(2 * np.pi * f * t) for f in (4200, 6300, 7900)) / 3
    return s * np.exp(-t * (4 if aberto else 60)) * forca * 0.14


def caixa_rufo(dur, semente=8, forca=1.0):
    """Rufar de caixa que cresce."""
    t = _t(dur)
    u = t / dur
    golpes = (np.sin(2 * np.pi * (14 + 16 * u) * t) > 0.6).astype(float)
    env = signal.lfilter([1], [1, -0.995], golpes) * 0.02
    s = passa_banda(ruido(len(t), semente), 3000, 4500) * env
    return s * (0.15 + 0.85 * u ** 2) * forca * 0.8


def timpano_rufo(dur, f=55, forca=1.0):
    t = _t(dur)
    u = t / dur
    s = np.sin(2 * np.pi * f * t) * (1 + 0.5 * np.sin(2 * np.pi * 18 * t))
    s += passa_baixa(ruido(len(t), 10), 300) * 0.4
    return s * (0.1 + 0.9 * u ** 2) * forca * 0.35


def pop(f0=400, f1=1400, dur=0.12):
    """Rolha / bolha: um "plóp" curto subindo."""
    t = _t(dur)
    f = f0 * (f1 / f0) ** (t / dur)
    return np.sin(2 * np.pi * np.cumsum(f) / TAXA) * np.exp(-t * 30) * 0.5


def estalo(n=4, semente=11):
    """Casca rachando: estalinhos secos."""
    rng = np.random.default_rng(semente)
    tot = int(0.25 * TAXA)
    s = np.zeros(tot)
    for k in range(n):
        ini = int(rng.uniform(0, 0.2) * TAXA)
        t = _t(0.02)
        p = passa_banda(ruido(len(t), k + semente), 2500, 3000) * np.exp(-t * 300)
        s[ini:ini + len(p)] += p[: tot - ini]
    return s * 0.9


def fogos(dur, n=40, semente=12):
    """Estalos de fogos: um "pof" grave e a chuva de estalinhos."""
    rng = np.random.default_rng(semente)
    tot = int(dur * TAXA)
    s = np.zeros(tot)
    t = _t(0.5)
    s[: len(t)] += passa_baixa(ruido(len(t), semente), 400) * np.exp(-t * 9) * 1.4
    for k in range(n):
        ini = int((0.08 + rng.uniform(0, dur - 0.2)) * TAXA)
        m = int(rng.uniform(0.003, 0.01) * TAXA)
        p = ruido(m, semente + k) * np.exp(-np.arange(m) / (m / 4)) * rng.uniform(0.2, 0.5)
        s[ini:ini + m] += p[: tot - ini]
    return s * 0.5


def apito(dur=0.45, f0=1800, f1=2600):
    t = _t(dur)
    u = t / dur
    f = f0 + (f1 - f0) * u + 30 * np.sin(2 * np.pi * 28 * t)
    s = np.sin(2 * np.pi * np.cumsum(f) / TAXA) + 0.1 * ruido(len(t), 13)
    return s * np.sin(np.pi * u) ** 0.4 * 0.16


def tique(semente=14):
    t = _t(0.05)
    return (np.sin(2 * np.pi * 2400 * t) * 0.5 + passa_alta(ruido(len(t), semente), 4000)) * np.exp(-t * 120) * 0.25


def asas(dur, n=8, semente=15):
    """Morcegos batendo asa: sopros curtos de ruído grave."""
    tot = int(dur * TAXA)
    s = np.zeros(tot)
    for k in range(n):
        ini = int(k * dur / n * TAXA)
        t = _t(0.06)
        p = passa_banda(ruido(len(t), semente + k), 700, 600) * np.sin(np.pi * t / 0.06)
        s[ini:ini + len(p)] += p[: tot - ini]
    return s * 0.35


def crepitar(dur, semente=16):
    """Fogueira estalando."""
    rng = np.random.default_rng(semente)
    tot = int(dur * TAXA)
    s = passa_baixa(ruido(tot, semente), 600) * 0.05
    for k in range(int(dur * 18)):
        ini = int(rng.uniform(0, dur) * TAXA)
        m = int(rng.uniform(0.002, 0.008) * TAXA)
        s[ini:ini + m] += ruido(m, k + semente)[: tot - ini] * rng.uniform(0.1, 0.4)
    return s * 0.6


# ───────────── mixagem ─────────────

class Mix:
    def __init__(self, dur):
        self.n = int(dur * TAXA)
        self.seco = np.zeros((self.n, 2))
        self.molhado = np.zeros((self.n, 2))

    def por(self, t, som, vol=1.0, pan=0.0, reverb=0.3):
        """Põe um som (mono ou estéreo) no instante t, com volume, lado (-1 a 1) e quanto vai para o reverb."""
        if som.ndim == 1:
            esq, dir_ = np.sqrt((1 - pan) / 2), np.sqrt((1 + pan) / 2)
            som = np.stack([som * esq, som * dir_], 1) * np.sqrt(2)
        # Dinâmica de vinheta: a chegada e os pulos mais contidos, para a pancada e o pingo soarem grandes.
        vol *= 0.5 + 0.5 * float(np.clip((t - real(AGACHA[0])) / (real(PANCADA) - real(AGACHA[0])), 0, 1))
        ini = int(t * TAXA)
        if ini >= self.n:
            return
        ini0 = max(0, ini)
        corte = ini0 - ini
        fim = min(self.n, ini + len(som))
        pedaco = som[corte: corte + fim - ini0] * vol
        self.seco[ini0:fim] += pedaco
        self.molhado[ini0:fim] += pedaco * reverb

    def final(self, sala=2.2, brilho_sala=6000):
        # Reverb de sala grande: resposta ao impulso de ruído que decai, escurecendo com o tempo.
        n = int(sala * TAXA)
        t = np.arange(n) / TAXA
        ir = []
        for lado in (0, 1):
            r = ruido(n, 100 + lado)
            claro = passa_baixa(r, brilho_sala) * np.exp(-t * 6.9 / (sala * 0.45))
            escuro = passa_baixa(r, 1800) * np.exp(-t * 6.9 / sala)
            x = claro * 0.5 + escuro
            x[: int(0.018 * TAXA)] = 0  # pré-atraso
            ir.append(x / np.sqrt(np.sum(x ** 2)))
        mol = np.stack([signal.fftconvolve(self.molhado[:, k], ir[k])[: self.n] for k in (0, 1)], 1)
        mol = passa_alta(mol.T, 160).T
        mix = self.seco + mol * 0.9
        mix = passa_alta(mix.T, 28).T
        # Cola leve (compressão suave) e teto.
        pico = np.abs(mix).max() or 1
        mix = mix / pico * 1.15
        mix = np.tanh(mix) / np.tanh(1.15)
        queda = int(0.35 * TAXA)
        mix[-queda:] *= np.linspace(1, 0, queda)[:, None] ** 2
        mix[: int(0.004 * TAXA)] *= np.linspace(0, 1, int(0.004 * TAXA))[:, None]
        return mix * (0.89 / (np.abs(mix).max() or 1))


# ───────────── as épocas ─────────────
# tom: nota MIDI da tônica. lider: o instrumento das notas (pousos, aceno); brilho: o sino de cima;
# corpo: o acorde do pingo; chegada: o tipo (chegada.ts).

EPOCAS = {
    'padrao': dict(tom=62, escala=MAIOR, lider='celesta', brilho='sino', corpo=['pad', 'cordas'], chegada='cometa', sala=2.4),
    'natal': dict(tom=60, escala=MAIOR, lider='glock', brilho='sino', corpo=['coro', 'cordas'], chegada='presente', guizos=True, sala=2.6),
    'ano-novo': dict(tom=58, escala=MAIOR, lider='celesta', brilho='sino', corpo=['metais', 'cordas', 'pad'], chegada='foguete', relogio=True, sala=2.6),
    'carnaval': dict(tom=62, escala=MAIOR, lider='marimba', brilho='glock', corpo=['metais', 'pad'], chegada='canhao', samba=True, sala=1.6),
    'pascoa': dict(tom=65, escala=MAIOR, lider='marimba', brilho='glock', corpo=['cordas', 'flauta'], chegada='ovo', sala=2.0),
    'maes': dict(tom=63, escala=MAIOR, lider='harpa', brilho='celesta', corpo=['cordas', 'pad'], chegada='flor', sala=2.6),
    'namorados': dict(tom=56, escala=MAIOR, lider='rhodes', brilho='celesta', corpo=['pad', 'cordas'], chegada='balao-coracao', sala=2.4, setima=True),
    'junina': dict(tom=55, escala=MAIOR, lider='violao', brilho='glock', corpo=['acordeao'], chegada='balao-junino', baiao=True, sala=1.5),
    'pais': dict(tom=62, escala=MAIOR, lider='violao', brilho='celesta', corpo=['metais', 'cordas'], chegada='aviao', sala=2.2),
    'criancas': dict(tom=60, escala=MAIOR, lider='marimba', brilho='glock', corpo=['pad', 'metais'], chegada='bolha', toy=True, sala=1.8),
    'halloween': dict(tom=62, escala=MENOR, lider='celesta', brilho='sino', corpo=['orgao', 'coro'], chegada='fumaca', assombrado=True, sala=3.0),
}


def grau(cfg, g, oitava=0):
    esc = cfg['escala']
    o, i = divmod(g, len(esc))
    return cfg['tom'] + 12 * (o + oitava) + esc[i]


def tocar(nome, f, dur=1.4, semente=1):
    if nome == 'celesta':
        return celesta(f, dur)
    if nome == 'glock':
        return glock(f, dur)
    if nome == 'sino':
        return sino(f, max(dur, 2.0))
    if nome == 'marimba':
        return marimba(f, min(dur, 1.0))
    if nome == 'rhodes':
        return rhodes(f, dur)
    if nome == 'harpa':
        a, b = corda_dedilhada(f, dur, 0.35, semente), celesta(f, dur)
        return a + 0.4 * b * np.exp(-np.arange(len(b)) / TAXA * 3)
    if nome == 'violao':
        return corda_dedilhada(f, dur, 0.6, semente)
    raise ValueError(nome)


def acorde_cheio(cfg, nomes, notas, dur, forca=1.0):
    fs = [hz(n) for n in notas]
    s = np.zeros(int(dur * TAXA))
    for nome in nomes:
        if nome == 'pad':
            x = pad(fs, dur, 0.18, 0.7, abre=(500, 5200), semente=2)
        elif nome == 'cordas':
            x = cordas(fs, dur, 0.1, 0.6)
        elif nome == 'metais':
            x = metais(fs[:3], dur, 0.03, 0.4, forca)
        elif nome == 'coro':
            x = coro(fs, dur, 0.15, 0.7)
        elif nome == 'acordeao':
            x = acordeao(fs, dur, 0.03, 0.25)
        elif nome == 'orgao':
            x = orgao(fs, dur, 0.04, 0.5)
        elif nome == 'flauta':
            x = flauta(fs[-1] * 2, dur, 0.08) * 0.7
        s[: len(x)] += x[: len(s)]
    return s / len(nomes) ** 0.5


def chegada(m, cfg):
    """O som da chegada da época (antes dos pulos)."""
    tipo = cfg['chegada']
    tp = POP[tipo]
    g = lambda n, o=0: hz(grau(cfg, n, o))
    if tipo == 'cometa':
        m.por(0.0, whoosh(0.55, 900, 5000), 0.9, 0.6, 0.5)
        m.por(0.02, riser(0.5, 1500, 7000, tom=False), 0.5, 0.5, 0.6)
        m.por(tp, brilhos(0.9, 26, 3000, 8000, 21), 1.0, 0, 0.7)
        m.por(tp, sino(g(4, 2), 2.0, 0.8), 0.6, 0.4, 0.7)
    elif tipo == 'presente':
        m.por(0.0, whoosh(0.45, 300, 1400), 0.6, 0.4, 0.4)
        m.por(0.42, impacto(0.25, 90, 3), 0.8, 0.3, 0.2)
        m.por(tp, pop(500, 1600, 0.14), 0.9, 0.3, 0.3)
        m.por(tp, brilhos(0.8, 20, 3500, 8000, 22), 1.0, 0.3, 0.7)
    elif tipo == 'foguete':
        m.por(0.0, apito(0.46, 900, 3200), 0.9, 0.4, 0.4)
        m.por(0.0, riser(0.46, 600, 5000, tom=False), 0.4, 0.4, 0.3)
        m.por(tp, fogos(1.4, 46, 23), 1.0, 0.2, 0.6)
        m.por(tp, brilhos(1.0, 34, 2500, 7500, 24), 1.0, 0, 0.6)
    elif tipo == 'canhao':
        m.por(0.1, whoosh(0.3, 200, 800), 0.5, 0.5, 0.2)
        m.por(tp, impacto(0.45, 70, 4), 0.9, 0.3, 0.3)
        m.por(tp, fogos(1.0, 40, 25), 0.7, 0.1, 0.5)
        m.por(tp, apito(0.3, 2200, 2600), 0.6, -0.3, 0.3)
    elif tipo == 'ovo':
        m.por(0.34, impacto(0.18, 110, 5), 0.7, 0.3, 0.2)
        for k in range(3):
            m.por(0.44 + k * 0.06, marimba(g(4 - k, 1), 0.3), 0.25, 0.3, 0.3)
        m.por(tp - 0.04, estalo(5, 26), 1.0, 0.3, 0.3)
        m.por(tp, brilhos(0.8, 20, 3000, 7500, 27), 1.0, 0.2, 0.7)
    elif tipo == 'flor':
        m.por(0.0, riser(0.56, 400, 3000), 0.45, 0.3, 0.5)
        for k in range(6):
            m.por(0.3 + k * 0.045, corda_dedilhada(g(k, 1), 1.0, 0.4, k), 0.4, 0.3, 0.6)
        m.por(tp, brilhos(0.9, 22, 3000, 7000, 28), 1.0, 0.2, 0.7)
    elif tipo in ('balao-coracao', 'balao-junino'):
        m.por(0.0, whoosh(0.8, 300, 900, 29), 0.35, 0.4, 0.5)
        notas = [0, 2, 4] if tipo == 'balao-coracao' else [4, 2, 0]
        for k, n in enumerate(notas):
            m.por(0.1 + k * 0.22, tocar(cfg['lider'], g(n, 1), 1.2, k), 0.35, 0.3, 0.6)
        m.por(PRELUDIO - 0.02, pop(700, 1500, 0.08), 0.4, 0.3, 0.3)
    elif tipo == 'aviao':
        m.por(0.0, whoosh(0.85, 400, 2800, 30), 0.9, 0.7, 0.4)
        m.por(PRELUDIO + 0.05, whoosh(0.9, 2000, 600, 31), 0.5, -0.6, 0.5)
    elif tipo == 'bolha':
        for k in range(5):
            m.por(0.05 + k * 0.12, pop(900 + k * 150, 1400 + k * 200, 0.06), 0.25, 0.5 - k * 0.1, 0.5)
        m.por(tp, pop(300, 1800, 0.09), 1.0, 0.2, 0.4)
        m.por(tp, brilhos(0.7, 18, 3500, 8000, 32), 0.8, 0.2, 0.6)
    elif tipo == 'fumaca':
        m.por(0.0, whoosh(0.7, 200, 1200, 33), 0.9, 0.2, 0.6)
        m.por(0.3, asas(0.6, 7, 34), 0.8, -0.4, 0.4)
        m.por(tp, sino(g(0, 1), 2.4, 1.4, 1.41), 0.5, 0.2, 0.8)


def compor(nome):
    cfg = EPOCAS[nome]
    m = Mix(DURACAO)
    g = lambda n, o=0: grau(cfg, n, o)
    f = lambda n, o=0: hz(grau(cfg, n, o))
    lider = cfg['lider']

    chegada(m, cfg)
    if cfg.get('guizos'):
        m.por(0.0, guizos(PRELUDIO + 1.2, [(k * 0.18, 0.6 + 0.4 * (k % 2)) for k in range(11)]), 0.7, 0.2, 0.5)
    if cfg.get('assombrado'):
        m.por(0.0, whoosh(DURACAO, 150, 600, 40) * 0.6, 0.5, -0.2, 0.7)
    if cfg.get('baiao'):
        m.por(0.0, crepitar(DURACAO, 41), 0.6, -0.6, 0.2)

    # Pousos no "n", no "o" e no "i": arpejo subindo (tônica, terça, quinta), com um grave macio embaixo.
    for k, (t, n) in enumerate(zip(POUSOS, [0, 2, 4])):
        m.por(real(t), tocar(lider, f(n, 1), 1.3, k), 0.9, 0.25 - k * 0.15, 0.35)
        m.por(real(t), baixo(f(n, -1), 0.35), 0.45, 0, 0.1)
    # Olha para baixo: duas notinhas curiosas.
    m.por(real(OLHA_BAIXO), tocar(lider, f(1, 1), 0.5, 7), 0.4, -0.1, 0.4)
    m.por(real(OLHA_BAIXO) + 0.09, tocar(lider, f(0, 1), 0.6, 8), 0.35, -0.1, 0.4)
    # O "!": sino agudo com apojatura.
    m.por(real(EXCLAMA) - 0.04, tocar(cfg['brilho'], f(4, 2), 0.5), 0.3, 0.2, 0.4)
    m.por(real(EXCLAMA), tocar(cfg['brilho'], f(0, 3), 2.0), 0.7, 0.2, 0.6)
    # Pulinho de teste.
    m.por(real(PULINHO), tocar(lider, f(4, 1), 0.6, 9), 0.5, 0, 0.3)

    # Subida: do agachar até a pancada, riser + rufar, e a escala no mortal.
    t0, t1 = real(AGACHA[0]), real(PANCADA)
    m.por(t0, riser(t1 - t0, 250, 5200, 42), 0.85, 0, 0.5)
    if cfg.get('samba'):
        m.por(t0, caixa_rufo(t1 - t0, 43, 1.0), 0.8, -0.2, 0.3)
        m.por(t0, timpano_rufo(t1 - t0, 55, 0.8), 0.6, 0, 0.3)
    elif cfg.get('baiao'):
        for k in range(6):
            m.por(t0 + k * (t1 - t0) / 6, zabumba(0.4 + k * 0.12), 0.8, 0, 0.2)
    elif cfg.get('assombrado'):
        m.por(t0, timpano_rufo(t1 - t0, 49, 1.0), 0.8, 0, 0.4)
    else:
        m.por(t0, timpano_rufo(t1 - t0, hz(g(0, -3)) if hz(g(0, -3)) > 40 else 55, 0.9), 0.7, 0, 0.4)
        m.por(t0, caixa_rufo(t1 - t0, 44, 0.6), 0.5, 0.2, 0.4)
    passos = 12
    a, b = real(MORTAL[0]), real(MORTAL[1])
    for k in range(passos):
        m.por(a + k * (b - a) / passos, tocar(lider, f(k, 1), 0.5, 10 + k), 0.32 + 0.03 * k, -0.6 + k * 0.1, 0.4)

    # A pancada ("TA"): impacto grave + acorde curto do quarto grau.
    tp = real(PANCADA)
    m.por(tp, impacto(1.0, 46, 45), 1.0, 0, 0.35)
    m.por(tp, acorde_cheio(cfg, cfg['corpo'][:1], [g(3, -1), g(5, -1), g(0, 0), g(3, 0)], 0.32, 1.0), 0.9, 0, 0.5)
    m.por(tp, baixo(f(3, -2), 0.4), 0.7, 0, 0.1)
    # A perna devolve: subida rápida (glissando) até o pingo.
    tm, tpi = real(MOLA), real(PINGO)
    for k in range(7):
        m.por(tm + k * (tpi - tm) / 7, tocar(lider, f(k + 4, 1), 0.5, 20 + k), 0.28, 0.4 - k * 0.1, 0.5)
    m.por(tm, riser(tpi - tm, 1200, 7000, 46, tom=False), 0.4, 0, 0.5)

    # O pingo ("DUM"): acorde cheio da tônica, com nona (e sétima maior nos Namorados), grave e brilho.
    notas = [g(0, -1), g(4, -1), g(0, 0), g(2, 0), g(4, 0), g(8, 0)]
    if cfg.get('setima'):
        notas.append(g(6, 0))
    dur_pingo = DURACAO - tpi
    m.por(tpi, acorde_cheio(cfg, cfg['corpo'], notas, dur_pingo, 1.0), 1.15, 0, 0.6)
    m.por(tpi, impacto(0.55, 40, 47), 0.8, 0, 0.4)
    m.por(tpi, baixo(f(0, -2), dur_pingo), 0.8, 0, 0.1)
    m.por(tpi, brilhos(1.6, 30, 3000, 8500, 48), 1.0, 0, 0.7)
    for k, n in enumerate([0, 4, 7, 9, 11]):
        m.por(tpi + 0.03 + k * 0.05, tocar(cfg['brilho'], f(n, 2), 2.0), 0.28, -0.5 + k * 0.25, 0.7)

    # O aceno: a assinatura do Ovion (quinta, sexta, oitava) e o acorde final que fica soando.
    for k, (t, n) in enumerate(zip(ACENO, [4, 5, 7])):
        m.por(real(t), tocar(lider, f(n, 1), 1.6 if k == 2 else 0.8, 30 + k), 0.75 if k == 2 else 0.6, 0.1, 0.5)
        m.por(real(t), tocar(cfg['brilho'], f(n, 2), 1.4), 0.22, -0.2, 0.6)

    # ── percussão da época ──
    if cfg.get('samba'):
        bat = 0.36
        ini = real(POUSOS[0])
        for k in range(int((DURACAO - ini) / (bat / 2))):
            t = ini + k * bat / 2
            if real(AGACHA[0]) < t < real(PINGO) - 0.02:
                continue
            if k % 4 == 2:
                m.por(t, surdo(1.0), 0.75, 0, 0.15)
            elif k % 4 == 0:
                m.por(t, surdo(0.5), 0.5, 0, 0.15)
            if k % 2 == 1 or k % 8 == 6:
                m.por(t, tamborim(0.8, 50 + k), 0.8, 0.4, 0.2)
        m.por(ini, chocalho(DURACAO - ini, bat / 4, 51, 0.9), 0.6, -0.4, 0.15)
        for k, ff in enumerate([700, 520, 700, 520, 700]):
            m.por(tpi + k * bat / 2, agogo(ff, 1.0), 0.7, -0.5, 0.3)
        m.por(tpi, apito(0.5, 2300, 2500), 0.6, 0.3, 0.3)
    if cfg.get('baiao'):
        bat = 0.36
        ini = real(POUSOS[0])
        for k in range(int((DURACAO - ini) / (bat / 2))):
            t = ini + k * bat / 2
            if real(AGACHA[0]) < t < real(PINGO) - 0.02:
                continue
            if k % 4 in (0, 3):
                m.por(t, zabumba(1.0 if k % 4 == 0 else 0.7), 0.7, 0, 0.15)
            m.por(t, triangulo(0.8, k % 2 == 1), 0.8, 0.5, 0.2)
    if cfg.get('relogio'):
        for k in range(4):
            m.por(0.05 + k * 0.2, tique(60 + k), 0.6, 0.5, 0.3)
        m.por(tpi + 0.05, fogos(1.4, 50, 61), 0.8, -0.4, 0.5)
        m.por(tpi + 0.5, fogos(1.0, 36, 62), 0.6, 0.5, 0.5)
        m.por(tm, pop(400, 1300, 0.12), 0.8, 0.2, 0.3)
    if cfg.get('guizos'):
        m.por(tpi, guizos(2.0, [(k * 0.09, 1.0 - k * 0.07) for k in range(12)], 63), 1.0, 0.3, 0.6)
    if cfg.get('assombrado'):
        m.por(tpi + 0.15, teremim(hz(g(4, 1)), hz(g(0, 2)), 1.3), 0.8, -0.3, 0.7)
    if cfg.get('toy'):
        m.por(tpi + 0.08, apito(0.35, 1500, 2400), 0.6, 0.4, 0.3)
        m.por(real(ACENO[2]), pop(500, 1500, 0.1), 0.5, -0.3, 0.3)

    return m.final(cfg.get('sala', 2.2))


def gerar(nome, wav=False):
    mix = compor(nome)
    os.makedirs(SAIDA, exist_ok=True)
    destino = os.path.join(SAIDA, f'{nome}.mp3')
    pcm = (np.clip(mix, -1, 1) * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(TAXA), '-ac', '2', '-i', '-',
                    '-codec:a', 'libmp3lame', '-b:a', '128k', destino], input=pcm, check=True)
    if wav:
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(TAXA), '-ac', '2', '-i', '-',
                        f'/tmp/intro-{nome}.wav'], input=pcm, check=True)
    return destino


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    nomes = args or list(EPOCAS)
    for nome in nomes:
        print(gerar(nome, '--wav' in sys.argv))

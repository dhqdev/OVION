/**
 * O som de entrar num perfil: original do Ovion, sintetizado na hora com Web
 * Audio (nenhum arquivo para baixar). Um "whoosh" de ar subindo, uma batida
 * grave e macia e um acorde aberto que cresce e se desfaz com um brilho por
 * cima, como a abertura de um filme. Dura cerca de 1,6 s.
 *
 * Só toca em resposta a um toque ou clique (os navegadores exigem). Sem Web
 * Audio (TVs antigas), fica em silêncio.
 */

type CtxAudio = AudioContext;
let ctx: CtxAudio | null = null;

function contexto(): CtxAudio | null {
  if (ctx) return ctx;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const C = w.AudioContext ?? w.webkitAudioContext;
  if (!C) return null;
  try { ctx = new C(); } catch { ctx = null; }
  return ctx;
}

/** Ruído branco curto, base do "whoosh". */
function ruido(c: CtxAudio, segundos: number): AudioBuffer {
  const b = c.createBuffer(1, Math.floor(c.sampleRate * segundos), c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

export function tocarSomEntrada(volume = 0.42): void {
  const c = contexto();
  if (!c) return;
  try {
    if (c.state === 'suspended') void c.resume();
    const t0 = c.currentTime + 0.02;

    const mestre = c.createGain();
    mestre.gain.value = volume;
    // Um eco curto dá corpo de sala de cinema.
    const eco = c.createDelay(0.5);
    eco.delayTime.value = 0.13;
    const retorno = c.createGain();
    retorno.gain.value = 0.28;
    const filtroEco = c.createBiquadFilter();
    filtroEco.type = 'lowpass';
    filtroEco.frequency.value = 2400;
    mestre.connect(c.destination);
    mestre.connect(eco);
    eco.connect(filtroEco);
    filtroEco.connect(retorno);
    retorno.connect(eco);
    retorno.connect(c.destination);

    // 1) Whoosh: ruído num passa-banda que sobe.
    const ar = c.createBufferSource();
    ar.buffer = ruido(c, 0.7);
    const banda = c.createBiquadFilter();
    banda.type = 'bandpass';
    banda.Q.value = 1.4;
    banda.frequency.setValueAtTime(300, t0);
    banda.frequency.exponentialRampToValueAtTime(3200, t0 + 0.5);
    const gAr = c.createGain();
    gAr.gain.setValueAtTime(0.0001, t0);
    gAr.gain.exponentialRampToValueAtTime(0.22, t0 + 0.32);
    gAr.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.62);
    ar.connect(banda).connect(gAr).connect(mestre);
    ar.start(t0);
    ar.stop(t0 + 0.7);

    // 2) Batida grave e macia quando o ar chega ao topo.
    const tb = t0 + 0.4;
    const grave = c.createOscillator();
    grave.type = 'sine';
    grave.frequency.setValueAtTime(110, tb);
    grave.frequency.exponentialRampToValueAtTime(46, tb + 0.35);
    const gGrave = c.createGain();
    gGrave.gain.setValueAtTime(0.0001, tb);
    gGrave.gain.exponentialRampToValueAtTime(0.9, tb + 0.015);
    gGrave.gain.exponentialRampToValueAtTime(0.0001, tb + 0.7);
    grave.connect(gGrave).connect(mestre);
    grave.start(tb);
    grave.stop(tb + 0.75);

    // 3) Acorde aberto (Ré com nona) que cresce e se desfaz, com o filtro abrindo.
    const filtro = c.createBiquadFilter();
    filtro.type = 'lowpass';
    filtro.Q.value = 0.8;
    filtro.frequency.setValueAtTime(500, tb);
    filtro.frequency.exponentialRampToValueAtTime(4200, tb + 0.45);
    filtro.frequency.exponentialRampToValueAtTime(900, tb + 1.25);
    const gAcorde = c.createGain();
    gAcorde.gain.setValueAtTime(0.0001, tb);
    gAcorde.gain.exponentialRampToValueAtTime(0.16, tb + 0.12);
    gAcorde.gain.exponentialRampToValueAtTime(0.0001, tb + 1.25);
    filtro.connect(gAcorde).connect(mestre);
    for (const [f, desafino] of [[73.42, 0], [146.83, -6], [220, 5], [329.63, -4], [369.99, 7]] as const) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = desafino;
      o.connect(filtro);
      o.start(tb);
      o.stop(tb + 1.3);
    }

    // 4) Brilho: três notas agudas rápidas subindo, bem baixinho.
    [880, 1318.5, 1760].forEach((f, i) => {
      const tn = tb + 0.08 + i * 0.07;
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, tn);
      g.gain.exponentialRampToValueAtTime(0.06, tn + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, tn + 0.5);
      o.connect(g).connect(mestre);
      o.start(tn);
      o.stop(tn + 0.55);
    });
  } catch { /* sem áudio: segue em silêncio */ }
}

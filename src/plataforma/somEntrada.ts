/**
 * O som de entrar num perfil: a vinheta do Ovion, original e sintetizada na
 * hora com Web Audio (nenhum arquivo para baixar). Duas batidas graves, "tum,
 * TUM", e um acorde aberto e luminoso que cresce por cima, com um brilho no
 * fim, como o ponto de luz da órbita do logo. Dura cerca de 1,8 s.
 *
 * Só toca em resposta a um toque, clique ou tecla do controle (os navegadores
 * exigem). Sem Web Audio (TVs muito antigas), fica em silêncio. Dá para
 * desligar em Ajustes > Mais.
 */

const CHAVE = 'ovion-som-entrada';
const EVENTO = 'ovion-som-entrada';

export function somEntradaLigado(): boolean {
  try { return localStorage.getItem(CHAVE) !== '0'; } catch { return true; }
}
export function ligarSomEntrada(sim: boolean): void {
  try { localStorage.setItem(CHAVE, sim ? '1' : '0'); } catch { /* armazenamento bloqueado */ }
  window.dispatchEvent(new Event(EVENTO));
  if (sim) tocarSomEntrada();
}
export function aoMudarSomEntrada(f: () => void): () => void {
  window.addEventListener(EVENTO, f);
  return () => window.removeEventListener(EVENTO, f);
}

let ctx: AudioContext | null = null;

function contexto(): AudioContext | null {
  if (ctx) return ctx;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const C = w.AudioContext ?? w.webkitAudioContext;
  if (!C) return null;
  try { ctx = new C(); } catch { ctx = null; }
  return ctx;
}

/** Ruído branco curto (o ataque das batidas). */
function ruido(c: BaseAudioContext, segundos: number): AudioBuffer {
  const b = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * segundos)), c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

/** Saturação leve: deixa o grave mais encorpado nas caixinhas de som da TV e do celular. */
function curvaSaturacao(k: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curva = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curva[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curva;
}

/** Uma batida grave: um seno que cai de tom, com um estalo de ruído no ataque. */
function batida(c: BaseAudioContext, destino: AudioNode, t: number, de: number, para: number, duracao: number, forca: number): void {
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(de, t);
  o.frequency.exponentialRampToValueAtTime(para, t + duracao * 0.45);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(forca, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duracao);
  o.connect(g).connect(destino);
  o.start(t);
  o.stop(t + duracao + 0.05);

  const estalo = c.createBufferSource();
  estalo.buffer = ruido(c, 0.06);
  const filtro = c.createBiquadFilter();
  filtro.type = 'bandpass';
  filtro.frequency.value = 1800;
  filtro.Q.value = 0.9;
  const ge = c.createGain();
  ge.gain.setValueAtTime(forca * 0.32, t);
  ge.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  estalo.connect(filtro).connect(ge).connect(destino);
  estalo.start(t);
  estalo.stop(t + 0.06);
}

/** Monta a vinheta no contexto dado, começando em `t0` (também usado nos testes, offline). */
export function montarSomEntrada(c: BaseAudioContext, t0: number, volume = 0.9): void {
  const mestre = c.createGain();
  mestre.gain.value = volume;
  const limite = c.createDynamicsCompressor();
  limite.threshold.value = -6;
  limite.knee.value = 6;
  limite.ratio.value = 12;
  limite.attack.value = 0.002;
  limite.release.value = 0.2;
  mestre.connect(limite).connect(c.destination);

  // Eco curto: corpo de sala de cinema.
  const eco = c.createDelay(0.5);
  eco.delayTime.value = 0.11;
  const retorno = c.createGain();
  retorno.gain.value = 0.22;
  const filtroEco = c.createBiquadFilter();
  filtroEco.type = 'lowpass';
  filtroEco.frequency.value = 2000;
  mestre.connect(eco);
  eco.connect(filtroEco).connect(retorno);
  retorno.connect(eco);
  retorno.connect(limite);

  // As batidas passam por uma saturação leve.
  const grave = c.createWaveShaper();
  grave.curve = curvaSaturacao(2.5);
  grave.connect(mestre);

  // 1) "tum": curta e mais aguda.
  batida(c, grave, t0, 150, 82, 0.22, 0.7);
  // 2) "TUM": a principal, funda e longa.
  const tb = t0 + 0.24;
  batida(c, grave, tb, 105, 44, 0.95, 1);

  // 3) Acorde aberto em Ré maior com nona (claro, para cima), abrindo o filtro.
  const filtro = c.createBiquadFilter();
  filtro.type = 'lowpass';
  filtro.Q.value = 1.1;
  filtro.frequency.setValueAtTime(260, tb);
  filtro.frequency.exponentialRampToValueAtTime(3600, tb + 0.55);
  filtro.frequency.exponentialRampToValueAtTime(700, tb + 1.5);
  const gAcorde = c.createGain();
  gAcorde.gain.setValueAtTime(0.0001, tb);
  gAcorde.gain.exponentialRampToValueAtTime(0.2, tb + 0.28);
  gAcorde.gain.exponentialRampToValueAtTime(0.0001, tb + 1.55);
  filtro.connect(gAcorde).connect(mestre);
  for (const [f, desafino] of [[73.42, 0], [110, -7], [146.83, 6], [185, -5], [220, 8], [329.63, -3]] as const) {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.detune.value = desafino;
    o.connect(filtro);
    o.start(tb);
    o.stop(tb + 1.6);
  }

  // 4) O ponto de luz: duas notas agudas de sino, bem baixinho, no alto do acorde.
  [1174.66, 1760].forEach((f, i) => {
    const tn = tb + 0.38 + i * 0.11;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, tn);
    g.gain.exponentialRampToValueAtTime(0.07, tn + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, tn + 0.8);
    o.connect(g).connect(mestre);
    o.start(tn);
    o.stop(tn + 0.85);
  });
}

export function tocarSomEntrada(): void {
  if (!somEntradaLigado()) return;
  const c = contexto();
  if (!c) return;
  try {
    if (c.state === 'suspended') void c.resume();
    montarSomEntrada(c, c.currentTime + 0.03);
  } catch { /* sem áudio: segue em silêncio */ }
}

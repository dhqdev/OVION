/**
 * A vinheta de entrar num perfil: original do Ovion, sintetizada na hora com
 * Web Audio (nenhum arquivo para baixar). Ela anda junto com a animação, em
 * duas partes:
 *
 * 1. O toque (na tela "Quem está assistindo?", ~1 s): um toque de vidro quando
 *    o avatar afunda; quando o anel de luz abre, um arpejo de sinos em Ré sobe
 *    da esquerda para a direita, com um acorde e um sopro de ar crescendo por
 *    baixo, até a luz cobrir a tela.
 * 2. A chegada (quando o app do perfil aparece, ~2,5 s): um grave fundo e macio
 *    no instante em que a luz se abre, um acorde de Ré com sétima maior e nona
 *    que floresce em estéreo, e quatro sinos agudos no fim, como o ponto de luz
 *    da órbita do logo. Tudo com reverberação de sala.
 *
 * Trocar de perfil recarrega a página: a chegada toca na página nova
 * (perfis/chegada.ts). Se o navegador não deixar tocar sem um novo toque, ela
 * fica em silêncio, e o toque sozinho já soa completo.
 *
 * Só toca em resposta a um toque, clique ou tecla do controle. Sem Web Audio
 * (TVs muito antigas), fica em silêncio. Dá para desligar em Ajustes > Mais.
 */

const CHAVE = 'ovion-som-entrada';
const EVENTO = 'ovion-som-entrada';

/** Quanto dura o toque: a animação da escolha leva 1,05 s até entrar no perfil. */
export const DURACAO_TOQUE = 1.05;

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

/* ───────────── peças ───────────── */

/** Ruído branco (o ar e os estalos). */
function ruido(c: BaseAudioContext, segundos: number): AudioBuffer {
  const b = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * segundos)), c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

/** Resposta de uma sala (estéreo): ruído que se apaga e escurece aos poucos. */
const salas = new WeakMap<BaseAudioContext, AudioBuffer>();
function sala(c: BaseAudioContext): AudioBuffer {
  const pronta = salas.get(c);
  if (pronta) return pronta;
  const sr = c.sampleRate;
  const n = Math.floor(sr * 2.6);
  const pre = Math.floor(sr * 0.014);
  const b = c.createBuffer(2, n, sr);
  for (let canal = 0; canal < 2; canal++) {
    const d = b.getChannelData(canal);
    let y = 0;
    for (let i = pre; i < n; i++) {
      const x = (i - pre) / (n - pre);
      // Filtro de um polo que vai fechando: o fim da cauda fica mais escuro.
      const a = 0.85 - 0.7 * x;
      y += a * ((Math.random() * 2 - 1) - y);
      d[i] = y * Math.pow(1 - x, 3.2);
    }
  }
  salas.set(c, b);
  return b;
}

/** Saturação leve: deixa o grave presente nas caixinhas de som da TV e do celular. */
function curvaSaturacao(k: number): Float32Array<ArrayBuffer> {
  // Número ímpar de pontos: o silêncio (0) cai bem no meio e sai 0, sem nível contínuo.
  const n = 1025;
  const curva = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curva[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curva;
}

/** Para onde o som vai: direto (seco) e para a sala (eco). */
interface Saida { seco: AudioNode; eco: AudioNode }

function montarSaida(c: BaseAudioContext, volume: number, inicio: number, fim?: number): Saida {
  const limite = c.createDynamicsCompressor();
  limite.threshold.value = -8;
  limite.knee.value = 8;
  limite.ratio.value = 10;
  limite.attack.value = 0.003;
  limite.release.value = 0.25;
  const mestre = c.createGain();
  mestre.gain.setValueAtTime(volume, inicio);
  // O toque se apaga sozinho antes da troca de página cortar o som.
  if (fim !== undefined) {
    mestre.gain.setValueAtTime(volume, fim - 0.12);
    mestre.gain.linearRampToValueAtTime(0, fim);
  }
  mestre.connect(limite).connect(c.destination);

  const seco = c.createGain();
  seco.connect(mestre);
  const reverb = c.createConvolver();
  reverb.buffer = sala(c);
  const molhado = c.createGain();
  molhado.gain.value = 0.42;
  // A sala sem graves: o grave fica seco e firme, e a cauda não embola.
  const semGrave = c.createBiquadFilter();
  semGrave.type = 'highpass';
  semGrave.frequency.value = 220;
  const eco = c.createGain();
  eco.connect(reverb).connect(semGrave).connect(molhado).connect(mestre);
  return { seco, eco };
}

/** Posição no estéreo (TVs antigas sem StereoPanner: no meio). */
function posicao(c: BaseAudioContext, destino: AudioNode, pan: number): AudioNode {
  if (typeof c.createStereoPanner !== 'function') return destino;
  const p = c.createStereoPanner();
  p.pan.value = pan;
  p.connect(destino);
  return p;
}

/** Liga um som na saída: `eco` é quanto dele vai para a sala. */
function ligar(c: BaseAudioContext, no: AudioNode, s: Saida, pan: number, eco: number): void {
  const p = posicao(c, s.seco, pan);
  no.connect(p);
  if (eco > 0) {
    const g = c.createGain();
    g.gain.value = eco;
    no.connect(g).connect(s.eco);
  }
}

/** Um sino de vidro (FM): ataque limpo, brilho que se acalma e cauda longa. */
function sino(c: BaseAudioContext, s: Saida, t: number, f: number, ganho: number, pan: number, dur: number): void {
  const portadora = c.createOscillator();
  portadora.type = 'sine';
  portadora.frequency.value = f;
  const mod = c.createOscillator();
  mod.type = 'sine';
  mod.frequency.value = f * 3.51;
  const indice = c.createGain();
  indice.gain.setValueAtTime(f * 1.1, t);
  indice.gain.exponentialRampToValueAtTime(f * 0.04, t + dur * 0.45);
  mod.connect(indice).connect(portadora.frequency);

  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(ganho, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  portadora.connect(g);

  // Um parcial agudo, curto: o "tlin" do vidro.
  const alto = c.createOscillator();
  alto.type = 'sine';
  alto.frequency.value = f * 2.76;
  const ga = c.createGain();
  ga.gain.setValueAtTime(0.0001, t);
  ga.gain.exponentialRampToValueAtTime(ganho * 0.22, t + 0.004);
  ga.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.3);
  alto.connect(ga);

  ligar(c, g, s, pan, 0.75);
  ligar(c, ga, s, pan, 0.75);
  for (const o of [portadora, mod, alto]) { o.start(t); o.stop(t + dur + 0.05); }
}

/** Um acorde de pares de ondas levemente desafinadas, abertos em estéreo, passando por um filtro. */
function acorde(
  c: BaseAudioContext, s: Saida, notas: readonly number[], tipo: OscillatorType,
  t: number, fim: number, ganho: GainNode, filtro: BiquadFilterNode, abertura: number, eco: number,
): void {
  filtro.connect(ganho);
  ligar(c, ganho, s, 0, eco);
  notas.forEach((f, i) => {
    for (const lado of [-1, 1]) {
      const o = c.createOscillator();
      o.type = tipo;
      o.frequency.value = f;
      o.detune.value = lado * (5 + (i % 3) * 2);
      const p = posicao(c, filtro, lado * abertura);
      o.connect(p);
      o.start(t);
      o.stop(fim);
    }
  });
}

/* ───────────── 1. o toque ───────────── */

/** Monta o toque em `t0`: acompanha o avatar escolhido até a luz cobrir a tela. */
export function montarToque(c: BaseAudioContext, t0: number, volume = 0.9): void {
  const fim = t0 + DURACAO_TOQUE + 0.1;
  const s = montarSaida(c, volume, t0, fim);

  // O toque de vidro, quando o avatar afunda.
  sino(c, s, t0, 1174.66, 0.12, 0, 0.6);
  const toque = c.createOscillator();
  toque.type = 'sine';
  toque.frequency.setValueAtTime(240, t0);
  toque.frequency.exponentialRampToValueAtTime(120, t0 + 0.09);
  const gt = c.createGain();
  gt.gain.setValueAtTime(0.0001, t0);
  gt.gain.exponentialRampToValueAtTime(0.42, t0 + 0.004);
  gt.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
  toque.connect(gt);
  ligar(c, gt, s, 0, 0.2);
  toque.start(t0);
  toque.stop(t0 + 0.16);

  // O anel de luz abre: um arpejo de Ré que sobe e anda da esquerda para a direita.
  ([[587.33, -0.5], [739.99, -0.18], [880, 0.16], [1174.66, 0.48]] as const).forEach(([f, pan], i) => {
    sino(c, s, t0 + 0.14 + i * 0.1, f, 0.09 - i * 0.008, pan, 1.1);
  });

  // Por baixo, um acorde que cresce e vai abrindo, como a luz que se espalha.
  const filtro = c.createBiquadFilter();
  filtro.type = 'lowpass';
  filtro.Q.value = 0.8;
  filtro.frequency.setValueAtTime(420, t0 + 0.1);
  filtro.frequency.exponentialRampToValueAtTime(2600, t0 + 0.98);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0 + 0.1);
  g.gain.exponentialRampToValueAtTime(0.085, t0 + 0.96);
  g.gain.exponentialRampToValueAtTime(0.0001, fim);
  acorde(c, s, [146.83, 220, 329.63, 369.99], 'triangle', t0 + 0.1, fim + 0.05, g, filtro, 0.5, 0.35);

  // E um sopro de ar que sobe junto, atravessando o estéreo.
  const ar = c.createBufferSource();
  ar.buffer = ruido(c, 1.2);
  const banda = c.createBiquadFilter();
  banda.type = 'bandpass';
  banda.Q.value = 0.9;
  banda.frequency.setValueAtTime(700, t0 + 0.15);
  banda.frequency.exponentialRampToValueAtTime(6500, t0 + 0.98);
  const ga = c.createGain();
  ga.gain.setValueAtTime(0.0001, t0 + 0.15);
  ga.gain.exponentialRampToValueAtTime(0.075, t0 + 0.95);
  ga.gain.exponentialRampToValueAtTime(0.0001, fim);
  ar.connect(banda).connect(ga);
  if (typeof c.createStereoPanner === 'function') {
    const p = c.createStereoPanner();
    p.pan.setValueAtTime(-0.45, t0 + 0.15);
    p.pan.linearRampToValueAtTime(0.45, t0 + 0.98);
    ga.connect(p).connect(s.seco);
  } else {
    ga.connect(s.seco);
  }
  ar.start(t0 + 0.15);
  ar.stop(fim);
}

/* ───────────── 2. a chegada ───────────── */

/** Monta a chegada em `t0`: o instante em que a luz se abre no app do perfil. */
export function montarChegada(c: BaseAudioContext, t0: number, volume = 0.9): void {
  const s = montarSaida(c, volume, t0);

  // O grave: fundo e macio, com uma oitava acima para as caixinhas pequenas.
  const satura = c.createWaveShaper();
  satura.curve = curvaSaturacao(1.8);
  ligar(c, satura, s, 0, 0.12);
  ([[98, 41, 0.8, 1.7], [196, 82, 0.2, 0.5]] as const).forEach(([de, para, forca, dur]) => {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(de, t0);
    o.frequency.exponentialRampToValueAtTime(para, t0 + 0.5);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(forca, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(satura);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  });

  // O ar que se abre com a luz.
  const ar = c.createBufferSource();
  ar.buffer = ruido(c, 0.9);
  const passa = c.createBiquadFilter();
  passa.type = 'lowpass';
  passa.frequency.setValueAtTime(2600, t0);
  passa.frequency.exponentialRampToValueAtTime(260, t0 + 0.7);
  const gar = c.createGain();
  gar.gain.setValueAtTime(0.0001, t0);
  gar.gain.exponentialRampToValueAtTime(0.12, t0 + 0.01);
  gar.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.85);
  ar.connect(passa).connect(gar);
  ligar(c, gar, s, 0, 0.9);
  ar.start(t0);
  ar.stop(t0 + 0.9);

  // O acorde que floresce: Ré com sétima maior e nona, aberto em estéreo.
  const filtro = c.createBiquadFilter();
  filtro.type = 'lowpass';
  filtro.Q.value = 0.7;
  filtro.frequency.setValueAtTime(280, t0);
  filtro.frequency.exponentialRampToValueAtTime(3000, t0 + 0.45);
  filtro.frequency.exponentialRampToValueAtTime(800, t0 + 2.3);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.045, t0 + 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.5);
  acorde(c, s, [73.42, 110, 146.83, 185, 220, 277.18, 329.63, 440], 'sawtooth', t0, t0 + 2.55, g, filtro, 0.4, 0.5);

  // O ponto de luz do logo: quatro sinos agudos que se espalham pelo estéreo.
  ([[880, -0.4, 0.05], [1174.66, 0.35, 0.045], [1479.98, -0.15, 0.04], [1760, 0.3, 0.034]] as const).forEach(([f, pan, ganho], i) => {
    sino(c, s, t0 + 0.3 + i * 0.13, f, ganho, pan, 1.7);
  });
}

/** O toque e a chegada em seguida (a prévia de Ajustes e os testes). */
export function montarSomEntrada(c: BaseAudioContext, t0: number, volume = 0.9): void {
  montarToque(c, t0, volume);
  montarChegada(c, t0 + DURACAO_TOQUE, volume);
}

/* ───────────── tocar ───────────── */

function comAudio(f: (c: AudioContext, t: number) => void): void {
  if (!somEntradaLigado()) return;
  const c = contexto();
  if (!c) return;
  try {
    if (c.state === 'suspended') void c.resume();
    f(c, c.currentTime + 0.03);
  } catch { /* sem áudio: segue em silêncio */ }
}

/** Ao escolher o perfil (vem de um toque, clique ou tecla). */
export function tocarToque(): void { comAudio((c, t) => montarToque(c, t)); }

/** Quando o app do perfil aparece. Numa página recém-carregada, só toca se o navegador deixar sem um toque novo. */
export function tocarChegada(): void {
  if (!somEntradaLigado()) return;
  const c = contexto();
  if (!c) return;
  const tocar = () => { try { montarChegada(c, c.currentTime + 0.02); } catch { /* sem áudio */ } };
  if (c.state === 'running') { tocar(); return; }
  // Se o navegador segurar o áudio, nada de tocar atrasado no próximo clique.
  let desistiu = false;
  const prazo = window.setTimeout(() => { desistiu = true; }, 350);
  c.resume().then(() => {
    window.clearTimeout(prazo);
    if (!desistiu && c.state === 'running') tocar();
  }).catch(() => { /* bloqueado: em silêncio */ });
}

/** A vinheta inteira (prévia ao ligar em Ajustes). */
export function tocarSomEntrada(): void { comAudio((c, t) => montarSomEntrada(c, t)); }

/**
 * Roteiro da intro do Ovion: o "íon" (o ponto de luz da marca) entra pulando
 * pela direita, quica no "n" e no "o", sobe no "i", amassa a perna dele, dá
 * um mortal e, quando a perna devolve o impulso, vira o pingo do "i".
 *
 * Tudo aqui é uma função do tempo, sem DOM: a intro amostra estas poses e
 * entrega ao navegador como animações de transform (rodam fora da thread
 * principal), e o script da folha de quadros usa as mesmas poses.
 *
 * Coordenadas do "palco": 1000 de largura, linha de base em y = 330.
 */

/* ───────────── medidas do desenho ───────────── */

export const BASE = 330;
export const ALTURA = 170;
export const TRACO = 32;
export const TOPO = BASE - ALTURA;
/** Raio do íon (é também o pingo do "i"). */
export const R = 40;
/** Centro do pingo do "i" quando a marca está pronta. */
export const PINGO_Y = TOPO - 20 - R;

/** Posição de cada letra (x do centro; no "n", da perna esquerda; no "v", das pontas e do vértice). */
export const LETRAS = {
  o1: 179,
  v: { esq: 314, meio: 379, dir: 444 },
  i: 514,
  o2: 644,
  n: { perna: 774, raio: 58 },
} as const;
/** Raio do anel dos "o", pelo meio do traço. */
export const RAIO_O = (ALTURA - TRACO) / 2;
/** Do meio da tampa de baixo ao meio da tampa de cima da perna do "i". */
export const PERNA_I = ALTURA - TRACO;
/** Onde o íon pousa em cima do "n" (o alto do arco). */
const X_N = LETRAS.n.perna + LETRAS.n.raio;
/** Do "o" da esquerda ao fim do "n": o que precisa caber na tela. */
export const LARGURA_NOME = LETRAS.n.perna + 2 * LETRAS.n.raio + TRACO / 2 - (LETRAS.o1 - RAIO_O - TRACO / 2);
/** Ponto mais alto do mortal (centro do íon). */
export const Y_MAIS_ALTO = TOPO - R - 250;

/** A animação acaba aqui; depois a tela some em fade. */
export const DURACAO = 4.3;

/* ───────────── curvas ───────────── */

type Curva = (u: number) => number;
const lin: Curva = (u) => u;
const sai: Curva = (u) => 1 - (1 - u) * (1 - u);
const entra: Curva = (u) => u * u;
const suave: Curva = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
const suave3: Curva = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const sai3: Curva = (u) => 1 - (1 - u) ** 3;

/** [tempo, valor, curva até este ponto]. Antes do 1º e depois do último, fica parado. */
type Chave = [number, number, Curva?];

function trilha(chaves: Chave[]): (t: number) => number {
  return (t) => {
    if (t <= chaves[0][0]) return chaves[0][1];
    for (let k = 1; k < chaves.length; k++) {
      const [t1, v1, c = suave] = chaves[k];
      if (t <= t1) {
        const [t0, v0] = chaves[k - 1];
        const u = t1 === t0 ? 1 : (t - t0) / (t1 - t0);
        return v0 + (v1 - v0) * c(u);
      }
    }
    return chaves[chaves.length - 1][1];
  };
}

/* ───────────── as letras reagem ───────────── */

/** Pouso em tPouso e impulso em tSai: a letra afunda, volta, é empurrada e balança. */
function reacao(tPouso: number, tSai: number, forca = 1): Chave[] {
  const f = (v: number) => 1 - (1 - v) * forca;
  return [
    [tPouso, 1],
    [tPouso + 0.05, f(0.86), sai],
    [tPouso + 0.1, f(1.01)],
    [tSai, f(0.92)],
    [tSai + 0.08, f(1.05), sai],
    [tSai + 0.16, f(0.98)],
    [tSai + 0.24, 1],
  ];
}

/** Pulinho das vizinhas quando o íon bate com força na perna do "i". */
function tremor(t0: number, altura: number): { dy: Chave[]; sy: Chave[] } {
  return {
    dy: [[t0, 0], [t0 + 0.08, -altura, sai], [t0 + 0.17, 0, entra]],
    sy: [[t0, 1], [t0 + 0.04, 1.04], [t0 + 0.08, 1], [t0 + 0.17, 1], [t0 + 0.21, 0.93, sai], [t0 + 0.29, 1.02], [t0 + 0.35, 1]],
  };
}

const n = { sy: trilha(reacao(0.46, 0.6)), dy: trilha(tremor(3.08, 6).dy) };
const o2 = {
  sy: (() => { const a = trilha(reacao(0.94, 1.08)); const b = trilha(tremor(3.06, 13).sy); return (t: number) => (t < 2 ? a(t) : b(t)); })(),
  dy: trilha(tremor(3.06, 13).dy),
};
const v = { sy: trilha(tremor(3.07, 11).sy), dy: trilha(tremor(3.07, 11).dy) };
const o1 = { sy: trilha(tremor(3.1, 6).sy), dy: trilha(tremor(3.1, 6).dy) };

/** Quanto a perna do "i" está esticada (1 = inteira). */
const pernaI = trilha([
  [1.44, 1], [1.49, 0.8, sai], [1.58, 1.05], [1.66, 0.98], [1.74, 1],
  [1.86, 1], [1.95, 0.9], [2.02, 1.06, sai], [2.1, 0.99], [2.16, 1],
  [2.2, 1], [2.25, 0.78, sai], [2.33, 1.03], [2.38, 1],
  [2.5, 0.7, suave], [2.56, 1.12, sai], [2.64, 0.95], [2.72, 1.02], [2.8, 1],
  [3.04, 1], [3.1, 0.4, sai], [3.12, 0.4], [3.19, 1.14, sai], [3.27, 0.95], [3.35, 1.03], [3.43, 1],
]);
/** A perna engorda um pouco quando amassa. */
const larguraI = (t: number) => 1 + (1 - pernaI(t)) * 0.35;
/** Depois de soltar o íon, a perna balança de leve. */
const inclinaI = trilha([[3.17, 0], [3.25, -4], [3.34, 3], [3.43, -1.5], [3.52, 0]]);

/** Alto de cada superfície onde o íon pousa, no tempo t. */
function topoDe(sup: 'n' | 'o2' | 'i', t: number): number {
  if (sup === 'i') return BASE - TRACO / 2 - PERNA_I * pernaI(t) - TRACO / 2;
  const l = sup === 'n' ? n : o2;
  return BASE - ALTURA * l.sy(t) + l.dy(t);
}

/* ───────────── o íon ───────────── */

type Fase =
  | { tipo: 'ar'; t0: number; t1: number; de: [number, 'n' | 'o2' | 'i' | 'chao']; para: [number, 'n' | 'o2' | 'i']; h: number }
  | { tipo: 'apoio'; t0: number; t1: number; x: number; sup: 'n' | 'o2' | 'i' }
  | { tipo: 'livre'; t0: number; t1: number };

/** Os pulos, de onde a onde. `xEntrada` é a borda direita da tela, no palco. */
function fases(xEntrada: number): Fase[] {
  return [
    { tipo: 'ar', t0: 0, t1: 0.46, de: [xEntrada, 'chao'], para: [X_N, 'n'], h: 150 },
    { tipo: 'apoio', t0: 0.46, t1: 0.6, x: X_N, sup: 'n' },
    { tipo: 'ar', t0: 0.6, t1: 0.94, de: [X_N, 'n'], para: [LETRAS.o2, 'o2'], h: 95 },
    { tipo: 'apoio', t0: 0.94, t1: 1.08, x: LETRAS.o2, sup: 'o2' },
    { tipo: 'ar', t0: 1.08, t1: 1.44, de: [LETRAS.o2, 'o2'], para: [LETRAS.i, 'i'], h: 105 },
    { tipo: 'apoio', t0: 1.44, t1: 1.96, x: LETRAS.i, sup: 'i' },
    { tipo: 'ar', t0: 1.96, t1: 2.2, de: [LETRAS.i, 'i'], para: [LETRAS.i, 'i'], h: 55 },
    { tipo: 'apoio', t0: 2.2, t1: 2.5, x: LETRAS.i, sup: 'i' },
    { tipo: 'ar', t0: 2.5, t1: 3.04, de: [LETRAS.i, 'i'], para: [LETRAS.i, 'i'], h: 250 },
    { tipo: 'apoio', t0: 3.04, t1: 3.17, x: LETRAS.i, sup: 'i' },
    { tipo: 'livre', t0: 3.17, t1: 99 },
  ];
}

/** Amassa (menor que 1) e estica (maior que 1) no eixo vertical, quando apoiado ou solto no fim. */
const amassa = trilha([
  [0.46, 0.62, lin], [0.53, 1.06], [0.57, 0.84], [0.6, 1.12],
  [0.94, 0.64, lin], [1.01, 1.05], [1.05, 0.84], [1.08, 1.12],
  [1.44, 0.6, lin], [1.52, 1.08], [1.6, 0.95], [1.68, 1], [1.86, 1], [1.93, 0.78], [1.96, 1.1],
  [2.2, 0.66, lin], [2.27, 1.05], [2.33, 0.97], [2.47, 0.58], [2.5, 1.18],
  [3.04, 0.5, lin], [3.12, 0.52], [3.17, 1.22],
  [3.3, 1], [3.42, 1.07], [3.45, 0.8, lin], [3.52, 1.07], [3.58, 0.97], [3.64, 1],
  [3.9, 1], [3.94, 0.88], [3.99, 1.1, sai], [4.06, 0.95], [4.13, 1],
]);

/** Altura do íon na parte final: a perna o lança, ele sobe, desce e "trava" no lugar do pingo. */
const yLivre = trilha([
  [3.17, TOPO - R], [3.31, TOPO - R - 98, sai], [3.43, PINGO_Y, entra],
  [3.5, PINGO_Y + 8, sai], [3.57, PINGO_Y - 3], [3.64, PINGO_Y],
  [3.94, PINGO_Y + 3], [4.0, PINGO_Y - 12, sai], [4.07, PINGO_Y, entra], [4.12, PINGO_Y + 2], [4.17, PINGO_Y],
]);

/** Giro do corpo: inclina para a frente nos pulos, cabeça de lado curiosa e o mortal. */
const giro = trilha([
  [0, -14], [0.4, -6], [0.46, 0],
  [0.6, 0], [0.72, -13], [0.9, -5], [0.94, 0],
  [1.08, 0], [1.2, -13], [1.4, -5], [1.44, 0],
  [1.76, 0], [1.84, 9], [1.94, 0],
  [2.58, 0], [2.97, -360, suave3],
]);

/* ───────────── o rosto ───────────── */

const olharX = trilha([[0, -8], [1.44, -8], [1.54, -2], [1.7, 0], [1.8, 2], [1.9, 0], [3.44, 0], [3.5, -6], [3.6, -6], [3.68, 0]]);
const olharY = trilha([[0, 1], [1.44, 1], [1.54, 11], [1.66, 11], [1.72, 0], [1.8, -11], [1.9, -4], [2.3, -4], [2.4, 0], [3.44, 0], [3.5, -2], [3.6, -2], [3.68, 0]]);
/** 1 = olho aberto, perto de 0 = fechado. */
const piscar = trilha([
  [0.46, 1], [0.49, 0.45], [0.55, 1], [0.94, 1], [0.97, 0.45], [1.03, 1],
  [1.72, 1], [1.745, 0.1], [1.78, 1],
  [3.72, 1], [3.75, 0.1], [3.79, 1],
]);
/** Escala dos olhos: aperta antes do mortal (decidido) e arregala na pancada. */
const olhoSx = trilha([[2.36, 1], [2.42, 1.08], [2.5, 1], [3.04, 1], [3.07, 1.2, sai], [3.42, 1.2], [3.55, 1]]);
const olhoSy = trilha([[2.36, 1], [2.42, 0.5], [2.5, 1], [3.04, 1], [3.07, 1.35, sai], [3.42, 1.35], [3.55, 1]]);
const feliz = trilha([[3.84, 0], [3.89, 1]]);
const bocaO = trilha([[3.04, 0], [3.08, 1, sai], [3.42, 1], [3.5, 0]]);
const brilho = trilha([[0, 0.55], [3.42, 0.55], [3.46, 1, sai], [3.8, 0.7], [3.95, 0.7], [4.02, 1], [4.2, 0.8]]);
const pulso = trilha([[3.43, 0], [3.98, 1, lin]]);

/* ───────────── a pose ───────────── */

export type Pose = {
  /** `longo`: escala ao longo do `eixo` (graus); `cruzado`: na direção de través. */
  ion: { x: number; y: number; giro: number; eixo: number; longo: number; cruzado: number };
  rosto: { x: number; y: number; olhoSx: number; olhoSy: number; feliz: number; bocaO: number; brilho: number };
  luz: { x: number; escala: number; forca: number };
  pulso: { escala: number; forca: number };
  letras: Record<'o1' | 'v' | 'o2' | 'n', { dy: number; sx: number; sy: number }>;
  i: { perna: number; largura: number; inclina: number };
};

function letra(sy: number, dy: number) {
  return { dy, sy, sx: 1 + (1 - sy) * 0.5 };
}

/** Centro do íon (sem amassar) no tempo t, para as fases de pulo e de apoio. */
function centro(fs: Fase[], t: number): { x: number; y: number; fase: Fase } {
  const f = fs.find((p) => t < p.t1) ?? fs[fs.length - 1];
  if (f.tipo === 'ar') {
    const u = Math.min(1, Math.max(0, (t - f.t0) / (f.t1 - f.t0)));
    const y0 = f.de[1] === 'chao' ? BASE - R : topoDe(f.de[1], f.t0) - R;
    const y1 = topoDe(f.para[1], f.t1) - R;
    return { x: f.de[0] + (f.para[0] - f.de[0]) * u, y: y0 + (y1 - y0) * u - 4 * f.h * u * (1 - u), fase: f };
  }
  if (f.tipo === 'apoio') return { x: f.x, y: topoDe(f.sup, t) - R, fase: f };
  return { x: LETRAS.i, y: yLivre(t), fase: f };
}

/** Pose completa no tempo t (segundos). */
export function poseEm(t: number, xEntrada = 1100): Pose {
  const fs = fases(xEntrada);
  const c = centro(fs, t);
  let ion: Pose['ion'];
  if (c.fase.tipo === 'ar') {
    // No ar: estica na direção do movimento, mais quanto mais rápido.
    const dt = 1 / 240;
    const a = centro(fs, Math.max(c.fase.t0, t - dt));
    const b = centro(fs, Math.min(c.fase.t1 - 1e-6, t + dt));
    const vx = (b.x - a.x) / (2 * dt);
    const vy = (b.y - a.y) / (2 * dt);
    const vel = Math.hypot(vx, vy);
    const estica = 1 + 0.24 * Math.min(1, vel / 1700);
    ion = { x: c.x, y: c.y, giro: giro(t), eixo: (Math.atan2(vy, vx) * 180) / Math.PI, longo: estica, cruzado: 1 / Math.sqrt(estica) };
  } else {
    const sy = amassa(t);
    const sx = sy < 1 ? 1 + (1 - sy) * 0.75 : 1 - (sy - 1) * 0.55;
    // Apoiado, amassa preso pela base; solto no fim, pelo centro.
    const y = c.fase.tipo === 'apoio' ? c.y + R * (1 - sy) : c.y;
    ion = { x: c.x, y, giro: giro(t), eixo: 90, longo: sy, cruzado: sx };
  }
  const alturaDoChao = Math.max(0, BASE - (c.y + R));
  const pulsoU = pulso(t);
  return {
    ion,
    rosto: {
      x: olharX(t), y: olharY(t),
      olhoSx: olhoSx(t), olhoSy: olhoSy(t) * piscar(t),
      feliz: feliz(t), bocaO: bocaO(t), brilho: brilho(t),
    },
    luz: { x: c.x, escala: 1 + alturaDoChao / 260, forca: Math.max(0.12, 1 - alturaDoChao / 380) },
    pulso: { escala: 0.7 + 2.1 * sai3(pulsoU), forca: pulsoU > 0 && pulsoU < 1 ? 0.85 * (1 - pulsoU) : 0 },
    letras: {
      o1: letra(o1.sy(t), o1.dy(t)),
      v: letra(v.sy(t), v.dy(t)),
      o2: letra(o2.sy(t), o2.dy(t)),
      n: letra(n.sy(t), n.dy(t)),
    },
    i: { perna: pernaI(t), largura: larguraI(t), inclina: inclinaI(t) },
  };
}

/** Quadros-chave, com o que acontece em cada um (para a folha de quadros). */
export const QUADROS_CHAVE: { t: number; nome: string }[] = [
  { t: 0.0, nome: 'A palavra está lá; o "i" sem pingo' },
  { t: 0.2, nome: 'O íon entra pulando pela direita' },
  { t: 0.44, nome: 'Esticado, chegando no "n"' },
  { t: 0.47, nome: 'Pousa: amassa e o "n" afunda' },
  { t: 0.58, nome: 'Agacha (antecipação)' },
  { t: 0.77, nome: 'Arco por cima, olhando o caminho' },
  { t: 0.95, nome: 'Quica no "o"' },
  { t: 1.26, nome: 'Pulo até o "i"' },
  { t: 1.46, nome: 'Pousa no "i": a perna amassa' },
  { t: 1.6, nome: 'Olha para baixo: "o que é isso?"' },
  { t: 1.84, nome: 'Olha para cima: falta o pingo!' },
  { t: 2.08, nome: 'Pulinho de teste: boing' },
  { t: 2.46, nome: 'Agacha fundo, olhos apertados' },
  { t: 2.62, nome: 'Salto alto, esticado' },
  { t: 2.78, nome: 'Mortal no ar' },
  { t: 3.08, nome: 'Pancada: o "i" amassa e as letras pulam' },
  { t: 3.2, nome: 'A perna devolve o impulso' },
  { t: 3.31, nome: 'Sobe com o susto' },
  { t: 3.45, nome: 'Trava no lugar do pingo: pulso de luz' },
  { t: 3.75, nome: 'Olha para você e pisca' },
  { t: 4.0, nome: 'Pulinho de alegria' },
  { t: 4.3, nome: 'Marca pronta: ovion' },
];

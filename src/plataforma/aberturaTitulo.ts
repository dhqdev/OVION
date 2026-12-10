/**
 * Efeito de expandir ao abrir um filme ou série: a capa tocada cresce e vira a
 * ficha.
 *
 * Por que uma camada própria: abrir a ficha monta o catálogo e a ficha (muito
 * React de uma vez). Se a animação começasse junto, o primeiro quadro só saía
 * depois de todo esse trabalho, e no celular parecia travado. Aqui:
 *
 * 1. No toque, um ouvinte de clique (captura) guarda a capa: retângulo e imagem.
 * 2. Quem abre a ficha chama `expandirTitulo()` ANTES de mudar o estado. Ela
 *    põe por cima uma folha e a cópia da capa e anima só transform e opacity
 *    (o compositor faz sozinho, mesmo com o JavaScript ocupado), e só devolve
 *    depois de dois quadros, quando a animação já está entregue ao compositor.
 * 3. A ficha monta por baixo, escondida pela camada. Ao montar, chama
 *    `animarAbertura(janela)`, que espera a ficha pintar e dissolve a camada.
 *
 * Desligado na TV (controle remoto pede resposta imediata) e com "Animações
 * reduzidas".
 */
import { ehTv } from './tv';

const SELETOR = '.cartao-capa, .cartao-ranking, .vod-card-poster, [data-abre-titulo]';
const SELETOR_IMG = '.cartao-capa-img, .vod-card-poster-thumb, img';
/** O toque vale para a abertura que vier logo em seguida. */
const VALIDADE_MS = 700;
const DURACAO = 380;
const CURVA = 'cubic-bezier(0.2, 0.85, 0.25, 1)';

let origem: { rect: DOMRect; em: number; capa: string | null } | null = null;
let instalado = false;
let camada: { raiz: HTMLElement; criadaEm: number; tirar: () => void } | null = null;

function reduzido(): boolean {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** Liga o ouvinte (uma vez só). */
export function instalarAberturaTitulo(): void {
  if (instalado || typeof document === 'undefined') return;
  instalado = true;
  document.addEventListener('click', (e) => {
    const el = e.target as Element | null;
    // Dentro da ficha (filmografia do ator) a ficha já está aberta: não expande.
    if (el?.closest?.('.vod-modal-janela')) return;
    const alvo = el?.closest?.(SELETOR);
    if (!alvo) return;
    const caixa = alvo.querySelector(SELETOR_IMG) ?? alvo;
    const img = caixa instanceof HTMLImageElement ? caixa : caixa.querySelector('img');
    origem = { rect: caixa.getBoundingClientRect(), em: performance.now(), capa: img?.currentSrc || img?.src || null };
  }, true);
}

const doisQuadros = () => new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())));

let topoSeguro: number | null = null;
/** A margem segura do alto (Dynamic Island, entalhe), medida uma vez. */
function margemDoTopo(): number {
  if (topoSeguro !== null) return topoSeguro;
  const sonda = document.createElement('div');
  sonda.style.cssText = 'position:fixed;top:0;left:0;height:0;padding-top:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none';
  document.body.appendChild(sonda);
  topoSeguro = sonda.getBoundingClientRect().height || 0;
  sonda.remove();
  return topoSeguro;
}

/** Onde a ficha vai ficar, igual ao CSS da `.vod-modal-janela` em cada tamanho de tela. */
function lugarDaFicha(): { x: number; y: number; w: number; h: number; raio: string; celular: boolean } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const toque = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  if (vw <= 768) {
    const y = margemDoTopo() + 10;
    return { x: 0, y, w: vw, h: vh - y, raio: '22px 22px 0 0', celular: true };
  }
  if (toque && vw >= 600 && vh >= 600) {
    const w = Math.min(vw, 1100);
    const y = margemDoTopo() + 22;
    return { x: (vw - w) / 2, y, w, h: vh - y, raio: '28px 28px 0 0', celular: true };
  }
  const w = Math.min(1240, vw * 0.96);
  const h = Math.min(vh * 0.94, Math.max(420, w * 0.6));
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h, raio: '22px', celular: false };
}

function criar<K extends keyof HTMLElementTagNameMap>(tag: K, estilo: Partial<CSSStyleDeclaration>, pai?: HTMLElement): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  Object.assign(el.style, estilo);
  pai?.appendChild(el);
  return el;
}

/**
 * Começa o efeito de expandir a partir da capa tocada há pouco. Chame antes de
 * abrir a ficha e espere a promessa: ela resolve quando a animação já está
 * rodando no compositor (dois quadros, ~30 ms). Sem toque recente, resolve na hora.
 */
export function expandirTitulo(): Promise<void> {
  const o = origem;
  origem = null;
  if (!o || performance.now() - o.em > VALIDADE_MS || o.rect.width <= 0) return Promise.resolve();
  if (reduzido() || ehTv() || typeof document.body.animate !== 'function') return Promise.resolve();
  camada?.tirar();

  const r = o.rect;
  const f = lugarDaFicha();
  const raiz = criar('div', { position: 'fixed', inset: '0', zIndex: '1002', pointerEvents: 'none', contain: 'strict' });
  raiz.setAttribute('aria-hidden', 'true');
  raiz.className = 'expandir-titulo';

  // O escuro por trás.
  const veu = criar('div', { position: 'absolute', inset: '0', background: 'rgba(4, 5, 10, 0.86)', willChange: 'opacity' }, raiz);

  // A folha da ficha: nasce do tamanho da capa e abre até o lugar dela.
  const folha = criar('div', {
    position: 'absolute', left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px`,
    background: '#0d101a', borderRadius: f.raio, overflow: 'hidden', transformOrigin: '0 0', willChange: 'transform, opacity',
  }, raiz);
  if (o.capa) {
    // A capa borrada como luz ambiente no alto da folha (o borrão é feito uma vez e só se move junto).
    const luz = criar('img', {
      position: 'absolute', left: '0', top: '0', width: '100%', height: '70%', objectFit: 'cover',
      filter: 'blur(28px) saturate(1.4)', opacity: '0.45', transform: 'scale(1.2)',
    }, folha);
    luz.src = o.capa;
    luz.alt = '';
    luz.referrerPolicy = 'no-referrer';
    criar('div', { position: 'absolute', inset: '0', background: 'linear-gradient(180deg, transparent 20%, #0d101a 70%)' }, folha);
  }

  // A capa: voa da fileira e cresce, sem deformar (mesma escala nos dois eixos).
  let capa: HTMLImageElement | null = null;
  const capaW = Math.min(f.celular ? f.w * 0.5 : f.w * 0.2, 280);
  const capaH = capaW * 1.5;
  const capaX = f.celular ? f.x + (f.w - capaW) / 2 : f.x + Math.min(40, f.w * 0.03);
  const capaY = f.celular ? f.y + 44 : f.y + Math.max(32, (f.h - capaH) / 2);
  if (o.capa) {
    capa = criar('img', {
      position: 'absolute', left: `${capaX}px`, top: `${capaY}px`, width: `${capaW}px`, height: `${capaH}px`,
      objectFit: 'cover', borderRadius: '14px', transformOrigin: '0 0', willChange: 'transform',
      boxShadow: '0 20px 50px rgba(0, 0, 0, 0.55)',
    }, raiz);
    capa.src = o.capa;
    capa.alt = '';
    capa.referrerPolicy = 'no-referrer';
  }

  document.body.appendChild(raiz);

  veu.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DURACAO * 0.8, easing: 'ease-out', fill: 'both' });
  folha.animate(
    [
      { transform: `translate(${r.left - f.x}px, ${r.top - f.y}px) scale(${r.width / f.w}, ${r.height / f.h})`, opacity: 0 },
      { opacity: 1, offset: 0.25 },
      { transform: 'translate(0, 0) scale(1, 1)', opacity: 1 },
    ],
    { duration: DURACAO, easing: CURVA, fill: 'both' },
  );
  if (capa) {
    capa.animate(
      [
        { transform: `translate(${r.left - capaX}px, ${r.top - capaY}px) scale(${r.width / capaW})` },
        { transform: 'translate(0, 0) scale(1)' },
      ],
      { duration: DURACAO, easing: CURVA, fill: 'both' },
    );
  }

  let tirado = false;
  const tirar = () => {
    if (tirado) return;
    tirado = true;
    raiz.remove();
    if (camada?.raiz === raiz) camada = null;
  };
  camada = { raiz, criadaEm: performance.now(), tirar };
  // Se a ficha não abrir (erro, ou o toque abria outra coisa), a camada sai sozinha.
  window.setTimeout(() => dissolver(raiz), 3500);
  return doisQuadros();
}

function dissolver(raiz: HTMLElement, atraso = 0): void {
  if (!camada || camada.raiz !== raiz) return;
  const { tirar } = camada;
  const a = raiz.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, delay: atraso, easing: 'ease-out', fill: 'forwards' });
  a.onfinish = tirar;
  a.oncancel = tirar;
  window.setTimeout(tirar, 220 + atraso + 400);
}

/**
 * A ficha montou. Com a camada de expandir por cima: espera a ficha pintar e o
 * crescimento acabar, e dissolve a camada. Sem camada (aberta pelo teclado,
 * pelo controle ou por um endereço): no computador a ficha sobe de leve; no
 * celular, a folha já sobe pelo CSS.
 */
export function animarAbertura(janela: HTMLElement | null): boolean {
  if (!janela) return false;
  if (camada) {
    janela.style.animation = 'none';
    const c = camada;
    const falta = Math.max(0, DURACAO - (performance.now() - c.criadaEm));
    void doisQuadros().then(() => dissolver(c.raiz, falta));
    return true;
  }
  if (reduzido() || ehTv() || typeof janela.animate !== 'function') return false;
  if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) return false;
  janela.animate(
    [{ transform: 'translateY(18px) scale(0.96)', opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: 280, easing: CURVA },
  );
  return true;
}

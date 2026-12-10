/**
 * Efeito ao abrir um filme ou série: a ficha nasce da capa tocada e cresce até
 * o lugar dela (técnica FLIP), em vez de só aparecer.
 *
 * Um ouvinte de clique (fase de captura) guarda onde estava a capa tocada em
 * qualquer tela: fileiras do Início, grade do catálogo, busca, favoritos. Ao
 * montar, a ficha chama `animarAbertura(janela)`: se houve um toque há pouco,
 * ela sai daquele retângulo; senão, cresce do centro.
 *
 * Desligado com "Animações reduzidas" (sistema) e na TV, onde o controle
 * remoto pede resposta imediata.
 */
import { ehTv } from './tv';

const SELETOR = '.cartao-capa, .vod-card-poster, .vod-card, [data-abre-titulo]';
const SELETOR_IMG = '.cartao-capa-img, .vod-card-poster-thumb, img';
const VALIDADE_MS = 6000;

let origem: { rect: DOMRect; em: number; capa: string | null } | null = null;
let instalado = false;

function reduzido(): boolean {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** Liga o ouvinte (uma vez só). */
export function instalarAberturaTitulo(): void {
  if (instalado || typeof document === 'undefined') return;
  instalado = true;
  document.addEventListener('click', (e) => {
    const alvo = (e.target as Element | null)?.closest?.(SELETOR);
    if (!alvo) return;
    const caixa = alvo.querySelector(SELETOR_IMG) ?? alvo;
    const img = caixa instanceof HTMLImageElement ? caixa : caixa.querySelector('img');
    origem = { rect: caixa.getBoundingClientRect(), em: Date.now(), capa: img?.currentSrc || img?.src || null };
  }, true);
}

/** Guarda a origem à mão (botões que não são capas, como o "Mais informações" do destaque). */
export function marcarOrigem(el: Element | null): void {
  if (!el) return;
  origem = { rect: el.getBoundingClientRect(), em: Date.now(), capa: null };
}

/**
 * Faz a janela da ficha crescer da capa tocada. Devolve true se animou.
 * A animação da folha do celular (CSS) é trocada por esta.
 */
export function animarAbertura(janela: HTMLElement | null): boolean {
  const o = origem;
  origem = null;
  if (!janela || reduzido() || ehTv() || typeof janela.animate !== 'function') return false;
  const fim = janela.getBoundingClientRect();
  if (!fim.width || !fim.height) return false;
  janela.style.animation = 'none';

  const curva = 'cubic-bezier(0.2, 0.9, 0.22, 1)';
  if (o && Date.now() - o.em < VALIDADE_MS && o.rect.width > 0) {
    const r = o.rect;
    const escala = Math.max(0.08, Math.min(r.width / fim.width, r.height / fim.height));
    const dx = r.left + r.width / 2 - (fim.left + fim.width / 2);
    const dy = r.top + r.height / 2 - (fim.top + fim.height / 2);
    janela.style.transformOrigin = 'center center';
    janela.animate(
      [
        // Só transform e opacity: rodam no compositor, lisos mesmo com o
        // catálogo montando por baixo (borda e filtro voltavam para o JS).
        { transform: `translate(${dx}px, ${dy}px) scale(${escala})`, opacity: 0.35 },
        { opacity: 1, offset: 0.3 },
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
      ],
      { duration: 420, easing: curva },
    );
    if (o.capa) fantasma(o.capa, r, fim, curva);
  } else {
    janela.animate(
      [
        { transform: 'translateY(24px) scale(0.94)', opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 380, easing: curva },
    );
  }
  // O conteúdo de cima (fundo largo) entra com um leve zoom, como uma câmera assentando.
  const fundo = janela.querySelector<HTMLElement>('.vod-ficha-hero-fundo');
  fundo?.animate(
    [{ transform: 'scale(1.12)', opacity: 0.4 }, { transform: 'scale(1)', opacity: 1 }],
    { duration: 700, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
  );
  // Título, selos e botões sobem em sequência.
  const pecas = janela.querySelectorAll<HTMLElement>('.vod-ficha-hero-detalhes > *');
  pecas.forEach((p, i) => {
    if (i > 7) return;
    p.animate(
      [{ transform: 'translateY(14px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 360, delay: 120 + i * 35, easing: curva, fill: 'backwards' },
    );
  });
  return true;
}

/**
 * Uma cópia da capa voa da fileira até o centro e some enquanto a ficha cresce:
 * é o que dá a sensação de que foi a própria capa que abriu.
 */
function fantasma(src: string, de: DOMRect, para: DOMRect, curva: string): void {
  const img = document.createElement('img');
  img.src = src;
  img.alt = '';
  img.setAttribute('aria-hidden', 'true');
  img.referrerPolicy = 'no-referrer';
  Object.assign(img.style, {
    position: 'fixed', left: `${de.left}px`, top: `${de.top}px`, width: `${de.width}px`, height: `${de.height}px`,
    objectFit: 'cover', borderRadius: '12px', transformOrigin: '0 0', zIndex: '1001', pointerEvents: 'none',
    willChange: 'transform, opacity',
  } as CSSStyleDeclaration);
  document.body.appendChild(img);
  const alvoW = Math.min(para.width * 0.42, 320);
  const alvoH = alvoW * 1.5;
  const dx = para.left + para.width / 2 - alvoW / 2 - de.left;
  const dy = para.top + Math.min(para.height, 600) / 2 - alvoH / 2 - de.top;
  const a = img.animate(
    [
      { transform: 'translate(0,0) scale(1)', opacity: 1 },
      { opacity: 1, offset: 0.4 },
      { transform: `translate(${dx}px, ${dy}px) scale(${alvoW / de.width})`, opacity: 0 },
    ],
    { duration: 400, easing: curva, fill: 'forwards' },
  );
  const tirar = () => img.remove();
  a.onfinish = tirar;
  a.oncancel = tirar;
  window.setTimeout(tirar, 900);
}

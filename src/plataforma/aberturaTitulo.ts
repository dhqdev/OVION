/**
 * Como a ficha de um filme ou série aparece.
 *
 * Antes, a capa tocada voava e crescia numa camada por cima até virar a
 * ficha. No celular isso pesava (a camada, a capa borrada e o catálogo
 * montando juntos) e mostrava a capa vertical antes do banner certo. Agora a
 * ficha abre direto, já com o banner: no celular e no tablet a folha sobe pelo
 * CSS; no computador ela sobe de leve aqui.
 */
import { ehTv } from './tv';

const CURVA = 'cubic-bezier(0.2, 0.85, 0.25, 1)';

function reduzido(): boolean {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** A ficha montou: no computador ela sobe de leve. */
export function animarAbertura(janela: HTMLElement | null): boolean {
  if (!janela) return false;
  if (reduzido() || ehTv() || typeof janela.animate !== 'function') return false;
  if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) return false;
  janela.animate(
    [{ transform: 'translateY(18px) scale(0.96)', opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: 280, easing: CURVA },
  );
  return true;
}

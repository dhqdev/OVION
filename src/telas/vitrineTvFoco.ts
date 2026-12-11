/**
 * A capa em que o foco do controle está, para a vitrine da TV (VitrineTv.tsx).
 * Fica fora do React: só a vitrine redesenha quando o foco anda, nunca o Início.
 */
import type { ItemDestaque } from '../services/vodService';

let focado: ItemDestaque | null = null;
let espera = 0;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());
export function assinarVitrine(f: () => void): () => void {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}
export const lerVitrine = () => focado;

/** A capa em foco (ou null: o destaque do dia). */
export function mostrarNaVitrine(item: ItemDestaque | null): void {
  window.clearTimeout(espera);
  if (!item) {
    if (focado) { focado = null; avisar(); }
    return;
  }
  espera = window.setTimeout(() => {
    if (focado !== item) { focado = item; avisar(); }
  }, 140);
}

/** Ao sair do Início: a próxima visita começa no destaque do dia. */
export function esquecerVitrine(): void {
  window.clearTimeout(espera);
  focado = null;
}

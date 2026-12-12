/** Estado da prévia do cartão (PreviaCartao.tsx), fora do React: só a prévia redesenha. */
import type { ItemDestaque } from '../services/vodService';

export interface DadosPrevia {
  item: ItemDestaque;
  /** Imagem larga (16:9), ou null para usar a capa. */
  larga: string | null;
  capa: string | null;
  /** Linha extra (ex.: o episódio e quanto falta, no Continuar assistindo). */
  rotulo?: string;
  progresso?: number;
  /** O cartão de onde a prévia sai. */
  el: HTMLElement;
  aoAbrir: () => void;
  aoAssistir?: () => void;
}

let atual: DadosPrevia | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());
export const assinarPrevia = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
export const lerPrevia = () => atual;

export function abrirPrevia(d: DadosPrevia): void { atual = d; avisar(); }
export function fecharPrevia(de?: HTMLElement): void {
  if (!atual || (de && atual.el !== de)) return;
  atual = null; avisar();
}

/** Cor da classificação indicativa (padrão brasileiro). */
export function classeIdade(c: string): string {
  const n = c.toUpperCase();
  if (n === 'L' || n === 'LIVRE') return 'livre';
  return `i${n.replace(/\D/g, '') || 'x'}`;
}


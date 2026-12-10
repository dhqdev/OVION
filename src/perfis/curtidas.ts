/**
 * Curtidas (avaliação de títulos) de cada perfil: "não é pra mim", "gostei" e
 * "amei". A chave `saimo-curtidas` está em DO_PERFIL, então cada perfil tem a
 * sua; a sincronia com a conta (conta/site.ts) leva e traz a lista.
 *
 * Tirar a avaliação não apaga o item: ele fica com `nota: null` e a hora, para
 * que a remoção chegue aos outros aparelhos e não volte na próxima sincronia.
 */
import { useSyncExternalStore } from 'react';

export type Nota = 'nao' | 'gostei' | 'amei';
export const NOTAS: readonly Nota[] = ['nao', 'gostei', 'amei'];

export interface TituloAvaliavel { tipo: string; titulo: string; ano?: string }

export interface Curtida {
  /** `f|titulo|ano` ou `s|titulo|ano`: o servidor junta pela chave e fica a mais nova. */
  chave: string;
  tipo: 'f' | 's';
  titulo: string;
  ano: string;
  nota: Nota | null;
  em: number;
}

export const CHAVE_CURTIDAS = 'saimo-curtidas';
export const EVENTO_CURTIDAS = 'saimo-curtidas-mudou';
const MAX = 500;

const tipoCurto = (t: string): 'f' | 's' => (t === 'f' || t === 'filme' || t === 'movie' ? 'f' : 's');

export function chaveDe(t: TituloAvaliavel): string {
  return `${tipoCurto(t.tipo)}|${t.titulo.trim().toLowerCase()}|${(t.ano ?? '').trim()}`;
}

function valida(x: unknown): x is Curtida {
  const c = x as Curtida;
  return !!c && typeof c.chave === 'string' && typeof c.titulo === 'string' && typeof c.em === 'number'
    && (c.nota === null || NOTAS.includes(c.nota as Nota));
}

/** Lê a lista de um jeito qualquer (o perfil ativo por padrão; a sincronia passa o leitor cru). */
export function lerCurtidas(ler: () => string | null = () => localStorage.getItem(CHAVE_CURTIDAS)): Curtida[] {
  try {
    const v = JSON.parse(ler() || '[]');
    return Array.isArray(v) ? v.filter(valida) : [];
  } catch { return []; }
}

function gravar(lista: Curtida[]): void {
  try { localStorage.setItem(CHAVE_CURTIDAS, JSON.stringify(lista.slice(0, MAX))); } catch { /* cheio */ }
  window.dispatchEvent(new Event(EVENTO_CURTIDAS));
}

/** A nota do perfil ativo para o título (null = sem avaliação). */
export function avaliacaoDe(t: TituloAvaliavel): Nota | null {
  const k = chaveDe(t);
  return lerCurtidas().find((c) => c.chave === k)?.nota ?? null;
}

/** Avalia (ou tira a avaliação com `null`). Avaliar de novo com a mesma nota tira. */
export function avaliar(t: TituloAvaliavel, nota: Nota | null): Nota | null {
  const k = chaveDe(t);
  const lista = lerCurtidas();
  const antes = lista.find((c) => c.chave === k)?.nota ?? null;
  const final = nota !== null && nota === antes ? null : nota;
  const item: Curtida = { chave: k, tipo: tipoCurto(t.tipo), titulo: t.titulo.trim(), ano: (t.ano ?? '').trim(), nota: final, em: Date.now() };
  gravar([item, ...lista.filter((c) => c.chave !== k)]);
  return final;
}

/** Títulos que o perfil ativo gostou ou amou, do mais recente ao mais antigo. */
export function curtidos(): Curtida[] {
  return lerCurtidas().filter((c) => c.nota === 'gostei' || c.nota === 'amei');
}

/** Junta a lista que veio de outro aparelho: por título, fica a mais recente. */
export function juntarCurtidas(locais: Curtida[], chegaram: unknown): Curtida[] | null {
  if (!Array.isArray(chegaram) || !chegaram.length) return null;
  const mapa = new Map(locais.map((c) => [c.chave, c]));
  let mudou = false;
  for (const c of chegaram) {
    if (!valida(c)) continue;
    const local = mapa.get(c.chave);
    if (local && local.em >= c.em) continue;
    mapa.set(c.chave, { chave: c.chave, tipo: tipoCurto(c.tipo), titulo: c.titulo, ano: String(c.ano ?? ''), nota: c.nota, em: c.em });
    mudou = true;
  }
  return mudou ? [...mapa.values()].sort((a, b) => b.em - a.em).slice(0, MAX) : null;
}

/* ───────────── para a interface ───────────── */

let versao = 0;
if (typeof window !== 'undefined') window.addEventListener(EVENTO_CURTIDAS, () => { versao++; });
function assinar(f: () => void): () => void {
  const g = () => f();
  window.addEventListener(EVENTO_CURTIDAS, g);
  const s = (e: StorageEvent) => { if (e.key?.startsWith(CHAVE_CURTIDAS)) g(); };
  window.addEventListener('storage', s);
  return () => { window.removeEventListener(EVENTO_CURTIDAS, g); window.removeEventListener('storage', s); };
}

/** A nota do título no perfil ativo, atualizando quando muda (aqui ou pela sincronia). */
export function useAvaliacao(t: TituloAvaliavel | null | undefined): Nota | null {
  useSyncExternalStore(assinar, () => versao);
  return t ? avaliacaoDe(t) : null;
}

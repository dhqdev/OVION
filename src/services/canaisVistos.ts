/**
 * Os últimos canais que o perfil assistiu no Ao vivo, do mais recente para o mais antigo.
 *
 * Guarda o nome, o logo e a categoria junto do id: o "Continue assistindo" do Início mostra
 * os cartões sem precisar baixar a lista de canais inteira. É do perfil (perfis.ts).
 */
import type { Channel } from '../types/channel';

export const CHAVE_CANAIS_VISTOS = 'ovion-canais-vistos';
const EVENTO = 'ovion-canais-vistos-mudou';
const MAX = 6;

export interface CanalVisto {
  id: string;
  nome: string;
  logo?: string;
  categoria?: string;
  /** Quando foi aberto (ms), para ordenar junto com filmes e séries. */
  quando: number;
}

export function canaisVistos(): CanalVisto[] {
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE_CANAIS_VISTOS) || '[]') as unknown;
    return Array.isArray(l) ? (l as CanalVisto[]).filter((c) => c && typeof c.id === 'string' && typeof c.nome === 'string') : [];
  } catch {
    return [];
  }
}

export function marcarCanalVisto(canal: Channel): void {
  const antes = canaisVistos();
  // O mesmo canal de novo, logo em seguida, não mexe em nada (nem avisa as telas).
  if (antes[0]?.id === canal.id) return;
  const novo: CanalVisto = { id: canal.id, nome: canal.name, logo: canal.logo, categoria: canal.category, quando: Date.now() };
  const lista = [novo, ...antes.filter((c) => c.id !== canal.id)].slice(0, MAX);
  try { localStorage.setItem(CHAVE_CANAIS_VISTOS, JSON.stringify(lista)); } catch { /* armazenamento cheio */ }
  window.dispatchEvent(new Event(EVENTO));
}

export function aoMudarCanaisVistos(fn: () => void): () => void {
  const pelaChave = (e: StorageEvent) => { if (e.key === CHAVE_CANAIS_VISTOS) fn(); };
  window.addEventListener(EVENTO, fn);
  window.addEventListener('storage', pelaChave);
  return () => { window.removeEventListener(EVENTO, fn); window.removeEventListener('storage', pelaChave); };
}

/** O canal guardado no formato que o ChannelIcon e a lista entendem. */
export function comoCanal(c: CanalVisto): Channel {
  return { id: c.id, name: c.nome, logo: c.logo, category: c.categoria, url: '' };
}

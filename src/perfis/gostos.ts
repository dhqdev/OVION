/**
 * Gêneros favoritos de cada perfil (escolhidos no cadastro ou em Ajustes >
 * Perfis), que montam as fileiras "Porque você curte ..." no Início.
 *
 * A chave `ovion-gostos` está em DO_PERFIL (perfis.ts), então cada perfil tem a
 * sua. Cada gênero guarda se está marcado e a hora da escolha: o servidor junta
 * as listas por `id` e fica a mais nova (backend/ovion/juntar.py), então
 * desmarcar num aparelho também chega aos outros, em vez de a união trazer o
 * gênero de volta. A sincronia com a conta fica em conta/site.ts.
 *
 * Formato antigo (só uma lista de ids, do cadastro) continua sendo lido.
 */
import { useSyncExternalStore } from 'react';
import { CHAVE_GOSTOS, GENEROS } from '../onboarding/generos';
import { gravarNoPerfil, idAtivo, lerDoPerfil, assinar as assinarPerfis } from './perfis';

export interface Gosto { id: string; on: boolean; em: number }

export const EVENTO_GOSTOS = 'ovion-gostos-mudou';
const IDS = new Set<string>(GENEROS.map((g) => g.id));

function valido(x: unknown): x is Gosto {
  const g = x as Gosto;
  return !!g && typeof g.id === 'string' && IDS.has(g.id) && typeof g.on === 'boolean' && typeof g.em === 'number';
}

/** A lista crua de um perfil (com os desmarcados, que levam a hora da remoção). */
export function lerGostos(id: string = idAtivo()): Gosto[] {
  try {
    const v = JSON.parse(lerDoPerfil(CHAVE_GOSTOS, id) || '[]');
    if (!Array.isArray(v)) return [];
    const lista = v.map((x) => (typeof x === 'string' ? { id: x, on: true, em: 0 } : x)).filter(valido);
    const vistos = new Set<string>();
    return lista.filter((g) => (vistos.has(g.id) ? false : (vistos.add(g.id), true)));
  } catch { return []; }
}

/** Os ids marcados, na ordem em que foram escolhidos. */
export function gostosDe(id: string = idAtivo()): string[] {
  return lerGostos(id).filter((g) => g.on).sort((a, b) => a.em - b.em).map((g) => g.id);
}

function avisar(id: string): void {
  if (id === idAtivo()) window.dispatchEvent(new Event(EVENTO_GOSTOS));
}

/** Troca os gêneros marcados do perfil pelos de `ids` (o que saiu fica anotado como desmarcado). */
export function definirGostos(ids: string[], id: string = idAtivo()): void {
  const agora = Date.now();
  const antes = new Map(lerGostos(id).map((g) => [g.id, g]));
  const novos: Gosto[] = [];
  ids.filter((x) => IDS.has(x)).forEach((x, k) => {
    const g = antes.get(x);
    // Quem já estava marcado guarda a hora (e a ordem); os novos entram no fim, na ordem do toque.
    novos.push(g?.on ? g : { id: x, on: true, em: agora + k });
    antes.delete(x);
  });
  for (const g of antes.values()) novos.push(g.on ? { id: g.id, on: false, em: agora } : g);
  gravarNoPerfil(CHAVE_GOSTOS, id, JSON.stringify(novos));
  avisar(id);
}

/** Junta o que veio de outro aparelho: por gênero, vale a escolha mais nova. Diz se algo mudou. */
export function juntarGostos(id: string, chegaram: unknown): boolean {
  if (!Array.isArray(chegaram) || !chegaram.length) return false;
  const locais = lerGostos(id);
  const mapa = new Map(locais.map((g) => [g.id, g]));
  let mudou = false;
  for (const g of chegaram.filter(valido)) {
    const atual = mapa.get(g.id);
    if (atual && atual.em >= g.em) continue;
    mapa.set(g.id, { id: g.id, on: g.on, em: g.em });
    mudou = true;
  }
  if (!mudou) return false;
  gravarNoPerfil(CHAVE_GOSTOS, id, JSON.stringify([...mapa.values()]));
  avisar(id);
  return true;
}

/* Hook: os gêneros do perfil ativo, que mudam ao escolher, sincronizar ou trocar de perfil. */
let cache = { chave: '', ids: [] as string[] };
function instantaneo(): string[] {
  const ids = gostosDe();
  const chave = `${idAtivo()}|${ids.join(',')}`;
  if (chave !== cache.chave) cache = { chave, ids };
  return cache.ids;
}
function assinar(f: () => void): () => void {
  window.addEventListener(EVENTO_GOSTOS, f);
  window.addEventListener('storage', f);
  const sair = assinarPerfis(f);
  return () => { window.removeEventListener(EVENTO_GOSTOS, f); window.removeEventListener('storage', f); sair(); };
}
export function useGostos(): string[] {
  return useSyncExternalStore(assinar, instantaneo, instantaneo);
}

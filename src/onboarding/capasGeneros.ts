/**
 * Capa de cada gênero do onboarding: o fundo (paisagem) do título mais popular
 * daquele gênero no TMDB, sem repetir o mesmo título em dois gêneros.
 * Guardadas por 3 dias para a tela abrir já com imagem.
 */
import { useEffect, useState } from 'react';
import { tmdbFetch } from '../services/tmdbApi';
import { GENEROS } from './generos';

const CHAVE = 'ovion-capas-generos-v1';
const VALIDADE = 3 * 86_400_000;
const IMG = 'https://image.tmdb.org/t/p/w780';
/** Gêneros que só fazem sentido em série (reality, infantil) buscam na TV. */
const SO_SERIE = new Set(['reality', 'kids']);

type Capas = Record<string, string>;

function lerCache(): { em: number; capas: Capas } | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    return v && v.capas && typeof v.capas === 'object' ? v : null;
  } catch { return null; }
}

let pedido: Promise<Capas> | null = null;

async function buscar(): Promise<Capas> {
  const listas = await Promise.all(GENEROS.map(async (g) => {
    const tipo = SO_SERIE.has(g.id) ? 'tv' : 'movie';
    const genero = tipo === 'tv' ? g.serie : g.filme;
    try {
      const r = await tmdbFetch(`discover/${tipo}?with_genres=${genero}&sort_by=popularity.desc&language=pt-BR&include_adult=false`);
      if (!r.ok) return [];
      const j = await r.json();
      return ((Array.isArray(j?.results) ? j.results : []) as { id?: number; backdrop_path?: string; adult?: boolean }[])
        .filter((x) => x.backdrop_path && !x.adult)
        .slice(0, 8)
        .map((x) => ({ id: String(x.id), fundo: IMG + x.backdrop_path }));
    } catch { return []; }
  }));
  const usados = new Set<string>();
  const capas: Capas = {};
  GENEROS.forEach((g, k) => {
    const escolhido = listas[k].find((x) => !usados.has(x.id)) ?? listas[k][0];
    if (escolhido) { usados.add(escolhido.id); capas[g.id] = escolhido.fundo; }
  });
  if (Object.keys(capas).length) {
    try { localStorage.setItem(CHAVE, JSON.stringify({ em: Date.now(), capas })); } catch { /* cheio */ }
  }
  return capas;
}

/** As capas como promessa (o onboarding espera por elas antes de abrir). */
export function carregarCapasGeneros(): Promise<Capas> {
  const c = lerCache();
  if (c && Date.now() - c.em < VALIDADE && Object.keys(c.capas).length) return Promise.resolve(c.capas);
  pedido ??= buscar().finally(() => { pedido = null; });
  return pedido.catch(() => c?.capas ?? {});
}

export function useCapasGeneros(): Capas {
  const [capas, setCapas] = useState<Capas>(() => lerCache()?.capas ?? {});
  useEffect(() => {
    const c = lerCache();
    if (c && Date.now() - c.em < VALIDADE && Object.keys(c.capas).length) return;
    let vivo = true;
    pedido ??= buscar().finally(() => { pedido = null; });
    pedido.then((x) => { if (vivo && Object.keys(x).length) setCapas(x); }).catch(() => { /* fica no degradê */ });
    return () => { vivo = false; };
  }, []);
  return capas;
}

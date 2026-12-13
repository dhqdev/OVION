/**
 * Os títulos em alta (TMDB, semana) que enfeitam a escolha de perfil e o
 * onboarding. Ficam guardados por 6 horas para a tela abrir já com imagem.
 */
import { useEffect, useState } from 'react';
import { tmdbFetch } from '../services/tmdbApi';

export interface ItemVitrine {
  titulo: string;
  tipo: 'f' | 's';
  ano: string;
  fundo: string;   // backdrop (paisagem)
  cartaz: string;  // pôster (retrato)
  resumo: string;
  /** Gêneros em português (até 3). */
  generos?: string[];
  /** Posição na lista de em alta da semana (1 = o mais visto). */
  posicao?: number;
}

const CHAVE = 'ovion-vitrine-v2';
const VALIDADE = 6 * 3_600_000;
const IMG = 'https://image.tmdb.org/t/p/';

/** Gêneros do TMDB (filmes e séries) pelo id, já em português. */
const GENEROS: Record<number, string> = {
  28: 'Ação', 12: 'Aventura', 16: 'Animação', 35: 'Comédia', 80: 'Crime', 99: 'Documentário', 18: 'Drama',
  10751: 'Família', 14: 'Fantasia', 36: 'História', 27: 'Terror', 10402: 'Música', 9648: 'Mistério',
  10749: 'Romance', 878: 'Ficção científica', 10770: 'Filme de TV', 53: 'Suspense', 10752: 'Guerra',
  37: 'Faroeste', 10759: 'Ação e aventura', 10762: 'Infantil', 10763: 'Jornalismo', 10764: 'Reality',
  10765: 'Ficção e fantasia', 10766: 'Novela', 10767: 'Talk show', 10768: 'Guerra e política',
};

function lerCache(): { em: number; itens: ItemVitrine[] } | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    return v && Array.isArray(v.itens) ? v : null;
  } catch { return null; }
}

let pedido: Promise<ItemVitrine[]> | null = null;

async function buscar(): Promise<ItemVitrine[]> {
  const r = await tmdbFetch('trending/all/week?language=pt-BR');
  if (!r.ok) throw new Error('tmdb ' + r.status);
  const j = await r.json();
  type Cru = { media_type?: string; backdrop_path?: string; poster_path?: string; adult?: boolean; title?: string; name?: string;
    release_date?: string; first_air_date?: string; overview?: string; genre_ids?: number[] };
  const itens: ItemVitrine[] = ((Array.isArray(j?.results) ? j.results : []) as Cru[])
    .filter((x) => (x.media_type === 'movie' || x.media_type === 'tv') && x.backdrop_path && x.poster_path && !x.adult)
    .slice(0, 20)
    .map((x, i): ItemVitrine => ({
      titulo: String(x.title || x.name || ''),
      tipo: x.media_type === 'movie' ? 'f' : 's',
      ano: String(x.release_date || x.first_air_date || '').slice(0, 4),
      fundo: IMG + 'w1280' + x.backdrop_path,
      cartaz: IMG + 'w500' + x.poster_path,
      resumo: String(x.overview || ''),
      generos: (Array.isArray(x.genre_ids) ? x.genre_ids : []).map((g) => GENEROS[g]).filter(Boolean).slice(0, 3),
      posicao: i + 1,
    }));
  try { localStorage.setItem(CHAVE, JSON.stringify({ em: Date.now(), itens })); } catch { /* cheio */ }
  return itens;
}

/** Os títulos em alta como promessa (o onboarding espera por eles antes de abrir). */
export function carregarVitrine(): Promise<ItemVitrine[]> {
  const c = lerCache();
  if (c && Date.now() - c.em < VALIDADE && c.itens.length) return Promise.resolve(c.itens);
  pedido ??= buscar().finally(() => { pedido = null; });
  return pedido.catch(() => c?.itens ?? []);
}

/** Os títulos em alta: o que está guardado já na primeira pintura, e a lista nova quando chegar. */
export function useVitrine(): ItemVitrine[] {
  const [itens, setItens] = useState<ItemVitrine[]>(() => lerCache()?.itens ?? []);
  useEffect(() => {
    const c = lerCache();
    if (c && Date.now() - c.em < VALIDADE && c.itens.length) return;
    let vivo = true;
    pedido ??= buscar().finally(() => { pedido = null; });
    pedido.then((l) => { if (vivo && l.length) setItens(l); }).catch(() => { /* fica o que tinha */ });
    return () => { vivo = false; };
  }, []);
  return itens;
}

/**
 * O destaque desta abertura do app. É o mesmo em todas as telas de perfil (não
 * troca de imagem ao ir de escolher para gerenciar, nem quando a lista nova
 * chega) e, quando dá, é o que ficou preparado na visita anterior: a imagem dele
 * já está baixada e aparece na hora (ver `prepararProximaVitrine`).
 */
const CHAVE_PROXIMO = 'ovion-vitrine-proximo';
let daVisita: ItemVitrine | null = null;

const ouvintesDestaque = new Set<() => void>();

/** Troca o destaque (a escolha de perfil passa pelos títulos em alta, um de cada vez). */
export function trocarDestaque(i: ItemVitrine): void {
  daVisita = i;
  ouvintesDestaque.forEach((f) => f());
}

export function useDestaque(itens: ItemVitrine[]): ItemVitrine | null {
  const [, setV] = useState(0);
  useEffect(() => {
    const f = () => setV((n) => n + 1);
    ouvintesDestaque.add(f);
    return () => { ouvintesDestaque.delete(f); };
  }, []);
  return destaqueDaVisita(itens);
}

function destaqueDaVisita(itens: ItemVitrine[]): ItemVitrine | null {
  if (daVisita || !itens.length) return daVisita;
  const top = itens.slice(0, 10);
  let guardado: string | null = null;
  try { guardado = localStorage.getItem(CHAVE_PROXIMO); } catch { /* sem armazenamento */ }
  daVisita = top.find((i) => i.fundo === guardado) ?? top[Math.floor(Math.random() * top.length)];
  return daVisita;
}

/** A mesma regra do <picture> da escolha de perfil: pôster no celular em pé, cena larga no resto. */
export const MIDIA_CARTAZ = '(max-width: 640px), (max-aspect-ratio: 4/5)';
export const cartazGrande = (i: ItemVitrine) => i.cartaz.replace('/w500/', '/w780/');

let preparada = false;
/** Sorteia a imagem da próxima abertura e já a baixa, com a tela parada. Uma vez por visita. */
export function prepararProximaVitrine(atual: ItemVitrine, itens: ItemVitrine[]): void {
  if (preparada) return;
  preparada = true;
  const outros = itens.slice(0, 10).filter((i) => i.fundo !== atual.fundo);
  if (!outros.length) return;
  const proximo = outros[Math.floor(Math.random() * outros.length)];
  try { localStorage.setItem(CHAVE_PROXIMO, proximo.fundo); } catch { /* cheio */ }
  const baixar = () => {
    const img = new Image();
    img.src = window.matchMedia(MIDIA_CARTAZ).matches ? cartazGrande(proximo) : proximo.fundo;
  };
  const ocioso = (window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  window.setTimeout(() => { if (ocioso) ocioso(baixar, { timeout: 8000 }); else baixar(); }, 3000);
}

/** Só mostra a imagem depois de carregada (entra com fade, sem pintar pela metade). */
export function useImagemPronta(url: string | undefined): boolean {
  const [pronta, setPronta] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let vivo = true;
    const img = new Image();
    img.onload = () => { if (vivo) setPronta(url); };
    img.src = url;
    return () => { vivo = false; };
  }, [url]);
  return !!url && pronta === url;
}

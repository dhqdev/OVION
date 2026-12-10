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
}

const CHAVE = 'ovion-vitrine-v1';
const VALIDADE = 6 * 3_600_000;
const IMG = 'https://image.tmdb.org/t/p/';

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
    release_date?: string; first_air_date?: string; overview?: string };
  const itens: ItemVitrine[] = ((Array.isArray(j?.results) ? j.results : []) as Cru[])
    .filter((x) => (x.media_type === 'movie' || x.media_type === 'tv') && x.backdrop_path && x.poster_path && !x.adult)
    .slice(0, 20)
    .map((x): ItemVitrine => ({
      titulo: String(x.title || x.name || ''),
      tipo: x.media_type === 'movie' ? 'f' : 's',
      ano: String(x.release_date || x.first_air_date || '').slice(0, 4),
      fundo: IMG + 'w1280' + x.backdrop_path,
      cartaz: IMG + 'w500' + x.poster_path,
      resumo: String(x.overview || ''),
    }));
  try { localStorage.setItem(CHAVE, JSON.stringify({ em: Date.now(), itens })); } catch { /* cheio */ }
  return itens;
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

/** Um destaque sorteado uma vez por abertura (muda a cada vez que a tela abre). */
export function useDestaque(itens: ItemVitrine[]): ItemVitrine | null {
  const [semente] = useState(() => Math.random());
  if (!itens.length) return null;
  return itens[Math.floor(semente * Math.min(itens.length, 10))];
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

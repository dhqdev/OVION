import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Destaque } from '../components/Telas';
import { useFichaDe } from '../hooks/useFichaDe';
import { ficha as buscarFicha, precarregarFundo } from '../services/tmdbService';
import type { ItemDestaque } from '../services/vodService';

export const ROTULO_TIPO: Record<string, string> = { f: 'Filme', s: 'Série', a: 'Anime', d: 'Dorama' };

/**
 * Abre a ficha de um título, na hora. Quando a tela já mostrava o banner largo
 * do título (`fundo`), ele vai junto e a ficha abre já com essa imagem.
 */
/** A tela da ficha (o catálogo) baixada uma vez só, com a tela parada. */
let catalogoPedido = false;
function precarregarCatalogo(): void {
  if (catalogoPedido) return;
  catalogoPedido = true;
  void import('../components/VodCatalog').catch(() => { catalogoPedido = false; });
}

export function useAbrirVod() {
  const navigate = useNavigate();
  // Toda tela que abre fichas (Início, Favoritos, Busca) já deixa a ficha baixada:
  // o toque abre na hora, sem o "Carregando…" do primeiro uso.
  useEffect(() => {
    const ocioso = (window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ocioso) { ocioso(precarregarCatalogo, { timeout: 3000 }); return; }
    const id = window.setTimeout(precarregarCatalogo, 1200);
    return () => window.clearTimeout(id);
  }, []);
  return (item: ItemDestaque & { fundo?: string | null }, tocar = false) => {
    precarregarCatalogo();
    const fundo = item.fundo || undefined;
    if (fundo) precarregarFundo(fundo);
    else {
      // Sem o banner na mão: a ficha do TMDB já sai pedida daqui (a ficha usa o
      // mesmo pedido) e o banner começa a baixar assim que ela chegar.
      const id = Number((item as { tmdbId?: number | string }).tmdbId);
      if (Number.isFinite(id) && id > 0) {
        void buscarFicha(id, item.tipo !== 'f').then((f) => { if (f?.fundo) precarregarFundo(f.fundo); }).catch(() => {});
      }
    }
    const abrir = { ...item, fundo };
    navigate('/movies', { state: tocar ? { abrir, tocar: true } : { abrir } });
  };
}

/** O destaque do alto para um título do catálogo: a ficha do TMDB quando chega. */
export function useHeroiVod(item: ItemDestaque | null): Destaque | null {
  const ficha = useFichaDe(item);
  if (!item) return null;
  const selos = [ROTULO_TIPO[item.tipo] ?? 'Título'];
  if (item.ano) selos.push(item.ano);
  if (ficha) {
    if (ficha.nota) selos.push(`★ ${ficha.nota.toFixed(1)}`);
    if (ficha.temporadas) selos.push(`${ficha.temporadas} temporada${ficha.temporadas > 1 ? 's' : ''}`);
    selos.push(...ficha.generos.slice(0, 3));
  }
  return { titulo: item.titulo, selos, sinopse: ficha?.sinopse, fundo: ficha?.fundo, capa: item.capa || ficha?.capa };
}


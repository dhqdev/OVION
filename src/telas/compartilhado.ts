import { useNavigate } from 'react-router-dom';
import { expandirTitulo } from '../plataforma/aberturaTitulo';
import type { Destaque } from '../components/Telas';
import { useFichaDe } from '../hooks/useFichaDe';
import type { ItemDestaque } from '../services/vodService';

export const ROTULO_TIPO: Record<string, string> = { f: 'Filme', s: 'Série', a: 'Anime', d: 'Dorama' };

/**
 * Abre a ficha de um título. Primeiro começa o efeito de expandir a partir da
 * capa tocada (plataforma/aberturaTitulo.ts) e só depois troca de tela: assim
 * a animação já roda sozinha enquanto o catálogo e a ficha montam.
 */
export function useAbrirVod() {
  const navigate = useNavigate();
  return (item: ItemDestaque, tocar = false) => {
    void expandirTitulo().then(() => navigate('/movies', { state: tocar ? { abrir: item, tocar: true } : { abrir: item } }));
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


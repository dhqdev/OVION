import { useListas } from '../services/listas';
import { assinaturaVodListas, useTemVodDeListas } from '../services/minhasListas';
import { useTemAddons } from '../services/addons';

/** O acervo do perfil (o mesmo que o Início usa para casar o TMDB). */
export function useAcervo(): { comAcervo: boolean; chaveAcervo: string; temAlgo: boolean } {
  const links = useListas();
  const temVodListas = useTemVodDeListas();
  const temAddons = useTemAddons();
  const comAcervo = Boolean(links.filmes) || temVodListas;
  return { comAcervo, chaveAcervo: `${links.filmes ?? ''}|${assinaturaVodListas()}`, temAlgo: comAcervo || temAddons };
}


import { useEffect, useState } from 'react';
import { generos as lerGeneros, idDaFicha, type ItemDestaque } from '../services/vodService';
import { ficha as buscarFicha, melhorMatch, type Ficha } from '../services/tmdbService';

/** Ids achados por nome no TMDB (títulos fora do arquivo de fichas), para não buscar de novo. */
const idsPorNome = new Map<string, Promise<number | null>>();

function idPeloNome(titulo: string, serie: boolean): Promise<number | null> {
  const k = `${serie ? 's' : 'f'}|${titulo}`;
  let p = idsPorNome.get(k);
  if (!p) {
    p = melhorMatch(titulo, serie ? 'tv' : 'movie')
      .then((m) => m?.resultado?.id ?? null)
      .catch(() => null);
    idsPorNome.set(k, p);
  }
  return p;
}

/**
 * A ficha do título sob o ponteiro, para o destaque do alto da tela. Espera o
 * mouse parar um instante (passar rápido por cima de uma fileira não dispara
 * dezenas de pedidos) e só pergunta ao TMDB quando o gerador já resolveu o id.
 */
export function useFichaDe(item: ItemDestaque | null): Ficha | null {
  const [achada, setAchada] = useState<{ chave: string; ficha: Ficha | null } | null>(null);
  const chave = item ? `${item.tipo}|${item.titulo}|${item.ano}` : null;

  useEffect(() => {
    if (!item || !chave) return;
    let vivo = true;
    const serie = item.tipo !== 'f';
    const espera = window.setTimeout(() => {
      lerGeneros()
        .catch(() => null)
        .then(async (g) => {
          // Sem id no arquivo de fichas (listas próprias, addons), procura pelo nome:
          // antes o destaque ficava só com a capa pequena borrada.
          const tmdbId = (item as { tmdbId?: number | string }).tmdbId;
          const direto = tmdbId ? Number(tmdbId) : null;
          const id = (direto && Number.isFinite(direto) ? direto : null)
            ?? (g ? idDaFicha(g, item.titulo, serie) : null)
            ?? (await idPeloNome(item.titulo, serie));
          return id ? buscarFicha(id, serie) : null;
        })
        .then((f) => { if (vivo) setAchada({ chave, ficha: f }); })
        .catch(() => { if (vivo) setAchada({ chave, ficha: null }); });
    }, 280);
    return () => { vivo = false; window.clearTimeout(espera); };
  }, [item, chave]);

  return achada && achada.chave === chave ? achada.ficha : null;
}

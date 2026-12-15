import { useEffect, useState } from 'react';
import { generos as lerGeneros, idDaFicha, type ItemDestaque } from '../services/vodService';
import { ficha as buscarFicha, melhorMatch, type Ficha } from '../services/tmdbService';
import { fichaOmdb, type FichaOmdb } from '../services/balancer';

/** A ficha do OMDb no formato da do TMDB (sem fundo nem fotos do elenco; sinopse em inglês). */
function deOmdb(o: FichaOmdb, titulo: string, ano: string): Ficha {
  const minutos = parseInt(o.duracao ?? '', 10);
  return {
    titulo: o.titulo || titulo,
    sinopse: o.sinopse ?? '',
    frase: '',
    duracao: Number.isFinite(minutos) && minutos > 0 ? minutos : null,
    classificacao: o.classificacao ?? null,
    nota: o.nota ?? 0,
    ano: o.ano || ano,
    generos: (o.generos ?? '').split(',').map((g) => g.trim()).filter(Boolean),
    assinatura: o.direcao ?? '',
    roteiro: '',
    produtora: '',
    // Os nomes do OMDb não têm id do TMDB: sem eles, os cartões do elenco abririam pessoa errada.
    elenco: [],
    capa: o.poster && o.poster.startsWith('https://') ? o.poster : null,
    fundo: null,
    temporadas: null,
    ondeAssistir: null,
  };
}

/** Pacote das TVs antigas (LG webOS 3–4, Samsung Tizen 3–4): processador fraco. */
const TV_ANTIGA = !!import.meta.env.LEGACY;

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
    const tmdbId = (item as { tmdbId?: number | string }).tmdbId;
    const direto = tmdbId ? Number(tmdbId) : null;
    const comId = !!direto && Number.isFinite(direto);
    const espera = window.setTimeout(() => {
      // Com o id do TMDB no item, as fichas (3 MB) nem são lidas. Na TV antiga também não:
      // lê-las travava a tela; o id sai da busca pelo nome no TMDB.
      (comId || TV_ANTIGA ? Promise.resolve(null) : lerGeneros())
        .catch(() => null)
        .then(async (g) => {
          // Sem id no arquivo de fichas (listas próprias, addons), procura pelo nome:
          // antes o destaque ficava só com a capa pequena borrada.
          const id = (comId ? direto : null)
            ?? (g ? idDaFicha(g, item.titulo, serie) : null)
            ?? (await idPeloNome(item.titulo, serie));
          const doTmdb = id ? await buscarFicha(id, serie) : null;
          if (doTmdb) return doTmdb;
          // TMDB fora (ou sem o título): a reserva do OMDb, se o servidor tiver a chave.
          const imdb = (item as { imdbId?: string }).imdbId;
          const reserva = await fichaOmdb({ imdb, titulo: item.titulo, ano: item.ano });
          return reserva ? deOmdb(reserva, item.titulo, item.ano ?? '') : null;
        })
        .then((f) => { if (vivo) setAchada({ chave, ficha: f }); })
        .catch(() => { if (vivo) setAchada({ chave, ficha: null }); });
    }, 280);
    return () => { vivo = false; window.clearTimeout(espera); };
  }, [item, chave]);

  return achada && achada.chave === chave ? achada.ficha : null;
}

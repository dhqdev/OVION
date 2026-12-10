/**
 * Favoritos: só os filmes e as séries marcados, numa grade. Tocar abre; o
 * coração no canto tira da lista. Série com episódio novo mostra o aviso na
 * própria capa.
 */
import { useEffect, useMemo, useState } from 'react';
import { BarraTopo } from '../components/BarraTopo';
import { CartaoCapa } from '../components/Telas';
import { alternar, aoMudar, lista as vodLista } from '../services/vodFavoritos';
import { capaDaFicha, generos as lerGeneros, type Generos, type ItemDestaque } from '../services/vodService';
import { useFichaDe } from '../hooks/useFichaDe';
import { aoMudarAvisos, avisos as lerAvisos, dispensarAviso } from '../services/novosEpisodios';
import { ROTULO_TIPO, useAbrirVod } from './compartilhado';

const chaveDe = (i: ItemDestaque) => `${i.tipo}|${i.titulo}|${i.ano}`;

/**
 * Favorito de filme ou série com capa. Muitos foram guardados sem a capa
 * (marcados na ficha, antes de ela carregar): procura no arquivo de fichas e,
 * se não achar, pela ficha do título.
 */
function CartaoFavorito({ item, fichas, novos, aoAbrir }: {
  item: ItemDestaque; fichas: Generos | null | undefined; novos: number; aoAbrir: () => void;
}) {
  const local = item.capa || (fichas ? capaDaFicha(fichas, item.titulo, item.tipo !== 'f', (item as { tmdbId?: string | number }).tmdbId) : null);
  const ficha = useFichaDe(local || fichas === undefined ? null : item);
  const rotulo = novos > 0 ? `${novos} ${novos === 1 ? 'episódio novo' : 'episódios novos'}` : ROTULO_TIPO[item.tipo];
  return (
    <CartaoCapa titulo={item.titulo} capa={local || ficha?.capa || null} rotulo={rotulo} aoAbrir={aoAbrir}
      selo={novos > 0 ? 'Novo' : undefined} />
  );
}

export function Favoritos() {
  const abrirVod = useAbrirVod();
  const [vod, setVod] = useState(vodLista);
  useEffect(() => aoMudar(() => setVod(vodLista())), []);
  const [fichas, setFichas] = useState<Generos | null | undefined>(undefined);
  useEffect(() => { void lerGeneros().then(setFichas).catch(() => setFichas(null)); }, []);
  const [avisosEp, setAvisosEp] = useState(lerAvisos);
  useEffect(() => aoMudarAvisos(() => setAvisosEp(lerAvisos())), []);
  const novosPorTitulo = useMemo(() => new Map(avisosEp.map((a) => [chaveDe(a.item), a.novos])), [avisosEp]);

  return (
    <div className="tela tela-com-barra tela-favoritos">
      <BarraTopo />
      <div className="tela-miolo">
        <h1 className="tela-titulo">Favoritos</h1>

        {vod.length === 0 ? (
          <div className="tela-vazio">
            <h2>Nada por aqui ainda</h2>
            <p>Toque em “Minha lista” na ficha de um filme ou série para guardar aqui.</p>
          </div>
        ) : (
          <div className="grade">
            {vod.map((i) => {
              const novos = novosPorTitulo.get(chaveDe(i)) ?? 0;
              return (
                <div key={chaveDe(i)} className="grade-item">
                  <CartaoFavorito item={i} fichas={fichas} novos={novos}
                    aoAbrir={() => { if (novos) dispensarAviso(i); abrirVod(i); }} />
                  <button className="grade-tirar" title="Tirar dos favoritos" aria-label={`Tirar ${i.titulo} dos favoritos`}
                    onClick={() => alternar(i)}>♥</button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Favoritos: só os filmes e as séries marcados, numa grade. Tocar abre; o
 * coração no canto tira da lista. Série com episódio novo mostra o aviso na
 * própria capa.
 */
import { useEffect, useMemo, useState } from 'react';
import { BarraTopo } from '../components/BarraTopo';
import { CartaoTitulo } from '../components/CartaoTitulo';
import { alternar, aoMudar, lista as vodLista } from '../services/vodFavoritos';
import type { ItemDestaque } from '../services/vodService';
import { aoMudarAvisos, avisos as lerAvisos, dispensarAviso } from '../services/novosEpisodios';
import { ROTULO_TIPO, useAbrirVod } from './compartilhado';

const chaveDe = (i: ItemDestaque) => `${i.tipo}|${i.titulo}|${i.ano}`;

export function Favoritos() {
  const abrirVod = useAbrirVod();
  const [vod, setVod] = useState(vodLista);
  useEffect(() => aoMudar(() => setVod(vodLista())), []);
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
                  <CartaoTitulo item={i} selo={novos > 0 ? 'Novo' : undefined}
                    rotulo={novos > 0 ? `${novos} ${novos === 1 ? 'episódio novo' : 'episódios novos'}` : ROTULO_TIPO[i.tipo]}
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

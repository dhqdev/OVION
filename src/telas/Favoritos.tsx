/**
 * Favoritos: tudo o que foi marcado, separado por tipo: Filmes, Séries,
 * Animes, Doramas, Canais e Rádios. Cada tipo é uma seção com a sua grade (as
 * pílulas no alto pulam para ela). Tocar abre ou toca; o coração tira da lista.
 * Série com episódio novo mostra o aviso na própria capa.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarraTopo } from '../components/BarraTopo';
import { CartaoTitulo } from '../components/CartaoTitulo';
import { ChannelIcon } from '../components/ChannelIcon';
import { useCanais } from '../hooks/useCanais';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { alternar, aoMudar, lista as vodLista } from '../services/vodFavoritos';
import type { ItemDestaque } from '../services/vodService';
import { aoMudarAvisos, avisos as lerAvisos, dispensarAviso } from '../services/novosEpisodios';
import { aoMudarFavoritas, favoritas } from '../services/radios';
import { assinar as assinarRadio, atual as atualRadio, parar as pararRadio, tocar as tocarRadio } from '../services/radioPlayer';
import { CartaoRadio } from './Radios';
import { ROTULO_TIPO, useAbrirVod } from './compartilhado';
import './Radios.css';

const chaveDe = (i: ItemDestaque) => `${i.tipo}|${i.titulo}|${i.ano}`;

type Grupo = 'f' | 's' | 'a' | 'd' | 'canais' | 'radios';
const GRUPOS: { id: Grupo; titulo: string }[] = [
  { id: 'f', titulo: 'Filmes' },
  { id: 's', titulo: 'Séries' },
  { id: 'a', titulo: 'Animes' },
  { id: 'd', titulo: 'Doramas' },
  { id: 'canais', titulo: 'Canais' },
  { id: 'radios', titulo: 'Rádios' },
];

const grupoDoTitulo = (i: ItemDestaque): Grupo => (i.tipo === 'f' || i.tipo === 'a' || i.tipo === 'd' ? i.tipo : 's');

let listaRadiosCache: ReturnType<typeof favoritas> = [];
let listaRadiosVersao = -1;
let versaoRadios = 0;
function radiosFavoritas() {
  if (listaRadiosVersao !== versaoRadios) { listaRadiosCache = favoritas(); listaRadiosVersao = versaoRadios; }
  return listaRadiosCache;
}
function assinarRadiosFav(fn: () => void) {
  return aoMudarFavoritas(() => { versaoRadios += 1; fn(); });
}

export function Favoritos() {
  const abrirVod = useAbrirVod();
  const navigate = useNavigate();
  const [vod, setVod] = useState(vodLista);
  useEffect(() => aoMudar(() => setVod(vodLista())), []);
  const [avisosEp, setAvisosEp] = useState(lerAvisos);
  useEffect(() => aoMudarAvisos(() => setAvisosEp(lerAvisos())), []);
  const novosPorTitulo = useMemo(() => new Map(avisosEp.map((a) => [chaveDe(a.item), a.novos])), [avisosEp]);

  const canais = useCanais();
  const [idsCanais, setIdsCanais] = useLocalStorage<string[]>('tv-favorites', []);
  const canaisFav = useMemo(() => {
    const porId = new Map(canais.map((c) => [c.id, c]));
    return idsCanais.map((id) => porId.get(id)).filter((c): c is NonNullable<typeof c> => !!c);
  }, [canais, idsCanais]);

  const radios = useSyncExternalStore(assinarRadiosFav, radiosFavoritas);
  const { radio: tocandoRadio, estado: estadoRadio } = useSyncExternalStore(assinarRadio, atualRadio);

  const porGrupo = useMemo(() => {
    const m: Record<Grupo, number> = { f: 0, s: 0, a: 0, d: 0, canais: canaisFav.length, radios: radios.length };
    for (const i of vod) m[grupoDoTitulo(i)] += 1;
    return m;
  }, [vod, canaisFav, radios]);
  const grupos = GRUPOS.filter((g) => porGrupo[g.id] > 0);
  const total = grupos.reduce((n, g) => n + porGrupo[g.id], 0);

  const irPara = (g: Grupo) => {
    document.getElementById(`fav-${g}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const gradeTitulos = (g: Grupo) => (
    <div className="grade">
      {vod.filter((i) => grupoDoTitulo(i) === g).map((i) => {
        const novos = novosPorTitulo.get(chaveDe(i)) ?? 0;
        return (
          <div key={chaveDe(i)} className="grade-item">
            <CartaoTitulo item={i} selo={novos > 0 ? 'Novo' : undefined}
              rotulo={novos > 0 ? `${novos} ${novos === 1 ? 'episódio novo' : 'episódios novos'}` : (i.ano || ROTULO_TIPO[i.tipo])}
              aoAbrir={() => { if (novos) dispensarAviso(i); abrirVod(i); }} />
            <button className="grade-tirar" title="Tirar dos favoritos" aria-label={`Tirar ${i.titulo} dos favoritos`}
              onClick={() => alternar(i)}>♥</button>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="tela tela-com-barra tela-favoritos">
      <BarraTopo />
      <div className="tela-miolo">
        <h1 className="tela-titulo">Favoritos</h1>

        {total === 0 ? (
          <div className="tela-vazio">
            <h2>Nada por aqui ainda</h2>
            <p>Toque em “Minha lista” na ficha de um filme ou série, ou no coração de um canal ou rádio, para guardar aqui.</p>
          </div>
        ) : (
          <>
            {grupos.length > 1 && (
              <nav className="fav-pilulas" aria-label="Tipos de favorito">
                {grupos.map((g) => (
                  <button key={g.id} type="button" className="fav-pilula" onClick={() => irPara(g.id)}>
                    {g.titulo} <small>{porGrupo[g.id]}</small>
                  </button>
                ))}
              </nav>
            )}

            {grupos.map((g) => (
              <section key={g.id} id={`fav-${g.id}`} className="fav-secao">
                <header className="fav-secao-topo">
                  <h2>{g.titulo}</h2>
                  <small>{porGrupo[g.id]}</small>
                </header>
                {g.id === 'canais' ? (
                  <div className="fav-canais">
                    {canaisFav.map((c) => (
                      <div key={c.id} className="fav-canal">
                        <button type="button" className="fav-canal-botao" onClick={() => navigate(`/tv/${encodeURIComponent(c.id)}`)} title={c.name}>
                          <ChannelIcon channel={c} size={64} />
                          <strong>{c.name}</strong>
                        </button>
                        <button className="grade-tirar" title="Tirar dos favoritos" aria-label={`Tirar ${c.name} dos favoritos`}
                          onClick={() => setIdsCanais((ids) => ids.filter((id) => id !== c.id))}>♥</button>
                      </div>
                    ))}
                  </div>
                ) : g.id === 'radios' ? (
                  <div className="radio-grade fav-radios">
                    {radios.map((r) => {
                      const tocando = tocandoRadio?.nome === r.nome && estadoRadio !== 'erro';
                      return (
                        <CartaoRadio key={r.nome} radio={r} naGrade tocando={tocando}
                          aoTocar={() => (tocando ? pararRadio() : tocarRadio(r))} />
                      );
                    })}
                  </div>
                ) : gradeTitulos(g.id)}
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

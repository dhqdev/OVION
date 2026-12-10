/**
 * Início: o mesmo da TV Box e do Mac — o título sob o ponteiro em destaque no
 * alto, e fileiras embaixo: Continue assistindo, Ao vivo agora (cartões largos
 * com o programa no ar), Favoritos e os destaques do catálogo.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarraTopo } from '../components/BarraTopo';
import { CartaoCapa, CartaoLargo, Fileira, Heroi, SemLista } from '../components/Telas';
import { useCanais } from '../hooks/useCanais';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { useTemMinhasListas } from '../hooks/useTemMinhasListas';
import { useListas } from '../services/listas';
import { assinaturaVodListas, useTemVodDeListas } from '../services/minhasListas';
import {
  discoveryToItemDestaque,
  discoverTmdbPopular,
  loadAddonCatalogRails,
  useAddons,
  useTemAddons,
} from '../services/addons';
import {
  aoMudarAndamento, lista as listaAndamento, remover as removerAndamento,
  rotuloDoAndamento, tipoDoAndamento, TIPOS_ANDAMENTO,
} from '../services/continuar';
import { carregarNovelinhas, emAndamento as novelinhasEmAndamento, type Novelinha } from '../services/novelinhas';
import { getCurrentProgram, onEPGUpdate } from '../services/epgService';
import { destaques, type FilaDestaque, type ItemDestaque } from '../services/vodService';
import { ROTULO_TIPO, useAbrirVod, useHeroiVod } from './compartilhado';
import { CHAVE_AO_INICIAR } from './Ajustes';
import { aoMudar as aoMudarVodFav, lista as vodFavoritos } from '../services/vodFavoritos';
import type { Channel } from '../types/channel';

/** Quantos cartões "Ao vivo agora" cabem numa fileira. */
const AO_VIVO_MAX = 30;

export function Inicio() {
  const navigate = useNavigate();
  const abrirVod = useAbrirVod();
  const canais = useCanais();
  const links = useListas();
  const temMinhas = useTemMinhasListas();
  const temVodListas = useTemVodDeListas();
  const temVod = Boolean(links.filmes) || temVodListas;
  const assinaturaVod = assinaturaVodListas();
  const addons = useAddons();
  const temAddons = useTemAddons();
  const [filas, setFilas] = useState<FilaDestaque[]>([]);
  const [favoritos] = useLocalStorage<string[]>('tv-favorites', []);
  const [tic, tique] = useState(0);
  const [sob, setSob] = useState<ItemDestaque | null>(null);
  const [vodFav, setVodFav] = useState(vodFavoritos);
  const [andamento, setAndamento] = useState(listaAndamento);
  useEffect(() => aoMudarAndamento(() => setAndamento(listaAndamento())), []);
  /** Uma fileira por tipo: Filmes, Séries, Animes, Doramas. */
  const fileirasAndamento = useMemo(() => TIPOS_ANDAMENTO
    .map((t) => ({ ...t, itens: andamento.filter((a) => tipoDoAndamento(a) === t.tipo) }))
    .filter((f) => f.itens.length > 0), [andamento]);
  // Novelinhas guardam o próprio ponto (episódio e segundo).
  const [novelinhas, setNovelinhas] = useState<{ n: Novelinha; ep: number }[]>([]);
  useEffect(() => {
    const paradas = novelinhasEmAndamento();
    if (!paradas.length || !temVod) return;
    let vivo = true;
    void carregarNovelinhas().then(({ lista }) => {
      if (!vivo) return;
      const porId = new Map(lista.map((n) => [n.id, n]));
      setNovelinhas(paradas.map((p) => ({ n: porId.get(p.id), ep: p.parada.ep }))
        .filter((x): x is { n: Novelinha; ep: number } => !!x.n).slice(0, 20));
    });
    return () => { vivo = false; };
  }, [temVod]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const base = temVod ? await destaques().catch(() => [] as FilaDestaque[]) : ([] as FilaDestaque[]);
      if (!vivo) return;
      if (!temAddons) {
        setFilas(base);
        return;
      }
      const [addonRails, tmdbRails] = await Promise.all([
        loadAddonCatalogRails(4).catch(() => []),
        !temVod ? discoverTmdbPopular().catch(() => []) : Promise.resolve([]),
      ]);
      if (!vivo) return;
      const extras: FilaDestaque[] = addonRails.map((r) => ({ titulo: r.titulo, itens: r.itens }));
      if (!temVod) {
        for (const r of tmdbRails) {
          extras.push({ titulo: r.title, itens: r.items.map(discoveryToItemDestaque) });
        }
      }
      setFilas([...base, ...extras]);
    })();
    return () => { vivo = false; };
  }, [temVod, assinaturaVod, temAddons, addons]);

  // Ajustes > Ao iniciar > último canal: só na entrada da visita, para o botão
  // Início continuar levando ao Início.
  useEffect(() => {
    if (sessionStorage.getItem('saimo-entrada')) return;
    sessionStorage.setItem('saimo-entrada', '1');
    try {
      const ao = JSON.parse(localStorage.getItem(CHAVE_AO_INICIAR) || '"inicio"');
      if (ao === 'ultimo' && localStorage.getItem('tv-last-channel')) navigate('/tv', { replace: true });
    } catch { /* valor ilegível: fica no Início */ }
  }, [navigate]);
  useEffect(() => aoMudarVodFav(() => setVodFav(vodFavoritos())), []);
  // O programa no ar muda sozinho: redesenha quando o guia chega e a cada minuto.
  useEffect(() => {
    const parar = onEPGUpdate(() => tique((n) => n + 1));
    const id = window.setInterval(() => tique((n) => n + 1), 60_000);
    return () => { parar(); window.clearInterval(id); };
  }, []);

  const noAr = useMemo(() => {
    void tic; // o relógio do minuto: refaz a lista quando o programa no ar muda
    const lista: { canal: Channel; titulo: string; progresso: number }[] = [];
    for (const canal of canais) {
      if (lista.length >= AO_VIVO_MAX) break;
      const p = getCurrentProgram(canal.id);
      if (p?.current) lista.push({ canal, titulo: p.current.title, progresso: p.progress });
    }
    return lista;
  }, [canais, tic]);

  const favCanais = useMemo(
    () => favoritos.map((id) => canais.find((c) => c.id === id)).filter((c): c is Channel => !!c),
    [favoritos, canais]);

  const primeiro = filas[0]?.itens[0] ?? null;
  const heroi = useHeroiVod(sob ?? primeiro);

  const abrirCanal = (c: Channel) => navigate(`/tv/${c.id}`);

  return (
    <div className="tela tela-com-barra">
      <BarraTopo />
      <Heroi item={heroi} />

      {!links.canais && !temMinhas && !temAddons && <SemLista tipo="canais" />}
      {!temVod && !temAddons && <SemLista tipo="filmes" />}

      {fileirasAndamento.map((f) => (
        <Fileira key={f.tipo} titulo={`Continue assistindo · ${f.titulo}`}>
          {f.itens.map((a) => (
            <CartaoCapa
              key={a.origem.titulo}
              titulo={a.origem.titulo}
              capa={a.origem.capa}
              rotulo={rotuloDoAndamento(a)}
              progresso={a.fracao}
              // Toca direto de onde parou (série: o episódio em que parou).
              aoAbrir={() => navigate('/movies', { state: { abrir: a.origem, tocar: true } })}
              aoPassar={() => setSob(a.origem)}
              aoRemover={() => {
                removerAndamento(a.origem.titulo);
                setAndamento(listaAndamento());
              }}
            />
          ))}
        </Fileira>
      ))}

      {novelinhas.length > 0 && (
        <Fileira titulo="Continue assistindo · Novelinhas">
          {novelinhas.map(({ n, ep }) => (
            <CartaoCapa
              key={n.id}
              titulo={n.titulo}
              capa={n.capa}
              rotulo={`Ep. ${ep} de ${n.episodios}`}
              progresso={Math.min(1, ep / n.episodios)}
              aoAbrir={() => navigate('/movies', { state: { secao: 'novelinhas', novelinha: n.id } })}
            />
          ))}
        </Fileira>
      )}

      {noAr.length > 0 && (
        <Fileira titulo="Ao vivo agora" aoVerTodos={() => navigate('/tv')} rotuloVerTodos="Abrir Ao vivo">
          {noAr.map(({ canal, titulo, progresso }) => (
            <CartaoLargo
              key={canal.id}
              titulo={canal.name}
              linha={titulo}
              logo={canal.logo}
              selo="AO VIVO"
              progresso={progresso}
              aoAbrir={() => abrirCanal(canal)}
            />
          ))}
        </Fileira>
      )}

      {favCanais.length > 0 && (
        <Fileira titulo="Canais favoritos" aoVerTodos={() => navigate('/favoritos')}>
          {favCanais.map((c) => (
            <CartaoLargo key={c.id} titulo={c.name} logo={c.logo}
              linha={getCurrentProgram(c.id)?.current?.title ?? c.category}
              aoAbrir={() => abrirCanal(c)} />
          ))}
        </Fileira>
      )}

      {vodFav.length > 0 && (
        <Fileira titulo="Filmes e séries favoritos" aoVerTodos={() => navigate('/favoritos')}>
          {vodFav.slice(0, 20).map((i) => (
            <CartaoCapa key={`${i.tipo}${i.titulo}${i.ano}`} titulo={i.titulo} capa={i.capa}
              rotulo={ROTULO_TIPO[i.tipo]} aoAbrir={() => abrirVod(i)} aoPassar={() => setSob(i)} />
          ))}
        </Fileira>
      )}

      {filas.map((fila) => (
        <Fileira key={fila.titulo} titulo={fila.titulo} aoVerTodos={() => navigate('/movies')} rotuloVerTodos="Abrir On Demand">
          {fila.itens.map((i) => (
            <CartaoCapa key={`${i.tipo}${i.titulo}${i.ano}`} titulo={i.titulo} capa={i.capa}
              rotulo={i.ano || ROTULO_TIPO[i.tipo]} aoAbrir={() => abrirVod(i)} aoPassar={() => setSob(i)} />
          ))}
        </Fileira>
      ))}
    </div>
  );
}

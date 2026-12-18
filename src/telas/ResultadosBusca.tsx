/**
 * Os resultados da busca: filmes, séries, animes, doramas e canais enquanto se
 * digita, sem ligar para acento. Sem nada digitado, mostra o que foi buscado e
 * os títulos abertos pela busca por último. Atores não aparecem (pedido do
 * David, dez/2026): só os títulos. Usado pela barra de busca de cada aba
 * (painel abaixo dela) e pela tela /busca.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CartaoCapa, CartaoLargo, Fileira, SemLista } from '../components/Telas';
import { useCanais } from '../hooks/useCanais';
import { useTemMinhasListas } from '../hooks/useTemMinhasListas';
import { useListas } from '../services/listas';
import { assinaturaVodListas, useTemVodDeListas } from '../services/minhasListas';
import {
  discoveryToItemDestaque,
  metaPreviewToItemDestaque,
  searchAddonsCatalogs,
  searchTmdbMulti,
  useAddons,
  useTemAddons,
  addonsParaBusca,
} from '../services/addons';
import {
  buscar, capaDaFicha, colecao, generos as lerGeneros, notaBusca, semAno,
  type Generos, type ItemDestaque, type SerieColecao,
} from '../services/vodService';
import { chave } from '../services/radios';
import { acervoNoServidor, buscarNaTv, secaoDaTv } from '../services/acervoTv';
import { ROTULO_TIPO, useAbrirVod } from './compartilhado';
import { reservasPermitidas, soNoParceiro } from '../services/balancer';
import { automaticasPermitidas } from '../services/automaticas';

const RECENTES = 'saimo-buscas-recentes';
const lerRecentes = (): string[] => {
  try { const l = JSON.parse(localStorage.getItem(RECENTES) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
};
/** Os títulos abertos pela busca, do último para o primeiro. */
const ABERTOS = 'ovion-busca-abertos';
const lerAbertos = (): ItemDestaque[] => {
  try { const l = JSON.parse(localStorage.getItem(ABERTOS) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
};

/** Sugestões antes de digitar: os títulos do topo de Filmes e de Séries, intercalados, com a capa. */
const MAX_SUGESTOES = 12;
let sugestoesGuardadas: ItemDestaque[] | null = null;
async function lerSugestoes(): Promise<ItemDestaque[]> {
  if (sugestoesGuardadas) return sugestoesGuardadas;
  const [f, s] = await Promise.all([secaoDaTv('filmes').catch(() => null), secaoDaTv('series').catch(() => null)]);
  const itens = (sec: typeof f): ItemDestaque[] => (sec?.filas[0]?.itens ?? [])
    .map(({ tipo, titulo, letra, ano, capa }) => ({ tipo, titulo, letra, ano, capa }));
  const a = itens(f);
  const b = itens(s);
  const out: ItemDestaque[] = [];
  const nomes = new Set<string>();
  for (let i = 0; out.length < MAX_SUGESTOES && (i < a.length || i < b.length); i++) {
    for (const x of [a[i], b[i]]) {
      if (!x || out.length >= MAX_SUGESTOES || nomes.has(x.tipo + x.titulo)) continue;
      nomes.add(x.tipo + x.titulo);
      out.push(x);
    }
  }
  if (out.length) sugestoesGuardadas = out;
  return out;
}

export function ResultadosBusca({ termo, aoTrocarTermo, aoEscolher }: {
  termo: string;
  aoTrocarTermo: (t: string) => void;
  /** Chamado quando a pessoa escolhe um resultado (a barra fecha). */
  aoEscolher?: () => void;
}) {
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
  // Sem lista nem addon, os provedores parceiros respondem a busca sozinhos.
  const soParceiro = !temVod && !temAddons && reservasPermitidas();
  const podeVod = temVod || temAddons || soParceiro;
  const [acervo, setAcervo] = useState<ItemDestaque[]>([]);
  const [colecoes, setColecoes] = useState<{ animes: SerieColecao[]; doramas: SerieColecao[] } | null>(null);
  const [fichas, setFichas] = useState<Generos | null>(null);
  const [recentes, setRecentes] = useState(lerRecentes);
  const [abertos, setAbertos] = useState(lerAbertos);
  const [sugestoes, setSugestoes] = useState<ItemDestaque[]>(() => sugestoesGuardadas ?? []);
  const t = termo.trim();

  // TV: quem procura é o servidor, e cada resultado já vem com a capa. Ler aqui as fichas e as
  // coleções (10 MB) travava a tela enquanto a pessoa digitava.
  const noServidor = acervoNoServidor();
  useEffect(() => {
    if (!temVod || noServidor) return;
    void lerGeneros().then(setFichas);
    if (links.filmes) {
      void Promise.all([colecao('animes'), colecao('doramas')]).then(([animes, doramas]) => setColecoes({ animes, doramas }));
    }
  }, [temVod, noServidor, links.filmes, assinaturaVod]);

  // Antes de digitar: sugestões do acervo (o mesmo pedido que a tela de Filmes já fez, guardado).
  useEffect(() => {
    if (!noServidor || !podeVod || sugestoesGuardadas) return;
    let vivo = true;
    void lerSugestoes().then((l) => { if (vivo) setSugestoes(l); });
    return () => { vivo = false; };
  }, [noServidor, podeVod]);

  // O índice de nomes é pequeno; espera-se um instante entre as teclas.
  useEffect(() => {
    if (t.length < 2 || !podeVod) return;
    let vivo = true;
    const espera = window.setTimeout(() => {
      void (async () => {
        const daTv = noServidor ? await buscarNaTv(t) : null;
        if (!vivo) return;
        const baseProm = daTv ? Promise.resolve(daTv as ItemDestaque[]) : temVod
          ? buscar(t).then((achados) =>
              achados.map((a) => ({ tipo: a.serie ? 's' : 'f', titulo: a.titulo, letra: a.letra, ano: a.ano, capa: '' } as ItemDestaque)),
            ).catch(() => [] as ItemDestaque[])
          : Promise.resolve([] as ItemDestaque[]);
        const addonProm = temAddons
          ? Promise.all([
              searchAddonsCatalogs(addonsParaBusca(addons), t).catch(() => []),
              searchTmdbMulti(t).catch(() => []),
            ])
          : soParceiro
            ? searchTmdbMulti(t).then(soNoParceiro).catch(() => []).then((tmdb) => [[], tmdb] as const)
            : Promise.resolve([[], []] as const);

        const [baseItems, [addonMetas, tmdbItems]] = await Promise.all([baseProm, addonProm]);
        if (!vivo) return;
        const combinados: ItemDestaque[] = [...baseItems];
        const vistos = new Set(combinados.map((x) => `${x.tipo}:${x.titulo.toLowerCase()}`));
        for (const m of addonMetas) {
          const conv = metaPreviewToItemDestaque(m);
          const k = `${conv.tipo}:${conv.titulo.toLowerCase()}`;
          if (!vistos.has(k)) {
            vistos.add(k);
            combinados.push(conv);
          }
        }
        for (const td of tmdbItems) {
          const conv = discoveryToItemDestaque(td);
          const k = `${conv.tipo}:${conv.titulo.toLowerCase()}`;
          if (!vistos.has(k)) {
            vistos.add(k);
            combinados.push(conv);
          }
        }
        setAcervo(combinados);
      })();
    }, noServidor ? 400 : 220);
    return () => { vivo = false; window.clearTimeout(espera); };
  }, [t, podeVod, temVod, noServidor, assinaturaVod, temAddons, addons, soParceiro]);

  const guardar = (q: string) => {
    if (q.length < 2) return;
    const nova = [q, ...lerRecentes().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
    try { localStorage.setItem(RECENTES, JSON.stringify(nova)); } catch { /* armazenamento cheio */ }
    setRecentes(nova);
  };
  const guardarAberto = (i: ItemDestaque) => {
    const k = (x: ItemDestaque) => `${x.tipo}|${x.titulo}`;
    const nova = [i, ...lerAbertos().filter((x) => k(x) !== k(i))].slice(0, 12);
    try { localStorage.setItem(ABERTOS, JSON.stringify(nova)); } catch { /* armazenamento cheio */ }
    setAbertos(nova);
  };
  const abrir = (i: ItemDestaque) => {
    if (t) guardar(t);
    guardarAberto(i);
    aoEscolher?.();
    abrirVod(i);
  };

  const comCapa = (i: ItemDestaque) => i.capa || (fichas ? capaDaFicha(fichas, i.titulo, i.tipo !== 'f') ?? '' : '');

  const canaisAchados = useMemo(() => {
    if (t.length < 2) return [];
    const q = chave(t);
    // Primeiro o que contém o termo; depois o que se parece (erro de digitação).
    return canais
      .map((c) => ({ c, nota: chave(c.name).includes(q) ? 200 : notaBusca(c.name, t) }))
      .filter((x) => x.nota > 0)
      .sort((a, b) => b.nota - a.nota)
      .slice(0, 40)
      .map((x) => x.c);
  }, [t, canais]);

  const daColecao = useMemo(() => {
    if (t.length < 2) return { animes: [], doramas: [] };
    if (noServidor) return { animes: acervo.filter((i) => i.tipo === 'a'), doramas: acervo.filter((i) => i.tipo === 'd') };
    if (!colecoes) return { animes: [], doramas: [] };
    const q = chave(t);
    const pega = (l: SerieColecao[], tipo: string): ItemDestaque[] => l
      .map((s) => ({ s, nota: chave(s.titulo).includes(q) ? 200 : notaBusca(s.titulo, t) }))
      .filter((x) => x.nota > 0)
      .sort((a, b) => b.nota - a.nota)
      .slice(0, 40).map(({ s }) => ({ tipo, titulo: s.titulo, letra: '', ano: s.ano, capa: '' }));
    return { animes: pega(colecoes.animes, 'a'), doramas: pega(colecoes.doramas, 'd') };
  }, [t, colecoes, noServidor, acervo]);

  // Sem termo, resultado velho não aparece: ele só vale enquanto se digita.
  const achadosAcervo = t.length >= 2 && podeVod ? acervo : [];
  const filmes = achadosAcervo.filter((i) => i.tipo === 'f');
  const series = achadosAcervo.filter((i) => i.tipo === 's');
  const nada = t.length >= 2 && !canaisAchados.length && !achadosAcervo.length
    && !daColecao.animes.length && !daColecao.doramas.length;

  // Parou de digitar e achou alguma coisa: o termo entra nas buscas recentes.
  const achouAlgo = !nada && t.length >= 3;
  useEffect(() => {
    if (!achouAlgo) return;
    const espera = window.setTimeout(() => guardar(t), 1800);
    return () => window.clearTimeout(espera);
  }, [t, achouAlgo]);

  const grade = (titulo: string, itens: ItemDestaque[]) => itens.length > 0 && (
    <Fileira titulo={titulo}>
      {itens.map((i) => (
        <CartaoCapa key={`${i.tipo}${i.titulo}${i.ano}`} titulo={semAno(i.titulo)} capa={comCapa(i)}
          rotulo={i.ano || ROTULO_TIPO[i.tipo]} aoAbrir={() => abrir({ ...i, capa: comCapa(i) })} />
      ))}
    </Fileira>
  );

  return (
    <>
      {/* Antes de digitar: capas para abrir direto, e não só nomes para buscar. */}
      {!t && grade('Sugestões', sugestoes)}
      <div className="tela-miolo busca-miolo">
        {!t && recentes.length > 0 && (
          <>
            <h2 className="grade-titulo">Buscas recentes</h2>
            <div className="pilulas">
              {recentes.map((r) => <button key={r} onClick={() => aoTrocarTermo(r)}>{r}</button>)}
              <button onClick={() => {
                localStorage.removeItem(RECENTES); localStorage.removeItem(ABERTOS);
                setRecentes([]); setAbertos([]);
              }}>Limpar</button>
            </div>
          </>
        )}
        {!t && !recentes.length && !abertos.length && !sugestoes.length && <p className="busca-dica">Filmes, séries, animes, doramas e canais.</p>}
        {!links.canais && !temMinhas && !temAddons && !automaticasPermitidas() && <SemLista tipo="canais" />}
        {!podeVod && <SemLista tipo="filmes" />}
        {nada && (links.canais || temMinhas || podeVod) && <div className="tela-vazio"><h2>Nada encontrado</h2><p>Nada para “{t}”. Tente outro nome.</p></div>}
      </div>

      {!t && abertos.length > 0 && (
        <Fileira titulo="Vistos na busca">
          {abertos.map((i) => (
            <CartaoCapa key={`${i.tipo}${i.titulo}${i.ano}`} titulo={semAno(i.titulo)} capa={comCapa(i)}
              rotulo={i.ano || ROTULO_TIPO[i.tipo]} aoAbrir={() => abrir(i)} />
          ))}
        </Fileira>
      )}
      {grade('Filmes', filmes)}
      {grade('Séries', series)}
      {grade('Animes', daColecao.animes)}
      {grade('Doramas', daColecao.doramas)}
      {canaisAchados.length > 0 && (
        <Fileira titulo="Canais">
          {canaisAchados.map((c) => (
            <CartaoLargo key={c.id} titulo={c.name} logo={c.logo} linha={c.category}
              aoAbrir={() => { guardar(t); aoEscolher?.(); navigate(`/tv/${c.id}`); }} />
          ))}
        </Fileira>
      )}
    </>
  );
}

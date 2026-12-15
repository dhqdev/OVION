/**
 * A ficha do título na TV: tela cheia, com as temporadas numa linha e os episódios em outra.
 *
 * É outra marcação, e não a ficha do site com remendos: lá a janela cresce com o conteúdo, e no
 * navegador das TVs de 2016 a trilha de episódios esticava a janela para milhares de pixels,
 * fora da tela. Aqui tudo tem medida certa na área de 1920 x 1080, e cada trilha só monta os
 * cartões em volta do foco (uma temporada de novela tem 200 episódios).
 *
 * Os dados e o tocar continuam no VodCatalog, que monta esta tela no lugar da janela dele.
 */
import { useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { ImagemLazy } from './ImagemLazy';
import { CartaoCapa } from './Telas';
import { avaliar, useAvaliacao, type Nota, type TituloAvaliavel } from '../perfis/curtidas';
import { LinhaTv } from './FileiraTv';
import { tmdbNoTamanho, type EpisodioTmdb, type Ficha, type Pessoa } from '../services/tmdbService';
import type { ItemPopular } from '../services/populares';
import { duracaoLegivel, semAno, useSemelhantes } from '../hooks/useSemelhantes';
import { ehAssistido } from '../services/assistidos';
import { OndeAssistir } from './OndeAssistir';
import './FichaTv.css';

/** Cartões montados de cada lado do foco. */
const ANTES = 6;
const DEPOIS = 10;

/**
 * Uma trilha que só monta os cartões em volta do foco. O espaço dos que saíram fica guardado
 * (por isso a largura do cartão vem de fora, e é a mesma do CSS).
 */
function TrilhaTv({ quantos, largura, inicio = 0, desenhar, className = '', titulo }: {
  quantos: number;
  /** Cartão mais a margem dele, em px da área lógica. */
  largura: number;
  /** O cartão em que a trilha abre. */
  inicio?: number;
  desenhar: (i: number) => ReactNode;
  className?: string;
  titulo?: string;
}) {
  const trilho = useRef<HTMLDivElement>(null);
  const [centro, setCentro] = useState(inicio);
  const de = Math.max(0, centro - ANTES);
  const ate = Math.min(quantos, centro + DEPOIS);
  const comEspaco = de > 0;

  useLayoutEffect(() => {
    if (trilho.current) trilho.current.scrollLeft = Math.max(0, (inicio - 0.6) * largura);
  }, [inicio, largura]);

  const aoFocar = (e: FocusEvent<HTMLDivElement>) => {
    let cartao: Element | null = e.target as Element;
    while (cartao && cartao.parentElement !== trilho.current) cartao = cartao.parentElement;
    if (!cartao || !trilho.current) return;
    const lugar = de + (Array.prototype.indexOf.call(trilho.current.children, cartao) as number) - (comEspaco ? 1 : 0);
    // Só remonta perto da ponta: a cada seta seria trabalho à toa.
    if ((lugar + 4 >= ate && ate < quantos) || (lugar - 3 <= de && de > 0)) setCentro(lugar);
  };

  const cartoes: ReactNode[] = [];
  for (let i = de; i < ate; i++) cartoes.push(desenhar(i));
  return (
    <section className={`fileira ftv-fileira ${className}`}>
      {titulo && <h3>{titulo}</h3>}
      <div className="fileira-trilho ftv-trilho" ref={trilho} onFocus={aoFocar}>
        {comEspaco && <i className="ftv-espaco" style={{ width: de * largura }} aria-hidden="true" />}
        {cartoes}
      </div>
    </section>
  );
}

export interface EpisodioDaFicha { temporada: number; numero: number; versoes: string[] }

const LARGURA_EPISODIO = 388;
const LARGURA_ELENCO = 184;
const LARGURA_CAPA = 240;

/** Quanto já foi visto do episódio, de 0 a 1 ("segundos|duração", guardado pelo player). */
function andamentoDoEpisodio(id: string, minutos?: number | null): number {
  try {
    const [seg, dur] = (localStorage.getItem(`movie-progress-${id}`) || '').split('|').map(Number);
    const total = dur > 0 ? dur : (minutos ? minutos * 60 : 0);
    return seg > 0 && total > 0 ? Math.min(1, seg / total) : 0;
  } catch { return 0; }
}

const NOTAS: { nota: Nota; nome: string }[] = [
  { nota: 'nao', nome: 'Não é pra mim' }, { nota: 'gostei', nome: 'Gostei' }, { nota: 'amei', nome: 'Amei' },
];

/** Avaliar no controle: OK abre as três notas do lado do botão, e OK de novo as recolhe. */
function AvaliarTv({ titulo }: { titulo: TituloAvaliavel }) {
  const nota = useAvaliacao(titulo);
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" className={`ftv-botao${nota ? ' ativo' : ''}`} onClick={() => setAberto((a) => !a)} aria-expanded={aberto}>
        {nota ? NOTAS.find((n) => n.nota === nota)?.nome : 'Avaliar'}
      </button>
      {aberto && NOTAS.filter((n) => n.nota !== nota).map((n) => (
        <button key={n.nota} type="button" className="ftv-botao nota" onClick={() => avaliar(titulo, n.nota)}>{n.nome}</button>
      ))}
    </>
  );
}

function Semelhantes({ tmdbId, serie, titulo, generos, aoAbrir }: {
  tmdbId: number | null; serie: boolean; titulo: string; generos?: string[]; aoAbrir: (i: ItemPopular) => void;
}) {
  const { itens } = useSemelhantes(tmdbId, serie, titulo, generos);
  if (!itens?.length) return null;
  return (
    <TrilhaTv titulo="Títulos semelhantes" className="ftv-capas" quantos={itens.length} largura={LARGURA_CAPA} desenhar={(n) => {
      const i = itens[n];
      return <CartaoCapa key={`${i.tipo}${i.titulo}${i.ano}`} titulo={semAno(i.titulo)} capa={i.capa} rotulo={i.ano || undefined} aoAbrir={() => aoAbrir(i)} />;
    }} />
  );
}

const TV_ANTIGA = typeof document !== 'undefined' && document.documentElement.classList.contains('legado');

/**
 * O banner da ficha. Cada endereço é uma imagem nova (key), que só aparece inteira, depois de
 * carregar: trocar a capa pelo banner na mesma <img> deixava a imagem velha esticada, e a nova
 * se desenhava aos pedaços na TV antiga. Lá vai o mesmo tamanho da vitrine (w780), que já está
 * guardado, e abre na hora.
 */
function FundoDaFicha({ fundo, capa }: { fundo: string | null; capa: string | null }) {
  const [pronta, setPronta] = useState('');
  const src = fundo ? tmdbNoTamanho(fundo, TV_ANTIGA ? 'w780' : 'w1280') : capa ? tmdbNoTamanho(capa, 'w500') : '';
  if (!src) return null;
  return (
    <img key={src} className={`${fundo ? '' : 'ftv-fundo-capa'}${pronta === src ? ' pronta' : ''}`} src={src} alt=""
      referrerPolicy="no-referrer" onLoad={() => setPronta(src)} />
  );
}

export function FichaTv(p: {
  aberto: { chave: string; titulo: string; serie: boolean; ano?: string };
  tipo: string;
  ficha: Ficha | null;
  capa: string | null;
  fundo: string | null;
  tmdbId: number | null;
  /** O que o botão principal diz; null = as fontes ainda não chegaram. */
  assistir: { rotulo: string; faltam: number; fracao: number } | null;
  aoAssistir: () => void;
  favorito: boolean;
  aoFavoritar: () => void;
  temporadas: number[];
  temporada: number;
  aoTrocarTemporada: (t: number) => void;
  episodios: EpisodioDaFicha[];
  totalDeEpisodios: number;
  detalhes: Record<number, EpisodioTmdb>;
  /** O episódio em que a pessoa parou, ou o primeiro. */
  partida: { temporada: number; numero: number; comecado: boolean } | null;
  arteDoEpisodio: string | null;
  aoTocarEpisodio: (n: number) => void;
  versoes: string[];
  versao: string;
  aoTrocarVersao: (v: string) => void;
  aoAbrirPessoa: (p: Pessoa) => void;
  aoAbrirTitulo: (i: ItemPopular) => void;
  carregando: boolean;
  erro: string | null;
}) {
  const { aberto, ficha, partida } = p;
  const dados = [
    ficha?.nota ? `★ ${ficha.nota.toFixed(1)}` : null,
    ficha?.ano || aberto.ano || null,
    ficha ? duracaoLegivel(ficha, aberto.serie) : null,
    ficha?.classificacao || null,
  ].filter(Boolean);
  const naTemporada = p.episodios;
  const daPartida = partida && partida.temporada === p.temporada ? naTemporada.findIndex((e) => e.numero === partida.numero) : 0;

  return (
    <div className="ftv">
      <div className="ftv-fundo" aria-hidden="true">
        <FundoDaFicha fundo={p.fundo} capa={p.capa} />
        <i className="ftv-veu-lado" /><i className="ftv-veu-baixo" />
      </div>

      <header className="ftv-info">
        <span className="ftv-tipo">{p.tipo}</span>
        <h2>{semAno(aberto.titulo)}</h2>
        <p className="ftv-dados">{dados.join('   ·   ')}</p>
        {ficha?.generos.length ? <p className="ftv-generos">{ficha.generos.slice(0, 4).join('  ·  ')}</p> : null}
        <p className="ftv-sinopse">{ficha?.sinopse}</p>
        {ficha?.assinatura ? <p className="ftv-creditos">{aberto.serie ? 'Criação' : 'Direção'}: {ficha.assinatura}</p> : null}
        {ficha?.ondeAssistir ? <OndeAssistir onde={ficha.ondeAssistir} tv /> : null}
        <div className="ftv-botoes">
          <button type="button" className={`ftv-assistir${p.assistir ? '' : ' esperando'}`} data-autofocus onClick={p.aoAssistir} aria-disabled={!p.assistir}>
            {p.assistir ? `▶  ${p.assistir.rotulo}` : p.erro ? 'Indisponível' : 'Carregando…'}
            {p.assistir && p.assistir.faltam > 0 ? <small> · faltam {p.assistir.faltam} min</small> : null}
            {p.assistir && p.assistir.fracao > 0 ? <i><b style={{ width: `${Math.round(p.assistir.fracao * 100)}%` }} /></i> : null}
          </button>
          <button type="button" className={`ftv-botao${p.favorito ? ' ativo' : ''}`} onClick={p.aoFavoritar} aria-pressed={p.favorito}>
            {p.favorito ? '✓  Na Minha lista' : '+  Minha lista'}
          </button>
          <AvaliarTv titulo={{ tipo: aberto.serie ? 's' : 'f', titulo: aberto.titulo, ano: aberto.ano || '' }} />
        </div>
        {p.erro && <p className="ftv-erro">{p.erro}</p>}
      </header>

      {aberto.serie && p.temporadas.length > 0 && (
        <section className="ftv-episodios">
          <div className="ftv-episodios-topo">
            <h3>Episódios</h3>
            <small>{p.totalDeEpisodios} no total</small>
            {p.versoes.length > 1 && ['todas', ...p.versoes].map((v) => (
              <button key={v} type="button" className={`ftv-pilula${p.versao === v ? ' ativa' : ''}`} onClick={() => p.aoTrocarVersao(v)}>
                {v === 'todas' ? 'Todas' : v === 'leg' ? 'Legendado' : 'Dublado'}
              </button>
            ))}
          </div>
          {p.temporadas.length > 1 && (
            <div className="ftv-temporadas" role="tablist">
              {p.temporadas.map((t) => (
                <button key={t} type="button" role="tab" aria-selected={t === p.temporada} className={`ftv-pilula${t === p.temporada ? ' ativa' : ''}`}
                  onClick={() => p.aoTrocarTemporada(t)}>Temporada {t}</button>
              ))}
            </div>
          )}
          <TrilhaTv key={`${p.temporada}|${p.versao}`} className="ftv-eps" quantos={naTemporada.length} largura={LARGURA_EPISODIO}
            inicio={Math.max(0, daPartida)} desenhar={(n) => {
              const e = naTemporada[n];
              const info = p.detalhes[e.numero];
              const id = `series-${aberto.chave}-s${e.temporada}e${e.numero}`;
              const visto = ehAssistido(aberto.titulo, e.temporada, e.numero);
              const fracao = visto ? 0 : andamentoDoEpisodio(id, info?.duracao);
              const aqui = !!partida && partida.temporada === e.temporada && partida.numero === e.numero;
              const versoes = e.versoes.map((v) => (v === 'leg' ? 'Legendado' : 'Dublado')).join(' / ');
              const imagem = info?.imagem || p.arteDoEpisodio;
              return (
                <button key={e.numero} type="button" className="ftv-ep" onClick={() => p.aoTocarEpisodio(n)}>
                  <span className={`ftv-ep-img${info?.imagem ? '' : ' reserva'}`}>
                    {imagem && <ImagemLazy src={tmdbNoTamanho(imagem, 'w300')} grande alt="" referrerPolicy="no-referrer" />}
                    {!info?.imagem && <b className="ftv-ep-numero">{e.numero}</b>}
                    {aqui && <em>{partida.comecado ? '▶ Continuar' : '▶ Comece aqui'}</em>}
                    {visto && <em className="visto">✓ Assistido</em>}
                    {fracao > 0 && <i className="ftv-ep-prog"><b style={{ width: `${Math.round(fracao * 100)}%` }} /></i>}
                  </span>
                  <strong>{e.numero}. {info?.nome?.trim() || `Episódio ${e.numero}`}</strong>
                  <small>{[info?.duracao ? `${info.duracao} min` : null, versoes].filter(Boolean).join(' · ')}</small>
                </button>
              );
            }} />
        </section>
      )}

      {ficha?.elenco.length ? (
        <TrilhaTv titulo="Elenco" className="ftv-elenco" quantos={ficha.elenco.length} largura={LARGURA_ELENCO} desenhar={(n) => {
          const pessoa = ficha.elenco[n];
          return (
            <button key={pessoa.id} type="button" className="ftv-pessoa" onClick={() => p.aoAbrirPessoa(pessoa)}>
              {pessoa.foto ? <ImagemLazy src={pessoa.foto} alt="" referrerPolicy="no-referrer" /> : <span>{pessoa.nome.charAt(0)}</span>}
              <strong>{pessoa.nome}</strong>
              <small>{pessoa.papel}</small>
            </button>
          );
        }} />
      ) : null}

      <Semelhantes tmdbId={p.tmdbId} serie={aberto.serie} titulo={aberto.titulo} generos={ficha?.generos} aoAbrir={p.aoAbrirTitulo} />
      {p.carregando && <p className="ftv-aviso">Carregando…</p>}
    </div>
  );
}

const POR_LINHA = 7;

/** A pessoa do elenco na TV: quem é e o que dela existe no acervo. */
export function PessoaTv<T extends { item: { chave: string; rotulo: string }; capa: string | null; papel: string }>({ nome, foto, dados, biografia, obras, aoAbrir, aoVoltar }: {
  nome: string; foto: string | null; dados?: string; biografia?: string;
  obras: T[] | null;
  aoAbrir: (o: T) => void;
  aoVoltar: () => void;
}) {
  const linhas: T[][] = [];
  for (let i = 0; obras && i < obras.length; i += POR_LINHA) linhas.push(obras.slice(i, i + POR_LINHA));
  return (
    <div className="ftv ftv-ator">
      <header className="ftv-ator-topo">
        {foto ? <img src={foto} alt="" /> : <span className="ftv-ator-letra">{nome.charAt(0)}</span>}
        <div>
          <button type="button" className="ftv-pilula" data-autofocus onClick={aoVoltar}>‹ Voltar</button>
          <h2>{nome}</h2>
          {dados && <p className="ftv-dados">{dados}</p>}
          {biografia && <p className="ftv-sinopse">{biografia}</p>}
        </div>
      </header>
      <h3 className="ftv-ator-conta">{obras === null ? 'Procurando no acervo…' : obras.length === 1 ? '1 título no acervo' : `${obras.length} títulos no acervo`}</h3>
      {linhas.map((l) => (
        <LinhaTv key={l[0].item.chave} className="ctv-linha fileira">
          {l.map((o) => <CartaoCapa key={o.item.chave} titulo={semAno(o.item.rotulo)} capa={o.capa} rotulo={o.papel || undefined} aoAbrir={() => aoAbrir(o)} />)}
        </LinhaTv>
      ))}
    </div>
  );
}

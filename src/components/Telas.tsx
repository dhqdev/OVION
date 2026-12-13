/**
 * Peças das telas em fileiras (Início, Eventos, Rádios, Favoritos, Busca):
 * o destaque do alto, a fileira que corre para o lado com setas de vidro, e os
 * cartões. É a mesma linguagem visual do Mac e da TV Box, feita para o mouse.
 */
import { FileiraTv } from './FileiraTv';
import { ImagemLazy } from './ImagemLazy';
import { srcsetCapa, srcsetFundo, tmdbNoTamanho } from '../services/tmdbService';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ehTv } from '../plataforma/tv';
import { useNavigate } from 'react-router-dom';
import './Telas.css';

// Guarda a capa tocada em qualquer fileira: a ficha nasce dela (VodCatalog).

export interface Destaque {
  titulo: string;
  selos?: string[];
  sinopse?: string;
  /** Imagem larga do fundo; sem ela, a capa borrada. */
  fundo?: string | null;
  capa?: string | null;
}

export function Heroi({ item, acoes, logo }: { item: Destaque | null; acoes?: ReactNode; logo?: string | null }) {
  if (!item) return <div className="heroi heroi-vazio" />;
  const fundo = item.fundo || null;
  // A capa vem pequena das fileiras (w342): no destaque ela vai na maior.
  const capa = item.capa ? tmdbNoTamanho(item.capa, 'w780') : null;
  return (
    <section className={`heroi${fundo ? '' : ' heroi-so-capa'}`}>
      {fundo ? (
        <img
          key={fundo}
          className="heroi-fundo"
          src={tmdbNoTamanho(fundo, 'w1280')}
          srcSet={srcsetFundo(fundo)}
          sizes="100vw"
          alt=""
          decoding="async"
          fetchPriority="high"
          referrerPolicy="no-referrer"
        />
      ) : capa ? (
        <>
          <img key={`f${capa}`} className="heroi-fundo borrado" src={tmdbNoTamanho(capa, 'w342')} alt="" referrerPolicy="no-referrer" />
          <img
            key={capa}
            className="heroi-capa"
            src={capa}
            srcSet={srcsetCapa(capa)}
            sizes="(max-width: 768px) 116px, 220px"
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
          />
        </>
      ) : null}
      <div className="heroi-vinheta" />
      <div className="heroi-texto">
        {!!item.selos?.length && (
          <div className="heroi-selos">{item.selos.map((s) => <span key={s}>{s}</span>)}</div>
        )}
        {logo
          ? <h1 className="heroi-logo"><img key={logo} src={logo} alt={item.titulo} referrerPolicy="no-referrer" /></h1>
          : <h1>{item.titulo}</h1>}
        {item.sinopse && <p>{item.sinopse}</p>}
        {acoes && <div className="heroi-acoes">{acoes}</div>}
      </div>
    </section>
  );
}

/**
 * O destaque do celular: um cartaz em pé, grande, com borda de vidro e o fundo
 * da tela tingido pelas cores dele; embaixo, os gêneros separados por pontos e
 * os dois botões.
 */
export function HeroiCartaz({ item, logo, linha, acoes, aoAbrir }: {
  item: Destaque | null;
  logo?: string | null;
  linha?: string[];
  acoes?: ReactNode;
  aoAbrir?: () => void;
}) {
  if (!item) return <div className="heroi-cartaz heroi-cartaz-vazio" aria-hidden="true"><div className="heroi-cartaz-moldura" /></div>;
  const capa = item.capa ? tmdbNoTamanho(item.capa, 'w780') : null;
  return (
    <section className="heroi-cartaz">
      {capa && <img className="heroi-cartaz-aura" src={tmdbNoTamanho(capa, 'w185')} alt="" aria-hidden="true" fetchPriority="low" referrerPolicy="no-referrer" />}
      <div className="heroi-cartaz-moldura" data-abre-titulo="" onClick={aoAbrir} role="button" tabIndex={-1}>
        {capa ? (
          <img key={capa} className="heroi-cartaz-img" src={capa} srcSet={srcsetCapa(capa)} sizes="92vw" alt="" decoding="async" fetchPriority="high" referrerPolicy="no-referrer" />
        ) : item.fundo ? (
          <img key={item.fundo} className="heroi-cartaz-img" src={tmdbNoTamanho(item.fundo, 'w780')} alt="" fetchPriority="high" referrerPolicy="no-referrer" />
        ) : null}
        {/* Celular deitado: a imagem larga no lugar do cartaz em pé (só baixa se aparecer). */}
        {capa && item.fundo && (
          <img key={`l${item.fundo}`} className="heroi-cartaz-img heroi-cartaz-img-larga" src={tmdbNoTamanho(item.fundo, 'w1280')} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        )}
        <div className="heroi-cartaz-veu" />
        <div className="heroi-cartaz-texto">
          {logo
            ? <img key={logo} className="heroi-cartaz-logo" src={logo} alt={item.titulo} referrerPolicy="no-referrer" />
            : <h1>{item.titulo}</h1>}
          {!!linha?.length && (
            <p className="heroi-cartaz-linha">{linha.map((t, i) => <span key={t} className={i === 0 ? 'forte' : ''}>{t}</span>)}</p>
          )}
          {acoes && <div className="heroi-cartaz-acoes" onClick={(e) => e.stopPropagation()}>{acoes}</div>}
        </div>
      </div>
    </section>
  );
}

/** Cartão do Top 10: o número grande vazado atrás da capa. */
export function CartaoRanking({ posicao, titulo, capa, aoAbrir, aoPassar }: {
  posicao: number;
  titulo: string;
  capa?: string | null;
  aoAbrir: () => void;
  aoPassar?: () => void;
}) {
  return (
    <button
      className="cartao-ranking"
      onClick={aoAbrir}
      onPointerEnter={aoPassar ? (e) => { if (e.pointerType === 'mouse') aoPassar(); } : undefined}
      onFocus={aoPassar}
      title={titulo}
      aria-label={`${posicao}º: ${titulo}`}
    >
      <span className="cartao-ranking-num" aria-hidden="true">{posicao}</span>
      <div className="cartao-capa-img">
        {capa ? <ImagemLazy src={capa} alt="" referrerPolicy="no-referrer" /> : <span aria-hidden="true">{titulo.charAt(0)}</span>}
      </div>
    </button>
  );
}

interface PropsFileira {
  className?: string;
  titulo: string;
  children: ReactNode;
  aoVerTodos?: () => void;
  rotuloVerTodos?: string;
}

/** A fileira que corre de lado. Na TV só monta o que está perto da tela (FileiraTv.tsx). */
export function Fileira({ rotuloVerTodos = 'Ver todos', ...resto }: PropsFileira) {
  const Uma = ehTv() ? FileiraTv : FileiraComSetas;
  return <Uma rotuloVerTodos={rotuloVerTodos} {...resto} />;
}

function FileiraComSetas({ titulo, children, aoVerTodos, rotuloVerTodos, className = '' }: PropsFileira) {
  const trilho = useRef<HTMLDivElement>(null);
  const [borda, setBorda] = useState({ esq: false, dir: true });

  const medir = () => {
    const el = trilho.current;
    if (!el) return;
    const esq = el.scrollLeft > 4;
    const dir = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setBorda((prev) => (prev.esq !== esq || prev.dir !== dir ? { esq, dir } : prev));
  };
  // Setas pequenas nas duas pontas, fora dos cartões (pedido do david): ficam
  // sempre ali quando a fileira passa da tela; a do lado sem mais nada apaga.
  const corre = borda.esq || borda.dir;

  useEffect(() => {
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, []);

  const rolar = (sentido: number) =>
    trilho.current?.scrollBy({ left: sentido * trilho.current.clientWidth * 0.85, behavior: 'smooth' });

  return (
    <section className={`fileira ${className}`}>
      <header>
        <h2>{titulo}</h2>
        {aoVerTodos && <button className="fileira-ver" onClick={aoVerTodos}>{rotuloVerTodos} ›</button>}
      </header>
      <div className="fileira-corpo">
        {corre && (
          <button type="button" className="fileira-seta esq" onClick={() => rolar(-1)} disabled={!borda.esq} aria-label="Anterior" tabIndex={-1} data-focusable="false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m14.5 6-6 6 6 6" /></svg>
          </button>
        )}
        <div className="fileira-trilho" ref={trilho} onScroll={medir}>{children}</div>
        {corre && (
          <button type="button" className="fileira-seta dir" onClick={() => rolar(1)} disabled={!borda.dir} aria-label="Próximo" tabIndex={-1} data-focusable="false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9.5 6 6 6-6 6" /></svg>
          </button>
        )}
      </div>
    </section>
  );
}

/** Capa vertical de filme/série, com o título embaixo. */
export function CartaoCapa({ titulo, capa, rotulo, progresso, aoAbrir, aoPassar, aoRemover, extra, selo }: {
  /** Selo no canto da capa (ex.: "TOP 10", "Novidade"). */
  selo?: string;
  titulo: string;
  capa?: string | null;
  rotulo?: string;
  /** 0 a 1: a barrinha do "Continue assistindo". */
  progresso?: number;
  aoAbrir: () => void;
  aoPassar?: () => void;
  aoRemover?: () => void;
  extra?: ReactNode;
}) {
  const card = (
    <button
      className="cartao-capa"
      onClick={aoAbrir}
      // Só o mouse de verdade troca o destaque: no iPhone o "mouseenter" simulado
      // mudava o topo da tela e o filme só abria no segundo toque.
      onPointerEnter={aoPassar ? (e) => { if (e.pointerType === 'mouse') aoPassar(); } : undefined}
      onFocus={aoPassar}
      title={titulo}
    >
      <div className="cartao-capa-img">
        {capa
          ? <ImagemLazy src={capa} alt="" referrerPolicy="no-referrer" />
          : <span aria-hidden="true">{titulo.charAt(0)}</span>}
        {selo && <em className="cartao-capa-selo">{selo}</em>}
        {progresso != null && <i className="cartao-capa-prog"><b style={{ width: `${Math.round(progresso * 100)}%` }} /></i>}
        {extra}
      </div>
      <strong>{titulo}</strong>
      {rotulo && <small>{rotulo}</small>}
    </button>
  );
  if (!aoRemover) return card;
  return (
    <div className="cartao-capa-wrap">
      {card}
      <button
        type="button"
        className="cartao-capa-remover"
        title="Remover de Continue assistindo"
        aria-label={`Remover ${titulo} de Continue assistindo`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          aoRemover();
        }}
      >
        ×
      </button>
    </div>
  );
}

/** Cartão largo de canal ao vivo: logo, selo e o programa no ar. */
export function CartaoLargo({ titulo, linha, logo, selo, progresso, aoAbrir, aoPassar }: {
  titulo: string;
  linha?: string;
  logo?: string;
  selo?: string;
  progresso?: number;
  aoAbrir: () => void;
  aoPassar?: () => void;
}) {
  return (
    <button className="cartao-largo" onClick={aoAbrir} onMouseEnter={aoPassar} onFocus={aoPassar} title={titulo}>
      {selo && <em className="selo-vivo"><i />{selo}</em>}
      <div className="cartao-largo-logo">
        {logo ? <ImagemLazy src={logo} alt="" referrerPolicy="no-referrer" /> : <span>{titulo.charAt(0)}</span>}
      </div>
      <strong>{titulo}</strong>
      {linha && <small>{linha}</small>}
      {progresso != null && <i className="cartao-largo-prog"><b style={{ width: `${Math.round(progresso)}%` }} /></i>}
    </button>
  );
}

/** Campo de busca de vidro. */
export function CampoBusca({ valor, aoMudar, placeholder, autoFocus }: {
  valor: string; aoMudar: (v: string) => void; placeholder: string; autoFocus?: boolean;
}) {
  return (
    <label className="campo-busca">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
      </svg>
      <input value={valor} onChange={(e) => aoMudar(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} />
      {valor && <button onClick={() => aoMudar('')} aria-label="Limpar">×</button>}
    </label>
  );
}

const BOAS_VINDAS = 'Para começar, adicione uma lista M3U (só o link já basta), instale um addon no protocolo Stremio ou informe o endereço de uma lista do Ovion.';

const TEXTOS_SEM_LISTA = {
  canais: ['Bem-vindo ao Ovion!', BOAS_VINDAS],
  filmes: [
    'Nenhum filme ou série',
    'Adicione uma lista em Minhas listas ou instale um addon (protocolo Stremio) em Ajustes > Addons para desbloquear filmes e séries.',
  ],
  radios: ['Nenhuma rádio', 'As rádios vêm de uma lista de canais do Ovion. Informe o endereço em Ajustes > Listas.'],
  eventos: ['Nenhum jogo', 'Os jogos aparecem nos canais da lista. ' + BOAS_VINDAS],
  guia: ['Sem guia de programação', 'Informe o endereço de uma lista de canais do Ovion em Ajustes > Listas.'],
} as const;

/**
 * Estado vazio de quem ainda não informou o endereço da lista: diz o que falta
 * e leva a Ajustes. A tela não faz pedido nenhum de rede enquanto isso.
 */
export function SemLista({ tipo }: { tipo: keyof typeof TEXTOS_SEM_LISTA }) {
  const navigate = useNavigate();
  const [titulo, texto] = TEXTOS_SEM_LISTA[tipo];
  return (
    <div className="tela-vazio sem-lista" role="status">
      <svg viewBox="0 0 24 24" width="40" height="40" fill="currentColor" aria-hidden="true">
        <path d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z" />
      </svg>
      <h2>{titulo}</h2>
      <p>{texto}</p>
      {(tipo === 'canais' || tipo === 'eventos') && (
        <button type="button" className="sem-lista-acao" onClick={() => navigate('/ajustes#minhas-listas')} autoFocus>Adicionar lista</button>
      )}
      {tipo === 'filmes' && (
        <>
          <button type="button" className="sem-lista-acao" onClick={() => navigate('/ajustes#addons')} autoFocus>Configurar Addons</button>
          <button type="button" className="sem-lista-acao secundaria" onClick={() => navigate('/ajustes#minhas-listas')}>Minhas listas</button>
        </>
      )}
      <button type="button" className="sem-lista-acao secundaria" onClick={() => navigate('/ajustes')}>Endereços do Ovion</button>
    </div>
  );
}

/**
 * Cartão deitado (16:9) das fileiras do Início na TV e no computador: a imagem
 * do filme ou da série com o nome por cima, como nos grandes serviços.
 *
 * Computador: com o mouse parado em cima, abre a prévia (PreviaCartao.tsx), um
 * painel maior com os botões, a classificação, a duração e os gêneros.
 * TV: com o foco do controle o cartão cresce, os seguintes abrem espaço (CSS) e
 * embaixo aparece um painel com o nome, a linha do tipo e os gêneros.
 * Enquanto a imagem não chega, o cartão é um bloco cinza pulsando (esqueleto).
 *
 * A imagem larga vem pronta nos títulos famosos (TMDB). Nos outros, a ficha
 * só é procurada quando o cartão chega perto da tela; até lá, vai a capa.
 */
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useCapaDe } from '../hooks/useCapaDe';
import { ehTv } from '../plataforma/tv';
import { abrirPrevia, classeIdade, fecharPrevia } from './previaEstado';
import { useFichaDe } from '../hooks/useFichaDe';
import { tmdbNoTamanho } from '../services/tmdbService';
import type { ItemDestaque } from '../services/vodService';
import { ImagemLazy } from './ImagemLazy';
import './Esqueleto.css';
import './CartaoDeitado.css';

const semAno = (t: string) => t.replace(/\s*\(\d{4}\)\s*$/, '');

const TIPO: Record<string, string> = { f: 'Filme', s: 'Série', a: 'Anime', d: 'Dorama' };
/** Espera do mouse parado antes de abrir a prévia (passar por cima não abre). */
const ESPERA_PREVIA = 420;

/** O painel da TV: tipo, classificação, duração ou temporadas, ano e gêneros. */
function InfoTv({ item, rotulo }: { item: ItemDestaque; rotulo?: string }) {
  // `rotulo` só vem aqui no Continuar assistindo (o episódio e quanto falta).
  const ficha = useFichaDe(item);
  const serie = item.tipo !== 'f';
  const partes = [TIPO[item.tipo] ?? 'Título'];
  if (serie && ficha?.temporadas) partes.push(`${ficha.temporadas} temporada${ficha.temporadas > 1 ? 's' : ''}`);
  else if (!serie && ficha?.duracao) partes.push(ficha.duracao >= 60 ? `${Math.floor(ficha.duracao / 60)}h ${ficha.duracao % 60}min` : `${ficha.duracao}min`);
  if (ficha?.ano || item.ano) partes.push(ficha?.ano || item.ano);
  return (
    <>
      <small className="cartao-deitado-meta">
        {ficha?.classificacao && <b className={`cartao-deitado-idade ${classeIdade(ficha.classificacao)}`}>{ficha.classificacao.toUpperCase() === 'LIVRE' ? 'L' : ficha.classificacao}</b>}
        {rotulo || partes.join(' · ')}
      </small>
      {!!ficha?.generos?.length && <span className="cartao-deitado-generos">{ficha.generos.slice(0, 3).map((g) => <i key={g}>{g}</i>)}</span>}
    </>
  );
}

export function CartaoDeitado({ item, fundo, rotulo, progresso, aoAbrir, aoAssistir, aoPassar, aoRemover, semFicha }: {
  item: ItemDestaque;
  /** Não procura a ficha no TMDB (novelinhas: não estão lá). */
  semFicha?: boolean;
  /** A imagem larga, quando já se sabe (títulos famosos do TMDB). */
  fundo?: string | null;
  /** A linha embaixo do nome (tipo e ano, ou o episódio e quanto falta). */
  rotulo?: string;
  /** 0 a 1: a barrinha do Continuar assistindo. */
  progresso?: number;
  aoAbrir: () => void;
  /** O play da prévia (sem ele, o play abre a ficha). */
  aoAssistir?: () => void;
  aoPassar?: () => void;
  aoRemover?: () => void;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  const tv = ehTv();
  // Na TV o cartão só existe quando já está perto da tela (FileiraTv.tsx).
  const [perto, setPerto] = useState(tv);
  useEffect(() => {
    if (fundo || perto || semFicha) return;
    const el = raiz.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setPerto(true); return; }
    const obs = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setPerto(true); }, { rootMargin: '300px 600px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [fundo, perto, semFicha]);

  const ficha = useFichaDe(!fundo && perto && !semFicha ? item : null);
  const capa = useCapaDe(item);
  const larga = fundo || ficha?.fundo || null;
  const nome = semAno(item.titulo);
  const [focado, setFocado] = useState(false);
  // Na TV o nome aparece na hora, sem esperar a imagem (nem redesenhar o cartão quando ela chega).
  const [carregou, setCarregou] = useState(tv);
  const aoCarregar = tv ? undefined : () => setCarregou(true);

  // Prévia no computador: o mouse parado um instante em cima abre o painel.
  const espera = useRef(0);
  const dados = useRef({ item, larga, capa, rotulo, progresso, aoAbrir, aoAssistir });
  useEffect(() => { dados.current = { item, larga, capa, rotulo, progresso, aoAbrir, aoAssistir }; });
  useEffect(() => {
    const el = raiz.current;
    return () => { window.clearTimeout(espera.current); if (el) fecharPrevia(el); };
  }, []);
  const entrar = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== 'mouse') return;
    aoPassar?.();
    if (tv || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    window.clearTimeout(espera.current);
    espera.current = window.setTimeout(() => {
      const el = raiz.current;
      if (!el?.matches(':hover')) return;
      const d = dados.current;
      abrirPrevia({ ...d, capa: d.capa ?? null, rotulo: d.progresso != null ? d.rotulo : undefined, el });
    }, ESPERA_PREVIA);
  };

  return (
    <div className="cartao-deitado" ref={raiz}>
      <button
        type="button"
        className="cartao-deitado-abrir"
        onClick={() => { fecharPrevia(); aoAbrir(); }}
        onFocus={() => { setFocado(true); aoPassar?.(); }}
        onBlur={() => setFocado(false)}
        onPointerEnter={entrar}
        onPointerLeave={() => window.clearTimeout(espera.current)}
        aria-label={nome}
      >
        <span className={`cartao-deitado-img${carregou ? ' carregou' : ''}`}>
          {larga ? (
            <ImagemLazy key={larga} src={tmdbNoTamanho(larga, tv ? 'w300' : 'w780')} alt="" referrerPolicy="no-referrer" onLoad={aoCarregar} />
          ) : capa ? (
            <ImagemLazy key={capa} className="so-capa" src={capa} alt="" referrerPolicy="no-referrer" onLoad={aoCarregar} />
          ) : null}
          {progresso != null && <i className="cartao-deitado-prog"><b style={{ width: `${Math.round(Math.min(1, progresso) * 100)}%` }} /></i>}
          <em className="cartao-deitado-nome">{nome}</em>
        </span>
        <span className="cartao-deitado-info">
          <strong>{nome}</strong>
          {tv && focado && !semFicha ? <InfoTv item={item} rotulo={progresso != null ? rotulo : undefined} /> : rotulo && <small>{rotulo}</small>}
        </span>
      </button>
      {aoRemover && (
        <button type="button" className="cartao-deitado-remover" title="Remover de Continuar assistindo"
          aria-label={`Remover ${nome} de Continuar assistindo`} data-focusable="false" tabIndex={-1}
          onClick={(e) => { e.stopPropagation(); aoRemover(); }}>×</button>
      )}
    </div>
  );
}

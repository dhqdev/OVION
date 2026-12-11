/**
 * Cartão deitado (16:9) das fileiras do Início na TV e no computador: a imagem
 * do filme ou da série com o nome por cima, como nos grandes serviços.
 *
 * Com o foco do controle (TV) ou o mouse parado em cima (computador), o cartão
 * cresce e mostra embaixo o nome, o tipo, o ano ou, no Continuar assistindo, o
 * episódio e quanto falta. Na TV os cartões seguintes abrem espaço (CSS).
 *
 * A imagem larga vem pronta nos títulos famosos (TMDB). Nos outros, a ficha
 * só é procurada quando o cartão chega perto da tela; até lá, vai a capa.
 */
import { useEffect, useRef, useState } from 'react';
import { useCapaDe } from '../hooks/useCapaDe';
import { useFichaDe } from '../hooks/useFichaDe';
import { tmdbNoTamanho } from '../services/tmdbService';
import type { ItemDestaque } from '../services/vodService';
import { ImagemLazy } from './ImagemLazy';
import './CartaoDeitado.css';

const semAno = (t: string) => t.replace(/\s*\(\d{4}\)\s*$/, '');

export function CartaoDeitado({ item, fundo, rotulo, progresso, aoAbrir, aoPassar, aoRemover, semFicha }: {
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
  aoPassar?: () => void;
  aoRemover?: () => void;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  const [perto, setPerto] = useState(false);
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

  return (
    <div className="cartao-deitado" ref={raiz}>
      <button
        type="button"
        className="cartao-deitado-abrir"
        onClick={aoAbrir}
        onFocus={aoPassar}
        onPointerEnter={aoPassar ? (e) => { if (e.pointerType === 'mouse') aoPassar(); } : undefined}
        title={nome}
      >
        <span className="cartao-deitado-img">
          {larga ? (
            <ImagemLazy key={larga} src={tmdbNoTamanho(larga, 'w780')} alt="" referrerPolicy="no-referrer" />
          ) : capa ? (
            <ImagemLazy key={capa} className="so-capa" src={capa} alt="" referrerPolicy="no-referrer" />
          ) : null}
          {progresso != null && <i className="cartao-deitado-prog"><b style={{ width: `${Math.round(Math.min(1, progresso) * 100)}%` }} /></i>}
          <em className="cartao-deitado-nome">{nome}</em>
        </span>
        <span className="cartao-deitado-info">
          <strong>{nome}</strong>
          {rotulo && <small>{rotulo}</small>}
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

/**
 * Filme pausado na TV: o banner do título aparece por trás dos controles, escurecido.
 * Uma imagem parada e uma camada de sombra, sem desfoque nem animação: a TV antiga não
 * redesenha nada enquanto está pausado. O banner vem da ficha do TMDB (já guardada em
 * memória quando a ficha do título foi aberta).
 */
import { useEffect, useState } from 'react';
import { ficha, tmdbNoTamanho } from '../services/tmdbService';

const TV_ANTIGA = typeof document !== 'undefined' && document.documentElement.classList.contains('legado');

export function PausaTv({ tmdbId, serie }: { tmdbId?: number; serie: boolean }) {
  const [fundo, setFundo] = useState<{ de: number; url: string } | null>(null);
  useEffect(() => {
    if (!tmdbId) return;
    let vivo = true;
    void ficha(tmdbId, serie)
      .then((f) => { if (vivo && f?.fundo) setFundo({ de: tmdbId, url: tmdbNoTamanho(f.fundo, TV_ANTIGA ? 'w780' : 'w1280') }); })
      .catch(() => { /* sem banner: fica só o filme parado */ });
    return () => { vivo = false; };
  }, [tmdbId, serie]);
  if (!fundo || fundo.de !== tmdbId) return null;
  return (
    <div className="pausa-tv" aria-hidden="true">
      <img className="pausa-tv-banner" src={fundo.url} alt="" referrerPolicy="no-referrer" />
      <div className="pausa-tv-sombra" />
    </div>
  );
}

/**
 * A barra de busca de todas as abas. Ela não busca no lugar: ao tocar, cresce
 * (efeito de expandir) e vira o campo da tela de Busca, que procura em tudo
 * (filmes, séries, animes, doramas, canais e pessoas).
 *
 * `topo`: compacta, na barra do topo do notebook e do tablet, no lugar da lupa.
 * `tela`: larga, no alto das abas do celular.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { trocarTela } from '../plataforma/transicaoTela';
import './BuscaUniversal.css';

const ESPERA_EXPANDIR = 190;

export function BuscaUniversal({ variante = 'tela', texto = 'Buscar filmes, séries, canais…' }: {
  variante?: 'topo' | 'tela'; texto?: string;
}) {
  const navigate = useNavigate();
  const [expandindo, setExpandindo] = useState(false);
  const espera = useRef<number | null>(null);

  useEffect(() => () => { if (espera.current) window.clearTimeout(espera.current); }, []);

  const abrir = () => {
    if (expandindo) return;
    setExpandindo(true);
    espera.current = window.setTimeout(() => {
      trocarTela(() => navigate('/busca'), 0);
    }, ESPERA_EXPANDIR);
  };

  // No notebook, "/" abre a busca de qualquer aba (fora de campos de texto).
  useEffect(() => {
    if (variante !== 'topo') return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName))) return;
      e.preventDefault();
      abrir();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  });

  return (
    <div className={`busca-universal-lugar bu-${variante}`}>
      <button
        type="button"
        className={`busca-universal bu-${variante}${expandindo ? ' expandindo' : ''}`}
        onClick={(e) => { (e.currentTarget as HTMLElement).blur(); abrir(); }}
        aria-label="Buscar filmes, séries, animes, doramas e canais"
        title={variante === 'topo' ? 'Buscar (atalho: /)' : undefined}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
        </svg>
        <span className="busca-universal-texto">{texto}</span>
        {variante === 'topo' && <kbd aria-hidden="true">/</kbd>}
      </button>
    </div>
  );
}

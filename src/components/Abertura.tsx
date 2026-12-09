/**
 * A abertura animada do Ovion: o anel se desenha, o play entra com mola e o
 * nome aparece letra por letra. Clique ou tecla pula. Na TV não roda (aparelho
 * fraco e Chromium antigo).
 */
import { ehTv } from '../plataforma/tv';
import { useEffect, useState } from 'react';
import './Abertura.css';

const DURACAO_MS = 1900;
const SAIDA_MS = 300;

export function Abertura() {
  const [saindo, setSaindo] = useState(false);
  const [fim, setFim] = useState(() => ehTv());

  useEffect(() => {
    if (fim) return;
    const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let encerrado = false;
    const encerrar = () => {
      if (encerrado) return;
      encerrado = true;
      setSaindo(true);
      window.setTimeout(() => setFim(true), SAIDA_MS);
    };
    const t = window.setTimeout(encerrar, reduzir ? 500 : DURACAO_MS);
    window.addEventListener('keydown', encerrar);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', encerrar);
    };
  }, [fim]);

  if (fim) return null;
  return (
    <div className={`abertura ${saindo ? 'saindo' : ''}`} onClick={() => setSaindo(true)}
      onTransitionEnd={() => saindo && setFim(true)} role="presentation">
      <div className="abertura-ovion" aria-label="Ovion">
        <svg className="abertura-marca" viewBox="0 0 100 100" aria-hidden="true">
          <defs>
            <linearGradient id="ab-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#4fe3d0" />
              <stop offset="1" stopColor="#8b5cf6" />
            </linearGradient>
            <filter id="ab-brilho" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" /></filter>
          </defs>
          <circle className="abertura-halo" cx="50" cy="50" r="38" fill="none" stroke="url(#ab-grad)" strokeWidth="11" filter="url(#ab-brilho)" />
          <circle className="abertura-anel" cx="50" cy="50" r="38" fill="none" stroke="url(#ab-grad)" strokeWidth="11"
            strokeLinecap="round" pathLength={100} transform="rotate(-90 50 50)" />
          <path className="abertura-play" d="M43 35.5 L66 50 L43 64.5 Z" fill="url(#ab-grad)" stroke="url(#ab-grad)"
            strokeWidth="4" strokeLinejoin="round" />
        </svg>
        <div className="abertura-nome">
          {'OVION'.split('').map((l, i) => <span key={i} style={{ animationDelay: `${0.75 + i * 0.08}s` }}>{l}</span>)}
        </div>
      </div>
    </div>
  );
}

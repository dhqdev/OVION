/**
 * A abertura animada do Ovion: o anel se desenha, o play entra com mola e o
 * nome aparece letra por letra. Clique ou tecla pula. Na TV não roda (aparelho
 * fraco e Chromium antigo).
 */
import { ehTv } from '../plataforma/tv';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './Abertura.css';

const DURACAO_MS = 1900;
const SAIDA_MS = 300;
/** Comprimento do anel (2πr, r = 38). */
const ANEL = 239;

export function Abertura() {
  const [saindo, setSaindo] = useState(false);
  const [fim, setFim] = useState(() => ehTv());
  const marca = useRef<SVGSVGElement>(null);
  // O relógio do SVG começa quando ele entra na página: zera para a animação sair inteira.
  useEffect(() => { try { marca.current?.setCurrentTime(0); } catch { /* sem SMIL */ } }, []);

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
  // Direto no <body>: dentro da tela, um pai com transform/filtro prendia o "fixed" à altura da página
  // e a logo ficava no meio dela (só aparecia rolando).
  return createPortal(
    <div className={`abertura ${saindo ? 'saindo' : ''}`} onClick={() => setSaindo(true)}
      onTransitionEnd={() => saindo && setFim(true)} role="presentation">
      <div className="abertura-ovion" aria-label="Ovion">
        {/* Animação do próprio SVG (SMIL), não CSS: o Safari do iPhone só redesenhava a de CSS ao rolar a página. */}
        <svg ref={marca} className="abertura-marca" viewBox="0 0 100 100" aria-hidden="true">
          <defs>
            <linearGradient id="ab-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#4fe3d0" />
              <stop offset="1" stopColor="#8b5cf6" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="38" fill="none" stroke="url(#ab-grad)" strokeWidth="18" opacity="0">
            <animate attributeName="opacity" values="0;0.32;0.14" keyTimes="0;0.4;1" begin="0.6s" dur="1.2s" fill="freeze" />
          </circle>
          <circle cx="50" cy="50" r="38" fill="none" stroke="url(#ab-grad)" strokeWidth="11"
            strokeLinecap="round" strokeDasharray={ANEL} strokeDashoffset={ANEL} transform="rotate(-90 50 50)">
            <animate attributeName="stroke-dashoffset" from={ANEL} to="0" begin="0.1s" dur="0.8s" fill="freeze"
              calcMode="spline" keyTimes="0;1" keySplines="0.65 0 0.35 1" />
          </circle>
          <g transform="translate(54 50)">
            <g opacity="0">
              <animate attributeName="opacity" from="0" to="1" begin="0.55s" dur="0.25s" fill="freeze" />
              <animateTransform attributeName="transform" type="scale" values="0.3;1.12;1" keyTimes="0;0.7;1"
                begin="0.55s" dur="0.6s" fill="freeze" />
              <path d="M-11 -14.5 L12 0 L-11 14.5 Z" fill="url(#ab-grad)" stroke="url(#ab-grad)" strokeWidth="4" strokeLinejoin="round" />
            </g>
          </g>
        </svg>
        <div className="abertura-nome">
          {'OVION'.split('').map((l, i) => <span key={i} style={{ animationDelay: `${0.75 + i * 0.08}s` }}>{l}</span>)}
        </div>
      </div>
    </div>,
    document.body,
  );
}

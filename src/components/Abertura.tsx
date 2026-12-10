/**
 * A abertura animada do Ovion: o anel se desenha, o ponto dá uma volta em
 * órbita e pousa na abertura, o play entra com mola e o nome aparece letra por
 * letra, saindo do desfoque. Clique ou tecla pula. Na TV não roda (aparelho
 * fraco e Chromium antigo).
 */
import { ehTv } from '../plataforma/tv';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ORBITA } from '../ovion/orbita';
import './Abertura.css';

const DURACAO_MS = 2100;
const SAIDA_MS = 300;
const O = ORBITA;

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
        <svg ref={marca} className="abertura-marca" viewBox="0 0 100 100" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="ab-anel" x1="10" y1="12" x2="88" y2="90" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#c4b5fd" />
              <stop offset="0.45" stopColor="#a78bfa" />
              <stop offset="1" stopColor="#6d28d9" />
            </linearGradient>
            <linearGradient id="ab-claro" x1="40" y1="30" x2="70" y2="68" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="1" stopColor="#ddd6fe" />
            </linearGradient>
            <radialGradient id="ab-halo">
              <stop offset="0" stopColor="#8b5cf6" stopOpacity="0.55" />
              <stop offset="1" stopColor="#8b5cf6" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* Halo que acende por trás quando a marca se fecha. */}
          <circle cx="50" cy="50" r="64" fill="url(#ab-halo)" opacity="0">
            <animate attributeName="opacity" values="0;1;0.55" keyTimes="0;0.5;1" begin="0.7s" dur="1s" fill="freeze" />
          </circle>
          {/* O anel se desenha no sentido horário, deixando a abertura do canto. */}
          <circle cx="50" cy="50" r={O.r} stroke="url(#ab-anel)" strokeWidth={O.traco} strokeLinecap="round"
            strokeDasharray={`${O.arco} ${O.volta}`} strokeDashoffset={O.arco} transform={`rotate(${O.giro} 50 50)`} opacity="0">
            <set attributeName="opacity" to="1" begin="0.08s" fill="freeze" />
            <animate attributeName="stroke-dashoffset" from={O.arco} to="0" begin="0.08s" dur="0.75s" fill="freeze"
              calcMode="spline" keyTimes="0;1" keySplines="0.65 0 0.35 1" />
          </circle>
          {/* O "íon" dá uma volta inteira em órbita e pousa na abertura, com um pulso de luz. */}
          <g>
            <animateTransform attributeName="transform" type="rotate" from="-360 50 50" to="0 50 50" begin="0.08s" dur="0.9s"
              fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.5 0 0.2 1" />
            <circle cx={O.ponto.x} cy={O.ponto.y} r={O.ponto.r} fill="none" stroke="#c4b5fd" strokeWidth="2" opacity="0">
              <animate attributeName="r" from={O.ponto.r} to={O.ponto.r * 3} begin="0.95s" dur="0.6s" fill="freeze" />
              <animate attributeName="opacity" values="0;0.9;0" keyTimes="0;0.15;1" begin="0.95s" dur="0.6s" fill="freeze" />
            </circle>
            <circle cx={O.ponto.x} cy={O.ponto.y} r={O.ponto.r} fill="#ede9fe" opacity="0">
              <animate attributeName="opacity" from="0" to="1" begin="0.08s" dur="0.2s" fill="freeze" />
              <animate attributeName="r" values={`${O.ponto.r};${O.ponto.r * 1.45};${O.ponto.r}`} keyTimes="0;0.4;1"
                begin="0.9s" dur="0.4s" fill="freeze" />
            </circle>
          </g>
          {/* O play entra girando de leve, com mola. */}
          <g transform="translate(54 50)">
            <g opacity="0">
              <animate attributeName="opacity" from="0" to="1" begin="0.6s" dur="0.2s" fill="freeze" />
              <animateTransform attributeName="transform" type="scale" values="0.2;1.14;0.96;1" keyTimes="0;0.55;0.8;1"
                begin="0.6s" dur="0.7s" fill="freeze" />
              <path d={O.play} fill="url(#ab-claro)" transform="translate(-54 -50)" />
            </g>
          </g>
        </svg>
        <div className="abertura-nome">
          {'OVION'.split('').map((l, i) => <span key={i} style={{ animationDelay: `${0.85 + i * 0.07}s` }}>{l}</span>)}
        </div>
      </div>
    </div>,
    document.body,
  );
}

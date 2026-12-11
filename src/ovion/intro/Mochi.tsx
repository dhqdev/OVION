/**
 * O Mochi, mascote do David (o mesmo do Planejai), na intro do Ovion: bolinha
 * de silicone branca e fosca que só fala pelos olhos, com mãozinhas
 * escondidas atrás do corpo e um chapéu escrito OVION (o da época, quando tem).
 *
 * Cada peça é uma camada HTML própria (corpo, cada olho, cada jeito de olhar,
 * mãos, chapéu): a intro anima transform/opacity delas sem redesenhar o SVG.
 * Medidas no desenho original (caixa 0..120, centro do corpo em 60,74).
 */
import type { CSSProperties, ReactNode } from 'react';
import type { Epoca } from './epocas';

/** Centro do corpo no desenho e meia-altura do corpo (do centro ao pé). */
export const MOCHI_CX = 60;
export const MOCHI_CY = 74;
export const MOCHI_MEIA_ALTURA = 32;

const TINTA = '#121214';
const LX = 45;
const RX = 75;
const EY = 78.5;
const CORPO = 'M60 42 C88 42 102 45.5 102 64 L102 82 C102 100 88 106 60 106 C32 106 18 100 18 82 L18 64 C18 45.5 32 42 60 42 Z';

function Camada({ p, className, children, estilo }: { p?: string; className?: string; children: ReactNode; estilo?: CSSProperties }) {
  return (
    <div className={`mochi-camada ${className ?? ''}`} data-p={p} style={estilo}>
      <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">{children}</svg>
    </div>
  );
}

const traco = { stroke: TINTA, strokeWidth: 2.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };

function OlhoPonto({ x }: { x: number }) {
  return (
    <>
      <ellipse cx={x} cy={EY} rx={4.4} ry={5.1} fill={TINTA} />
      <ellipse cx={x + 1.5} cy={EY - 2.1} rx={1.25} ry={1.05} fill="#fff" opacity={0.92} />
    </>
  );
}

/** Olho com pálpebra cortando por cima (bravo/decidido: corta mais no lado de dentro). */
function OlhoBravo({ x, lado }: { x: number; lado: 'e' | 'd' }) {
  const fora = EY - 4.5, dentro = EY + 0.4;
  const yl = lado === 'e' ? fora : dentro, yr = lado === 'e' ? dentro : fora;
  return (
    <>
      <clipPath id={`mochi-palp-${lado}`}><path d={`M${x - 9} ${yl} L${x + 9} ${yr} L${x + 9} ${EY + 12} L${x - 9} ${EY + 12} Z`} /></clipPath>
      <g clipPath={`url(#mochi-palp-${lado})`}><OlhoPonto x={x} /></g>
    </>
  );
}

function Defs() {
  const lin = (id: string, a: string, b: string, x2 = '0.3') => (
    <linearGradient id={`mochi-${id}`} x1="0" y1="0" x2={x2} y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
  );
  return (
    <defs>
      <radialGradient id="mochi-corpo" cx="0.6" cy="0.2" r="0.95" fx="0.62" fy="0.18">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="0.35" stopColor="#f4f3f7" />
        <stop offset="0.7" stopColor="#dedce6" />
        <stop offset="1" stopColor="#bcb8c9" />
      </radialGradient>
      <linearGradient id="mochi-sombra" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0.5" stopColor="#1e1238" stopOpacity="0" />
        <stop offset="1" stopColor="#1e1238" stopOpacity="0.14" />
      </linearGradient>
      <linearGradient id="mochi-lado" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#1e1238" stopOpacity="0.09" />
        <stop offset="0.25" stopColor="#1e1238" stopOpacity="0" />
      </linearGradient>
      <clipPath id="mochi-recorte"><path d={CORPO} /></clipPath>
      <filter id="mochi-suave" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="4" /></filter>
      {/* Textura de silicone: um grão fininho por cima do corpo. */}
      <filter id="mochi-grao" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="1.9" numOctaves="2" seed="7" />
        <feColorMatrix type="matrix" values="0 0 0 0.9 0.05  0 0 0 0.9 0.05  0 0 0 0.9 0.05  0 0 0 0 1" />
      </filter>
      {lin('branco', '#ffffff', '#d9d8e0', '0.6')}
      {lin('vermelho', '#ff5560', '#b3142a')}
      {lin('violeta', '#c4b5fd', '#6d28d9', '0.5')}
      {lin('rosa', '#f9a8d4', '#db2777', '0.5')}
      {lin('pastel', '#e9d5ff', '#a78bfa', '0.5')}
      {lin('marinho', '#60a5fa', '#1e3a8a', '0.5')}
      {lin('dourado', '#fff0a8', '#d99a14', '0.5')}
      {lin('roxo', '#a87cf6', '#4e239a', '0.4')}
      {lin('aba', '#6a39bd', '#3c1a7c', '0')}
      {lin('palha', '#f6d58a', '#c98a3a', '0.4')}
      {lin('gravata', '#ff5565', '#c01a32')}
      <pattern id="mochi-listras" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
        <rect width="8" height="8" fill="#a78bfa" /><rect width="3.2" height="8" fill="#ffe36b" />
      </pattern>
    </defs>
  );
}

/** Texto OVION no chapéu. */
function Nome({ x = 60, y, tam = 8.6, cor = '#fff', giro = 0 }: { x?: number; y: number; tam?: number; cor?: string; giro?: number }) {
  return (
    <text x={x} y={y} textAnchor="middle" fontSize={tam} fontWeight={900} letterSpacing={tam * 0.08} fill={cor}
      fontFamily="Inter, system-ui, -apple-system, sans-serif" transform={giro ? `rotate(${giro} ${x} ${y})` : undefined}>OVION</text>
  );
}

/** Boné do Ovion (o do dia a dia), com a cor e um enfeite da época. */
function Bone({ cor = 'violeta', aba = '#5b21b6', botao = '#ede9fe', children }: { cor?: string; aba?: string; botao?: string; children?: ReactNode }) {
  return (
    <g>
      <path d="M27 62 C26 39 41 28 60 28 C79 28 94 39 93 62 Z" fill={`url(#mochi-${cor})`} />
      <path d="M60 28 L60 41" stroke="rgba(0,0,0,.14)" strokeWidth={1.2} />
      <path d="M40 35 C47 31 54 30 58 30" stroke="rgba(255,255,255,.45)" strokeWidth={2.4} fill="none" strokeLinecap="round" />
      <Nome y={53.5} />
      <circle cx={60} cy={28.5} r={2.8} fill={botao} />
      <path d="M72 58 C86 55 106 57 112 63 C106 67 88 66 72 64 Z" fill={aba} />
      <path d="M72 58 C86 55 106 57 112 63" stroke="rgba(255,255,255,.3)" strokeWidth={1.4} fill="none" />
      {children}
    </g>
  );
}

function Chapeu({ epoca }: { epoca: Epoca }) {
  switch (epoca) {
    case 'natal':
      return (
        <g>
          {/* A ponta cai para a direita, com o pompom pendurado do lado. */}
          <path d="M70 30 C86 30 99 40 103 56 C104 61 104 66 102 70 L96 67 C96 58 92 49 84 43 Z" fill="url(#mochi-vermelho)" />
          <path d="M70 30 C86 30 99 40 103 56 C104 61 104 66 102 70 L96 67 C96 58 92 49 84 43 Z" fill="#5a0010" opacity="0.28" />
          <path d="M26 60 C26 39 42 27 61 27 C79 27 93 38 95 60 Z" fill="url(#mochi-vermelho)" />
          <path d="M42 33 C49 29 56 28.5 62 29" stroke="rgba(255,255,255,.4)" strokeWidth={2.6} fill="none" strokeLinecap="round" />
          <circle cx={101} cy={71} r={7} fill="url(#mochi-branco)" />
          <circle cx={98.6} cy={68.6} r={2.2} fill="#fff" opacity={0.9} />
          <g fill="url(#mochi-branco)">{Array.from({ length: 11 }, (_, i) => <circle key={i} cx={26 + i * 6.8} cy={58 + Math.sin(i * 1.7) * 0.8} r={6.2} />)}</g>
          <Nome y={61.2} tam={8} cor="#b3142a" />
        </g>
      );
    case 'ano-novo':
      return (
        <g transform="rotate(10 60 56)">
          <path d="M42 58 L60 12 L78 58 Z" fill="url(#mochi-listras)" />
          <path d="M42 58 L60 12 L60 58Z" fill="#fff" opacity="0.14" />
          <path d="M40 52 Q60 58 80 52 L81 60 Q60 66 39 60 Z" fill="url(#mochi-dourado)" />
          <Nome y={60.3} tam={6.6} cor="#4c1d95" />
          {[-30, -10, 10, 30].map((a) => <line key={a} x1={60} y1={11} x2={60 + Math.sin((a * Math.PI) / 180) * 7} y2={11 - Math.cos((a * Math.PI) / 180) * 7} stroke="#ffd34d" strokeWidth={1.6} strokeLinecap="round" />)}
          <circle cx={60} cy={11} r={2.8} fill="#ffc22d" />
        </g>
      );
    case 'carnaval':
      return (
        <Bone cor="rosa" aba="#9d174d" botao="#facc15">
          {[['#facc15', -26], ['#2dd4bf', -8], ['#a855f7', 10], ['#f97316', 26]].map(([c, a]) => (
            <path key={c} d="M60 30C55 20 55 8 60 0c5 8 5 20 0 30Z" fill={c as string} transform={`rotate(${a} 60 30)`} />
          ))}
          <g fill="#fff" opacity="0.85">{[36, 46, 74, 84].map((x, i) => <circle key={x} cx={x} cy={i % 2 ? 44 : 40} r={1.3} />)}</g>
        </Bone>
      );
    case 'pascoa':
      return (
        <g>
          {[false, true].map((espelho) => (
            <g key={String(espelho)} transform={espelho ? 'translate(120 0) scale(-1 1)' : undefined}>
              <path d="M44 36 C38 22 36 6 42 2 C49 -1 54 14 53 34 Z" fill="url(#mochi-branco)" />
              <path d="M45 33 C41 22 40 11 43 7 C47 6 50 16 50 32 Z" fill="#fbcfe8" />
            </g>
          ))}
          <Bone cor="pastel" aba="#7c3aed" botao="#fbcfe8" />
        </g>
      );
    case 'maes':
      return (
        <Bone cor="rosa" aba="#9d174d">
          <g transform="translate(84 40) scale(1.3)">
            {Array.from({ length: 8 }, (_, i) => <ellipse key={i} cx={0} cy={-6} rx={3.2} ry={6} fill="#fff" stroke="#f0d6e4" strokeWidth={0.6} transform={`rotate(${i * 45})`} />)}
            <circle r={4} fill="#ffc83d" /><circle cx={-1.2} cy={-1.2} r={1.2} fill="#fff3b0" />
          </g>
        </Bone>
      );
    case 'namorados':
      return (
        <Bone cor="vermelho" aba="#9f1239" botao="#fecdd3">
          <path transform="translate(86 38) scale(0.9)" d="M0 9.5 C-14 1 -12 -10 -5 -10 C-2 -10 0 -8 0 -6 C0 -8 2 -10 5 -10 C12 -10 14 1 0 9.5 Z" fill="#ff8fab" stroke="#fff" strokeWidth={1.6} />
        </Bone>
      );
    case 'junina':
      return (
        <g transform="translate(0 4)">
          <path d="M36 56 C34 41 38 30 46 29.5 C52 29 56 33 60 33 C64 33 68 29 74 29.5 C82 30 86 41 84 56 Z" fill="url(#mochi-palha)" />
          <path d="M60 33.5 L60 45" stroke="rgba(0,0,0,.18)" strokeWidth={1.6} strokeLinecap="round" />
          <rect x={35} y={47} width={50} height={9} rx={2} fill="#c2410c" />
          <Nome y={54.4} tam={7} />
          <rect x={72} y={34} width={8} height={7} fill="#2563eb" transform="rotate(10 76 37)" />
          <path d="M10 53 C16 47 24 51 30 55 C46 61 74 61 90 55 C96 51 104 47 110 53 C106 63 86 66 60 66 C34 66 14 63 10 53 Z" fill="url(#mochi-palha)" />
          <path d="M14 55 C30 62 90 62 106 55" stroke="#a16207" strokeWidth={0.9} strokeDasharray="2 2" fill="none" />
        </g>
      );
    case 'pais':
      return <Bone cor="marinho" aba="#172554" botao="#facc15" />;
    case 'criancas':
      return (
        <Bone cor="marinho" aba="#ef4444" botao="#facc15">
          <path d="M27 62 C27 50 30 42 36 36 L44 60Z" fill="#ef4444" opacity="0.9" />
          <path d="M93 62 C93 50 90 42 84 36 L76 60Z" fill="#22c55e" opacity="0.9" />
          <rect x={58.6} y={18} width={2.8} height={10} fill="#475569" />
          <g className="mochi-helice">
            <ellipse cx={50} cy={18} rx={10} ry={2.6} fill="#facc15" />
            <ellipse cx={70} cy={18} rx={10} ry={2.6} fill="#a855f7" />
          </g>
          <circle cx={60} cy={18} r={2.4} fill="#334155" />
        </Bone>
      );
    case 'halloween':
      return (
        <g>
          <path d="M36 57 C41 42 46 30 54 20 C59 13 70 7 85 10 C77 13 69 20 67 29 C69 39 76 48 84 57 Z" fill="url(#mochi-roxo)" />
          <path d="M50 30 C53 24 57 19 62 15" stroke="rgba(255,255,255,.25)" strokeWidth={2.2} fill="none" strokeLinecap="round" />
          <path d="M38 48 C52 44 70 44 82 48 L84 56 C70 52 50 52 36 56 Z" fill="#ff8a2a" />
          <Nome y={54} tam={6.4} cor="#3b0764" />
          <ellipse cx={60} cy={58} rx={46} ry={8} fill="url(#mochi-aba)" />
          <ellipse cx={60} cy={56.6} rx={40} ry={4.8} fill="#7a46d0" />
          <path d="M86 18 l1 2.4 2.4 0.4 -1.8 1.6 0.5 2.4 -2.1 -1.3 -2.1 1.3 0.5 -2.4 -1.8 -1.6 2.4 -0.4 Z" fill="#ffe27a" />
        </g>
      );
    default:
      return <Bone />;
  }
}

/** Gravatinha do Dia dos Pais, no "pescoço" (pé do corpo). */
function Gravatinha() {
  return (
    <g transform="translate(60 99)">
      <path d="M0 0 L-11 -6 Q-13 0 -11 6 Z" fill="url(#mochi-gravata)" />
      <path d="M0 0 L11 -6 Q13 0 11 6 Z" fill="url(#mochi-gravata)" />
      <rect x={-3} y={-3.4} width={6} height={6.8} rx={2} fill="#b8172a" />
    </g>
  );
}

/** O Mochi inteiro, com a origem no centro do corpo. `escala`: unidades do palco por unidade do desenho. */
export function Mochi({ epoca, escala }: { epoca: Epoca; escala: number }) {
  const lado = 120 * escala;
  const estilo = { width: lado, height: lado, left: -MOCHI_CX * escala, top: -MOCHI_CY * escala };
  return (
    <div className="mochi">
      {/* Defs num SVG próprio (as outras camadas usam os ids). */}
      <svg className="mochi-defs" width="0" height="0" aria-hidden="true"><Defs /></svg>
      {/* Mãozinhas atrás do corpo: aparecem para acenar no fim. */}
      <Camada p="mao-e" className="mochi-mao" estilo={{ ...estilo, transformOrigin: `${22 * escala}px ${90 * escala}px` }}>
        <ellipse cx={22} cy={90} rx={8.5} ry={7} fill="url(#mochi-corpo)" stroke="#000" strokeOpacity={0.08} strokeWidth={0.8} />
      </Camada>
      <Camada p="mao-d" className="mochi-mao" estilo={{ ...estilo, transformOrigin: `${98 * escala}px ${90 * escala}px` }}>
        <ellipse cx={98} cy={90} rx={8.5} ry={7} fill="url(#mochi-corpo)" stroke="#000" strokeOpacity={0.08} strokeWidth={0.8} />
      </Camada>
      <Camada className="mochi-corpo" estilo={estilo}>
        <path d={CORPO} fill="url(#mochi-corpo)" />
        <path d={CORPO} fill="url(#mochi-sombra)" />
        <path d={CORPO} fill="url(#mochi-lado)" />
        <g clipPath="url(#mochi-recorte)">
          <rect x="0" y="40" width="120" height="70" filter="url(#mochi-grao)" opacity="0.3" style={{ mixBlendMode: 'soft-light' }} />
          <ellipse cx={70} cy={52} rx={24} ry={9} fill="#fff" opacity={0.75} filter="url(#mochi-suave)" />
          {/* Luz violeta que volta das letras na borda de baixo. */}
          <ellipse cx={58} cy={106} rx={34} ry={5} fill="#c4b5fd" opacity={0.55} filter="url(#mochi-suave)" />
        </g>
        <path d={CORPO} fill="none" stroke="#1e1238" strokeOpacity={0.1} strokeWidth={0.8} />
        {epoca === 'pais' && <Gravatinha />}
      </Camada>
      {/* Olhos: o "olhar" leva todos juntos; cada jeito de olho é uma camada que aparece e some. */}
      <div className="mochi-olhar" data-p="olhar" style={{ left: 0, top: 0 }}>
        <Camada p="olho-e" estilo={{ ...estilo, transformOrigin: `${LX * escala}px ${EY * escala}px` }}><OlhoPonto x={LX} /></Camada>
        <Camada p="olho-d" estilo={{ ...estilo, transformOrigin: `${RX * escala}px ${EY * escala}px` }}><OlhoPonto x={RX} /></Camada>
        <Camada p="olhos-felizes" className="mochi-oculto" estilo={estilo}>
          {[LX, RX].map((x) => <path key={x} d={`M${x - 5.6} ${EY + 2.2} Q${x} ${EY - 6} ${x + 5.6} ${EY + 2.2}`} {...traco} />)}
        </Camada>
        <Camada p="olhos-bravos" className="mochi-oculto" estilo={estilo}><OlhoBravo x={LX} lado="e" /><OlhoBravo x={RX} lado="d" /></Camada>
        <Camada p="olhos-rindo" className="mochi-oculto" estilo={estilo}>
          <path d={`M${LX - 4} ${EY - 4.4} L${LX + 3.8} ${EY} L${LX - 4} ${EY + 4.4}`} {...traco} />
          <path d={`M${RX + 4} ${EY - 4.4} L${RX - 3.8} ${EY} L${RX + 4} ${EY + 4.4}`} {...traco} />
        </Camada>
        <Camada p="olhos-tontos" className="mochi-oculto" estilo={estilo}>
          {[LX, RX].map((x) => (
            <g key={x} className="mochi-gira" style={{ transformOrigin: `${x}px ${EY}px` }}>
              <path d={`M${x} ${EY} m-0.4 0 a0.8 0.8 0 1 1 1.6 0 a1.9 1.9 0 1 1 -3.8 0 a3 3 0 1 1 6 0 a4.2 4.2 0 1 1 -8.4 0`} stroke={TINTA} strokeWidth={1.7} strokeLinecap="round" fill="none" />
            </g>
          ))}
        </Camada>
      </div>
      <Camada className="mochi-chapeu" estilo={{ ...estilo, top: estilo.top - 6.5 * escala }}><Chapeu epoca={epoca} /></Camada>
      {/* O "!" quando ele percebe que falta o pingo. */}
      <div className="mochi-exclama" data-p="exclama" style={{ left: 30 * escala, top: -78 * escala, fontSize: 30 * escala }}>!</div>
    </div>
  );
}

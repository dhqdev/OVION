/**
 * Marca do Ovion: o Mochi (o mascote da intro) de boné violeta escrito OVION.
 * Bolinha de silicone branca e fosca, só os olhos, aba do boné para a direita.
 * Usada no topo, na tela de entrada, no chat, no painel do admin e nos ícones
 * (os PNG saem do mesmo desenho: scripts/marca/render.cjs).
 *
 * Desenho estático e independente da intro (src/ovion/intro/Mochi.tsx), que é
 * animada em camadas; as medidas são as mesmas (caixa 0..120).
 */
import { useId } from 'react';

const TINTA = '#121214';
const CORPO = 'M60 42 C88 42 102 45.5 102 64 L102 82 C102 100 88 106 60 106 C32 106 18 100 18 82 L18 64 C18 45.5 32 42 60 42 Z';
/** Recorte quadrado em volta do Mochi + boné (a aba passa um pouco do corpo à direita). */
export const MARCA_VIEWBOX = '12 13 104 104';

/** Abaixo deste tamanho (px) o "OVION" do boné vira borrão: fica só o boné. */
const NOME_A_PARTIR_DE = 44;

export function MarcaOvion({ tamanho = 40, className, comNome }: { tamanho?: number; className?: string; comNome?: boolean }) {
  // Um id por marca: com o mesmo id, uma marca escondida (display: none) apagava o degradê das outras.
  const id = useId().replace(/:/g, '');
  const u = (n: string) => `mochi-${n}-${id}`;
  const nome = comNome ?? tamanho >= NOME_A_PARTIR_DE;
  // Em tamanho pequeno o traço do olho engrossa um pouco para não sumir.
  const olho = tamanho < 36 ? 1.15 : 1;
  return (
    <svg className={className} width={tamanho} height={tamanho} viewBox={MARCA_VIEWBOX} fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={u('corpo')} cx="0.6" cy="0.2" r="0.95" fx="0.62" fy="0.18">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.38" stopColor="#f4f3f7" />
          <stop offset="0.72" stopColor="#dedce6" />
          <stop offset="1" stopColor="#bcb8c9" />
        </radialGradient>
        <linearGradient id={u('sombra')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.5" stopColor="#1e1238" stopOpacity="0" />
          <stop offset="1" stopColor="#1e1238" stopOpacity="0.16" />
        </linearGradient>
        <linearGradient id={u('bone')} x1="0" y1="0" x2="0.5" y2="1">
          <stop offset="0" stopColor="#c4b5fd" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
        <radialGradient id={u('brilho')} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff" stopOpacity="0.85" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={u('luz')} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#c4b5fd" stopOpacity="0.6" />
          <stop offset="1" stopColor="#c4b5fd" stopOpacity="0" />
        </radialGradient>
        <clipPath id={u('recorte')}><path d={CORPO} /></clipPath>
      </defs>
      {/* Corpo */}
      <path d={CORPO} fill={`url(#${u('corpo')})`} />
      <path d={CORPO} fill={`url(#${u('sombra')})`} />
      <g clipPath={`url(#${u('recorte')})`}>
        <ellipse cx={70} cy={52} rx={24} ry={9} fill={`url(#${u('brilho')})`} />
        <ellipse cx={58} cy={106} rx={36} ry={7} fill={`url(#${u('luz')})`} />
      </g>
      <path d={CORPO} stroke="#1e1238" strokeOpacity={0.12} strokeWidth={0.8} />
      {/* Olhos */}
      {[45, 75].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy={78.5} rx={4.4 * olho} ry={5.1 * olho} fill={TINTA} />
          <ellipse cx={x + 1.5} cy={76.4} rx={1.25} ry={1.05} fill="#fff" opacity={0.92} />
        </g>
      ))}
      {/* Boné do Ovion */}
      <g transform="translate(0 -6.5)">
        <path d="M27 62 C26 39 41 28 60 28 C79 28 94 39 93 62 Z" fill={`url(#${u('bone')})`} />
        <path d="M60 28 L60 41" stroke="rgba(0,0,0,.14)" strokeWidth={1.2} />
        <path d="M40 35 C47 31 54 30 58 30" stroke="rgba(255,255,255,.45)" strokeWidth={2.4} strokeLinecap="round" />
        {nome && (
          <text x={60} y={53.5} textAnchor="middle" fontSize={8.6} fontWeight={900} letterSpacing={0.7} fill="#fff"
            fontFamily="Inter, system-ui, -apple-system, sans-serif">OVION</text>
        )}
        <circle cx={60} cy={28.5} r={2.8} fill="#ede9fe" />
        <path d="M72 58 C86 55 106 57 112 63 C106 67 88 66 72 64 Z" fill="#5b21b6" />
        <path d="M72 58 C86 55 106 57 112 63" stroke="rgba(255,255,255,.3)" strokeWidth={1.4} />
      </g>
    </svg>
  );
}

/** Marca + nome, lado a lado. */
export function LogoOvion({ tamanho = 36 }: { tamanho?: number }) {
  return (
    <span className="ovion-logo" style={{ display: 'inline-flex', alignItems: 'center', gap: tamanho * 0.3 }}>
      <MarcaOvion tamanho={tamanho} />
      <span style={{ fontWeight: 800, letterSpacing: '0.14em', fontSize: tamanho * 0.62, color: '#fff' }}>OVION</span>
    </span>
  );
}

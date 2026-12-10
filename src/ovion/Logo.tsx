/**
 * Marca do Ovion: um anel (o "O") com o play no centro, em degradê lilás → violeta (a cor do Ovion).
 * Usada na abertura, na tela de entrada e no painel do admin.
 */
import { useId } from 'react';
export function MarcaOvion({ tamanho = 40, className }: { tamanho?: number; className?: string }) {
  // Um id por marca: com o mesmo id, uma marca escondida (display: none) apagava o degradê das outras.
  const grad = `ovion-grad-${useId().replace(/:/g, '')}`;
  return (
    <svg className={className} width={tamanho} height={tamanho} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="38" fill="none" stroke={`url(#${grad})`} strokeWidth="11" />
      <path d="M43 35.5 L66 50 L43 64.5 Z" fill={`url(#${grad})`} strokeLinejoin="round" stroke={`url(#${grad})`} strokeWidth="4" />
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

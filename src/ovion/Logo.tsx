/**
 * Marca do Ovion: a "órbita". Um anel aberto no canto de cima (o "O"), um ponto
 * de luz encaixado nessa abertura (o "íon") e o play arredondado no centro.
 * Anel em degradê lilás → violeta; ponto e play claros, para ler bem no escuro.
 * Usada no topo, na abertura, na tela de entrada e no painel do admin.
 */
import { useId } from 'react';
import { ORBITA } from './orbita';


export function MarcaOvion({ tamanho = 40, className }: { tamanho?: number; className?: string }) {
  // Um id por marca: com o mesmo id, uma marca escondida (display: none) apagava o degradê das outras.
  const id = useId().replace(/:/g, '');
  const anel = `ovion-anel-${id}`;
  const claro = `ovion-claro-${id}`;
  return (
    <svg className={className} width={tamanho} height={tamanho} viewBox="0 0 100 100" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={anel} x1="10" y1="12" x2="88" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#c4b5fd" />
          <stop offset="0.45" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
        <linearGradient id={claro} x1="40" y1="30" x2="70" y2="68" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#ddd6fe" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r={ORBITA.r} stroke={`url(#${anel})`} strokeWidth={ORBITA.traco} strokeLinecap="round"
        strokeDasharray={`${ORBITA.arco} ${ORBITA.volta}`} transform={`rotate(${ORBITA.giro} 50 50)`} />
      <circle cx={ORBITA.ponto.x} cy={ORBITA.ponto.y} r={ORBITA.ponto.r} fill="#ede9fe" />
      <path d={ORBITA.play} fill={`url(#${claro})`} />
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

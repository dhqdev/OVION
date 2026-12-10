/**
 * Botão "Avaliar" da ficha: um toque abre a cápsula com três polegares
 * (Não é pra mim, Gostei, Amei). A nota é do perfil ativo e vai para a conta
 * (perfis/curtidas.ts). Tocar de novo na mesma nota tira a avaliação.
 */
import { useEffect, useRef, useState } from 'react';
import { avaliar, useAvaliacao, type Nota, type TituloAvaliavel } from '../perfis/curtidas';
import './Avaliar.css';

const POLEGAR = 'M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3m0 11V11m0 11h10.3a2 2 0 0 0 2-1.7l1.4-9A2 2 0 0 0 18.7 9H14V5a3 3 0 0 0-3-3l-4 9';

export function IconePolegar({ nota, tamanho = 24 }: { nota: Nota | null; tamanho?: number }) {
  const cheio = nota === 'gostei' || nota === 'amei';
  if (nota === 'amei') {
    return (
      <svg width={tamanho} height={tamanho} viewBox="0 0 28 24" aria-hidden="true" className="avaliar-icone">
        <g fill="currentColor" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
          <path d={POLEGAR} transform="translate(0 2) scale(0.82)" opacity="0.55" />
          <path d={POLEGAR} transform="translate(7 0) scale(0.9)" />
        </g>
      </svg>
    );
  }
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" aria-hidden="true" className="avaliar-icone"
      style={nota === 'nao' ? { transform: 'rotate(180deg)' } : undefined}>
      <path d={POLEGAR} fill={cheio || nota === 'nao' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

const OPCOES: { nota: Nota; rotulo: string }[] = [
  { nota: 'nao', rotulo: 'Não é pra mim' },
  { nota: 'gostei', rotulo: 'Gostei' },
  { nota: 'amei', rotulo: 'Amei!' },
];

const ROTULO: Record<Nota, string> = { nao: 'Não é pra mim', gostei: 'Gostei', amei: 'Amei' };

export function BotaoAvaliar({ titulo, className = '' }: { titulo: TituloAvaliavel; className?: string }) {
  const nota = useAvaliacao(titulo);
  const [aberto, setAberto] = useState(false);
  const [estouro, setEstouro] = useState(0);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setAberto(false); } };
    document.addEventListener('pointerdown', fora, true);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', fora, true);
      document.removeEventListener('keydown', esc, true);
    };
  }, [aberto]);

  const escolher = (n: Nota) => {
    const final = avaliar(titulo, n);
    if (final && final !== 'nao') setEstouro((x) => x + 1);
    try { navigator.vibrate?.(final ? 12 : 6); } catch { /* sem vibração */ }
    window.setTimeout(() => setAberto(false), 260);
  };

  return (
    <div className={`avaliar ${className}`} ref={caixa}>
      <button
        type="button"
        className={`vod-acao-icone avaliar-botao${nota ? ` com-nota nota-${nota}` : ''}${aberto ? ' aberto' : ''}`}
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        title={nota ? `Sua avaliação: ${ROTULO[nota]}` : 'Avaliar'}
        aria-label={nota ? `Sua avaliação: ${ROTULO[nota]}. Mudar` : 'Avaliar'}
      >
        <span className="vod-acao-icone-bola">
          <IconePolegar nota={nota} />
          {estouro > 0 && <span key={estouro} className="avaliar-estouro" aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}</span>}
        </span>
        <span className="vod-acao-icone-rotulo">{nota ? ROTULO[nota] : 'Avaliar'}</span>
      </button>
      {aberto && (
        <div className="avaliar-capsula" role="group" aria-label="Avaliar este título">
          {OPCOES.map((o, i) => (
            <button
              key={o.nota}
              type="button"
              className={`avaliar-opcao${nota === o.nota ? ' escolhida' : ''}`}
              style={{ '--i': i } as React.CSSProperties}
              onClick={() => escolher(o.nota)}
              aria-pressed={nota === o.nota}
              title={o.rotulo}
              autoFocus={i === 1}
            >
              <IconePolegar nota={o.nota} tamanho={26} />
              <small>{o.rotulo}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

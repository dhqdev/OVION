/**
 * Efeitos visuais da apresentação, adaptados (sem copiar) de ideias do React Bits
 * (Aurora, ShinyText, SpotlightCard, CountUp, StarBorder, LogoLoop, BlurText) e
 * do Uiverse (borda giratória, interruptor). Tudo feito à mão em React + CSS,
 * sem bibliotecas de animação, para o site continuar leve. Quem pede menos
 * movimento (prefers-reduced-motion) recebe tudo parado.
 */
import { useEffect, useRef, useState, type CSSProperties, type ElementType, type ReactNode } from 'react';
import './efeitos.css';

function semMovimento(): boolean {
  try { return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** Avisa uma vez quando o elemento entra na tela. */
function useEntrouNaTela<T extends Element>(margem = '0px 0px -12% 0px') {
  const ref = useRef<T>(null);
  const [entrou, setEntrou] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (!el || entrou) return;
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) { setEntrou(true); io.disconnect(); }
    }, { rootMargin: margem });
    io.observe(el);
    return () => io.disconnect();
  }, [entrou, margem]);
  return [ref, entrou] as const;
}

/** Fundo de aurora: manchas de cor que se movem devagar (inspirado no Aurora do React Bits). */
export function Aurora() {
  return (
    <div className="fx-aurora" aria-hidden="true">
      <i /><i /><i />
      <div className="fx-grade" />
    </div>
  );
}

/** Texto com um brilho que passa por cima (ShinyText). */
export function TextoBrilhante({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`fx-brilho ${className}`}>{children}</span>;
}

/** Revela o conteúdo com desfoque ao entrar na tela (BlurText / AnimatedContent). */
export function Revelar({ children, atraso = 0, como: Tag = 'div', className = '' }: {
  children: ReactNode; atraso?: number; como?: ElementType; className?: string;
}) {
  const [ref, entrou] = useEntrouNaTela<HTMLElement>();
  return (
    <Tag ref={ref} className={`fx-revelar ${entrou ? 'in' : ''} ${className}`} style={{ transitionDelay: `${atraso}ms` } as CSSProperties}>
      {children}
    </Tag>
  );
}

/** Título que aparece palavra por palavra, cada uma saindo do desfoque (BlurText). */
export function TituloPalavras({ texto, className = '', como: Tag = 'h2' }: { texto: string; className?: string; como?: ElementType }) {
  const [ref, entrou] = useEntrouNaTela<HTMLElement>();
  return (
    <Tag ref={ref} className={`fx-palavras ${entrou ? 'in' : ''} ${className}`} aria-label={texto}>
      {texto.split(' ').map((p, i) => (
        <span key={i} aria-hidden="true" style={{ transitionDelay: `${i * 70}ms` }}>{p}&nbsp;</span>
      ))}
    </Tag>
  );
}

/** Cartão com um holofote que segue o ponteiro (SpotlightCard). */
export function CartaoHolofote({ children, className = '', cor = 'rgba(79, 227, 208, 0.16)', como: Tag = 'article' }: {
  children: ReactNode; className?: string; cor?: string; como?: ElementType;
}) {
  const ref = useRef<HTMLElement>(null);
  const mover = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || e.pointerType === 'touch') return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--hx', `${e.clientX - r.left}px`);
    el.style.setProperty('--hy', `${e.clientY - r.top}px`);
  };
  return (
    <Tag ref={ref} className={`fx-holofote ${className}`} onPointerMove={mover} style={{ '--hcor': cor } as CSSProperties}>
      {children}
    </Tag>
  );
}

/** Número que conta até o valor quando aparece (CountUp). */
export function Contador({ ate, casas = 0, prefixo = '', sufixo = '', duracao = 1400 }: {
  ate: number; casas?: number; prefixo?: string; sufixo?: string; duracao?: number;
}) {
  const [ref, entrou] = useEntrouNaTela<HTMLSpanElement>();
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!entrou || semMovimento()) return;
    let quadro = 0;
    const t0 = performance.now();
    const passo = (t: number) => {
      const p = Math.min(1, (t - t0) / duracao);
      setV(ate * (1 - Math.pow(1 - p, 3)));
      if (p < 1) quadro = requestAnimationFrame(passo);
    };
    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [entrou, ate, duracao]);
  const mostrar = entrou && semMovimento() ? ate : v;
  const texto = mostrar.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  return <span ref={ref} className="fx-contador">{prefixo}{texto}{sufixo}</span>;
}

/** Faixa que corre sem parar, pausando sob o ponteiro (LogoLoop). */
export function Esteira({ itens, reverso = false }: { itens: ReactNode[]; reverso?: boolean }) {
  return (
    <div className={`fx-esteira ${reverso ? 'reverso' : ''}`}>
      <div className="fx-esteira-trilho">
        {[0, 1].map((copia) => (
          <ul key={copia} aria-hidden={copia === 1 || undefined}>
            {itens.map((it, i) => <li key={i}>{it}</li>)}
          </ul>
        ))}
      </div>
    </div>
  );
}

/** Botão com uma estrela correndo pela borda (StarBorder). */
export function BotaoEstrela({ children, onClick, className = '' }: { children: ReactNode; onClick?: () => void; className?: string }) {
  return (
    <button type="button" className={`fx-estrela ${className}`} onClick={onClick}>
      <span className="fx-estrela-a" aria-hidden="true" />
      <span className="fx-estrela-b" aria-hidden="true" />
      <span className="fx-estrela-miolo">{children}</span>
    </button>
  );
}

/** Inclina o conteúdo seguindo o ponteiro (TiltedCard). */
export function Inclinar({ children, className = '', forca = 8 }: { children: ReactNode; className?: string; forca?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const mover = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || e.pointerType === 'touch' || semMovimento()) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--rx', `${(-y * forca).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(x * forca).toFixed(2)}deg`);
  };
  const sair = () => {
    ref.current?.style.setProperty('--rx', '0deg');
    ref.current?.style.setProperty('--ry', '0deg');
  };
  return (
    <div ref={ref} className={`fx-inclinar ${className}`} onPointerMove={mover} onPointerLeave={sair}>
      <div className="fx-inclinar-miolo">{children}</div>
    </div>
  );
}

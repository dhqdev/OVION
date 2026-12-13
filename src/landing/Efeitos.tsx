/**
 * Efeitos visuais da apresentação, adaptados (sem copiar) de ideias do React Bits
 * (Aurora, ShinyText, SpotlightCard, CountUp, StarBorder, LogoLoop, BlurText) e
 * do Uiverse (borda giratória, interruptor). Tudo feito à mão em React + CSS,
 * sem bibliotecas de animação, para o site continuar leve. Quem pede menos
 * movimento (prefers-reduced-motion) recebe tudo parado.
 */
import { useEffect, useRef, useState, type CSSProperties, type ElementType, type ReactNode } from 'react';
import './efeitos.css';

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


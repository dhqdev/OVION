/**
 * A fileira de cartões na TV: só monta o que está perto da tela.
 *
 * - Fileira longe (para cima ou para baixo): fica só o título e o espaço dela, do mesmo
 *   tamanho (a altura vem do CSS, para nada pular quando os cartões entram).
 * - Dentro da fileira: entram os primeiros cartões, e os seguintes conforme o foco anda.
 *
 * Com isso a página tem umas 60 capas de cada vez, e não 550 (plataforma/linhasTv.ts).
 */
import { Children, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { vigiarLinha } from '../plataforma/linhasTv';

/** Cartões que entram de saída: cabem uns 6 na tela, e dois esperam fora dela. */
const PRIMEIROS = 8;
/** Com o foco a menos disto do fim, entram mais. */
const FOLGA = 5;
const PASSO = 6;

export function FileiraTv({ titulo, children, aoVerTodos, rotuloVerTodos, className = '' }: {
  className?: string;
  titulo: string;
  children: ReactNode;
  aoVerTodos?: () => void;
  rotuloVerTodos: string;
}) {
  const secao = useRef<HTMLElement>(null);
  const trilho = useRef<HTMLDivElement>(null);
  const [perto, setPerto] = useState(false);
  const [quantos, setQuantos] = useState(PRIMEIROS);
  /** A altura que o trilho tinha com os cartões: é a que ele guarda quando eles saem. */
  const [altura, setAltura] = useState<number | undefined>();

  useLayoutEffect(() => {
    if (!secao.current) return undefined;
    return vigiarLinha(secao.current, (chegou) => {
      if (!chegou && trilho.current && trilho.current.firstChild) setAltura(trilho.current.offsetHeight);
      setPerto(chegou);
    });
  }, []);

  const itens = Children.toArray(children);
  const aoFocar = (e: FocusEvent<HTMLDivElement>) => {
    if (quantos >= itens.length) return;
    let cartao: Element | null = e.target as Element;
    while (cartao && cartao.parentElement !== trilho.current) cartao = cartao.parentElement;
    if (!cartao || !trilho.current) return;
    const lugar = Array.prototype.indexOf.call(trilho.current.children, cartao) as number;
    if (lugar + FOLGA >= quantos) setQuantos(Math.min(itens.length, lugar + FOLGA + PASSO));
  };

  return (
    <section className={`fileira ${className}`} ref={secao}>
      <header>
        <h2>{titulo}</h2>
        {aoVerTodos && perto && <button type="button" className="fileira-ver" onClick={aoVerTodos}>{rotuloVerTodos} ›</button>}
      </header>
      <div className="fileira-corpo">
        <div className={`fileira-trilho${perto ? '' : ' longe'}`} ref={trilho} onFocus={aoFocar} style={perto ? undefined : { height: altura }}>{perto ? itens.slice(0, quantos) : null}</div>
      </div>
    </section>
  );
}

/** Uma linha de uma grade da TV: longe da tela fica só o espaço dela (a altura vem do CSS da classe). */
export function LinhaTv({ className, children, aoChegar }: { className: string; children: ReactNode; aoChegar?: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [perto, setPerto] = useState(false);
  useLayoutEffect(() => (el.current ? vigiarLinha(el.current, setPerto) : undefined), []);
  useEffect(() => { if (perto) aoChegar?.(); }, [perto, aoChegar]);
  return <div className={className} ref={el}>{perto ? children : null}</div>;
}

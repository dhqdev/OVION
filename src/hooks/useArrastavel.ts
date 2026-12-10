import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from 'react';

/*
 * O quadradinho do filme (mini-player): fica num canto, dá para arrastar com o
 * mouse ou o dedo para qualquer ponto da tela e lembra onde foi deixado.
 * Um toque sem arrastar passa adiante (abre o filme em tela inteira); só um
 * arraste de verdade (mais de 6 px) move o quadradinho.
 */

const CHAVE = 'ovion-mini-player-posicao';
const MARGEM = 12;
/** Espaço da barra de navegação de baixo no celular (flutuante, ~62 px + folga). */
const BARRA_CELULAR = 100;

type Ponto = { x: number; y: number };

function tamanho(): { w: number; h: number } {
  const larguraTela = window.innerWidth;
  const w = larguraTela < 600 ? Math.round(larguraTela * 0.58) : Math.min(400, Math.round(larguraTela * 0.28));
  return { w: Math.max(180, w), h: Math.round(Math.max(180, w) * 9 / 16) };
}

function rodape(): number {
  return window.innerWidth <= 768 ? BARRA_CELULAR : MARGEM;
}

function limitar(p: Ponto, w: number, h: number): Ponto {
  const maxX = Math.max(MARGEM, window.innerWidth - w - MARGEM);
  const maxY = Math.max(MARGEM, window.innerHeight - h - rodape());
  return { x: Math.min(maxX, Math.max(MARGEM, p.x)), y: Math.min(maxY, Math.max(MARGEM, p.y)) };
}

function inicial(w: number, h: number): Ponto {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE) || 'null') as Ponto | null;
    if (salvo && Number.isFinite(salvo.x) && Number.isFinite(salvo.y)) return limitar(salvo, w, h);
  } catch { /* posição antiga inválida */ }
  return limitar({ x: window.innerWidth - w - MARGEM, y: window.innerHeight - h - rodape() }, w, h);
}

export function useArrastavel(ativo: boolean) {
  const [dim, setDim] = useState(tamanho);
  const [pos, setPos] = useState<Ponto>(() => inicial(dim.w, dim.h));
  const arraste = useRef<{ id: number; inicioX: number; inicioY: number; origem: Ponto; movendo: boolean } | null>(null);
  const engolirClique = useRef(false);

  // Ao reduzir de novo, volta para onde foi deixado (e cabe na tela atual).
  const [ativoAntes, setAtivoAntes] = useState(ativo);
  if (ativo !== ativoAntes) {
    setAtivoAntes(ativo);
    if (ativo) {
      const d = tamanho();
      setDim(d);
      setPos(inicial(d.w, d.h));
    }
  }

  useEffect(() => {
    if (!ativo) return;
    const aoRedimensionar = () => {
      const nd = tamanho();
      setDim(nd);
      setPos((p) => limitar(p, nd.w, nd.h));
    };
    window.addEventListener('resize', aoRedimensionar);
    return () => window.removeEventListener('resize', aoRedimensionar);
  }, [ativo]);

  const dimRef = useRef(dim);
  useEffect(() => { dimRef.current = dim; }, [dim]);

  /*
   * O movimento é ouvido na janela inteira: um arraste rápido sai do
   * quadradinho no primeiro movimento, e ouvir só nele perdia o arraste.
   */
  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('button, input, select, a')) return;
    const id = e.pointerId;
    arraste.current = { id, inicioX: e.clientX, inicioY: e.clientY, origem: pos, movendo: false };
    let ultimo = pos;
    const mover = (ev: PointerEvent) => {
      const a = arraste.current;
      if (!a || ev.pointerId !== id) return;
      const dx = ev.clientX - a.inicioX;
      const dy = ev.clientY - a.inicioY;
      if (!a.movendo) {
        if (Math.hypot(dx, dy) < 6) return;
        a.movendo = true;
      }
      ev.preventDefault();
      ultimo = limitar({ x: a.origem.x + dx, y: a.origem.y + dy }, dimRef.current.w, dimRef.current.h);
      setPos(ultimo);
    };
    const soltar = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const a = arraste.current;
      arraste.current = null;
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('pointercancel', soltar);
      if (!a?.movendo) return;
      // O clique que vem logo depois de um arraste não abre o filme.
      engolirClique.current = true;
      setTimeout(() => { engolirClique.current = false; }, 0);
      try { localStorage.setItem(CHAVE, JSON.stringify(ultimo)); } catch { /* armazenamento cheio */ }
    };
    window.addEventListener('pointermove', mover, { passive: false });
    window.addEventListener('pointerup', soltar);
    window.addEventListener('pointercancel', soltar);
  }, [pos]);

  const onClickCapture = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    if (!engolirClique.current) return;
    engolirClique.current = false;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const estilo: CSSProperties = { left: pos.x, top: pos.y, width: dim.w, height: dim.h };
  return {
    estilo,
    eventos: { onPointerDown, onClickCapture },
  };
}

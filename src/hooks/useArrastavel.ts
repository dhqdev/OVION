import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { ehCelularAgora } from '../plataforma/celular';

/*
 * O quadradinho do filme (mini-player): fica num canto, dá para arrastar com o
 * mouse ou o dedo para qualquer ponto da tela (também começando em cima dos
 * botões) e lembra onde foi deixado e o tamanho. Aumenta e diminui com dois
 * dedos (pinça) ou pela alça do canto. Um toque sem arrastar passa adiante
 * (abre o filme em tela inteira); só um arraste de verdade (mais de 6 px)
 * move o quadradinho.
 */

const CHAVE = 'ovion-mini-player-posicao';
const CHAVE_LARGURA = 'ovion-mini-player-largura';
const LARGURA_MIN = 160;
const MARGEM = 12;
/** Espaço da barra de navegação de baixo no celular (flutuante, ~62 px + folga). */
const BARRA_CELULAR = 100;

type Ponto = { x: number; y: number };

function larguraMax(): number {
  return Math.max(LARGURA_MIN, Math.min(window.innerWidth - 2 * MARGEM, Math.round(window.innerHeight * 0.8 * 16 / 9), 960));
}

function comLargura(w: number): { w: number; h: number } {
  const l = Math.round(Math.min(larguraMax(), Math.max(LARGURA_MIN, w)));
  return { w: l, h: Math.round(l * 9 / 16) };
}

function tamanho(): { w: number; h: number } {
  const salva = Number(localStorage.getItem(CHAVE_LARGURA));
  if (Number.isFinite(salva) && salva > 0) return comLargura(salva);
  const larguraTela = window.innerWidth;
  const w = larguraTela < 600 ? Math.round(larguraTela * 0.58) : Math.min(400, Math.round(larguraTela * 0.28));
  return comLargura(Math.max(180, w));
}

function rodape(): number {
  return ehCelularAgora() ? BARRA_CELULAR : MARGEM;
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

  const posRef = useRef(pos);
  useEffect(() => { posRef.current = pos; }, [pos]);
  const dedos = useRef(new Map<number, Ponto>());
  const pinca = useRef<{ dist: number; w: number; centro: Ponto } | null>(null);

  const guardar = (p: Ponto, w?: number) => {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(p));
      if (w) localStorage.setItem(CHAVE_LARGURA, String(w));
    } catch { /* armazenamento cheio */ }
  };

  /** Muda o tamanho mantendo o ponto `ancora` (da tela) no mesmo lugar relativo. */
  const redimensionar = (w: number, ancora: Ponto, rel: Ponto) => {
    const d = comLargura(w);
    const p = limitar({ x: ancora.x - rel.x * d.w, y: ancora.y - rel.y * d.h }, d.w, d.h);
    dimRef.current = d;
    posRef.current = p;
    setDim(d);
    setPos(p);
  };

  /*
   * O movimento é ouvido na janela inteira: um arraste rápido sai do
   * quadradinho no primeiro movimento, e ouvir só nele perdia o arraste.
   */
  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('input, select, a, .mini-alca')) return;
    const id = e.pointerId;
    dedos.current.set(id, { x: e.clientX, y: e.clientY });
    if (dedos.current.size === 2) {
      // Segundo dedo: vira pinça (aumentar ou diminuir).
      const [a, b] = [...dedos.current.values()];
      const centro = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      pinca.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, w: dimRef.current.w, centro };
      if (arraste.current) arraste.current.movendo = true;
      return;
    }
    if (dedos.current.size > 2) return;
    arraste.current = { id, inicioX: e.clientX, inicioY: e.clientY, origem: posRef.current, movendo: false };
    const mover = (ev: PointerEvent) => {
      if (dedos.current.has(ev.pointerId)) dedos.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const pc = pinca.current;
      if (pc && dedos.current.size >= 2) {
        ev.preventDefault();
        const [a, b] = [...dedos.current.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const p0 = posRef.current, d0 = dimRef.current;
        const rel = { x: (pc.centro.x - p0.x) / d0.w, y: (pc.centro.y - p0.y) / d0.h };
        redimensionar(pc.w * (dist / pc.dist), pc.centro, rel);
        return;
      }
      const a = arraste.current;
      if (!a || ev.pointerId !== a.id) return;
      const dx = ev.clientX - a.inicioX;
      const dy = ev.clientY - a.inicioY;
      if (!a.movendo) {
        if (Math.hypot(dx, dy) < 6) return;
        a.movendo = true;
      }
      ev.preventDefault();
      const p = limitar({ x: a.origem.x + dx, y: a.origem.y + dy }, dimRef.current.w, dimRef.current.h);
      posRef.current = p;
      setPos(p);
    };
    const soltar = (ev: PointerEvent) => {
      if (!dedos.current.has(ev.pointerId)) return;
      dedos.current.delete(ev.pointerId);
      if (dedos.current.size > 0) {
        // Tirou um dedo da pinça: o outro volta a arrastar dali.
        if (pinca.current) {
          pinca.current = null;
          const [resta] = [...dedos.current.entries()];
          arraste.current = { id: resta[0], inicioX: resta[1].x, inicioY: resta[1].y, origem: posRef.current, movendo: true };
        }
        return;
      }
      const a = arraste.current;
      const pincou = !!pinca.current;
      arraste.current = null;
      pinca.current = null;
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('pointercancel', soltar);
      if (!a?.movendo && !pincou) return;
      // O clique que vem logo depois de um arraste não abre o filme.
      engolirClique.current = true;
      setTimeout(() => { engolirClique.current = false; }, 0);
      guardar(posRef.current, dimRef.current.w);
    };
    window.addEventListener('pointermove', mover, { passive: false });
    window.addEventListener('pointerup', soltar);
    window.addEventListener('pointercancel', soltar);
  }, []);

  /** A alça do canto: arrastar aumenta ou diminui (o canto oposto fica parado). */
  const onAlca = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const p0 = posRef.current, d0 = dimRef.current;
    const fixo = { x: p0.x + d0.w, y: p0.y + d0.h };
    const mover = (ev: PointerEvent) => {
      ev.preventDefault();
      const w = Math.max(fixo.x - ev.clientX, (fixo.y - ev.clientY) * 16 / 9);
      redimensionar(w, fixo, { x: 1, y: 1 });
    };
    const soltar = () => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('pointercancel', soltar);
      engolirClique.current = true;
      setTimeout(() => { engolirClique.current = false; }, 0);
      guardar(posRef.current, dimRef.current.w);
    };
    window.addEventListener('pointermove', mover, { passive: false });
    window.addEventListener('pointerup', soltar);
    window.addEventListener('pointercancel', soltar);
  }, []);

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
    alca: { onPointerDown: onAlca },
  };
}

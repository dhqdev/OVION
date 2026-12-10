/**
 * Altura do teclado virtual (celular), em `--teclado` no <html>, enquanto a tela
 * que usa este hook estiver aberta. Barras de botão fixas embaixo usam
 * `bottom: var(--teclado)` e sobem junto com o teclado.
 */
import { useEffect, useState } from 'react';

export function useAlturaDoTeclado(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    const raiz = document.documentElement;
    if (!vv) return;
    let teclado = 0;
    let esperas: number[] = [];
    const medir = () => {
      const altura = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      // Menos de 80 px é a barra do navegador mexendo, não o teclado.
      const novo = altura > 80 ? altura : 0;
      raiz.style.setProperty('--teclado', `${novo}px`);
      raiz.classList.toggle('com-teclado', novo > 0);
      if (novo > teclado) mostrarCampoDepois();
      teclado = novo;
    };
    // O navegador só garante o campo acima do teclado; os botões presos embaixo
    // ficam por cima dele. Rola o que for preciso para o campo aparecer acima dos botões.
    // Confere de novo depois: o teclado ainda está subindo e o passo novo ainda está entrando (animação).
    const mostrarCampoDepois = () => {
      esperas.forEach((t) => window.clearTimeout(t));
      esperas = [80, 350, 700].map((ms) => window.setTimeout(() => requestAnimationFrame(mostrarCampo), ms));
    };
    const mostrarCampo = () => {
      const campo = document.activeElement;
      if (!teclado || !(campo instanceof HTMLInputElement || campo instanceof HTMLTextAreaElement)) return;
      const rodape = document.querySelector<HTMLElement>('[data-rodape-teclado]');
      const r = rodape?.getBoundingClientRect();
      const limite = r && getComputedStyle(rodape!).position === 'fixed' ? r.top : window.innerHeight - teclado;
      const c = campo.getBoundingClientRect();
      const topo = vv.offsetTop + 12;
      let delta = 0;
      if (c.bottom > limite - 12) delta = c.bottom - (limite - 12);
      else if (c.top < topo) delta = c.top - topo;
      if (Math.abs(delta) < 2) return;
      const rolavel = rolavelDe(campo);
      if (rolavel) rolavel.scrollBy({ top: delta, behavior: 'auto' });
      else window.scrollBy({ top: delta, behavior: 'auto' });
    };
    const aoFocar = () => { if (teclado) mostrarCampoDepois(); };
    medir();
    vv.addEventListener('resize', medir);
    vv.addEventListener('scroll', medir);
    document.addEventListener('focusin', aoFocar);
    return () => {
      esperas.forEach((t) => window.clearTimeout(t));
      vv.removeEventListener('resize', medir);
      vv.removeEventListener('scroll', medir);
      document.removeEventListener('focusin', aoFocar);
      raiz.style.removeProperty('--teclado');
      raiz.classList.remove('com-teclado');
    };
  }, []);
}

/** O primeiro pai com rolagem própria (ou nada, se quem rola é a página). */
function rolavelDe(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/** A tela é de celular? (segue a mudança de tamanho e de orientação) */
export function useCelular(consulta = '(max-width: 700px)'): boolean {
  const [e, setE] = useState(() => typeof window !== 'undefined' && window.matchMedia(consulta).matches);
  useEffect(() => {
    const m = window.matchMedia(consulta);
    const f = () => setE(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [consulta]);
  return e;
}

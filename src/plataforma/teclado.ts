/**
 * Altura do teclado virtual (celular), em `--teclado` no <html>, enquanto a tela
 * que usa este hook estiver aberta. Barras de botão fixas embaixo usam
 * `bottom: var(--teclado)` e sobem junto com o teclado.
 */
import { useEffect } from 'react';

export function useAlturaDoTeclado(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    const raiz = document.documentElement;
    if (!vv) return;
    const medir = () => {
      const altura = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      // Menos de 80 px é a barra do navegador mexendo, não o teclado.
      raiz.style.setProperty('--teclado', `${altura > 80 ? altura : 0}px`);
      raiz.classList.toggle('com-teclado', altura > 80);
    };
    medir();
    vv.addEventListener('resize', medir);
    vv.addEventListener('scroll', medir);
    return () => {
      vv.removeEventListener('resize', medir);
      vv.removeEventListener('scroll', medir);
      raiz.style.removeProperty('--teclado');
      raiz.classList.remove('com-teclado');
    };
  }, []);
}

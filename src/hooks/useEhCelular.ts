import { useEffect, useState } from 'react';
import { CONSULTA_CELULAR } from '../plataforma/celular';

/** Tela de celular (a mesma régua do CSS: até 768px, ou celular deitado), acompanhando a rotação e o redimensionamento. */
export function useEhCelular(): boolean {
  const [sim, setSim] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(CONSULTA_CELULAR).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(CONSULTA_CELULAR);
    if (!mq) return;
    const mudou = () => setSim(mq.matches);
    mq.addEventListener?.('change', mudou);
    return () => mq.removeEventListener?.('change', mudou);
  }, []);
  return !!sim;
}

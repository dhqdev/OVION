import { useEffect, useState } from 'react';

/** Tela de celular (a mesma régua do CSS: até 768px), acompanhando a rotação e o redimensionamento. */
export function useEhCelular(): boolean {
  const consulta = '(max-width: 768px)';
  const [sim, setSim] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(consulta).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(consulta);
    if (!mq) return;
    const mudou = () => setSim(mq.matches);
    mq.addEventListener?.('change', mudou);
    return () => mq.removeEventListener?.('change', mudou);
  }, []);
  return !!sim;
}

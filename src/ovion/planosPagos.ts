import { useEffect, useState } from 'react';
import { planosPublicos, type PlanoPublico } from '../conta/conta';

/** Os planos pagos, do mais barato ao mais caro. */
export function usePlanosPagos(): { planos: PlanoPublico[]; carregando: boolean } {
  const [planos, setPlanos] = useState<PlanoPublico[]>([]);
  const [carregando, setCarregando] = useState(true);
  useEffect(() => {
    let vivo = true;
    planosPublicos()
      .then((p) => { if (vivo) setPlanos(p.filter((x) => x.precoCentavos > 0)); })
      .catch(() => { /* sem lista: o Pix usa o plano padrão */ })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, []);
  return { planos, carregando };
}

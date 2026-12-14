/**
 * Na TV, com a conta aberta: espera o que o celular ou o tablet mandar abrir
 * ("Abrir na TV" no botão Transmitir do player) e abre aqui. Um pedido fica
 * esperando no servidor por até 25 s e volta a esperar; funciona também na TV
 * antiga, que não lê eventos em pedaços. Com o app em segundo plano, para.
 */
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { aoMudarConta, estadoConta, esperarComandos, type ComandoRecebido } from './conta';
import { registrar as registrarAndamento } from '../services/continuar';
import type { ItemDestaque } from '../services/vodService';

export function ComandosDaTv() {
  const navigate = useNavigate();
  // O laço vive o tempo todo; a troca de tela não pode reiniciá-lo (perderia o pedido em curso).
  const navegar = useRef(navigate);
  useEffect(() => { navegar.current = navigate; }, [navigate]);

  useEffect(() => {
    let vivo = true;
    let rodando = false;
    let espera = 5000;
    let tokenAtual = estadoConta().token;
    const feitos = new Set<number>();

    const executar = (c: ComandoRecebido) => {
      if (c.t !== 'abrir' || feitos.has(c.id)) return;
      feitos.add(c.id);
      if (c.tipo === 'canal') {
        navegar.current(`/tv/${encodeURIComponent(c.canal)}`);
        return;
      }
      const item = c.item as unknown as ItemDestaque;
      if (!item?.titulo) return;
      // O ponto do celular vira o "onde parou" daqui: o player começa dali (série: no mesmo episódio).
      if (c.pos && c.dur) registrarAndamento(item, c.rotulo || item.titulo, c.pos / 1000, c.dur / 1000, c.temporada, c.episodio);
      // O mesmo caminho do "Continuar assistindo": abre a ficha e já toca.
      navegar.current('/movies', { state: { abrir: item, tocar: true } });
    };

    const laco = async () => {
      if (rodando) return;
      rodando = true;
      try {
        while (vivo && estadoConta().token && document.visibilityState !== 'hidden') {
          try {
            const lista = await esperarComandos(25);
            espera = 5000;
            if (vivo) lista.forEach(executar);
          } catch {
            if (!estadoConta().token) break;
            // Sem rede ou servidor fora: tenta de novo, cada vez mais devagar.
            await new Promise((r) => setTimeout(r, espera));
            espera = Math.min(espera * 2, 60_000);
          }
        }
      } finally { rodando = false; }
    };

    const aoVoltar = () => { if (document.visibilityState !== 'hidden') void laco(); };
    document.addEventListener('visibilitychange', aoVoltar);
    const parar = aoMudarConta((c) => {
      if (c.token !== tokenAtual) { tokenAtual = c.token; void laco(); }
    });
    void laco();
    return () => { vivo = false; document.removeEventListener('visibilitychange', aoVoltar); parar(); };
  }, []);

  return null;
}

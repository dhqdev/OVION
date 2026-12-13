/**
 * TV: os dois botões que sobem no pé da tela quando a pessoa aperta para cima ou para baixo
 * com um canal em tela cheia: "Ver todos os canais" (abre o guia, com a linha vermelha do agora)
 * e "Configurações" (qualidade, áudio e legendas do player).
 *
 * Leve: dois botões lisos, sem desfoque nem sombra. Some sozinha depois de uns segundos parada.
 */
import { useEffect, useRef } from 'react';
import { useDpad } from '../contexts/dpadContexto';
import './OpcoesAoVivoTv.css';

const ESPERA = 8000;

/** Mostra os controles do player e põe o foco no de qualidade, áudio e legendas (ou no primeiro). */
function abrirAjustesDoPlayer(setFocus: (el: HTMLElement) => void) {
  document.querySelector('.video-player-container')?.dispatchEvent(new CustomEvent('dpad-enter'));
  window.setTimeout(() => {
    const botoes = Array.from(document.querySelectorAll<HTMLElement>('.video-player-container .control-btn'))
      .filter((b) => b.getClientRects().length > 0);
    const ajustes = botoes.filter((b) => b.title === 'Qualidade, áudio e legendas')[0];
    const alvo = ajustes ?? botoes[0];
    if (!alvo) return;
    setFocus(alvo);
    if (ajustes) ajustes.click();
  }, 120);
}

export function OpcoesAoVivoTv({ aoVerTodos, aoFechar }: {
  aoVerTodos: () => void;
  /** Precisa ser sempre a mesma função (useCallback): reinicia a contagem para sumir. */
  aoFechar: () => void;
}) {
  const { setFocus } = useDpad();
  const primeiro = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => { if (primeiro.current) setFocus(primeiro.current); }, 30);
    return () => window.clearTimeout(t);
  }, [setFocus]);

  // Parada uns segundos, some; qualquer tecla conta o tempo de novo.
  useEffect(() => {
    let t = window.setTimeout(aoFechar, ESPERA);
    const mexeu = () => { window.clearTimeout(t); t = window.setTimeout(aoFechar, ESPERA); };
    window.addEventListener('keydown', mexeu, true);
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', mexeu, true); };
  }, [aoFechar]);

  return (
    <div className="aovivo-opcoes" role="toolbar" aria-label="Opções do canal">
      <button type="button" ref={primeiro} className="aovivo-opcao" onClick={aoVerTodos}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
        Ver todos os canais
      </button>
      <button type="button" className="aovivo-opcao" onClick={() => { aoFechar(); abrirAjustesDoPlayer(setFocus); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" /></svg>
        Configurações
      </button>
    </div>
  );
}

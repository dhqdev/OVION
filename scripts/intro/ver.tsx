/**
 * Página de ensaio da intro (só no `npm run dev`): /scripts/intro/ver.html toca a intro;
 * ?epoca=natal (ou outra) troca a época. Com ?quadro ela fica parada e window.__ir(t)
 * leva ao tempo t: a intro e também os enfeites (todas as animações da página), para
 * gravar o vídeo quadro a quadro (video.cjs).
 */
import { createRoot } from 'react-dom/client';
import { IntroOvion } from '../../src/ovion/intro/IntroOvion';
import { EPOCAS, type Epoca } from '../../src/ovion/intro/epocas';

const busca = new URLSearchParams(location.search);
const parado = busca.has('quadro');
const pedida = busca.get('epoca') as Epoca | null;
const epoca = pedida && [...EPOCAS, 'padrao'].includes(pedida) ? pedida : undefined;
// ?limpo: sem os enfeites (para a folha de quadros, onde os rastros do Mochi se somam).
if (busca.has('limpo')) {
  const estilo = document.createElement('style');
  estilo.textContent = '.intro-ovion > .en { display: none; }';
  document.head.appendChild(estilo);
}
const w = window as unknown as { __ir?: (t: number) => void };
const quadro = parado
  ? (ir: (t: number) => void) => {
    w.__ir = (t) => {
      ir(t);
      document.getAnimations().forEach((a) => { a.pause(); a.currentTime = t * 1000; });
    };
  }
  : undefined;

createRoot(document.getElementById('raiz')!).render(
  <IntroOvion key={Date.now()} epoca={epoca} aoAcabar={() => { if (!parado) setTimeout(() => location.reload(), 800); }} quadro={quadro} />,
);

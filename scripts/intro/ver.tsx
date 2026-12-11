/**
 * Página de ensaio da intro (só no `npm run dev`): /scripts/intro/ver.html toca a intro;
 * com ?quadro ela fica parada e window.__ir(t) leva ao tempo t (usado por render.mjs).
 */
import { createRoot } from 'react-dom/client';
import { IntroOvion } from '../../src/ovion/intro/IntroOvion';

const parado = new URLSearchParams(location.search).has('quadro');
const w = window as unknown as { __ir?: (t: number) => void };
const quadro = parado ? (ir: (t: number) => void) => { w.__ir = ir; } : undefined;

createRoot(document.getElementById('raiz')!).render(
  <IntroOvion key={Date.now()} aoAcabar={() => { if (!parado) setTimeout(() => location.reload(), 800); }} quadro={quadro} />,
);

/**
 * Peças da marca (Mochi) para virar PNG: scripts/marca/render.cjs abre
 * ver.html?peca=X&l=LARG&a=ALT e tira o print. Peças:
 *  icone    quadrado com fundo (PWA, Android, TVs, desktop); &cantos=0 sem arredondar, &margem=0.2 (maskable)
 *  solto    só o Mochi, fundo transparente (favicon)
 *  banner   Mochi + OVION + subtítulo (&sub=TV), fundo escuro (Android TV, splash)
 *  og       prévia de link 1200x630
 */
import { createRoot } from 'react-dom/client';
import { MarcaOvion } from '../../src/ovion/Logo';

const q = new URLSearchParams(location.search);
const peca = q.get('peca') ?? 'icone';
const L = +(q.get('l') ?? 512);
const A = +(q.get('a') ?? L);
const fundo = 'radial-gradient(circle at 50% 38%, #3b1d7a 0%, #1a0f3d 45%, #0b0820 100%)';
const fonte = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

function Icone() {
  const cantos = q.get('cantos') === '0' ? 0 : L * 0.22;
  const margem = +(q.get('margem') ?? 0.1);
  return (
    <div style={{ width: L, height: A, borderRadius: cantos, background: fundo, display: 'grid', placeItems: 'center', overflow: 'hidden', position: 'relative' }}>
      <div style={{ position: 'absolute', width: L * 0.7, height: L * 0.16, bottom: L * 0.12, left: L * 0.15, borderRadius: '50%', background: 'rgba(124,58,237,.45)', filter: `blur(${L * 0.05}px)` }} />
      <MarcaOvion tamanho={L * (1 - margem * 2)} comNome={L >= 96} />
    </div>
  );
}

function Banner() {
  const sub = q.get('sub');
  const h = Math.min(A * 0.62, L * 0.32);
  return (
    <div style={{ width: L, height: A, background: fundo, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: h * 0.18, fontFamily: fonte, color: '#fff' }}>
      <MarcaOvion tamanho={h} comNome={h >= 60} />
      <div>
        <div style={{ fontSize: h * 0.42, fontWeight: 800, letterSpacing: '0.12em', lineHeight: 1 }}>OVION</div>
        {sub && <div style={{ fontSize: h * 0.14, fontWeight: 700, letterSpacing: '0.5em', color: '#c4b5fd', marginTop: h * 0.08 }}>{sub}</div>}
      </div>
    </div>
  );
}

function Og() {
  return (
    <div style={{ width: L, height: A, background: fundo, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 56, fontFamily: fonte, color: '#fff' }}>
      <MarcaOvion tamanho={340} />
      <div>
        <div style={{ fontSize: 112, fontWeight: 800, letterSpacing: '0.1em', lineHeight: 1 }}>OVION</div>
        <div style={{ fontSize: 34, color: '#ddd6fe', marginTop: 22, lineHeight: 1.3 }}>TV ao vivo, filmes e séries<br />no celular, na TV e no PC</div>
      </div>
    </div>
  );
}

const pecas: Record<string, () => JSX.Element> = { icone: Icone, banner: Banner, og: Og, solto: () => <MarcaOvion tamanho={L} comNome={L >= 96} /> };
const Peca = pecas[peca] ?? Icone;
createRoot(document.getElementById('raiz')!).render(<div id="peca" style={{ display: 'inline-block' }}><Peca /></div>);
(window as unknown as { __pronto: boolean }).__pronto = true;

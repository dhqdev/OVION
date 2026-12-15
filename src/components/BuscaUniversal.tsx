/**
 * A barra de busca de todas as abas: um campo de verdade, que busca no lugar.
 *
 * Ao tocar, ela cresce e ocupa a linha inteira em que está: o resto da linha
 * (logo, abas, perfil, relógio no notebook; título, perfil e atalhos no
 * celular) sai, e os resultados aparecem num painel logo abaixo. Tocar fora,
 * Esc ou o × fecham: a barra volta ao lugar e os ícones voltam junto.
 *
 * `topo`: compacta, na barra do topo do notebook e do tablet.
 * `tela`: larga, no alto das abas do celular.
 */
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './BuscaUniversal.css';

const ResultadosBusca = lazy(() => import('../telas/ResultadosBusca').then((m) => ({ default: m.ResultadosBusca })));

/** O que some quando a busca abre: a linha (ou o topo) em que a barra está. */
const CONTEINER = '.barra-topo, .inicio-topo, .tela-miolo, .tela';

/** Quem pediu menos movimento no sistema não vê o campo crescer. */
const poucoMovimento = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * Anima o campo da posição e largura de antes até as de agora (FLIP), com a curva
 * de mola das folhas do iOS. Só a largura e a posição mudam: o texto e as bordas
 * arredondadas não esticam (o scaleX antigo deformava os dois).
 */
function animarCampo(el: HTMLElement, antes: DOMRect, duracao: number): Animation | null {
  if (poucoMovimento() || typeof el.animate !== 'function') return null;
  // Abriu de novo no meio da volta: a animação nova parte de onde o campo está agora.
  el.getAnimations().forEach((a) => a.cancel());
  const agora = el.getBoundingClientRect();
  if (Math.abs(agora.width - antes.width) < 4 || agora.height === 0) return null;
  return el.animate([
    { width: `${antes.width}px`, transform: `translateX(${antes.left - agora.left}px)` },
    { width: `${agora.width}px`, transform: 'translateX(0)' },
  ], { duration: duracao, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
}

export function BuscaUniversal({ variante = 'tela', texto = 'Buscar filmes, séries, canais…' }: {
  variante?: 'topo' | 'tela'; texto?: string;
}) {
  const [aberta, setAberta] = useState(false);
  const [termo, setTermo] = useState('');
  const [topoPainel, setTopoPainel] = useState(0);
  const lugar = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const painel = useRef<HTMLDivElement>(null);

  const fechar = useCallback(() => {
    setAberta(false);
    setTermo('');
    campo.current?.blur();
  }, []);

  // Abre: esconde o resto da linha e mede onde o painel começa.
  useLayoutEffect(() => {
    if (!aberta) return;
    const el = lugar.current;
    const pai = el?.closest(CONTEINER) ?? null;
    const antes = el?.getBoundingClientRect();
    pai?.classList.remove('busca-fechando');
    pai?.classList.add('buscando');
    document.documentElement.classList.add('busca-aberta');
    // O campo cresce do lugar onde estava até ocupar a linha (como a busca do Mac e do iPhone).
    if (el && antes) animarCampo(el, antes, 520);
    // O painel começa logo abaixo do topo fixo (ou da própria barra, numa tela sem topo fixo).
    const caixa = lugar.current?.closest<HTMLElement>('.barra-topo, .inicio-topo') ?? lugar.current;
    const folga = caixa === lugar.current ? 10 : caixa?.classList.contains('barra-topo') ? 8 : 0;
    const medir = () => {
      const r = caixa?.getBoundingClientRect();
      if (r) setTopoPainel(Math.max(0, Math.round(r.bottom + folga)));
    };
    medir();
    window.addEventListener('resize', medir);
    return () => {
      const largo = el?.getBoundingClientRect();
      pai?.classList.remove('buscando');
      document.documentElement.classList.remove('busca-aberta');
      window.removeEventListener('resize', medir);
      // Ao fechar, o campo volta encolhendo para o canto e o resto da linha reaparece suave.
      // A barra não se mede com a busca aberta: se o tablet girou nesse meio tempo, mede agora,
      // mas só depois da volta (com o campo ainda largo, ela achava que não cabia e encolhia as abas).
      const volta = el && largo && pai ? animarCampo(el, largo, 380) : null;
      if (volta && pai) {
        pai.classList.add('busca-fechando');
        volta.finished.catch(() => undefined).finally(() => {
          pai.classList.remove('busca-fechando');
          window.dispatchEvent(new Event('resize'));
        });
      } else {
        window.dispatchEvent(new Event('resize'));
      }
    };
  }, [aberta]);

  // Tocar fora (nem na barra, nem num resultado) e Esc fecham.
  useEffect(() => {
    if (!aberta) return;
    const fora = (e: PointerEvent) => {
      const alvo = e.target as Node | null;
      if (!alvo || lugar.current?.contains(alvo) || painel.current?.contains(alvo)) return;
      fechar();
    };
    // No painel, um toque (não uma rolagem) no fundo vazio também fecha.
    const noFundo = (e: MouseEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && painel.current?.contains(alvo) && alvo.closest('.busca-painel, .busca-painel-miolo, .busca-miolo') === alvo) fechar();
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
    document.addEventListener('pointerdown', fora, true);
    document.addEventListener('click', noFundo, true);
    window.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('pointerdown', fora, true);
      document.removeEventListener('click', noFundo, true);
      window.removeEventListener('keydown', tecla);
    };
  }, [aberta, fechar]);

  // iPad/celular: com a busca aberta, só o painel de resultados rola. O Safari
  // ignora o overflow: hidden da página e deixava arrastar tudo para cima (a barra
  // de busca saía da tela e o layout quebrava). Arrastar fora do painel, ou no
  // painel quando ele não tem mais para onde rolar, não move a página; e se o
  // Safari rolar a página sozinho (ao abrir o teclado), ela volta para onde estava.
  useEffect(() => {
    if (!aberta) return;
    const x0 = window.scrollX;
    const y0 = window.scrollY;
    let xDedo = 0;
    let yDedo = 0;
    const aoTocar = (e: TouchEvent) => { xDedo = e.touches[0]?.clientX ?? 0; yDedo = e.touches[0]?.clientY ?? 0; };
    const aoArrastar = (e: TouchEvent) => {
      if (!e.cancelable || e.touches.length > 1) return;
      const caixa = painel.current;
      const alvo = e.target as Node | null;
      const x = e.touches[0]?.clientX ?? xDedo;
      const y = e.touches[0]?.clientY ?? yDedo;
      const deLado = Math.abs(x - xDedo) > Math.abs(y - yDedo);
      const descendo = y > yDedo; // dedo para baixo = rolar para o começo
      xDedo = x;
      yDedo = y;
      if (caixa && alvo && caixa.contains(alvo)) {
        // Arraste para o lado (fileiras de resultados) segue normal.
        if (deLado) return;
        const max = caixa.scrollHeight - caixa.clientHeight;
        if (max > 1 && !(descendo && caixa.scrollTop <= 0) && !(!descendo && caixa.scrollTop >= max - 1)) return;
      }
      e.preventDefault();
    };
    const aoRolar = () => {
      if (window.scrollY !== y0 || window.scrollX !== x0) window.scrollTo(x0, y0);
    };
    document.addEventListener('touchstart', aoTocar, { passive: true });
    document.addEventListener('touchmove', aoArrastar, { passive: false });
    window.addEventListener('scroll', aoRolar, { passive: true });
    return () => {
      document.removeEventListener('touchstart', aoTocar);
      document.removeEventListener('touchmove', aoArrastar);
      window.removeEventListener('scroll', aoRolar);
    };
  }, [aberta]);

  // Trocou de tela (escolheu um resultado, voltou): fecha.
  useEffect(() => {
    if (!aberta) return;
    const aoVoltar = () => fechar();
    window.addEventListener('popstate', aoVoltar);
    return () => window.removeEventListener('popstate', aoVoltar);
  }, [aberta, fechar]);

  // No notebook, "/" abre a busca de qualquer aba (fora de campos de texto).
  useEffect(() => {
    if (variante !== 'topo') return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName))) return;
      e.preventDefault();
      campo.current?.focus();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [variante]);

  return (
    <div ref={lugar} className={`busca-universal-lugar bu-${variante}${aberta ? ' aberta' : ''}`}>
      <label className={`busca-universal bu-${variante}${aberta ? ' aberta' : ''}`} title={variante === 'topo' && !aberta ? 'Buscar (atalho: /)' : undefined}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
        </svg>
        <input
          ref={campo}
          type="search"
          className="busca-universal-campo"
          value={termo}
          placeholder={texto}
          aria-label="Buscar filmes, séries, animes, doramas e canais"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          onFocus={() => setAberta(true)}
          onChange={(e) => { setTermo(e.target.value); if (!aberta) setAberta(true); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }}
        />
        {variante === 'topo' && !aberta && <kbd aria-hidden="true">/</kbd>}
        {aberta && (
          <button
            type="button"
            className="busca-universal-fechar"
            aria-label="Fechar a busca"
            onPointerDown={(e) => e.preventDefault()}
            // O × fica dentro do <label>: sem isto o toque nele também "tocava" no campo, que
            // ganhava o foco e abria a busca de novo no mesmo instante. Parecia que o × não fazia nada.
            onClick={(e) => { e.preventDefault(); fechar(); }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        )}
      </label>

      {aberta && createPortal(
        <div
          ref={painel}
          className={`busca-painel bp-${variante}`}
          style={{ top: topoPainel }}
          role="region"
          aria-label="Resultados da busca"
        >
          <div className="busca-painel-miolo">
            <Suspense fallback={null}>
              <ResultadosBusca termo={termo} aoTrocarTermo={setTermo} aoEscolher={fechar} />
            </Suspense>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

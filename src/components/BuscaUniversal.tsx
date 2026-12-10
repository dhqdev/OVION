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
    const pai = lugar.current?.closest(CONTEINER) ?? null;
    pai?.classList.add('buscando');
    document.documentElement.classList.add('busca-aberta');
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
      pai?.classList.remove('buscando');
      document.documentElement.classList.remove('busca-aberta');
      window.removeEventListener('resize', medir);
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
            onClick={fechar}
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

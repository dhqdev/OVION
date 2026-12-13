/**
 * A barra do topo, a mesma do app do Mac e da TV Box: o ícone, as abas
 * (as mesmas da barra de baixo do celular: Início, Ao vivo, Filmes, Favoritos, Rádios
 * e Ajustes), a barra de busca universal e o relógio. A aba aberta é uma cápsula que
 * desliza até a escolhida.
 *
 * Vinte cliques no ícone abrem o PIN do modo adulto, como no site de sempre.
 */
import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAdultMode } from '../contexts/adultoContexto';
import { assinar, atual as atualRadio, parar as pararRadio } from '../services/radioPlayer';
import './AppHeader.css';
import './BarraTopo.css';
import { abrirEscolha, assinar as assinarPerfis, ativo as perfilAtivo, versaoAtual as versaoPerfis } from '../perfis/perfis';
import { Avatar } from '../perfis/EscolhaPerfil';
import { conferirSenha } from '../perfis/parental';
import { ehKids } from '../perfis/kids';
import { trocarTela } from '../plataforma/transicaoTela';
import { BuscaUniversal } from './BuscaUniversal';
import { BotaoChat } from '../chat/BotaoChat';
import { MarcaOvion } from '../ovion/Logo';
import { ehTv } from '../plataforma/tv';
import './MenuLateralTv.css';

interface Aba {
  rota: string;
  rotulo: string;
  /** Caminhos que também deixam esta aba acesa. */
  prefixos?: string[];
  icone: React.ReactNode;
  destacada?: boolean;
}

const tr = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

// As mesmas abas da barra de baixo do celular (NavegacaoMobile), na mesma ordem:
// quem troca do celular para o notebook acha tudo no mesmo lugar. Buscar fica
// como barra à direita (BuscaUniversal); Baixar o app, em Ajustes > Mais.
const ENGRENAGEM = (
  <svg viewBox="0 0 24 24" {...tr}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
  </svg>
);

const ABAS: Aba[] = [
  { rota: '/home', rotulo: 'Início', icone: <svg viewBox="0 0 24 24" {...tr}><path d="M3 11 12 3l9 8" /><path d="M5 10v10h14V10" /></svg> },
  { rota: '/tv', rotulo: 'Ao vivo', prefixos: ['/tv/'], icone: <svg viewBox="0 0 24 24" {...tr}><rect x="2" y="4" width="20" height="14" rx="2" /><path d="M8 21h8M12 18v3" /></svg> },
  { rota: '/movies', rotulo: 'Filmes', icone: <svg viewBox="0 0 24 24" {...tr}><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4" /></svg> },
  { rota: '/favoritos', rotulo: 'Favoritos', icone: <svg viewBox="0 0 24 24" {...tr}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" /></svg> },
  { rota: '/radios', rotulo: 'Rádios', icone: <svg viewBox="0 0 24 24" {...tr}><rect x="3" y="8" width="18" height="12" rx="2" /><circle cx="15" cy="14" r="3" /><path d="M7 12h3M7 16h3M5 8l11-5" /></svg> },
  { rota: '/ajustes', rotulo: 'Ajustes', icone: ENGRENAGEM },
];

const LUPA = <svg viewBox="0 0 24 24" {...tr}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;

/** Tela de toque sem mouse (tablet, celular deitado): a barra não depende de passar o mouse. */
const ehToque = () => typeof window !== 'undefined' && !!window.matchMedia?.('(hover: none) and (pointer: coarse)').matches;

const relogio = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

const ativa = (a: Aba, caminho: string) =>
  caminho === a.rota || (a.rota === '/home' && caminho === '/') || (a.prefixos?.some((p) => caminho.startsWith(p)) ?? false);

interface BarraTopoProps {
  /** Se `false`, força a barra a ficar oculta independente do mouse. Se omitido, auto-esconde apenas se estiver em rota com player. */
  visible?: boolean;
  /** Se `true`, auto-esconde quando o mouse se afasta. Se `false`, fica fixa na tela. Se omitido, auto-esconde apenas se estiver em rota de player (/tv). */
  autoHide?: boolean;
}

export const BarraTopo = memo(function BarraTopo({ visible: visibleProp, autoHide }: BarraTopoProps = {}) {
  const { isAdultUnlocked, unlockAdult, lockAdult } = useAdultMode();
  const navigate = useNavigate();
  const radio = useSyncExternalStore(assinar, atualRadio);
  useSyncExternalStore(assinarPerfis, versaoPerfis);
  const perfil = perfilAtivo();
  const { pathname } = useLocation();
  const [hora, setHora] = useState(relogio);
  const [cliques, setCliques] = useState(0);
  const [pedePin, setPedePin] = useState(false);
  const [pin, setPin] = useState('');
  const zerar = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trilho = useRef<HTMLElement>(null);
  const [capsula, setCapsula] = useState<{ x: number; w: number } | null>(null);
  const barra = useRef<HTMLElement>(null);
  // Quanto a barra se aperta para caber (iPad, janelas estreitas): 0 = abas com nome;
  // 1 = abas só com ícone; 2 = também sem relógio e com a busca menor.
  const [aperto, setAperto] = useState(0);

  // O nav bar só auto-esconde quando um player estiver sendo usado (/tv ou autoHide=true).
  // Fora isso (catálogos, início, busca, eventos, favoritos, rádios, etc.), ele fica fixo e visível na tela.
  const deveAutoEsconder = autoHide ?? pathname.startsWith('/tv');

  const [mouseNoTopo, setMouseNoTopo] = useState(() => !deveAutoEsconder);
  // Controle remoto (TV): sem mouse para chegar ao topo, a barra aparece quando o foco entra nela.
  const [focoDentro, setFocoDentro] = useState(false);
  const hoverRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!deveAutoEsconder) {
      setMouseNoTopo(true);
      return;
    }

    const limparTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    // Tablet (toque, sem mouse): não há "passar o mouse no topo". Um toque na tela
    // mostra a barra, e ela some sozinha 4 s depois do último toque. O iPad também inventa mousemove a cada toque: os ouvintes de
    // mouse ficam de fora aqui, senão a barra ficava presa na tela.
    if (ehToque()) {
      const mostrarPorUmTempo = () => {
        limparTimer();
        setMouseNoTopo(true);
        timerRef.current = setTimeout(() => {
          setMouseNoTopo(false);
          timerRef.current = null;
        }, 4000);
      };
      const onToque = (e: PointerEvent) => {
        if (e.pointerType === 'mouse') return;
        // Qualquer toque na tela (no canal, na lista, no alto) traz a barra de volta;
        // ela não cobre a lista de canais, que começa logo abaixo dela.
        mostrarPorUmTempo();
      };
      window.addEventListener('pointerdown', onToque, { passive: true, capture: true });
      return () => {
        window.removeEventListener('pointerdown', onToque, { capture: true });
        limparTimer();
      };
    }

    const onMouseMove = (e: MouseEvent) => {
      // Perto do topo: mouse nos primeiros 68px da tela ou sobre a barra
      const perto = (e.clientY >= 0 && e.clientY <= 68) || hoverRef.current;
      if (perto) {
        limparTimer();
        setMouseNoTopo(true);
      } else {
        if (!timerRef.current) {
          timerRef.current = setTimeout(() => {
            setMouseNoTopo(false);
            timerRef.current = null;
          }, 300);
        }
      }
    };

    const onMouseLeaveDoc = (e: MouseEvent) => {
      if (!e.relatedTarget) {
        limparTimer();
        timerRef.current = setTimeout(() => {
          setMouseNoTopo(false);
          timerRef.current = null;
        }, 350);
      }
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeaveDoc);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseleave', onMouseLeaveDoc);
      limparTimer();
    };
  }, [deveAutoEsconder]);

  // Quando o usuário clica em uma aba e a rota muda, se for tela com player, esconde após um breve delay
  useEffect(() => {
    hoverRef.current = false;
    if (deveAutoEsconder) {
      // No tablet a barra fica um pouco mais ao entrar, para a pessoa ver que ela existe.
      setMouseNoTopo(true);
      const t = window.setTimeout(() => {
        setMouseNoTopo(false);
      }, ehToque() ? 4000 : 1200);
      return () => window.clearTimeout(t);
    } else {
      setMouseNoTopo(true);
    }
  }, [pathname, deveAutoEsconder]);

  const isVisivel = visibleProp === false ? false : (deveAutoEsconder ? (pedePin || mouseNoTopo || focoDentro) : true);

  useEffect(() => {
    if (!isVisivel) {
      document.body.classList.add('barra-topo-oculta');
    } else {
      document.body.classList.remove('barra-topo-oculta');
    }
    return () => {
      document.body.classList.remove('barra-topo-oculta');
    };
  }, [isVisivel]);

  useEffect(() => {
    const id = window.setInterval(() => setHora(relogio()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  // A cápsula acompanha a aba aberta, inclusive quando a janela muda de tamanho.
  useLayoutEffect(() => {
    const medir = () => {
      const botao = trilho.current?.querySelector<HTMLElement>('[data-ativa="1"]');
      setCapsula(botao ? { x: botao.offsetLeft, w: botao.offsetWidth } : null);
    };
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, [pathname]);

  // Mede a largura que a barra pediria em cada nível de aperto e escolhe o primeiro
  // que cabe. O CSS de largura fixa (1060px) quebrava no iPad deitado (1180px),
  // onde as fontes e os botões a mais passavam da borda e cortavam o relógio.
  useLayoutEffect(() => {
    const el = barra.current;
    if (!el || ehTv()) return;
    let quadro = 0;
    const medir = () => {
      quadro = 0;
      if (el.classList.contains('buscando')) return;
      const disponivel = el.clientWidth;
      if (!disponivel) return;
      const antes = el.className;
      const largura = el.style.width;
      el.style.width = 'max-content';
      let escolhido = 2;
      for (const n of [0, 1]) {
        el.classList.remove('aperto-1', 'aperto-2');
        if (n) el.classList.add(`aperto-${n}`);
        if (el.offsetWidth <= disponivel) { escolhido = n; break; }
      }
      el.style.width = largura;
      el.className = antes;
      setAperto(escolhido);
    };
    const pedir = () => { if (!quadro) quadro = requestAnimationFrame(medir); };
    medir();
    const ro = new ResizeObserver(pedir);
    ro.observe(el);
    const direita = el.querySelector('.barra-direita');
    const mo = new MutationObserver(pedir);
    if (direita) mo.observe(direita, { childList: true, subtree: true });
    window.addEventListener('resize', pedir);
    document.fonts?.ready.then(pedir).catch(() => {});
    return () => { ro.disconnect(); mo.disconnect(); window.removeEventListener('resize', pedir); if (quadro) cancelAnimationFrame(quadro); };
  }, []);

  const aoClicarLogo = (e: React.MouseEvent<HTMLButtonElement>) => {
    (e.currentTarget as HTMLElement)?.blur();
    navigate('/home');
    if (isAdultUnlocked) { lockAdult(); return; }
    if (ehKids()) return;
    if (zerar.current) clearTimeout(zerar.current);
    const n = cliques + 1;
    setCliques(n);
    if (n >= 20) { setPedePin(true); setCliques(0); }
    zerar.current = setTimeout(() => setCliques(0), 3000);
  };

  const enviarPin = () => {
    if (conferirSenha(pin)) { unlockAdult(); setPedePin(false); }
    setPin('');
  };

  const pinModal = (
        <div className="pin-modal-backdrop" onClick={() => setPedePin(false)}>
          <div className="pin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pin-modal-header">
              <h2>Modo Adulto (+18)</h2>
              <p>Digite o PIN para desbloquear</p>
            </div>
            <div className="pin-modal-content">
              <input
                type="password" inputMode="numeric" pattern="[0-9]*" maxLength={4} placeholder="••••"
                value={pin} className="pin-input" autoFocus
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                onKeyDown={(e) => { if (e.key === 'Enter' && pin.length === 4) enviarPin(); }}
              />
            </div>
            <div className="pin-modal-actions">
              <button className="cancel-btn" onClick={() => { setPedePin(false); setPin(''); }}>Cancelar</button>
              <button className="unlock-btn" onClick={enviarPin} disabled={pin.length !== 4}>Desbloquear</button>
            </div>
          </div>
        </div>
  );

  // TV: menu na lateral esquerda, só com os ícones. Com o foco do controle nele, ele
  // se abre por cima da tela com os nomes, e a opção marcada cresce.
  if (ehTv()) {
    const ir = (a: Aba) => {
      const de = ABAS.findIndex((x) => ativa(x, pathname));
      const para = ABAS.indexOf(a);
      trocarTela(() => navigate(a.rota), de < 0 || de === para ? 0 : para > de ? 1 : -1);
    };
    // No body: a tela que entra anima com transform, e isso prenderia um
    // position: fixed dentro dela (o menu rolaria junto com a página).
    return createPortal(
      <>
        <nav className={`menu-tv${isVisivel ? '' : ' oculto'}`} aria-label="Menu"
          onFocus={() => setFocoDentro(true)}
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocoDentro(false); }}>
          <button className="menu-tv-item menu-tv-perfil" onClick={() => abrirEscolha()} aria-label={`Perfil ${perfil.nome}. Trocar de perfil`}>
            <span className="menu-tv-icone"><Avatar perfil={perfil} tamanho={44} /></span>
            <span className="menu-tv-rotulo">{perfil.nome}<small>Trocar perfil</small></span>
          </button>
          <div className="menu-tv-lista">
            <button className={`menu-tv-item${pathname === '/busca' ? ' on' : ''}`} onClick={() => navigate('/busca')}>
              <span className="menu-tv-icone">{LUPA}</span>
              <span className="menu-tv-rotulo">Buscar</span>
            </button>
            {ABAS.map((a) => (
              <button key={a.rota} className={`menu-tv-item${ativa(a, pathname) ? ' on' : ''}`} onClick={() => ir(a)}
                aria-current={ativa(a, pathname) ? 'page' : undefined}>
                <span className="menu-tv-icone">{a.icone}</span>
                <span className="menu-tv-rotulo">{a.rotulo}</span>
              </button>
            ))}
          </div>
          <button className="menu-tv-item menu-tv-marca" onClick={aoClicarLogo} aria-label="Ovion — início">
            <span className="menu-tv-icone"><MarcaOvion tamanho={38} /></span>
            <span className="menu-tv-rotulo">Ovion<small>{hora}</small></span>
          </button>
        </nav>
        <div className="menu-tv-sombra" aria-hidden="true" />
        {pedePin && pinModal}
      </>,
      document.body,
    );
  }

  return (
    <>
      <header
        ref={barra}
        className={`barra-topo ${!isVisivel ? 'oculta' : ''}${aperto ? ` aperto-${aperto}` : ''}`}
        onFocus={() => setFocoDentro(true)}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocoDentro(false); }}
        role="banner"
        onMouseEnter={() => {
          if (ehToque()) return;
          hoverRef.current = true;
          if (timerRef.current) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
          }
          setMouseNoTopo(true);
        }}
        onMouseLeave={() => {
          if (ehToque()) return;
          hoverRef.current = false;
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => {
            setMouseNoTopo(false);
            timerRef.current = null;
          }, 300);
        }}
      >
        <button className="barra-logo" onClick={aoClicarLogo} aria-label="Ovion — início">
          <MarcaOvion tamanho={32} />
          <span>Ovion</span>
          {isAdultUnlocked && <em className="adult-badge">+18</em>}
        </button>

        <nav className="barra-abas" ref={trilho} aria-label="Seções">
          {capsula && <span className="barra-capsula" style={{ transform: `translateX(${capsula.x}px)`, width: capsula.w }} />}
          {ABAS.map((a) => (
            <button
              key={a.rota}
              className={`${ativa(a, pathname) ? 'on' : ''} ${a.destacada ? 'destacada' : ''}`}
              data-ativa={ativa(a, pathname) ? '1' : '0'}
              onClick={(e) => {
                (e.currentTarget as HTMLElement)?.blur();
                const de = ABAS.findIndex((x) => ativa(x, pathname));
                const para = ABAS.indexOf(a);
                trocarTela(() => navigate(a.rota), de < 0 || de === para ? 0 : para > de ? 1 : -1);
              }}
              title={a.rotulo}
            >
              {a.icone}
              <span>{a.rotulo}</span>
              {a.destacada && <span className="barra-aba-dot" aria-hidden="true" />}
            </button>
          ))}
        </nav>

        <div className="barra-direita">
          {radio.radio && radio.estado !== 'erro' && (
            <div className="barra-radio" title={radio.radio.nome}>
              <button
                className="barra-radio-nome"
                onClick={(e) => {
                  (e.currentTarget as HTMLElement)?.blur();
                  navigate('/radios');
                }}
              >
                <span className="equalizador"><i /><i /><i /></span>
                <span>{radio.radio.nome}</span>
              </button>
              <button className="barra-radio-parar" onClick={pararRadio} aria-label="Parar a rádio">■</button>
            </div>
          )}
          {pathname !== '/busca' && !pathname.startsWith('/movies') && <BuscaUniversal variante="topo" />}
          <BotaoChat />
          <button
            className="barra-perfil"
            onClick={(e) => {
              (e.currentTarget as HTMLElement)?.blur();
              abrirEscolha();
            }}
            title={`Perfil: ${perfil.nome} (trocar)`}
            aria-label={`Perfil ${perfil.nome}. Trocar de perfil`}
          >
            <Avatar perfil={perfil} tamanho={34} />
          </button>
          <time className="barra-relogio">{hora}</time>
        </div>
      </header>

      {pedePin && pinModal}
    </>
  );
});

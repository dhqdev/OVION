import type { ItemDestaque } from './services/vodService';
import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { HashRouter, BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation, useParams } from 'react-router-dom';
import { BarraTopo } from './components/BarraTopo';
import { FAVORITOS } from './data/categorias';
import { AdultModeContext, useAdultMode } from './contexts/adultoContexto';
import { Inicio } from './telas/Inicio';
import { Radios } from './telas/Radios';
import { Favoritos } from './telas/Favoritos';
import { ParaVoce } from './telas/ParaVoce';
import { Busca } from './telas/Busca';
import { parar as pararRadio } from './services/radioPlayer';
import { Ajustes } from './telas/Ajustes';
import { Toast } from './components/Toast';
import { NavegacaoMobile } from './components/NavegacaoMobile';
import { telaTrocou } from './plataforma/transicaoTela';
import { TravaDeTela } from './ovion/TravaDeTela';
import { ComandosDaTv } from './conta/ComandosDaTv';
import { useVoltarFecha } from './hooks/useVoltarFecha';
import { useArrastavel } from './hooks/useArrastavel';
import { ehTv } from './plataforma/tv';
import { useCanais } from './hooks/useCanais';
import { useListas } from './services/listas';
import { iniciarAddonsDoAdmin, useTemAddons } from './services/addons';
import { reservasPermitidas } from './services/balancer';
import { automaticasPermitidas } from './services/automaticas';
import { useTemMinhasListas } from './hooks/useTemMinhasListas';
import { useTemVodDeListas } from './services/minhasListas';
import { RaizDoSite, raizAbreOApp } from './landing/RaizDoSite';
import { EscolhaPerfil } from './perfis/EscolhaPerfil';
import { BoasVindas } from './conta/BoasVindas';
import { sincronizarSeVelho } from './conta/conta';
import { PortaOnboarding } from './onboarding/Porta';
import { ehKids } from './perfis/kids';
import { SemLista } from './components/Telas';
import type { Channel } from './types/channel';
import type { Movie, SeriesEpisodeInfo } from './types/movie';
import { useLocalStorage } from './hooks/useLocalStorage';
import { DpadNavigationProvider } from './contexts/DpadContext';
import { useControleTv } from './hooks/useControleTv';
import './App.css';
import { IconeMaterial } from './components/IconeMaterial';
import { Portao } from './ovion/Portao';
import { RaizChat } from './chat/RaizChat';
import { FaixaVendoComo } from './ovion/VendoComo';
import { AvisoServicos } from './components/AvisoServicos';
import { IntroAoEntrar } from './ovion/intro/IntroAoEntrar';
import { PreviaCartao } from './components/PreviaCartao';
import { EsqueletoAdmin, EsqueletoTela } from './components/Esqueleto';
import { marcarCanalVisto } from './services/canaisVistos';
import { OpcoesAoVivoTv } from './components/OpcoesAoVivoTv';

/**
 * Celular: tela estreita, ou celular deitado. Deitado ele passa dos 768 px de
 * largura e caía no layout de computador (menu no alto, lista ao lado e o
 * vídeo espremido num canto); toque e pouca altura dizem que é celular.
 */
function ehCelular(): boolean {
  return window.innerWidth <= 768
    || (window.matchMedia('(pointer: coarse)').matches && window.innerHeight <= 500);
}

// Lazy loading dos componentes pesados
const VideoPlayer = lazy(() => import('./components/VideoPlayer').then(m => ({ default: m.VideoPlayer })));
const CanaisTv = lazy(() => import('./components/CanaisTv').then(m => ({ default: m.CanaisTv })));
const carregarZapTv = () => import('./components/ZapTv');
const ZapTv = lazy(() => carregarZapTv().then(m => ({ default: m.ZapTv })));
const PainelDeCanais = lazy(() => import('./components/PainelDeCanais').then(m => ({ default: m.PainelDeCanais })));
const MoviePlayer = lazy(() => import('./components/MoviePlayer').then(m => ({ default: m.MoviePlayer })));
const ProgramGuide = lazy(() => import('./components/ProgramGuide').then(m => ({ default: m.ProgramGuide })));
const VodCatalog = lazy(() => import('./components/VodCatalog').then(m => ({ default: m.VodCatalog })));
const StreamTester = lazy(() => import('./components/StreamTester').then(m => ({ default: m.StreamTester })));
const Conectar = lazy(() => import('./conta/Conectar'));
const Aparelhos = lazy(() => import('./components/Aparelhos').then(m => ({ default: m.Aparelhos })));
const AbrirOvionNaTv = lazy(() => import('./components/Aparelhos').then(m => ({ default: m.AbrirOvionNaTv })));
const AdminOvion = lazy(() => import('./ovion/admin/Admin'));
// Páginas do site (apresentação e textos legais): fora do código de abertura, que a TV antiga
// lê inteiro a cada abertura. Quem abre o app nunca passa por elas.
const Landing = lazy(() => import('./landing/Landing'));
const Privacidade = lazy(() => import('./landing/Legal').then(m => ({ default: m.Privacidade })));
const Termos = lazy(() => import('./landing/Legal').then(m => ({ default: m.Termos })));
const Conteudo = lazy(() => import('./landing/Legal').then(m => ({ default: m.Conteudo })));
const Exclusao = lazy(() => import('./landing/Legal').then(m => ({ default: m.Exclusao })));
const Suporte = lazy(() => import('./landing/Legal').then(m => ({ default: m.Suporte })));
const Novidades = lazy(() => import('./components/Novidades').then(m => ({ default: m.Novidades })));

// Carregamento entre telas: o esqueleto da tela (o cubo fica só no player, abrindo o vídeo).
const LoadingFallback = () => <EsqueletoTela rotulo="Carregando" />;

interface ToastState {
  message: string;
  type: 'success' | 'error' | 'info';
  id: number;
}


// Componente de TV
function TVPage() {
  const { slug } = useParams<{slug?: string}>();
  const navigate = useNavigate();
  const location = useLocation();
  // O ao vivo toma o som: a rádio para ao abrir esta tela.
  useEffect(() => { pararRadio(); }, []);
  const [favorites, setFavorites] = useLocalStorage<string[]>('tv-favorites', []);
  const [lastChannelId, setLastChannelId] = useLocalStorage<string | null>('tv-last-channel', null);
  // O canal escolhido guarda junto o link (/tv/:slug) em que foi escolhido:
  // abrir outro link passa a valer o canal dele, e escolher na lista vale até
  // o link mudar.
  const [escolha, setEscolha] = useState<{ canal: Channel; slug?: string } | null>(null);
  const [selectedMovie, setSelectedMovie] = useState<Movie | null>(null);
  const [isTheaterMode, setIsTheaterMode] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [isMobile, setIsMobile] = useState(ehCelular);
  const [deitado, setDeitado] = useState(() => ehCelular() && window.innerWidth > window.innerHeight);
  const [isMultiScreen, setIsMultiScreen] = useState(false);
  const [secondChannel, setSecondChannel] = useState<Channel | null>(null);
  const [activeSide, setActiveSide] = useState<'primary' | 'secondary'>('primary');
  // Canais já vêm abertos no lado ao entrar no Ao vivo
  // (na TV, quem chega por um link de canal vai direto ao vídeo).
  const naTv = ehTv();
  const [isChannelsPanelOpen, setIsChannelsPanelOpen] = useState(() => (naTv ? !slug : window.innerWidth > 640 || !ehCelular()));
  /** TV: a categoria aberta na tela de canais (null = os cartões das categorias). */
  const [categoriaTv, setCategoriaTv] = useState<string | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);

  // Ao navegar para /tv novamente, reabre os canais
  const [prevPath, setPrevPath] = useState(location.pathname);
  if (prevPath !== location.pathname) {
    setPrevPath(location.pathname);
    if (naTv) setIsChannelsPanelOpen(!slug);
    else if (window.innerWidth > 640 || !ehCelular()) setIsChannelsPanelOpen(true);
  }

  // A grade vem do endereço de canais que a pessoa informou (ver `useCanais`).
  const channels = useCanais();
  const listas = useListas();
  // Sem endereço do Ovion mas com lista própria (M3U ou usuário e senha), o Ao vivo funciona.
  const temMinhas = useTemMinhasListas();
  // Sem lista, o Ao vivo vem sozinho do servidor (canais abertos e dos parceiros).
  const temCanais = !!listas.canais || temMinhas || automaticasPermitidas();

  // Sem canal escolhido nesta visita, vale o último da visita anterior — assim
  // que a lista (que vem da rede) o trouxer. Derivado, e não copiado para o
  // estado num efeito: a lista chegando depois não troca um canal escolhido.
  const canalDoLink = useMemo(() => {
    if (!slug || channels.length === 0) return null;
    const slugLimpo = slug.replace(/-/g, '').toLowerCase();
    return channels.find((c) => c.id.replace(/-/g, '').toLowerCase() === slugLimpo)
      ?? channels.find((c) => c.name.replace(/[\s-]/g, '').toLowerCase() === slugLimpo)
      ?? null;
  }, [slug, channels]);
  const canalEscolhido = escolha && escolha.slug === slug
    ? (channels.find((ch) => ch.id === escolha.canal.id) ?? escolha.canal)
    : null;
  const canalDaEscolha = escolha
    ? (channels.find((ch) => ch.id === escolha.canal.id) ?? escolha.canal)
    : null;
  const ultimoCanal = useMemo(
    () => (lastChannelId ? channels.find((ch) => ch.id === lastChannelId) ?? null : null),
    [lastChannelId, channels],
  );
  // Na TV o último canal não toca sozinho atrás da lista: pesava antes de a pessoa escolher
  // qualquer coisa. Ele vira o cartão "Continuar em".
  const selectedChannel = canalEscolhido ?? canalDoLink ?? canalDaEscolha ?? (naTv ? null : ultimoCanal);
  const setSelectedChannel = useCallback((canal: Channel | null) => {
    setEscolha(canal ? { canal, slug } : null);
  }, [slug]);

  useEffect(() => {
    const handleResize = () => {
      const celular = ehCelular();
      setIsMobile(celular);
      setDeitado(celular && window.innerWidth > window.innerHeight);
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  const showToast = useCallback((message: string, type: ToastState['type'] = 'info') => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => setToast(null), 3000);
  }, []);



  const handleSelectChannel = useCallback((channel: Channel) => {
    if (isMultiScreen && activeSide === 'secondary') {
      setSecondChannel(channel);
      if (naTv) setIsChannelsPanelOpen(false);
      showToast(`Tela 2: ${channel.name}`, 'info');
      return;
    }
    setSelectedChannel(channel);
    setSelectedMovie(null);
    setLastChannelId(channel.id);
    marcarCanalVisto(channel);
    if (naTv) setIsChannelsPanelOpen(false);
    // Na TV quem diz o canal é a faixa da troca (ZapTv): o aviso no alto ficava escrito por
    // trás dela e sumia depois.
    if (isMultiScreen || !naTv) showToast(isMultiScreen ? `Tela 1: ${channel.name}` : `Assistindo: ${channel.name}`, 'info');
  }, [isMultiScreen, activeSide, setLastChannelId, showToast, setSelectedChannel, naTv]);

  const handleToggleMultiScreen = useCallback(() => {
    setIsMultiScreen((prev) => {
      const next = !prev;
      if (next) {
        setSecondChannel(null);
        setActiveSide('secondary');
        setIsChannelsPanelOpen(true);
        showToast('Multi-Tela ativada: Escolha o canal da Tela 2 na lista', 'info');
      } else {
        setSecondChannel(null);
        setActiveSide('primary');
        showToast('Multi-Tela desativada', 'info');
      }
      return next;
    });
  }, [showToast]);

  const handleBackFromMovie = useCallback(() => {
    setSelectedMovie(null);
    navigate('/movies');
  }, [navigate]);

  const handleToggleFavorite = useCallback((channelId: string) => {
    setFavorites((prev) => {
      const isFav = prev.includes(channelId);
      const channel = channels.find((ch) => ch.id === channelId);
      if (isFav) {
        showToast(`${channel?.name} removido dos favoritos`, 'info');
        return prev.filter((id) => id !== channelId);
      } else {
        showToast(`${channel?.name} adicionado aos favoritos`, 'success');
        return [...prev, channelId];
      }
    });
  }, [setFavorites, showToast, channels]);

  const handleToggleTheater = useCallback(() => {
    setIsTheaterMode((prev) => !prev);
  }, []);

  /*
   * TV: a troca de canal anda dentro da categoria aberta na lista (ou da categoria do canal no
   * ar), como no controle de uma TV a cabo; com um canal só na categoria, anda por todos.
   */
  const categoriaDaTroca = categoriaTv ?? (selectedChannel ? selectedChannel.category || 'Outros' : null);
  const listaDaTroca = useMemo(() => {
    if (!naTv || isMultiScreen || !categoriaDaTroca) return channels;
    const lista = categoriaDaTroca === FAVORITOS
      ? channels.filter((c) => favorites.indexOf(c.id) >= 0)
      : channels.filter((c) => (c.category || 'Outros') === categoriaDaTroca);
    return lista.length > 1 ? lista : channels;
  }, [naTv, isMultiScreen, categoriaDaTroca, channels, favorites]);

  const trocarCanal = useCallback((passo: 1 | -1) => {
    const lista = listaDaTroca;
    if (!lista.length) return;
    const cur = (isMultiScreen && activeSide === 'secondary') ? secondChannel : selectedChannel;
    const i = lista.findIndex((ch) => ch.id === cur?.id);
    const alvo = i < 0 ? (passo > 0 ? 0 : lista.length - 1) : (i + passo + lista.length) % lista.length;
    handleSelectChannel(lista[alvo]);
  }, [selectedChannel, secondChannel, isMultiScreen, activeSide, handleSelectChannel, listaDaTroca]);
  const handleNextChannel = useCallback(() => trocarCanal(1), [trocarCanal]);
  const handlePrevChannel = useCallback(() => trocarCanal(-1), [trocarCanal]);

  // TV: a faixa com o canal anterior e o próximo fica uns segundos na tela a cada troca.
  const [faixaZap, setFaixaZap] = useState(false);
  /** TV: o canal que as setas laterais apontam na faixa. Só entra no ar com o OK. */
  const [zapAlvo, setZapAlvo] = useState<Channel | null>(null);
  const fimDaFaixa = useRef(0);
  const mostrarFaixaZap = useCallback(() => {
    setFaixaZap(true);
    window.clearTimeout(fimDaFaixa.current);
    fimDaFaixa.current = window.setTimeout(() => { setFaixaZap(false); setZapAlvo(null); }, 5000);
  }, []);
  const fecharFaixaZap = useCallback(() => {
    window.clearTimeout(fimDaFaixa.current);
    setFaixaZap(false);
    setZapAlvo(null);
  }, []);
  // As setas laterais só andam pela faixa: o vídeo continua no canal atual até o OK.
  const andarNaFaixa = useCallback((passo: 1 | -1) => {
    const lista = listaDaTroca;
    if (!lista.length) return;
    setZapAlvo((antes) => {
      const base = antes ?? selectedChannel;
      const i = lista.findIndex((ch) => ch.id === base?.id);
      return lista[i < 0 ? (passo > 0 ? 0 : lista.length - 1) : (i + passo + lista.length) % lista.length];
    });
    mostrarFaixaZap();
  }, [listaDaTroca, selectedChannel, mostrarFaixaZap]);
  const zapEmPrevia = !!zapAlvo && zapAlvo.id !== selectedChannel?.id;
  // TV: para cima ou para baixo no canal em tela cheia sobem os botões "Ver todos os canais"
  // e "Configurações" no pé da tela.
  const [opcoesTv, setOpcoesTv] = useState(false);
  const fecharOpcoesTv = useCallback(() => setOpcoesTv(false), []);
  // Sempre as mesmas funções: o player é memo e não redesenha a cada tecla da faixa ou dos botões.
  const abrirGuia = useCallback(() => setIsGuideOpen(true), []);
  const fecharGuia = useCallback(() => setIsGuideOpen(false), []);
  const alternarPainel = useCallback(() => setIsChannelsPanelOpen((v) => !v), []);
  // "Ver todos os canais" abre o guia (a grade com a linha vermelha do agora): ele só desenha
  // as linhas à vista, e a grade com todos os canais de uma vez pesava na TV.
  const verTodosOsCanais = useCallback(() => {
    setOpcoesTv(false);
    setIsGuideOpen(true);
  }, []);
  const confirmarFaixa = useCallback(() => {
    if (!faixaZap || !zapAlvo || zapAlvo.id === selectedChannel?.id) return false;
    handleSelectChannel(zapAlvo);
    setZapAlvo(null);
    mostrarFaixaZap();
    return true;
  }, [faixaZap, zapAlvo, selectedChannel, handleSelectChannel, mostrarFaixaZap]);
  useEffect(() => () => window.clearTimeout(fimDaFaixa.current), []);
  // O código da faixa já vem junto com a tela, para a primeira troca não esperar a rede.
  useEffect(() => { if (naTv) void carregarZapTv(); }, [naTv]);

  useControleTv({
    // Com o guia aberto as teclas são dele (o D-pad anda pela grade).
    ativo: !!selectedChannel && !isGuideOpen,
    painelAberto: isChannelsPanelOpen,
    controlesVisiveis: controlsVisible,
    abrirPainel: () => {
      // Abre já na categoria do canal que está tocando.
      if (naTv && !categoriaTv && selectedChannel) setCategoriaTv(selectedChannel.category || 'Outros');
      setIsChannelsPanelOpen(true);
    },
    // TV: Voltar anda um passo: do canal para a lista, da lista para as categorias, e delas para fora.
    subirNaLista: () => {
      if (!categoriaTv) return false;
      setCategoriaTv(null);
      return true;
    },
    pararNoCanal: () => {
      if (slug) return false;
      if (!categoriaTv && selectedChannel) setCategoriaTv(selectedChannel.category || 'Outros');
      setSelectedChannel(null);
      setIsChannelsPanelOpen(true);
      return true;
    },
    fecharPainel: () => setIsChannelsPanelOpen(false),
    proximo: () => { setZapAlvo(null); handleNextChannel(); mostrarFaixaZap(); },
    anterior: () => { setZapAlvo(null); handlePrevChannel(); mostrarFaixaZap(); },
    andar: andarNaFaixa,
    menu: () => { fecharFaixaZap(); setOpcoesTv(true); },
    menuAberto: opcoesTv,
    fecharMenu: fecharOpcoesTv,
    confirmar: confirmarFaixa,
    cancelarPrevia: () => { if (!zapEmPrevia) return false; fecharFaixaZap(); return true; },
    // Volta para a tela de onde veio (On Demand, Busca…); só sem histórico cai no Início.
    multiTela: isMultiScreen,
    trocarLado: () => setActiveSide((lado) => (lado === 'primary' ? 'secondary' : 'primary')),
    sairDaMultiTela: () => {
      setIsMultiScreen(false);
      setSecondChannel(null);
      setActiveSide('primary');
      showToast('Multi-Tela desativada', 'info');
    },
    voltar: () => (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0 ? navigate(-1) : navigate('/home')),
  });

  return (
    <div className={`page-container tv-page ${isTheaterMode ? 'theater-mode' : ''} ${deitado ? 'deitado' : ''} ${deitado && (selectedMovie || selectedChannel) ? 'tocando' : ''}`}>
      {/* Header Global com auto-hide no Live TV (aparece apenas ao passar o mouse no topo da tela) */}
      {!isTheaterMode && <BarraTopo autoHide={!(naTv && isChannelsPanelOpen)} />}

      {!temCanais && <SemLista tipo="canais" />}
      {temCanais && <Suspense fallback={<LoadingFallback />}>
        {/* Celular: o vídeo fica no alto, e a lista de canais rola embaixo dele */}
        {isMobile && (
          <div className="mobile-content">
            {(selectedMovie || selectedChannel) && (
              <div className="mobile-player">
                {selectedMovie ? (
                  <MoviePlayer movie={selectedMovie} onBack={handleBackFromMovie} />
                ) : (
                  <VideoPlayer
                    channel={selectedChannel}
                    channelNumber={channels.findIndex((c) => c.id === selectedChannel?.id) + 1}
                    isTheaterMode={isTheaterMode}
                    onToggleTheater={handleToggleTheater}
                    onOpenGuide={abrirGuia}
                    isChannelsPanelOpen={isChannelsPanelOpen}
                    onToggleChannelsPanel={alternarPainel}
                    onNextChannel={handleNextChannel}
                    onPrevChannel={handlePrevChannel}
                    onControlsVisibilityChange={setControlsVisible}
                  />
                )}
              </div>
            )}
            <div className="mobile-canais">
              <PainelDeCanais
                channels={channels}
                activeChannelId={selectedChannel?.id || null}
                favorites={favorites}
                isOpen={true}
                onClose={() => {}}
                onSelectChannel={handleSelectChannel}
                onToggleFavorite={handleToggleFavorite}
                isMobileInline={true}
              />
            </div>

            {/* Gaveta flutuante de canais quando em tela cheia ou celular deitado */}
            {(isTheaterMode || deitado) && isChannelsPanelOpen && (
              <PainelDeCanais
                channels={channels}
                activeChannelId={selectedChannel?.id || null}
                favorites={favorites}
                isOpen={isChannelsPanelOpen}
                onClose={() => setIsChannelsPanelOpen(false)}
                onSelectChannel={(ch) => {
                  handleSelectChannel(ch);
                  setIsChannelsPanelOpen(false);
                }}
                onToggleFavorite={handleToggleFavorite}
              />
            )}
          </div>
        )}

        {/* Computador: palco com a lista ao lado */}
        {!isMobile && (
          <div className="stage-aovivo-mac">
            {selectedMovie ? (
              <MoviePlayer movie={selectedMovie} onBack={handleBackFromMovie} />
            ) : isMultiScreen ? (
              <div className="multitela-stage-mac">
                <div
                  className={`multitela-lado-mac ${activeSide === 'primary' ? 'ativo' : ''}`}
                  onClick={() => setActiveSide('primary')}
                >
                  <div className={`multitela-moldura-mac ${controlsVisible ? 'visivel' : ''}`}>
                    <div className="multitela-rotulo-mac">
                      <span className="multitela-som-icone">
                        <IconeMaterial nome={activeSide === 'primary' || !secondChannel ? 'volumeUp' : 'volumeOff'} />
                      </span>
                      <span className="multitela-nome">{selectedChannel?.name || 'Tela 1'}</span>
                      {(activeSide === 'primary' || !secondChannel) && <span className="multitela-badge">Áudio ativo</span>}
                    </div>
                    <button
                      className="multitela-fechar"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMultiScreen(false);
                        setSecondChannel(null);
                        setActiveSide('primary');
                        showToast('Multi-Tela desativada', 'info');
                      }}
                      title="Fechar multi tela"
                    >
                      ✕
                    </button>
                  </div>
                  <VideoPlayer
                    channel={selectedChannel}
                    channelNumber={channels.findIndex((c) => c.id === selectedChannel?.id) + 1}
                    isTheaterMode={false}
                    onToggleTheater={handleToggleTheater}
                    onOpenGuide={abrirGuia}
                    isMultiScreen={true}
                    onToggleMultiScreen={import.meta.env.LEGACY ? undefined : handleToggleMultiScreen}
                    isSplitActive={activeSide === 'primary'}
                    onActivateSplit={() => setActiveSide('primary')}
                    onCloseSplit={() => {
                      setIsMultiScreen(false);
                      setSecondChannel(null);
                      setActiveSide('primary');
                      showToast('Multi-Tela desativada', 'info');
                    }}
                    forceMuted={isMultiScreen && Boolean(secondChannel) && activeSide !== 'primary'}
                    splitLabel="Tela 1"
                    isChannelsPanelOpen={isChannelsPanelOpen}
                    onToggleChannelsPanel={alternarPainel}
                    onNextChannel={handleNextChannel}
                    onPrevChannel={handlePrevChannel}
                    onControlsVisibilityChange={setControlsVisible}
                    hideFloatingCartao={true}
                  />
                </div>
                <div
                  className={`multitela-lado-mac ${activeSide === 'secondary' ? 'ativo' : ''} ${!secondChannel ? 'vazio' : ''}`}
                  onClick={() => {
                    setActiveSide('secondary');
                    if (!secondChannel) {
                      setIsChannelsPanelOpen(true);
                    }
                  }}
                >
                  <div className={`multitela-moldura-mac ${controlsVisible || !secondChannel ? 'visivel' : ''}`}>
                    <div className="multitela-rotulo-mac">
                      <span className="multitela-som-icone">
                        <IconeMaterial nome={secondChannel ? (activeSide === 'secondary' ? 'volumeUp' : 'volumeOff') : 'tv'} />
                      </span>
                      <span className="multitela-nome">{secondChannel ? secondChannel.name : 'Tela 2 (Escolha o canal)'}</span>
                      {secondChannel && activeSide === 'secondary' && <span className="multitela-badge">Áudio ativo</span>}
                      {!secondChannel && <span className="multitela-badge vazio">Aguardando canal</span>}
                    </div>
                    <button
                      className="multitela-fechar"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMultiScreen(false);
                        setSecondChannel(null);
                        setActiveSide('primary');
                        showToast('Multi-Tela desativada', 'info');
                      }}
                      title="Fechar multi tela"
                    >
                      ✕
                    </button>
                  </div>
                  {secondChannel ? (
                    <VideoPlayer
                      channel={secondChannel}
                      channelNumber={channels.findIndex((c) => c.id === secondChannel?.id) + 1}
                      isTheaterMode={false}
                      onToggleTheater={handleToggleTheater}
                      onOpenGuide={abrirGuia}
                      isMultiScreen={true}
                      onToggleMultiScreen={import.meta.env.LEGACY ? undefined : handleToggleMultiScreen}
                      isSplitActive={activeSide === 'secondary'}
                      onActivateSplit={() => setActiveSide('secondary')}
                      onCloseSplit={() => {
                        setIsMultiScreen(false);
                        setSecondChannel(null);
                        setActiveSide('primary');
                        showToast('Multi-Tela desativada', 'info');
                      }}
                      forceMuted={activeSide !== 'secondary'}
                      splitLabel="Tela 2"
                      isChannelsPanelOpen={isChannelsPanelOpen}
                      onToggleChannelsPanel={alternarPainel}
                      onNextChannel={handleNextChannel}
                      onPrevChannel={handlePrevChannel}
                      onControlsVisibilityChange={setControlsVisible}
                      hideFloatingCartao={true}
                    />
                  ) : (
                    <div
                      className="multitela-placeholder-escolha"
                      onClick={() => {
                        setActiveSide('secondary');
                        setIsChannelsPanelOpen(true);
                      }}
                    >
                      <div className="multitela-placeholder-conteudo">
                        <div className="multitela-placeholder-icone">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="2" y="4" width="20" height="15" rx="3" />
                            <line x1="12" y1="9" x2="12" y2="15" />
                            <line x1="9" y1="12" x2="15" y2="12" />
                          </svg>
                        </div>
                        <h3 className="multitela-placeholder-titulo">Escolha o canal da Tela 2</h3>
                        <p className="multitela-placeholder-desc">
                          Selecione qualquer canal na lista ao lado para assistir em multi tela simultânea.
                        </p>
                        <button
                          type="button"
                          className="multitela-btn-abrir-canais"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveSide('secondary');
                            setIsChannelsPanelOpen(true);
                          }}
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ width: 16, height: 16 }}>
                            <line x1="8" y1="6" x2="21" y2="6" />
                            <line x1="8" y1="12" x2="21" y2="12" />
                            <line x1="8" y1="18" x2="21" y2="18" />
                            <line x1="3" y1="6" x2="3.01" y2="6" />
                            <line x1="3" y1="12" x2="3.01" y2="12" />
                            <line x1="3" y1="18" x2="3.01" y2="18" />
                          </svg>
                          <span>Abrir lista de canais</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : naTv && !selectedChannel ? null : (
              <VideoPlayer
                channel={selectedChannel}
                channelNumber={channels.findIndex((c) => c.id === selectedChannel?.id) + 1}
                isTheaterMode={isTheaterMode}
                onToggleTheater={handleToggleTheater}
                onOpenGuide={abrirGuia}
                isMultiScreen={false}
                onToggleMultiScreen={import.meta.env.LEGACY ? undefined : handleToggleMultiScreen}
                isChannelsPanelOpen={isChannelsPanelOpen}
                onToggleChannelsPanel={alternarPainel}
                onNextChannel={handleNextChannel}
                onPrevChannel={handlePrevChannel}
                onControlsVisibilityChange={setControlsVisible}
              />
            )}

            {naTv && faixaZap && !isChannelsPanelOpen && !isMultiScreen && selectedChannel && (
              <Suspense fallback={null}>
                <ZapTv
                  lista={listaDaTroca}
                  atual={zapAlvo ?? selectedChannel}
                  previa={zapEmPrevia}
                  numero={channels.findIndex((c) => c.id === (zapAlvo ?? selectedChannel).id) + 1}
                />
              </Suspense>
            )}

            {naTv && opcoesTv && !isChannelsPanelOpen && !isMultiScreen && selectedChannel && (
              <OpcoesAoVivoTv aoVerTodos={verTodosOsCanais} aoFechar={fecharOpcoesTv} />
            )}

            {/* Painel de Canais Flutuante de Vidro como no macOS AoVivo.swift */}
            {naTv ? (isChannelsPanelOpen && !isGuideOpen && (
              <CanaisTv
                canais={channels}
                favoritos={favorites}
                categoria={categoriaTv}
                canalAtual={selectedChannel?.id ?? null}
                ultimo={selectedChannel ?? ultimoCanal}
                aoTrocarCategoria={setCategoriaTv}
                aoAbrir={handleSelectChannel}
                aoBuscar={() => navigate('/busca')}
                aoAbrirGuia={abrirGuia}
              />
            )) : <PainelDeCanais
              channels={channels}
              activeChannelId={
                isMultiScreen && activeSide === 'secondary'
                  ? secondChannel?.id || null
                  : selectedChannel?.id || null
              }
              favorites={favorites}
              isOpen={isChannelsPanelOpen}
              onClose={() => setIsChannelsPanelOpen(false)}
              onSelectChannel={handleSelectChannel}
              onToggleFavorite={handleToggleFavorite}
              onOpenOtherScreen={(ch) => {
                if (!isMultiScreen) setIsMultiScreen(true);
                if (activeSide === 'secondary') {
                  setSelectedChannel(ch);
                  setLastChannelId(ch.id);
                  marcarCanalVisto(ch);
                  showToast(`Tela 1: ${ch.name}`, 'info');
                } else {
                  setSecondChannel(ch);
                  setActiveSide('secondary');
                  showToast(`Tela 2: ${ch.name}`, 'info');
                }
              }}
              isMultiScreen={isMultiScreen}
              activeSide={activeSide}
              onSelectSide={setActiveSide}
              hasSecondChannel={Boolean(secondChannel)}
            />}
          </div>
        )}

        {/* Guia de Programação */}
        <ProgramGuide
          channels={channels}
          currentChannel={selectedChannel}
          onSelectChannel={handleSelectChannel}
          onClose={fecharGuia}
          isOpen={isGuideOpen}
        />
      </Suspense>}

      {toast && (
        <Toast key={toast.id} message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}
    </div>
  );
}

// Componente de Filmes
function MoviesPage() {
  const navigate = useNavigate();
  const { isAdultUnlocked } = useAdultMode();
  const { filmes } = useListas();
  const temAddons = useTemAddons();
  const temVodListas = useTemVodDeListas();
  // Sem lista nem addon, os provedores parceiros mostram o que têm (o cliente não preenche nada).
  const podeVerVod = Boolean(filmes) || temAddons || temVodListas || reservasPermitidas();
  const [selectedMovie, setSelectedMovie] = useState<Movie | null>(null);
  const [seriesInfo, setSeriesInfo] = useState<SeriesEpisodeInfo | null>(null);
  /** Filme reduzido ao quadradinho flutuante: o catálogo volta a ser usável por trás. */
  const [minimizado, setMinimizado] = useState(false);
  const mini = useArrastavel(minimizado);
  /*
   * Imagem sobre imagem: o player grande sai da frente e fica só a janelinha do navegador
   * (o vídeo continua no mesmo elemento, escondido, senão a janelinha fecha). Ao sair dela:
   * tocando, volta como estava; pausado (fechou no X), fica o quadradinho para continuar ou fechar.
   */
  const [emPip, setEmPip] = useState(false);
  const pipDaTelaInteira = useRef(false);
  const minimizadoRef = useRef(minimizado);
  useEffect(() => { minimizadoRef.current = minimizado; }, [minimizado]);

  const handleSelectMovie = useCallback((movie: Movie, info?: SeriesEpisodeInfo | null) => {
    setMinimizado(false);
    setEmPip(false);
    setSelectedMovie(movie);
    setSeriesInfo(info ?? null);
    // Sem aviso "Assistindo: …": o nome já está no topo do player (david).
  }, []);

  const handleEpisodeChange = useCallback((episode: Movie) => {
    setSelectedMovie(episode);
    setSeriesInfo((atual) => atual ? {
      ...atual,
      currentSeason: episode.seasonNumber ?? atual.currentSeason,
      currentEpisode: episode.episodeNumber ?? atual.currentEpisode,
    } : null);
  }, []);

  /*
   * Filme que começou direto de outra tela (Início, Busca, Favoritos…): a
   * pessoa não passou pela ficha, então fechar o filme (X, voltar do player ou
   * do celular) fecha a ficha junto e volta para a tela de onde ela veio, na
   * rolagem em que estava, em vez de deixá-la na aba Filmes.
   */
  const [tocouDeFora, setTocouDeFora] = useState(false);
  const fecharFichaRef = useRef<(() => void) | null>(null);
  const aoTocarDeFora = useCallback(() => setTocouDeFora(true), []);
  // Fim do filme: o título sugerido abre (ou já toca) no lugar do que acabou.
  const abrirSugestaoRef = useRef<((item: ItemDestaque, tocar: boolean) => void) | null>(null);
  const aoSugestao = useCallback((item: ItemDestaque, tocar: boolean) => {
    setSelectedMovie(null);
    setSeriesInfo(null);
    setMinimizado(false);
    setEmPip(false);
    abrirSugestaoRef.current?.(item, tocar);
  }, []);

  const handleBackFromMovie = useCallback(() => {
    setSelectedMovie(null);
    setSeriesInfo(null);
    setMinimizado(false);
    setEmPip(false);
    // No computador, fechar o filme volta para o Início (pedido do David, dez/2026). Na TV e no
    // celular segue como era: volta para a ficha ou para a tela de onde o filme veio.
    if (!ehTv() && !ehCelular()) {
      setTocouDeFora(false);
      navigate('/home');
      return;
    }
    if (tocouDeFora) {
      setTocouDeFora(false);
      fecharFichaRef.current?.();
    }
  }, [tocouDeFora, navigate]);
  const minimizar = useCallback(() => setMinimizado(true), []);
  const expandir = useCallback(() => setMinimizado(false), []);
  const aoPip = useCallback((ativo: boolean, tocando: boolean) => {
    setEmPip(ativo);
    if (ativo) {
      pipDaTelaInteira.current = !minimizadoRef.current;
      setMinimizado(true);
    } else if (tocando && pipDaTelaInteira.current) {
      setMinimizado(false);
    }
  }, []);
  // O voltar do celular reduz o player ao quadradinho e volta à ficha (na TV, fecha).
  // Veio direto de outra tela: não há ficha para onde voltar, então fecha.
  // No computador, voltar fecha o filme e vai para o Início (sem o quadradinho em cima da aba Filmes).
  const voltarFecha = ehTv() || tocouDeFora || !ehCelular();
  useVoltarFecha(!!selectedMovie && !minimizado, voltarFecha ? handleBackFromMovie : minimizar);
  const playerTelaInteira = !!selectedMovie && !minimizado;

  const handleBackFromCatalog = useCallback(() => {
    navigate('/home');
  }, [navigate]);

  return (
    <div className="page-container movies-page">
      {!playerTelaInteira && <BarraTopo />}
      {/* O player tem cabeçalho próprio, como nos apps de streaming: sem uma
          segunda barra global ocupando espaço e duplicando o botão de voltar. */}
      {/* Catálogo lido do repositório, o mesmo que o aplicativo usa */}
      {!podeVerVod && <SemLista tipo="filmes" />}
      {podeVerVod && <Suspense fallback={<LoadingFallback />}>
        <div className={`catalog-container ${playerTelaInteira ? 'hidden-catalog' : ''}`}>
          <VodCatalog
            onSelectMovie={handleSelectMovie}
            onBack={handleBackFromCatalog}
            isAdultUnlocked={isAdultUnlocked}
            playerOpen={playerTelaInteira}
            activeMovie={selectedMovie}
            aoTocarDeFora={aoTocarDeFora}
            fecharFichaRef={fecharFichaRef}
            abrirSugestaoRef={abrirSugestaoRef}
          />
        </div>
      </Suspense>}

      {/* Player como overlay quando tem filme selecionado */}
      {selectedMovie && (
        // Mesmo elemento nos dois modos (só muda a classe): o vídeo não recomeça ao reduzir.
        <div
          className={minimizado ? `movie-mini-player${emPip ? ' em-pip' : ''}` : 'movie-player-overlay'}
          style={minimizado ? mini.estilo : undefined}
          {...(minimizado ? mini.eventos : {})}
        >
          {minimizado && (
            <span className="mini-alca" {...mini.alca} role="presentation" title="Arraste para aumentar ou diminuir">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M4 12V4h8M4 4l7 7" /></svg>
            </span>
          )}
          <Suspense fallback={<LoadingFallback />}>
            <div className="movie-player-container">
              <MoviePlayer 
                key={selectedMovie.id}
                movie={selectedMovie} 
                onBack={handleBackFromMovie}
                seriesInfo={seriesInfo}
                onEpisodeChange={handleEpisodeChange}
                mini={minimizado}
                onMinimize={voltarFecha ? undefined : minimizar}
                onExpand={expandir}
                aoSugestao={aoSugestao}
                aoPip={aoPip}
              />
            </div>
          </Suspense>
        </div>
      )}
    </div>
  );
}

const TELAS_DO_APP = ['/home', '/tv', '/movies', '/busca', '/eventos', '/favoritos', '/radios', '/ajustes', '/mensagens'];
function ehTelaDoApp(caminho: string): boolean {
  if (caminho === '/') return raizAbreOApp();
  return TELAS_DO_APP.some((t) => caminho === t || caminho.startsWith(`${t}/`));
}

// Layout principal que gerencia scroll e título/canonical de SEO por rota
const TITULOS_POR_ROTA: Record<string, string> = {
  '/': 'Ovion — Player para Navegador, TV Box, Smart TV, Celular e PC',
  '/home': 'Início · Ovion',
  '/tv': 'TV ao Vivo · Ovion',
  '/movies': 'Filmes, Séries, Animes e Doramas · Ovion',
  '/app': 'Baixar o Ovion e instalar na TV (LG, Samsung, TV Box, celular e computador) · Ovion',
  '/radios': 'Rádios ao Vivo · Ovion',
  '/busca': 'Buscar Canais, Filmes e Séries · Ovion',
  '/favoritos': 'Favoritos · Ovion',
  '/para-voce': 'Para você · Ovion',
  '/ajustes': 'Ajustes e Listas · Ovion',
  '/suporte': 'Suporte e Ajuda · Ovion',
  '/sobre': 'Sobre o Ovion',
  '/privacidade': 'Política de Privacidade · Ovion',
  '/termos': 'Termos de Uso · Ovion',
  '/conteudo': 'Política de Conteúdo e DMCA · Ovion',
  '/admin': 'Painel · Ovion',
};

function AppLayout() {
  const location = useLocation();
  
  // Tela nova desenhada: a animação de troca de aba pode seguir.
  // A rolagem volta ao topo antes, para a foto da tela nova já sair no topo.
  useLayoutEffect(() => { window.scrollTo(0, 0); telaTrocou(); }, [location.pathname]);
  // Abriu outra tela: traz o que mudou na conta em outro aparelho (a tela se atualiza quando chega).
  useEffect(() => { void sincronizarSeVelho(5000); }, [location.pathname]);

  // Atualiza título + canonical de SEO em cada rota
  useEffect(() => {
    const p = location.pathname;
    const titulo = TITULOS_POR_ROTA[p] || (p.startsWith('/tv/') ? 'TV ao Vivo · Ovion' : 'Ovion');
    document.title = titulo;
    const linkCanonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (linkCanonical) {
      linkCanonical.href = `${window.location.origin}${p === '/' ? '/' : p}`;
    }
  }, [location.pathname]);

  // Trocar um endereço em Ajustes refaz as telas de dados do zero: nada de
  // títulos ou canais da lista anterior ficando na memória de um componente.
  const { canais, filmes } = useListas();
  const chave = `${canais}|${filmes}`;

  // Telas do app exigem conta com assinatura ativa (backend em Python). Páginas
  // institucionais e o /admin (que tem a própria entrada) ficam fora do portão.
  const protegido = ehTelaDoApp(location.pathname) && import.meta.env.VITE_OVION_SEM_LOGIN !== '1';
  const semMoldura = location.pathname === '/apoie' || location.pathname.startsWith('/admin');

  const conteudo = (
    <>
    <Routes>
      <Route path="/admin" element={<Suspense fallback={<EsqueletoAdmin tela />}><AdminOvion /></Suspense>} />
      {/* Página institucional (só para quem ainda não abriu o app no navegador; TVs e PWA vão direto ao app). */}
      <Route path="/" element={<RaizDoSite app={<Inicio key={chave} />} apresentacao={<Suspense fallback={null}><Landing /></Suspense>} />} />
      <Route path="/home" element={<Inicio key={chave} />} />
      <Route path="/sobre" element={<Suspense fallback={null}><Landing /></Suspense>} />
      <Route path="/privacidade" element={<Suspense fallback={null}><Privacidade /></Suspense>} />
      <Route path="/termos" element={<Suspense fallback={null}><Termos /></Suspense>} />
      <Route path="/conteudo" element={<Suspense fallback={null}><Conteudo /></Suspense>} />
      <Route path="/exclusao-de-dados" element={<Suspense fallback={null}><Exclusao /></Suspense>} />
      <Route path="/suporte" element={<Suspense fallback={null}><Suporte /></Suspense>} />
      <Route path="/busca" element={<Busca key={chave} />} />
      <Route path="/eventos" element={<Navigate to="/home" replace />} />
      {/* Link direto para a conversa com o suporte (QR da TV, avisos): abre por cima do Início. */}
      <Route path="/mensagens" element={<Navigate to="/home" replace />} />
      <Route path="/favoritos" element={<Favoritos key={chave} />} />
      <Route path="/para-voce" element={<ParaVoce key={chave} />} />
      <Route path="/radios" element={<Radios key={chave} />} />
      <Route path="/ajustes" element={<Ajustes />} />
      <Route path="/conectar" element={<Suspense fallback={null}><Conectar /></Suspense>} />
      <Route path="/tv" element={<TVPage key={chave} />} />
      <Route path="/tv/:slug" element={<TVPage key={chave} />} />
            <Route path="/movies" element={<MoviesPage key={chave} />} />
      {/* TV, celular, computador e Conectar numa página só (era /app, /na-tv e Ajustes › Aparelhos e acessos). */}
      <Route path="/app" element={
        <Suspense fallback={<LoadingFallback />}>
          <Aparelhos />
        </Suspense>
      } />
      <Route path="/na-tv" element={<Navigate to="/app?onde=tv" replace />} />
      {/* O app do computador segura este endereço e abre a janela da TV; num app antigo, pede para atualizar. */}
      <Route path="/abrir-ovion-na-tv" element={
        <Suspense fallback={<LoadingFallback />}>
          <AbrirOvionNaTv />
        </Suspense>
      } />
      {/* O que cada rodada da atualização trouxe. Sem link em lugar nenhum. */}
      <Route path="/novidades" element={
        <Suspense fallback={<LoadingFallback />}>
          <Novidades />
        </Suspense>
      } />
      {/* Ferramenta interna: só para quem ligou o modo de testes no navegador. */}
      {localStorage.getItem('saimo-dev') === '1' && (
        <Route path="/teste" element={
          <Suspense fallback={<LoadingFallback />}>
            <StreamTester />
          </Suspense>
        } />
      )}
    </Routes>
    {/* Perfis: só nas telas do app, nunca na apresentação nem nas páginas legais. */}
    {ehTelaDoApp(location.pathname) && <EscolhaPerfil />}
    {ehTelaDoApp(location.pathname) && <BoasVindas />}
    {ehTelaDoApp(location.pathname) && <PortaOnboarding />}
    {/* A página /apoie é só o conteúdo: sem a barra do celular e sem o botão flutuante. */}
    {!semMoldura && <NavegacaoMobile />}
    {!semMoldura && <TravaDeTela />}
    {/* TV com a conta: abre o que o celular mandar ("Abrir na TV"). */}
    {!semMoldura && ehTv() && <ComandosDaTv />}
    </>
  );
  return <>{protegido ? <Portao>{conteudo}</Portao> : conteudo}<FaixaVendoComo /><AvisoServicos /><PreviaCartao /><IntroAoEntrar naTelaDoApp={ehTelaDoApp(location.pathname)} />
    {/* Chat com o suporte: por cima de tudo (também na tela de bloqueio, para pedir ajuda). */}
    {!semMoldura && protegido && <RaizChat />}</>;
}

// Provedor de contexto adulto
function AdultModeProvider({ children }: { children: React.ReactNode }) {
  const [guardado, setIsAdultUnlocked] = useLocalStorage<boolean>('adult-mode-global', false);
  // No perfil Kids o conteúdo adulto nunca aparece, esteja o aparelho liberado ou não.
  const isAdultUnlocked = guardado && !ehKids();
  const [toast, setToast] = useState<ToastState | null>(null);

  const unlockAdult = useCallback(() => {
    if (ehKids()) return;
    setIsAdultUnlocked(true);
    setToast({ message: 'Conteúdo adulto liberado', type: 'success', id: Date.now() });
    setTimeout(() => setToast(null), 3000);
  }, [setIsAdultUnlocked]);

  const lockAdult = useCallback(() => {
    setIsAdultUnlocked(false);
    setToast({ message: 'Conteúdo adulto bloqueado', type: 'info', id: Date.now() });
    setTimeout(() => setToast(null), 3000);
  }, [setIsAdultUnlocked]);

  return (
    <AdultModeContext.Provider value={{ isAdultUnlocked, unlockAdult, lockAdult }}>
      {children}
      {toast && (
        <Toast key={toast.id} message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}
    </AdultModeContext.Provider>
  );
}

/*
 * No site as páginas têm endereço limpo (/tv, /movies, /app), que dá para
 * mandar a alguém. No app de desktop (tauri://, sem raiz de site) continua o
 * endereço com #. Um link antigo com # que chega ao site é convertido.
 */
const noSite = import.meta.env.BASE_URL === '/';
if (noSite && window.location.hash.startsWith('#/')) {
  window.history.replaceState(null, '', window.location.hash.slice(1));
}
const Roteador = noSite ? BrowserRouter : HashRouter;

function App() {
  // Addons que o super admin ligou para todos (aba Addons do painel).
  useEffect(() => { iniciarAddonsDoAdmin(); }, []);
  useEffect(() => {
    const syncUpscaling = () => {
      try {
        const raw = localStorage.getItem('saimo-upscaling');
        const val = raw ? JSON.parse(raw) : 'off';
        document.documentElement.dataset.upscaling = (val === 'hd' || val === '4k') ? val : 'off';
      } catch {
        document.documentElement.dataset.upscaling = 'off';
      }
    };
    syncUpscaling();
    window.addEventListener('saimo-upscaling-mudou', syncUpscaling);

    // Vídeo que já tem a resolução do alvo não recebe o filtro de nitidez (data-nativo="1").
    // Alvo: a altura real da tela no modo 4K; até 1080 no modo HD.
    const marcarNativo = (alvo: EventTarget | null) => {
      const video = alvo as HTMLVideoElement | null;
      if (!video || video.tagName !== 'VIDEO' || !video.videoHeight) return;
      const modo = document.documentElement.dataset.upscaling;
      const tela = Math.round(Math.min(window.screen.width, window.screen.height) * (window.devicePixelRatio || 1));
      const meta = modo === '4k' ? tela : Math.min(1080, tela);
      if (video.videoHeight >= meta) video.dataset.nativo = '1';
      else delete video.dataset.nativo;
    };
    const aoMudarVideo = (e: Event) => marcarNativo(e.target);
    const reavaliarTodos = () => document.querySelectorAll('video').forEach((v) => marcarNativo(v));
    // Eventos de mídia não sobem: na fase de captura o documento recebe todos.
    document.addEventListener('loadedmetadata', aoMudarVideo, true);
    document.addEventListener('resize', aoMudarVideo, true);
    window.addEventListener('saimo-upscaling-mudou', reavaliarTodos);
    window.addEventListener('storage', syncUpscaling);
    return () => {
      window.removeEventListener('saimo-upscaling-mudou', syncUpscaling);
      window.removeEventListener('storage', syncUpscaling);
      document.removeEventListener('loadedmetadata', aoMudarVideo, true);
      document.removeEventListener('resize', aoMudarVideo, true);
      window.removeEventListener('saimo-upscaling-mudou', reavaliarTodos);
    };
  }, []);

  return (
    <Roteador>
      <DpadNavigationProvider>
        <AdultModeProvider>
          <svg width="0" height="0" style={{ position: 'absolute', pointerEvents: 'none' }} aria-hidden="true">
            <defs>
              <filter id="ovion-upscale-hd" colorInterpolationFilters="sRGB">
                <feConvolveMatrix
                  order="3"
                  kernelMatrix="0 -0.45 0 -0.45 2.8 -0.45 0 -0.45 0"
                  preserveAlpha="true"
                />
              </filter>
              <filter id="ovion-upscale-4k" colorInterpolationFilters="sRGB">
                <feConvolveMatrix
                  order="3"
                  kernelMatrix="-0.15 -0.55 -0.15 -0.55 3.8 -0.55 -0.15 -0.55 -0.15"
                  preserveAlpha="true"
                />
              </filter>
            </defs>
          </svg>
          <AppLayout />
        </AdultModeProvider>
      </DpadNavigationProvider>
    </Roteador>
  );
}

export default App;
import { ehAppDaTv, ehTv, setaRecente } from '../plataforma/tv';
import { BotaoModoTela } from './BotaoModoTela';
import { useDpad } from '../contexts/dpadContexto';
import { useModoTela } from '../hooks/useModoTela';
import { classeDoModo, gravarModoTela, type ModoTela } from '../utils/modoTela';
import { useRef, useEffect, useState, useCallback, memo, useMemo } from 'react';
import { rota } from '../utils/rotas';
import { useMediaSession } from '../hooks/useMediaSession';
import { registrar as registrarAndamento, posicao as posicaoDoAndamento } from '../services/continuar';
import { marcarAssistido, somarTempo } from '../services/assistidos';
import { aoMudarEstiloDeLegenda, linhaDaLegenda, posicionarFalas } from '../plataforma/legendaEstilo';
import { buscarPulos, trechoEm, inicioDosCreditos, rotuloTrecho, type Trecho } from '../services/pulos';
import { buscarLegendas, carregarLegenda, idiomaGuardado, guardarIdioma, mesclarLegendasComStream, type LegendaOpcao, type Fala } from '../services/legendas';
import { isDebridPendingUrl } from '../services/addons';
import { resolveDebridStream } from '../services/debrid';
import Hls from 'hls.js';
import { criarCarregadorDireto } from '../utils/segmentoDireto';
import { configQualidade, guardarQualidadePreferida, lembrarBanda, nivelPreferido } from '../utils/qualidadeHls';
import { aoBloquearExtensao, extensaoBloqueada } from '../plataforma/bloqueioExtensoes';
import type { Movie, SeriesEpisodeInfo, MovieSource } from '../types/movie';
import { getProxiedUrl, needsProxy } from '../utils/proxyUrl';
import { isHls, proxyDeVideoLiberado } from '../utils/streamUrl';
import { httpsFirst, initialSourceIndex } from '../utils/sourceOrder';
import { fontePreferida, lembrarFonte } from '../utils/fontePreferida';
import { resolveVodSources } from '../utils/resolveVodSources';
import castService, { type CastMethod, type CastState } from '../services/castService';
import * as telemetria from '../services/telemetria';
import { episodiosDaTemporada, type EpisodioTmdb } from '../services/tmdbService';
import './MoviePlayer.css';
import './AvisoApp.css';
import { alternarTelaCheia, elementoEmTelaCheia, EVENTOS_TELA_CHEIA, sairDaTelaCheia, soltarOrientacao } from '../utils/telaCheia';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { CHAVE_UPSCALING, type ModoUpscaling } from '../telas/Ajustes';
import { audioInteligenteService } from '../services/audioInteligente';
import { IconeMaterial } from './IconeMaterial';
import { LogoCarregando } from './LogoCarregando';

interface MoviePlayerProps {
  movie: Movie | null;
  onBack: () => void;
  seriesInfo?: SeriesEpisodeInfo | null;
  onEpisodeChange?: (episode: Movie) => void;
  /** Player reduzido a um quadradinho flutuante (a página por trás continua usável). */
  mini?: boolean;
  /** Voltar do player: em vez de fechar, reduz ao quadradinho. Sem ele, voltar fecha. */
  onMinimize?: () => void;
  /** Quadradinho de volta para a tela inteira. */
  onExpand?: () => void;
}

/** Só séries lembram a fonte entre episódios; escolha explícita do modal vale primeiro. */
const serieDe = (filme?: Movie | null) => (filme?.type === 'series' ? filme.seriesName : undefined);
const fonteInicial = (lista: readonly { url: string; versao?: string }[], filme?: Movie | null) =>
  filme?.initialSourceUrl
    ? initialSourceIndex(lista, filme.initialSourceUrl)
    : fontePreferida(serieDe(filme), lista);

/** Guarda onde parou (e marca como assistido ao passar de 90%). Chamada ao sair e a cada 20 s tocando. */
function guardarPonto(video: HTMLVideoElement, movie: Movie): void {
  const tempo = video.currentTime;
  const duracao = video.duration;
  if (!Number.isFinite(tempo) || !Number.isFinite(duracao) || tempo <= 15 || duracao <= 0) return;
  const progresso = (tempo / duracao) * 100;
  // "segundos|duração": a ficha da série desenha a barra de cada episódio com isso.
  if (progresso < 95) localStorage.setItem(`movie-progress-${movie.id}`, `${tempo}|${duracao}`);
  else localStorage.removeItem(`movie-progress-${movie.id}`);
  if (movie.origem) registrarAndamento(movie.origem, movie.name, tempo, duracao, movie.seasonNumber, movie.episodeNumber);
  if (progresso >= 90) {
    const obra = movie.origem?.titulo || movie.seriesName || movie.name;
    marcarAssistido(obra, movie.seasonNumber, movie.episodeNumber, duracao);
  }
}

/** Pula para um ponto do vídeo; ignora valor não finito (duração ainda desconhecida em TV). */
/** Última seta lateral apertada (ms) e o último ponto bom do vídeo (para desfazer pulo da TV). */
let setaLateralEm = 0;
let pontoBom = 0;
/** A barra de progresso estava em foco quando a última seta lateral foi apertada. */
let barraEmFocoNaSeta = false;
function barraEmFoco(): boolean {
  const f = document.querySelector('.movie-player .dpad-focused');
  return !!f && f.classList.contains('progress-container');
}

function posicionar(video: HTMLVideoElement, segundos: number): void {
  if (!Number.isFinite(segundos)) return;
  video.currentTime = Math.max(0, segundos);
}

export const MoviePlayer = memo(function MoviePlayer({ movie, onBack, seriesInfo, onEpisodeChange, mini = false, onMinimize, onExpand }: MoviePlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  /** Geração da reprodução: qualquer callback antigo vira no-op ao trocar rápido de episódio/fonte. */
  const loadGenerationRef = useRef(0);
  /** Fontes já tentadas neste título: a troca automática nunca volta a uma que falhou. */
  const tentadasRef = useRef<{ fontes: unknown; set: Set<number> }>({ fontes: null, set: new Set() });
  /** A fonte atual já começou a tocar (o relógio muda de "não abriu" para "travou"). */
  const tocouRef = useRef(false);
  /** Endereço que o player principal abriu (a prévia da barra abre o mesmo). */
  const urlTocandoRef = useRef<{ url: string; hls: boolean } | null>(null);
  
  const [isPlaying, setIsPlaying] = useState(false);
  const [showNextEpisodeButton, setShowNextEpisodeButton] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(() => {
    const saved = localStorage.getItem('movie-volume');
    return saved ? parseFloat(saved) : 1;
  });
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [soNosApps, setSoNosApps] = useState(false);
  const [isProxyBlocked, setIsProxyBlocked] = useState(false);
  // Selecionar um endereço no aviso não deve reiniciar o player/fallback.
  const [fonteAviso, setFonteAviso] = useState<string | null>(null);
  /*
   * Qual das fontes do título está em uso.
   *
   * O catálogo entrega várias — idiomas diferentes e servidores diferentes — e
   * até aqui o player abria a primeira e pronto. Trocar exigia voltar à lista,
   * que é justamente o que não dá para fazer quando a tela mostra um aviso no
   * lugar do vídeo.
   */
  const [fonteIdx, setFonteIdx] = useState(() => fonteInicial(
    httpsFirst(movie?.sources?.length ? movie.sources : movie ? [{ url: movie.url }] : []),
    movie,
  ));
  /** Sobe a cada "Tentar novamente": recomeça a rodada automática de fontes do zero. */
  const [rodada, setRodada] = useState(0);
  const [showControls, setShowControls] = useState(true);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [showExternalMenu, setShowExternalMenu] = useState(false);
  const [showEpisodeMenu, setShowEpisodeMenu] = useState(false);
  const [episodeMenuSeason, setEpisodeMenuSeason] = useState<number | null>(null);
  const [drawerDetalhes, setDrawerDetalhes] = useState<Record<number, EpisodioTmdb>>({});

  useEffect(() => {
    if (!showEpisodeMenu || !movie?.tmdbId || !episodeMenuSeason) return;
    let cancelado = false;
    episodiosDaTemporada(movie.tmdbId, episodeMenuSeason)
      .then((lista) => {
        if (cancelado) return;
        const mapa: Record<number, EpisodioTmdb> = {};
        for (const ep of lista) mapa[ep.numero] = ep;
        setDrawerDetalhes(mapa);
      })
      .catch(() => {
        if (!cancelado) setDrawerDetalhes({});
      });
    return () => { cancelado = true; };
  }, [showEpisodeMenu, movie?.tmdbId, episodeMenuSeason]);
  const [isPiP, setIsPiP] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  /** Painel "Áudio, legendas e qualidade" dentro do filme. */
  const [showMidiaMenu, setShowMidiaMenu] = useState(false);
  const [skipTime, setSkipTime] = useState(() => {
    const saved = localStorage.getItem('movie-skip-time');
    return saved ? parseInt(saved) : 10;
  });
  const [brightness, setBrightness] = useState(100);
  const [upscaling, setUpscaling] = useLocalStorage<ModoUpscaling>(CHAVE_UPSCALING, 'off');

  useEffect(() => {
    const sync = () => {
      try {
        const raw = localStorage.getItem(CHAVE_UPSCALING);
        const val = raw ? JSON.parse(raw) : 'off';
        setUpscaling((val === 'hd' || val === '4k') ? val : 'off');
      } catch {
        setUpscaling('off');
      }
    };
    window.addEventListener('saimo-upscaling-mudou', sync);
    return () => {
      window.removeEventListener('saimo-upscaling-mudou', sync);
    };
  }, [setUpscaling]);

  const alterarUpscaling = (modo: ModoUpscaling) => {
    setUpscaling(modo);
    document.documentElement.dataset.upscaling = modo;
    window.dispatchEvent(new Event('saimo-upscaling-mudou'));
  };

  const [trechos, setTrechos] = useState<Trecho[]>([]);
  const [trechoPulado, setTrechoPulado] = useState<Trecho | null>(null);
  const modoTela = useModoTela();
  const [videoResolution, setVideoResolution] = useState<string | null>(null);
  const [qualityLevels, setQualityLevels] = useState<Array<{ id: number; label: string }>>([]);
  const [selectedQuality, setSelectedQuality] = useState(-1);
  const [audioTracks, setAudioTracks] = useState<Array<{ id: number; label: string }>>([]);
  const [selectedAudio, setSelectedAudio] = useState(-1);
  const [subtitleTracks, setSubtitleTracks] = useState<Array<{ id: number; label: string }>>([]);
  const [selectedSubtitle, setSelectedSubtitle] = useState(-1);
  // Legendas do OpenSubtitles (services/legendas.ts), à parte das que vêm no
  // próprio vídeo. A faixa é do elemento <video>, e as falas ficam na ref para
  // o ajuste de sincronia refazer as marcações sem baixar o arquivo de novo.
  const [legendasBase, setLegendasBase] = useState<LegendaOpcao[]>([]);
  const [legendaExt, setLegendaExt] = useState<string | null>(null);
  const [legendaAtraso, setLegendaAtraso] = useState(0);
  const [legendaMsg, setLegendaMsg] = useState<string | null>(null);
  const faixaExtRef = useRef<TextTrack | null>(null);
  const falasRef = useRef<Fala[]>([]);
  const legendaEscolhidaRef = useRef<string | null>(null);
  
  // Cast states
  const [castState, setCastState] = useState<CastState>({ isConnected: false, deviceName: null, method: null });
  const [showCastModal, setShowCastModal] = useState(false);
  const [castMessage, setCastMessage] = useState<string | null>(null);
  const [showExternalCastPlayers, setShowExternalCastPlayers] = useState(false);
  
  const controlsTimeoutRef = useRef<number | null>(null);

  // Formatar tempo (segundos -> HH:MM:SS ou MM:SS)
  const formatTime = useCallback((seconds: number): string => {
    if (isNaN(seconds) || seconds < 0) return '00:00';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    
    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }, []);

  /*
   * Endereço http não abre no site, e insistir só atrasa o aviso.
   *
   * O navegador recusa vídeo http dentro de uma página https, e o proxy, que
   * serviria de ponte, leva 403 desses servidores: eles recusam a faixa de IPs
   * da Cloudflare, onde o site mora. Foi medido em todas as fontes http do
   * catálogo, nenhuma passa — então o caminho é a aba separada, e ela aparece
   * de saída em vez de depois de um minuto de espera.
   */
  const fontesOriginais = useMemo(() => {
    if (!movie) return [];
    return httpsFirst(movie.sources?.length ? movie.sources : [{ url: movie.url }]);
  }, [movie]);

  const [resolvidas, setResolvidas] = useState<{ movie: Movie; sources: typeof fontesOriginais } | null>(null);
  const [debridResolvidos, setDebridResolvidos] = useState<Record<string, string>>({});
  const temAddonPendente = fontesOriginais.some((s) => s.url === 'addon-stream://pending');
  const resolverNoSite = !(globalThis as { __SAIMO_DESKTOP__?: boolean }).__SAIMO_DESKTOP__ || temAddonPendente;
  const resolvendo = !!movie && resolverNoSite && resolvidas?.movie !== movie;
  const fontes = useMemo(
    () =>
      (resolvidas?.movie === movie ? resolvidas!.sources : fontesOriginais).map((f) =>
        debridResolvidos[f.url]
          ? { ...f, url: debridResolvidos[f.url], debridResolvido: true, webReproduzivel: true, webAviso: 'Debrid' }
          : f,
      ),
    [resolvidas, movie, fontesOriginais, debridResolvidos],
  );
  const subtitlesDoStream = fontes[fonteIdx]?.subtitles;
  const legendasExt = useMemo(
    () => mesclarLegendasComStream(legendasBase, subtitlesDoStream),
    [legendasBase, subtitlesDoStream],
  );
  useEffect(() => {
    if (!movie || !resolverNoSite) return;
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => controller.abort(), 6000);
    setIsLoading(true);
    setError(null);
    setSoNosApps(false);
    resolveVodSources(fontesOriginais, controller.signal, movie).then(sources => {
      if (!active) return;
      setFonteIdx(fonteInicial(sources, movie));
      setResolvidas({ movie, sources });
      if (sources.length === 0) {
        setIsLoading(false);
        const ehSoApps = (sources as any).somenteApp || fontesOriginais.every(s => {
          try { return new URL(s.url).pathname === '/api/stream'; } catch { return false; }
        });
        if (ehSoApps) {
          setSoNosApps(true);
          setError('Este título só funciona nos aplicativos. No site ele não vai funcionar.');
        } else {
          setError('Este título ainda não está disponível em nenhuma fonte. Tente de novo mais tarde.');
        }
      }
    });
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [movie, fontesOriginais, resolverNoSite]);

  // Resolvido sem fonte nenhuma: nada a tocar (o aviso já está na tela).
  const semFonte = resolvidas?.movie === movie && resolvidas!.sources.length === 0;
  const urlAtiva = semFonte ? '' : (fontes[fonteIdx]?.url ?? movie?.url ?? '');
  // Extensão de captura detectada: muda a dependência do efeito de carga, a
  // limpeza destrói o hls.js e a trava (extensaoBloqueada) não deixa recomeçar.
  const [bloqueado, setBloqueado] = useState(() => extensaoBloqueada() !== null);
  useEffect(() => aoBloquearExtensao(() => setBloqueado(true)), []);
  const urlExterna = error && isProxyBlocked && fontes.some(fonte => fonte.url === fonteAviso)
    ? fonteAviso! : urlAtiva;
  // Só endereço http pode sair do site (nova aba, player externo, copiar):
  // o https nunca fica à mostra. Http o site não toca, então precisa abrir fora.
  const externaHttp = urlExterna.startsWith('http://');
  const fontesHttp = fontes.filter((fonte) => fonte.url.startsWith('http://'));
  useEffect(() => { setFonteAviso(null); }, [movie?.id, urlAtiva]);

  // Título novo recomeça pela fonte preferida, não pela que sobrou do anterior.
  useEffect(() => {
    // Em série, o episódio novo prefere a fonte que estava tocando (host, depois posição).
    setFonteIdx(fonteInicial(fontes, movie));
  }, [movie?.id, movie?.initialSourceUrl, fontes]); // eslint-disable-line react-hooks/exhaustive-deps

  // Desktop e TV são apps instalados: não têm a barreira de conteúdo misto da página https.
  const noDesktop = !(globalThis as { __SAIMO_DESKTOP__?: boolean }).__SAIMO_DESKTOP__ && !ehAppDaTv();
  // Com o proxy do servidor Ovion (só assinantes), http passa por ele na mesma origem https
  // e toca dentro do player: o aviso de página separada só sobra para o site sem servidor.
  const soHttp = noDesktop && !!urlAtiva && urlAtiva.startsWith('http://') && !proxyDeVideoLiberado();

  /** Fontes já tentadas neste título (zera quando a lista de fontes muda). */
  const tentadas = useCallback(() => {
    if (tentadasRef.current.fontes !== fontes) tentadasRef.current = { fontes, set: new Set() };
    return tentadasRef.current.set;
  }, [fontes]);

  /** Próxima fonte ainda não tentada, em volta a partir da atual; -1 quando todas já foram. */
  const proximaNaoTentada = useCallback((desde: number, aceita: (f: MovieSource) => boolean = () => true) => {
    const ja = tentadas();
    // Primeiro as fontes da mesma versão (dublado continua dublado); só depois as outras.
    const versao = fontes[desde]?.versao;
    for (const mesmaVersao of [true, false]) {
      for (let passo = 1; passo < fontes.length; passo++) {
        const i = (desde + passo) % fontes.length;
        if ((fontes[i]?.versao === versao) !== mesmaVersao) continue;
        if (!ja.has(i) && aceita(fontes[i])) return i;
      }
    }
    return -1;
  }, [fontes, tentadas]);

  // Troca automática: fonte que não abre (ou que trava no meio) cede lugar à próxima
  // sem aviso. O tempo é maior pelo proxy (um salto a mais) e maior ainda depois de
  // já ter tocado, para um engasgo de rede não trocar de fonte à toa. A posição
  // volta sozinha: o progresso é salvo ao trocar e lido pela fonte nova.
  useEffect(() => {
    if (resolvendo || !isLoading || error || fontes.length <= 1) return;
    const viaProxy = needsProxy(urlAtiva) && proxyDeVideoLiberado();
    const espera = tocouRef.current ? 20000 : viaProxy ? 15000 : 10000;
    const timeout = setTimeout(() => {
      const proxima = proximaNaoTentada(fonteIdx);
      if (proxima === -1) {
        // Todas já foram tentadas: a atual segue tentando, e o aviso mínimo aparece
        // só se ela também não abrir (o "playing" limpa o aviso se abrir depois).
        if (!tocouRef.current) {
          setIsLoading(false);
          setError('Não foi possível reproduzir este vídeo nas fontes disponíveis.');
        }
        return;
      }
      console.info(`fonte ${fonteIdx + 1} sem resposta em ${espera / 1000}s; trocando para a ${proxima + 1}`);
      setFonteIdx(proxima);
    }, espera);

    return () => clearTimeout(timeout);
  }, [resolvendo, isLoading, error, fonteIdx, fontes.length, urlAtiva, proximaNaoTentada]);

  // Carregar vídeo quando movie/fonte mudar.
  //
  // A regra central é "a última escolha vence": cada execução recebe uma
  // geração. Eventos HLS, fetches e callbacks do vídeo de uma geração anterior
  // são ignorados. Isso elimina o erro fantasma que aparecia ao clicar E2, E3,
  // E4 rapidamente e receber depois a falha atrasada do E2.
  useEffect(() => {
    if (resolvendo || !movie || !videoRef.current || !urlAtiva) return;

    const geracao = ++loadGenerationRef.current;
    // Vídeo novo (outro episódio ou outra fonte): o "ponto bom" e a última seta
    // eram do vídeo anterior. Sem zerar, o próximo episódio começava no minuto
    // em que o anterior estava (o desfazer-pulo da TV voltava para lá).
    pontoBom = 0;
    setaLateralEm = 0;
    barraEmFocoNaSeta = false;
    const atual = () => loadGenerationRef.current === geracao;
    const video = videoRef.current;
    tentadas().add(fonteIdx);
    tocouRef.current = false;
    const abortador = new AbortController();
    let hlsDaVez: Hls | null = null;
    let onLoadedMetadata: (() => void) | null = null;
    let erroNativoLigado = false;
    let tentouRecuperarMidia = false;

    const seguro = (acao: () => void) => {
      if (atual()) acao();
    };

    const salvarProgresso = () => guardarPonto(video, movie);

    const carregarProgresso = () => {
      if (!atual()) return;
      // Sem o ponto deste vídeo: o que veio de outro aparelho (Conta Ovion), pelo título.
      const salvo = parseFloat(localStorage.getItem(`movie-progress-${movie.id}`) || '')
        || posicaoDoAndamento(movie.origem, movie.seasonNumber, movie.episodeNumber);
      if (Number.isFinite(salvo) && salvo > 0 && Number.isFinite(video.duration) && salvo < video.duration - 5) {
        posicionar(video, salvo);
      }
    };

    // O efeito anterior já salvou seu progresso no cleanup. Agora é seguro
    // desmontar qualquer mídia que ainda tenha ficado presa ao elemento.
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    video.pause();
    video.removeAttribute('src');
    video.load();

    setIsLoading(true);
    setError(null);
    setIsProxyBlocked(false);
    setCurrentTime(0);
    setDuration(0);
    setBuffered(0);
    setIsPlaying(false);
    setShowNextEpisodeButton(false);
    setQualityLevels([]);
    setSelectedQuality(-1);
    setAudioTracks([]);
    setSelectedAudio(-1);
    setSubtitleTracks([]);
    setSelectedSubtitle(-1);

    localStorage.setItem('current-movie-id', movie.id);

    if (soHttp) {
      // Site sem o servidor Ovion (sem proxy): pula em silêncio para uma fonte https ainda
      // não tentada. O aviso de página separada é o último recurso, sem nenhuma outra.
      const proximaValida = proximaNaoTentada(fonteIdx, (f) => !f.url.startsWith('http://'));
      if (proximaValida !== -1) {
        setFonteIdx(proximaValida);
        return;
      }
      setIsLoading(false);
      setIsProxyBlocked(true);
      setError('Este vídeo só existe em http.');
      return () => {
        if (atual()) loadGenerationRef.current += 1;
        abortador.abort();
        salvarProgresso();
      };
    }

    const fonteObj = fontes[fonteIdx];
    const ehExternaAddon = Boolean(fonteObj?.addonId || fonteObj?.infoHash || fonteObj?.debridResolvido);
    if (fonteObj && isDebridPendingUrl(urlAtiva) && fonteObj.infoHash) {
      if (fonteObj.webAviso === 'Requer Debrid') {
        setError('Esta fonte torrent requer uma chave Debrid em Ajustes > Addons.');
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setError(null);
      let canceladoDebrid = false;
      void resolveDebridStream(fonteObj.infoHash, fonteObj.fileIdx, fonteObj.trackers, movie.name).then((res) => {
        if (canceladoDebrid) return;
        if (!res.ok || !res.url) {
          setIsLoading(false);
          setError(res.error || 'Não foi possível resolver este torrent no Debrid.');
          return;
        }
        setDebridResolvidos((prev) => ({ ...prev, [urlAtiva]: res.url! }));
      });
      return () => {
        canceladoDebrid = true;
      };
    }
    const url = ehExternaAddon ? urlAtiva : getProxiedUrl(urlAtiva);
    urlTocandoRef.current = { url, hls: isHls(urlAtiva) };
    const tituloMonitor = seriesInfo?.seriesName || movie.seriesName || movie.name;
    telemetria.comecou('vod', tituloMonitor, urlAtiva, 1);
    const abertura = { titulo: tituloMonitor, url: urlAtiva, desde: performance.now(), avisado: false, falhou: false };

    const avisarFalha = (detalhe: string) => {
      if (!atual() || abertura.falhou) return;
      abertura.falhou = true;
      telemetria.falhou('vod', abertura.titulo, abertura.url, 1, detalhe);
      if (!abertura.avisado) telemetria.caiu('vod', abertura.titulo, 1);
    };

    const tentarProximaFonte = (detalhe: string): boolean => {
      if (!atual()) return false;
      const proxima = proximaNaoTentada(fonteIdx);
      if (proxima === -1) return false;
      console.info(`fonte ${fonteIdx + 1} de ${fontes.length} falhou (${detalhe}); tentando a ${proxima + 1}`);
      // Falha de uma origem não derruba o título: tenta a próxima em silêncio.
      // Só a última fonte esgotada vira erro/telemetria de indisponibilidade.
      setError(null);
      setIsProxyBlocked(false);
      setIsLoading(true);
      setFonteIdx((indice) => indice === fonteIdx ? proxima : indice);
      return true;
    };

    const reproduzir = () => {
      if (!atual()) return;
      try {
        audioInteligenteService.conectar(video, 'filme');
      } catch {
        // Ignora falhas em navegadores sem suporte a Web Audio ou restrições de mídia
      }
      const promessa = video.play();
      if (promessa !== undefined) {
        promessa.catch((err) => {
          if (!atual()) return;
          console.warn('[MoviePlayer] Autoplay com som bloqueado pelo navegador, iniciando mudo:', err);
          video.muted = true;
          setIsMuted(true);
          video.play().then(() => {
            // Assim que o usuário clicar ou apertar qualquer tecla, restaura o áudio
            const desmutar = () => {
              video.muted = false;
              setIsMuted(false);
              window.removeEventListener('click', desmutar, true);
              window.removeEventListener('keydown', desmutar, true);
              window.removeEventListener('touchstart', desmutar, true);
            };
            window.addEventListener('click', desmutar, { once: true, capture: true });
            window.addEventListener('keydown', desmutar, { once: true, capture: true });
            window.addEventListener('touchstart', desmutar, { once: true, capture: true });
          }).catch(() => {
            /* interação manual continua disponível pela barra inferior */
          });
        });
      }
    };

    const handleGenericError = (event: Event) => {
      if (!atual()) return;
      const videoError = (event.currentTarget as HTMLVideoElement)?.error;
      const code = videoError?.code;
      if (tentarProximaFonte(`vídeo: código ${code ?? '?'}`)) return;

      setIsLoading(false);
      avisarFalha(`código ${code ?? '?'}`);
      let message = 'Não foi possível reproduzir este vídeo nas fontes disponíveis.';
      // Site sem proxy de vídeo (custo): fonte http ou .txt não abre aqui. Mostra o aviso de
      // página separada e do aplicativo, em vez de um erro genérico.
      if (!ehExternaAddon && needsProxy(urlAtiva) && !proxyDeVideoLiberado()) {
        setIsProxyBlocked(true);
        setError('Este vídeo não abre dentro do site.');
        return;
      }

      switch (code) {
        case 1: message = 'O carregamento foi cancelado.'; break;
        case 2: message = 'Erro de rede ao carregar as fontes disponíveis.'; break;
        case 3: message = 'O vídeo não pôde ser decodificado.'; break;
        case 4:
          // Pelo proxy, todas as fontes já foram tentadas: só o aviso mínimo, sem página separada.
          if (!ehExternaAddon && needsProxy(urlAtiva) && proxyDeVideoLiberado()) break;
          message = ehExternaAddon
            ? (fonteObj?.webAviso === 'Requer app nativo / CORS'
              ? 'Esta fonte de addon requer aplicativo nativo ou formato compatível (ex.: MKV/CORS).'
              : 'Não foi possível reproduzir esta fonte de addon no navegador. Tente outra fonte.')
            : 'Formato de vídeo não suportado ou endereço inválido.';
          break;
      }
      console.log('[MoviePlayer Error]', { code, message, url: urlAtiva, geracao });
      setError(message);
    };

    // Extensão de captura ativa (FlowPick): nada toca, o aviso cobre a tela.
    if (extensaoBloqueada()) return;

    if (isHls(urlAtiva) && Hls.isSupported()) {
      // Segmentos https que vieram pelo proxy tentam direto (ver segmentoDireto).
      const hls = new Hls({
        enableWorker: true,
        // Abre na melhor qualidade que a conexão aguenta e com buffer longo (ver qualidadeHls).
        ...configQualidade('vod'),
        fLoader: criarCarregadorDireto(),
      });
      hlsDaVez = hls;
      hlsRef.current = hls;
      hls.loadSource(url);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => seguro(() => {
        setQualityLevels(hls.levels.map((level, id) => ({
          id,
          label: level.height ? `${level.height}p` : `${Math.round(level.bitrate / 1000)} kbps`,
        })));
        // Qualidade escolhida à mão antes vale para os próximos filmes também.
        const preferido = nivelPreferido(hls.levels);
        if (preferido >= 0) {
          hls.currentLevel = preferido;
          setSelectedQuality(preferido);
        }
        setAudioTracks(hls.audioTracks.map((track, id) => ({
          id,
          label: track.name || track.lang || `Áudio ${id + 1}`,
        })));
        setSubtitleTracks(hls.subtitleTracks.map((track, id) => ({
          id,
          label: track.name || track.lang || `Legenda ${id + 1}`,
        })));
        setDuration(Number.isFinite(video.duration) ? video.duration : 0);
        setIsLoading(false);
        carregarProgresso();
        reproduzir();
      }));

      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => seguro(() => setSelectedAudio(data.id)));
      hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, (_event, data) => seguro(() => setSelectedSubtitle(data.id)));

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!atual() || !data.fatal) return;
        switch (data.type) {
          case Hls.ErrorTypes.NETWORK_ERROR:
            if (!tentarProximaFonte(`hls rede: ${data.details}`)) {
              avisarFalha(`hls rede: ${data.details}`);
              setIsLoading(false);
              setError('Erro de rede nas fontes disponíveis.');
            }
            break;
          case Hls.ErrorTypes.MEDIA_ERROR:
            if (!tentouRecuperarMidia) {
              tentouRecuperarMidia = true;
              hls.recoverMediaError();
            } else if (!tentarProximaFonte(`hls mídia: ${data.details}`)) {
              avisarFalha(`hls mídia: ${data.details}`);
              setIsLoading(false);
              setError('Erro de mídia nas fontes disponíveis.');
            }
            break;
          default:
            if (!tentarProximaFonte(`hls: ${data.details}`)) {
              avisarFalha(`hls: ${data.details}`);
              setError('Não foi possível reproduzir este vídeo nas fontes disponíveis.');
              setIsLoading(false);
            }
            break;
        }
      });
    } else {
      video.src = url;
      onLoadedMetadata = () => seguro(() => {
        setDuration(Number.isFinite(video.duration) ? video.duration : 0);
        setIsLoading(false);
        carregarProgresso();
        reproduzir();
      });
      video.addEventListener('loadedmetadata', onLoadedMetadata);
      video.addEventListener('error', handleGenericError);
      erroNativoLigado = true;
      if (video.readyState >= 1) {
        onLoadedMetadata();
      }
      video.load();
    }

    const handleWaiting = () => seguro(() => setIsLoading(true));
    const handlePlaying = () => seguro(() => {
      if (!abertura.avisado) {
        abertura.avisado = true;
        telemetria.tocou('vod', abertura.titulo, abertura.url, 1, performance.now() - abertura.desde);
        // A fonte que de fato abriu vira a preferida do próximo episódio da série.
        lembrarFonte(serieDe(movie), fontes, fonteIdx);
      }
      tocouRef.current = true;
      setError(null);
      setIsLoading(false);
      setIsPlaying(true);
    });
    const handleCanPlay = () => seguro(() => setIsLoading(false));

    video.addEventListener('waiting', handleWaiting);
    video.addEventListener('playing', handlePlaying);
    video.addEventListener('canplay', handleCanPlay);
    window.addEventListener('beforeunload', salvarProgresso);

    return () => {
      // Invalida antes de desmontar: eventos disparados por pause/load/destroy
      // durante a limpeza já não conseguem mexer no episódio novo.
      if (atual()) loadGenerationRef.current += 1;
      abortador.abort();
      telemetria.parou();
      salvarProgresso();
      if (localStorage.getItem('current-movie-id') === movie.id) {
        localStorage.removeItem('current-movie-id');
      }

      if (hlsDaVez) { lembrarBanda(hlsDaVez); hlsDaVez.destroy(); }
      if (hlsRef.current === hlsDaVez) hlsRef.current = null;
      if (onLoadedMetadata) video.removeEventListener('loadedmetadata', onLoadedMetadata);
      if (erroNativoLigado) video.removeEventListener('error', handleGenericError);
      video.removeEventListener('waiting', handleWaiting);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('canplay', handleCanPlay);
      window.removeEventListener('beforeunload', salvarProgresso);
    };
  }, [resolvendo, movie, soHttp, urlAtiva, fonteIdx, fontes, fontes.length, seriesInfo?.seriesName, bloqueado, rodada]); // eslint-disable-line react-hooks/exhaustive-deps


  const episodeIndex = useMemo(() => {
    if (!seriesInfo || !movie) return -1;
    return seriesInfo.episodes.findIndex((ep) => ep.id === movie.id);
  }, [seriesInfo, movie]);

  const previousEpisode = useMemo(() => {
    if (!seriesInfo || episodeIndex <= 0) return null;
    return seriesInfo.episodes[episodeIndex - 1] ?? null;
  }, [seriesInfo, episodeIndex]);

  const nextEpisode = useMemo(() => {
    if (!seriesInfo || episodeIndex < 0 || episodeIndex >= seriesInfo.episodes.length - 1) return null;
    return seriesInfo.episodes[episodeIndex + 1] ?? null;
  }, [seriesInfo, episodeIndex]);

  const episodiosPorTemporada = useMemo(() => {
    const mapa = new Map<number, Movie[]>();
    for (const episodio of seriesInfo?.episodes ?? []) {
      const numero = episodio.seasonNumber ?? 0;
      if (!mapa.has(numero)) mapa.set(numero, []);
      mapa.get(numero)!.push(episodio);
    }
    return [...mapa.entries()].sort(([a], [b]) => a - b);
  }, [seriesInfo]);

  useEffect(() => {
    if (!seriesInfo) {
      setShowEpisodeMenu(false);
      setEpisodeMenuSeason(null);
      return;
    }
    setEpisodeMenuSeason(movie?.seasonNumber ?? seriesInfo.currentSeason);
  }, [seriesInfo, movie?.seasonNumber]);

  // Atualizar tempo/buffer
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleTimeUpdate = () => {
      setCurrentTime(video.currentTime);
    };

    /*
     * A duração só existe depois que o vídeo carrega os metadados.
     *
     * Era aqui a barra parada: com HLS, a duração era lida no MANIFEST_PARSED
     * do hls.js, e nesse instante `video.duration` ainda é NaN — o manifesto
     * foi lido, mas o vídeo ainda não. A largura da barra é
     * `currentTime / duration`, e com duração zero ela fica em zero para
     * sempre, por mais que o tempo ande.
     *
     * Perguntar ao próprio elemento de vídeo, quando ele avisa que sabe,
     * funciona para HLS e para MP4 sem distinção.
     */
    const handleDuration = () => {
      const d = video.duration;
      setDuration(Number.isFinite(d) && d > 0 ? d : 0);
    };

    const handleProgress = () => {
      if (video.buffered.length > 0) {
        const bufferedEnd = video.buffered.end(video.buffered.length - 1);
        setBuffered((bufferedEnd / video.duration) * 100);
      }
    };

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleEnded = () => {
      setIsPlaying(false);
      if (movie) {
        localStorage.removeItem(`movie-progress-${movie.id}`);
        marcarAssistido(movie.origem?.titulo || movie.seriesName || movie.name, movie.seasonNumber, movie.episodeNumber, video.duration || 0);
      }
      // Mostra botão de próximo episódio quando o vídeo termina
      if (nextEpisode) {
        setShowNextEpisodeButton(true);
      }
    };

    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('loadedmetadata', handleDuration);
    video.addEventListener('durationchange', handleDuration);
    video.addEventListener('progress', handleProgress);
    handleDuration();
    video.addEventListener('play', handlePlay);
    video.addEventListener('pause', handlePause);
    video.addEventListener('ended', handleEnded);

    return () => {
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('loadedmetadata', handleDuration);
      video.removeEventListener('durationchange', handleDuration);
      video.removeEventListener('progress', handleProgress);
      video.removeEventListener('play', handlePlay);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('ended', handleEnded);
    };
  }, [movie, nextEpisode]);

  // Mudou o estilo da legenda nos Ajustes (ou aqui): a posição vale já para as falas em curso.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    posicionarFalas(video);
    return aoMudarEstiloDeLegenda(() => posicionarFalas(video));
  }, [movie, legendaExt]);

  // Tempo de tela (estatísticas) e o ponto guardado a cada 20 s: antes ele só
  // era guardado ao sair, e uma aba fechada à força perdia o lugar.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !movie) return;
    let ciclos = 0;
    const id = window.setInterval(() => {
      if (video.paused || video.ended || video.readyState < 3) return;
      somarTempo(5);
      ciclos += 1;
      if (ciclos % 4 === 0) guardarPonto(video, movie);
    }, 5000);
    // No celular e no tablet o app vai para o fundo (ou é fechado da lista de
    // apps) sem "beforeunload": guarda ao pausar, ao sair da frente e ao fechar.
    const guardar = () => guardarPonto(video, movie);
    const aoEsconder = () => { if (document.visibilityState === 'hidden') guardar(); };
    video.addEventListener('pause', guardar);
    video.addEventListener('seeked', guardar);
    document.addEventListener('visibilitychange', aoEsconder);
    window.addEventListener('pagehide', guardar);
    return () => {
      window.clearInterval(id);
      video.removeEventListener('pause', guardar);
      video.removeEventListener('seeked', guardar);
      document.removeEventListener('visibilitychange', aoEsconder);
      window.removeEventListener('pagehide', guardar);
    };
  }, [movie]);

  // Função para abrir em nova aba
  const openInNewTab = useCallback(() => {
    if (!movie || !urlExterna.startsWith('http://')) return;
    window.open(urlExterna, '_blank');
  }, [movie, urlExterna]);

  // Mostra botão de próximo episódio quando faltam 30 segundos
  useEffect(() => {
    if (!nextEpisode || !duration) return;
    
    // Sobe quando os créditos começam (TheIntroDB); sem marca, 30 s antes do fim.
    const creditos = inicioDosCreditos(trechos, duration) ?? (duration - 30);
    if (currentTime >= creditos && currentTime < duration) {
      setShowNextEpisodeButton(true);
    } else if (currentTime < creditos - 5) {
      setShowNextEpisodeButton(false);
    }
  }, [currentTime, duration, nextEpisode, trechos]);

  const trocarEpisodio = useCallback((episode: Movie | null) => {
    if (!episode || !onEpisodeChange) return;
    pontoBom = 0;
    setaLateralEm = 0;
    setShowEpisodeMenu(false);
    setShowNextEpisodeButton(false);
    onEpisodeChange(episode);
  }, [onEpisodeChange]);

  const handleNextEpisode = useCallback(() => trocarEpisodio(nextEpisode), [nextEpisode, trocarEpisodio]);
  const handlePreviousEpisode = useCallback(() => trocarEpisodio(previousEpisode), [previousEpisode, trocarEpisodio]);

  // Volume
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = isMuted;
    }
    localStorage.setItem('movie-volume', volume.toString());
  }, [volume, isMuted]);

  // Playback rate
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Auto-hide controls
  useEffect(() => {
    const resetControlsTimeout = () => {
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
      }
      setShowControls(true);
      
      if (isPlaying) {
        controlsTimeoutRef.current = window.setTimeout(() => {
          setShowControls(false);
          // TV: controles escondidos, o foco volta para a barra (setas = tempo).
          if (ehTv()) window.dispatchEvent(new CustomEvent('saimo-focar-barra'));
        }, ehTv() ? 5000 : 3000);
      }
    };

    const container = containerRef.current;
    if (container) {
      container.addEventListener('mousemove', resetControlsTimeout);
      container.addEventListener('touchstart', resetControlsTimeout);
    }
    // TV: qualquer tecla do controle mostra os controles.
    const naTv = ehTv();
    if (naTv) {
      window.addEventListener('keydown', resetControlsTimeout, true);
      window.addEventListener('saimo-mostrar-controles', resetControlsTimeout);
    }

    return () => {
      if (container) {
        container.removeEventListener('mousemove', resetControlsTimeout);
        container.removeEventListener('touchstart', resetControlsTimeout);
      }
      if (naTv) {
        window.removeEventListener('keydown', resetControlsTimeout, true);
        window.removeEventListener('saimo-mostrar-controles', resetControlsTimeout);
      }
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
      }
    };
  }, [isPlaying]);

  // Fullscreen
  useEffect(() => {
    const handleFullscreenChange = () => {
      const cheia = !!elementoEmTelaCheia();
      setIsFullscreen(cheia);
      // Saiu pelo voltar do sistema ou pelo gesto: solta a trava de paisagem.
      if (!cheia) soltarOrientacao();
    };

    EVENTOS_TELA_CHEIA.forEach((e) => document.addEventListener(e, handleFullscreenChange));
    return () => EVENTOS_TELA_CHEIA.forEach((e) => document.removeEventListener(e, handleFullscreenChange));
  }, []);

  // Picture-in-Picture
  useEffect(() => {
    const handlePiPChange = () => {
      setIsPiP(document.pictureInPictureElement === videoRef.current);
    };

    const video = videoRef.current;
    if (video) {
      video.addEventListener('enterpictureinpicture', handlePiPChange);
      video.addEventListener('leavepictureinpicture', handlePiPChange);
    }

    return () => {
      if (video) {
        video.removeEventListener('enterpictureinpicture', handlePiPChange);
        video.removeEventListener('leavepictureinpicture', handlePiPChange);
      }
    };
  }, []);

  // --- Legendas externas (OpenSubtitles) ---------------------------------
  const pintarFalas = useCallback((atraso: number) => {
    const video = videoRef.current;
    if (!video) return;
    let faixa = faixaExtRef.current;
    if (!faixa) {
      faixa = video.addTextTrack('subtitles', 'Legenda', 'pt');
      faixaExtRef.current = faixa;
    }
    const marcas = faixa.cues;
    if (marcas) for (let i = marcas.length - 1; i >= 0; i--) faixa.removeCue(marcas[i]);
    for (const fala of falasRef.current) {
      const fim = fala.fim + atraso;
      if (fim <= 0) continue;
      const cue = new VTTCue(Math.max(0, fala.inicio + atraso), fim, fala.texto);
      cue.snapToLines = true;
      cue.line = linhaDaLegenda();
      faixa.addCue(cue);
    }
    faixa.mode = 'showing';
  }, []);

  const escolherLegendaExterna = useCallback(async (opcao: LegendaOpcao | null, guardar = true) => {
    legendaEscolhidaRef.current = opcao?.id ?? null;
    if (!opcao) {
      falasRef.current = [];
      if (faixaExtRef.current) {
        const marcas = faixaExtRef.current.cues;
        if (marcas) for (let i = marcas.length - 1; i >= 0; i--) faixaExtRef.current.removeCue(marcas[i]);
        faixaExtRef.current.mode = 'disabled';
      }
      setLegendaExt(null);
      setLegendaMsg(null);
      if (guardar) guardarIdioma('');
      return;
    }
    setLegendaExt(opcao.id);
    setLegendaAtraso(0);
    setLegendaMsg('Baixando a legenda…');
    // Só uma legenda por vez: a do próprio vídeo, se estava ligada, sai.
    if (hlsRef.current) hlsRef.current.subtitleDisplay = false;
    setSelectedSubtitle(-1);
    try {
      const falas = await carregarLegenda(opcao);
      if (legendaEscolhidaRef.current !== opcao.id) return; // a pessoa já trocou
      falasRef.current = falas;
      pintarFalas(0);
      setLegendaMsg(falas.length ? null : 'Legenda vazia — tente outra versão.');
      if (guardar) guardarIdioma(opcao.idioma);
    } catch {
      if (legendaEscolhidaRef.current !== opcao.id) return;
      setLegendaExt(null);
      setLegendaMsg('Não foi possível baixar esta legenda. Tente outra versão.');
    }
  }, [pintarFalas]);

  // Título novo: busca a lista (uma consulta pequena) e, se a pessoa já tinha
  // escolhido um idioma antes, liga a primeira versão dele sozinho.
  useEffect(() => {
    let vivo = true;
    void escolherLegendaExterna(null, false);
    setLegendasBase([]);
    setLegendaAtraso(0);
    if (!movie) return;
    buscarLegendas(
      movie.tmdbId,
      movie.type === 'series',
      movie.seasonNumber ?? 0,
      movie.episodeNumber ?? 0,
      movie.imdbId,
      movie.addonMetaId,
    )
      .then((lista) => {
        if (!vivo) return;
        setLegendasBase(lista);
        const combinadas = mesclarLegendasComStream(lista, fontes[fonteIdx]?.subtitles);
        const idioma = idiomaGuardado();
        const primeira = idioma ? combinadas.find((l) => l.idioma === idioma) : undefined;
        if (primeira) void escolherLegendaExterna(primeira, false);
      });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movie, escolherLegendaExterna]);

  useEffect(() => {
    if (legendaExt && falasRef.current.length) pintarFalas(legendaAtraso);
  }, [legendaAtraso, legendaExt, pintarFalas]);

  // Abertura, recapitulação e créditos marcados no TheIntroDB, pelo id do
  // TMDB. Sem marca para o título, o botão não aparece.
  useEffect(() => {
    let vivo = true;
    buscarPulos(movie?.tmdbId, movie?.seasonNumber ?? 0, movie?.episodeNumber ?? 0)
      .then((t) => { if (vivo) setTrechos(t); });
    return () => { vivo = false; };
  }, [movie?.tmdbId, movie?.seasonNumber, movie?.episodeNumber]);
  const [trechoDispensado, setTrechoDispensado] = useState<Trecho | null>(null);
  const [trechoVisivelPorTempo, setTrechoVisivelPorTempo] = useState(true);
  const trechoRef = useRef<Trecho | null>(null);

  const trechoAtual = trechoEm(trechos, currentTime, duration);

  useEffect(() => {
    if (trechoAtual !== trechoRef.current) {
      trechoRef.current = trechoAtual;
      if (trechoAtual) setTrechoVisivelPorTempo(true);
    }
  }, [trechoAtual]);

  // Auto-esconde após 8 segundos se o usuário não tocar nos controles (evita ficar cobrindo o vídeo)
  useEffect(() => {
    if (!trechoAtual || trechoAtual === trechoPulado || trechoAtual === trechoDispensado) return;
    if (showControls) {
      setTrechoVisivelPorTempo(true);
      return;
    }
    const timer = setTimeout(() => {
      setTrechoVisivelPorTempo(false);
    }, 8000);
    return () => clearTimeout(timer);
  }, [trechoAtual, trechoPulado, trechoDispensado, showControls]);

  const showSkipIntro = !!trechoAtual &&
    trechoAtual !== trechoPulado &&
    trechoAtual !== trechoDispensado &&
    (trechoVisivelPorTempo || showControls);

  // Save skip time preference
  useEffect(() => {
    localStorage.setItem('movie-skip-time', skipTime.toString());
  }, [skipTime]);

  // Video resolution detection
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const updateResolution = () => {
      if (video.videoWidth && video.videoHeight) {
        const height = video.videoHeight;
        const label = height >= 2160 ? '4K'
          : height >= 1440 ? '2K'
          : height >= 1080 ? '1080p'
          : height >= 720 ? '720p'
          : height >= 480 ? '480p'
          : height >= 360 ? '360p'
          : `${height}p`;
        setVideoResolution(label);
      } else {
        setVideoResolution(null);
      }
    };

    // Update on loadedmetadata and resize events
    video.addEventListener('loadedmetadata', updateResolution);
    video.addEventListener('resize', updateResolution);
    
    // Also update periodically in case resolution changes during stream
    const interval = setInterval(updateResolution, 2000);
    
    // Initial check
    updateResolution();

    return () => {
      video.removeEventListener('loadedmetadata', updateResolution);
      video.removeEventListener('resize', updateResolution);
      clearInterval(interval);
    };
  }, [movie]);

  // Cast state listener
  useEffect(() => {
    const unsubscribe = castService.onStateChange((state) => {
      setCastState(state);
    });

    // Load initial state
    setCastState(castService.getState());

    return unsubscribe;
  }, []);

  // Callback functions - defined before keyboard shortcuts useEffect
  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, []);

  const seek = useCallback((seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    
    posicionar(video, Math.max(0, Math.min(video.duration, video.currentTime + seconds)));
  }, []);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    alternarTelaCheia(container, videoRef.current).catch(() => {
      // Navegador recusou (sem gesto do usuário, por exemplo): fica como está.
    });
  }, []);

  /*
   * Versões do título (dublado, legendado…). Cada versão vem numa fonte própria
   * do catálogo, então trocar o "áudio" aqui troca de fonte em silêncio,
   * voltando no mesmo ponto (o progresso é salvo ao trocar e lido pela nova).
   */
  const versoesDisponiveis = useMemo(() => {
    const mapa = new Map<string, number>();
    fontes.forEach((f, i) => { const v = f.versao ?? ''; if (!mapa.has(v)) mapa.set(v, i); });
    return mapa.size > 1 ? [...mapa.entries()].map(([versao, indice]) => ({ versao, indice })) : [];
  }, [fontes]);
  const versaoAtual = fontes[fonteIdx]?.versao ?? '';
  const rotuloVersao = (v: string) => (v === 'dub' ? 'Dublado' : v === 'leg' ? 'Legendado (áudio original)' : v ? v : 'Original');

  const escolherVersao = useCallback((versao: string) => {
    if (versao === (fontes[fonteIdx]?.versao ?? '')) return;
    const indice = fontes.findIndex((f) => (f.versao ?? '') === versao);
    if (indice < 0) return;
    const video = videoRef.current;
    if (video && movie) guardarPonto(video, movie);
    tentadasRef.current = { fontes, set: new Set() };
    setError(null);
    setIsLoading(true);
    setFonteIdx(indice);
  }, [fontes, fonteIdx, movie]);

  const escolherQualidade = useCallback((nivel: number) => {
    setSelectedQuality(nivel);
    const hls = hlsRef.current;
    if (hls) {
      hls.currentLevel = nivel;
      guardarQualidadePreferida(nivel >= 0 ? hls.levels[nivel]?.height ?? 0 : 0);
    }
  }, []);

  const escolherAudio = useCallback((faixa: number) => {
    setSelectedAudio(faixa);
    if (hlsRef.current) hlsRef.current.audioTrack = faixa;
  }, []);

  const escolherLegenda = useCallback((valor: string) => {
    if (valor.startsWith('ext:')) {
      const opcao = legendasExt.find((l) => `ext:${l.id}` === valor);
      if (opcao) void escolherLegendaExterna(opcao);
      return;
    }
    const faixa = Number(valor);
    void escolherLegendaExterna(null, faixa < 0);
    setSelectedSubtitle(faixa);
    if (hlsRef.current) {
      hlsRef.current.subtitleDisplay = faixa >= 0;
      hlsRef.current.subtitleTrack = faixa;
    }
  }, [legendasExt, escolherLegendaExterna]);

  /*
   * Voltar com o filme aberto reduz o player a um quadradinho que dá para
   * arrastar pela tela; ele só some ao fechar no X. Na TV (controle remoto)
   * e com erro na tela, voltar continua fechando.
   */
  const voltar = useCallback(() => {
    if (!onMinimize || error || ehTv()) { onBack(); return; }
    if (elementoEmTelaCheia()) void sairDaTelaCheia().catch(() => {});
    setShowSettingsMenu(false);
    setShowMidiaMenu(false);
    setShowEpisodeMenu(false);
    setShowExternalMenu(false);
    onMinimize();
  }, [onMinimize, onBack, error]);

  useEffect(() => {
    if (!mini) return;
    setShowSettingsMenu(false);
    setShowMidiaMenu(false);
    setShowEpisodeMenu(false);
    setShowExternalMenu(false);
    setShowCastModal(false);
  }, [mini]);

  /*
   * Saiu do app (outra aba, tela inicial do celular, outro programa) com o
   * filme tocando: ele continua num quadradinho do sistema (Picture-in-Picture).
   * - Chrome/Edge 134+: entram sozinhos pelo "enterpictureinpicture" da Media Session.
   * - App instalado (PWA) no Chrome e Safari: o atributo autopictureinpicture.
   * - Os demais: tenta ao esconder a página; se o navegador recusar, o som segue.
   * Pausado, nada acontece. Ao voltar para o app, o quadradinho do sistema fecha.
   */
  useEffect(() => {
    const video = videoRef.current;
    if (!video || ehTv()) return;
    type VideoComPip = HTMLVideoElement & {
      autoPictureInPicture?: boolean;
      webkitSetPresentationMode?: (modo: string) => void;
      webkitSupportsPresentationMode?: (modo: string) => boolean;
    };
    const v = video as VideoComPip;
    v.setAttribute('autopictureinpicture', '');
    try { v.autoPictureInPicture = true; } catch { /* sem suporte */ }
    let abertoPorNos = false;
    const entrarNoPip = () => {
      if (v.paused || v.ended || document.pictureInPictureElement === v) return;
      if (document.pictureInPictureEnabled && !v.disablePictureInPicture) {
        v.requestPictureInPicture().then(() => { abertoPorNos = true; }).catch(() => { /* navegador recusou */ });
      } else if (v.webkitSupportsPresentationMode?.('picture-in-picture')) {
        try { v.webkitSetPresentationMode?.('picture-in-picture'); abertoPorNos = true; } catch { /* idem */ }
      }
    };
    const aoMudarVisibilidade = () => {
      if (document.visibilityState === 'hidden') {
        entrarNoPip();
      } else if (abertoPorNos) {
        abertoPorNos = false;
        if (document.pictureInPictureElement === v) void document.exitPictureInPicture().catch(() => {});
        else if (v.webkitSetPresentationMode) { try { v.webkitSetPresentationMode('inline'); } catch { /* idem */ } }
      }
    };
    document.addEventListener('visibilitychange', aoMudarVisibilidade);
    const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;
    const acaoPip = 'enterpictureinpicture' as MediaSessionAction;
    try { ms?.setActionHandler(acaoPip, () => entrarNoPip()); } catch { /* ação não suportada */ }
    return () => {
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
      try { ms?.setActionHandler(acaoPip, null); } catch { /* idem */ }
    };
  }, []);

  // Picture-in-Picture toggle
  const togglePiP = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;

    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await video.requestPictureInPicture();
      }
    } catch (err) {
      console.error('PiP error:', err);
    }
  }, []);

  // Cast toggle
  const toggleCast = useCallback(async () => {
    // Se já está transmitindo, oferece parar
    if (castState.isConnected) {
      castService.stopCasting();
      setCastMessage('Transmissão encerrada');
      setTimeout(() => setCastMessage(null), 3000);
      return;
    }

    // Sempre mostra o modal com todas as opções
    setShowCastModal(true);
  }, [castState.isConnected]);

  const handleCastOption = useCallback(async (method: CastMethod) => {
    if (!movie) return;

    if (method === 'openExternal') {
      setShowExternalCastPlayers(true);
      return;
    }

    const result = await castService.cast(
      method,
      urlAtiva,
      movie.name,
      videoRef.current || undefined,
      undefined // movie image
    );

    setCastMessage(result.message);
    setTimeout(() => setCastMessage(null), 4000);
    
    if (result.success || method === 'copyLink' || method === 'share') {
      setShowCastModal(false);
    }
  }, [movie, urlAtiva]);

  const handleCastExternalPlayer = useCallback((playerUrl: string) => {
    castService.openInExternalPlayer(playerUrl);
    setCastMessage('Abrindo player externo...');
    setTimeout(() => setCastMessage(null), 3000);
    setShowExternalCastPlayers(false);
    setShowCastModal(false);
  }, []);

  // Pula até o fim do trecho marcado (abertura, recapitulação ou prévia).
  const skipIntro = useCallback(() => {
    const video = videoRef.current;
    if (!video || !trechoAtual || trechoAtual.fim == null) return;
    const destino = Math.min(Math.max(0, video.duration - 1), trechoAtual.fim);
    if (destino > video.currentTime) {
      posicionar(video, destino);
    }
    setTrechoPulado(trechoAtual);
  }, [trechoAtual]);

  // TV: o tempo só muda pelas setas com a BARRA em foco. Qualquer pulo logo
  // depois de uma seta lateral, com o foco em outro lugar (botões de baixo), é
  // desfeito, venha de onde vier (sistema da LG, ponteiro, o próprio app).
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !ehTv()) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.keyCode === 37 || e.keyCode === 39 || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        setaLateralEm = Date.now();
        barraEmFocoNaSeta = barraEmFoco();
      }
    };
    const aoAndar = () => { if (!video.seeking) pontoBom = video.currentTime; };
    const aoPular = () => {
      // Carregando (troca de episódio/fonte, retomada): não é pulo da TV.
      if (video.readyState < 2 || pontoBom === 0) return;
      if (Date.now() - setaLateralEm > 1500 && !setaRecente(1500)) return;
      if (barraEmFocoNaSeta) return;
      if (Math.abs(video.currentTime - pontoBom) < 2) return;
      video.currentTime = pontoBom;
    };
    window.addEventListener('keydown', aoTeclar, true);
    video.addEventListener('timeupdate', aoAndar);
    video.addEventListener('seeking', aoPular);
    return () => {
      window.removeEventListener('keydown', aoTeclar, true);
      video.removeEventListener('timeupdate', aoAndar);
      video.removeEventListener('seeking', aoPular);
    };
  });

  // TV: foco do player feito à mão (o genérico não pegava a barra fina na LG).
  // Seta para baixo foca primeiro na barra de progresso (setas: voltar/avançar);
  // outra seta para baixo vai aos botões (setas laterais só andam entre eles, sem mexer no vídeo);
  // seta para cima nos botões volta à barra de progresso.
  const { setFocus: focarDpad } = useDpad();
  useEffect(() => {
    if (!ehTv()) return;
    const barra = () => progressRef.current;
    const focoAtual = () => document.querySelector<HTMLElement>('.movie-player .dpad-focused');
    const botoesVisiveis = () => Array.from(document.querySelectorAll<HTMLElement>('.movie-player .controls-row .control-btn'))
      .filter((b) => b.getClientRects().length > 0 && window.getComputedStyle(b).display !== 'none');
    const primeiroBotao = () => botoesVisiveis()[0] ?? null;
    const botaoTopo = () => Array.from(document.querySelectorAll<HTMLElement>('.movie-player .controls-top [data-focusable="true"]'))
      .find((b) => b.getClientRects().length > 0) ?? null;
    const aoTeclar = (e: KeyboardEvent) => {
      const b = barra();
      if (!b) return;
      if (document.querySelector('.movie-player .cast-modal-overlay, .movie-player .episode-browser-backdrop, .movie-player .settings-dropdown, .movie-player .external-dropdown')) {
        return; // um menu aberto: o D-pad cuida
      }
      const foco = focoAtual();
      const semFoco = !foco;
      const noTopo = !!foco && !!foco.closest('.controls-top');
      const naBarra = foco === b;
      const nosBotoes = !!foco && !!foco.closest('.controls-row');
      if (!semFoco && !noTopo && !naBarra && !nosBotoes) return;
      const k = e.key === 'Left' ? 'ArrowLeft' : e.key === 'Right' ? 'ArrowRight' : e.key === 'Up' ? 'ArrowUp' : e.key === 'Down' ? 'ArrowDown' : e.key;
      const parar = () => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
      if (semFoco || noTopo) {
        if (k === 'ArrowDown') {
          parar();
          focarDpad(b);
          window.dispatchEvent(new CustomEvent('saimo-mostrar-controles'));
        } else if (semFoco && (k === 'ArrowLeft' || k === 'ArrowRight')) {
          parar();
          focarDpad(b);
          barraEmFocoNaSeta = true;
          const v = videoRef.current;
          if (v && Number.isFinite(v.duration)) {
            const novo = Math.max(0, Math.min(v.duration - 1, v.currentTime + (k === 'ArrowLeft' ? -10 : 10)));
            pontoBom = novo;
            posicionar(v, novo);
          }
          window.dispatchEvent(new CustomEvent('saimo-mostrar-controles'));
        }
      } else if (naBarra) {
        if (k === 'ArrowLeft' || k === 'ArrowRight') {
          parar();
          barraEmFocoNaSeta = true;
          const v = videoRef.current;
          if (v && Number.isFinite(v.duration)) {
            const novo = Math.max(0, Math.min(v.duration - 1, v.currentTime + (k === 'ArrowLeft' ? -10 : 10)));
            pontoBom = novo;
            posicionar(v, novo);
          }
          window.dispatchEvent(new CustomEvent('saimo-mostrar-controles'));
        } else if (k === 'ArrowDown') {
          const p = primeiroBotao();
          if (p) { parar(); focarDpad(p); window.dispatchEvent(new CustomEvent('saimo-mostrar-controles')); }
        } else if (k === 'ArrowUp') {
          const topo = botaoTopo();
          if (topo) { parar(); focarDpad(topo); window.dispatchEvent(new CustomEvent('saimo-mostrar-controles')); }
        }
      } else if (nosBotoes) {
        if (k === 'ArrowUp') {
          parar();
          focarDpad(b);
          window.dispatchEvent(new CustomEvent('saimo-mostrar-controles'));
        } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
          parar();
          barraEmFocoNaSeta = false;
          const lista = botoesVisiveis();
          const idx = foco ? lista.indexOf(foco) : -1;
          if (idx >= 0) {
            const prox = k === 'ArrowLeft' ? Math.max(0, idx - 1) : Math.min(lista.length - 1, idx + 1);
            focarDpad(lista[prox]);
          } else if (lista.length > 0) {
            focarDpad(lista[0]);
          }
          window.dispatchEvent(new CustomEvent('saimo-mostrar-controles'));
        }
      }
    };
    const aoEsconder = () => { focarDpad(null, false); };
    window.addEventListener('keydown', aoTeclar, true);
    window.addEventListener('saimo-focar-barra', aoEsconder);
    return () => {
      window.removeEventListener('keydown', aoTeclar, true);
      window.removeEventListener('saimo-focar-barra', aoEsconder);
    };
  }, [focarDpad]);

  useMediaSession({
    titulo: movie?.name,
    subtitulo: seriesInfo?.seriesName ?? 'Ovion',
    capa: movie?.origem?.capa || undefined,
    aoTocar: () => { void videoRef.current?.play(); },
    aoPausar: () => videoRef.current?.pause(),
    aoVoltar: () => seek(-10),
    aoAvancar: () => seek(10),
    aoProximo: nextEpisode ? handleNextEpisode : undefined,
    aoAnterior: previousEpisode ? handlePreviousEpisode : undefined,
  });

  /*
   * Arrastar e clicar na barra.
   *
   * Clicar só pausava: o container do player inteiro tem um `onClick` que
   * alterna play/pause, e o clique da barra subia até ele. O `stopPropagation`
   * abaixo é o que separa "mexer no controle" de "tocar no vídeo".
   *
   * E arrastar não existia — havia só um `onClick`. Com ponteiro capturado, o
   * dedo ou o mouse pode sair da barra durante o arraste sem soltar o controle,
   * que é como toda barra se comporta e o que a pessoa tenta fazer primeiro.
   */
  const [arrastando, setArrastando] = useState(false);
  /*
   * Prévia ao arrastar (ou passar o mouse) na barra: uma miniatura do ponto
   * mostrado. É um segundo <video>, mudo e pequeno, que abre o mesmo endereço
   * só quando a pessoa mexe na barra (na menor qualidade, quando é HLS). O
   * filme só pula para o ponto ao soltar, como nos apps de streaming.
   * Na TV (controle remoto) a barra continua andando de 10 em 10 s, sem prévia.
   */
  const posicaoDoEvento = useCallback((clientX: number) => {
    const progress = progressRef.current;
    if (!progress) return null;
    const rect = progress.getBoundingClientRect();
    if (rect.width <= 0) return null;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }, []);

  const irPara = useCallback((clientX: number) => {
    const video = videoRef.current;
    const fracao = posicaoDoEvento(clientX);
    if (!video || fracao == null) return;
    const total = video.duration;
    if (!Number.isFinite(total) || total <= 0) return;
    posicionar(video, fracao * total);
    setCurrentTime(video.currentTime);
  }, [posicaoDoEvento]);

  const [previa, setPrevia] = useState<{ fracao: number; tempo: number } | null>(null);
  const previaVideoRef = useRef<HTMLVideoElement>(null);
  /** O que aparece na prévia: o último quadro pronto (nunca fica preto enquanto o próximo carrega). */
  const previaCanvasRef = useRef<HTMLCanvasElement>(null);
  const previaCaixaRef = useRef<HTMLDivElement>(null);
  const previaHlsRef = useRef<Hls | null>(null);
  const previaFonteRef = useRef<string | null>(null);
  const previaOuvintesRef = useRef<AbortController | null>(null);
  const previaBuscaRef = useRef<{ buscando: boolean; alvo: number | null; desde: number; iniciou: boolean }>(
    { buscando: false, alvo: null, desde: 0, iniciou: false },
  );
  const comPrevia = !ehTv();

  const marcarPreviaCarregando = useCallback((sim: boolean) => {
    previaCaixaRef.current?.classList.toggle('carregando', sim);
  }, []);

  /** Copia o quadro atual de um vídeo para a prévia. Vídeo de outra origem também desenha (só não dá para ler os pixels). */
  const pintarPrevia = useCallback((origem: HTMLVideoElement | null): boolean => {
    const c = previaCanvasRef.current;
    if (!c || !origem || origem.readyState < 2 || !origem.videoWidth) return false;
    try {
      c.getContext('2d')?.drawImage(origem, 0, 0, c.width, c.height);
      return true;
    } catch {
      return false;
    }
  }, []);

  const desmontarPrevia = useCallback(() => {
    previaOuvintesRef.current?.abort();
    previaOuvintesRef.current = null;
    previaHlsRef.current?.destroy();
    previaHlsRef.current = null;
    previaFonteRef.current = null;
    previaBuscaRef.current = { buscando: false, alvo: null, desde: 0, iniciou: false };
    const v = previaVideoRef.current;
    if (v) { v.removeAttribute('src'); v.load(); }
  }, []);

  // Fonte trocada (ou player fechado): a prévia da anterior não serve mais.
  useEffect(() => desmontarPrevia, [urlAtiva, desmontarPrevia]);

  /** Pede o quadro de `tempo` ao vídeo da prévia; com uma busca em curso, guarda só o último pedido. */
  const buscarPrevia = useCallback((tempo: number) => {
    const v = previaVideoRef.current;
    if (!v) return;
    const estado = previaBuscaRef.current;
    const hls = previaHlsRef.current;
    if (hls && !estado.iniciou) {
      // A prévia HLS só começa a baixar aqui, já do ponto pedido (e na menor qualidade).
      estado.iniciou = true;
      hls.startLoad(tempo);
    }
    // Uma busca que não terminou em 4 s (rede caiu) não trava as próximas.
    if (v.readyState < 1 || (estado.buscando && performance.now() - estado.desde < 4000)) {
      estado.alvo = tempo;
      marcarPreviaCarregando(true);
      return;
    }
    estado.buscando = true;
    estado.desde = performance.now();
    estado.alvo = null;
    marcarPreviaCarregando(true);
    v.currentTime = tempo;
  }, [marcarPreviaCarregando]);

  const prepararPrevia = useCallback(() => {
    const v = previaVideoRef.current;
    const fonte = urlTocandoRef.current;
    if (!v || !fonte || previaFonteRef.current === fonte.url) return;
    desmontarPrevia();
    previaFonteRef.current = fonte.url;
    const ouvintes = new AbortController();
    previaOuvintesRef.current = ouvintes;
    const opcoes = { signal: ouvintes.signal };
    v.muted = true;
    const quadroPronto = () => {
      const estado = previaBuscaRef.current;
      estado.buscando = false;
      if (pintarPrevia(v)) marcarPreviaCarregando(estado.alvo != null);
      if (estado.alvo != null) buscarPrevia(estado.alvo);
    };
    v.addEventListener('seeked', () => {
      // O quadro pode ainda não estar decodificado no "seeked": espera o próximo quadro pintado.
      const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback;
      if (rvfc) {
        let feito = false;
        rvfc.call(v, () => { if (!feito) { feito = true; quadroPronto(); } });
        setTimeout(() => { if (!feito) { feito = true; quadroPronto(); } }, 250);
      } else {
        quadroPronto();
      }
    }, opcoes);
    v.addEventListener('loadedmetadata', () => {
      const alvo = previaBuscaRef.current.alvo;
      if (alvo != null) buscarPrevia(alvo);
    }, opcoes);
    v.addEventListener('error', () => {
      previaBuscaRef.current.buscando = false;
      marcarPreviaCarregando(false);
    }, opcoes);
    if (fonte.hls && Hls.isSupported()) {
      const h = new Hls({
        enableWorker: true,
        autoStartLoad: false,
        startLevel: 0,
        capLevelToPlayerSize: true,
        maxBufferLength: 2,
        maxMaxBufferLength: 4,
        backBufferLength: 0,
        fLoader: criarCarregadorDireto(),
      });
      previaHlsRef.current = h;
      h.on(Hls.Events.MANIFEST_PARSED, () => { h.currentLevel = 0; });
      h.loadSource(fonte.url);
      h.attachMedia(v);
    } else {
      v.preload = 'metadata';
      v.src = fonte.url;
      // iPhone/iPad não baixam nada de um vídeo que nunca tocou: um play mudo e
      // pausa na hora libera a busca de quadros.
      const ehIos = /iPad|iPhone|iPod/.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (ehIos) v.play().then(() => v.pause()).catch(() => { /* sem permissão: segue só com o tempo */ });
    }
  }, [desmontarPrevia, pintarPrevia, marcarPreviaCarregando, buscarPrevia]);

  // A prévia já fica pronta pouco depois de o filme começar: no primeiro arraste ela não começa do zero.
  useEffect(() => {
    if (!comPrevia || !isPlaying) return;
    const id = window.setTimeout(prepararPrevia, 2500);
    return () => window.clearTimeout(id);
  }, [comPrevia, isPlaying, urlAtiva, prepararPrevia]);

  const mostrarPrevia = useCallback((clientX: number) => {
    if (!comPrevia) return;
    const fracao = posicaoDoEvento(clientX);
    const total = videoRef.current?.duration ?? 0;
    if (fracao == null || !Number.isFinite(total) || total <= 0) return;
    const tempo = fracao * total;
    setPrevia((antes) => {
      // Primeira vez aberta: começa com o quadro que está na tela, não com preto.
      if (!antes && !previaBuscaRef.current.buscando) pintarPrevia(videoRef.current);
      return { fracao, tempo };
    });
    prepararPrevia();
    buscarPrevia(tempo);
  }, [comPrevia, posicaoDoEvento, prepararPrevia, buscarPrevia, pintarPrevia]);

  const aoPegarBarra = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setArrastando(true);
    // Com prévia, o filme só pula ao soltar; sem ela (TV), segue o dedo como antes.
    if (comPrevia) mostrarPrevia(e.clientX);
    else irPara(e.clientX);
  }, [irPara, comPrevia, mostrarPrevia]);

  // Tecla do controle durante um "arraste": a pessoa está no controle, não no ponteiro.
  useEffect(() => {
    if (!arrastando) return;
    const parar = () => { setArrastando(false); setPrevia(null); };
    window.addEventListener('keydown', parar, true);
    return () => window.removeEventListener('keydown', parar, true);
  }, [arrastando]);

  const aoArrastarBarra = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!arrastando) {
      // Mouse passando por cima (sem segurar): só a prévia.
      if (e.pointerType === 'mouse') mostrarPrevia(e.clientX);
      return;
    }
    // Só arrasta com o botão segurado. Na LG o "soltar" do Magic Remote às vezes
    // não chega (o ponteiro some ao usar as setas): o arraste ficava preso e
    // qualquer movimento do ponteiro levava o filme para a posição dele.
    if (!(e.buttons & 1)) {
      setArrastando(false);
      setPrevia(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }
    e.stopPropagation();
    if (comPrevia) mostrarPrevia(e.clientX);
    else irPara(e.clientX);
  }, [arrastando, irPara, comPrevia, mostrarPrevia]);

  const aoSoltarBarra = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!arrastando) return;
    e.stopPropagation();
    irPara(e.clientX);
    setArrastando(false);
    if (e.pointerType !== 'mouse') setPrevia(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, [arrastando, irPara]);

  /** Onde a bolinha fica: segurando a barra, ela acompanha o dedo/mouse; solta, segue o vídeo. */
  const posicaoBarra = arrastando && previa
    ? previa.fracao * 100
    : duration ? (currentTime / duration) * 100 : 0;

  const handleRetry = useCallback(() => {
    if (!movie) return;
    // Recomeça a troca automática do zero: todas as fontes voltam a valer.
    tentadasRef.current = { fontes, set: new Set() };
    setError(null);
    setIsProxyBlocked(false);
    setSoNosApps(false);
    setIsLoading(true);
    const inicial = fonteInicial(fontes, movie);
    if (inicial !== fonteIdx) setFonteIdx(inicial);
    else setRodada((r) => r + 1);
  }, [movie, fontes, fonteIdx]);

  // Abrir em player externo
  const openInExternalPlayer = useCallback((player: string) => {
    if (!movie || !urlExterna.startsWith('http://')) return;
    
    let url = '';
    switch (player) {
      case 'vlc':
        url = `vlc://${urlExterna}`;
        break;
      case 'mx':
        url = `intent:${urlExterna}#Intent;package=com.mxtech.videoplayer.ad;end`;
        break;
      case 'iina':
        url = `iina://open?url=${encodeURIComponent(urlExterna)}`;
        break;
      case 'potplayer':
        url = `potplayer://${urlExterna}`;
        break;
      case 'copy':
        navigator.clipboard.writeText(urlExterna).then(() => {
          // Feedback visual poderia ser adicionado aqui
        });
        return;
      case 'newtab':
        window.open(urlExterna, '_blank');
        return;
    }
    
    if (url) {
      window.location.href = url;
    }
  }, [movie, urlExterna]);

  if (!movie) {
    return (
      <div className="movie-player empty">
        <div className="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
          </svg>
          <h3>Selecione um filme ou série</h3>
          <p>Escolha algo para assistir no catálogo</p>
        </div>
      </div>
    );
  }

  return (
    <div 
      ref={containerRef}
      className={`movie-player ${isFullscreen ? 'fullscreen' : ''} ${showControls || isLoading || error ? '' : 'hide-cursor'}${mini ? ' mini' : ''}`}
      onClick={mini ? onExpand : togglePlay}
    >
      {mini && (
        <div
          className="mini-controles"
          // Toque fora dos botões abre o filme em tela inteira.
          onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onExpand?.(); }}
        >
          <button className="mini-btn" onClick={onExpand} title="Abrir em tela inteira" aria-label="Abrir em tela inteira">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
            </svg>
          </button>
          <button className="mini-btn mini-play" onClick={togglePlay} title={isPlaying ? 'Pausar' : 'Reproduzir'} aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}>
            {isPlaying ? (
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
            )}
          </button>
          <button className="mini-btn" onClick={onBack} title="Fechar o filme" aria-label="Fechar o filme">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
          {duration > 0 && (
            <div className="mini-progresso"><div style={{ width: `${(currentTime / duration) * 100}%` }} /></div>
          )}
        </div>
      )}
      {/* Video Container - com tamanho máximo fixo */}
      <div className="video-container" style={brightness !== 100 ? { filter: `brightness(${brightness}%)` } : undefined}>
        <video
          ref={videoRef}
          data-monitor="1"
          className={`movie-video ${classeDoModo(modoTela)}`}
          playsInline
          autoPlay
          onClick={(e) => e.stopPropagation()}
        />
      </div>

      {/* Skip Intro / Recap Button */}
      {showSkipIntro && trechoAtual && (
        <div
          className={`skip-intro-container ${showControls ? 'com-controles' : 'sem-controles'}`}
          onClick={(e) => e.stopPropagation()}
        >
          <button 
            className="skip-intro-btn" 
            onClick={(e) => { e.stopPropagation(); skipIntro(); }}
            data-focusable="true"
            data-nav-group="player-actions"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                skipIntro();
              }
            }}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
              <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/>
            </svg>
            {rotuloTrecho[trechoAtual.tipo] || 'Pular'}
          </button>
          <button
            className="skip-intro-close-btn"
            onClick={(e) => {
              e.stopPropagation();
              setTrechoDispensado(trechoAtual);
            }}
            title="Fechar aviso"
            aria-label="Fechar aviso"
          >
            ✕
          </button>
        </div>
      )}

      {/* Loading overlay */}
      {isLoading && (
        <div className="player-overlay loading" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <LogoCarregando src={movie?.logo} nome={movie?.name} />
          {/* A troca de fonte é automática (relógio acima): sem botão manual aqui. */}
          <span style={{ marginTop: '14px' }}>Carregando...</span>
        </div>
      )}

      {/* Error overlay */}
      {error && (
        <div className={`player-overlay error${isProxyBlocked ? ' aviso' : ''}`}
             onClick={(e) => e.stopPropagation()}>
          {isProxyBlocked ? (
            <>
              <svg className="aviso-icone" viewBox="0 0 24 24" fill="none"
                   stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                <polyline points="15 3 21 3 21 9" />
                <line x1="10" y1="14" x2="21" y2="3" />
              </svg>
              <h3>Este vídeo toca numa página separada</h3>
              <p className="aviso-texto">
                {urlExterna.startsWith('http://')
                  ? 'O endereço dele é http, e o navegador não deixa um vídeo assim tocar dentro de uma página segura. Fora daqui ele abre normalmente.'
                  : fontesHttp.length > 0
                    ? 'O servidor desta fonte não aceita o caminho que o site usa. Escolha abaixo uma fonte que abre numa página separada, ou use o aplicativo.'
                    : 'O servidor deste vídeo não aceita o caminho que o site usa. No aplicativo ele abre normalmente.'}
              </p>
              {externaHttp && <button
                className="aviso-botao"
                onClick={openInNewTab}
                data-focusable="true"
                data-nav-group="error-actions"
                autoFocus
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                  <polyline points="15 3 21 3 21 9" />
                  <line x1="10" y1="14" x2="21" y2="3" />
                </svg>
                Abrir numa página separada
              </button>}
              <div className="aviso-app">
                <div>
                  <strong>No aplicativo, isso nem aparece.</strong>
                  <span>
                    No Ovion para Windows, Mac, Android e TV Box o vídeo abre direto, em
                    qualquer fonte, sem essa volta — e os filmes em 4K tocam na maior resolução.
                  </span>
                </div>
                <a href={rota('/app')} className="aviso-app-botao" data-focusable="true">
                  Baixar o aplicativo
                </a>
              </div>

              {externaHttp && <>
              <div className="error-actions">
                <button
                  onClick={() => openInExternalPlayer('copy')}
                  data-focusable="true"
                  data-nav-group="error-actions"
                >
                  <IconeMaterial nome="copiar" /> Copiar endereço
                </button>
              </div>
              <div className="external-players" style={{ marginTop: 0 }}>
                <p>Ou abrir em player externo:</p>
                <div className="player-buttons">
                  <button
                    onClick={() => openInExternalPlayer('vlc')}
                    title="VLC Media Player"
                    data-focusable="true"
                    data-nav-group="external-players"
                  >
                    VLC
                  </button>
                  <button
                    onClick={() => openInExternalPlayer('iina')}
                    title="IINA (macOS)"
                    data-focusable="true"
                    data-nav-group="external-players"
                  >
                    IINA
                  </button>
                  <button
                    onClick={() => openInExternalPlayer('potplayer')}
                    title="PotPlayer"
                    data-focusable="true"
                    data-nav-group="external-players"
                  >
                    PotPlayer
                  </button>
                </div>
              </div>
              </>}
            </>
          ) : (
            <>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 8v4M12 16h.01" />
              </svg>
              <h3>{error}</h3>
              {soNosApps && (
                <div className="aviso-app" style={{ margin: '16px auto', maxWidth: '520px', textAlign: 'left' }}>
                  <div>
                    <strong>Disponível nos aplicativos do Ovion</strong>
                    <span>
                      Este título utiliza fontes que os navegadores bloqueiam. Nos aplicativos para TV Box, Celular, Windows e Mac ele abre normalmente.
                    </span>
                  </div>
                  <a href={rota('/app')} className="aviso-app-botao" data-focusable="true">
                    Baixar o aplicativo
                  </a>
                </div>
              )}
              <div className="error-actions">
                {soNosApps ? (
                  <button
                    onClick={onBack}
                    data-focusable="true"
                    data-nav-group="error-actions"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onBack();
                      }
                    }}
                  >
                    Voltar
                  </button>
                ) : (
                  <button
                    onClick={handleRetry}
                    data-focusable="true"
                    data-nav-group="error-actions"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleRetry();
                      }
                    }}
                  >
                    Tentar novamente
                  </button>
                )}
                {externaHttp && (
                <button
                  onClick={openInNewTab}
                  data-focusable="true"
                  data-nav-group="error-actions"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openInNewTab();
                    }
                  }}
                >
                  Abrir em nova aba
                </button>
                )}
              </div>
              {externaHttp && (<>
              <div className="external-players">
                <p>Abrir em player externo:</p>
                <div className="player-buttons">
                  <button
                    onClick={() => openInExternalPlayer('vlc')}
                    title="VLC Media Player"
                    data-focusable="true"
                    data-nav-group="external-players"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openInExternalPlayer('vlc');
                      }
                    }}
                  >
                    VLC
                  </button>
                  <button
                    onClick={() => openInExternalPlayer('iina')}
                    title="IINA (macOS)"
                    data-focusable="true"
                    data-nav-group="external-players"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openInExternalPlayer('iina');
                      }
                    }}
                  >
                    IINA
                  </button>
                  <button
                    onClick={() => openInExternalPlayer('potplayer')}
                    title="PotPlayer"
                    data-focusable="true"
                    data-nav-group="external-players"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openInExternalPlayer('potplayer');
                      }
                    }}
                  >
                    PotPlayer
                  </button>
                  <button
                    onClick={() => openInExternalPlayer('copy')}
                    title="Copiar URL"
                    data-focusable="true"
                    data-nav-group="external-players"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openInExternalPlayer('copy');
                      }
                    }}
                  >
                    <IconeMaterial nome="copiar" /> Copiar URL
                  </button>
                </div>
              </div>
              <p className="error-hint">
                <IconeMaterial nome="dica" /> Dica: Se o vídeo não carregar, abra em um player externo como VLC
              </p>
              </>)}
            </>
          )}
        </div>
      )}

      {showEpisodeMenu && seriesInfo && (
        <div className="episode-browser-backdrop" onClick={() => setShowEpisodeMenu(false)}>
          <aside className="episode-browser" onClick={(e) => e.stopPropagation()} aria-label="Escolher episódio">
            <header className="episode-browser-header">
              <div>
                <span>Episódios</span>
                <h3>{seriesInfo.seriesName}</h3>
              </div>
              <button onClick={() => setShowEpisodeMenu(false)} aria-label="Fechar episódios">×</button>
            </header>
            <nav className="episode-browser-seasons" aria-label="Temporadas">
              {episodiosPorTemporada.map(([numero, eps]) => (
                <button
                  key={numero}
                  className={episodeMenuSeason === numero ? 'active' : undefined}
                  onClick={() => setEpisodeMenuSeason(numero)}
                >
                  Temporada {numero} <small>{eps.length}</small>
                </button>
              ))}
            </nav>
            <div className="episode-browser-list">
              {(episodiosPorTemporada.find(([numero]) => numero === episodeMenuSeason)?.[1] ?? []).map((episodio) => {
                const ativo = episodio.id === movie.id;
                const num = episodio.episodeNumber ?? 0;
                const infoTmdb = drawerDetalhes[num];
                const tituloEp = infoTmdb?.nome ? `Episódio ${num}: ${infoTmdb.nome}` : `Episódio ${num || '?'}`;
                const duracaoEp = infoTmdb?.duracao ? `${infoTmdb.duracao} min · ` : '';
                return (
                  <button
                    key={episodio.id}
                    className={ativo ? 'active' : undefined}
                    onClick={() => trocarEpisodio(episodio)}
                    disabled={ativo}
                  >
                    {infoTmdb?.imagem ? (
                      <img src={infoTmdb.imagem} alt="" className="episode-browser-thumb" loading="lazy" />
                    ) : (
                      <span className="episode-browser-play">{ativo ? '●' : '▶'}</span>
                    )}
                    <span className="episode-browser-copy">
                      <strong>{tituloEp}</strong>
                      <small>{duracaoEp}{episodio.sources?.length ?? 1} fonte{(episodio.sources?.length ?? 1) === 1 ? '' : 's'}</small>
                    </span>
                    {ativo && <em>Reproduzindo</em>}
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      )}

      {/* Next Episode Overlay - Aparece nos últimos 30 segundos ou quando o vídeo termina */}
      {showNextEpisodeButton && nextEpisode && (
        <div className="next-episode-overlay" onClick={(e) => e.stopPropagation()}>
          <div className="next-episode-card">
            <div className="next-episode-info">
              <span className="next-label">Próximo episódio</span>
              <h4>{nextEpisode.name}</h4>
              <span className="next-episode-number">
                T{nextEpisode.seasonNumber ?? '?'} · E{nextEpisode.episodeNumber ?? '?'}
              </span>
            </div>
            <button 
              className="next-episode-btn" 
              onClick={handleNextEpisode}
              data-focusable="true"
              data-nav-group="next-episode"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleNextEpisode();
                }
              }}
            >
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/>
              </svg>
              <span>Reproduzir</span>
            </button>
            <button 
              className="next-dismiss-btn" 
              onClick={() => setShowNextEpisodeButton(false)}
              data-focusable="true"
              data-nav-group="next-episode"
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
                  e.preventDefault();
                  setShowNextEpisodeButton(false);
                }
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 6L6 18M6 6l12 12"/>
              </svg>
            </button>
          </div>
        </div>
      )}

      {/* Controls */}
      {/* Com erro na tela os controles ficam à vista: é por eles que se volta. */}
      <div className={`player-controls ${showControls || isLoading || error ? 'visible' : ''}${error ? ' com-erro' : ''}`} onClick={(e) => e.stopPropagation()}>
        {/* Top bar */}
        <div className="controls-top">
          <button 
            className="control-btn back-btn" 
            onClick={voltar} 
            title={onMinimize ? 'Voltar (o filme continua num quadradinho)' : 'Voltar (Esc)'}
            data-focusable="true"
            data-nav-group="player-top"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                voltar();
              }
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="movie-title-bar">
            <h2>{seriesInfo?.seriesName ?? movie.name}</h2>
            <span className="movie-category">
              {seriesInfo
                ? `Temporada ${movie.seasonNumber ?? seriesInfo.currentSeason} · Episódio ${movie.episodeNumber ?? seriesInfo.currentEpisode}`
                : movie.category}
            </span>
          </div>
          <div className="top-actions">
            {seriesInfo && (
              <button
                className={`control-btn episodes-menu-btn${showEpisodeMenu ? ' active' : ''}`}
                onClick={() => setShowEpisodeMenu((aberto) => !aberto)}
                title="Episódios (E)"
                data-focusable="true"
                data-nav-group="player-top"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M8 9h8M8 13h8M8 17h5" />
                </svg>
              </button>
            )}
            {/* Fora do site só vai endereço http (o https nunca fica à mostra). */}
            {urlAtiva.startsWith('http://') && (
            <div className="external-menu-wrapper">
              <button 
                className="control-btn" 
                onClick={() => setShowExternalMenu(!showExternalMenu)}
                title="Abrir em player externo"
                data-focusable="true"
                data-nav-group="player-top"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setShowExternalMenu(!showExternalMenu);
                  } else if (e.key === 'Escape' && showExternalMenu) {
                    e.preventDefault();
                    setShowExternalMenu(false);
                  }
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" />
                  <path d="M15 3h6v6M10 14L21 3" />
                </svg>
              </button>
              {showExternalMenu && (
                <div className="external-dropdown">
                  <button 
                    onClick={() => { openInExternalPlayer('vlc'); setShowExternalMenu(false); }}
                    data-focusable="true"
                    data-nav-group="external-menu"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openInExternalPlayer('vlc');
                        setShowExternalMenu(false);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setShowExternalMenu(false);
                      }
                    }}
                  >
                    <IconeMaterial nome="filme" /> VLC Player
                  </button>
                  <button 
                    onClick={() => { openInExternalPlayer('iina'); setShowExternalMenu(false); }}
                    data-focusable="true"
                    data-nav-group="external-menu"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openInExternalPlayer('iina');
                        setShowExternalMenu(false);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setShowExternalMenu(false);
                      }
                    }}
                  >
                    <IconeMaterial nome="camera" /> IINA (macOS)
                  </button>
                  <button 
                    onClick={() => { openInExternalPlayer('potplayer'); setShowExternalMenu(false); }}
                    data-focusable="true"
                    data-nav-group="external-menu"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openInExternalPlayer('potplayer');
                        setShowExternalMenu(false);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setShowExternalMenu(false);
                      }
                    }}
                  >
                    ▶️ PotPlayer
                  </button>
                  <button 
                    onClick={() => { openInExternalPlayer('newtab'); setShowExternalMenu(false); }}
                    data-focusable="true"
                    data-nav-group="external-menu"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openInExternalPlayer('newtab');
                        setShowExternalMenu(false);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setShowExternalMenu(false);
                      }
                    }}
                  >
                    <IconeMaterial nome="novaAba" /> Nova aba
                  </button>
                  <hr />
                  <button 
                    onClick={() => { openInExternalPlayer('copy'); setShowExternalMenu(false); }}
                    data-focusable="true"
                    data-nav-group="external-menu"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openInExternalPlayer('copy');
                        setShowExternalMenu(false);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setShowExternalMenu(false);
                      }
                    }}
                  >
                    <IconeMaterial nome="copiar" /> Copiar URL
                  </button>
                </div>
              )}
            </div>
            )}
          </div>
        </div>


        {/* Bottom bar */}
        <div className="controls-bottom" onClick={(e) => e.stopPropagation()}>
          {/* Progress bar */}
          <div
            className="progress-container"
            ref={progressRef}
            role="slider"
            aria-label="Progresso"
            // No controle remoto a barra recebe foco: só com ela em foco as setas
            // laterais voltam/avançam (nos botões elas só andam entre eles).
            tabIndex={0}
            data-focusable="true"
            data-nav-group="player-controls"
            data-setas-proprias="true"
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                e.stopPropagation();
                seek(e.key === 'ArrowLeft' ? -10 : 10);
              }
            }}
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            onPointerDown={aoPegarBarra}
            onPointerMove={aoArrastarBarra}
            onPointerUp={aoSoltarBarra}
            onPointerCancel={() => { setArrastando(false); setPrevia(null); }}
            onLostPointerCapture={() => setArrastando(false)}
            onPointerLeave={(e) => { if (!arrastando || e.pointerType === 'mouse') { if (!arrastando) setPrevia(null); } }}
            onClick={(e) => e.stopPropagation()}
          >
            {comPrevia && (
              <div
                ref={previaCaixaRef}
                className={`progress-previa${previa ? ' visivel' : ''}`}
                style={{ left: `clamp(84px, ${(previa?.fracao ?? 0) * 100}%, calc(100% - 84px))` }}
                aria-hidden="true"
              >
                {/* O vídeo da prévia fica por baixo, invisível: quem aparece é o último quadro pronto. */}
                <div className="progress-previa-quadro">
                  <video ref={previaVideoRef} className="progress-previa-video" muted playsInline disablePictureInPicture preload="none" />
                  <canvas ref={previaCanvasRef} className="progress-previa-canvas" width={320} height={180} />
                  <span className="progress-previa-girando" />
                </div>
                <span className="progress-previa-tempo">{formatTime(previa?.tempo ?? 0)}</span>
              </div>
            )}
            <div className="progress-buffered" style={{ width: `${buffered}%` }} />
            <div className="progress-played" style={{ width: `${posicaoBarra}%` }} />
            <div 
              className="progress-thumb" 
              style={{ left: `${posicaoBarra}%` }} 
            />
          </div>

          {/* Controls row */}
          <div className="controls-row">
            <div className="controls-left">
              {/* Play/Pause */}
              <button 
                className="control-btn" 
                onClick={togglePlay} 
                title={isPlaying ? 'Pausar (K)' : 'Reproduzir (K)'}
                data-focusable="true"
                data-nav-group="player-controls"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    togglePlay();
                  }
                }}
              >
                {isPlaying ? (
                  <svg viewBox="0 0 24 24" fill="currentColor">
                    <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                )}
              </button>

              {/* Rewind */}
              <button 
                className="control-btn" 
                onClick={() => seek(-skipTime)} 
                title={`Voltar ${skipTime}s (←)`}
                data-focusable="true"
                data-nav-group="player-controls"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    seek(-skipTime);
                  }
                }}
              >
                <svg viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"/>
                  <text x="12" y="15" fontSize="7" fill="currentColor" textAnchor="middle" fontWeight="bold">{skipTime}</text>
                </svg>
              </button>

              {/* Forward */}
              <button 
                className="control-btn" 
                onClick={() => seek(skipTime)} 
                title={`Avançar ${skipTime}s (→)`}
                data-focusable="true"
                data-nav-group="player-controls"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    seek(skipTime);
                  }
                }}
              >
                <svg viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8z"/>
                  <text x="12" y="15" fontSize="7" fill="currentColor" textAnchor="middle" fontWeight="bold">{skipTime}</text>
                </svg>
              </button>

              {/* Volume */}
              <div className="volume-control">
                <button 
                  className="control-btn" 
                  onClick={() => setIsMuted(m => !m)} 
                  title="Mudo (M)"
                  data-focusable="true"
                  data-nav-group="player-controls"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setIsMuted(m => !m);
                    }
                  }}
                >
                  {isMuted || volume === 0 ? (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M11 5L6 9H2v6h4l5 4V5z" />
                      <path d="M23 9l-6 6M17 9l6 6" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M11 5L6 9H2v6h4l5 4V5z" />
                      <path d="M19.07 4.93a10 10 0 010 14.14M15.54 8.46a5 5 0 010 7.07" />
                    </svg>
                  )}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    setVolume(parseFloat(e.target.value));
                    setIsMuted(false);
                  }}
                  className="volume-slider"
                  data-focusable="true"
                  data-nav-group="player-controls"
                />
              </div>

              {/* Time and Resolution */}
              <div className="time-resolution-display">
                <span className="time-display">
                  {formatTime(arrastando && previa ? previa.tempo : currentTime)} / {formatTime(duration)}
                </span>
                {videoResolution && (
                  <span className="video-resolution">
                    {videoResolution}
                    {upscaling === 'hd' ? ' · Upscale FHD' : upscaling === '4k' ? ' · Upscale 4K' : ''}
                  </span>
                )}
              </div>
            </div>

            <div className="controls-right">
              {/* Cast Button */}
              <button
                className={`control-btn cast-btn ${castState.isConnected ? 'active casting' : ''}`}
                onClick={toggleCast}
                title={castState.isConnected ? `Transmitindo para ${castState.deviceName}` : 'Transmitir (C)'}
                data-focusable="true"
                data-nav-group="player-controls"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleCast();
                  }
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M2 16.1A5 5 0 0 1 5.9 20M2 12.05A9 9 0 0 1 9.95 20M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" />
                  <circle cx="2" cy="20" r="2" fill="currentColor" />
                </svg>
              </button>

              {/* Previous Episode Button */}
              {previousEpisode && (
                <button
                  className="control-btn prev-ep-btn"
                  onClick={handlePreviousEpisode}
                  title="Episódio anterior (B)"
                  data-focusable="true"
                  data-nav-group="player-controls"
                >
                  <svg viewBox="0 0 24 24" fill="currentColor">
                    <path d="M18 6v12l-8.5-6L18 6zM6 6h2v12H6V6z"/>
                  </svg>
                </button>
              )}

              {/* Next Episode Button */}
              {nextEpisode && (
                <button 
                  className="control-btn next-ep-btn" 
                  onClick={handleNextEpisode} 
                  title="Próximo episódio (N)"
                  data-focusable="true"
                  data-nav-group="player-controls"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleNextEpisode();
                    }
                  }}
                >
                  <svg viewBox="0 0 24 24" fill="currentColor">
                    <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/>
                  </svg>
                </button>
              )}

              {/* Áudio, legendas e qualidade: tudo dentro do filme, num toque */}
              <div className="settings-menu-wrapper">
                <button
                  className={`control-btn midia-btn${showMidiaMenu ? ' active' : ''}`}
                  onClick={() => { setShowSettingsMenu(false); setShowMidiaMenu((v) => !v); }}
                  title="Áudio, legendas e qualidade"
                  aria-label="Áudio, legendas e qualidade"
                  data-focusable="true"
                  data-nav-group="player-controls"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="2" y="5" width="20" height="14" rx="2" />
                    <path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" />
                  </svg>
                  {(videoResolution || selectedQuality >= 0) && (
                    <span className="midia-btn-selo">
                      {selectedQuality >= 0 ? qualityLevels.find((q) => q.id === selectedQuality)?.label : videoResolution}
                    </span>
                  )}
                </button>
                {showMidiaMenu && (
                  <div className="settings-dropdown midia-dropdown" onClick={(e) => e.stopPropagation()}>
                    <div className="midia-coluna">
                      <h4>Qualidade</h4>
                      {qualityLevels.length > 1 ? (
                        <>
                          <button
                            className={`midia-opcao${selectedQuality === -1 ? ' ativa' : ''}`}
                            onClick={() => escolherQualidade(-1)}
                            data-focusable="true"
                            data-nav-group="midia-menu"
                          >
                            Automática{selectedQuality === -1 && videoResolution ? ` (${videoResolution})` : ''}
                          </button>
                          {[...qualityLevels].reverse().map((q) => (
                            <button
                              key={q.id}
                              className={`midia-opcao${selectedQuality === q.id ? ' ativa' : ''}`}
                              onClick={() => escolherQualidade(q.id)}
                              data-focusable="true"
                              data-nav-group="midia-menu"
                            >
                              {q.label}
                            </button>
                          ))}
                        </>
                      ) : (
                        <button className="midia-opcao ativa" disabled>
                          Original{videoResolution ? ` · ${videoResolution}` : ''}
                        </button>
                      )}
                    </div>

                    <div className="midia-coluna">
                      <h4>Áudio</h4>
                      {versoesDisponiveis.map(({ versao }) => (
                        <button
                          key={`v-${versao}`}
                          className={`midia-opcao${versaoAtual === versao ? ' ativa' : ''}`}
                          onClick={() => escolherVersao(versao)}
                          data-focusable="true"
                          data-nav-group="midia-menu"
                        >
                          {rotuloVersao(versao)}
                        </button>
                      ))}
                      {audioTracks.length > 1 && audioTracks.map((track) => (
                        <button
                          key={`a-${track.id}`}
                          className={`midia-opcao${selectedAudio === track.id ? ' ativa' : ''}`}
                          onClick={() => escolherAudio(track.id)}
                          data-focusable="true"
                          data-nav-group="midia-menu"
                        >
                          {track.label}
                        </button>
                      ))}
                      {!versoesDisponiveis.length && audioTracks.length <= 1 && (
                        <button className="midia-opcao ativa" disabled>
                          {audioTracks[0]?.label || rotuloVersao(versaoAtual)}
                        </button>
                      )}
                    </div>

                    <div className="midia-coluna">
                      <h4>Legendas</h4>
                      <button
                        className={`midia-opcao${!legendaExt && selectedSubtitle === -1 ? ' ativa' : ''}`}
                        onClick={() => escolherLegenda('-1')}
                        data-focusable="true"
                        data-nav-group="midia-menu"
                      >
                        Desligadas
                      </button>
                      {subtitleTracks.map((track) => (
                        <button
                          key={`s-${track.id}`}
                          className={`midia-opcao${!legendaExt && selectedSubtitle === track.id ? ' ativa' : ''}`}
                          onClick={() => escolherLegenda(String(track.id))}
                          data-focusable="true"
                          data-nav-group="midia-menu"
                        >
                          {track.label}
                        </button>
                      ))}
                      {legendasExt.map((l) => (
                        <button
                          key={`e-${l.id}`}
                          className={`midia-opcao${legendaExt === l.id ? ' ativa' : ''}`}
                          onClick={() => escolherLegenda(`ext:${l.id}`)}
                          data-focusable="true"
                          data-nav-group="midia-menu"
                        >
                          {l.rotulo}
                        </button>
                      ))}
                      {legendaMsg && <small className="legenda-msg">{legendaMsg}</small>}
                      {legendaExt && (
                        <div className="settings-section">
                          <label>Sincronia da legenda</label>
                          <select
                            value={legendaAtraso}
                            onChange={(e) => setLegendaAtraso(Number(e.target.value))}
                            data-focusable="true"
                            data-nav-group="midia-menu"
                          >
                            {Array.from({ length: 41 }, (_, i) => (i - 20) / 4).map((seg) => (
                              <option key={seg} value={seg}>
                                {seg === 0 ? 'Original' : `${seg > 0 ? 'Atrasar' : 'Adiantar'} ${Math.abs(seg).toString().replace('.', ',')} s`}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Settings Menu */}
              <div className="settings-menu-wrapper">
                <button 
                  className="control-btn" 
                  onClick={() => { setShowMidiaMenu(false); setShowSettingsMenu(!showSettingsMenu); }}
                  title="Configurações"
                  data-focusable="true"
                  data-nav-group="player-controls"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setShowSettingsMenu(!showSettingsMenu);
                    } else if (e.key === 'Escape' && showSettingsMenu) {
                      e.preventDefault();
                      setShowSettingsMenu(false);
                    }
                  }}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="3"/>
                    <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/>
                  </svg>
                </button>
                {showSettingsMenu && (
                  <div className="settings-dropdown" onClick={(e) => e.stopPropagation()}>
                    <div className="settings-section">
                      <label>Velocidade</label>
                      <select 
                        value={playbackRate}
                        onChange={(e) => setPlaybackRate(parseFloat(e.target.value))}
                        data-focusable="true"
                        data-nav-group="settings-menu"
                      >
                        <option value="0.25">0.25x</option>
                        <option value="0.5">0.5x</option>
                        <option value="0.75">0.75x</option>
                        <option value="1">Normal</option>
                        <option value="1.25">1.25x</option>
                        <option value="1.5">1.5x</option>
                        <option value="1.75">1.75x</option>
                        <option value="2">2x</option>
                        <option value="2.5">2.5x</option>
                        <option value="3">3x</option>
                      </select>
                    </div>
                    <div className="settings-section">
                      <label>Pular (segundos)</label>
                      <select 
                        value={skipTime}
                        onChange={(e) => setSkipTime(parseInt(e.target.value))}
                        data-focusable="true"
                        data-nav-group="settings-menu"
                      >
                        <option value="5">5s</option>
                        <option value="10">10s</option>
                        <option value="15">15s</option>
                        <option value="30">30s</option>
                        <option value="60">1 min</option>
                      </select>
                    </div>
                    <div className="settings-section">
                      <label>Proporção</label>
                      <select 
                        value={modoTela}
                        onChange={(e) => gravarModoTela(e.target.value as ModoTela)}
                        data-focusable="true"
                        data-nav-group="settings-menu"
                      >
                        <option value="ajustar">Ajustar (imagem inteira)</option>
                        <option value="zoom">Zoom (sem faixas)</option>
                        <option value="esticar">Esticar (preencher)</option>
                        <option value="16:9">16:9</option>
                        <option value="4:3">4:3</option>
                      </select>
                    </div>
                    <div className="settings-section">
                      <label>Super Resolução (Upscaling)</label>
                      <select
                        value={upscaling}
                        onChange={(e) => alterarUpscaling(e.target.value as ModoUpscaling)}
                        data-focusable="true"
                        data-nav-group="settings-menu"
                      >
                        <option value="off">Desligado</option>
                        <option value="hd">Nitidez HD (720p → Full HD)</option>
                        <option value="4k">Super Resolução Ultra (Full HD → 4K)</option>
                      </select>
                    </div>
                    <div className="settings-section">
                      <label>Brilho: {brightness}%</label>
                      <input
                        type="range"
                        min="50"
                        max="150"
                        value={brightness}
                        onChange={(e) => setBrightness(parseInt(e.target.value))}
                        className="settings-slider"
                        data-focusable="true"
                        data-nav-group="settings-menu"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Modo de tela: ajustar, zoom, esticar, 16:9, 4:3 */}
              <BotaoModoTela />

              {/* Picture-in-Picture */}
              {document.pictureInPictureEnabled && (
                <button 
                  className="control-btn" 
                  onClick={togglePiP} 
                  title="Picture-in-Picture"
                  data-focusable="true"
                  data-nav-group="player-controls"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      togglePiP();
                    }
                  }}
                >
                  {isPiP ? (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="2" y="4" width="20" height="14" rx="2"/>
                      <rect x="10" y="9" width="10" height="7" rx="1" fill="currentColor"/>
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="2" y="4" width="20" height="14" rx="2"/>
                      <rect x="11" y="10" width="8" height="6" rx="1"/>
                    </svg>
                  )}
                </button>
              )}

              {/* Playback speed indicator */}
              {playbackRate !== 1 && (
                <span className="speed-indicator">{playbackRate}x</span>
              )}

              {/* Fullscreen */}
              <button 
                className="control-btn" 
                onClick={toggleFullscreen} 
                title="Tela cheia (F)"
                data-focusable="true"
                data-nav-group="player-controls"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleFullscreen();
                  }
                }}
              >
                {isFullscreen ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M8 3v3a2 2 0 01-2 2H3M21 8h-3a2 2 0 01-2-2V3M3 16h3a2 2 0 012 2v3M16 21v-3a2 2 0 012-2h3" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M8 3H5a2 2 0 00-2 2v3M21 8V5a2 2 0 00-2-2h-3M3 16v3a2 2 0 002 2h3M16 21h3a2 2 0 002-2v-3" />
                  </svg>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Mensagem de cast */}
      {castMessage && (
        <div className="cast-message">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M2 16.1A5 5 0 0 1 5.9 20M2 12.05A9 9 0 0 1 9.95 20M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" />
            <circle cx="2" cy="20" r="2" fill="currentColor" />
          </svg>
          <span>{castMessage}</span>
        </div>
      )}

      {/* Indicador de transmissão ativa */}
      {castState.isConnected && (
        <div className="cast-active-indicator">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M2 16.1A5 5 0 0 1 5.9 20M2 12.05A9 9 0 0 1 9.95 20M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" />
            <circle cx="2" cy="20" r="2" fill="currentColor" />
          </svg>
          <span>Transmitindo para {castState.deviceName}</span>
          <button onClick={() => castService.stopCasting()}>Parar</button>
        </div>
      )}

      {/* Modal de Cast */}
      {showCastModal && (
        <div className="cast-modal-overlay" onClick={() => { setShowCastModal(false); setShowExternalCastPlayers(false); }}>
          <div className="cast-modal" onClick={(e) => e.stopPropagation()}>
            {!showExternalCastPlayers ? (
              <>
                <h3>Transmitir para dispositivo</h3>
                <p>Escolha como deseja transmitir "{movie?.name}"</p>
                
                <div className="cast-options">
                  {castService.getAvailableMethods(urlAtiva).map((method) => (
                    <button 
                      key={method.method}
                      className="cast-option" 
                      onClick={() => handleCastOption(method.method)}
                    >
                      {method.icon === 'chromecast' && (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M2 16.1A5 5 0 0 1 5.9 20M2 12.05A9 9 0 0 1 9.95 20M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" />
                          <circle cx="2" cy="20" r="2" fill="currentColor" />
                        </svg>
                      )}
                      {method.icon === 'airplay' && (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1" />
                          <polygon points="12 15 17 21 7 21 12 15" />
                        </svg>
                      )}
                      {method.icon === 'tv' && (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <rect x="2" y="3" width="20" height="14" rx="2" />
                          <path d="M8 21h8M12 17v4" />
                        </svg>
                      )}
                      {method.icon === 'share' && (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <circle cx="18" cy="5" r="3" />
                          <circle cx="6" cy="12" r="3" />
                          <circle cx="18" cy="19" r="3" />
                          <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                          <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                        </svg>
                      )}
                      {method.icon === 'copy' && (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </svg>
                      )}
                      {method.icon === 'external' && (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                          <polyline points="15 3 21 3 21 9" />
                          <line x1="10" y1="14" x2="21" y2="3" />
                        </svg>
                      )}
                      <span>{method.name}</span>
                      <small>{method.description}</small>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <h3>Abrir em player externo</h3>
                <p>Escolha um player para abrir o vídeo</p>
                
                <div className="cast-options external-players">
                  {movie && castService.getExternalPlayerLinks(urlAtiva).map((player) => (
                    <button 
                      key={player.name}
                      className="cast-option" 
                      onClick={() => handleCastExternalPlayer(player.url)}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <polygon points="5 3 19 12 5 21 5 3" />
                      </svg>
                      <span>{player.name}</span>
                      <small>{player.platforms.join(', ')}</small>
                    </button>
                  ))}
                  
                  <button 
                    className="cast-option copy-url"
                    onClick={() => handleCastOption('copyLink')}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                    <span>Copiar URL do stream</span>
                    <small>Para colar manualmente no player</small>
                  </button>
                </div>

                <button className="cast-modal-back" onClick={() => setShowExternalCastPlayers(false)}>
                  ← Voltar
                </button>
              </>
            )}

            <button className="cast-modal-close" onClick={() => { setShowCastModal(false); setShowExternalCastPlayers(false); }}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

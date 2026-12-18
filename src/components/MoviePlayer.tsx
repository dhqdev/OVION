import { ehTv, setaRecente } from '../plataforma/tv';
import { relatarErro } from '../plataforma/relatarErros';
import { IntervaloComercial } from './IntervaloComercial';
import { useIntervalos } from '../hooks/useIntervalos';
import { AbrirNaTv } from '../conta/AbrirNaTv';
import { AjustesDoPlayer } from './AjustesDoPlayer';
import { BotaoModoTela } from './BotaoModoTela';
import { QuadrosTv } from './QuadrosTv';
import { proximoPonto } from '../utils/passoDosQuadros';
import { ErroPlayer } from './ErroPlayer';
import { PlayerAlternativo } from './PlayerAlternativo';
import { fontesDeReserva, relatarFonte, reservasPermitidas, type FonteReserva, type PedidoDeFontes } from '../services/balancer';
import { useDpad } from '../contexts/dpadContexto';
import { useModoTela } from '../hooks/useModoTela';
import { classeDoModo, gravarModoTela } from '../utils/modoTela';
import { useRef, useEffect, useLayoutEffect, useState, useCallback, memo, useMemo } from 'react';
import { useMediaSession } from '../hooks/useMediaSession';
import { enviarAgora, chamarConta, CONTA_API } from '../conta/conta';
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
import { isHls, proxyBase, proxyDeVideoLiberado } from '../utils/streamUrl';
import { httpsFirst, initialSourceIndex } from '../utils/sourceOrder';
import { fontePreferida, lembrarFonte } from '../utils/fontePreferida';
import { resolveVodSources } from '../utils/resolveVodSources';
import castService, { type CastMethod, type CastState } from '../services/castService';
import { episodiosDaTemporada, type EpisodioTmdb } from '../services/tmdbService';
import './MoviePlayer.css';
import './AvisoApp.css';
import { alternarTelaCheia, elementoEmTelaCheia, EVENTOS_TELA_CHEIA, sairDaTelaCheia, soltarOrientacao } from '../utils/telaCheia';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { CHAVE_UPSCALING, EVENTO_UPSCALING, type ModoUpscaling } from '../plataforma/reproducao';
import { audioInteligenteService } from '../services/audioInteligente';
import { CuboCarregando } from './CuboCarregando';
import { PausaTv } from './PausaTv';
import { FimDoTitulo } from './FimDoTitulo';
import type { ItemPopular } from '../services/populares';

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
  /**
   * Fim do filme (ou da série, no último episódio): com ele, os créditos dão
   * lugar a sugestões. `tocar` = "Assistir" da principal; sem, abre a ficha.
   */
  aoSugestao?: (item: ItemPopular, tocar: boolean) => void;
  /** Entrou ou saiu da imagem sobre imagem (e se o vídeo segue tocando). */
  aoPip?: (ativo: boolean, tocando: boolean) => void;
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

/** Link do catálogo (conta para a saúde do servidor); addons e Debrid são da pessoa e não contam. */
const ehDoCatalogo = (f?: MovieSource) => !!f && !(f.addonId || f.infoHash || f.debridResolvido || f.url.startsWith('addon-'));

/** O que pedir ao balancer do servidor quando nenhum link do título abriu. */
function pedidoDeReserva(m: Movie): PedidoDeFontes {
  const serie = m.type === 'series';
  return {
    tipo: serie ? 'serie' : 'filme',
    tmdbId: m.tmdbId,
    imdbId: m.imdbId,
    temporada: serie ? m.seasonNumber : undefined,
    episodio: serie ? m.episodeNumber : undefined,
  };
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

/** Dá para pôr o vídeo num quadradinho do sistema (fora do app)? */
function pipDisponivel(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.pictureInPictureEnabled) return true;
  const v = document.createElement('video') as HTMLVideoElement & { webkitSupportsPresentationMode?: (m: string) => boolean };
  return typeof v.webkitSupportsPresentationMode === 'function' && v.webkitSupportsPresentationMode('picture-in-picture');
}

/** Celular e tablet: tela de toque, sem mouse. */
const CONSULTA_TOQUE = '(hover: none) and (pointer: coarse)';
function telaDeToque(): boolean {
  return typeof window !== 'undefined' && !ehTv() && typeof window.matchMedia === 'function'
    && window.matchMedia(CONSULTA_TOQUE).matches;
}

export const MoviePlayer = memo(function MoviePlayer({ movie, onBack, seriesInfo, onEpisodeChange, mini = false, onMinimize, onExpand, aoSugestao, aoPip }: MoviePlayerProps) {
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
  
  const [telegramArquivo, setTelegramArquivo] = useState<{ movieId: string; url: string } | null>(null);
  const telegramConsultaRef = useRef('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [showNextEpisodeButton, setShowNextEpisodeButton] = useState(false);
  /** O vídeo chegou ao fim (as sugestões ficam até a pessoa escolher ou sair). */
  const [terminou, setTerminou] = useState(false);
  /** "Ver os créditos": as sugestões saem até o vídeo acabar. */
  const [fimDispensado, setFimDispensado] = useState(false);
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
  // Plano grátis: intervalo comercial no meio do filme (quem assina não vê).
  const intervalos = useIntervalos(videoRef, movie?.id ? String(movie.id) : undefined, !!mini);
  // Falha do player vai para a aba Erros do painel (sem título nem endereço do vídeo).
  useEffect(() => { if (error) relatarErro('player', error, movie?.type === 'series' ? 'série' : 'filme'); }, [error, movie?.type]);
  const [soNosApps, setSoNosApps] = useState(false);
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
  const [skipTime, setSkipTime] = useState(() => {
    const saved = localStorage.getItem('movie-skip-time');
    return saved ? parseInt(saved) : 10;
  });
  const [brightness, setBrightness] = useState(100);
  /*
   * Celular e tablet (toque): toque duplo nas laterais volta ou avança o tempo de Ajustes do
   * vídeo > Avançar e voltar; voltar, play/pausa e avançar ficam no meio da tela, e saem da barra de baixo.
   */
  const [modoToque, setModoToque] = useState(telaDeToque);
  useEffect(() => {
    if (ehTv() || typeof window.matchMedia !== 'function') return;
    const consulta = window.matchMedia(CONSULTA_TOQUE);
    const mudar = () => setModoToque(telaDeToque());
    consulta.addEventListener?.('change', mudar);
    return () => consulta.removeEventListener?.('change', mudar);
  }, []);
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
    window.addEventListener(EVENTO_UPSCALING, sync);
    return () => {
      window.removeEventListener(EVENTO_UPSCALING, sync);
    };
  }, [setUpscaling]);

  const alterarUpscaling = (modo: ModoUpscaling) => {
    setUpscaling(modo);
    document.documentElement.dataset.upscaling = modo;
    window.dispatchEvent(new Event(EVENTO_UPSCALING));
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
  /** Dedo (ou mouse) segurando a barra de tempo: os controles não somem até soltar. */
  const segurandoBarraRef = useRef(false);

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

  // As https primeiro: http só abre pelo proxy do servidor.
  const fontesOriginais = useMemo(() => {
    if (!movie) return [];
    return httpsFirst(movie.sources?.length ? movie.sources : [{ url: movie.url }]);
  }, [movie]);

  const [resolvidas, setResolvidas] = useState<{ movie: Movie; sources: typeof fontesOriginais } | null>(null);
  const [debridResolvidos, setDebridResolvidos] = useState<Record<string, string>>({});
  const resolvendo = !!movie && resolvidas?.movie !== movie;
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
    if (!movie) return;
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
  }, [movie, fontesOriginais]);

  // Resolvido sem fonte nenhuma: nada a tocar (o aviso já está na tela).
  const semFonte = resolvidas?.movie === movie && resolvidas!.sources.length === 0;
  const urlOrigemAtiva = semFonte ? '' : (fontes[fonteIdx]?.url ?? movie?.url ?? '');
  const urlAtiva = telegramArquivo && telegramArquivo.movieId === movie?.id ? telegramArquivo.url : urlOrigemAtiva;
  const tocandoDoTelegram = urlAtiva !== urlOrigemAtiva;
  /** Títulos cujo vídeo do Telegram falhou nesta sessão: tocam pela origem, sem perguntar de novo. */
  const telegramFalhouRef = useRef<Set<string>>(new Set());
  /** O vídeo do Telegram não abriu: volta para a origem (sem contar falha dela nem trocar de fonte). */
  const voltarParaOrigem = useCallback((motivo: string) => {
    if (!movie) return;
    console.info(`[MoviePlayer] vídeo do Telegram falhou (${motivo}); tocando pela origem`);
    telegramFalhouRef.current.add(movie.id);
    setTelegramArquivo(null);
    setError(null);
    setIsLoading(true);
  }, [movie]);

  // Arquiva em segundo plano na primeira reprodução. Nas próximas, se o ID
  // já estiver no Telegram, troca a origem pelo gateway autenticado do OVION.
  // Addons/Debrid ficam fora: somente fontes do catálogo próprio entram no arquivo.
  // Filme aberto agora: a resposta do Telegram que chegar depois de trocar de filme é ignorada.
  const filmeAbertoRef = useRef(movie?.id);
  useEffect(() => {
    filmeAbertoRef.current = movie?.id;
    setTelegramArquivo(null);
    telegramConsultaRef.current = '';
  }, [movie?.id]);

  useEffect(() => {
    if (!movie || !urlOrigemAtiva || !proxyDeVideoLiberado()) return;
    const fonte = fontes[fonteIdx];
    if (!ehDoCatalogo(fonte)) return;
    const conteudoId = movie.tmdbId
      ? `tmdb:${movie.type}:${movie.tmdbId}${movie.type === 'series' ? `:s${movie.seasonNumber || 0}e${movie.episodeNumber || 0}` : ''}`
      : `ovion:${movie.id}`;
    const chaveConsulta = `${conteudoId}|${urlOrigemAtiva}`;
    if (telegramConsultaRef.current === chaveConsulta) return;
    telegramConsultaRef.current = chaveConsulta;
    const titulo = movie.type === 'series'
      ? `${movie.seriesName || movie.name} - T${movie.seasonNumber || 0}E${movie.episodeNumber || 0} - ${movie.name}`
      : movie.name;
    void chamarConta<{ arquivado: boolean; playbackUrl?: string }>('POST', '/api/telegram-media/resolve', {
      conteudoId,
      titulo,
      categoria: movie.type === 'series' ? 'Séries' : 'Filmes',
      origemUrl: urlOrigemAtiva,
      temporada: movie.seasonNumber || 0,
      episodio: movie.episodeNumber || 0,
    }).then((resultado) => {
      // Não dá para descartar a resposta quando o efeito roda de novo: ele roda de novo sempre que a
      // lista de fontes termina de carregar (ainda com a pergunta no ar), e a mesma pergunta não é
      // feita outra vez. Descartar aqui fazia o filme já arquivado nunca tocar pelo Telegram.
      if (filmeAbertoRef.current !== movie.id || !resultado.arquivado || !resultado.playbackUrl) return;
      if (telegramFalhouRef.current.has(movie.id)) return;
      setTelegramArquivo({ movieId: movie.id, url: new URL(resultado.playbackUrl, CONTA_API).toString() });
    }).catch(() => {
      // Telegram opcional: uma indisponibilidade nunca deve impedir a reprodução original.
      // Deixa perguntar de novo na próxima vez que o efeito rodar.
      if (telegramConsultaRef.current === chaveConsulta) telegramConsultaRef.current = '';
    });
  }, [movie, movie?.id, urlOrigemAtiva, fontes, fonteIdx]);
  // Extensão de captura detectada: muda a dependência do efeito de carga, a
  // limpeza destrói o hls.js e a trava (extensaoBloqueada) não deixa recomeçar.
  const [bloqueado, setBloqueado] = useState(() => extensaoBloqueada() !== null);
  useEffect(() => aoBloquearExtensao(() => setBloqueado(true)), []);
  // Título novo recomeça pela fonte preferida, não pela que sobrou do anterior.
  useEffect(() => {
    // Em série, o episódio novo prefere a fonte que estava tocando (host, depois posição).
    setFonteIdx(fonteInicial(fontes, movie));
  }, [movie?.id, movie?.initialSourceUrl, fontes]); // eslint-disable-line react-hooks/exhaustive-deps

  // Com o proxy do servidor Ovion (só assinantes), http passa por ele na mesma origem https
  // e toca dentro do player: o aviso de página separada só sobra para o site sem servidor.
  const soHttp = !!urlAtiva && urlAtiva.startsWith('http://') && !proxyDeVideoLiberado();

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
  const atualEhDoCatalogo = ehDoCatalogo(fontes[fonteIdx]);
  useEffect(() => {
    if (resolvendo || !isLoading || error || (fontes.length <= 1 && !tocandoDoTelegram)) return;
    const viaProxy = needsProxy(urlAtiva) && proxyDeVideoLiberado();
    const espera = tocouRef.current ? 20000 : viaProxy ? 15000 : 10000;
    const timeout = setTimeout(() => {
      if (tocandoDoTelegram) {
        if (!tocouRef.current) voltarParaOrigem(`sem resposta em ${espera / 1000}s`);
        return;
      }
      // Não abriu no tempo: o servidor do link conta uma falha (o placar é de todos os aparelhos).
      if (!tocouRef.current && atualEhDoCatalogo) {
        relatarFonte(urlAtiva, false, { motivo: `sem resposta em ${espera / 1000}s` });
      }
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
  }, [resolvendo, isLoading, error, fonteIdx, fontes.length, urlAtiva, proximaNaoTentada, atualEhDoCatalogo, tocandoDoTelegram, voltarParaOrigem]);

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
      // Primeiro o "onde parou" pelo título, que a Conta Ovion traz de outro aparelho
      // (assistiu mais na TV, o celular continua dali); sem ele, o ponto deste vídeo.
      const salvo = posicaoDoAndamento(movie.origem, movie.seasonNumber, movie.episodeNumber)
        || parseFloat(localStorage.getItem(`movie-progress-${movie.id}`) || '');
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
      void resolveDebridStream(fonteObj.infoHash, fonteObj.fileIdx, fonteObj.trackers, movie.name, fonteObj.addonId).then((res) => {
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
    // O vídeo do Telegram já vem do próprio OVION (com o login no cookie): proxy nenhum no meio.
    const url = ehExternaAddon || tocandoDoTelegram ? urlAtiva : getProxiedUrl(urlAtiva);
    urlTocandoRef.current = { url, hls: isHls(urlAtiva) };
    let jaTocou = false;
    const inicioCarga = Date.now();
    const contaParaSaude = !ehExternaAddon && ehDoCatalogo(fonteObj);

    const tentarProximaFonte = (detalhe: string, contar = true): boolean => {
      if (!atual()) return false;
      // Quem falhou foi o vídeo do Telegram, não a fonte: volta para ela.
      if (tocandoDoTelegram) {
        voltarParaOrigem(detalhe);
        return true;
      }
      if (contar && contaParaSaude && !jaTocou) relatarFonte(urlAtiva, false, { motivo: detalhe });
      const proxima = proximaNaoTentada(fonteIdx);
      if (proxima === -1) return false;
      console.info(`fonte ${fonteIdx + 1} de ${fontes.length} falhou (${detalhe}); tentando a ${proxima + 1}`);
      // Falha de uma origem não derruba o título: tenta a próxima em silêncio.
      // Só a última fonte esgotada vira erro.
      setError(null);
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
      // Código 1 é carregamento cancelado aqui mesmo: não é culpa do servidor.
      if (tentarProximaFonte(`vídeo: código ${code ?? '?'}`, code !== 1)) return;

      setIsLoading(false);
      let message = 'Não foi possível reproduzir este vídeo nas fontes disponíveis.';
      // Site sem proxy de vídeo (custo): fonte http ou .txt não abre aqui. Mostra o aviso de
      // página separada e do aplicativo, em vez de um erro genérico.
      if (!ehExternaAddon && needsProxy(urlAtiva) && !proxyDeVideoLiberado()) {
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
              setIsLoading(false);
              setError('Erro de rede nas fontes disponíveis.');
            }
            break;
          case Hls.ErrorTypes.MEDIA_ERROR:
            if (!tentouRecuperarMidia) {
              tentouRecuperarMidia = true;
              hls.recoverMediaError();
            } else if (!tentarProximaFonte(`hls mídia: ${data.details}`)) {
              setIsLoading(false);
              setError('Erro de mídia nas fontes disponíveis.');
            }
            break;
          default:
            if (!tentarProximaFonte(`hls: ${data.details}`)) {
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
      if (!jaTocou) {
        jaTocou = true;
        // A fonte que de fato abriu vira a preferida do próximo episódio da série.
        lembrarFonte(serieDe(movie), fontes, fonteIdx);
        if (contaParaSaude) relatarFonte(urlAtiva, true, { ms: Date.now() - inicioCarga });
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
      salvarProgresso();
      // Fechou o player: o ponto vai já para a conta (o outro aparelho continua dali).
      enviarAgora();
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

    const handlePlay = () => { setIsPlaying(true); setTerminou(false); };
    const handlePause = () => setIsPlaying(false);
    const handleEnded = () => {
      setIsPlaying(false);
      setTerminou(true);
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
    const pausou = () => { guardar(); enviarAgora(); };
    const aoEsconder = () => { if (document.visibilityState === 'hidden') guardar(); };
    video.addEventListener('pause', pausou);
    video.addEventListener('seeked', guardar);
    document.addEventListener('visibilitychange', aoEsconder);
    window.addEventListener('pagehide', guardar);
    return () => {
      window.clearInterval(id);
      video.removeEventListener('pause', pausou);
      video.removeEventListener('seeked', guardar);
      document.removeEventListener('visibilitychange', aoEsconder);
      window.removeEventListener('pagehide', guardar);
    };
  }, [movie]);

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

  // Fim do filme: as sugestões sobem nos créditos (marca do TheIntroDB; sem
  // marca, 30 s antes do fim) e ficam quando o vídeo acaba. Série com próximo
  // episódio continua com o "Próximo episódio".
  const temFim = !!aoSugestao && !mini && !nextEpisode && !!movie && duration > 0;
  const inicioDoFim = duration > 0 ? (inicioDosCreditos(trechos, duration) ?? Math.max(0, duration - 30)) : Infinity;
  const nosCreditos = temFim && !terminou && currentTime >= inicioDoFim && currentTime < duration;
  const mostrarFim = temFim && (terminou || (nosCreditos && !fimDispensado));
  // Monta escondido uns minutos antes, para as sugestões e as imagens já estarem prontas.
  const montarFim = temFim && (terminou || currentTime >= inicioDoFim - 180);
  useEffect(() => {
    // Voltou para antes dos créditos: na próxima vez as sugestões sobem de novo.
    if (fimDispensado && currentTime < inicioDoFim - 5) setFimDispensado(false);
  }, [currentTime, inicioDoFim, fimDispensado]);
  const sugerir = useCallback((item: ItemPopular, tocar: boolean) => {
    const v = videoRef.current;
    if (v && movie) guardarPonto(v, movie);
    v?.pause();
    aoSugestao?.(item, tocar);
  }, [aoSugestao, movie]);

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
          if (segurandoBarraRef.current) return;
          setShowControls(false);
          // TV: controles escondidos, o foco volta para a barra (setas = tempo). Com um menu aberto
          // por cima (ajustes, episódios, transmitir), o foco fica nele.
          if (ehTv() && !document.querySelector('.movie-player .cast-modal-overlay, .movie-player .episode-browser-backdrop, .movie-player .pa-fundo')) {
            window.dispatchEvent(new CustomEvent('saimo-focar-barra'));
          }
        }, ehTv() ? 5000 : 3000);
      }
    };

    // Pausou ou voltou a tocar (clique na tela, tecla, botão): os controles
    // aparecem e, tocando, somem sozinhos depois, sem precisar mexer o mouse.
    resetControlsTimeout();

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

  // Picture-in-Picture: com a janelinha aberta, o player grande sai da frente (o App esconde ele);
  // ao sair dela, o App decide se volta (estava tocando) ou fica no quadradinho (pausado).
  const aoPipRef = useRef(aoPip);
  useEffect(() => { aoPipRef.current = aoPip; }, [aoPip]);
  useEffect(() => {
    const handlePiPChange = () => {
      const v = videoRef.current;
      const ativo = !!v && document.pictureInPictureElement === v;
      setIsPiP(ativo);
      aoPipRef.current?.(ativo, !!v && !v.paused);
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
  /*
   * Sinal no meio da tela ao pausar, continuar ou pular pelo teclado: aparece e some
   * sozinho (como nos apps de vídeo). Na TV a pausa já tem a faixa própria (PausaTv).
   */
  const [sinal, setSinal] = useState<{ tipo: 'play' | 'pause' | 'volta' | 'avanca'; texto?: string; n: number } | null>(null);
  const sinalTimer = useRef(0);
  const mostrarSinal = useCallback((tipo: 'play' | 'pause' | 'volta' | 'avanca', texto?: string) => {
    if (ehTv()) return;
    window.clearTimeout(sinalTimer.current);
    setSinal((s) => ({ tipo, texto, n: (s?.n ?? 0) + 1 }));
    sinalTimer.current = window.setTimeout(() => setSinal(null), 800);
  }, []);
  useEffect(() => () => window.clearTimeout(sinalTimer.current), []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    // No toque, o play/pausa já mora no meio da tela: sem o sinal por cima dele.
    if (video.paused) {
      video.play().catch(() => {});
      if (!modoToque) mostrarSinal('play');
    } else {
      video.pause();
      if (!modoToque) mostrarSinal('pause');
    }
  }, [mostrarSinal, modoToque]);

  /*
   * Clique na tela (fora dos botões) pausa e, de novo, retoma. No toque, com os
   * controles escondidos, o primeiro toque só mostra os controles (como nos apps
   * de vídeo); com eles à vista, o toque pausa ou retoma.
   */
  const controlesVisiveisRef = useRef(showControls);
  useEffect(() => { controlesVisiveisRef.current = showControls; }, [showControls]);
  const toqueSoMostraRef = useRef(false);
  /** Onde e com o quê (dedo, mouse, caneta) a tela foi apertada por último. */
  const apertoRef = useRef<{ x: number; tipo: string }>({ x: 0, tipo: 'mouse' });
  const aoApertarTela = useCallback((e: React.PointerEvent) => {
    toqueSoMostraRef.current = e.pointerType === 'touch' && !controlesVisiveisRef.current;
    apertoRef.current = { x: e.clientX, tipo: e.pointerType };
  }, []);

  const seek = useCallback((seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    
    posicionar(video, Math.max(0, Math.min(video.duration, video.currentTime + seconds)));
  }, []);

  const skipTimeRef = useRef(skipTime);
  useEffect(() => { skipTimeRef.current = skipTime; }, [skipTime]);

  const esconderControles = useCallback(() => {
    if (segurandoBarraRef.current) return;
    if (controlsTimeoutRef.current) { clearTimeout(controlsTimeoutRef.current); controlsTimeoutRef.current = null; }
    setShowControls(false);
  }, []);

  /*
   * Toque na tela (celular e tablet), como nos apps de streaming:
   * - um toque mostra ou esconde os controles (o play/pausa fica no meio da tela);
   * - dois toques rápidos no lado esquerdo voltam, no direito avançam o tempo escolhido.
   *   Continuar tocando no mesmo lado soma mais (10 s, 20 s, 30 s…).
   * Nas laterais o toque único espera um instante para saber se vem o segundo.
   */
  const toquesRef = useRef<{ lado: 'esq' | 'dir' | 'meio'; quando: number; serie: boolean; total: number; escondidos: boolean } | null>(null);
  const toqueUnicoTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(toqueUnicoTimer.current), []);
  const aoTocarTela = useCallback(() => {
    const caixa = containerRef.current?.getBoundingClientRect();
    if (!caixa || caixa.width <= 0) return;
    const fracao = (apertoRef.current.x - caixa.left) / caixa.width;
    const lado = fracao < 0.4 ? 'esq' : fracao > 0.6 ? 'dir' : 'meio';
    const agora = performance.now();
    const antes = toquesRef.current;
    const estavamEscondidos = toqueSoMostraRef.current;
    toqueSoMostraRef.current = false;
    const v = videoRef.current;
    const podePular = lado !== 'meio' && !error && !!v && Number.isFinite(v.duration) && v.duration > 0;

    if (podePular && antes && antes.lado === lado && agora - antes.quando < (antes.serie ? 700 : 320)) {
      window.clearTimeout(toqueUnicoTimer.current);
      const passo = skipTimeRef.current;
      const total = (antes.serie ? antes.total : 0) + passo;
      toquesRef.current = { lado, quando: agora, serie: true, total, escondidos: antes.escondidos };
      seek(lado === 'esq' ? -passo : passo);
      mostrarSinal(lado === 'esq' ? 'volta' : 'avanca', `${total} s`);
      navigator.vibrate?.(10);
      // Estava assistindo sem controles: o pulo não deixa os controles na frente do filme.
      if (antes.escondidos) esconderControles();
      return;
    }

    toquesRef.current = { lado, quando: agora, serie: false, total: 0, escondidos: estavamEscondidos };
    window.clearTimeout(toqueUnicoTimer.current);
    // O toque que só mostrou os controles não faz mais nada; com eles à vista, esconde.
    const umToque = () => { if (!estavamEscondidos) esconderControles(); };
    if (podePular) toqueUnicoTimer.current = window.setTimeout(umToque, 320);
    else umToque();
  }, [error, seek, mostrarSinal, esconderControles]);

  /*
   * Com os controles escondidos, o toque já os mostra no touchstart e o clique cai no botão que
   * apareceu embaixo do dedo. Esse primeiro toque só mostra: não aperta o botão do meio.
   */
  const toqueSoMostrou = useCallback(() => {
    if (!toqueSoMostraRef.current) return false;
    toqueSoMostraRef.current = false;
    return true;
  }, []);

  const aoClicarTela = useCallback(() => {
    if (mini) { onExpand?.(); return; }
    if (modoToque && apertoRef.current.tipo === 'touch') { aoTocarTela(); return; }
    if (toqueSoMostraRef.current) { toqueSoMostraRef.current = false; return; }
    if (error) return;
    togglePlay();
  }, [mini, onExpand, error, togglePlay, modoToque, aoTocarTela]);

  /*
   * Computador: as setas do teclado voltam e avançam o tempo escolhido em Ajustes do vídeo >
   * Avançar e voltar. Não roubam a seta de campo de texto, do volume nem de menu aberto.
   * (Na TV as setas abrem a trilha de cenas: outro efeito, mais abaixo.)
   */
  useEffect(() => {
    if (ehTv() || mini) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('.movie-player .cast-modal-overlay, .movie-player .episode-browser-backdrop, .movie-player .pa-fundo')) return;
      const v = videoRef.current;
      if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const passo = skipTimeRef.current;
      seek(e.key === 'ArrowLeft' ? -passo : passo);
      mostrarSinal(e.key === 'ArrowLeft' ? 'volta' : 'avanca', `${passo} s`);
    };
    window.addEventListener('keydown', aoTeclar, true);
    return () => window.removeEventListener('keydown', aoTeclar, true);
  }, [mini, seek, mostrarSinal]);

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
    setShowEpisodeMenu(false);
    onMinimize();
  }, [onMinimize, onBack, error]);

  useEffect(() => {
    if (!mini) return;
    setShowSettingsMenu(false);
    setShowEpisodeMenu(false);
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

  // Picture-in-Picture: o filme num quadradinho do sistema, por cima de outros
  // apps (fora do Ovion). No iPhone/iPad, pelo modo de apresentação do Safari.
  const togglePiP = useCallback(async () => {
    const video = videoRef.current as (HTMLVideoElement & {
      webkitSetPresentationMode?: (modo: string) => void;
      webkitPresentationMode?: string;
      webkitSupportsPresentationMode?: (modo: string) => boolean;
    }) | null;
    if (!video) return;

    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (video.webkitPresentationMode === 'picture-in-picture') {
        video.webkitSetPresentationMode?.('inline');
      } else if (document.pictureInPictureEnabled && !video.disablePictureInPicture) {
        await video.requestPictureInPicture();
      } else if (video.webkitSupportsPresentationMode?.('picture-in-picture')) {
        video.webkitSetPresentationMode?.('picture-in-picture');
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
      undefined, // movie image
      { aoVivo: false, inicio: videoRef.current?.currentTime ?? 0 }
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
  const { setFocus: focarDpad, registerBackHandler } = useDpad();

  // TV: a seta para o lado pausa o filme onde ele está e abre a trilha de quadrados (QuadrosTv):
  // as setas andam por ela (segurando, mais depressa), OK assiste dali e Voltar volta ao ponto de
  // antes. Parado num ponto, o filme vai para aquela cena atrás da trilha, mas continua pausado.
  const [quadros, setQuadros] = useState<{ alvo: number; origem: number; lado: 1 | -1; buscando: boolean } | null>(null);
  const quadrosRef = useRef<{ alvo: number; origem: number; lado: 1 | -1; tocava: boolean; pronto: boolean; passos: number } | null>(null);
  // As imagens das cenas vêm do servidor do Ovion (/api/quadro), que abre o mesmo vídeo; sem ele, a
  // trilha mostra os tempos e o filme atrás vai para a cena quando a pessoa para de andar.
  const imagemDoQuadro = useMemo(() => {
    if (!ehTv() || !proxyDeVideoLiberado() || !/^https?:\/\//i.test(urlAtiva)) return null;
    const base = `${proxyBase()}/api/quadro?url=${encodeURIComponent(urlAtiva)}`;
    return (t: number) => `${base}&t=${t}`;
  }, [urlAtiva]);
  const comImagensRef = useRef(false);
  useEffect(() => { comImagensRef.current = imagemDoQuadro !== null; }, [imagemDoQuadro]);
  const esperaCena = useRef(0);
  const mostrarCena = useCallback(() => {
    const q = quadrosRef.current;
    const v = videoRef.current;
    window.clearTimeout(esperaCena.current);
    if (!q || !v || q.pronto) return;
    q.pronto = true;
    q.passos = 0;
    barraEmFocoNaSeta = true;
    pontoBom = q.alvo;
    posicionar(v, q.alvo);
    setQuadros({ alvo: q.alvo, origem: q.origem, lado: q.lado, buscando: false });
  }, []);
  const fecharQuadros = useCallback((valer: boolean) => {
    const q = quadrosRef.current;
    const v = videoRef.current;
    if (!q) return false;
    if (valer) mostrarCena();
    window.clearTimeout(esperaCena.current);
    quadrosRef.current = null;
    setQuadros(null);
    if (valer && v) v.play().catch(() => {});
    if (!valer && v) {
      barraEmFocoNaSeta = true;
      pontoBom = q.origem;
      posicionar(v, q.origem);
      if (q.tocava) v.play().catch(() => {}); else v.pause();
    }
    return true;
  }, [mostrarCena]);
  const andarQuadros = useCallback((lado: -1 | 1) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
    let q = quadrosRef.current;
    if (!q) {
      q = { alvo: v.currentTime, origem: v.currentTime, lado, tocava: !v.paused, pronto: false, passos: 0 };
      quadrosRef.current = q;
    }
    // De 10 em 10 segundos, sempre na mesma grade (o primeiro toque já anda até o próximo ponto).
    // Segurando por mais tempo, anda mais depressa: um filme de 2 h se atravessa em segundos.
    q.passos += 1;
    const vezes = q.passos > 80 ? 18 : q.passos > 45 ? 6 : q.passos > 25 ? 3 : q.passos > 12 ? 2 : 1;
    q.alvo = Math.max(0, Math.min(Math.max(0, v.duration - 5), proximoPonto(q.alvo, lado, vezes)));
    q.lado = lado;
    q.pronto = false;
    if (!v.paused) v.pause();
    setQuadros({ alvo: q.alvo, origem: q.origem, lado, buscando: true });
    window.clearTimeout(esperaCena.current);
    // Com as imagens na trilha, o filme atrás só vai para a cena quando a pessoa para de verdade
    // (cada pulo dele baixa um pedaço do vídeo); sem elas, é ele que mostra a cena.
    esperaCena.current = window.setTimeout(mostrarCena, comImagensRef.current ? 800 : 450);
  }, [mostrarCena]);
  const quadrosAbertos = quadros !== null;
  useEffect(() => (quadrosAbertos ? registerBackHandler(() => fecharQuadros(false)) : undefined), [quadrosAbertos, registerBackHandler, fecharQuadros]);
  // Trocou de título ou fechou o player com a trilha aberta: nada fica para trás.
  useEffect(() => () => {
    window.clearTimeout(esperaCena.current);
    quadrosRef.current = null;
    setQuadros(null);
  }, [movie?.id]);

  useEffect(() => {
    if (!ehTv()) return;
    const barra = () => progressRef.current;
    const focoAtual = () => document.querySelector<HTMLElement>('.movie-player .dpad-focused');
    const botoesVisiveis = () => Array.from(document.querySelectorAll<HTMLElement>('.movie-player .controls-row .control-btn'))
      .filter((b) => b.getClientRects().length > 0 && window.getComputedStyle(b).display !== 'none');
    const primeiroBotao = () => botoesVisiveis()[0] ?? null;
    const botoesDoTopo = () => Array.from(document.querySelectorAll<HTMLElement>('.movie-player .controls-top [data-focusable="true"]'))
      .filter((b) => b.getClientRects().length > 0);
    const botaoTopo = () => botoesDoTopo()[0] ?? null;
    /** Seta lateral no filme: pausa e abre os quadrados (ou anda neles, se já abertos). */
    const andar = (k: string) => {
      barraEmFocoNaSeta = true;
      andarQuadros(k === 'ArrowLeft' ? -1 : 1);
    };
    const aoTeclar = (e: KeyboardEvent) => {
      const b = barra();
      if (!b) return;
      if (quadrosRef.current) {
        const t = e.key === 'Left' ? 'ArrowLeft' : e.key === 'Right' ? 'ArrowRight' : e.key;
        const nossa = t === 'ArrowLeft' || t === 'ArrowRight' || t === 'ArrowUp' || t === 'ArrowDown' || t === 'Enter';
        if (!nossa) return; // Voltar chega pelo registerBackHandler
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        if (t === 'Enter') fecharQuadros(true);
        else if (t === 'ArrowLeft' || t === 'ArrowRight') andar(t);
        return;
      }
      if (document.querySelector('.movie-player .cast-modal-overlay, .movie-player .episode-browser-backdrop, .movie-player .pa-fundo')) {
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
      // OK no meio do controle, com o filme na tela (nada em foco) ou na barra: pausa; de novo, continua.
      // Segurar o OK não fica alternando. Nos botões o OK continua apertando o botão em foco.
      if ((k === 'Enter' || e.keyCode === 13) && (semFoco || naBarra)) {
        if (document.querySelector('.movie-player .player-controls.com-erro')) return;
        parar();
        if (!e.repeat) togglePlay();
        return;
      }
      if (semFoco || noTopo) {
        if (k === 'ArrowDown') {
          parar();
          focarDpad(b);
          window.dispatchEvent(new CustomEvent('saimo-mostrar-controles'));
        } else if ((semFoco || botoesDoTopo().length < 2 || !document.querySelector('.movie-player .player-controls.visible')) && (k === 'ArrowLeft' || k === 'ArrowRight')) {
          parar();
          focarDpad(b);
          andar(k);
        }
      } else if (naBarra) {
        if (k === 'ArrowLeft' || k === 'ArrowRight') {
          parar();
          andar(k);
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
  }, [focarDpad, andarQuadros, fecharQuadros, togglePlay]);

  useMediaSession({
    titulo: movie?.name,
    subtitulo: seriesInfo?.seriesName ?? 'Ovion',
    capa: movie?.origem?.capa || undefined,
    aoTocar: () => { void videoRef.current?.play(); },
    aoPausar: () => videoRef.current?.pause(),
    aoVoltar: () => seek(-skipTime),
    aoAvancar: () => seek(skipTime),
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
  /** Arraste com o dedo (iPad, celular): a prévia sobe mais, para o dedo não cobrir. */
  const [arrasteDedo, setArrasteDedo] = useState(false);

  // iPad/iPhone: segurar a barra abria a seleção de texto do iOS (a lupa e a
  // alça azul) por cima da prévia. Cancelar o touchstart (não passivo) desliga
  // a seleção, a lupa e o menu do toque longo; os pointer events seguem vindo.
  const barraComToqueRef = useRef<{ barra: HTMLDivElement; soltar: () => void } | null>(null);
  useEffect(() => {
    // Roda a cada render, mas só liga de novo quando a barra muda (ela monta depois do vazio).
    const barra = progressRef.current;
    if (barraComToqueRef.current?.barra === barra) return;
    barraComToqueRef.current?.soltar();
    barraComToqueRef.current = null;
    if (!barra) return;
    const segurar = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    const semMenu = (e: Event) => e.preventDefault();
    barra.addEventListener('touchstart', segurar, { passive: false });
    barra.addEventListener('touchmove', segurar, { passive: false });
    barra.addEventListener('contextmenu', semMenu);
    barra.addEventListener('selectstart', semMenu);
    barraComToqueRef.current = {
      barra,
      soltar: () => {
        barra.removeEventListener('touchstart', segurar);
        barra.removeEventListener('touchmove', segurar);
        barra.removeEventListener('contextmenu', semMenu);
        barra.removeEventListener('selectstart', semMenu);
      },
    };
  });
  useEffect(() => () => { barraComToqueRef.current?.soltar(); barraComToqueRef.current = null; }, []);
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
  /** Na TV a barra de baixo fica só com pausar/continuar, o tempo e a engrenagem (o resto mora nos Ajustes ou no controle). */
  const barraTv = ehTv();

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
    // Uma seleção que o iOS já tenha começado some antes de a prévia aparecer.
    window.getSelection()?.removeAllRanges();
    setArrasteDedo(e.pointerType !== 'mouse');
    setArrastando(true);
    // Celular: um toquezinho avisa que a barra foi pega.
    if (e.pointerType === 'touch') navigator.vibrate?.(8);
    // Com prévia, o filme só pula ao soltar; sem ela (TV), segue o dedo como antes.
    if (comPrevia) mostrarPrevia(e.clientX);
    else irPara(e.clientX);
  }, [irPara, comPrevia, mostrarPrevia]);

  // Segurando a barra de tempo (tablet: o dedo parado no ponto do filme), os
  // controles ficam na tela; ao soltar, a contagem para sumir começa de novo.
  const segurouBarra = useRef(false);
  useEffect(() => {
    segurandoBarraRef.current = arrastando;
    if (arrastando) {
      segurouBarra.current = true;
      if (controlsTimeoutRef.current) { clearTimeout(controlsTimeoutRef.current); controlsTimeoutRef.current = null; }
      setShowControls(true);
      return;
    }
    if (!segurouBarra.current) return;
    segurouBarra.current = false;
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = window.setTimeout(() => {
      if (!segurandoBarraRef.current && videoRef.current && !videoRef.current.paused) setShowControls(false);
    }, ehTv() ? 5000 : 3000);
  }, [arrastando]);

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
    setSoNosApps(false);
    setIsLoading(true);
    const inicial = fonteInicial(fontes, movie);
    if (inicial !== fonteIdx) setFonteIdx(inicial);
    else setRodada((r) => r + 1);
  }, [movie, fontes, fonteIdx]);

  const idDoFilme = movie?.id ?? '';

  // Nenhum link do OVION abriu: no navegador e no celular o título passa para o player de um
  // provedor parceiro (o balancer do servidor diz quais têm o título e estão de pé). Na TV, ou
  // sem parceiro com o título, fica o aviso de antes. `fontes: null` = perguntando ao servidor.
  const [reserva, setReserva] = useState<{ id: string; fontes: FonteReserva[] | null } | null>(null);
  const reservaDoFilme = reserva?.id === idDoFilme ? reserva : null;
  const usarReserva = !!error && !!movie && !/Debrid/.test(error) && reservasPermitidas()
    && !(reservaDoFilme?.fontes && reservaDoFilme.fontes.length === 0);
  const buscandoReserva = usarReserva && !reservaDoFilme?.fontes;
  useEffect(() => {
    if (!usarReserva || !movie || reservaDoFilme) return;
    const id = movie.id;
    setReserva({ id, fontes: null });
    void fontesDeReserva(pedidoDeReserva(movie)).then((achadas) => {
      setReserva((atual) => (atual?.id === id ? { id, fontes: achadas } : atual));
    });
  }, [usarReserva, movie, reservaDoFilme]);
  const voltarAosLinks = useCallback(() => { setReserva(null); handleRetry(); }, [handleRetry]);

  // Falhou tudo: antes de avisar, tenta mais uma vez sozinho (a fonte muitas vezes só engasgou).
  // Enquanto isso a tela segue em "carregando", sem piscar erro. Com player parceiro, vai direto a ele.
  const sozinhoRef = useRef<{ id: string; vezes: number }>({ id: '', vezes: 0 });
  const [retentando, setRetentando] = useState(false);
  useLayoutEffect(() => {
    if (!error || soNosApps || semFonte || usarReserva || /Debrid/.test(error)) return;
    if (sozinhoRef.current.id !== idDoFilme) sozinhoRef.current = { id: idDoFilme, vezes: 0 };
    if (sozinhoRef.current.vezes >= 1) return;
    sozinhoRef.current.vezes += 1;
    setRetentando(true);
    const t = window.setTimeout(() => { setRetentando(false); retryRef.current(); }, 1200);
    return () => { window.clearTimeout(t); setRetentando(false); };
  }, [error, soNosApps, semFonte, usarReserva, idDoFilme]);
  const retryRef = useRef(handleRetry);
  useEffect(() => { retryRef.current = handleRetry; }, [handleRetry]);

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
      className={`movie-player ${isFullscreen ? 'fullscreen' : ''} ${showControls || isLoading || error ? '' : 'hide-cursor'}${mini ? ' mini' : ''}${mostrarFim ? ' com-fim' : ''}${modoToque ? ' toque' : ''}${arrastando && arrasteDedo ? ' segurando-barra' : ''}`}
      onPointerDownCapture={aoApertarTela}
      onClick={aoClicarTela}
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
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="6.5" y="5" width="3.5" height="14" rx="1" /><rect x="14" y="5" width="3.5" height="14" rx="1" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L8.7 4.5a.8.8 0 0 0-1.2.7z" /></svg>
            )}
          </button>
          <button className="mini-btn" onClick={onBack} title="Fechar o filme" aria-label="Fechar o filme">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
          {pipDisponivel() && (
            <button className="mini-fora" onClick={(e) => { e.stopPropagation(); void togglePiP(); }}
              title="Assistir fora do app" aria-label="Assistir fora do app (imagem sobre imagem)">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2.5" y="4.5" width="19" height="15" rx="2.5" /><rect x="11.5" y="11" width="8" height="6" rx="1.2" fill="currentColor" stroke="none" />
              </svg>
            </button>
          )}
          {duration > 0 && (
            <div className="mini-progresso"><div style={{ width: `${(currentTime / duration) * 100}%` }} /></div>
          )}
        </div>
      )}
      {/* Video Container - com tamanho máximo fixo */}
      <div className="video-container" style={brightness !== 100 ? { filter: `brightness(${brightness}%)` } : undefined}>
        <video
          ref={videoRef}
          className={`movie-video ${classeDoModo(modoTela)}`}
          playsInline
          autoPlay
          // Tela inteira: o clique no vídeo sobe até a tela e pausa ou retoma (com os controles
          // escondidos ele caía aqui e parava). No quadradinho e na TV (o OK do Magic Remote já
          // pausa e ainda gera um clique) continua parado aqui.
          onClick={mini || ehTv() ? (e) => e.stopPropagation() : undefined}
        />
      </div>

      {sinal && !mini && (
        <div key={sinal.n} className={`player-sinal ${sinal.tipo}`} aria-hidden="true">
          <span className="player-sinal-bola">
            {sinal.tipo === 'pause' && (
              <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="3.6" height="14" rx="1.2" /><rect x="13.9" y="5" width="3.6" height="14" rx="1.2" /></svg>
            )}
            {sinal.tipo === 'play' && (
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.3v13.4a.9.9 0 0 0 1.4.8l10.4-6.7a.9.9 0 0 0 0-1.6L9.4 4.5A.9.9 0 0 0 8 5.3z" /></svg>
            )}
            {(sinal.tipo === 'volta' || sinal.tipo === 'avanca') && (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                style={sinal.tipo === 'volta' ? { transform: 'scaleX(-1)' } : undefined}>
                <path d="M5 6l6 6-6 6M12 6l6 6-6 6" />
              </svg>
            )}
          </span>
          {sinal.texto && <span className="player-sinal-texto">{sinal.texto}</span>}
        </div>
      )}

      {/* Skip Intro / Recap Button */}
      {showSkipIntro && trechoAtual && !error && (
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
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 6v12L15 12 6.5 6z" /><path d="M17.5 6v12" /></svg>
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
      {(isLoading || retentando || buscandoReserva) && (
        <div className="player-overlay loading" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          {/* A troca de fonte é automática (relógio acima): sem botão manual aqui. */}
          <CuboCarregando tamanho="tela" className="cubo-no-player" />
        </div>
      )}

      {/* Nada abriu, depois de tentar todas as fontes duas vezes sozinho. */}
      {usarReserva && !!reservaDoFilme?.fontes?.length && (
        <PlayerAlternativo
          key={movie.id}
          titulo={movie.name}
          fontes={reservaDoFilme.fontes}
          mini={mini}
          aoVoltar={onBack}
          aoTentarOvion={voltarAosLinks}
          proximo={nextEpisode ? { rotulo: 'Próximo episódio', aoClicar: handleNextEpisode } : undefined}
          oQue={movie.type === 'series' ? 'este episódio' : 'este filme'}
        />
      )}

      {intervalos.anuncio && <IntervaloComercial anuncio={intervalos.anuncio} aoTerminar={intervalos.terminar} />}

      {error && !retentando && !usarReserva && (
        <ErroPlayer
          titulo={soNosApps ? 'Este título abre só no aplicativo' : 'Este título não está disponível agora'}
          texto={/Debrid/.test(error) ? error : 'Já tentamos todas as fontes dele. Tente de novo mais tarde ou escolha outro título.'}
          botoes={[{ rotulo: 'Voltar', aoClicar: onBack }, ...(soNosApps ? [] : [{ rotulo: 'Tentar novamente', aoClicar: handleRetry }])]}
        />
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

      {montarFim && movie && (
        <FimDoTitulo
          tmdbId={movie.tmdbId}
          serie={movie.type === 'series'}
          titulo={movie.origem?.titulo || movie.seriesName || movie.name}
          visivel={mostrarFim}
          nosCreditos={nosCreditos}
          aoAssistir={(i) => sugerir(i, true)}
          aoAbrir={(i) => sugerir(i, false)}
          aoVerCreditos={() => setFimDispensado(true)}
          aoFechar={onBack}
        />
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
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 6v12L15 12 6.5 6z" /><path d="M17.5 6v12" /></svg>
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

      {showSettingsMenu && !mini && (
        <AjustesDoPlayer
          aoFechar={() => setShowSettingsMenu(false)}
          qualidades={qualityLevels}
          qualidade={selectedQuality}
          resolucao={videoResolution}
          aoEscolherQualidade={escolherQualidade}
          versoes={versoesDisponiveis.map((v) => v.versao)}
          versao={versaoAtual}
          rotuloVersao={rotuloVersao}
          aoEscolherVersao={escolherVersao}
          audios={audioTracks}
          audio={selectedAudio}
          aoEscolherAudio={escolherAudio}
          legendas={subtitleTracks}
          legenda={selectedSubtitle}
          legendasExternas={legendasExt}
          legendaExterna={legendaExt}
          aoEscolherLegenda={escolherLegenda}
          avisoLegenda={legendaMsg}
          atrasoLegenda={legendaAtraso}
          aoMudarAtrasoLegenda={setLegendaAtraso}
          velocidade={playbackRate}
          aoMudarVelocidade={setPlaybackRate}
          pulo={skipTime}
          aoMudarPulo={setSkipTime}
          modoTela={modoTela}
          aoMudarModoTela={gravarModoTela}
          upscaling={upscaling}
          aoMudarUpscaling={alterarUpscaling}
          brilho={brightness}
          aoMudarBrilho={setBrightness}
        />
      )}

      {quadros && (
        <QuadrosTv
          alvo={quadros.alvo}
          origem={quadros.origem}
          lado={quadros.lado}
          duracao={duration}
          buscando={quadros.buscando}
          formatar={formatTime}
          imagem={imagemDoQuadro}
        />
      )}

      {barraTv && !quadros && !isPlaying && !isLoading && !retentando && !error && !terminou && duration > 0 && (
        <PausaTv tmdbId={movie.tmdbId} serie={movie.type === 'series'} />
      )}

      {/* Controls */}
      {/* Com erro na tela os controles ficam à vista: é por eles que se volta. */}
      <div className={`player-controls ${!quadros && (showControls || isLoading || error) ? 'visible' : ''}${error ? ' com-erro' : ''}`}
        // O meio da tela (sem botão) é da tela: o clique ali pausa e retoma.
        onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) aoClicarTela(); }}
      >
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
          </div>
        </div>


        {/* Celular e tablet: voltar, play/pausa e avançar no meio da tela (como nos apps de streaming). */}
        {modoToque && !barraTv && !error && !mini && (
          <div className="controles-centro">
            <button
              className="centro-btn"
              onClick={(e) => { e.stopPropagation(); if (toqueSoMostrou()) return; seek(-skipTime); }}
              aria-label={`Voltar ${skipTime} segundos`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
                <path d="M4.5 3.8v3.4h3.4" />
                <text x="12" y="15" fontSize="6.5" fill="currentColor" stroke="none" textAnchor="middle" fontWeight="600">{skipTime}</text>
              </svg>
            </button>
            <button
              className={`centro-btn centro-play${isLoading ? ' carregando' : ''}`}
              onClick={(e) => { e.stopPropagation(); if (toqueSoMostrou()) return; togglePlay(); }}
              aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
            >
              {isPlaying ? (
                <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1" /><rect x="14" y="4.5" width="4" height="15" rx="1" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 4.9v14.2a.9.9 0 0 0 1.4.8l11-7.1a.9.9 0 0 0 0-1.6l-11-7.1a.9.9 0 0 0-1.4.8z" /></svg>
              )}
            </button>
            <button
              className="centro-btn"
              onClick={(e) => { e.stopPropagation(); if (toqueSoMostrou()) return; seek(skipTime); }}
              aria-label={`Avançar ${skipTime} segundos`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
                <path d="M19.5 3.8v3.4h-3.4" />
                <text x="12" y="15" fontSize="6.5" fill="currentColor" stroke="none" textAnchor="middle" fontWeight="600">{skipTime}</text>
              </svg>
            </button>
          </div>
        )}

        {/* Bottom bar */}
        <div className="controls-bottom" onClick={(e) => e.stopPropagation()}>
          {/* Progress bar */}
          <div
            className={`progress-container${arrastando ? ' arrastando' : ''}${arrasteDedo ? ' dedo' : ''}`}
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
                seek(e.key === 'ArrowLeft' ? -skipTime : skipTime);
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
                style={{ left: `clamp(var(--previa-meia, 84px), ${(previa?.fracao ?? 0) * 100}%, calc(100% - var(--previa-meia, 84px)))` }}
                aria-hidden="true"
              >
                {/* O vídeo da prévia fica por baixo, invisível: quem aparece é o último quadro pronto. */}
                <div className="progress-previa-quadro">
                  <video ref={previaVideoRef} className="progress-previa-video" muted playsInline disablePictureInPicture preload="none" />
                  <canvas ref={previaCanvasRef} className="progress-previa-canvas" width={320} height={180} />
                  <span className="progress-previa-girando" />
                </div>
                <span className="progress-previa-tempo">
                  {formatTime(previa?.tempo ?? 0)}
                  {/* Segurando a barra: quanto vai andar para frente ou para trás. */}
                  {arrastando && previa && Math.abs(previa.tempo - currentTime) >= 1 && (
                    <small className="progress-previa-diferenca">
                      {previa.tempo >= currentTime ? '+' : '−'}{formatTime(Math.abs(previa.tempo - currentTime))}
                    </small>
                  )}
                </span>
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
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="6.5" y="5" width="3.5" height="14" rx="1" /><rect x="14" y="5" width="3.5" height="14" rx="1" /></svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L8.7 4.5a.8.8 0 0 0-1.2.7z" /></svg>
                )}
              </button>

              {!barraTv && (<>
              {/* Voltar e avançar: no celular e no tablet ficam no meio da tela. */}
              {!modoToque && (<>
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
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
                  <path d="M4.5 3.8v3.4h3.4" />
                  <text x="12" y="15" fontSize="6.5" fill="currentColor" stroke="none" textAnchor="middle" fontWeight="600">{skipTime}</text>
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
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
                  <path d="M19.5 3.8v3.4h-3.4" />
                  <text x="12" y="15" fontSize="6.5" fill="currentColor" stroke="none" textAnchor="middle" fontWeight="600">{skipTime}</text>
                </svg>
              </button>
              </>)}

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

              </>)}

              {/* Time and Resolution */}
              <div className="time-resolution-display">
                <span className="time-display">
                  {formatTime(arrastando && previa ? previa.tempo : currentTime)} / {formatTime(duration)}
                </span>
                {videoResolution && !barraTv && (
                  <span className="video-resolution">
                    {videoResolution}
                    {upscaling === 'hd' ? ' · Nitidez' : upscaling === '4k' ? ' · Nitidez forte' : ''}
                  </span>
                )}
              </div>
            </div>

            <div className="controls-right">
              {!barraTv && (<>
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
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M17.5 6v12L9 12l8.5-6z" /><path d="M6.5 6v12" /></svg>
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
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 6v12L15 12 6.5 6z" /><path d="M17.5 6v12" /></svg>
                </button>
              )}

              </>)}

              {/* Ajustes do vídeo: qualidade, áudio, legendas, velocidade e imagem, num modal só */}
              <button
                className={`control-btn ajustes-btn${showSettingsMenu ? ' active' : ''}`}
                onClick={() => setShowSettingsMenu((v) => !v)}
                title="Ajustes do vídeo: qualidade, áudio, legendas e velocidade"
                aria-label="Ajustes do vídeo"
                aria-haspopup="dialog"
                aria-expanded={showSettingsMenu}
                data-focusable="true"
                data-nav-group="player-controls"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="3"/>
                  <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/>
                </svg>
                {(legendaExt || selectedSubtitle >= 0) && <span className="ajustes-btn-cc" aria-hidden="true">CC</span>}
              </button>

              {!barraTv && (<>
              {/* Modo de tela: ajustar, zoom, esticar, 16:9, 4:3 */}
              <BotaoModoTela />

              {/* Picture-in-Picture */}
              {pipDisponivel() && (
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
              </>)}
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
                {!ehTv() && (
                  <AbrirNaTv
                    montarPedido={() => {
                      if (!movie?.origem) return null;
                      const v = videoRef.current;
                      const pos = v && Number.isFinite(v.currentTime) ? Math.round(v.currentTime * 1000) : undefined;
                      const dur = v && Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : undefined;
                      return { tipo: 'vod', item: { ...movie.origem }, rotulo: movie.name, pos, dur, temporada: movie.seasonNumber, episodio: movie.episodeNumber };
                    }}
                    aoEnviar={(tv) => {
                      try { videoRef.current?.pause(); } catch { /* já parado */ }
                      setShowCastModal(false);
                      setCastMessage(`Abrindo em ${tv}`);
                      setTimeout(() => setCastMessage(null), 4000);
                    }}
                  />
                )}
                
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

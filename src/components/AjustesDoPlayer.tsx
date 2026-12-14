/**
 * Ajustes do filme, num modal só (a engrenagem do player): qualidade (e
 * nitidez), áudio, legendas (faixa, sincronia e aparência), velocidade, imagem
 * (proporção e brilho), reprodução (nivelar volume, o que abre ao iniciar e o
 * menor atraso dos canais ao vivo) e o pulo dos botões de avançar e voltar.
 *
 * - Computador e tablet: modal no meio, com as seções à esquerda e as opções
 *   à direita (tudo à vista, um clique).
 * - Celular em pé: folha que sobe de baixo; a lista mostra o valor de cada
 *   seção e tocar abre as opções dela (com voltar).
 * - Celular deitado (pouca altura): a folha fica de lado, à direita.
 *
 * Fica dentro do player (e não num portal), senão some em tela cheia.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { NOME_DO_MODO, type ModoTela } from '../utils/modoTela';
import { ehTv } from '../plataforma/tv';
import { useDpad } from '../contexts/dpadContexto';
import { definirEstiloDeLegenda, estiloAtual, OPCOES, aoMudarEstiloDeLegenda, type EstiloDeLegenda } from '../plataforma/legendaEstilo';
import { CHAVE_AO_INICIAR, type AoIniciar } from '../plataforma/reproducao';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { audioInteligenteService } from '../services/audioInteligente';
import { zeroDelayService, type ModoZeroDelay } from '../services/zeroDelay';
import './AjustesDoPlayer.css';

export type ModoUpscalingPlayer = 'off' | 'hd' | '4k';
type Faixa = { id: number; label: string };
type Secao = 'qualidade' | 'audio' | 'legendas' | 'velocidade' | 'imagem' | 'reproducao' | 'pular';

export interface AjustesDoPlayerProps {
  aoFechar: () => void;
  // Qualidade
  qualidades: Faixa[];
  qualidade: number;
  resolucao: string | null;
  aoEscolherQualidade: (nivel: number) => void;
  // Áudio
  versoes: string[];
  versao: string;
  rotuloVersao: (v: string) => string;
  aoEscolherVersao: (v: string) => void;
  audios: Faixa[];
  audio: number;
  aoEscolherAudio: (id: number) => void;
  // Legendas
  legendas: Faixa[];
  legenda: number;
  legendasExternas: { id: string; rotulo: string }[];
  legendaExterna: string | null;
  aoEscolherLegenda: (valor: string) => void;
  avisoLegenda: string | null;
  atrasoLegenda: number;
  aoMudarAtrasoLegenda: (seg: number) => void;
  // Reprodução e imagem
  velocidade: number;
  aoMudarVelocidade: (v: number) => void;
  pulo: number;
  aoMudarPulo: (s: number) => void;
  modoTela: ModoTela;
  aoMudarModoTela: (m: ModoTela) => void;
  upscaling: ModoUpscalingPlayer;
  aoMudarUpscaling: (m: ModoUpscalingPlayer) => void;
  brilho: number;
  aoMudarBrilho: (b: number) => void;
}

const VELOCIDADES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const PULOS = [5, 10, 15, 30, 60];
const MODOS: ModoTela[] = ['ajustar', 'zoom', 'esticar', '16:9', '4:3'];
const UPSCALING: [ModoUpscalingPlayer, string, string][] = [
  ['off', 'Desligada', 'A imagem como o vídeo vem'],
  ['hd', 'Realçar', 'Contornos mais definidos em vídeo abaixo de 1080p'],
  ['4k', 'Realçar forte', 'Mais realce, para TV grande; pode granular a imagem'],
];
const NOME_NITIDEZ: Record<ModoUpscalingPlayer, string> = { off: 'Desligada', hd: 'Nitidez', '4k': 'Nitidez forte' };
const ATRASOS: readonly (readonly [ModoZeroDelay, string])[] = [['off', 'Desligado'], ['equilibrado', 'Equilibrado'], ['agressivo', 'Máximo']];
const AO_INICIAR: readonly (readonly [AoIniciar, string])[] = [['inicio', 'Início'], ['ultimo', 'Último canal']];
/** iPhone e iPad (também o iPad que se diz Mac): o Safari costuma ignorar o filtro de nitidez. */
const ehIos = typeof navigator !== 'undefined'
  && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

const numero = (v: number) => String(v).replace('.', ',');
const rotuloVelocidade = (v: number) => (v === 1 ? 'Normal' : `${numero(v)}x`);
const rotuloPulo = (s: number) => (s >= 60 ? `${s / 60} min` : `${s} s`);

const ICONES: Record<Secao, ReactNode> = {
  qualidade: <path d="M4 6h16M4 12h10M4 18h6M17 15l3 3-3 3" />,
  audio: <><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></>,
  legendas: <><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" /></>,
  velocidade: <><path d="M12 13 16 9" /><path d="M3.5 17a9 9 0 1 1 17 0" /></>,
  imagem: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="m21 16-5-5-9 9" /></>,
  reproducao: <><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5 3.5-5 3.5Z" /></>,
  pular: <><path d="M4 12a8 8 0 1 0 2.3-5.6" /><path d="M4 4v4.5h4.5" /></>,
};
const NOMES: Record<Secao, string> = {
  qualidade: 'Qualidade',
  audio: 'Áudio',
  legendas: 'Legendas',
  velocidade: 'Velocidade',
  imagem: 'Imagem',
  reproducao: 'Reprodução',
  pular: 'Avançar e voltar',
};
const ORDEM: Secao[] = ['qualidade', 'audio', 'legendas', 'velocidade', 'imagem', 'reproducao', 'pular'];

/*
 * Onde o foco do controle entra (TV), em ordem de preferência. Um seletor por vez: o querySelector
 * com a lista separada por vírgula devolve o primeiro da página que bate com qualquer um, e não o
 * preferido (a seção aberta virava sempre a primeira, e a opção escolhida, a primeira da lista).
 */
const NA_SECAO = ['.pa-item.ativa', '.pa-item'];
const NAS_OPCOES = ['.pa-conteudo .pa-opcao.ativa:not(:disabled)', '.pa-conteudo .pa-chip.ativa', '.pa-conteudo [data-focusable="true"]:not(:disabled)'];
function primeiroQue(raiz: HTMLElement, seletores: string[]): HTMLElement | null {
  for (let i = 0; i < seletores.length; i++) {
    const el = raiz.querySelector<HTMLElement>(seletores[i]);
    if (el) return el;
  }
  return null;
}

/** Modal com as duas colunas (seções e opções) quando há espaço; senão, uma tela de cada vez. */
function useLargo(): boolean {
  const consulta = '(min-width: 760px) and (min-height: 520px)';
  const [largo, setLargo] = useState(() => typeof window !== 'undefined' && window.matchMedia(consulta).matches);
  useEffect(() => {
    const m = window.matchMedia(consulta);
    const f = () => setLargo(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return largo;
}

function Opcao({ ativa, aoEscolher, titulo, detalhe, desligada }: {
  ativa: boolean; aoEscolher?: () => void; titulo: ReactNode; detalhe?: ReactNode; desligada?: boolean;
}) {
  return (
    <button
      type="button"
      className={`pa-opcao${ativa ? ' ativa' : ''}`}
      onClick={aoEscolher}
      disabled={desligada}
      aria-pressed={ativa}
      data-focusable="true"
      data-nav-group="player-ajustes"
    >
      <span className="pa-opcao-texto">
        <strong>{titulo}</strong>
        {detalhe && <small>{detalhe}</small>}
      </span>
      <span className="pa-marca" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17 19 7" /></svg>
      </span>
    </button>
  );
}

function Chips<T extends string | number>({ valor, opcoes, aoEscolher }: {
  valor: T; opcoes: readonly (readonly [T, string])[]; aoEscolher: (v: T) => void;
}) {
  return (
    <div className="pa-chips">
      {opcoes.map(([v, nome]) => (
        <button key={String(v)} type="button" className={`pa-chip${v === valor ? ' ativa' : ''}`} aria-pressed={v === valor}
          onClick={() => aoEscolher(v)} data-focusable="true" data-nav-group="player-ajustes">
          {nome}
        </button>
      ))}
    </div>
  );
}

export function AjustesDoPlayer(p: AjustesDoPlayerProps) {
  // Na TV, sempre as duas colunas, numa gaveta grande à direita (AjustesDoPlayer.css, html.modo-tv).
  const tv = ehTv();
  const largo = useLargo() || tv;
  const { setFocus: focarDpad } = useDpad();
  // No celular começa na lista; no modal largo, já na primeira seção.
  const [secao, setSecao] = useState<Secao | null>(null);
  const atual: Secao | null = secao ?? (largo ? 'qualidade' : null);
  const painel = useRef<HTMLDivElement>(null);
  // TV: a seção muda só de passar o foco por ela (as opções aparecem ao lado); aí o foco fica na seção.
  // Com OK nela, o foco vai para as opções. Ao abrir, o foco começa nas seções.
  const focoNaSecao = useRef(true);

  const [estilo, setEstilo] = useState<EstiloDeLegenda>(estiloAtual);
  useEffect(() => aoMudarEstiloDeLegenda(() => setEstilo(estiloAtual())), []);

  // Reprodução: valem para o aparelho todo (o que eram os Ajustes › Reprodução).
  const [nivelar, setNivelar] = useState(() => audioInteligenteService.isAtivo());
  const [atraso, setAtraso] = useState<ModoZeroDelay>(() => zeroDelayService.getModo());
  const [aoIniciar, setAoIniciar] = useLocalStorage<AoIniciar>(CHAVE_AO_INICIAR, 'inicio');
  const mudarNivelar = (v: boolean) => { audioInteligenteService.setAtivo(v); setNivelar(v); };
  const mudarAtraso = (m: ModoZeroDelay) => { zeroDelayService.setModo(m); setAtraso(m); };

  // Esc (e o voltar do controle): sai da seção; na lista, fecha. Na TV, com o foco nas opções,
  // o voltar primeiro leva o foco de volta às seções.
  // O ouvinte é um só enquanto o painel está aberto, lendo os valores do momento: refeito a cada
  // render, ele se perdia quando a própria tecla fazia o player redesenhar (a tecla mostra os
  // controles escondidos) e o Voltar ia direto para o app, que fechava o filme.
  const paraTecla = useRef({ secao, largo, tv, aoFechar: p.aoFechar, focarDpad });
  useEffect(() => { paraTecla.current = { secao, largo, tv, aoFechar: p.aoFechar, focarDpad }; });
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Backspace' && e.key !== 'GoBack') return;
      const alvo = e.target as HTMLElement | null;
      if (e.key === 'Backspace' && alvo && /^(INPUT|TEXTAREA)$/.test(alvo.tagName)) return;
      e.preventDefault();
      e.stopPropagation();
      const agora = paraTecla.current;
      const item = agora.tv ? painel.current?.querySelector<HTMLElement>('.pa-item.ativa') : null;
      if (item && painel.current?.querySelector('.pa-conteudo .dpad-focused')) {
        focoNaSecao.current = true;
        agora.focarDpad(item);
        return;
      }
      if (agora.secao && !agora.largo) setSecao(null);
      else agora.aoFechar();
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, []);

  // Trocou de seção: as opções começam do alto. Na TV, o foco vai para a seção (ao abrir, ou
  // passando por ela) ou para a opção escolhida (OK na seção): o controle precisa de um ponto de partida.
  useEffect(() => {
    const raiz = painel.current;
    if (!raiz) return;
    // Laço com índice: no Chromium 38 (LG antiga) a NodeList não tem Symbol.iterator e o for...of
    // quebrava a tela de ajustes ("Invalid attempt to iterate non-iterable instance").
    const caixas = raiz.querySelectorAll<HTMLElement>('.pa-miolo, .pa-conteudo');
    for (let i = 0; i < caixas.length; i++) caixas[i].scrollTop = 0;
    if (!tv) return;
    const naSecao = focoNaSecao.current;
    focoNaSecao.current = false;
    const el = naSecao ? primeiroQue(raiz, NA_SECAO) : primeiroQue(raiz, NAS_OPCOES) ?? primeiroQue(raiz, NA_SECAO);
    if (el && !el.classList.contains('dpad-focused')) focarDpad(el);
  }, [atual, tv, focarDpad]);

  const escolherSecao = (s: Secao) => {
    // OK na seção que já está aberta (na TV, aberta só de passar o foco): vai para as opções.
    if (tv && s === atual) {
      const el = painel.current ? primeiroQue(painel.current, NAS_OPCOES) : null;
      if (el) focarDpad(el);
      return;
    }
    setSecao(s);
  };
  const passarPelaSecao = (s: Secao) => {
    if (!tv || s === atual) return;
    focoNaSecao.current = true;
    setSecao(s);
  };

  const valorQualidade = [
    p.qualidade >= 0
      ? (p.qualidades.find((q) => q.id === p.qualidade)?.label ?? 'Manual')
      : `${p.qualidades.length > 1 ? 'Automática' : 'Original'}${p.resolucao ? ` · ${p.resolucao}` : ''}`,
    p.upscaling !== 'off' ? NOME_NITIDEZ[p.upscaling] : null,
  ].filter(Boolean).join(' · ');
  const valorAudio = p.audios.length > 1
    ? (p.audios.find((a) => a.id === p.audio)?.label ?? p.rotuloVersao(p.versao))
    : p.versoes.length ? p.rotuloVersao(p.versao) : (p.audios[0]?.label || p.rotuloVersao(p.versao));
  const valorLegenda = p.legendaExterna
    ? (p.legendasExternas.find((l) => l.id === p.legendaExterna)?.rotulo ?? 'Ligada')
    : p.legenda >= 0 ? (p.legendas.find((l) => l.id === p.legenda)?.label ?? 'Ligada') : 'Desligadas';
  const valorImagem = [
    NOME_DO_MODO[p.modoTela].replace(/ \(.*\)$/, ''),
    p.brilho !== 100 ? `Brilho ${p.brilho}%` : null,
  ].filter(Boolean).join(' · ');
  const valores: Record<Secao, string> = {
    qualidade: valorQualidade,
    audio: valorAudio,
    legendas: valorLegenda,
    velocidade: rotuloVelocidade(p.velocidade),
    imagem: valorImagem,
    reproducao: [nivelar ? 'Volume nivelado' : 'Volume normal', aoIniciar === 'ultimo' ? 'Abre no último canal' : null,
      atraso !== 'off' ? 'Menor atraso ao vivo' : null].filter(Boolean).join(' · '),
    pular: rotuloPulo(p.pulo),
  };

  const nitidez = (
    <>
      <h4 className="pa-sub">Nitidez</h4>
      <p className="pa-aviso pa-aviso-topo">
        Realça os contornos da imagem. Não aumenta a resolução: a qualidade máxima é a que o vídeo tem.
        {ehIos ? ' No iPhone e no iPad o Safari pode não mostrar o efeito.' : ''}
      </p>
      <div className="pa-lista">
        {UPSCALING.map(([m, nome, sobre]) => (
          <Opcao key={m} ativa={p.upscaling === m} aoEscolher={() => p.aoMudarUpscaling(m)} titulo={nome} detalhe={sobre} />
        ))}
      </div>
    </>
  );

  const conteudo = (s: Secao) => {
    switch (s) {
      case 'qualidade':
        return (
          <>
            {p.qualidades.length > 1 ? (
              <div className="pa-lista">
                <Opcao ativa={p.qualidade === -1} aoEscolher={() => p.aoEscolherQualidade(-1)}
                  titulo="Automática" detalhe={`Ajusta à sua internet${p.qualidade === -1 && p.resolucao ? ` · agora ${p.resolucao}` : ''}`} />
                {[...p.qualidades].reverse().map((q) => (
                  <Opcao key={q.id} ativa={p.qualidade === q.id} aoEscolher={() => p.aoEscolherQualidade(q.id)} titulo={q.label} />
                ))}
              </div>
            ) : (
              <div className="pa-lista">
                <Opcao ativa titulo={`Original${p.resolucao ? ` · ${p.resolucao}` : ''}`}
                  detalhe={p.versoes.length > 1 ? 'Este link vem numa qualidade só. Outra versão (em Áudio) pode ter outra.' : 'Este vídeo vem numa qualidade só.'} desligada />
              </div>
            )}
            {nitidez}
          </>
        );
      case 'audio':
        return (
          <>
            {p.versoes.length > 0 && (
              <>
                {p.audios.length > 1 && <h4 className="pa-sub">Versão</h4>}
                <div className="pa-lista">
                  {p.versoes.map((v) => (
                    <Opcao key={v} ativa={p.versao === v} aoEscolher={() => p.aoEscolherVersao(v)} titulo={p.rotuloVersao(v)} />
                  ))}
                </div>
              </>
            )}
            {p.audios.length > 1 && (
              <>
                {p.versoes.length > 0 && <h4 className="pa-sub">Faixa de áudio</h4>}
                <div className="pa-lista">
                  {p.audios.map((a) => (
                    <Opcao key={a.id} ativa={p.audio === a.id} aoEscolher={() => p.aoEscolherAudio(a.id)} titulo={a.label} />
                  ))}
                </div>
              </>
            )}
            {!p.versoes.length && p.audios.length <= 1 && (
              <div className="pa-lista">
                <Opcao ativa titulo={p.audios[0]?.label || p.rotuloVersao(p.versao)} detalhe="Este vídeo tem um áudio só." desligada />
              </div>
            )}
          </>
        );
      case 'legendas':
        return (
          <>
            <div className="pa-lista">
              <Opcao ativa={!p.legendaExterna && p.legenda === -1} aoEscolher={() => p.aoEscolherLegenda('-1')} titulo="Desligadas" />
              {p.legendas.map((l) => (
                <Opcao key={`s-${l.id}`} ativa={!p.legendaExterna && p.legenda === l.id} aoEscolher={() => p.aoEscolherLegenda(String(l.id))} titulo={l.label} />
              ))}
              {p.legendasExternas.map((l) => (
                <Opcao key={`e-${l.id}`} ativa={p.legendaExterna === l.id} aoEscolher={() => p.aoEscolherLegenda(`ext:${l.id}`)} titulo={l.rotulo} />
              ))}
            </div>
            {p.avisoLegenda && <p className="pa-aviso">{p.avisoLegenda}</p>}
            {p.legendaExterna && (
              <>
                <h4 className="pa-sub">Sincronia</h4>
                <div className="pa-passo">
                  <button type="button" onClick={() => p.aoMudarAtrasoLegenda(Math.max(-5, p.atrasoLegenda - 0.25))}
                    aria-label="Adiantar a legenda" data-focusable="true" data-nav-group="player-ajustes">−</button>
                  <span>
                    <strong>{p.atrasoLegenda === 0 ? 'Original' : `${numero(Math.abs(p.atrasoLegenda))} s`}</strong>
                    <small>{p.atrasoLegenda === 0 ? 'Legenda no tempo do arquivo' : p.atrasoLegenda > 0 ? 'Legenda atrasada' : 'Legenda adiantada'}</small>
                  </span>
                  <button type="button" onClick={() => p.aoMudarAtrasoLegenda(Math.min(5, p.atrasoLegenda + 0.25))}
                    aria-label="Atrasar a legenda" data-focusable="true" data-nav-group="player-ajustes">+</button>
                </div>
              </>
            )}
            <h4 className="pa-sub">Tamanho</h4>
            <Chips valor={estilo.tamanho} opcoes={OPCOES.tamanho} aoEscolher={(v) => definirEstiloDeLegenda({ tamanho: v })} />
            <h4 className="pa-sub">Cor</h4>
            <Chips valor={estilo.cor} opcoes={OPCOES.cor} aoEscolher={(v) => definirEstiloDeLegenda({ cor: v })} />
            <h4 className="pa-sub">Fundo</h4>
            <Chips valor={estilo.fundo} opcoes={OPCOES.fundo} aoEscolher={(v) => definirEstiloDeLegenda({ fundo: v })} />
            <h4 className="pa-sub">Posição</h4>
            <Chips valor={estilo.posicao} opcoes={OPCOES.posicao} aoEscolher={(v) => definirEstiloDeLegenda({ posicao: v })} />
          </>
        );
      case 'velocidade':
        return (
          <div className="pa-lista">
            {VELOCIDADES.map((v) => (
              <Opcao key={v} ativa={p.velocidade === v} aoEscolher={() => p.aoMudarVelocidade(v)} titulo={rotuloVelocidade(v)} />
            ))}
          </div>
        );
      case 'imagem':
        return (
          <>
            <h4 className="pa-sub pa-sub-primeiro">Proporção</h4>
            <Chips valor={p.modoTela} opcoes={MODOS.map((m) => [m, NOME_DO_MODO[m].replace(/ \(.*\)$/, '')] as const)} aoEscolher={p.aoMudarModoTela} />
            <h4 className="pa-sub">Brilho</h4>
            <div className="pa-brilho">
              <input type="range" min={50} max={150} step={5} value={p.brilho} aria-label="Brilho"
                onChange={(e) => p.aoMudarBrilho(Number(e.target.value))}
                style={{ '--pa-preenchido': `${p.brilho - 50}%` } as CSSProperties}
                data-focusable="true" data-nav-group="player-ajustes" />
              <span>{p.brilho}%</span>
              {p.brilho !== 100 && (
                <button type="button" className="pa-chip" onClick={() => p.aoMudarBrilho(100)} data-focusable="true" data-nav-group="player-ajustes">Normal</button>
              )}
            </div>
          </>
        );
      case 'reproducao':
        return (
          <>
            <h4 className="pa-sub pa-sub-primeiro">Nivelar volume</h4>
            <div className="pa-lista">
              <Opcao ativa={nivelar} aoEscolher={() => mudarNivelar(true)} titulo="Ligado" detalhe="Sobe os diálogos baixos e segura as explosões" />
              <Opcao ativa={!nivelar} aoEscolher={() => mudarNivelar(false)} titulo="Desligado" detalhe="O som como o vídeo vem" />
            </div>
            <h4 className="pa-sub">Ao abrir o Ovion</h4>
            <Chips valor={aoIniciar} opcoes={AO_INICIAR} aoEscolher={setAoIniciar} />
            <h4 className="pa-sub">Menor atraso nos canais ao vivo</h4>
            <Chips valor={atraso} opcoes={ATRASOS} aoEscolher={mudarAtraso} />
            <p className="pa-aviso">Deixa o ao vivo mais perto do tempo real. Se o canal travar, use Equilibrado ou Desligado.</p>
          </>
        );
      case 'pular':
        return (
          <>
            <p className="pa-aviso pa-aviso-topo">Quanto os botões de avançar e voltar (e as setas) pulam.</p>
            <div className="pa-lista">
              {PULOS.map((s) => (
                <Opcao key={s} ativa={p.pulo === s} aoEscolher={() => p.aoMudarPulo(s)} titulo={rotuloPulo(s)} />
              ))}
            </div>
          </>
        );
    }
  };

  return (
    <div
      className={`pa-fundo${largo ? ' largo' : ''}`}
      onClick={(e) => { e.stopPropagation(); p.aoFechar(); }}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <div
        ref={painel}
        className={`pa-painel${atual ? ' com-secao' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Ajustes do vídeo"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="pa-alca" aria-hidden="true" />
        <header className="pa-topo">
          {!largo && atual && (
            <button type="button" className="pa-voltar" onClick={() => setSecao(null)} aria-label="Voltar" data-focusable="true" data-nav-group="player-ajustes">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18 9 12l6-6" /></svg>
            </button>
          )}
          <h3>{!largo && atual ? NOMES[atual] : 'Ajustes do vídeo'}</h3>
          <button type="button" className="pa-fechar" onClick={p.aoFechar} aria-label="Fechar" data-focusable="true" data-nav-group="player-ajustes">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>

        <div className="pa-miolo">
          {(largo || !atual) && (
            <nav className="pa-secoes" aria-label="Seções">
              {ORDEM.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`pa-item${atual === s ? ' ativa' : ''}`}
                  onClick={() => escolherSecao(s)}
                  onFocus={() => passarPelaSecao(s)}
                  aria-current={atual === s ? 'true' : undefined}
                  // TV: o painel abre com o foco na seção aberta (o D-pad foca o data-autofocus da janela nova).
                  data-autofocus={tv && atual === s ? 'true' : undefined}
                  data-focusable="true"
                  data-nav-group="player-ajustes"
                >
                  <span className="pa-item-icone" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICONES[s]}</svg>
                  </span>
                  <span className="pa-item-texto">
                    <strong>{NOMES[s]}</strong>
                    <small>{valores[s]}</small>
                  </span>
                  <svg className="pa-item-seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                </button>
              ))}
            </nav>
          )}
          {atual && (
            <section className="pa-conteudo" key={atual} aria-label={NOMES[atual]}>
              {largo && <h3 className="pa-conteudo-titulo">{NOMES[atual]}</h3>}
              {conteudo(atual)}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

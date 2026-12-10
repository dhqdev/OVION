/**
 * O player das rádios, único para o site todo: o áudio continua ao trocar de
 * tela e a barra do topo mostra o que está tocando. Abrir o Ao vivo para a
 * rádio (e o ao vivo volta), como no app do Mac.
 */
import type Hls from 'hls.js';
import { configQualidade } from '../utils/qualidadeHls';
import { needsProxy, proxyDeVideoLiberado, proxyUrl } from '../utils/streamUrl';
import { ouviu, type Radio } from './radios';
import { aoBloquearExtensao, extensaoBloqueada } from '../plataforma/bloqueioExtensoes';

export type EstadoRadio = 'parado' | 'carregando' | 'tocando' | 'erro';

export interface SituacaoRadio {
  radio: Radio | null;
  estado: EstadoRadio;
}

let audio: HTMLAudioElement | null = null;
let hls: Hls | null = null;
let pedidoAtual = 0;
let situacao: SituacaoRadio = { radio: null, estado: 'parado' };
const ouvintes = new Set<() => void>();

function mudar(proxima: SituacaoRadio) {
  situacao = proxima;
  ouvintes.forEach((fn) => fn());
}

function elemento(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = 'none';
  audio.addEventListener('playing', () => mudar({ ...situacao, estado: 'tocando' }));
  audio.addEventListener('error', () => { if (situacao.radio) mudar({ ...situacao, estado: 'erro' }); });
  return audio;
}

export const atual = (): SituacaoRadio => situacao;

/** Avisa quando muda o que toca. Devolve quem cancela. */
export function assinar(fn: () => void): () => void {
  ouvintes.add(fn);
  return () => { ouvintes.delete(fn); };
}

export function parar(): void {
  pedidoAtual++;
  hls?.destroy();
  hls = null;
  if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
  if (situacao.radio || situacao.estado !== 'parado') mudar({ radio: null, estado: 'parado' });
}

export function tocar(radio: Radio): void {
  const a = elemento();
  hls?.destroy();
  hls = null;
  // Extensão de captura ativa (FlowPick): nada toca, o aviso cobre a tela.
  if (extensaoBloqueada()) return;
  mudar({ radio, estado: 'carregando' });
  const url = needsProxy({ url: radio.url }) && proxyDeVideoLiberado() ? proxyUrl({ url: radio.url }) : radio.url;
  const tocarJa = () => { a.play().then(() => ouviu(radio.nome)).catch(() => mudar({ radio, estado: 'erro' })); };
  if (/\.m3u8(\?|$)/i.test(radio.url) && !a.canPlayType('application/vnd.apple.mpegurl')) {
    // hls.js só desce quando alguém dá play numa rádio HLS: ficava no pacote
    // inicial do site todo (a barra do topo importa este arquivo).
    const pedido = ++pedidoAtual;
    import('hls.js').then(({ default: HlsJs }) => {
      if (pedido !== pedidoAtual) return; // trocou de rádio ou parou enquanto baixava
      if (!HlsJs.isSupported()) { a.src = url; tocarJa(); return; }
      const h = new HlsJs(configQualidade('radio'));
      hls = h;
      h.loadSource(url);
      h.attachMedia(a);
      h.on(HlsJs.Events.ERROR, (_e, d) => { if (d.fatal) mudar({ radio, estado: 'erro' }); });
      tocarJa();
    }).catch(() => { if (pedido === pedidoAtual) mudar({ radio, estado: 'erro' }); });
    return;
  }
  ++pedidoAtual;
  a.src = url;
  tocarJa();
}

// Extensão de captura detectada: a rádio para na hora.
aoBloquearExtensao(() => parar());

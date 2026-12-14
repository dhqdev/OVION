/**
 * Intervalos comerciais do plano grátis.
 *
 * O servidor diz se esta conta vê anúncios (/v1/anuncios: só no plano grátis) e de onde
 * vem o anúncio: uma tag VAST de rede de anúncios ou um vídeo próprio. O VAST é lido aqui
 * mesmo (sem o SDK do Google, que não roda nas TVs antigas): segue os "Wrapper" até o
 * anúncio, escolhe um MP4 e avisa a rede de cada etapa (impressão, quartis, fim, clique),
 * que é como a rede conta e paga.
 */
import { chamarConta, estadoConta } from '../conta/conta';

export interface ConfigAnuncios {
  ligado: boolean; gratis: boolean; vast: string; video: string; link: string; primeiroMin: number; intervaloMin: number;
}

/** Um anúncio pronto para tocar. */
export interface Anuncio {
  video: string;
  /** Para onde vai o toque no anúncio (vazio = nenhum). */
  clique: string;
  /** Pode pular depois de N segundos (null = não pode). */
  pularApos: number | null;
  /** Avisos para a rede (endereços chamados com GET de imagem). */
  rastreio: {
    impressao: string[]; inicio: string[]; primeiroQuartil: string[]; meio: string[]; terceiroQuartil: string[];
    fim: string[]; clique: string[]; pulou: string[]; erro: string[];
  };
}

let guardada: { token: string; em: number; config: ConfigAnuncios | null } | null = null;

/** A configuração desta conta (guardada por 10 min). null = sem anúncios. */
export async function configAnuncios(): Promise<ConfigAnuncios | null> {
  const token = estadoConta().token;
  if (!token) return null;
  if (guardada && guardada.token === token && Date.now() - guardada.em < 10 * 60_000) return guardada.config;
  try {
    const c = await chamarConta<ConfigAnuncios>('GET', '/v1/anuncios');
    guardada = { token, em: Date.now(), config: c.ligado ? c : null };
  } catch {
    guardada = { token, em: Date.now(), config: null };
  }
  return guardada.config;
}

/** Conta o que aconteceu (o painel mostra por dia). Nunca atrapalha o player. */
export function contarAnuncio(evento: 'pedido' | 'exibido' | 'completo' | 'clique' | 'falha'): void {
  void chamarConta('POST', '/v1/anuncios/evento', { evento }).catch(() => { /* sem conta */ });
}

/** Chama os endereços de rastreio da rede (como uma imagem: sem CORS e sem esperar resposta). */
export function avisar(urls: string[]): void {
  for (const u of urls) {
    if (!/^https?:\/\//i.test(u)) continue;
    try { const img = new Image(); img.src = u.replace(/\[(CACHEBUSTING|TIMESTAMP)\]/g, String(Date.now())); } catch { /* segue */ }
  }
}

function rastreioVazio(): Anuncio['rastreio'] {
  return { impressao: [], inicio: [], primeiroQuartil: [], meio: [], terceiroQuartil: [], fim: [], clique: [], pulou: [], erro: [] };
}

function textos(no: Element | Document, seletor: string): string[] {
  return Array.prototype.slice.call(no.getElementsByTagName(seletor))
    .map((e: Element) => (e.textContent || '').trim()).filter(Boolean);
}

/** "00:00:05" ou "5%" (da duração) → segundos. */
function segundos(texto: string | null, duracao: number): number | null {
  if (!texto) return null;
  const pct = /^(\d+(?:\.\d+)?)%$/.exec(texto.trim());
  if (pct) return duracao ? (Number(pct[1]) / 100) * duracao : null;
  const m = /^(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(texto.trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

/** O MP4 que a TV dá conta: o maior até 1280 de largura (TV fraca), senão o menor. */
function escolherMidia(linear: Element): string {
  const midias = Array.prototype.slice.call(linear.getElementsByTagName('MediaFile')) as Element[];
  const mp4 = midias
    .filter((m) => /mp4/i.test(m.getAttribute('type') || '') && (m.textContent || '').trim())
    .map((m) => ({ url: (m.textContent || '').trim(), largura: Number(m.getAttribute('width')) || 0 }));
  if (!mp4.length) return '';
  const cabem = mp4.filter((m) => m.largura <= 1280).sort((a, b) => b.largura - a.largura);
  return (cabem[0] || mp4.sort((a, b) => a.largura - b.largura)[0]).url;
}

function trocarMacros(url: string): string {
  return url
    .replace(/\[(CACHEBUSTING|TIMESTAMP)\]|\{(cachebuster|random)\}/gi, String(Date.now()))
    .replace(/\[PAGEURL\]|\{url\}/gi, encodeURIComponent(location.origin));
}

async function baixarXml(url: string): Promise<Document> {
  const controle = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const limite = window.setTimeout(() => controle?.abort(), 6000);
  try {
    const r = await fetch(trocarMacros(url), { credentials: 'include', ...(controle ? { signal: controle.signal } : {}) });
    if (!r.ok) throw new Error(`VAST ${r.status}`);
    const xml = new DOMParser().parseFromString(await r.text(), 'text/xml');
    if (xml.getElementsByTagName('parsererror').length) throw new Error('VAST inválido');
    return xml;
  } finally {
    window.clearTimeout(limite);
  }
}

/** Lê a tag VAST (seguindo até 4 Wrappers) e devolve um anúncio linear em MP4, ou null. */
export async function lerVast(tag: string): Promise<Anuncio | null> {
  const rastreio = rastreioVazio();
  let url = tag;
  for (let nivel = 0; nivel < 5; nivel++) {
    const xml = await baixarXml(url);
    const ad = xml.getElementsByTagName('Ad')[0];
    if (!ad) { avisar(textos(xml, 'Error')); return null; }
    rastreio.impressao.push(...textos(ad, 'Impression'));
    rastreio.erro.push(...textos(ad, 'Error'));
    for (const t of Array.prototype.slice.call(ad.getElementsByTagName('Tracking')) as Element[]) {
      const ev = t.getAttribute('event') || '';
      const alvo = ({ start: 'inicio', firstQuartile: 'primeiroQuartil', midpoint: 'meio', thirdQuartile: 'terceiroQuartil',
        complete: 'fim', skip: 'pulou' } as Record<string, keyof Anuncio['rastreio']>)[ev];
      if (alvo && t.textContent?.trim()) rastreio[alvo].push(t.textContent.trim());
    }
    rastreio.clique.push(...textos(ad, 'ClickTracking'));
    const wrapper = ad.getElementsByTagName('Wrapper')[0];
    if (wrapper) {
      const proximo = textos(wrapper, 'VASTAdTagURI')[0];
      if (!proximo) return null;
      url = proximo;
      continue;
    }
    const linear = ad.getElementsByTagName('Linear')[0];
    if (!linear) return null;
    const video = escolherMidia(linear);
    if (!video) { avisar(rastreio.erro.map((e) => e.replace('[ERRORCODE]', '403'))); return null; }
    const duracao = segundos(textos(linear, 'Duration')[0] || null, 0) || 0;
    return {
      video,
      clique: textos(linear, 'ClickThrough')[0] || '',
      pularApos: segundos(linear.getAttribute('skipoffset'), duracao),
      rastreio,
    };
  }
  return null;
}

/** O anúncio do próximo intervalo: primeiro a rede (VAST), senão o vídeo próprio. */
export async function proximoAnuncio(c: ConfigAnuncios): Promise<Anuncio | null> {
  contarAnuncio('pedido');
  if (c.vast) {
    try {
      const a = await lerVast(c.vast);
      if (a) return a;
    } catch { /* rede sem anúncio ou fora: cai no próprio */ }
  }
  if (c.video) return { video: c.video, clique: c.link, pularApos: null, rastreio: rastreioVazio() };
  return null;
}

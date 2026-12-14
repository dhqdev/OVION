/**
 * O balancer de provedores do servidor (backend/ovion/provedores).
 *
 * O servidor sabe quais servidores de vídeo e quais provedores estão de pé, porque junta o que
 * todos os aparelhos contam. Daqui o app:
 *
 * - reordena os links pela saúde de cada servidor (`ordenarPeloPlacar`): o que caiu vai para o
 *   fim, sem sumir. A lista dos servidores com problema fica guardada aqui e se renova sozinha,
 *   e só o nome do servidor sai do aparelho, nunca o link;
 * - pede as fontes de reserva (`fontesDeReserva`): os players dos provedores (WarezCDN, VidFast),
 *   que abrem em iframe quando nenhum link direto tocou. Só no navegador e no celular: as TVs
 *   antigas não rodam esses players;
 * - conta se a fonte tocou ou falhou (`relatarFonte`), que é o que faz o placar aprender.
 *
 * Tudo aqui é opcional: sem conta, sem servidor ou com erro, o app segue como antes.
 */
import { CONTA_API, estadoConta } from '../conta/conta';
import { ehTv } from '../plataforma/tv';

export interface FonteReserva {
  url: string;
  modo: 'iframe' | 'direto';
  provedor: string;
  versao?: string;
  rotulo?: string;
  logo?: string;
}

export interface PedidoDeFontes {
  tipo: 'filme' | 'serie' | 'canal';
  tmdbId?: number;
  imdbId?: string;
  temporada?: number;
  episodio?: number;
  canal?: string;
}

function token(): string | null {
  return estadoConta().token ?? null;
}

function comTempo(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  const parar = () => { clearTimeout(t); ctl.abort(); };
  if (signal) {
    if (signal.aborted) parar();
    else signal.addEventListener('abort', parar, { once: true });
  }
  return ctl.signal;
}

/**
 * Fonte que só marca "este título toca no player parceiro" (está fora do acervo). O player não
 * tenta tocar o endereço: sem nenhum link de verdade, vai direto para o player parceiro.
 */
export const FONTE_PARCEIRO = 'parceiro://reserva';

/** Os players de reserva cabem aqui? (TV não: os players dos provedores não abrem nelas.) */
/** O servidor liga as APIs de vídeo de terceiros (OVION_PROVEDORES=1)? Desligadas por padrão. */
function provedoresLigados(): boolean {
  return (window as unknown as { __OVION_PROVEDORES__?: boolean }).__OVION_PROVEDORES__ === true;
}

export function reservasPermitidas(): boolean {
  return provedoresLigados() && !ehTv() && !!token();
}

const guardadas = new Map<string, { em: number; fontes: FonteReserva[] }>();
const VALIDADE = 5 * 60 * 1000;

/** Fontes de reserva do título. Lista vazia quando não há (ou quando não deu para perguntar). */
export async function fontesDeReserva(pedido: PedidoDeFontes, signal?: AbortSignal): Promise<FonteReserva[]> {
  if (!reservasPermitidas()) return [];
  const p = new URLSearchParams({ tipo: pedido.tipo });
  if (pedido.tmdbId) p.set('tmdb', String(pedido.tmdbId));
  if (pedido.imdbId && /^tt\d{5,10}$/.test(pedido.imdbId)) p.set('imdb', pedido.imdbId);
  if (pedido.temporada != null) p.set('temporada', String(pedido.temporada));
  if (pedido.episodio != null) p.set('episodio', String(pedido.episodio));
  if (pedido.canal) p.set('canal', pedido.canal.slice(0, 120));
  if (pedido.tipo !== 'canal' && !p.has('tmdb') && !p.has('imdb')) return [];
  if (pedido.tipo === 'canal' && !p.has('canal')) return [];
  const chave = p.toString();
  const guardado = guardadas.get(chave);
  if (guardado && Date.now() - guardado.em < VALIDADE) return guardado.fontes;
  try {
    const r = await fetch(`${CONTA_API}/api/fontes?${chave}`, {
      headers: { Authorization: `Bearer ${token() ?? ''}` },
      signal: comTempo(signal, 5000),
    });
    if (!r.ok) return [];
    const dados = await r.json() as { fontes?: FonteReserva[] };
    // Só https: o endereço vira o src de um iframe dentro do app.
    const fontes = (dados.fontes ?? []).filter((f) => typeof f?.url === 'string' && f.url.startsWith('https://'));
    guardadas.set(chave, { em: Date.now(), fontes });
    if (guardadas.size > 200) guardadas.delete(guardadas.keys().next().value as string);
    return fontes;
  } catch {
    return [];
  }
}

/*
 * Os servidores com problema, guardados aqui para reordenar sem esperar o servidor (trocar de
 * canal tem que ser na hora). A lista se renova sozinha a cada 3 minutos, quando alguém usa.
 */
let problemas: { em: number; fora: Set<string>; instaveis: Set<string> } | null = null;
let buscandoProblemas: Promise<void> | null = null;
const RENOVAR_PROBLEMAS = 3 * 60 * 1000;

function renovarProblemas(): Promise<void> {
  if (buscandoProblemas) return buscandoProblemas;
  if (!token() || (problemas && Date.now() - problemas.em < RENOVAR_PROBLEMAS)) return Promise.resolve();
  buscandoProblemas = fetch(`${CONTA_API}/api/fontes/servidores`, {
    headers: { Authorization: `Bearer ${token() ?? ''}` },
    signal: comTempo(undefined, 4000),
  })
    .then(async (r) => {
      if (!r.ok) { problemas = { em: Date.now(), fora: new Set(), instaveis: new Set() }; return; }
      const d = await r.json() as { fora?: string[]; instaveis?: string[] };
      problemas = { em: Date.now(), fora: new Set(d.fora ?? []), instaveis: new Set(d.instaveis ?? []) };
    })
    .catch(() => undefined)
    .finally(() => { buscandoProblemas = null; });
  return buscandoProblemas;
}

/**
 * Espera a lista de servidores com problema por no máximo `ms` (só a primeira vez demora:
 * depois ela já está guardada). Para quem já espera de qualquer jeito, como o filme que resolve
 * os links antes de tocar.
 */
export async function placarPronto(ms = 1200): Promise<void> {
  const busca = renovarProblemas();
  if (problemas) return;
  await Promise.race([busca, new Promise<void>((ok) => setTimeout(ok, ms))]);
}

function hostDe(url: string): string {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}

/**
 * Reordena na hora pela última lista de servidores com problema: os que estão fora vão para o
 * fim, os instáveis logo antes; a ordem publicada fica dentro de cada grupo. Nada sai da lista.
 */
export function ordenarPeloPlacar<T>(fontes: readonly T[], urlDe: (f: T) => string): T[] {
  void renovarProblemas();
  if (!problemas || fontes.length < 2 || (problemas.fora.size === 0 && problemas.instaveis.size === 0)) return [...fontes];
  const { fora, instaveis } = problemas;
  const grupo = (f: T) => { const h = hostDe(urlDe(f)); return fora.has(h) ? 2 : instaveis.has(h) ? 1 : 0; };
  return fontes.map((f, i) => ({ f, i, g: grupo(f) })).sort((a, b) => a.g - b.g || a.i - b.i).map(({ f }) => f);
}

const relatados = new Map<string, number>();

/**
 * Conta ao servidor se a fonte tocou. Uma vez por fonte e resultado a cada 30 s (o servidor
 * também filtra). Nunca atrapalha o player: falhou, falhou.
 */
export function relatarFonte(url: string, ok: boolean, extra: { motivo?: string; ms?: number; provedor?: string } = {}): void {
  if (!token() || !/^https?:\/\//i.test(url)) return;
  // Sem internet aqui, a culpa não é do servidor do vídeo.
  if (!ok && typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const marca = `${ok ? 1 : 0}|${url}`;
  const agora = Date.now();
  if (agora - (relatados.get(marca) ?? 0) < 30_000) return;
  relatados.set(marca, agora);
  if (relatados.size > 500) relatados.delete(relatados.keys().next().value as string);
  // Só o servidor importa para o placar: o caminho (que pode ter usuário e senha de uma lista
  // Xtream da pessoa) não sai do aparelho. O provedor de reserva vai inteiro (é endereço público).
  let enviada = url;
  if (!extra.provedor) {
    try { enviada = `${new URL(url).origin}/`; } catch { return; }
  }
  const corpo: Record<string, unknown> = { url: enviada.slice(0, 2048), ok };
  if (extra.motivo) corpo.motivo = extra.motivo.slice(0, 200);
  if (extra.ms != null && Number.isFinite(extra.ms)) corpo.ms = Math.max(0, Math.min(600_000, Math.round(extra.ms)));
  if (extra.provedor) corpo.provedor = extra.provedor.slice(0, 40);
  try {
    void fetch(`${CONTA_API}/api/fontes/relato`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token() ?? ''}` },
      body: JSON.stringify(corpo),
      keepalive: true,
    }).catch(() => undefined);
  } catch { /* navegador antigo sem keepalive: deixa para lá */ }
}

const noParceiroGuardado = new Map<string, { em: number; tem: boolean }>();
const VALIDADE_NO_PARCEIRO = 30 * 60 * 1000;

/**
 * Dos ids do TMDB, os que tocam no player parceiro (títulos fora do acervo). Vazio na TV, sem
 * conta ou com erro: aí o app só mostra o que está no acervo, como antes.
 */
export async function noParceiro(tipo: 'filme' | 'serie', ids: number[], signal?: AbortSignal): Promise<Set<number>> {
  const tem = new Set<number>();
  if (!reservasPermitidas() || !ids.length) return tem;
  const agora = Date.now();
  const perguntar: number[] = [];
  for (const id of new Set(ids.filter((i) => Number.isInteger(i) && i > 0))) {
    const g = noParceiroGuardado.get(`${tipo}${id}`);
    if (g && agora - g.em < VALIDADE_NO_PARCEIRO) { if (g.tem) tem.add(id); } else perguntar.push(id);
  }
  for (let i = 0; i < perguntar.length; i += 500) {
    const lote = perguntar.slice(i, i + 500);
    try {
      const r = await fetch(`${CONTA_API}/api/fontes/disponiveis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token() ?? ''}` },
        body: JSON.stringify({ tipo, tmdbs: lote }),
        signal: comTempo(signal, 8000),
      });
      if (!r.ok) break;
      const achados = new Set(((await r.json()) as { tem?: number[] }).tem ?? []);
      for (const id of lote) {
        noParceiroGuardado.set(`${tipo}${id}`, { em: agora, tem: achados.has(id) });
        if (achados.has(id)) tem.add(id);
      }
    } catch {
      break;
    }
  }
  if (noParceiroGuardado.size > 5000) noParceiroGuardado.clear();
  return tem;
}

/**
 * Sem lista nem addon: dos títulos do TMDB (busca, fileiras), só os que o player parceiro tem.
 * Assim o cliente não vê capa que não abre.
 */
export async function soNoParceiro<T extends { type?: string; tmdbId?: number }>(itens: T[], signal?: AbortSignal): Promise<T[]> {
  const ids = (serie: boolean) => itens.filter((i) => (i.type === 'series') === serie && i.tmdbId).map((i) => i.tmdbId!);
  const [filmes, series] = await Promise.all([noParceiro('filme', ids(false), signal), noParceiro('serie', ids(true), signal)]);
  return itens.filter((i) => !!i.tmdbId && (i.type === 'series' ? series : filmes).has(i.tmdbId));
}

export interface FichaOmdb {
  imdb?: string; titulo?: string; ano?: string; sinopse?: string; poster?: string; nota?: number;
  generos?: string; duracao?: string; classificacao?: string; direcao?: string; elenco?: string;
}

let omdbDesligadoAte = 0;

/**
 * Reserva de dados do título pelo OMDb (só com chave no servidor), pelo IMDb ou pelo nome e ano.
 * null quando não tem, quando o servidor está sem chave ou em qualquer erro.
 */
export async function fichaOmdb(
  pedido: { imdb?: string; titulo?: string; ano?: string }, signal?: AbortSignal,
): Promise<FichaOmdb | null> {
  if (!token() || Date.now() < omdbDesligadoAte) return null;
  const p = new URLSearchParams();
  if (pedido.imdb && /^tt\d{5,10}$/.test(pedido.imdb)) p.set('imdb', pedido.imdb);
  else if (pedido.titulo?.trim()) {
    // "Nome (2002)" do acervo: o ano vai à parte.
    const m = /^(.*?)\s*\((\d{4})\)\s*$/.exec(pedido.titulo.trim());
    p.set('titulo', (m ? m[1] : pedido.titulo.trim()).slice(0, 200));
    const ano = /^\d{4}$/.test(pedido.ano ?? '') ? pedido.ano! : m?.[2];
    if (ano) p.set('ano', ano);
  } else return null;
  try {
    const r = await fetch(`${CONTA_API}/api/info/omdb?${p.toString()}`, {
      headers: { Authorization: `Bearer ${token() ?? ''}` },
      signal: comTempo(signal, 6000),
    });
    if (r.status === 404) {
      // Servidor sem chave do OMDb: não pergunta de novo por um tempo.
      const corpo = await r.json().catch(() => null) as { erro?: string; detail?: { erro?: string } } | null;
      if ((corpo?.erro ?? corpo?.detail?.erro) === 'omdb') omdbDesligadoAte = Date.now() + 30 * 60 * 1000;
      return null;
    }
    if (!r.ok) return null;
    return ((await r.json()) as { ficha?: FichaOmdb }).ficha ?? null;
  } catch {
    return null;
  }
}

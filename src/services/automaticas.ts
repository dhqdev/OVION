/**
 * Ao vivo e Rádios automáticos: o que o servidor monta sozinho para quem ficou sem lista
 * (ou quando a lista não respondeu). O cliente não preenche nada.
 *
 *   /api/fontes/canais  canais abertos (link direto, tocam até na TV) e os dos parceiros
 *                       (só página: ficam fora na TV; ao tocar, o player pede a fonte pelo nome)
 *   /api/fontes/radios  rádios abertas (Radio Browser)
 *
 * A última resposta fica no aparelho para a tela abrir na hora; a nova vem por trás.
 */
import { CONTA_API, estadoConta } from '../conta/conta';
import type { Channel, ChannelSource } from '../types/channel';
import { FONTE_PARCEIRO, reservasPermitidas } from './balancer';
import type { Radio } from './radios';

const GUARDADO_CANAIS = 'ovion-canais-auto-v1';
const GUARDADO_RADIOS = 'ovion-radios-auto-v1';
/** Depois disso a lista guardada ainda aparece, mas pede a nova. */
const RENOVAR_MS = 3 * 60 * 60 * 1000;

interface CanalAuto {
  id: string; nome: string; logo?: string; categoria?: string; fontes?: ChannelSource[]; parceiro?: boolean;
}

/** Há servidor do Ovion e conta: dá para pedir as listas automáticas. */
export function automaticasPermitidas(): boolean {
  return !!(window as unknown as { __OVION_SERVIDOR__?: boolean }).__OVION_SERVIDOR__ && !!estadoConta().token;
}

function lerGuardado<T>(chave: string): { em: number; itens: T[] } | null {
  try {
    const bruto = localStorage.getItem(chave);
    if (!bruto) return null;
    const g = JSON.parse(bruto) as { em?: number; itens?: T[] };
    return Array.isArray(g.itens) ? { em: Number(g.em) || 0, itens: g.itens } : null;
  } catch {
    return null;
  }
}

function guardar<T>(chave: string, itens: T[]): void {
  try { localStorage.setItem(chave, JSON.stringify({ em: Date.now(), itens })); } catch { /* disco cheio: segue sem guardar */ }
}

async function pedir<T>(caminho: string, campo: string): Promise<T[] | null> {
  if (!automaticasPermitidas()) return null;
  const controle = new AbortController();
  const limite = window.setTimeout(() => controle.abort(), 20_000);
  try {
    const r = await fetch(`${CONTA_API}${caminho}`, {
      headers: { Authorization: `Bearer ${estadoConta().token ?? ''}` },
      signal: controle.signal,
    });
    if (!r.ok) return null;
    const dados = await r.json() as Record<string, unknown>;
    return Array.isArray(dados[campo]) ? dados[campo] as T[] : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(limite);
  }
}

function paraCanal(c: CanalAuto): Channel | null {
  const fontes = (c.fontes ?? []).filter((f) => typeof f?.url === 'string' && /^https?:\/\//.test(f.url));
  // Canal só de parceiro: na TV não abre (player em página), então nem aparece.
  if (!fontes.length && (!c.parceiro || !reservasPermitidas())) return null;
  return {
    id: c.id,
    name: c.nome,
    url: fontes[0]?.url ?? FONTE_PARCEIRO,
    logo: c.logo || undefined,
    category: c.categoria || 'TV Aberta',
    ...(fontes.length ? { sources: fontes } : {}),
  };
}

const converter = (itens: CanalAuto[]) => itens.map(paraCanal).filter((c): c is Channel => !!c);

/** Os canais guardados da última vez (rápido, sem rede). */
export function canaisAutomaticosGuardados(): Channel[] {
  return converter(lerGuardado<CanalAuto>(GUARDADO_CANAIS)?.itens ?? []);
}

/** Os canais do servidor; nulo se não deu para pedir (a tela fica com os guardados). */
export async function canaisAutomaticos(forcar = false): Promise<Channel[] | null> {
  const g = lerGuardado<CanalAuto>(GUARDADO_CANAIS);
  if (!forcar && g && Date.now() - g.em < RENOVAR_MS && g.itens.length) return converter(g.itens);
  const itens = await pedir<CanalAuto>('/api/fontes/canais', 'canais');
  if (!itens) return null;
  if (itens.length) guardar(GUARDADO_CANAIS, itens);
  return converter(itens);
}

function paraRadio(r: Partial<Radio>): Radio | null {
  if (!r?.nome || !r.url || !/^https?:\/\//.test(r.url)) return null;
  return { nome: r.nome, url: r.url, logo: r.logo || undefined, pais: /^[a-z]{2}$/.test(r.pais ?? '') ? r.pais! : 'br' };
}

export function radiosAutomaticasGuardadas(): Radio[] {
  return (lerGuardado<Partial<Radio>>(GUARDADO_RADIOS)?.itens ?? []).map(paraRadio).filter((r): r is Radio => !!r);
}

export async function radiosAutomaticas(): Promise<Radio[] | null> {
  const g = lerGuardado<Partial<Radio>>(GUARDADO_RADIOS);
  if (g && Date.now() - g.em < RENOVAR_MS && g.itens.length) return radiosAutomaticasGuardadas();
  const itens = await pedir<Partial<Radio>>('/api/fontes/radios', 'radios');
  if (!itens) return null;
  if (itens.length) guardar(GUARDADO_RADIOS, itens);
  return itens.map(paraRadio).filter((r): r is Radio => !!r);
}

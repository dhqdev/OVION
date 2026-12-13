/**
 * Filmes e séries da TV, prontos do servidor (backend/ovion/rotas/acervo_tv.py).
 *
 * Montar as fileiras aqui exige ler o acervo inteiro (14 MB de texto, 46 mil títulos). No
 * processador de uma TV isso é tela parada por minutos, sem responder ao controle. O servidor
 * cruza tudo e manda só o que a tela mostra; abrir um título baixa só as linhas dele.
 *
 * Vale para o acervo padrão. Com o endereço trocado em Ajustes ou com Minhas listas de filmes
 * (que o servidor não conhece), `acervoNoServidor()` diz não e a tela segue pelo jeito antigo.
 */
import { CONTA_API, estadoConta } from '../conta/conta';
import { ehKids, idadeMaximaKids } from '../perfis/kids';
import { ehTv } from '../plataforma/tv';
import { enderecoPadrao, linkFilmes } from './listas';
import { temVodDeListas } from './minhasListas';

/** Um título como o cartão e a ficha precisam. `tipo`: f filme, s série, a anime, d dorama. */
export interface ItemTv { tipo: string; titulo: string; letra: string; ano: string; capa: string; tmdbId?: number }
export interface FilaTv { titulo: string; genero?: string; colecao?: string; itens: ItemTv[] }
export interface SecaoTv {
  filas: FilaTv[];
  totais: Record<string, number>;
  /** Na entrada: quatro capas para o cartão de cada seção. */
  capas: Record<string, string[]>;
}
export interface TituloTv { titulo: string; ano: string; linhas: string; id?: number; pedaco?: number; episodios?: number }

type Curto = [string, string, string, string, string, number];

/** Filmes e séries desta TV vêm prontos do servidor? */
export function acervoNoServidor(): boolean {
  if (!ehTv() || !estadoConta().token || temVodDeListas()) return false;
  const base = linkFilmes();
  return !!base && base === enderecoPadrao('filmes');
}

const VALIDADE = 10 * 60 * 1000;
const MAX_GUARDADOS = 60;
const guardados = new Map<string, { em: number; pedido: Promise<unknown> }>();

/** null quando não deu (sem rede, servidor fora, título que não existe). */
function pedir<T>(rota: string, parametros: Record<string, string | number | undefined>): Promise<T | null> {
  const partes: string[] = [];
  if (ehKids()) parametros = { ...parametros, idade: idadeMaximaKids() };
  for (const nome of Object.keys(parametros)) {
    const valor = parametros[nome];
    if (valor !== undefined && valor !== '') partes.push(`${nome}=${encodeURIComponent(String(valor))}`);
  }
  const url = `${CONTA_API}/api/acervo/tv/${rota}${partes.length ? `?${partes.join('&')}` : ''}`;
  const pronto = guardados.get(url);
  if (pronto && Date.now() - pronto.em < VALIDADE) return pronto.pedido as Promise<T | null>;
  const pedido = fetch(url, { headers: { Authorization: `Bearer ${estadoConta().token ?? ''}` } })
    .then((r) => (r.ok ? (r.json() as Promise<T>) : null))
    .catch(() => null)
    .then((dados) => {
      // O que falhou não fica guardado: a próxima vez tenta de novo.
      if (!dados && guardados.get(url)?.pedido === pedido) guardados.delete(url);
      return dados;
    });
  guardados.set(url, { em: Date.now(), pedido });
  if (guardados.size > MAX_GUARDADOS) guardados.delete(guardados.keys().next().value as string);
  return pedido;
}

function paraItens(base: string, itens: Curto[]): ItemTv[] {
  return itens.map(([tipo, titulo, letra, ano, capa, id]) => ({
    tipo, titulo, letra, ano,
    capa: comBase(base, capa),
    ...(id > 0 ? { tmdbId: id } : {}),
  }));
}

const comBase = (base: string, capa: string) => (!capa || /^https?:/i.test(capa) ? capa : base + capa);

export async function secaoDaTv(nome: string): Promise<SecaoTv | null> {
  const r = await pedir<{ capa: string; filas: { titulo: string; genero?: string; colecao?: string; itens: Curto[] }[]; totais: Record<string, number>; capas?: Record<string, string[]> }>('secao', { nome });
  if (!r) return null;
  const capas: Record<string, string[]> = {};
  Object.keys(r.capas ?? {}).forEach((s) => { capas[s] = (r.capas?.[s] ?? []).map((c) => comBase(r.capa, c)); });
  return { filas: r.filas.map((f) => ({ ...f, itens: paraItens(r.capa, f.itens) })), totais: r.totais, capas };
}

export interface FiltroDaLista { nome: string; genero?: string; colecao?: string; letra?: string }

export async function listaDaTv(f: FiltroDaLista, pular: number, quantos: number): Promise<{ total: number; itens: ItemTv[] } | null> {
  const r = await pedir<{ capa: string; total: number; itens: Curto[] }>('lista', { ...f, pular, quantos });
  return r && { total: r.total, itens: paraItens(r.capa, r.itens) };
}

export async function buscarNaTv(termo: string): Promise<ItemTv[] | null> {
  const r = await pedir<{ capa: string; itens: Curto[] }>('buscar', { q: termo.trim().slice(0, 80).toLowerCase() });
  return r && paraItens(r.capa, r.itens);
}

/** As linhas do acervo de um título só: as fontes do filme ou os episódios da série. */
export function tituloDaTv(tipo: string, titulo: string, letra: string, ano: string): Promise<TituloTv | null> {
  return pedir<TituloTv>('titulo', { tipo, titulo, letra, ano });
}

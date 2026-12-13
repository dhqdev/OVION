/**
 * A capa de um filme ou série que chegou sem ela.
 *
 * O "Continuar assistindo" e a "Minha lista" que vêm da Conta Ovion (de outro
 * aparelho) trazem só o nome do título, sem a capa. Aqui a capa é procurada:
 * primeiro numa memória deste aparelho, depois no arquivo de fichas do
 * catálogo e, por último, na ficha do TMDB. O que se acha fica guardado, e na
 * próxima vez a capa aparece na hora.
 */
import { useEffect, useState } from 'react';
import { useFichaDe } from './useFichaDe';
import { capaDaFicha, generos as lerGeneros, type Generos, type ItemDestaque } from '../services/vodService';

const CHAVE = 'ovion-capas-v1';
const MAXIMO = 400;

let memoria: Record<string, string> | null = null;
let fichasLidas: Generos | null | undefined;
let pedidoFichas: Promise<Generos | null> | null = null;

const chaveDe = (i: ItemDestaque) => `${i.tipo === 'f' ? 'f' : 's'}|${i.titulo.trim().toLowerCase()}`;

function guardadas(): Record<string, string> {
  if (memoria) return memoria;
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || '{}');
    memoria = v && typeof v === 'object' ? v : {};
  } catch {
    memoria = {};
  }
  return memoria!;
}

function guardar(i: ItemDestaque, capa: string): void {
  const m = guardadas();
  const k = chaveDe(i);
  if (m[k] === capa) return;
  delete m[k];
  m[k] = capa;
  const chaves = Object.keys(m);
  // As mais antigas saem primeiro (a ordem de inserção é a de uso).
  for (let n = 0; n < chaves.length - MAXIMO; n++) delete m[chaves[n]];
  try { localStorage.setItem(CHAVE, JSON.stringify(m)); } catch { /* cheio: fica só na memória */ }
}

/** A capa que já se conhece, sem esperar nada (a do item, a guardada ou a do arquivo de fichas já lido). */
export function capaConhecida(i: ItemDestaque): string | null {
  if (i.capa) return i.capa;
  const g = guardadas()[chaveDe(i)];
  if (g) return g;
  if (fichasLidas) return capaDaFicha(fichasLidas, i.titulo, i.tipo !== 'f', (i as { tmdbId?: string | number }).tmdbId);
  return null;
}

/**
 * O arquivo de fichas (undefined enquanto carrega; null quando não há catálogo). Só é lido
 * quando o cartão precisa (`precisa`): o Início quase todo já vem com capa, e ler as fichas
 * (3 MB, 40 mil títulos) travava a TV antiga por segundos só para montar a tela.
 */
function useFichas(precisa: boolean): Generos | null | undefined {
  const [g, setG] = useState<Generos | null | undefined>(fichasLidas);
  useEffect(() => {
    if (!precisa || fichasLidas !== undefined) return;
    let vivo = true;
    pedidoFichas ??= lerGeneros().catch(() => null).then((x) => { fichasLidas = x; return x; });
    void pedidoFichas.then((x) => { if (vivo) setG(x); });
    return () => { vivo = false; };
  }, [precisa]);
  return g !== undefined ? g : fichasLidas;
}

/** TV antiga (pacote legacy): nunca lê as fichas para um cartão; a capa que falta vem do TMDB. */
const TV_ANTIGA = !!import.meta.env.LEGACY;

/** A capa do título; sem ela no item, procura (fichas e TMDB) e guarda o que achar. */
export function useCapaDe(item: ItemDestaque): string | null {
  const conhecida = item.capa || guardadas()[chaveDe(item)] || '';
  const fichasLidasAqui = useFichas(!conhecida && !TV_ANTIGA);
  const fichas = TV_ANTIGA ? null : fichasLidasAqui;
  const local = conhecida
    || (fichas ? capaDaFicha(fichas, item.titulo, item.tipo !== 'f', (item as { tmdbId?: string | number }).tmdbId) : null);
  // Só pergunta ao TMDB quando as fichas já foram lidas e não tinham a capa.
  const ficha = useFichaDe(local || fichas === undefined ? null : item);
  const achada = local || ficha?.capa || null;
  useEffect(() => {
    if (achada && achada !== item.capa) guardar(item, achada);
  }, [achada, item]);
  return achada;
}

/** Títulos parecidos com um título (ficha e fim do filme) e os rótulos dos cartões. */
import { useEffect, useState } from 'react';
import type { Ficha } from '../services/tmdbService';
import { parecidosCom, parecidosNoAcervo, type ItemPopular } from '../services/populares';
import { useAcervo } from './useAcervo';

export const semAno = (t: string) => t.replace(/\s*\(\d{4}\)\s*$/, '');

/** A cor da classificação indicativa brasileira (L, 10, 12, 14, 16, 18). */
export function classeDaIdade(c: string): string {
  const v = c.trim().toUpperCase().replace(/^A/, '');
  if (v === 'L' || v === 'LIVRE') return 'idade-l';
  const n = parseInt(v, 10);
  if (n >= 18) return 'idade-18';
  if (n >= 16) return 'idade-16';
  if (n >= 14) return 'idade-14';
  if (n >= 12) return 'idade-12';
  if (n >= 10) return 'idade-10';
  return 'idade-l';
}

export function duracaoLegivel(f: Ficha, serie: boolean): string | null {
  if (serie) {
    if (f.temporadas) return `${f.temporadas} temporada${f.temporadas > 1 ? 's' : ''}`;
    return f.duracao ? `${f.duracao} min/ep` : null;
  }
  if (!f.duracao) return null;
  const h = Math.floor(f.duracao / 60);
  const m = f.duracao % 60;
  return h ? `${h}h${m ? ` ${m}min` : ''}` : `${m} min`;
}

/**
 * Os títulos do acervo parecidos com um título: recomendações do TMDB que o
 * acervo tem e, faltando, os do mesmo gênero no acervo. `itens` é null
 * enquanto procura. Usado na ficha e no fim do filme (FimDoTitulo).
 */
export function useSemelhantes(tmdbId: number | null | undefined, serie: boolean, titulo: string, generos?: string[], ligado = true) {
  const { comAcervo, chaveAcervo } = useAcervo();
  const [achados, setAchados] = useState<{ chave: string; itens: ItemPopular[] } | null>(null);
  const chave = `${serie ? 's' : 'f'}|${titulo}|${tmdbId ?? ''}|${chaveAcervo}`;
  const chaveGeneros = (generos ?? []).join(',');

  useEffect(() => {
    if (!ligado) return;
    let vivo = true;
    const alvo = titulo.trim().toLowerCase();
    (async () => {
      // 1) Recomendações do TMDB que existem no acervo.
      const doTmdb = tmdbId ? await parecidosCom(tmdbId, serie, { comAcervo, chaveAcervo }).catch(() => [] as ItemPopular[]) : [];
      const itens = doTmdb.filter((i) => i.titulo.trim().toLowerCase() !== alvo);
      // 2) Poucas (ou o título nem está no TMDB): completa com os do mesmo gênero no acervo.
      if (comAcervo && itens.length < 12) {
        const excluir = new Set(itens.map((i) => `${i.tipo === 'f' ? 'f' : 's'}|${i.titulo.trim().toLowerCase()}`));
        excluir.add(`${serie ? 's' : 'f'}|${alvo}`);
        const extras = await parecidosNoAcervo(titulo, serie, {
          chaveAcervo, generos: chaveGeneros ? chaveGeneros.split(',') : undefined, excluir, quantos: 24 - itens.length,
        }).catch(() => [] as ItemPopular[]);
        itens.push(...extras);
      }
      if (vivo) setAchados({ chave, itens });
    })().catch(() => { if (vivo) setAchados({ chave, itens: [] }); });
    return () => { vivo = false; };
  }, [ligado, tmdbId, serie, comAcervo, chaveAcervo, chave, titulo, chaveGeneros]);

  return { itens: achados?.chave === chave ? achados.itens : null, chave };
}


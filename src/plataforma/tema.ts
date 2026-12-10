/**
 * A cor do Ovion: uma só, fixa. Não há escolha de cor, fundo, tamanho de texto
 * nem de acessibilidade nos Ajustes.
 *
 * As cores moram em `src/index.css` (:root) e o CSS do site as usa por
 * variáveis (vite.config.ts, `temaCss`). Aqui só se limpa o que versões antigas
 * deixaram no aparelho (cor escolhida, fundo, tamanho do texto, negrito,
 * contraste…), para todo mundo ver o mesmo Ovion.
 */

/** O gradiente do Ovion: lilás → violeta. Para quem desenha fora do CSS (SVG, canvas). */
export const COR_DO_OVION = {
  inicio: '#a78bfa',
  fim: '#7c3aed',
  acento: '#a78bfa',
  roxo: '#8b5cf6',
  fundo: '#0b0a12',
} as const;

const CHAVE_ANTIGA = 'saimo-tema';
const MARCAS_ANTIGAS = ['tamanho', 'negrito', 'contraste', 'focoForte', 'espacado', 'legivel', 'destacar', 'animacoes'];
const VARIAVEIS_ANTIGAS = ['--saimo-acento', '--saimo-acento-rgb', '--saimo-roxo', '--saimo-roxo-rgb', '--saimo-roxo-claro', '--saimo-roxo-escuro', '--saimo-fundo'];

export function iniciarTema(): void {
  if (typeof document === 'undefined') return;
  const raiz = document.documentElement;
  try { localStorage.removeItem(CHAVE_ANTIGA); } catch { /* sem armazenamento */ }
  for (const m of MARCAS_ANTIGAS) delete raiz.dataset[m];
  // Cores postas à mão no <html> por versões antigas venceriam as do CSS.
  for (const v of VARIAVEIS_ANTIGAS) raiz.style.removeProperty(v);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COR_DO_OVION.fundo);
}

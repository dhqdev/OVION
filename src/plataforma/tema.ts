/**
 * A cor do Ovion: uma só, fixa. Não há escolha de cor, fundo, tamanho de texto
 * nem de acessibilidade nos Ajustes.
 *
 * As cores moram em `src/index.css` (:root) e o CSS do site as usa por
 * variáveis (vite.config.ts, `temaCss`). Aqui só se limpa o que versões antigas
 * deixaram no aparelho (cor escolhida, fundo, tamanho do texto, negrito,
 * contraste…), para todo mundo ver o mesmo Ovion.
 */

const CHAVE_ANTIGA = 'saimo-tema';
const MARCAS_ANTIGAS = ['tamanho', 'negrito', 'contraste', 'focoForte', 'espacado', 'legivel', 'destacar', 'animacoes'];
const VARIAVEIS_ANTIGAS = ['--ovion-acento', '--ovion-acento-rgb', '--ovion-roxo', '--ovion-roxo-rgb', '--ovion-roxo-claro', '--ovion-roxo-escuro', '--ovion-fundo'];

export function iniciarTema(): void {
  if (typeof document === 'undefined') return;
  const raiz = document.documentElement;
  try { localStorage.removeItem(CHAVE_ANTIGA); } catch { /* sem armazenamento */ }
  for (const m of MARCAS_ANTIGAS) delete raiz.dataset[m];
  // Cores postas à mão no <html> por versões antigas venceriam as do CSS.
  for (const v of VARIAVEIS_ANTIGAS) raiz.style.removeProperty(v);
  // A cor da barra de status vem do index.html (violeta no celular, escura no resto).
}

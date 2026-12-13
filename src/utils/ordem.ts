/**
 * Ordem alfabética em português, com um dicionário só para o app inteiro.
 *
 * `a.localeCompare(b, 'pt-BR')` monta o dicionário de novo a CADA comparação no navegador das TVs
 * antigas (Chromium 38): ordenar 415 canais travava a tela por 6 segundos, e a lista era
 * ordenada três vezes ao abrir o Ao vivo. O `Intl.Collator` guardado faz o mesmo em milésimos.
 */
let comparador: ((a: string, b: string) => number) | null = null;

export function compararPt(a: string, b: string): number {
  if (!comparador) {
    try { comparador = new Intl.Collator('pt-BR').compare; } catch { comparador = (x, y) => (x < y ? -1 : x > y ? 1 : 0); }
  }
  return comparador(a, b);
}

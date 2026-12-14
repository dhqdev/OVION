/**
 * De quanto em quanto tempo anda cada quadrado da trilha da TV: 10 segundos, como nos apps de
 * streaming. Segurando a seta, o player pula vários passos de uma vez (MoviePlayer, andarQuadros).
 */
export const PASSO_DOS_QUADROS = 10;

/** O próximo ponto da grade de 10 em 10 segundos, para o lado pedido, `vezes` passos adiante. */
export function proximoPonto(atual: number, lado: -1 | 1, vezes = 1): number {
  const p = PASSO_DOS_QUADROS;
  const base = lado > 0 ? Math.floor(atual / p + 1e-6) * p : Math.ceil(atual / p - 1e-6) * p;
  return base + lado * p * vezes;
}

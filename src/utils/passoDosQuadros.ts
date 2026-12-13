/** De quanto em quanto tempo anda cada quadrado: título curto pede passo menor. */
export function passoDosQuadros(duracao: number): number {
  return duracao < 12 * 60 ? 10 : duracao < 70 * 60 ? 20 : 30;
}

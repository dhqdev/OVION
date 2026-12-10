/** Desenho da marca do Ovion (a "órbita"), usado pela marca e pela abertura animada. */
export const ORBITA = {
  r: 36,
  traco: 12,
  /** 2πr: comprimento total do anel. */
  volta: 226.2,
  /** Parte desenhada do anel; o resto é a abertura onde mora o ponto. */
  arco: 184,
  /** Giro do começo do traço para a abertura ficar a -45° (canto de cima à direita). */
  giro: -11,
  ponto: { x: 75.5, y: 24.5, r: 7 },
  play: 'M41.5 36.2c0-3.1 3.4-5 6-3.4l19.3 12.6c2.4 1.6 2.4 5.1 0 6.7L47.5 64.7c-2.6 1.7-6-.2-6-3.4Z',
} as const;

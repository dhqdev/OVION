/**
 * Régua única de "celular" (a mesma do CSS): tela estreita, ou celular
 * deitado. Deitado o iPhone passa dos 768 px de largura e caía no layout de
 * computador (menu no alto, destaque da altura da janela); toque e pouca
 * altura dizem que é celular.
 */
export const CONSULTA_CELULAR = '(max-width: 768px), (orientation: landscape) and (max-height: 520px) and (pointer: coarse)';
/** Só o celular deitado. */
export const CONSULTA_CELULAR_DEITADO = '(orientation: landscape) and (max-height: 520px) and (pointer: coarse)';

export function ehCelularAgora(): boolean {
  try { return window.matchMedia(CONSULTA_CELULAR).matches; } catch { return window.innerWidth <= 768; }
}

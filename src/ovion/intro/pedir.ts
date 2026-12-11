/** Evento que pede a intro do Ovion (ouvido por IntroAoEntrar). */
export const EVENTO_INTRO = 'ovion-intro';

/** Entrou de novo no mesmo perfil pela escolha (sem recarregar a página): toca a intro. */
export function pedirIntro(): void {
  window.dispatchEvent(new Event(EVENTO_INTRO));
}

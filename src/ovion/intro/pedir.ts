export const EVENTO_INTRO = 'ovion-intro';
const CHAVE_SEGUE = 'ovion-intro-segue';

export type PedidoIntro = {
  /** Chamado no fim da intro (ou quando ela é pulada), com a intro ainda na tela: para trocar de perfil por baixo. */
  depois?: () => void;
  /** Marcado por quem tocou a intro. */
  atendido?: boolean;
};

/** Toca a intro agora. Com `depois`, ela fica na marca pronta no fim e chama `depois` (troca de perfil). */
export function pedirIntro(depois?: () => void): void {
  const pedido: PedidoIntro = { depois };
  window.dispatchEvent(new CustomEvent<PedidoIntro>(EVENTO_INTRO, { detail: pedido }));
  // Ninguém para tocar (fora do app): segue direto.
  if (!pedido.atendido) depois?.();
}

/** Como a intro acabou na página anterior, antes de trocar de perfil: a página nova continua dali. */
export type Seguimento = 'fim' | 'pulou';

export function marcarSeguimento(como: Seguimento): void {
  try { sessionStorage.setItem(CHAVE_SEGUE, como); } catch { /* sem sessionStorage: a intro toca de novo */ }
}
export function lerSeguimento(): Seguimento | null {
  try {
    const v = sessionStorage.getItem(CHAVE_SEGUE);
    return v === 'fim' || v === 'pulou' ? v : null;
  } catch { return null; }
}
export function limparSeguimento(): void {
  try { sessionStorage.removeItem(CHAVE_SEGUE); } catch { /* nada */ }
}

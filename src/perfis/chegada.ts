/**
 * A chegada no perfil: depois da animação da escolha, a luz roxa que cobriu a
 * tela se abre no app do perfil, com a segunda parte da vinheta
 * (plataforma/somEntrada.ts). Trocar de perfil recarrega a página, então a
 * escolha deixa um aviso no sessionStorage e a página nova faz a chegada. O
 * index.html já pinta a luz antes do app carregar, para não piscar no meio.
 */

const CHAVE = 'ovion-chegada';
/** Depois disso, o aviso não vale mais (a página demorou demais ou caiu em outra tela). */
const VALIDADE_MS = 8000;

function lerAviso(): number {
  try {
    const v = Number(sessionStorage.getItem(CHAVE));
    sessionStorage.removeItem(CHAVE);
    return v && Date.now() - v < VALIDADE_MS ? v : 0;
  } catch { return 0; }
}

let pendente = lerAviso();

/** Esta página abriu vindo da troca de perfil (aí a logo animada de abertura não roda de novo). */
export const abriuTrocandoDePerfil = pendente > 0;

const ouvintes = new Set<() => void>();

/** Antes de trocar de perfil (a página vai recarregar). */
export function avisarChegadaNaProximaPagina(): void {
  try { sessionStorage.setItem(CHAVE, String(Date.now())); } catch { /* sem sessionStorage: sem chegada */ }
}

/** Entrou no mesmo perfil (sem recarregar): a chegada é agora. */
export function chegarAgora(): void {
  pendente = Date.now();
  ouvintes.forEach((f) => f());
}

/** Pega a chegada que estiver esperando (uma vez só). */
export function pegarChegada(): boolean {
  const vale = pendente > 0 && Date.now() - pendente < VALIDADE_MS;
  pendente = 0;
  return vale;
}

export function aoChegar(f: () => void): () => void {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}

/** A luz que o index.html pôs antes do app carregar. */
export function tirarLuzDoCarregamento(): void {
  document.documentElement.classList.remove('chegando');
}

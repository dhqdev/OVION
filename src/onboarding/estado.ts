/**
 * Onboarding: marcado ao criar a conta (Portao, cadastro) e desmarcado no fim.
 * Fica no aparelho, por e-mail: quem cria a conta aqui faz o onboarding aqui.
 */
const CHAVE = 'ovion-onboarding';
export const EVENTO_ONBOARDING = 'ovion-onboarding-mudou';

interface Pendente { email: string; nome: string; em: number }

function ler(): Pendente | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    return v && typeof v.email === 'string' ? v : null;
  } catch { return null; }
}

export function marcarOnboarding(email: string, nome: string): void {
  try { localStorage.setItem(CHAVE, JSON.stringify({ email: email.trim().toLowerCase(), nome: nome.trim(), em: Date.now() })); } catch { /* sem armazenamento */ }
  window.dispatchEvent(new Event(EVENTO_ONBOARDING));
}

export function concluirOnboarding(): void {
  try { localStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ }
  window.dispatchEvent(new Event(EVENTO_ONBOARDING));
}

/** Dados do cadastro que ainda espera o onboarding (null = nada pendente). */
export function onboardingDe(): Pendente | null {
  const p = ler();
  // Uma semana depois, ou já sem a conta, não aparece mais.
  if (!p || Date.now() - p.em > 7 * 86_400_000) return null;
  return p;
}

export function onboardingPendente(): boolean {
  return onboardingDe() !== null;
}

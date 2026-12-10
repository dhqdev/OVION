/**
 * Só carrega o onboarding (e o CSS dele) quando há um cadastro esperando por
 * ele: quem já tem conta não baixa nada disso.
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import { EVENTO_ONBOARDING, onboardingPendente } from './estado';

const Onboarding = lazy(() => import('./Onboarding').then((m) => ({ default: m.Onboarding })));

export function PortaOnboarding() {
  const [pendente, setPendente] = useState(onboardingPendente);
  useEffect(() => {
    const f = () => setPendente(onboardingPendente());
    window.addEventListener(EVENTO_ONBOARDING, f);
    return () => window.removeEventListener(EVENTO_ONBOARDING, f);
  }, []);
  return pendente ? <Suspense fallback={null}><Onboarding /></Suspense> : null;
}

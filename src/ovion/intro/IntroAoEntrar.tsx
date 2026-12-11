/**
 * Quando a intro toca: ao entrar no perfil. Se a escolha de perfil abre junto
 * com o app, a intro espera a escolha; se não abre, toca na primeira tela do
 * app. Trocar de perfil recarrega a página, e a intro toca entrando no novo.
 */
import { useEffect, useState } from 'react';
import { IntroOvion } from './IntroOvion';
import { deveEscolherAoAbrir } from '../../perfis/perfis';
import { onboardingPendente } from '../../onboarding/estado';
import { estadoConta } from '../../conta/conta';
import { EVENTO_INTRO } from './pedir';

/** A mesma conta que a escolha de perfil faz para abrir sozinha. */
function escolhaVaiAbrir(): boolean {
  return !onboardingPendente() && deveEscolherAoAbrir(!!estadoConta().token);
}

type Estado = 'antes' | 'esperando' | 'tocando' | 'feita';

export function IntroAoEntrar({ naTelaDoApp }: { naTelaDoApp: boolean }) {
  const [estado, setEstado] = useState<Estado>('antes');
  // Decide uma vez, na primeira tela do app (nunca na apresentação nem nas páginas legais).
  if (estado === 'antes' && naTelaDoApp) setEstado(escolhaVaiAbrir() ? 'esperando' : 'tocando');

  useEffect(() => {
    const tocar = () => setEstado('tocando');
    window.addEventListener(EVENTO_INTRO, tocar);
    return () => window.removeEventListener(EVENTO_INTRO, tocar);
  }, []);

  return estado === 'tocando' ? <IntroOvion aoAcabar={() => setEstado('feita')} /> : null;
}

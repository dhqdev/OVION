/**
 * Quando a intro toca: ao entrar no perfil. Se a escolha de perfil abre junto
 * com o app, a intro espera a escolha; se não abre, toca na primeira tela do
 * app. Trocando de perfil, a intro toca na hora do toque (assim o som pode
 * tocar), apaga no fim e a página recarrega no perfil novo, sem tocar de novo.
 */
import { useEffect, useState } from 'react';
import { IntroOvion } from './IntroOvion';
import { deveEscolherAoAbrir } from '../../perfis/perfis';
import { onboardingPendente } from '../../onboarding/estado';
import { estadoConta } from '../../conta/conta';
import { EVENTO_INTRO, lerSeguimento, limparSeguimento, marcarSeguimento, type PedidoIntro } from './pedir';
import { epocaAtual } from './epocas';
import { prepararSomDaIntro } from './som';

/** A mesma conta que a escolha de perfil faz para abrir sozinha. */
function escolhaVaiAbrir(): boolean {
  return !onboardingPendente() && deveEscolherAoAbrir(!!estadoConta().token);
}

type Estado = 'antes' | 'esperando' | 'tocando' | 'feita';

export function IntroAoEntrar({ naTelaDoApp }: { naTelaDoApp: boolean }) {
  const [estado, setEstado] = useState<Estado>('antes');
  const [seguimento] = useState(lerSeguimento);
  const [depois, setDepois] = useState<{ f: () => void } | null>(null);
  // Decide uma vez, na primeira tela do app (nunca na apresentação nem nas páginas legais).
  if (estado === 'antes' && naTelaDoApp) {
    // Chegando da troca de perfil, a intro já tocou na página de antes.
    setEstado(seguimento ? 'feita' : escolhaVaiAbrir() ? 'esperando' : 'tocando');
  }

  useEffect(() => { if (seguimento) limparSeguimento(); }, [seguimento]);
  // Enquanto a escolha de perfil está aberta, o som já vai baixando.
  useEffect(() => { if (estado === 'esperando') prepararSomDaIntro(epocaAtual()); }, [estado]);

  useEffect(() => {
    const tocar = (e: Event) => {
      const pedido = (e as CustomEvent<PedidoIntro>).detail;
      if (pedido) pedido.atendido = true;
      setDepois(pedido?.depois ? { f: pedido.depois } : null);
      setEstado('tocando');
    };
    window.addEventListener(EVENTO_INTRO, tocar);
    return () => window.removeEventListener(EVENTO_INTRO, tocar);
  }, []);

  if (estado !== 'tocando') return null;
  return (
    <IntroOvion key={depois ? 'trocando' : 'entrando'} segurarNoFim={!!depois} aoAcabar={(pulou) => {
      if (!depois) { setEstado('feita'); return; }
      marcarSeguimento(pulou ? 'pulou' : 'fim');
      depois.f();
    }} />
  );
}

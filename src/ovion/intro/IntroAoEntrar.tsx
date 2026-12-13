/**
 * Quando a intro toca: SÓ quando a pessoa entra num perfil (toca nele na escolha
 * de perfil), nunca em outro momento (regra do david, dez/2026). Abrindo o app
 * sem a escolha de perfil, não toca. Trocando de perfil, a intro toca na hora
 * do toque (assim o som pode tocar), apaga no fim e a página recarrega no
 * perfil novo, sem tocar de novo.
 *
 * Enquanto a escolha está aberta e enquanto a intro toca, as telas principais
 * vão sendo pré-carregadas (plataforma/preCarregar.ts), para tudo estar pronto
 * quando ela acabar.
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import { deveEscolherAoAbrir } from '../../perfis/perfis';
import { onboardingPendente } from '../../onboarding/estado';
import { estadoConta } from '../../conta/conta';
import { EVENTO_INTRO, lerSeguimento, limparSeguimento, marcarSeguimento, type PedidoIntro } from './pedir';
import { epocaAtual } from './epocas';
import { prepararSomDaIntro } from './som';
import { preCarregarTelas } from '../../plataforma/preCarregar';

/**
 * A intro (desenhos, roteiro, enfeites de cada época: um quarto do código de abertura) vem à
 * parte, baixada enquanto a escolha de perfil está na tela.
 */
const carregarIntro = () => import('./IntroOvion');
const IntroOvion = lazy(() => carregarIntro().then((m) => ({ default: m.IntroOvion })));

/**
 * TV antiga (pacote legacy, Chromium 38 a 67): sem intro. O el.animate de lá não tem
 * `.finished`, e montar a cena (centenas de peças em SVG) só para pular custava segundos
 * no processador da TV, na hora de abrir o perfil.
 */
const SEM_INTRO = !!import.meta.env.LEGACY;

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
    setEstado(!SEM_INTRO && !seguimento && escolhaVaiAbrir() ? 'esperando' : 'feita');
  }

  useEffect(() => { if (seguimento) limparSeguimento(); }, [seguimento]);
  // Enquanto a escolha de perfil está aberta, o som já vai baixando.
  useEffect(() => {
    if (estado !== 'esperando') return;
    prepararSomDaIntro(epocaAtual());
    carregarIntro().catch(() => { /* tenta de novo na hora de tocar */ });
  }, [estado]);
  // Escolhendo o perfil ou com a intro na tela: as telas já vão carregando por baixo.
  useEffect(() => {
    if (estado === 'esperando' || estado === 'tocando' || (SEM_INTRO && estado === 'feita' && escolhaVaiAbrir())) preCarregarTelas();
  }, [estado]);

  useEffect(() => {
    // Sem intro: ninguém atende o pedido e a troca de perfil segue direto (pedir.ts).
    if (SEM_INTRO) return;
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
    <Suspense fallback={null}>
    <IntroOvion key={depois ? 'trocando' : 'entrando'} segurarNoFim={!!depois} aoAcabar={(pulou) => {
      if (!depois) { setEstado('feita'); return; }
      marcarSeguimento(pulou ? 'pulou' : 'fim');
      depois.f();
    }} />
    </Suspense>
  );
}

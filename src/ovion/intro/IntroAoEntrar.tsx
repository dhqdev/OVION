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
import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import { deveEscolherAoAbrir } from '../../perfis/perfis';
import { onboardingPendente } from '../../onboarding/estado';
import { estadoConta } from '../../conta/conta';
import { EVENTO_INTRO, lerSeguimento, limparSeguimento, marcarSeguimento, type PedidoIntro } from './pedir';
import { epocaAtual } from './epocas';
import { prepararSomDaIntro } from './som';
import { preCarregarTelas } from '../../plataforma/preCarregar';
import { IntroVideoTv } from './IntroVideoTv';
import { adiantarVideoDaIntro } from './videoTv';

/**
 * A intro (desenhos, roteiro, enfeites de cada época: um quarto do código de abertura) vem à
 * parte, baixada enquanto a escolha de perfil está na tela.
 */
let IntroPronta: typeof import('./IntroOvion').IntroOvion | null = null;
const carregarIntro = () => import('./IntroOvion').then((m) => { IntroPronta = m.IntroOvion; return m; });
const IntroOvion = lazy(() => carregarIntro().then((m) => ({ default: m.IntroOvion })));

/**
 * Cobre a tela enquanto o arquivo da intro ainda não chegou. Sem ela, a escolha de perfil
 * fechava, o Início aparecia com os filmes e só depois a intro entrava por cima.
 */
const CAPA: CSSProperties = {
  position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10000,
  background: 'linear-gradient(170deg, #15103b, #08061c 70%)',
};

/**
 * TV antiga (pacote legacy, Chromium 38 a 67): a intro é o vídeo pronto dela (IntroVideoTv).
 * O el.animate de lá não tem `.finished`, e montar a cena (centenas de peças em SVG) custava
 * segundos no processador da TV, na hora de abrir o perfil.
 */
const TV_ANTIGA = !!import.meta.env.LEGACY;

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
    setEstado(!seguimento && escolhaVaiAbrir() ? 'esperando' : 'feita');
  }

  useEffect(() => { if (seguimento) limparSeguimento(); }, [seguimento]);
  // Enquanto a escolha de perfil está aberta, o som (ou, na TV antiga, o vídeo) já vai baixando.
  useEffect(() => {
    if (estado !== 'esperando') return;
    if (TV_ANTIGA) { adiantarVideoDaIntro(); return; }
    prepararSomDaIntro(epocaAtual());
    carregarIntro().catch(() => { /* tenta de novo na hora de tocar */ });
  }, [estado]);
  // Escolhendo o perfil ou com a intro na tela: as telas já vão carregando por baixo.
  useEffect(() => {
    if (estado === 'esperando' || estado === 'tocando') preCarregarTelas();
  }, [estado]);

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
  const aoAcabar = (pulou: boolean) => {
    if (!depois) { setEstado('feita'); return; }
    marcarSeguimento(pulou ? 'pulou' : 'fim');
    depois.f();
  };
  const chave = depois ? 'trocando' : 'entrando';
  if (TV_ANTIGA) return <IntroVideoTv key={chave} segurarNoFim={!!depois} aoAcabar={aoAcabar} />;
  // Já baixada (o normal: ela baixa enquanto a escolha de perfil está aberta): entra no mesmo
  // quadro em que a escolha fecha. Pelo lazy, o React esperava um instante (uns 400 ms) com o
  // Início à mostra antes de pôr a intro.
  if (IntroPronta) return <IntroPronta key={chave} segurarNoFim={!!depois} aoAcabar={aoAcabar} />;
  return (
    <Suspense fallback={<div style={CAPA} aria-hidden="true" data-intro-capa="" />}>
      <IntroOvion key={chave} segurarNoFim={!!depois} aoAcabar={aoAcabar} />
    </Suspense>
  );
}

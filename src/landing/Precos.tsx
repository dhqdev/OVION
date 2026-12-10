/**
 * Seção de preços da apresentação. Os planos vêm do servidor (/v1/planos, os
 * mesmos que o super admin cadastra); sem servidor, mostra o plano padrão
 * (R$ 4,99 por 30 dias com 3 telas e R$ 10 por tela extra).
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CONTA_API, infoDoServidor } from '../conta/conta';
import { abrirApp } from './config';
import { BotaoEstrela, CartaoHolofote, Revelar, TituloPalavras } from './Efeitos';
import './precos.css';

interface PlanoPublico {
  id: number; nome: string; descricao: string; precoCentavos: number;
  duracaoDias: number; maxAparelhos: number; valorTelaExtraCentavos: number;
}

const PADRAO: PlanoPublico[] = [
  { id: 0, nome: 'Mensal', descricao: '', precoCentavos: 499, duracaoDias: 30, maxAparelhos: 3, valorTelaExtraCentavos: 1000 },
];

const INCLUI = [
  'TV ao vivo com programação',
  'Filmes, séries, animes e doramas',
  'Continue assistindo de onde parou',
  'Perfis para a família e área Kids',
  'TV, celular, tablet e computador',
  'Sem fidelidade: cancele quando quiser',
];

const PERGUNTAS = [
  { p: 'O que conta como uma tela?', r: 'Cada aparelho assistindo ao mesmo tempo. Com 3 telas, três pessoas podem assistir juntas, cada uma no seu perfil.' },
  { p: 'Posso aumentar as telas depois?', r: 'Pode. Cada tela a mais entra no valor da assinatura, e você pode mudar quando quiser.' },
  { p: 'Tem fidelidade ou multa?', r: 'Não. A assinatura vale pelo período pago e você renova só se quiser.' },
  { p: 'Em quais aparelhos funciona?', r: 'TV Box, Smart TVs Samsung e LG, Roku, Android, iPhone pelo navegador, Windows, Mac e Linux.' },
];

function reais(centavos: number): { inteiro: string; centavos: string } {
  const [i, c] = (centavos / 100).toFixed(2).split('.');
  return { inteiro: Number(i).toLocaleString('pt-BR'), centavos: c };
}

function periodo(dias: number): string {
  if (dias === 30 || dias === 31) return 'mês';
  if (dias === 90) return 'trimestre';
  if (dias === 180) return 'semestre';
  if (dias === 365) return 'ano';
  return `${dias} dias`;
}

function Check() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function CartaoPlano({ plano, destaque, diasDeTeste, assinar }: {
  plano: PlanoPublico; destaque: boolean; diasDeTeste: number; assinar: () => void;
}) {
  const extraPorTela = plano.valorTelaExtraCentavos || 0;
  const [telas, setTelas] = useState(plano.maxAparelhos);
  const extras = Math.max(0, telas - plano.maxAparelhos);
  const total = plano.precoCentavos + extras * extraPorTela;
  const v = reais(total);
  const max = plano.maxAparelhos + 5;
  return (
    <div className={`pr-plano ${destaque ? 'destaque' : ''}`}>
      {destaque && <span className="pr-borda" aria-hidden="true" />}
      <CartaoHolofote className="pr-plano-miolo" como="div" cor={destaque ? 'rgba(124, 92, 255, 0.22)' : undefined}>
        <div className="pr-plano-topo">
          <h3>{plano.nome}</h3>
          {destaque && <span className="pr-selo">Mais escolhido</span>}
        </div>
        {plano.descricao && <p className="pr-desc">{plano.descricao}</p>}
        <div className="pr-valor" aria-live="polite">
          <span className="pr-moeda">R$</span>
          <span className="pr-inteiro" key={v.inteiro}>{v.inteiro}</span>
          <span className="pr-cent">,{v.centavos}</span>
          <span className="pr-per">/{periodo(plano.duracaoDias)}</span>
        </div>
        {diasDeTeste > 0 && <p className="pr-teste">{diasDeTeste} dias grátis para testar</p>}

        <div className="pr-telas">
          <div className="pr-telas-rotulo">
            <b>{telas} {telas === 1 ? 'tela' : 'telas'}</b>
            <small>ao mesmo tempo</small>
          </div>
          {extraPorTela > 0 && (
            <div className="pr-passo" role="group" aria-label="Quantidade de telas">
              <button type="button" aria-label="Menos uma tela" disabled={telas <= plano.maxAparelhos} onClick={() => setTelas((t) => t - 1)}>−</button>
              <output>{telas}</output>
              <button type="button" aria-label="Mais uma tela" disabled={telas >= max} onClick={() => setTelas((t) => t + 1)}>+</button>
            </div>
          )}
        </div>
        {extraPorTela > 0 && (
          <p className="pr-extra">
            {extras > 0
              ? `${plano.maxAparelhos} telas inclusas + ${extras} extra${extras > 1 ? 's' : ''} de R$ ${reais(extraPorTela).inteiro},${reais(extraPorTela).centavos}`
              : `Precisa de mais? Cada tela extra sai por R$ ${reais(extraPorTela).inteiro},${reais(extraPorTela).centavos}/${periodo(plano.duracaoDias)}.`}
          </p>
        )}

        <ul className="pr-inclui">
          {INCLUI.map((t) => <li key={t}><span><Check /></span>{t}</li>)}
        </ul>

        {destaque
          ? <BotaoEstrela className="pr-cta" onClick={assinar}>Criar minha conta</BotaoEstrela>
          : <button type="button" className="botao botao-vidro pr-cta" onClick={assinar}>Criar minha conta</button>}
      </CartaoHolofote>
    </div>
  );
}

export function Precos() {
  const navegar = useNavigate();
  const [planos, setPlanos] = useState<PlanoPublico[]>(PADRAO);
  const [diasDeTeste, setDiasDeTeste] = useState(0);

  useEffect(() => {
    let vivo = true;
    fetch(CONTA_API + '/v1/planos')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { planos?: PlanoPublico[] } | null) => {
        const lista = (j?.planos ?? []).filter((p) => p.precoCentavos > 0).slice(0, 3);
        if (vivo && lista.length) setPlanos(lista);
      })
      .catch(() => { /* sem servidor: fica o plano padrão */ });
    void infoDoServidor().then((i) => { if (vivo) setDiasDeTeste(i.diasDeTeste || 0); });
    return () => { vivo = false; };
  }, []);

  const assinar = () => abrirApp(navegar, 'criar');
  const unico = planos.length === 1;

  return (
    <section className="pr" id="precos" aria-labelledby="pr-titulo">
      <div className="pr-cabeca">
        <Revelar><span className="pr-etiqueta">Preços</span></Revelar>
        <TituloPalavras texto="Um preço só. Tudo liberado." className="pr-titulo" />
        <Revelar atraso={120}><p className="pr-sub">Menos que um cafezinho por mês, com TV ao vivo, filmes e séries em todas as telas da casa.</p></Revelar>
        <span id="pr-titulo" hidden>Preços</span>
      </div>

      <div className={`pr-grade ${unico ? 'unico' : ''}`}>
        {planos.map((p, i) => (
          <Revelar key={p.id} atraso={i * 110}>
            <CartaoPlano plano={p} destaque={i === 0} diasDeTeste={diasDeTeste} assinar={assinar} />
          </Revelar>
        ))}
        {unico && (
          <Revelar atraso={160} className="pr-lado">
            <div className="pr-garantias">
              <div><b>{planos[0].maxAparelhos} telas inclusas</b><span>A casa toda assistindo junto.</span></div>
              <div><b>Perfis e Kids</b><span>Um perfil para cada pessoa.</span></div>
              <div><b>Todos os aparelhos</b><span>TV, celular, tablet e PC.</span></div>
              <div><b>Sem fidelidade</b><span>Renova só se quiser.</span></div>
            </div>
          </Revelar>
        )}
      </div>

      <div className="pr-faq">
        {PERGUNTAS.map((q, i) => (
          <Revelar key={q.p} atraso={i * 60}>
            <details>
              <summary>{q.p}<i aria-hidden="true" /></summary>
              <p>{q.r}</p>
            </details>
          </Revelar>
        ))}
      </div>
    </section>
  );
}

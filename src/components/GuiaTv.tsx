import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarraTopo } from './BarraTopo';
import { GuiaInstalacao } from './GuiaInstalacao';
import './AppDownload.css';
import './GuiaTv.css';

/**
 * /na-tv: o passo a passo de como assistir o Ovion na TV, do zero até o
 * primeiro canal, escrito para quem nunca instalou nada numa TV. Escolhe-se a
 * TV (TV Box, Samsung, LG ou outra marca) e a página mostra tudo em ordem:
 * abrir o Ovion na TV, entrar na conta pelo QR com o celular e usar o controle.
 *
 * Samsung e LG abrem primeiro o jeito sem computador (o navegador da própria
 * TV); o app instalado, que pede modo desenvolvedor e computador, fica logo
 * abaixo, fechado, para quem quiser. O download em si continua em /app, que
 * abre já na aba da TV escolhida (/app?aparelho=...).
 */

type TvId = 'tvbox' | 'samsung' | 'lg' | 'navegador';

interface Passo { titulo: string; texto: string }

interface Tv {
  id: TvId;
  aba: string;
  titulo: string;
  sobre: string;
  /** Samsung, LG e outras marcas: como abrir o Ovion pelo navegador da TV, sem instalar nada. */
  navegador?: Passo[];
  /** Samsung e LG: o app instalado (modo desenvolvedor + computador), o que ele pede e quanto demora. */
  app?: { requisito: string; tempo: string };
}

const site = () => window.location.host;

/** Os passos do navegador, com o nome do app de internet de cada marca. */
function pelaInternet(appDeInternet: string, outraMarca = false): Passo[] {
  const passos: Passo[] = [
    {
      titulo: 'Abra o navegador da TV',
      texto: `No controle, aperte o botão de início (o da casinha) e abra ${appDeInternet}.`,
    },
    {
      titulo: 'Digite o endereço do Ovion',
      texto: `Selecione a barra de endereço no alto da tela, digite ${site()} com o teclado que aparece e confirme (OK ou Ir).`,
    },
  ];
  if (outraMarca) {
    passos.push({
      titulo: 'Apareceu a página de apresentação?',
      texto: `Se em vez da tela de entrar (com o QR code) aparecer a página de apresentação do Ovion, digite o endereço assim: ${site()}/?tv=1`,
    });
  }
  passos.push({
    titulo: 'Guarde nos favoritos',
    texto: 'Adicione a página aos favoritos do navegador (geralmente o ícone de estrela). Da próxima vez, é só abrir por lá.',
  });
  return passos;
}

const TVS: Tv[] = [
  {
    id: 'tvbox',
    aba: 'TV Box',
    titulo: 'TV Box, Fire TV Stick, Google TV e Android TV',
    sobre: 'Fire TV Stick, Mi Box, Chromecast com Google TV, TV Box Android e TVs com Google TV ou Android TV (muitas TCL, Sony e Philips)',
  },
  {
    id: 'samsung',
    aba: 'Samsung',
    titulo: 'TV Samsung',
    sobre: 'Smart TVs Samsung (sistema Tizen)',
    navegador: pelaInternet('o app “Internet”'),
    app: { requisito: 'uma TV Samsung de 2019 ou mais nova', tempo: 'uns 40 minutos' },
  },
  {
    id: 'lg',
    aba: 'LG',
    titulo: 'TV LG',
    sobre: 'Smart TVs LG (sistema webOS)',
    navegador: pelaInternet('o app “Navegador da Web” (em algumas TVs, “Web Browser”)'),
    app: { requisito: 'uma TV LG de 2020 ou mais nova (webOS 5 ou mais novo)', tempo: 'uns 20 minutos' },
  },
  {
    id: 'navegador',
    aba: 'Outra TV',
    titulo: 'Outra marca, pelo navegador da TV',
    sobre: 'Qualquer outra Smart TV que tenha navegador de internet: sem instalar nada e sem computador',
    navegador: pelaInternet('o app de internet (pode se chamar “Navegador”, “Internet” ou “Browser”)', true),
  },
];

/** Etapa 2: igual para todas as TVs. Primeiro o caminho que não pede o app no celular. */
const ENTRAR: Passo[] = [
  {
    titulo: 'Deixe a TV na tela do QR code',
    texto: 'Ao abrir o Ovion, a TV mostra um quadrado de pontinhos (o QR code) e, ao lado, um código como ABCD-2345. Deixe essa tela aberta.',
  },
  {
    titulo: 'Aponte a câmera do celular para o QR',
    texto: 'Abra a câmera do celular, a mesma de tirar foto, e aponte para o QR da TV. Vai aparecer um link na tela do celular: toque nele.',
  },
  {
    titulo: 'Confirme no celular',
    texto: 'Se o celular pedir, entre com o e-mail e a senha da sua conta Ovion. Confira se o código no celular é o mesmo da TV e toque em Confirmar. Em poucos segundos, a TV entra sozinha.',
  },
  {
    titulo: 'Escolha quem vai assistir',
    texto: 'A TV pergunta “Quem está assistindo?”. Escolha o seu perfil com as setas e aperte OK. Pronto!',
  },
];

const SE_NAO_DER: Passo[] = [
  {
    titulo: 'A câmera não mostrou o link?',
    texto: 'No celular, abra o Ovion e vá em Ajustes › Aparelhos e acessos. Lá dá para ler o QR (botão “Ler o QR code”) ou digitar o código que aparece na TV.',
  },
  {
    titulo: 'Sem celular por perto?',
    texto: 'Na tela do QR, escolha “Prefiro digitar e-mail e senha” e digite com o controle.',
  },
  {
    titulo: 'O código venceu?',
    texto: 'Ele vale 10 minutos. Na TV, aperte OK em “Gerar novo QR” e comece de novo.',
  },
];

const CONTROLE: Passo[] = [
  {
    titulo: 'Para andar pelo Ovion:',
    texto: 'as setas mudam o que está marcado, o OK abre e o Voltar volta para a tela anterior.',
  },
  {
    titulo: 'Menu:',
    texto: 'aperte a seta para a esquerda até abrir o menu do lado esquerdo da tela. Lá estão Buscar, Início, Ao vivo, Filmes, Favoritos, Rádios e Ajustes.',
  },
  {
    titulo: 'Canais ao vivo:',
    texto: 'com o canal na tela, aperte OK para abrir a lista de canais. Para ir passando os canais, use as setas para os lados: o canal aparece embaixo e o OK troca para ele. Os botões CH+ e CH− do controle trocam de canal na hora. As setas para cima ou para baixo mostram “Ver todos os canais” (a programação) e “Configurações”.',
  },
  {
    titulo: 'Filmes e séries:',
    texto: 'OK pausa e continua. As setas para os lados mostram as cenas do filme de 10 em 10 segundos: escolha uma e aperte OK para assistir dali. A seta para baixo mostra a barra do filme e os botões (áudio, legendas e mais).',
  },
  {
    titulo: 'Trocar de perfil:',
    texto: 'abra o menu da esquerda e desça até a sua foto, no fim do menu.',
  },
];

function IconeTv({ id }: { id: TvId }) {
  const comum = {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
    strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
  };
  if (id === 'navegador') {
    return <svg {...comum}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4M2 8h20" /><circle cx="5" cy="6" r=".5" /></svg>;
  }
  if (id === 'tvbox') {
    return <svg {...comum}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>;
  }
  return <svg {...comum}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4M9 10.5l2 2 4-4" /></svg>;
}

/** O navegador da própria TV já diz qual é: Samsung e LG abrem na aba certa. */
function tvDoAparelho(): TvId {
  const ua = navigator.userAgent;
  if (/Tizen/i.test(ua)) return 'samsung';
  if (/Web0S|webOS|NetCast/i.test(ua)) return 'lg';
  return 'tvbox';
}

function Passos({ lista }: { lista: Passo[] }) {
  return (
    <ol className="install-steps">
      {lista.map((p, i) => (
        <li key={p.titulo}>
          <span className="step-number">{i + 1}</span>
          <div>
            <strong>{p.titulo}</strong>
            <p>{p.texto}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function GuiaTv() {
  const navigate = useNavigate();
  const [escolhida, setEscolhida] = useState<TvId>(tvDoAparelho);
  const tv = TVS.find((t) => t.id === escolhida)!;

  const botaoBaixar = (
    <button
      type="button"
      className="download-button guia-tv-baixar"
      onClick={() => navigate(`/app?aparelho=${tv.id}`)}
      data-focusable="true"
      data-focus-key="guia-tv-baixar"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </svg>
      <span>Abrir a página de download para {tv.aba}</span>
    </button>
  );

  return (
    <div className="app-download-page guia-tv">
      <BarraTopo />
      <div className="download-bg" aria-hidden="true">
        <div className="gradient-orb orb-1" />
        <div className="gradient-orb orb-2" />
      </div>

      <header className="download-header">
        <button className="back-link" onClick={() => navigate(-1)} data-focusable="true" data-focus-key="guia-tv-voltar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          <span>Voltar</span>
        </button>
      </header>

      <main className="download-main">
        <section className="download-hero">
          <h1>Assista o Ovion na TV</h1>
          <p>São 3 etapas: coloque o Ovion na TV, entre na sua conta usando o celular e escolha quem vai assistir. Não precisa digitar senha na TV.</p>
        </section>

        <ol className="guia-tv-etapas" aria-label="Resumo">
          <li><span>1</span><strong>Abra na TV</strong><p>Instale o app ou abra o Ovion pelo navegador da TV.</p></li>
          <li><span>2</span><strong>Entre</strong><p>Aponte a câmera do celular para o QR da TV e confirme.</p></li>
          <li><span>3</span><strong>Assista</strong><p>Escolha o seu perfil e use o controle da TV.</p></li>
        </ol>

        <h2 className="guia-tv-pergunta">Qual é a sua TV?</h2>
        <p className="guia-tv-dica">
          Não sabe? Se você usa um Fire TV Stick ou uma TV Box ligada na TV, ou se a tela inicial da TV mostra
          “Google TV” ou “Android TV”, escolha <b>TV Box</b>.
        </p>
        <div className="download-tabs" role="tablist" aria-label="Escolha a TV">
          {TVS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={escolhida === t.id}
              className={`download-tab ${escolhida === t.id ? 'active' : ''}`}
              onClick={() => setEscolhida(t.id)}
              data-focusable="true"
              data-focus-key={`guia-tv-${t.id}`}
            >
              <span className="download-tab-icon"><IconeTv id={t.id} /></span>
              <span className="download-tab-label">{t.aba}</span>
            </button>
          ))}
        </div>

        <section className="download-card" role="tabpanel">
          <div className="download-card-top">
            <div className="download-card-icon"><IconeTv id={tv.id} /></div>
            <div>
              <h2>{tv.titulo}</h2>
              <p>{tv.sobre}</p>
            </div>
          </div>

          {tv.id === 'tvbox' && (<>
            <h3 className="guia-tv-etapa">Etapa 1 · Instale o app</h3>
            <GuiaInstalacao key={tv.id} tv="tvbox" />
            {botaoBaixar}
          </>)}

          {tv.navegador && (<>
            <h3 className="guia-tv-etapa">Etapa 1 · Abra o Ovion na TV</h3>
            {tv.app && (
              <p className="guia-tv-jeito">
                <b>Jeito mais fácil, sem computador:</b> use o navegador de internet que já vem na TV.
              </p>
            )}
            <Passos lista={tv.navegador} />
            {tv.app && (
              <p className="download-short">
                Tem o app Ovion no computador? No menu <b>TV › Abrir o Ovion na TV</b>, ele acha a TV na mesma rede
                e abre o Ovion no navegador dela, sem digitar nada.
              </p>
            )}
          </>)}

          {(tv.id === 'samsung' || tv.id === 'lg') && tv.app && (
            <details className="guia-tv-avancado">
              <summary data-focusable="true" data-focus-key="guia-tv-avancado">
                Prefere o app Ovion instalado na TV? (precisa de computador)
              </summary>
              <p className="guia-tv-aviso">
                O app abre direto da lista de apps da TV e aproveita todos os botões do controle. Mas a {tv.aba} só
                deixa instalar apps de fora da loja com o modo desenvolvedor da TV e um computador na mesma rede: leva{' '}
                {tv.app.tempo}, uma vez só, e precisa de {tv.app.requisito}. Se você não tem prática com computador,
                peça ajuda a alguém ou continue pelo navegador.
              </p>
              <GuiaInstalacao key={tv.id} tv={tv.id} />
              {botaoBaixar}
            </details>
          )}

          <h3 className="guia-tv-etapa">Etapa 2 · Entre na sua conta pelo celular</h3>
          <Passos lista={ENTRAR} />
          <div className="guia-tv-socorro">
            <strong>Se algo não der certo</strong>
            <ul className="requirements">
              {SE_NAO_DER.map((p) => <li key={p.titulo}><b>{p.titulo}</b> {p.texto}</li>)}
            </ul>
          </div>

          <h3 className="guia-tv-etapa">Etapa 3 · Usando o controle remoto</h3>
          <ul className="requirements">
            {CONTROLE.map((p) => <li key={p.titulo}><b>{p.titulo}</b> {p.texto}</li>)}
          </ul>
        </section>

        <section className="download-card guia-tv-duvidas">
          <h3>Dúvidas comuns</h3>
          <dl>
            <dt>Em quantas TVs posso assistir?</dt>
            <dd>
              Depende do seu plano: veja em Ajustes › Assinatura (o plano padrão vem com 3 telas). Cada tela é um aparelho
              assistindo ao mesmo tempo, e cada perfil assiste em uma tela por vez. A conta também fica aberta em, no máximo,
              esse mesmo número de aparelhos: ao entrar em um aparelho a mais, o que está há mais tempo sem uso sai da conta e
              precisa entrar de novo pelo QR.
            </dd>
            <dt>Preciso entrar de novo toda vez?</dt>
            <dd>
              Não. A TV continua na sua conta mesmo depois de desligada. Ela só sai se ficar cerca de um mês sem uso, se a conta
              entrar em aparelhos demais (veja acima) ou se você tirar a TV pelo celular, no perfil principal, em
              Ajustes › Aparelhos e acessos › Tirar.
            </dd>
            <dt>A TV mostrou “Sem conexão com o Ovion”.</dt>
            <dd>A TV está sem internet. Confira se o Wi-Fi ou o cabo de rede da TV está funcionando e aperte OK em “Tentar de novo”.</dd>
            <dt>Apareceu “Suas telas já estão em uso”.</dt>
            <dd>Todas as telas do seu plano estão assistindo agora em outros aparelhos. Pare o vídeo em um deles e tente de novo, ou peça uma tela extra.</dd>
            <dt>Apareceu que o perfil já está assistindo em outro aparelho.</dt>
            <dd>Cada perfil assiste em uma tela por vez. Escolha outro perfil nesta TV, ou pare o vídeo no outro aparelho.</dd>
            <dt>Minha TV não está na lista.</dt>
            <dd>
              Se ela tem navegador de internet, use a aba “Outra TV”. Se não tem, ou se o vídeo não roda bem, ligue uma TV Box ou
              um Fire TV Stick na entrada HDMI da TV e siga a aba “TV Box”.
            </dd>
          </dl>
        </section>
      </main>
    </div>
  );
}

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarraTopo } from './BarraTopo';
import './AppDownload.css';
import './GuiaTv.css';

/**
 * /na-tv: o passo a passo de como assistir o Ovion na TV, do zero até o
 * primeiro canal. Escolhe-se a TV (TV Box, Samsung, LG, Roku ou o navegador da
 * própria TV) e a página mostra tudo em ordem: instalar, entrar na conta pelo
 * QR do celular e escolher o perfil. O download em si continua em /app, que
 * abre já na aba da TV escolhida (/app?aparelho=...).
 */

/** O mesmo código do Downloader da página /app. */
const CODIGO_DOWNLOADER = '1506768';

type TvId = 'tvbox' | 'samsung' | 'lg' | 'roku' | 'navegador';

interface Passo { titulo: string; texto: string }

interface Tv {
  id: TvId;
  aba: string;
  titulo: string;
  sobre: string;
  /** Precisa de computador para instalar: mostra o aviso com a saída pelo navegador. */
  precisaComputador?: boolean;
  instalar: Passo[];
}

const site = () => window.location.host;

const ENTRAR: Passo[] = [
  {
    titulo: 'Veja o QR na tela da TV',
    texto: 'Ao abrir o Ovion na TV aparece um QR code e um código de 8 letras (por exemplo ABCD-2345). Deixe essa tela aberta.',
  },
  {
    titulo: 'Confirme pelo celular',
    texto: 'No celular, aponte a câmera para o QR e toque no link: entre com a sua conta, se pedir, e toque em Confirmar. Com o app Ovion no celular, você também pode ir em Ajustes > Conta Ovion > Entrar numa TV e digitar o código.',
  },
  {
    titulo: 'Escolha o perfil',
    texto: 'A TV entra sozinha em poucos segundos. Escolha o seu perfil e pronto: Início, Ao vivo, Filmes e Rádios ficam na barra de cima.',
  },
];

const TVS: Tv[] = [
  {
    id: 'tvbox',
    aba: 'TV Box',
    titulo: 'TV Box, Fire TV Stick e Android TV',
    sobre: 'Mi Box, Chromecast com Google TV, TVs com Android TV e TV Box Android',
    instalar: [
      { titulo: 'Instale o Downloader', texto: 'Na loja da TV (Play Store ou Amazon Appstore), procure por “Downloader” e instale.' },
      { titulo: 'Digite o código', texto: `Abra o Downloader e digite o código ${CODIGO_DOWNLOADER} no lugar do endereço. O download do Ovion começa sozinho.` },
      { titulo: 'Permita a instalação', texto: 'Se a TV pedir, ative “Instalar apps desconhecidos” para o Downloader e volte.' },
      { titulo: 'Instale e abra', texto: 'Confirme a instalação e abra o Ovion pela lista de apps. As próximas versões são oferecidas dentro do próprio app.' },
    ],
  },
  {
    id: 'samsung',
    aba: 'Samsung',
    titulo: 'TV Samsung (Tizen)',
    sobre: 'Smart TVs Samsung de 2020 em diante',
    precisaComputador: true,
    instalar: [
      { titulo: 'Ligue o modo desenvolvedor', texto: 'Na TV, abra Apps, digite 12345 no controle, ligue “Developer mode” e informe o IP do computador que vai instalar. Reinicie a TV.' },
      { titulo: 'Baixe o pacote no computador', texto: 'No computador, abra a página Baixar o app, aba Samsung, e baixe o arquivo SaimoTV-Samsung.wgt.' },
      { titulo: 'Instale pela rede', texto: 'Com o Tizen Studio, assine o pacote com o certificado Samsung da sua TV e instale: sdb connect IP-DA-TV e depois tizen install -n SaimoTV-Samsung.wgt -t NOME-DA-TV.' },
      { titulo: 'Abra o Ovion', texto: 'O Ovion aparece em Apps, na TV. Quando sair versão nova, o app avisa onde baixar.' },
    ],
  },
  {
    id: 'lg',
    aba: 'LG',
    titulo: 'TV LG (webOS)',
    sobre: 'Smart TVs LG de 2020 em diante',
    precisaComputador: true,
    instalar: [
      { titulo: 'Ligue o modo desenvolvedor', texto: 'Na LG Content Store, instale o app “Developer Mode”, entre com a sua conta LG e ligue “Dev Mode Status” e “Key Server”.' },
      { titulo: 'Baixe o pacote no computador', texto: 'No computador, abra a página Baixar o app, aba LG, e baixe o arquivo SaimoTV-LG.ipk.' },
      { titulo: 'Instale pela rede', texto: 'Com o ares-cli: ares-setup-device (cadastre a TV), ares-novacom --device TV --getkey e ares-install --device TV SaimoTV-LG.ipk.' },
      { titulo: 'Abra e mantenha', texto: 'O Ovion aparece na lista de apps. O modo desenvolvedor da LG vence em cerca de 40 dias: abra o app “Developer Mode” e toque em “Extend” para não perder o Ovion.' },
    ],
  },
  {
    id: 'roku',
    aba: 'Roku',
    titulo: 'Roku',
    sobre: 'TVs Roku (TCL, AOC, Philips, Philco, Semp…) e Roku Express, Premiere e Stick',
    precisaComputador: true,
    instalar: [
      { titulo: 'Ligue o modo desenvolvedor', texto: 'No controle, aperte: Home 3x, Cima 2x, Direita, Esquerda, Direita, Esquerda, Direita. Ative o Developer Mode, crie uma senha e anote o IP que aparece.' },
      { titulo: 'Baixe o canal', texto: 'No computador ou celular, abra a página Baixar o app, aba Roku, e baixe o SaimoTV-Roku.zip.' },
      { titulo: 'Abra o instalador da TV', texto: 'No navegador do computador ou celular, na mesma rede Wi-Fi, acesse http://IP-DA-TV. Usuário: rokudev, senha: a que você criou.' },
      { titulo: 'Envie e instale', texto: 'Clique em “Upload”, escolha o SaimoTV-Roku.zip e clique em “Install”. O Ovion abre na hora na TV.' },
    ],
  },
  {
    id: 'navegador',
    aba: 'Sem instalar',
    titulo: 'Pelo navegador da TV',
    sobre: 'Qualquer Smart TV com navegador: sem instalar nada e sem computador',
    instalar: [
      { titulo: 'Abra o navegador da TV', texto: 'No menu da TV, abra o app de internet (Samsung: “Internet”; LG: “Navegador da Web”; outras: “Browser”).' },
      { titulo: 'Digite o endereço', texto: `Na barra de endereço, digite ${site()} e confirme com OK.` },
      { titulo: 'Guarde nos favoritos', texto: 'Adicione a página aos favoritos do navegador para abrir direto da próxima vez.' },
    ],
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
  if (id === 'roku') {
    return <svg {...comum}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /><path d="M9.5 8h2.5a2 2 0 0 1 0 4H9.5V8Zm2.5 4 2 3" /></svg>;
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
  if (/Roku/i.test(ua)) return 'roku';
  return 'tvbox';
}

function Passos({ lista, inicio }: { lista: Passo[]; inicio: number }) {
  return (
    <ol className="install-steps">
      {lista.map((p, i) => (
        <li key={p.titulo}>
          <span className="step-number">{inicio + i}</span>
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
          <p>Em três etapas: instale na TV, entre com o QR pelo celular e escolha o seu perfil.</p>
        </section>

        <ol className="guia-tv-etapas" aria-label="Resumo">
          <li><span>1</span><strong>Instale</strong><p>O app Ovion na TV, ou abra pelo navegador dela.</p></li>
          <li><span>2</span><strong>Entre</strong><p>Leia o QR da TV com o celular e confirme.</p></li>
          <li><span>3</span><strong>Assista</strong><p>Escolha o perfil e use o controle da TV.</p></li>
        </ol>

        <h2 className="guia-tv-pergunta">Qual é a sua TV?</h2>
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

          {tv.precisaComputador && (
            <p className="guia-tv-aviso">
              Para instalar o app nesta TV é preciso um computador na mesma rede, uma vez só.
              Sem computador? Use a aba <button type="button" className="guia-tv-link" onClick={() => setEscolhida('navegador')}>Sem instalar</button> e assista pelo navegador da TV.
            </p>
          )}

          <h3 className="guia-tv-etapa">Etapa 1 · {tv.id === 'navegador' ? 'Abra o Ovion' : 'Instale o app'}</h3>
          <Passos lista={tv.instalar} inicio={1} />
          {tv.id !== 'navegador' && (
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
              <span>Abrir o download para {tv.aba}</span>
            </button>
          )}

          <h3 className="guia-tv-etapa">Etapa 2 · Entre na sua conta</h3>
          <Passos lista={ENTRAR} inicio={tv.instalar.length + 1} />
          <p className="download-short">
            Sem celular por perto? Na tela do QR, escolha “Entrar com e-mail e senha” e digite pelo controle.
            Se o código vencer, toque em “Gerar novo QR”.
          </p>

          <h3 className="guia-tv-etapa">Etapa 3 · Usando o controle</h3>
          <ul className="requirements">
            <li>Setas andam pelas telas e OK abre o que estiver marcado.</li>
            <li>No Ao vivo, com o canal em tela cheia, cima e baixo (ou CH+ e CH−) trocam de canal; OK abre a lista de canais.</li>
            <li>Voltar fecha a lista ou volta para a tela anterior.</li>
            <li>Para trocar de perfil, vá na foto do perfil no canto de cima.</li>
          </ul>
        </section>

        <section className="download-card guia-tv-duvidas">
          <h3>Dúvidas comuns</h3>
          <dl>
            <dt>Em quantas TVs posso assistir?</dt>
            <dd>O plano vem com 3 telas: até três aparelhos assistindo ao mesmo tempo, cada um no seu perfil. Instalar em mais TVs pode; só não assistem todas juntas.</dd>
            <dt>Preciso entrar de novo toda vez?</dt>
            <dd>Não. A TV fica conectada à sua conta até você sair em Ajustes.</dd>
            <dt>Minha TV não está na lista.</dt>
            <dd>Use a aba “Sem instalar” e abra o Ovion pelo navegador da TV, ou ligue uma TV Box ou Fire TV Stick na entrada HDMI.</dd>
          </dl>
        </section>
      </main>
    </div>
  );
}

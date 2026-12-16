import { useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { descreverAparelho } from '../plataforma/aparelho';
import { ehTv } from '../plataforma/tv';
import { useConta } from '../conta/ContaOvion';
import { ConectarTv } from '../conta/ConectarTv';
import { AparelhosDaConta } from '../conta/AparelhosDaConta';
import { ehDono } from '../perfis/perfis';
import { BarraTopo } from './BarraTopo';
import { GuiaInstalacao } from './GuiaInstalacao';
import './AppDownload.css';
import './GuiaTv.css';
import '../conta/conta.css';
import './Aparelhos.css';

/**
 * /app: tudo sobre aparelhos numa página só, escrita para quem nunca instalou nada.
 *
 * - TV: qual é a TV, como pôr o Ovion nela (TV Box pelo Downloader; LG pelo app do
 *   computador, que instala sozinho depois do modo desenvolvedor; Samsung e outras pelo
 *   navegador da TV), entrar pelo QR com o celular e usar o controle.
 * - Celular ou tablet: Android (APK) e iPhone/iPad (Tela de Início).
 * - Computador: um botão para o sistema deste computador. O app do computador também
 *   instala e abre o Ovion na TV (menu TV, apps/desktop).
 * - Conectar (com conta): entrar em outro aparelho pelo QR e ver onde a conta está aberta.
 *
 * Endereços antigos continuam: /na-tv vira /app?onde=tv, /app?aparelho=lg cai na LG, e o
 * antigo Ajustes › Aparelhos e acessos vira /app?onde=conta (Ajustes › Aparelhos e apps).
 * Os arquivos vêm do próprio servidor, em /apps/, e todos abrem o mesmo Ovion do site: por
 * isso atualizam sozinhos.
 */

type Onde = 'tv' | 'celular' | 'computador' | 'conta';
type MarcaTv = 'tvbox' | 'lg' | 'samsung' | 'outra';
type Movel = 'android' | 'ios';
type Sistema = 'windows' | 'mac' | 'linux';

interface Passo { titulo: string; texto: ReactNode }

const site = () => window.location.host;

/* ───────────────────────────── o que este aparelho é ───────────────────────────── */

interface Deteccao {
  onde: Onde;
  tv: MarcaTv;
  movel: Movel;
  sistema: Sistema | null;
  /** Mac com Intel não roda o app (só chip Apple). */
  macIntel: boolean;
}

/** Mac Intel não roda o app; a placa de vídeo que o WebGL anuncia entrega. */
function ehMacIntel(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const placa = ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    return /Intel|AMD|Radeon/i.test(placa);
  } catch {
    return false;
  }
}

function detectar(): Deteccao {
  const ua = navigator.userAgent;
  const toques = navigator.maxTouchPoints || 0;
  const { deviceType } = descreverAparelho(ua, toques);
  const base: Deteccao = { onde: 'tv', tv: 'tvbox', movel: 'android', sistema: null, macIntel: false };
  if (/Tizen/i.test(ua)) return { ...base, tv: 'samsung' };
  if (/Web0S|webOS|NetCast/i.test(ua)) return { ...base, tv: 'lg' };
  if (ehTv() || deviceType === 'tv') return base;
  // Navegador de TV Box Android costuma se anunciar como tablet ("Android 9; X96", sem
  // "Mobile"), mas tablet tem tela de toque e TV Box não.
  if (/Android/.test(ua) && !/Mobile/.test(ua) && toques === 0) return base;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && toques > 1)) return { ...base, onde: 'celular', movel: 'ios' };
  if (/Android/.test(ua)) return { ...base, onde: 'celular', movel: 'android' };
  if (/Windows/.test(ua)) return { ...base, onde: 'computador', sistema: 'windows' };
  if (/Macintosh|Mac OS X/.test(ua)) return { ...base, onde: 'computador', sistema: 'mac', macIntel: ehMacIntel() };
  if (/Linux|X11|CrOS/.test(ua)) return { ...base, onde: 'computador', sistema: 'linux' };
  return { ...base, onde: 'computador' };
}

/** Dentro do app Ovion do computador (Tauri): o botão abre a janela da TV dele. */
function noAppDoComputador(): boolean {
  return typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
}

/** Os endereços antigos (/app?aparelho=samsung) e os novos (?onde=tv&marca=lg). `?tv=` não: ele liga o modo TV. */
function pedidoDoEndereco(busca: URLSearchParams): { onde?: Onde; tv?: MarcaTv; movel?: Movel; sistema?: Sistema } {
  const onde = busca.get('onde');
  const tv = busca.get('marca');
  const antigo = busca.get('aparelho');
  const r: { onde?: Onde; tv?: MarcaTv; movel?: Movel; sistema?: Sistema } = {};
  if (onde === 'tv' || onde === 'celular' || onde === 'computador' || onde === 'conta') r.onde = onde;
  if (tv === 'tvbox' || tv === 'lg' || tv === 'samsung' || tv === 'outra') { r.onde = 'tv'; r.tv = tv; }
  if (antigo === 'tvbox' || antigo === 'lg' || antigo === 'samsung') { r.onde = 'tv'; r.tv = antigo; }
  if (antigo === 'cell') { r.onde = 'celular'; r.movel = 'android'; }
  if (antigo === 'ios') { r.onde = 'celular'; r.movel = 'ios'; }
  if (antigo === 'windows' || antigo === 'mac' || antigo === 'linux') { r.onde = 'computador'; r.sistema = antigo; }
  return r;
}

/* ───────────────────────────── ícones ───────────────────────────── */

const tr = {
  viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
  strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
};
const ICONE_TV = <svg {...tr}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>;
const ICONE_SMART = <svg {...tr}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4M9 10.5l2 2 4-4" /></svg>;
const ICONE_NAVEGADOR = <svg {...tr}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4M2 8h20" /></svg>;
const ICONE_CELULAR = <svg {...tr}><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18h2" /></svg>;
const ICONE_COMPUTADOR = <svg {...tr}><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M1 20h22" /></svg>;
const ICONE_QR = <svg {...tr}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3M21 14v.01M14 21h3M21 17v4h-4" /></svg>;
const ICONE_BAIXAR = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

/* ───────────────────────────── pedaços ───────────────────────────── */

function Passos({ lista }: { lista: Passo[] }) {
  return (
    <ol className="install-steps">
      {lista.map((p, i) => (
        <li key={p.titulo}>
          <span className="step-number">{i + 1}</span>
          <div>
            <strong>{p.titulo}</strong>
            <div className="aparelhos-texto-passo">{p.texto}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Abas<T extends string>({ itens, ativa, aoEscolher, rotulo, chave }: {
  itens: { id: T; nome: string; icone: ReactNode; sobre?: string; selo?: boolean }[];
  ativa: T;
  aoEscolher: (id: T) => void;
  rotulo: string;
  chave: string;
}) {
  return (
    <div className={`download-tabs aparelhos-abas aparelhos-abas-${itens.length}`} role="tablist" aria-label={rotulo}>
      {itens.map((x) => (
        <button
          key={x.id}
          type="button"
          role="tab"
          aria-selected={ativa === x.id}
          className={`download-tab ${ativa === x.id ? 'active' : ''}`}
          onClick={() => aoEscolher(x.id)}
          data-focusable="true"
          data-focus-key={`${chave}-${x.id}`}
        >
          {x.selo && <span className="download-badge">Este aparelho</span>}
          <span className="download-tab-icon">{x.icone}</span>
          <span className="download-tab-label">{x.nome}</span>
          {x.sobre && <span className="aparelhos-aba-sobre">{x.sobre}</span>}
        </button>
      ))}
    </div>
  );
}

function Baixar({ href, arquivo, children }: { href: string; arquivo: string; children: ReactNode }) {
  return (
    <a className="download-button" href={href} download={arquivo} rel="noopener" data-focusable="true">
      {ICONE_BAIXAR}
      <span>{children}</span>
    </a>
  );
}

/* ───────────────────────────── computador ───────────────────────────── */

const SISTEMAS: Record<Sistema, { nome: string; arquivo: string; botao: string; requisitos: string[]; passos: Passo[] }> = {
  windows: {
    nome: 'Windows',
    arquivo: 'Ovion-Windows-Instalador.exe',
    botao: 'Baixar o Ovion para Windows',
    requisitos: ['Windows 10 ou 11, 64 bits'],
    passos: [
      { titulo: 'Baixe e abra o instalador', texto: 'Clique no botão. Se o navegador avisar que o arquivo é pouco baixado, mande manter. Depois abra o Ovion-Windows-Instalador.exe.' },
      { titulo: 'Se o Windows perguntar', texto: 'Se aparecer “O Windows protegeu o computador”, clique em “Mais informações” e depois em “Executar assim mesmo”. Não precisa de senha de administrador.' },
      { titulo: 'Pronto', texto: 'O Ovion aparece no menu Iniciar e na área de trabalho. Ele se atualiza sozinho.' },
    ],
  },
  mac: {
    nome: 'Mac',
    arquivo: 'Ovion-Mac.dmg',
    botao: 'Baixar o Ovion para Mac',
    requisitos: ['macOS 11 Big Sur ou mais novo', 'Mac com chip Apple (M1, M2, M3, M4…). Não roda em Mac com Intel.'],
    passos: [
      { titulo: 'Baixe e abra o arquivo', texto: 'Clique no botão. O arquivo vai para a pasta Downloads: abra o Ovion-Mac.dmg.' },
      { titulo: 'Arraste para Aplicativos', texto: 'Na janela que abrir, arraste o Ovion para a pasta Aplicativos.' },
      { titulo: 'Libere na primeira vez', texto: 'Se o Mac disser que não pode verificar o app, vá em Ajustes do Sistema › Privacidade e Segurança e clique em “Abrir Mesmo Assim”. Depois ele se atualiza sozinho.' },
    ],
  },
  linux: {
    nome: 'Linux',
    arquivo: 'Ovion-Linux-x86_64.AppImage',
    botao: 'Baixar o Ovion para Linux',
    requisitos: ['Ubuntu 22.04, Debian 12, Fedora 36, Mint 21 ou mais novo', 'PC comum (x86_64)'],
    passos: [
      { titulo: 'Baixe o arquivo', texto: 'Clique no botão. Ele roda em qualquer distribuição e já traz o reprodutor de vídeo junto.' },
      { titulo: 'Permita executar', texto: <>Clique com o botão direito no arquivo › Propriedades › marque “Permitir executar como programa”. Ou, no terminal: <code>chmod +x Ovion-Linux-x86_64.AppImage</code></> },
      { titulo: 'Abra', texto: <>Dê dois cliques no arquivo. No Ubuntu, Debian e Mint também dá para usar o <a href="/apps/Ovion-Linux-amd64.deb" download="Ovion-Linux-amd64.deb" rel="noopener">pacote .deb</a>. Se o AppImage não abrir, instale o FUSE: <code>sudo apt install libfuse2t64</code> (no 22.04, <code>libfuse2</code>).</> },
    ],
  },
};

const ORDEM_SISTEMAS: Sistema[] = ['windows', 'mac', 'linux'];

/** O botão do app do computador: o do sistema deste computador, e os outros pequenos embaixo. */
function BotaoComputador({ deteccao }: { deteccao: Deteccao }) {
  const sistema = deteccao.sistema;
  if (!sistema) {
    return (
      <div className="aparelhos-pc-longe">
        <p>Abra esta página <b>no computador</b> e baixe por lá: <code>{site()}/app</code></p>
        <p className="aparelhos-outros">Ou baixe aqui: {ORDEM_SISTEMAS.map((s, i) => (
          <span key={s}>{i > 0 && ' · '}<a href={`/apps/${SISTEMAS[s].arquivo}`} download={SISTEMAS[s].arquivo} rel="noopener">{SISTEMAS[s].nome}</a></span>
        ))}</p>
      </div>
    );
  }
  return (
    <div className="aparelhos-pc">
      {deteccao.macIntel && sistema === 'mac' && (
        <p className="guia-tv-aviso">Este Mac parece ter processador Intel, e o app só roda em Mac com chip Apple. Use outro computador ou assista por este site.</p>
      )}
      <Baixar href={`/apps/${SISTEMAS[sistema].arquivo}`} arquivo={SISTEMAS[sistema].arquivo}>{SISTEMAS[sistema].botao}</Baixar>
      <p className="aparelhos-outros">Outro sistema? {ORDEM_SISTEMAS.filter((s) => s !== sistema).map((s, i) => (
        <span key={s}>{i > 0 && ' · '}<a href={`/apps/${SISTEMAS[s].arquivo}`} download={SISTEMAS[s].arquivo} rel="noopener">{SISTEMAS[s].nome}</a></span>
      ))}</p>
    </div>
  );
}

function PainelComputador({ deteccao }: { deteccao: Deteccao }) {
  const [sistema, setSistema] = useState<Sistema>(deteccao.sistema ?? 'windows');
  const s = SISTEMAS[sistema];
  return (
    <section className="download-card" role="tabpanel" aria-label="Computador">
      <div className="download-card-top">
        <div className="download-card-icon">{ICONE_COMPUTADOR}</div>
        <div>
          <h2>Ovion no computador</h2>
          <p>Windows, Mac (chip Apple) e Linux. É o mesmo Ovion do site, numa janela própria.</p>
        </div>
      </div>
      <p className="guia-tv-jeito">
        <b>Também serve para a TV:</b> o app do computador instala o Ovion na TV LG e abre o Ovion na TV Samsung
        (menu <b>TV › Ovion na TV</b>).
      </p>
      <Abas
        itens={ORDEM_SISTEMAS.map((id) => ({ id, nome: SISTEMAS[id].nome, icone: ICONE_COMPUTADOR, selo: deteccao.sistema === id }))}
        ativa={sistema}
        aoEscolher={setSistema}
        rotulo="Escolha o sistema"
        chave="aparelhos-sistema"
      />
      <Baixar href={`/apps/${s.arquivo}`} arquivo={s.arquivo}>{s.botao}</Baixar>
      {sistema === 'mac' && deteccao.macIntel && (
        <p className="guia-tv-aviso aparelhos-espaco">Este Mac parece ter processador Intel, e o app só roda em Mac com chip Apple. Neste caso, assista por este site.</p>
      )}
      <h3 className="guia-tv-etapa">Como instalar</h3>
      <Passos lista={s.passos} />
      <h3 className="guia-tv-etapa">Precisa de</h3>
      <ul className="requirements">{s.requisitos.concat('Internet').map((r) => <li key={r}>{r}</li>)}</ul>
    </section>
  );
}

/* ───────────────────────────── celular e tablet ───────────────────────────── */

function PainelCelular({ deteccao }: { deteccao: Deteccao; }) {
  const [movel, setMovel] = useState<Movel>(deteccao.onde === 'celular' ? deteccao.movel : 'android');
  return (
    <section className="download-card" role="tabpanel" aria-label="Celular ou tablet">
      <div className="download-card-top">
        <div className="download-card-icon">{ICONE_CELULAR}</div>
        <div>
          <h2>Ovion no celular e no tablet</h2>
          <p>Para assistir no celular e também para fazer a TV entrar na sua conta pelo QR.</p>
        </div>
      </div>
      <Abas
        itens={[
          { id: 'android' as Movel, nome: 'Android', icone: ICONE_CELULAR, selo: deteccao.onde === 'celular' && deteccao.movel === 'android' },
          { id: 'ios' as Movel, nome: 'iPhone e iPad', icone: ICONE_CELULAR, selo: deteccao.onde === 'celular' && deteccao.movel === 'ios' },
        ]}
        ativa={movel}
        aoEscolher={setMovel}
        rotulo="Escolha o celular"
        chave="aparelhos-movel"
      />
      {movel === 'android' ? (<>
        <Baixar href="/apps/Ovion.apk" arquivo="Ovion.apk">Baixar o Ovion para Android</Baixar>
        <p className="download-short">Em outro aparelho, abra: <code>{site()}/apps/Ovion.apk</code></p>
        <h3 className="guia-tv-etapa">Como instalar</h3>
        <Passos lista={[
          { titulo: 'Baixe o app', texto: 'Toque no botão acima. Se o navegador avisar que o arquivo é um app, confirme o download.' },
          { titulo: 'Abra o arquivo', texto: 'Toque no aviso de download concluído, ou abra o arquivo na pasta Downloads.' },
          { titulo: 'Permita a instalação', texto: 'Se o Android pedir, ative “Permitir desta fonte” para o navegador, volte e toque em Instalar.' },
          { titulo: 'Entre na sua conta', texto: 'Abra o Ovion e entre com o seu e-mail e senha. Se aparecer “App não instalado”, desinstale o Ovion antigo e instale de novo. Depois ele se atualiza sozinho.' },
        ]} />
        <h3 className="guia-tv-etapa">Precisa de</h3>
        <ul className="requirements"><li>Android 5.0 ou mais novo (celular ou tablet)</li><li>Internet</li></ul>
      </>) : (<>
        <div className="download-embreve" role="status">
          <span className="download-embreve-selo"><i aria-hidden="true" /> Em breve na App Store</span>
          <p>Enquanto isso, o Ovion funciona direto no Safari e fica com ícone na tela, igual a um app:</p>
        </div>
        <Passos lista={[
          { titulo: 'Abra no Safari', texto: <>No iPhone ou iPad, abra o Safari e entre em <code>{site()}</code>.</> },
          { titulo: 'Toque em Compartilhar', texto: 'É o botão do quadrado com uma seta para cima (embaixo no iPhone, em cima no iPad).' },
          { titulo: 'Adicionar à Tela de Início', texto: 'Desça a lista, toque em “Adicionar à Tela de Início” e depois em Adicionar.' },
          { titulo: 'Entre na sua conta', texto: 'Abra o Ovion pelo ícone novo e entre com o seu e-mail e senha.' },
        ]} />
        <h3 className="guia-tv-etapa">Precisa de</h3>
        <ul className="requirements"><li>iPhone ou iPad com iOS 16 ou mais novo</li><li>Internet</li></ul>
      </>)}
    </section>
  );
}

/* ───────────────────────────── TV ───────────────────────────── */

/** Os passos do navegador, com o nome do app de internet de cada marca. */
function pelaInternet(appDeInternet: string, outraMarca = false): Passo[] {
  const passos: Passo[] = [
    { titulo: 'Abra o navegador da TV', texto: `No controle, aperte o botão de início (o da casinha) e abra ${appDeInternet}.` },
    { titulo: 'Digite o endereço do Ovion', texto: <>Selecione a barra de endereço no alto da tela, digite <code>{site()}</code> com o teclado que aparece e confirme (OK ou Ir).</> },
  ];
  if (outraMarca) {
    passos.push({
      titulo: 'Apareceu a página de apresentação?',
      texto: <>Se em vez da tela de entrar (com o QR code) aparecer a página de apresentação do Ovion, digite o endereço assim: <code>{site()}/?tv=1</code></>,
    });
  }
  passos.push({ titulo: 'Guarde nos favoritos', texto: 'Adicione a página aos favoritos do navegador (geralmente o ícone de estrela). Da próxima vez, é só abrir por lá.' });
  return passos;
}

const TVS: { id: MarcaTv; nome: string; sobre: string; icone: ReactNode }[] = [
  { id: 'tvbox', nome: 'TV Box', sobre: 'Fire TV, Google TV, Android TV', icone: ICONE_TV },
  { id: 'lg', nome: 'LG', sobre: 'Smart TV LG', icone: ICONE_SMART },
  { id: 'samsung', nome: 'Samsung', sobre: 'Smart TV Samsung', icone: ICONE_SMART },
  { id: 'outra', nome: 'Outra marca', sobre: 'Pelo navegador da TV', icone: ICONE_NAVEGADOR },
];

const ENTRAR: Passo[] = [
  { titulo: 'Deixe a TV na tela do QR code', texto: 'Ao abrir o Ovion, a TV mostra um quadrado de pontinhos (o QR code) e, ao lado, um código como ABCD-2345. Deixe essa tela aberta.' },
  { titulo: 'Aponte a câmera do celular para o QR', texto: 'Abra a câmera do celular, a mesma de tirar foto, e aponte para o QR da TV. Vai aparecer um link na tela do celular: toque nele.' },
  { titulo: 'Confirme no celular', texto: 'Se o celular pedir, entre com o e-mail e a senha da sua conta Ovion. Confira se o código no celular é o mesmo da TV e toque em Confirmar. Em poucos segundos, a TV entra sozinha.' },
  { titulo: 'Escolha quem vai assistir', texto: 'A TV pergunta “Quem está assistindo?”. Escolha o seu perfil com as setas e aperte OK. Pronto!' },
];

const SE_NAO_DER: { titulo: string; texto: string }[] = [
  { titulo: 'A câmera não mostrou o link?', texto: 'No celular, abra o Ovion, toque em Ajustes › Aparelhos e apps › Conectar. Lá dá para ler o QR (botão “Ler o QR code”) ou digitar o código que aparece na TV.' },
  { titulo: 'Sem celular por perto?', texto: 'Na tela do QR, escolha “Prefiro digitar e-mail e senha” e digite com o controle.' },
  { titulo: 'O código venceu?', texto: 'Ele vale 10 minutos. Na TV, aperte OK em “Gerar novo QR” e comece de novo.' },
];

const CONTROLE: { titulo: string; texto: string }[] = [
  { titulo: 'Para andar pelo Ovion:', texto: 'as setas mudam o que está marcado, o OK abre e o Voltar volta para a tela anterior.' },
  { titulo: 'Menu:', texto: 'aperte a seta para a esquerda até abrir o menu do lado esquerdo da tela. Lá estão Buscar, Início, Ao vivo, Filmes, Favoritos, Rádios e Ajustes.' },
  { titulo: 'Canais ao vivo:', texto: 'com o canal na tela, aperte OK para abrir a lista de canais. Para ir passando os canais, use as setas para os lados: o canal aparece embaixo e o OK troca para ele. Os botões CH+ e CH− do controle trocam de canal na hora. As setas para cima ou para baixo mostram “Ver todos os canais” (a programação) e “Configurações”.' },
  { titulo: 'Filmes e séries:', texto: 'OK pausa e continua. As setas para os lados mostram as cenas do filme de 10 em 10 segundos: escolha uma e aperte OK para assistir dali. A seta para baixo mostra a barra do filme e os botões (áudio, legendas e mais).' },
  { titulo: 'Trocar de perfil:', texto: 'abra o menu da esquerda e desça até a sua foto, no fim do menu.' },
];

function PainelTv({ deteccao, inicial }: { deteccao: Deteccao; inicial: MarcaTv }) {
  const [marca, setMarca] = useState<MarcaTv>(inicial);
  const dentroDoApp = noAppDoComputador();
  const conta = useConta();
  // Lendo no celular ou no computador com a conta aberta: o QR da TV se lê aqui mesmo.
  const conectarAqui = !!conta.token && !ehTv();

  const passosLg: Passo[] = [
    {
      titulo: 'Instale o Ovion no computador',
      texto: (<>
        <p>É ele que instala o app na TV. Use um computador ligado na mesma rede (o mesmo Wi-Fi ou roteador) da TV.</p>
        {dentroDoApp ? <p className="aparelhos-ok">Você já está no app do computador.</p> : <BotaoComputador deteccao={deteccao} />}
      </>),
    },
    {
      titulo: 'Ligue o modo desenvolvedor da TV (uma vez só)',
      texto: (<ol className="aparelhos-sublista">
        <li>No celular ou no computador, crie uma conta grátis em <code>webostv.developer.lge.com</code> (Sign in › Create Account) e confirme o e-mail que a LG mandar.</li>
        <li>Na TV, abra a loja de apps da LG (LG Apps; nas TVs mais antigas, LG Content Store), procure <b>Developer Mode</b> e instale.</li>
        <li>Abra o Developer Mode, entre com a conta e ligue <b>Dev Mode Status</b>. A TV reinicia sozinha.</li>
        <li>Abra o Developer Mode de novo e ligue <b>Key Server</b>. Deixe essa tela aberta: ela mostra a <b>Passphrase</b>.</li>
      </ol>),
    },
    {
      titulo: 'Instale com um clique',
      texto: (<>
        <p>
          Na primeira vez que você abre o app Ovion no computador, a janela da TV já aparece (depois, fica no menu
          <b>TV › Ovion na TV</b>, atalho Ctrl+T; no Mac, Cmd+T). Ela acha a sua LG: clique em <b>Instalar o Ovion</b>,
          digite a Passphrase que aparece na TV e clique em <b>Instalar agora</b>. O app baixa, instala e abre o Ovion na
          TV sozinho.
        </p>
        {dentroDoApp && (
          <button type="button" className="download-button aparelhos-espaco" onClick={() => { window.location.href = '/abrir-ovion-na-tv'; }} data-focusable="true">
            {ICONE_TV}<span>Abrir a instalação na TV agora</span>
          </button>
        )}
      </>),
    },
    {
      titulo: 'Deixe o app do computador instalado',
      texto: 'O modo desenvolvedor da LG vence a cada 40 dias e, se vencer, a TV apaga o Ovion. Sempre que você abre o Ovion no computador com a TV ligada, ele renova sozinho. Abra pelo menos uma vez por mês.',
    },
  ];

  return (
    <section className="download-card" role="tabpanel" aria-label="TV">
      <h2 className="guia-tv-pergunta">Qual é a sua TV?</h2>
      <p className="guia-tv-dica">
        Não sabe? Se você usa um Fire TV Stick ou uma TV Box ligada na TV, ou se a tela inicial da TV mostra
        “Google TV” ou “Android TV” (muitas TCL, Sony e Philips), escolha <b>TV Box</b>.
      </p>
      <Abas
        itens={TVS.map((t) => ({ ...t, selo: deteccao.onde === 'tv' && ehTv() && deteccao.tv === t.id }))}
        ativa={marca}
        aoEscolher={setMarca}
        rotulo="Escolha a TV"
        chave="aparelhos-tv"
      />

      <h3 className="guia-tv-etapa">Etapa 1 · Coloque o Ovion na TV</h3>

      {marca === 'tvbox' && (<>
        <GuiaInstalacao key="tvbox" tv="tvbox" />
        <p className="download-short">Prefere baixar o arquivo em outro aparelho? <a href="/apps/OvionTV.apk" download="OvionTV.apk" rel="noopener">OvionTV.apk</a></p>
      </>)}

      {marca === 'lg' && (<>
        <p className="guia-tv-jeito"><b>Instalação automática:</b> o app Ovion do computador instala o Ovion na sua LG. Você só liga o modo desenvolvedor da TV.</p>
        <Passos lista={passosLg} />
        <details className="guia-tv-avancado">
          <summary data-focusable="true">Sem computador? Assista pelo navegador da TV</summary>
          <Passos lista={pelaInternet('o app “Navegador da Web” (em algumas TVs, “Web Browser”)')} />
        </details>
        <details className="guia-tv-avancado">
          <summary data-focusable="true">Prefere instalar pelo terminal? (avançado)</summary>
          <GuiaInstalacao key="lg" tv="lg" />
        </details>
      </>)}

      {marca === 'samsung' && (<>
        <p className="guia-tv-jeito"><b>Jeito mais fácil, sem instalar nada:</b> use o navegador de internet que já vem na TV.</p>
        <Passos lista={pelaInternet('o app “Internet”')} />
        <p className="download-short">
          Tem o app Ovion no computador? No menu <b>TV › Ovion na TV</b>, ele acha a Samsung na mesma rede e abre o Ovion no
          navegador dela, sem digitar nada.
        </p>
        <details className="guia-tv-avancado">
          <summary data-focusable="true">Prefere o app instalado na TV? (avançado, precisa de computador)</summary>
          <p className="guia-tv-aviso">
            A Samsung só deixa instalar apps de fora da loja com o modo desenvolvedor da TV, um certificado feito para ela e
            um computador na mesma rede. Leva uns 40 minutos, uma vez só, e precisa de uma TV Samsung de 2019 ou mais nova.
            Se você não tem prática com computador, continue pelo navegador.
          </p>
          <GuiaInstalacao key="samsung" tv="samsung" />
        </details>
      </>)}

      {marca === 'outra' && (<>
        <p className="guia-tv-jeito"><b>Sem instalar nada:</b> use o navegador de internet que já vem na TV.</p>
        <Passos lista={pelaInternet('o app de internet (pode se chamar “Navegador”, “Internet” ou “Browser”)', true)} />
        <p className="download-short">A TV não tem navegador, ou o vídeo não roda bem? Ligue uma TV Box ou um Fire TV Stick na entrada HDMI e siga a opção <b>TV Box</b>.</p>
      </>)}

      <h3 className="guia-tv-etapa">Etapa 2 · Entre na sua conta pelo celular</h3>
      <Passos lista={ENTRAR} />
      {conectarAqui && <div className="aparelhos-conectar-aqui"><ConectarTv /></div>}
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
  );
}

/* ───────────────────────────── conta ───────────────────────────── */

function PainelConta() {
  const conta = useConta();
  const navigate = useNavigate();
  if (!conta.token) {
    return (
      <section className="download-card" role="tabpanel" aria-label="Conectar">
        <h2 className="aparelhos-titulo-conta">Conectar aparelhos</h2>
        <p className="aparelhos-sub">Entre na sua conta para fazer a TV, o computador ou o tablet entrar sem digitar senha, e para ver onde a sua conta está aberta.</p>
        <button type="button" className="ajustes-botao destaque" onClick={() => navigate('/home')}>Entrar na conta</button>
      </section>
    );
  }
  return (
    <section className="download-card aparelhos-conta" role="tabpanel" aria-label="Conectar">
      <h2 className="aparelhos-titulo-conta">Conectar aparelhos</h2>
      <p className="aparelhos-sub">Faça a TV, o computador ou o tablet entrar na sua conta sem digitar senha, e veja onde a conta está aberta.</p>
      <ConectarTv />
      {ehDono() ? <AparelhosDaConta /> : (
        <p className="conta-dica">A lista de aparelhos conectados fica no perfil principal da conta.</p>
      )}
    </section>
  );
}

/* ───────────────────────────── a página ───────────────────────────── */

const ONDES: { id: Onde; nome: string; sobre: string; icone: ReactNode }[] = [
  { id: 'tv', nome: 'TV', sobre: 'Smart TV, TV Box e Fire TV', icone: ICONE_TV },
  { id: 'celular', nome: 'Celular ou tablet', sobre: 'Android, iPhone e iPad', icone: ICONE_CELULAR },
  { id: 'computador', nome: 'Computador', sobre: 'Windows, Mac e Linux', icone: ICONE_COMPUTADOR },
  { id: 'conta', nome: 'Conectar', sobre: 'Entrar pelo QR e ver aparelhos', icone: ICONE_QR },
];

export function Aparelhos() {
  const navigate = useNavigate();
  const location = useLocation();
  const [busca] = useSearchParams();
  const deteccao = useMemo(() => detectar(), []);
  const pedido = useMemo(() => pedidoDoEndereco(busca), [busca]);
  const naTv = ehTv();
  // A aba vem do endereço (?onde=, que o clique nas abas também troca); sem ela, a deste aparelho.
  const pedida = pedido.onde ?? (location.hash === '#conta' ? 'conta' : deteccao.onde);
  const onde: Onde = naTv && pedida === 'conta' ? 'tv' : pedida;
  const tvInicial = pedido.tv ?? deteccao.tv;
  // Na TV o QR e a lista de aparelhos não se usam (quem aprova é o celular).
  const ondes = naTv ? ONDES.filter((o) => o.id !== 'conta') : ONDES;

  return (
    <div className="app-download-page guia-tv aparelhos-pagina">
      <BarraTopo />
      <div className="download-bg" aria-hidden="true">
        <div className="gradient-orb orb-1" />
        <div className="gradient-orb orb-2" />
      </div>

      <header className="download-header">
        <button className="back-link" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/home'))} data-focusable="true" data-focus-key="aparelhos-voltar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          <span>Voltar</span>
        </button>
      </header>

      <main className="download-main">
        <section className="download-hero">
          <h1>Assista o Ovion onde quiser</h1>
          <p>Escolha o aparelho e siga os passos. É grátis, e você entra com a mesma conta em todos.</p>
        </section>

        <h2 className="guia-tv-pergunta">Onde você vai assistir?</h2>
        <Abas
          itens={ondes.map((o) => ({ ...o, selo: o.id !== 'conta' && o.id === deteccao.onde }))}
          ativa={onde}
          aoEscolher={(id) => navigate({ search: `?onde=${id}` }, { replace: true })}
          rotulo="Onde você vai assistir"
          chave="aparelhos-onde"
        />

        {onde === 'tv' && <PainelTv key={tvInicial} deteccao={deteccao} inicial={tvInicial} />}
        {onde === 'celular' && <PainelCelular deteccao={deteccao} />}
        {onde === 'computador' && <PainelComputador deteccao={deteccao} />}
        {onde === 'conta' && <PainelConta />}

        <section className="download-card guia-tv-duvidas">
          <h3>Dúvidas comuns</h3>
          <dl>
            <dt>Em quantos aparelhos posso assistir?</dt>
            <dd>
              Depende do seu plano: veja em Ajustes › Assinatura (o plano padrão vem com 3 telas). Cada tela é um aparelho
              assistindo ao mesmo tempo, e cada perfil assiste em uma tela por vez. A conta também fica aberta em, no máximo,
              esse mesmo número de aparelhos: ao entrar em um aparelho a mais, o que está há mais tempo sem uso sai da conta e
              precisa entrar de novo.
            </dd>
            <dt>Preciso entrar de novo toda vez?</dt>
            <dd>
              Não. O aparelho continua na sua conta mesmo depois de desligado. Ele só sai se ficar cerca de um mês sem uso, se a
              conta entrar em aparelhos demais (veja acima) ou se você tirar ele em Ajustes › Aparelhos e apps › Conectar, no
              perfil principal.
            </dd>
            <dt>O app precisa ser atualizado?</dt>
            <dd>Não. Todos os apps abrem o mesmo Ovion do site, então as novidades chegam sozinhas, sem reinstalar.</dd>
            <dt>A TV mostrou “Sem conexão com o Ovion”.</dt>
            <dd>A TV está sem internet. Confira se o Wi-Fi ou o cabo de rede da TV está funcionando e aperte OK em “Tentar de novo”.</dd>
            <dt>Apareceu “Suas telas já estão em uso”.</dt>
            <dd>Todas as telas do seu plano estão assistindo agora em outros aparelhos. Pare o vídeo em um deles e tente de novo, ou peça uma tela extra.</dd>
            <dt>Apareceu que o perfil já está assistindo em outro aparelho.</dt>
            <dd>Cada perfil assiste em uma tela por vez. Escolha outro perfil neste aparelho, ou pare o vídeo no outro.</dd>
          </dl>
        </section>
      </main>
    </div>
  );
}

/**
 * /abrir-ovion-na-tv: o app do computador segura esse endereço e abre a janela da TV.
 * Quem chega aqui está num app de computador antigo (ou no navegador).
 */
export function AbrirOvionNaTv() {
  const navigate = useNavigate();
  return (
    <div className="app-download-page aparelhos-pagina">
      <BarraTopo />
      <main className="download-main">
        <section className="download-card aparelhos-atualizar">
          <h1>Atualize o app do computador</h1>
          <p>Para instalar o Ovion na TV por aqui, baixe o app do computador de novo e instale por cima. Seus dados continuam.</p>
          <BotaoComputador deteccao={detectar()} />
          <button type="button" className="ajustes-botao aparelhos-espaco" onClick={() => navigate('/app?onde=tv')}>Ver o passo a passo da TV</button>
        </section>
      </main>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { descreverAparelho } from '../services/telemetria';
import { BarraTopo } from './BarraTopo';
import './AppDownload.css';

/**
 * Download dos apps (TV, celular e computador), com o do aparelho já escolhido.
 *
 * Todos os arquivos vêm do próprio servidor do Ovion, em /apps/, e todos abrem o
 * mesmo Ovion do site: por isso atualizam sozinhos e não têm número de versão aqui.
 */

type AppId = 'tvbox' | 'cell' | 'samsung' | 'lg' | 'windows' | 'linux' | 'mac' | 'ios';

interface App {
  id: AppId;
  aba: string;
  titulo: string;
  subtitulo: string;
  arquivo: string;
  /** Onde o próprio servidor do Ovion serve o arquivo (scripts/montar_apps.sh, desktop.yml). */
  atalho: string;
  botao: string;
  requisitos: string[];
  passos: { titulo: string; texto: string }[];
  /** Ainda não foi lançado: a aba mostra o aviso "em breve" em vez do download. */
  emBreve?: boolean;
}

const APPS: App[] = [
  {
    id: 'ios',
    aba: 'iPhone',
    titulo: 'Ovion para iPhone e iPad',
    subtitulo: 'Em breve na App Store',
    arquivo: '',
    atalho: '/app',
    botao: '',
    emBreve: true,
    requisitos: ['iPhone ou iPad com iOS 16 ou mais novo', 'Conexão com a internet'],
    passos: [],
  },
  {
    id: 'tvbox',
    aba: 'TV Box',
    titulo: 'Ovion para TV Box',
    subtitulo: 'Android TV, Google TV, Fire TV Stick, Mi Box e TV Box Android',
    arquivo: 'OvionTV.apk',
    atalho: '/apps/OvionTV.apk',
    botao: 'Baixar para TV Box',
    requisitos: ['Android 5.0 ou mais novo', 'Controle remoto com setas e OK', 'Conexão com a internet'],
    passos: [
      { titulo: 'Instale o Downloader', texto: 'Na loja do aparelho (Play Store ou Amazon Appstore), procure por “Downloader” e instale.' },
      { titulo: 'Digite o endereço', texto: 'Abra o Downloader e digite o endereço mostrado acima. O download do Ovion começa sozinho.' },
      { titulo: 'Permita a instalação', texto: 'Se o aparelho pedir, ative “Instalar apps desconhecidos” para o Downloader.' },
      { titulo: 'Pronto', texto: 'Instale e abra o Ovion: é o mesmo Ovion do computador, feito para o controle remoto. Se aparecer “App não instalado”, desinstale o Ovion antigo e instale de novo. Depois disso ele se atualiza sozinho.' },
    ],
  },
  {
    id: 'samsung',
    aba: 'Samsung',
    titulo: 'Ovion para TV Samsung',
    subtitulo: 'Smart TVs Samsung (Tizen) de 2017 em diante',
    arquivo: 'OvionTV-Samsung.wgt',
    atalho: '/apps/OvionTV-Samsung.wgt',
    botao: 'Baixar para Samsung',
    requisitos: ['TV Samsung de 2017 ou mais nova', 'Modo desenvolvedor ligado na TV', 'Um computador na mesma rede para instalar'],
    passos: [
      { titulo: 'Ligue o modo desenvolvedor', texto: 'Na TV, abra Apps, digite 12345 no controle, ligue “Developer mode” e informe o IP do seu computador. Reinicie a TV.' },
      { titulo: 'Baixe o arquivo', texto: 'Baixe o OvionTV-Samsung.wgt no computador pelo botão acima.' },
      { titulo: 'Assine e instale', texto: 'No Tizen Studio, abra o Certificate Manager e crie um certificado do tipo Samsung (TV) com a sua conta Samsung e o DUID da TV. Depois, no terminal: sdb connect IP-DA-TV, tizen package -t wgt -s NOME-DO-CERTIFICADO -- OvionTV-Samsung.wgt e tizen install -n OvionTV-Samsung.wgt -t NOME-DA-TV (o nome aparece em sdb devices).' },
      { titulo: 'Pronto', texto: 'Abra o Ovion em Apps: é o mesmo Ovion do computador, feito para o controle remoto. Ele se atualiza sozinho, sem reinstalar.' },
    ],
  },
  {
    id: 'lg',
    aba: 'LG',
    titulo: 'Ovion para TV LG',
    subtitulo: 'Smart TVs LG (webOS) de 2018 em diante',
    arquivo: 'OvionTV-LG.ipk',
    atalho: '/apps/OvionTV-LG.ipk',
    botao: 'Baixar para LG',
    requisitos: ['TV LG de 2018 ou mais nova', 'Conta LG e o app “Developer Mode” da TV', 'Um computador na mesma rede para instalar'],
    passos: [
      { titulo: 'Ligue o modo desenvolvedor', texto: 'Na TV, instale o app “Developer Mode” pela LG Content Store e entre com uma conta de desenvolvedor LG (grátis, criada em webostv.developer.lge.com). Ligue “Dev Mode Status” (a TV reinicia) e depois “Key Server”.' },
      { titulo: 'Baixe o arquivo', texto: 'Baixe o OvionTV-LG.ipk no computador pelo botão acima.' },
      { titulo: 'Instale', texto: 'Instale o webOS CLI no computador (npm install -g @webos-tools/cli). Depois: ares-setup-device (adicione a TV com o IP que aparece no Developer Mode), ares-novacom --device TV --getkey (digite a senha mostrada na TV) e ares-install --device TV OvionTV-LG.ipk.' },
      { titulo: 'Renove de tempos em tempos', texto: 'O modo desenvolvedor da LG expira depois de um tempo (até 1000 horas, cerca de 40 dias). Abra o app “Developer Mode” e toque em “Extend” para manter o Ovion instalado. O Ovion se atualiza sozinho, sem reinstalar.' },
    ],
  },
  {
    id: 'cell',
    aba: 'Celular',
    titulo: 'Ovion para celular',
    subtitulo: 'Celulares e tablets Android',
    arquivo: 'Ovion.apk',
    atalho: '/apps/Ovion.apk',
    botao: 'Baixar para celular',
    requisitos: ['Android 5.0 ou mais novo', 'Conexão com a internet'],
    passos: [
      { titulo: 'Baixe o APK', texto: 'Toque no botão acima. O navegador pode avisar que o arquivo é um app: confirme o download.' },
      { titulo: 'Abra o arquivo', texto: 'Toque na notificação de download concluído, ou abra o arquivo pela pasta Downloads.' },
      { titulo: 'Permita a instalação', texto: 'Se o Android pedir, ative “Permitir desta fonte” para o navegador e volte.' },
      { titulo: 'Pronto', texto: 'Instale e abra o Ovion: é o mesmo Ovion do computador. Se aparecer “App não instalado”, desinstale o Ovion antigo e instale de novo. Depois disso ele se atualiza sozinho.' },
    ],
  },
  {
    id: 'windows',
    aba: 'Windows',
    titulo: 'Ovion para Windows',
    subtitulo: 'PC e notebook com Windows 10 ou 11 (64 bits)',
    arquivo: 'Ovion-Windows-Instalador.exe',
    atalho: '/apps/Ovion-Windows-Instalador.exe',
    botao: 'Baixar para Windows',
    requisitos: ['Windows 10 ou 11, 64 bits', 'Conexão com a internet'],
    passos: [
      { titulo: 'Baixe o instalador', texto: 'Clique no botão acima. Se o navegador avisar que o arquivo é pouco baixado, mande manter.' },
      { titulo: 'Instale', texto: 'Abra o Ovion-Windows-Instalador.exe. Se aparecer “O Windows protegeu o computador”, clique em “Mais informações” e “Executar assim mesmo”. Não precisa de senha de administrador.' },
      { titulo: 'Abra o Ovion', texto: 'O Ovion aparece no menu Iniciar e na área de trabalho.' },
      { titulo: 'Pronto', texto: 'É o mesmo Ovion do navegador, numa janela própria. Ele se atualiza sozinho, sem reinstalar.' },
    ],
  },
  {
    id: 'linux',
    aba: 'Linux',
    titulo: 'Ovion para Linux',
    subtitulo: 'PC e notebook com Linux (x86_64)',
    arquivo: 'Ovion-Linux-x86_64.AppImage',
    atalho: '/apps/Ovion-Linux-x86_64.AppImage',
    botao: 'Baixar para Linux',
    requisitos: ['Distribuição de 2022 para cá (Ubuntu 22.04, Debian 12, Fedora 36, Mint 21 ou mais novo)', 'PC comum (x86_64)', 'Conexão com a internet'],
    passos: [
      { titulo: 'Baixe o AppImage', texto: 'Clique no botão acima. Ele roda em qualquer distribuição e já traz o reprodutor de vídeo junto.' },
      { titulo: 'Permita executar', texto: 'Clique com o botão direito no arquivo › Propriedades › marque “Permitir executar como programa”. No terminal: chmod +x Ovion-Linux-x86_64.AppImage' },
      { titulo: 'Abra o Ovion', texto: 'Dê um duplo clique no arquivo. É o mesmo Ovion do navegador, numa janela própria, e se atualiza sozinho. Se não abrir no Ubuntu 22.04 ou mais novo, instale o FUSE (sudo apt install libfuse2t64, ou libfuse2 no 22.04) ou use o .deb.' },
      { titulo: 'Prefere instalar?', texto: 'No Ubuntu, Debian, Mint e Pop!_OS, baixe o .deb (link abaixo do botão) e abra com a Central de Programas, ou: sudo apt install ./Ovion-Linux-amd64.deb' },
    ],
  },
  {
    id: 'mac',
    aba: 'Mac',
    titulo: 'Ovion para Mac',
    subtitulo: 'Macs com chip Apple (M1, M2, M3, M4…)',
    arquivo: 'Ovion-Mac.dmg',
    atalho: '/apps/Ovion-Mac.dmg',
    botao: 'Baixar para Mac',
    requisitos: ['macOS 11 Big Sur ou mais novo', 'Mac com chip Apple (não roda em Mac Intel)', 'Conexão com a internet'],
    passos: [
      { titulo: 'Baixe o DMG', texto: 'Clique no botão acima. O arquivo vai para a pasta Downloads.' },
      { titulo: 'Arraste para Aplicativos', texto: 'Abra o Ovion-Mac.dmg e arraste o Ovion para a pasta Aplicativos.' },
      { titulo: 'Libere na primeira abertura', texto: 'Se o macOS disser que não pode verificar o app, vá em Ajustes do Sistema › Privacidade e Segurança e clique em “Abrir Mesmo Assim”.' },
      { titulo: 'Pronto', texto: 'É o mesmo Ovion do navegador, numa janela própria. Ele se atualiza sozinho, sem reinstalar.' },
    ],
  },
];

interface Deteccao {
  recomendado: AppId | null;
  aparelho: string;
  aviso: string | null;
}

/** Mac Intel não roda o app; a placa de vídeo que o WebGL anuncia entrega. */
function macIntel(): boolean {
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
  const { deviceType, model, os } = descreverAparelho(ua, toques);
  const aparelho =
    model.startsWith('Amazon AFT') ? `Fire TV (${model.slice(7)})` :
    model && model !== 'Desconhecido' ? `${model}${os && os !== 'outro' ? ` · ${os}` : ''}` :
    'este aparelho';

  if (/Tizen/i.test(ua)) {
    return { recomendado: 'samsung', aparelho,
      aviso: 'Para instalar o app numa TV Samsung é preciso um computador e o modo desenvolvedor da TV (passos abaixo). Sem isso, assista por este site.' };
  }
  if (/Web0S|webOS|NetCast/i.test(ua)) {
    return { recomendado: 'lg', aparelho,
      aviso: 'Para instalar o app numa TV LG é preciso um computador e o modo desenvolvedor da TV (passos abaixo). Sem isso, assista por este site.' };
  }
  if (deviceType === 'tv') return { recomendado: 'tvbox', aparelho, aviso: null };
  // Navegador de TV Box Android costuma se anunciar como tablet ("Android 9; X96",
  // sem "Mobile"), mas tablet tem tela de toque e TV Box não.
  if (/Android/.test(ua) && !/Mobile/.test(ua) && toques === 0) {
    return { recomendado: 'tvbox', aparelho, aviso: null };
  }
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && toques > 1)) {
    return { recomendado: 'ios', aparelho,
      aviso: 'O app para iPhone e iPad está chegando em breve. Enquanto isso, assista por este site: no Safari, toque em Compartilhar › Adicionar à Tela de Início para abrir como app.' };
  }
  if (/Android/.test(ua)) return { recomendado: 'cell', aparelho, aviso: null };
  if (/Windows/.test(ua)) return { recomendado: 'windows', aparelho, aviso: null };
  if (/Macintosh|Mac OS X/.test(ua)) {
    return { recomendado: 'mac', aparelho,
      aviso: macIntel() ? 'Este Mac parece ter processador Intel, e o app só roda em Mac com chip Apple. Neste caso, assista por este site.' : null };
  }
  if (/Linux|X11|CrOS/.test(ua)) {
    return { recomendado: 'linux', aparelho,
      aviso: /CrOS/.test(ua) ? 'No Chromebook, o app de Linux roda com o Linux ativado (Configurações › Desenvolvedores). Sem ele, assista por este site.' : null };
  }
  return { recomendado: null, aparelho, aviso: null };
}

function Icone({ id }: { id: AppId }) {
  const comum = {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
    strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
  };
  if (id === 'tvbox') {
    return <svg {...comum}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>;
  }
  if (id === 'ios') {
    return <svg {...comum}><rect x="6" y="2" width="12" height="20" rx="3" /><path d="M10 5h4" /><path d="M9.5 13.5 12 11l2.5 2.5M12 11v5" /></svg>;
  }
  if (id === 'cell') {
    return <svg {...comum}><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18h2" /></svg>;
  }
  if (id === 'samsung' || id === 'lg') {
    return <svg {...comum}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4M9 10.5l2 2 4-4" /></svg>;
  }
  if (id === 'windows') {
    return <svg {...comum}><path d="M3 6.5 10.5 5.2v6.3H3V6.5Zm0 11 7.5 1.3v-6.2H3v4.9Zm9.5 1.6L21 20.5v-8.7h-8.5v7.3ZM12.5 4.9 21 3.5v7.3h-8.5V4.9Z" /></svg>;
  }
  return <svg {...comum}><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M1 20h22" /></svg>;
}

export function AppDownload() {
  const navigate = useNavigate();
  const deteccao = useMemo(() => detectar(), []);
  // /app?aparelho=samsung: o guia da TV (/na-tv) abre o download já na aba da TV escolhida.
  const [busca] = useSearchParams();
  const pedido = APPS.find((a) => a.id === busca.get('aparelho'))?.id;
  const [aba, setAba] = useState<AppId>(pedido ?? deteccao.recomendado ?? 'tvbox');

  const app = APPS.find(a => a.id === aba)!;
  const linkCurto = `${window.location.host}${app.atalho}`;
  return (
    <div className="app-download-page">
      <BarraTopo />
      <div className="download-bg" aria-hidden="true">
        <div className="gradient-orb orb-1" />
        <div className="gradient-orb orb-2" />
      </div>

      <header className="download-header">
        <button className="back-link" onClick={() => navigate('/home')} data-focusable="true" data-focus-key="download-back">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          <span>Voltar</span>
        </button>
      </header>

      <main className="download-main">
        <section className="download-hero">
          <h1>Baixe o Ovion</h1>
          <p>Baixe grátis e entre com a sua conta Ovion. Escolha onde vai assistir.</p>
          <p className="download-detected">Você está em: <strong>{deteccao.aparelho}</strong></p>
          {deteccao.aviso && <p className="download-aviso">{deteccao.aviso}</p>}
          <button type="button" className="download-guia-tv" onClick={() => navigate('/na-tv')} data-focusable="true" data-focus-key="download-guia-tv">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8M12 17v4" />
            </svg>
            <span>Vai assistir na TV? Veja o passo a passo</span>
          </button>
        </section>

        <div className="download-tabs" role="tablist" aria-label="Escolha o aparelho">
          {APPS.map(a => (
            <button
              key={a.id}
              role="tab"
              aria-selected={aba === a.id}
              className={`download-tab ${aba === a.id ? 'active' : ''}`}
              onClick={() => setAba(a.id)}
              data-focusable="true"
              data-focus-key={`download-tab-${a.id}`}
            >
              <span className="download-tab-icon"><Icone id={a.id} /></span>
              <span className="download-tab-label">{a.aba}</span>
              {deteccao.recomendado === a.id && <span className="download-badge">Seu aparelho</span>}
            </button>
          ))}
        </div>

        <section className="download-card" role="tabpanel">
          <div className="download-card-top">
            <div className="download-card-icon"><Icone id={app.id} /></div>
            <div>
              <h2>{app.titulo}</h2>
              <p>{app.subtitulo}</p>
            </div>
          </div>

          {app.emBreve ? (
            <div className="download-embreve" role="status">
              <span className="download-embreve-selo"><i aria-hidden="true" /> Em breve</span>
              <p>O Ovion para iPhone e iPad está a caminho da App Store. Quando sair, o botão de download aparece aqui.</p>
              <p className="download-embreve-dica">Enquanto isso, o Ovion funciona direto no navegador: no Safari, toque em Compartilhar › Adicionar à Tela de Início.</p>
            </div>
          ) : (
            <a
              className="download-button"
              href={app.atalho}
              download={app.arquivo}
              rel="noopener"
              data-focusable="true"
              data-focus-key="download-button"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>{app.botao}</span>
            </a>
          )}

          {!app.emBreve && <p className="download-short">
            {app.id === 'tvbox' ? 'No Downloader, digite:' : 'Para baixar em outro aparelho, abra:'} <code>{linkCurto}</code>
          </p>}
          {app.id === 'linux' && (
            <p className="download-short">
              Também em: <a href="/apps/Ovion-Linux-amd64.deb" download="Ovion-Linux-amd64.deb" rel="noopener" data-focusable="true">.deb para Ubuntu, Debian e Mint</a>
            </p>
          )}

          <div className="download-columns">
            {app.passos.length > 0 && <div>
              <h3>Como instalar</h3>
              <ol className="install-steps">
                {app.passos.map((p, i) => (
                  <li key={p.titulo}>
                    <span className="step-number">{i + 1}</span>
                    <div>
                      <strong>{p.titulo}</strong>
                      <p>{p.texto}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>}
            <div>
              <h3>Requisitos</h3>
              <ul className="requirements">
                {app.requisitos.map(r => <li key={r}>{r}</li>)}
              </ul>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

import { useState } from 'react';
import './GuiaInstalacao.css';

/**
 * Passo a passo completo para instalar o app Ovion numa TV (TV Box, Samsung e LG).
 *
 * Usado nas duas páginas que falam de instalar na TV: /app (download) e /na-tv (guia).
 * Cada passo diz o que fazer, por que, o comando pronto para copiar (com o IP da TV já
 * preenchido, quando a pessoa digita) e como saber se deu certo. Os comandos foram
 * conferidos numa instalação real: os erros mais comuns têm a saída escrita no passo.
 */

export type TvInstalavel = 'tvbox' | 'samsung' | 'lg';

interface Comando {
  /** Quando o comando muda de sistema para sistema, ou é uma alternativa. */
  rotulo?: string;
  linha: string;
}

interface Passo {
  titulo: string;
  texto: string;
  porque?: string;
  /** Mostra neste passo o campo do IP da TV. */
  pedeIp?: string;
  comandos?: Comando[];
  confere?: string;
  seDerErro?: string;
}

interface Guia {
  tempo: string;
  porque: string;
  antes: string[];
  /** Mostra a explicação de como usar o terminal do computador. */
  terminal?: boolean;
  passos: Passo[];
  problemas: { sintoma: string; solucao: string }[];
}

const SEM_IP = 'IP-DA-TV';

function montarGuia(tv: TvInstalavel, ip: string): Guia {
  const origem = window.location.origin;
  const host = window.location.host;

  if (tv === 'tvbox') {
    return {
      tempo: 'Uns 5 minutos, tudo pelo controle.',
      porque: 'O Ovion não está na loja de apps da TV. Por isso, você baixa o arquivo de instalação do app (chamado APK) direto do site do Ovion, usando um app grátis chamado Downloader.',
      antes: ['A TV Box, Fire TV Stick ou TV com Android ligada na internet', 'O controle remoto'],
      passos: [
        {
          titulo: 'Instale o Downloader',
          texto: 'Abra a loja de apps do aparelho (Google Play na Android TV e Google TV; no Fire TV, a lupa de busca da tela inicial), procure “Downloader” (ícone laranja) e instale.',
          porque: 'O Downloader é um navegador simples que baixa e instala arquivos de app pelo controle remoto.',
        },
        {
          titulo: 'Libere a instalação pelo Downloader',
          texto: 'Fire TV Stick: Configurações › Minha Fire TV › Opções do desenvolvedor › Instalar apps desconhecidos › Downloader: Ativado. Se não aparecer “Opções do desenvolvedor”, vá em Minha Fire TV › Sobre, aperte OK 7 vezes seguidas no nome do aparelho (a primeira linha) e volte. Na TV com Fire TV embutido, o caminho começa em Configurações › Dispositivo e software. Google TV e Android TV: primeiro, em Configurações › Sistema › Sobre, aperte OK 7 vezes seguidas na linha do build do Android TV OS, até aparecer que você agora é desenvolvedor; depois vá em Configurações › Apps › Segurança e restrições › Fontes desconhecidas e ative o Downloader. Os nomes mudam um pouco de aparelho para aparelho.',
          porque: 'Por segurança, o Android só instala apps de fora da loja pelos apps que você liberar.',
          seDerErro: 'Não achou o menu? Siga para o próximo passo: em muitos aparelhos o próprio Downloader pede essa permissão na hora de instalar. Aceite e volte.',
        },
        {
          titulo: 'Baixe o Ovion',
          texto: 'Abra o Downloader (se ele pedir permissão para arquivos, aperte Permitir). Na tela inicial dele há uma caixa para o endereço: selecione com as setas, aperte OK, digite exatamente o endereço abaixo com o teclado da tela e aperte Go:',
          comandos: [{ linha: `${host}/apps/OvionTV.apk` }],
          confere: 'O download começa sozinho e, no fim, abre a tela de instalação do Ovion.',
          seDerErro: 'Se abrir uma página em vez de baixar, confira o endereço letra por letra, sem espaço, com o “apps/OvionTV.apk” no fim.',
        },
        {
          titulo: 'Instale e abra',
          texto: 'Aperte OK em Instalar e, no fim, em Abrir. Depois o Downloader oferece apagar o arquivo baixado: pode apagar (Delete), o Ovion continua instalado.',
          confere: 'O Ovion aparece na lista de apps (no Fire TV: Apps › Seus apps). Ele se atualiza sozinho, sem reinstalar.',
          seDerErro: '“App não instalado”: já existe um Ovion antigo no aparelho. Desinstale o antigo e instale de novo.',
        },
      ],
      problemas: [
        { sintoma: 'O Ovion não aparece na tela inicial', solucao: 'Abra a lista de todos os apps (no Fire TV: Apps › Seus apps). De lá dá para mover o Ovion para a tela inicial.' },
        { sintoma: '“Sem conexão com o Ovion”', solucao: 'O aparelho está sem internet. Confira o Wi-Fi e clique em “Tentar de novo”.' },
      ],
    };
  }

  const ipTv = ip || SEM_IP;

  if (tv === 'lg') {
    return {
      tempo: 'Uns 20 minutos na primeira vez. É feito uma vez só: depois o Ovion se atualiza sozinho.',
      porque: 'A LG só deixa instalar apps de fora da loja pelo modo desenvolvedor da TV. Você liga esse modo na TV e manda o app do computador para ela pela rede, com as ferramentas oficiais da LG.',
      antes: [
        'Um computador (Windows, Mac ou Linux) ligado na mesma rede de internet da TV',
        'Um e-mail para criar a conta de desenvolvedor LG (grátis)',
        'O controle remoto da TV',
      ],
      terminal: true,
      passos: [
        {
          titulo: 'Crie a conta de desenvolvedor LG',
          texto: 'No computador ou no celular, abra webostv.developer.lge.com, clique em Sign in › Create Account e crie a conta. Confirme o e-mail que a LG mandar.',
          porque: 'O app “Developer Mode” da TV só funciona com uma conta de desenvolvedor.',
        },
        {
          titulo: 'Ligue o modo desenvolvedor na TV',
          texto: 'Na TV, abra a loja de apps da LG (LG Apps; nas TVs mais antigas, LG Content Store), procure “Developer Mode” e instale. Abra o app, entre com a conta do passo 1 e ligue “Dev Mode Status”: a TV reinicia sozinha. Quando ela voltar, abra o Developer Mode de novo e ligue “Key Server”.',
          confere: 'A tela do Developer Mode mostra IP Address, Passphrase e Remain Session. Deixe essa tela aberta: você vai precisar do IP e da Passphrase.',
        },
        {
          titulo: 'Digite aqui o IP da TV',
          texto: 'Copie para o campo abaixo o número de “IP Address (wireless)” da tela do Developer Mode (ou “wired”, se a TV estiver no cabo). Todos os comandos desta página já saem com ele.',
          pedeIp: 'IP da TV (Developer Mode)',
          porque: 'O computador encontra a TV pelo IP. Usar um IP errado é a causa mais comum de dar erro nos próximos passos.',
        },
        {
          titulo: 'Instale o Node.js no computador',
          texto: 'Baixe a versão LTS em nodejs.org e instale com as opções padrão. Depois feche o terminal e abra de novo. Rode os dois comandos, um de cada vez:',
          porque: 'As ferramentas da LG (webOS CLI) rodam em Node.js.',
          comandos: [{ linha: 'node -v' }, { linha: 'npm -v' }],
          confere: 'Cada comando mostra um número de versão (por exemplo v24.13.0 e 11.6.2).',
        },
        {
          titulo: 'Instale as ferramentas da LG',
          texto: 'Rode a instalação e, quando terminar, confira a versão:',
          comandos: [{ linha: 'npm install -g @webos-tools/cli' }, { linha: 'ares -V' }],
          confere: 'O ares -V mostra algo como “Version: 3.2.6”. Os avisos “npm warn deprecated” da instalação são normais.',
          seDerErro: '“ares não é reconhecido”: feche o terminal e abra de novo. No Mac ou Linux, se a instalação der EACCES (permissão), rode de novo com sudo na frente: sudo npm install -g @webos-tools/cli',
        },
        {
          titulo: 'Confira se o computador enxerga a TV',
          texto: 'Antes de cadastrar, teste a conexão com a TV:',
          comandos: [
            { rotulo: 'Windows', linha: `powershell -Command "Test-NetConnection ${ipTv} -Port 9922"` },
            { rotulo: 'Mac e Linux', linha: `nc -vz ${ipTv} 9922` },
          ],
          confere: 'No Windows deve aparecer “TcpTestSucceeded : True”; no Mac e Linux, “succeeded” ou “open”. Se aparecer “PingSucceeded : False”, tudo bem: a TV não responde ping.',
          seDerErro: 'Deu False ou “refused”: confira o IP (é o da tela do Developer Mode, não o do computador). Na mesma rede, os três primeiros números do IP da TV e do computador costumam ser iguais, por exemplo 192.168.0.26 e 192.168.0.20 (no Windows, veja o do computador com ipconfig). Se o computador estiver numa rede de convidados ou numa VPN, saia dela.',
        },
        {
          titulo: 'Cadastre a TV no computador',
          texto: 'O comando grava a TV com o nome “TV”, que os próximos comandos usam:',
          comandos: [
            { linha: `ares-setup-device -a TV -i "username=prisoner" -i "host=${ipTv}" -i "port=9922"` },
            { rotulo: 'Já cadastrou antes? Corrija o IP com', linha: `ares-setup-device -m TV -i "host=${ipTv}"` },
          ],
          confere: `Aparece uma tabela com a linha “TV … prisoner@${ipTv}:9922”.`,
          seDerErro: '“The specified value already exists”: a TV já estava cadastrada, talvez com outro IP. Use o segundo comando para corrigir o IP.',
        },
        {
          titulo: 'Pegue a chave da TV',
          texto: 'Com o “Key Server” ligado na TV, rode o comando. Quando aparecer “input passphrase:”, digite a Passphrase da tela do Developer Mode, igual aparece (6 letras e números), e aperte Enter. Depois, confira a conexão:',
          porque: 'A chave é a permissão para este computador instalar apps nesta TV. Só precisa pegar uma vez.',
          comandos: [
            { linha: 'ares-novacom --device TV --getkey' },
            { rotulo: 'Para conferir', linha: 'ares-device --device TV --system-info' },
          ],
          confere: 'O segundo comando mostra os dados da TV (modelName, sdkVersion, firmwareVersion).',
          seDerErro: '“Failed to get ssh private key”: o Key Server está desligado na TV, o IP está errado ou o computador não enxerga a TV (volte ao passo 6). “Private key file or password does not exist”: a chave ainda não foi pega; rode o getkey de novo.',
        },
        {
          titulo: 'Baixe o app',
          texto: 'O comando baixa o arquivo para a pasta onde o terminal está, que é onde o próximo comando procura:',
          comandos: [{ linha: `curl -L -o OvionTV-LG.ipk ${origem}/apps/OvionTV-LG.ipk` }],
          confere: 'O comando termina sem erro, em poucos segundos.',
        },
        {
          titulo: 'Instale na TV',
          texto: 'Mande o app para a TV e abra:',
          comandos: [
            { linha: 'ares-install --device TV OvionTV-LG.ipk' },
            { rotulo: 'Para abrir agora', linha: 'ares-launch --device TV com.ovion.tv' },
          ],
          confere: 'A instalação termina com “Success” e o Ovion abre na TV. Ele também fica na lista de apps, para abrir pelo controle.',
          seDerErro: 'Erro de chave ou senha: refaça o passo 8. “ENOENT” ou arquivo não encontrado: rode o passo 9 nesta mesma janela do terminal.',
        },
        {
          titulo: 'Mantenha o modo desenvolvedor ativo',
          texto: 'O modo desenvolvedor da LG vale por até 1000 horas (cerca de 40 dias); o tempo que falta aparece em “Remain Session”. Antes de acabar, abra o app Developer Mode na TV e aperte “Extend”, com a TV na internet. Depois que acaba, não dá mais para estender. O Key Server pode ficar desligado depois de instalar.',
          porque: 'Se o modo desenvolvedor vencer, a TV apaga o Ovion. Aí é preciso ligar de novo (passo 2) e repetir os passos 8 a 10.',
        },
      ],
      problemas: [
        { sintoma: 'O Ovion sumiu da TV', solucao: 'O modo desenvolvedor venceu. Ligue de novo no app Developer Mode e repita os passos 8 a 10.' },
        { sintoma: 'O IP da TV mudou', solucao: 'Acontece quando o roteador reinicia. Digite o IP novo no passo 3 e rode o comando de corrigir do passo 7.' },
        { sintoma: '“Sem conexão com o Ovion” na TV', solucao: 'A TV está sem internet. Confira a rede da TV e aperte “Tentar de novo”.' },
      ],
    };
  }

  return {
    tempo: 'Uns 40 minutos na primeira vez (o Tizen Studio é grande). É feito uma vez só: depois o Ovion se atualiza sozinho.',
    porque: 'A Samsung só instala apps de fora da loja se eles forem assinados com um certificado feito para a sua TV. Você cria esse certificado no Tizen Studio (programa oficial da Samsung), assina o app e manda para a TV pela rede.',
    antes: [
      'Um computador (Windows, Mac ou Linux) ligado na mesma rede de internet da TV',
      'Uma conta Samsung (a mesma da TV serve)',
      'O controle remoto da TV',
    ],
    terminal: true,
    passos: [
      {
        titulo: 'Descubra o IP do computador',
        texto: 'Rode o comando do seu sistema:',
        comandos: [
          { rotulo: 'Windows', linha: 'ipconfig' },
          { rotulo: 'Mac', linha: 'ipconfig getifaddr en0' },
          { rotulo: 'Linux', linha: 'hostname -I' },
        ],
        confere: 'No Windows, use o “Endereço IPv4” do Wi-Fi (ou da Ethernet, se estiver no cabo), algo como 192.168.0.20. Ignore os que começam com 172 (vEthernet, WSL).',
        porque: 'A TV Samsung só aceita instalação vinda do computador cujo IP você informar no modo desenvolvedor.',
      },
      {
        titulo: 'Ligue o modo desenvolvedor na TV',
        texto: 'Na TV, abra Apps (nas TVs mais novas, entre também nas configurações de Apps, a engrenagem no canto da tela). Com essa tela aberta, digite 1 2 3 4 5 no controle (no controle sem números, use o botão 123 para abrir o teclado da tela). Na janela que abrir, ligue “Developer mode”, digite o IP do computador (passo 1) em “Host PC IP” e confirme. Depois reinicie a TV: desligue, tire da tomada por 30 segundos e ligue de novo.',
        confere: 'Ao abrir Apps de novo, aparece “Developer Mode” no alto da tela.',
      },
      {
        titulo: 'Digite aqui o IP da TV',
        texto: 'Na TV: Configurações › Geral › Rede › Status da rede › Configurações de IP. Copie o “Endereço IP” para o campo abaixo: todos os comandos desta página já saem com ele.',
        pedeIp: 'IP da TV',
      },
      {
        titulo: 'Instale o Tizen Studio',
        texto: 'Baixe o “Tizen Studio with IDE installer” em developer.tizen.org e instale na pasta padrão (C:\\tizen-studio no Windows; tizen-studio na sua pasta pessoal no Mac e Linux). No fim abre o Package Manager: na aba “Extension SDK”, instale “Samsung Certificate Extension” e o “TV Extensions” mais novo.',
        porque: 'O Tizen Studio traz o sdb (conecta na TV) e o tizen (assina e instala). A extensão de certificado é a que gera o certificado que a TV aceita.',
      },
      {
        titulo: 'Deixe as ferramentas prontas no terminal',
        texto: 'Rode o comando do seu sistema e depois confira. Ele vale só para esta janela: se fechar o terminal, rode de novo.',
        comandos: [
          { rotulo: 'Windows (Prompt de Comando)', linha: 'set PATH=%PATH%;C:\\tizen-studio\\tools;C:\\tizen-studio\\tools\\ide\\bin' },
          { rotulo: 'Mac e Linux', linha: 'export PATH="$PATH:$HOME/tizen-studio/tools:$HOME/tizen-studio/tools/ide/bin"' },
          { rotulo: 'Para conferir', linha: 'sdb version' },
        ],
        confere: 'O sdb version mostra um número de versão.',
        seDerErro: '“sdb não é reconhecido”: o Tizen Studio está em outra pasta. Troque o caminho no comando pelo da sua instalação.',
      },
      {
        titulo: 'Conecte na TV',
        texto: 'Conecte e confira:',
        comandos: [{ linha: `sdb connect ${ipTv}` }, { linha: 'sdb devices' }],
        confere: `Aparece “connected to ${ipTv}:26101”, e o sdb devices lista a TV (${ipTv}:26101  device  nome-da-TV).`,
        seDerErro: '“failed to connect”: o Host PC IP no modo desenvolvedor da TV não é o do computador, a TV não foi reiniciada depois de ligar o modo, ou os dois não estão na mesma rede.',
      },
      {
        titulo: 'Crie o certificado Samsung',
        texto: 'Com a TV conectada, abra o Tizen Studio › Tools › Certificate Manager e clique em +. Escolha Samsung › TV, dê o nome Ovion ao perfil, escolha “Create a new author certificate” (preencha um nome e crie uma senha; anote) e entre com a sua conta Samsung. Na parte do distribuidor, deixe o privilégio Public e confira se o DUID da TV aparece na lista: ele vem sozinho porque a TV está conectada. Conclua.',
        porque: 'O certificado leva o DUID, a identidade da sua TV: o app assinado com ele só instala nela.',
        confere: 'No Certificate Manager, o perfil Ovion aparece marcado como ativo.',
      },
      {
        titulo: 'Baixe o app',
        texto: 'O comando baixa o arquivo para a pasta onde o terminal está, que é onde os próximos comandos procuram:',
        comandos: [{ linha: `curl -L -o OvionTV-Samsung.wgt ${origem}/apps/OvionTV-Samsung.wgt` }],
        confere: 'O comando termina sem erro, em poucos segundos.',
      },
      {
        titulo: 'Assine o app',
        texto: 'Assine com o perfil Ovion criado no passo 7:',
        comandos: [{ linha: 'tizen package -t wgt -s Ovion -- OvionTV-Samsung.wgt' }],
        porque: 'O app sai do site sem assinatura; a assinatura com o seu certificado é o que a TV confere.',
        confere: 'Termina com “Package File Location: …OvionTV-Samsung.wgt”.',
        seDerErro: 'Se pedir senha, é a do certificado (passo 7). Se disser que o perfil não existe, troque “Ovion” no comando pelo nome que você deu ao perfil.',
      },
      {
        titulo: 'Instale na TV',
        texto: 'Mande o app assinado para a TV:',
        comandos: [{ linha: `tizen install -n OvionTV-Samsung.wgt -s ${ipTv}:26101` }],
        confere: 'Aparece “Installed the package” e o Ovion entra em Apps, na TV. Abra por lá.',
        seDerErro: 'Erro de assinatura ou certificado: o certificado não é do tipo Samsung ou foi feito com o DUID de outra TV. Refaça o passo 7 com esta TV conectada e assine de novo (passo 9).',
      },
    ],
    problemas: [
      { sintoma: 'Trocou de computador', solucao: 'O certificado fica no computador onde foi criado. No novo, repita os passos do 1 ao 10 (o Developer mode precisa do IP do computador novo).' },
      { sintoma: '“Sem conexão com o Ovion” na TV', solucao: 'A TV está sem internet. Confira a rede da TV e aperte “Tentar de novo”.' },
    ],
  };
}

/** Copia o texto. Em TV antiga e em página sem https não há navigator.clipboard: usa o jeito antigo. */
function copiarTexto(texto: string): Promise<void> {
  const antigo = () => new Promise<void>((ok, falha) => {
    const campo = document.createElement('textarea');
    campo.value = texto;
    campo.setAttribute('readonly', '');
    campo.style.position = 'fixed';
    campo.style.top = '-1000px';
    document.body.appendChild(campo);
    campo.select();
    let copiou = false;
    try { copiou = document.execCommand('copy'); } catch { /* sem cópia */ }
    document.body.removeChild(campo);
    if (copiou) ok(); else falha(new Error('sem cópia'));
  });
  try {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(texto).catch(antigo);
  } catch { /* segue para o jeito antigo */ }
  return antigo();
}

function LinhaDeComando({ comando }: { comando: Comando }) {
  const [estado, setEstado] = useState<'' | 'ok' | 'erro'>('');
  const copiar = () => {
    copiarTexto(comando.linha).then(() => setEstado('ok'), () => setEstado('erro'));
    window.setTimeout(() => setEstado(''), 2200);
  };
  return (
    <div className="guia-cmd">
      {comando.rotulo && <span className="guia-cmd-rotulo">{comando.rotulo}</span>}
      <div className="guia-cmd-linha">
        <code>{comando.linha}</code>
        <button type="button" className="guia-cmd-copiar" onClick={copiar} data-focusable="true" aria-label={`Copiar: ${comando.linha}`}>
          {estado === 'ok' ? 'Copiado!' : estado === 'erro' ? 'Selecione e copie' : 'Copiar'}
        </button>
      </div>
    </div>
  );
}

export function GuiaInstalacao({ tv }: { tv: TvInstalavel }) {
  const [ip, setIp] = useState('');
  const ipLimpo = ip.trim();
  const ipValido = /^\d{1,3}(\.\d{1,3}){3}$/.test(ipLimpo);
  const guia = montarGuia(tv, ipValido ? ipLimpo : '');

  return (
    <div className="guia-inst">
      <div className="guia-inst-antes">
        <strong>Antes de começar</strong>
        <p>{guia.porque}</p>
        <p className="guia-inst-tempo">Tempo: {guia.tempo}</p>
        <ul>
          {guia.antes.map((a) => <li key={a}>{a}</li>)}
        </ul>
      </div>

      {guia.terminal && (
        <div className="guia-inst-terminal">
          <strong>Como usar os comandos</strong>
          <p>
            Os comandos são digitados no terminal do computador. No Windows, aperte a tecla Windows, digite <b>cmd</b> e
            aperte Enter (abra normal, não como administrador). No Mac, abra o app Terminal; no Linux, Ctrl+Alt+T.
          </p>
          <p>
            Em cada comando, clique em <b>Copiar</b>, cole no terminal (botão direito ou Ctrl+V; no Mac, Cmd+V) e aperte
            Enter. Espere terminar antes de rodar o próximo. Use a mesma janela do terminal do começo ao fim.
          </p>
        </div>
      )}

      <ol className="guia-inst-passos">
        {guia.passos.map((p, i) => (
          <li key={p.titulo}>
            <span className="guia-inst-num">{i + 1}</span>
            <div className="guia-inst-corpo">
              <strong className="guia-inst-titulo">{p.titulo}</strong>
              <p>{p.texto}</p>
              {p.pedeIp && (
                <label className="guia-inst-ip">
                  <span>{p.pedeIp}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="ex.: 192.168.0.26"
                    value={ip}
                    onChange={(e) => setIp(e.target.value)}
                    data-focusable="true"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {ipLimpo !== '' && !ipValido && <em>Digite só os números com pontos, como aparece na TV (ex.: 192.168.0.26).</em>}
                  {ipValido && <em className="ok">Pronto: os comandos abaixo já usam {ipLimpo}.</em>}
                </label>
              )}
              {p.comandos && p.comandos.map((c) => <LinhaDeComando key={c.linha} comando={c} />)}
              {p.porque && <p className="guia-inst-porque"><b>Por quê:</b> {p.porque}</p>}
              {p.confere && <p className="guia-inst-confere"><b>Deu certo se:</b> {p.confere}</p>}
              {p.seDerErro && <p className="guia-inst-erro"><b>Se der erro:</b> {p.seDerErro}</p>}
            </div>
          </li>
        ))}
      </ol>

      {guia.problemas.length > 0 && (
        <div className="guia-inst-problemas">
          <strong>Problemas comuns depois de instalar</strong>
          <dl>
            {guia.problemas.map((p) => (
              <div key={p.sintoma}>
                <dt>{p.sintoma}</dt>
                <dd>{p.solucao}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}

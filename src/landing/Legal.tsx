import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PAGINAS_LEGAIS, SITE } from './config';
import { Cabecalho, Rodape } from './Moldura';
import './landing.css';
import './legal.css';

/* ───────────────────────────── moldura comum ───────────────────────────── */

interface SecaoDef { id: string; titulo: string; corpo: ReactNode }

function Contato() {
  return SITE.email
    ? <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
    : <>a página de <Link to="/suporte">Suporte</Link> (o contato oficial é publicado lá)</>;
}

function PaginaLegal({ titulo, resumo, secoes, destaque }: { titulo: string; resumo: string; secoes: SecaoDef[]; destaque?: ReactNode }) {
  useEffect(() => {
    document.title = `${titulo} — ${SITE.nomeCompleto}`;
    window.scrollTo(0, 0);
  }, [titulo]);
  return (
    <div className="legal">
      <Cabecalho />
      <main className="legal-miolo">
        <header className="legal-topo">
          <span className="eyebrow"><i /> {SITE.nomeCompleto}</span>
          <h1>{titulo}</h1>
          <p className="legal-resumo">{resumo}</p>
          <p className="legal-data">Última atualização: {SITE.atualizadoEm} · Versão {SITE.versaoDoTexto}</p>
        </header>
        {destaque}
        <div className="legal-corpo">
          <nav className="legal-indice" aria-label="Neste documento">
            <strong>Neste documento</strong>
            {secoes.map((s, i) => <a key={s.id} href={`#${s.id}`}>{i + 1}. {s.titulo}</a>)}
            <div className="legal-outros">
              <strong>Outras páginas</strong>
              {PAGINAS_LEGAIS.map((p) => <Link key={p.rota} to={p.rota}>{p.rotulo}</Link>)}
            </div>
          </nav>
          <article className="legal-texto">
            {secoes.map((s, i) => (
              <section key={s.id} id={s.id}>
                <h2><span>{i + 1}</span>{s.titulo}</h2>
                {s.corpo}
              </section>
            ))}
          </article>
        </div>
      </main>
      <Rodape />
    </div>
  );
}

function Destaque({ titulo, children }: { titulo: string; children: ReactNode }) {
  return <aside className="legal-destaque"><strong>{titulo}</strong>{children}</aside>;
}

/* ───────────────────────────── política de privacidade ───────────────────────────── */

export function Privacidade() {
  const secoes: SecaoDef[] = [
    {
      id: 'quem', titulo: 'Quem somos e a quem este texto se aplica',
      corpo: (
        <>
          <p>Esta Política de Privacidade explica quais dados o <strong>{SITE.nomeCompleto}</strong> (o “Ovion”, o “aplicativo” ou “nós”) trata quando você usa o site <strong>{SITE.endereco.replace('https://', '')}</strong>,
            o aplicativo instalado no celular, no computador ou na TV, e a <strong>Conta Ovion</strong>.</p>
          <p>O responsável pelo tratamento é <strong>{SITE.responsavel}</strong>. Para qualquer assunto sobre privacidade, fale conosco por <Contato />.</p>
          <p>O princípio é simples: guardamos só o necessário para a sua conta e a sua assinatura funcionarem, e o resto fica no seu aparelho.</p>
        </>
      ),
    },
    {
      id: 'conta', titulo: 'Dados da sua Conta Ovion',
      corpo: (
        <>
          <p>Ao criar a conta e usar o Ovion, guardamos no nosso servidor:</p>
          <ul>
            <li><strong>Cadastro</strong>: e-mail, nome e a senha, que é guardada apenas como um resumo criptográfico (hash) e nunca em texto. Usamos o e-mail para entrar, para enviar códigos de verificação e para avisos sobre a conta;</li>
            <li><strong>Assinatura</strong>: o plano (grátis ou pago), as datas de início e de vencimento, o valor combinado, as telas e os perfis extras;</li>
            <li><strong>Pagamentos</strong>: o plano escolhido, o valor, a data e a situação de cada Pix. Quando o Pix é processado pelo <strong>Mercado Pago</strong>, guardamos também o número da cobrança; no Pix conferido pela equipe, o comprovante que você enviar. Nós não recebemos dados de cartão nem a senha do seu banco;</li>
            <li><strong>Dados sincronizados</strong>: os perfis, os favoritos, o ponto em que você parou de assistir, as listas que você adicionou por link e os addons e serviços Debrid que você configurou (com as chaves de acesso que você informar), para que apareçam iguais em todos os seus aparelhos;</li>
            <li><strong>Aparelhos conectados</strong>: para cada sessão, o nome do aparelho, o endereço IP, o navegador ou sistema e quando ela foi usada pela última vez. É assim que o limite de telas do plano funciona e que acessos estranhos podem ser identificados;</li>
            <li><strong>O que está tocando agora</strong>: o título e o perfil de cada tela em reprodução, só enquanto ela está ativa, para respeitar o limite de telas simultâneas;</li>
            <li><strong>Uso diário</strong>: o total de tempo assistido e o volume de dados transmitido por dia, sem a lista do que foi assistido, para dimensionar o serviço e evitar abuso;</li>
            <li><strong>Tentativas de entrada</strong>: data, IP, aparelho e se a tentativa deu certo, para proteger a conta contra acessos indevidos;</li>
            <li><strong>Relatórios de erro</strong>: quando o aplicativo ou o player falha, o aparelho envia o tipo de erro, a mensagem técnica, a tela, a plataforma e a versão do aplicativo. Endereços de vídeo, links de lista e senhas são retirados antes do envio;</li>
            <li><strong>Contagem de anúncios</strong>: no plano grátis, somamos por dia quantos intervalos comerciais foram pedidos, exibidos, assistidos até o fim e clicados, sem ligar esses números a quem assistiu.</li>
          </ul>
        </>
      ),
    },
    {
      id: 'no-aparelho', titulo: 'O que fica só no seu aparelho',
      corpo: (
        <>
          <p>Algumas informações ficam <strong>apenas no armazenamento local do aparelho</strong> (no site, no armazenamento do navegador) e não são enviadas a nós:</p>
          <ul>
            <li>as buscas recentes e o histórico de rádios;</li>
            <li>as listas que você abrir a partir de um arquivo do aparelho;</li>
            <li>o código do controle parental;</li>
            <li>cópias temporárias (cache) de capas, catálogos e programação, para abrir mais rápido.</li>
          </ul>
          <p>Você pode apagar esses dados no próprio aplicativo, em <strong>Ajustes › Privacidade e dados</strong>, ou limpando os dados do aplicativo ou do site.</p>
        </>
      ),
    },
    {
      id: 'uso', titulo: 'Para que usamos os dados',
      corpo: (
        <>
          <ul>
            <li>manter a sua conta, a sua assinatura e os seus aparelhos conectados;</li>
            <li>sincronizar perfis, favoritos e progresso entre os aparelhos;</li>
            <li>aplicar os limites do plano (telas simultâneas e perfis);</li>
            <li>receber e confirmar os pagamentos;</li>
            <li>exibir os intervalos comerciais do plano grátis e saber quantos foram vistos;</li>
            <li>encontrar e corrigir erros a partir dos relatórios que os aparelhos enviam;</li>
            <li>proteger a conta e o serviço contra fraude, abuso e acessos indevidos;</li>
            <li>dar suporte quando você pede ajuda. Com o seu pedido, a equipe pode ver a sua conta para resolver o problema, e cada sessão aberta pelo suporte fica registrada.</li>
          </ul>
          <p>As bases legais (LGPD) são a execução do contrato (a sua assinatura), o legítimo interesse em manter o serviço seguro e o cumprimento de obrigações legais.</p>
        </>
      ),
    },
    {
      id: 'nao-fazemos', titulo: 'O que nós não fazemos',
      corpo: (
        <ul>
          <li>não exibimos anúncios nos planos pagos. No plano grátis, os anúncios vêm da rede descrita em “Serviços que participam do funcionamento”;</li>
          <li>não usamos ferramentas de análise (analytics) de terceiros;</li>
          <li>não vendemos, alugamos ou trocamos dados pessoais;</li>
          <li>não montamos um histórico do que você assiste no servidor: o histórico de “continuar assistindo” é seu e só existe para você retomar de onde parou;</li>
          <li>não pedimos acesso a localização, contatos, câmera, microfone ou fotos.</li>
        </ul>
      ),
    },
    {
      id: 'internet', titulo: 'Serviços que participam do funcionamento',
      corpo: (
        <>
          <p>Ao se conectar a qualquer servidor, o seu endereço IP e as informações técnicas normais de uma conexão ficam visíveis para esse servidor. O Ovion usa:</p>
          <ul>
            <li><strong>O nosso servidor</strong>, que guarda a Conta Ovion e repassa (proxy) parte dos vídeos e imagens. O repasse entrega o conteúdo e conta apenas o volume de dados do dia; ele não guarda o que você assistiu;</li>
            <li><strong>Cloudflare</strong>, que hospeda e protege o site;</li>
            <li><strong>The Movie Database (TMDB)</strong>, de onde vêm capas, sinopses, elenco e notas. Algumas imagens são carregadas direto de lá, e por isso esse serviço recebe o seu IP;</li>
            <li><strong>O serviço de e-mail</strong> que entrega os códigos de verificação e os avisos da conta;</li>
            <li><strong>Mercado Pago</strong>, quando o Pix é gerado por ele: recebe o valor, a identificação da cobrança e, do seu banco, os dados de quem pagou, conforme a política de privacidade do Mercado Pago;</li>
            <li><strong>A rede de anúncios</strong>, só no plano grátis e só quando há uma configurada: o aparelho pede o anúncio direto a ela, que recebe o seu IP e as informações do aparelho e do navegador e pode usar cookies próprios, conforme a política dela;</li>
            <li><strong>O servidor da lista ou do addon</strong>, quando você adiciona uma lista ou um addon próprio. Ele é escolhido por você e tem a sua própria política de privacidade;</li>
            <li><strong>O serviço que hospeda os arquivos de instalação</strong>, para avisar sobre versões novas nos aplicativos instalados fora das lojas.</li>
          </ul>
          <p>Alguns desses serviços operam fora do Brasil. Ao usá-los, o seu IP pode ser tratado em outros países, conforme as políticas deles.</p>
        </>
      ),
    },
    {
      id: 'connect', titulo: 'Ovion Connect (entre os seus aparelhos)',
      corpo: (
        <>
          <p>O Ovion Connect liga os seus aparelhos <strong>dentro da mesma rede local (Wi-Fi)</strong>: o celular vira controle remoto da TV e digita por você. A comunicação acontece direto entre os aparelhos, sem passar pela internet.</p>
          <p>Por isso o aplicativo pode pedir permissão de “rede local” para encontrar os seus outros aparelhos. Use-o apenas em redes em que você confia.</p>
        </>
      ),
    },
    {
      id: 'cookies', titulo: 'Armazenamento do site e cookies',
      corpo: (
        <p>O site usa o armazenamento local do navegador (localStorage, IndexedDB e cache) para manter você conectado, lembrar as suas preferências e abrir mais rápido. <strong>O Ovion não usa cookies de rastreamento nem de publicidade.</strong> No plano grátis, a rede de anúncios pode gravar os cookies dela no navegador.</p>
      ),
    },
    {
      id: 'retencao', titulo: 'Por quanto tempo guardamos',
      corpo: (
        <ul>
          <li><strong>Conta, assinatura e dados sincronizados</strong>: enquanto a conta existir. Ao apagar a conta, eles são excluídos;</li>
          <li><strong>Sessões</strong>: até você sair, encerrar a sessão ou ela vencer por falta de uso;</li>
          <li><strong>O que está tocando agora</strong>: só enquanto a reprodução está ativa;</li>
          <li><strong>Pagamentos e comprovantes</strong>: enquanto a conta existir;</li>
          <li><strong>Tentativas de entrada</strong>: pelo tempo necessário à segurança da conta. Depois que a conta é apagada, os registros deixam de ser ligados a ela;</li>
          <li><strong>Relatórios de erro</strong>: 30 dias;</li>
          <li><strong>Códigos de verificação e de pareamento da TV</strong>: expiram em minutos.</li>
        </ul>
      ),
    },
    {
      id: 'seguranca', titulo: 'Segurança',
      corpo: (
        <>
          <p>As conexões usam HTTPS, as senhas são guardadas só como hash e cada aparelho recebe a sua própria sessão. Trocar a senha em <strong>Ajustes › Conta Ovion</strong> tira todos os outros aparelhos da conta. O painel da equipe fica em um endereço separado e exige verificação em duas etapas.</p>
          <p>Recomendamos usar uma senha só sua, não compartilhar a conta e sair dela nos aparelhos que você não usa mais. Nenhum sistema é 100% seguro, mas trabalhamos para proteger os seus dados.</p>
        </>
      ),
    },
    {
      id: 'criancas', titulo: 'Crianças e controle parental',
      corpo: (
        <p>A Conta Ovion deve ser criada por um adulto. Perfis infantis podem ser criados dentro da conta, e o <strong>controle parental</strong> protege seções restritas com um código que só você define, guardado no aparelho.</p>
      ),
    },
    {
      id: 'direitos', titulo: 'Seus direitos (LGPD)',
      corpo: (
        <>
          <p>De acordo com a Lei Geral de Proteção de Dados (Lei 13.709/2018), você pode pedir: confirmação do tratamento; acesso; correção; anonimização, bloqueio ou eliminação; portabilidade; informação sobre compartilhamento; e revogação de consentimento.</p>
          <p>Boa parte disso você faz sozinho no aplicativo: em <strong>Ajustes › Conta Ovion</strong> você vê os dados da conta e troca a senha; em <strong>Ajustes › Privacidade e dados</strong> você apaga o que está no aparelho ou a conta inteira. Para o restante, escreva para <Contato />.</p>
          <p>Você também pode registrar reclamações na Autoridade Nacional de Proteção de Dados (ANPD).</p>
        </>
      ),
    },
    {
      id: 'lojas', titulo: 'Resumo para as lojas de aplicativos',
      corpo: (
        <>
          <table className="legal-tabela">
            <thead><tr><th>Item</th><th>Declaração</th></tr></thead>
            <tbody>
              <tr><td>Dados coletados</td><td>E-mail, nome, dados da assinatura e dos pagamentos, identificadores de sessão (IP e aparelho), relatórios de erro, e o que é sincronizado: perfis, favoritos, progresso, listas e addons.</td></tr>
              <tr><td>Finalidade</td><td>Funcionamento do aplicativo, gerenciamento da conta, pagamentos, correção de erros, segurança e, no plano grátis, publicidade.</td></tr>
              <tr><td>Rastreamento (tracking)</td><td>Nenhum pelo Ovion. No plano grátis, a rede de anúncios pode usar identificadores próprios.</td></tr>
              <tr><td>Venda de dados</td><td>Nenhuma.</td></tr>
              <tr><td>Criptografia em trânsito</td><td>Sim, HTTPS.</td></tr>
              <tr><td>Exclusão de dados</td><td>No aplicativo, em Ajustes › Privacidade e dados › Apagar a conta. Veja Exclusão de dados.</td></tr>
            </tbody>
          </table>
          <h3>Permissões usadas</h3>
          <ul>
            <li><strong>Internet e estado da rede</strong>: reproduzir vídeo e carregar o catálogo;</li>
            <li><strong>Rede local</strong>: Ovion Connect;</li>
            <li><strong>Notificações e serviço em primeiro plano</strong> (Android): controles de rádio e vídeo em segundo plano;</li>
            <li><strong>Impedir que a tela apague</strong>: manter a tela ligada durante a reprodução.</li>
          </ul>
        </>
      ),
    },
    {
      id: 'mudancas', titulo: 'Mudanças nesta política e contato',
      corpo: (
        <>
          <p>Podemos atualizar esta política para refletir mudanças no aplicativo ou na lei. A data no topo mostra a última revisão, e mudanças relevantes serão avisadas no aplicativo.</p>
          <p>Dúvidas ou pedidos: <Contato />.</p>
        </>
      ),
    },
  ];
  return (
    <PaginaLegal
      titulo="Política de Privacidade"
      resumo="Guardamos só o que a sua conta precisa para funcionar. Anúncios só no plano grátis, e nenhuma venda de dados."
      secoes={secoes}
      destaque={
        <Destaque titulo="Resumo rápido">
          <ul>
            <li>A <b>Conta Ovion</b> guarda e-mail, nome, assinatura, aparelhos conectados e o que você sincroniza.</li>
            <li>Buscas recentes, código parental e cache ficam <b>só no seu aparelho</b>.</li>
            <li><b>Sem anúncios</b> nos planos pagos. No plano grátis, a rede de anúncios recebe o IP do aparelho.</li>
            <li>Sem analytics de terceiros e <b>sem venda de dados</b>.</li>
            <li>Você apaga tudo, inclusive a conta, em <b>Ajustes › Privacidade e dados</b>.</li>
          </ul>
        </Destaque>
      }
    />
  );
}

/* ───────────────────────────── termos de uso ───────────────────────────── */

export function Termos() {
  const secoes: SecaoDef[] = [
    { id: 'aceite', titulo: 'Aceitação',
      corpo: <p>Ao instalar ou usar o {SITE.nomeCompleto}, você concorda com estes Termos de Uso e com a <Link to="/privacidade">Política de Privacidade</Link>. Se não concordar, não use o aplicativo.</p> },
    { id: 'o-que-e', titulo: 'O que é o Ovion',
      corpo: (
        <>
          <p>O Ovion é um <strong>aplicativo reprodutor de mídia</strong> e um ecossistema de ferramentas (aplicativos, site e Ovion Connect) que organiza e reproduz conteúdo a partir de fontes que <strong>o próprio usuário informa</strong>, como listas M3U e contas com servidor, usuário e senha fornecidas por terceiros.</p>
          <p><strong>O Ovion não fornece, não hospeda, não vende, não distribui e não é afiliado a nenhum canal, filme, série, rádio ou provedor de conteúdo.</strong> O aplicativo é instalado sem conteúdo.</p>
        </>
      ) },
    { id: 'licenca', titulo: 'Licença de uso',
      corpo: <p>Concedemos a você uma licença pessoal, não exclusiva, intransferível e revogável para instalar e usar o Ovion nos seus aparelhos, para uso pessoal e não comercial. Você não pode copiar, modificar, descompilar (exceto quando a lei permitir), revender ou redistribuir o aplicativo, nem remover avisos de propriedade.</p> },
    { id: 'planos', titulo: 'Plano grátis, planos pagos e pagamento',
      corpo: (
        <>
          <p>Quando estiver disponível, o <strong>plano grátis</strong> permite usar o Ovion com <strong>intervalos comerciais</strong> durante a reprodução e com menos telas e perfis. Os <strong>planos pagos</strong> não têm anúncios e liberam mais telas e perfis.</p>
          <p>O valor dos planos pagos remunera o <strong>aplicativo, o servidor da Conta Ovion e o suporte</strong>. Ele não inclui nenhum canal, filme, série, lista ou assinatura de terceiros.</p>
          <p>O pagamento é feito por Pix. Quando o Pix é gerado pelo Mercado Pago, a confirmação é automática; nos demais casos, a equipe confere o comprovante enviado. O plano vale pelo período contratado e não renova sozinho. Podemos mudar valores e condições, e a mudança vale para as contratações seguintes.</p>
          <p>Você pode desistir da contratação em até 7 dias, como prevê o Código de Defesa do Consumidor, pedindo o reembolso por <Contato />.</p>
        </>
      ) },
    { id: 'anuncios', titulo: 'Anúncios no plano grátis',
      corpo: <p>No plano grátis, o vídeo pausa em alguns momentos para um intervalo comercial e volta de onde parou quando ele termina. Os anúncios são de anunciantes ou de redes de anúncios terceiras, que respondem pelo que anunciam. Não é permitido burlar os intervalos de forma diferente da que o próprio player oferece. Quem não quer anúncios pode assinar um plano pago.</p> },
    { id: 'conteudo-do-usuario', titulo: 'O conteúdo é de responsabilidade do usuário',
      corpo: (
        <>
          <p>Você é <strong>integralmente responsável</strong> pelas listas, servidores, credenciais e conteúdos que adiciona e reproduz, e por ter o direito de acessá-los. Ao usar o Ovion, você declara que:</p>
          <ul>
            <li>só adiciona fontes às quais tem direito de acesso (por exemplo, assinaturas suas, conteúdo próprio, conteúdo de domínio público, licenciado ou liberado pelo titular dos direitos);</li>
            <li>não usará o Ovion para acessar, reproduzir ou distribuir conteúdo obtido de forma ilegal ou em violação de direitos autorais ou de termos de serviço de terceiros;</li>
            <li>respeitará as leis do seu país e os direitos de terceiros.</li>
          </ul>
        </>
      ) },
    { id: 'proibicoes', titulo: 'Usos proibidos',
      corpo: (
        <>
          <p>É proibido usar o Ovion para: violar direitos autorais ou de propriedade intelectual; distribuir, revender ou compartilhar listas ou acessos de forma ilícita; contornar proteções técnicas ou restrições de acesso de forma ilegal; praticar fraude, assédio ou qualquer atividade ilegal; prejudicar a segurança ou o funcionamento do aplicativo ou de redes de terceiros; ou expor crianças a conteúdo inadequado.</p>
          <p>Podemos limitar ou encerrar o suporte a quem violar estes Termos.</p>
        </>
      ) },
    { id: 'terceiros', titulo: 'Serviços e conteúdos de terceiros',
      corpo: <p>O Ovion pode exibir informações de serviços de terceiros (como capas e sinopses do TMDB e placares esportivos), que pertencem aos seus donos e seguem os termos deles. Nomes de marcas e logotipos citados pertencem aos seus respectivos proprietários e são usados apenas para identificação. O Ovion não tem relação com eles. O Ovion usa o TMDB, mas não é endossado nem certificado por ele.</p> },
    { id: 'disponibilidade', titulo: 'Disponibilidade, atualizações e garantias',
      corpo: (
        <>
          <p>O aplicativo é fornecido <strong>“como está”</strong>. Não garantimos que ele funcionará sem interrupções ou erros, nem que a sua lista ou o seu provedor estarão disponíveis. A qualidade, a disponibilidade e a legalidade do conteúdo dependem exclusivamente da fonte que você adicionou.</p>
          <p>Podemos lançar atualizações, mudar ou descontinuar recursos, a qualquer momento.</p>
        </>
      ) },
    { id: 'limitacao', titulo: 'Limitação de responsabilidade',
      corpo: <p>Na máxima extensão permitida pela lei, o Ovion e o seu responsável não respondem por danos indiretos, perda de dados, interrupções, ou por qualquer consequência do conteúdo que você acessa por meio de fontes de terceiros. Nada nestes Termos limita direitos que a lei do consumidor garante e que não podem ser afastados.</p> },
    { id: 'propriedade', titulo: 'Propriedade intelectual',
      corpo: <p>O nome “Ovion”, o logotipo, o design e o código do aplicativo pertencem ao seu responsável e são protegidos por lei. Estes Termos não transferem nenhum desses direitos a você, além da licença de uso acima.</p> },
    { id: 'violacao', titulo: 'Denúncia de violação de direitos autorais',
      corpo: (
        <>
          <p>Respeitamos a propriedade intelectual. Se você é titular de direitos e acredita que o Ovion está sendo usado para violar os seus direitos, envie um aviso por <Contato /> com: (i) a sua identificação e contato; (ii) a descrição da obra protegida; (iii) onde a suposta violação aparece; e (iv) uma declaração de boa-fé de que o uso não é autorizado.</p>
          <p>Importante: o Ovion não hospeda conteúdo, então não temos como remover um conteúdo de um servidor de terceiros, mas analisaremos cada pedido legítimo e tomaremos as medidas que estiverem ao nosso alcance. Veja também <Link to="/conteudo">Conteúdo e Direitos Autorais</Link>.</p>
        </>
      ) },
    { id: 'lei', titulo: 'Lei aplicável e foro',
      corpo: <p>Estes Termos são regidos pelas leis do Brasil. Para consumidores, fica eleito o foro do domicílio do usuário. Para os demais casos, o foro da comarca do responsável pelo aplicativo, salvo disposição legal em contrário.</p> },
    { id: 'mudancas', titulo: 'Mudanças e contato',
      corpo: <p>Podemos atualizar estes Termos. A data no topo indica a última revisão, e o uso continuado após a mudança indica concordância. Dúvidas: <Contato />.</p> },
  ];
  return (
    <PaginaLegal
      titulo="Termos de Uso"
      resumo="As regras para usar o Ovion: um reprodutor de mídia onde você coloca a sua própria lista e responde pelo que assiste."
      secoes={secoes}
      destaque={<Destaque titulo="Em resumo"><ul>
        <li>O Ovion é um <b>player</b>. Ele <b>não traz conteúdo</b>, e você usa a <b>sua</b> lista.</li>
        <li>Use só conteúdo que você tem <b>direito de assistir</b>.</li>
        <li>É proibido usar o Ovion para pirataria.</li>
        <li>Grátis com anúncios ou pago sem anúncios. Você paga pelo <b>aplicativo e pelo servidor</b>, nunca por conteúdo.</li>
      </ul></Destaque>}
    />
  );
}

/* ───────────────────────────── conteúdo e direitos autorais ───────────────────────────── */

export function Conteudo() {
  const secoes: SecaoDef[] = [
    { id: 'posicao', titulo: 'Nossa posição',
      corpo: (
        <>
          <p>O Ovion é um <strong>reprodutor</strong>, comparável a um reprodutor de mídia ou a um navegador: ele abre o que o usuário aponta. <strong>O Ovion não contém, não hospeda, não indexa, não vende e não distribui canais, filmes, séries, músicas ou qualquer conteúdo protegido.</strong></p>
          <p>Nenhuma lista de canais ou de títulos vem com o aplicativo. A tela inicial é vazia até que o usuário adicione, por conta própria, uma fonte que tem direito de usar.</p>
        </>
      ) },
    { id: 'fontes', titulo: 'De onde vem o conteúdo',
      corpo: (
        <>
          <p>O que aparece no Ovion vem de fontes que o usuário informa, por exemplo:</p>
          <ul>
            <li>uma assinatura de IPTV ou de TV por internet que o usuário contratou legalmente;</li>
            <li>listas de canais abertos e gratuitos, e de conteúdo licenciado ou de domínio público;</li>
            <li>arquivos e servidores do próprio usuário (a sua videoteca, por exemplo);</li>
            <li>rádios e transmissões públicas.</li>
          </ul>
          <p>A forma de usar, e a legalidade do que se acessa, é responsabilidade de quem usa. O Ovion não verifica, valida nem endossa as fontes.</p>
        </>
      ) },
    { id: 'direitos', titulo: 'Respeito aos direitos autorais',
      corpo: <p>Acreditamos que criadores e emissoras devem ser remunerados pelo seu trabalho. Pedimos que você use o Ovion apenas com conteúdo que tem direito de assistir, e os nossos <Link to="/termos">Termos de Uso</Link> proíbem o uso para violar direitos autorais.</p> },
    { id: 'marcas', titulo: 'Marcas e imagens de terceiros',
      corpo: <p>Capas, sinopses e imagens exibidas dentro do aplicativo são obtidas de serviços de terceiros (como o TMDB) ou da própria fonte do usuário e pertencem aos seus respectivos titulares. As demonstrações neste site usam apenas formas e cores genéricas, sem marcas ou obras de terceiros.</p> },
    { id: 'titulares', titulo: 'Você é titular de direitos?',
      corpo: <p>Se acredita que o Ovion está sendo usado de forma que viole os seus direitos, siga o procedimento da seção “Denúncia de violação” dos <Link to="/termos">Termos de Uso</Link> e fale conosco por <Contato />. Leremos cada pedido com atenção.</p> },
  ];
  return (
    <PaginaLegal
      titulo="Conteúdo e Direitos Autorais"
      resumo="O Ovion é um reprodutor: não fornece conteúdo. Aqui explicamos de onde vem o que você assiste e como lidamos com direitos autorais."
      secoes={secoes}
      destaque={<Destaque titulo="O ponto principal"><p>O aplicativo vem <b>vazio</b>. Você adiciona a <b>sua</b> lista e responde por ela. Nós não hospedamos nada.</p></Destaque>}
    />
  );
}

/* ───────────────────────────── exclusão de dados ───────────────────────────── */

export function Exclusao() {
  const secoes: SecaoDef[] = [
    { id: 'resumo', titulo: 'Onde estão os seus dados',
      corpo: <p>Os dados do Ovion ficam em dois lugares: na <strong>Conta Ovion</strong> (cadastro, assinatura, aparelhos conectados e o que é sincronizado) e <strong>no seu aparelho</strong> (buscas recentes, listas abertas de arquivo, código parental e cache). Você pode apagar os dois.</p> },
    { id: 'conta', titulo: 'Apagar a Conta Ovion',
      corpo: (
        <>
          <p>No aplicativo ou no site, abra <strong>Ajustes › Privacidade e dados › Apagar a conta</strong> (ou o mesmo botão em Ajustes › Conta Ovion) e confirme. Isso apaga, de forma definitiva:</p>
          <ul>
            <li>o cadastro (e-mail, nome e senha);</li>
            <li>a assinatura e o histórico dela;</li>
            <li>os perfis, favoritos, progresso, listas e addons sincronizados;</li>
            <li>todas as sessões, e com isso todos os aparelhos saem da conta;</li>
            <li>o uso diário e a reprodução em andamento.</li>
          </ul>
          <p>Os registros de tentativas de entrada deixam de ser ligados à conta. Uma assinatura paga e ainda vigente não é reembolsada pela exclusão; se for o caso, fale com o suporte antes.</p>
          <p>Se não conseguir entrar na conta, peça a exclusão por <Contato />, usando o e-mail cadastrado.</p>
        </>
      ) },
    { id: 'no-app', titulo: 'Apagar só os dados de um perfil ou do aparelho',
      corpo: (
        <ul>
          <li>Em <strong>Ajustes › Privacidade e dados</strong> você apaga, do perfil em uso, o “Continuar assistindo”, as buscas recentes, as rádios recentes, os favoritos e as cópias temporárias;</li>
          <li>Sair da conta, em <strong>Ajustes › Conta Ovion</strong>, encerra a sessão daquele aparelho;</li>
          <li>Trocar a senha tira todos os outros aparelhos da conta.</li>
        </ul>
      ) },
    { id: 'tudo', titulo: 'Apagar tudo do aparelho',
      corpo: (
        <table className="legal-tabela">
          <thead><tr><th>Onde</th><th>Como</th></tr></thead>
          <tbody>
            <tr><td>Android e Android TV</td><td>Configurações › Apps › Ovion › Armazenamento › Limpar dados (ou desinstalar).</td></tr>
            <tr><td>Samsung e LG</td><td>Remova o aplicativo da TV.</td></tr>
            <tr><td>Mac e Windows</td><td>Desinstale o aplicativo.</td></tr>
            <tr><td>Site</td><td>Configurações do navegador › Privacidade › Limpar dados do site.</td></tr>
          </tbody>
        </table>
      ) },
    { id: 'terceiros', titulo: 'Dados em serviços de terceiros',
      corpo: <p>Se você usa uma lista ou um addon próprio, os dados da sua conta nesse provedor ficam com ele. Para apagá-los, fale diretamente com o provedor.</p> },
    { id: 'pedido', titulo: 'Pedidos e dúvidas',
      corpo: <p>Para qualquer pedido relacionado à LGPD, escreva para <Contato />.</p> },
  ];
  return (
    <PaginaLegal
      titulo="Exclusão de dados"
      resumo="Como apagar a sua Conta Ovion e os dados guardados no aparelho."
      secoes={secoes}
    />
  );
}

/* ───────────────────────────── suporte ───────────────────────────── */

const FAQ_SUPORTE: [string, ReactNode][] = [
  ['O app abriu vazio. O que eu faço?', <>É assim mesmo: o Ovion não traz conteúdo. Toque em “Adicionar lista” e cole o link da sua lista M3U (só isso já basta). Se o seu provedor entregou servidor, usuário e senha, preencha também.</>],
  ['Qual a diferença entre M3U e “usuário e senha”?', <>M3U é um link (ou arquivo) com a relação dos canais. Alguns provedores entregam, em vez disso, servidor + usuário + senha (formato Xtream). O Ovion aceita os dois. Usuário e senha são opcionais: use só se a sua lista pedir.</>],
  ['Digitar o link na TV é difícil. Tem jeito mais fácil?', <>Tem: o <b>Ovion Connect</b>. Abra o Ovion no celular, na mesma rede Wi-Fi da TV, e use o celular para digitar o link, que aparece na TV.</>],
  ['Um canal não abre ou fica travando.', <>Confira se a sua lista e o seu provedor estão funcionando. O Ovion troca para a fonte reserva do canal sozinho quando a lista traz mais de uma. Se o problema for só num canal, ele provavelmente está fora do ar no provedor.</>],
  ['“Usuário ou senha incorretos”.', <>Confira o servidor, o usuário e a senha exatamente como o provedor enviou (letras maiúsculas e minúsculas importam). Se a conta venceu, o Ovion avisa “Essa conta venceu”.</>],
  ['Onde ficam os meus dados?', <>A conta, os favoritos, o progresso, as listas e os addons ficam na sua Conta Ovion; buscas recentes e cache ficam só no aparelho. Veja a <Link to="/privacidade">Política de Privacidade</Link>.</>],
  ['Como atualizo o aplicativo?', <>O Ovion avisa quando há versão nova. Nos aparelhos instalados fora das lojas, o aviso leva ao download; nas lojas, a atualização vem pela própria loja.</>],
  ['O Ovion vende ou dá acesso a canais?', <>Não. O Ovion é só o reprodutor. Veja <Link to="/conteudo">Conteúdo e Direitos Autorais</Link>.</>],
  ['Tem app para iPhone?', <>Está a caminho da App Store. Enquanto isso, abra o site no Safari e toque em Compartilhar › Adicionar à Tela de Início.</>],
];

export function Suporte() {
  const secoes: SecaoDef[] = [
    { id: 'contato', titulo: 'Fale com a gente',
      corpo: (
        <>
          <p>{SITE.email
            ? <>Escreva para <a href={`mailto:${SITE.email}`}>{SITE.email}</a>. Informe o aparelho (TV, celular, computador), a versão do Ovion e, se puder, o que aconteceu. <strong>Não envie senhas nem o link da sua lista.</strong></>
            : <>O canal oficial de contato será publicado aqui. Enquanto isso, use as respostas abaixo, que resolvem a maior parte dos casos. <strong>Nunca compartilhe senhas nem o link da sua lista com ninguém.</strong></>}
          </p>
        </>
      ) },
    { id: 'faq', titulo: 'Perguntas frequentes',
      corpo: (
        <div className="legal-faq">
          {FAQ_SUPORTE.map(([p, r]) => (
            <details key={p}>
              <summary>{p}</summary>
              <p>{r}</p>
            </details>
          ))}
        </div>
      ) },
    { id: 'requisitos', titulo: 'Requisitos',
      corpo: (
        <ul>
          <li><strong>Android / TV Box</strong>: TV Box e Android TV com Android 5.0 ou mais novo (celular: Android 7.0 ou mais novo; torrent sem Debrid a partir do Android 7);</li>
          <li><strong>Samsung</strong>: TVs Tizen de 2019 em diante; <strong>LG</strong>: TVs webOS de 2020 em diante;</li>
          <li><strong>Mac</strong>: macOS 15 ou mais novo, com chip Apple; <strong>Windows</strong>: 10 ou 11, 64 bits; <strong>Linux</strong>: distribuição de 2022 para cá (x86_64 ou ARM);</li>
          <li><strong>iPhone e iPad</strong>: em breve.</li>
        </ul>
      ) },
    { id: 'legal', titulo: 'Documentos',
      corpo: <ul>{PAGINAS_LEGAIS.filter((p) => p.rota !== '/suporte').map((p) => <li key={p.rota}><Link to={p.rota}>{p.rotulo}</Link></li>)}</ul> },
  ];
  return (
    <PaginaLegal
      titulo="Suporte e perguntas frequentes"
      resumo="Respostas rápidas para as dúvidas mais comuns e como falar com a gente."
      secoes={secoes}
    />
  );
}

/**
 * Portão do app: sem sessão mostra a tela de entrada; com sessão confere no
 * servidor se a assinatura está ativa. Admins passam sempre. As páginas
 * institucionais (apresentação, termos, privacidade...) não passam por aqui.
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import {
  cadastrar, definirSenha, entrarComSenha, ErroConta, EVENTO_CONTA_MUDOU, infoDoServidor, minhaConta, pedirCodigo,
  type ContaOvion, type InfoDoServidor,
} from '../conta/conta';
import { useConta } from '../conta/ContaOvion';
import { sairOuVoltar } from './entrarComo';
import { ehTv } from '../plataforma/tv';
import { PorQr } from '../conta/EntrarComQr';
import { MarcaOvion } from './Logo';
import { IconeMaterial, type NomeIcone } from '../components/IconeMaterial';
import { PagarComPix } from './PagarComPix';
import { EscolherPlano } from './EscolherPlano';
import { usePlanosPagos } from './planosPagos';
import { abrirChat } from '../chat/estado';
import { buildQrSvg } from '../utils/qrCode';
import { useAlturaDoTeclado, useCelular } from '../plataforma/teclado';
import { createPortal } from 'react-dom';
import './ovion.css';
import { EsqueletoTela } from '../components/Esqueleto';

const CACHE = 'ovion-liberado-v1';
/** Sem conexão com o servidor, quem já estava liberado continua por até 3 dias. */
const TOLERANCIA_OFFLINE = 3 * 86_400_000;

function lerCache(email: string | null): ContaOvion | null {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE) || 'null');
    if (v && v.conta?.email === email && Date.now() - v.em < TOLERANCIA_OFFLINE) return v.conta;
  } catch { /* sem cache */ }
  return null;
}

function gravarCache(conta: ContaOvion | null): void {
  try {
    if (conta?.liberado) localStorage.setItem(CACHE, JSON.stringify({ conta, em: Date.now() }));
    else localStorage.removeItem(CACHE);
  } catch { /* armazenamento bloqueado */ }
}

function dataBr(ms: number | null | undefined): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function Portao({ children }: { children: ReactNode }) {
  const sessao = useConta();
  const [conta, setConta] = useState<ContaOvion | null>(() => lerCache(sessao.email));
  // Para qual token a última conferência terminou: diferente do atual = ainda carregando.
  const [conferidoPara, setConferidoPara] = useState<string | null | undefined>(undefined);
  const [tentativa, setTentativa] = useState(0);
  const carregando = conferidoPara !== sessao.token;
  const [erro, setErro] = useState('');
  // Trocou de conta (saiu e entrou com outra): não reaproveita a conta anterior.
  const [tokenDaConta, setTokenDaConta] = useState(sessao.token);
  if (tokenDaConta !== sessao.token) {
    setTokenDaConta(sessao.token);
    setConta(sessao.token ? lerCache(sessao.email) : null);
  }
  const liberado = !!conta?.liberado && !!sessao.token;
  // Ao liberar, o app abre do topo (a tela de entrada podia ter ficado rolada).
  useEffect(() => { if (liberado) window.scrollTo(0, 0); }, [liberado]);

  const conferir = useCallback(async () => {
    if (!sessao.token) return;
    const token = sessao.token;
    try {
      const c = await minhaConta();
      setConta(c);
      gravarCache(c);
      setErro('');
    } catch (e) {
      // 401 já tirou o token (useConta muda e cai na entrada). Rede fora: mantém o cache.
      if (!lerCache(sessao.email)) setErro(e instanceof Error ? e.message : 'Sem conexão com o servidor');
    } finally {
      setConferidoPara(token);
    }
  }, [sessao.token, sessao.email]);

  const deNovo = () => { setConferidoPara(undefined); setTentativa((n) => n + 1); };

  useEffect(() => {
    const t0 = setTimeout(() => void conferir(), 0);
    // Bloqueado, confere a cada 30 s: o cliente paga e anexa pelo celular e a TV
    // (ou qualquer outra tela aberta) libera sozinha quando o admin aprovar.
    const t = setInterval(() => void conferir(), liberado ? 5 * 60_000 : 30_000);
    const aoVoltar = () => { if (document.visibilityState === 'visible') void conferir(); };
    document.addEventListener('visibilitychange', aoVoltar);
    // Aviso ao vivo do servidor (pagamento aprovado, assinatura mudou): confere na hora.
    const aoMudarNoServidor = () => void conferir();
    window.addEventListener(EVENTO_CONTA_MUDOU, aoMudarNoServidor);
    return () => {
      clearTimeout(t0); clearInterval(t);
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener(EVENTO_CONTA_MUDOU, aoMudarNoServidor);
    };
  }, [conferir, tentativa, liberado]);

  if (!sessao.token) return <TelaEntrada />;
  if (liberado) return <>{children}</>;
  if (carregando) return <EsqueletoTela rotulo="Conferindo a sua conta" />;
  if (!conta) {
    return (
      <div className="ovion-tela">
        <div className="ovion-cartao">
          <MarcaOvion tamanho={56} />
          <h1>Sem conexão</h1>
          <p className="ovion-sub">{erro || 'Não consegui falar com o servidor do Ovion.'}</p>
          <button className="ovion-botao" onClick={deNovo}>Tentar de novo</button>
          <button className="ovion-link" onClick={() => void sairOuVoltar()}>Sair da conta</button>
        </div>
      </div>
    );
  }
  return <TelaAssinatura conta={conta} aoConferir={deNovo} />;
}

function TelaAssinatura({ conta, aoConferir }: { conta: ContaOvion; aoConferir: () => void }) {
  const a = conta.assinatura;
  const [info, setInfo] = useState<InfoDoServidor | null>(null);
  useEffect(() => { void infoDoServidor().then(setInfo); }, []);
  const { planos } = usePlanosPagos();
  // Primeiro os planos do painel em cartões; escolhido um, o Pix desse plano.
  const [escolhido, setEscolhido] = useState<number | null>(null);
  // Só o Pix do Mercado Pago (confirma sozinho): o Pix manual com comprovante foi desligado.
  const auto = true;
  const como = auto
    ? 'Escolha um plano e pague com Pix: o acesso libera sozinho assim que o banco confirmar.'
    : 'Escolha um plano, pague com Pix e anexe o comprovante para liberar.';
  let titulo = 'Seu acesso está bloqueado';
  let texto = `${como} Dúvidas? Fale com o suporte pelo chat.`;
  let podePagar = conta.ativo;
  if (!conta.ativo) { titulo = 'Conta suspensa'; texto = 'Esta conta foi suspensa pelo administrador. Fale com o suporte pelo chat para reativar.'; }
  else if (a?.teste && a.situacao === 'vencida') { titulo = 'Seu dia grátis acabou'; texto = `O teste terminou em ${dataBr(a.expiraEm)}. ${como}`; }
  else if (a?.situacao === 'vencida') { titulo = 'Sua assinatura venceu'; texto = `Venceu em ${dataBr(a.expiraEm)}. ${como}`; }
  else if (a?.situacao === 'suspensa') { titulo = 'Assinatura suspensa'; texto = 'Fale com o suporte pelo chat para reativar.'; podePagar = false; }
  else if (a?.situacao === 'cancelada') { titulo = 'Assinatura cancelada'; texto = `Para assinar de novo: ${como.charAt(0).toLowerCase()}${como.slice(1)}`; }
  else if (a?.situacao === 'agendada') { titulo = 'Assinatura agendada'; texto = `Seu acesso começa em ${dataBr(a.inicioEm)}.`; podePagar = false; }
  const comPix = podePagar && !!info?.pix && !conta.peloAdmin;
  // O admin vendo como o cliente vê os mesmos cartões, sem gerar cobrança.
  const previa = podePagar && !!info?.pix && !!conta.peloAdmin;
  const comPlanos = planos.length > 1;
  const suporte = info && (ehTv() ? (
    // Na TV não tem chat: o QR abre a conversa no celular (mesma conta).
    <ChatPeloCelular />
  ) : (
    <button type="button" className="ovion-botao ovion-botao-link" onClick={abrirChat}>
      Falar com o suporte
    </button>
  ));
  return (
    <div className="ovion-tela">
      <div className={`ovion-cartao ovion-cartao-assinatura${((comPix && escolhido === null) || previa) && comPlanos ? ' com-planos' : ''}`}>
        <div className="ovion-assin-info">
          <MarcaOvion tamanho={56} />
          <h1>{titulo}</h1>
          <p className="ovion-sub">{texto}</p>
        </div>
        {comPix ? (
          comPlanos && escolhido === null ? (
            <div className="px">
              <EscolherPlano planos={planos} atualId={a && !a.teste ? a.plano?.id : null} aoEscolher={(p) => setEscolhido(p.id)} />
              {!ehTv() && <button type="button" className="px-zap" onClick={abrirChat}>Falar com o suporte</button>}
            </div>
          ) : (
            <PagarComPix key={escolhido ?? 0} planoFixo={escolhido ?? undefined}
              aoTrocarPlano={comPlanos ? () => setEscolhido(null) : undefined} />
          )
        ) : previa && comPlanos ? (
          <div className="px">
            <EscolherPlano planos={planos} previa />
            <p className="pl-previa">Prévia: é isto que o cliente vê. Ao escolher, ele recebe o QR do Pix desse plano.</p>
          </div>
        ) : suporte}
        <div className="ovion-assin-rodape">
          <p className="ovion-quem">Conectado como <strong>{conta.email}</strong></p>
          <button className="ovion-link" onClick={aoConferir}>Já fui liberado? Conferir de novo</button>
          <button className="ovion-link" onClick={() => void sairOuVoltar()}>Sair e entrar com outra conta</button>
        </div>
      </div>
    </div>
  );
}

function ChatPeloCelular() {
  const qr = useMemo(() => buildQrSvg(`${location.origin}/mensagens`, 200), []);
  return (
    <div className="ovion-chat-tv">
      <div className="ovion-chat-tv-qr" aria-label="QR Code para falar com o suporte no celular" dangerouslySetInnerHTML={{ __html: qr }} />
      <p>Fale com o suporte pelo celular: leia o QR com a câmera e entre com esta mesma conta.</p>
    </div>
  );
}

const RECURSOS: { icone: NomeIcone; titulo: string }[] = [
  { icone: 'filme', titulo: 'Filmes e séries' },
  { icone: 'tv', titulo: 'Canais ao vivo' },
  { icone: 'telas', titulo: 'Em qualquer tela' },
  { icone: 'grupo', titulo: 'Perfis da família' },
];

/** Cadastro em 4 passos: nome completo, e-mail, senha (com confirmação) e a apresentação do app. */
function CadastroEmPassos({ info, aoVoltarParaEntrar }: { info: InfoDoServidor; aoVoltarParaEntrar: () => void }) {
  const [passo, setPasso] = useState(1);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const dias = info.diasDeTeste > 0 ? info.diasDeTeste : 1;
  useAlturaDoTeclado();
  const celular = useCelular('(max-width: 600px)');

  const ir = (p: number) => { setAviso(''); setPasso(p); };

  const avancar = async (e: FormEvent) => {
    e.preventDefault();
    setAviso('');
    if (passo === 1) {
      const partes = nome.trim().split(/\s+/).filter(Boolean);
      if (partes.length < 2) { setAviso('Digite o seu nome e sobrenome.'); return; }
      ir(2);
    } else if (passo === 2) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setAviso('Digite um e-mail válido.'); return; }
      ir(3);
    } else if (passo === 3) {
      if (senha.length < 8) { setAviso('A senha precisa de pelo menos 8 caracteres.'); return; }
      if (senha !== confirmar) { setAviso('As senhas não são iguais. Digite de novo.'); return; }
      ir(4);
    } else {
      setOcupado(true);
      try {
        await cadastrar(email, senha, nome.trim().replace(/\s+/g, ' '));
      } catch (err) {
        const codigo = err instanceof ErroConta ? err.codigo : '';
        const texto = err instanceof Error ? err.message : 'Não deu certo';
        if (codigo === 'existe' || codigo === 'email') setPasso(2);
        else if (codigo === 'senha') setPasso(3);
        setAviso(texto);
      } finally {
        setOcupado(false);
      }
    }
  };

  // No celular os botões vão para o <body>: dentro do cartão (que tem blur) o position: fixed
  // ficaria preso ao cartão e não à tela, e o botão subia para o topo com o teclado aberto.
  const rodape = (
    <div className={`ovion-rodape ${celular ? 'fixo' : ''}`} data-rodape-teclado>
      {passo > 1 && <button type="button" className="ovion-botao ovion-botao-voltar" onClick={() => ir(passo - 1)}>Voltar</button>}
      <button className="ovion-botao" type="submit" form="ovion-cadastro" disabled={ocupado}>
        {ocupado ? 'Criando a conta…' : passo === 4 ? 'Criar conta' : 'Continuar'}
      </button>
    </div>
  );
  const titulos = ['', 'Qual é o seu nome completo?', 'Qual é o seu e-mail?', 'Crie uma senha', 'Bem-vindo ao Ovion'];
  const primeiro = nome.trim().split(/\s+/)[0] ?? '';
  return (
    <form id="ovion-cadastro" className={`ovion-cartao ovion-cadastro ${passo === 4 ? 'largo' : ''}`} onSubmit={avancar} noValidate>
      <MarcaOvion tamanho={56} />
      <div className="ovion-nome">OVION</div>
      <div className="ovion-passos" aria-label={`Passo ${passo} de 4`}>
        {[1, 2, 3, 4].map((n) => <i key={n} className={n <= passo ? 'feito' : ''} />)}
      </div>
      <small className="ovion-passo-n">Passo {passo} de 4</small>
      <h1>{titulos[passo]}</h1>
      {passo === 1 && (
        <label className="ovion-rotulo">Nome completo
          <input className="ovion-campo" autoComplete="name" autoFocus maxLength={120} value={nome}
            placeholder="Ex.: Maria da Silva" onChange={(e) => setNome(e.target.value)} />
        </label>
      )}
      {passo === 2 && (
        <>
          <label className="ovion-rotulo">E-mail
            <input className="ovion-campo" type="email" inputMode="email" autoComplete="email" autoFocus value={email}
              placeholder="voce@email.com" onChange={(e) => setEmail(e.target.value)} />
          </label>
        </>
      )}
      {passo === 3 && (
        <>
          <label className="ovion-rotulo">Senha (mínimo 8 caracteres)
            <input className="ovion-campo" type="password" autoComplete="new-password" autoFocus value={senha}
              onChange={(e) => setSenha(e.target.value)} />
          </label>
          <label className="ovion-rotulo">Confirmar a senha
            <input className="ovion-campo" type="password" autoComplete="new-password" value={confirmar}
              onChange={(e) => setConfirmar(e.target.value)} />
          </label>
        </>
      )}
      {passo === 4 && (
        <div className="ovion-apresenta">
          {primeiro && <p className="ovion-sub">Tudo pronto para você, {primeiro}.</p>}
          <ul className="ovion-recursos">
            {RECURSOS.map((r, k) => (
              <li key={r.titulo} style={{ '--k': k } as CSSProperties}>
                <span className="ovion-recurso-icone"><IconeMaterial nome={r.icone} /></span>
                <strong>{r.titulo}</strong>
              </li>
            ))}
          </ul>
          <div className="ovion-gratis">
            <span className="ovion-recurso-icone"><IconeMaterial nome="estrela" /></span>
            <span>
              <strong>{dias} {dias === 1 ? 'dia grátis' : 'dias grátis'} para testar</strong>
              <small>Depois, pague com Pix pelo app: o acesso libera sozinho.</small>
            </span>
          </div>
        </div>
      )}
      {aviso && <p className="ovion-erro">{aviso}</p>}
      {celular ? createPortal(rodape, document.body) : rodape}
      {passo === 1 && (
        <div className="ovion-opcoes">
          <button type="button" className="ovion-link" onClick={aoVoltarParaEntrar}>Já tenho conta</button>
        </div>
      )}
    </form>
  );
}

type Modo = 'entrar' | 'criar' | 'esqueci' | 'qr';

export function TelaEntrada({ titulo = 'Entre para assistir' }: { titulo?: string }) {
  // A apresentação manda para /home?conta=criar (botão "Cadastrar").
  const [modo, mudarModo] = useState<Modo>(() => {
    // Na TV abre já no QR: entrar pelo celular é bem mais fácil que digitar com o controle.
    try { return new URLSearchParams(window.location.search).get('conta') === 'criar' ? 'criar' : ehTv() ? 'qr' : 'entrar'; } catch { return 'entrar'; }
  });
  const celular = useCelular();
  const [info, setInfo] = useState<InfoDoServidor>({ cadastroAberto: false, codigoPorEmail: false, diasDeTeste: 0 });
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [codigoEnviado, setCodigoEnviado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    void infoDoServidor().then((i) => {
      setInfo(i);
      // Cadastro fechado no servidor: o pedido de "criar conta" vira entrada normal.
      if (!i.cadastroAberto) mudarModo((m) => (m === 'criar' ? 'entrar' : m));
    });
  }, []);
  const setModo = (m: Modo) => { setAviso(''); mudarModo(m); };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    setAviso('');
    try {
      if (modo === 'entrar') await entrarComSenha(email, senha);
      else if (modo === 'esqueci') {
        if (!codigoEnviado) {
          const r = await pedirCodigo(email);
          setCodigoEnviado(true);
          setAviso(r.codigoDev ? `Código (modo de teste): ${r.codigoDev}` : 'Se houver conta com este e-mail, o código chegou nele.');
        } else {
          await definirSenha(email, codigo, senha);
        }
      }
    } catch (err) {
      setAviso(err instanceof ErroConta || err instanceof Error ? err.message : 'Não deu certo');
    } finally {
      setOcupado(false);
    }
  };

  if (modo === 'criar') {
    return (
      <div className="ovion-tela">
        <CadastroEmPassos info={info} aoVoltarParaEntrar={() => setModo('entrar')} />
      </div>
    );
  }

  return (
    <div className="ovion-tela">
      <form className={`ovion-cartao${modo === 'qr' ? ' ovion-cartao-qr' : ''}`} onSubmit={enviar}>
        <MarcaOvion tamanho={64} />
        <div className="ovion-nome">OVION</div>
        <h1>{modo === 'esqueci' ? 'Nova senha' : titulo}</h1>
        {modo === 'qr' ? (
          <div className="ovion-qr"><PorQr grande={ehTv()} aoUsarEmail={() => setModo('entrar')} /></div>
        ) : (
          <>
            <label className="ovion-rotulo">E-mail
              <input className="ovion-campo" type="email" autoComplete="email" required value={email}
                onChange={(e) => setEmail(e.target.value)} disabled={modo === 'esqueci' && codigoEnviado} />
            </label>
            {modo === 'esqueci' && codigoEnviado && (
              <label className="ovion-rotulo">Código recebido
                <input className="ovion-campo" inputMode="numeric" maxLength={6} required value={codigo}
                  onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} />
              </label>
            )}
            {(modo !== 'esqueci' || codigoEnviado) && (
              <label className="ovion-rotulo">{modo === 'entrar' ? 'Senha' : 'Senha (mínimo 8 caracteres)'}
                <input className="ovion-campo" type="password" required minLength={modo === 'entrar' ? 1 : 8}
                  autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'} value={senha}
                  onChange={(e) => setSenha(e.target.value)} />
              </label>
            )}
            {aviso && <p className={aviso.startsWith('Código') || aviso.startsWith('Se houver') ? 'ovion-ok' : 'ovion-erro'}>{aviso}</p>}
            <button className="ovion-botao" type="submit" disabled={ocupado}>
              {ocupado ? 'Aguarde…' : modo === 'entrar' ? 'Entrar'
                : codigoEnviado ? 'Salvar senha e entrar' : 'Mandar código'}
            </button>
            {modo === 'entrar' && !celular && (
              <button type="button" className="ovion-botao-qr" onClick={() => setModo('qr')} data-testid="entrar-pelo-qr">
                <IconeMaterial nome="qr" />
                <span><strong>Entrar pelo celular (QR code)</strong><small>Sem digitar: leia o QR com a câmera do celular</small></span>
              </button>
            )}
          </>
        )}
        <div className="ovion-opcoes">
          {modo !== 'entrar' && modo !== 'qr' && <button type="button" className="ovion-link" onClick={() => setModo('entrar')}>Já tenho conta</button>}
          {modo === 'entrar' && info.cadastroAberto && <button type="button" className="ovion-link" onClick={() => setModo('criar')}>Criar conta</button>}
          {modo === 'entrar' && info.codigoPorEmail && <button type="button" className="ovion-link" onClick={() => { setCodigoEnviado(false); setModo('esqueci'); }}>Esqueci a senha</button>}
        </div>
        {!info.cadastroAberto && modo === 'entrar' && (
          <p className="ovion-dica">Não tem acesso? Peça a sua assinatura ao administrador.</p>
        )}
      </form>
    </div>
  );
}

/**
 * Portão do app: sem sessão mostra a tela de entrada; com sessão confere no
 * servidor se a assinatura está ativa. Admins passam sempre. As páginas
 * institucionais (apresentação, termos, privacidade...) não passam por aqui.
 */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  cadastrar, definirSenha, entrarComSenha, ErroConta, infoDoServidor, minhaConta, pedirCodigo, sair, type ContaOvion,
} from '../conta/conta';
import { useConta } from '../conta/ContaSaimo';
import { ehTv } from '../plataforma/tv';
import { EntrarComQrOuEmail } from '../conta/EntrarComQr';
import { MarcaOvion } from './Logo';
import './ovion.css';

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
    const t = setInterval(() => void conferir(), 5 * 60_000);
    const aoVoltar = () => { if (document.visibilityState === 'visible') void conferir(); };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => { clearTimeout(t0); clearInterval(t); document.removeEventListener('visibilitychange', aoVoltar); };
  }, [conferir, tentativa]);

  if (!sessao.token) return <TelaEntrada />;
  if (liberado) return <>{children}</>;
  if (carregando) return <div className="ovion-tela"><MarcaOvion tamanho={72} className="ovion-pulsa" /></div>;
  if (!conta) {
    return (
      <div className="ovion-tela">
        <div className="ovion-cartao">
          <MarcaOvion tamanho={56} />
          <h1>Sem conexão</h1>
          <p className="ovion-sub">{erro || 'Não consegui falar com o servidor do Ovion.'}</p>
          <button className="ovion-botao" onClick={deNovo}>Tentar de novo</button>
          <button className="ovion-link" onClick={() => void sair()}>Sair da conta</button>
        </div>
      </div>
    );
  }
  return <TelaAssinatura conta={conta} aoConferir={deNovo} />;
}

function TelaAssinatura({ conta, aoConferir }: { conta: ContaOvion; aoConferir: () => void }) {
  const a = conta.assinatura;
  let titulo = 'Você ainda não tem uma assinatura';
  let texto = 'Fale com o administrador para liberar o seu acesso.';
  if (!conta.ativo) { titulo = 'Conta bloqueada'; texto = 'Esta conta foi bloqueada. Fale com o suporte.'; }
  else if (a?.teste && a.situacao === 'vencida') { titulo = 'Seu teste grátis acabou'; texto = `O teste terminou em ${dataBr(a.expiraEm)}. Assine para continuar assistindo: R$ 9,90 por mês com 3 telas e 3 perfis.`; }
  else if (a?.situacao === 'vencida') { titulo = 'Sua assinatura venceu'; texto = `Venceu em ${dataBr(a.expiraEm)}. Renove para continuar assistindo.`; }
  else if (a?.situacao === 'suspensa') { titulo = 'Assinatura suspensa'; texto = 'Fale com o administrador para reativar.'; }
  else if (a?.situacao === 'cancelada') { titulo = 'Assinatura cancelada'; texto = 'Fale com o administrador para assinar de novo.'; }
  else if (a?.situacao === 'agendada') { titulo = 'Assinatura agendada'; texto = `Seu acesso começa em ${dataBr(a.inicioEm)}.`; }
  return (
    <div className="ovion-tela">
      <div className="ovion-cartao">
        <MarcaOvion tamanho={56} />
        <h1>{titulo}</h1>
        <p className="ovion-sub">{texto}</p>
        <p className="ovion-quem">Conectado como <strong>{conta.email}</strong></p>
        <button className="ovion-botao" onClick={aoConferir}>Já renovei, conferir de novo</button>
        <button className="ovion-link" onClick={() => void sair()}>Sair e entrar com outra conta</button>
      </div>
    </div>
  );
}

type Modo = 'entrar' | 'criar' | 'esqueci' | 'qr';

export function TelaEntrada({ titulo = 'Entre para assistir' }: { titulo?: string }) {
  // A apresentação manda para /home?conta=criar (botão "Cadastrar").
  const [modo, mudarModo] = useState<Modo>(() => {
    try { return new URLSearchParams(window.location.search).get('conta') === 'criar' ? 'criar' : 'entrar'; } catch { return 'entrar'; }
  });
  const [info, setInfo] = useState({ cadastroAberto: false, codigoPorEmail: false, diasDeTeste: 0 });
  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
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
      else if (modo === 'criar') await cadastrar(email, senha, nome);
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

  return (
    <div className="ovion-tela">
      <form className="ovion-cartao" onSubmit={enviar}>
        <MarcaOvion tamanho={64} />
        <div className="ovion-nome">OVION</div>
        <h1>{modo === 'criar' ? 'Criar conta' : modo === 'esqueci' ? 'Nova senha' : titulo}</h1>
        {modo === 'qr' ? (
          <div className="ovion-qr"><EntrarComQrOuEmail /></div>
        ) : (
          <>
            {modo === 'criar' && info.diasDeTeste > 0 && (
              <p className="ovion-sub">Ganhe {info.diasDeTeste} dias grátis para testar.</p>
            )}
            {modo === 'criar' && (
              <label className="ovion-rotulo">Seu nome
                <input className="ovion-campo" autoComplete="given-name" required maxLength={60} value={nome}
                  onChange={(e) => setNome(e.target.value)} />
              </label>
            )}
            <label className="ovion-rotulo">E-mail
              <input className="ovion-campo" type="email" autoComplete="email" required value={email}
                onChange={(e) => setEmail(e.target.value)} disabled={modo === 'esqueci' && codigoEnviado} />
            </label>
            {modo === 'criar' && (
              <p className="ovion-dica ovion-dica-email">Este e-mail é o dono da conta: todos os perfis que você criar (família, Kids) ficam ligados a ele.</p>
            )}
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
              {ocupado ? 'Aguarde…' : modo === 'entrar' ? 'Entrar' : modo === 'criar' ? 'Criar conta'
                : codigoEnviado ? 'Salvar senha e entrar' : 'Mandar código'}
            </button>
          </>
        )}
        <div className="ovion-opcoes">
          {modo !== 'entrar' && <button type="button" className="ovion-link" onClick={() => setModo('entrar')}>Já tenho conta</button>}
          {modo === 'entrar' && info.cadastroAberto && <button type="button" className="ovion-link" onClick={() => setModo('criar')}>Criar conta</button>}
          {modo === 'entrar' && info.codigoPorEmail && <button type="button" className="ovion-link" onClick={() => { setCodigoEnviado(false); setModo('esqueci'); }}>Esqueci a senha</button>}
          {modo === 'entrar' && ehTv() && <button type="button" className="ovion-link" onClick={() => setModo('qr')}>Entrar pelo celular (QR)</button>}
        </div>
        {!info.cadastroAberto && modo === 'entrar' && (
          <p className="ovion-dica">Não tem acesso? Peça a sua assinatura ao administrador.</p>
        )}
      </form>
    </div>
  );
}

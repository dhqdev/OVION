/**
 * Perfil e assinatura do cliente em Ajustes: o cartão do topo (perfil em uso,
 * selo da conta e se está online) e a página "Assinatura" com os detalhes.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { infoDoServidor, minhaConta, type AssinaturaOvion, type ContaOvion, type InfoDoServidor } from '../conta/conta';
import { useConta } from '../conta/ContaSaimo';
import { IconeMaterial } from '../components/IconeMaterial';
import { Avatar } from '../perfis/EscolhaPerfil';
import { abrirEscolha, assinar, ativo, sairDoPerfil, versaoAtual } from '../perfis/perfis';
import { PagarComPix } from './PagarComPix';
import './cartao-assinatura.css';

const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBr = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';

type Estado = { conta: ContaOvion | null; info: InfoDoServidor | null; carregando: boolean; erro: string };

/** A conta (com a assinatura) e o que o servidor informa (contato). */
function useMinhaConta(): Estado & { recarregar: () => void } {
  const sessao = useConta();
  const [e, setE] = useState<Estado>({ conta: null, info: null, carregando: true, erro: '' });
  const [vez, setVez] = useState(0);
  useEffect(() => {
    let vivo = true;
    Promise.all([sessao.token ? minhaConta() : Promise.resolve(null), infoDoServidor()])
      .then(([conta, info]) => { if (vivo) setE({ conta, info, carregando: false, erro: '' }); })
      .catch((err) => { if (vivo) setE((x) => ({ ...x, carregando: false, erro: err instanceof Error ? err.message : 'Sem conexão' })); });
    return () => { vivo = false; };
  }, [sessao.token, vez]);
  const recarregar = useCallback(() => { setE((x) => ({ ...x, carregando: true })); setVez((n) => n + 1); }, []);
  return { ...e, recarregar };
}

interface Situacao { rotulo: string; cor: 'verde' | 'amarelo' | 'vermelho' | 'cinza' | 'azul' }

function situacao(conta: ContaOvion | null): Situacao {
  if (!conta) return { rotulo: 'Carregando', cor: 'cinza' };
  if (conta.papel !== 'usuario') return { rotulo: 'Livre', cor: 'azul' };
  if (!conta.ativo) return { rotulo: 'Conta bloqueada', cor: 'vermelho' };
  const a = conta.assinatura;
  if (!a) return { rotulo: 'Sem assinatura', cor: 'cinza' };
  if (a.situacao === 'ativa') {
    if (a.diasRestantes !== null && a.diasRestantes <= 7) {
      return { rotulo: a.diasRestantes <= 1 ? 'Vence hoje' : `Vence em ${a.diasRestantes} dias`, cor: 'amarelo' };
    }
    return { rotulo: 'Ativa', cor: 'verde' };
  }
  const nomes: Record<string, string> = { vencida: 'Vencida', suspensa: 'Suspensa', cancelada: 'Cancelada', agendada: 'Agendada' };
  return { rotulo: nomes[a.situacao] ?? a.situacao, cor: a.situacao === 'agendada' ? 'azul' : 'vermelho' };
}

/** Quanto da assinatura já passou (0 a 1), para a barra. */
function progresso(a: AssinaturaOvion | null | undefined, agora: number): number | null {
  if (!a || !a.expiraEm || a.expiraEm <= a.inicioEm) return null;
  return Math.min(1, Math.max(0, (agora - a.inicioEm) / (a.expiraEm - a.inicioEm)));
}

function textoTelas(a: AssinaturaOvion | null | undefined): string {
  if (!a) return '—';
  if (a.telas === null) return 'Sem limite';
  return `${a.telas} ${a.telas === 1 ? 'tela' : 'telas'}`;
}

/** Link do contato: endereço, WhatsApp (só números) ou e-mail. */
function linkDoContato(contato: string | undefined): string | null {
  const c = (contato ?? '').trim();
  if (!c) return null;
  if (/^https?:\/\//i.test(c)) return c;
  if (c.includes('@')) return `mailto:${c}`;
  const digitos = c.replace(/\D/g, '');
  return digitos.length >= 10 ? `https://wa.me/${digitos.length <= 11 ? `55${digitos}` : digitos}` : null;
}

function Selo({ s }: { s: Situacao }) {
  return <span className={`ca-selo ${s.cor}`}><span className="ca-selo-ponto" aria-hidden="true" />{s.rotulo}</span>;
}

/** Online de verdade: com conta e com internet. */
function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const sim = () => setOnline(true);
    const nao = () => setOnline(false);
    window.addEventListener('online', sim);
    window.addEventListener('offline', nao);
    return () => { window.removeEventListener('online', sim); window.removeEventListener('offline', nao); };
  }, []);
  return online;
}

/** O selo embaixo do nome: o papel da conta (admin) ou o plano. */
function seloDaConta(conta: ContaOvion | null): string | null {
  if (!conta) return null;
  if (conta.papel === 'superadmin') return 'Super Admin';
  if (conta.papel === 'admin') return 'Admin';
  const a = conta.assinatura;
  if (a?.vigente) return a.plano?.nome || 'Assinante';
  return null;
}

/**
 * O cartão do topo de Ajustes: quem está assistindo, o selo da conta, se está
 * online, e os atalhos para trocar de perfil e sair.
 */
export function CartaoPerfil() {
  useSyncExternalStore(assinar, versaoAtual);
  const perfil = ativo();
  const sessao = useConta();
  const { conta } = useMinhaConta();
  const online = useOnline();
  const selo = seloDaConta(conta);
  const estado = !sessao.token ? 'Sem conta' : online ? 'Online' : 'Offline';

  return (
    <section className="ajc-perfil" aria-label="Seu perfil">
      <div className="ajc-perfil-avatar"><Avatar perfil={perfil} tamanho={84} /></div>
      <span className="ajc-perfil-divisor" aria-hidden="true" />
      <div className="ajc-perfil-texto">
        <small>Assistindo como</small>
        <strong>{perfil.nome}</strong>
        {selo
          ? <span className="ajc-selo"><IconeMaterial nome="estrela" /> {selo}</span>
          : perfil.kids ? <span className="ajc-selo"><IconeMaterial nome="estrela" /> Kids</span> : null}
      </div>
      <div className="ajc-perfil-lado">
        <span className={`ajc-estado${estado === 'Online' ? ' on' : ''}`} role="status">
          <i aria-hidden="true" /> {estado}
        </span>
        <div className="ajc-perfil-botoes">
          <button type="button" className="ajc-botao" onClick={() => abrirEscolha()}>
            <IconeMaterial nome="grupo" /> Perfis
          </button>
          <button type="button" className="ajc-botao ajc-sair" onClick={sairDoPerfil} title="Sair do perfil" aria-label="Sair do perfil">
            <IconeMaterial nome="sair" />
          </button>
        </div>
      </div>
    </section>
  );
}

/** Ajustes > Assinatura: os detalhes, telas extras e como renovar. */
export function PainelAssinatura() {
  const { conta, info, carregando, erro, recarregar } = useMinhaConta();
  const [agora] = useState(() => Date.now());
  if (carregando && !conta) return <section className="ajustes-bloco"><p>Carregando a sua assinatura…</p></section>;
  if (!conta) return <section className="ajustes-bloco"><p>{erro || 'Entre na sua conta para ver a assinatura.'}</p></section>;
  const s = situacao(conta);
  const a = conta.assinatura;
  const p = progresso(a, agora);
  const contato = linkDoContato(info?.contato);
  const extra = a?.plano?.valorTelaExtraCentavos ?? 0;

  return (
    <>
      <section className={`ca-detalhe ${s.cor}`}>
        <div className="ca-assinatura-topo">
          <span className="ca-icone grande"><IconeMaterial nome="cartao" /></span>
          <div className="ca-detalhe-titulo">
            <small>Seu plano</small>
            <strong>{conta.papel !== 'usuario' ? 'Administrador' : a?.plano?.nome ?? (a ? 'Personalizada' : 'Sem assinatura')}</strong>
          </div>
          <Selo s={s} />
        </div>
        {a && conta.papel === 'usuario' && (
          <>
            {p !== null && a.vigente && (
              <div className="ca-tempo">
                <div className="ca-barra"><i style={{ width: `${Math.round((1 - p) * 100)}%` }} /></div>
                <span>{a.diasRestantes} {a.diasRestantes === 1 ? 'dia restante' : 'dias restantes'} · vence em {dataBr(a.expiraEm)}</span>
              </div>
            )}
            <dl className="ca-grade">
              <div><dt>Telas ao mesmo tempo</dt><dd>{textoTelas(a)}{a.telasExtras ? <small> ({a.telasExtras} extra{a.telasExtras > 1 ? 's' : ''})</small> : null}</dd></div>
              <div><dt>Valor</dt><dd>{reais(a.valorCentavos)}{a.plano?.duracaoDias ? <small> / {a.plano.duracaoDias} dias</small> : null}</dd></div>
              <div><dt>Começou em</dt><dd>{dataBr(a.inicioEm)}</dd></div>
              <div><dt>Vencimento</dt><dd>{a.expiraEm ? dataBr(a.expiraEm) : 'Sem vencimento'}</dd></div>
            </dl>
          </>
        )}
        {conta.papel === 'usuario' && !a && <p className="ca-texto">Você ainda não tem uma assinatura. Fale com o administrador para liberar o acesso.</p>}
        {conta.papel !== 'usuario' && <p className="ca-texto">Administradores usam o app sem assinatura e sem limite de telas.</p>}
        <div className="ca-acoes">
          {contato && (
            <a className="ca-botao principal" href={contato} target="_blank" rel="noreferrer noopener">
              {a?.situacao === 'ativa' ? 'Falar com o suporte' : 'Renovar a assinatura'}
            </a>
          )}
          <button type="button" className="ca-botao" onClick={recarregar} disabled={carregando}>{carregando ? 'Conferindo…' : 'Conferir de novo'}</button>
        </div>
      </section>

      {conta.papel === 'usuario' && conta.ativo && info?.pix && !conta.peloAdmin && (
        <section className="ajustes-bloco ca-pix">
          <h2>{a?.teste ? 'Assinar com Pix' : 'Renovar com Pix'}</h2>
          <p>Pague o Pix e anexe o comprovante. Quando o administrador aprovar, os dias entram na sua assinatura.</p>
          <PagarComPix whatsapp={info.whatsapp} aoEnviar={recarregar} />
        </section>
      )}

      {conta.papel === 'usuario' && a?.plano && a.plano.maxAparelhos > 0 && (
        <section className="ajustes-bloco ca-telas">
          <span className="ca-icone"><IconeMaterial nome="telas" /></span>
          <div>
            <h2>Precisa de mais telas?</h2>
            <p>
              O seu plano assiste em {a.plano.maxAparelhos} telas ao mesmo tempo.
              {extra ? ` Cada tela a mais custa ${reais(extra)}${a.plano.duracaoDias ? ` a cada ${a.plano.duracaoDias} dias` : ''}.` : ''}
              {' '}Ao passar do limite, o aparelho mais antigo sai da conta.
            </p>
            {contato && <a className="ca-botao" href={contato} target="_blank" rel="noreferrer noopener">Pedir mais telas</a>}
          </div>
        </section>
      )}
    </>
  );
}

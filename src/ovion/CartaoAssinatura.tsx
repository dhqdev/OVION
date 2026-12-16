/**
 * Perfil e assinatura do cliente em Ajustes: o cartão do topo (perfil em uso,
 * selo da conta e se está online) e a página "Assinatura": a situação com os dias
 * que faltam, os dados do plano, como renovar (o comprovante só entra nos últimos
 * 2 dias) e os pagamentos já mandados.
 */
import { useCallback, useEffect, useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  DIAS_PARA_RENOVAR, infoDoServidor, meusPagamentos, minhaConta,
  type AssinaturaOvion, type ContaOvion, type InfoDoServidor, type PagamentoOvion,
} from '../conta/conta';
import { useConta } from '../conta/ContaOvion';
import { IconeMaterial, type NomeIcone } from '../components/IconeMaterial';
import { Avatar } from '../perfis/EscolhaPerfil';
import { abrirEscolha, assinar, ativo, sairDoPerfil, versaoAtual } from '../perfis/perfis';
import { PagarComPix } from './PagarComPix';
import { EscolherPlano } from './EscolherPlano';
import { usePlanosPagos } from './planosPagos';
import { ehTv } from '../plataforma/tv';
import { abrirChat } from '../chat/estado';
import './cartao-assinatura.css';
import { EsqueletoTexto } from '../components/Esqueleto';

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

/** "Vence hoje", "Vence amanhã" ou "Vence em N dias", pelo dia do calendário. */
function quandoVence(expiraEm: number | null, dias: number): string {
  if (expiraEm) {
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const fim = new Date(expiraEm);
    fim.setHours(0, 0, 0, 0);
    const diferenca = Math.round((fim.getTime() - hoje.getTime()) / 86_400_000);
    if (diferenca <= 0) return 'Vence hoje';
    if (diferenca === 1) return 'Vence amanhã';
    return `Vence em ${diferenca} dias`;
  }
  return dias <= 1 ? 'Vence hoje' : `Vence em ${dias} dias`;
}

interface Situacao { rotulo: string; cor: 'verde' | 'amarelo' | 'vermelho' | 'cinza' | 'azul' }

function situacao(conta: ContaOvion | null): Situacao {
  if (!conta) return { rotulo: 'Carregando', cor: 'cinza' };
  if (conta.papel !== 'usuario') return { rotulo: 'Livre', cor: 'azul' };
  if (!conta.ativo) return { rotulo: 'Conta bloqueada', cor: 'vermelho' };
  if (conta.gratis) return { rotulo: 'Grátis com anúncios', cor: 'azul' };
  const a = conta.assinatura;
  if (!a) return { rotulo: 'Sem assinatura', cor: 'cinza' };
  if (a.situacao === 'ativa') {
    if (a.diasRestantes !== null && a.diasRestantes <= 7) {
      return { rotulo: quandoVence(a.expiraEm, a.diasRestantes), cor: 'amarelo' };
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
  if (conta.gratis) return 'Grátis';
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

/* ───────────── Ajustes > Assinatura ───────────── */

const DIA = 86_400_000;

const horaBr = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dataHoraBr = (ms: number) => `${dataBr(ms)} às ${horaBr(ms)}`;
const diasAte = (ms: number, agora: number) => Math.max(0, Math.ceil((ms - agora) / DIA));
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Se o cliente já pode mandar o comprovante (o teste grátis e quem venceu mandam quando quiserem). */
type Envio =
  | { tipo: 'livre' }
  | { tipo: 'espera'; liberaEm: number }
  | { tipo: 'sem-vencimento' }
  | { tipo: 'indisponivel'; texto: string };

function envioDoComprovante(a: AssinaturaOvion | null | undefined, agora: number): Envio {
  if (a?.situacao === 'suspensa') return { tipo: 'indisponivel', texto: 'Sua assinatura está suspensa. Fale com o administrador para reativar.' };
  if (a?.situacao === 'agendada') return { tipo: 'indisponivel', texto: `Sua assinatura começa em ${dataBr(a.inicioEm)}. Não precisa pagar agora.` };
  if (!a || a.teste || !a.vigente) return { tipo: 'livre' };
  if (a.expiraEm === null) return { tipo: 'sem-vencimento' };
  const liberaEm = a.expiraEm - DIAS_PARA_RENOVAR * DIA;
  return agora >= liberaEm ? { tipo: 'livre' } : { tipo: 'espera', liberaEm };
}

/** A frase do alto: o que está acontecendo com a assinatura, em palavras simples. */
function resumoDaSituacao(conta: ContaOvion, envio: Envio, auto: boolean): string {
  if (conta.papel !== 'usuario') return 'Administradores usam o app sem assinatura e sem limite de telas.';
  if (!conta.ativo) return 'Sua conta está bloqueada. Fale com o administrador.';
  const a = conta.assinatura;
  const pagar = auto ? 'pague o Pix aqui' : 'pague o Pix e anexe o comprovante aqui';
  if (!a && conta.gratis) return `Você está no plano grátis, com intervalos comerciais nos filmes. Para assistir sem anúncios, ${pagar}.`;
  if (!a) return `Você ainda não tem uma assinatura. Para liberar o acesso, ${pagar}.`;
  if (auto) {
    if (envio.tipo === 'indisponivel') return envio.texto;
    if (a.teste && a.vigente) return `Você está no teste grátis${a.expiraEm ? ` até ${dataHoraBr(a.expiraEm)}` : ''}. Para continuar depois, pague o Pix aqui.`;
    if (a.situacao === 'vencida') return `Sua assinatura venceu em ${dataBr(a.expiraEm)}. Pague o Pix aqui para voltar a assistir.`;
    if (a.situacao === 'cancelada') return 'Sua assinatura foi cancelada. Pague o Pix aqui para assinar de novo.';
    if (envio.tipo === 'sem-vencimento') return 'Sua assinatura não tem vencimento. Aproveite!';
    if (envio.tipo === 'livre') return 'Sua assinatura está acabando. O Pix da renovação já está liberado: renove para não perder o acesso.';
    return 'Tudo certo! Sua assinatura está em dia.';
  }
  if (envio.tipo === 'indisponivel') return envio.texto;
  if (a.teste && a.vigente) {
    return `Você está no teste grátis${a.expiraEm ? ` até ${dataHoraBr(a.expiraEm)}` : ''}. Para continuar depois, pague o Pix e anexe o comprovante aqui.`;
  }
  if (a.situacao === 'vencida') return `Sua assinatura venceu em ${dataBr(a.expiraEm)}. Pague o Pix e anexe o comprovante para voltar a assistir.`;
  if (a.situacao === 'cancelada') return 'Sua assinatura foi cancelada. Pague o Pix e anexe o comprovante para assinar de novo.';
  if (envio.tipo === 'sem-vencimento') return 'Sua assinatura não tem vencimento. Aproveite!';
  if (envio.tipo === 'livre') return 'Sua assinatura está acabando. O envio do comprovante já está liberado: renove para não perder o acesso.';
  return 'Tudo certo! Sua assinatura está em dia.';
}

const STATUS_PAGAMENTO: Record<PagamentoOvion['status'], Situacao> = {
  enviado: { rotulo: 'Em análise', cor: 'amarelo' },
  aprovado: { rotulo: 'Aprovado', cor: 'verde' },
  recusado: { rotulo: 'Recusado', cor: 'vermelho' },
  aguardando: { rotulo: 'Esperando o Pix', cor: 'amarelo' },
  expirado: { rotulo: 'Pix vencido', cor: 'cinza' },
};

/** Os comprovantes que o cliente já mandou (o mais novo primeiro). */
function useMeusPagamentos(ligado: boolean, vez: number): PagamentoOvion[] {
  const [lista, setLista] = useState<PagamentoOvion[]>([]);
  useEffect(() => {
    if (!ligado) return;
    let vivo = true;
    meusPagamentos().then((l) => { if (vivo) setLista(l); }).catch(() => { /* sem lista: some o bloco */ });
    return () => { vivo = false; };
  }, [ligado, vez]);
  return lista;
}

/** O anel dos dias que faltam (cheio no começo, esvazia até o vencimento). */
function AnelDosDias({ fracao, children }: { fracao: number; children: ReactNode }) {
  const id = useId();
  const r = 52;
  const volta = 2 * Math.PI * r;
  return (
    <div className="asn-anel">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--asn-cor-a)' }} />
            <stop offset="1" style={{ stopColor: 'var(--asn-cor-b)' }} />
          </linearGradient>
        </defs>
        <circle cx="60" cy="60" r={r} className="asn-anel-fundo" />
        <circle cx="60" cy="60" r={r} className="asn-anel-cheio" stroke={`url(#${id})`}
          strokeDasharray={volta} strokeDashoffset={volta * (1 - Math.min(1, Math.max(0, fracao)))} />
      </svg>
      <div className="asn-anel-texto">{children}</div>
    </div>
  );
}

function Dado({ icone, rotulo, children, extra }: { icone: NomeIcone; rotulo: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="asn-dado">
      <span className="asn-dado-icone"><IconeMaterial nome={icone} /></span>
      <div>
        <dt>{rotulo}</dt>
        <dd>{children}{extra ? <small> {extra}</small> : null}</dd>
      </div>
    </div>
  );
}

/** Ajustes > Assinatura: a situação, os dados do plano, como renovar (com a regra dos 2 dias) e os pagamentos. */
export function PainelAssinatura() {
  const { conta, info, carregando, erro, recarregar } = useMinhaConta();
  const [agora, setAgora] = useState(() => Date.now());
  const [vez, setVez] = useState(0);
  const [trocaPara, setTrocaPara] = useState<number | null>(null);
  const { planos } = usePlanosPagos();
  const cliente = conta?.papel === 'usuario';
  const pagamentos = useMeusPagamentos(cliente, vez);
  const atualizar = useCallback(() => { setAgora(Date.now()); recarregar(); setVez((n) => n + 1); }, [recarregar]);

  if (carregando && !conta) return <section className="ajustes-bloco"><EsqueletoTexto linhas={4} rotulo="Carregando a sua assinatura" /></section>;
  if (!conta) return <section className="ajustes-bloco"><p>{erro || 'Entre na sua conta para ver a assinatura.'}</p></section>;

  const s = situacao(conta);
  const a = conta.assinatura;
  const envio = envioDoComprovante(a, agora);
  const p = progresso(a, agora);
  // Suporte pelo chat do app (na TV não tem chat). OVION_CONTATO, se configurado, continua valendo como link.
  const chat = !ehTv();
  const contato = linkDoContato(info?.contato);
  const extra = a?.plano?.valorTelaExtraCentavos ?? 0;
  const diasDoPlano = a?.plano?.duracaoDias || 30;
  const diasRestantes = a?.vigente ? a.diasRestantes : 0;
  const nomeDoPlano = !cliente ? 'Administrador' : a?.teste ? 'Teste grátis' : a?.plano?.nome ?? (a ? 'Personalizada' : 'Sem assinatura');
  const podePix = cliente && conta.ativo && !!info?.pix && !conta.peloAdmin;
  // Só o Pix do Mercado Pago (confirma sozinho): o Pix manual com comprovante foi desligado.
  const auto = true;
  const renovacao = !!a && a.vigente && !a.teste;

  return (
    <div className="asn">
      {/* ── situação ── */}
      <section className={`asn-heroi ${s.cor}`}>
        {cliente && a && a.expiraEm !== null ? (
          <AnelDosDias fracao={a.vigente && p !== null ? 1 - p : 0}>
            <strong>{diasRestantes ?? 0}</strong>
            <span>{diasRestantes === 1 ? 'dia restante' : 'dias restantes'}</span>
          </AnelDosDias>
        ) : (
          <span className="asn-heroi-icone"><IconeMaterial nome={cliente ? 'cartao' : 'escudo'} /></span>
        )}
        <div className="asn-heroi-texto">
          <div className="asn-heroi-topo">
            <small>Seu plano</small>
            <Selo s={s} />
          </div>
          <h2>{nomeDoPlano}</h2>
          <p>{resumoDaSituacao(conta, envio, auto)}</p>
          {cliente && a && a.expiraEm !== null && (
            <div className="asn-datas">
              <span><IconeMaterial nome="calendario" /> Começou em <strong>{dataBr(a.inicioEm)}</strong></span>
              <span><IconeMaterial nome="relogio" /> {a.vigente ? 'Vence em' : 'Venceu em'} <strong>{dataHoraBr(a.expiraEm)}</strong></span>
            </div>
          )}
          <div className="ca-acoes">
            {chat ? (
              <button type="button" className="ca-botao" onClick={abrirChat}>Falar com o suporte</button>
            ) : contato && (
              <a className="ca-botao" href={contato} target="_blank" rel="noreferrer noopener">Falar com o suporte</a>
            )}
            <button type="button" className="ca-botao" onClick={atualizar} disabled={carregando}>{carregando ? 'Conferindo…' : 'Conferir de novo'}</button>
          </div>
        </div>
      </section>

      {/* ── dados do plano ── */}
      {cliente && a && (
        <dl className="asn-dados">
          <Dado icone="estrela" rotulo="Plano">{a.teste ? 'Teste grátis' : a.plano?.nome ?? 'Personalizada'}</Dado>
          <Dado icone="dinheiro" rotulo="Valor" extra={!a.teste && a.plano?.duracaoDias ? `a cada ${a.plano.duracaoDias} dias` : undefined}>
            {a.teste || !a.valorCentavos ? 'Grátis' : reais(a.valorCentavos)}
          </Dado>
          <Dado icone="telas" rotulo="Telas ao mesmo tempo" extra={a.telasExtras ? `(${a.telasExtras} extra${a.telasExtras > 1 ? 's' : ''})` : undefined}>
            {textoTelas(a)}
          </Dado>
          {a.perfis !== undefined && (
            <Dado icone="grupo" rotulo="Perfis">{a.perfis === null ? 'Sem limite' : plural(a.perfis, 'perfil', 'perfis')}</Dado>
          )}
          <Dado icone="calendario" rotulo="Começou em">{dataBr(a.inicioEm)}</Dado>
          <Dado icone="relogio" rotulo="Vencimento">{a.expiraEm ? dataBr(a.expiraEm) : 'Sem vencimento'}</Dado>
        </dl>
      )}

      {/* ── renovar: Pix + comprovante, liberado só nos últimos 2 dias ── */}
      {cliente && conta.ativo && (
        <section className="asn-bloco asn-renovar">
          <div className="asn-bloco-topo">
            <span className="asn-bloco-icone"><IconeMaterial nome="dinheiro" /></span>
            <div>
              <h2>{renovacao ? 'Renovar a assinatura' : 'Assinar com Pix'}</h2>
              <p>Tudo pelo app, em 3 passos.</p>
            </div>
          </div>
          <ol className="asn-passos">
            <li><i>1</i><strong>Pague o Pix</strong><span>Pelo QR Code ou pelo copia e cola, no app do seu banco.</span></li>
            {auto ? <>
              <li><i>2</i><strong>O banco confirma</strong><span>Em alguns segundos, sem mandar comprovante.</span></li>
              <li><i>3</i><strong>+{diasDoPlano} dias liberados</strong><span>O acesso libera sozinho, nesta tela.</span></li>
            </> : <>
              <li><i>2</i><strong>Anexe o comprovante</strong><span>A foto ou o PDF do comprovante, aqui nesta tela.</span></li>
              <li><i>3</i><strong>+{diasDoPlano} dias liberados</strong><span>O administrador confere o pagamento e libera o acesso.</span></li>
            </>}
          </ol>
          <div className={`asn-regra ${envio.tipo === 'espera' ? 'travada' : ''}`}>
            <IconeMaterial nome="dica" />
            <p>
              {renovacao
                ? <>{auto ? 'O Pix da renovação' : 'O envio do comprovante'} abre quando faltarem <strong>{DIAS_PARA_RENOVAR} dias</strong> para a assinatura vencer. Os dias novos entram depois do vencimento atual: você não perde nenhum dia.</>
                : <>Agora você já pode {auto ? 'pagar' : 'mandar'}. Nas próximas renovações, {auto ? 'o Pix' : 'o envio'} abre quando faltarem <strong>{DIAS_PARA_RENOVAR} dias</strong> para a assinatura vencer.</>}
            </p>
          </div>

          {envio.tipo === 'espera' && (
            <div className="asn-trava" role="status">
              <span className="asn-trava-icone"><IconeMaterial nome="cadeado" /></span>
              <div className="asn-trava-texto">
                <strong>{auto ? 'Pix liberado' : 'Envio liberado'} em {dataHoraBr(envio.liberaEm)}</strong>
                <span>
                  {diasAte(envio.liberaEm, agora) <= 1 ? 'Abre em menos de 1 dia.' : `Faltam ${plural(diasAte(envio.liberaEm, agora), 'dia', 'dias')} para abrir.`}
                  {' '}Volte aqui nessa data para pagar{auto ? '' : ' e anexar o comprovante'}.
                </span>
                {a && (
                  <div className="asn-trava-barra" aria-hidden="true">
                    <i style={{ width: `${Math.round(Math.min(1, Math.max(0, (agora - a.inicioEm) / Math.max(1, envio.liberaEm - a.inicioEm))) * 100)}%` }} />
                  </div>
                )}
              </div>
              <button type="button" className="asn-botao-travado" disabled>
                <IconeMaterial nome="cadeado" /> {auto ? 'Pagar com Pix' : 'Anexar comprovante'}
              </button>
            </div>
          )}
          {envio.tipo === 'livre' && (podePix ? (
            <div className="asn-pix">
              <PagarComPix aoEnviar={atualizar} />
            </div>
          ) : conta.peloAdmin ? (
            <p className="asn-nota">Entrando como o cliente: o comprovante só pode ser mandado por ele.</p>
          ) : (
            <p className="asn-nota">O pagamento por Pix ainda não foi configurado. Fale com o suporte para renovar.</p>
          ))}
          {envio.tipo === 'sem-vencimento' && <p className="asn-nota">Sua assinatura não vence, então não precisa {auto ? 'pagar' : 'mandar comprovante'}.</p>}
          {envio.tipo === 'indisponivel' && <p className="asn-nota">{envio.texto}</p>}
        </section>
      )}

      {/* ── trocar de plano: o cliente sobe (ou muda) de plano sozinho, pagando o Pix do novo ── */}
      {cliente && conta.ativo && renovacao && planos.length > 1 && (
        <section className="asn-bloco asn-trocar">
          <div className="asn-bloco-topo">
            <span className="asn-bloco-icone"><IconeMaterial nome="estrela" /></span>
            <div>
              <h2>Trocar de plano</h2>
              <p>
                O novo plano vale na hora em que o Pix {auto ? 'é confirmado' : 'é aprovado'}. Você paga o valor do novo plano e
                os dias que ainda faltam no atual continuam: os dias do novo entram depois deles.
              </p>
            </div>
          </div>
          {trocaPara !== null && podePix ? (
            <div className="asn-pix">
              <PagarComPix key={trocaPara} planoFixo={trocaPara} aoTrocarPlano={() => setTrocaPara(null)}
                aoEnviar={() => { setTrocaPara(null); atualizar(); }} />
            </div>
          ) : (
            <EscolherPlano planos={planos} atualId={a?.plano?.id} bloquearAtual rotulo="Mudar para este"
              previa={!podePix} aoEscolher={(pl) => setTrocaPara(pl.id)} />
          )}
          {!podePix && conta.peloAdmin && <p className="asn-nota">Entrando como o cliente: só ele pode pagar a troca.</p>}
        </section>
      )}

      {/* ── pagamentos ── */}
      {cliente && pagamentos.length > 0 && (
        <section className="asn-bloco">
          <div className="asn-bloco-topo">
            <span className="asn-bloco-icone"><IconeMaterial nome="documento" /></span>
            <div>
              <h2>Seus pagamentos</h2>
              <p>{auto ? 'O histórico dos seus pagamentos.' : 'Os comprovantes que você mandou e o que o administrador decidiu.'}</p>
            </div>
          </div>
          <ul className="asn-historico">
            {pagamentos.slice(0, 6).map((pg) => (
              <li key={pg.id}>
                <div>
                  <strong>{pg.planoNome || 'Pix'} · {reais(pg.valorCentavos)}</strong>
                  <small>
                    Enviado em {dataHoraBr(pg.criadoEm)}
                    {pg.status === 'aprovado' && pg.dias ? ` · +${pg.dias} dias` : ''}
                    {pg.status === 'recusado' && pg.motivo ? ` · ${pg.motivo}` : ''}
                  </small>
                </div>
                <Selo s={STATUS_PAGAMENTO[pg.status] ?? { rotulo: pg.status, cor: 'cinza' }} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ── telas extras ── */}
      {cliente && a?.plano && a.plano.maxAparelhos > 0 && (
        <section className="asn-bloco asn-telas">
          <div className="asn-bloco-topo">
            <span className="asn-bloco-icone"><IconeMaterial nome="telas" /></span>
            <div>
              <h2>Precisa de mais telas?</h2>
              <p>
                O seu plano assiste em {a.plano.maxAparelhos} telas ao mesmo tempo.
                {extra ? ` Cada tela a mais custa ${reais(extra)}${a.plano.duracaoDias ? ` a cada ${a.plano.duracaoDias} dias` : ''}.` : ''}
                {' '}Ao passar do limite, o aparelho mais antigo sai da conta.
              </p>
            </div>
          </div>
          {chat ? <button type="button" className="ca-botao asn-telas-botao" onClick={abrirChat}>Pedir mais telas</button>
            : contato && <a className="ca-botao asn-telas-botao" href={contato} target="_blank" rel="noreferrer noopener">Pedir mais telas</a>}
        </section>
      )}
    </div>
  );
}

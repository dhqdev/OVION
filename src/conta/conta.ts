/**
 * Conta Ovion no site e nos apps (todos abrem o próprio site).
 *
 * Sem conta, nada muda: os dados ficam no aparelho. Com conta, perfis, onde
 * parou, favoritos, listas e addons vão para o servidor (backend/ovion)
 * e voltam em qualquer aparelho. O que viaja é o mesmo
 * pacote do Ovion Connect (`{t:"dados"}`, backend/ovion/rotas/conta.py); como
 * ler e gravar os dados do aparelho fica no `Adaptador` (./site.ts).
 *
 * Site: entra com o e-mail (código de 6 números) e aprova TVs pelo código do QR.
 * TV: mostra o QR (pedirCodigoDaTv) e espera o celular aprovar (conferirAprovacao).
 */
import { marcarOnboarding } from '../onboarding/estado';
import { MAX_PERFIS, definirLimitePerfis, idadeMaxDe, mesclarPerfis, PRINCIPAL, perfis, removidos, type Perfil } from '../perfis/perfis';
import { conferirResposta, servicoFalhou } from '../plataforma/statusServicos';
import { apagarDadosDaConta, apagarListasDaConta, congelarArmazenamento, donoDosDados, ehDeOutraConta, marcarDono } from './dadosLocais';

/** Endereço do servidor. Em teste: VITE_CONTA_API=http://127.0.0.1:8787 no `vite`. */
const DO_BUILD = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_CONTA_API;
// Sem endereço no build, a conta é o próprio servidor do Ovion (backend em Python, mesma origem).
const DA_PAGINA = typeof location !== 'undefined' && /^https?:$/.test(location.protocol) ? location.origin : '';
export const CONTA_API = (DO_BUILD || DA_PAGINA || 'http://localhost:8000').replace(/\/$/, '');

const CHAVE = 'saimo-conta-v1';
/**
 * Tempo real: com o app aberto, um pedido fica ligado em /v1/dados/aovivo e o
 * servidor avisa na hora quando outro aparelho manda dados. Sem essa ligação
 * (rede ruim, TV antiga sem leitura em pedaços), confere a cada 15 s; com ela,
 * a conferência é só uma rede de segurança. A conferência é barata: o pacote só
 * desce se a conta mudou.
 */
const PERIODICO = 15 * 1000;
const PERIODICO_AO_VIVO = 5 * 60 * 1000;

type Obj = Record<string, any>;

export interface DadosDoPerfil {
  progresso: Obj[]; favTitulos: Obj[]; favCanais: string[];
  /** Remoções e quando cada favorito entrou (progressoRemovido, favTitulosRemovidos, favCanaisRemovidos, favCanaisEm). */
  extras?: Obj;
}

/** O que cada app sabe fazer com os seus dados. */
export interface Adaptador {
  /** Nome que aparece na lista de aparelhos da conta ("Ovion no Chrome"). */
  nomeDoAparelho(): string;
  dadosDoPerfil(id: string): DadosDoPerfil;
  /** Junta progresso e favoritos que vieram da conta aos de um perfil daqui. */
  juntarNoPerfil(id: string, chegou: Partial<DadosDoPerfil>): void;
  listas?(): Obj | undefined;
  aplicarListas?(l: Obj): Promise<void>;
  addons?(): { addons?: Obj[]; addonsRemovidos?: Obj[]; debrid?: Obj };
  aplicarAddons?(pacote: Obj): void;
  /** Dados da conta que não são de perfil (ajustes iguais em todos os aparelhos). */
  extrasDaConta?(): Obj;
  aplicarExtrasDaConta?(p: Obj): void;
  /** Avisa as telas que os dados mudaram (o site recarrega o que mostra). */
  avisarTelas?(): void;
  /** Chama `f` quando algo muda aqui (para mandar em alguns segundos). */
  aoMudarLocal?(f: () => void): void;
}

export interface EstadoConta {
  token: string | null;
  email: string | null;
  sincronizadaEm: number;
  erro: string | null;
  sincronizando: boolean;
}

let estado: EstadoConta = { token: null, email: null, sincronizadaEm: 0, erro: null, sincronizando: false };
const ouvintes = new Set<(e: EstadoConta) => void>();
let adaptador: Adaptador | null = null;

/** O token que está guardado no navegador (undefined = não deu para ler). */
function tokenGuardado(): string | null | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    return v?.token ? String(v.token) : null;
  } catch { return undefined; }
}

function lerSessao(): void {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    if (v?.token) estado = { ...estado, token: v.token, email: v.email ?? null, sincronizadaEm: Number(v.sincronizadaEm) || 0 };
  } catch { /* sem sessão */ }
  // Aparelho que já estava logado antes de anotarmos o dono: os dados daqui são desta conta.
  if (estado.token && estado.email && !donoDosDados()) marcarDono(estado.email);
}
lerSessao();

/** A sessão desta página foi gravada no navegador (sem isso, não há o que comparar entre abas). */
let sessaoGravada = tokenGuardado() !== undefined;

function gravarSessao(): void {
  try {
    if (!estado.token) localStorage.removeItem(CHAVE);
    else localStorage.setItem(CHAVE, JSON.stringify({ token: estado.token, email: estado.email, sincronizadaEm: estado.sincronizadaEm }));
    sessaoGravada = true;
  } catch { sessaoGravada = false; /* armazenamento bloqueado: vale só nesta visita */ }
}

/** Trocando de conta nesta página: nada sincroniza até recarregar. */
let trocandoDeConta = false;
let recarregando: ReturnType<typeof setTimeout> | null = null;

/**
 * Outra aba deste navegador trocou de conta (entrou com outra, saiu, ou o super admin
 * usou "Entrar como")? O armazenamento é um só para todas as abas: esta aba, com a
 * conta velha na memória, mandaria os perfis e o histórico da outra conta para a sua.
 * Então não manda nada e recarrega, já com a conta que está valendo.
 */
function sessaoConfere(): boolean {
  if (trocandoDeConta) return false;
  if (!sessaoGravada) return true;
  const guardado = tokenGuardado();
  if (guardado === undefined || guardado === estado.token) return true;
  if (!recarregando) recarregando = setTimeout(() => location.reload(), 300);
  return false;
}

export function estadoConta(): EstadoConta { return estado; }
export function aoMudarConta(f: (e: EstadoConta) => void): () => void { ouvintes.add(f); return () => { ouvintes.delete(f); }; }
function mudar(parcial: Partial<EstadoConta>): void {
  estado = { ...estado, ...parcial };
  ouvintes.forEach((f) => { try { f(estado); } catch { /* ouvinte não derruba */ } });
}

export class ErroConta extends Error {
  /** Código do servidor (`telas`, `perfil-em-uso`, `assinatura`...) e o status HTTP (0 = sem conexão). */
  readonly codigo: string;
  readonly status: number;
  constructor(mensagem: string, codigo = '', status = 0) { super(mensagem); this.codigo = codigo; this.status = status; }
}

async function api(metodo: string, rota: string, corpo?: unknown, token: string | null = estado.token): Promise<any> {
  let r: Response;
  try {
    r = await fetch(CONTA_API + rota, {
      method: metodo,
      // Sem token, `text/plain` evita o OPTIONS antes de cada pedido (o servidor lê o JSON do mesmo jeito).
      headers: token ? { 'content-type': 'application/json', authorization: `Bearer ${token}` } : { 'content-type': 'text/plain;charset=UTF-8' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
  } catch {
    servicoFalhou('conta');
    throw new ErroConta('Sem conexão com a conta Ovion agora');
  }
  conferirResposta('conta', r);
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && token && token === estado.token && sessaoConfere()) {
    // Sessão encerrada em outro lugar (sair de todos, conta apagada).
    mudar({ token: null, email: null, sincronizadaEm: 0 });
    gravarSessao();
  }
  if (!r.ok) throw new ErroConta(j?.mensagem || 'Não deu certo: tente de novo', String(j?.erro || ''), r.status);
  return j;
}

const nome = () => (adaptador?.nomeDoAparelho() || 'Ovion').slice(0, 60);

/* ───────────── entrar e sair ───────────── */

/** Manda o código de 6 números para o e-mail. Em teste o servidor devolve o código (`codigoDev`). */
export function pedirCodigo(email: string): Promise<{ codigoDev?: string }> {
  return api('POST', '/v1/email/codigo', { email: email.trim() }, null);
}

/** Entrar com e-mail e senha (para quem criou uma). */
export async function entrarComSenha(email: string, senha: string): Promise<void> {
  const j = await api('POST', '/v1/senha/entrar', { email: email.trim(), senha, aparelho: nome() }, null);
  entrou(j.token, j.conta?.email ?? email.trim().toLowerCase());
}

/**
 * Criar a conta com senha, pôr uma senha na conta ou trocar a esquecida: com o
 * código que chegou no e-mail (pedirCodigo antes). Trocar encerra as outras sessões.
 */
export async function definirSenha(email: string, codigo: string, senha: string): Promise<void> {
  const j = await api('POST', '/v1/senha/definir', { email: email.trim(), codigo: codigo.trim(), senha, aparelho: nome() }, null);
  entrou(j.token, j.conta?.email ?? email.trim().toLowerCase());
}

/** Criar a conta com e-mail e senha (o e-mail não é verificado: é só o login). */
export async function cadastrar(email: string, senha: string, nomeDaPessoa = ''): Promise<void> {
  const j = await api('POST', '/v1/senha/cadastrar', { email: email.trim(), senha, nome: nomeDaPessoa.trim(), aparelho: nome() }, null);
  const dono = j.conta?.email ?? email.trim().toLowerCase();
  // Conta nova: o onboarding abre antes da escolha de perfil (src/onboarding).
  marcarOnboarding(dono, nomeDaPessoa);
  entrou(j.token, dono);
}

/** Trocar a senha de quem está logado (os outros aparelhos saem da conta). */
export async function trocarSenha(senhaAtual: string, senhaNova: string): Promise<void> {
  await api('POST', '/v1/senha/trocar', { senhaAtual, senhaNova });
}

function entrou(token: string, email: string | null): void {
  ultimoEnviado = '';
  versaoRemota = 0;
  // Os dados deste aparelho são de outra conta: começa do zero antes de sincronizar,
  // senão os perfis e o histórico de quem usava antes iam para esta conta.
  const outraConta = ehDeOutraConta(email);
  if (outraConta) { trocandoDeConta = true; apagarDadosDaConta(); }
  // Grava antes de avisar as telas: a conferência entre abas compara com o que está guardado.
  estado = { ...estado, token, email, erro: null, sincronizadaEm: 0 };
  gravarSessao();
  marcarDono(email);
  if (outraConta) {
    congelarArmazenamento();
    mudar({});
    void apagarListasDaConta().finally(() => location.reload());
    return;
  }
  mudar({});
  void sincronizar(true);
}

export async function sair(): Promise<void> {
  try { await api('POST', '/v1/sair'); } catch { /* sai daqui de qualquer jeito */ }
  ultimoEnviado = ''; versaoRemota = 0;
  mudar({ token: null, email: null, sincronizadaEm: 0, erro: null });
  gravarSessao();
}

/** Apaga a conta e o que ela guarda no servidor (os dados daqui continuam). */
export async function apagarConta(): Promise<void> {
  await api('DELETE', '/v1/conta');
  ultimoEnviado = ''; versaoRemota = 0;
  mudar({ token: null, email: null, sincronizadaEm: 0, erro: null });
  gravarSessao();
}

/** Quem está logado aprova a TV que mostra o QR (ou o código ABCD-2345). Devolve o nome da TV. */
export async function aprovarTv(codigo: string): Promise<string> {
  if (!estado.token) throw new ErroConta('Entre na sua conta primeiro');
  const j = await api('POST', '/v1/tv/aprovar', { codigo });
  return String(j.aparelho ?? 'A TV');
}

/* ───────────── aparelhos e acessos (o dono cuida pelo celular) ───────────── */

export interface AparelhoDaConta {
  id: number; aparelho: string; criadaEm: number; vistaEm: number;
  /** É o aparelho em que a pessoa está agora. */
  este: boolean;
  /** Com o Ovion aberto na TV e pronto para receber "abrir na TV". */
  naTv?: boolean;
  assistindo: { titulo: string; perfil: string; desde: number } | null;
}

export interface AcessoDaConta { id: number; em: number; sucesso: boolean; metodo: string; motivo: string; aparelho: string; ip: string }

/** Onde a conta está aberta e o limite de aparelhos do plano (null = sem limite). */
export async function aparelhosDaConta(): Promise<{ aparelhos: AparelhoDaConta[]; limite: number | null }> {
  const j = await api('GET', '/v1/aparelhos');
  return { aparelhos: Array.isArray(j.aparelhos) ? j.aparelhos : [], limite: typeof j.limite === 'number' ? j.limite : null };
}

/** Tira a conta de outro aparelho (ele sai e o vídeo dele para). */
export async function tirarAparelho(id: number): Promise<void> {
  await api('DELETE', `/v1/aparelhos/${id}`);
}

/** As últimas tentativas de entrar na conta. */
export async function acessosDaConta(): Promise<AcessoDaConta[]> {
  const j = await api('GET', '/v1/acessos');
  return Array.isArray(j.acessos) ? j.acessos : [];
}

/* ───────────── abrir na TV ───────────── */

/** O que o celular manda a TV abrir: um título do acervo (com o ponto) ou um canal ao vivo. */
export type PedidoAbrir =
  | { tipo: 'vod'; item: Record<string, unknown>; rotulo?: string; pos?: number; dur?: number; temporada?: number; episodio?: number }
  | { tipo: 'canal'; canal: string };

export type ComandoRecebido = PedidoAbrir & { t: 'abrir'; id: number; de?: string };

/** Manda a TV (aparelho `id` da conta) abrir o pedido. Devolve o nome da TV. */
export async function abrirNaTv(id: number, pedido: PedidoAbrir): Promise<string> {
  const j = await api('POST', `/v1/aparelhos/${id}/abrir`, pedido);
  return String(j.aparelho || 'a TV');
}

/** A TV espera (até `segundos`) o que o celular mandar abrir. */
export async function esperarComandos(segundos = 25): Promise<ComandoRecebido[]> {
  const j = await api('GET', `/v1/comandos?espera=${segundos}`);
  return Array.isArray(j.comandos) ? j.comandos : [];
}

/** O código da TV num link do QR (…/conectar?c=ABCD2345) ou digitado (ABCD-2345). */
export function codigoDoQr(texto: string): string | null {
  const m = /[?&]c=([A-Za-z0-9-]{8,9})/.exec(texto) ?? /^([A-Za-z0-9]{4}-?[A-Za-z0-9]{4})$/.exec(texto.trim());
  return m ? m[1].toUpperCase().replace(/[^A-Z0-9]/g, '') : null;
}

/* ───────────── a TV entra pelo celular ───────────── */

export interface PedidoTv { aparelhoCodigo: string; codigo: string; url: string; expiraEm: number; intervaloMs: number }

export async function pedirCodigoDaTv(): Promise<PedidoTv> {
  const j = await api('POST', '/v1/tv/pedir', { aparelho: nome() }, null);
  return {
    aparelhoCodigo: String(j.aparelhoCodigo), codigo: String(j.codigo), url: String(j.url),
    expiraEm: Number(j.expiraEm) || Date.now() + 600_000, intervaloMs: (Number(j.intervalo) || 5) * 1000,
  };
}

/** `true` quando o celular aprovou (já entra); `false` se ainda espera; `null` se o código venceu. */
export async function conferirAprovacao(p: PedidoTv): Promise<boolean | null> {
  const j = await api('POST', '/v1/tv/estado', { aparelhoCodigo: p.aparelhoCodigo }, null);
  if (j.estado === 'aprovado' && j.token) { entrou(String(j.token), j.conta?.email ?? null); return true; }
  return j.estado === 'vencido' ? null : false;
}

/* ───────────── o pacote ───────────── */

/** Monta o pacote `{t:"dados"}` com tudo deste aparelho. */
export function montarPacote(a: Adaptador): Obj {
  const lista = perfis();
  const daqui = lista.map((p) => {
    const d = a.dadosDoPerfil(p.id);
    return {
      id: p.id, nome: p.nome, avatar: p.avatar, em: p.em,
      ...(p.codigo ? { codigo: p.codigo } : {}),
      ...(p.kids ? { kids: true, idadeMax: idadeMaxDe(p) } : {}),
      progresso: d.progresso, favTitulos: d.favTitulos, favCanais: d.favCanais,
      ...(d.extras ?? {}),
    };
  });
  const principal = daqui.find((p) => p.id === PRINCIPAL);
  const listas = a.listas?.();
  const extras = a.addons?.() ?? {};
  return {
    t: 'dados',
    // Os campos de sempre levam o perfil principal (apps sem perfis).
    progresso: principal?.progresso ?? [], favTitulos: principal?.favTitulos ?? [], favCanais: principal?.favCanais ?? [],
    perfis: daqui,
    perfisRemovidos: removidos(),
    ...(listas ? { listas } : {}),
    ...(Array.isArray(extras.addons) ? { addons: extras.addons } : {}),
    ...(Array.isArray(extras.addonsRemovidos) ? { addonsRemovidos: extras.addonsRemovidos } : {}),
    ...(extras.debrid ? { debrid: extras.debrid } : {}),
    ...(a.extrasDaConta?.() ?? {}),
  };
}

/** Junta o pacote que veio da conta ao que este aparelho tem. */
export function aplicarPacote(a: Adaptador, p: Obj): void {
  if (!p || typeof p !== 'object') return;
  if (Array.isArray(p.perfis)) {
    const remotos = (p.perfis as Obj[]).filter((x) => x && typeof x.id === 'string').slice(0, MAX_PERFIS * 2);
    const existem = mesclarPerfis(
      remotos.map((x) => ({
        id: x.id, nome: String(x.nome ?? ''), avatar: String(x.avatar ?? ''), em: Number(x.em) || 0,
        ...(x.codigo ? { codigo: String(x.codigo) } : {}),
        ...(x.kids ? { kids: true, idadeMax: x.idadeMax } : {}),
      }) as Perfil),
      Array.isArray(p.perfisRemovidos) ? p.perfisRemovidos : []);
    for (const x of remotos) if (existem.has(x.id)) a.juntarNoPerfil(x.id, x);
  } else {
    a.juntarNoPerfil(PRINCIPAL, p);
  }
  // Listas novas são baixadas em segundo plano: uma lista lenta ou fora do ar não segura o resto.
  if (p.listas && a.aplicarListas) void a.aplicarListas(p.listas).catch(() => { /* lista fora do ar: segue */ });
  if ((Array.isArray(p.addons) || Array.isArray(p.addonsRemovidos) || p.debrid) && a.aplicarAddons) { try { a.aplicarAddons(p); } catch { /* mantém os daqui */ } }
  try { a.aplicarExtrasDaConta?.(p); } catch { /* mantém os daqui */ }
  a.avisarTelas?.();
}

/* ───────────── sincronizar ───────────── */

let ultimoEnviado = '';
let emCurso: Promise<void> | null = null;
/** Versão do pacote no servidor que este aparelho já tem (0 = baixar tudo). */
let versaoRemota = 0;

/**
 * Com mudança aqui: manda (PUT) e o servidor devolve tudo já juntado, que é
 * aplicado aqui. Sem mudança: só baixa (GET) e junta. Um pedido por sincronia.
 */
export function sincronizar(forcar = false): Promise<void> {
  const a = adaptador;
  if (!estado.token || !a || !sessaoConfere()) return Promise.resolve();
  if (emCurso) return emCurso;
  emCurso = (async () => {
    mudar({ sincronizando: true });
    try {
      const pacote = montarPacote(a);
      const texto = JSON.stringify(pacote);
      const remoto = forcar || texto !== ultimoEnviado
        ? await api('PUT', '/v1/dados', { dados: pacote })
        // Sem mudança aqui: o servidor só manda o pacote se a conta mudou desde a última vez.
        : await api('GET', `/v1/dados${versaoRemota ? `?desde=${versaoRemota}` : ''}`);
      // Outra aba trocou de conta enquanto esperava: o pacote desta conta não entra no armazenamento dela.
      if (!sessaoConfere()) return;
      if (remoto?.dados) aplicarPacote(a, remoto.dados);
      if (Number(remoto?.atualizadoEm) > 0) versaoRemota = Number(remoto.atualizadoEm);
      // O servidor já tem tudo o que ficou aqui depois de juntar: só manda de novo se mudar.
      ultimoEnviado = JSON.stringify(montarPacote(a));
      mudar({ sincronizadaEm: Date.now(), erro: null });
      gravarSessao();
    } catch (e) {
      mudar({ erro: e instanceof Error ? e.message : 'Não consegui sincronizar' });
    } finally {
      mudar({ sincronizando: false });
      emCurso = null;
    }
  })();
  return emCurso;
}

/**
 * Entre um envio e outro, no mínimo isso (assistindo, o ponto muda a cada 20 s).
 * Ao esconder ou fechar a aba, o que falta vai na hora (enviarAoSair).
 */
const INTERVALO_MINIMO = 2_000;

/** Fechou ou escondeu a aba com mudança ainda não enviada: manda já (keepalive sobrevive ao fechar). */
function enviarAoSair(): void {
  const a = adaptador;
  if (!estado.token || !a || emCurso || !sessaoConfere()) return;
  try {
    const pacote = montarPacote(a);
    const texto = JSON.stringify(pacote);
    if (texto === ultimoEnviado) return;
    const corpoEnvio = JSON.stringify({ dados: pacote });
    // keepalive só leva até 64 KB; maior que isso fica para a próxima abertura.
    if (corpoEnvio.length > 60_000) return;
    ultimoEnviado = texto;
    if (agendado) { clearTimeout(agendado); agendado = null; }
    void fetch(CONTA_API + '/v1/dados', {
      method: 'PUT', keepalive: true,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${estado.token}` },
      body: corpoEnvio,
    }).then((r) => { if (!r.ok) ultimoEnviado = ''; }).catch(() => { ultimoEnviado = ''; });
  } catch { /* segue */ }
}

let agendado: ReturnType<typeof setTimeout> | null = null;
/**
 * Algo mudou aqui: manda em alguns segundos (várias mudanças viram um envio só),
 * no máximo um envio a cada 2 min. Se o pacote não mudou desde o último envio
 * (eco das telas depois de juntar), não vai à rede.
 */
export function agendar(ms = 800): void {
  if (!estado.token) return;
  if (agendado) clearTimeout(agendado);
  const espera = Math.max(ms, INTERVALO_MINIMO - (Date.now() - estado.sincronizadaEm));
  agendado = setTimeout(() => {
    agendado = null;
    if (emCurso) { agendar(3000); return; }
    try { if (adaptador && JSON.stringify(montarPacote(adaptador)) === ultimoEnviado) return; } catch { /* manda */ }
    void sincronizar();
  }, espera);
}

/**
 * Traz o que mudou na conta se a última conferência passou de `ms` (ao abrir uma
 * tela, voltar ao app, abrir um título). Mudança daqui pendente vai junto.
 */
export function sincronizarSeVelho(ms = 5000): Promise<void> {
  if (!estado.token || Date.now() - estado.sincronizadaEm < ms) return emCurso ?? Promise.resolve();
  return sincronizar();
}

/** Manda já o que mudou aqui (ex.: fechou o player: o outro aparelho continua do ponto). */
export function enviarAgora(): void {
  if (!estado.token) return;
  if (agendado) { clearTimeout(agendado); agendado = null; }
  if (emCurso) { agendar(1000); return; }
  void sincronizar();
}

/* ───────────── ao vivo ───────────── */

let aoVivo: AbortController | null = null;
let aoVivoConectado = false;
let tokenAoVivo: string | null = null;
let esperaReconectar = 2000;
let reconectar: ReturnType<typeof setTimeout> | null = null;
/** Avisos da conta que não são dados (assinatura aprovada, sessão encerrada): o Portão confere na hora. */
export const EVENTO_CONTA_MUDOU = 'ovion-conta-mudou';

function receberAviso(texto: string): void {
  let ev: Obj;
  try { ev = JSON.parse(texto); } catch { return; }
  if (ev?.t === 'dados') {
    const v = Number(ev.versao) || 0;
    const puxar = () => { if (v > versaoRemota) void sincronizar(); };
    // Chegou no meio de uma sincronia que começou antes: confere de novo quando ela acabar.
    if (emCurso) void emCurso.then(puxar); else puxar();
  } else if (ev?.t === 'conta') {
    window.dispatchEvent(new Event(EVENTO_CONTA_MUDOU));
  } else if (typeof ev?.t === 'string' && ev.t.startsWith('chat')) {
    // Chat com o suporte (src/chat): mensagem nova, lida, digitando.
    window.dispatchEvent(new CustomEvent(EVENTO_CHAT, { detail: ev }));
  }
}

/** Avisos do chat que chegam pelo mesmo canal ao vivo. `{t: 'religou'}` quando a ligação volta (buscar o que perdeu). */
export const EVENTO_CHAT = 'ovion-chat';

function desligarAoVivo(): void {
  if (reconectar) { clearTimeout(reconectar); reconectar = null; }
  aoVivo?.abort();
  aoVivo = null;
  aoVivoConectado = false;
  tokenAoVivo = null;
}

function ligarAoVivo(): void {
  if (estado.token !== tokenAoVivo) desligarAoVivo();
  if (aoVivo || reconectar || !estado.token || !adaptador || document.visibilityState === 'hidden') return;
  // Sem leitura em pedaços (aparelho antigo): fica só a conferência periódica.
  if (typeof ReadableStream === 'undefined' || typeof TextDecoder === 'undefined' || typeof AbortController === 'undefined') return;
  const ctl = new AbortController();
  const token = estado.token;
  aoVivo = ctl;
  tokenAoVivo = token;
  void (async () => {
    let durou = 0;
    try {
      const r = await fetch(CONTA_API + '/v1/dados/aovivo', {
        headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' }, signal: ctl.signal, cache: 'no-store',
      });
      // Sessão encerrada: a chamada comum confirma e tira a conta daqui.
      if (r.status === 401) { await api('GET', '/v1/eu').catch(() => { /* já saiu */ }); return; }
      if (!r.ok || !r.body) return;
      aoVivoConectado = true;
      window.dispatchEvent(new CustomEvent(EVENTO_CHAT, { detail: { t: 'religou' } }));
      const desde = Date.now();
      const leitor = r.body.getReader();
      const dec = new TextDecoder();
      let resto = '';
      for (;;) {
        const { value, done } = await leitor.read();
        if (done) break;
        resto += dec.decode(value, { stream: true }).replace(/\r/g, '');
        let i: number;
        while ((i = resto.indexOf('\n\n')) >= 0) {
          const bloco = resto.slice(0, i);
          resto = resto.slice(i + 2);
          const dados = bloco.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
          if (dados) receberAviso(dados);
        }
      }
      durou = Date.now() - desde;
    } catch { /* caiu a rede ou foi desligado */ } finally {
      aoVivoConectado = false;
      if (aoVivo === ctl) aoVivo = null;
      if (!ctl.signal.aborted && estado.token === token) {
        // Ligação que durou (o servidor renova de tempos em tempos) volta logo; falha seguida espera mais.
        esperaReconectar = durou > 60_000 ? 1000 : Math.min(esperaReconectar * 2, 60_000);
        reconectar = setTimeout(() => {
          reconectar = null;
          ligarAoVivo();
          // Pode ter mudado algo enquanto estava desligado.
          void sincronizarSeVelho(3000);
        }, esperaReconectar);
      }
    }
  })();
}

let iniciada = false;
/** Na abertura: liga a sincronia (abrir, voltar para o app, trocar de tela, mudanças e o aviso ao vivo). */
export function iniciarConta(a: Adaptador): void {
  adaptador = a;
  if (iniciada) return;
  iniciada = true;
  a.aoMudarLocal?.(() => agendar());
  const voltou = () => {
    if (document.visibilityState === 'hidden') return;
    esperaReconectar = 2000;
    ligarAoVivo();
    void sincronizarSeVelho(3000);
  };
  document.addEventListener('visibilitychange', () => {
    // Escondido: manda o que falta e solta a ligação (volta ao aparecer).
    if (document.visibilityState === 'hidden') { enviarAoSair(); desligarAoVivo(); }
    else voltou();
  });
  // TVs e apps: a janela volta ao foco sem a aba ter ficado escondida.
  window.addEventListener('focus', voltou);
  window.addEventListener('online', voltou);
  window.addEventListener('pagehide', enviarAoSair);
  // Outra aba entrou, saiu ou trocou de conta: esta recarrega (sessaoConfere) em vez de misturar.
  window.addEventListener('storage', (e) => { if (e.key === CHAVE || e.key === null) sessaoConfere(); });
  setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    void sincronizarSeVelho(aoVivoConectado ? PERIODICO_AO_VIVO : PERIODICO - 1000);
  }, PERIODICO);
  // Entrou ou saiu da conta: liga ou desliga o aviso ao vivo.
  ouvintes.add((e) => { if (e.token) ligarAoVivo(); else if (tokenAoVivo) desligarAoVivo(); });
  // Abriu o app: confere a conta na hora (as telas se atualizam quando chega).
  if (estado.token) { void sincronizar(); ligarAoVivo(); }
}

/* ───────────── Ovion: assinatura e painel ───────────── */

/** Chamada livre à API do servidor (painel do admin). Usa o token da sessão. */
export function chamarConta<T = unknown>(metodo: string, rota: string, corpo?: unknown): Promise<T> {
  return api(metodo, rota, corpo);
}

export interface AssinaturaOvion {
  id: number; status: string; situacao: string; vigente: boolean;
  inicioEm: number; expiraEm: number | null; diasRestantes: number | null;
  valorCentavos: number; telasExtras: number; telas: number | null;
  /** Perfis permitidos (plano + extras; null = sem limite) e os extras comprados. */
  perfis?: number | null; perfisExtras?: number;
  /** Teste grátis do primeiro acesso. */
  teste?: boolean;
  plano: {
    id: number; nome: string; maxAparelhos: number; duracaoDias: number; precoCentavos: number; valorTelaExtraCentavos?: number;
  } | null;
}
export interface ContaOvion {
  id: number; email: string; nome: string; papel: 'usuario' | 'admin' | 'superadmin'; ativo: boolean;
  liberado: boolean; assinatura: AssinaturaOvion | null;
  /** Sem assinatura paga, no plano grátis (com anúncios no meio do filme). */
  gratis?: boolean;
  /** Quantos perfis a conta pode ter (null = sem limite). */
  maxPerfis?: number | null;
  /** Sessão aberta pelo super admin ("entrar como"). */
  peloAdmin?: boolean;
}
export interface InfoDoServidor {
  cadastroAberto: boolean; codigoPorEmail: boolean; diasDeTeste: number; contato?: string;
  /** Chat com o suporte no app (no lugar do WhatsApp do administrador) e se o pagamento por Pix está configurado. */
  chat?: boolean; pix?: boolean;
  /** Plano grátis com intervalos comerciais ligado no servidor. */
  planoGratis?: boolean;
  /** Pix pelo Mercado Pago: o banco confirma sozinho, sem comprovante. */
  pixAutomatico?: boolean;
}

/* ───────────── pagamento por Pix ───────────── */

export interface PixGerado {
  planoId: number; planoNome: string; dias: number; valorCentavos: number;
  copiaECola: string; recebedor: string; chave: string; tipoChave: string; txid: string;
  /** Pix automático (Mercado Pago): o banco confirma e o acesso libera sozinho, sem comprovante. */
  automatico?: boolean; pagamentoId?: number; expiraEm?: number;
}
export interface PagamentoOvion {
  id: number; planoId: number | null; planoNome: string; valorCentavos: number; dias: number;
  status: 'enviado' | 'aprovado' | 'recusado' | 'aguardando' | 'expirado'; motivo: string; mensagem: string; criadoEm: number; decididoEm: number | null;
  comprovanteTipo: string; comprovanteNome: string;
}
/**
 * Renovação: o comprovante só entra quando faltam 2 dias ou menos para a assinatura paga vencer.
 * O servidor confere o mesmo número (DIAS_PARA_RENOVAR em backend/ovion/servicos.py).
 */
export const DIAS_PARA_RENOVAR = 2;
export interface PlanoPublico {
  id: number; nome: string; descricao: string; precoCentavos: number; duracaoDias: number;
  maxAparelhos?: number; maxPerfis?: number;
}

export async function planosPublicos(): Promise<PlanoPublico[]> {
  const j = await api('GET', '/v1/planos', undefined, null);
  return (j?.planos ?? []) as PlanoPublico[];
}
export function gerarPix(planoId?: number): Promise<PixGerado> {
  return api('GET', `/v1/pix${planoId ? `?planoId=${planoId}` : ''}`);
}
/** Pix automático: pergunta se já caiu (o servidor confere no banco e libera na hora). */
export function situacaoDoPix(pagamentoId: number): Promise<{ pagamento: PagamentoOvion; liberado: boolean }> {
  return api('GET', `/v1/pix/${pagamentoId}/situacao`);
}
export async function meusPagamentos(): Promise<PagamentoOvion[]> {
  const j = await api('GET', '/v1/pagamentos');
  return (j?.pagamentos ?? []) as PagamentoOvion[];
}
/** Manda o comprovante (base64, sem o prefixo data:) para o super admin aprovar. */
export async function mandarComprovante(d: { planoId?: number; arquivo: string; tipo: string; nome: string; mensagem?: string }): Promise<PagamentoOvion> {
  const j = await api('POST', '/v1/pagamentos', d);
  return j.pagamento as PagamentoOvion;
}

/** Quem está logado e se a assinatura libera o app (null sem sessão). */
export async function minhaConta(): Promise<ContaOvion | null> {
  if (!estado.token) return null;
  const j = await api('GET', '/v1/eu');
  const c = (j?.conta ?? null) as ContaOvion | null;
  if (c) definirLimitePerfis(c.maxPerfis);
  return c;
}

/** O que o servidor oferece na entrada (cadastro aberto, código por e-mail). */
export async function infoDoServidor(): Promise<InfoDoServidor> {
  try {
    const r = await fetch(CONTA_API + '/v1/info');
    if (r.ok) return await r.json();
  } catch { /* servidor fora: tela simples */ }
  return { cadastroAberto: false, codigoPorEmail: false, diasDeTeste: 0 };
}

/**
 * O super admin entra na conta do cliente com o token que o painel pediu. Os dados
 * deste navegador são guardados antes e voltam em `voltarAoAdmin` (ver ovion/entrarComo.ts).
 */
export function trocarParaSessao(token: string, email: string): void {
  ultimoEnviado = '';
  versaoRemota = 0;
  // A página vai para /home já com a conta do cliente: até lá, nada sincroniza daqui.
  trocandoDeConta = true;
  estado = { ...estado, token, email, sincronizadaEm: 0, erro: null };
  gravarSessao();
  marcarDono(email);
  mudar({});
}

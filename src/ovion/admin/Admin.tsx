/**
 * Painel do super admin (/admin): usuários (com assinatura e perfis dentro de cada um), planos, curtidas e acessos.
 * Conversa com o backend em Python por /api/admin/* usando a sessão da conta.
 */
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { EVENTO_CHAT, minhaConta, sair, type ContaOvion } from '../../conta/conta';
import { Mensagens } from './Mensagens';
import { useConta } from '../../conta/ContaOvion';
import { MarcaOvion } from '../Logo';
import { TelaEntrada } from '../Portao';
import { entrarComo } from '../entrarComo';
import { avatarUrl } from '../../perfis/perfis';
import { IconePolegar } from '../../components/Avaliar';
import {
  type RespErros, type AddonDoAdmin, type PainelAnuncios, type AjustesAnuncios, type AparelhoLembrado, type Estado2fa,
  adminApi, baixarComprovante, data, dataHora, deInputData, DIA, duracao, paraInputData, reais, tamanho,
  type Acesso, type AjustesPix, type PixTeste, type ControleProvedor, type PainelProvedores, type ProvedorVideo, type Saude, type ConfigWhatsApp, type WhatsApp, type Pagamento, type Assinatura, type Atualizacao, type Curtida, type CurtidasResumo, type CurtidasTitulo, type NotaCurtida, type PerfilCliente, type Plano, type Resumo, type Graficos, type DiaPainel, type Sessao, type Usuario, type UsoCliente, type Monitoramento, type PainelTelegram, type TelegramArquivoAdmin,
} from './api';
import './admin.css';
import stackPortainer from '../../../deploy/portainer-stack.yml?raw';
import { EsqueletoAdmin, EsqueletoBloco, EsqueletoLinhas } from '../../components/Esqueleto';
import { CalendarioRecebimentos } from './Calendario';
import { PortaoDoisFatores } from './DoisFatores';
import { Faisca, GraficoArea, GraficoBarras, NumeroAnimado, Rosca, Variacao } from './Graficos';
import { COR, ORDEM_CATEGORIAS } from './cores';

const VerPdf = lazy(() => import('./VerPdf'));

type Aba = 'painel' | 'monitoramento' | 'telegram' | 'mensagens' | 'usuarios' | 'pagamentos' | 'planos' | 'curtidas' | 'acessos' | 'erros' | 'anuncios' | 'whatsapp' | 'provedores' | 'addons';

const IC = {
  width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9,
  strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
};
const Icone = {
  painel: <svg {...IC}><rect x="3" y="3" width="7" height="9" rx="2" /><rect x="14" y="3" width="7" height="5" rx="2" /><rect x="14" y="12" width="7" height="9" rx="2" /><rect x="3" y="16" width="7" height="5" rx="2" /></svg>,
  monitoramento: <svg {...IC}><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>,
  telegram: <svg {...IC}><path d="m21 3-7.2 18-4.1-7.1L3 10.1 21 3Z" /><path d="m9.7 13.9 4.4-4.4" /></svg>,
  mensagens: <svg {...IC}><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.3 9.3 0 0 1-3.9-.8L3 20.5l1.4-4.3A8 8 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z" /></svg>,
  usuarios: <svg {...IC}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></svg>,
  pagamentos: <svg {...IC}><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 10h19M6.5 15h4" /></svg>,
  planos: <svg {...IC}><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" /><circle cx="7.5" cy="7.5" r="1.5" /></svg>,
  curtidas: <svg {...IC}><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3m0 11V11m0 11h10.3a2 2 0 0 0 2-1.7l1.4-9A2 2 0 0 0 18.7 9H14V5a3 3 0 0 0-3-3l-4 9" /></svg>,
  acessos: <svg {...IC}><path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z" /><path d="m9 12 2 2 4-4" /></svg>,
  whatsapp: <svg {...IC}><path d="M3.5 20.5 5 16a8.5 8.5 0 1 1 3.2 3.1z" /><path d="M9 9.2c0 3 2.6 5.8 5.8 5.8l1.2-1.4-2-1-1 .8a4.5 4.5 0 0 1-2.4-2.4l.8-1-1-2z" /></svg>,
  provedores: <svg {...IC}><rect x="3" y="4" width="18" height="6" rx="2" /><rect x="3" y="14" width="18" height="6" rx="2" /><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6" /></svg>,
  anuncios: <svg {...IC}><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></svg>,
  addons: <svg {...IC}><path d="M9 4.5a2 2 0 1 1 4 0V6h3.5A1.5 1.5 0 0 1 18 7.5V11h1.5a2 2 0 1 1 0 4H18v3.5a1.5 1.5 0 0 1-1.5 1.5H13v-1.5a2 2 0 1 0-4 0V20H5.5A1.5 1.5 0 0 1 4 18.5V15h1.5a2 2 0 1 0 0-4H4V7.5A1.5 1.5 0 0 1 5.5 6H9Z" /></svg>,
  erros: <svg {...IC}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></svg>,
  mais: <svg {...IC}><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>,
  app: <svg {...IC}><rect x="2" y="4" width="20" height="14" rx="2.5" /><path d="m10 8.5 4.5 2.5-4.5 2.5z" /><path d="M8 21h8" /></svg>,
  recolher: <svg {...IC}><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9 4v16M15.5 10 13.5 12l2 2" /></svg>,
  sair: <svg {...IC}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="m10 17-5-5 5-5M5 12h11" /></svg>,
  voltar: <svg {...IC}><path d="m15 18-6-6 6-6" /></svg>,
  seta: <svg {...IC}><path d="m9 18 6-6-6-6" /></svg>,
  entrarComo: <svg {...IC}><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="m9 17 5-5-5-5M14 12H3" /></svg>,
  pausar: <svg {...IC}><circle cx="12" cy="12" r="9" /><path d="M10 9v6M14 9v6" /></svg>,
  reativar: <svg {...IC}><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5 3.5-5 3.5z" /></svg>,
  apagar: <svg {...IC}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>,
};

/**
 * Caixa das tabelas: mostra a tabela só quando ela cabe inteira na largura (sem rolar para o lado).
 * Quando não cabe (iPad, notebook pequeno, celular, coluna estreita do resumo), cada linha vira uma ficha.
 */
function Rolagem({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const largura = useRef(-1);
  const medir = useCallback((forcar?: boolean) => {
    const el = ref.current;
    const t = el?.querySelector('table');
    if (!el || !t) return;
    const w = el.clientWidth;
    if (!forcar && w === largura.current) return;
    largura.current = w;
    el.classList.remove('empilhada');
    el.classList.add('medindo');
    const precisa = t.offsetWidth;
    el.classList.remove('medindo');
    el.classList.toggle('empilhada', precisa > w + 1);
  }, []);
  // A cada mudança dos dados confere de novo (uma linha nova pode ser mais larga).
  useLayoutEffect(() => { medir(true); });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => medir());
    ro.observe(el);
    void document.fonts?.ready.then(() => medir(true));
    return () => ro.disconnect();
  }, [medir]);
  return <div ref={ref} className="adm-rolagem">{children}</div>;
}

const ABAS: { id: Aba; nome: string; descricao: string; grupo: string; icone: ReactNode }[] = [
  { id: 'painel', nome: 'Painel', descricao: 'Números do negócio', grupo: 'Geral', icone: Icone.painel },
  { id: 'monitoramento', nome: 'Monitoramento', descricao: 'Saúde e desempenho do servidor', grupo: 'Geral', icone: Icone.monitoramento },
  { id: 'telegram', nome: 'Telegram', descricao: 'Arquivo e catálogo de mídia', grupo: 'Integrações', icone: Icone.telegram },
  { id: 'mensagens', nome: 'Mensagens', descricao: 'Chat com os clientes', grupo: 'Clientes', icone: Icone.mensagens },
  { id: 'usuarios', nome: 'Usuários', descricao: 'Contas e assinaturas', grupo: 'Clientes', icone: Icone.usuarios },
  { id: 'pagamentos', nome: 'Pagamentos', descricao: 'Mercado Pago e recebimentos', grupo: 'Clientes', icone: Icone.pagamentos },
  { id: 'planos', nome: 'Planos', descricao: 'Preços e telas', grupo: 'Clientes', icone: Icone.planos },
  { id: 'anuncios', nome: 'Anúncios', descricao: 'Plano grátis e intervalos', grupo: 'Clientes', icone: Icone.anuncios },
  { id: 'curtidas', nome: 'Curtidas', descricao: 'O que os clientes avaliaram', grupo: 'Clientes', icone: Icone.curtidas },
  { id: 'acessos', nome: 'Acessos', descricao: 'Logins e aparelhos', grupo: 'Segurança', icone: Icone.acessos },
  { id: 'erros', nome: 'Erros', descricao: 'Falhas nas TVs e no app', grupo: 'Segurança', icone: Icone.erros },
  { id: 'whatsapp', nome: 'WhatsApp', descricao: 'Avisos e liberar pelo celular', grupo: 'Integrações', icone: Icone.whatsapp },
  { id: 'provedores', nome: 'Provedores', descricao: 'Fontes de vídeo e servidores', grupo: 'Integrações', icone: Icone.provedores },
  { id: 'addons', nome: 'Addons', descricao: 'Complementos no padrão Stremio', grupo: 'Integrações', icone: Icone.addons },
];
const CHAVE_MENU = 'ovion-admin-menu-recolhido';
const GRUPOS = [...new Set(ABAS.map((a) => a.grupo))];
/** Celular: só as seções do dia a dia vão na barra de baixo; o resto fica no "Mais". */
const ABAS_BARRA = ABAS.filter((a) => a.id === 'painel' || a.id === 'mensagens' || a.id === 'usuarios' || a.id === 'pagamentos');
const ABAS_MAIS = ABAS.filter((a) => !ABAS_BARRA.includes(a));

/** Onde o painel está: `#usuarios/12` abre o usuário 12; `#usuarios?f=vencendo` filtra a lista. */
interface Rota { aba: Aba; usuario: number | null; filtro: string }
function lerRota(): Rota {
  const h = decodeURIComponent(location.hash.slice(1));
  const [caminho, qs = ''] = h.split('?');
  const [nome, id] = caminho.split('/');
  // A antiga aba Assinaturas agora vive dentro de cada usuário.
  const aba = nome === 'assinaturas' ? 'usuarios' : (ABAS.some((a) => a.id === nome) ? nome as Aba : 'painel');
  return { aba, usuario: id && /^\d+$/.test(id) ? Number(id) : null, filtro: new URLSearchParams(qs).get('f') ?? '' };
}
function hashDa(r: Partial<Rota> & { aba: Aba }): string {
  return `#${r.aba}${r.usuario ? `/${r.usuario}` : ''}${r.filtro ? `?f=${encodeURIComponent(r.filtro)}` : ''}`;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Não deu certo');

/* ───────────── avisos ───────────── */

let avisar: (texto: string, erro?: boolean) => void = () => {};

function Avisos() {
  const [lista, setLista] = useState<{ id: number; texto: string; erro: boolean }[]>([]);
  useEffect(() => {
    avisar = (texto, erro = false) => {
      const id = Date.now() + Math.random();
      setLista((l) => [...l, { id, texto, erro }]);
      setTimeout(() => setLista((l) => l.filter((x) => x.id !== id)), 3800);
    };
    return () => { avisar = () => {}; };
  }, []);
  return (
    <div className="adm-avisos" role="status" aria-live="polite">
      {lista.map((a) => <div key={a.id} className={`adm-aviso ${a.erro ? 'erro' : ''}`}>{a.texto}</div>)}
    </div>
  );
}

async function tentar<T>(f: () => Promise<T>, ok?: string): Promise<T | undefined> {
  try {
    const r = await f();
    if (ok) avisar(ok);
    return r;
  } catch (e) {
    avisar(msg(e), true);
    return undefined;
  }
}

/* ───────────── perguntas (no lugar do confirm/prompt do navegador) ─────────────
 * O confirm() e o prompt() nativos somem no app instalado na tela de início e em
 * alguns navegadores de celular: o botão parecia não fazer nada. Aqui a pergunta
 * é uma janela do próprio painel. */

interface Pergunta { titulo: string; texto?: string; ok?: string; perigo?: boolean; campo?: { rotulo: string; valor: string; numero?: boolean } }
let perguntar: (p: Pergunta) => Promise<string | null> = async (p) => {
  if (p.campo) return window.prompt(p.texto || p.titulo, p.campo.valor);
  return window.confirm(p.texto ? `${p.titulo}\n\n${p.texto}` : p.titulo) ? '' : null;
};
/** Sim ou não (true = confirmou). */
const confirmar = async (titulo: string, texto?: string, o: { ok?: string; perigo?: boolean } = {}) =>
  (await perguntar({ titulo, texto, ...o })) !== null;

function Perguntas() {
  const [atual, setAtual] = useState<(Pergunta & { responder: (v: string | null) => void }) | null>(null);
  const [valor, setValor] = useState('');
  useEffect(() => {
    const antes = perguntar;
    perguntar = (p) => new Promise((responder) => { setValor(p.campo?.valor ?? ''); setAtual({ ...p, responder }); });
    return () => { perguntar = antes; };
  }, []);
  if (!atual) return null;
  const fim = (v: string | null) => { atual.responder(v); setAtual(null); };
  return (
    <Modal titulo={atual.titulo} aoFechar={() => fim(null)} pequeno>
      <form className="adm-form" onSubmit={(e) => { e.preventDefault(); fim(atual.campo ? valor : ''); }}>
        {atual.texto && <p className="adm-pergunta-texto">{atual.texto}</p>}
        {atual.campo && (
          <Campo rotulo={atual.campo.rotulo}>
            <input autoFocus required inputMode={atual.campo.numero ? 'numeric' : undefined} type={atual.campo.numero ? 'number' : 'text'}
              min={atual.campo.numero ? 1 : undefined} value={valor} onChange={(e) => setValor(e.target.value)} />
          </Campo>
        )}
        <div className="adm-acoes">
          <button type="button" className="adm-secundario" onClick={() => fim(null)}>Voltar</button>
          <button className={`adm-primario ${atual.perigo ? 'perigo' : ''}`} autoFocus={!atual.campo}>{atual.ok ?? 'Confirmar'}</button>
        </div>
      </form>
    </Modal>
  );
}

/** O super admin entra na conta do cliente (os dados deste navegador voltam ao sair). */
async function entrarNoCliente(u: Usuario, admin: string): Promise<void> {
  const r = await tentar(() => adminApi.entrarComo(u.id));
  if (!r) return;
  try { await entrarComo(r.token, r.conta.email || u.email, admin); }
  catch (e) { avisar(msg(e), true); }
}

/** Telas ao mesmo tempo (plano + extras). */
function textoTelas(a: Assinatura | null | undefined): string {
  if (!a) return '—';
  if (a.telas === null) return 'Sem limite';
  return a.telasExtras ? `${a.telas} (${a.telasExtras} extra${a.telasExtras > 1 ? 's' : ''})` : String(a.telas);
}

/** Suspender (o cliente não entra nem assiste; os aparelhos saem na hora) e voltar. */
async function alternarSuspensao(u: Usuario): Promise<boolean> {
  if (u.ativo && !(await confirmar(`Suspender ${u.nome || u.email}?`, 'Os aparelhos saem na hora e a pessoa não consegue entrar até você reativar.', { ok: 'Suspender', perigo: true }))) return false;
  return !!(await tentar(() => adminApi.editarUsuario(u.id, { ativo: !u.ativo }), u.ativo ? 'Cliente suspenso' : 'Cliente reativado'));
}

/** Apagar o cliente e todo o histórico dele (pede confirmação). */
async function apagarCliente(u: Usuario): Promise<boolean> {
  if (!(await confirmar(`Apagar ${u.papel === 'superadmin' ? 'o super admin ' : ''}${u.nome || u.email}?`, `${u.email}: a conta, as assinaturas, os perfis e o histórico somem. Isso não tem volta.`, { ok: 'Apagar', perigo: true }))) return false;
  return !!(await tentar(() => adminApi.apagarUsuario(u.id), 'Cliente apagado'));
}

/* ───────────── peças ───────────── */

/* Janelas abertas, da de baixo para a de cima: o Esc fecha só a de cima e a
 * página atrás fica parada enquanto houver alguma aberta. */
const pilha: number[] = [];
let travaY = 0;

/** Trava a rolagem da página atrás da janela (no iPhone o overflow sozinho não segura). */
function travarRolagem(travar: boolean) {
  const b = document.body, h = document.documentElement;
  if (travar) {
    travaY = window.scrollY;
    h.classList.add('adm-travado');
    Object.assign(b.style, { position: 'fixed', top: `-${travaY}px`, left: '0', right: '0', width: '100%' });
  } else {
    h.classList.remove('adm-travado');
    Object.assign(b.style, { position: '', top: '', left: '', right: '', width: '' });
    window.scrollTo(0, travaY);
  }
}

function Modal({ titulo, aoFechar, children, largo, pequeno }: { titulo: string; aoFechar: () => void; children: ReactNode; largo?: boolean; pequeno?: boolean }) {
  const [id] = useState(() => Date.now() + Math.random());
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    pilha.push(id);
    if (pilha.length === 1) travarRolagem(true);
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape' && pilha[pilha.length - 1] === id) fechar.current(); };
    window.addEventListener('keydown', tecla);
    return () => {
      window.removeEventListener('keydown', tecla);
      const i = pilha.indexOf(id);
      if (i >= 0) pilha.splice(i, 1);
      if (pilha.length === 0) travarRolagem(false);
    };
  }, [id]);
  // Vai direto para a raiz do painel: dentro de um bloco animado a janela
  // ficaria presa a ele (cortada e fora do lugar no celular).
  const destino = document.querySelector('.adm') ?? document.body;
  return createPortal(
    <div className="adm-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div className={`adm-modal ${largo ? 'largo' : ''} ${pequeno ? 'pequeno' : ''}`} role="dialog" aria-modal="true" aria-label={titulo}>
        <header><h2>{titulo}</h2><button type="button" className="adm-x" onClick={aoFechar} aria-label="Fechar">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button></header>
        <div className="adm-modal-corpo">{children}</div>
      </div>
    </div>,
    destino,
  );
}

function Selo({ s }: { s: Assinatura | null | undefined }) {
  if (!s) return <span className="adm-selo cinza">Sem assinatura</span>;
  if (s.teste) {
    return s.situacao === 'ativa' ? <span className="adm-selo amarelo">Em teste grátis</span> : <span className="adm-selo vermelho">Teste acabou</span>;
  }
  const cor = { ativa: 'verde', vencida: 'vermelho', suspensa: 'amarelo', cancelada: 'cinza', agendada: 'azul' }[s.situacao];
  const texto = { ativa: 'Ativa', vencida: 'Vencida', suspensa: 'Suspensa', cancelada: 'Cancelada', agendada: 'Agendada' }[s.situacao];
  return <span className={`adm-selo ${cor}`}>{texto}</span>;
}

function Papel({ p }: { p: Usuario['papel'] }) {
  // "admin" não existe mais: quem não é super admin é usuário.
  return p === 'superadmin' ? <span className="adm-selo roxo">Super admin</span> : null;
}

function Vencimento({ a }: { a: Assinatura | null | undefined }) {
  if (!a) return <>—</>;
  if (a.expiraEm === null) return <>Vitalícia</>;
  return (
    <span>
      {data(a.expiraEm)}
      {a.vigente && a.diasRestantes !== null && (
        <small className={a.diasRestantes <= 7 ? 'adm-alerta' : 'adm-fraco'}><span className="adm-sep"> · </span>{a.diasRestantes} {a.diasRestantes === 1 ? 'dia' : 'dias'}</small>
      )}
    </span>
  );
}

/** Rótulo + campo. `grupo`: vários botões dentro (um <label> mandaria o toque no rótulo para o primeiro botão). */
function Campo({ rotulo, children, grupo }: { rotulo: string; children: ReactNode; grupo?: boolean }) {
  if (grupo) return <div className="adm-campo" role="group" aria-label={rotulo}><span>{rotulo}</span>{children}</div>;
  return <label className="adm-campo"><span>{rotulo}</span>{children}</label>;
}

function Vazio({ texto }: { texto: string }) {
  return <div className="adm-vazio">{texto}</div>;
}

/* ───────────── painel ───────────── */

type IrPara = (r: Partial<Rota> & { aba: Aba }) => void;

const PERIODOS = [7, 30, 90] as const;
/** Valores curtos para o eixo Y: R$ 1,2 mil, 3,5 GB, 12h. */
const reaisCurto = (c: number) => {
  const v = c / 100;
  return v >= 1000 ? `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : `R$ ${v.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
};
const horas = (s: number) => (s >= 3600 ? `${(s / 3600).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h` : `${Math.round(s / 60)} min`);
const inteiro = (v: number) => Math.round(v).toLocaleString('pt-BR');

function CabecaBloco({ titulo, sub, children }: { titulo: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="adm-bloco-cabeca">
      <div><h3>{titulo}</h3>{sub && <p>{sub}</p>}</div>
      {children}
    </div>
  );
}

function Painel({ r, irPara }: { r: Resumo | null; irPara: IrPara }) {
  const [dias, setDias] = useState<number>(() => Number(localStorage.getItem('ovion.admin.painel.dias')) || 30);
  const [g, setG] = useState<Graficos | null>(null);
  useEffect(() => {
    localStorage.setItem('ovion.admin.painel.dias', String(dias));
    let vivo = true;
    void tentar(() => adminApi.graficos(dias)).then((x) => vivo && x && setG(x));
    return () => { vivo = false; };
  }, [dias, r]);

  if (!r) return <EsqueletoAdmin rotulo="Carregando o painel" />;
  const periodo = `${dias} dias`;
  const serie = (f: (d: DiaPainel) => number) => g?.porDia.map(f) ?? [];
  const pontos = (...f: ((d: DiaPainel) => number)[]) => g?.porDia.map((d) => ({ dia: d.dia, valores: f.map((x) => x(d)) })) ?? [];
  const pagos = r.assinaturasAtivas - (g?.porPlano.find((p) => p.nome === 'Teste grátis')?.quantidade ?? 0);
  const pctAtivos = r.usuarios ? Math.min(100, Math.round((r.assinaturasAtivas / r.usuarios) * 100)) : 0;
  const partes = (() => {
    const lista = g?.porPlano ?? [];
    const cabe = lista.slice(0, ORDEM_CATEGORIAS.length);
    const resto = lista.slice(ORDEM_CATEGORIAS.length).reduce((t, p) => t + p.quantidade, 0);
    return [...cabe.map((p, i) => ({ nome: p.nome, valor: p.quantidade, cor: ORDEM_CATEGORIAS[i] })),
      ...(resto ? [{ nome: 'Outros', valor: resto, cor: '#6b7394' }] : [])];
  })();
  const pequenos: { rotulo: string; valor: ReactNode; ir: Partial<Rota> & { aba: Aba }; alerta?: boolean; dica?: string }[] = [
    { rotulo: 'Vencem em 7 dias', valor: r.vencendoEm7Dias, ir: { aba: 'usuarios', filtro: 'vencendo' }, alerta: r.vencendoEm7Dias > 0 },
    { rotulo: 'Sem assinatura', valor: r.semAssinatura, ir: { aba: 'usuarios', filtro: 'sem-assinatura' } },
    { rotulo: 'Logins em 24 h', valor: r.logins24h, ir: { aba: 'acessos' } },
    { rotulo: 'Falhas em 24 h', valor: r.falhas24h, ir: { aba: 'acessos', filtro: 'falhas' }, alerta: r.falhas24h > 10 },
    ...(r.uso30Dias ? [{ rotulo: 'Uso em 30 dias', valor: tamanho(r.uso30Dias.bytes), ir: { aba: 'usuarios' as Aba },
      dica: `${duracao(r.uso30Dias.segundos)} assistidas` }] : []),
  ];

  return (
    <div className="adm-painel">
      {(!!r.chatNaoLidas || !!r.pagamentosPendentes) && (
        <div className="adm-avisos-topo">
          {!!r.pagamentosPendentes && (
            <button className="adm-aviso-topo" onClick={() => irPara({ aba: 'pagamentos' })}>
              <span className="adm-aviso-ponto" /><strong>{r.pagamentosPendentes}</strong> {r.pagamentosPendentes === 1 ? 'comprovante de Pix para aprovar' : 'comprovantes de Pix para aprovar'}<span className="adm-aviso-ir">Ver →</span>
            </button>
          )}
          {!!r.chatNaoLidas && (
            <button className="adm-aviso-topo" onClick={() => irPara({ aba: 'mensagens' })}>
              <span className="adm-aviso-ponto" /><strong>{r.chatNaoLidas}</strong> {r.chatNaoLidas === 1 ? 'mensagem de cliente sem resposta' : 'mensagens de clientes sem resposta'}<span className="adm-aviso-ir">Responder →</span>
            </button>
          )}
        </div>
      )}

      <div className="adm-painel-barra">
        <p>Números de hoje e dos últimos <b>{periodo}</b>, comparados com o período anterior.</p>
        <div className="adm-segmento" role="group" aria-label="Período dos gráficos">
          {PERIODOS.map((p) => <button key={p} className={dias === p ? 'ativo' : ''} aria-pressed={dias === p} onClick={() => setDias(p)}>{p} dias</button>)}
        </div>
      </div>

      <div className="adm-destaques">
        <button className="adm-destaque principal" onClick={() => irPara({ aba: 'pagamentos' })}>
          <span>Recebido em {periodo}</span>
          <strong>{g ? <NumeroAnimado valor={g.totais.receitaCentavos} formatar={(v) => reais(Math.round(v))} /> : '—'}</strong>
          {g ? <Variacao atual={g.totais.receitaCentavos} anterior={g.anterior.receitaCentavos} periodo={periodo} /> : <small>&nbsp;</small>}
          <Faisca valores={serie((d) => d.receitaCentavos)} />
        </button>
        <button className="adm-destaque" onClick={() => irPara({ aba: 'planos' })}>
          <span>Receita mensal estimada</span>
          <strong><NumeroAnimado valor={r.receitaMensalCentavos} formatar={(v) => reais(Math.round(v))} /></strong>
          <small>pelas {pagos} {pagos === 1 ? 'assinatura paga' : 'assinaturas pagas'} vigentes</small>
          <small className="adm-destaque-pe">Por ano: <b>{reais(r.receitaMensalCentavos * 12)}</b></small>
        </button>
        <button className="adm-destaque" onClick={() => irPara({ aba: 'usuarios', filtro: 'ativos' })}>
          <span>Assinaturas ativas</span>
          <strong><NumeroAnimado valor={r.assinaturasAtivas} /><em> / {r.usuarios}</em></strong>
          <small>{pctAtivos}% dos clientes com acesso liberado</small>
          <div className="adm-medidor" aria-hidden="true"><i style={{ width: `${pctAtivos}%` }} /></div>
        </button>
        <button className="adm-destaque" onClick={() => irPara({ aba: 'usuarios' })}>
          <span>Novos clientes em {periodo}</span>
          <strong>{g ? <NumeroAnimado valor={g.totais.novos} /> : '—'}</strong>
          {g ? <Variacao atual={g.totais.novos} anterior={g.anterior.novos} periodo={periodo} /> : <small>&nbsp;</small>}
          <Faisca valores={serie((d) => d.novos)} cor={COR.azul} />
        </button>
        <button className="adm-destaque" onClick={() => irPara({ aba: 'acessos', filtro: 'sessoes' })}>
          <span>Online agora</span>
          <strong className="adm-ao-vivo"><i className={r.online ? 'vivo' : ''} /><NumeroAnimado valor={r.online} /></strong>
          <small>{r.online === 1 ? 'cliente usando' : 'clientes usando'} nos últimos 15 min</small>
          <small className="adm-destaque-pe">{r.usuarios} clientes no total</small>
        </button>
      </div>

      <div className="adm-chips">
        {pequenos.map((c) => (
          <button key={c.rotulo} className={`adm-chip-num ${c.alerta ? 'alerta' : ''}`} onClick={() => irPara(c.ir)}>
            <span>{c.rotulo}</span><strong>{c.valor}</strong>{c.dica && <small>{c.dica}</small>}
          </button>
        ))}
      </div>

      {!g ? <div className="adm-graficos"><EsqueletoBloco /><EsqueletoBloco /></div> : (
        <div className="adm-graficos">
          <section className="adm-bloco largo">
            <CabecaBloco titulo="Receita por dia" sub={<>{reais(g.totais.receitaCentavos)} em {g.totais.pagamentos} {g.totais.pagamentos === 1 ? 'Pix aprovado' : 'Pix aprovados'}</>} />
            <GraficoBarras rotulo="Receita por dia" pontos={pontos((d) => d.receitaCentavos)} series={[{ nome: 'Receita', cor: COR.acento }]}
              formatar={reais} formatarEixo={reaisCurto} altura={250}
              extra={(i) => <span className="adm-fraco">{g.porDia[i].pagamentos} {g.porDia[i].pagamentos === 1 ? 'pagamento' : 'pagamentos'}</span>} />
          </section>
          <section className="adm-bloco">
            <CabecaBloco titulo="Assinaturas por plano" sub="Vigentes hoje" />
            {partes.length === 0 ? <Vazio texto="Nenhuma assinatura vigente." /> : <Rosca partes={partes} rotuloTotal="ativas" />}
          </section>
          <section className="adm-bloco">
            <CabecaBloco titulo="Entradas no app" sub={`${inteiro(g.totais.logins)} logins e ${inteiro(g.totais.falhas)} falhas`}>
              <Variacao atual={g.totais.logins} anterior={g.anterior.logins} periodo={periodo} />
            </CabecaBloco>
            <GraficoBarras rotulo="Logins e falhas por dia" pontos={pontos((d) => d.logins, (d) => d.falhas)}
              series={[{ nome: 'Logins', cor: COR.azul }, { nome: 'Falhas', cor: COR.vermelho }]} formatar={inteiro} />
          </section>
          <section className="adm-bloco">
            <CabecaBloco titulo="Tempo assistido" sub={`${duracao(g.totais.segundos)} · ${tamanho(g.totais.bytes)} pelo servidor`}>
              <Variacao atual={g.totais.segundos} anterior={g.anterior.segundos} periodo={periodo} />
            </CabecaBloco>
            <GraficoArea rotulo="Tempo assistido por dia" pontos={pontos((d) => d.segundos)} series={[{ nome: 'Assistido', cor: COR.violeta }]}
              formatar={duracao} formatarEixo={horas} extra={(i) => <span className="adm-fraco">{tamanho(g.porDia[i].bytes)} de dados</span>} />
          </section>
          <section className="adm-bloco">
            <CabecaBloco titulo="Vencimentos" sub="Próximos 14 dias: hora de lembrar a renovação">
              <button className="adm-link" onClick={() => irPara({ aba: 'pagamentos' })}>Calendário →</button>
            </CabecaBloco>
            <GraficoBarras rotulo="Assinaturas que vencem por dia" pontos={g.vencimentos.map((v) => ({ dia: v.dia, valores: [v.quantidade] }))}
              series={[{ nome: 'Vencem', cor: COR.amarelo }]} formatar={inteiro} altura={180} />
          </section>
        </div>
      )}

      <div className="adm-duas">
        <section className="adm-bloco">
          <CabecaBloco titulo="Vencendo nos próximos 7 dias">
            {r.vencendo.length > 0 && <button className="adm-link" onClick={() => irPara({ aba: 'usuarios', filtro: 'vencendo' })}>Ver todos →</button>}
          </CabecaBloco>
          {r.vencendo.length === 0 ? <Vazio texto="Nenhuma assinatura vencendo." /> : (
            <ul className="adm-lista">
              {r.vencendo.map((a) => (
                <li key={a.id}><button onClick={() => irPara({ aba: 'usuarios', usuario: a.usuarioId })}>
                  <span className="adm-avatar">{(a.nome || a.email || '?').charAt(0).toUpperCase()}</span>
                  <span className="adm-lista-texto"><strong>{a.nome || a.email}</strong><small>{a.plano?.nome ?? 'Personalizada'}</small></span>
                  <span className="adm-lista-fim"><Vencimento a={a} /></span>
                </button></li>
              ))}
            </ul>
          )}
        </section>
        <section className="adm-bloco">
          <CabecaBloco titulo="Últimos acessos">
            <button className="adm-link" onClick={() => irPara({ aba: 'acessos' })}>Ver todos →</button>
          </CabecaBloco>
          {r.ultimosAcessos.length === 0 ? <Vazio texto="Ninguém entrou ainda." /> : (
            <ul className="adm-lista">
              {r.ultimosAcessos.map((a) => (
                <li key={a.id}><button disabled={!a.usuarioId} onClick={() => a.usuarioId && irPara({ aba: 'usuarios', usuario: a.usuarioId })}>
                  <span className={`adm-ponto ${a.sucesso ? 'ok' : 'erro'}`} aria-hidden="true" />
                  <span className="adm-lista-texto"><strong>{a.email || '—'}</strong><small>{dataHora(a.em)} · {aparelhoCurto(a.agente, a.aparelho)}</small></span>
                  <span className="adm-lista-fim">{a.sucesso ? <span className="adm-selo verde">Entrou</span> : <span className="adm-selo vermelho">{MOTIVOS[a.motivo] ?? 'Recusado'}</span>}</span>
                </button></li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/* ───────────── usuários ───────────── */

const FILTROS: [string, string][] = [
  ['', 'Todos'], ['ativos', 'Liberados'], ['teste', 'Em teste'], ['vencendo', 'Vencendo'], ['sem-assinatura', 'Sem acesso'],
  ['bloqueados', 'Suspensos'], ['superadmin', 'Super admin'],
];

function Usuarios({ planos, filtro, aoFiltrar, abrir }: { planos: Plano[]; filtro: string; aoFiltrar: (f: string) => void; abrir: (id: number) => void }) {
  const eu = useConta();
  const [lista, setLista] = useState<Usuario[] | null>(null);
  const [busca, setBusca] = useState('');
  const [novo, setNovo] = useState(false);

  const carregar = useCallback(() => {
    void tentar(() => adminApi.usuarios(busca, filtro)).then((r) => r && setLista(r.usuarios));
  }, [busca, filtro]);
  useEffect(() => { const t = setTimeout(carregar, 250); return () => clearTimeout(t); }, [carregar]);

  return (
    <>
      <div className="adm-barra">
        <input className="adm-busca" placeholder="Buscar por nome, e-mail ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="adm-filtros">
          {FILTROS.map(([v, n]) => (
            <button key={v} className={filtro === v ? 'ativo' : ''} onClick={() => aoFiltrar(v)}>{n}</button>
          ))}
        </div>
        <button className="adm-primario" onClick={() => setNovo(true)}>+ Novo usuário</button>
      </div>
      {!lista ? <EsqueletoLinhas linhas={6} /> : lista.length === 0 ? <Vazio texto="Nenhum usuário encontrado." /> : (
        <Rolagem>
          <table className="adm-tabela clicavel">
            <thead><tr><th>Usuário</th><th>Assinatura</th><th>Vence</th><th>Último acesso</th><th title="Dados que passaram pelo servidor nos últimos 30 dias">Uso 30 dias</th><th /></tr></thead>
            <tbody>
              {lista.map((u) => (
                <tr key={u.id} onClick={() => abrir(u.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && abrir(u.id)}>
                  <td>
                    <div className="adm-pessoa">
                      <span className="adm-avatar">{(u.nome || u.email).charAt(0).toUpperCase()}</span>
                      <div><strong>{u.nome || u.email.split('@')[0]}</strong> <Papel p={u.papel} />{!u.ativo && <span className="adm-selo vermelho">Suspenso</span>}
                        <small className="adm-fraco" title={u.email}>{u.email}</small></div>
                    </div>
                  </td>
                  <td data-rotulo="Assinatura">
                    {u.papel === 'usuario' ? <Selo s={u.assinatura} /> : <span className="adm-fraco">Livre</span>}
                    {u.papel === 'usuario' && u.assinatura && (
                      <small className="adm-fraco adm-curto" title={u.assinatura.plano?.nome ?? 'Personalizada'}>{u.assinatura.plano?.nome ?? 'Personalizada'} · {u.assinatura.telas ? `${u.assinatura.telas} tela${u.assinatura.telas === 1 ? '' : 's'}` : 'telas livres'}</small>
                    )}
                  </td>
                  <td data-rotulo="Vence"><Vencimento a={u.assinatura} /></td>
                  <td data-rotulo="Último acesso">{dataHora(u.ultimoAcessoEm)}<small className="adm-fraco">{u.sessoes} conectado{u.sessoes === 1 ? '' : 's'}</small></td>
                  <td data-rotulo="Uso 30 dias">{u.trafego30Dias ? tamanho(u.trafego30Dias) : '—'}</td>
                  <td className="adm-acoes-celula"><div className="adm-botoes adm-botoes-icone">
                    {u.papel === 'usuario' && (
                      <button className="adm-entrar" title="Entrar como: abrir o app logado como este cliente" aria-label="Entrar como este cliente"
                        onClick={(e) => { e.stopPropagation(); void entrarNoCliente(u, eu.email ?? ''); }}>{Icone.entrarComo}<span>Entrar como</span></button>
                    )}
                    {u.papel === 'usuario' && (
                      <button title={u.ativo ? 'Suspender o acesso deste cliente' : 'Reativar este cliente'} aria-label={u.ativo ? 'Suspender' : 'Reativar'}
                        onClick={(e) => { e.stopPropagation(); void alternarSuspensao(u).then((ok) => ok && carregar()); }}>
                        {u.ativo ? Icone.pausar : Icone.reativar}<span>{u.ativo ? 'Suspender' : 'Reativar'}</span></button>
                    )}
                    {u.email !== eu.email && (
                      <button className="perigo" title={u.papel === 'superadmin' ? 'Apagar este super admin' : 'Apagar este cliente'} aria-label="Apagar"
                        onClick={(e) => { e.stopPropagation(); void apagarCliente(u).then((ok) => ok && carregar()); }}>{Icone.apagar}<span>Apagar</span></button>
                    )}
                    <span className="adm-seta" aria-hidden="true">{Icone.seta}</span>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      )}
      {novo && <NovoUsuario planos={planos} aoFechar={() => setNovo(false)} aoCriar={(id) => { setNovo(false); abrir(id); }} />}
    </>
  );
}

function NovoUsuario({ planos, aoFechar, aoCriar }: { planos: Plano[]; aoFechar: () => void; aoCriar: (id: number) => void }) {
  const [f, setF] = useState({ nome: '', email: '', senha: '', telefone: '', papel: 'usuario', planoId: '', dias: '', extras: '0', perfis: '0' });
  const [ocupado, setOcupado] = useState(false);
  const plano = planos.find((p) => String(p.id) === f.planoId);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (f.papel === 'superadmin' && !(await confirmar('Criar um super admin?', `${f.email} vai ter acesso total ao painel, igual a você.`, { ok: 'Criar super admin' }))) return;
    setOcupado(true);
    const r = await tentar(() => adminApi.criarUsuario({
      nome: f.nome, email: f.email, senha: f.senha, telefone: f.telefone, papel: f.papel,
      planoId: f.planoId ? Number(f.planoId) : null, dias: f.dias ? Number(f.dias) : null, telasExtras: Number(f.extras) || 0,
      perfisExtras: Number(f.perfis) || 0,
    }), 'Usuário criado');
    setOcupado(false);
    if (r) aoCriar(r.usuario.id);
  };
  const gerar = () => setF({ ...f, senha: Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('') });
  return (
    <Modal titulo="Novo usuário" aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={enviar}>
        <Campo rotulo="Nome"><input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Campo>
        <Campo rotulo="E-mail (login)"><input type="email" required autoComplete="off" autoCapitalize="none" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Campo>
        <Campo rotulo="Senha (mín. 8)" grupo>
          <div className="adm-junto"><input required minLength={8} autoComplete="new-password" aria-label="Senha" value={f.senha} onChange={(e) => setF({ ...f, senha: e.target.value })} />
            <button type="button" className="adm-secundario" onClick={gerar}>Gerar</button></div>
        </Campo>
        <Campo rotulo="Telefone / WhatsApp"><input inputMode="tel" value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })} /></Campo>
        <EscolhaPapel valor={f.papel} aoMudar={(papel) => setF({ ...f, papel })} />
        {f.papel === 'usuario' && (
          <div className="adm-linha">
            <Campo rotulo="Já com assinatura">
              <select value={f.planoId} onChange={(e) => setF({ ...f, planoId: e.target.value, dias: '' })}>
                <option value="">Sem assinatura por enquanto</option>
                {planos.filter((p) => p.ativo).map((p) => <option key={p.id} value={p.id}>{p.nome} · {reais(p.precoCentavos)}</option>)}
              </select>
            </Campo>
            {plano && <Campo rotulo="Dias"><input type="number" min={1} placeholder={String(plano.duracaoDias)} value={f.dias} onChange={(e) => setF({ ...f, dias: e.target.value })} /></Campo>}
          </div>
        )}
        {f.papel === 'usuario' && plano && (
          <Extras plano={plano} telas={f.extras} perfis={f.perfis} aoMudarTelas={(v) => setF({ ...f, extras: v })} aoMudarPerfis={(v) => setF({ ...f, perfis: v })} />
        )}
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button>
          <button className="adm-primario" disabled={ocupado}>{ocupado ? 'Criando…' : 'Criar usuário'}</button></div>
      </form>
    </Modal>
  );
}

/** Só dois papéis: usuário (cliente) ou super admin. */
function EscolhaPapel({ valor, aoMudar, travado }: { valor: string; aoMudar: (v: string) => void; travado?: boolean }) {
  const opcoes: [string, string, string][] = [
    ['usuario', 'Usuário', 'Cliente: assiste conforme a assinatura'],
    ['superadmin', 'Super admin', 'Acesso total a este painel'],
  ];
  return (
    <div className="adm-campo" role="radiogroup" aria-label="Papel">
      <span>Papel</span>
      <div className="adm-papeis">
        {opcoes.map(([v, n, d]) => (
          <button key={v} type="button" role="radio" aria-checked={valor === v} disabled={travado}
            className={valor === v ? 'ativo' : ''} onClick={() => aoMudar(v)}>
            <strong>{n}</strong><small>{d}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ───────────── um usuário, por inteiro ───────────── */

type AbaUsuario = 'resumo' | 'uso' | 'assinatura' | 'perfis' | 'aparelhos' | 'acessos' | 'dados';
type DetalheApi = Awaited<ReturnType<typeof adminApi.usuario>>;

function DetalheUsuario({ id, planos, aoVoltar }: { id: number; planos: Plano[]; aoVoltar: () => void }) {
  const eu = useConta();
  const [d, setD] = useState<DetalheApi | null>(null);
  const [erro, setErro] = useState(false);
  const [aba, setAba] = useState<AbaUsuario>('resumo');
  const [novaAss, setNovaAss] = useState(false);

  const carregar = useCallback(() => {
    void tentar(() => adminApi.usuario(id)).then((r) => { if (r) setD(r); else setErro(true); });
  }, [id]);
  useEffect(carregar, [carregar]);

  const voltar = <button className="adm-voltar" onClick={aoVoltar}>{Icone.voltar}<span>Usuários</span></button>;
  if (!d) return <>{voltar}{erro ? <Vazio texto="Não consegui abrir este usuário." /> : <EsqueletoLinhas linhas={6} />}</>;

  const u = d.usuario;
  const cliente = u.papel === 'usuario';
  const a = u.assinatura;
  const criados = d.perfis.filter((p) => !p.principal).length;
  const abas: [AbaUsuario, string][] = [
    ['resumo', 'Resumo'],
    ...(d.uso ? [['uso', 'Uso'] as [AbaUsuario, string]] : []),
    ...(cliente ? [['assinatura', `Assinatura${d.assinaturas.length ? ` (${d.assinaturas.length})` : ''}`] as [AbaUsuario, string]] : []),
    ['perfis', `Perfis (${d.perfis.length})`],
    ['aparelhos', `Aparelhos (${d.sessoes.length})`],
    ['acessos', 'Acessos'],
    ['dados', 'Dados da conta'],
  ];

  return (
    <div className="adm-usuario">
      {voltar}
      <header className="adm-heroi">
        <span className="adm-avatar grande">{(u.nome || u.email).charAt(0).toUpperCase()}</span>
        <div className="adm-heroi-texto">
          <h2>{u.nome || u.email.split('@')[0]}</h2>
          <p>{u.email}{u.telefone ? ` · ${u.telefone}` : ''}</p>
          <div className="adm-heroi-selos">
            {cliente ? <Selo s={a} /> : <Papel p={u.papel} />}
            {!u.ativo && <span className="adm-selo vermelho">Suspenso</span>}
            {u.liberado && cliente && <span className="adm-selo azul">Pode assistir</span>}
            <span className="adm-fraco">Cliente desde {data(u.criadoEm)}</span>
          </div>
        </div>
        {cliente && (
          <div className="adm-heroi-acoes">
            <a className="adm-secundario adm-link-botao" href={`#mensagens/${u.id}`}>Mensagem</a>
            <button className="adm-entrar" onClick={() => void entrarNoCliente(u, eu.email ?? '')} title="Abre o app na conta dele; seus dados daqui voltam quando você sair">
              Entrar como {u.nome?.split(' ')[0] || 'cliente'}
            </button>
            <button className="adm-secundario" onClick={() => void alternarSuspensao(u).then((ok) => ok && carregar())}>
              {u.ativo ? 'Suspender' : 'Reativar'}
            </button>
            <button className="adm-perigo" onClick={() => void apagarCliente(u).then((ok) => ok && aoVoltar())}>Apagar cliente</button>
          </div>
        )}
        {!cliente && u.email !== eu.email && (
          <div className="adm-heroi-acoes">
            <button className="adm-perigo" onClick={() => void apagarCliente(u).then((ok) => ok && aoVoltar())}>Apagar super admin</button>
          </div>
        )}
      </header>

      <div className="adm-kpis">
        {cliente && <div className="adm-kpi"><span>Plano</span><strong>{a?.plano?.nome ?? (a ? 'Personalizada' : '—')}</strong><small>{a?.teste ? 'Teste grátis, sem cobrança' : a ? reais(a.valorCentavos) : 'Sem assinatura'}</small></div>}
        {cliente && <div className="adm-kpi"><span>Vence</span><strong><Vencimento a={a} /></strong><small>{a ? `desde ${data(a.inicioEm)}` : '—'}</small></div>}
        {cliente && <div className="adm-kpi"><span>Telas ao mesmo tempo</span><strong>{textoTelas(a)}</strong><small>{d.sessoes.filter((s) => s.assistindo).length} assistindo · {u.sessoes} conectada{u.sessoes === 1 ? '' : 's'}</small></div>}
        <div className="adm-kpi"><span>Perfis</span><strong>{d.perfis.length || 1}{cliente && a?.perfis ? ` de ${a.perfis}` : ''}</strong><small>{criados ? `principal + ${criados} criado${criados > 1 ? 's' : ''}` : 'só o principal'}{a?.perfisExtras ? ` · ${a.perfisExtras} extra${a.perfisExtras > 1 ? 's' : ''}` : ''}</small></div>
        {d.uso && (
          <button className="adm-kpi clicavel" onClick={() => setAba('uso')} title="Ver o uso detalhado">
            <span>Uso em 30 dias</span><strong>{tamanho(d.uso.trafego.dias30)}</strong>
            <small>{duracao(d.uso.assistido.dias30)} assistidas · {tamanho(d.uso.armazenamento.totalBytes)} guardados</small>
          </button>
        )}
        <div className="adm-kpi"><span>Último acesso</span><strong>{dataHora(u.ultimoAcessoEm)}</strong><small>{d.acessos.length} acesso{d.acessos.length === 1 ? '' : 's'} registrado{d.acessos.length === 1 ? '' : 's'}</small></div>
      </div>

      <div className="adm-subabas" role="tablist">
        {abas.map(([v, n]) => (
          <button key={v} role="tab" aria-selected={aba === v} className={aba === v ? 'ativo' : ''} onClick={() => setAba(v)}>{n}</button>
        ))}
      </div>

      {aba === 'resumo' && (
        <div className="adm-duas">
          {cliente && (
            <section className="adm-bloco">
              <h3>Assinatura atual</h3>
              {a ? <CartaoAssinaturaAdm a={a} aoMudar={carregar} /> : <Vazio texto="Sem assinatura." />}
              <button className="adm-primario pequeno topo" onClick={() => setNovaAss(true)}>+ Nova assinatura</button>
            </section>
          )}
          <section className="adm-bloco">
            <h3>Perfis criados</h3>
            <ListaPerfis perfis={d.perfis} compacta />
            {d.perfis.length > 0 && <button className="adm-link" onClick={() => setAba('perfis')}>Ver o que cada um assiste</button>}
          </section>
          <section className="adm-bloco">
            <h3>Aparelhos conectados</h3>
            <TabelaSessoes lista={d.sessoes.slice(0, 4)} aoMudar={carregar} />
          </section>
          <section className="adm-bloco">
            <h3>Últimos acessos</h3>
            {d.acessos.length === 0 ? <Vazio texto="Sem acessos." /> : <TabelaAcessos lista={d.acessos.slice(0, 5)} compacta />}
          </section>
        </div>
      )}
      {aba === 'uso' && d.uso && <UsoDoCliente uso={d.uso} telas={a?.telas ?? null} nome={u.nome?.split(' ')[0] || 'o cliente'} />}
      {aba === 'assinatura' && (
        <>
          <button className="adm-primario pequeno" onClick={() => setNovaAss(true)}>+ Nova assinatura</button>
          {d.assinaturas.length === 0 ? <Vazio texto="Sem assinaturas." /> : <TabelaAssinaturas lista={d.assinaturas} aoMudar={carregar} semUsuario />}
        </>
      )}
      {aba === 'perfis' && (
        <>
          <p className="adm-fraco adm-nota">Os perfis que {u.nome?.split(' ')[0] || 'o cliente'} criou no app, com o que cada um está assistindo.
            {d.dadosAtualizadosEm ? ` Sincronizado em ${dataHora(d.dadosAtualizadosEm)}.` : ''}</p>
          <ListaPerfis perfis={d.perfis} />
        </>
      )}
      {aba === 'aparelhos' && (
        <>
          {d.sessoes.length > 0 && <button className="adm-secundario pequeno" onClick={async () => { if (await tentar(() => adminApi.encerrarSessoes(u.id), 'Aparelhos desconectados')) carregar(); }}>Desconectar todos</button>}
          <TabelaSessoes lista={d.sessoes} aoMudar={carregar} />
        </>
      )}
      {aba === 'acessos' && (d.acessos.length === 0 ? <Vazio texto="Sem acessos." /> : <TabelaAcessos lista={d.acessos} />)}
      {aba === 'dados' && <DadosDaConta d={d} souEu={u.email === eu.email} aoMudar={carregar} aoApagar={aoVoltar} />}
      {novaAss && <NovaAssinatura planos={planos} usuario={u} aoFechar={() => setNovaAss(false)} aoCriar={() => { setNovaAss(false); carregar(); }} />}
    </div>
  );
}

function CartaoAssinaturaAdm({ a, aoMudar }: { a: Assinatura; aoMudar: () => void }) {
  const [editando, setEditando] = useState(false);
  const total = a.expiraEm ? a.expiraEm - a.inicioEm : 0;
  const [agora] = useState(() => Date.now());
  const feito = total > 0 ? Math.min(1, Math.max(0, (agora - a.inicioEm) / total)) : 1;
  return (
    <div className="adm-ass">
      <div className="adm-ass-topo">
        <div><strong>{a.plano?.nome ?? 'Personalizada'}</strong><small className="adm-fraco">{a.teste ? 'Teste grátis' : reais(a.valorCentavos)} · {textoTelas(a)} tela{a.telas === 1 ? '' : 's'} · {a.perfis ?? 'sem limite de'} perfis</small></div>
        <Selo s={a} />
      </div>
      {a.expiraEm !== null && <div className="adm-barra-tempo" aria-hidden="true"><i style={{ width: `${feito * 100}%` }} /></div>}
      <p className="adm-fraco">{data(a.inicioEm)} → {a.expiraEm ? data(a.expiraEm) : 'sem vencimento'}{a.observacao ? ` · ${a.observacao}` : ''}</p>
      <AcoesAssinatura a={a} aoMudar={aoMudar} aoEditar={() => setEditando(true)} />
      {editando && <EditarAssinatura a={a} aoFechar={() => setEditando(false)} aoSalvar={() => { setEditando(false); aoMudar(); }} />}
    </div>
  );
}

function ListaPerfis({ perfis, compacta }: { perfis: PerfilCliente[]; compacta?: boolean }) {
  if (perfis.length === 0) return <Vazio texto="Ainda não sincronizou perfis (só o principal)." />;
  return (
    <div className={`adm-perfis ${compacta ? 'compacta' : ''}`}>
      {perfis.map((p) => {
        const img = avatarUrl(p.avatar);
        return (
          <div key={p.id} className="adm-perfil">
            <div className="adm-perfil-topo">
              {img ? <img src={img} alt="" className="adm-perfil-avatar" /> : <span className="adm-avatar">{(p.nome || '?').charAt(0).toUpperCase()}</span>}
              <div>
                <strong>{p.nome || 'Sem nome'}</strong>
                <div className="adm-heroi-selos">
                  {p.principal ? <span className="adm-selo roxo">Principal</span> : <span className="adm-selo cinza">Criado</span>}
                  {p.kids && <span className="adm-selo amarelo">Kids {p.idadeMax ? `${p.idadeMax}+` : 'Livre'}</span>}
                  {p.temPin && <span className="adm-selo azul">PIN</span>}
                </div>
              </div>
            </div>
            {!compacta && (
              <>
                <small className="adm-fraco">{p.totalAssistindo} em andamento · {p.favoritos} favorito{p.favoritos === 1 ? '' : 's'} · {p.canaisFavoritos} cana{p.canaisFavoritos === 1 ? 'l' : 'is'} · {p.totalCurtidas ?? 0} avaliaç{p.totalCurtidas === 1 ? 'ão' : 'ões'}</small>
                {!!p.curtidas?.length && (
                  <ul className="adm-curtidas-perfil">
                    {p.curtidas.map((c) => (
                      <li key={`${c.tipo}-${c.titulo}-${c.ano}`}><SeloNota nota={c.nota} /><span><strong>{c.titulo}</strong>{c.ano && <small className="adm-fraco"> ({c.ano})</small>}</span><small className="adm-fraco adm-curtida-data">{data(c.em)}</small></li>
                    ))}
                  </ul>
                )}
                {p.assistindo.length === 0 ? <small className="adm-fraco">Nada em andamento.</small> : (
                  <ul className="adm-assistindo">
                    {p.assistindo.map((x) => (
                      <li key={`${x.titulo}-${x.temporada}-${x.episodio}`}>
                        <div><strong>{x.titulo}</strong>{x.tipo === 's' && <small> T{x.temporada}:E{x.episodio}</small>}<small className="adm-fraco"> · {dataHora(x.em)}</small></div>
                        <div className="adm-barra-tempo" aria-label={`${Math.round((x.pos / (x.dur || 1)) * 100)}% assistido`}><i style={{ width: `${Math.min(100, (x.pos / (x.dur || 1)) * 100)}%` }} /></div>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            {compacta && p.assistindo[0] && <small className="adm-fraco">Vendo {p.assistindo[0].titulo}{p.assistindo[0].tipo === 's' ? ` T${p.assistindo[0].temporada}:E${p.assistindo[0].episodio}` : ''}</small>}
          </div>
        );
      })}
    </div>
  );
}

function DadosDaConta({ d, souEu, aoMudar, aoApagar }: { d: DetalheApi; souEu: boolean; aoMudar: () => void; aoApagar: () => void }) {
  const u = d.usuario;
  const [f, setF] = useState({ nome: u.nome, email: u.email, telefone: u.telefone, observacao: u.observacao, papel: u.papel === 'superadmin' ? 'superadmin' : 'usuario', senha: '' });
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    const corpo: Record<string, unknown> = { nome: f.nome, email: f.email, telefone: f.telefone, observacao: f.observacao };
    if (f.papel !== u.papel) {
      if (f.papel === 'superadmin' && !(await confirmar('Tornar super admin?', `${u.email} vai ter acesso total ao painel, igual a você.`, { ok: 'Tornar super admin' }))) return;
      corpo.papel = f.papel;
    }
    if (f.senha) corpo.senha = f.senha;
    if (await tentar(() => adminApi.editarUsuario(u.id, corpo), 'Dados salvos')) aoMudar();
  };
  const alternarBloqueio = async () => { if (await alternarSuspensao(u)) aoMudar(); };
  const apagar = async () => { if (await apagarCliente(u)) aoApagar(); };
  return (
    <div className="adm-duas">
      <form className="adm-form adm-bloco" onSubmit={salvar}>
        <h3>Dados</h3>
        <div className="adm-linha">
          <Campo rotulo="Nome"><input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Campo>
          <Campo rotulo="E-mail"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Campo>
        </div>
        <div className="adm-linha">
          <Campo rotulo="Telefone"><input value={f.telefone} onChange={(e) => setF({ ...f, telefone: e.target.value })} /></Campo>
          <Campo rotulo="Nova senha (deixe vazio)"><input minLength={8} value={f.senha} onChange={(e) => setF({ ...f, senha: e.target.value })} /></Campo>
        </div>
        <EscolhaPapel valor={f.papel} travado={souEu} aoMudar={(papel) => setF({ ...f, papel })} />
        <Campo rotulo="Observações"><textarea rows={3} value={f.observacao} onChange={(e) => setF({ ...f, observacao: e.target.value })} /></Campo>
        <div className="adm-acoes esquerda"><button className="adm-primario">Salvar</button></div>
      </form>
      {!souEu && (
        <section className="adm-bloco adm-perigosa">
          <h3>Ações da conta</h3>
          <p className="adm-fraco">Criado em {dataHora(u.criadoEm)} · último acesso {dataHora(u.ultimoAcessoEm)}</p>
          <div className="adm-acoes esquerda">
            <button type="button" className="adm-secundario" onClick={alternarBloqueio}>{u.ativo ? 'Suspender' : 'Reativar'}</button>
            <button type="button" className="adm-secundario" onClick={async () => { if (await tentar(() => adminApi.encerrarSessoes(u.id), 'Aparelhos desconectados')) aoMudar(); }}>Desconectar aparelhos</button>
            <button type="button" className="adm-perigo" onClick={apagar}>Apagar conta</button>
          </div>
        </section>
      )}
    </div>
  );
}

type PlanoExtras = Pick<Plano, 'maxAparelhos' | 'precoCentavos' | 'valorTelaExtraCentavos' | 'maxPerfis' | 'valorPerfilExtraCentavos'>;

/** Valor do plano com as telas e os perfis a mais. */
function valorComExtras(p: PlanoExtras, telas: number, perfis: number): number {
  return p.precoCentavos + Math.max(0, telas) * (p.valorTelaExtraCentavos || 0) + Math.max(0, perfis) * (p.valorPerfilExtraCentavos || 0);
}

function Contador({ rotulo, valor, aoMudar, nome }: { rotulo: string; valor: string; aoMudar: (v: string) => void; nome: string }) {
  const n = Math.max(0, Number(valor) || 0);
  return (
    <Campo rotulo={rotulo} grupo>
      <div className="adm-contador">
        <button type="button" onClick={() => aoMudar(String(Math.max(0, n - 1)))} aria-label={`Menos um ${nome}`}>−</button>
        <input type="number" inputMode="numeric" min={0} max={50} value={valor} aria-label={rotulo} onChange={(e) => aoMudar(e.target.value)} />
        <button type="button" onClick={() => aoMudar(String(n + 1))} aria-label={`Mais um ${nome}`}>+</button>
      </div>
    </Campo>
  );
}

/** Telas e perfis a mais, com o preço que fica. */
function Extras({ plano, telas, perfis, aoMudarTelas, aoMudarPerfis }: {
  plano: PlanoExtras; telas: string; perfis: string; aoMudarTelas: (v: string) => void; aoMudarPerfis: (v: string) => void;
}) {
  const t = Math.max(0, Number(telas) || 0), p = Math.max(0, Number(perfis) || 0);
  return (
    <div className="adm-telas">
      <div className="adm-linha">
        {plano.maxAparelhos > 0 && <Contador rotulo={`Telas extras (o plano tem ${plano.maxAparelhos})`} valor={telas} aoMudar={aoMudarTelas} nome="tela" />}
        {plano.maxPerfis > 0 && <Contador rotulo={`Perfis extras (o plano tem ${plano.maxPerfis})`} valor={perfis} aoMudar={aoMudarPerfis} nome="perfil" />}
      </div>
      <p className="adm-fraco">
        {plano.maxAparelhos ? `${plano.maxAparelhos + t} telas` : 'Telas sem limite'} · {plano.maxPerfis ? `${plano.maxPerfis + p} perfis` : 'perfis sem limite'} ·{' '}
        <strong className="adm-total">{reais(valorComExtras(plano, t, p))}</strong>
        {plano.valorTelaExtraCentavos || plano.valorPerfilExtraCentavos
          ? ` (${reais(plano.valorTelaExtraCentavos || 0)} por tela e ${reais(plano.valorPerfilExtraCentavos || 0)} por perfil a mais)` : ''}
      </p>
    </div>
  );
}

/* ───────────── assinaturas ───────────── */

/** Renovar, suspender/reativar, editar e cancelar uma assinatura. */
function AcoesAssinatura({ a, aoMudar, aoEditar }: { a: Assinatura; aoMudar: () => void; aoEditar: () => void }) {
  const status = async (s: Assinatura['status'], ok: string) => {
    if (s === 'cancelada' && !(await confirmar('Cancelar esta assinatura?', 'O acesso é cortado na hora.', { ok: 'Cancelar assinatura', perigo: true }))) return;
    if (await tentar(() => adminApi.editarAssinatura(a.id, { status: s }), ok)) aoMudar();
  };
  const renovar = async () => {
    const padrao = a.plano?.duracaoDias || 30;
    const r = await perguntar({ titulo: 'Renovar assinatura', texto: 'Os dias entram a partir do vencimento atual (ou de hoje, se já venceu).', ok: 'Renovar', campo: { rotulo: 'Quantos dias', valor: String(padrao), numero: true } });
    if (!r) return;
    const dias = Number(r);
    if (!Number.isFinite(dias) || dias <= 0) { avisar('Número de dias inválido', true); return; }
    if (await tentar(() => adminApi.renovar(a.id, dias), `Renovada por ${dias} dias`)) aoMudar();
  };
  return (
    <div className="adm-botoes">
      <button onClick={renovar}>Renovar</button>
      {a.status === 'ativa'
        ? <button onClick={() => status('suspensa', 'Assinatura suspensa')}>Suspender</button>
        : <button onClick={() => status('ativa', 'Assinatura reativada')}>Reativar</button>}
      <button onClick={aoEditar}>Editar</button>
      {a.status !== 'cancelada' && <button className="perigo" onClick={() => status('cancelada', 'Assinatura cancelada')}>Cancelar</button>}
    </div>
  );
}

function TabelaAssinaturas({ lista, aoMudar, semUsuario }: { lista: Assinatura[]; aoMudar: () => void; semUsuario?: boolean }) {
  const [editando, setEditando] = useState<Assinatura | null>(null);
  return (
    <Rolagem>
      <table className="adm-tabela">
        <thead><tr>{!semUsuario && <th>Usuário</th>}<th>Plano</th><th>Situação</th><th>Telas</th><th>Início</th><th>Vence</th><th>Valor</th><th /></tr></thead>
        <tbody>
          {lista.map((a) => (
            <tr key={a.id}>
              {!semUsuario && <td><strong>{a.nome || a.email?.split('@')[0]}</strong><small className="adm-fraco">{a.email}</small></td>}
              <td data-rotulo="Plano">{a.plano?.nome ?? 'Personalizada'}{a.observacao && <small className="adm-fraco">{a.observacao}</small>}</td>
              <td data-rotulo="Situação"><Selo s={a} /></td>
              <td data-rotulo="Telas">{textoTelas(a)}</td>
              <td data-rotulo="Início">{data(a.inicioEm)}</td>
              <td data-rotulo="Vence"><Vencimento a={a} /></td>
              <td data-rotulo="Valor">{reais(a.valorCentavos)}</td>
              <td className="adm-acoes-celula"><AcoesAssinatura a={a} aoMudar={aoMudar} aoEditar={() => setEditando(a)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {editando && <EditarAssinatura a={editando} aoFechar={() => setEditando(null)} aoSalvar={() => { setEditando(null); aoMudar(); }} />}
    </Rolagem>
  );
}

function EditarAssinatura({ a, aoFechar, aoSalvar }: { a: Assinatura; aoFechar: () => void; aoSalvar: () => void }) {
  const [inicio, setInicio] = useState(paraInputData(a.inicioEm));
  const [vence, setVence] = useState(paraInputData(a.expiraEm));
  const [vitalicia, setVitalicia] = useState(a.expiraEm === null);
  const [valor, setValor] = useState((a.valorCentavos / 100).toFixed(2));
  const [extras, setExtras] = useState(String(a.telasExtras ?? 0));
  const [perfisExtras, setPerfisExtras] = useState(String(a.perfisExtras ?? 0));
  const [obs, setObs] = useState(a.observacao);
  // Recalcula o valor pelo plano; dá para ajustar à mão depois.
  const recalcular = (t: string, p: string) => {
    if (a.plano) setValor((valorComExtras(a.plano, Number(t) || 0, Number(p) || 0) / 100).toFixed(2));
  };
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    const corpo: Record<string, unknown> = {
      observacao: obs, telasExtras: Number(extras) || 0, perfisExtras: Number(perfisExtras) || 0, valorCentavos: Math.round(Number(valor.replace(',', '.')) * 100) || 0,
    };
    if (inicio) corpo.inicioEm = new Date(`${inicio}T00:00:00`).getTime();
    if (vitalicia) corpo.vitalicia = true; else if (vence) corpo.expiraEm = deInputData(vence);
    if (await tentar(() => adminApi.editarAssinatura(a.id, corpo), 'Assinatura atualizada')) aoSalvar();
  };
  return (
    <Modal titulo="Editar assinatura" aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={salvar}>
        <div className="adm-linha">
          <Campo rotulo="Início"><input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></Campo>
          <Campo rotulo="Vencimento"><input type="date" value={vence} disabled={vitalicia} onChange={(e) => setVence(e.target.value)} /></Campo>
        </div>
        <label className="adm-check"><input type="checkbox" checked={vitalicia} onChange={(e) => setVitalicia(e.target.checked)} /> Sem vencimento (vitalícia)</label>
        {a.plano && <Extras plano={a.plano} telas={extras} perfis={perfisExtras}
          aoMudarTelas={(v) => { setExtras(v); recalcular(v, perfisExtras); }} aoMudarPerfis={(v) => { setPerfisExtras(v); recalcular(extras, v); }} />}
        <Campo rotulo="Valor pago (R$)"><input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} /></Campo>
        <Campo rotulo="Observação"><input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: pago via Pix em 10/12" /></Campo>
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button><button className="adm-primario">Salvar</button></div>
      </form>
    </Modal>
  );
}

function NovaAssinatura({ planos, usuario, aoFechar, aoCriar }: { planos: Plano[]; usuario?: Usuario; aoFechar: () => void; aoCriar: () => void }) {
  const ativos = planos.filter((p) => p.ativo);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [uid, setUid] = useState(usuario ? String(usuario.id) : '');
  const [pid, setPid] = useState(ativos[0] ? String(ativos[0].id) : '');
  const [dias, setDias] = useState('');
  const [vitalicia, setVitalicia] = useState(false);
  const [obs, setObs] = useState('');
  const [extras, setExtras] = useState('0');
  const [perfisExtras, setPerfisExtras] = useState('0');
  const [agora] = useState(() => Date.now());
  useEffect(() => { if (!usuario) void tentar(() => adminApi.usuarios('', '')).then((r) => r && setUsuarios(r.usuarios.filter((u) => u.papel === 'usuario'))); }, [usuario]);
  const plano = planos.find((p) => String(p.id) === pid);
  const fim = plano && !vitalicia ? agora + (Number(dias) || plano.duracaoDias) * DIA : null;
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (!uid) { avisar('Escolha o usuário', true); return; }
    const r = await tentar(() => adminApi.criarAssinatura({
      usuarioId: Number(uid), planoId: pid ? Number(pid) : null, dias: dias ? Number(dias) : null, vitalicia, observacao: obs,
      telasExtras: Number(extras) || 0, perfisExtras: Number(perfisExtras) || 0,
    }), 'Assinatura criada');
    if (r) aoCriar();
  };
  return (
    <Modal titulo={usuario ? `Nova assinatura · ${usuario.email}` : 'Nova assinatura'} aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={enviar}>
        {!usuario && (
          <Campo rotulo="Usuário">
            <select required value={uid} onChange={(e) => setUid(e.target.value)}>
              <option value="">Escolha…</option>
              {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome ? `${u.nome} · ` : ''}{u.email}</option>)}
            </select>
          </Campo>
        )}
        <Campo rotulo="Plano">
          <select value={pid} onChange={(e) => setPid(e.target.value)}>
            {ativos.map((p) => <option key={p.id} value={p.id}>{p.nome} · {reais(p.precoCentavos)} · {p.duracaoDias} dias</option>)}
            <option value="">Personalizada (sem plano)</option>
          </select>
        </Campo>
        <div className="adm-linha">
          <Campo rotulo="Dias de acesso"><input type="number" min={1} disabled={vitalicia} placeholder={String(plano?.duracaoDias ?? 30)} value={dias} onChange={(e) => setDias(e.target.value)} /></Campo>
          <Campo rotulo="Vence em"><input disabled value={vitalicia ? 'Nunca' : fim ? data(fim) : data(agora + (Number(dias) || 30) * DIA)} /></Campo>
        </div>
        <label className="adm-check"><input type="checkbox" checked={vitalicia} onChange={(e) => setVitalicia(e.target.checked)} /> Sem vencimento (vitalícia)</label>
        {plano && <Extras plano={plano} telas={extras} perfis={perfisExtras} aoMudarTelas={setExtras} aoMudarPerfis={setPerfisExtras} />}
        <Campo rotulo="Observação"><input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: pago via Pix" /></Campo>
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button><button className="adm-primario">Criar assinatura</button></div>
      </form>
    </Modal>
  );
}

/* ───────────── planos ───────────── */

function Planos({ planos, aoMudar }: { planos: Plano[]; aoMudar: () => void }) {
  const [editando, setEditando] = useState<Plano | 'novo' | null>(null);
  const apagar = async (p: Plano) => {
    if (!(await confirmar(`Apagar o plano ${p.nome}?`, 'Se ele já tiver assinaturas, só é desativado.', { ok: 'Apagar', perigo: true }))) return;
    const r = await tentar(() => adminApi.apagarPlano(p.id));
    if (r) { avisar(r.desativado ? 'Plano desativado (tem histórico)' : 'Plano apagado'); aoMudar(); }
  };
  return (
    <>
      <div className="adm-barra"><span className="adm-fraco">Os planos definem preço, duração, quantas telas assistem ao mesmo tempo, quantos perfis a conta pode ter e quanto custa cada tela ou perfil a mais.</span>
        <button className="adm-primario" onClick={() => setEditando('novo')}>+ Novo plano</button></div>
      {planos.length === 0 ? <Vazio texto="Nenhum plano ainda." /> : (
        <div className="adm-planos">
          {planos.map((p) => (
            <div key={p.id} className={`adm-plano ${p.ativo ? '' : 'inativo'}`}>
              <header><h3>{p.nome}</h3>{!p.ativo && <span className="adm-selo cinza">Inativo</span>}</header>
              <div className="adm-preco">{reais(p.precoCentavos)}<small> / {p.duracaoDias ? `${p.duracaoDias} dias` : 'sem vencimento'}</small></div>
              <p>{p.descricao || <span className="adm-fraco">Sem descrição</span>}</p>
              <ul><li>{p.maxAparelhos ? `${p.maxAparelhos} tela${p.maxAparelhos > 1 ? 's' : ''} ao mesmo tempo` : 'Telas ilimitadas'}</li>
                {p.maxAparelhos > 0 && <li>{p.valorTelaExtraCentavos ? `${reais(p.valorTelaExtraCentavos)} por tela extra` : 'Sem tela extra à venda'}</li>}
                <li>{p.maxPerfis ? `${p.maxPerfis} perfi${p.maxPerfis > 1 ? 's' : 'l'} inclus${p.maxPerfis > 1 ? 'os' : 'o'}` : 'Perfis ilimitados'}</li>
                {p.maxPerfis > 0 && <li>{p.valorPerfilExtraCentavos ? `${reais(p.valorPerfilExtraCentavos)} por perfil extra` : 'Sem perfil extra à venda'}</li>}
                <li>{p.assinantes ?? 0} assinante{p.assinantes === 1 ? '' : 's'} ativo{p.assinantes === 1 ? '' : 's'}</li></ul>
              <div className="adm-botoes"><button onClick={() => setEditando(p)}>Editar</button><button className="perigo" onClick={() => apagar(p)}>Apagar</button></div>
            </div>
          ))}
        </div>
      )}
      {editando && <EditarPlano plano={editando === 'novo' ? null : editando} aoFechar={() => setEditando(null)} aoSalvar={() => { setEditando(null); aoMudar(); }} />}
    </>
  );
}

function EditarPlano({ plano, aoFechar, aoSalvar }: { plano: Plano | null; aoFechar: () => void; aoSalvar: () => void }) {
  const [f, setF] = useState({
    nome: plano?.nome ?? '', descricao: plano?.descricao ?? '', preco: plano ? (plano.precoCentavos / 100).toFixed(2) : '',
    dias: String(plano?.duracaoDias ?? 30), aparelhos: String(plano?.maxAparelhos ?? 3), ativo: plano?.ativo ?? true,
    extra: plano ? (plano.valorTelaExtraCentavos / 100).toFixed(2) : '10.00',
    perfis: String(plano?.maxPerfis ?? 3), extraPerfil: plano ? (plano.valorPerfilExtraCentavos / 100).toFixed(2) : '10.00',
  });
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const d = {
      nome: f.nome, descricao: f.descricao, precoCentavos: Math.round(Number(f.preco.replace(',', '.')) * 100) || 0,
      duracaoDias: Number(f.dias) || 0, maxAparelhos: Number(f.aparelhos) || 0, ativo: f.ativo,
      valorTelaExtraCentavos: Math.round(Number(f.extra.replace(',', '.')) * 100) || 0,
      maxPerfis: Number(f.perfis) || 0, valorPerfilExtraCentavos: Math.round(Number(f.extraPerfil.replace(',', '.')) * 100) || 0,
    };
    const r = await tentar(() => (plano ? adminApi.editarPlano(plano.id, d) : adminApi.criarPlano(d)), plano ? 'Plano salvo' : 'Plano criado');
    if (r) aoSalvar();
  };
  return (
    <Modal titulo={plano ? `Editar ${plano.nome}` : 'Novo plano'} aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={enviar}>
        <Campo rotulo="Nome"><input required value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Campo>
        <Campo rotulo="Descrição"><input value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} /></Campo>
        <div className="adm-linha">
          <Campo rotulo="Preço (R$)"><input inputMode="decimal" required value={f.preco} onChange={(e) => setF({ ...f, preco: e.target.value })} /></Campo>
          <Campo rotulo="Duração (dias, 0 = sem fim)"><input type="number" min={0} value={f.dias} onChange={(e) => setF({ ...f, dias: e.target.value })} /></Campo>
        </div>
        <div className="adm-linha">
          <Campo rotulo="Telas ao mesmo tempo (0 = sem limite)"><input type="number" min={0} value={f.aparelhos} onChange={(e) => setF({ ...f, aparelhos: e.target.value })} /></Campo>
          <Campo rotulo="Preço de cada tela extra (R$)"><input inputMode="decimal" value={f.extra} onChange={(e) => setF({ ...f, extra: e.target.value })} /></Campo>
        </div>
        <div className="adm-linha">
          <Campo rotulo="Perfis inclusos (0 = sem limite)"><input type="number" min={0} max={20} value={f.perfis} onChange={(e) => setF({ ...f, perfis: e.target.value })} /></Campo>
          <Campo rotulo="Preço de cada perfil extra (R$)"><input inputMode="decimal" value={f.extraPerfil} onChange={(e) => setF({ ...f, extraPerfil: e.target.value })} /></Campo>
        </div>
        <label className="adm-check"><input type="checkbox" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} /> Plano ativo (aparece para novas assinaturas)</label>
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button><button className="adm-primario">Salvar</button></div>
      </form>
    </Modal>
  );
}

/* ───────────── pagamentos (Pix) ───────────── */

type AbaPagamentos = 'calendario' | 'config';

/** Pagamentos: tudo num calendário (com as etiquetas de cada Pix/vencimento e Aprovar/Recusar ali) + uma aba de configuração. */
function Pagamentos({ inicial, aoMudar, abrirCliente, aoTrocar }: {
  inicial: string; aoMudar: () => void; abrirCliente: (id: number) => void; aoTrocar: (aba: AbaPagamentos) => void;
}) {
  // Endereços antigos (#pagamentos?f=aprovado, recusado…) caem no calendário.
  const [status, setStatusLocal] = useState<AbaPagamentos>(inicial === 'config' ? 'config' : 'calendario');
  const setStatus = (v: AbaPagamentos) => { setStatusLocal(v); aoTrocar(v); };
  const [versao, setVersao] = useState(0);
  const [vendo, setVendo] = useState<Pagamento | null>(null);
  const [recusando, setRecusando] = useState<Pagamento | null>(null);
  const [ajustes, setAjustes] = useState<AjustesPix | null>(null);
  const mudou = () => { setVersao((v) => v + 1); aoMudar(); };

  useEffect(() => { void tentar(adminApi.ajustes).then((r) => r && setAjustes(r.ajustes)); }, []);

  const aprovar = async (p: Pagamento) => {
    if (!(await confirmar(`Aprovar o Pix de ${p.nome || p.email}?`, `${reais(p.valorCentavos)} · libera mais ${p.dias} dias.`, { ok: 'Aprovar' }))) return;
    const r = await tentar(() => adminApi.aprovarPagamento(p.id));
    if (r) {
      avisar(`Aprovado: ${p.nome || p.email} liberado até ${data(r.assinatura.expiraEm)}`);
      setVendo(null); mudou();
    }
  };

  return (
    <>
      {ajustes && !ajustes.mercadoPago && status !== 'config' && (
        <div className="adm-aviso-pix">
          <span>O Mercado Pago ainda não está configurado: os clientes não conseguem pagar.</span>
          <button className="adm-primario" onClick={() => setStatus('config')}>Configurar</button>
        </div>
      )}
      <div className="adm-barra"><div className="adm-filtros">
        {([['calendario', 'Calendário'], ['config', 'Configuração']] as const).map(([v, n]) => (
          <button key={v} className={status === v ? 'ativo' : ''} onClick={() => setStatus(v)}>{n}</button>
        ))}
      </div>{status === 'calendario' && <button className="adm-secundario" onClick={mudou}>Atualizar</button>}</div>

      {status === 'calendario'
        ? <CalendarioRecebimentos abrirCliente={abrirCliente} versao={versao}
          acoes={{ ver: setVendo, aprovar: (p) => void aprovar(p), recusar: setRecusando }} />
        : ajustes ? <ConfigPix ajustes={ajustes} aoSalvar={(a) => { setAjustes(a); aoMudar(); }} /> : <EsqueletoLinhas linhas={6} />}
      {vendo && (
        <Modal titulo={`Comprovante de ${vendo.nome || vendo.email}`} aoFechar={() => setVendo(null)} largo>
          <Comprovante p={vendo} />
          {vendo.status === 'recusado' && vendo.motivo && <p className="adm-pagamento-msg">Recusado: {vendo.motivo}</p>}
          {vendo.status === 'enviado' && (
            <div className="adm-acoes">
              <button className="adm-secundario perigo" onClick={() => { setRecusando(vendo); setVendo(null); }}>Recusar</button>
              <button className="adm-primario" onClick={() => void aprovar(vendo)}>Aprovar +{vendo.dias} dias</button>
            </div>
          )}
        </Modal>
      )}
      {recusando && <RecusarPagamento p={recusando} aoFechar={() => setRecusando(null)} aoRecusar={() => { setRecusando(null); mudou(); }} />}
    </>
  );
}

function Comprovante({ p }: { p: Pagamento }) {
  const [arquivo, setArquivo] = useState<Blob | null>(null);
  const [url, setUrl] = useState('');
  const [erro, setErro] = useState('');
  const [pdfFalhou, setPdfFalhou] = useState(false);
  useEffect(() => {
    let feito = '';
    baixarComprovante(p.id).then((b) => { feito = URL.createObjectURL(b); setArquivo(b); setUrl(feito); }).catch((e) => setErro(msg(e)));
    return () => { if (feito) URL.revokeObjectURL(feito); };
  }, [p.id]);
  const falhou = useCallback(() => setPdfFalhou(true), []);
  if (erro) return <Vazio texto={erro} />;
  if (!url || !arquivo) return <EsqueletoBloco altura={480} rotulo="Abrindo" />;
  const pdf = p.comprovanteTipo === 'application/pdf' || arquivo.type === 'application/pdf';
  return (
    <div className="adm-comprovante">
      {pdf
        ? (pdfFalhou
          ? <Vazio texto="Não consegui mostrar este PDF aqui. Use “Abrir em outra aba”." />
          : <Suspense fallback={<EsqueletoBloco altura={480} rotulo="Abrindo o PDF" />}><VerPdf arquivo={arquivo} aoFalhar={falhou} /></Suspense>)
        : <a href={url} target="_blank" rel="noreferrer" className="adm-comprovante-img"><img src={url} alt="Comprovante do Pix" /></a>}
      <div className="adm-comprovante-rodape">
        <small className="adm-fraco">Confira no app do banco se o valor de {reais(p.valorCentavos)} caiu. Identificador do Pix: {p.txid}</small>
        <div className="adm-junto">
          <a className="adm-secundario adm-link-botao" href={url} target="_blank" rel="noreferrer">Abrir em outra aba</a>
          <a className="adm-secundario adm-link-botao" href={url} download={p.comprovanteNome || `comprovante-${p.id}${pdf ? '.pdf' : ''}`}>Baixar</a>
        </div>
      </div>
    </div>
  );
}

function RecusarPagamento({ p, aoFechar, aoRecusar }: { p: Pagamento; aoFechar: () => void; aoRecusar: () => void }) {
  const [motivo, setMotivo] = useState('');
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const r = await tentar(() => adminApi.recusarPagamento(p.id, motivo), 'Comprovante recusado');
    if (r) aoRecusar();
  };
  return (
    <Modal titulo={`Recusar o Pix de ${p.nome || p.email}`} aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={enviar}>
        <Campo rotulo="Motivo (o cliente vê)">
          <input autoFocus maxLength={300} value={motivo} placeholder="Ex.: o valor não caiu na conta" onChange={(e) => setMotivo(e.target.value)} />
        </Campo>
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button><button className="adm-primario perigo">Recusar</button></div>
      </form>
    </Modal>
  );
}

/** Configuração de Pagamentos: só o Mercado Pago recebe (o Pix manual com comprovante foi desligado). */
function ConfigPix({ ajustes, aoSalvar }: { ajustes: AjustesPix; aoSalvar: (a: AjustesPix) => void }) {
  const [dias, setDias] = useState(String(ajustes.diasDeTeste));
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const r = await tentar(() => adminApi.salvarAjustes({ diasDeTeste: Number(dias) || 0 }), 'Configurações salvas');
    if (r) aoSalvar(r.ajustes);
  };
  return (
    <div className="adm-duas">
      <PixAutomatico ajustes={ajustes} aoSalvar={aoSalvar} />
      <section className="adm-bloco">
        <h3>Teste grátis</h3>
        <form className="adm-form" onSubmit={enviar}>
          <Campo rotulo="Dias grátis no cadastro (0 = nenhum)"><input type="number" min={0} max={30} value={dias} onChange={(e) => setDias(e.target.value)} /></Campo>
          <div className="adm-acoes"><button className="adm-primario">Salvar</button></div>
        </form>
      </section>
    </div>
  );
}

/** Pagamento pelo Mercado Pago (Pix): o banco confirma e o acesso libera sozinho. É a única forma de pagar. */
function PixAutomatico({ ajustes, aoSalvar }: { ajustes: AjustesPix; aoSalvar: (a: AjustesPix) => void }) {
  const [token, setToken] = useState('');
  const [segredo, setSegredo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [trocando, setTrocando] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const corpo: { mpToken?: string; mpSegredo?: string } = {};
    if (token.trim()) corpo.mpToken = token.trim();
    if (segredo.trim()) corpo.mpSegredo = segredo.trim();
    if (!corpo.mpToken && !corpo.mpSegredo) return;
    setOcupado(true);
    const r = await tentar(() => adminApi.salvarAjustes(corpo), corpo.mpToken ? 'Access Token conferido e salvo' : 'Assinatura salva');
    setOcupado(false);
    if (r) { aoSalvar(r.ajustes); setToken(''); setSegredo(''); setTrocando(false); }
  };
  const testar = async () => {
    setOcupado(true);
    const r = await tentar(adminApi.testarMercadoPago);
    setOcupado(false);
    if (r) aoSalvar(r.ajustes);
  };
  const desligar = async () => {
    if (!(await confirmar('Desligar o Mercado Pago?', 'É a única forma de pagamento: sem ele, os clientes não conseguem pagar.', { ok: 'Desligar', perigo: true }))) return;
    const r = await tentar(() => adminApi.salvarAjustes({ mpToken: '', mpSegredo: '' }), 'Mercado Pago desligado');
    if (r) aoSalvar(r.ajustes);
  };
  const ligado = !!ajustes.mercadoPago;
  const problema = ajustes.mpPublicKey ? 'O que está salvo é a Public Key, não o Access Token. Os clientes não vão conseguir pagar até trocar.' : ajustes.mpErro;
  const validado = ligado && !problema && !!ajustes.mpConferidoEm;
  const selo = !ligado ? <span className="adm-selo cinza">Desligado</span>
    : problema ? <span className="adm-selo vermelho">Com problema</span>
      : validado ? <span className="adm-selo verde">✓ Configurado e validado</span>
        : <span className="adm-selo amarelo">Salvo, ainda não conferido</span>;
  const mostrarCampos = !ligado || trocando || !!ajustes.mpPublicKey;
  return (
    <section className="adm-bloco">
      <h3>Pagamento pelo Mercado Pago</h3>
      <p className="adm-mp-estado">{selo}{ajustes.mpTeste && <span className="adm-selo azul">Modo teste (TEST-)</span>}</p>
      {ligado ? (
        <dl className="adm-mp-dados">
          <dt>Access Token</dt><dd><code>{ajustes.mpTokenInicio || 'APP_USR-'}••••••••{ajustes.mpTokenFim}</code></dd>
          {ajustes.mpConta && <><dt>Conta</dt><dd>{ajustes.mpConta}</dd></>}
          {ajustes.mpConferidoEm && <><dt>Conferido em</dt><dd>{new Date(ajustes.mpConferidoEm).toLocaleString('pt-BR')}</dd></>}
          <dt>Aviso (webhook)</dt><dd>{ajustes.mpSegredoSalvo ? 'Assinatura secreta salva' : 'Sem assinatura secreta (opcional)'}</dd>
        </dl>
      ) : (
        <p className="adm-fraco">No Mercado Pago, abra Suas integrações, crie uma aplicação e, em <b>Credenciais de produção</b>, copie o <b>Access Token</b> (não a Public Key). Cole aqui. Sem ele, os clientes não conseguem pagar.</p>
      )}
      {problema && <p className="adm-mp-erro" role="alert">{problema}</p>}
      {validado && <p className="adm-fraco">Cada Pix vira uma cobrança no Mercado Pago e, quando cai, o acesso libera sozinho.</p>}
      {ligado && !mostrarCampos && (
        <div className="adm-acoes">
          <button type="button" className="adm-secundario" disabled={ocupado} onClick={() => void testar()}>{ocupado ? 'Conferindo…' : 'Testar conexão'}</button>
          <button type="button" className="adm-secundario" onClick={() => setTrocando(true)}>Trocar chaves</button>
          <button type="button" className="adm-secundario" onClick={() => void desligar()}>Desligar</button>
        </div>
      )}
      {mostrarCampos && (
        <form className="adm-form" onSubmit={enviar}>
          <Campo rotulo={ligado ? 'Novo Access Token (deixe vazio para manter)' : 'Access Token de produção'}>
            <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="APP_USR-1234567890123456-…" />
          </Campo>
          <Campo rotulo={ajustes.mpSegredoSalvo ? 'Nova assinatura secreta do webhook (deixe vazio para manter)' : 'Assinatura secreta do webhook (opcional)'}>
            <input type="password" autoComplete="off" value={segredo} onChange={(e) => setSegredo(e.target.value)} />
          </Campo>
          <p className="adm-fraco">Ao salvar, o token é conferido direto no Mercado Pago. Webhook (evento Pagamentos): <code>{location.origin.replace(/\/\/admin-/, '//')}/api/pagamentos/mercadopago</code>. Sem ele funciona também: o app pergunta ao banco enquanto mostra o QR.</p>
          <div className="adm-acoes">
            <button className="adm-primario" disabled={ocupado}>{ocupado ? 'Conferindo no Mercado Pago…' : 'Salvar e conferir'}</button>
            {ligado && trocando && <button type="button" className="adm-secundario" onClick={() => { setTrocando(false); setToken(''); setSegredo(''); }}>Cancelar</button>}
            {ligado && !trocando && <button type="button" className="adm-secundario" onClick={() => void desligar()}>Desligar</button>}
          </div>
        </form>
      )}
      {ligado && !ajustes.mpPublicKey && <PixDeTeste />}
    </section>
  );
}

const NOME_STATUS_MP: Record<string, string> = {
  pending: 'Esperando o pagamento…', in_process: 'Em análise…', approved: '✓ Pago! O Mercado Pago está funcionando.',
  rejected: 'Recusado pelo banco', cancelled: 'Cancelado / venceu', expired: 'Venceu',
};

/** Pix real de R$ 1,00 para conferir o caminho inteiro: gera, mostra o QR e o link e acompanha até cair. */
function PixDeTeste() {
  const [pix, setPix] = useState<PixTeste | null>(null);
  const [status, setStatus] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const gerar = async () => {
    setOcupado(true);
    const r = await tentar(adminApi.pixTeste);
    setOcupado(false);
    if (r) { setPix(r.pix); setStatus('pending'); }
  };
  const esperando = !!pix && ['pending', 'in_process'].includes(status);
  useEffect(() => {
    if (!pix || !esperando) return;
    const t = setInterval(() => { void adminApi.situacaoPixTeste(pix.id).then((r) => setStatus(r.status)).catch(() => {}); }, 4000);
    return () => clearInterval(t);
  }, [pix, esperando]);
  const copiar = () => { if (pix) void navigator.clipboard?.writeText(pix.copiaECola).then(() => avisar('Código copiado')); };
  return (
    <div className="adm-mp-teste">
      <h4>Testar com R$ 1,00</h4>
      {!pix ? (
        <>
          <p className="adm-fraco">Gera um Pix de verdade de R$ 1,00 na sua conta do Mercado Pago. Pague com outro banco (o Mercado Pago não deixa pagar a própria conta) e veja confirmar aqui.</p>
          <div className="adm-acoes"><button type="button" className="adm-secundario" disabled={ocupado} onClick={() => void gerar()}>{ocupado ? 'Gerando…' : 'Gerar Pix de teste'}</button></div>
        </>
      ) : (
        <div className="adm-mp-teste-pix">
          {pix.qrBase64 && <img src={`data:image/png;base64,${pix.qrBase64}`} alt="QR code do Pix de teste" width={180} height={180} />}
          <div>
            <p className={`adm-selo ${status === 'approved' ? 'verde' : esperando ? 'amarelo' : 'vermelho'}`}>{NOME_STATUS_MP[status] ?? status}</p>
            {pix.link && <p><a href={pix.link} target="_blank" rel="noreferrer">Abrir o link de pagamento</a></p>}
            <div className="adm-acoes">
              <button type="button" className="adm-secundario" onClick={copiar}>Copiar Pix copia e cola</button>
              <button type="button" className="adm-secundario" onClick={() => { setPix(null); setStatus(''); }}>{esperando ? 'Cancelar' : 'Fechar'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────── WhatsApp (Baileys) ───────────── */

const NOME_ESTADO_ZAP: Record<WhatsApp['estado'], string> = {
  indisponivel: 'Indisponível neste servidor', iniciando: 'Iniciando…', desligado: 'Desconectado', conectando: 'Conectando…',
  qr: 'Esperando você ler o QR code', conectado: 'Conectado', substituido: 'Aberto em outro lugar (tentando de novo)',
};

function WhatsAppAdmin() {
  const [zap, setZap] = useState<WhatsApp | null>(null);
  const [cfg, setCfg] = useState<ConfigWhatsApp | null>(null);
  const [destino, setDestino] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const aplicar = useCallback((r: { whatsapp: WhatsApp; config: ConfigWhatsApp } | undefined, comDestino = false) => {
    if (!r) return;
    setZap(r.whatsapp); setCfg(r.config);
    if (comDestino) setDestino(r.config.destino);
  }, []);
  useEffect(() => { void tentar(adminApi.whatsapp).then((r) => aplicar(r, true)); }, [aplicar]);
  // Enquanto espera o QR ou a conexão, confere a cada 3 s (o QR do WhatsApp troca sozinho a cada ~20 s).
  const esperando = zap ? ['iniciando', 'conectando', 'qr', 'substituido'].includes(zap.estado) : false;
  useEffect(() => {
    if (!esperando) return;
    const t = setInterval(() => { void adminApi.whatsapp().then((r) => aplicar(r)).catch(() => {}); }, 3000);
    return () => clearInterval(t);
  }, [esperando, aplicar]);

  const agir = async (f: () => Promise<{ whatsapp: WhatsApp; config: ConfigWhatsApp }>, ok?: string) => {
    setOcupado(true);
    aplicar(await tentar(f, ok));
    setOcupado(false);
  };
  const desconectar = async () => {
    if (!(await confirmar('Desconectar o WhatsApp?', 'Os avisos param até você ler um QR code de novo.', { ok: 'Desconectar', perigo: true }))) return;
    await agir(adminApi.desconectarWhatsapp, 'WhatsApp desconectado');
  };
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    await agir(() => adminApi.salvarWhatsapp({ destino }), 'Número salvo');
  };
  const alternar = (campo: 'avisarComprovante' | 'avisarCadastro' | 'avisarChat', v: boolean) => void agir(() => adminApi.salvarWhatsapp({ [campo]: v }));

  if (!zap || !cfg) return <EsqueletoLinhas linhas={6} />;
  const conectado = zap.estado === 'conectado';
  return (
    <div className="adm-duas">
      <section className="adm-bloco adm-zap">
        <h3>Conexão</h3>
        <p className={`adm-zap-estado ${zap.estado}`}><i aria-hidden="true" />{NOME_ESTADO_ZAP[zap.estado] ?? zap.estado}
          {conectado && zap.numero ? <> · <strong>+{zap.numero}</strong>{zap.nome ? ` (${zap.nome})` : ''}</> : null}</p>
        {zap.erro && <p className="adm-fraco">{zap.erro}</p>}
        {zap.estado === 'indisponivel' && (
          <p className="adm-fraco">Este servidor está sem a ponte do WhatsApp. Atualize para a versão mais nova da imagem (ela já vem com tudo).</p>
        )}
        {zap.estado === 'qr' && zap.qrSvg && (
          <div className="adm-zap-qr-caixa">
            <div className="adm-zap-qr" dangerouslySetInnerHTML={{ __html: zap.qrSvg }} />
            <ol className="adm-fraco">
              <li>Abra o WhatsApp no celular que vai mandar os avisos.</li>
              <li>Toque em <strong>Mais opções</strong> (⋮) ou <strong>Configurações</strong> › <strong>Aparelhos conectados</strong>.</li>
              <li>Toque em <strong>Conectar um aparelho</strong> e aponte para este QR code.</li>
            </ol>
          </div>
        )}
        {(zap.estado === 'conectando' || zap.estado === 'iniciando') && <EsqueletoBloco quadrado rotulo="Gerando o QR code" />}
        <div className="adm-acoes">
          {conectado ? <>
            <button className="adm-secundario perigo" disabled={ocupado} onClick={() => void desconectar()}>Desconectar</button>
            <button className="adm-primario" disabled={ocupado} onClick={() => void tentar(adminApi.testarWhatsapp, 'Mensagem de teste enviada')}>Mandar teste</button>
          </> : zap.estado === 'desligado' && (
            <button className="adm-primario" disabled={ocupado} onClick={() => void agir(adminApi.conectarWhatsapp)}>Gerar QR code</button>
          )}
          {(zap.estado === 'qr' || zap.estado === 'substituido') && (
            <button className="adm-secundario" disabled={ocupado} onClick={() => void agir(adminApi.desconectarWhatsapp)}>Cancelar</button>
          )}
        </div>
      </section>
      <section className="adm-bloco">
        <h3>Avisos</h3>
        <form className="adm-form" onSubmit={salvar}>
          <Campo rotulo="Quem recebe os avisos (WhatsApp com DDD)">
            <input inputMode="tel" value={destino} placeholder="Vazio = o próprio número conectado" onChange={(e) => setDestino(e.target.value)} />
          </Campo>
          <small className="adm-fraco">Vazio: os avisos chegam no chat “Mensagem para mim” do número conectado. Pode pôr mais de um, separados por vírgula. Só esses números podem liberar acesso pelo WhatsApp.</small>
          <div className="adm-acoes"><button className="adm-primario" disabled={ocupado || destino === cfg.destino}>Salvar número</button></div>
        </form>
        <label className="adm-check"><input type="checkbox" checked={cfg.avisarComprovante} disabled={ocupado} onChange={(e) => alternar('avisarComprovante', e.target.checked)} /> Avisar quando um cliente mandar comprovante (com a imagem)</label>
        <label className="adm-check"><input type="checkbox" checked={cfg.avisarCadastro} disabled={ocupado} onChange={(e) => alternar('avisarCadastro', e.target.checked)} /> Avisar quando alguém criar conta</label>
        <label className="adm-check"><input type="checkbox" checked={cfg.avisarChat ?? true} disabled={ocupado} onChange={(e) => alternar('avisarChat', e.target.checked)} /> Avisar mensagem nova no chat (com o painel fechado)</label>
        <h3 className="adm-zap-sub">Liberar pelo WhatsApp</h3>
        <ul className="adm-fraco adm-zap-comandos">
          <li>Responda o aviso do comprovante com <strong>ok</strong>: libera os dias do plano.</li>
          <li><strong>liberar 12</strong> aprova o comprovante nº 12; <strong>liberar 12 30</strong> soma 30 dias.</li>
          <li><strong>recusar 12 motivo</strong> recusa; <strong>pendentes</strong> lista o que falta aprovar.</li>
        </ul>
      </section>
    </div>
  );
}

/* ───────────── provedores de vídeo (balancer) ───────────── */

const NOME_SITUACAO: Record<Saude['situacao'], [string, string]> = {
  ok: ['No ar', 'verde'], instavel: ['Instável', 'amarelo'], testando: ['Testando', 'azul'],
  fora: ['Fora', 'vermelho'], 'sem dados': ['Sem dados', 'cinza'],
};
const NOME_TIPO: Record<string, string> = { filme: 'Filmes', serie: 'Séries', canal: 'Canais' };

function SeloSaude({ s }: { s: Saude | null | undefined }) {
  const [nome, cor] = NOME_SITUACAO[s?.situacao ?? 'sem dados'] ?? NOME_SITUACAO['sem dados'];
  return <span className={`adm-selo ${cor}`}>{nome}</span>;
}

function textoSaude(s: Saude | null | undefined): string {
  if (!s || !s.tentativas) return 'Ainda sem tentativas.';
  const partes = [`${Math.round((s.taxa ?? 0) * 100)}% de acerto em ${s.tentativas}`];
  if (s.msMedio) partes.push(`${s.msMedio} ms`);
  if (s.foraAte) partes.push(`pausado até ${dataHora(s.foraAte)}`);
  return partes.join(' · ');
}

const CONTROLES: { valor: ControleProvedor; rotulo: string }[] = [
  { valor: 'auto', rotulo: 'Automático' },
  { valor: 'ligado', rotulo: 'Sempre ligado' },
  { valor: 'desligado', rotulo: 'Sempre desligado' },
];

function CartaoProvedor({ p, ordem, aoMudar }: { p: ProvedorVideo; ordem: number; aoMudar: (p: ProvedorVideo) => void }) {
  const [dominios, setDominios] = useState(p.dominios.filter((d) => !p.dominiosAprendidos.includes(d)).join('\n'));
  const [ocupado, setOcupado] = useState(false);
  const agir = async (f: () => Promise<{ provedor: ProvedorVideo }>, ok?: string) => {
    setOcupado(true);
    const r = await tentar(f, ok);
    setOcupado(false);
    if (r) {
      aoMudar(r.provedor);
      setDominios(r.provedor.dominios.filter((d) => !r.provedor.dominiosAprendidos.includes(d)).join('\n'));
    }
  };
  const salvar = (e: FormEvent) => {
    e.preventDefault();
    void agir(() => adminApi.editarProvedor(p.id, {
      dominios: dominios.split(/[\s,]+/).map((d) => d.trim()).filter(Boolean),
    }), 'Domínios salvos');
  };
  const mudou = dominios !== p.dominios.filter((d) => !p.dominiosAprendidos.includes(d)).join('\n');
  return (
    <section className="adm-bloco adm-provedor">
      <div className="adm-provedor-topo">
        <h3>{ordem}. {p.nome}</h3>
        <SeloSaude s={p.saude} />
        <span className={`adm-selo ${p.ligado ? 'verde' : 'cinza'}`}>{p.ligado ? (p.papel === 'reserva' ? 'Em uso (reserva)' : 'Em uso') : 'Fora'}</span>
      </div>
      <p className="adm-fraco"><b>{p.motivo}</b></p>
      <p className="adm-fraco">{p.tipos.map((t) => NOME_TIPO[t] ?? t).join(', ')} · {p.modo === 'iframe' ? 'player em página (só navegador e celular)' : 'link direto'} · {p.idioma}</p>
      {p.observacao && <p className="adm-fraco">{p.observacao}</p>}
      <p className="adm-fraco">Regra: {p.regra}</p>
      <p className="adm-fraco">{textoSaude(p.saude)}{p.saude?.ultimoErro ? ` · último erro: ${p.saude.ultimoErro}` : ''}</p>
      <ul className="adm-provedor-dominios">
        {p.saudeDominios.map((d) => (
          <li key={d.dominio}>
            <span className="adm-mono">{d.dominio}</span> <SeloSaude s={d} />
            {p.dominiosAprendidos.includes(d.dominio) && <span className="adm-selo azul">achado sozinho</span>}
          </li>
        ))}
      </ul>
      <div className="adm-acoes">
        <button type="button" className="adm-secundario" disabled={ocupado} onClick={() => void agir(() => adminApi.testarProvedor(p.id), 'Teste feito')}>Testar agora</button>
      </div>
      <details className="adm-provedor-avancado">
        <summary>Só em emergência: fixar à mão ou trocar domínios</summary>
        <div className="adm-botoes" role="radiogroup" aria-label="Controle">
          {CONTROLES.map((c) => (
            <button key={c.valor} type="button" role="radio" aria-checked={p.controle === c.valor} disabled={ocupado}
              className={p.controle === c.valor ? 'adm-primario' : 'adm-secundario'}
              onClick={() => void agir(() => adminApi.editarProvedor(p.id, { controle: c.valor }), c.valor === 'auto' ? 'Voltou para o automático' : 'Fixado à mão')}>
              {c.rotulo}
            </button>
          ))}
        </div>
        {p.controle !== 'auto' && <small className="adm-fraco">Fixado à mão: a regra automática não mexe neste até você voltar para Automático.</small>}
        <form className="adm-form" onSubmit={salvar}>
          <Campo rotulo="Domínios, um por linha (o balancer roda entre eles sozinho e acha os novos quando o site muda de endereço)">
            <textarea rows={Math.max(2, p.dominios.length)} value={dominios} spellCheck={false} onChange={(e) => setDominios(e.target.value)} />
          </Campo>
          <small className="adm-fraco">Vazio volta para os domínios padrão: {p.dominiosPadrao.join(', ')}.</small>
          <div className="adm-acoes">
            <button className="adm-primario" disabled={ocupado || !mudou}>Salvar domínios</button>
          </div>
        </form>
      </details>
    </section>
  );
}

function MonitoramentoAdmin() {
  const [d, setD] = useState<Monitoramento | null>(null);
  const carregar = useCallback(() => { void tentar(adminApi.monitoramento).then((x) => x && setD(x)); }, []);
  useEffect(() => { carregar(); const t = window.setInterval(carregar, 30000); return () => window.clearInterval(t); }, [carregar]);
  if (!d) return <EsqueletoLinhas linhas={7} />;
  const pctMem = d.memoria.totalBytes ? Math.round(d.memoria.usadaBytes / d.memoria.totalBytes * 100) : 0;
  return <>
    <div className="adm-barra"><p className="adm-fraco">Indicadores coletados do processo e do banco OVION. Atualização automática a cada 30 segundos.</p>
      <button className="adm-secundario" onClick={carregar}>Atualizar agora</button></div>
    <div className="adm-destaques">
      <div className="adm-destaque"><span>Banco de dados</span><strong>{d.latenciaBancoMs} ms</strong><small>Consulta simples · saudável</small></div>
      <div className="adm-destaque"><span>Sessões ativas</span><strong>{d.sessoesAtivas}</strong><small>Atividade nos últimos 15 minutos</small></div>
      <div className="adm-destaque"><span>Reproduções ativas</span><strong>{d.reproducoesAtivas}</strong><small>Heartbeat nos últimos 75 segundos</small></div>
      <div className="adm-destaque"><span>Tráfego em 24 horas</span><strong>{tamanho(d.trafego24hBytes)}</strong><small>Registrado pelo OVION</small></div>
      <div className="adm-destaque"><span>Falhas de login</span><strong>{d.falhasLogin24h}</strong><small>Últimas 24 horas</small></div>
    </div>
    <div className="adm-duas" style={{ marginTop: 16 }}>
      <section className="adm-bloco"><h3>Recursos do servidor</h3>
        <p className="adm-fraco">Memória utilizada: {tamanho(d.memoria.usadaBytes)} / {d.memoria.totalBytes ? tamanho(d.memoria.totalBytes) : 'indisponível'} ({pctMem}%)</p>
        <div className="adm-medidor"><i style={{ width: `${pctMem}%` }} /></div>
        <p className="adm-fraco" style={{ marginTop: 18 }}>Disco: {tamanho(d.disco.usadoBytes)} / {tamanho(d.disco.totalBytes)} ({d.disco.percentual}%)</p>
        <div className="adm-medidor"><i style={{ width: `${Math.min(100, d.disco.percentual)}%` }} /></div>
        <p className="adm-fraco" style={{ marginTop: 18 }}>Livre: {tamanho(d.disco.livreBytes)}</p>
      </section>
      <section className="adm-bloco"><h3>Processo OVION</h3>
        <p>Estado: <span className="adm-selo verde">Operacional</span></p>
        <p className="adm-fraco">Tempo ativo: {duracao(d.uptimeSegundos)}</p>
        <p className="adm-fraco">Carga do sistema (1, 5 e 15 min): {d.cpuCarga.length ? d.cpuCarga.join(' · ') : 'Não disponível neste sistema'}</p>
        <p className="adm-fraco">Última coleta: {dataHora(d.coletadoEm)}</p>
      </section>
    </div>
    <section className="adm-bloco" style={{ marginTop: 16 }}>
      <h3>O que está sendo assistido agora</h3>
      {d.titulosAtivos.length ? <Rolagem><table className="adm-tabela"><thead><tr><th>Conteúdo</th><th>Reproduções ativas</th></tr></thead>
        <tbody>{d.titulosAtivos.map((x) => <tr key={x.titulo}><td>{x.titulo}</td><td>{x.quantidade}</td></tr>)}</tbody></table></Rolagem>
        : <Vazio texto="Nenhuma reprodução ativa identificada neste momento." />}
    </section>
    <section className="adm-bloco" style={{ marginTop: 16 }}>
      <h3>Próximas melhorias operacionais</h3>
      <p className="adm-fraco">Esta primeira versão mede o processo, disco, memória, banco, sessões, reproduções e tráfego. Métricas de latência de início de vídeo, buffering por dispositivo e alertas externos dependem de instrumentação adicional no player e de um destino de alertas.</p>
    </section>
  </>;
}


/** Um cartão por situação (no canal, na fila, enviando, com erro) com o nome dos filmes de cada uma. */
function QuadroTelegram({ d }: { d: PainelTelegram }) {
  const fila = d.andamento.filter((x) => x.status === 'pendente');
  const enviando = d.andamento.filter((x) => x.status !== 'pendente');
  const rotulo = (x: TelegramArquivoAdmin) => `${x.titulo}${x.temporada || x.episodio ? ` T${x.temporada}E${x.episodio}` : ''}`;
  const ir = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const cartoes: { chave: string; cor: string; nome: string; total: number; legenda: string; itens: TelegramArquivoAdmin[]; vazio: string; alvo: string; extra?: (x: TelegramArquivoAdmin) => string }[] = [
    { chave: 'canal', cor: 'verde', nome: 'No canal', total: d.concluidos, alvo: 'tg-canal',
      legenda: d.bytesNoCanal ? `${tamanho(d.bytesNoCanal)} guardados` : 'Tocam direto do Telegram',
      itens: d.arquivados, vazio: 'Nenhum filme no canal ainda.', extra: (x) => tamanho(x.tamanhoBytes) },
    { chave: 'fila', cor: 'amarelo', nome: 'Na fila', total: d.naFila ?? fila.length, alvo: 'tg-andamento',
      legenda: !d.ligado ? 'Parado: Telegram desligado' : d.soOcioso && d.alguemAssistindo ? 'Esperando ninguém assistir' : 'Esperando a vez',
      itens: fila, vazio: 'Ninguém na fila.' },
    { chave: 'enviando', cor: 'azul', nome: 'Enviando agora', total: d.enviandoAgora ?? enviando.length, alvo: 'tg-andamento',
      legenda: d.limiteMbps ? `Até ${d.limiteMbps} Mbps` : 'Sem limite de velocidade',
      itens: enviando, vazio: 'Nada sendo enviado.',
      extra: (x) => (x.tamanhoBytes > 0 && x.enviadosBytes > 0 ? `${Math.min(100, Math.round((x.enviadosBytes / x.tamanhoBytes) * 100))}%` : 'preparando') },
    { chave: 'erro', cor: 'vermelho', nome: 'Com erro', total: d.falhas, alvo: 'tg-falhas',
      legenda: d.falhas ? 'Não foram para o canal' : 'Tudo certo',
      itens: d.falhados, vazio: 'Nenhum erro.' },
  ];
  return <div className="adm-tg-quadro">
    {cartoes.map((c) => <button key={c.chave} type="button" className={`adm-tg-cartao ${c.cor}`}
      onClick={() => c.total > 0 && ir(c.alvo)} title={c.total > 0 ? 'Ver a lista completa' : undefined}>
      <span className="adm-tg-topo"><i />{c.nome}</span>
      <strong>{c.total}</strong>
      <small>{c.legenda}</small>
      {c.itens.length === 0 ? <em className="adm-tg-vazio">{c.vazio}</em>
        : <ul>{c.itens.slice(0, 6).map((x) => <li key={x.id}><span>{rotulo(x)}</span>{c.extra && <b>{c.extra(x)}</b>}</li>)}
          {c.total > 6 && <li className="adm-tg-mais">e mais {c.total - 6}</li>}</ul>}
    </button>)}
  </div>;
}

function TelegramAdmin() {
  const [d, setD] = useState<PainelTelegram | null>(null);
  const [busca, setBusca] = useState('');
  const carregar = useCallback(() => { void tentar(adminApi.telegram).then((x) => x && setD(x)); }, []);
  // Enquanto algo está sendo enviado, atualiza a cada 3 s para o progresso andar; parado, a cada 15 s.
  const enviando = (d?.andamento.length ?? 0) > 0;
  useEffect(() => { carregar(); const t = window.setInterval(carregar, enviando ? 3000 : 15000); return () => window.clearInterval(t); }, [carregar, enviando]);
  const nome = (x: TelegramArquivoAdmin) => x.titulo;
  const [salvando, setSalvando] = useState(false);
  const ajustar = async (mudanca: { ligado?: boolean; limiteMbps?: number; soOcioso?: boolean }, aviso: string) => {
    setSalvando(true);
    try { const r = await tentar(() => adminApi.ajustarTelegram(mudanca), aviso); if (r) setD(r); } finally { setSalvando(false); }
  };
  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (d?.arquivados ?? []).filter((x) => !termo || x.titulo.toLowerCase().includes(termo));
  }, [d, busca]);
  return <>
    <div className="adm-barra"><p className="adm-fraco">Todo filme da sua lista assistido pela primeira vez vai sozinho para o canal; das próximas vezes ele toca de lá. Nada é gravado no servidor.</p>
      <button className="adm-secundario" onClick={carregar}>Atualizar</button></div>
    {!d ? <EsqueletoLinhas linhas={6} /> : <>
      <section className="adm-bloco" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ margin: 0 }}>Telegram {d.ligado ? 'ligado' : 'desligado'}</h3>
          <p className="adm-fraco" style={{ margin: '4px 0 0' }}>{d.ligado
            ? 'Filmes novos assistidos vão para o canal, e os que já estão lá tocam de lá.'
            : 'Nada vai para o canal e nada toca de lá: o app usa só as origens (listas e APIs). O bot também fica parado.'}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <label className="adm-fraco" style={{ display: 'flex', alignItems: 'center', gap: 8 }}
            title="Não divide a conta IPTV nem a VM com quem está assistindo. Se alguém começar a assistir no meio do envio, ele para e recomeça depois.">
            <input type="checkbox" checked={d.soOcioso} disabled={salvando}
              onChange={(e) => void ajustar({ soOcioso: e.target.checked }, e.target.checked ? 'Envia só com ninguém assistindo' : 'Envia a qualquer hora')} />
            Só enviar com ninguém assistindo
          </label>
          <label className="adm-fraco" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>Velocidade máxima
            <select value={d.limiteMbps} disabled={salvando}
              onChange={(e) => void ajustar({ limiteMbps: Number(e.target.value) }, 'Velocidade de envio atualizada')}>
              {[0, 100, 50, 20, 10, 5].map((v) => <option key={v} value={v}>{v === 0 ? 'Sem limite' : `${v} Mbps`}</option>)}
            </select>
          </label>
          <button className={d.ligado ? 'adm-secundario' : 'adm-primario'} disabled={salvando}
            onClick={() => void ajustar({ ligado: !d.ligado }, d.ligado ? 'Telegram desligado' : 'Telegram ligado')}>
            {d.ligado ? 'Desligar Telegram' : 'Ligar Telegram'}</button>
        </div>
      </section>
      {!d.configurado && <p className="adm-alerta" style={{ margin: '0 0 12px' }}>Telegram incompleto: falta {d.faltando.join(', ')}.</p>}
      <QuadroTelegram d={d} />

      <section id="tg-andamento" className="adm-bloco" style={{ marginTop: 16 }}><h3>Enviando agora</h3>
        {d.andamento.length === 0 ? <Vazio texto={d.ligado ? 'Nenhum envio em andamento. Assim que alguém assistir um filme novo da lista, ele aparece aqui.' : 'Telegram desligado.'} />
          : <div className="adm-lista">{d.andamento.map((x) => {
            const pct = x.tamanhoBytes > 0 ? Math.min(100, Math.round((x.enviadosBytes / x.tamanhoBytes) * 100)) : 0;
            const naFila = x.status === 'pendente';
            return <div key={x.id} className="adm-lista-item" style={{ display: 'block' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <strong>{nome(x)}{x.temporada || x.episodio ? <small className="adm-fraco"> · T{x.temporada}E{x.episodio}</small> : null}</strong>
                <small className="adm-fraco">{naFila ? (!d.ligado ? 'Parado' : d.soOcioso && d.alguemAssistindo ? 'Esperando ninguém estar assistindo' : 'Na fila') : x.enviadosBytes > 0 ? `${tamanho(x.enviadosBytes)} de ${tamanho(x.tamanhoBytes)} · ${pct}%` : 'Preparando…'}</small>
              </div>
              <div className="adm-medidor" style={{ marginTop: 8 }}><i style={{ width: `${naFila ? 0 : pct}%` }} /></div>
            </div>;
          })}</div>}
      </section>

      {d.falhados.length > 0 && <section id="tg-falhas" className="adm-bloco" style={{ marginTop: 16 }}><h3>Falharam</h3>
        <Rolagem><table className="adm-tabela">
          <thead><tr><th>Filme</th><th>Motivo</th><th>Quando</th><th /></tr></thead>
          <tbody>{d.falhados.map((x) => <tr key={x.id}>
            <td data-rotulo="Filme"><strong>{nome(x)}</strong></td>
            <td data-rotulo="Motivo"><small className="adm-erro">{x.erro || 'Erro desconhecido'}</small></td>
            <td data-rotulo="Quando">{dataHora(x.atualizadoEm)}</td>
            <td><button className="adm-secundario" onClick={() => void tentar(() => adminApi.repetirTelegram(x.id), 'Filme recolocado na fila').then(carregar)}>Tentar novamente</button></td>
          </tr>)}</tbody>
        </table></Rolagem>
      </section>}

      <section id="tg-canal" className="adm-bloco" style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h3>No canal</h3>
          {d.arquivados.length > 0 && <input className="adm-busca" placeholder="Buscar filme" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 280 }} />}
        </div>
        {d.arquivados.length === 0 ? <Vazio texto="Nenhum filme no canal ainda." />
          : filtrados.length === 0 ? <Vazio texto="Nenhum filme com esse nome." />
          : <Rolagem><table className="adm-tabela">
            <thead><tr><th>Filme</th><th>Categoria</th><th>Tamanho</th><th>Enviado em</th><th /></tr></thead>
            <tbody>{filtrados.map((x) => <tr key={x.id}>
              <td data-rotulo="Filme"><strong>{nome(x)}</strong>{x.temporada || x.episodio ? <small className="adm-fraco"> T{x.temporada}E{x.episodio}</small> : null}</td>
              <td data-rotulo="Categoria">{x.categoria}</td>
              <td data-rotulo="Tamanho">{tamanho(x.tamanhoBytes)}</td>
              <td data-rotulo="Enviado em">{dataHora(x.atualizadoEm)}</td>
              <td><button className="adm-secundario" title="Envia de novo (por exemplo, um vídeo que chegou distorcido). O antigo sai do canal quando o novo ficar pronto."
                onClick={() => void tentar(() => adminApi.repetirTelegram(x.id), 'Filme na fila para enviar de novo').then(carregar)}>Enviar de novo</button></td>
            </tr>)}</tbody>
          </table></Rolagem>}
      </section>
    </>}
  </>;
}

function Provedores() {
  const [d, setD] = useState<PainelProvedores | null>(null);
  const carregar = useCallback(() => { void tentar(adminApi.provedores).then((r) => r && setD(r)); }, []);
  useEffect(carregar, [carregar]);
  const trocar = (p: ProvedorVideo) => setD((x) => x && { ...x, provedores: x.provedores.map((o) => (o.id === p.id ? p : o)) });
  const religar = async (host: string) => {
    if (await tentar(() => adminApi.religarServidor(host), 'Servidor liberado')) carregar();
  };
  if (!d) return <EsqueletoLinhas linhas={6} />;
  const comProblema = d.servidores.filter((s) => s.situacao === 'fora' || s.situacao === 'instavel' || s.situacao === 'testando');
  return (
    <>
      <div className="adm-barra">
        <p className="adm-fraco adm-provedores-intro">
          Tudo aqui é automático: cada provedor tem a sua regra, a ordem sai da saúde de cada um (português primeiro),
          quem falha sai sozinho e volta sozinho quando os testes de 5 em 5 minutos passam, e os domínios rodam sozinhos.
          O cliente não preenche nada: se um player não abrir, ele só escolhe outro.
        </p>
        <button className="adm-secundario" onClick={carregar}>Atualizar</button>
      </div>
      <div className="adm-duas">
        {!d.ligadosNoServidor && (
          <section className="adm-bloco"><p className="adm-fraco">Os provedores estão desligados no servidor (OVION_PROVEDORES=0). Tire essa variável da stack para eles voltarem.</p></section>
        )}
        {d.provedores.map((p, i) => <CartaoProvedor key={p.id} p={p} ordem={i + 1} aoMudar={trocar} />)}
        {(d.listas ?? []).map((l) => (
          <section key={l.id} className="adm-bloco">
            <div className="adm-provedor-topo">
              <h3>{l.nome}</h3>
              <SeloSaude s={l.ligada ? l.saude : { situacao: 'sem dados' }} />
              {!l.ligada && <span className="adm-selo cinza">Desligada</span>}
            </div>
            <p className="adm-fraco">
              {l.id === 'canais'
                ? 'Ao vivo automático: entra quando o cliente está sem lista de canais ou a lista não responde.'
                : 'Rádios automáticas: entram quando o cliente está sem lista ou a lista não responde.'}
            </p>
            <p className="adm-fraco">
              {l.itens ? `${l.itens} ${l.id === 'canais' ? 'canais' : 'rádios'}` : 'Ainda não baixada (baixa no primeiro pedido)'}
              {l.atualizadoEm ? ` · atualizada em ${dataHora(l.atualizadoEm)}` : ''}
              {l.saude?.ultimoErro ? ` · último erro: ${l.saude.ultimoErro}` : ''}
            </p>
          </section>
        ))}
        <section className="adm-bloco">
          <div className="adm-provedor-topo"><h3>OMDb</h3><SeloSaude s={d.omdb.configurado ? d.omdb.saude : { situacao: 'sem dados' }} /></div>
          <p className="adm-fraco">
            {d.omdb.configurado
              ? `Reserva das fichas (sinopse, nota, elenco) quando o TMDB não responde. ${textoSaude(d.omdb.saude)}`
              : 'Sem chave. Para ligar, ponha a chave do OMDb na variável OVION_OMDB_CHAVE do servidor e reinicie.'}
          </p>
        </section>
        {d.ondeAssistir && (
          <section className="adm-bloco">
            <div className="adm-provedor-topo">
              <h3>Onde assistir (TMDB · JustWatch)</h3>
              <span className={`adm-selo ${d.ondeAssistir.configurado ? 'verde' : 'cinza'}`}>{d.ondeAssistir.configurado ? 'Em uso' : 'Sem chave'}</span>
            </div>
            <p className="adm-fraco">
              Na ficha de cada filme e série: em quais serviços oficiais do Brasil o título está (assinatura, grátis,
              aluguel ou compra). Vem no mesmo pedido da ficha do TMDB, sem custo a mais. Não é fonte de vídeo.
            </p>
            {!d.ondeAssistir.configurado && (
              <p className="adm-fraco">Usa a chave do TMDB: ponha na variável OVION_TMDB_CHAVE do servidor e reinicie.</p>
            )}
          </section>
        )}
      </div>
      <h3 className="adm-provedores-titulo">Servidores de vídeo {comProblema.length > 0 && <span className="adm-selo vermelho">{comProblema.length} com problema</span>}</h3>
      <p className="adm-fraco">O que os aparelhos contam ao tocar. Servidor fora vai para o fim da fila de links (não some) até voltar a responder.</p>
      {d.servidores.length === 0 ? <Vazio texto="Nenhum aparelho contou nada ainda." /> : (
        <Rolagem>
          <table className="adm-tabela">
            <thead><tr><th>Servidor</th><th>Situação</th><th>Acerto</th><th>Tempo</th><th>Último erro</th><th /></tr></thead>
            <tbody>
              {d.servidores.map((s) => (
                <tr key={s.host}>
                  <td data-rotulo="Servidor" className="adm-mono">{s.host}</td>
                  <td data-rotulo="Situação"><SeloSaude s={s} />{s.foraAte ? <small className="adm-fraco"> até {dataHora(s.foraAte)}</small> : null}</td>
                  <td data-rotulo="Acerto">{s.tentativas ? `${Math.round((s.taxa ?? 0) * 100)}% de ${s.tentativas}` : '—'}</td>
                  <td data-rotulo="Tempo">{s.msMedio ? `${s.msMedio} ms` : '—'}</td>
                  <td data-rotulo="Último erro">{s.ultimoErro || '—'}</td>
                  <td className="adm-acoes-celula">
                    {s.situacao !== 'ok' && s.situacao !== 'sem dados' && (
                      <div className="adm-botoes"><button onClick={() => void religar(s.host)}>Liberar</button></div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      )}
    </>
  );
}

/* ───────────── acessos e sessões ───────────── */

function aparelhoCurto(agente: string, aparelho: string): string {
  if (aparelho) return aparelho;
  if (/Tizen/i.test(agente)) return 'TV Samsung';
  if (/Web0S|webOS/i.test(agente)) return 'TV LG';
  if (/Android/i.test(agente)) return 'Android';
  if (/iPhone|iPad/i.test(agente)) return 'iPhone/iPad';
  if (/Windows/i.test(agente)) return 'Windows';
  if (/Mac OS/i.test(agente)) return 'Mac';
  return agente ? agente.slice(0, 40) : '—';
}

const MOTIVOS: Record<string, string> = {
  senha: 'Senha errada', bloqueada: 'Conta suspensa', bloqueado: 'Muitas tentativas', codigo: 'Código errado', 'sem-conta': 'Sem conta',
};

function TabelaAcessos({ lista, compacta }: { lista: Acesso[]; compacta?: boolean }) {
  return (
    <Rolagem>
      <table className="adm-tabela">
        {!compacta && <thead><tr><th>Quando</th><th>E-mail</th><th>Resultado</th><th>Como</th><th>Aparelho</th><th>IP</th></tr></thead>}
        <tbody>
          {lista.map((a) => (
            <tr key={a.id}>
              <td data-rotulo="Quando">{dataHora(a.em)}</td>
              <td data-rotulo="E-mail">{a.email}</td>
              <td data-rotulo="Resultado">{a.sucesso ? <span className="adm-selo verde">Entrou</span> : <span className="adm-selo vermelho">{MOTIVOS[a.motivo] ?? 'Recusado'}</span>}</td>
              {!compacta && <td data-rotulo="Como">{{ senha: 'Senha', cadastro: 'Cadastro', codigo: 'Código', qr: 'QR da TV', admin: 'Super admin' }[a.metodo] ?? a.metodo}</td>}
              {!compacta && <td data-rotulo="Aparelho">{aparelhoCurto(a.agente, a.aparelho)}</td>}
              {!compacta && <td data-rotulo="IP" className="adm-mono">{a.ip || '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </Rolagem>
  );
}

function TabelaSessoes({ lista, aoMudar, comEmail }: { lista: Sessao[]; aoMudar: () => void; comEmail?: boolean }) {
  const [agora] = useState(() => Date.now());
  if (lista.length === 0) return <Vazio texto="Nenhum aparelho conectado." />;
  return (
    <Rolagem>
      <table className="adm-tabela">
        <thead><tr>{comEmail && <th>Usuário</th>}<th>Aparelho</th><th>Visto</th><th>Entrou</th><th>IP</th><th /></tr></thead>
        <tbody>
          {lista.map((s) => (
            <tr key={s.id}>
              {comEmail && <td data-rotulo="Usuário">{s.email}</td>}
              <td data-rotulo="Aparelho"><span className="adm-aparelho">{agora - s.vistaEm < 15 * 60_000 && <span className="adm-online" title="Online" />} {aparelhoCurto(s.agente, s.aparelho)} {s.porAdmin && <span className="adm-selo amarelo">Super admin</span>}</span>
                {s.assistindo && <small className="adm-assistindo-agora">▶ {s.assistindo.titulo || 'Assistindo'}{s.assistindo.perfil ? ` · ${s.assistindo.perfil}` : ''}</small>}</td>
              <td data-rotulo="Visto">{dataHora(s.vistaEm)}</td>
              <td data-rotulo="Entrou">{dataHora(s.criadaEm)}</td>
              <td data-rotulo="IP" className="adm-mono">{s.ip || '—'}</td>
              <td className="adm-acoes-celula"><div className="adm-botoes"><button className="perigo" onClick={async () => { if (await tentar(() => adminApi.encerrarSessao(s.id), 'Aparelho desconectado')) aoMudar(); }}>Desconectar</button></div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Rolagem>
  );
}

/** Aparelhos em que o painel não pede o código do 2FA (marcados ao digitar o código). */
function AparelhosDoPainel({ estado, aoMudar }: { estado: Estado2fa; aoMudar: (e: Estado2fa) => void }) {
  const lista = estado.aparelhos ?? [];
  const esquecer = async (a: AparelhoLembrado) => {
    const aviso = a.este ? 'É este aparelho: na próxima vez que entrar, o painel pede o código de novo.' : 'Na próxima vez que entrar por ele, o painel pede o código de novo.';
    if (!(await confirmar(`Esquecer ${a.nome}?`, aviso, { ok: 'Esquecer' }))) return;
    const r = await tentar(() => adminApi.esquecerAparelho2fa(a.id), 'Aparelho esquecido');
    if (r) aoMudar(r);
  };
  const esquecerTodos = async () => {
    if (!(await confirmar('Esquecer todos os aparelhos?', 'Todos (este também) voltam a pedir o código do app autenticador na próxima vez.', { ok: 'Esquecer todos', perigo: true }))) return;
    const r = await tentar(() => adminApi.esquecerAparelhos2fa(), 'Aparelhos esquecidos');
    if (r) aoMudar(r);
  };
  return (
    <>
      <p className="adm-fraco">
        {estado.lembrarDias
          ? `Nestes aparelhos o painel não pede o código do app autenticador. Um aparelho que fica ${estado.lembrarDias} dias sem abrir o painel volta a pedir. Trocar a senha esquece todos.`
          : 'O servidor está configurado para não lembrar aparelhos (OVION_ADMIN_2FA_LEMBRAR_DIAS=0): o código é pedido em toda sessão.'}
      </p>
      {lista.length === 0 ? <Vazio texto="Nenhum aparelho lembrado. Marque “Não pedir o código de novo neste aparelho” ao digitar o código." /> : (
        <Rolagem>
          <table className="adm-tabela">
            <thead><tr><th>Aparelho</th><th>Último uso</th><th>Lembrado em</th><th>IP</th><th /></tr></thead>
            <tbody>
              {lista.map((a) => (
                <tr key={a.id}>
                  <td data-rotulo="Aparelho">{a.nome} {a.este && <span className="adm-selo verde">Este aparelho</span>}</td>
                  <td data-rotulo="Último uso">{dataHora(a.usadoEm)}</td>
                  <td data-rotulo="Lembrado em">{dataHora(a.criadoEm)}</td>
                  <td data-rotulo="IP" className="adm-mono">{a.ip || '—'}</td>
                  <td className="adm-acoes-celula"><div className="adm-botoes"><button className="perigo" onClick={() => void esquecer(a)}>Esquecer</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      )}
      {lista.length > 1 && <div className="adm-acoes"><button className="adm-secundario perigo" onClick={() => void esquecerTodos()}>Esquecer todos</button></div>}
    </>
  );
}

function Acessos({ inicial }: { inicial: string }) {
  type Aba = 'acessos' | 'falhas' | 'sessoes' | 'painel';
  const [aba, setAba] = useState<Aba>(inicial === 'falhas' || inicial === 'sessoes' || inicial === 'painel' ? inicial : 'acessos');
  const [acessos, setAcessos] = useState<Acesso[] | null>(null);
  const [sessoes, setSessoes] = useState<Sessao[] | null>(null);
  const [estado2fa, setEstado2fa] = useState<Estado2fa | null>(null);
  const carregar = useCallback(() => {
    if (aba === 'sessoes') void tentar(() => adminApi.sessoes()).then((r) => r && setSessoes(r.sessoes));
    else if (aba === 'painel') void tentar(() => adminApi.estado2fa()).then((r) => r && setEstado2fa(r));
    else void tentar(() => adminApi.acessos(aba === 'falhas')).then((r) => r && setAcessos(r.acessos));
  }, [aba]);
  useEffect(carregar, [carregar]);
  return (
    <>
      <div className="adm-barra"><div className="adm-filtros">
        {([['acessos', 'Todos os logins'], ['falhas', 'Tentativas recusadas'], ['sessoes', 'Aparelhos conectados'], ['painel', 'Aparelhos do painel']] as const).map(([v, n]) => (
          <button key={v} className={aba === v ? 'ativo' : ''} onClick={() => setAba(v)}>{n}</button>
        ))}
      </div><button className="adm-secundario" onClick={carregar}>Atualizar</button></div>
      {aba === 'painel'
        ? (!estado2fa ? <EsqueletoLinhas linhas={3} /> : <AparelhosDoPainel estado={estado2fa} aoMudar={setEstado2fa} />)
        : aba === 'sessoes'
          ? (!sessoes ? <EsqueletoLinhas linhas={6} /> : <TabelaSessoes lista={sessoes} aoMudar={carregar} comEmail />)
          : (!acessos ? <EsqueletoLinhas linhas={6} /> : acessos.length === 0 ? <Vazio texto="Nada registrado." /> : <TabelaAcessos lista={acessos} />)}
    </>
  );
}

/* ───────────── plano grátis e anúncios ───────────── */

function Anuncios() {
  const [p, setP] = useState<PainelAnuncios | null>(null);
  const [f, setF] = useState<AjustesAnuncios | null>(null);
  const carregar = useCallback(() => { void tentar(adminApi.anuncios).then((x) => { if (x) { setP(x); setF(x.ajustes); } }); }, []);
  useEffect(carregar, [carregar]);
  if (!p || !f) return <EsqueletoLinhas linhas={6} />;
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    const r = await tentar(() => adminApi.salvarAnuncios(f), 'Anúncios salvos');
    if (r) { setP(r); setF(r.ajustes); }
  };
  const total = p.dias.reduce((a, d) => ({ exibidos: a.exibidos + d.exibidos, completos: a.completos + d.completos, cliques: a.cliques + d.cliques }),
    { exibidos: 0, completos: 0, cliques: 0 });
  const num = (v: string, min: number) => Math.max(min, Number(v) || min);
  return (
    <div className="adm-duas">
      <section className="adm-bloco">
        <h3>Plano grátis com anúncios</h3>
        <p className="adm-fraco">Sem assinatura paga, o cliente usa o Ovion de graça e vê intervalos comerciais no meio do filme. Quem assina não vê anúncio. Hoje: <strong>{p.clientesNoGratis}</strong> cliente{p.clientesNoGratis === 1 ? '' : 's'} no grátis.</p>
        <form className="adm-form" onSubmit={(e) => void salvar(e)}>
          <label className="adm-check"><input type="checkbox" checked={f.gratisLigado} onChange={(e) => setF({ ...f, gratisLigado: e.target.checked })} /> Plano grátis ligado</label>
          <div className="adm-linha">
            <Campo rotulo="Telas ao mesmo tempo"><input type="number" min={1} max={10} value={f.gratisTelas} onChange={(e) => setF({ ...f, gratisTelas: num(e.target.value, 1) })} /></Campo>
            <Campo rotulo="Perfis"><input type="number" min={1} max={10} value={f.gratisPerfis} onChange={(e) => setF({ ...f, gratisPerfis: num(e.target.value, 1) })} /></Campo>
          </div>
          <label className="adm-check"><input type="checkbox" checked={f.gratisProxy} onChange={(e) => setF({ ...f, gratisProxy: e.target.checked })} /> Deixar o grátis usar o proxy de vídeo (gasta a banda do servidor)</label>
          <Campo rotulo="Tag VAST da rede de anúncios"><input type="url" placeholder="https://…" value={f.vast} onChange={(e) => setF({ ...f, vast: e.target.value })} /></Campo>
          <Campo rotulo="Vídeo próprio (MP4), se a rede não mandar anúncio"><input type="url" placeholder="https://…/anuncio.mp4" value={f.video} onChange={(e) => setF({ ...f, video: e.target.value })} /></Campo>
          <Campo rotulo="Link do vídeo próprio (opcional)"><input type="url" placeholder="https://…" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></Campo>
          <div className="adm-linha">
            <Campo rotulo="Primeiro intervalo (minutos de filme)"><input type="number" min={1} max={180} value={f.primeiroMin} onChange={(e) => setF({ ...f, primeiroMin: num(e.target.value, 1) })} /></Campo>
            <Campo rotulo="Depois, a cada (minutos)"><input type="number" min={5} max={180} value={f.intervaloMin} onChange={(e) => setF({ ...f, intervaloMin: num(e.target.value, 5) })} /></Campo>
          </div>
          <div className="adm-acoes"><button className="adm-primario">Salvar</button></div>
        </form>
      </section>
      <section className="adm-bloco">
        <h3>Últimos 30 dias</h3>
        <p><strong>{total.exibidos}</strong> anúncios exibidos · <strong>{total.completos}</strong> vistos até o fim · <strong>{total.cliques}</strong> cliques</p>
        {p.dias.length === 0 ? <Vazio texto="Nenhum anúncio exibido ainda." /> : (
          <Rolagem>
            <table className="adm-tabela">
              <thead><tr><th>Dia</th><th>Pedidos</th><th>Exibidos</th><th>Até o fim</th><th>Cliques</th><th>Falhas</th></tr></thead>
              <tbody>{[...p.dias].reverse().map((d) => (
                <tr key={d.dia}><td data-rotulo="Dia">{d.dia.split('-').reverse().join('/')}</td><td data-rotulo="Pedidos">{d.pedidos}</td>
                  <td data-rotulo="Exibidos">{d.exibidos}</td><td data-rotulo="Até o fim">{d.completos}</td>
                  <td data-rotulo="Cliques">{d.cliques}</td><td data-rotulo="Falhas">{d.falhas}</td></tr>
              ))}</tbody>
            </table>
          </Rolagem>
        )}
      </section>
    </div>
  );
}

/* ───────────── addons (padrão Stremio) ───────────── */

const NOME_RECURSO: Record<string, string> = {
  catalog: 'Fileiras de títulos', meta: 'Fichas', stream: 'Links para assistir', subtitles: 'Legendas',
  addon_catalog: 'Lista de addons', player: 'Avisos do player', library: 'Avisos da lista',
};

function Addons() {
  const [lista, setLista] = useState<AddonDoAdmin[] | null>(null);
  const [url, setUrl] = useState('');
  const [enviando, setEnviando] = useState(false);
  const carregar = useCallback(() => { void tentar(adminApi.addons).then((r) => r && setLista(r.addons)); }, []);
  useEffect(carregar, [carregar]);
  if (!lista) return <EsqueletoLinhas linhas={4} />;
  const colocar = async (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim() || enviando) return;
    setEnviando(true);
    const r = await tentar(() => adminApi.colocarAddon(url.trim()), 'Addon ligado para os clientes');
    setEnviando(false);
    if (r) { setLista(r.addons); setUrl(''); }
  };
  const ligar = async (a: AddonDoAdmin) => {
    const r = await tentar(() => adminApi.mudarAddon(a.id, { ligado: !a.ligado }), a.ligado ? 'Addon desligado' : 'Addon ligado');
    if (r) setLista(r.addons);
  };
  const mover = async (a: AddonDoAdmin, posicao: number) => {
    const r = await tentar(() => adminApi.mudarAddon(a.id, { posicao }));
    if (r) setLista(r.addons);
  };
  const tirar = async (a: AddonDoAdmin) => {
    if (!(await confirmar(`Remover ${a.nome}?`, 'Os clientes deixam de ver o que ele oferece.', { ok: 'Remover', perigo: true }))) return;
    const r = await tentar(() => adminApi.tirarAddon(a.id), 'Addon removido');
    if (r) setLista(r.addons);
  };
  return (
    <div className="adm-duas">
      <section className="adm-bloco">
        <h3>Colocar um addon</h3>
        <p className="adm-fraco">
          Cole o link do addon (o que termina em <code>manifest.json</code>, ou começa com <code>stremio://</code>).
          Ele passa a valer para todos os clientes, nos apps e no site: fileiras, fichas, links para assistir e legendas.
          Se o addon tem página de configuração, configure lá e cole o link que ela gerar.
        </p>
        <form className="adm-form" onSubmit={(e) => void colocar(e)}>
          <Campo rotulo="Link do addon"><input type="url" inputMode="url" placeholder="https://…/manifest.json" value={url} onChange={(e) => setUrl(e.target.value)} /></Campo>
          <div className="adm-acoes"><button className="adm-primario" disabled={enviando || !url.trim()}>{enviando ? 'Conferindo…' : 'Colocar'}</button></div>
        </form>
        <p className="adm-fraco">Addons de torrent e de filmes piratas não são aceitos, e links de torrent não tocam no Ovion. O perfil Kids não usa addons.</p>
      </section>
      <section className="adm-bloco">
        <h3>Ligados para os clientes</h3>
        {lista.length === 0 ? <Vazio texto="Nenhum addon ainda." /> : (
          <ul className="adm-addons">
            {lista.map((a, i) => (
              <li key={a.id} className={a.ligado ? '' : 'desligado'}>
                <div className="adm-addon-topo">
                  {a.logo ? <img src={a.logo} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <span className="adm-addon-sem-logo">{Icone.addons}</span>}
                  <div>
                    <strong>{a.nome}</strong> <small className="adm-fraco">v{a.versao}</small>
                    {!a.ligado && <span className="adm-selo cinza">Desligado</span>}
                    {a.descricao && <p className="adm-fraco">{a.descricao}</p>}
                    <p className="adm-addon-recursos">
                      {a.recursos.map((r) => <span key={r} className="adm-selo">{NOME_RECURSO[r] ?? r}</span>)}
                    </p>
                  </div>
                </div>
                <div className="adm-acoes">
                  {i > 0 && <button className="adm-secundario" onClick={() => void mover(a, i - 1)} aria-label="Subir">↑</button>}
                  {i < lista.length - 1 && <button className="adm-secundario" onClick={() => void mover(a, i + 1)} aria-label="Descer">↓</button>}
                  <button className="adm-secundario" onClick={() => void ligar(a)}>{a.ligado ? 'Desligar' : 'Ligar'}</button>
                  <button className="adm-perigo" onClick={() => void tirar(a)}>Remover</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ───────────── erros dos aparelhos ───────────── */

const NOME_TIPO_ERRO: Record<string, string> = { js: 'JavaScript', promessa: 'Promessa', player: 'Player', servidor: 'Servidor', outro: 'Outro' };

function Erros() {
  const [dias, setDias] = useState(7);
  const [r, setR] = useState<RespErros | null>(null);
  const [aberto, setAberto] = useState<number | null>(null);
  const carregar = useCallback(() => { void tentar(() => adminApi.erros(dias)).then((x) => x && setR(x)); }, [dias]);
  useEffect(carregar, [carregar]);
  const limpar = async () => {
    if (!(await confirmar('Apagar todos os erros?', 'A lista começa do zero. Os erros novos continuam chegando.', { ok: 'Apagar', perigo: true }))) return;
    await tentar(() => adminApi.limparErros(), 'Erros apagados');
    carregar();
  };
  const plataformas = r ? Object.entries(r.porPlataforma).sort((a, b) => b[1] - a[1]) : [];
  return (
    <>
      <div className="adm-barra"><div className="adm-filtros">
        {([[1, 'Hoje'], [7, '7 dias'], [30, '30 dias']] as const).map(([v, n]) => (
          <button key={v} className={dias === v ? 'ativo' : ''} onClick={() => setDias(v)}>{n}</button>
        ))}
      </div><div>
        <button className="adm-secundario" onClick={carregar}>Atualizar</button>{' '}
        {!!r?.erros.length && <button className="adm-secundario" onClick={() => void limpar()}>Apagar todos</button>}
      </div></div>
      {r && plataformas.length > 0 && (
        <div className="adm-erros-plataformas">
          {plataformas.map(([p, n]) => <span key={p} className="adm-selo cinza">{p}: <b>{n}</b></span>)}
        </div>
      )}
      {!r ? <EsqueletoLinhas linhas={6} /> : r.erros.length === 0 ? <Vazio texto="Nenhum erro nesse período. Os aparelhos mandam os erros sozinhos." /> : (
        <Rolagem>
          <table className="adm-tabela">
            <thead><tr><th>Último</th><th>Erro</th><th>Onde</th><th>Vezes</th><th>Cliente</th></tr></thead>
            <tbody>
              {r.erros.map((e) => (
                <tr key={e.id} onClick={() => setAberto(aberto === e.id ? null : e.id)} style={{ cursor: 'pointer' }}>
                  <td data-rotulo="Último">{dataHora(e.ultimoEm)}</td>
                  <td data-rotulo="Erro">
                    <span className={`adm-selo ${e.tipo === 'servidor' ? 'vermelho' : e.tipo === 'player' ? 'amarelo' : 'cinza'}`}>{NOME_TIPO_ERRO[e.tipo] ?? e.tipo}</span>{' '}
                    {e.mensagem}
                    {aberto === e.id && (
                      <pre className="adm-erro-detalhe">{[e.detalhe, e.tela && `Tela: ${e.tela}`, e.versao && `Versão: ${e.versao}`, e.agente && `Aparelho: ${e.agente}`].filter(Boolean).join('\n')}</pre>
                    )}
                  </td>
                  <td data-rotulo="Onde">{e.plataforma || '—'}</td>
                  <td data-rotulo="Vezes">{e.contagem}{e.aparelhos > 1 ? ` em ${e.aparelhos} aparelhos` : ''}</td>
                  <td data-rotulo="Cliente">{e.email || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      )}
    </>
  );
}

/* ───────────── curtidas ───────────── */

const NOME_NOTA: Record<NotaCurtida, string> = { nao: 'Não é pra mim', gostei: 'Gostei', amei: 'Amei' };

function SeloNota({ nota }: { nota: NotaCurtida }) {
  return (
    <span className={`adm-nota-selo nota-${nota}`} title={NOME_NOTA[nota]}>
      <IconePolegar nota={nota} tamanho={15} />{NOME_NOTA[nota]}
    </span>
  );
}

const nomeTitulo = (c: Pick<Curtida, 'titulo' | 'ano' | 'tipo'>) => (
  <><strong>{c.titulo}</strong>{c.ano && <small className="adm-fraco"> ({c.ano})</small>} <span className="adm-selo cinza">{c.tipo === 'f' ? 'Filme' : 'Série'}</span></>
);

/** As três notas na ordem do gráfico, da melhor para a pior. As cores são as dos selos. */
const NOTAS_GRAFICO: NotaCurtida[] = ['amei', 'gostei', 'nao'];
const pctAprovacao = (t: Record<NotaCurtida, number>) => {
  const total = t.amei + t.gostei + t.nao;
  return total ? Math.round(((t.amei + t.gostei) / total) * 100) : 0;
};

/**
 * Os títulos mais curtidos: barras deitadas, uma por título, com Amei, Gostei e Não é pra mim
 * empilhados na mesma escala. A ordem é por curtidas (Amei + Gostei); no empate, mais Amei e
 * menos Não é pra mim. Passar o mouse (ou o foco) mostra os números; clicar abre quem avaliou.
 */
function GraficoCurtidas({ titulos, totais, aoEscolher }: {
  titulos: CurtidasTitulo[];
  totais: Record<NotaCurtida, number>;
  aoEscolher: (t: CurtidasTitulo) => void;
}) {
  const [tipo, setTipo] = useState<'f' | 's' | ''>('f');
  const top = useMemo(() => titulos
    .filter((t) => (!tipo || t.tipo === tipo) && t.amei + t.gostei > 0)
    .sort((x, y) => (y.amei + y.gostei) - (x.amei + x.gostei) || y.amei - x.amei || x.nao - y.nao || y.ultimaEm - x.ultimaEm)
    .slice(0, 10), [titulos, tipo]);
  const maior = Math.max(1, ...top.map((t) => t.amei + t.gostei + t.nao));
  const geral = totais.amei + totais.gostei + totais.nao;
  return (
    <section className="adm-bloco adm-curtidas-grafico">
      <div className="adm-uso-cabeca">
        <div>
          <h3>Mais curtidos</h3>
          <small className="adm-fraco">Os 10 com mais Amei + Gostei</small>
        </div>
        <div className="adm-filtros">
          {([['f', 'Filmes'], ['s', 'Séries'], ['', 'Todos']] as const).map(([v, rot]) => (
            <button key={rot} className={tipo === v ? 'ativo' : ''} onClick={() => setTipo(v)}>{rot}</button>
          ))}
        </div>
      </div>

      {geral > 0 && (
        <div className="adm-curt-geral">
          <div className="adm-curt-geral-num"><strong>{pctAprovacao(totais)}%</strong><small className="adm-fraco">de aprovação em {geral} avaliaç{geral === 1 ? 'ão' : 'ões'}</small></div>
          <div className="adm-curt-pilha grossa" role="img" aria-label={NOTAS_GRAFICO.map((n) => `${NOME_NOTA[n]}: ${totais[n]}`).join(', ')}>
            {NOTAS_GRAFICO.map((n) => totais[n] > 0 && <i key={n} className={`seg-${n}`} style={{ flexGrow: totais[n] }} />)}
          </div>
        </div>
      )}

      <ul className="adm-curt-legenda" aria-hidden="true">
        {NOTAS_GRAFICO.map((n) => <li key={n}><i className={`seg-${n}`} />{NOME_NOTA[n]}</li>)}
      </ul>

      {top.length === 0 ? <p className="adm-fraco adm-nota">Nenhum {tipo === 's' ? 'série curtida' : tipo === 'f' ? 'filme curtido' : 'título curtido'} ainda.</p> : (
        <ol className="adm-curt-lista">
          {top.map((t, i) => {
            const total = t.amei + t.gostei + t.nao;
            const leitura = `${NOME_NOTA.amei} ${t.amei} · ${NOME_NOTA.gostei} ${t.gostei} · ${NOME_NOTA.nao} ${t.nao} · ${pctAprovacao(t)}% de aprovação`;
            return (
              <li key={`${t.tipo}-${t.titulo}-${t.ano}`}>
                <button type="button" className="adm-curt-linha" onClick={() => aoEscolher(t)} aria-label={`${nomeTitulo(t)}: ${leitura}. Ver quem avaliou`}>
                  <span className="adm-curt-pos">{i + 1}</span>
                  <span className="adm-curt-nome">{nomeTitulo(t)}</span>
                  <span className="adm-curt-trilho">
                    <span className="adm-curt-pilha" style={{ width: `${(total / maior) * 100}%` }}>
                      {NOTAS_GRAFICO.map((n) => t[n] > 0 && <i key={n} className={`seg-${n}`} style={{ flexGrow: t[n] }} />)}
                    </span>
                  </span>
                  <span className="adm-curt-valor"><strong>{t.amei + t.gostei}</strong><small className="adm-fraco">{pctAprovacao(t)}%</small></span>
                  <span className="adm-curt-dica" role="tooltip">{leitura}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function Curtidas({ inicial, irPara }: { inicial: string; irPara: IrPara }) {
  const [vista, setVista] = useState<'recentes' | 'titulos'>(inicial === 'titulos' ? 'titulos' : 'recentes');
  const [nota, setNota] = useState<NotaCurtida | ''>('');
  const [busca, setBusca] = useState('');
  const [r, setR] = useState<CurtidasResumo | null>(null);
  const carregar = useCallback(() => { void tentar(adminApi.curtidas).then((x) => x && setR(x)); }, []);
  useEffect(carregar, [carregar]);

  const b = busca.trim().toLowerCase();
  const recentes = useMemo(() => (r?.recentes ?? []).filter((c) => (!nota || c.nota === nota)
    && (!b || c.titulo.toLowerCase().includes(b) || c.email.toLowerCase().includes(b) || c.nome.toLowerCase().includes(b) || c.perfilNome.toLowerCase().includes(b))), [r, nota, b]);
  const titulos = useMemo(() => (r?.titulos ?? []).filter((t) => (!nota || t[nota] > 0) && (!b || t.titulo.toLowerCase().includes(b)))
    .sort((x, y) => (nota ? y[nota] - x[nota] : 0)), [r, nota, b]);

  return (
    <>
      {r && (
        <div className="adm-cartoes adm-curtidas-totais">
          {(['amei', 'gostei', 'nao'] as const).map((n) => (
            <button key={n} className={`adm-cartao clicavel ${nota === n ? 'destaque' : ''}`} onClick={() => setNota(nota === n ? '' : n)} title="Filtrar">
              <span><SeloNota nota={n} /></span><strong>{r.totais[n]}</strong>
              <small>{n === 'nao' ? 'não curtiram' : n === 'amei' ? 'amaram' : 'curtiram'}</small>
            </button>
          ))}
          <div className="adm-cartao"><span>Títulos avaliados</span><strong>{r.titulos.length}</strong><small>{r.total} avaliaç{r.total === 1 ? 'ão' : 'ões'} no total</small></div>
        </div>
      )}
      {r && r.titulos.length > 0 && (
        <GraficoCurtidas titulos={r.titulos} totais={r.totais} aoEscolher={(t) => { setNota(''); setBusca(t.titulo); setVista('recentes'); }} />
      )}
      <div className="adm-barra">
        <input className="adm-busca" placeholder="Buscar por título, cliente ou perfil" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="adm-filtros">
          <button className={vista === 'recentes' ? 'ativo' : ''} onClick={() => setVista('recentes')}>Mais recentes</button>
          <button className={vista === 'titulos' ? 'ativo' : ''} onClick={() => setVista('titulos')}>Por título</button>
        </div>
        <button className="adm-secundario" onClick={carregar}>Atualizar</button>
      </div>
      {!r ? <EsqueletoLinhas linhas={6} /> : vista === 'recentes' ? (
        recentes.length === 0 ? <Vazio texto={r.total ? 'Nada com esse filtro.' : 'Nenhum cliente avaliou um título ainda.'} /> : (
          <Rolagem>
            <table className="adm-tabela clicavel">
              <thead><tr><th>Quando</th><th>Cliente</th><th>Perfil</th><th>Título</th><th>Avaliação</th></tr></thead>
              <tbody>
                {recentes.map((c) => (
                  <tr key={`${c.usuarioId}-${c.perfil}-${c.tipo}-${c.titulo}-${c.ano}`} tabIndex={0} title="Abrir o cliente"
                    onClick={() => irPara({ aba: 'usuarios', usuario: c.usuarioId })} onKeyDown={(e) => e.key === 'Enter' && irPara({ aba: 'usuarios', usuario: c.usuarioId })}>
                    <td data-rotulo="Quando">{dataHora(c.em)}</td>
                    <td data-rotulo="Cliente"><strong>{c.nome || c.email.split('@')[0]}</strong><small className="adm-fraco"> {c.email}</small></td>
                    <td data-rotulo="Perfil">{c.perfilNome || (c.perfil === 'principal' ? 'Principal' : '—')}</td>
                    <td data-rotulo="Título">{nomeTitulo(c)}</td>
                    <td data-rotulo="Avaliação"><SeloNota nota={c.nota} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Rolagem>
        )
      ) : (
        titulos.length === 0 ? <Vazio texto={r.total ? 'Nada com esse filtro.' : 'Nenhum cliente avaliou um título ainda.'} /> : (
          <Rolagem>
            <table className="adm-tabela clicavel">
              <thead><tr><th>Título</th><th>Amei</th><th>Gostei</th><th>Não é pra mim</th><th>Última</th></tr></thead>
              <tbody>
                {titulos.map((t) => (
                  <tr key={`${t.tipo}-${t.titulo}-${t.ano}`} tabIndex={0} title="Ver quem avaliou"
                    onClick={() => { setBusca(t.titulo); setVista('recentes'); }} onKeyDown={(e) => { if (e.key === 'Enter') { setBusca(t.titulo); setVista('recentes'); } }}>
                    <td data-rotulo="Título">{nomeTitulo(t)}</td>
                    <td data-rotulo="Amei"><b className="adm-nota-num nota-amei">{t.amei}</b></td>
                    <td data-rotulo="Gostei"><b className="adm-nota-num nota-gostei">{t.gostei}</b></td>
                    <td data-rotulo="Não é pra mim"><b className="adm-nota-num nota-nao">{t.nao}</b></td>
                    <td data-rotulo="Última">{dataHora(t.ultimaEm)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Rolagem>
        )
      )}
      <p className="adm-fraco adm-nota">As avaliações chegam quando o aparelho do cliente sincroniza com a conta (só clientes logados). Tirar a nota some daqui.</p>
    </>
  );
}

/* ───────────── moldura ───────────── */


/* ───────────── uso do cliente ───────────── */

const diaCurto = (iso: string) => { const [, m, d] = iso.split('-'); return `${d}/${m}`; };

function UsoDoCliente({ uso, telas, nome }: { uso: UsoCliente; telas: number | null; nome: string }) {
  const [medida, setMedida] = useState<'bytes' | 'segundos'>('bytes');
  const [foco, setFoco] = useState<number | null>(null);
  const arm = uso.armazenamento;
  const fmt = medida === 'bytes' ? tamanho : duracao;
  const maior = Math.max(1, ...uso.porDia.map((x) => x[medida]));
  const sel = foco !== null ? uso.porDia[foco] : null;
  const pctDados = Math.min(100, (arm.dadosBytes / Math.max(1, arm.limiteDadosBytes)) * 100);
  const linhas: [string, { hoje: number; dias7: number; dias30: number; total: number }, (n: number) => string][] = [
    ['Dados pelo servidor', uso.trafego, tamanho],
    ['Tempo assistido', uso.assistido, duracao],
  ];
  return (
    <div className="adm-uso">
      <div className="adm-duas">
        <section className="adm-bloco">
          <h3>Consumo</h3>
          <Rolagem>
            <table className="adm-tabela adm-uso-tabela">
              <thead><tr><th /><th>Hoje</th><th>7 dias</th><th>30 dias</th><th>Total</th></tr></thead>
              <tbody>
                {linhas.map(([rot, v, f]) => (
                  <tr key={rot}><td><strong>{rot}</strong></td><td data-rotulo="Hoje">{f(v.hoje)}</td><td data-rotulo="7 dias">{f(v.dias7)}</td>
                    <td data-rotulo="30 dias">{f(v.dias30)}</td><td data-rotulo="Total">{f(v.total)}</td></tr>
                ))}
              </tbody>
            </table>
          </Rolagem>
          <p className="adm-fraco adm-nota">Telas assistindo agora: <strong className="adm-total">{uso.telasAgora}{telas ? ` de ${telas}` : ''}</strong>
            {uso.medindoDesde ? ` · medindo desde ${data(new Date(`${uso.medindoDesde}T12:00:00`).getTime())}` : ' · ainda sem uso medido'}</p>
        </section>
        <section className="adm-bloco">
          <h3>Armazenamento no servidor</h3>
          <div className="adm-uso-arm">
            <strong>{tamanho(arm.totalBytes)}</strong><small className="adm-fraco">ocupados por {nome}</small>
          </div>
          <div className="adm-uso-item">
            <span>Dados sincronizados do app <small className="adm-fraco">(perfis, favoritos, onde parou, listas)</small></span>
            <b>{tamanho(arm.dadosBytes)} de {tamanho(arm.limiteDadosBytes)}</b>
          </div>
          <div className="adm-barra-tempo" title={`${pctDados.toFixed(1)}% do limite da conta`}><i style={{ width: `${Math.max(pctDados, arm.dadosBytes ? 1 : 0)}%` }} /></div>
          <div className="adm-uso-item"><span>Histórico <small className="adm-fraco">(aprox.)</small></span><b>{tamanho(arm.outrosBytes)}</b></div>
          <ul className="adm-uso-registros">
            <li><b>{arm.sessoes}</b> aparelho{arm.sessoes === 1 ? '' : 's'} conectado{arm.sessoes === 1 ? '' : 's'}</li>
            <li><b>{arm.acessos}</b> registro{arm.acessos === 1 ? '' : 's'} de acesso</li>
            <li><b>{arm.assinaturas}</b> assinatura{arm.assinaturas === 1 ? '' : 's'}</li>
            <li><b>{arm.diasDeUso}</b> dia{arm.diasDeUso === 1 ? '' : 's'} com uso</li>
          </ul>
        </section>
      </div>

      <section className="adm-bloco">
        <div className="adm-uso-cabeca">
          <h3>{medida === 'bytes' ? 'Dados por dia' : 'Tempo assistido por dia'}, últimos 30 dias</h3>
          <div className="adm-filtros">
            <button className={medida === 'bytes' ? 'ativo' : ''} onClick={() => setMedida('bytes')}>Dados</button>
            <button className={medida === 'segundos' ? 'ativo' : ''} onClick={() => setMedida('segundos')}>Tempo</button>
          </div>
        </div>
        <p className="adm-uso-leitura" aria-live="polite">
          {sel ? <><strong>{diaCurto(sel.dia)}</strong> · {fmt(sel[medida])}</> : <span className="adm-fraco">Passe o dedo ou o mouse nas barras · maior dia: {fmt(maior === 1 && !uso.porDia.some((x) => x[medida]) ? 0 : maior)}</span>}
        </p>
        <div className="adm-uso-grafico" role="img" aria-label={`${medida === 'bytes' ? 'Dados' : 'Tempo assistido'} por dia nos últimos 30 dias`}
          onMouseLeave={() => setFoco(null)}>
          {uso.porDia.map((x, i) => (
            <button key={x.dia} className={`adm-uso-coluna ${foco === i ? 'foco' : ''}`} onMouseEnter={() => setFoco(i)} onFocus={() => setFoco(i)}
              onClick={() => setFoco(i)} aria-label={`${diaCurto(x.dia)}: ${fmt(x[medida])}`}>
              <i style={{ height: x[medida] ? `${Math.max(2, (x[medida] / maior) * 100)}%` : 0 }} />
            </button>
          ))}
        </div>
        <div className="adm-uso-eixo adm-fraco"><span>{diaCurto(uso.porDia[0]?.dia ?? '')}</span><span>hoje</span></div>
      </section>

      <p className="adm-fraco adm-nota">Dados = vídeo e listas que passaram pelo servidor (proxy). Vídeo que o aparelho busca direto da origem não passa por aqui
        e não entra na conta. Tempo assistido vem do aviso que o app manda a cada 30 s enquanto toca.</p>
    </div>
  );
}

/* ───────────── atualização ───────────── */

const curto = (sha: string | undefined) => (sha ? sha.slice(0, 7) : '—');

/** O bloco do serviço ovion-atualizador, tirado do próprio arquivo da stack (para copiar e colar no Portainer). */
const BLOCO_ATUALIZADOR = (() => {
  const ini = stackPortainer.indexOf('  # Botão "Atualizar agora" do painel');
  const fim = stackPortainer.indexOf('  # Limpa as sobras do Docker');
  return ini >= 0 && fim > ini ? stackPortainer.slice(ini, fim).trimEnd() + '\n' : '';
})();

function CopiarBloco() {
  const [copiado, setCopiado] = useState(false);
  if (!BLOCO_ATUALIZADOR) return null;
  return (
    <div className="adm-bloco-copiar">
      <pre>{BLOCO_ATUALIZADOR}</pre>
      <button className="adm-secundario pequeno" onClick={async () => {
        try { await navigator.clipboard.writeText(BLOCO_ATUALIZADOR); setCopiado(true); setTimeout(() => setCopiado(false), 2500); } catch { /* sem permissão */ }
      }}>{copiado ? 'Copiado ✓' : 'Copiar bloco'}</button>
    </div>
  );
}

/** Em que pé está a atualização disparada daqui (fica no Admin: fechar o modal não para nada). */
type FaseAtualizacao = 'enviando' | 'baixando' | 'reiniciando' | 'pronto' | 'erro' | 'demorou';
interface Atualizando { fase: FaseAtualizacao; inicio: number; alvo?: string; mensagem?: string }

const TEXTO_FASE: Record<FaseAtualizacao, string> = {
  enviando: 'Atualizando… pedindo a versão nova',
  baixando: 'Atualizando… baixando a versão nova',
  reiniciando: 'Atualizando… reiniciando o servidor',
  pronto: 'Atualizado! Recarregando o painel…',
  erro: 'A atualização falhou',
  demorou: 'O servidor ainda não voltou com a versão nova',
};
const DURACAO_ESPERADA = 90_000;
const CHAVE_ATUALIZOU = 'ovion-adm-atualizou';

/** Barra que diz se o servidor está ou não atualizando (no modal e no topo do painel). */
function BarraAtualizacao({ atualizando, info, compacta }: { atualizando: Atualizando | null; info?: Atualizacao | null; compacta?: boolean }) {
  const [agora, setAgora] = useState(() => Date.now());
  const ativa = !!atualizando && !['erro', 'demorou'].includes(atualizando.fase);
  useEffect(() => {
    if (!ativa) return;
    const t = window.setInterval(() => setAgora(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [ativa]);

  let tipo: 'parada' | 'ativa' | 'ok' | 'erro' = 'parada';
  let texto: string;
  let pct = 0;
  if (atualizando) {
    texto = TEXTO_FASE[atualizando.fase];
    if (atualizando.fase === 'erro' || atualizando.fase === 'demorou') {
      tipo = 'erro'; pct = 100;
      if (atualizando.mensagem) texto += `: ${atualizando.mensagem}`;
    } else if (atualizando.fase === 'pronto') {
      tipo = 'ok'; pct = 100;
    } else {
      tipo = 'ativa';
      // Anda pelo tempo (≈ 1 min e meio) e nunca chega a 100% antes de o servidor voltar.
      const t = Math.max(0, agora - atualizando.inicio) / DURACAO_ESPERADA;
      pct = Math.min(95, Math.round(95 * (1 - Math.exp(-2.2 * t))));
    }
  } else if (info?.nova) {
    texto = 'Não está atualizando · tem versão nova esperando';
  } else if (info?.nova === false) {
    tipo = 'ok'; pct = 100;
    texto = 'Não está atualizando · em dia';
  } else {
    texto = 'Não está atualizando';
  }
  return (
    <div className={`adm-barra-atualizacao ${tipo}${compacta ? ' compacta' : ''}`} role="status" aria-live="polite">
      <div className="adm-barra-atualizacao-linha">
        <i aria-hidden="true" /><span>{texto}</span>{tipo === 'ativa' && <b>{pct}%</b>}
      </div>
      <div className="adm-barra-atualizacao-trilho"><div style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function ModalAtualizacao({ info, atualizando, aoAtualizar, aoFechar, aoVerificar }: {
  info: Atualizacao; atualizando: Atualizando | null; aoAtualizar: () => void; aoFechar: () => void; aoVerificar: () => Promise<void>;
}) {
  const [conferindo, setConferindo] = useState(false);
  const rodando = !!atualizando && !['erro', 'demorou'].includes(atualizando.fase);

  return (
    <Modal titulo="Atualização do Ovion" aoFechar={aoFechar}>
      <div className="adm-atualizacao">
        <BarraAtualizacao atualizando={atualizando} info={info} />

        {info.nova === true && !atualizando && <p>Uma versão nova do Ovion foi publicada{info.ultima?.criadaEm ? ` em ${dataHora(Date.parse(info.ultima.criadaEm))}` : ''}.</p>}
        {info.nova === null && !info.erro && <p>Não dá para comparar: este servidor roda uma imagem antiga, sem o número do commit. Atualize uma vez e daí em diante o aviso funciona sozinho.</p>}
        {info.erro && <p className="adm-erro-texto">{info.erro}</p>}

        <div className="adm-versoes">
          <div><span>Rodando agora</span><strong>v{info.atual.versao} · {curto(info.atual.commit)}</strong>
            <small className="adm-fraco">{info.atual.construidaEm ? `construída em ${dataHora(Date.parse(info.atual.construidaEm))}` : 'data desconhecida'}</small></div>
          {info.ultima && <div><span>Última publicada</span><strong>{curto(info.ultima.commit)}</strong>
            <small className="adm-fraco">{info.ultima.mensagem || 'sem descrição'}</small></div>}
        </div>

        {(info.nova !== false || atualizando) && (info.podeAplicar ? (
          <>
            {!atualizando && info.atualizador?.ultimo?.fase === 'erro' && (
              <p className="adm-erro-texto">Última tentativa ({dataHora(info.atualizador.ultimo.em)}): {info.atualizador.ultimo.mensagem}</p>
            )}
            {atualizando?.fase === 'demorou' && <p className="adm-fraco">Confira no Portainer os logs do serviço ovion-atualizador e recarregue a página.</p>}
            {rodando
              ? <p className="adm-fraco">Pode fechar esta janela: a barra continua no topo do painel, e ele recarrega sozinho quando o servidor voltar.</p>
              : <p className="adm-fraco">O servidor baixa a versão nova e reinicia (cerca de 1 minuto). Quem estiver assistindo pode ter uma pausa curta.</p>}
            <button className="adm-primario" disabled={rodando || !info.nova} onClick={aoAtualizar}>
              {rodando ? 'Atualizando…' : atualizando ? 'Tentar de novo' : 'Atualizar agora'}
            </button>
          </>
        ) : (
          <div className="adm-como">
            <strong>Falta 1 passo para atualizar com um clique</strong>
            <span>Este servidor ainda não tem o serviço <code>ovion-atualizador</code>. Ele é quem baixa a versão nova e reinicia o Ovion quando você clica em Atualizar.</span>
            <ol>
              <li>No Portainer, abra <i>Stacks › ovion › Editor</i>.</li>
              <li>Copie o bloco abaixo e cole dentro de <code>services:</code>, logo acima da linha do <code>ovion-limpeza:</code> (o recuo de 2 espaços já vem certo).</li>
              <li>Clique em <i>Update the stack</i> com <i>Re-pull image</i> ligado.</li>
            </ol>
            <CopiarBloco />
            <small className="adm-fraco">Depois disso o botão <b>Atualizar agora</b> aparece aqui (pode levar uns segundos). Docker Compose: <code>sudo bash install.sh atualizar</code>.</small>
          </div>
        ))}

        <div className="adm-botoes">
          <small className="adm-fraco">Conferido em {dataHora(info.conferidoEm)}</small>
          <button className="adm-secundario pequeno" disabled={conferindo || rodando}
            onClick={async () => { setConferindo(true); await aoVerificar(); setConferindo(false); }}>
            {conferindo ? 'Conferindo…' : 'Verificar de novo'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default function Admin() {
  const sessao = useConta();
  // A conta conferida e para qual token: token diferente do atual = ainda carregando.
  const [conferida, setConferida] = useState<{ token: string; conta: ContaOvion | null } | null>(null);
  useEffect(() => {
    const token = sessao.token;
    if (!token) return;
    minhaConta().then((c) => setConferida({ token, conta: c })).catch(() => setConferida({ token, conta: null }));
  }, [sessao.token]);
  const eu = !sessao.token ? null : conferida?.token === sessao.token ? conferida.conta : undefined;
  const ehAdmin = !!eu && eu.papel === 'superadmin';

  if (!sessao.token) return <TelaEntrada titulo="Painel do super admin" />;
  // Conferindo a conta: o esqueleto do painel, sem animação de entrada (pedido do david).
  if (eu === undefined) return <EsqueletoAdmin tela />;
  if (!ehAdmin) {
    return (
      <div className="ovion-tela"><div className="ovion-cartao">
        <MarcaOvion tamanho={56} /><h1>Sem permissão</h1>
        <p className="ovion-sub">{eu ? `${eu.email} não é o super admin.` : 'Não consegui conferir a sua conta.'}</p>
        <a className="ovion-botao adm-link-botao" href="/home">Ir para o app</a>
        <button className="ovion-link" onClick={() => void sair()}>Entrar com outra conta</button>
      </div></div>
    );
  }

  // Verificação em duas etapas antes de qualquer pedido do painel.
  return <PortaoDoisFatores key={sessao.token}><PainelAdmin eu={eu as ContaOvion} /></PortaoDoisFatores>;
}

function PainelAdmin({ eu }: { eu: ContaOvion }) {
  const [rota, setRota] = useState<Rota>(lerRota);
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [mais, setMais] = useState(false);
  // Menu lateral recolhido (só ícones): a escolha fica guardada neste navegador.
  const [recolhido, setRecolhido] = useState(() => { try { return localStorage.getItem(CHAVE_MENU) === '1'; } catch { return false; } });
  const alternarMenu = useCallback(() => setRecolhido((r) => {
    try { localStorage.setItem(CHAVE_MENU, r ? '0' : '1'); } catch { /* modo privado */ }
    return !r;
  }), []);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key?.toLowerCase() === 'b') {
        const alvo = e.target as HTMLElement | null;
        if (alvo?.closest('input, textarea, select, [contenteditable="true"]')) return;
        e.preventDefault();
        alternarMenu();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [alternarMenu]);
  const [atualizacao, setAtualizacao] = useState<Atualizacao | null>(null);
  const [verAtualizacao, setVerAtualizacao] = useState(false);
  // Atualização em andamento (ou que acabou de terminar, lida depois do recarregar).
  const [atualizando, setAtualizando] = useState<Atualizando | null>(() => {
    const alvo = sessionStorage.getItem(CHAVE_ATUALIZOU);
    if (!alvo) return null;
    sessionStorage.removeItem(CHAVE_ATUALIZOU);
    return { fase: 'pronto', inicio: Date.now(), alvo };
  });
  const [chatNaoLidas, setChatNaoLidas] = useState(0);
  const abriuAqui = useRef(false);

  // Mensagens não lidas no título da aba (dá para ver de outra aba do navegador).
  useEffect(() => { document.title = chatNaoLidas ? `(${chatNaoLidas}) Painel · Ovion` : 'Painel · Ovion'; }, [chatNaoLidas]);
  useEffect(() => { if (resumo?.chatNaoLidas !== undefined) setChatNaoLidas(resumo.chatNaoLidas); }, [resumo]);
  // Fora da aba Mensagens o contador também anda na hora.
  useEffect(() => {
    if (rota.aba === 'mensagens') return;
    const f = (e: Event) => {
      const ev = (e as CustomEvent<{ t: string; m?: { de: string; apagada: boolean } }>).detail;
      if (ev?.t === 'chat-adm' && ev.m?.de === 'cliente' && !ev.m.apagada) setChatNaoLidas((n) => n + 1);
    };
    window.addEventListener(EVENTO_CHAT, f);
    return () => window.removeEventListener(EVENTO_CHAT, f);
  }, [rota.aba]);
  useEffect(() => {
    const mudou = () => setRota(lerRota());
    window.addEventListener('hashchange', mudou);
    return () => window.removeEventListener('hashchange', mudou);
  }, []);
  const carregarPlanos = useCallback(() => { void tentar(adminApi.planos).then((r) => r && setPlanos(r.planos)); }, []);
  const ehAdmin = true;
  useEffect(() => { if (ehAdmin) carregarPlanos(); }, [ehAdmin, carregarPlanos]);
  // Tem versão nova publicada? Confere ao abrir e a cada 30 min (o servidor guarda a resposta por 10 min).
  const conferirAtualizacao = useCallback(async (forcar = false) => {
    try { setAtualizacao(await adminApi.atualizacao(forcar)); } catch { /* sem aviso */ }
  }, []);
  useEffect(() => {
    if (!ehAdmin) return;
    const conferir = () => { adminApi.atualizacao().then(setAtualizacao).catch(() => {}); };
    conferir();
    const t = window.setInterval(conferir, 30 * 60_000);
    return () => window.clearInterval(t);
  }, [ehAdmin]);
  // Depois de recarregar na versão nova, a barra mostra "Atualizado" por alguns segundos e some.
  useEffect(() => {
    if (atualizando?.fase !== 'pronto' || !atualizando.alvo || !atualizacao) return;
    if (atualizacao.atual.commit !== atualizando.alvo) return;
    const t = window.setTimeout(() => setAtualizando(null), 6000);
    return () => window.clearTimeout(t);
  }, [atualizando, atualizacao]);
  const aplicarAtualizacao = useCallback(async () => {
    const alvo = atualizacao?.ultima?.commit;
    const inicio = Date.now();
    setAtualizando({ fase: 'enviando', inicio, alvo });
    try {
      await adminApi.aplicarAtualizacao();
    } catch (e) {
      setAtualizando({ fase: 'erro', inicio, alvo, mensagem: e instanceof Error ? e.message : 'não consegui pedir a atualização' });
      return;
    }
    setAtualizando({ fase: 'baixando', inicio, alvo });
    const fim = inicio + 5 * 60_000;
    // Enquanto o servidor velho responde, está baixando; quando some, está reiniciando;
    // quando volta com o commit novo, recarrega o painel na versão nova.
    while (Date.now() < fim) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const info = await adminApi.atualizacao();
        if (alvo && info.atual.commit === alvo) {
          setAtualizando({ fase: 'pronto', inicio, alvo });
          sessionStorage.setItem(CHAVE_ATUALIZOU, alvo);
          window.setTimeout(() => location.reload(), 1200);
          return;
        }
        const ultimo = info.atualizador?.ultimo;
        if (ultimo?.fase === 'erro' && ultimo.em >= inicio - 2000) {
          setAtualizando({ fase: 'erro', inicio, alvo, mensagem: ultimo.mensagem });
          return;
        }
        setAtualizando((a) => (a && a.inicio === inicio ? { ...a, fase: 'baixando' } : a));
      } catch {
        setAtualizando((a) => (a && a.inicio === inicio ? { ...a, fase: 'reiniciando' } : a));
      }
    }
    setAtualizando({ fase: 'demorou', inicio, alvo });
  }, [atualizacao]);
  const atualizandoAgora = !!atualizando && !['erro', 'demorou'].includes(atualizando.fase);
  // O resumo alimenta o Painel e os números do menu e do Mais; renova a cada troca de aba.
  useEffect(() => { if (ehAdmin) void tentar(adminApi.resumo).then((x) => x && setResumo(x)); }, [ehAdmin, rota.aba]);

  /** Troca de tela: abrir um usuário entra no histórico (o voltar do celular fecha); o resto só substitui. */
  const irPara = useCallback<IrPara>((r) => {
    const destino = hashDa(r);
    setMais(false);
    if (destino === location.hash) return;
    if (r.usuario) { abriuAqui.current = true; location.hash = destino; }
    else { history.replaceState(null, '', destino); setRota(lerRota()); }
    window.scrollTo({ top: 0 });
  }, []);
  const voltarDoUsuario = useCallback(() => {
    // Aberto daqui: o voltar do navegador desfaz. Aberto por link direto: volta para a lista.
    if (abriuAqui.current) { abriuAqui.current = false; history.back(); } else irPara({ aba: 'usuarios' });
  }, [irPara]);

  const titulo = useMemo(() => rota.usuario && rota.aba === 'usuarios' ? 'Usuário' : ABAS.find((a) => a.id === rota.aba)?.nome ?? '', [rota]);

  const contador: Partial<Record<Aba, ReactNode>> = resumo ? {
    mensagens: chatNaoLidas ? <b className="adm-nav-alerta">{chatNaoLidas}</b> : undefined,
    usuarios: resumo.usuarios,
    pagamentos: resumo.pagamentosPendentes ? <b className="adm-nav-alerta">{resumo.pagamentosPendentes}</b> : undefined,
    planos: resumo.assinaturasAtivas ? `${resumo.assinaturasAtivas} ativas` : undefined,
    acessos: resumo.online ? <><i className="adm-online" /> {resumo.online}</> : undefined,
  } : {};
  const nomeEu = eu.nome || eu.email.split('@')[0];
  const naBarra = ABAS_BARRA.findIndex((a) => a.id === rota.aba);

  return (
    <div className={recolhido ? 'adm adm-recolhido' : 'adm'}>
      <Avisos />
      <Perguntas />
      <aside className="adm-lateral" aria-label="Menu do painel">
        <div className="adm-marca">
          <MarcaOvion tamanho={28} />
          <div className="adm-marca-texto"><strong>OVION</strong><small>Super admin</small></div>
          <button type="button" className="adm-recolher" onClick={alternarMenu} aria-expanded={!recolhido}
            aria-label={recolhido ? 'Expandir menu' : 'Recolher menu'} data-dica={recolhido ? 'Expandir menu (Ctrl+B)' : undefined}
            title={recolhido ? undefined : 'Recolher menu (Ctrl+B)'}>{Icone.recolher}</button>
        </div>
        <nav aria-label="Seções do painel">
          {GRUPOS.map((g) => (
            <div key={g} className="adm-grupo">
              <span className="adm-grupo-nome">{g}</span>
              {ABAS.filter((a) => a.grupo === g).map((a) => (
                <button key={a.id} className={rota.aba === a.id ? 'ativo' : ''} aria-current={rota.aba === a.id ? 'page' : undefined}
                  onClick={() => irPara({ aba: a.id })} aria-label={recolhido ? a.nome : undefined}
                  data-dica={recolhido ? a.nome : undefined} title={recolhido ? undefined : a.descricao}>
                  <span className="adm-nav-icone">{a.icone}</span>
                  <span className="adm-nav-texto">{a.nome}</span>
                  {contador[a.id] !== undefined && <span className="adm-nav-conta">{contador[a.id]}</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        {resumo && (
          <button type="button" className="adm-lateral-receita" onClick={() => irPara({ aba: 'painel' })} title="Ver no Painel">
            <span>Receita mensal</span>
            <strong>{reais(resumo.receitaMensalCentavos)}</strong>
            <small>{resumo.assinaturasAtivas} ativa{resumo.assinaturasAtivas === 1 ? '' : 's'}{resumo.vencendoEm7Dias ? ` · ${resumo.vencendoEm7Dias} vencendo` : ''}</small>
          </button>
        )}
        <div className="adm-lateral-rodape">
          {atualizacao && (
            <button type="button" className="adm-versao" onClick={() => setVerAtualizacao(true)}
              aria-label="Versão e atualizações" data-dica={recolhido ? `Versão ${atualizacao.atual.versao}` : undefined}>
              <i className={atualizacao.nova || atualizandoAgora ? 'nova' : ''} aria-hidden="true" />
              <span className="adm-versao-texto">Versão {atualizacao.atual.versao}{atualizacao.atual.commit ? ` · ${atualizacao.atual.commit.slice(0, 7)}` : ''}</span>
              <span className={`adm-versao-estado${atualizacao.nova || atualizandoAgora ? ' nova' : ''}`}>{atualizando?.fase === 'pronto' ? 'Atualizado' : atualizandoAgora ? 'Atualizando…' : atualizacao.nova ? 'Atualizar' : atualizacao.nova === false ? 'Em dia' : 'Verificar'}</span>
            </button>
          )}
          <div className="adm-lateral-eu">
            <span className="adm-avatar" title={recolhido ? `${nomeEu} · ${eu.email}` : undefined}>{nomeEu.charAt(0).toUpperCase()}</span>
            <div className="adm-lateral-eu-texto"><strong>{nomeEu}</strong><small title={eu.email}>{eu.email}</small></div>
            <div className="adm-lateral-acoes">
              <a href="/home" aria-label="Abrir o app" data-dica="Abrir o app">{Icone.app}</a>
              <button type="button" onClick={() => void sair()} aria-label="Sair" data-dica="Sair">{Icone.sair}</button>
            </div>
          </div>
        </div>
      </aside>
      <main className="adm-principal">
        <header className="adm-topo">
          <MarcaOvion tamanho={28} className="adm-topo-marca" />
          <h1>{titulo}</h1>
          {(atualizacao?.nova || atualizando) && (
            <button className="adm-atualizar" onClick={() => setVerAtualizacao(true)} title="Ver o que mudou e atualizar">
              <i aria-hidden="true" />
              <span className="adm-atualizar-longo">{atualizando?.fase === 'pronto' ? 'Atualizado' : atualizandoAgora ? 'Atualizando o servidor…' : 'Nova atualização disponível'}</span>
              <span className="adm-atualizar-curto">{atualizando?.fase === 'pronto' ? 'Atualizado' : atualizandoAgora ? 'Atualizando…' : 'Atualizar'}</span>
            </button>
          )}
          <button className="adm-topo-eu" onClick={() => setMais(true)} aria-label="Minha conta">{nomeEu.charAt(0).toUpperCase()}</button>
        </header>
        {atualizando && !verAtualizacao && (
          <button className="adm-barra-topo-atualizacao" onClick={() => setVerAtualizacao(true)} aria-label="Ver a atualização">
            <BarraAtualizacao atualizando={atualizando} info={atualizacao} compacta />
          </button>
        )}
        <div className="adm-conteudo">
          {rota.aba === 'painel' && <Painel r={resumo} irPara={irPara} />}
          {rota.aba === 'monitoramento' && <MonitoramentoAdmin />}
          {rota.aba === 'telegram' && <TelegramAdmin />}
          {rota.aba === 'mensagens' && (
            <Mensagens usuario={rota.usuario} aoMudarNaoLidas={setChatNaoLidas}
              abrir={(id) => irPara({ aba: 'mensagens', usuario: id })}
              fechar={() => { if (abriuAqui.current) { abriuAqui.current = false; history.back(); } else irPara({ aba: 'mensagens' }); }}
              verCliente={(id) => irPara({ aba: 'usuarios', usuario: id })} />
          )}
          {rota.aba === 'usuarios' && (rota.usuario
            ? <DetalheUsuario key={rota.usuario} id={rota.usuario} planos={planos} aoVoltar={voltarDoUsuario} />
            : <Usuarios planos={planos} filtro={rota.filtro} aoFiltrar={(f) => irPara({ aba: 'usuarios', filtro: f })} abrir={(id) => irPara({ aba: 'usuarios', usuario: id })} />)}
          {rota.aba === 'pagamentos' && <Pagamentos inicial={rota.filtro} aoMudar={() => void tentar(adminApi.resumo).then((x) => x && setResumo(x))}
            abrirCliente={(id) => irPara({ aba: 'usuarios', usuario: id })}
            aoTrocar={(f) => history.replaceState(null, '', hashDa({ aba: 'pagamentos', filtro: f === 'calendario' ? '' : f }))} />}
          {rota.aba === 'planos' && <Planos planos={planos} aoMudar={carregarPlanos} />}
          {rota.aba === 'curtidas' && <Curtidas inicial={rota.filtro} irPara={irPara} />}
          {rota.aba === 'acessos' && <Acessos inicial={rota.filtro} />}
          {rota.aba === 'erros' && <Erros />}
          {rota.aba === 'anuncios' && <Anuncios />}
          {rota.aba === 'whatsapp' && <WhatsAppAdmin />}
          {rota.aba === 'provedores' && <Provedores />}
          {rota.aba === 'addons' && <Addons />}
        </div>
      </main>

      {/* Celular: barra de baixo suspensa, como a do app. */}
      <nav className="adm-nav-baixo" aria-label="Seções do painel"
        style={{ '--itens': ABAS_BARRA.length + 1, '--ativo': naBarra < 0 || mais ? ABAS_BARRA.length : naBarra } as CSSProperties}>
        <span className="adm-nav-baixo-pilula" aria-hidden="true" />
        {ABAS_BARRA.map((a) => {
          const ativa = !mais && rota.aba === a.id;
          return (
            <button key={a.id} className={ativa ? 'ativa' : ''} aria-current={ativa ? 'page' : undefined}
              onClick={() => (ativa && !rota.usuario ? window.scrollTo({ top: 0, behavior: 'smooth' }) : irPara({ aba: a.id }))}>
              {a.icone}<span>{a.nome}</span>
              {a.id === 'mensagens' && chatNaoLidas > 0 && <b className="adm-nav-baixo-selo">{chatNaoLidas > 9 ? '9+' : chatNaoLidas}</b>}
            </button>
          );
        })}
        <button className={mais || naBarra < 0 ? 'ativa' : ''} aria-current={!mais && naBarra < 0 ? 'page' : undefined}
          onClick={() => setMais((m) => !m)} aria-expanded={mais}>{Icone.mais}<span>Mais</span></button>
      </nav>
      {verAtualizacao && atualizacao && (
        <ModalAtualizacao info={atualizacao} atualizando={atualizando} aoAtualizar={() => void aplicarAtualizacao()}
          aoFechar={() => setVerAtualizacao(false)} aoVerificar={() => conferirAtualizacao(true)} />
      )}
      {mais && (
        <div className="adm-folha-fundo" onClick={() => setMais(false)}>
          <div className="adm-folha" role="dialog" aria-label="Mais" onClick={(e) => e.stopPropagation()}>
            <span className="adm-folha-alca" aria-hidden="true" />
            <div className="adm-eu"><span className="adm-avatar">{nomeEu.charAt(0).toUpperCase()}</span><div><strong>{nomeEu}</strong><small>{eu.email} · Super admin</small></div></div>
            {resumo && (
              <div className="adm-folha-numeros">
                <div><strong>{reais(resumo.receitaMensalCentavos)}</strong><small>receita/mês</small></div>
                <div><strong>{resumo.assinaturasAtivas}</strong><small>ativas</small></div>
                <div><strong>{resumo.online}</strong><small>online</small></div>
              </div>
            )}
            {/* Tudo em cartões quadrados, três por linha no celular em pé. */}
            <div className="adm-folha-grade">
              {ABAS_MAIS.map((a) => (
                <button key={a.id} className={`adm-quadrado${rota.aba === a.id ? ' ativa' : ''}`} aria-current={rota.aba === a.id ? 'page' : undefined}
                  onClick={() => irPara({ aba: a.id })}>
                  <span className="adm-quadrado-icone">{a.icone}</span>
                  <strong>{a.nome}</strong>
                  {contador[a.id] !== undefined && <span className="adm-quadrado-conta">{a.id === 'planos' ? resumo?.assinaturasAtivas : contador[a.id]}</span>}
                </button>
              ))}
              <button className="adm-quadrado" onClick={() => irPara({ aba: 'pagamentos' })}>
                <span className="adm-quadrado-icone">{Icone.pagamentos}</span><strong>Comprovantes</strong>
                {resumo?.pagamentosPendentes ? <b className="adm-quadrado-conta alerta">{resumo.pagamentosPendentes}</b> : null}
              </button>
              <button className="adm-quadrado" onClick={() => irPara({ aba: 'usuarios', filtro: 'vencendo' })}>
                <span className="adm-quadrado-icone">{Icone.usuarios}</span><strong>Vencendo em 7 dias</strong>
                {resumo?.vencendoEm7Dias ? <b className="adm-quadrado-conta alerta">{resumo.vencendoEm7Dias}</b> : null}
              </button>
              <button className="adm-quadrado" onClick={() => irPara({ aba: 'acessos', filtro: 'falhas' })}>
                <span className="adm-quadrado-icone">{Icone.acessos}</span><strong>Tentativas recusadas</strong>
                {resumo?.falhas24h ? <b className="adm-quadrado-conta alerta">{resumo.falhas24h}</b> : null}
              </button>
              <a className="adm-quadrado" href="/home"><span className="adm-quadrado-icone">{Icone.app}</span><strong>Abrir o app</strong></a>
              <button className="adm-quadrado perigo" onClick={() => void sair()}><span className="adm-quadrado-icone">{Icone.sair}</span><strong>Sair</strong></button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

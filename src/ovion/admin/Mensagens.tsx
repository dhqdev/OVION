/**
 * Mensagens (painel do super admin): a caixa de entrada com a conversa de cada
 * cliente. Notebook: lista à esquerda e conversa à direita. Celular: lista e,
 * ao tocar, a conversa em tela cheia. Chega na hora pelo canal ao vivo; com a
 * aba em segundo plano, toca um aviso e (se liberado) mostra uma notificação.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chamarConta, EVENTO_CHAT } from '../../conta/conta';
import { ConversaChat } from '../../chat/Conversa';
import { useConversa } from '../../chat/useConversa';
import { useAcompanharTeclado } from '../../chat/teclado';
import type { Mensagem, PagamentoNoChat } from '../../chat/api';
import { adminApi, type Assinatura, type Usuario } from './api';
import '../../chat/chat.css';
import { EsqueletoLinhas } from '../../components/Esqueleto';

export interface ConversaResumo {
  usuarioId: number; nome: string; email: string; ultimaEm: number; previa: string; ultimaDe: string;
  naoLidas: number; lidaClienteAte: number; ultimaId: number; online: boolean; comprovantePendente: boolean;
}
interface ClienteDoChat {
  id: number; nome: string; email: string; telefone: string; ativo: boolean; liberado: boolean;
  assinatura: Assinatura | null; ultimoAcessoEm: number | null; online: boolean;
}

const chatApi = {
  conversas: (q = '') => chamarConta<{ conversas: ConversaResumo[]; naoLidas: number }>('GET', `/api/admin/chat/conversas${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  cliente: (id: number) => chamarConta<{ cliente: ClienteDoChat }>('GET', `/api/admin/chat/${id}?limite=1`),
};

function quando(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === ontem.toDateString()) return 'Ontem';
  if (hoje.getTime() - ms < 6 * 86_400_000) return d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

const inicial = (nome: string, email: string) => (nome || email).trim().charAt(0).toUpperCase();

function previaDe(m: Mensagem): string {
  if (m.apagada) return 'Mensagem apagada';
  if (m.texto) return m.texto;
  if (m.pagamento) return '🧾 Comprovante de pagamento';
  const t = m.anexo?.tipo ?? '';
  if (t.startsWith('image/')) return '📷 Foto';
  if (t.startsWith('audio/')) return '🎤 Áudio';
  if (t.startsWith('video/')) return '🎬 Vídeo';
  return m.anexo ? `📎 ${m.anexo.nome}` : '';
}

/** Um "plim" curto, sintetizado (sem arquivo de som). */
function tocarAviso(): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const c = new AC();
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(880, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(1320, c.currentTime + 0.12);
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.18, c.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.35);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + 0.36);
    setTimeout(() => void c.close(), 600);
  } catch { /* sem som */ }
}

const SITUACAO: Record<string, [string, string]> = {
  ativa: ['Ativa', 'verde'], vencida: ['Vencida', 'vermelho'], suspensa: ['Suspensa', 'amarelo'], cancelada: ['Cancelada', 'cinza'], agendada: ['Agendada', 'azul'],
};

export function Mensagens({ usuario, abrir, fechar, verCliente, aoMudarNaoLidas }: {
  usuario: number | null; abrir: (id: number) => void; fechar: () => void; verCliente: (id: number) => void;
  aoMudarNaoLidas: (n: number) => void;
}) {
  const [lista, setLista] = useState<ConversaResumo[] | null>(null);
  const [busca, setBusca] = useState('');
  const [nova, setNova] = useState(false);
  const [notificar, setNotificar] = useState(() => typeof Notification !== 'undefined' && Notification.permission === 'granted');
  const abertaRef = useRef(usuario);
  useEffect(() => { abertaRef.current = usuario; }, [usuario]);

  const carregar = useCallback(() => {
    void chatApi.conversas(busca.trim()).then((r) => { setLista(r.conversas); aoMudarNaoLidas(r.naoLidas); }).catch(() => setLista((l) => l ?? []));
  }, [busca, aoMudarNaoLidas]);
  useEffect(() => { const t = setTimeout(carregar, busca ? 250 : 0); return () => clearTimeout(t); }, [carregar, busca]);

  // Ao vivo: sobe a conversa que recebeu mensagem, conta as não lidas, avisa.
  useEffect(() => {
    const f = (e: Event) => {
      const ev = (e as CustomEvent<{ t: string; usuarioId?: number; m?: Mensagem; quem?: string; ate?: number }>).detail;
      if (!ev) return;
      if (ev.t === 'religou') { carregar(); return; }
      if (ev.t === 'chat-adm' && ev.m && ev.usuarioId) {
        const m = ev.m;
        const uid = ev.usuarioId;
        const vendo = abertaRef.current === uid && document.visibilityState === 'visible';
        let conhecida = false;
        setLista((l) => {
          if (!l) return l;
          const atual = l.find((c) => c.usuarioId === uid);
          conhecida = !!atual;
          if (!atual) return l;
          const nova: ConversaResumo = {
            ...atual, previa: previaDe(m), ultimaDe: m.de,
            ultimaEm: Math.max(atual.ultimaEm, m.criadoEm), ultimaId: Math.max(atual.ultimaId, m.id),
            naoLidas: atual.naoLidas + (m.de === 'cliente' && !vendo && m.id > atual.ultimaId && !m.apagada ? 1 : 0),
            comprovantePendente: m.pagamento ? m.pagamento.status === 'enviado' : atual.comprovantePendente,
          };
          return [nova, ...l.filter((c) => c.usuarioId !== uid)].sort((a, b) => b.ultimaEm - a.ultimaEm);
        });
        // Conversa nova (primeira mensagem do cliente): busca a lista de novo.
        setTimeout(() => { if (!conhecida) carregar(); }, 0);
        if (m.de === 'cliente' && !m.apagada && !vendo) {
          tocarAviso();
          if (document.visibilityState !== 'visible' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
              const n = new Notification('Mensagem nova no Ovion', { body: previaDe(m), tag: `ovion-chat-${uid}`, icon: '/favicon.png' });
              n.onclick = () => { window.focus(); abrir(uid); n.close(); };
            } catch { /* navegador sem notificação aqui */ }
          }
        }
      } else if (ev.t === 'chat-adm-lida' && ev.usuarioId) {
        const uid = ev.usuarioId;
        if (ev.quem === 'admin') setLista((l) => l?.map((c) => (c.usuarioId === uid ? { ...c, naoLidas: 0 } : c)) ?? l);
        else setLista((l) => l?.map((c) => (c.usuarioId === uid ? { ...c, lidaClienteAte: ev.ate ?? c.lidaClienteAte } : c)) ?? l);
      }
    };
    window.addEventListener(EVENTO_CHAT, f);
    return () => window.removeEventListener(EVENTO_CHAT, f);
  }, [carregar, abrir]);

  useEffect(() => { if (lista) aoMudarNaoLidas(lista.reduce((s, c) => s + c.naoLidas, 0)); }, [lista, aoMudarNaoLidas]);

  // Abriu a conversa: zera as não lidas dela na lista.
  useEffect(() => {
    if (usuario) setLista((l) => l?.map((c) => (c.usuarioId === usuario ? { ...c, naoLidas: 0 } : c)) ?? l);
  }, [usuario]);

  const pedirNotificacao = async () => {
    if (typeof Notification === 'undefined') return;
    const r = await Notification.requestPermission();
    setNotificar(r === 'granted');
  };

  return (
    <div className={`adm-chat${usuario ? ' com-conversa' : ''}`}>
      <section className="adm-chat-lista">
        <div className="adm-chat-cabeca">
          <h2>Conversas</h2>
          <button type="button" className="adm-chat-nova" onClick={() => setNova(true)} title="Nova conversa" aria-label="Nova conversa">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          </button>
        </div>
        <label className="adm-chat-busca">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="search" placeholder="Buscar cliente" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar conversa" />
        </label>
        {!notificar && typeof Notification !== 'undefined' && Notification.permission !== 'denied' && (
          <button type="button" className="adm-chat-notif" onClick={() => void pedirNotificacao()}>
            Avisar no computador quando chegar mensagem
          </button>
        )}
        <div className="adm-chat-itens">
          {lista === null ? <EsqueletoLinhas linhas={6} />
            : lista.length === 0 ? (
              <div className="adm-chat-vazio">
                <strong>{busca ? 'Nenhuma conversa encontrada' : 'Nenhuma mensagem ainda'}</strong>
                <span>{busca ? 'Tente outro nome ou e-mail.' : 'Quando um cliente escrever pelo app, a conversa aparece aqui na hora.'}</span>
              </div>
            ) : lista.map((c) => (
              <button key={c.usuarioId} type="button" className={`adm-chat-item${usuario === c.usuarioId ? ' ativo' : ''}${c.naoLidas ? ' nao-lida' : ''}`}
                onClick={() => abrir(c.usuarioId)}>
                <span className="adm-avatar">{inicial(c.nome, c.email)}{c.online && <i className="adm-chat-online" />}</span>
                <span className="adm-chat-item-texto">
                  <span className="adm-chat-item-linha">
                    <strong>{c.nome || c.email.split('@')[0]}</strong>
                    <time>{quando(c.ultimaEm)}</time>
                  </span>
                  <span className="adm-chat-item-linha">
                    <small>
                      {c.ultimaDe === 'admin' && <span className={`adm-chat-tique${c.lidaClienteAte >= c.ultimaId ? ' lida' : ''}`}>{c.lidaClienteAte >= c.ultimaId ? '✓✓' : '✓'}</span>}
                      {c.previa}
                    </small>
                    {c.comprovantePendente && <em className="adm-chat-pix">Pix</em>}
                    {c.naoLidas > 0 && <b className="adm-chat-conta">{c.naoLidas}</b>}
                  </span>
                </span>
              </button>
            ))}
        </div>
      </section>
      <section className="adm-chat-conversa">
        {usuario ? <ConversaAberta key={usuario} usuarioId={usuario} aoVoltar={fechar} verCliente={verCliente} />
          : <div className="adm-chat-nenhuma"><strong>Escolha uma conversa</strong><span>As mensagens dos clientes chegam aqui na hora, com fotos, áudios e comprovantes.</span></div>}
      </section>
      {nova && <NovaConversa aoFechar={() => setNova(false)} aoEscolher={(id) => { setNova(false); abrir(id); }} />}
    </div>
  );
}

function ConversaAberta({ usuarioId, aoVoltar, verCliente }: { usuarioId: number; aoVoltar: () => void; verCliente: (id: number) => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  useAcompanharTeclado(caixa);
  const [visivel, setVisivel] = useState(document.visibilityState === 'visible');
  const [cliente, setCliente] = useState<ClienteDoChat | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [decidindo, setDecidindo] = useState(0);
  const conversa = useConversa('admin', usuarioId, visivel);

  useEffect(() => {
    const f = () => setVisivel(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  const carregarCliente = useCallback(() => { void chatApi.cliente(usuarioId).then((r) => setCliente(r.cliente)).catch(() => {}); }, [usuarioId]);
  useEffect(carregarCliente, [carregarCliente]);

  const aprovar = async (p: PagamentoNoChat) => {
    setDecidindo(p.id);
    try { await adminApi.aprovarPagamento(p.id); setAviso(`Liberado: +${p.dias} dias`); carregarCliente(); }
    catch (e) { setAviso(e instanceof Error ? e.message : 'Não deu certo'); }
    finally { setDecidindo(0); }
  };
  const recusar = async (p: PagamentoNoChat) => {
    const motivo = window.prompt('Motivo da recusa (o cliente vê):', 'Não encontrei este pagamento');
    if (motivo === null) return;
    setDecidindo(p.id);
    try { await adminApi.recusarPagamento(p.id, motivo); setAviso('Comprovante recusado'); }
    catch (e) { setAviso(e instanceof Error ? e.message : 'Não deu certo'); }
    finally { setDecidindo(0); }
  };

  const a = cliente?.assinatura;
  const [sit, cor] = a ? (SITUACAO[a.situacao] ?? [a.situacao, 'cinza']) : ['Sem assinatura', 'cinza'];
  const status = conversa.digitando ? 'digitando…' : cliente?.online ? 'online agora' : cliente?.email ?? '';

  return (
    <div className="adm-chat-aberta" ref={caixa}>
      <header className="adm-chat-topo">
        <button type="button" className="adm-chat-voltar" onClick={aoVoltar} aria-label="Voltar para as conversas">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg>
        </button>
        <span className="adm-avatar">{cliente ? inicial(cliente.nome, cliente.email) : ''}{cliente?.online && <i className="adm-chat-online" />}</span>
        <button type="button" className="adm-chat-quem" onClick={() => verCliente(usuarioId)} title="Abrir o cadastro do cliente">
          <strong>{cliente ? (cliente.nome || cliente.email.split('@')[0]) : '…'}</strong>
          <small className={conversa.digitando ? 'digitando' : ''}>{status}</small>
        </button>
        {cliente && (
          <span className="adm-chat-plano">
            <span className={`adm-selo ${cor}`}>{a?.teste && a.situacao === 'ativa' ? 'Teste grátis' : sit}</span>
            {a?.diasRestantes != null && a.vigente && <small>{a.diasRestantes} dia{a.diasRestantes === 1 ? '' : 's'}</small>}
          </span>
        )}
      </header>
      <ConversaChat conversa={conversa} lado="admin" usuarioId={usuarioId} visivel={visivel} focar aviso={aviso} aoAviso={setAviso}
        acoesPagamento={(p) => p.status === 'enviado' && (
          <>
            <button type="button" className="aprovar" disabled={decidindo === p.id} onClick={() => void aprovar(p)}>Aprovar</button>
            <button type="button" className="recusar" disabled={decidindo === p.id} onClick={() => void recusar(p)}>Recusar</button>
          </>
        )}
        vazio={<div className="ch-vazio"><h2>Nenhuma mensagem</h2><p>Escreva abaixo para começar a conversa com este cliente. Ele recebe no app na hora.</p></div>} />
    </div>
  );
}

function NovaConversa({ aoFechar, aoEscolher }: { aoFechar: () => void; aoEscolher: (id: number) => void }) {
  const [busca, setBusca] = useState('');
  const [lista, setLista] = useState<Usuario[] | null>(null);
  useEffect(() => {
    const t = setTimeout(() => { void adminApi.usuarios(busca.trim()).then((r) => setLista(r.usuarios.filter((u) => u.papel === 'usuario'))).catch(() => setLista([])); }, 200);
    return () => clearTimeout(t);
  }, [busca]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') aoFechar(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [aoFechar]);
  const mostrados = useMemo(() => (lista ?? []).slice(0, 40), [lista]);
  return (
    <div className="adm-chat-modal-fundo" onClick={aoFechar}>
      <div className="adm-chat-modal" role="dialog" aria-label="Nova conversa" onClick={(e) => e.stopPropagation()}>
        <h3>Nova conversa</h3>
        <input type="search" autoFocus placeholder="Nome ou e-mail do cliente" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="adm-chat-modal-lista">
          {lista === null ? <EsqueletoLinhas linhas={6} />
            : mostrados.length === 0 ? <div className="adm-chat-vazio"><span>Nenhum cliente encontrado.</span></div>
              : mostrados.map((u) => (
                <button key={u.id} type="button" className="adm-chat-item" onClick={() => aoEscolher(u.id)}>
                  <span className="adm-avatar">{inicial(u.nome, u.email)}</span>
                  <span className="adm-chat-item-texto"><strong>{u.nome || u.email.split('@')[0]}</strong><small>{u.email}</small></span>
                </button>
              ))}
        </div>
      </div>
    </div>
  );
}

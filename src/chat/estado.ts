/**
 * Estado leve do chat no app (sem a tela): aberto/fechado, mensagens não lidas e
 * o aviso de mensagem nova. A barra do topo, a barra de baixo e Ajustes leem daqui;
 * a tela da conversa (ChatSuporte) só baixa quando abre. Na TV não existe chat.
 */
import { useSyncExternalStore } from 'react';
import { EVENTO_CHAT, aoMudarConta, chamarConta, estadoConta } from '../conta/conta';
import { ehTv } from '../plataforma/tv';
import type { Mensagem } from './api';

/** O painel do admin: no endereço próprio dele quando o servidor tem um (OVION_ADMIN_HOST). */
function enderecoDoPainel(): string {
  const p = (window as unknown as { __OVION_PAINEL__?: string }).__OVION_PAINEL__;
  return typeof p === 'string' && p ? p : '/admin';
}

export interface EstadoChat {
  aberto: boolean;
  naoLidas: number;
  /** Quem está logado é o próprio suporte (super admin): o balão leva ao painel. */
  suporte: boolean;
  suporteOnline: boolean;
  /** Última mensagem que chegou com o chat fechado (o aviso flutuante). */
  chegou: Mensagem | null;
}

let estado: EstadoChat = { aberto: false, naoLidas: 0, suporte: false, suporteOnline: false, chegou: null };
const ouvintes = new Set<() => void>();
function mudar(p: Partial<EstadoChat>) { estado = { ...estado, ...p }; ouvintes.forEach((f) => f()); }

export function chatDisponivel(): boolean {
  return !ehTv() && !!estadoConta().token;
}

export function abrirChat(): void {
  if (ehTv()) return;
  if (estado.suporte) { location.assign(`${enderecoDoPainel()}#mensagens`); return; }
  mudar({ aberto: true, chegou: null });
}
export function fecharChat(): void { mudar({ aberto: false }); }
export function dispensarAviso(): void { mudar({ chegou: null }); }
/** A tela da conversa marcou tudo como lido. */
export function zerarNaoLidas(): void { if (estado.naoLidas) mudar({ naoLidas: 0 }); }

export function useChat(): EstadoChat {
  return useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => estado);
}

let conferindo = false;
async function conferir(): Promise<void> {
  if (!chatDisponivel() || conferindo) return;
  conferindo = true;
  try {
    const r = await chamarConta<{ naoLidas: number; suporte: boolean; suporteOnline: boolean }>('GET', '/v1/chat/resumo');
    mudar({ naoLidas: estado.aberto && !r.suporte ? 0 : r.naoLidas, suporte: r.suporte, suporteOnline: r.suporteOnline });
  } catch { /* sem rede: fica o que tinha */ } finally { conferindo = false; }
}

let iniciado = false;
export function iniciarEstadoChat(): void {
  if (iniciado || typeof window === 'undefined' || ehTv()) return;
  iniciado = true;
  // Link direto (/mensagens, o QR da TV): abre a conversa por cima do app.
  if (/^\/mensagens\/?$/.test(location.pathname) || location.hash.startsWith('#/mensagens')) estado = { ...estado, aberto: true };
  void conferir();
  let token = estadoConta().token;
  aoMudarConta((e) => {
    if (e.token === token) return;
    token = e.token;
    mudar({ naoLidas: 0, suporte: false, aberto: e.token ? estado.aberto : false });
    void conferir();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void conferir(); });
  window.addEventListener(EVENTO_CHAT, (e) => {
    const ev = (e as CustomEvent<{ t: string; m?: Mensagem; quem?: string }>).detail;
    if (!ev) return;
    if (ev.t === 'religou') { void conferir(); return; }
    if (estado.suporte) {
      if (ev.t === 'chat-adm' && ev.m?.de === 'cliente' && !ev.m.apagada) mudar({ naoLidas: estado.naoLidas + 1 });
      else if (ev.t === 'chat-adm-lida' && ev.quem === 'admin') void conferir();
      return;
    }
    // O suporte respondeu ou está digitando: está online agora.
    if ((ev.t === 'chat' && ev.m?.de === 'admin') || ev.t === 'chat-digitando') { if (!estado.suporteOnline) mudar({ suporteOnline: true }); }
    if (ev.t !== 'chat' || !ev.m || ev.m.de === 'cliente' || ev.m.apagada) return;
    const vendo = estado.aberto && document.visibilityState === 'visible';
    if (vendo) return;
    // Mensagem nova do suporte já contada? (a mesma pode chegar de novo ao reconectar)
    mudar({ naoLidas: estado.naoLidas + 1, chegou: ev.m });
  });
}

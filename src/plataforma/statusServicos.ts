/**
 * Saúde dos serviços que o app usa, para avisar o cliente quando algo cai em vez
 * de deixar a tela vazia sem explicação.
 *
 * Quem faz o pedido informa: `servicoFalhou` quando não houve resposta (rede) ou o
 * servidor respondeu com erro 5xx, e `servicoVoltou` quando deu certo. Um serviço
 * só é dado como fora depois de 2 falhas seguidas, para uma oscilação não virar aviso.
 * Sem internet (navigator.onLine) vira um aviso só, no lugar dos outros.
 */
import { useSyncExternalStore } from 'react';

export type Servico = 'conta' | 'canais' | 'filmes' | 'informacoes';

const FALHAS_PARA_AVISAR = 2;
const falhas = new Map<Servico, number>();
const fora = new Set<Servico>();
const ouvintes = new Set<() => void>();
let instantaneo = '';

function avisar(): void {
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  instantaneo = `${online ? '1' : '0'}|${[...fora].sort().join(',')}`;
  ouvintes.forEach((f) => f());
}
avisar();

export function servicoFalhou(s: Servico): void {
  const n = (falhas.get(s) || 0) + 1;
  falhas.set(s, n);
  if (n >= FALHAS_PARA_AVISAR && !fora.has(s)) { fora.add(s); avisar(); }
}

export function servicoVoltou(s: Servico): void {
  falhas.delete(s);
  if (fora.delete(s)) avisar();
}

/** Para um `fetch`: separa "o serviço caiu" de "o pedido foi cancelado" ou "não existe" (404). */
export function conferirResposta(s: Servico, r: Response): Response {
  if (r.status >= 500) servicoFalhou(s); else servicoVoltou(s);
  return r;
}
export function conferirErro(s: Servico, e: unknown): never {
  if (!(e instanceof DOMException && e.name === 'AbortError')) servicoFalhou(s);
  throw e;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', avisar);
  window.addEventListener('offline', avisar);
}

function assinar(f: () => void): () => void {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}

export interface EstadoServicos { online: boolean; fora: Servico[] }

export function useServicos(): EstadoServicos {
  const v = useSyncExternalStore(assinar, () => instantaneo, () => '1|');
  const [on, lista] = v.split('|');
  return { online: on === '1', fora: lista ? (lista.split(',') as Servico[]) : [] };
}

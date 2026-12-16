/**
 * "Entrar como" o cliente, pelo painel do super admin.
 *
 * O app guarda perfis, favoritos e listas no navegador e os junta à conta logada.
 * Para o admin ver só o que é do cliente (e não misturar nada), antes de trocar de
 * conta tudo o que está no localStorage vai para uma cópia no IndexedDB e o
 * localStorage fica limpo. Ao voltar, a sessão do cliente é encerrada, a cópia
 * volta inteira e as listas baixadas enquanto isso são apagadas.
 */
import { sair, trocarParaSessao } from '../conta/conta';
import { congelarArmazenamento } from '../conta/dadosLocais';

const MARCA = 'ovion-vendo-como';
const BANCO_COPIA = 'ovion-admin-volta';
const ARMAZEM = 'copia';
/** Onde ficam os canais e filmes das "Minhas listas" (services/minhasListas.ts). */
const BANCO_LISTAS = 'saimo-minhas-listas';

export interface VendoComo { email: string; admin: string; em: number }

interface Copia { local: Record<string, string>; listas: Record<string, IDBValidKey[]>; admin: string; em: number }

export function vendoComo(): VendoComo | null {
  try {
    const v = JSON.parse(localStorage.getItem(MARCA) || 'null');
    return v && typeof v.email === 'string' ? v as VendoComo : null;
  } catch { return null; }
}

function abrir(nome: string, criar?: (db: IDBDatabase) => void): Promise<IDBDatabase> {
  return new Promise((ok, falha) => {
    const p = indexedDB.open(nome);
    p.onupgradeneeded = () => criar?.(p.result);
    p.onsuccess = () => ok(p.result);
    p.onerror = () => falha(p.error);
  });
}

function pedido<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((ok, falha) => { r.onsuccess = () => ok(r.result); r.onerror = () => falha(r.error); });
}

async function bancoDaCopia(): Promise<IDBDatabase> {
  return abrir(BANCO_COPIA, (db) => { if (!db.objectStoreNames.contains(ARMAZEM)) db.createObjectStore(ARMAZEM); });
}

/** As chaves de cada armazém das Minhas listas (para apagar depois o que o cliente baixou). */
async function chavesDasListas(): Promise<Record<string, IDBValidKey[]>> {
  const saida: Record<string, IDBValidKey[]> = {};
  let db: IDBDatabase;
  try { db = await abrir(BANCO_LISTAS); } catch { return saida; }
  try {
    for (const nome of Array.from(db.objectStoreNames)) {
      saida[nome] = await pedido(db.transaction(nome).objectStore(nome).getAllKeys());
    }
  } finally { db.close(); }
  return saida;
}

async function apagarListasNovas(antes: Record<string, IDBValidKey[]>): Promise<void> {
  let db: IDBDatabase;
  try { db = await abrir(BANCO_LISTAS); } catch { return; }
  try {
    for (const nome of Array.from(db.objectStoreNames)) {
      const tinha = new Set((antes[nome] ?? []).map((k) => JSON.stringify(k)));
      const armazem = db.transaction(nome).objectStore(nome);
      const agora = await pedido(armazem.getAllKeys());
      const t = db.transaction(nome, 'readwrite');
      for (const k of agora) if (!tinha.has(JSON.stringify(k))) t.objectStore(nome).delete(k);
      await new Promise<void>((ok) => { t.oncomplete = () => ok(); t.onerror = () => ok(); t.onabort = () => ok(); });
    }
  } finally { db.close(); }
}

/** Guarda tudo deste navegador, entra na conta do cliente e abre o app como ele. */
export async function entrarComo(token: string, email: string, admin: string): Promise<void> {
  if (vendoComo()) throw new Error('Você já está vendo a conta de um cliente. Volte ao admin primeiro.');
  const local: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k !== null) local[k] = localStorage.getItem(k) ?? '';
  }
  const copia: Copia = { local, listas: await chavesDasListas(), admin, em: Date.now() };
  const db = await bancoDaCopia();
  try {
    const t = db.transaction(ARMAZEM, 'readwrite');
    t.objectStore(ARMAZEM).put(copia, 'atual');
    await new Promise<void>((ok, falha) => { t.oncomplete = () => ok(); t.onerror = () => falha(t.error); t.onabort = () => falha(t.error); });
  } finally { db.close(); }

  // Só depois da cópia guardada: limpa e troca de conta.
  localStorage.clear();
  localStorage.setItem(MARCA, JSON.stringify({ email, admin, em: Date.now() } satisfies VendoComo));
  trocarParaSessao(token, email);
  // O que ainda está na memória desta página é do admin: não pode ser gravado por cima.
  congelarArmazenamento();
  location.assign('/home');
}

/** Sai da conta do cliente e devolve este navegador como estava. */
export async function voltarAoAdmin(): Promise<void> {
  await sair().catch(() => { /* a sessão do cliente vence sozinha em 4 h */ });
  const db = await bancoDaCopia();
  let copia: Copia | undefined;
  try {
    copia = await pedido(db.transaction(ARMAZEM).objectStore(ARMAZEM).get('atual')) as Copia | undefined;
  } finally { db.close(); }
  localStorage.clear();
  if (copia) {
    for (const [k, v] of Object.entries(copia.local)) {
      try { localStorage.setItem(k, v); } catch { /* sem espaço: segue com o resto */ }
    }
    await apagarListasNovas(copia.listas).catch(() => { /* fica um pouco de lixo, sem perigo */ });
    const db2 = await bancoDaCopia();
    try {
      const t = db2.transaction(ARMAZEM, 'readwrite');
      t.objectStore(ARMAZEM).delete('atual');
      await new Promise<void>((ok) => { t.oncomplete = () => ok(); t.onerror = () => ok(); });
    } finally { db2.close(); }
  }
  // O que ainda está na memória desta página é do cliente: não pode ser gravado por cima do admin.
  congelarArmazenamento();
  location.assign('/admin');
}

/** "Sair da conta" enquanto vê a conta de um cliente é voltar ao admin (senão os dados dele ficavam aqui). */
export function sairOuVoltar(): Promise<void> {
  return vendoComo() ? voltarAoAdmin() : sair();
}

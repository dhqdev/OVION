/**
 * Manda para o servidor (/v1/erros) os erros que acontecem no aparelho: JavaScript, promessas
 * sem tratamento e falhas do player. O super admin vê na aba Erros do painel, com a TV e a
 * versão. Sem isso, um travamento numa TV antiga só aparecia quando o cliente reclamava.
 *
 * Cuidado com TV fraca: junta os erros e manda de uma vez a cada 5 s, no máximo 20 por
 * visita, sem repetir o mesmo. Nada de endereço de vídeo, token ou senha no que vai.
 */
import { CONTA_API, estadoConta } from '../conta/conta';
import { marcaTv } from './tv';

type Tipo = 'js' | 'promessa' | 'player' | 'outro';
interface Relato { tipo: Tipo; mensagem: string; detalhe: string; plataforma: string; versao: string; tela: string; aparelho: string }

const BUILD = typeof __OVION_BUILD__ === 'string' ? __OVION_BUILD__ : '';
const MAXIMO_POR_VISITA = 20;
const CHAVE_APARELHO = 'ovion-id-aparelho-erros';

let fila: Relato[] = [];
let mandados = 0;
let timer = 0;
const vistos = new Set<string>();

function idDoAparelho(): string {
  try {
    let id = localStorage.getItem(CHAVE_APARELHO);
    if (!id) {
      id = Math.random().toString(36).slice(2, 12);
      localStorage.setItem(CHAVE_APARELHO, id);
    }
    return id;
  } catch { return ''; }
}

function plataforma(): string {
  const m = marcaTv();
  if (m === 'webos') return 'LG webOS';
  if (m === 'tizen') return 'Samsung Tizen';
  if (m === 'android') return 'Android TV';
  return '';
}

/** Tira o que não deve sair do aparelho: endereços com parâmetros (tokens de vídeo) e credenciais. */
function semSegredos(texto: string): string {
  return texto
    .replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, '$1?…')
    .replace(/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/g, '$1***@');
}

function mandar(): void {
  timer = 0;
  if (!fila.length) return;
  const erros = fila.splice(0, 10);
  const token = estadoConta().token;
  try {
    void fetch(`${CONTA_API}/v1/erros`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ erros }),
      keepalive: true,
    }).catch(() => { /* sem rede: perde, sem tentar de novo */ });
  } catch { /* navegador antigo sem keepalive */ }
  if (fila.length) timer = window.setTimeout(mandar, 5000);
}

export function relatarErro(tipo: Tipo, mensagem: string, detalhe = ''): void {
  try {
    if (mandados >= MAXIMO_POR_VISITA) return;
    const msg = semSegredos(String(mensagem || '')).slice(0, 500);
    const chave = `${tipo}|${msg}`;
    if (!msg || vistos.has(chave)) return;
    vistos.add(chave);
    mandados += 1;
    fila.push({
      tipo, mensagem: msg, detalhe: semSegredos(String(detalhe || '')).slice(0, 4000),
      plataforma: plataforma(), versao: BUILD, tela: location.pathname.slice(0, 200), aparelho: idDoAparelho(),
    });
    if (!timer) timer = window.setTimeout(mandar, 5000);
  } catch { /* relatar nunca pode quebrar o app */ }
}

/** Liga a captura dos erros da página. Chamar uma vez, cedo. */
export function vigiarErros(): void {
  window.addEventListener('error', (e: ErrorEvent) => {
    // Erro de carregar imagem/script vem sem message: ignora (capas que faltam são normais).
    if (!e.message) return;
    const onde = e.filename ? `${semSegredos(e.filename)}:${e.lineno}:${e.colno}` : '';
    const pilha = e.error && typeof e.error.stack === 'string' ? e.error.stack : '';
    relatarErro('js', e.message, [onde, pilha].filter(Boolean).join('\n'));
  });
  window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
    const r = e.reason as { name?: string; message?: string; stack?: string } | string | undefined;
    if (r && typeof r === 'object' && r.name === 'AbortError') return; // pedido cancelado de propósito
    const mensagem = typeof r === 'string' ? r : r?.message || String(r);
    relatarErro('promessa', mensagem, typeof r === 'object' && r?.stack ? r.stack : '');
  });
}

/**
 * Versão nova publicada → o aparelho pega a versão nova sozinho.
 *
 * Cada build tem uma identidade (__OVION_BUILD__) e publica /version.json com
 * ela. Ao abrir o app, ao voltar para ele e a cada 15 minutos, comparamos as
 * duas: se o servidor tem outra, apagamos o cache do navegador (Cache Storage
 * e o service worker antigo) e recarregamos a página.
 *
 * Só o cache dos arquivos do site é apagado: login, perfis, favoritos,
 * progresso e ajustes (localStorage / IndexedDB) ficam como estão.
 */
import { atual as radioAtual } from '../services/radioPlayer';

const BUILD = typeof __OVION_BUILD__ === 'string' ? __OVION_BUILD__ : '';
/** Para qual build já recarregamos nesta aba (evita recarregar em laço se o servidor demorar a virar). */
const CHAVE = 'ovion-atualizado-para';
const INTERVALO_MS = 15 * 60 * 1000;

async function limparCache(): Promise<void> {
  const tarefas: Promise<unknown>[] = [];
  try {
    if (window.caches) {
      tarefas.push(caches.keys().then((nomes) => Promise.all(nomes.map((n) => caches.delete(n)))));
    }
  } catch { /* navegador sem Cache Storage */ }
  try {
    if (navigator.serviceWorker) {
      tarefas.push(navigator.serviceWorker.getRegistrations()
        .then((rs) => Promise.all(rs.map((r) => r.unregister()))));
    }
  } catch { /* sem service worker */ }
  // Não deixa um navegador travado segurar a atualização.
  await Promise.race([Promise.allSettled(tarefas), new Promise((r) => setTimeout(r, 3000))]);
}

function recarregarUmaVez(alvo: string): boolean {
  try {
    if (sessionStorage.getItem(CHAVE) === alvo) return false;
    sessionStorage.setItem(CHAVE, alvo);
  } catch { /* sessionStorage bloqueado: segue, o servidor manda a versão nova */ }
  void limparCache().then(() => window.location.reload());
  return true;
}

/** Algo tocando (vídeo, rádio)? Aí não recarrega no meio; fica para a próxima. */
function tocandoAlgo(): boolean {
  const midias = Array.from(document.querySelectorAll<HTMLMediaElement>('video, audio'));
  if (midias.some((m) => !m.paused && !m.ended)) return true;
  const r = radioAtual().estado;
  return r === 'tocando' || r === 'carregando';
}

async function conferir(abrindo: boolean): Promise<void> {
  if (!abrindo && (document.visibilityState !== 'visible' || tocandoAlgo())) return;
  try {
    const resp = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) return;
    const dados = await resp.json() as { build?: unknown };
    const doServidor = typeof dados.build === 'string' ? dados.build : '';
    if (!doServidor || doServidor === BUILD) return;
    if (!abrindo && tocandoAlgo()) return;
    recarregarUmaVez(doServidor);
  } catch { /* offline ou servidor fora: tenta de novo depois */ }
}

/** Puxar para atualizar: se já saiu versão nova do site, recarrega para pegá-la. */
export function conferirAtualizacao(): Promise<void> {
  if (!BUILD || !import.meta.env.PROD || import.meta.env.VITE_TV) return Promise.resolve();
  if (location.protocol !== 'https:' && location.protocol !== 'http:') return Promise.resolve();
  return conferir(false);
}

export function vigiarAtualizacao(): void {
  // Arquivo de um build que já saiu do servidor (aba aberta durante a publicação): recarrega.
  window.addEventListener('vite:preloadError', (e) => {
    if (recarregarUmaVez(`arquivo-${BUILD}`)) e.preventDefault();
  });

  // Só no site/servidor (http/https) e com build de produção. App de desktop
  // (tauri://) e TVs têm o próprio atualizador.
  if (!BUILD || !import.meta.env.PROD || import.meta.env.VITE_TV) return;
  if (location.protocol !== 'https:' && location.protocol !== 'http:') return;

  void conferir(true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void conferir(false);
  });
  window.setInterval(() => void conferir(false), INTERVALO_MS);
}

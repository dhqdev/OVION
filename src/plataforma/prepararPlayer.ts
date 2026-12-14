/**
 * Deixa o "Assistir" da ficha rápido: enquanto a pessoa lê a descrição, o código do player
 * baixa e a conexão com o servidor do vídeo já fica aberta.
 *
 * Na TV o player não vem no começo (pouca memória, ver preCarregar.ts): sem isto, o primeiro
 * "Assistir" esperava o código do player chegar e ser lido, e só então pedia o vídeo.
 * Do vídeo em si, só um pedido pequeno: a playlist (HLS) ou o cabeçalho (arquivo), para o
 * nome do servidor e a conexão segura já estarem prontos. Nada de baixar o filme à toa.
 */
import { isHls, playableUrl } from '../utils/streamUrl';
import { httpsFirst } from '../utils/sourceOrder';

let playerPedido = false;
const aquecidas = new Set<string>();

export function prepararPlayer(fontes: { url: string }[] | null | undefined): void {
  if (!playerPedido) {
    playerPedido = true;
    import('../components/MoviePlayer').catch(() => { playerPedido = false; });
  }
  const primeira = fontes?.length ? httpsFirst(fontes)[0]?.url : undefined;
  if (!primeira || !/^https?:\/\//i.test(primeira) || aquecidas.has(primeira) || typeof fetch !== 'function') return;
  if (aquecidas.size > 30) aquecidas.clear();
  aquecidas.add(primeira);
  const alvo = playableUrl({ url: primeira } as Parameters<typeof playableUrl>[0]);
  // Página https não abre http direto: sem o proxy, nem tenta.
  if (alvo.startsWith('http://') && window.location.protocol === 'https:') return;
  fetch(alvo, { method: isHls(primeira) ? 'GET' : 'HEAD', mode: 'no-cors', credentials: 'omit', cache: 'force-cache' })
    .catch(() => { /* era só para adiantar */ });
}

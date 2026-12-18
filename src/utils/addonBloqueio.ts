/**
 * Compatibilidade de addons e streams.
 *
 * A instalação não usa listas de nomes/domínios para classificar provedores.
 * A reprodução de fontes P2P continua dependendo de um resolvedor compatível
 * (por exemplo, uma conta Debrid); links diretos seguem as regras do player,
 * do navegador e do próprio provedor.
 */
import type { AddonRecord, StremioStream } from './addonProtocol';

/** Mantida por compatibilidade com chamadas antigas: nenhum addon é bloqueado por nome. */
export function addonBloqueado(_a: Pick<AddonRecord, 'manifest' | 'manifestUrl'>): boolean {
  return false;
}

/** Classificação informativa; não deve ser usada para descartar uma fonte. */
export function streamDeTorrent(s: Pick<StremioStream, 'url' | 'infoHash'>): boolean {
  const url = (s.url || '').trim().toLowerCase();
  return Boolean(s.infoHash || url.startsWith('magnet:') || url.split('?')[0].endsWith('.torrent'));
}

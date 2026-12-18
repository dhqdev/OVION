/**
 * Torrent e pirataria ficam fora do Ovion.
 *
 * O Ovion aceita addons no padrão Stremio (os do super admin e os que a pessoa instala), mas
 * não toca link de torrent nem usa addons conhecidos por entregar filmes piratas. A mesma lista
 * está no servidor (backend/ovion/addons_globais.py): mude as duas juntas.
 */
import type { AddonRecord, StremioStream } from './addonProtocol';

const BLOQUEADOS = new RegExp(
  'torrent|torrentio|brazuca|cinetorrent|mediafusion|comet|jackett|knightcrawler|annatar|peerflix|' +
    'magnet|\\bp2p\\b|real-?debrid|alldebrid|premiumize|torbox|debrid|easynews|usenet|\\bnzb|' +
    '\\byts\\b|1337x|rarbg|piratebay|\\btpb\\b|nyaa|eztv|bludv|rutor|rutracker|lapumia|' +
    'stremthru|aiostreams|orion|streamfusion|elfhosted|tamtaro|darkflix',
  'i',
);

/** Addon de torrent, de pirataria ou adulto: não é usado. */
export function addonBloqueado(a: Pick<AddonRecord, 'manifest' | 'manifestUrl'>): boolean {
  const m = a.manifest || ({} as AddonRecord['manifest']);
  if (m.behaviorHints && (m.behaviorHints.p2p || m.behaviorHints.adult)) return true;
  return BLOQUEADOS.test([m.id, m.name, m.description, a.manifestUrl].filter(Boolean).join(' '));
}

/** Link de torrent (infoHash, magnet, .torrent) ou que passa por um Debrid. */
export function streamDeTorrent(s: Pick<StremioStream, 'url' | 'infoHash'>): boolean {
  if (s.infoHash) return true;
  const url = (s.url || '').trim().toLowerCase();
  if (!url) return false;
  if (url.startsWith('magnet:') || url.split('?')[0].endsWith('.torrent')) return true;
  return /real-?debrid|alldebrid|premiumize|torbox|debrid-link|offcloud/.test(url);
}

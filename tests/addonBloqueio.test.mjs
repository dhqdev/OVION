import test from 'node:test';
import assert from 'node:assert/strict';
import { addonBloqueado, streamDeTorrent } from '../src/utils/addonBloqueio.ts';

const addon = (id, name, extra = {}) => ({ manifestUrl: `https://${id}.exemplo.com/manifest.json`, manifest: { id, name, version: '1.0.0', types: ['movie'], resources: ['stream'], catalogs: [], ...extra } });

test('addons não são bloqueados por nome, domínio ou hints P2P', () => {
  assert.equal(addonBloqueado(addon('com.stremio.torrentio.addon', 'Torrentio')), false);
  assert.equal(addonBloqueado(addon('brazuca', 'Brazuca Torrents')), false);
  assert.equal(addonBloqueado(addon('mediafusion', 'MediaFusion | ElfHosted')), false);
  assert.equal(addonBloqueado(addon('qualquer', 'Qualquer', { behaviorHints: { p2p: true } })), false);
  assert.equal(addonBloqueado(addon('adulto', 'Coisa', { behaviorHints: { adult: true } })), false);
});

test('classificação P2P identifica o tipo sem bloquear a fonte', () => {
  assert.equal(streamDeTorrent({ infoHash: 'abc' }), true);
  assert.equal(streamDeTorrent({ url: 'magnet:?xt=urn:btih:abc' }), true);
  assert.equal(streamDeTorrent({ url: 'https://x.com/filme.torrent' }), true);
  assert.equal(streamDeTorrent({ url: 'https://cdn.exemplo.com/filme.m3u8' }), false);
});

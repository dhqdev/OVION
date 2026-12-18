import test from 'node:test';
import assert from 'node:assert/strict';
import { addonBloqueado, streamDeTorrent } from '../src/utils/addonBloqueio.ts';

const addon = (id, name, extra = {}) => ({ manifestUrl: `https://${id}.exemplo.com/manifest.json`, manifest: { id, name, version: '1.0.0', types: ['movie'], resources: ['stream'], catalogs: [], ...extra } });

test('addons de torrent e pirataria ficam de fora', () => {
  assert.equal(addonBloqueado(addon('com.stremio.torrentio.addon', 'Torrentio')), true);
  assert.equal(addonBloqueado(addon('brazuca', 'Brazuca Torrents')), true);
  assert.equal(addonBloqueado(addon('mediafusion', 'MediaFusion | ElfHosted')), true);
  assert.equal(addonBloqueado(addon('qualquer', 'Qualquer', { behaviorHints: { p2p: true } })), true);
  assert.equal(addonBloqueado(addon('adulto', 'Coisa', { behaviorHints: { adult: true } })), true);
});

test('addons legais passam', () => {
  assert.equal(addonBloqueado(addon('org.stremio.opensubtitlesv3', 'OpenSubtitles v3')), false);
  assert.equal(addonBloqueado(addon('tmdb-addon', 'The Movie Database Addon')), false);
  assert.equal(addonBloqueado(addon('org.cinemeta', 'Cinemeta')), false);
});

test('links de torrent não tocam', () => {
  assert.equal(streamDeTorrent({ infoHash: 'abc' }), true);
  assert.equal(streamDeTorrent({ url: 'magnet:?xt=urn:btih:abc' }), true);
  assert.equal(streamDeTorrent({ url: 'https://x.com/filme.torrent' }), true);
  assert.equal(streamDeTorrent({ url: 'https://download.real-debrid.com/d/abc/filme.mp4' }), true);
  assert.equal(streamDeTorrent({ url: 'https://cdn.exemplo.com/filme.m3u8' }), false);
});

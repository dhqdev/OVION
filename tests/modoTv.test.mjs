import assert from 'node:assert/strict';
import test from 'node:test';

// Simula o ambiente da TV antes de carregar os módulos.
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (SMART-TV; Linux; Tizen 5.5) AppleWebKit/537.36 Chrome/69' }, configurable: true });
globalThis.window = globalThis;
globalThis.location = { origin: 'https://ovion.exemplo', search: '' };
// O servidor do Ovion põe isto na página: com ele, o proxy existe.
globalThis.__SAIMO_PROXY__ = 'https://ovion.exemplo';
globalThis.localStorage = { getItem: () => null, setItem() {} };

// Os módulos importam sem extensão (resolução do bundler): empacota antes de carregar.
import { buildSync } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const saida = join(mkdtempSync(join(tmpdir(), 'modotv-')), 'tv.mjs');
buildSync({
  stdin: { contents: "export * from './src/utils/streamUrl.ts'; export * from './src/plataforma/tv.ts';", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: saida, logLevel: 'error',
  define: { 'import.meta.env.VITE_PROXY_BASE': 'undefined' },
});
const { buildAttempts, needsProxy, proxyBase, playableUrl, marcaTv, ehTv } = await import(pathToFileURL(saida).href);

const http = { url: 'http://cdn.exemplo.com/canal/index.m3u8' };
const https = { url: 'https://cdn.exemplo.com/canal/index.m3u8' };
const txt = { url: 'https://cdn.exemplo.com/mestre.txt' };
const semProxy = (f) => { const p = globalThis.__SAIMO_PROXY__; delete globalThis.__SAIMO_PROXY__; try { f(); } finally { globalThis.__SAIMO_PROXY__ = p; } };

test('detecta Samsung pelo user agent', () => {
  assert.equal(marcaTv(), 'tizen');
  assert.equal(ehTv(), true);
});

test('http e .txt só abrem pelo proxy do próprio servidor', () => {
  assert.equal(proxyBase(), 'https://ovion.exemplo');
  for (const fonte of [http, txt]) {
    assert.equal(needsProxy(fonte), true);
    assert.ok(playableUrl(fonte).startsWith('https://ovion.exemplo/api/proxy?url='));
    assert.ok(buildAttempts([fonte]).every((a) => a.viaProxy));
  }
});

test('https é tentado direto primeiro e o proxy fica de reserva', () => {
  const t = buildAttempts([https]);
  assert.deepEqual(t.map((a) => a.viaProxy), [false, true]);
  assert.equal(t[0].url, https.url);
});

test('as fontes https vêm antes das http', () => {
  assert.equal(buildAttempts([http, https])[0].source.url, https.url);
});

test('fonte que exige Referer ou User-Agent tem o proxy de reserva (o navegador não manda esses cabeçalhos)', () => {
  for (const fonte of [{ ...https, referer: 'https://site.exemplo/' }, { ...https, userAgent: 'VLC/3.0' }]) {
    assert.equal(buildAttempts([fonte]).at(-1).viaProxy, true);
  }
});

test('sem o servidor do Ovion não há proxy: só a tentativa direta', () => semProxy(() => {
  assert.equal(proxyBase(), 'https://ovion.exemplo');
  assert.deepEqual(buildAttempts([https]).map((a) => a.viaProxy), [false]);
  assert.equal(buildAttempts([{ ...https, referer: 'https://site.exemplo/' }]).length, 0);
}));

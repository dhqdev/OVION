import assert from 'node:assert/strict';
import test from 'node:test';
import { lerOndeAssistir, MAX_POR_GRUPO } from '../src/utils/ondeAssistir.ts';

// Recorte da resposta real do TMDB (Ainda Estou Aqui, dez/2026).
const ainda = {
  results: {
    BR: {
      link: 'https://www.themoviedb.org/movie/1000837-ainda-estou-aqui/watch?locale=BR',
      flatrate: [
        { provider_id: 307, provider_name: 'Globoplay', logo_path: '/9A6Oxd3F7iXm7mds7CxYOBicojs.png', display_priority: 12 },
        { provider_id: 8, provider_name: 'Netflix', logo_path: '/rK1KljqmbvO9HQa1PBFLILWah72.png', display_priority: 0 },
        { provider_id: 1796, provider_name: 'Netflix Standard with Ads', logo_path: '/x.png', display_priority: 90 },
      ],
      rent: [{ provider_id: 2, provider_name: 'Apple TV Store', logo_path: '/a.png', display_priority: 4 }],
      buy: [{ provider_id: 2, provider_name: 'Apple TV Store', logo_path: '/a.png', display_priority: 4 }],
    },
    US: { link: 'https://www.themoviedb.org/x', flatrate: [{ provider_id: 9, provider_name: 'Prime Video' }] },
  },
};

test('lê o Brasil em ordem de destaque, com logo do TMDB', () => {
  const o = lerOndeAssistir(ainda);
  assert.ok(o);
  assert.deepEqual(o.assinatura.map((s) => s.nome), ['Netflix', 'Globoplay']);
  assert.equal(o.assinatura[0].logo, 'https://image.tmdb.org/t/p/w92/rK1KljqmbvO9HQa1PBFLILWah72.png');
  assert.equal(o.link, 'https://www.themoviedb.org/movie/1000837-ainda-estou-aqui/watch?locale=BR');
});

test('"with Ads" some quando a versão sem anúncio está na lista; aluguel e compra não repetem', () => {
  const o = lerOndeAssistir(ainda);
  assert.ok(!o.assinatura.some((s) => /with Ads/.test(s.nome)));
  assert.deepEqual(o.aluguelOuCompra.map((s) => s.id), [2]);
});

test('sem o país, ou sem nenhum serviço, não mostra nada', () => {
  assert.equal(lerOndeAssistir(ainda, 'PT'), null);
  assert.equal(lerOndeAssistir({ results: { BR: { link: 'https://www.themoviedb.org/a' } } }), null);
  assert.equal(lerOndeAssistir(null), null);
  assert.equal(lerOndeAssistir({}), null);
  assert.equal(lerOndeAssistir({ results: { BR: { flatrate: 'quebrado' } } }), null);
});

test('grátis não repete quem já está na assinatura; link de fora do TMDB é ignorado', () => {
  const o = lerOndeAssistir({ results: { BR: {
    link: 'javascript:alert(1)',
    flatrate: [{ provider_id: 1, provider_name: 'A' }],
    free: [{ provider_id: 1, provider_name: 'A' }, { provider_id: 2, provider_name: 'Pluto TV', logo_path: 'sem-barra.png' }],
  } } });
  assert.deepEqual(o.gratis.map((s) => s.nome), ['Pluto TV']);
  assert.equal(o.gratis[0].logo, null);
  assert.equal(o.link, '');
});

test('no máximo alguns logos por grupo', () => {
  const muitos = Array.from({ length: 15 }, (_, i) => ({ provider_id: i + 1, provider_name: `S${i}`, display_priority: i }));
  assert.equal(lerOndeAssistir({ results: { BR: { flatrate: muitos } } }).assinatura.length, MAX_POR_GRUPO);
});

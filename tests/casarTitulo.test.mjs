import assert from 'node:assert/strict';
import test from 'node:test';
import { idConfere, anosBrigam, normalizarNome } from '../src/utils/casarTitulo.ts';

test('"Cara" do acervo não abre no lugar de "Cara de Barro"', () => {
  assert.equal(idConfere({ titulo: 'Cara', ano: '' }, { titulo: 'Cara de Barro', original: 'Clayface', ano: '2026' }), false);
  assert.equal(idConfere({ titulo: 'Duna' }, { titulo: 'Duna: Parte Dois', original: 'Dune: Part Two', ano: '2024' }), false);
  assert.equal(idConfere({ titulo: 'Cara de Barro' }, { titulo: 'Cara', ano: '2020' }), false);
});

test('mesmo nome, com acento e pontuação diferentes, confere', () => {
  assert.equal(idConfere({ titulo: 'Cara de Barro (2026)', ano: '2026' }, { titulo: 'Cara de Barro', original: 'Clayface', ano: '2026' }), true);
  assert.equal(idConfere({ titulo: 'Duna - Parte Dois' }, { titulo: 'Duna: Parte Dois', ano: '2024' }), true);
  assert.equal(idConfere({ titulo: 'Clayface' }, { titulo: 'Cara de Barro', original: 'Clayface' }), true);
});

test('outra tradução sem relação de nome confia no id', () => {
  assert.equal(idConfere({ titulo: 'Inception', ano: '2010' }, { titulo: 'A Origem', original: 'Inception', ano: '2010' }), true);
  assert.equal(idConfere({ titulo: 'Tropa de Elite', ano: '2007' }, { titulo: 'Elite Squad', ano: '2007' }), true);
});

test('ano que briga recusa, mesmo com o nome igual', () => {
  assert.equal(idConfere({ titulo: 'Duna', ano: '1984' }, { titulo: 'Duna', ano: '2021' }), false);
  assert.equal(idConfere({ titulo: 'Duna', ano: '2020' }, { titulo: 'Duna', ano: '2021' }), true);
  assert.equal(anosBrigam('', '2021'), false);
});

test('normalizarNome', () => {
  assert.equal(normalizarNome('Ação & Reação (2020)'), 'acao e reacao');
});

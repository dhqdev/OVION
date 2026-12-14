#!/usr/bin/env node
/**
 * Gera os avatares originais do Ovion (public/avatares/*.svg) e a lista de
 * categorias (src/perfis/avatares.gerados.ts).
 *
 * São personagens nossos, desenhados aqui por código: a turma, a turma das
 * aventuras, monstrinhos, robôs e o pessoal do espaço. Os heróis e os bichos de
 * antes continuam como estão (arquivos feitos à mão).
 *
 * Cada SVG é leve de propósito (um degradê, poucas formas, sem filtro nem
 * sombra), para a grade abrir rápido até na TV antiga.
 *
 * Uso: node scripts/gerar_avatares.mjs
 */
import { writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const pasta = join(raiz, 'public', 'avatares');

/* ───────────── peças comuns ───────────── */

const PELES = ['#f6cfa5', '#f1c08f', '#e0a476', '#c68a5a', '#9a6440', '#6e4630'];
const sombraPele = { '#f6cfa5': '#e9b98a', '#f1c08f': '#d99d68', '#e0a476': '#c78a5c', '#c68a5a': '#a96f44', '#9a6440': '#7f5033', '#6e4630': '#583624' };
const OLHO = '#1d1b2e';

function svg(id, fundo, corpo, extrasFundo = '') {
  const [c1, c2] = fundo;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256"><defs><linearGradient id="f-${id}" x1="0" y1="0" x2="0.7" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient><radialGradient id="l-${id}" cx="0.5" cy="0.4" r="0.6"><stop offset="0" stop-color="#fff" stop-opacity=".26"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect width="256" height="256" fill="url(#f-${id})"/>${extrasFundo}<rect width="256" height="256" fill="url(#l-${id})"/><g transform="translate(128 262) scale(1.16) translate(-128 -250)">${corpo}</g></svg>`;
}

const estrelinhas = (cor = '#fff') => `<g fill="${cor}" opacity=".55"><circle cx="30" cy="40" r="2.5"/><circle cx="214" cy="30" r="2"/><circle cx="226" cy="92" r="3"/><circle cx="20" cy="118" r="2"/><circle cx="60" cy="22" r="1.6"/><circle cx="190" cy="60" r="1.6"/></g>`;

/* ── a turma: rosto, cabelo, roupa, acessório e expressão ── */

function olhos(expr) {
  const aberto = (x) => `<ellipse cx="${x}" cy="118" rx="11" ry="12" fill="#fff"/><circle cx="${x + 2}" cy="120" r="6" fill="${OLHO}"/><circle cx="${x + 4}" cy="117" r="2.2" fill="#fff"/>`;
  const fechado = (x) => `<path d="M${x - 10} 120 Q${x} 110 ${x + 10} 120" stroke="${OLHO}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
  if (expr === 'piscadinha') return aberto(104) + fechado(152);
  if (expr === 'feliz') return fechado(104) + fechado(152);
  return aberto(104) + aberto(152);
}

function boca(expr) {
  switch (expr) {
    case 'risada': return `<path d="M108 142 Q128 170 148 142 Z" fill="#5a2a1e"/><path d="M114 144 H142 Q136 151 128 151 Q120 151 114 144 Z" fill="#fff"/><path d="M118 158 Q128 152 138 158 Q132 164 128 164 Q122 164 118 158 Z" fill="#ff6f8e"/>`;
    case 'lingua': return `<path d="M110 146 Q128 162 146 146" stroke="#5a2a1e" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M122 152 Q128 166 136 152 Z" fill="#ff6f8e"/>`;
    case 'surpresa': return `<ellipse cx="128" cy="152" rx="8" ry="10" fill="#5a2a1e"/>`;
    case 'sorrisinho': return `<path d="M114 148 Q128 158 142 146" stroke="#5a2a1e" stroke-width="4" fill="none" stroke-linecap="round"/>`;
    default: return `<path d="M108 144 Q128 166 148 144 Z" fill="#5a2a1e"/><path d="M114 146 H142 Q136 153 128 153 Q120 153 114 146 Z" fill="#fff"/>`;
  }
}

const sobrancelhas = (cor) => `<path d="M94 100 Q104 94 114 99" stroke="${cor}" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M142 99 Q152 94 162 100" stroke="${cor}" stroke-width="4" fill="none" stroke-linecap="round"/>`;

/** Cabelo: [atrás do rosto, na frente do rosto]. */
function cabelo(estilo, cor) {
  switch (estilo) {
    case 'curto': return ['', `<path d="M76 112 Q72 62 128 58 Q184 62 180 112 Q172 84 150 80 Q128 92 100 82 Q84 90 76 112 Z" fill="${cor}"/>`];
    case 'espetado': return ['', `<path d="M76 112 L70 80 L92 84 L92 56 L114 72 L128 44 L142 72 L164 56 L164 84 L186 80 L180 112 Q160 86 128 84 Q96 86 76 112 Z" fill="${cor}"/>`];
    case 'afro': return [`<g fill="${cor}"><circle cx="128" cy="72" r="44"/><circle cx="86" cy="90" r="32"/><circle cx="170" cy="90" r="32"/><circle cx="76" cy="122" r="22"/><circle cx="180" cy="122" r="22"/></g>`, ''];
    case 'longo': return [`<path d="M68 112 Q66 52 128 52 Q190 52 188 112 L194 204 Q128 218 62 204 Z" fill="${cor}"/>`, `<path d="M76 112 Q76 62 128 62 Q180 62 180 112 Q160 82 128 92 Q100 80 76 112 Z" fill="${cor}"/>`];
    case 'coque': return [`<circle cx="128" cy="50" r="24" fill="${cor}"/>`, `<path d="M76 110 Q76 62 128 60 Q180 62 180 110 Q166 80 128 80 Q90 80 76 110 Z" fill="${cor}"/>`];
    case 'chiquinhas': return [`<g fill="${cor}"><circle cx="62" cy="116" r="22"/><circle cx="194" cy="116" r="22"/></g><g fill="#ff5c8a"><circle cx="78" cy="104" r="6"/><circle cx="178" cy="104" r="6"/></g>`, `<path d="M76 110 Q76 62 128 60 Q180 62 180 110 Q160 78 128 88 Q96 78 76 110 Z" fill="${cor}"/>`];
    case 'moicano': return ['', `<path d="M112 92 Q108 40 128 30 Q148 40 144 92 Q128 84 112 92 Z" fill="${cor}"/>`];
    case 'chanel': return [`<path d="M70 150 Q60 56 128 56 Q196 56 186 150 Q176 160 168 150 L170 112 L86 112 L88 150 Q80 160 70 150 Z" fill="${cor}"/>`, `<path d="M78 104 Q80 62 128 62 Q176 62 178 104 Z" fill="${cor}"/>`];
    case 'cacheado': return [`<g fill="${cor}"><circle cx="80" cy="104" r="16"/><circle cx="176" cy="104" r="16"/></g>`, `<g fill="${cor}"><circle cx="88" cy="82" r="18"/><circle cx="108" cy="68" r="18"/><circle cx="128" cy="62" r="18"/><circle cx="148" cy="68" r="18"/><circle cx="168" cy="82" r="18"/><circle cx="80" cy="100" r="12"/><circle cx="176" cy="100" r="12"/></g>`];
    case 'topete': return ['', `<path d="M78 110 Q70 64 120 56 Q160 40 182 70 Q186 92 178 110 Q166 82 140 84 Q150 70 128 72 Q96 78 78 110 Z" fill="${cor}"/>`];
    default: return ['', ''];
  }
}

function acessorio(tipo, cor) {
  switch (tipo) {
    case 'oculos': return `<g fill="#fff" fill-opacity=".18" stroke="${OLHO}" stroke-width="4"><circle cx="104" cy="118" r="16"/><circle cx="152" cy="118" r="16"/></g><path d="M120 116 Q128 110 136 116" stroke="${OLHO}" stroke-width="4" fill="none"/>`;
    case 'fone': return `<path d="M72 122 Q70 48 128 48 Q186 48 184 122" stroke="${cor}" stroke-width="10" fill="none"/><rect x="62" y="108" width="20" height="34" rx="9" fill="${cor}"/><rect x="174" y="108" width="20" height="34" rx="9" fill="${cor}"/>`;
    case 'bone': return `<path d="M74 102 Q74 52 128 52 Q182 52 182 102 Z" fill="${cor}"/><path d="M128 100 Q186 94 210 108 Q172 116 128 108 Z" fill="${cor}"/><circle cx="128" cy="54" r="5" fill="#fff" opacity=".6"/>`;
    case 'laco': return `<g fill="${cor}"><path d="M160 66 L138 52 L140 82 Z"/><path d="M160 66 L182 52 L180 82 Z"/><circle cx="160" cy="67" r="7"/></g>`;
    case 'sardas': return `<g fill="#a35a3a" opacity=".55"><circle cx="90" cy="136" r="2"/><circle cx="98" cy="140" r="2"/><circle cx="86" cy="143" r="2"/><circle cx="166" cy="136" r="2"/><circle cx="158" cy="140" r="2"/><circle cx="170" cy="143" r="2"/></g>`;
    case 'gorro': return `<path d="M74 104 Q74 46 128 44 Q182 46 182 104 Z" fill="${cor}"/><rect x="70" y="96" width="116" height="16" rx="8" fill="#fff" opacity=".85"/><circle cx="128" cy="40" r="12" fill="#fff"/>`;
    case 'faixa': return `<rect x="74" y="88" width="108" height="12" rx="6" fill="${cor}"/><path d="M180 92 L200 84 L196 100 Z" fill="${cor}"/>`;
    case 'flor': return `<g fill="${cor}"><circle cx="164" cy="60" r="8"/><circle cx="176" cy="68" r="8"/><circle cx="172" cy="82" r="8"/><circle cx="156" cy="82" r="8"/><circle cx="152" cy="68" r="8"/></g><circle cx="164" cy="72" r="6" fill="#ffd23f"/>`;
    default: return '';
  }
}

/** Busto da turma. `chapeu` e `roupa` vêm das aventuras. */
function pessoa({ pele, cabeloCor, estilo, camisa, acc, accCor, expr, chapeu = '', roupa = '', frente = '' }) {
  const sp = sombraPele[pele];
  const [atras, frenteCabelo] = cabelo(estilo, cabeloCor);
  return `${atras}<rect x="113" y="160" width="30" height="36" rx="10" fill="${sp}"/>`
    + `<path d="M50 256 Q52 196 128 188 Q204 196 206 256 Z" fill="${camisa}"/>${roupa}`
    + `<circle cx="78" cy="124" r="11" fill="${sp}"/><circle cx="178" cy="124" r="11" fill="${sp}"/>`
    + `<ellipse cx="128" cy="118" rx="50" ry="56" fill="${pele}"/>`
    + frenteCabelo + sobrancelhas(cabeloCor === '#f4f1ea' ? '#9b9486' : cabeloCor)
    + olhos(expr)
    + `<circle cx="90" cy="144" r="8" fill="#ff7aa8" opacity=".35"/><circle cx="166" cy="144" r="8" fill="#ff7aa8" opacity=".35"/>`
    + boca(expr) + acessorio(acc, accCor) + chapeu + frente;
}

/* ───────────── a turma ───────────── */

const CABELOS = ['#2b1d14', '#5a3a22', '#8b5a2b', '#e8a33a', '#c8442f', '#1d1b2e', '#f4f1ea', '#7c3aed', '#1fa3a3', '#ff6fa8'];
const FUNDOS = [
  ['#7c5cff', '#2c1a7a'], ['#33c3a8', '#0e5a63'], ['#ff8a3d', '#b0381c'], ['#4aa8ff', '#173c8f'],
  ['#ff5a8a', '#8a1a4c'], ['#ffd23f', '#d1701a'], ['#7ee081', '#1f7a4a'], ['#a77bff', '#4b1d8f'],
  ['#ff6f5c', '#7d1d2f'], ['#36d1dc', '#1b4f8a'], ['#f7a8c8', '#a1437a'], ['#9be15d', '#2c8a3d'],
];
const CAMISAS = ['#4f46e5', '#e11d48', '#0ea5e9', '#16a34a', '#f59e0b', '#9333ea', '#f97316', '#14b8a6', '#ec4899', '#334155'];

const TURMA = [
  ['bia', 'Bia', { estilo: 'chiquinhas', acc: 'sardas', expr: 'risada' }],
  ['caio', 'Caio', { estilo: 'espetado', acc: 'fone', expr: 'sorriso' }],
  ['duda', 'Duda', { estilo: 'cacheado', acc: 'laco', expr: 'piscadinha' }],
  ['enzo', 'Enzo', { estilo: 'curto', acc: 'oculos', expr: 'sorrisinho' }],
  ['flor', 'Flor', { estilo: 'longo', acc: 'flor', expr: 'feliz' }],
  ['gui', 'Gui', { estilo: 'moicano', acc: '', expr: 'lingua' }],
  ['iris', 'Íris', { estilo: 'afro', acc: '', expr: 'sorriso' }],
  ['joca', 'Joca', { estilo: 'careca', acc: 'bone', expr: 'risada' }],
  ['kika', 'Kika', { estilo: 'chanel', acc: 'oculos', expr: 'sorriso' }],
  ['lulu', 'Lulu', { estilo: 'coque', acc: 'sardas', expr: 'feliz' }],
  ['malu', 'Malu', { estilo: 'longo', acc: 'laco', expr: 'piscadinha' }],
  ['nino', 'Nino', { estilo: 'topete', acc: '', expr: 'surpresa' }],
  ['olivia', 'Olívia', { estilo: 'afro', acc: 'fone', expr: 'risada' }],
  ['pipo', 'Pipo', { estilo: 'cacheado', acc: 'gorro', expr: 'sorriso' }],
  ['quim', 'Quim', { estilo: 'curto', acc: 'faixa', expr: 'lingua' }],
  ['rafa', 'Rafa', { estilo: 'espetado', acc: 'oculos', expr: 'feliz' }],
  ['sol', 'Sol', { estilo: 'chiquinhas', acc: 'flor', expr: 'sorriso' }],
  ['teo', 'Téo', { estilo: 'topete', acc: 'fone', expr: 'piscadinha' }],
  ['vivi', 'Vivi', { estilo: 'chanel', acc: 'laco', expr: 'risada' }],
  ['wil', 'Wil', { estilo: 'careca', acc: 'gorro', expr: 'sorrisinho' }],
  ['yara', 'Yara', { estilo: 'coque', acc: 'oculos', expr: 'sorriso' }],
  ['zeca', 'Zeca', { estilo: 'moicano', acc: 'sardas', expr: 'risada' }],
  ['ana', 'Ana', { estilo: 'longo', acc: 'fone', expr: 'sorrisinho' }],
  ['beto', 'Beto', { estilo: 'curto', acc: 'bone', expr: 'feliz' }],
];

/* ───────────── aventuras: a turma fantasiada ───────────── */

const AVENTURAS = [
  ['pirata', 'Pirata', {
    estilo: 'longo', camisa: '#1e293b', expr: 'sorrisinho',
    chapeu: `<path d="M70 96 Q74 58 128 56 Q182 58 186 96 Z" fill="#c62828"/><g fill="#fff"><circle cx="100" cy="76" r="3"/><circle cx="128" cy="70" r="3"/><circle cx="156" cy="76" r="3"/></g><path d="M184 90 L204 82 L200 102 Z" fill="#c62828"/>`,
    frente: `<ellipse cx="152" cy="118" rx="14" ry="13" fill="${OLHO}"/><path d="M80 100 L180 132" stroke="${OLHO}" stroke-width="3"/>`,
    roupa: `<path d="M96 192 L128 230 L160 192" stroke="#f4f1ea" stroke-width="10" fill="none"/>`,
  }],
  ['mago', 'Mago', {
    estilo: 'longo', cabeloCor: '#f4f1ea', camisa: '#4338ca', expr: 'feliz',
    chapeu: `<path d="M60 96 Q128 108 196 96 L140 10 Q128 4 120 14 Z" fill="#4338ca"/><path d="M56 96 Q128 116 200 96 Q128 102 56 96 Z" fill="#312e81"/><g fill="#ffd23f"><path d="M118 52 l4 9 10 1 -8 6 3 10 -9 -6 -9 6 3 -10 -8 -6 10 -1 Z"/><circle cx="150" cy="70" r="4"/><circle cx="100" cy="80" r="3"/></g>`,
    frente: `<path d="M96 156 Q128 214 160 156 Q146 168 128 168 Q110 168 96 156 Z" fill="#f4f1ea"/>`,
  }],
  ['rainha', 'Rainha', {
    estilo: 'longo', camisa: '#be185d', expr: 'sorriso',
    chapeu: `<path d="M86 74 L94 40 L110 62 L128 34 L146 62 L162 40 L170 74 Z" fill="#ffd23f"/><g fill="#e11d48"><circle cx="128" cy="58" r="5"/><circle cx="104" cy="64" r="4"/><circle cx="152" cy="64" r="4"/></g>`,
  }],
  ['rei', 'Rei', {
    estilo: 'curto', camisa: '#7c2d12', expr: 'risada',
    chapeu: `<path d="M82 78 L88 36 L108 58 L128 28 L148 58 L168 36 L174 78 Z" fill="#ffd23f"/><rect x="82" y="72" width="92" height="12" rx="4" fill="#f59e0b"/><circle cx="128" cy="50" r="6" fill="#2563eb"/>`,
    roupa: `<path d="M50 256 Q52 210 90 196 L128 256 L166 196 Q204 210 206 256 Z" fill="#b91c1c"/>`,
  }],
  ['cavaleiro', 'Cavaleiro', {
    estilo: 'careca', camisa: '#64748b', expr: 'sorrisinho',
    chapeu: `<path d="M72 126 Q70 56 128 54 Q186 56 184 126 L184 100 L72 100 Z" fill="#94a3b8"/><rect x="72" y="96" width="112" height="10" rx="4" fill="#64748b"/><path d="M120 54 Q128 20 150 30 Q136 34 136 54 Z" fill="#dc2626"/>`,
  }],
  ['viking', 'Viking', {
    estilo: 'longo', cabeloCor: '#e8a33a', camisa: '#78350f', expr: 'risada',
    chapeu: `<path d="M74 100 Q74 54 128 54 Q182 54 182 100 Z" fill="#94a3b8"/><rect x="72" y="94" width="112" height="10" rx="4" fill="#64748b"/><path d="M76 84 Q50 74 48 40 Q66 64 86 70 Z" fill="#f4f1ea"/><path d="M180 84 Q206 74 208 40 Q190 64 170 70 Z" fill="#f4f1ea"/>`,
    frente: `<path d="M92 150 Q128 210 164 150 Q150 160 128 158 Q106 160 92 150 Z" fill="#e8a33a"/>`,
  }],
  ['cowboy', 'Cowboy', {
    estilo: 'curto', camisa: '#b45309', expr: 'piscadinha',
    chapeu: `<path d="M44 94 Q128 116 212 94 Q204 108 128 110 Q52 108 44 94 Z" fill="#92400e"/><path d="M86 96 Q84 50 108 48 Q128 60 148 48 Q172 50 170 96 Z" fill="#a16207"/><rect x="86" y="84" width="84" height="8" fill="#451a03"/>`,
    roupa: `<path d="M112 196 L128 212 L144 196 L136 222 L120 222 Z" fill="#dc2626"/>`,
  }],
  ['chef', 'Chef', {
    estilo: 'curto', camisa: '#f8fafc', expr: 'sorriso',
    chapeu: `<rect x="86" y="70" width="84" height="26" rx="4" fill="#fff"/><g fill="#fff"><circle cx="96" cy="56" r="20"/><circle cx="128" cy="44" r="24"/><circle cx="160" cy="56" r="20"/></g>`,
    roupa: `<g fill="#cbd5e1"><circle cx="112" cy="222" r="4"/><circle cx="144" cy="222" r="4"/><circle cx="112" cy="242" r="4"/><circle cx="144" cy="242" r="4"/></g>`,
  }],
  ['bombeira', 'Bombeira', {
    estilo: 'longo', camisa: '#1f2937', expr: 'sorriso',
    chapeu: `<path d="M70 100 Q70 52 128 50 Q186 52 186 100 Z" fill="#dc2626"/><path d="M56 102 Q128 90 200 102 Q128 112 56 102 Z" fill="#b91c1c"/><path d="M118 58 H138 V86 H118 Z" fill="#ffd23f"/>`,
    roupa: `<rect x="56" y="226" width="144" height="10" fill="#facc15"/>`,
  }],
  ['detetive', 'Detetive', {
    estilo: 'curto', camisa: '#a16207', expr: 'sorrisinho',
    chapeu: `<path d="M74 98 Q76 56 128 54 Q180 56 182 98 Z" fill="#78716c"/><path d="M74 98 Q128 108 182 98 Q128 92 74 98 Z" fill="#57534e"/>`,
    frente: `<circle cx="178" cy="176" r="18" fill="#bae6fd" fill-opacity=".5" stroke="#44403c" stroke-width="6"/><path d="M164 190 L146 214" stroke="#44403c" stroke-width="8" stroke-linecap="round"/>`,
  }],
  ['ninja', 'Ninja', {
    estilo: 'careca', camisa: '#111827', expr: 'normal',
    chapeu: `<path d="M74 100 Q74 54 128 54 Q182 54 182 100 Z" fill="#111827"/><path d="M76 132 Q128 150 180 132 L180 176 Q128 196 76 176 Z" fill="#111827"/><rect x="72" y="92" width="112" height="10" fill="#dc2626"/><path d="M182 96 L210 88 L204 108 Z" fill="#dc2626"/>`,
  }],
  ['princesa', 'Princesa', {
    estilo: 'cacheado', camisa: '#ec4899', expr: 'feliz',
    chapeu: `<path d="M100 70 L108 50 L118 64 L128 44 L138 64 L148 50 L156 70 Z" fill="#e5e7eb"/><circle cx="128" cy="58" r="4" fill="#ec4899"/>`,
  }],
  ['palhaco', 'Palhaço', {
    estilo: 'afro', cabeloCor: '#f97316', camisa: '#22c55e', expr: 'risada',
    frente: `<circle cx="128" cy="134" r="10" fill="#ef4444"/>`,
    roupa: `<g fill="#facc15"><circle cx="108" cy="214" r="9"/><circle cx="148" cy="214" r="9"/><circle cx="128" cy="240" r="9"/></g>`,
  }],
  ['mergulhadora', 'Mergulhadora', {
    estilo: 'coque', camisa: '#0e7490', expr: 'sorriso',
    frente: `<rect x="80" y="102" width="96" height="34" rx="16" fill="#7dd3fc" fill-opacity=".55" stroke="#f97316" stroke-width="6"/><path d="M78 118 H66 M178 118 H190" stroke="#f97316" stroke-width="6"/><path d="M190 120 V80 Q190 70 198 70" stroke="#facc15" stroke-width="7" fill="none"/>`,
  }],
  ['exploradora', 'Exploradora', {
    estilo: 'chiquinhas', camisa: '#65a30d', expr: 'sorriso',
    chapeu: `<path d="M48 96 Q128 112 208 96 Q200 106 128 106 Q56 106 48 96 Z" fill="#a16207"/><path d="M82 98 Q82 54 128 52 Q174 54 174 98 Z" fill="#ca8a04"/><rect x="82" y="86" width="92" height="8" fill="#713f12"/>`,
  }],
  ['cientista', 'Cientista', {
    estilo: 'afro', cabeloCor: '#f4f1ea', camisa: '#f8fafc', expr: 'surpresa', acc: 'oculos',
    roupa: `<path d="M112 192 L128 214 L144 192" stroke="#0ea5e9" stroke-width="8" fill="none"/><rect x="164" y="214" width="12" height="26" rx="3" fill="#22c55e"/>`,
  }],
  ['roqueira', 'Roqueira', {
    estilo: 'moicano', cabeloCor: '#ec4899', camisa: '#111827', expr: 'lingua',
    roupa: `<path d="M110 214 l18 -10 18 10 -18 30 Z" fill="#facc15"/>`,
    frente: `<g fill="#facc15"><path d="M80 86 l3 6 7 1 -5 4 1 7 -6 -3 -6 3 1 -7 -5 -4 7 -1 Z"/></g>`,
  }],
  ['surfista', 'Surfista', {
    estilo: 'longo', cabeloCor: '#facc15', camisa: '#06b6d4', expr: 'piscadinha',
    frente: `<g fill="${OLHO}"><rect x="88" y="108" width="34" height="20" rx="8"/><rect x="134" y="108" width="34" height="20" rx="8"/></g><path d="M122 114 H134" stroke="${OLHO}" stroke-width="4"/>`,
    roupa: `<g fill="#fde047"><circle cx="96" cy="226" r="7"/><circle cx="160" cy="232" r="7"/><circle cx="128" cy="210" r="6"/></g>`,
  }],
  ['artista', 'Artista', {
    estilo: 'chanel', camisa: '#f43f5e', expr: 'sorriso',
    chapeu: `<ellipse cx="118" cy="66" rx="54" ry="18" fill="#1f2937"/><circle cx="124" cy="48" r="5" fill="#1f2937"/>`,
    roupa: `<g><circle cx="100" cy="226" r="6" fill="#facc15"/><circle cx="128" cy="236" r="6" fill="#22c55e"/><circle cx="156" cy="226" r="6" fill="#3b82f6"/></g>`,
  }],
  ['atleta', 'Atleta', {
    estilo: 'curto', camisa: '#2563eb', expr: 'risada', acc: 'faixa', accCor: '#f8fafc',
    roupa: `<text x="128" y="244" font-family="Arial, sans-serif" font-size="34" font-weight="700" fill="#fff" text-anchor="middle">10</text>`,
  }],
];

/* ───────────── monstrinhos ───────────── */

const MONSTROS = [
  ['monstro-roxo', 'Roxão', '#8b5cf6', 2, 'chifres'],
  ['monstro-verde', 'Gosminha', '#22c55e', 1, 'antenas'],
  ['monstro-azul', 'Peludo', '#3b82f6', 2, 'orelhas'],
  ['monstro-laranja', 'Trioló', '#f97316', 3, 'chifres'],
  ['monstro-rosa', 'Fofura', '#ec4899', 2, 'antenas'],
  ['monstro-amarelo', 'Zóio', '#eab308', 1, 'orelhas'],
  ['monstro-ciano', 'Bolha', '#06b6d4', 2, 'nada'],
  ['monstro-vermelho', 'Brasa', '#ef4444', 2, 'chifres'],
  ['monstro-lima', 'Lodinho', '#84cc16', 3, 'antenas'],
  ['monstro-anil', 'Noturno', '#4f46e5', 1, 'chifres'],
  ['monstro-turquesa', 'Marola', '#14b8a6', 2, 'orelhas'],
  ['monstro-coral', 'Pipoca', '#fb7185', 3, 'nada'],
  ['monstro-uva', 'Uvinha', '#a855f7', 2, 'antenas'],
  ['monstro-musgo', 'Musgo', '#65a30d', 1, 'orelhas'],
  ['monstro-ambar', 'Faísca', '#f59e0b', 2, 'chifres'],
  ['monstro-celeste', 'Nuvem', '#38bdf8', 3, 'orelhas'],
];

function clarear(hex, q) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * q));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
function escurecer(hex, q) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * (1 - q)));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function monstro(cor, nOlhos, topo, i) {
  const esc = escurecer(cor, 0.3);
  const cla = clarear(cor, 0.45);
  let enfeite = '';
  if (topo === 'chifres') enfeite = `<g fill="#fef3c7"><path d="M80 82 Q66 52 76 34 Q86 62 100 72 Z"/><path d="M176 82 Q190 52 180 34 Q170 62 156 72 Z"/></g>`;
  if (topo === 'antenas') enfeite = `<g stroke="${esc}" stroke-width="6" stroke-linecap="round"><path d="M104 66 Q96 40 84 32"/><path d="M152 66 Q160 40 172 32"/></g><g fill="${cla}"><circle cx="84" cy="32" r="10"/><circle cx="172" cy="32" r="10"/></g>`;
  if (topo === 'orelhas') enfeite = `<g fill="${cor}"><path d="M64 120 L40 70 L90 92 Z"/><path d="M192 120 L216 70 L166 92 Z"/></g><g fill="${cla}"><path d="M68 110 L52 80 L84 94 Z"/><path d="M188 110 L204 80 L172 94 Z"/></g>`;
  let olhosM = '';
  if (nOlhos === 1) olhosM = `<circle cx="128" cy="124" r="30" fill="#fff"/><circle cx="132" cy="128" r="15" fill="${OLHO}"/><circle cx="138" cy="120" r="5" fill="#fff"/>`;
  else if (nOlhos === 2) olhosM = `<circle cx="102" cy="122" r="18" fill="#fff"/><circle cx="154" cy="122" r="18" fill="#fff"/><circle cx="105" cy="125" r="9" fill="${OLHO}"/><circle cx="157" cy="125" r="9" fill="${OLHO}"/><circle cx="108" cy="121" r="3" fill="#fff"/><circle cx="160" cy="121" r="3" fill="#fff"/>`;
  else olhosM = `<g fill="#fff"><circle cx="96" cy="126" r="14"/><circle cx="128" cy="108" r="16"/><circle cx="160" cy="126" r="14"/></g><g fill="${OLHO}"><circle cx="98" cy="128" r="7"/><circle cx="130" cy="110" r="8"/><circle cx="162" cy="128" r="7"/></g>`;
  const dentes = i % 2 === 0
    ? `<path d="M96 160 Q128 190 160 160 Z" fill="#4a1d3a"/><g fill="#fff"><path d="M104 162 L112 162 L108 172 Z"/><path d="M144 162 L152 162 L148 172 Z"/></g>`
    : `<path d="M98 160 Q128 184 158 160" stroke="#4a1d3a" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M122 166 L134 166 L128 176 Z" fill="#fff"/>`;
  const pintas = `<g fill="${esc}" opacity=".35"><circle cx="70" cy="200" r="9"/><circle cx="188" cy="214" r="12"/><circle cx="168" cy="78" r="6"/><circle cx="80" cy="150" r="5"/></g>`;
  return `${enfeite}<path d="M38 256 Q34 128 66 92 Q128 40 190 92 Q222 128 218 256 Z" fill="${cor}"/>${pintas}<ellipse cx="128" cy="236" rx="56" ry="40" fill="${cla}" opacity=".55"/>${olhosM}${dentes}`;
}

/* ───────────── robôs ───────────── */

const ROBOS = [
  ['robo-azul', 'Bip', '#3b82f6', 'redondos'],
  ['robo-vermelho', 'Bop', '#ef4444', 'visor'],
  ['robo-verde', 'Pixel', '#22c55e', 'quadrados'],
  ['robo-amarelo', 'Volt', '#eab308', 'coracao'],
  ['robo-roxo', 'Chip', '#8b5cf6', 'redondos'],
  ['robo-laranja', 'Turbo', '#f97316', 'visor'],
  ['robo-ciano', 'Byte', '#06b6d4', 'quadrados'],
  ['robo-prata', 'Parafuso', '#94a3b8', 'redondos'],
  ['robo-rosa', 'Lumi', '#ec4899', 'coracao'],
  ['robo-grafite', 'Kilo', '#475569', 'visor'],
  ['robo-menta', 'Gigabit', '#2dd4bf', 'redondos'],
  ['robo-dourado', 'Faísco', '#f59e0b', 'quadrados'],
];

function robo(cor, tipo, i) {
  const esc = escurecer(cor, 0.35);
  const brilho = ['#7df9ff', '#a3ff7d', '#ffe27d', '#ff9de2'][i % 4];
  let o = '';
  if (tipo === 'redondos') o = `<circle cx="106" cy="112" r="11" fill="${brilho}"/><circle cx="150" cy="112" r="11" fill="${brilho}"/><circle cx="109" cy="109" r="3" fill="#fff"/><circle cx="153" cy="109" r="3" fill="#fff"/>`;
  if (tipo === 'visor') o = `<rect x="88" y="102" width="80" height="18" rx="9" fill="${brilho}"/><rect x="96" y="106" width="22" height="6" rx="3" fill="#fff" opacity=".7"/>`;
  if (tipo === 'quadrados') o = `<rect x="94" y="100" width="22" height="22" rx="4" fill="${brilho}"/><rect x="140" y="100" width="22" height="22" rx="4" fill="${brilho}"/>`;
  if (tipo === 'coracao') o = `<g fill="${brilho}"><path d="M105 124 L94 112 Q90 102 99 100 Q104 100 105 106 Q106 100 111 100 Q120 102 116 112 Z"/><path d="M151 124 L140 112 Q136 102 145 100 Q150 100 151 106 Q152 100 157 100 Q166 102 162 112 Z"/></g>`;
  const bocaR = i % 2 === 0
    ? `<path d="M108 134 Q128 146 148 134" stroke="${brilho}" stroke-width="5" fill="none" stroke-linecap="round"/>`
    : `<g fill="${brilho}"><rect x="108" y="132" width="8" height="8" rx="2"/><rect x="120" y="132" width="8" height="8" rx="2"/><rect x="132" y="132" width="8" height="8" rx="2"/><rect x="144" y="132" width="4" height="8" rx="2"/></g>`;
  const antena = i % 3 === 0
    ? `<path d="M128 60 V34" stroke="${esc}" stroke-width="6"/><circle cx="128" cy="30" r="9" fill="${brilho}"/>`
    : i % 3 === 1
      ? `<path d="M100 60 L88 36 M156 60 L168 36" stroke="${esc}" stroke-width="5"/><circle cx="88" cy="34" r="7" fill="${brilho}"/><circle cx="168" cy="34" r="7" fill="${brilho}"/>`
      : `<path d="M112 60 Q128 30 144 60" stroke="${esc}" stroke-width="6" fill="none"/><circle cx="128" cy="42" r="6" fill="${brilho}"/>`;
  return `${antena}<rect x="112" y="166" width="32" height="28" fill="${esc}"/><path d="M48 256 Q50 200 80 192 H176 Q206 200 208 256 Z" fill="${cor}"/><rect x="104" y="212" width="48" height="30" rx="6" fill="${esc}"/><circle cx="116" cy="227" r="5" fill="${brilho}"/><circle cx="140" cy="227" r="5" fill="#fff" opacity=".7"/>`
    + `<rect x="56" y="98" width="16" height="36" rx="6" fill="${esc}"/><rect x="184" y="98" width="16" height="36" rx="6" fill="${esc}"/>`
    + `<rect x="64" y="58" width="128" height="112" rx="26" fill="${cor}"/><rect x="78" y="84" width="100" height="70" rx="16" fill="#151a2b"/>`
    + `<g fill="${esc}"><circle cx="76" cy="70" r="4"/><circle cx="180" cy="70" r="4"/><circle cx="76" cy="160" r="4"/><circle cx="180" cy="160" r="4"/></g>` + o + bocaR;
}

/* ───────────── espaço ───────────── */

const ETS = [
  ['et-verde', 'Zorp', '#4ade80'],
  ['et-roxo', 'Blip', '#a78bfa'],
  ['et-azul', 'Glub', '#60a5fa'],
  ['et-rosa', 'Nébula', '#f472b6'],
  ['et-laranja', 'Cometa', '#fb923c'],
  ['et-turquesa', 'Órbita', '#2dd4bf'],
];

function et(cor, i) {
  const esc = escurecer(cor, 0.35);
  const ant = `<g stroke="${esc}" stroke-width="5" stroke-linecap="round" fill="none"><path d="M100 72 Q86 44 74 36"/><path d="M156 72 Q170 44 182 36"/></g><g fill="${clarear(cor, 0.5)}"><circle cx="74" cy="36" r="9"/><circle cx="182" cy="36" r="9"/></g>`;
  const olhosE = i % 2 === 0
    ? `<g fill="${OLHO}"><ellipse cx="102" cy="122" rx="18" ry="24" transform="rotate(-20 102 122)"/><ellipse cx="154" cy="122" rx="18" ry="24" transform="rotate(20 154 122)"/></g><g fill="#fff"><circle cx="96" cy="112" r="5"/><circle cx="148" cy="112" r="5"/></g>`
    : `<circle cx="128" cy="118" r="28" fill="#fff"/><circle cx="128" cy="122" r="14" fill="${OLHO}"/><circle cx="134" cy="114" r="5" fill="#fff"/>`;
  return `${ant}<rect x="114" y="160" width="28" height="36" rx="10" fill="${esc}"/><path d="M50 256 Q52 196 128 188 Q204 196 206 256 Z" fill="#cbd5e1"/><path d="M96 192 Q128 214 160 192" stroke="${cor}" stroke-width="8" fill="none"/>`
    + `<path d="M64 116 Q64 56 128 56 Q192 56 192 116 Q192 170 128 180 Q64 170 64 116 Z" fill="${cor}"/>` + olhosE
    + `<path d="M116 158 Q128 166 140 158" stroke="${esc}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
}

const ASTRONAUTAS = [
  ['astronauta-1', 'Capitã Lua', 0, '#f97316', 'coque'],
  ['astronauta-2', 'Piloto Rojão', 2, '#3b82f6', 'curto'],
  ['astronauta-3', 'Estrela', 4, '#ec4899', 'chanel'],
  ['astronauta-4', 'Saturnino', 1, '#22c55e', 'espetado'],
  ['astronauta-5', 'Galáxia', 3, '#a855f7', 'cacheado'],
  ['astronauta-6', 'Meteoro', 5, '#eab308', 'topete'],
];

function astronauta(pele, cor, estilo, i) {
  const sp = sombraPele[pele];
  const cab = ['#2b1d14', '#5a3a22', '#e8a33a', '#1d1b2e', '#c8442f', '#8b5a2b'][i % 6];
  const [, frenteC] = cabelo(estilo, cab);
  // O rosto vai menor, dentro do capacete.
  const rosto = `<g transform="translate(128 126) scale(.78) translate(-128 -118)"><circle cx="78" cy="124" r="11" fill="${sp}"/><circle cx="178" cy="124" r="11" fill="${sp}"/><ellipse cx="128" cy="118" rx="50" ry="56" fill="${pele}"/>${frenteC}${olhos(i % 2 ? 'sorriso' : 'piscadinha')}${boca(i % 3 === 0 ? 'risada' : 'sorriso')}</g>`;
  return `<path d="M44 256 Q46 192 128 184 Q210 192 212 256 Z" fill="#e2e8f0"/><rect x="104" y="208" width="48" height="30" rx="6" fill="${cor}"/><circle cx="116" cy="223" r="5" fill="#fff"/><circle cx="140" cy="223" r="5" fill="#facc15"/>`
    + `<circle cx="128" cy="122" r="76" fill="#f8fafc"/><circle cx="128" cy="122" r="76" fill="none" stroke="${cor}" stroke-width="8"/><circle cx="128" cy="124" r="58" fill="#1e293b"/>`
    + rosto + `<path d="M86 92 Q100 72 124 68" stroke="#fff" stroke-width="8" stroke-linecap="round" fill="none" opacity=".45"/>`;
}

/* ───────────── montar ───────────── */

const categorias = [];
const escritos = [];

function gravar(id, conteudo) {
  writeFileSync(join(pasta, `${id}.svg`), conteudo);
  escritos.push(id);
}

// Turma
categorias.push({ id: 'turma', nome: 'Turma', avatares: TURMA.map(([id, nome, p], i) => {
  const cid = `turma-${id}`;
  const corpo = pessoa({
    pele: PELES[(i * 5) % PELES.length],
    cabeloCor: CABELOS[(i * 3) % CABELOS.length],
    estilo: p.estilo,
    camisa: CAMISAS[i % CAMISAS.length],
    acc: p.acc,
    accCor: CAMISAS[(i + 4) % CAMISAS.length],
    expr: p.expr,
  });
  gravar(cid, svg(cid, FUNDOS[i % FUNDOS.length], corpo));
  return { id: cid, nome };
}) });

// Aventuras
categorias.push({ id: 'aventura', nome: 'Aventura', avatares: AVENTURAS.map(([id, nome, p], i) => {
  const cid = `aventura-${id}`;
  const corpo = pessoa({
    pele: PELES[(i * 7 + 1) % PELES.length],
    cabeloCor: p.cabeloCor ?? CABELOS[(i * 3 + 1) % 6],
    estilo: p.estilo,
    camisa: p.camisa,
    acc: p.acc ?? '',
    accCor: p.accCor ?? '#f8fafc',
    expr: p.expr,
    chapeu: p.chapeu ?? '',
    roupa: p.roupa ?? '',
    frente: p.frente ?? '',
  });
  gravar(cid, svg(cid, FUNDOS[(i + 5) % FUNDOS.length], corpo));
  return { id: cid, nome };
}) });

// Monstrinhos (os dois de antes entram junto)
categorias.push({ id: 'monstrinhos', nome: 'Monstrinhos', avatares: [
  ...MONSTROS.map(([id, nome, cor, n, topo], i) => {
    gravar(id, svg(id, [clarear(cor, 0.25), escurecer(cor, 0.6)], monstro(cor, n, topo, i)));
    return { id, nome };
  }),
  { id: 'monstro', nome: 'Monstro' },
  { id: 'fantasma', nome: 'Fantasma' },
] });

// Robôs
categorias.push({ id: 'robos', nome: 'Robôs', avatares: [
  ...ROBOS.map(([id, nome, cor, tipo], i) => {
    gravar(id, svg(id, [clarear(cor, 0.2), escurecer(cor, 0.65)], robo(cor, tipo, i)));
    return { id, nome };
  }),
  { id: 'robo', nome: 'Robô' },
] });

// Espaço
const fundoEspaco = [['#312e81', '#0b1026'], ['#1e3a8a', '#0b1026'], ['#581c87', '#0b1026'], ['#0f766e', '#071a26']];
categorias.push({ id: 'espaco', nome: 'Espaço', avatares: [
  ...ETS.map(([id, nome, cor], i) => {
    gravar(id, svg(id, fundoEspaco[i % 4], et(cor, i), estrelinhas()));
    return { id, nome };
  }),
  ...ASTRONAUTAS.map(([id, nome, pi, cor, estilo], i) => {
    gravar(id, svg(id, fundoEspaco[(i + 2) % 4], astronauta(PELES[pi], cor, estilo, i), estrelinhas()));
    return { id, nome };
  }),
  { id: 'alien', nome: 'Alien' },
  { id: 'astronauta', nome: 'Astronauta' },
] });

/* As categorias feitas à mão, na frente. */
const HEROIS = readFileSync(join(pasta, 'ids.txt'), 'utf8').split(/\s+/).filter(Boolean);
const nomeHeroi = {
  'heroi-raio': 'Raio', 'heroina-estrela': 'Estrela', 'heroi-ninja': 'Ninja', 'heroi-robo': 'Robô de aço', 'heroina-gelo': 'Gelo',
  'heroi-fogo': 'Fogo', 'heroina-agua': 'Água', 'heroi-espacial': 'Espacial', 'heroina-gata': 'Gata', 'heroi-cavaleiro': 'Cavaleiro',
  'heroina-feiticeira': 'Feiticeira', 'heroi-cyber': 'Cyber', 'heroina-arqueira': 'Arqueira', 'heroi-trovao': 'Trovão',
  'heroina-guerreira': 'Guerreira', 'heroi-sombra': 'Sombra', 'heroi-tita': 'Titã', 'heroina-sol': 'Sol', 'heroi-planta': 'Planta',
  'heroina-coracao': 'Coração', 'heroi-atomo': 'Átomo', 'heroina-diamante': 'Diamante', 'heroi-mini': 'Mini', 'heroina-mini': 'Mini heroína',
};
const BICHOS = [
  ['gato', 'Gato'], ['cachorro', 'Cachorro'], ['raposa', 'Raposa'], ['urso', 'Urso'], ['panda', 'Panda'], ['coelho', 'Coelho'],
  ['coruja', 'Coruja'], ['pinguim', 'Pinguim'], ['sapo', 'Sapo'], ['leao', 'Leão'], ['coala', 'Coala'], ['dino', 'Dino'],
  ['polvo', 'Polvo'], ['pintinho', 'Pintinho'], ['tigre', 'Tigre'], ['abelha', 'Abelha'],
];
const todas = [
  { id: 'herois', nome: 'Heróis', avatares: HEROIS.map((id) => ({ id, nome: nomeHeroi[id] ?? id })) },
  categorias[0],
  categorias[1],
  { id: 'bichos', nome: 'Bichos', avatares: BICHOS.map(([id, nome]) => ({ id, nome })) },
  ...categorias.slice(2),
];

const ts = `// Gerado por scripts/gerar_avatares.mjs: não edite à mão.
/** As abas da escolha de avatar, na ordem, com os avatares de cada uma (ids dos arquivos em public/avatares). */
export const CATEGORIAS_AVATAR: readonly { id: string; nome: string; avatares: readonly { id: string; nome: string }[] }[] = ${JSON.stringify(todas, null, 2)};
`;
writeFileSync(join(raiz, 'src', 'perfis', 'avatares.gerados.ts'), ts);
const total = todas.reduce((n, c) => n + c.avatares.length, 0);
console.log(`${escritos.length} SVGs gerados; ${total} avatares em ${todas.length} abas.`);

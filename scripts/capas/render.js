// Desenha os cartazes e cenas da apresentação (public/img/capas).
// Uso: node scripts/capas/render.js /tmp/capas-png e depois converta para webp (cartaz 360x540, cena 960x540).
const { chromium } = require('playwright');
const fs = require('fs');
const out = process.argv[2];
const so = process.argv[3]; // filtro opcional
const D = 'Inter Display, Inter, sans-serif';
const S = 'DejaVu Serif, Liberation Serif, serif';
const CARTAZES = [
  ['noite-fria', 'noiteFria', 'Noite|Fria', 'Suspense', { fonte: S, peso: 700, esp: '2px' }],
  ['a-travessia', 'travessia', 'A Travessia', 'Aventura', { fs: 0.11, topo: 'Uma jornada sem volta' }],
  ['ultimo-verao', 'ultimoVerao', 'Último|Verão', 'Romance', { fonte: S, peso: 400, maius: false }],
  ['horizonte', 'horizonte', 'Horizonte', 'Drama', { fs: 0.115, esp: '6px', peso: 300 }],
  ['ecos', 'ecos', 'Ecos', 'Terror', { fs: 0.22, fonte: S, esp: '10px' }],
  ['raizes', 'raizes', 'Raízes', 'Documentário', { fs: 0.16 }],
  ['mare-alta', 'mareAlta', 'Maré Alta', 'Ação', { fs: 0.13, topo: 'O mar não perdoa' }],
  ['vermelho', 'vermelho', 'Vermelho', 'Thriller', { fs: 0.14, esp: '4px' }],
  ['orbita', 'orbita', 'Órbita', 'Ficção científica', { fs: 0.17, esp: '12px', peso: 300 }],
  ['neon', 'neon', 'Neon', 'Série', { fs: 0.2, cor: '#ffd6f6' }],
  ['gelo', 'gelo', 'Gelo', 'Aventura', { fs: 0.2, esp: '8px' }],
  ['cidade-alta', 'cidadeAlta', 'Cidade|Alta', 'Série', { fs: 0.13 }],
  ['duna-azul', 'dunaAzul', 'Duna Azul', 'Ficção científica', { fs: 0.12, peso: 300, esp: '5px' }],
  ['fuga', 'fuga', 'Fuga', 'Ação', { fs: 0.22, esp: '6px' }],
  ['ouro-velho', 'ouroVelho', 'Ouro|Velho', 'Faroeste', { fonte: S, peso: 700 }],
  ['ilha', 'ilha', 'A Ilha', 'Comédia', { fs: 0.15 }],
];
const CENAS = [
  ['cena-travessia', 'travessia'], ['cena-noite-fria', 'noiteFria'], ['cena-orbita', 'orbita'],
  ['cena-estadio', 'estadio'], ['cena-kids', 'kids'], ['cena-jornal', 'jornal'], ['cena-oceano', 'oceano'],
  ['cena-ultimo-verao', 'ultimoVerao'], ['cena-cidade-alta', 'cidadeAlta'],
];
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto('file://' + require('path').join(__dirname, 'gerar.html'));
  await p.evaluate(() => document.fonts.ready);
  fs.mkdirSync(out, { recursive: true });
  let seed = 7;
  for (const [nome, cena, t, sub, opt] of CARTAZES) {
    seed += 13;
    if (so && !nome.includes(so)) continue;
    const o = { ...opt, fonte: opt.fonte || D };
    if (o.fs) o.fs = o.fs * 480;
    const url = await p.evaluate(([c, s, t, sub, o]) => window.pintar(c, 480, 720, s, { t, sub, opt: o }), [cena, seed, t, sub, o]);
    fs.writeFileSync(`${out}/${nome}.png`, Buffer.from(url.split(',')[1], 'base64'));
  }
  for (const [nome, cena] of CENAS) {
    seed += 17;
    if (so && !nome.includes(so)) continue;
    const url = await p.evaluate(([c, s]) => window.pintar(c, 1280, 720, s, null), [cena, seed]);
    fs.writeFileSync(`${out}/${nome}.png`, Buffer.from(url.split(',')[1], 'base64'));
  }
  await b.close();
})();

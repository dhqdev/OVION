// Teste rápido de telas: abre o Ovion (já rodando em OVION_URL) em cada tipo de aparelho e confere
// que a página monta sem erro de JavaScript. Tira uma foto de cada tela (pasta OVION_FOTOS).
//
//   OVION_URL=http://127.0.0.1:8000 OVION_EMAIL=... OVION_SENHA=... node tests/telas/telas.mjs
//
// Falha (sai com 1): erro de JavaScript não tratado ou tela em branco.
// Só avisa: rolagem para o lado (conteúdo mais largo que a tela) e erros no console.
import { chromium, devices } from 'playwright';
import { mkdirSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const URL_BASE = (process.env.OVION_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
const EMAIL = process.env.OVION_EMAIL || '';
const SENHA = process.env.OVION_SENHA || '';
const FOTOS = process.env.OVION_FOTOS || 'telas';
const RESUMO = process.env.GITHUB_STEP_SUMMARY;
mkdirSync(FOTOS, { recursive: true });

// Os mesmos agentes que as TVs mandam (o site também aceita ?tv=webos|tizen, como o app instalado).
const UA_LG = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 WebAppManager';
const UA_SAMSUNG = 'Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36';

const APARELHOS = [
  { nome: 'computador', viewport: { width: 1920, height: 1080 } },
  { nome: 'notebook', viewport: { width: 1366, height: 768 } },
  { nome: 'celular-iphone', ...devices['iPhone 13'] },
  { nome: 'celular-android', ...devices['Pixel 7'] },
  { nome: 'tablet', ...devices['iPad (gen 7)'] },
  { nome: 'tablet-deitado', ...devices['iPad (gen 7) landscape'] },
  { nome: 'tv-lg', viewport: { width: 1920, height: 1080 }, userAgent: UA_LG, tv: 'webos' },
  { nome: 'tv-lg-antiga', viewport: { width: 1280, height: 720 }, userAgent: UA_LG, tv: 'webos' },
  { nome: 'tv-samsung', viewport: { width: 1920, height: 1080 }, userAgent: UA_SAMSUNG, tv: 'tizen' },
];

// Telas abertas em cada aparelho: a de entrada (sem conta) e, com conta, as principais.
const TELAS_SEM_CONTA = ['/'];
const TELAS_COM_CONTA = ['/', '/busca', '/ajustes', '/admin'];

const linhas = [];
let falhas = 0;

function endereco(caminho, tv) {
  const u = new URL(URL_BASE + caminho);
  if (tv) u.searchParams.set('tv', tv);
  return u.toString();
}

async function conferir(page, aparelho, caminho, rotulo, erros, avisos) {
  erros.length = 0;
  avisos.length = 0;
  const inicio = Date.now();
  let problema = '';
  try {
    await page.goto(endereco(caminho, aparelho.tv), { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => {
      const raiz = document.getElementById('root');
      const texto = (document.body?.innerText || '').trim();
      const largura = document.documentElement.scrollWidth;
      return { senha: !!document.querySelector('input[type=password]'), filhos: raiz ? raiz.childElementCount : 0, texto: texto.length, largura, tela: window.innerWidth };
    });
    if (!r.filhos || (!r.texto && !(await page.locator('img,video,canvas,svg').count()))) problema = 'tela em branco';
    if (r.senha && aparelho.comConta) problema = 'continua na tela de entrada (o login não pegou)';
    if (r.largura > r.tela + 2) avisos.push(`conteúdo mais largo que a tela (${r.largura}px em ${r.tela}px)`);
  } catch (e) {
    problema = `não abriu: ${String(e.message || e).split('\n')[0]}`;
  }
  // Falha de rede (lista ou capa de fora fora do ar) não é defeito do site: só avisa.
  const deRede = /failed to fetch|networkerror|load failed|network request failed|aborted/i;
  for (const e of erros) if (deRede.test(e)) avisos.push(`pedido de rede sem tratamento: ${e}`);
  const graves = erros.filter((e) => !deRede.test(e));
  if (graves.length) problema = problema || `erro de JavaScript: ${graves[0]}`;
  const arquivo = `${aparelho.nome}__${rotulo}.png`.replace(/[^\w.-]+/g, '_');
  await page.screenshot({ path: join(FOTOS, arquivo) }).catch(() => {});
  const ms = Date.now() - inicio;
  const situacao = problema ? `❌ ${problema}` : avisos.length ? `⚠️ ${avisos[0]}` : '✅';
  if (problema) falhas++;
  linhas.push(`| ${aparelho.nome} | ${rotulo} | ${situacao} | ${ms} ms |`);
  console.log(`${problema ? 'FALHOU' : 'ok    '} ${aparelho.nome.padEnd(16)} ${rotulo.padEnd(18)} ${ms} ms ${problema || avisos.join('; ')}`);
  if (problema && process.env.GITHUB_ACTIONS) console.log(`::error title=Tela ${aparelho.nome} ${rotulo}::${problema}`);
  else if (avisos.length && process.env.GITHUB_ACTIONS) console.log(`::warning title=Tela ${aparelho.nome} ${rotulo}::${avisos.join('; ')}`);
}

async function testarAparelho(navegador, aparelho) {
  const { nome, tv, ...opcoes } = aparelho;
  const ctx = await navegador.newContext({ ...opcoes, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  // Vídeo e áudio de fora não interessam aqui: deixa o teste rápido.
  await ctx.route('**/*', (rota) => (['media'].includes(rota.request().resourceType()) ? rota.abort() : rota.continue()));
  const page = await ctx.newPage();
  const erros = [];
  const avisos = [];
  page.on('pageerror', (e) => erros.push(String(e.message || e).split('\n')[0]));

  for (const c of TELAS_SEM_CONTA) await conferir(page, aparelho, c, `entrada${c === '/' ? '' : c}`, erros, avisos);

  if (EMAIL && SENHA) {
    const r = await page.request.post(`${URL_BASE}/v1/senha/entrar`, {
      data: { email: EMAIL, senha: SENHA, aparelho: `teste ${nome}` },
    });
    if (!r.ok()) {
      falhas++;
      linhas.push(`| ${nome} | login | ❌ o servidor respondeu ${r.status()} | |`);
      console.log(`FALHOU ${nome} login: ${r.status()} ${await r.text()}`);
    } else {
      // O site guarda a sessão no navegador (src/conta/conta.ts, chave saimo-conta-v1).
      const { token } = await r.json();
      await page.addInitScript(([t, e]) => {
        try { localStorage.setItem('saimo-conta-v1', JSON.stringify({ token: t, email: e, sincronizadaEm: 0 })); } catch { /* sem armazenamento */ }
      }, [token, EMAIL]);
      for (const c of TELAS_COM_CONTA) await conferir(page, { ...aparelho, comConta: true }, c, c === '/' ? 'inicio' : c.slice(1), erros, avisos);
    }
  }
  await ctx.close();
}

const navegador = await chromium.launch();
const inicio = Date.now();
// Um aparelho por vez seria lento; três de cada vez cabe bem na máquina do GitHub.
const fila = [...APARELHOS];
await Promise.all(Array.from({ length: 3 }, async () => {
  while (fila.length) await testarAparelho(navegador, fila.shift());
}));
await navegador.close();

const total = ((Date.now() - inicio) / 1000).toFixed(0);
const tabela = ['### Telas em todos os aparelhos', '', `${APARELHOS.length} aparelhos, ${linhas.length} telas, ${total} s. Fotos no artefato **telas**.`, '',
  '| Aparelho | Tela | Resultado | Tempo |', '|---|---|---|---|', ...linhas.sort(), ''].join('\n');
if (RESUMO) appendFileSync(RESUMO, tabela + '\n');
console.log(`\n${linhas.length} telas em ${total} s, ${falhas} com problema.`);
process.exit(falhas ? 1 : 0);

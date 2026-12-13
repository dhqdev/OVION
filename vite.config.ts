import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import legacy from '@vitejs/plugin-legacy'
import { cssLegado, lerVariaveis } from './vite/cssLegado'
import { polyfillsEs5 } from './vite/polyfillsEs5'
import { semImportDeData } from './vite/semImportDeData'
import { polyfillsTv } from './vite/polyfillsTv'
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Identidade deste build: muda a cada publicação. Vai para o código
 * (__OVION_BUILD__), para dist/version.json e para o nome do cache do
 * service worker. Ao abrir, o app compara a sua com a do servidor e, se
 * mudou, limpa o cache e recarrega (src/plataforma/atualizacao.ts).
 */
const BUILD = Date.now().toString(36)
/** Commit do build (a imagem Docker passa OVION_COMMIT): no /version.json, igual ao do GitHub. */
const COMMIT = (process.env.OVION_COMMIT ?? '').trim().slice(0, 7)
const VERSAO = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as { version: string }).version

function versaoDoBuild() {
  let saida = 'dist'
  return {
    name: 'ovion-versao-do-build',
    apply: 'build' as const,
    configResolved(c: { build: { outDir: string }; root: string }) { saida = resolve(c.root, c.build.outDir) },
    closeBundle() {
      const sw = resolve(saida, 'sw.js')
      // Tudo o que o app precisa para abrir sem internet: o código de todas as telas, os avatares e os ícones.
      const pasta = (nome: string, filtro: RegExp) => existsSync(resolve(saida, nome))
        ? readdirSync(resolve(saida, nome)).filter((f) => filtro.test(f)).map((f) => `/${nome}/${f}`) : []
      const arquivos = [...pasta('assets', /\.(js|css|woff2?)$/), ...pasta('avatares', /\.(svg|png|webp)$/), ...pasta('icons', /\.png$/)]
      if (existsSync(sw)) {
        writeFileSync(sw, readFileSync(sw, 'utf-8')
          .replace(/__OVION_BUILD__/g, BUILD)
          .replace("'__OVION_ARQUIVOS__'", JSON.stringify(arquivos)))
      }
      writeFileSync(resolve(saida, 'version.json'),
        JSON.stringify({ version: VERSAO, build: BUILD, ...(COMMIT ? { commit: COMMIT } : {}), forceUpdate: true }, null, 2) + '\n')
    },
  }
}

/**
 * Cor do sistema: troca as cores de destaque escritas à mão no CSS por
 * variáveis (`var(--ovion-acento, #4fe3d0)`). As variáveis têm um valor só,
 * fixo, definido em `src/index.css` (:root): o gradiente violeta do Ovion.
 * A pessoa não escolhe cor. A página de apresentação (landing) tem paleta
 * própria e fica de fora.
 */
function temaCss() {
  const HEX: Record<string, string> = {
    '#4fe3d0': '--ovion-acento',
    '#4ff3e0': '--ovion-acento',
    '#2dd4bf': '--ovion-acento',
    '#5eead4': '--ovion-acento',
    '#06b6d4': '--ovion-acento',
    '#a35cf0': '--ovion-roxo',
    '#8b5cf6': '--ovion-roxo',
    '#a855f7': '--ovion-roxo',
    '#a78bfa': '--ovion-roxo-claro',
    '#c4b5fd': '--ovion-roxo-claro',
    '#7c3aed': '--ovion-roxo-escuro',
    '#6d28d9': '--ovion-roxo-escuro',
    '#0a0a0a': '--ovion-fundo',
    '#070709': '--ovion-fundo',
  }
  const RGB: [RegExp, string, string][] = [
    [/\b(rgba?)\(\s*79\s*,\s*227\s*,\s*208\s*(,\s*[\d.]+\s*)?\)/gi, '--ovion-acento-rgb', '79, 227, 208'],
    [/\b(rgba?)\(\s*139\s*,\s*92\s*,\s*246\s*(,\s*[\d.]+\s*)?\)/gi, '--ovion-roxo-rgb', '139, 92, 246'],
    [/\b(rgba?)\(\s*168\s*,\s*85\s*,\s*247\s*(,\s*[\d.]+\s*)?\)/gi, '--ovion-roxo-rgb', '139, 92, 246'],
    [/\b(rgba?)\(\s*79\s*,\s*243\s*,\s*224\s*(,\s*[\d.]+\s*)?\)/gi, '--ovion-acento-rgb', '79, 227, 208'],
    [/\b(rgba?)\(\s*163\s*,\s*92\s*,\s*240\s*(,\s*[\d.]+\s*)?\)/gi, '--ovion-roxo-rgb', '139, 92, 246'],
  ]
  return {
    postcssPlugin: 'ovion-tema',
    Declaration(decl: { value: string; source?: { input?: { file?: string } } }) {
      const arquivo = decl.source?.input?.file ?? ''
      if (arquivo.includes('/landing/') || /--ovion-(acento|roxo|fundo)/.test(decl.value)) return
      let v = decl.value
      for (const [hex, nome] of Object.entries(HEX)) {
        v = v.replace(new RegExp(hex + '(?![0-9a-f])', 'gi'), `var(${nome}, ${hex})`)
      }
      for (const [re, nome, padrao] of RGB) {
        v = v.replace(re, (_m, f: string, alfa?: string) => `${f}(var(${nome}, ${padrao})${alfa ?? ''})`)
      }
      if (v !== decl.value) decl.value = v
    },
  }
}
temaCss.postcss = true

/**
 * TVs antigas (LG webOS 3–4, Samsung Tizen 3–4: Chromium 38 a 63) não rodam o pacote
 * moderno (`<script type="module">`, sintaxe de Chrome 68). O plugin-legacy gera um
 * segundo pacote, em ES5 e com polyfills, que só esses navegadores baixam (`nomodule`);
 * o moderno sai igual ao de antes (alvo Chrome 68).
 *
 * OVION_TESTE_TV=1 monta só o pacote antigo, num arquivo só (sem pedaços lazy), para
 * testar numa TV injetando o código pela depuração remota, sem publicar.
 */
const TESTE_TV = process.env.OVION_TESTE_TV === '1'
const RAIZ = fileURLToPath(new URL('.', import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  plugins: [
    react(),
    legacy({
      targets: ['chrome >= 38'],
      modernTargets: ['chrome >= 68'],
      // Lista à mão (vite/polyfillsTv.ts): a escolha automática trocava funções nativas da TV
      // por versões em JS e deixava a LG antiga travando.
      polyfills: false,
      additionalLegacyPolyfills: [
        ...polyfillsTv,
        resolve(RAIZ, 'src/legado/polyfills.js'),
        resolve(RAIZ, 'src/legado/observadorLeve.js'),
        resolve(RAIZ, 'src/legado/pacotes.js'),
      ],
    }),
    polyfillsEs5(),
    semImportDeData(),
    versaoDoBuild(),
  ],
  define: { __OVION_BUILD__: JSON.stringify(BUILD) },
  // cssLegado: reservas para o navegador antigo das TVs (ver vite/cssLegado.ts). Vem depois do
  // temaCss, que transforma as cores em variáveis.
  css: { postcss: { plugins: [temaCss(), cssLegado(lerVariaveis(resolve(RAIZ, 'src')))] } },
  build: {
    // Alvos: no plugin-legacy (modernTargets para o pacote moderno; o CSS sai para o antigo).
    // Nunca publicar mapas de código (.map): eles devolvem o código-fonte original.
    sourcemap: false,
    // Terser, e não o oxc: o plugin-legacy minifica o pacote antigo com o oxc mirando ES2015,
    // que reescreve funções em `=>` e textos em crase, e o Chromium 38 das TVs não lê isso.
    minify: 'terser',
    // Sem o polyfill de modulepreload: o Chrome 66+ (todo navegador do pacote moderno) já faz
    // sozinho, e no pacote antigo ele baixava na TV todos os arquivos do pacote moderno.
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        // Só o React fica num pedaço fixo (muda pouco, fica em cache). O resto
        // segue o lazy() das telas: antes os players e o catálogo eram presos em
        // pedaços manuais, que puxavam junto o código comum ao resto do app, e o
        // primeiro acesso baixava o player inteiro (hls.js, mpegts.js) sem
        // ninguém ter dado play.
        ...(TESTE_TV ? { inlineDynamicImports: true } : {
          manualChunks(id: string) {
            if (id.includes('node_modules') && (id.includes('/react-dom/') || id.includes('/react-router') || id.includes('/react/') || id.includes('/scheduler/'))) {
              return 'vendor-react';
            }
          },
        }),
      },
    },
    ...(TESTE_TV ? { outDir: 'dist-teste-tv', cssCodeSplit: false } : {}),
    // Aumenta um pouco o limite para evitar warnings desnecessários
    chunkSizeWarningLimit: 600,
  },
})

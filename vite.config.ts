import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Identidade deste build: muda a cada publicação. Vai para o código
 * (__OVION_BUILD__), para dist/version.json e para o nome do cache do
 * service worker. Ao abrir, o app compara a sua com a do servidor e, se
 * mudou, limpa o cache e recarrega (src/plataforma/atualizacao.ts).
 */
const BUILD = Date.now().toString(36)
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
        JSON.stringify({ version: VERSAO, build: BUILD, forceUpdate: true }, null, 2) + '\n')
    },
  }
}

/**
 * Cor do sistema: troca as cores de destaque escritas à mão no CSS por
 * variáveis (`var(--saimo-acento, #4fe3d0)`). As variáveis têm um valor só,
 * fixo, definido em `src/index.css` (:root): o gradiente violeta do Ovion.
 * A pessoa não escolhe cor. A página de apresentação (landing) tem paleta
 * própria e fica de fora.
 */
function temaCss() {
  const HEX: Record<string, string> = {
    '#4fe3d0': '--saimo-acento',
    '#4ff3e0': '--saimo-acento',
    '#2dd4bf': '--saimo-acento',
    '#5eead4': '--saimo-acento',
    '#06b6d4': '--saimo-acento',
    '#a35cf0': '--saimo-roxo',
    '#8b5cf6': '--saimo-roxo',
    '#a855f7': '--saimo-roxo',
    '#a78bfa': '--saimo-roxo-claro',
    '#c4b5fd': '--saimo-roxo-claro',
    '#7c3aed': '--saimo-roxo-escuro',
    '#6d28d9': '--saimo-roxo-escuro',
    '#0a0a0a': '--saimo-fundo',
    '#070709': '--saimo-fundo',
  }
  const RGB: [RegExp, string, string][] = [
    [/\b(rgba?)\(\s*79\s*,\s*227\s*,\s*208\s*(,\s*[\d.]+\s*)?\)/gi, '--saimo-acento-rgb', '79, 227, 208'],
    [/\b(rgba?)\(\s*139\s*,\s*92\s*,\s*246\s*(,\s*[\d.]+\s*)?\)/gi, '--saimo-roxo-rgb', '139, 92, 246'],
    [/\b(rgba?)\(\s*168\s*,\s*85\s*,\s*247\s*(,\s*[\d.]+\s*)?\)/gi, '--saimo-roxo-rgb', '139, 92, 246'],
    [/\b(rgba?)\(\s*79\s*,\s*243\s*,\s*224\s*(,\s*[\d.]+\s*)?\)/gi, '--saimo-acento-rgb', '79, 227, 208'],
    [/\b(rgba?)\(\s*163\s*,\s*92\s*,\s*240\s*(,\s*[\d.]+\s*)?\)/gi, '--saimo-roxo-rgb', '139, 92, 246'],
  ]
  return {
    postcssPlugin: 'saimo-tema',
    Declaration(decl: { value: string; source?: { input?: { file?: string } } }) {
      const arquivo = decl.source?.input?.file ?? ''
      if (arquivo.includes('/landing/') || decl.value.includes('--saimo-')) return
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

// https://vite.dev/config/
// Pacote das TVs Samsung/LG (`vite build --mode tv`): um arquivo comum (IIFE, sem
// módulos ES, que o webOS bloqueia quando a página vem de file://) mais o CSS, para o
// carregador de tv/ injetar como <script>/<link> clássicos.
const configTv = defineConfig({
  base: './',
  plugins: [react()],
  css: { postcss: { plugins: [temaCss()] } },
  worker: { format: 'iife' },
  define: { 'process.env.NODE_ENV': JSON.stringify('production'), 'import.meta.env.VITE_TV': '"1"', __OVION_BUILD__: JSON.stringify(BUILD) },
  build: {
    outDir: 'dist-tv',
    target: 'chrome68',
    cssTarget: 'chrome61',
    minify: 'oxc',
    sourcemap: false,
    lib: { entry: 'src/entrada-tv.ts', name: 'SaimoTV', formats: ['iife'], fileName: () => 'saimo.js', cssFileName: 'saimo' },
    chunkSizeWarningLimit: 4000,
    copyPublicDir: false,
  },
})

export default defineConfig(({ mode }) => mode === 'tv' ? configTv : {
  base: '/',
  plugins: [react(), versaoDoBuild()],
  define: { __OVION_BUILD__: JSON.stringify(BUILD) },
  css: { postcss: { plugins: [temaCss()] } },
  build: {
    target: 'chrome68',
    cssTarget: 'chrome61',
    // Nunca publicar mapas de código (.map): eles devolvem o código-fonte original.
    sourcemap: false,
    minify: true,
    rollupOptions: {
      output: {
        // Só o React fica num pedaço fixo (muda pouco, fica em cache). O resto
        // segue o lazy() das telas: antes os players e o catálogo eram presos em
        // pedaços manuais, que puxavam junto o código comum ao resto do app, e o
        // primeiro acesso baixava o player inteiro (hls.js, mpegts.js) sem
        // ninguém ter dado play.
        manualChunks(id) {
          if (id.includes('node_modules') && (id.includes('/react-dom/') || id.includes('/react-router') || id.includes('/react/') || id.includes('/scheduler/'))) {
            return 'vendor-react';
          }
        },
      },
    },
    // Aumenta um pouco o limite para evitar warnings desnecessários
    chunkSizeWarningLimit: 600,
  },
})

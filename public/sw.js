/*
 * Service worker do site: guarda a casca do app (HTML, o código de todas as
 * telas, CSS, avatares e ícones) para ele abrir na hora e abrir mesmo sem
 * internet (modo offline), e para poder ser instalado como app.
 *
 * Nada de vídeo, playlist, catálogo ou API: esses sempre vêm da rede (uma
 * lista de canais velha em cache seria pior que nenhuma). Sem internet, o app
 * abre e mostra o que já tinha guardado no aparelho, com o aviso de offline.
 */
// Trocados no build (vite.config.ts): cada publicação ganha um cache novo (o de
// antes é apagado ao ativar) e a lista dos arquivos daquele build.
const CACHE = 'saimo-casca-__OVION_BUILD__';
const CASCA = ['/', '/index.html', '/manifest.webmanifest', '/favicon.png'];
const ARQUIVOS = '__OVION_ARQUIVOS__';
/** Internet ruim: depois disso, a página sai do cache em vez de ficar esperando. */
const ESPERA_DA_PAGINA_MS = 4000;

self.addEventListener('install', (e) => {
  const lista = [...CASCA, ...(Array.isArray(ARQUIVOS) ? ARQUIVOS : [])];
  e.waitUntil(
    caches.open(CACHE)
      // Um por um: se algum falhar, os outros continuam guardados.
      .then((c) => Promise.allSettled(lista.map((u) => c.add(new Request(u, { cache: 'reload' })))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Fonte do app (Google Fonts): guardada na primeira vez, para o texto ficar igual sem internet.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(
      caches.match(req).then((achado) => achado || fetch(req).then((r) => {
        if (r.ok || r.type === 'opaque') { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); }
        return r;
      })),
    );
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/v1/')) return;

  // Página: rede primeiro (versão nova assim que publicada); sem internet, ou se
  // a rede demorar demais, abre a que está guardada.
  if (req.mode === 'navigate') {
    e.respondWith(paginaRedeOuCache(req));
    return;
  }

  // JS/CSS/ícones/avatares com nome fixo por build: o que estiver em cache vale.
  if (/\/assets\/|\/icons\/|\/avatares\/|\.(?:js|css|png|svg|woff2?)$/.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then((achado) => achado || fetch(req).then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); }
        return r;
      })),
    );
  }
});

function paginaRedeOuCache(req) {
  const daRede = fetch(req).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put('/index.html', copia)); }
    return r;
  });
  const guardada = () => caches.match('/index.html').then((r) => r || caches.match('/'));
  return new Promise((pronto) => {
    let feito = false;
    const usar = (r) => { if (!feito && r) { feito = true; pronto(r); } };
    const tempo = setTimeout(() => guardada().then(usar), ESPERA_DA_PAGINA_MS);
    daRede.then((r) => { clearTimeout(tempo); usar(r); })
      .catch(() => { clearTimeout(tempo); guardada().then((r) => { if (r) usar(r); else daRede.then(usar, () => usar(Response.error())); }); });
  });
}

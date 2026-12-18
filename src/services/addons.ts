import { ehKids } from '../perfis/kids';
/**
 * Serviço Web / Mode-TV de Addons (Protocolo Stremio) + Descoberta TMDB.
 *
 * - Começa 100% vazio (zero addons pré-instalados).
 * - Toda requisição vai direto do navegador/aparelho ao addon/TMDB (sem proxy Cloudflare).
 * - Sincroniza via `{ t: "dados", addons?, debrid? }` retrocompatível com Ovion Connect.
 */

import { useSyncExternalStore } from 'react';
import type { MovieSource } from '../types/movie';
import type { ItemDestaque } from './vodService';

export interface AddonItemDestaque extends ItemDestaque {
  tmdbId?: number;
  imdbId?: string;
  addonMetaId?: string;
  addonId?: string;
  sinopse?: string;
  nota?: number;
  fundo?: string;
}
import {
  SAIMO_ADDONS_KEY,
  addonSupportsResource,
  normalizeAddonUrl,
  parseStremioManifest,
  formatAddonStreamLabel,
  inspectAddonStreamWebCompat,
  type AddonRecord,
  type DadosSyncPayload,
  type StremioMeta,
  type StremioMetaPreview,
} from '../utils/addonProtocol';
import {
  applyConnectDadosPayload,
  discoverTmdbPopular,
  exportConnectDadosPayload,
  fetchAddonCatalog,
  fetchMetaFromAddons,
  fetchStreamsFromAddons,
  fetchSubtitlesFromAddons,
  fetchTmdbSeasonEpisodes,
  fetchTmdbSeriesSeasonsCount,
  installAddonRecordFromUrl,
  loadAddonsFromStorage,
  resolveImdbToTmdb,
  resolveTmdbToImdb,
  saveAddonsToStorage,
  anotarAddonRemovido,
  searchAddonsCatalogs,
  searchTmdbMulti,
  testAddonRecord,
  type AddonInstallResult,
  type AddonStreamEntry,
  type AddonSubtitleEntry,
  type AddonTestResult,
  type TmdbDiscoveryItem,
  type TmdbDiscoveryRail,
} from '../utils/addonClient';
import { hasEnabledDebrid, refreshDebridFromStorage } from './debrid';
import { addonBloqueado, streamDeTorrent } from '../utils/addonBloqueio';

export type {
  AddonRecord,
  AddonInstallResult,
  AddonTestResult,
  AddonStreamEntry,
  AddonSubtitleEntry,
  TmdbDiscoveryItem,
  TmdbDiscoveryRail,
  DadosSyncPayload,
  StremioMeta,
  StremioMetaPreview,
};

export {
  discoverTmdbPopular,
  exportConnectDadosPayload,
  fetchAddonCatalog,
  fetchMetaFromAddons,
  fetchStreamsFromAddons,
  fetchSubtitlesFromAddons,
  fetchTmdbSeasonEpisodes,
  fetchTmdbSeriesSeasonsCount,
  resolveImdbToTmdb,
  resolveTmdbToImdb,
  searchAddonsCatalogs,
  searchTmdbMulti,
};

const EVENTO_ADDONS = 'saimo-addons-mudou';
let snapshotAddons: AddonRecord[] = loadAddonsFromStorage();

function emitirMudancaAddons(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EVENTO_ADDONS));
  }
}

function atualizarSnapshot(lista: AddonRecord[]): void {
  snapshotAddons = lista;
  saveAddonsToStorage(lista);
  emitirMudancaAddons();
}

export function getAddons(): AddonRecord[] {
  return snapshotAddons;
}

/* ───────────── addons do super admin ─────────────
 * O super admin liga addons no painel (aba Addons) e todos os clientes passam a usá-los:
 * fontes, legendas, fichas, busca e fileiras de catálogo. Eles somam aos que a pessoa
 * instalou, ficam guardados neste aparelho (para abrir sem esperar) e não sincronizam.
 */
const CHAVE_ADMIN = 'ovion-addons-admin-v1';
const RENOVAR_ADMIN_MS = 15 * 60_000;
let addonsDoAdmin: AddonRecord[] = lerAdminDoCache();
let adminPedidoEm = 0;

function montarDoAdmin(lista: unknown): AddonRecord[] {
  if (!Array.isArray(lista)) return [];
  const out: AddonRecord[] = [];
  lista.forEach((bruto, i) => {
    const item = bruto as { url?: unknown; manifest?: unknown } | null;
    if (!item || typeof item.url !== 'string') return;
    const norm = normalizeAddonUrl(item.url);
    const parsed = parseStremioManifest(item.manifest);
    if (!norm.ok || !norm.baseUrl || !norm.manifestUrl || !parsed.ok || !parsed.manifest) return;
    out.push({
      id: 'ovion-admin:' + parsed.manifest.id,
      baseUrl: norm.baseUrl,
      manifestUrl: norm.manifestUrl,
      queryString: norm.queryString || '',
      manifest: parsed.manifest,
      enabled: true,
      addedAt: 0,
      order: i,
      doAdmin: true,
    });
  });
  return out;
}

function lerAdminDoCache(): AddonRecord[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CHAVE_ADMIN) : null;
    return raw ? montarDoAdmin(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

function trocarAddonsDoAdmin(lista: unknown): void {
  const novos = montarDoAdmin(lista);
  const antes = JSON.stringify(addonsDoAdmin.map((a) => [a.manifestUrl, a.manifest.version]));
  const depois = JSON.stringify(novos.map((a) => [a.manifestUrl, a.manifest.version]));
  try {
    if (novos.length) localStorage.setItem(CHAVE_ADMIN, JSON.stringify(lista));
    else localStorage.removeItem(CHAVE_ADMIN);
  } catch { /* sem espaço: fica só na memória */ }
  if (antes === depois) return;
  addonsDoAdmin = novos;
  emitirMudancaAddons();
}

/** Pede ao servidor os addons do super admin (no máximo a cada 15 min, salvo `forcar`). */
export async function atualizarAddonsDoAdmin(forcar = false): Promise<void> {
  if (!forcar && Date.now() - adminPedidoEm < RENOVAR_ADMIN_MS) return;
  adminPedidoEm = Date.now();
  try {
    const { chamarConta, estadoConta } = await import('../conta/conta');
    if (!estadoConta().token) { trocarAddonsDoAdmin([]); return; }
    const r = await chamarConta<{ addons?: unknown }>('GET', '/v1/addons');
    trocarAddonsDoAdmin(r && r.addons);
  } catch {
    /* servidor fora do ar: continua com os guardados */
  }
}

let adminIniciado = false;
/** Começa a acompanhar os addons do super admin (chamado uma vez pelo App). */
export function iniciarAddonsDoAdmin(): void {
  if (adminIniciado || typeof window === 'undefined') return;
  adminIniciado = true;
  void atualizarAddonsDoAdmin(true);
  void import('../conta/conta').then(({ aoMudarConta }) => {
    let tokenAntes: string | null | undefined;
    aoMudarConta((e) => {
      const token = e.token;
      if (token === tokenAntes) return;
      tokenAntes = token;
      void atualizarAddonsDoAdmin(true);
    });
  }).catch(() => {});
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void atualizarAddonsDoAdmin();
  });
}

export function getAddonsDoAdmin(): AddonRecord[] {
  return addonsDoAdmin;
}

let ativosCache: { kids: boolean; meus: AddonRecord[]; admin: AddonRecord[]; lista: AddonRecord[] } | null = null;

/**
 * Os addons em uso: os do super admin e os que a pessoa ligou, sem repetir e sem os de
 * torrent/pirataria. Perfil Kids: addons não têm classificação indicativa, então ficam desligados lá.
 */
export function getEnabledAddons(): AddonRecord[] {
  const kids = ehKids();
  if (ativosCache && ativosCache.kids === kids && ativosCache.meus === snapshotAddons && ativosCache.admin === addonsDoAdmin) {
    return ativosCache.lista;
  }
  const lista: AddonRecord[] = [];
  if (!kids) {
    const vistos = new Set<string>();
    for (const a of [...addonsDoAdmin, ...snapshotAddons.filter((x) => x.enabled)]) {
      const chave = a.manifest.id + '|' + a.baseUrl;
      if (vistos.has(chave) || addonBloqueado(a)) continue;
      vistos.add(chave);
      lista.push(a);
    }
  }
  ativosCache = { kids, meus: snapshotAddons, admin: addonsDoAdmin, lista };
  return lista;
}

export function hasEnabledStreamAddons(): boolean {
  return getEnabledAddons().some((a) => addonSupportsResource(a, 'stream'));
}

/** Há addon do super admin com fileiras de catálogo (somam às do Ovion). */
export function useTemCatalogoDoAdmin(): boolean {
  return useSyncExternalStore(aoMudarAddons, temCatalogoDoAdmin, temCatalogoDoAdmin);
}
function temCatalogoDoAdmin(): boolean {
  return !ehKids() && addonsDoAdmin.some((a) => !addonBloqueado(a) && addonSupportsResource(a, 'catalog') && (a.manifest.catalogs || []).length > 0);
}

/** Para a busca: os addons ligados que sabem procurar. */
export function addonsParaBusca(meus: AddonRecord[]): AddonRecord[] {
  if (ehKids()) return [];
  const ids = new Set(meus.filter((a) => a.enabled).map((a) => a.manifest.id + '|' + a.baseUrl));
  return [...meus.filter((a) => a.enabled), ...addonsDoAdmin.filter((a) => !ids.has(a.manifest.id + '|' + a.baseUrl))]
    .filter((a) => !addonBloqueado(a));
}

export function aoMudarAddons(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === SAIMO_ADDONS_KEY) {
      snapshotAddons = loadAddonsFromStorage();
      cb();
    }
  };
  window.addEventListener(EVENTO_ADDONS, cb);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENTO_ADDONS, cb);
    window.removeEventListener('storage', onStorage);
  };
}

export function useAddons(): AddonRecord[] {
  return useSyncExternalStore(aoMudarAddons, getAddons, getAddons);
}

/** A pessoa instalou e ligou algum addon (os do super admin não contam: eles só somam). */
export function useTemAddons(): boolean {
  const addons = useAddons();
  return !ehKids() && addons.some((a) => a.enabled && !addonBloqueado(a));
}

export async function installAddonFromUrl(rawUrl: string): Promise<AddonInstallResult> {
  const { result, nextAddons } = await installAddonRecordFromUrl(rawUrl, snapshotAddons);
  if (result.ok) {
    snapshotAddons = nextAddons;
    emitirMudancaAddons();
  }
  return result;
}

export function toggleAddon(id: string): void {
  const next = snapshotAddons.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a));
  atualizarSnapshot(next);
}

export function removeAddon(id: string): void {
  const saindo = snapshotAddons.find((a) => a.id === id);
  if (saindo) anotarAddonRemovido(saindo);
  const next = snapshotAddons.filter((a) => a.id !== id).map((a, idx) => ({ ...a, order: idx }));
  atualizarSnapshot(next);
}

export function testAddon(addon: AddonRecord): Promise<AddonTestResult> {
  return testAddonRecord(addon);
}

/** Aplica payload `{ t: "dados", addons?, debrid? }` recebido via Ovion Connect ou importação manual. */
export function aplicarDadosConnect(dados: unknown): { addonsUpdated: number; debridUpdated: number } {
  const res = applyConnectDadosPayload(dados, () => {
    // Chegou (já com o manifesto buscado) um add-on que veio só com o endereço.
    snapshotAddons = loadAddonsFromStorage();
    emitirMudancaAddons();
  });
  if (res.addonsUpdated > 0) {
    snapshotAddons = res.addons;
    emitirMudancaAddons();
  }
  if (res.debridUpdated > 0) {
    refreshDebridFromStorage();
  }
  return { addonsUpdated: res.addonsUpdated, debridUpdated: res.debridUpdated };
}

/** Constrói URL sintética estável para fontes `infoHash` resolvidas sob demanda pelo Debrid. */
export function makeDebridPendingUrl(infoHash: string, fileIdx?: number): string {
  const clean = (infoHash || '').trim().toLowerCase();
  return 'addon-debrid://' + clean + (typeof fileIdx === 'number' ? '/' + fileIdx : '');
}

export function isDebridPendingUrl(url: string): boolean {
  return Boolean(url && url.indexOf('addon-debrid://') === 0);
}

/**
 * Fonte de addon com cara de conteúdo adulto (nome, título, descrição ou nome do
 * arquivo). Addons de torrent devolvem arquivos falsos com o nome de filmes
 * recentes, às vezes pornografia: essas fontes não aparecem.
 */
const ADULTO = /(\bxxx\b|\bporn|pornô|\bhentai\b|onlyfans|brazzers|bangbros|naughty ?america|reality ?kings|\bblacked\b|\btushy\b|xvideos|xhamster|pornhub|\berotic|\berótic|sexo expl[ií]cito|\bnsfw\b|\b18\+)/i;
export function fonteAdulta(s: { name?: string; title?: string; description?: string; url?: string; behaviorHints?: unknown }): boolean {
  const dicas = (s.behaviorHints && typeof s.behaviorHints === 'object') ? JSON.stringify(s.behaviorHints) : '';
  return ADULTO.test([s.name, s.title, s.description, s.url, dicas].filter(Boolean).join(' '));
}

export function mapAddonStreamsToMovieSources(entries: AddonStreamEntry[]): MovieSource[] {
  const hasDebrid = hasEnabledDebrid();
  const pageIsHttps = typeof window !== 'undefined' && window.location && window.location.protocol === 'https:';
  const mapped: MovieSource[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const s = entry.stream;
    if (!s) continue;
    if (fonteAdulta(s)) continue;
    // Torrent e pirataria ficam fora do Ovion (src/utils/addonBloqueio.ts).
    if (streamDeTorrent(s) || addonBloqueado(entry.addon)) continue;

    const url = s.url && s.url.trim() ? s.url.trim() : s.infoHash ? makeDebridPendingUrl(s.infoHash, s.fileIdx) : '';
    if (!url) continue;

    const compat = inspectAddonStreamWebCompat(s, hasDebrid, pageIsHttps);
    const { rotulo, detalhe } = formatAddonStreamLabel(s, entry.addon.manifest.name);
    const joined = ((s.name || '') + ' ' + (s.title || '') + ' ' + (s.description || '')).toLowerCase();
    const versao = /\b(dub|dublado|pt-br|portugu[eê]s)\b/.test(joined) ? 'dub' : /\b(leg|sub)\b/.test(joined) ? 'leg' : undefined;

    mapped.push({
      url,
      versao,
      rotulo,
      detalhe,
      addonId: entry.addon.id,
      addonName: entry.addon.manifest.name,
      infoHash: s.infoHash,
      fileIdx: s.fileIdx,
      trackers: s.sources,
      behaviorHints: s.behaviorHints,
      subtitles: s.subtitles,
      webAviso: compat.badge,
      webReproduzivel: compat.playable,
    });
  }

  // Prioridade: reproduzível direto HTTPS > Debrid pronto > nativo/CORS > requer Debrid
  return mapped.sort((a, b) => {
    const score = (x: MovieSource) => {
      if (x.webReproduzivel && !x.infoHash) return 0;
      if (x.webReproduzivel && x.infoHash) return 1;
      if (!x.webReproduzivel && x.webAviso !== 'Requer Debrid') return 2;
      return 3;
    };
    return score(a) - score(b);
  });
}

/** Constrói candidatos de ID no protocolo Stremio e busca streams nos addons ativos. */
export async function resolveAddonStreamsForTitle(params: {
  tmdbId?: number;
  imdbId?: string;
  addonMetaId?: string;
  isSeries: boolean;
  season?: number;
  episode?: number;
}): Promise<{ sources: MovieSource[]; imdbId?: string }> {
  const addons = getEnabledAddons().filter((a) => addonSupportsResource(a, 'stream'));
  if (addons.length === 0) return { sources: [], imdbId: params.imdbId };

  let imdbId = params.imdbId;
  if (!imdbId && params.tmdbId) {
    imdbId = (await resolveTmdbToImdb(params.tmdbId, params.isSeries)) || undefined;
  }

  const candidates: string[] = [];
  if (imdbId) candidates.push(imdbId);
  if (params.addonMetaId && candidates.indexOf(params.addonMetaId) === -1) candidates.push(params.addonMetaId);
  if (params.tmdbId) {
    const tmdbStr = 'tmdb:' + params.tmdbId;
    if (candidates.indexOf(tmdbStr) === -1) candidates.push(tmdbStr);
  }

  if (candidates.length === 0) return { sources: [], imdbId };

  const rawEntries = await fetchStreamsFromAddons(
    addons,
    params.isSeries ? 'series' : 'movie',
    candidates,
    params.season,
    params.episode,
  );
  return {
    sources: mapAddonStreamsToMovieSources(rawEntries),
    imdbId,
  };
}

/** Converte um item TMDB ou StremioMetaPreview para o formato `ItemDestaque` usado no Ovion Web. */
export function discoveryToItemDestaque(item: TmdbDiscoveryItem): AddonItemDestaque {
  const firstChar = item.title.trim().charAt(0).toUpperCase();
  return {
    tipo: item.type === 'series' ? 's' : 'f',
    titulo: item.title,
    letra: /[A-Z]/.test(firstChar) ? firstChar : '#',
    ano: item.year || '',
    capa: item.poster || item.backdrop,
    tmdbId: item.tmdbId,
    imdbId: item.imdbId,
    sinopse: item.overview,
    nota: item.rating,
    fundo: item.backdrop,
  };
}

export function metaPreviewToItemDestaque(meta: StremioMetaPreview, addonId?: string): AddonItemDestaque {
  const isSeries = meta.type === 'series';
  const title = (meta.name || meta.id).trim();
  const firstChar = title.charAt(0).toUpperCase();
  const yearMatch = /\d{4}/.exec(String(meta.releaseInfo || meta.year || ''));
  const tmdbMatch = /^tmdb:(\d+)$/.exec(meta.id);
  const imdbMatch = /^(tt\d+)$/.exec(meta.id);

  return {
    tipo: isSeries ? 's' : 'f',
    titulo: title,
    letra: /[A-Z]/.test(firstChar) ? firstChar : '#',
    ano: yearMatch ? yearMatch[0] : '',
    capa: meta.poster || meta.background || '',
    tmdbId: tmdbMatch ? Number(tmdbMatch[1]) : undefined,
    imdbId: imdbMatch ? imdbMatch[1] : undefined,
    addonMetaId: meta.id,
    addonId,
    sinopse: meta.description,
    nota: meta.imdbRating ? Number(meta.imdbRating) : undefined,
    fundo: meta.background,
  };
}

/**
 * Carrega trilhos dos catálogos declarados pelos addons instalados (`resource: catalog`).
 * Os catálogos são escolhidos em rodízio entre os addons (um de cada, depois o segundo de
 * cada...), para um addon com muitos catálogos (Cinemeta, TMDB) não ocupar todas as fileiras.
 */
export async function loadAddonCatalogRails(
  maxCatalogs = 16,
): Promise<Array<{ id: string; titulo: string; itens: AddonItemDestaque[]; type: string }>> {
  const addons = getEnabledAddons();
  const porAddon: Array<Array<{ addon: AddonRecord; type: string; id: string; titulo: string }>> = [];

  for (let i = 0; i < addons.length; i++) {
    const a = addons[i];
    if (!addonSupportsResource(a, 'catalog')) continue;
    const fila: Array<{ addon: AddonRecord; type: string; id: string; titulo: string }> = [];
    const catalogs = a.manifest.catalogs || [];
    for (let c = 0; c < catalogs.length; c++) {
      const cat = catalogs[c];
      if (!cat || !cat.type || !cat.id) continue;
      const hasRequiredExtra = Array.isArray(cat.extra) && cat.extra.some((ex) => Boolean(ex && ex.isRequired));
      if (hasRequiredExtra) continue;
      fila.push({
        addon: a,
        type: cat.type,
        id: cat.id,
        titulo: (a.manifest.name ? a.manifest.name + ' · ' : '') + (cat.name || cat.id),
      });
    }
    if (fila.length) porAddon.push(fila);
  }

  const requests: Array<{ addon: AddonRecord; type: string; id: string; titulo: string }> = [];
  for (let rodada = 0; requests.length < maxCatalogs; rodada++) {
    let algum = false;
    for (const fila of porAddon) {
      if (rodada < fila.length) {
        algum = true;
        requests.push(fila[rodada]);
        if (requests.length >= maxCatalogs) break;
      }
    }
    if (!algum) break;
  }

  if (requests.length === 0) return [];
  const fetched = await Promise.all(
    requests.map(async (req) => {
      const metas = await fetchAddonCatalog(req.addon, req.type, req.id);
      const itens = metas
        .filter((m) => Boolean(m && m.name && (m.poster || m.background)))
        .slice(0, 30)
        .map((m) => metaPreviewToItemDestaque(m, req.addon.id));
      return {
        id: req.addon.id + ':' + req.type + ':' + req.id,
        titulo: req.titulo,
        type: req.type,
        itens,
      };
    }),
  );
  return fetched.filter((r) => r.itens.length > 0);
}

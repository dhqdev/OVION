/**
 * Sugestões do perfil: títulos do acervo escolhidos a partir do que o perfil
 * assistiu (Continuar assistindo e concluídos), curtiu (gostei, amei) e pôs na
 * Minha lista. Tudo isso já é do perfil e viaja com a conta (conta/site.ts),
 * então as sugestões são as mesmas no celular, no computador e na TV.
 *
 * Cada título de partida ("semente") pede ao TMDB as recomendações e os
 * parecidos dele (populares.ts `parecidosCom`, casados com o acervo). Um
 * título sugerido por várias sementes sobe; o que já foi visto, já está na
 * lista ou foi marcado "não é pra mim" sai.
 *
 * O resultado fica guardado por perfil (`ovion-sugestoes-v1`, em DO_PERFIL):
 * a aba abre na hora com o da última vez e troca quando o novo chega.
 */
import { acervoNoServidor } from './acervoTv';
import { curtidos, lerCurtidas } from '../perfis/curtidas';
import { lista as listaAndamento } from './continuar';
import { lista as listaFavoritos } from './vodFavoritos';
import { generos as lerGeneros, idDaFicha, type ItemDestaque } from './vodService';
import { melhorMatch } from './tmdbService';
import { parecidosCom, type ItemPopular } from './populares';

const CHAVE = 'ovion-sugestoes-v1';
const CHAVE_ASSISTIDOS = 'saimo-assistidos';
/** Quantas sementes pedem recomendações (cada uma são 3 pedidos ao TMDB). */
const MAX_SEMENTES = 8;

export type Motivo = 'amou' | 'curtiu' | 'assistiu' | 'lista';

export interface Semente {
  tipo: string;
  titulo: string;
  ano: string;
  motivo: Motivo;
  peso: number;
  quando: number;
  tmdbId?: number;
}

export interface FileiraSugestao {
  /** De onde veio: "Porque você assistiu X". */
  titulo: string;
  itens: ItemPopular[];
}

export interface Sugestoes {
  /** A assinatura das sementes: muda quando o perfil assiste, curte ou marca algo. */
  de: string;
  em: number;
  /** As melhores, juntando todas as sementes. */
  principais: ItemPopular[];
  /** Uma fileira por semente. */
  fileiras: FileiraSugestao[];
}

const norm = (t: string) => t.trim().toLowerCase();
export const chaveTitulo = (tipo: string, titulo: string) => `${tipo === 'f' ? 'f' : 's'}|${norm(titulo)}`;

/** O que já foi concluído (filmes e séries com algum episódio no fim). */
function concluidos(): { titulo: string; serie: boolean; quando: number }[] {
  try {
    const d = JSON.parse(localStorage.getItem(CHAVE_ASSISTIDOS) || '{}') as { itens?: Record<string, { t: string; s: boolean; q: number; m?: boolean }> };
    const porTitulo = new Map<string, { titulo: string; serie: boolean; quando: number }>();
    for (const c of Object.values(d.itens ?? {})) {
      if (!c?.t) continue;
      const k = chaveTitulo(c.s ? 's' : 'f', c.t);
      const antes = porTitulo.get(k);
      if (!antes || antes.quando < (c.q || 0)) porTitulo.set(k, { titulo: c.t, serie: !!c.s, quando: c.q || 0 });
    }
    return [...porTitulo.values()];
  } catch { return []; }
}

/** Os títulos de partida, do mais forte ao mais fraco. */
export function sementes(): Semente[] {
  const mapa = new Map<string, Semente>();
  const somar = (s: Semente) => {
    const k = chaveTitulo(s.tipo, s.titulo);
    const antes = mapa.get(k);
    if (!antes) { mapa.set(k, s); return; }
    // O mesmo título por dois caminhos: soma o peso e fica o motivo mais forte.
    const forte = s.peso > antes.peso ? s : antes;
    mapa.set(k, { ...forte, peso: antes.peso + s.peso, quando: Math.max(antes.quando, s.quando), tmdbId: antes.tmdbId ?? s.tmdbId });
  };
  for (const c of curtidos()) {
    somar({ tipo: c.tipo, titulo: c.titulo, ano: c.ano, motivo: c.nota === 'amei' ? 'amou' : 'curtiu', peso: c.nota === 'amei' ? 4 : 3, quando: c.em });
  }
  for (const a of listaAndamento()) {
    // Novelinhas não estão no TMDB.
    if (a.origem.tipo === 'n') continue;
    const tmdbId = Number((a.origem as { tmdbId?: number | string }).tmdbId) || undefined;
    somar({ tipo: a.origem.tipo, titulo: a.origem.titulo, ano: a.origem.ano || '', motivo: 'assistiu', peso: 1.5 + Math.min(1, a.fracao || 0), quando: a.quando || 0, tmdbId });
  }
  for (const c of concluidos()) {
    somar({ tipo: c.serie ? 's' : 'f', titulo: c.titulo, ano: '', motivo: 'assistiu', peso: 2.5, quando: c.quando });
  }
  const favoritos = listaFavoritos();
  favoritos.forEach((f, n) => {
    const tmdbId = Number((f as { tmdbId?: number | string }).tmdbId) || undefined;
    // A lista não guarda quando: a ordem dela (o último marcado vem primeiro) faz as vezes.
    somar({ tipo: f.tipo, titulo: f.titulo, ano: f.ano || '', motivo: 'lista', peso: 1.2, quando: Date.now() - (n + 1) * 36e5 * 24, tmdbId });
  });
  // "Não é pra mim" nunca vira semente.
  const nao = new Set(lerCurtidas().filter((c) => c.nota === 'nao').map((c) => chaveTitulo(c.tipo, c.titulo)));
  const agora = Date.now();
  return [...mapa.values()]
    .filter((s) => !nao.has(chaveTitulo(s.tipo, s.titulo)))
    // O recente pesa mais: uma semana atrás vale ~70%, um mês ~35%.
    .map((s) => ({ s, nota: s.peso * (0.3 + 0.7 * Math.exp(-Math.max(0, agora - s.quando) / (20 * 864e5))) }))
    .sort((a, b) => b.nota - a.nota)
    .map(({ s }) => s);
}

/** Assinatura curta das sementes que contam (para saber se o guardado ainda vale). */
export function assinaturaDasSementes(lista: Semente[] = sementes()): string {
  return lista.slice(0, MAX_SEMENTES).map((s) => `${s.motivo}:${chaveTitulo(s.tipo, s.titulo)}`).join(',');
}

/** Os títulos que não devem ser sugeridos: já vistos, na lista, "não é pra mim". */
export function jaConhecidos(): Set<string> {
  const k = new Set<string>();
  for (const a of listaAndamento()) k.add(chaveTitulo(a.origem.tipo, a.origem.titulo));
  for (const c of concluidos()) k.add(chaveTitulo(c.serie ? 's' : 'f', c.titulo));
  for (const f of listaFavoritos()) k.add(chaveTitulo(f.tipo, f.titulo));
  for (const c of lerCurtidas()) if (c.nota) k.add(chaveTitulo(c.tipo, c.titulo));
  return k;
}

const idsPorNome = new Map<string, Promise<number | null>>();
async function idDe(s: Semente, g: Awaited<ReturnType<typeof lerGeneros>> | null): Promise<number | null> {
  if (s.tmdbId) return s.tmdbId;
  const serie = s.tipo !== 'f';
  const daFicha = g ? idDaFicha(g, s.titulo, serie) : null;
  if (daFicha) return daFicha;
  const k = chaveTitulo(s.tipo, s.titulo);
  let p = idsPorNome.get(k);
  if (!p) {
    p = melhorMatch(s.titulo, serie ? 'tv' : 'movie').then((m) => m?.resultado?.id ?? null).catch(() => null);
    idsPorNome.set(k, p);
  }
  return p;
}

const semAno = (t: string) => t.replace(/\s*\(\d{4}\)\s*$/, '');

function tituloDaFileira(s: Semente): string {
  const nome = semAno(s.titulo);
  if (s.motivo === 'amou') return `Porque você amou ${nome}`;
  if (s.motivo === 'curtiu') return `Porque você curtiu ${nome}`;
  if (s.motivo === 'lista') return `Porque ${nome} está na sua lista`;
  return `Porque você assistiu ${nome}`;
}

/** O que ficou guardado da última vez (deste perfil). */
export function sugestoesGuardadas(): Sugestoes | null {
  try {
    const s = JSON.parse(localStorage.getItem(CHAVE) || 'null') as Sugestoes | null;
    return s && Array.isArray(s.principais) && Array.isArray(s.fileiras) ? s : null;
  } catch { return null; }
}

/** Monta as sugestões do perfil ativo (e guarda). */
export async function montarSugestoes(opcoes: { comAcervo: boolean; chaveAcervo: string }): Promise<Sugestoes> {
  const todas = sementes();
  const de = assinaturaDasSementes(todas);
  const escolhidas = todas.slice(0, MAX_SEMENTES);
  // Na TV o arquivo de gêneros (3 MB) não é lido: o título sai da busca do TMDB.
  const g = opcoes.comAcervo && !acervoNoServidor() ? await lerGeneros().catch(() => null) : null;
  const porSemente = await Promise.all(escolhidas.map(async (s) => {
    const id = await idDe(s, g);
    if (!id) return { s, itens: [] as ItemPopular[] };
    const itens = await parecidosCom(id, s.tipo !== 'f', opcoes).catch(() => [] as ItemPopular[]);
    return { s, itens };
  }));

  const conhecidos = jaConhecidos();
  const pontos = new Map<string, { item: ItemPopular; nota: number }>();
  porSemente.forEach(({ itens }, n) => {
    // A semente mais forte vale mais; dentro dela, o começo da lista do TMDB vale mais.
    const pesoSemente = 1 / (1 + n * 0.25);
    itens.forEach((item, pos) => {
      const k = chaveTitulo(item.tipo, item.titulo);
      if (conhecidos.has(k)) return;
      const nota = pesoSemente * (1 / (1 + pos * 0.08)) + (item.nota ?? 0) * 0.01;
      const antes = pontos.get(k);
      // Sugerido por mais de um título que a pessoa gostou: sobe bastante.
      if (antes) antes.nota += nota * 1.4;
      else pontos.set(k, { item, nota });
    });
  });
  const principais = [...pontos.values()].sort((a, b) => b.nota - a.nota).map((p) => p.item).slice(0, 24);

  const naGrade = new Set(principais.slice(0, 12).map((i) => chaveTitulo(i.tipo, i.titulo)));
  const fileiras: FileiraSugestao[] = [];
  for (const { s, itens } of porSemente) {
    const novos = itens.filter((i) => !conhecidos.has(chaveTitulo(i.tipo, i.titulo)));
    // Os que já estão na grade do alto vão para o fim da fileira (não somem: a fileira é "deste título").
    const ordem = [...novos.filter((i) => !naGrade.has(chaveTitulo(i.tipo, i.titulo))), ...novos.filter((i) => naGrade.has(chaveTitulo(i.tipo, i.titulo)))];
    if (ordem.length >= 4) fileiras.push({ titulo: tituloDaFileira(s), itens: ordem.slice(0, 20) });
    if (fileiras.length >= 6) break;
  }

  const resultado: Sugestoes = { de, em: Date.now(), principais, fileiras };
  try { localStorage.setItem(CHAVE, JSON.stringify(resultado)); } catch { /* cheio: fica só na tela */ }
  return resultado;
}

/** Só o essencial de um sugerido, para a Minha lista (sem sinopse e imagem larga). */
export function paraFavorito(i: ItemPopular): ItemDestaque & { tmdbId?: number } {
  return { tipo: i.tipo, titulo: i.titulo, letra: i.letra, ano: i.ano, capa: i.capa, ...(i.tmdbId ? { tmdbId: i.tmdbId } : {}) };
}

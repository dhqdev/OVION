/**
 * Os filmes e as séries mais famosos do momento, para o Início.
 *
 * A fama vem do TMDB (em alta no dia e na semana, populares e aclamados), pelo
 * servidor do Ovion (/api/tmdb). Cada título é casado com o acervo: só entra o
 * que existe aqui e abre de verdade. O casamento usa o id do TMDB que o gerador
 * já resolveu (fichas.txt) e, para listas próprias, o nome e o ano.
 *
 * Sem acervo nenhum, mas com addons, os títulos vão direto do TMDB: os addons
 * acham as fontes pelo id.
 *
 * O resultado bruto do TMDB fica 3 horas no armazenamento (é o mesmo para todos
 * os perfis); o casamento com o acervo é refeito a cada visita, então o filtro
 * do perfil Kids vale sempre.
 */
import { tmdbFetch } from './tmdbApi';
import { generos, todos, type Achado, type ItemDestaque } from './vodService';
import type { Credito } from './tmdbService';
import { ehKids, idadeMaximaKids } from '../perfis/kids';
import { enderecoPadrao, linkFilmes } from './listas';
import { temVodDeListas } from './minhasListas';
import { CONTA_API, estadoConta } from '../conta/conta';
import { ehTv } from '../plataforma/tv';
import { idConfere, normalizarNome } from '../utils/casarTitulo';
import { noParceiro, reservasPermitidas } from './balancer';
import { getEnabledAddons } from './addons';

const IMG = 'https://image.tmdb.org/t/p/';
const CHAVE_CACHE = 'ovion-populares-v1';
const VALIDADE = 3 * 60 * 60 * 1000;

/** Um título do TMDB, já enxuto. */
interface Bruto {
  id: number;
  serie: boolean;
  titulo: string;
  original: string;
  ano: string;
  capa: string;
  fundo: string;
  sinopse: string;
  nota: number;
  generos: number[];
}

export interface ItemPopular extends ItemDestaque {
  tmdbId?: number;
  fundo?: string;
  sinopse?: string;
  nota?: number;
  /** Ids de gênero do TMDB (para o destaque preferir os gêneros favoritos do perfil). */
  generos?: number[];
}

export interface FilaPopular {
  id: string;
  titulo: string;
  itens: ItemPopular[];
  /** Fileira de ranking: os 10 primeiros com o número grande ao lado. */
  ranking?: boolean;
}

const LISTAS: { id: string; caminho: string; serie: boolean; paginas: number }[] = [
  { id: 'dia-f', caminho: 'trending/movie/day', serie: false, paginas: 2 },
  { id: 'dia-s', caminho: 'trending/tv/day', serie: true, paginas: 2 },
  { id: 'semana-f', caminho: 'trending/movie/week', serie: false, paginas: 3 },
  { id: 'semana-s', caminho: 'trending/tv/week', serie: true, paginas: 3 },
  { id: 'pop-f', caminho: 'movie/popular', serie: false, paginas: 5 },
  { id: 'pop-s', caminho: 'tv/popular', serie: true, paginas: 5 },
  { id: 'top-f', caminho: 'movie/top_rated', serie: false, paginas: 3 },
  { id: 'top-s', caminho: 'tv/top_rated', serie: true, paginas: 3 },
];

function enxugar(r: Record<string, unknown>, serie: boolean): Bruto | null {
  const id = Number(r.id);
  const titulo = String(r.title || r.name || '').trim();
  if (!id || !titulo) return null;
  const capa = typeof r.poster_path === 'string' && r.poster_path ? `${IMG}w342${r.poster_path}` : '';
  const fundo = typeof r.backdrop_path === 'string' && r.backdrop_path ? `${IMG}w1280${r.backdrop_path}` : '';
  if (!capa) return null;
  return {
    id,
    serie,
    titulo,
    original: String(r.original_title || r.original_name || '').trim(),
    ano: String(r.release_date || r.first_air_date || '').slice(0, 4),
    capa,
    fundo,
    sinopse: String(r.overview || ''),
    nota: Number(r.vote_average) || 0,
    generos: Array.isArray(r.genre_ids) ? (r.genre_ids as number[]) : [],
  };
}

async function pagina(caminho: string, serie: boolean, n: number): Promise<Bruto[]> {
  const sep = caminho.includes('?') ? '&' : '?';
  const res = await tmdbFetch(`${caminho}${sep}language=pt-BR&page=${n}`);
  if (!res.ok) return [];
  const dados = (await res.json()) as { results?: Record<string, unknown>[] };
  return (dados.results ?? []).map((r) => enxugar(r, serie)).filter((b): b is Bruto => !!b);
}

async function lista(caminho: string, serie: boolean, paginas: number): Promise<Bruto[]> {
  const todas = await Promise.all(
    Array.from({ length: paginas }, (_, i) => pagina(caminho, serie, i + 1).catch(() => [] as Bruto[])),
  );
  const vistos = new Set<number>();
  return todas.flat().filter((b) => (vistos.has(b.id) ? false : (vistos.add(b.id), true)));
}

let emVoo: Promise<Record<string, Bruto[]>> | null = null;

/**
 * Puxar para atualizar: esquece as listas do TMDB guardadas há mais de
 * `idadeMs`, para a próxima leitura pedir de novo. Puxões seguidos não
 * repetem o pedido (o servidor limita pedidos por IP).
 */
export function esquecerPopulares(idadeMs = 10 * 60 * 1000): void {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_CACHE) || 'null') as { em: number } | null;
    if (salvo && Date.now() - salvo.em > idadeMs) localStorage.removeItem(CHAVE_CACHE);
  } catch { /* ilegível: a leitura já pede de novo */ }
}

/**
 * Imagens das primeiras fileiras do Início (durante a intro, plataforma/preCarregar.ts):
 * as listas do TMDB já ficam guardadas e as primeiras imagens largas, baixadas.
 */
export async function imagensDasPrimeirasFileiras(porLista = 8): Promise<string[]> {
  const listas = await brutos();
  const ordem = ['semana-f', 'semana-s', 'pop-f', 'pop-s', 'top-f'];
  const capas = [...(listas['dia-f'] ?? []).slice(0, 10), ...(listas['dia-s'] ?? []).slice(0, 10)].map((b) => b.capa);
  const fundos = ordem.flatMap((id) => (listas[id] ?? []).slice(0, porLista)).map((b) => b.fundo).filter(Boolean);
  return [...fundos, ...capas];
}

/** As listas do TMDB, do armazenamento quando ainda valem. */
function brutos(): Promise<Record<string, Bruto[]>> {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_CACHE) || 'null') as { em: number; listas: Record<string, Bruto[]> } | null;
    if (salvo && Date.now() - salvo.em < VALIDADE && salvo.listas) return Promise.resolve(salvo.listas);
  } catch { /* ilegível: pede de novo */ }
  if (emVoo) return emVoo;
  emVoo = Promise.all(LISTAS.map(async (l) => [l.id, await lista(l.caminho, l.serie, l.paginas)] as const))
    .then((pares) => {
      const listas = Object.fromEntries(pares);
      if (pares.some(([, v]) => v.length)) {
        try { localStorage.setItem(CHAVE_CACHE, JSON.stringify({ em: Date.now(), listas })); } catch { /* cheio */ }
      }
      return listas;
    })
    .finally(() => { emVoo = null; });
  return emVoo;
}

export { normalizarNome };

/** Casa títulos do TMDB com o acervo (ou devolve null quando não há acervo). */
export interface Casador {
  casar(b: { id: number; serie: boolean; titulo: string; original?: string; ano: string }): Achado | null;
  /** Montado sem acervo nenhum (falhou ao baixar): as respostas dele não ficam guardadas. */
  vazio?: boolean;
}

let casadorEmVoo: Promise<Casador> | null = null;
let casadorDe = '';

export function criarCasador(chave: string): Promise<Casador> {
  if (casadorEmVoo && casadorDe === chave) return casadorEmVoo;
  casadorDe = chave;
  casadorEmVoo = (async () => {
    const [g, filmes, series] = await Promise.all([
      generos().catch(() => null),
      todos(false).catch(() => [] as Achado[]),
      todos(true).catch(() => [] as Achado[]),
    ]);
    const porTitulo = new Map<string, Achado>();
    const porNome = new Map<string, Achado[]>();
    for (const a of [...filmes, ...series]) {
      porTitulo.set(`${a.serie ? 's' : 'f'}|${a.titulo}`, a);
      const k = `${a.serie ? 's' : 'f'}|${normalizarNome(a.titulo)}`;
      const arr = porNome.get(k);
      if (arr) arr.push(a); else porNome.set(k, [a]);
    }
    const casador: Casador = {
      vazio: !filmes.length && !series.length,
      casar(b) {
        const m = b.serie ? 's' : 'f';
        const doId = g?.porId.get(b.serie ? -b.id : b.id);
        if (doId) {
          // O id das fichas só vale quando o nome também confere: um "Cara" do
          // acervo com o id de "Cara de Barro" abria o filme errado.
          const a = porTitulo.get(`${m}|${doId}`);
          if (a && idConfere(a, b)) return a;
        }
        for (const nome of [b.titulo, b.original]) {
          if (!nome) continue;
          const candidatos = porNome.get(`${m}|${normalizarNome(nome)}`);
          if (!candidatos?.length) continue;
          // Mesmo nome, anos diferentes (refilmagens): só aceita o do ano (±1) ou o único.
          const doAno = candidatos.find((a) => !a.ano || !b.ano || Math.abs(Number(a.ano) - Number(b.ano)) <= 1);
          if (doAno) return doAno;
          if (candidatos.length === 1 && !b.ano) return candidatos[0];
        }
        return null;
      },
    };
    return casador;
  })().then((c) => {
    // Sem acervo (falhou ao baixar): a próxima vez tenta de novo.
    if (c.vazio && casadorDe === chave) casadorEmVoo = null;
    return c;
  });
  return casadorEmVoo;
}

/**
 * O que o casador respondeu, guardado (dez/2026, TV LG antiga). Montar o casador lê o acervo
 * inteiro (índice de busca e fichas, 30 mil títulos) e normaliza cada nome: no computador
 * leva um instante, mas no processador de uma TV antiga são vários segundos com a tela
 * travada, a cada abertura. As listas do TMDB mudam pouco (ficam guardadas 3 h), então as
 * respostas para os mesmos títulos ficam guardadas também: abrindo de novo, o Início se
 * monta sem ler o acervo. Só um título novo (ainda sem resposta) faz montar o casador.
 */
const CHAVE_CASADOS = 'ovion-casados-v1';
const VALIDADE_CASADOS = 6 * 60 * 60 * 1000;
const MAX_CASADOS = 4000;
/** [título, letra, ano] do acervo, ou 0 para "não existe no acervo". */
type Casado = [string, string, string] | 0;
interface MemoCasados { de: string; em: number; r: Record<string, Casado> }
let memoCasados: MemoCasados | null = null;

const marcaDe = (b: { id: number; serie: boolean }) => `${b.serie ? 's' : 'f'}${b.id}`;

function lerCasados(de: string): MemoCasados {
  if (memoCasados?.de === de && Date.now() - memoCasados.em < VALIDADE_CASADOS) return memoCasados;
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_CASADOS) || 'null') as MemoCasados | null;
    if (salvo && salvo.de === de && Date.now() - salvo.em < VALIDADE_CASADOS && salvo.r) return (memoCasados = salvo);
  } catch { /* ilegível: monta de novo */ }
  return (memoCasados = { de, em: Date.now(), r: {} });
}

function gravarCasados(m: MemoCasados): void {
  try {
    const marcas = Object.keys(m.r);
    // Guarda os mais novos quando passa do limite (as respostas entram em ordem).
    if (marcas.length > MAX_CASADOS) for (const k of marcas.slice(0, marcas.length - MAX_CASADOS)) delete m.r[k];
    localStorage.setItem(CHAVE_CASADOS, JSON.stringify(m));
  } catch { /* cheio: só não fica guardado */ }
}

/** Pacote das TVs antigas (LG webOS 3–4, Samsung Tizen 3–4): processador fraco. */
const TV_ANTIGA = !!import.meta.env.LEGACY;

/**
 * Pergunta ao servidor quais destes títulos do TMDB existem no acervo (backend/ovion/rotas/acervo.py).
 * Só vale para o acervo padrão e sem Minhas listas com filmes (o servidor não as conhece).
 * No perfil Kids a idade vai junto, e o servidor só devolve o que é liberado.
 * null quando não dá (servidor fora, acervo trocado em Ajustes): quem chamou decide.
 */
async function casarNoServidor(titulos: Pick<Bruto, 'id' | 'serie' | 'titulo' | 'original' | 'ano'>[]): Promise<Record<string, Casado> | null> {
  const base = linkFilmes();
  if (!base || base !== enderecoPadrao('filmes') || temVodDeListas()) return null;
  const token = estadoConta().token;
  if (!token) return null;
  try {
    const r = await fetch(`${CONTA_API}/api/acervo/casar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({
        titulos: titulos.map((b) => ({ id: b.id, serie: b.serie, titulo: b.titulo, original: b.original, ano: b.ano })),
        ...(ehKids() ? { idade: idadeMaximaKids() } : {}),
      }),
    });
    if (!r.ok) return null;
    const dados = (await r.json()) as { r?: Record<string, Casado> };
    if (!dados.r) return null;
    return dados.r;
  } catch {
    return null;
  }
}

/** Dos trabalhos de um ator, os que existem no acervo, perguntando ao servidor (ficha do ator na TV). */
export async function casarCreditos(creditos: Credito[]): Promise<{ credito: Credito; titulo: string; letra: string; ano: string }[]> {
  const achados = creditos.length ? await casarNoServidor(creditos.slice(0, 300)) : null;
  if (!achados) return [];
  const vistos = new Set<string>();
  const out: { credito: Credito; titulo: string; letra: string; ano: string }[] = [];
  for (const c of creditos) {
    const a = achados[`${c.serie ? 's' : 'f'}${c.id}`];
    if (!a || vistos.has(`${c.serie}|${a[0]}`)) continue;
    vistos.add(`${c.serie}|${a[0]}`);
    out.push({ credito: c, titulo: a[0], letra: a[1], ano: a[2] });
  }
  return out;
}

/**
 * Um casador para estes títulos do TMDB: das respostas guardadas quando todos já têm uma;
 * senão monta o casador de verdade e guarda as respostas de todos eles.
 */
async function casadorPara(chave: string, titulos: Bruto[]): Promise<Casador> {
  const memo = lerCasados(`${chave}|${ehKids() ? `kids${idadeMaximaKids()}` : ''}`);
  const falta = titulos.filter((b) => !(marcaDe(b) in memo.r));
  let completo: Casador | null = null;
  // TV: quem casa é o servidor. Montar o casador aqui lê o acervo inteiro (4,5 MB, 40 mil
  // títulos), e a LG antiga ficava dezenas de segundos travada, sem responder ao controle.
  if (falta.length && ehTv()) {
    const doServidor = await casarNoServidor(falta);
    if (doServidor) {
      for (const b of falta) memo.r[marcaDe(b)] = doServidor[marcaDe(b)] ?? 0;
      gravarCasados(memo);
    } else if (TV_ANTIGA) {
      // Servidor fora: na TV antiga, melhor fileira vazia (os destaques do acervo continuam
      // no Início) do que a tela travada. Nada fica guardado: na próxima abertura tenta de novo.
      completo = { vazio: true, casar: () => null };
    }
  }
  if (falta.some((b) => !(marcaDe(b) in memo.r)) && !completo) {
    completo = await criarCasador(chave);
    // Sem acervo (falhou ao baixar), "não existe" seria mentira guardada: responde só desta vez.
    if (completo.vazio) return completo;
    for (const b of falta) {
      const a = completo.casar(b);
      memo.r[marcaDe(b)] = a ? [a.titulo, a.letra, a.ano] : 0;
    }
    gravarCasados(memo);
  }
  return {
    casar(b) {
      const v = memo.r[marcaDe(b)];
      if (v === undefined) return completo ? completo.casar(b) : null;
      if (!v) return null;
      const [titulo, letra, ano] = v;
      return { titulo, serie: b.serie, letra, ano, nomeCompleto: ano.trim() ? `${titulo} (${ano})` : titulo };
    },
  };
}

/** Quanto o Início espera a lista do player parceiro (depois ela fica guardada). */
const ESPERA_PARCEIRO_MS = 2500;
/** Sem lista nem addon, o parceiro é tudo o que há: vale esperar mais por ele. */
const ESPERA_SO_PARCEIRO_MS = 9000;

/** Sem lista nem addon, mas com os provedores parceiros: as fileiras mostram o que eles têm. */
function soParceiro(comAcervo: boolean, comAddons: boolean): boolean {
  return !comAcervo && !comAddons && !ehKids() && reservasPermitidas();
}

/**
 * Títulos fora do acervo que tocam no player parceiro (WarezCDN): entram nas fileiras também,
 * marcados por "f123" / "s456". Só no navegador e no celular (a TV não abre esse player) e
 * nunca no perfil Kids, que só vê o que o acervo classificou.
 */
async function doParceiro(brutos: Bruto[], casador: Casador | null, so = false): Promise<Set<string>> {
  if (ehKids() || !reservasPermitidas()) return new Set();
  if (!so && (!casador || casador.vazio)) return new Set();
  const fora = so || !casador ? brutos : brutos.filter((b) => !casador.casar(b));
  if (!fora.length) return new Set();
  const busca = Promise.all([
    noParceiro('filme', fora.filter((b) => !b.serie).map((b) => b.id)),
    noParceiro('serie', fora.filter((b) => b.serie).map((b) => b.id)),
  ]).then(([f, sr]) => new Set([...[...f].map((id) => `f${id}`), ...[...sr].map((id) => `s${id}`)]));
  const desiste = new Promise<Set<string>>((ok) => setTimeout(() => ok(new Set()), so ? ESPERA_SO_PARCEIRO_MS : ESPERA_PARCEIRO_MS));
  return Promise.race([busca, desiste]).catch(() => new Set<string>());
}
const marcaParceiro = (b: Bruto) => `${b.serie ? 's' : 'f'}${b.id}`;

/** Gêneros do TMDB que o perfil Kids vê quando não há acervo para filtrar: Animação e Família. */
const GENEROS_KIDS = new Set([16, 10751, 10762]);

function paraItem(b: Bruto, a: Achado | null): ItemPopular {
  if (a) {
    return { tipo: a.serie ? 's' : 'f', titulo: a.titulo, letra: a.letra, ano: a.ano, capa: b.capa, tmdbId: b.id, fundo: b.fundo, sinopse: b.sinopse, nota: b.nota, generos: b.generos };
  }
  const primeira = b.titulo.charAt(0).toUpperCase();
  return {
    tipo: b.serie ? 's' : 'f',
    titulo: b.titulo,
    letra: /[A-Z]/.test(primeira) ? primeira : '#',
    ano: b.ano,
    capa: b.capa,
    tmdbId: b.id,
    fundo: b.fundo,
    sinopse: b.sinopse,
    nota: b.nota,
    generos: b.generos,
  };
}

/**
 * As fileiras do Início. `comAcervo`: há catálogo ou Minhas listas para casar;
 * `comAddons`: sem acervo, os títulos vão direto do TMDB.
 */
export async function filasPopulares(opcoes: { comAcervo: boolean; comAddons: boolean; chaveAcervo: string }): Promise<FilaPopular[]> {
  const { comAcervo, comAddons, chaveAcervo } = opcoes;
  const so = soParceiro(comAcervo, comAddons);
  if (!comAcervo && !comAddons && !so) return [];
  const listas = await brutos();
  const casador = comAcervo ? await casadorPara(chaveAcervo, Object.values(listas).flat()) : null;
  const kids = ehKids();
  const parceiro = await doParceiro(Object.values(listas).flat(), casador, so);

  const montar = (id: string, max: number, excluir?: Set<string>): ItemPopular[] => {
    const out: ItemPopular[] = [];
    const vistos = new Set<string>();
    for (const b of listas[id] ?? []) {
      if (out.length >= max) break;
      let item: ItemPopular | null = null;
      if (casador) {
        const a = casador.casar(b);
        if (a) item = paraItem(b, a);
        else if (parceiro.has(marcaParceiro(b))) item = paraItem(b, null);
      } else if (so) {
        if (parceiro.has(marcaParceiro(b))) item = paraItem(b, null);
      } else if (!kids || b.generos.some((g) => GENEROS_KIDS.has(g))) {
        item = paraItem(b, null);
      }
      if (!item) continue;
      const k = `${item.tipo}|${item.titulo}`;
      if (vistos.has(k) || excluir?.has(k)) continue;
      vistos.add(k);
      out.push(item);
    }
    return out;
  };

  const top10f = montar('dia-f', 10);
  const top10s = montar('dia-s', 10);
  const usados = new Set([...top10f, ...top10s].map((i) => `${i.tipo}|${i.titulo}`));
  const filas: FilaPopular[] = [
    { id: 'top-filmes', titulo: 'Top 10 filmes hoje', itens: top10f, ranking: true },
    { id: 'alta-filmes', titulo: 'Filmes em alta', itens: montar('semana-f', 30, usados) },
    { id: 'top-series', titulo: 'Top 10 séries hoje', itens: top10s, ranking: true },
    { id: 'alta-series', titulo: 'Séries em alta', itens: montar('semana-s', 30, usados) },
    { id: 'pop-filmes', titulo: 'Filmes populares', itens: montar('pop-f', 40) },
    { id: 'pop-series', titulo: 'Séries populares', itens: montar('pop-s', 40) },
    { id: 'aclamados-filmes', titulo: 'Filmes aclamados pela crítica', itens: montar('top-f', 30) },
    { id: 'aclamados-series', titulo: 'Séries aclamadas pela crítica', itens: montar('top-s', 30) },
  ];
  // Ranking com menos de 5 não parece ranking: vira fileira comum.
  return filas
    .map((f) => (f.ranking && f.itens.length < 5 ? { ...f, ranking: false, titulo: f.titulo.replace('Top 10 ', '').replace(' hoje', ' do dia') } : f))
    .filter((f) => f.itens.length >= 3);
}

/* ───────────── gêneros favoritos do perfil ───────────── */

/** Um gênero do cadastro (onboarding/generos.ts): ids do TMDB de filme e de série. */
export interface GeneroFavorito { id: string; nome: string; filme: number; serie: number }

const CHAVE_GENEROS = 'ovion-generos-tmdb-v1';
/** Páginas do "descobrir" por gênero; com acervo vão mais, porque só entra o que existe aqui. */
const PAGINAS_GENERO = { comAcervo: 4, semAcervo: 2 };
/** Gêneros que só fazem sentido em série buscam só na TV. */
const SO_SERIE = new Set(['reality', 'kids']);
/** Quantos gêneros viram fileira (o resto ainda pesa no destaque). */
export const MAX_FILEIRAS_GENERO = 4;

const FRASE_GENERO: Record<string, string> = {
  kids: 'Para a criançada',
  familia: 'Para ver em família',
  reality: 'Porque você curte reality shows',
  documentario: 'Porque você curte documentários',
};
export function tituloDoGenero(g: GeneroFavorito): string {
  return FRASE_GENERO[g.id] ?? `Porque você curte ${g.nome}`;
}

const generosEmVoo = new Map<string, Promise<Bruto[]>>();

/** O "descobrir" do TMDB para um gênero (mais populares primeiro), guardado 3 horas. */
function descobrir(serie: boolean, genero: number, paginas: number): Promise<Bruto[]> {
  const k = `${serie ? 'tv' : 'movie'}-${genero}-${paginas}`;
  let salvo: { em: number; listas: Record<string, Bruto[]> } | null = null;
  try { salvo = JSON.parse(localStorage.getItem(CHAVE_GENEROS) || 'null'); } catch { /* pede de novo */ }
  const daqui = salvo && Date.now() - salvo.em < VALIDADE ? salvo.listas?.[k] : undefined;
  if (daqui?.length) return Promise.resolve(daqui);
  const emVooAgora = generosEmVoo.get(k);
  if (emVooAgora) return emVooAgora;
  const caminho = `discover/${serie ? 'tv' : 'movie'}?with_genres=${genero}&sort_by=popularity.desc`;
  const p = lista(caminho, serie, paginas)
    .then((itens) => {
      if (itens.length) {
        try {
          // Relê na hora de gravar: outros gêneros podem ter chegado antes.
          const atual = JSON.parse(localStorage.getItem(CHAVE_GENEROS) || 'null') as typeof salvo;
          const valido = atual && Date.now() - atual.em < VALIDADE ? atual : { em: Date.now(), listas: {} };
          valido.listas[k] = itens;
          localStorage.setItem(CHAVE_GENEROS, JSON.stringify(valido));
        } catch { /* cheio */ }
      }
      return itens;
    })
    .finally(() => { generosEmVoo.delete(k); });
  generosEmVoo.set(k, p);
  return p;
}

/**
 * As fileiras "Porque você curte ..." do Início: para cada gênero favorito (na
 * ordem da escolha), os títulos mais populares dele, filmes e séries
 * alternados, casados com o acervo como as outras fileiras. Um título entra só
 * na primeira fileira em que cabe; `excluir` tira os que já estão no Top 10.
 */
export async function filasDosGeneros(
  favoritos: GeneroFavorito[],
  opcoes: { comAcervo: boolean; comAddons: boolean; chaveAcervo: string; excluir?: Set<string> },
): Promise<FilaPopular[]> {
  const { comAcervo, comAddons, chaveAcervo } = opcoes;
  const so = soParceiro(comAcervo, comAddons);
  if ((!comAcervo && !comAddons && !so) || !favoritos.length) return [];
  const escolhidos = favoritos.slice(0, MAX_FILEIRAS_GENERO);
  const paginas = comAcervo ? PAGINAS_GENERO.comAcervo : PAGINAS_GENERO.semAcervo;
  const [listas, porGenero] = await Promise.all([
    brutos().catch(() => ({} as Record<string, Bruto[]>)),
    Promise.all(escolhidos.map(async (g) => {
      const [filmes, series] = await Promise.all([
        SO_SERIE.has(g.id) ? Promise.resolve([] as Bruto[]) : descobrir(false, g.filme, paginas).catch(() => [] as Bruto[]),
        descobrir(true, g.serie, paginas).catch(() => [] as Bruto[]),
      ]);
      return { filmes, series };
    })),
  ]);
  const casador = comAcervo
    ? await casadorPara(chaveAcervo, [...Object.values(listas).flat(), ...porGenero.flatMap((g) => [...g.filmes, ...g.series])])
    : null;
  const kids = ehKids();
  const parceiro = await doParceiro(porGenero.flatMap((g) => [...g.filmes, ...g.series]), casador, so);
  // As listas de famosos que já estão guardadas também contam (sem pedido a mais).
  const famososF = [...(listas['semana-f'] ?? []), ...(listas['pop-f'] ?? []), ...(listas['top-f'] ?? [])];
  const famososS = [...(listas['semana-s'] ?? []), ...(listas['pop-s'] ?? []), ...(listas['top-s'] ?? [])];
  const usados = new Set(opcoes.excluir ?? []);
  const filas: FilaPopular[] = [];

  escolhidos.forEach((g, n) => {
    const { filmes, series } = porGenero[n];
    const f = [...filmes, ...famososF.filter((b) => !SO_SERIE.has(g.id) && b.generos.includes(g.filme))];
    const s = [...series, ...famososS.filter((b) => b.generos.includes(g.serie))];
    // Filme, série, filme, série... para a fileira não ficar de um tipo só.
    const alternados: Bruto[] = [];
    for (let i = 0; i < Math.max(f.length, s.length); i++) {
      if (f[i]) alternados.push(f[i]);
      if (s[i]) alternados.push(s[i]);
    }
    const itens: ItemPopular[] = [];
    const vistos = new Set<string>();
    for (const b of alternados) {
      if (itens.length >= 30) break;
      const marca = `${b.serie ? 's' : 'f'}${b.id}`;
      if (vistos.has(marca)) continue;
      vistos.add(marca);
      let item: ItemPopular | null = null;
      if (casador) {
        const a = casador.casar(b);
        if (a) item = paraItem(b, a);
        else if (parceiro.has(marcaParceiro(b))) item = paraItem(b, null);
      } else if (so) {
        if (parceiro.has(marcaParceiro(b))) item = paraItem(b, null);
      } else if (!kids || b.generos.some((x) => GENEROS_KIDS.has(x))) {
        item = paraItem(b, null);
      }
      if (!item) continue;
      const k = `${item.tipo}|${item.titulo}`;
      if (usados.has(k)) continue;
      usados.add(k);
      itens.push(item);
    }
    if (itens.length >= 5) filas.push({ id: `genero-${g.id}`, titulo: tituloDoGenero(g), itens });
  });
  return filas;
}

/** Recomendações do TMDB para um título, casadas com o acervo. */
export async function parecidosCom(
  tmdbId: number,
  serie: boolean,
  opcoes: { comAcervo: boolean; chaveAcervo: string; comAddons?: boolean },
): Promise<ItemPopular[]> {
  const tipo = serie ? 'tv' : 'movie';
  // Recomendações primeiro (quem viu este viu aqueles); os "parecidos" (mesmos
  // gêneros e palavras-chave) completam quando o acervo casa poucos.
  const [rec, sim] = await Promise.all([
    lista(`${tipo}/${tmdbId}/recommendations`, serie, 2).catch(() => [] as Bruto[]),
    lista(`${tipo}/${tmdbId}/similar`, serie, 1).catch(() => [] as Bruto[]),
  ]);
  const vistos = new Set<number>([tmdbId]);
  const brutosRec = [...rec, ...sim].filter((b) => (vistos.has(b.id) ? false : (vistos.add(b.id), true)));
  const casador = opcoes.comAcervo ? await casadorPara(opcoes.chaveAcervo, brutosRec) : null;
  const kids = ehKids();
  const so = soParceiro(opcoes.comAcervo, opcoes.comAddons ?? getEnabledAddons().length > 0);
  const parceiro = await doParceiro(brutosRec, casador, so);
  const out: ItemPopular[] = [];
  for (const b of brutosRec) {
    if (casador) {
      const a = casador.casar(b);
      if (a) out.push(paraItem(b, a));
      else if (parceiro.has(marcaParceiro(b))) out.push(paraItem(b, null));
    } else if (so) {
      if (parceiro.has(marcaParceiro(b))) out.push(paraItem(b, null));
    } else if (!kids || b.generos.some((g) => GENEROS_KIDS.has(g))) {
      out.push(paraItem(b, null));
    }
    if (out.length >= 24) break;
  }
  return out;
}

/**
 * Completa os semelhantes só com o acervo, sem o TMDB: os títulos do mesmo
 * tipo que mais dividem gêneros com o aberto (fichas.txt). É o que garante a
 * seção quando o TMDB não tem recomendações que existam aqui.
 */
export async function parecidosNoAcervo(
  titulo: string,
  serie: boolean,
  opcoes: { chaveAcervo: string; generos?: string[]; excluir?: Set<string>; quantos?: number },
): Promise<ItemPopular[]> {
  // TV antiga: isto lê o acervo inteiro (fichas e índice de busca) e travava a TV. Lá os
  // semelhantes vêm só do TMDB (parecidosCom, casado pelo servidor).
  if (TV_ANTIGA || ehTv()) return [];
  const [g, casador] = await Promise.all([generos().catch(() => null), criarCasador(opcoes.chaveAcervo)]);
  if (!g) return [];
  const m = serie ? 's' : 'f';
  const meus = new Set((g.mapa.get(`${m}|${titulo}`) ?? opcoes.generos ?? []).map((x) => x.toLowerCase()));
  if (!meus.size) return [];
  // Uma ordem que muda de título para título, mas fica a mesma ao abrir de novo.
  const misturar = (k: string) => { let h = 0; for (const c of `${titulo}|${k}`) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
  const candidatos: { nome: string; pontos: number; ordem: number }[] = [];
  for (const [chave, lista] of g.mapa) {
    if (!chave.startsWith(`${m}|`)) continue;
    const nome = chave.slice(2);
    if (nome === titulo) continue;
    let comuns = 0;
    for (const x of lista) if (meus.has(x.toLowerCase())) comuns++;
    if (!comuns) continue;
    // Quem divide quase tudo vale mais que quem só tem um gênero em comum.
    candidatos.push({ nome, pontos: comuns / Math.max(meus.size, lista.length), ordem: misturar(nome) });
  }
  candidatos.sort((a, b) => b.pontos - a.pontos || a.ordem - b.ordem);
  const out: ItemPopular[] = [];
  const quantos = opcoes.quantos ?? 18;
  for (const c of candidatos) {
    const id = g.ids.get(`${m}|${c.nome}`) ?? 0;
    // Pelo casador: só o que existe e abre (e o filtro do perfil Kids vale).
    const a = casador.casar({ id, serie, titulo: c.nome, ano: '' });
    if (!a) continue;
    const k = `${a.serie ? 's' : 'f'}|${a.titulo.trim().toLowerCase()}`;
    if (opcoes.excluir?.has(k)) continue;
    opcoes.excluir?.add(k);
    out.push({ tipo: m, titulo: a.titulo, letra: a.letra, ano: a.ano, capa: g.capas.get(`${m}|${c.nome}`) ?? '', ...(id ? { tmdbId: id } : {}) });
    if (out.length >= quantos) break;
  }
  return out;
}

/** O logotipo (arte do nome) de um título, quando o TMDB tem um em português ou inglês. */
const logos = new Map<string, Promise<string | null>>();
export function logoDe(tmdbId: number, serie: boolean): Promise<string | null> {
  const k = `${serie ? 's' : 'f'}${tmdbId}`;
  let p = logos.get(k);
  if (!p) {
    p = tmdbFetch(`${serie ? 'tv' : 'movie'}/${tmdbId}/images?include_image_language=pt,en,null`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { logos?: { file_path: string; iso_639_1: string | null }[] } | null) => {
        const lista = d?.logos ?? [];
        const melhor = lista.find((l) => l.iso_639_1 === 'pt') ?? lista.find((l) => l.iso_639_1 === 'en') ?? lista[0];
        return melhor ? `${IMG}w500${melhor.file_path}` : null;
      })
      .catch(() => null);
    logos.set(k, p);
  }
  return p;
}

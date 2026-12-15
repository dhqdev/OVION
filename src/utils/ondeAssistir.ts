/**
 * Onde o título está nos serviços oficiais do Brasil (Netflix, Globoplay, HBO Max...).
 *
 * Os dados vêm do TMDB (`watch/providers`, que chega junto da ficha pelo
 * `append_to_response`), que os recebe da JustWatch. O TMDB exige citar a JustWatch
 * onde esses dados aparecem.
 *
 * Função pura: recebe o pedaço da resposta do TMDB e devolve só o que a tela mostra.
 */

export interface Servico {
  id: number;
  nome: string;
  logo: string | null;
}

export interface OndeAssistir {
  /** Página do TMDB com os links e os preços de cada serviço. */
  link: string;
  /** Incluído na assinatura (Netflix, HBO Max...). */
  assinatura: Servico[];
  /** De graça, com ou sem anúncios. */
  gratis: Servico[];
  aluguelOuCompra: Servico[];
}

interface ServicoTmdb {
  provider_id?: number;
  provider_name?: string;
  logo_path?: string | null;
  display_priority?: number;
}

/** Mais que isso num grupo vira uma parede de logos. */
export const MAX_POR_GRUPO = 6;

const COM_ANUNCIOS = /\s+(standard\s+)?with\s+ads$/i;

function servicos(listas: unknown[]): Servico[] {
  const vistos = new Set<number>();
  const todos: (Servico & { ordem: number })[] = [];
  for (const lista of listas) {
    if (!Array.isArray(lista)) continue;
    for (const s of lista as ServicoTmdb[]) {
      const id = Number(s?.provider_id);
      const nome = String(s?.provider_name ?? '').trim();
      if (!Number.isFinite(id) || !nome || vistos.has(id)) continue;
      vistos.add(id);
      const logo = typeof s.logo_path === 'string' && s.logo_path.startsWith('/')
        ? `https://image.tmdb.org/t/p/w92${s.logo_path}` : null;
      todos.push({ id, nome, logo, ordem: Number(s.display_priority ?? 999) });
    }
  }
  // "Netflix Standard with Ads" é a mesma Netflix: fica só a versão sem anúncios.
  const nomes = new Set(todos.map((s) => s.nome.toLowerCase()));
  return todos
    .filter((s) => !(COM_ANUNCIOS.test(s.nome) && nomes.has(s.nome.replace(COM_ANUNCIOS, '').toLowerCase())))
    .sort((a, b) => a.ordem - b.ordem)
    .slice(0, MAX_POR_GRUPO)
    .map(({ id, nome, logo }) => ({ id, nome, logo }));
}

/** `bruto` é o `watch/providers` da ficha do TMDB. Sem nada no país, devolve null. */
export function lerOndeAssistir(bruto: unknown, pais = 'BR'): OndeAssistir | null {
  const resultados = (bruto as { results?: Record<string, unknown> } | null)?.results;
  const local = resultados && typeof resultados === 'object'
    ? resultados[pais] as Record<string, unknown> | undefined : undefined;
  if (!local || typeof local !== 'object') return null;
  const onde: OndeAssistir = {
    link: typeof local.link === 'string' && /^https:\/\/www\.themoviedb\.org\//.test(local.link) ? local.link : '',
    assinatura: servicos([local.flatrate]),
    gratis: servicos([local.free, local.ads]),
    aluguelOuCompra: servicos([local.rent, local.buy]),
  };
  // Quem já está na assinatura não precisa aparecer de novo como grátis.
  const naAssinatura = new Set(onde.assinatura.map((s) => s.id));
  onde.gratis = onde.gratis.filter((s) => !naAssinatura.has(s.id));
  if (!onde.assinatura.length && !onde.gratis.length && !onde.aluguelOuCompra.length) return null;
  return onde;
}

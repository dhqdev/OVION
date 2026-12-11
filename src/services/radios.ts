/**
 * A lista de rádios: `vod/radios.txt` do SaimoPlayer, uma por linha,
 * `nome|endereço|logo|país` (logo e país são opcionais; o país é o código de
 * duas letras, como `br` ou `pt`). Porte de `Radios.kt`.
 *
 * Sem o país na linha, ele é deduzido do domínio do endereço ou do logo
 * (`.com.br`, `.pt`, `.ar`…) e de nomes de país no nome da rádio; na dúvida, Brasil.
 *
 * A última lista baixada fica em disco para a tela abrir na hora, e a do
 * repositório é buscada por trás.
 */
import { linkCanais } from './listas';

export interface Radio {
  nome: string;
  url: string;
  logo?: string;
  /** País da rádio, código ISO de duas letras em minúsculas (`br`, `pt`…). */
  pais: string;
}

const GUARDADA = 'saimo-radios-lista';
const RECENTES = 'saimo-radios-recentes';

/** Nome sem acento e em minúsculas, para a busca. */
export const chave = (nome: string) =>
  nome.normalize('NFD').replace(/[̀-ͯ]+/g, '').toLowerCase();

/** Domínios de país que são mesmo de um país (`.fm`, `.tv`, `.io`… são usados no mundo todo). */
const DOMINIOS_DE_PAIS = new Set([
  'br', 'pt', 'ar', 'uy', 'py', 'cl', 'bo', 'pe', 'ec', 'co', 've', 'mx', 'es', 'fr', 'it', 'de', 'uk', 'us', 'ca',
  'ao', 'mz', 'cv', 'jp', 'nl', 'be', 'ch', 'at', 'ie', 'pl', 'se', 'no', 'dk', 'fi', 'gr', 'tr', 'ru', 'au', 'nz',
  'za', 'cu', 'do', 'pr', 'cr', 'pa', 'gt', 'hn', 'sv', 'ni', 'kr', 'cn', 'in', 'il', 'ma', 'eg', 'ro', 'hu', 'cz',
]);

/** Nomes de país (ou de cidades bem conhecidas) que aparecem no nome da rádio. */
const PISTAS_NO_NOME: [RegExp, string][] = [
  [/\bportugal|lisboa|\brfm\b|\brr\b|renascen[cç]a|\bm80\b|comercial pt/, 'pt'],
  [/argentin|buenos aires|\bmitre\b|\bla 100\b|\baspen\b/, 'ar'],
  [/urugua|montevideo/, 'uy'],
  [/paragua|asunci[oó]n/, 'py'],
  [/\bchile|santiago de chile|bio ?bio/, 'cl'],
  [/colombia|bogot[aá]|caracol radio|\brcn\b/, 'co'],
  [/m[eé]xico|\bcdmx\b|guadalajara|monterrey/, 'mx'],
  [/espa[nñ]a|espanha|madrid|barcelona|cadena ser|\bcope\b|los 40/, 'es'],
  [/\bper[uú]\b|\blima\b/, 'pe'],
  [/angola|luanda/, 'ao'],
  [/mo[cç]ambique|maputo/, 'mz'],
  [/cabo verde/, 'cv'],
  [/\busa\b|new york|los angeles|miami|\bnpr\b|\biheart/, 'us'],
  [/\buk\b|london|\bbbc\b|capital fm|heart uk/, 'gb'],
  [/\bfrance\b|fran[cç]a|\bparis\b|\bfip\b|\bnrj\b|\brtl\b/, 'fr'],
  [/it[aá]lia|\broma\b|\brai\b|\brds\b/, 'it'],
  [/deutschland|alemanha|berlin/, 'de'],
  [/canad[aá]|toronto|montr[eé]al/, 'ca'],
  [/jap[aã]o|japan|tokyo/, 'jp'],
];

function dominioDePais(endereco?: string): string | null {
  if (!endereco) return null;
  try {
    const fim = new URL(endereco).hostname.toLowerCase().split('.').pop() ?? '';
    if (!DOMINIOS_DE_PAIS.has(fim)) return null;
    return fim === 'uk' ? 'gb' : fim;
  } catch {
    return null;
  }
}

/** O país de uma rádio sem o país na linha: nome, depois domínio do áudio, depois do logo. */
export function deduzirPais(nome: string, url: string, logo?: string): string {
  const n = chave(nome);
  for (const [pista, pais] of PISTAS_NO_NOME) if (pista.test(n)) return pais;
  return dominioDePais(url) ?? dominioDePais(logo) ?? 'br';
}

const nomesDePais = (() => {
  try { return new Intl.DisplayNames(['pt-BR'], { type: 'region' }); } catch { return null; }
})();

/** "Brasil", "Portugal"… (o código em maiúsculas se o navegador não souber o nome). */
export function nomeDoPais(codigo: string): string {
  try { return nomesDePais?.of(codigo.toUpperCase()) ?? codigo.toUpperCase(); } catch { return codigo.toUpperCase(); }
}

function ler(texto: string): Radio[] {
  const vistas = new Set<string>();
  const saida: Radio[] = [];
  for (const linha of texto.split('\n')) {
    const partes = linha.split('|');
    const nome = (partes[0] ?? '').trim();
    const url = (partes[1] ?? '').trim();
    if (!nome || !url.startsWith('http') || vistas.has(nome)) continue;
    vistas.add(nome);
    const logo = (partes[2] ?? '').trim();
    const logoOk = logo.startsWith('http') ? logo : undefined;
    const codigo = (partes[3] ?? '').trim().toLowerCase();
    const pais = /^[a-z]{2}$/.test(codigo) ? codigo : deduzirPais(nome, url, logoOk);
    saida.push({ nome, url, logo: logoOk, pais });
  }
  return saida;
}

/**
 * O que já está no aparelho: a última lista baixada do endereço atual (a
 * primeira linha guardada diz de qual endereço veio). Rápido, sem rede.
 */
export function locais(): Radio[] {
  const base = linkCanais();
  if (!base) return [];
  try {
    const guardado = localStorage.getItem(GUARDADA);
    if (!guardado) return [];
    const corte = guardado.indexOf('\n');
    return guardado.slice(0, corte) === base ? ler(guardado.slice(corte + 1)) : [];
  } catch {
    return [];
  }
}

/** A lista do repositório, guardada para a próxima vez. Nula se a rede falhou. */
export async function baixar(): Promise<Radio[] | null> {
  const base = linkCanais();
  if (!base) return null;
  try {
    const r = await fetch(`${base}radios.txt`);
    if (!r.ok) return null;
    const texto = await r.text();
    const lista = ler(texto);
    if (lista.length < 10 || linkCanais() !== base) return null;
    try { localStorage.setItem(GUARDADA, `${base}\n${texto}`); } catch { /* disco cheio: segue sem guardar */ }
    return lista;
  } catch {
    return null;
  }
}

/** Nomes das rádios ouvidas, da mais recente para a mais antiga. */
export function recentes(): string[] {
  try {
    const lista = JSON.parse(localStorage.getItem(RECENTES) || '[]');
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

export function ouviu(nome: string): void {
  const nova = [nome, ...recentes().filter((n) => n !== nome)].slice(0, 12);
  localStorage.setItem(RECENTES, JSON.stringify(nova));
}

/*
 * Rádios favoritas (de cada perfil). Guarda a rádio inteira, para a tela de
 * Favoritos mostrar e tocar sem esperar a lista baixar.
 */
const FAVORITAS = 'saimo-radios-favoritas';
const EVENTO_FAVORITAS = 'saimo-radios-favoritas-mudou';

export function favoritas(): Radio[] {
  try {
    const lista = JSON.parse(localStorage.getItem(FAVORITAS) || '[]');
    return Array.isArray(lista) ? lista.filter((r) => r && typeof r.nome === 'string' && typeof r.url === 'string') : [];
  } catch {
    return [];
  }
}

export function ehFavorita(radio: Pick<Radio, 'nome'>): boolean {
  return favoritas().some((r) => r.nome === radio.nome);
}

/** Põe ou tira a rádio dos favoritos (a mais nova primeiro). */
export function alternarFavorita(radio: Radio): void {
  const atual = favoritas();
  const nova = atual.some((r) => r.nome === radio.nome)
    ? atual.filter((r) => r.nome !== radio.nome)
    : [{ nome: radio.nome, url: radio.url, logo: radio.logo, pais: radio.pais }, ...atual];
  try { localStorage.setItem(FAVORITAS, JSON.stringify(nova)); } catch { /* disco cheio */ }
  window.dispatchEvent(new CustomEvent(EVENTO_FAVORITAS));
}

export function aoMudarFavoritas(fn: () => void): () => void {
  window.addEventListener(EVENTO_FAVORITAS, fn);
  const deOutraAba = (e: StorageEvent) => { if (e.key?.startsWith(FAVORITAS)) fn(); };
  window.addEventListener('storage', deOutraAba);
  return () => {
    window.removeEventListener(EVENTO_FAVORITAS, fn);
    window.removeEventListener('storage', deOutraAba);
  };
}

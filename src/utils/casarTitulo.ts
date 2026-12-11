/**
 * Confere se um título do acervo é mesmo o título do TMDB que o apontou.
 *
 * O arquivo de fichas liga cada título do acervo a um id do TMDB, e o gerador
 * escolhe esse id buscando pelo nome. Um nome curto às vezes leva o id de um
 * filme mais famoso que começa igual: o "Cara" do acervo ficou com o id de
 * "Cara de Barro". O Início então casava "Cara de Barro" (em alta no TMDB) com
 * o "Cara" do acervo, mostrava a capa de um e abria o outro.
 *
 * A regra: o id só vale quando o nome também confere (igual, ou outra tradução
 * sem relação de prefixo) e o ano não briga.
 */

/** Nome sem acento, caixa e pontuação, para casar "Duna: Parte Dois" com "Duna - Parte Dois". */
export function normalizarNome(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(\d{4}\)/g, '')
    .replace(/&/g, 'e')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Anos que não batem (mais de 1 de diferença). Ano ausente de um lado não briga. */
export function anosBrigam(a: string | undefined, b: string | undefined): boolean {
  const x = Number(String(a ?? '').slice(0, 4));
  const y = Number(String(b ?? '').slice(0, 4));
  if (!x || !y) return false;
  return Math.abs(x - y) > 1;
}

/** Um nome é o começo do outro, em palavras inteiras: "cara" e "cara de barro". */
function prefixoUmDoOutro(a: string, b: string): boolean {
  if (!a || !b || a === b) return false;
  return a.startsWith(`${b} `) || b.startsWith(`${a} `);
}

/**
 * O título do acervo (`acervo`) pode ser aberto no lugar do título do TMDB
 * (`tmdb`)? Usado quando o casamento veio pelo id das fichas.
 */
export function idConfere(
  acervo: { titulo: string; ano?: string },
  tmdb: { titulo: string; original?: string; ano?: string },
): boolean {
  if (anosBrigam(acervo.ano, tmdb.ano)) return false;
  const local = normalizarNome(acervo.titulo);
  if (!local) return false;
  const nomes = [tmdb.titulo, tmdb.original ?? ''].map(normalizarNome).filter(Boolean);
  if (nomes.includes(local)) return true;
  // Um é o começo do outro, mas não são iguais: são filmes diferentes
  // ("Cara" × "Cara de Barro", "Duna" × "Duna Parte Dois").
  if (nomes.some((n) => prefixoUmDoOutro(local, n))) return false;
  // Nome sem relação nenhuma: outra tradução ("A Origem" × "Inception").
  // O id e o ano bastam.
  return true;
}

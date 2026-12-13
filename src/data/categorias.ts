/**
 * Ordem das seções na lista de canais. É só ordem de exibição: quais canais
 * existem e em que seção está cada um vem do campo `categoria:` do catálogo.
 * Seção que não está aqui entra depois, em ordem alfabética; "Outros" é a
 * última para o canal sem categoria.
 */
export const categoryOrder = [
  'TV Aberta',
  'Filmes',
  'Series',
  'Esportes',
  'Noticias',
  'Infantil',
  'Documentarios',
  'Entretenimento',
  'Pluto TV',
  '24 Horas',
  'Internacionais',
  'Adulto',
];

/** Categoria de mentira da TV: os canais marcados com estrela, antes de todas. */
export const FAVORITOS = 'Favoritos';

/** Categoria de mentira da TV: todos os canais numa grade só ("Ver todos os canais"). */
export const TODOS = '__todos';

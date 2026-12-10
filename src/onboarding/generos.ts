/**
 * Os gêneros do onboarding. O que cada perfil escolheu fica em `ovion-gostos`
 * (chave por perfil): uma lista de ids daqui, para o Início usar.
 */
/** Gêneros com os ids do TMDB (filme e série), para o Início poder usar. */
export const GENEROS = [
  { id: 'acao', nome: 'Ação', filme: 28, serie: 10759, cor: ['#ff6a3d', '#9b1c1c'] },
  { id: 'comedia', nome: 'Comédia', filme: 35, serie: 35, cor: ['#ffd23f', '#e0701a'] },
  { id: 'drama', nome: 'Drama', filme: 18, serie: 18, cor: ['#8e7dff', '#3a2a8c'] },
  { id: 'terror', nome: 'Terror', filme: 27, serie: 9648, cor: ['#5a0f1a', '#0d0d12'] },
  { id: 'suspense', nome: 'Suspense', filme: 53, serie: 80, cor: ['#3d5a80', '#121b2e'] },
  { id: 'ficcao', nome: 'Ficção científica', filme: 878, serie: 10765, cor: ['#34e0d0', '#1d3d8f'] },
  { id: 'romance', nome: 'Romance', filme: 10749, serie: 10766, cor: ['#ff7eb3', '#a3264f'] },
  { id: 'animacao', nome: 'Animação', filme: 16, serie: 16, cor: ['#6ee7a8', '#1f7a6b'] },
  { id: 'crime', nome: 'Crime', filme: 80, serie: 80, cor: ['#c9a227', '#3b2f0b'] },
  { id: 'documentario', nome: 'Documentário', filme: 99, serie: 99, cor: ['#9fb4c7', '#2d3e50'] },
  { id: 'familia', nome: 'Família', filme: 10751, serie: 10751, cor: ['#ffb26b', '#c2410c'] },
  { id: 'fantasia', nome: 'Fantasia', filme: 14, serie: 10765, cor: ['#c084fc', '#4c1d95'] },
  { id: 'aventura', nome: 'Aventura', filme: 12, serie: 10759, cor: ['#4ade80', '#14532d'] },
  { id: 'guerra', nome: 'Guerra', filme: 10752, serie: 10768, cor: ['#a3a380', '#3f3f2a'] },
  { id: 'reality', nome: 'Reality', filme: 10770, serie: 10764, cor: ['#f472b6', '#7e22ce'] },
  { id: 'kids', nome: 'Infantil', filme: 10751, serie: 10762, cor: ['#60a5fa', '#f59e0b'] },
] as const;

export const CHAVE_GOSTOS = 'ovion-gostos';


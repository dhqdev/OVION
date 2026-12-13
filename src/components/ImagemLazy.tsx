import type { ImgHTMLAttributes } from 'react';
import { ehTv } from '../plataforma/tv';

/**
 * Capa do TMDB num tamanho menor (w185) para as fileiras da TV: cada capa
 * decodificada ocupa memória de vídeo, que na TV é pouca. Com centenas de capas
 * em w342 a TV ficava sem memória: capas pretas, foco sumindo e tudo lento.
 */
function menorNaTv(src: string): string {
  return src.replace(/\/t\/p\/(w342|w500|w780|original)\//, '/t/p/w185/');
}

/**
 * <img> das fileiras, com o `loading="lazy"` do navegador. Na TV usa a capa menor
 * (w185), salvo `grande`.
 *
 * As TVs antigas não têm o `loading="lazy"`: lá quem segura a quantidade de imagens é a
 * própria fileira ou grade, que só monta os cartões perto da tela (FileiraTv.tsx). Vigiar
 * capa por capa com IntersectionObserver (dois por imagem, feitos em JavaScript no Chromium
 * 38) gastava mais tempo do que desenhar a tela.
 */
export function ImagemLazy({ src, grande, ...resto }: ImgHTMLAttributes<HTMLImageElement> & { src: string; grande?: boolean }) {
  return <img {...resto} src={ehTv() && !grande ? menorNaTv(src) : src} loading="lazy" decoding="async" />;
}

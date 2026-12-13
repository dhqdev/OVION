/**
 * Pré-carregamento durante a intro (pedido do david, dez/2026): enquanto o
 * Mochi pula no "ovion", as telas principais já vão ficando prontas, para que
 * no fim da intro tudo esteja na tela sem esqueleto nenhum.
 *
 * - O código das telas que abrem sob demanda (Filmes e séries, Ao vivo, guia,
 *   novidades e, fora da TV, os players).
 * - Os dados: as listas do TMDB do Início (ficam guardadas 3 h, então valem
 *   também depois da troca de perfil, que recarrega a página), o acervo
 *   (fileiras, índice de busca, fichas), as novelinhas e as rádios.
 * - As imagens das primeiras fileiras do Início, no tamanho que os cartões usam.
 *
 * Na TV, só o leve: o acervo inteiro (índice de busca e fichas, 30 mil títulos) travava o
 * processador da TV por segundos com a escolha de perfil na tela, e o Início não precisa
 * dele (as fileiras casadas ficam guardadas, populares.ts). Na TV antiga, só o código de
 * Filmes e séries.
 *
 * Roda uma vez por página. Nada aqui é obrigatório: falhou, a tela carrega como
 * sempre quando abrir.
 */
import { ehTv } from './tv';
import { ehCelularAgora } from './celular';
import { imagensDasPrimeirasFileiras } from '../services/populares';
import { destaques, generos, indice, todos } from '../services/vodService';
import { carregarNovelinhas } from '../services/novelinhas';
import { baixar as baixarRadios } from '../services/radios';
import { tmdbNoTamanho } from '../services/tmdbService';

let feito = false;
const guardadas: HTMLImageElement[] = [];

function baixarImagem(src: string): void {
  if (typeof Image === 'undefined' || !src) return;
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.decoding = 'async';
  img.src = src;
  // Segura a referência até a imagem chegar (o navegador pode cancelar a de uma imagem solta).
  guardadas.push(img);
  img.onload = img.onerror = () => { const i = guardadas.indexOf(img); if (i >= 0) guardadas.splice(i, 1); };
}

const quieto = (p: Promise<unknown>) => { p.catch(() => { /* a tela tenta de novo quando abrir */ }); };

export function preCarregarTelas(): void {
  if (feito || typeof window === 'undefined') return;
  feito = true;
  const tv = ehTv();
  const celular = ehCelularAgora();

  const antiga = !!import.meta.env.LEGACY;

  // Código das telas.
  quieto(import('../components/VodCatalog'));
  if (!antiga) {
    quieto(import('../components/PainelDeCanais'));
    quieto(import('../components/ProgramGuide'));
    quieto(import('../components/Novidades'));
  }
  // Os players são pesados: na TV (pouca memória) ficam para quando tocar.
  if (!tv) {
    quieto(import('../components/MoviePlayer'));
    quieto(import('../components/VideoPlayer'));
  }

  // Dados do acervo e das outras abas.
  quieto(destaques());
  quieto(indice());
  if (!tv) {
    quieto(generos());
    quieto(todos(false));
    quieto(todos(true));
    quieto(carregarNovelinhas());
    quieto(baixarRadios());
  }

  // Imagens das primeiras fileiras do Início, no tamanho dos cartões.
  quieto(imagensDasPrimeirasFileiras(8).then((urls) => {
    for (const u of urls) {
      const larga = /\/w1280\//.test(u);
      // O celular mostra capas em pé; a TV e o computador, imagens largas.
      if (celular && larga) continue;
      baixarImagem(tmdbNoTamanho(u, tv ? 'w185' : larga ? 'w780' : 'w342'));
    }
  }));
}

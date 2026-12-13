/**
 * Quais fileiras da TV estão perto da tela (FileiraTv.tsx).
 *
 * O Início da TV tem umas 18 fileiras e 550 capas. Tudo montado ao mesmo tempo eram 4.700
 * elementos na página, e cada seta do controle fazia a TV antiga refazer as contas de todos:
 * 2 a 3 segundos por toque. Aqui só as fileiras perto da tela têm cartões; as outras guardam
 * o lugar com a mesma altura.
 *
 * Uma conferência só para todas as fileiras (nada de um IntersectionObserver por capa, que
 * na TV antiga é feito em JavaScript), pedida quando algo rola.
 */

type Linha = { el: HTMLElement; perto: boolean; avisar: (perto: boolean) => void };

/** A área lógica da TV (plataforma/tv.ts): sempre 1920 x 1080. */
const ALTO = 1080;
/** Quanto antes de aparecer a fileira já monta (umas duas fileiras). */
const FOLGA = 560;

const linhas = new Set<Linha>();
let agendado = 0;

function perto(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return r.bottom > -FOLGA && r.top < ALTO + FOLGA;
}

function conferir(): void {
  agendado = 0;
  // Primeiro lê tudo, depois avisa: ler e escrever alternado refaz o layout a cada fileira.
  const mudou: Linha[] = [];
  linhas.forEach((l) => { if (perto(l.el) !== l.perto) mudou.push(l); });
  mudou.forEach((l) => { l.perto = !l.perto; l.avisar(l.perto); });
}

/** Pede uma conferência (rolou, entrou fileira nova). Várias seguidas viram uma. */
export function conferirLinhas(): void {
  if (!agendado) agendado = window.setTimeout(conferir, 60);
}

/** Passa a vigiar a fileira. Devolve como parar; `avisar` já vale para a posição de agora. */
export function vigiarLinha(el: HTMLElement, avisar: (perto: boolean) => void): () => void {
  if (!linhas.size) {
    document.addEventListener('scroll', conferirLinhas, true);
    window.addEventListener('resize', conferirLinhas);
  }
  const linha: Linha = { el, perto: perto(el), avisar };
  linhas.add(linha);
  avisar(linha.perto);
  conferirLinhas();
  return () => {
    linhas.delete(linha);
    if (!linhas.size) {
      document.removeEventListener('scroll', conferirLinhas, true);
      window.removeEventListener('resize', conferirLinhas);
    }
  };
}

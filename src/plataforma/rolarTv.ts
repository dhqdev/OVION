/**
 * Rolagem até o foco na TV. Pula direto (sem animação: cada quadro dela redesenha a tela, e a
 * TV antiga leva segundos) e faz a conta nas medidas certas.
 *
 * O modo TV desenha em 1920 x 1080 com `zoom` no <html>, e cada navegador mede de um jeito: no
 * antigo, as caixas saem na medida do desenho (1920) e a janela na da tela (1280); no novo, as
 * duas na da tela. Contar com uma só deixava o foco fora da vista, ou a página pulando à toa.
 */

/** Quantas unidades da caixa valem uma unidade do rolar do elemento. */
function escalaDe(el: HTMLElement, caixa: DOMRect): number {
  return el.offsetWidth ? caixa.width / el.offsetWidth : 1;
}

/** Traz o elemento para dentro do trilho que rola de lado, com uma folga para o vizinho aparecer. */
function rolarDeLado(el: HTMLElement): void {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.scrollWidth <= p.clientWidth + 1) continue;
    if (window.getComputedStyle(p).overflowX === 'visible') continue;
    const r = el.getBoundingClientRect();
    const c = p.getBoundingClientRect();
    const folga = Math.min(r.width * 1.1, c.width * 0.2);
    const falta = r.left < c.left + folga ? r.left - c.left - folga : r.right > c.right - folga ? r.right - c.right + folga : 0;
    if (Math.abs(falta) > 1) p.scrollLeft += falta / escalaDe(p, c);
    return;
  }
}

/** O que precisa aparecer inteiro: a fileira com o título dela, e não só o cartão. */
const blocoDe = (el: HTMLElement) => el.closest<HTMLElement>('.fileira') ?? el;

/**
 * Início: o cartão em foco fica sempre no canto esquerdo da fileira, no mesmo lugar, e a fileira
 * anda por baixo dele. Devolve false fora de um trilho.
 */
function encostarNoCanto(el: HTMLElement): boolean {
  const trilho = el.closest<HTMLElement>('.fileira-trilho');
  if (!trilho) return false;
  let cartao: HTMLElement | null = el;
  while (cartao && cartao.parentElement !== trilho) cartao = cartao.parentElement;
  if (!cartao) return false;
  const c = trilho.getBoundingClientRect();
  const escala = escalaDe(trilho, c);
  const recuo = (parseFloat(window.getComputedStyle(trilho).paddingLeft) || 0) * escala;
  const falta = cartao.getBoundingClientRect().left - c.left - recuo;
  if (Math.abs(falta) > 1) trilho.scrollLeft += falta / escala;
  return true;
}

export function rolarNaTv(el: HTMLElement): void {
  // Fileiras debaixo da vitrine (Início): a do foco encosta no alto da área delas.
  const areaFileiras = el.closest<HTMLElement>('[data-rolar-fileira]');
  if (!areaFileiras || !encostarNoCanto(el)) rolarDeLado(el);
  if (areaFileiras) {
    const bloco = el.closest<HTMLElement>('.fileira, .inicio-convite-gostos') ?? el;
    const c = areaFileiras.getBoundingClientRect();
    const falta = bloco.getBoundingClientRect().top - c.top - 6;
    if (Math.abs(falta) > 2) areaFileiras.scrollTop += falta / escalaDe(areaFileiras, c);
    return;
  }

  // Um painel que rola (a ficha, a lista de canais): rola ele, e não a página.
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight + 1) continue;
    const oy = window.getComputedStyle(p).overflowY;
    if (oy !== 'auto' && oy !== 'scroll') continue;
    const c = p.getBoundingClientRect();
    const falta = faltaPara(el, c.top, c.height);
    if (falta) p.scrollTop += falta / escalaDe(p, c);
    return;
  }
  if (window.getComputedStyle(el).position === 'fixed') return;

  const largo = document.documentElement.getBoundingClientRect().width || window.innerWidth;
  const escala = largo / window.innerWidth;
  const falta = faltaPara(el, 0, window.innerHeight * escala);
  if (falta) window.scrollBy(0, falta / escala);
}

/**
 * Quanto rolar para o bloco do foco ficar no meio da área. Numa fileira de capas, sempre: a
 * fileira do foco fica no meio da tela, com um pedaço da de cima e da de baixo, e o foco nunca
 * cai na fileira cortada lá embaixo. Fora das fileiras, 0 se ele já está bem à vista.
 */
function faltaPara(el: HTMLElement, topo: number, alto: number): number {
  const bloco = blocoDe(el).getBoundingClientRect();
  // Bloco maior que a área (uma fileira alta num painel baixo): vale o próprio cartão.
  const r = bloco.height <= alto * 0.8 ? bloco : el.getBoundingClientRect();
  const falta = r.top + r.height / 2 - (topo + alto / 2);
  if (el.closest('.fileira')) return Math.abs(falta) > 4 ? falta : 0;
  const margem = alto * 0.06;
  if (r.top >= topo + margem && r.bottom <= topo + alto - margem) return 0;
  return falta;
}

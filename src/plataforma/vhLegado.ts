/**
 * TV antiga (Chromium 38: LG webOS 3–4, Samsung Tizen 3–4) com o zoom do modo TV.
 *
 * O modo TV encolhe a página inteira com `zoom` no <html> (área lógica de 1920 x 1080, ver
 * ajustarEscalaTv). O Chromium antigo aplica o zoom duas vezes às unidades da tela: numa TV de
 * 1280 x 720 (zoom 0,667), `100vh` ocupava só 2/3 da altura e a tela de entrada ficava no alto.
 *
 * Aqui cada vh/vw/vmin/vmax das folhas de estilo vira px da área lógica (1vh = 10,8 px,
 * 1vw = 19,2 px), na própria regra: a ordem e a força de cada regra ficam as mesmas. As folhas
 * que chegam depois (telas carregadas sob demanda) passam pelo mesmo ajuste.
 */

const VH = 10.8;
const VW = 19.2;
const TEM_UNIDADE = /\d(vh|vw|vmin|vmax)\b/;
const UNIDADE = /(-?\d*\.?\d+)(vh|vw|vmin|vmax)\b/g;

function emPx(valor: string): string {
  return valor.replace(UNIDADE, (_m, n: string, u: string) => {
    const fator = u === 'vh' || u === 'vmin' ? VH : VW;
    return `${Math.round(parseFloat(n) * fator * 100) / 100}px`;
  });
}

type RegraComEstilo = CSSRule & { style?: CSSStyleDeclaration; cssRules?: CSSRuleList };

function ajustarRegras(regras: CSSRuleList | undefined): void {
  if (!regras) return;
  for (let i = 0; i < regras.length; i++) {
    const r = regras[i] as RegraComEstilo;
    const st = r.style;
    if (st && TEM_UNIDADE.test(st.cssText)) {
      const trocas: [string, string, string][] = [];
      for (let k = 0; k < st.length; k++) {
        const prop = st[k];
        const valor = st.getPropertyValue(prop);
        if (TEM_UNIDADE.test(valor)) trocas.push([prop, emPx(valor), st.getPropertyPriority(prop)]);
      }
      for (const [prop, valor, prioridade] of trocas) st.setProperty(prop, valor, prioridade);
    }
    if (r.cssRules) ajustarRegras(r.cssRules);
  }
}

type NoComFolha = (HTMLLinkElement | HTMLStyleElement) & { __ovionVh?: boolean };

function ajustarFolha(no: NoComFolha): void {
  if (no.__ovionVh) return;
  const folha = no.sheet as CSSStyleSheet | null;
  if (!folha) return;
  let regras: CSSRuleList | undefined;
  // Folha de outro endereço (fontes do Google): o navegador não deixa ler. Não usa vh.
  try { regras = folha.cssRules; } catch { return; }
  no.__ovionVh = true;
  ajustarRegras(regras);
}

function ajustarNo(no: Node): void {
  const el = no as NoComFolha;
  if (el.tagName === 'STYLE') { ajustarFolha(el); return; }
  if (el.tagName === 'LINK' && /stylesheet/i.test((el as HTMLLinkElement).rel)) {
    if (el.sheet) ajustarFolha(el);
    else el.addEventListener('load', () => ajustarFolha(el));
  }
}

let ligado = false;

/** Liga o ajuste. Só faz sentido no navegador antigo (classe `legado` do index.html). */
export function ajustarVhNaTvAntiga(): void {
  if (ligado || typeof document === 'undefined') return;
  if (!document.documentElement.classList.contains('legado')) return;
  ligado = true;
  const nos = document.querySelectorAll('link[rel~="stylesheet"], style');
  for (let i = 0; i < nos.length; i++) ajustarNo(nos[i]);
  if (typeof MutationObserver !== 'function') return;
  new MutationObserver((mudancas) => {
    for (const m of mudancas) {
      for (let i = 0; i < m.addedNodes.length; i++) ajustarNo(m.addedNodes[i]);
    }
  }).observe(document.head, { childList: true });
}

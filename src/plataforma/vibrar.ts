/**
 * Vibração ao tocar (resposta tátil), com um padrão para cada tipo de botão.
 *
 * - Android/Chrome: `navigator.vibrate` com o padrão do tipo.
 * - iPhone: o Safari não tem `navigator.vibrate`. Do iOS 17.4 ao 26.4 dá para
 *   usar o "tique" do sistema que o Safari toca ao mudar um interruptor
 *   (`<input type="checkbox" switch>`); a partir do iOS 26.5 a Apple fechou isso
 *   e o iPhone fica sem vibração em sites e PWAs.
 *
 * Um único ouvinte no documento decide o tipo pelo elemento tocado; um botão pode
 * forçar o tipo com `data-vibrar="confirmar"` (ou `data-vibrar="nao"`). Só vibra
 * em toque (não com mouse ou controle remoto). Desliga em Ajustes > Mais.
 */
import { ehTv } from './tv';

export type TipoVibracao = 'toque' | 'aba' | 'selecao' | 'confirmar' | 'perigo' | 'fechar' | 'erro' | 'sucesso';

/** Padrões em ms (vibra, pausa, vibra...). No iPhone vale o número de pulsos. */
const PADROES: Record<TipoVibracao, number[]> = {
  toque: [8],
  aba: [12],
  selecao: [5],
  fechar: [6],
  confirmar: [14, 50, 10],
  sucesso: [10, 40, 10, 40, 18],
  perigo: [28, 60, 28],
  erro: [40, 50, 40, 50, 40],
};

const CHAVE = 'ovion-vibrar';
const EVENTO = 'ovion-vibrar-mudou';

export function vibracaoLigada(): boolean {
  try { return localStorage.getItem(CHAVE) !== '0'; } catch { return true; }
}
export function ligarVibracao(sim: boolean): void {
  try { localStorage.setItem(CHAVE, sim ? '1' : '0'); } catch { /* armazenamento bloqueado */ }
  window.dispatchEvent(new Event(EVENTO));
  if (sim) vibrar('selecao');
}
export function aoMudarVibracao(f: () => void): () => void {
  window.addEventListener(EVENTO, f);
  return () => window.removeEventListener(EVENTO, f);
}

/* ───────────── iPhone: o interruptor escondido ───────────── */

let interruptor: HTMLLabelElement | null = null;
function tiqueDoIphone(): void {
  if (!interruptor) {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;';
    label.dataset.vibrarInterno = '1';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
    interruptor = label;
  }
  interruptor.click();
}

const temVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
const ehIos = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function vibrar(tipo: TipoVibracao = 'toque'): void {
  if (!vibracaoLigada()) return;
  const padrao = PADROES[tipo];
  try {
    if (temVibrate()) { navigator.vibrate(padrao); return; }
    if (!ehIos()) return;
    // Com o teclado aberto, o clique no interruptor tiraria o foco do campo.
    const ativo = document.activeElement as HTMLElement | null;
    if (ativo && (ativo.tagName === 'INPUT' || ativo.tagName === 'TEXTAREA' || ativo.isContentEditable)) return;
    // Um tique por pulso, no ritmo do padrão (vibra + pausa).
    let espera = 0;
    for (let i = 0; i < padrao.length; i += 2) {
      if (espera === 0) tiqueDoIphone(); else window.setTimeout(tiqueDoIphone, espera);
      espera += (padrao[i] || 0) + (padrao[i + 1] || 0) + 30;
    }
  } catch { /* sem vibração */ }
}

/* ───────────── qual vibração para cada botão ───────────── */

const ALVO = 'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="menuitem"], [role="option"], input[type="checkbox"], input[type="radio"], summary, label';
const PERIGO = /\b(remover|excluir|apagar|sair|deletar|encerrar|bloquear|limpar)\b/i;
const FECHAR = /\b(fechar|voltar|cancelar)\b/i;
const CONFIRMAR = /\b(assistir|continuar|salvar|confirmar|entrar|criar|adicionar|baixar|enviar|aplicar|pronto|transmitir)\b/i;

function tipoDo(el: HTMLElement): TipoVibracao | null {
  const forcado = el.closest<HTMLElement>('[data-vibrar]')?.dataset.vibrar;
  if (forcado === 'nao') return null;
  if (forcado && forcado in PADROES) return forcado as TipoVibracao;
  if (el.matches('input[type="checkbox"], input[type="radio"], [role="switch"], [role="option"], [aria-pressed], label')) return 'selecao';
  if (el.matches('[role="tab"]') || el.closest('nav, [role="tablist"], .barra-abas, .barra-celular, .nav-inferior')) return 'aba';
  const texto = `${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''} ${(el.textContent || '').slice(0, 40)}`;
  const classe = typeof el.className === 'string' ? el.className : '';
  if (/perigo|danger|remover|excluir/.test(classe) || PERIGO.test(texto)) return 'perigo';
  if (/fechar|voltar|close/.test(classe) || FECHAR.test(texto)) return 'fechar';
  if (el.matches('[type="submit"]') || /primari|principal|assistir|btn-primary|destaque-play/.test(classe) || CONFIRMAR.test(texto)) return 'confirmar';
  return 'toque';
}

let ultimoPonteiro = '';
let iniciado = false;

export function iniciarVibracao(): void {
  if (iniciado || typeof document === 'undefined' || ehTv()) return;
  if (!temVibrate() && !ehIos()) return;
  iniciado = true;
  document.addEventListener('pointerdown', (e) => { ultimoPonteiro = e.pointerType; }, { capture: true, passive: true });
  document.addEventListener('click', (e) => {
    if (ultimoPonteiro !== 'touch' && ultimoPonteiro !== 'pen') return;
    const alvo = e.target as HTMLElement | null;
    if (!alvo || alvo.closest('[data-vibrar-interno]')) return;
    const el = alvo.closest<HTMLElement>(ALVO);
    if (!el || el.matches(':disabled, [aria-disabled="true"]')) return;
    // O clique no <label> repete o clique no campo: vibra só uma vez.
    if (el.tagName === 'INPUT' && el.closest('label')) return;
    const tipo = tipoDo(el);
    if (tipo) vibrar(tipo);
  }, { capture: true, passive: true });
}

/*
 * Travas da interface pedidas para o app:
 *
 * - Sem zoom de pinça (nem de toque duplo). No iPhone o Safari ignora o
 *   user-scalable=no da página, então o gesto é cancelado à mão.
 * - Sem seleção de texto, nem o menu de segurar o dedo do iPhone (o CSS fica
 *   em travas.css). Campos de digitar continuam normais.
 * - Atalhos das ferramentas do desenvolvedor (F12, Ctrl+Shift+I/J/C,
 *   Ctrl+U) e o clique direito bloqueados.
 *
 * Isso só atrapalha quem tenta: não existe jeito de impedir o DevTools de
 * verdade (dá para abrir pelo menu do navegador). A proteção de verdade está
 * no servidor (chaves só lá, sessão obrigatória, limite de pedidos).
 *
 * Para depurar: localStorage.setItem('saimo-dev', '1') desliga as travas de
 * teclado e clique direito.
 */
import './travas.css'

function modoDev(): boolean {
  try { return import.meta.env.DEV || localStorage.getItem('saimo-dev') === '1' } catch { return false }
}

function ehCampo(alvo: EventTarget | null): boolean {
  return alvo instanceof Element && !!alvo.closest('input, textarea, select, [contenteditable="true"]')
}

function travarZoom(): void {
  const vp = document.querySelector('meta[name="viewport"]')
  if (vp) {
    const atual = vp.getAttribute('content') ?? ''
    const extra = ['maximum-scale=1', 'user-scalable=no'].filter((p) => !atual.includes(p.split('=')[0]))
    if (extra.length) vp.setAttribute('content', [atual, ...extra].join(', '))
  }
  // Safari (iPhone/iPad): gesto de pinça.
  const cancelar = (e: Event) => { if (e.cancelable) e.preventDefault() }
  document.addEventListener('gesturestart', cancelar, { passive: false })
  document.addEventListener('gesturechange', cancelar, { passive: false })
  // Dois dedos se mexendo = pinça (nenhuma tela usa dois dedos para outra coisa).
  // O ouvinte que cancela só existe com dois dedos na tela: um touchmove que
  // pode cancelar, ligado sempre, faz cada quadro da rolagem esperar o JS.
  const pinca = (e: TouchEvent) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault() }
  let ligado = false
  document.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1 && !ligado) { ligado = true; document.addEventListener('touchmove', pinca, { passive: false }) }
  }, { passive: true })
  const soltar = (e: TouchEvent) => {
    if (e.touches.length < 2 && ligado) { ligado = false; document.removeEventListener('touchmove', pinca) }
  }
  document.addEventListener('touchend', soltar, { passive: true })
  document.addEventListener('touchcancel', soltar, { passive: true })
  // App instalado no computador: Ctrl + roda / Ctrl + "+" também dariam zoom.
  if (window.matchMedia?.('(display-mode: standalone)').matches) {
    window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault() }, { passive: false })
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '_', '0'].includes(e.key)) e.preventDefault()
    }, true)
  }
}

function travarDevtools(): void {
  window.addEventListener('keydown', (e) => {
    // O preenchimento automático do Chrome dispara keydown sem key: sem isto, dava erro a cada um.
    const tecla = typeof e.key === 'string' ? e.key : ''
    const k = tecla.length === 1 ? tecla.toLowerCase() : tecla
    const ctrl = e.ctrlKey || e.metaKey
    const bloqueia =
      k === 'F12'
      || (ctrl && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) // Windows/Linux
      || (e.metaKey && e.altKey && ['i', 'j', 'c', 'u'].includes(k)) // Mac
      || (ctrl && !e.shiftKey && !e.altKey && (k === 'u' || k === 's')) // ver código / salvar página
    if (bloqueia) {
      e.preventDefault()
      e.stopPropagation()
    }
  }, true)
  document.addEventListener('contextmenu', (e) => {
    if (!ehCampo(e.target)) e.preventDefault()
  })
  document.addEventListener('dragstart', (e) => {
    if (e.target instanceof HTMLImageElement) e.preventDefault()
  })
}

export function iniciarTravas(): void {
  if (typeof window === 'undefined') return
  document.documentElement.classList.add('travado')
  travarZoom()
  if (!modoDev()) travarDevtools()
}

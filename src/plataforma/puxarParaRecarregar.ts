/*
 * Puxar para recarregar (celular e iPad).
 *
 * Com a página no topo, puxar para baixo com o dedo mostra uma bolinha com a
 * seta; soltando depois do ponto certo a página recarrega. O app instalado na
 * tela de início do iPhone/iPad não tem o gesto nativo do Safari, e no Chrome
 * do Android o nativo é desligado para não recarregar duas vezes.
 *
 * Não vale dentro do player, de janelas e painéis por cima (tudo que é
 * position: fixed), de listas que rolam sozinhas e já desceram, nem quando o
 * dedo corre de lado (fileiras de cartões).
 */
import './puxarParaRecarregar.css'

const LIMIAR = 70 // px de puxão (já amortecido) para recarregar
const MAXIMO = 120
const AMORTECE = 0.5

function ehToque(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches || (navigator.maxTouchPoints || 0) > 0
}

function rolagemTravada(): boolean {
  const b = getComputedStyle(document.body)
  const h = getComputedStyle(document.documentElement)
  return b.overflowY === 'hidden' || h.overflowY === 'hidden'
}

/** O dedo começou num lugar onde puxar não deve recarregar? */
function alvoBloqueado(alvo: EventTarget | null): boolean {
  let el = alvo instanceof Element ? alvo : null
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.matches('input, textarea, select, video, [contenteditable="true"], [data-sem-puxar]')) return true
    const est = getComputedStyle(el)
    // Player, janelas, menus e barras presas na tela.
    if (est.position === 'fixed') return true
    // Lista com rolagem própria que não está no topo: o puxão é dela.
    if ((est.overflowY === 'auto' || est.overflowY === 'scroll') && el.scrollTop > 0) return true
    el = el.parentElement
  }
  return false
}

export function iniciarPuxarParaRecarregar(): void {
  if (import.meta.env.VITE_TV || typeof window === 'undefined' || !ehToque()) return

  document.documentElement.classList.add('puxar-ativo')

  const bolinha = document.createElement('div')
  bolinha.className = 'puxar-recarregar'
  bolinha.setAttribute('aria-hidden', 'true')
  bolinha.innerHTML =
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>'
  const montar = () => { if (!bolinha.isConnected) document.body.appendChild(bolinha) }

  let inicioX = 0
  let inicioY = 0
  let estado: 'parado' | 'esperando' | 'puxando' | 'recarregando' = 'parado'
  let distancia = 0

  const desenhar = () => {
    const pronto = distancia >= LIMIAR
    bolinha.style.transform = `translate(-50%, ${distancia - 56}px)`
    bolinha.style.opacity = String(Math.min(1, distancia / 40))
    const svg = bolinha.firstElementChild as SVGElement | null
    if (svg) svg.style.transform = `rotate(${(distancia / LIMIAR) * 270}deg)`
    bolinha.classList.toggle('pronto', pronto)
  }

  const recolher = () => {
    estado = 'parado'
    distancia = 0
    bolinha.classList.add('voltando')
    bolinha.classList.remove('pronto')
    bolinha.style.transform = 'translate(-50%, -56px)'
    bolinha.style.opacity = '0'
  }

  document.addEventListener('touchstart', (e) => {
    if (estado === 'recarregando') return
    estado = 'parado'
    if (e.touches.length !== 1) return
    if (window.scrollY > 0 || document.scrollingElement && document.scrollingElement.scrollTop > 0) return
    if (rolagemTravada() || alvoBloqueado(e.target)) return
    inicioX = e.touches[0].clientX
    inicioY = e.touches[0].clientY
    estado = 'esperando'
  }, { passive: true })

  document.addEventListener('touchmove', (e) => {
    if (estado !== 'esperando' && estado !== 'puxando') return
    if (e.touches.length !== 1) { recolher(); return }
    const dx = e.touches[0].clientX - inicioX
    const dy = e.touches[0].clientY - inicioY

    if (estado === 'esperando') {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { estado = 'parado'; return } // fileira de lado
      if (dy < -5) { estado = 'parado'; return } // rolando para baixo normal
      if (dy < 10) return
      if (window.scrollY > 0) { estado = 'parado'; return }
      estado = 'puxando'
      montar()
      bolinha.classList.remove('voltando')
    }

    distancia = Math.min(MAXIMO, Math.max(0, (dy - 10) * AMORTECE))
    if (e.cancelable) e.preventDefault() // sem o "elástico" da página junto
    desenhar()
  }, { passive: false })

  const soltar = () => {
    if (estado !== 'puxando') { if (estado === 'esperando') estado = 'parado'; return }
    if (distancia >= LIMIAR) {
      estado = 'recarregando'
      bolinha.classList.remove('pronto')
      bolinha.classList.add('voltando', 'girando')
      bolinha.style.transform = `translate(-50%, ${LIMIAR - 56}px)`
      bolinha.style.opacity = '1'
      setTimeout(() => window.location.reload(), 150)
    } else {
      recolher()
    }
  }
  document.addEventListener('touchend', soltar, { passive: true })
  document.addEventListener('touchcancel', () => { if (estado !== 'recarregando') recolher() }, { passive: true })
}

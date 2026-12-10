/*
 * Efeito de mola nas pontas da rolagem (como no iPhone), em todo aparelho.
 *
 * - Dedo: ao chegar no topo ou no fim e continuar puxando, a página estica
 *   (cada vez mais dura, como borracha) e volta com uma molinha ao soltar.
 *   No topo, puxar além do ponto certo recarrega (a bolinha com a seta).
 * - Rolagem rápida que bate na ponta (o "embalo" do dedo) dá um quiquezinho.
 * - Computador com mouse (fora do Mac, que já tem o seu): a roda na ponta
 *   também quica de leve.
 *
 * Quem se mexe é o #root com `position: relative; top`, nunca com transform:
 * transform prenderia ao #root tudo que é position: fixed (barra de baixo,
 * mini-player, janelas) e eles pulariam de lugar. Fora do gesto o #root fica
 * sem estilo nenhum.
 *
 * Não vale na TV, com o player aberto (a página trava), em janelas e painéis
 * por cima, em listas com rolagem própria, nem com "Animações reduzidas".
 */
import './elastico.css'

const LIMIAR = 70 // px de puxão (já amortecido) para recarregar
const FOLGA = 8 // px de dedo antes de decidir se é de lado ou em pé
const RIGIDEZ = 230
const AMORTECIMENTO = 21 // um pouco abaixo do crítico: passa um tiquinho e assenta
const MAX_QUIQUE = 60 // px no máximo de um quique de embalo ou da roda

function ehToque(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches || (navigator.maxTouchPoints || 0) > 0
}

function semAnimacao(): boolean {
  return document.documentElement.dataset.animacoes === 'reduzidas'
    || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function rolagemTravada(): boolean {
  const b = getComputedStyle(document.body)
  const h = getComputedStyle(document.documentElement)
  return b.overflowY === 'hidden' || h.overflowY === 'hidden'
}

/** O gesto começou num lugar que tem rolagem ou comportamento próprio? */
function alvoBloqueado(alvo: EventTarget | null): boolean {
  let el = alvo instanceof Element ? alvo : null
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.matches('input, textarea, select, video, [contenteditable="true"], [data-sem-puxar]')) return true
    const est = getComputedStyle(el)
    // Player, janelas, menus e barras presas na tela.
    if (est.position === 'fixed') return true
    // Lista que rola sozinha (e tem o que rolar): o gesto é dela.
    if ((est.overflowY === 'auto' || est.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1) return true
    el = el.parentElement
  }
  return false
}

const rolagem = () => document.scrollingElement || document.documentElement
const noTopo = () => rolagem().scrollTop <= 0
const noFim = () => {
  const r = rolagem()
  return r.scrollTop + window.innerHeight >= r.scrollHeight - 2
}

/** Borracha: estica fácil no começo e cada vez mais duro (fórmula do iOS). */
function borracha(px: number): number {
  const d = window.innerHeight || 800
  return (1 - 1 / ((px * 0.55) / d + 1)) * d
}

export function iniciarElastico(): void {
  if (import.meta.env.VITE_TV || typeof window === 'undefined') return
  if (document.documentElement.classList.contains('modo-tv')) return

  const toque = ehToque()
  // Mac (trackpad) já tem a mola do sistema; sem toque, só o quique da roda.
  const mac = /Mac/.test(navigator.platform) && !toque
  if (!toque && mac) return

  if (toque) document.documentElement.classList.add('elastico-ativo')

  // ── A mola: posição e velocidade do #root, animadas por quadro ──
  let raiz: HTMLElement | null = null
  let x = 0
  let v = 0
  let quadro = 0
  let ultimo = 0
  let segurando = false

  const aplicar = (valor: number) => {
    raiz = raiz?.isConnected ? raiz : document.getElementById('root')
    if (!raiz) return
    if (Math.abs(valor) < 0.5) {
      raiz.style.removeProperty('position')
      raiz.style.removeProperty('top')
    } else {
      raiz.style.position = 'relative'
      raiz.style.top = `${valor.toFixed(1)}px`
    }
  }

  const passo = (t: number) => {
    const dt = Math.min(0.032, Math.max(0.001, (t - ultimo) / 1000))
    ultimo = t
    if (segurando) { quadro = 0; return }
    v += (-RIGIDEZ * x - AMORTECIMENTO * v) * dt
    x += v * dt
    if (Math.abs(x) < 0.4 && Math.abs(v) < 4) {
      x = 0; v = 0; aplicar(0); quadro = 0
      return
    }
    aplicar(x)
    quadro = requestAnimationFrame(passo)
  }

  const soltarMola = () => {
    segurando = false
    if (!quadro) { ultimo = performance.now(); quadro = requestAnimationFrame(passo) }
  }

  /** Empurrão de embalo (rolagem rápida ou roda batendo na ponta). */
  const quicar = (velocidade: number) => {
    if (segurando || semAnimacao() || rolagemTravada()) return
    // Velocidade inicial que leva a mola até ~MAX_QUIQUE px, no máximo.
    const teto = MAX_QUIQUE * 9
    v = Math.max(-teto, Math.min(teto, v + velocidade))
    soltarMola()
  }

  if (toque) iniciarDedo()
  else iniciarRoda()

  // ── Embalo: a rolagem chegou na ponta ainda rápida ──
  let ultimaPos = rolagem().scrollTop
  let ultimaHora = performance.now()
  let velRolagem = 0
  let dedoNaTela = false
  window.addEventListener('scroll', () => {
    const agora = performance.now()
    const pos = rolagem().scrollTop
    const dt = agora - ultimaHora
    const salto = pos - ultimaPos
    // Só rolagem contínua conta: um pulo (troca de tela, scrollTo) não quica.
    velRolagem = dt > 0 && dt < 80 && Math.abs(salto) < 400 ? salto / dt : 0 // px/ms
    ultimaPos = pos
    ultimaHora = agora
    if (dedoNaTela || !toque) return
    if (Math.abs(velRolagem) < 1.2) return
    if (velRolagem < 0 && noTopo()) quicar(Math.min(4, -velRolagem) * 90)
    else if (velRolagem > 0 && noFim()) quicar(-Math.min(4, velRolagem) * 90)
  }, { passive: true })

  // ── Dedo (celular e tablet) ──
  function iniciarDedo() {
    const bolinha = document.createElement('div')
    bolinha.className = 'puxar-recarregar'
    bolinha.setAttribute('aria-hidden', 'true')
    bolinha.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'
      + '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>'
    const montar = () => { if (!bolinha.isConnected) document.body.appendChild(bolinha) }

    let inicioX = 0
    let inicioY = 0
    let base = 0 // onde o dedo estava quando a ponta foi alcançada
    let ponta: 'topo' | 'fim' | null = null
    let estado: 'parado' | 'decidindo' | 'vertical' | 'recarregando' = 'parado'
    let podeRecarregar = false
    let distancia = 0

    const desenharBolinha = () => {
      if (!podeRecarregar || ponta !== 'topo') return
      montar()
      bolinha.classList.remove('voltando')
      bolinha.style.transform = `translate(-50%, ${Math.min(distancia, 110) - 56}px)`
      bolinha.style.opacity = String(Math.min(1, distancia / 40))
      const svg = bolinha.firstElementChild as SVGElement | null
      if (svg) svg.style.transform = `rotate(${(distancia / LIMIAR) * 270}deg)`
      bolinha.classList.toggle('pronto', distancia >= LIMIAR)
    }

    const recolherBolinha = () => {
      bolinha.classList.add('voltando')
      bolinha.classList.remove('pronto')
      bolinha.style.transform = 'translate(-50%, -56px)'
      bolinha.style.opacity = '0'
    }

    document.addEventListener('touchstart', (e) => {
      dedoNaTela = true
      if (estado === 'recarregando') return
      estado = 'parado'
      ponta = null
      if (e.touches.length !== 1) return
      if (semAnimacao() || rolagemTravada() || alvoBloqueado(e.target)) return
      inicioX = e.touches[0].clientX
      inicioY = e.touches[0].clientY
      podeRecarregar = noTopo()
      // Pegou a página ainda voltando: continua dali, sem pulo.
      if (x !== 0) {
        segurando = true
        ponta = x > 0 ? 'topo' : 'fim'
        // Acha o "base" que daria o x de agora com o dedo onde está.
        let px = 0
        while (borracha(px) < Math.abs(x) && px < 4000) px += 4
        base = ponta === 'topo' ? inicioY - px : inicioY + px
        v = 0
      }
      estado = 'decidindo'
    }, { passive: true })

    document.addEventListener('touchmove', (e) => {
      if (estado !== 'decidindo' && estado !== 'vertical') return
      if (e.touches.length !== 1) { terminar(); return }
      const y = e.touches[0].clientY
      const dx = e.touches[0].clientX - inicioX
      const dy = y - inicioY

      if (estado === 'decidindo') {
        if (Math.abs(dx) < FOLGA && Math.abs(dy) < FOLGA) return
        if (Math.abs(dx) > Math.abs(dy)) { estado = 'parado'; terminar(); return } // fileira de lado
        estado = 'vertical'
      }

      if (!ponta) {
        // Rolando normal até bater numa ponta, no mesmo gesto.
        if (dy > 0 && noTopo()) { ponta = 'topo'; base = y }
        else if (dy < 0 && noFim()) { ponta = 'fim'; base = y }
        else return
        segurando = true
        v = 0
        if (quadro) { cancelAnimationFrame(quadro); quadro = 0 }
      }

      const puxao = ponta === 'topo' ? y - base : base - y
      if (puxao === 0) return
      if (puxao < 0) {
        // Voltou para dentro: devolve a rolagem ao navegador.
        x = 0; aplicar(0); distancia = 0
        ponta = null; segurando = false
        if (podeRecarregar) recolherBolinha()
        return
      }
      distancia = borracha(puxao)
      x = ponta === 'topo' ? distancia : -distancia
      aplicar(x)
      desenharBolinha()
      if (e.cancelable) e.preventDefault() // sem o elástico do navegador junto
    }, { passive: false })

    function terminar() {
      if (estado === 'recarregando') return
      const recarregar = podeRecarregar && ponta === 'topo' && distancia >= LIMIAR
      estado = 'parado'
      ponta = null
      if (recarregar) {
        estado = 'recarregando'
        bolinha.classList.remove('pronto')
        bolinha.classList.add('voltando', 'girando')
        bolinha.style.transform = `translate(-50%, ${LIMIAR - 56}px)`
        bolinha.style.opacity = '1'
        // A página fica um pouco aberta enquanto recarrega, como no iPhone.
        segurando = false
        x = Math.max(x, LIMIAR * 0.8)
        aplicar(x)
        setTimeout(() => window.location.reload(), 150)
        return
      }
      distancia = 0
      if (podeRecarregar) recolherBolinha()
      soltarMola()
    }

    document.addEventListener('touchend', (e) => {
      if (e.touches.length === 0) dedoNaTela = false
      if (estado !== 'parado' || segurando) terminar()
    }, { passive: true })
    document.addEventListener('touchcancel', () => {
      dedoNaTela = false
      terminar()
    }, { passive: true })
  }

  // ── Roda do mouse (Windows, Linux, Chromebook) ──
  function iniciarRoda() {
    let ultimoQuique = 0
    window.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.deltaY === 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      const agora = performance.now()
      if (agora - ultimoQuique < 250) return // um quique por "batida", não um por tique da roda
      const paraCima = e.deltaY < 0
      if (paraCima ? !noTopo() : !noFim()) return
      if (alvoBloqueado(e.target)) return
      ultimoQuique = agora
      const forca = Math.min(1, Math.abs(e.deltaY) / 100)
      quicar((paraCima ? 1 : -1) * (180 + 220 * forca))
    }, { passive: true })
  }
}

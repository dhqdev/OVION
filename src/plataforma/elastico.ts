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
import { conferirAtualizacao } from './atualizacao'

/**
 * Puxar para atualizar sem recarregar a página: a tela aberta (o Início, por
 * exemplo) ouve este evento e chama `esperar(promessa)` com a busca dos dados
 * novos. A bolinha gira até a promessa terminar e a página volta no lugar,
 * sem a tela de abertura e sem as fileiras voltarem para os esqueletos.
 * Se nenhuma tela ouvir, recarrega a página como antes.
 */
export const EVENTO_PUXAR_ATUALIZAR = 'ovion:puxar-atualizar'
export interface DetalhePuxarAtualizar {
  /** Segura a bolinha girando até a promessa acabar. */
  esperar(p: Promise<unknown>): void
  /**
   * Roda `fn` só depois que a página voltou ao lugar. Trocar as fileiras
   * enquanto a mola volta fazia o React redesenhar centenas de capas no meio
   * da animação: era o engasgo ao soltar o dedo.
   */
  depois(fn: () => void): void
}

const LIMIAR = 70 // px de puxão (já amortecido) para recarregar
const FOLGA = 8 // px de dedo antes de decidir se é de lado ou em pé
const RIGIDEZ = 230
const AMORTECIMENTO = 21 // um pouco abaixo do crítico: passa um tiquinho e assenta
const MAX_QUIQUE = 60 // px no máximo de um quique de embalo ou da roda

function ehToque(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches || (navigator.maxTouchPoints || 0) > 0
}

function semAnimacao(): boolean {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function rolagemTravada(): boolean {
  const b = getComputedStyle(document.body)
  const h = getComputedStyle(document.documentElement)
  return b.overflowY === 'hidden' || h.overflowY === 'hidden'
}

/**
 * Onde o gesto vai esticar. `null` = bloqueado (campo, player, janela por
 * cima); `document` = a página; um elemento = lista com rolagem própria (a
 * lista de canais do Ao vivo, por exemplo).
 *
 * Fileiras de lado (overflow-x) também têm overflow-y "auto" calculado e,
 * às vezes, uns pixels a mais de altura: antes elas contavam como lista em pé
 * e bloqueavam a mola em quase toda a tela do iPhone (Início, Filmes).
 */
type Alvo = Document | HTMLElement

function acharAlvo(alvo: EventTarget | null): Alvo | null {
  let el = alvo instanceof Element ? alvo : null
  let lista: HTMLElement | null = null
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.matches('input, textarea, select, video, [contenteditable="true"], [data-sem-puxar]')) return null
    const est = getComputedStyle(el)
    // Player, janelas, menus e barras presas na tela. Exceção: tela inteira
    // presa (o Ao vivo é um bloco fixo) com uma lista que rola dentro dela.
    if (est.position === 'fixed') {
      return lista && !lista.closest('[role="dialog"], [aria-modal="true"]') ? lista : null
    }
    if (!lista && el instanceof HTMLElement && (est.overflowY === 'auto' || est.overflowY === 'scroll')) {
      const sobraY = el.scrollHeight - el.clientHeight
      const deLado = (est.overflowX === 'auto' || est.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1
      if (sobraY > 8 && !(deLado && sobraY < 40)) lista = el
    }
    el = el.parentElement
  }
  return lista ?? document
}

const rolagem = () => document.scrollingElement || document.documentElement
const posicao = (a: Alvo) => (a === document ? rolagem().scrollTop : (a as HTMLElement).scrollTop)
const noTopo = (a: Alvo) => posicao(a) <= 0
const noFim = (a: Alvo) => {
  if (a === document) {
    const r = rolagem()
    return r.scrollTop + window.innerHeight >= r.scrollHeight - 2
  }
  const el = a as HTMLElement
  // Lista que ainda vai desenhar mais itens (data-carregando-mais, como a de
  // canais): o fim de agora não é o fim, então não estica nem quica ali.
  if (el.dataset.carregandoMais) return false
  return el.scrollTop + el.clientHeight >= el.scrollHeight - 2
}

/** Borracha: estica fácil no começo e cada vez mais duro (fórmula do iOS). */
function borracha(px: number): number {
  const d = window.innerHeight || 800
  return (1 - 1 / ((px * 0.55) / d + 1)) * d
}

function ehIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

/**
 * Puxar para atualizar no iPhone sem mexer no gesto: com a mola do sistema,
 * a página passa do topo e `scrollY` fica negativo. Todos os ouvintes são
 * passivos (a rolagem nunca espera o JavaScript).
 */
function iniciarNoIos(): void {
  document.documentElement.classList.add('elastico-nativo')
  const bolinha = document.createElement('div')
  bolinha.className = 'puxar-recarregar'
  bolinha.setAttribute('aria-hidden', 'true')
  bolinha.innerHTML =
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>'
  let dedo = false
  let pode = false
  let puxado = 0
  let girando = false
  let quadro = 0

  const desenhar = () => {
    quadro = 0
    if (!pode || girando) return
    if (!bolinha.isConnected) document.body.appendChild(bolinha)
    bolinha.classList.remove('voltando')
    bolinha.style.transform = `translate(-50%, ${Math.min(puxado, 110) - 56}px)`
    bolinha.style.opacity = String(Math.min(1, puxado / 40))
    const svg = bolinha.firstElementChild as SVGElement | null
    if (svg) svg.style.transform = `rotate(${(puxado / LIMIAR) * 270}deg)`
    bolinha.classList.toggle('pronto', puxado >= LIMIAR)
  }
  const recolher = () => {
    bolinha.classList.add('voltando')
    bolinha.classList.remove('pronto', 'girando')
    bolinha.style.transform = 'translate(-50%, -56px)'
    bolinha.style.opacity = '0'
  }
  const medir = () => {
    if (!dedo || !pode) return
    puxado = Math.max(0, -(window.scrollY || 0))
    if (!quadro) quadro = requestAnimationFrame(desenhar)
  }

  document.addEventListener('touchstart', (e) => {
    dedo = true
    puxado = 0
    pode = !girando && e.touches.length === 1 && !semAnimacao() && !rolagemTravada()
      && acharAlvo(e.target) === document && (window.scrollY || 0) <= 0
  }, { passive: true })
  document.addEventListener('touchmove', medir, { passive: true })
  window.addEventListener('scroll', medir, { passive: true })
  document.addEventListener('touchend', (e) => {
    if (e.touches.length) return
    dedo = false
    if (!pode) return
    pode = false
    if (puxado < LIMIAR) { recolher(); return }
    girando = true
    bolinha.classList.remove('pronto')
    bolinha.classList.add('voltando', 'girando')
    bolinha.style.transform = `translate(-50%, ${LIMIAR - 56}px)`
    bolinha.style.opacity = '1'
    const tarefas: Promise<unknown>[] = []
    const finais: (() => void)[] = []
    window.dispatchEvent(new CustomEvent(EVENTO_PUXAR_ATUALIZAR, {
      detail: { esperar: (p) => { tarefas.push(p) }, depois: (fn) => { finais.push(fn) } } satisfies DetalhePuxarAtualizar,
    }))
    if (!tarefas.length) { setTimeout(() => window.location.reload(), 150); return }
    tarefas.push(conferirAtualizacao().catch(() => {}))
    const inicio = performance.now()
    void Promise.race([Promise.allSettled(tarefas), new Promise((r) => setTimeout(r, 8000))]).then(async () => {
      const falta = 450 - (performance.now() - inicio)
      if (falta > 0) await new Promise((r) => setTimeout(r, falta))
      girando = false
      recolher()
      for (const fn of finais) { try { fn() } catch (err) { console.error(err) } }
    })
  }, { passive: true })
  document.addEventListener('touchcancel', () => { dedo = false; if (pode) { pode = false; recolher() } }, { passive: true })
}

export function iniciarElastico(): void {
  if (import.meta.env.VITE_TV || typeof window === 'undefined') return
  if (document.documentElement.classList.contains('modo-tv')) return

  const toque = ehToque()
  // Mac (trackpad) já tem a mola do sistema; sem toque, só o quique da roda.
  const mac = /Mac/.test(navigator.platform) && !toque
  if (!toque && mac) return

  // iPhone e iPad: a mola é a do próprio sistema (a nossa, desenhada com o
  // dedo, brigava com a dele no app instalado e a página travava na ponta).
  // Só o puxar para atualizar é nosso, lido sem segurar o gesto.
  if (ehIos()) { iniciarNoIos(); return }

  if (toque) document.documentElement.classList.add('elastico-ativo')

  // ── A mola ──
  // Quem se mexe é a tela aberta (cada filho dela que não é fixo) ou a lista,
  // só com `translate`: nada de refazer o layout nem pintar a página a cada
  // quadro. Antes era `top` no #root, que repintava o Início inteiro (centenas
  // de capas) em todo quadro do puxão: no celular, travava muito.
  // A volta é uma animação do navegador (Web Animations) com a trajetória da
  // mola já calculada: o compositor a faz sozinho, mesmo com o app ocupado
  // desenhando as fileiras novas.
  let x = 0
  let v = 0
  let segurando = false
  // Quem se mexe agora: a página ou uma lista com rolagem própria.
  let movendo: Alvo = document
  let camadas: HTMLElement[] = []
  let animacoes: Animation[] = []
  let trajeto: { pontos: number[]; inicio: number } | null = null
  let fimDoTrajeto = 0
  let rafTrajeto = 0
  const QUADRO_MS = 1000 / 60
  const TEM_TRANSLATE = typeof CSS !== 'undefined' && !!CSS.supports?.('translate', '0px 1px')
  const TEM_WAAPI = typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function'

  /** O que se move: os filhos da tela aberta que não são fixos (a barra de baixo e o topo fixo ficam). */
  const camadasDe = (a: Alvo): HTMLElement[] => {
    if (a !== document) return [a as HTMLElement]
    const tela = document.querySelector<HTMLElement>('#root .tela, #root .page-container')
    const pai = tela ?? document.getElementById('root')
    if (!pai) return []
    const out: HTMLElement[] = []
    for (const el of Array.from(pai.children)) {
      if (!(el instanceof HTMLElement)) continue
      const est = getComputedStyle(el)
      if (est.position === 'fixed' || est.display === 'none') continue
      out.push(el)
    }
    return out
  }

  const valorCss = (p: number) => (TEM_TRANSLATE ? `0 ${p.toFixed(1)}px` : `translate3d(0, ${p.toFixed(1)}px, 0)`)

  /** Põe a posição nas camadas (sem animação). Em zero, devolve tudo como era. */
  const aplicar = (valor: number) => {
    if (Math.abs(valor) < 0.5) {
      for (const el of camadas) {
        if (TEM_TRANSLATE) el.style.removeProperty('translate')
        else el.style.removeProperty('transform')
        el.style.removeProperty('will-change')
      }
      camadas = []
      return
    }
    if (!camadas.length || !camadas[0].isConnected) {
      camadas = camadasDe(movendo)
      for (const el of camadas) el.style.willChange = 'transform'
    }
    const css = valorCss(valor)
    for (const el of camadas) {
      if (TEM_TRANSLATE) el.style.translate = css
      else el.style.transform = css
    }
  }

  const pararAnimacoes = () => {
    for (const an of animacoes) { try { an.cancel() } catch { /* já foi */ } }
    animacoes = []
    trajeto = null
    window.clearTimeout(fimDoTrajeto)
    cancelAnimationFrame(rafTrajeto)
  }

  const posicaoAgora = (): number => {
    if (!trajeto) return x
    const i = Math.min(trajeto.pontos.length - 1, Math.max(0, Math.round((performance.now() - trajeto.inicio) / QUADRO_MS)))
    return trajeto.pontos[i]
  }

  /** Para a mola onde ela está agora (o dedo voltou a pegar a página). */
  const pararMola = () => {
    if (!trajeto) return
    const agora = posicaoAgora()
    pararAnimacoes()
    x = agora; v = 0
    aplicar(x)
  }

  /** A trajetória da mola, quadro a quadro, de `x0` (com velocidade `v0`) até `alvo`. */
  const trajetoDaMola = (x0: number, v0: number, alvo: number): number[] => {
    const pontos = [x0]
    let p = x0 - alvo
    let vel = v0
    const dt = 1 / 240
    for (let q = 0; q < 150; q++) {
      for (let i = 0; i < 4; i++) { vel += (-RIGIDEZ * p - AMORTECIMENTO * vel) * dt; p += vel * dt }
      pontos.push(p + alvo)
      if (Math.abs(p) < 0.4 && Math.abs(vel) < 4) break
    }
    pontos[pontos.length - 1] = alvo
    return pontos
  }

  /** Anima as camadas pela trajetória; ao fim, fica parado no último ponto. */
  const animar = (pontos: number[], aoAcabar?: () => void) => {
    pararAnimacoes()
    const final = pontos[pontos.length - 1]
    const acabar = () => {
      pararAnimacoes()
      x = final; v = 0
      aplicar(final)
      aoAcabar?.()
    }
    if (pontos.length < 2) { acabar(); return }
    if (!camadas.length || !camadas[0].isConnected) aplicar(pontos[0] || 0.6)
    const duracao = (pontos.length - 1) * QUADRO_MS
    trajeto = { pontos, inicio: performance.now() }
    if (TEM_WAAPI && camadas.length) {
      const quadros = pontos.map((p) => (TEM_TRANSLATE ? { translate: valorCss(p) } : { transform: valorCss(p) }))
      animacoes = camadas.map((el) => el.animate(quadros, { duration: duracao, easing: 'linear', fill: 'forwards' }))
      // O fim vem pelo relógio (e não por onfinish): uma aba em segundo plano não segura a página fora do lugar.
      fimDoTrajeto = window.setTimeout(acabar, duracao + 16)
    } else {
      const quadro = () => {
        if (!trajeto) return
        const i = Math.round((performance.now() - trajeto.inicio) / QUADRO_MS)
        if (i >= pontos.length - 1) { acabar(); return }
        aplicar(pontos[i])
        rafTrajeto = requestAnimationFrame(quadro)
      }
      rafTrajeto = requestAnimationFrame(quadro)
    }
  }

  /** Troca quem se mexe; o anterior volta ao lugar na hora. */
  const moverEm = (a: Alvo) => {
    if (a === movendo) return
    pararAnimacoes()
    if (x !== 0) aplicar(0)
    camadas = []
    x = 0; v = 0
    movendo = a
  }

  const soltarMola = (aoAcabar?: () => void) => {
    segurando = false
    animar(trajetoDaMola(x, v, 0), aoAcabar)
  }

  /** Leva a página até `alvo` e a deixa parada lá (enquanto atualiza). */
  const segurarEm = (alvo: number) => {
    segurando = true
    animar(trajetoDaMola(x, 0, alvo))
  }

  /** Empurrão de embalo (rolagem rápida ou roda batendo na ponta). */
  const quicar = (a: Alvo, velocidade: number) => {
    if (segurando || semAnimacao() || rolagemTravada()) return
    moverEm(a)
    pararMola()
    // Velocidade inicial que leva a mola até ~MAX_QUIQUE px, no máximo.
    const teto = MAX_QUIQUE * 9
    v = Math.max(-teto, Math.min(teto, velocidade))
    soltarMola()
  }

  if (toque) iniciarDedo()
  else iniciarRoda()

  // ── Embalo: a rolagem (da página ou de uma lista) chegou na ponta ainda rápida ──
  const ultimas = new WeakMap<object, { pos: number; hora: number }>()
  let dedoNaTela = false
  document.addEventListener('scroll', (e) => {
    const a: Alvo = e.target === document || e.target === document.documentElement || e.target === document.body
      ? document : e.target as HTMLElement
    const agora = performance.now()
    const pos = posicao(a)
    const antes = ultimas.get(a)
    ultimas.set(a, { pos, hora: agora })
    if (!antes || dedoNaTela || !toque) return
    const dt = agora - antes.hora
    const salto = pos - antes.pos
    // Só rolagem contínua conta: um pulo (troca de tela, scrollTo) não quica.
    const vel = dt > 0 && dt < 80 && Math.abs(salto) < 400 ? salto / dt : 0 // px/ms
    if (Math.abs(vel) < 1.2) return
    if (a !== document && acharAlvo(a) !== a) return // lista dentro de janela por cima
    if (vel < 0 && noTopo(a)) quicar(a, Math.min(4, -vel) * 90)
    else if (vel > 0 && noFim(a)) quicar(a, -Math.min(4, vel) * 90)
  }, { passive: true, capture: true })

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
    let alvoGesto: Alvo = document
    let estado: 'parado' | 'decidindo' | 'vertical' | 'recarregando' = 'parado'
    let podeRecarregar = false
    let distancia = 0
    let desenhoPendente = 0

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
      if (semAnimacao() || rolagemTravada()) return
      const achado = acharAlvo(e.target)
      if (!achado) return
      alvoGesto = achado
      inicioX = e.touches[0].clientX
      inicioY = e.touches[0].clientY
      // Recarregar só puxando a página, não uma lista.
      podeRecarregar = alvoGesto === document && noTopo(document)
      // Pegou a página ainda voltando: continua dali, sem pulo.
      if (movendo === alvoGesto) pararMola()
      if (x !== 0 && movendo === alvoGesto) {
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
        if (dy > 0 && noTopo(alvoGesto)) { ponta = 'topo'; base = y }
        else if (dy < 0 && noFim(alvoGesto)) { ponta = 'fim'; base = y }
        else return
        moverEm(alvoGesto)
        pararMola()
        segurando = true
        v = 0
      }

      const puxao = ponta === 'topo' ? y - base : base - y
      if (puxao === 0) return
      if (puxao < 0) {
        // Voltou para dentro: devolve a rolagem ao navegador.
        if (desenhoPendente) { cancelAnimationFrame(desenhoPendente); desenhoPendente = 0 }
        x = 0; aplicar(0); distancia = 0
        ponta = null; segurando = false
        if (podeRecarregar) recolherBolinha()
        return
      }
      distancia = borracha(puxao)
      x = ponta === 'topo' ? distancia : -distancia
      // O iPhone manda mais de um touchmove por quadro: mexer no #root a
      // cada um refazia o layout da página inteira várias vezes por quadro.
      // Junta tudo num só desenho, no próximo quadro.
      if (!desenhoPendente) {
        desenhoPendente = requestAnimationFrame(() => {
          desenhoPendente = 0
          if (!segurando) return // soltou antes do quadro: a mola já cuida
          aplicar(x)
          desenharBolinha()
        })
      }
    }, { passive: true })

    // Segurar o gesto do navegador (o elástico dele junto com o nosso) só é
    // preciso com a página esticada. Um ouvinte de touchmove que pode cancelar
    // faz o navegador esperar o JavaScript a cada quadro da rolagem: com o app
    // ocupado (capas chegando, React desenhando), a rolagem engasgava. Por isso
    // ele só existe enquanto o dedo começa numa ponta.
    const segurarNavegador = (e: TouchEvent) => {
      if (ponta && x !== 0 && e.cancelable) e.preventDefault()
    }
    let segurandoNavegador = false
    const ligarSegurar = (ligar: boolean) => {
      if (ligar === segurandoNavegador) return
      segurandoNavegador = ligar
      if (ligar) document.addEventListener('touchmove', segurarNavegador, { passive: false })
      else document.removeEventListener('touchmove', segurarNavegador)
    }
    document.addEventListener('touchstart', () => {
      ligarSegurar(estado === 'decidindo' && (noTopo(alvoGesto) || noFim(alvoGesto) || x !== 0))
    }, { passive: true })

    function terminar() {
      if (estado === 'recarregando') return
      if (desenhoPendente) { cancelAnimationFrame(desenhoPendente); desenhoPendente = 0 }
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
        pararMola()
        segurarEm(LIMIAR * 0.8)
        void atualizarNaTela()
        return
      }
      distancia = 0
      if (podeRecarregar) recolherBolinha()
      soltarMola()
    }

    async function atualizarNaTela() {
      const tarefas: Promise<unknown>[] = []
      const finais: (() => void)[] = []
      const detalhe: DetalhePuxarAtualizar = {
        esperar: (p) => { tarefas.push(p) },
        depois: (fn) => { finais.push(fn) },
      }
      window.dispatchEvent(new CustomEvent(EVENTO_PUXAR_ATUALIZAR, { detail: detalhe }))
      if (!tarefas.length) {
        setTimeout(() => window.location.reload(), 150)
        return
      }
      tarefas.push(conferirAtualizacao().catch(() => {}))
      const inicio = performance.now()
      // Nunca prende a página aberta: no máximo 8 s girando.
      await Promise.race([Promise.allSettled(tarefas), new Promise((r) => setTimeout(r, 8000))])
      // Um giro mínimo, senão a bolinha pisca e parece que nada aconteceu.
      const falta = 450 - (performance.now() - inicio)
      if (falta > 0) await new Promise((r) => setTimeout(r, falta))
      estado = 'parado'
      distancia = 0
      bolinha.classList.remove('girando')
      recolherBolinha()
      soltarMola(() => {
        for (const fn of finais) { try { fn() } catch (e) { console.error(e) } }
      })
    }

    document.addEventListener('touchend', (e) => {
      if (e.touches.length === 0) { dedoNaTela = false; ligarSegurar(false) }
      if (estado !== 'parado' || segurando) terminar()
    }, { passive: true })
    document.addEventListener('touchcancel', () => {
      dedoNaTela = false
      ligarSegurar(false)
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
      const alvo = acharAlvo(e.target)
      if (!alvo) return
      if (paraCima ? !noTopo(alvo) : !noFim(alvo)) return
      ultimoQuique = agora
      const forca = Math.min(1, Math.abs(e.deltaY) / 100)
      quicar(alvo, (paraCima ? 1 : -1) * (180 + 220 * forca))
    }, { passive: true })
  }
}

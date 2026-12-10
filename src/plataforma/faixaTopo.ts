/*
 * Faixa da Dynamic Island / barra de status (CSS em styles/mobile.css).
 *
 * No topo da página a faixa fica transparente: o que a tela desenha (o fundo
 * do app, o destaque do Início) sobe até a borda, como nos apps nativos.
 * Ao rolar, ela vira o vidro na cor do app, para o conteúdo que passa por
 * baixo não embaralhar com o relógio e a bateria.
 */
export function iniciarFaixaTopo(): void {
  if (typeof window === 'undefined') return
  const h = document.documentElement
  let marcado = false
  let pedido = 0
  const conferir = () => {
    pedido = 0
    const rolou = (document.scrollingElement || h).scrollTop > 8
    if (rolou !== marcado) { marcado = rolou; h.classList.toggle('rolou-pagina', rolou) }
  }
  window.addEventListener('scroll', () => { if (!pedido) pedido = requestAnimationFrame(conferir) }, { passive: true })
  conferir()
}

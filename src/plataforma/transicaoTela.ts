/*
 * Troca de aba (barra de baixo do celular, abas do topo, atalhos).
 *
 * Sem View Transitions: elas tiravam uma foto da tela e congelavam tudo (a
 * barra de baixo inclusive) até a tela nova terminar de montar, até ~450 ms
 * nas telas pesadas. Agora a tela troca na hora e a nova entra deslizando
 * de leve para o lado da aba escolhida, só com transform e opacity (CSS em
 * index.css e transicaoTela.css), que o compositor faz sozinho.
 *
 * Na TV e com o pedido do sistema por menos movimento, nada de animação.
 */
import './transicaoTela.css'

/** O lado da próxima tela: vale só para a troca pedida por `trocarTela`. */
let pendente: 'frente' | 'tras' | null = null

function semAnimacao(): boolean {
  return document.documentElement.classList.contains('modo-tv')
    || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * Troca de tela. `direcao`: 1 = aba à direita, -1 = à esquerda, 0 = sem lado
 * (só esmaece).
 */
export function trocarTela(trocar: () => void, direcao: -1 | 0 | 1 = 0): void {
  if (import.meta.env.VITE_TV || semAnimacao()) { trocar(); return }
  pendente = direcao > 0 ? 'frente' : direcao < 0 ? 'tras' : null
  trocar()
}

/**
 * O AppLayout chama ao montar a tela nova, antes de ela aparecer: só aí o
 * lado é marcado (mudar a animação de uma tela já montada a faria recomeçar).
 */
export function telaTrocou(): void {
  const h = document.documentElement
  if (pendente) h.dataset.direcaoTela = pendente
  else delete h.dataset.direcaoTela
  pendente = null
}

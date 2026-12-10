/*
 * Animação ao trocar de aba (barra de baixo do celular e abas do topo).
 *
 * Com View Transitions (Chrome/Edge 111+, Safari 18+): o navegador tira uma
 * foto da tela, troca a página e desliza a nova por cima da antiga, para o
 * lado da aba escolhida. As barras fixas têm nome próprio na transição e
 * ficam paradas. Sem esse recurso, a página nova só aparece com um esmaecer.
 *
 * O roteador troca de tela dentro de um startTransition do React, então a
 * troca termina quando o AppLayout avisa (telaTrocou) e não no fim do
 * callback. Na TV e com "Animações reduzidas", nada de animação.
 */
import './transicaoTela.css'

let avisar: (() => void) | null = null

function semAnimacao(): boolean {
  const h = document.documentElement
  return h.classList.contains('modo-tv')
    || h.dataset.animacoes === 'reduzidas'
    || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * Troca de tela com animação. `direcao`: 1 = aba à direita, -1 = à esquerda,
 * 0 = sem lado (só esmaece).
 */
export function trocarTela(trocar: () => void, direcao: -1 | 0 | 1 = 0): void {
  if (import.meta.env.VITE_TV || semAnimacao()) { trocar(); return }
  const h = document.documentElement
  h.dataset.direcaoTela = direcao > 0 ? 'frente' : direcao < 0 ? 'tras' : 'nenhuma'

  if (typeof document.startViewTransition !== 'function') {
    trocar()
    document.getElementById('root')?.animate?.(
      [{ opacity: 0.35 }, { opacity: 1 }],
      { duration: 220, easing: 'ease-out' },
    )
    return
  }

  avisar?.()
  try {
    const t = document.startViewTransition(() => new Promise<void>((pronto) => {
      const fim = setTimeout(() => { avisar = null; pronto() }, 450)
      avisar = () => { clearTimeout(fim); avisar = null; pronto() }
      trocar()
    }))
    t.finished.finally(() => { delete h.dataset.direcaoTela }).catch(() => {})
  } catch {
    trocar()
  }
}

/** O AppLayout chama ao desenhar a tela nova: libera a animação. */
export function telaTrocou(): void {
  avisar?.()
}

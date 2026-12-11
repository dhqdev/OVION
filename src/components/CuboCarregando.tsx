import './cubo-carregando.css';

type Tamanho = 'tela' | 'bloco' | 'mini';

/**
 * Carregamento do Ovion: um cubo 3D violeta girando (pedido do david, a
 * partir de um loader de cubo). Seis faces em tons do gradiente lilás →
 * violeta, aresta clara. O tamanho muda por aparelho no CSS (celular,
 * notebook, TV); com "reduzir movimento" o cubo fica parado, inclinado.
 *
 * - `tela`: ocupa a tela/área inteira, cubo grande e texto embaixo.
 * - `bloco`: dentro de uma seção ou lista, cubo médio e texto embaixo.
 * - `mini`: na linha do texto (botões, avisos curtos).
 */
export function CuboCarregando({ tamanho = 'bloco', texto, className }: { tamanho?: Tamanho; texto?: string; className?: string }) {
  return (
    <div
      className={`cubo-carregando cubo-${tamanho}${className ? ` ${className}` : ''}`}
      role="status"
      aria-live="polite"
      aria-label={texto || 'Carregando'}
    >
      <div className="cubo-palco" aria-hidden="true">
        <div className="cubo">
          <i className="cubo-face cf-frente" />
          <i className="cubo-face cf-tras" />
          <i className="cubo-face cf-cima" />
          <i className="cubo-face cf-baixo" />
          <i className="cubo-face cf-esq" />
          <i className="cubo-face cf-dir" />
        </div>
      </div>
      {texto && <span className="cubo-texto">{texto}</span>}
    </div>
  );
}

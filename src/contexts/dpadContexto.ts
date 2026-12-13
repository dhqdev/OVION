import { createContext, useContext } from 'react';

/*
 * O contexto da navegação por controle e os hooks que o usam, fora do arquivo
 * do componente: o recarregamento a quente do Vite só funciona em arquivo que
 * exporta apenas componentes.
 */

export type Direction = 'up' | 'down' | 'left' | 'right';

export interface DpadContextValue {
  /** Elemento atualmente focado */
  focusedElement: HTMLElement | null;
  /** Define o foco em um elemento */
  setFocus: (element: HTMLElement | null, scrollIntoView?: boolean) => void;
  /** Move o foco na direção especificada */
  moveFocus: (direction: Direction) => boolean;
  /** Foca no primeiro elemento focável */
  focusFirst: (containerId?: string) => void;
  /** Foca em um elemento específico */
  focusElement: (selector: string, containerId?: string) => boolean;
  /** Registra um handler de voltar (modal, overlay, etc) */
  registerBackHandler: (handler: () => boolean | void) => () => void;
  /** Se a navegação D-pad está habilitada */
  isEnabled: boolean;
  /** Habilita/desabilita a navegação */
  setEnabled: (enabled: boolean) => void;
  /** Indica se está usando controle/teclado */
  isUsingDpad: boolean;
}

export const DpadContext = createContext<DpadContextValue | null>(null);

// Hook para usar o contexto
export function useDpad() {
  const context = useContext(DpadContext);
  if (!context) {
    throw new Error('useDpad must be used within a DpadNavigationProvider');
  }
  return context;
}

// Componente wrapper para tornar filhos focáveis

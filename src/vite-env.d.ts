/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Proxy de streaming em outro endereço (só desenvolvimento); vazio usa a própria origem. */
  readonly VITE_PROXY_BASE?: string;
  /** '1' desliga a tela de entrada do Ovion (só para desenvolvimento). */
  readonly VITE_OVION_SEM_LOGIN?: string;
  readonly VITE_CONTA_API?: string;
  /** true no pacote para navegadores antigos (TVs de 2016–2019), do plugin-legacy. */
  readonly LEGACY: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module 'smoothscroll-polyfill' {
  const smoothscroll: { polyfill: () => void };
  export default smoothscroll;
}

/** Identidade do build (vite.config.ts): muda a cada publicação. */
declare const __OVION_BUILD__: string;

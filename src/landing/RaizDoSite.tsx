import type { ReactNode } from 'react';
import { ehAppDaTv, ehTv } from '../plataforma/tv';

/** Aberto como app instalado (PWA, tela cheia própria, ou os apps Ovion de Android)? */
export function comoAppInstalado(): boolean {
  try {
    return /\bOvion(App|TV)\//.test(navigator.userAgent)
      || window.matchMedia?.('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch { return false; }
}

/**
 * A raiz do site é a apresentação do projeto, sempre. O app no navegador fica em
 * /home ("Abrir no navegador"). Só a TV (pacote ou navegador da TV) e o app
 * instalado (PWA) abrem direto no app, porque lá não há apresentação a ver.
 * A apresentação também responde em /sobre (links antigos).
 */
/** A raiz abre o app (e não a apresentação)? */
export function raizAbreOApp(): boolean {
  return ehTv() || ehAppDaTv() || comoAppInstalado() || !!import.meta.env.VITE_TV;
}

/** `apresentacao`: a Landing, que o App carrega à parte (a TV e o app instalado nunca a mostram). */
export function RaizDoSite({ app, apresentacao }: { app: ReactNode; apresentacao: ReactNode }) {
  if (raizAbreOApp()) return <>{app}</>;
  return <>{apresentacao}</>;
}

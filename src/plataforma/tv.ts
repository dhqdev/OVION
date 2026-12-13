/**
 * Ovion dentro de uma TV: Samsung (Tizen), LG (webOS) ou Android (TV Box, Android TV,
 * Google TV, Fire TV), pelo app Ovion TV ou pelo navegador da própria TV.
 *
 * Todas rodam o app como página web num Chromium da própria TV. Aqui ficam só as
 * diferenças que importam: saber em que TV estamos, traduzir as teclas do controle
 * (que não são as do teclado) e sair do app. O resto do app é o mesmo do site.
 */

export type MarcaTv = 'tizen' | 'webos' | 'android' | null;

type JanelaTv = Window & {
  tizen?: {
    tvinputdevice?: { registerKey?: (nome: string) => void };
    application?: { getCurrentApplication?: () => { exit: () => void } };
  };
  webOS?: unknown;
  PalmSystem?: unknown;
  /** Marca gravada por um pacote antigo que roda o app de dentro dele (file://). */
  __SAIMO_TV__?: string;
  __OVION_TV__?: string;
  /** Ponte do app Ovion TV para Android (tv/android): sair do app. */
  OvionApp?: { sair?: () => void };
};

const MARCAS = ['tizen', 'webos', 'android'];

/**
 * TV Android pelo user agent. O app Ovion TV se anuncia com "OvionTV"; o resto são os
 * nomes que as TVs e TV Box põem no navegador (Android TV, Google TV, Fire TV "AFT…",
 * Sony BRAVIA, Mi Box, Nvidia Shield, Chromecast) ou o "SMART-TV"/"SmartTV" genérico.
 */
const UA_ANDROID_TV = /OvionTV|Android ?TV|Google ?TV|GoogleTV|\bAFT[A-Z]{1,4}\b|BRAVIA|MiBOX|Mi Box|SHIELD Android TV|CrKey|Chromecast|\bAndroid\b.*\b(SMART-TV|SmartTV|TV Box|TVBox)\b/i;

function janela(): JanelaTv | null {
  if (typeof window === 'undefined') return null;
  return window as JanelaTv;
}

/**
 * Marca pedida pelo endereço: os apps Ovion das TVs abrem o site com `?tv=tizen`, `?tv=webos`
 * ou `?tv=android` (e `?tv=1` liga o modo TV num navegador de TV sem nome conhecido). Fica
 * guardada na sessão, porque o endereço muda ao trocar de tela.
 */
function marcaPedida(): MarcaTv {
  try {
    const pedido = new URLSearchParams(window.location.search).get('tv');
    if (pedido) {
      const m = pedido === '1' ? 'android' : pedido;
      if (MARCAS.indexOf(m) >= 0) sessionStorage.setItem('ovion-modo-tv', m);
    }
    const guardada = sessionStorage.getItem('ovion-modo-tv');
    if (guardada && MARCAS.indexOf(guardada) >= 0) return guardada as MarcaTv;
  } catch { /* sem sessionStorage */ }
  return null;
}

/** Qual TV é esta: pela marca que o app pediu ou pelo próprio aparelho. */
export function marcaTv(): MarcaTv {
  const w = janela();
  if (!w) return null;
  const gravada = w.__OVION_TV__ || w.__SAIMO_TV__;
  if (gravada && MARCAS.indexOf(gravada) >= 0) return gravada as MarcaTv;
  const pedida = marcaPedida();
  if (pedida) return pedida;
  const ua = navigator.userAgent;
  if (/Tizen/i.test(ua) || w.tizen) return 'tizen';
  if (/Web0S|webOS|NetCast/i.test(ua) || w.webOS || w.PalmSystem) return 'webos';
  if (UA_ANDROID_TV.test(ua) || w.OvionApp) return 'android';
  return null;
}

export function ehTv(): boolean {
  return marcaTv() !== null;
}

/**
 * O app rodando de dentro do pacote (file://), e não de um endereço https. Só aí o app
 * escapa das regras de página https (vídeo http, CORS). Os apps Ovion das TVs (Samsung, LG
 * e Android) abrem o próprio site em https: seguem as mesmas regras do notebook, com o
 * proxy do servidor do Ovion.
 */
export function ehAppDaTv(): boolean {
  const w = janela();
  if (!w || typeof location === 'undefined' || location.protocol !== 'file:') return false;
  return marcaTv() !== null;
}

/** Teclas do controle remoto → ação. Os números são das duas marcas (Samsung e LG). */
const VOLTAR = new Set([10009, 461, 27]);
const PLAY = 415;
const PAUSA = 19;
const PLAY_PAUSA = 10252;
const PARAR = 413;

const TECLAS_SAMSUNG = [
  'MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaFastForward', 'MediaRewind',
  'ChannelUp', 'ChannelDown', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue', 'Info',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
];

function videoAtual(): HTMLVideoElement | null {
  return document.querySelector('video');
}

function tecla(alvo: EventTarget | null, key: string, keyCode: number): boolean {
  const evento = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  Object.defineProperty(evento, 'keyCode', { get: () => keyCode });
  // dispatchEvent devolve false quando alguém chamou preventDefault: o app tratou a tecla.
  return !(alvo ?? document).dispatchEvent(evento);
}

/** Setas e OK do controle, por código: `key` pode vir vazio ou "Unidentified" em TV antiga. */
const POR_CODIGO: Record<number, string> = { 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 13: 'Enter' };

/** Quando chegou a última seta de verdade do controle (ms): a LG às vezes manda a seta como ação de mídia. */
let ultimaSeta = 0;
export function setaRecente(ms = 400): boolean {
  return Date.now() - ultimaSeta < ms;
}

/** Ação de mídia que a LG fez da seta (sem a tecla ter chegado): vira a seta. */
export function setaPelaMidia(key: 'ArrowLeft' | 'ArrowRight'): void {
  if (setaRecente()) return;
  tecla(document.activeElement ?? document, key, key === 'ArrowLeft' ? 37 : 39);
}

function aoApertar(e: KeyboardEvent): void {
  const codigo = e.keyCode;
  if (e.isTrusted !== false && (codigo === 37 || codigo === 39)) ultimaSeta = Date.now();
  // Já é a tecla traduzida por nós: deixa seguir (apenas eventos sintéticos conhecidos têm isTrusted === false).
  if (e.isTrusted === false) return;
  const certa = POR_CODIGO[codigo];
  if (certa && e.key !== certa) {
    e.preventDefault();
    e.stopPropagation();
    tecla(e.target, certa, codigo);
    return;
  }
  if (VOLTAR.has(codigo) && e.key !== 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    // O D-pad do app entende Escape como "voltar". Se ele não tem mais para onde voltar,
    // estamos na tela inicial: a tecla Voltar da TV então fecha o app.
    const tratado = tecla(e.target, 'Escape', 27);
    if (!tratado) pedirParaSair();
    return;
  }
  if (codigo === PLAY || codigo === PAUSA || codigo === PLAY_PAUSA || codigo === PARAR) {
    const v = videoAtual();
    if (!v) return;
    e.preventDefault();
    if (codigo === PLAY) void v.play().catch(() => {});
    else if (codigo === PAUSA || codigo === PARAR) v.pause();
    else if (v.paused) void v.play().catch(() => {});
    else v.pause();
  }
}

/** Sai do app (tela inicial da TV). */
export function sairDoApp(): void {
  const w = janela() as (JanelaTv & { webOS?: { platformBack?: () => void }; PalmSystem?: { platformBack?: () => void } }) | null;
  if (!w) return;
  // Dentro do quadro do app da TV (LG de tela 1280 x 720, ver tv/comum/abrir.js): quem fecha
  // é a página do app, que tem acesso à TV.
  try {
    if (w.parent && w.parent !== w) { w.parent.postMessage('ovion:sair', '*'); return; }
  } catch { /* cai no próximo */ }
  try {
    if (w.OvionApp?.sair) { w.OvionApp.sair(); return; }
  } catch { /* cai no próximo */ }
  try {
    if (w.tizen?.application?.getCurrentApplication) {
      w.tizen.application.getCurrentApplication().exit();
      return;
    }
  } catch { /* cai no próximo */ }
  // webOS: o jeito certo de voltar ao menu da TV. O window.close() fazia a LG fechar e
  // reabrir o app.
  try {
    if (w.webOS?.platformBack) { w.webOS.platformBack(); return; }
    if (w.PalmSystem?.platformBack) { w.PalmSystem.platformBack(); return; }
  } catch { /* cai no fechamento comum */ }
  try { w.close(); } catch { /* sem o que fazer */ }
}

let ultimoVoltar = 0;

/** Voltar na tela inicial: o primeiro avisa, o segundo (em até 2,5 s) sai. Nada de sair sem querer. */
function pedirParaSair(): void {
  const agora = Date.now();
  if (agora - ultimoVoltar < 2500) { sairDoApp(); return; }
  ultimoVoltar = agora;
  const aviso = document.createElement('div');
  aviso.textContent = 'Aperte Voltar de novo para sair do Ovion';
  aviso.style.cssText = 'position:fixed;left:50%;bottom:8%;transform:translateX(-50%);z-index:2147483647;' +
    'background:#18181bee;color:#fff;font:600 28px system-ui,sans-serif;padding:18px 32px;border-radius:16px;' +
    'border:1px solid #ffffff33';
  document.body.appendChild(aviso);
  window.setTimeout(() => aviso.remove(), 2500);
}

/**
 * Escala única: a área lógica do app é sempre 1920 x 1080, qualquer que seja a
 * resolução que a TV entrega ao navegador (720p, 1080p, 4K, 8K). O mesmo
 * tamanho de texto e de capa em todas as telas.
 *
 * Usa a janela (innerWidth/innerHeight), não screen nem devicePixelRatio: é o
 * que a TV realmente deu ao app. O zoom fica no <html> (o React não mexe nele)
 * e não muda innerWidth, então reaplicar no resize é estável.
 */
export function ajustarEscalaTv(w: Window = window): void {
  const largura = w.innerWidth || w.screen?.width || 1920;
  const altura = w.innerHeight || w.screen?.height || 1080;
  // O teclado da LG (webOS) encolhe a altura da janela ao abrir. Contar essa altura
  // encolhia o app inteiro (sobrava uma faixa vazia à direita e embaixo). Janela bem mais
  // larga que 16:9 é teclado aberto: aí a escala segue só a largura e o app fica do mesmo
  // tamanho, rolando o campo para cima do teclado.
  const teclado = altura < largura * 0.5;
  const escala = teclado ? largura / 1920 : Math.min(largura / 1920, altura / 1080);
  const zoom = Math.max(0.4, Math.min(4, escala));
  (document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = String(Math.round(zoom * 1000) / 1000);
}

let ligado = false;

/** Liga o suporte de TV. Chamar uma vez, antes de montar o app. */
export function iniciarTv(): void {
  const w = janela();
  if (ligado || !w) return;
  const marca = marcaTv();
  if (!marca) return;
  ligado = true;
  document.documentElement.classList.add('modo-tv', `tv-${marca}`);
  // Dentro do quadro do app da TV (tv/comum/abrir.js): avisa que o site começou, e o app troca
  // a tela "Abrindo o Ovion…" pelo quadro.
  try {
    if (w.parent && w.parent !== w) w.parent.postMessage('ovion:pronto', '*');
  } catch { /* sem quadro */ }
  // Área de 1920 px de largura, como as TVs Samsung e LG já dão. Sem isto, o TV Box
  // Android abre a página com 960 px (tela 1080p com densidade 2): as regras de
  // tablet entravam (menu só com ícones, telas cortadas) e o zoom de 0,5 encolhia
  // tudo o que usa vh/vw. O WebView do app (useWideViewPort) segue esta largura e
  // encaixa na tela; no navegador do computador ela é ignorada.
  const vp = document.querySelector('meta[name="viewport"]');
  if (vp) vp.setAttribute('content', 'width=1920, user-scalable=no');
  ajustarEscalaTv(w);
  w.addEventListener('resize', () => ajustarEscalaTv(w));
  // Algumas TVs só informam o tamanho final da janela depois de abrir.
  w.setTimeout(() => ajustarEscalaTv(w), 800);
  w.setTimeout(() => ajustarEscalaTv(w), 3000);
  // Samsung só entrega ao app as teclas que ele pede.
  if (marca === 'tizen') {
    for (const nome of TECLAS_SAMSUNG) {
      try { w.tizen?.tvinputdevice?.registerKey?.(nome); } catch { /* tecla que esta TV não tem */ }
    }
  }
  w.addEventListener('keydown', aoApertar, true);
  // Android: a tecla Voltar do controle não chega à página. O app Ovion TV chama isto no lugar.
  (w as JanelaTv & { __ovionVoltar?: () => void }).__ovionVoltar = () => {
    const tratado = tecla(document.activeElement ?? document, 'Escape', 27);
    if (!tratado) pedirParaSair();
  };
}

/**
 * A TV toca HLS pelo próprio decodificador, sem passar por CORS nem por MSE: é o
 * caminho mais confiável para http e para os servidores que exigem cabeçalhos.
 */
export function hlsNativo(): boolean {
  if (!ehAppDaTv() || typeof document === 'undefined') return false;
  try {
    return !!document.createElement('video').canPlayType('application/vnd.apple.mpegurl');
  } catch { return false; }
}

/**
 * Dentro de um app Ovion (TV, TV Box, celular Android, computador): aí não faz
 * sentido sugerir "baixe o aplicativo". Os apps abrem o site com a marca no
 * navegador (OvionTV/OvionApp) ou com ?tv=; o de computador tem proxy próprio.
 */
export function noAppOvion(): boolean {
  if (typeof navigator !== 'undefined' && /\bOvion(App|TV)\//.test(navigator.userAgent)) return true;
  return marcaTv() !== null || !!(globalThis as { __SAIMO_PROXY__?: string }).__SAIMO_PROXY__;
}

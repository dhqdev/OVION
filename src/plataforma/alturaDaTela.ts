/**
 * iPhone, app instalado na tela de início: depois de ver um filme deitado (ou
 * em tela cheia), sair do app e voltar, o WebKit às vezes fica com a medida da
 * tela antiga. O celular está em pé, mas a página continua achando que a
 * janela tem a altura de deitado (uns 430 px): a barra de baixo, que é fixa,
 * aparece no meio da tela, e as fileiras abaixo dessa "altura" não são
 * desenhadas (content-visibility), sobrando um vazio escuro.
 *
 * Aqui, ao voltar ao app, girar, sair da tela cheia ou fechar o vídeo, a
 * medida da janela é comparada com o jeito que o aparelho está (a orientação
 * vem do sistema, não da página). Se não bate, a página é obrigada a medir de
 * novo: o meta viewport é reescrito, o layout é recalculado e a rolagem dá um
 * passinho e volta (é o que faz o WebKit reposicionar o que é fixo).
 */

type JanelaIos = Window & { orientation?: number };

function ehIphone(): boolean {
  const ua = navigator.userAgent || '';
  return /iPhone|iPod/.test(ua);
}

/** Como o aparelho está, pelo sistema: 'em-pe', 'deitado' ou null (não sabe). */
function posicaoDoAparelho(): 'em-pe' | 'deitado' | null {
  const tipo = screen.orientation?.type;
  if (tipo) return tipo.startsWith('portrait') ? 'em-pe' : 'deitado';
  const graus = (window as JanelaIos).orientation;
  if (typeof graus === 'number') return Math.abs(graus) === 90 ? 'deitado' : 'em-pe';
  return null;
}

function campoEmFoco(): boolean {
  const el = document.activeElement;
  return !!el && el.matches('input, textarea, select, [contenteditable="true"]');
}

/**
 * A medida da página não combina com o aparelho (sobrou a de antes de girar).
 * Do jeito que aparece no iPhone: largura certa, mas a altura de deitado; ou
 * largura e altura trocadas. Com o teclado aberto a altura encolhe de verdade,
 * então com um campo em foco só vale a troca de largura e altura.
 */
export function medidaPresa(): boolean {
  const posicao = posicaoDoAparelho();
  if (!posicao) return false;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const longo = Math.max(screen.width, screen.height);
  const curta = (lado: number) => !campoEmFoco() && longo > 0 && lado < longo * 0.62;
  // Diferença pequena (barra de endereço) não conta.
  if (posicao === 'em-pe') return w > h + 40 || curta(h);
  return h > w + 40 || curta(w);
}

/** Obriga a página a medir a janela de novo, sem mudar o lugar da rolagem. */
export function medirDeNovo(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  const y = window.scrollY;
  if (meta) {
    const original = meta.getAttribute('content') ?? '';
    // Conteúdo diferente (mesmo que só uma vírgula) faz o WebKit refazer a medida.
    meta.setAttribute('content', `${original},`);
    requestAnimationFrame(() => meta.setAttribute('content', original));
  }
  // Lê uma medida de layout: força o recálculo agora.
  void document.documentElement.offsetHeight;
  window.scrollTo(window.scrollX, Math.max(0, y + (y > 0 ? -1 : 1)));
  requestAnimationFrame(() => {
    window.scrollTo(window.scrollX, y);
    // Quem mede a janela em JS (mini-player, listas) refaz as contas.
    window.dispatchEvent(new Event('resize'));
  });
}

let conferencias: number[] = [];
let emResize = false;

/** Confere agora e mais algumas vezes logo depois (o iPhone gira com atraso). */
function conferirEmSeguida(): void {
  for (const t of conferencias) window.clearTimeout(t);
  conferencias = [0, 150, 450, 1000, 2000].map((ms) => window.setTimeout(() => {
    if (document.visibilityState !== 'visible') return;
    if (medidaPresa()) {
      emResize = true;
      medirDeNovo();
      window.setTimeout(() => { emResize = false; }, 50);
    }
  }, ms));
}

export function iniciarAlturaDaTela(): void {
  if (!ehIphone()) return;
  // Ao voltar ao app e ao sair do vídeo em tela cheia, além de conferir, dá
  // sempre um passinho na rolagem: é barato e destrava o que é fixo mesmo
  // quando a medida já parece certa.
  const aoVoltar = () => {
    if (document.visibilityState !== 'visible') return;
    conferirEmSeguida();
    window.setTimeout(() => { if (!medidaPresa()) medirDeNovo(); }, 300);
  };
  document.addEventListener('visibilitychange', aoVoltar);
  window.addEventListener('pageshow', aoVoltar);
  window.addEventListener('focus', conferirEmSeguida);
  window.addEventListener('orientationchange', conferirEmSeguida);
  screen.orientation?.addEventListener?.('change', conferirEmSeguida);
  window.addEventListener('resize', () => { if (!emResize) conferirEmSeguida(); });
  // Fim da tela cheia: a do vídeo nativo do iPhone não sobe até o documento,
  // então é ouvida na captura.
  document.addEventListener('webkitendfullscreen', aoVoltar, true);
  document.addEventListener('fullscreenchange', conferirEmSeguida);
  document.addEventListener('webkitfullscreenchange', conferirEmSeguida);
}

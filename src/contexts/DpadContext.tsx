import React, { useCallback, useRef, useState, useEffect, useMemo } from 'react';
import { DpadContext, type Direction, type DpadContextValue } from './dpadContexto';
import { useNavigate, useLocation } from 'react-router-dom';
import { ehTv, marcaTv } from '../plataforma/tv';
import { conferirLinhas } from '../plataforma/linhasTv';
import { rolarNaTv } from '../plataforma/rolarTv';

/** Campo em que se digita texto (abre o teclado da TV). */
function campoDeTexto(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName !== 'INPUT') return false;
  return ['text', 'search', 'email', 'url', 'tel', 'password', 'number', ''].indexOf((el as HTMLInputElement).type) >= 0;
}

/**
 * LG (webOS): o campo com foco abre o teclado da TV, e o teclado fica com as setas do
 * controle. Com o foco indo para o campo só por passar por ele, a seta para baixo caía no
 * teclado e "Criar conta" e "Entrar pelo celular" ficavam inalcançáveis. Aqui o controle só
 * marca o campo; o OK abre o teclado e, quando ele fecha, o campo solta o foco.
 */
const soMarcaCampos = () => marcaTv() === 'webos';

/**
 * Os controles de jogo conectados, sempre como array. Na TV (webOS, Tizen) e em navegador
 * antigo `getGamepads()` devolve uma GamepadList sem `.some`/iterador, ou nada: chamar `.some`
 * nela derrubava a tela inteira ("getGamepads(...).some is not a function").
 */
function listaDeControles(): (Gamepad | null)[] {
  try {
    const lista = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : null;
    return lista ? Array.prototype.slice.call(lista) as (Gamepad | null)[] : [];
  } catch {
    return [];
  }
}


// Tipos


// Seletor para elementos focáveis
const FOCUSABLE_SELECTOR = '[data-focusable="true"]:not([disabled]):not([data-disabled="true"]):not([aria-hidden="true"])';
// Na TV não há mouse: todo controle da tela precisa ser alcançável pelo controle remoto, tenha
// ou não o atributo data-focusable (só as telas feitas para o D-pad o tinham).
const FOCUSAVEIS_NA_TV = [
  '[data-focusable="true"]', 'button', 'a[href]', '[role="button"]', '[role="tab"]', '[role="menuitem"]',
  'input:not([type="hidden"])', 'select', 'textarea', '[tabindex]:not([tabindex="-1"])',
].map((q) => `${q}:not([disabled]):not([data-disabled="true"]):not([aria-hidden="true"])`).join(',');
const seletorFocavel = () => (ehTv() ? FOCUSAVEIS_NA_TV : FOCUSABLE_SELECTOR);

// Zonas de navegação - define como navegação entre áreas funciona
interface NavigationZone {
  selector: string;
  name: string;
  // Define para qual zona ir quando navegar em uma direção
  neighbors: {
    up?: string;
    down?: string;
    left?: string;
    right?: string;
  };
}

// Definição das zonas de navegação para TV page
const NAVIGATION_ZONES: NavigationZone[] = [
  {
    selector: '.sidebar, .sidebar-wrapper',
    name: 'sidebar',
    neighbors: {
      right: '.main-content, .video-player-container',
    }
  },
  {
    selector: '.main-content, .video-player-container',
    name: 'player',
    neighbors: {
      left: '.sidebar, .sidebar-wrapper',
    }
  },
  {
    selector: '.mobile-content',
    name: 'mobile',
    neighbors: {}
  }
];

// Componente de navegação hint
const NavigationHint = React.memo(function NavigationHint({ show }: { show: boolean }) {
  if (!show) return null;

  return (
    <div className="dpad-navigation-hint auto-hide">
      <div className="hint-item">
        <span className="hint-key">↑↓←→</span>
        <span>Navegar</span>
      </div>
      <div className="hint-item">
        <span className="hint-key">Enter</span>
        <span>Selecionar</span>
      </div>
      <div className="hint-item">
        <span className="hint-key">Esc</span>
        <span>Voltar</span>
      </div>
    </div>
  );
});

// Provider do contexto D-pad
/**
 * Deixa o elemento focado à vista: primeiro dentro da fileira que rola de lado (os trilhos de
 * capas do On Demand, do Início…), depois na página. A conta é feita contra a caixa de quem rola,
 * e não contra a janela: o trilho costuma ser mais estreito que a tela, e o cartão "fora" dele
 * ainda parecia dentro da janela — a fileira ficava parada e o foco sumia para a direita.
 */
function rolarAteVer(el: HTMLElement): void {
  if (ehTv()) { rolarNaTv(el); return; }
  const suave: ScrollBehavior = 'smooth';
  // Fileira horizontal mais próxima.
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.scrollWidth <= p.clientWidth + 1) continue;
    const ox = window.getComputedStyle(p).overflowX;
    if (ox === 'visible') continue;
    const r = el.getBoundingClientRect();
    const c = p.getBoundingClientRect();
    const margem = Math.min(140, c.width * 0.12);
    if (r.left < c.left + margem) p.scrollBy({ left: r.left - c.left - margem, behavior: suave });
    else if (r.right > c.right - margem) p.scrollBy({ left: r.right - c.right + margem, behavior: suave });
    break;
  }
  // Na vertical: o painel que rola mais próximo (lista de episódios numa janela,
  // por exemplo) e depois a página. Antes só se olhava a janela inteira: o
  // episódio saía da área visível do painel sem sair da tela e nada rolava.
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight + 1) continue;
    const oy = window.getComputedStyle(p).overflowY;
    if (oy !== 'auto' && oy !== 'scroll') continue;
    const r = el.getBoundingClientRect();
    const c = p.getBoundingClientRect();
    const margem = Math.min(80, c.height * 0.15);
    if (r.top < c.top + margem || r.bottom > c.bottom - margem) {
      const alvo = r.top - c.top - (c.height - r.height) / 2;
      p.scrollBy({ top: alvo, behavior: suave });
    }
    break;
  }
  const r = el.getBoundingClientRect();
  if (r.top < 120 || r.bottom > window.innerHeight - 60) {
    el.scrollIntoView({ behavior: suave, block: 'center', inline: 'nearest' });
  }
}

/** A janela de cima (dialog visível mais recente), se houver. */
function janelaAberta(): HTMLElement | null {
  const todas = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]'))
    .filter((d) => d.getClientRects().length > 0 && window.getComputedStyle(d).visibility !== 'hidden');
  return todas.length ? todas[todas.length - 1] : null;
}

/** O elemento está na tela, sem nada que o esconda. A caixa primeiro: o estilo é a conta cara. */
function visivel(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== 'hidden'
    && style.display !== 'none'
    && style.opacity !== '0'
    && !element.closest('[aria-hidden="true"]')
    && !element.closest('.hidden-catalog');
}

/** Onde o controle anda agora: o container pedido, a janela aberta por cima (TV) ou a página. */
function areaDoControle(container?: HTMLElement | Document | null): HTMLElement | Document | null {
  const janela = ehTv() ? janelaAberta() : null;
  // Zona vizinha fora da janela aberta: não vale.
  if (janela && container) return janela.contains(container as Node) ? container : null;
  return container || janela || document;
}

/** O primeiro da tela: na TV, fora do menu lateral (ele só abre quando se vai até ele). */
function primeiroDaTela(container?: HTMLElement | Document | null, semMenu = false): HTMLElement | null {
  const area = areaDoControle(container);
  if (!area) return null;
  const todos = area.querySelectorAll<HTMLElement>(seletorFocavel());
  let doMenu: HTMLElement | null = null;
  for (let i = 0; i < todos.length; i++) {
    const el = todos[i];
    const noMenu = !!el.closest('.menu-tv');
    if ((noMenu && doMenu) || !visivel(el)) continue;
    if (!noMenu) return el;
    doMenu = el;
  }
  return semMenu ? null : doMenu;
}

const FOCO_DO_CARTAO = 'button:not([disabled]):not([data-focusable="false"]), a[href], [tabindex="0"]';

function focoDoCartao(cartao: Element | null): HTMLElement | null {
  if (!cartao) return null;
  return cartao.matches(FOCO_DO_CARTAO) ? cartao as HTMLElement : cartao.querySelector<HTMLElement>(FOCO_DO_CARTAO);
}

/**
 * O próximo cartão nas fileiras da TV, sem medir a tela inteira: de lado, o cartão do lado; para
 * cima e para baixo, o cartão mais alinhado da fileira vizinha. Medir todos os botões da página a
 * cada seta levava segundos na TV antiga.
 *
 * Devolve o próprio `atual` quando o foco deve ficar onde está, e undefined quando a conta é
 * outra (sair da fileira para o menu ou para os botões do alto).
 */
/** Onde ficam os cartões lado a lado: o trilho da fileira, ou a linha da grade (Filmes de A a Z). */
const TRILHO = '.fileira-trilho, .ctv-linha';
const trilhoDe = (v: Element): Element | null => (v.matches(TRILHO) ? v : v.querySelector(TRILHO));

function vizinhoNaFileira(atual: HTMLElement, direcao: Direction): HTMLElement | undefined {
  const fileira = atual.closest<HTMLElement>('.fileira');
  if (direcao === 'left' || direcao === 'right') {
    // Um botão largo entre as fileiras: à direita dele não há nada.
    if (!fileira) return direcao === 'right' && atual.closest('[data-rolar-fileira]') && atual.offsetWidth > 1200 ? atual : undefined;
    const trilho = atual.closest<HTMLElement>(TRILHO);
    if (!trilho) {
      // "Ver mais", no fim da fileira: a esquerda volta para o último cartão.
      if (direcao === 'right') return atual;
      return focoDoCartao(fileira.querySelector('.fileira-trilho')?.lastElementChild ?? null) ?? undefined;
    }
    let cartao: Element | null = atual;
    while (cartao && cartao.parentElement !== trilho) cartao = cartao.parentElement;
    for (let v: Element | null = cartao; v;) {
      v = direcao === 'left' ? v.previousElementSibling : v.nextElementSibling;
      const alvo = focoDoCartao(v);
      if (alvo) return alvo;
    }
    // No começo da fileira: na página, a esquerda abre o menu; na ficha não há menu, fica onde está.
    if (direcao === 'left') return atual.closest('.ftv') ? atual : undefined;
    return fileira.querySelector<HTMLElement>('.fileira-ver') ?? atual;
  }

  // Telas de fileiras: o Início (que rola a área dele) e Filmes e séries (data-fileiras, que
  // rola a página). Para cima e para baixo, o cartão mais alinhado da fileira vizinha.
  const area = atual.closest('[data-rolar-fileira], [data-fileiras]');
  if (!area) return undefined;
  // Fora das fileiras (botões do alto, letras), e entre uma fileira e esses botões, vale a conta
  // de sempre, pela posição na tela.
  const soFileiras = area.hasAttribute('data-fileiras');
  if (soFileiras && !fileira) return undefined;
  let bloco: Element | null = atual;
  while (bloco && bloco.parentElement !== area) bloco = bloco.parentElement;
  const caixa = atual.getBoundingClientRect();
  const centro = caixa.left + caixa.width / 2;
  for (let v: Element | null = bloco; v;) {
    v = direcao === 'up' ? v.previousElementSibling : v.nextElementSibling;
    if (!v) break;
    const trilho: Element | null = trilhoDe(v);
    if (!trilho) {
      if (soFileiras) return undefined;
      const alvo = focoDoCartao(v);
      if (alvo) return alvo;
      continue;
    }
    // A fileira ainda não montou os cartões (o controle andou mais rápido que ela): espera.
    if (!trilho.firstElementChild) { conferirLinhas(); return atual; }
    let melhor: Element | null = null;
    let menor = Infinity;
    for (let c: Element | null = trilho.firstElementChild; c; c = c.nextElementSibling) {
      const r = c.getBoundingClientRect();
      const longe = Math.abs(r.left + r.width / 2 - centro);
      if (longe < menor) { menor = longe; melhor = c; }
    }
    const alvo = focoDoCartao(melhor);
    if (alvo) return alvo;
  }
  return direcao === 'down' ? atual : undefined;
}

/** Idade da tecla em ms: quanto tempo ela esperou a tela ficar livre. */
function idadeDaTecla(e: KeyboardEvent): number {
  // Navegador antigo conta desde 1970; o novo, desde que a página abriu.
  return (e.timeStamp > 1e12 ? Date.now() : performance.now()) - e.timeStamp;
}

export function DpadNavigationProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  // Na TV (Samsung/LG) o controle remoto é o único jeito de navegar: nasce ligado.
  const [isEnabled, setEnabled] = useState(() => ehTv());
  const [isUsingDpad, setIsUsingDpad] = useState(() => ehTv());
  const [showHint, setShowHint] = useState(false);
  
  const currentFocusRef = useRef<HTMLElement | null>(null);
  const fileiraRef = useRef<Element | null>(null);
  const caixaRef = useRef<HTMLElement | null>(null);
  /** LG: o campo que a pessoa abriu para digitar (OK ou clique do Magic Remote). */
  const editandoRef = useRef<HTMLElement | null>(null);
  const backHandlersRef = useRef<Array<() => boolean | void>>([]);

  // Função para calcular a distância entre elementos na direção especificada
  const calculateDistance = useCallback((
    from: DOMRect,
    to: DOMRect,
    direction: Direction
  ): number => {
    const fromCenter = { x: from.left + from.width / 2, y: from.top + from.height / 2 };
    const toCenter = { x: to.left + to.width / 2, y: to.top + to.height / 2 };

    // Verificar direção válida
    const tolerance = 5;
    switch (direction) {
      case 'up':
        if (toCenter.y >= fromCenter.y - tolerance) return Infinity;
        break;
      case 'down':
        if (toCenter.y <= fromCenter.y + tolerance) return Infinity;
        break;
      case 'left':
        if (toCenter.x >= fromCenter.x - tolerance) return Infinity;
        break;
      case 'right':
        if (toCenter.x <= fromCenter.x + tolerance) return Infinity;
        break;
    }

    const dx = toCenter.x - fromCenter.x;
    const dy = toCenter.y - fromCenter.y;

    // Peso baseado na direção para priorizar elementos alinhados
    const isVertical = direction === 'up' || direction === 'down';
    const weightMain = 1;
    const weightCross = 3;

    // Calcular alinhamento
    let alignmentBonus = 0;
    if (isVertical) {
      const overlapLeft = Math.max(from.left, to.left);
      const overlapRight = Math.min(from.right, to.right);
      if (overlapRight > overlapLeft) {
        alignmentBonus = -1000 * ((overlapRight - overlapLeft) / Math.min(from.width, to.width));
      }
    } else {
      const overlapTop = Math.max(from.top, to.top);
      const overlapBottom = Math.min(from.bottom, to.bottom);
      if (overlapBottom > overlapTop) {
        alignmentBonus = -1000 * ((overlapBottom - overlapTop) / Math.min(from.height, to.height));
      }
    }

    const mainAxis = isVertical ? dy : dx;
    const crossAxis = isVertical ? dx : dy;

    return Math.sqrt(
      Math.pow(mainAxis * weightMain, 2) + 
      Math.pow(crossAxis * weightCross, 2)
    ) + alignmentBonus;
  }, []);

  // Encontrar próximo elemento na direção
  const findNextElement = useCallback((
    currentElement: HTMLElement | null,
    direction: Direction,
    container?: HTMLElement | Document | null
  ): HTMLElement | null => {
    if (!currentElement || !visivel(currentElement)) return primeiroDaTela(container);
    const area = areaDoControle(container);
    if (!area) return null;

    const currentRect = currentElement.getBoundingClientRect();
    // No menu lateral da TV só se entra pela esquerda (nem descendo, nem subindo).
    const foraDoMenu = direction !== 'left' && !currentElement.closest('.menu-tv');

    // Só as caixas de todos; o estilo (a conta cara) só de quem está mais perto, um a um.
    const todos = area.querySelectorAll<HTMLElement>(seletorFocavel());
    const candidatos: { el: HTMLElement; d: number }[] = [];
    for (let i = 0; i < todos.length; i++) {
      const el = todos[i];
      if (el === currentElement) continue;
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      const d = calculateDistance(currentRect, r, direction);
      if (d < Infinity) candidatos.push({ el, d });
    }
    candidatos.sort((x, y) => x.d - y.d);
    const achado = candidatos.find(({ el }) => !(foraDoMenu && el.closest('.menu-tv')) && visivel(el));
    const bestElement = achado ? achado.el : null;

    // Entrando no menu lateral da TV: o foco cai na tela aberta, não no ícone mais perto.
    if (bestElement?.closest('.menu-tv') && !currentElement.closest('.menu-tv')) {
      const aberta = document.querySelector<HTMLElement>('.menu-tv .menu-tv-item.on');
      if (aberta) return aberta;
    }
    return bestElement;
  }, [calculateDistance]);

  // Define foco em um elemento
  const setFocus = useCallback((element: HTMLElement | null, scrollIntoView = true) => {
    // Remove foco anterior
    const anterior = currentFocusRef.current;
    if (anterior && anterior !== element) {
      anterior.classList.remove('dpad-focused');
      anterior.setAttribute('data-focused', 'false');
      // Com um elemento novo, o focus() dele já tira o foco deste (uma conta a menos na TV).
      if (!element) anterior.blur();
    }

    currentFocusRef.current = element;
    // A fileira do foco fica por cima da seguinte (o painel do cartão cobre o título dela). Por
    // classe, e não por :focus-within, que a TV antiga não conhece.
    const fileira = element?.closest('.fileira') ?? null;
    if (fileira !== fileiraRef.current) {
      fileiraRef.current?.classList.remove('fileira-em-foco');
      fileira?.classList.add('fileira-em-foco');
      fileiraRef.current = fileira;
    }

    // Campo dentro de uma caixa arredondada (lupa + campo): o anel contorna a caixa, que é o que se vê.
    const caixa = ehTv() && campoDeTexto(element) ? element.parentElement : null;
    const novaCaixa = caixa && caixa.offsetHeight < 110 && parseFloat(getComputedStyle(caixa).borderTopLeftRadius) > 0 ? caixa : null;
    if (novaCaixa !== caixaRef.current) {
      caixaRef.current?.classList.remove('dpad-campo');
      novaCaixa?.classList.add('dpad-campo');
      caixaRef.current = novaCaixa;
    }

    if (element) {
      // Adiciona classes de foco
      element.classList.add('dpad-focused');
      element.setAttribute('data-focused', 'true');
      
      if (campoDeTexto(element) && soMarcaCampos()) {
        // Só marca (ver soMarcaCampos): o teclado abre no OK.
        const ativo = document.activeElement as HTMLElement | null;
        if (ativo && ativo !== element && ativo !== document.body) ativo.blur();
      } else {
        // Focus nativo para acessibilidade - SEM scroll
        element.focus({ preventScroll: true });
      }

      if (scrollIntoView) {
        requestAnimationFrame(() => rolarAteVer(element));
      }
    }
  }, []);

  // Encontra a zona de navegação atual do elemento
  const getCurrentZone = useCallback((element: HTMLElement): NavigationZone | null => {
    for (const zone of NAVIGATION_ZONES) {
      const selectors = zone.selector.split(', ');
      for (const sel of selectors) {
        if (element.closest(sel)) {
          return zone;
        }
      }
    }
    return null;
  }, []);

  // Encontra o primeiro elemento focável em uma zona vizinha
  const getNeighborZoneElement = useCallback((currentElement: HTMLElement, direction: Direction): HTMLElement | null => {
    const currentZone = getCurrentZone(currentElement);
    if (!currentZone) return null;

    const neighborSelector = currentZone.neighbors[direction];
    if (!neighborSelector) return null;

    // Encontra os containers da zona vizinha
    const selectors = neighborSelector.split(', ');
    for (const sel of selectors) {
      const container = document.querySelector<HTMLElement>(sel);
      if (container && visivel(container)) {
        // Obtém elementos focáveis dentro do container vizinho
        const area = areaDoControle(container);
        const elements = area ? Array.from(area.querySelectorAll<HTMLElement>(seletorFocavel())).filter(visivel) : [];
        if (elements.length > 0) {
          // Para direita/esquerda, tenta encontrar elemento na mesma altura
          const currentRect = currentElement.getBoundingClientRect();
          const currentCenterY = currentRect.top + currentRect.height / 2;

          // Ordena elementos por proximidade vertical
          const sorted = elements.sort((a, b) => {
            const rectA = a.getBoundingClientRect();
            const rectB = b.getBoundingClientRect();
            const distA = Math.abs((rectA.top + rectA.height / 2) - currentCenterY);
            const distB = Math.abs((rectB.top + rectB.height / 2) - currentCenterY);
            return distA - distB;
          });

          return sorted[0];
        }
      }
    }
    return null;
  }, [getCurrentZone]);

  // Move foco na direção
  const moveFocus = useCallback((direction: Direction): boolean => {
    // Se não tem elemento focado, foca no primeiro
    if (!currentFocusRef.current || !visivel(currentFocusRef.current)) {
      const primeiro = primeiroDaTela();
      if (primeiro) setFocus(primeiro);
      return !!primeiro;
    }

    // TV, nas fileiras de cartões: o vizinho sai da própria página, sem medir a tela toda.
    if (ehTv()) {
      const vizinho = vizinhoNaFileira(currentFocusRef.current, direction);
      if (vizinho) {
        if (vizinho !== currentFocusRef.current) setFocus(vizinho);
        return true;
      }
    }

    // Primeiro, tenta navegar dentro da mesma zona
    const nextElement = findNextElement(currentFocusRef.current, direction);
    
    if (nextElement) {
      // Verifica se o próximo elemento está na mesma zona
      const currentZone = getCurrentZone(currentFocusRef.current);
      const nextZone = getCurrentZone(nextElement);
      
      // Se está na mesma zona, navega normalmente
      if (currentZone && nextZone && currentZone.name === nextZone.name) {
        setFocus(nextElement);
        return true;
      }
      
      // Se está mudando de zona, verifica se é uma transição válida
      if (currentZone) {
        const neighborSelector = currentZone.neighbors[direction];
        if (neighborSelector) {
          // Tem vizinho definido nessa direção, usa a navegação de zona
          const neighborElement = getNeighborZoneElement(currentFocusRef.current, direction);
          if (neighborElement) {
            setFocus(neighborElement);
            
            // Se está indo para o player, dispara evento para mostrar controles
            if (neighborElement.closest('.video-player-container, .main-content')) {
              const playerContainer = document.querySelector('.video-player-container');
              if (playerContainer) {
                playerContainer.dispatchEvent(new CustomEvent('dpad-enter'));
              }
            }
            
            return true;
          }
        }
      }
      
      // Se não tem vizinho definido, usa navegação normal
      setFocus(nextElement);
      return true;
    }
    
    // Não encontrou elemento na zona atual, tenta navegar para zona vizinha
    const neighborElement = getNeighborZoneElement(currentFocusRef.current, direction);
    if (neighborElement) {
      setFocus(neighborElement);
      
      // Se está indo para o player, dispara evento para mostrar controles
      if (neighborElement.closest('.video-player-container, .main-content')) {
        const playerContainer = document.querySelector('.video-player-container');
        if (playerContainer) {
          playerContainer.dispatchEvent(new CustomEvent('dpad-enter'));
        }
      }
      
      return true;
    }
    
    // Se não encontrou na direção, mantém o foco atual (não perde)
    return false;
  }, [findNextElement, setFocus, getCurrentZone, getNeighborZoneElement]);

  // Foca no primeiro elemento
  const focusFirst = useCallback((containerId?: string) => {
    const container = containerId ? document.getElementById(containerId) : document;
    const primeiro = primeiroDaTela(container);
    if (primeiro) setFocus(primeiro);
  }, [setFocus]);

  // Foca em elemento específico
  const focusElement = useCallback((selector: string, containerId?: string): boolean => {
    const container = containerId ? document.getElementById(containerId) : document;
    const element = container?.querySelector<HTMLElement>(selector) ||
                    container?.querySelector<HTMLElement>(`#${selector}`) ||
                    container?.querySelector<HTMLElement>(`[data-focus-key="${selector}"]`);
    
    if (element && visivel(element)) {
      setFocus(element);
      return true;
    }
    return false;
  }, [setFocus]);

  // Registra handler de voltar
  const registerBackHandler = useCallback((handler: () => boolean | void): (() => void) => {
    backHandlersRef.current.push(handler);
    return () => {
      const index = backHandlersRef.current.indexOf(handler);
      if (index > -1) {
        backHandlersRef.current.splice(index, 1);
      }
    };
  }, []);

  // Handler de voltar
  const handleBack = useCallback(() => {
    // Tenta handlers registrados (do mais recente ao mais antigo)
    for (let i = backHandlersRef.current.length - 1; i >= 0; i--) {
      const result = backHandlersRef.current[i]();
      if (result !== false) {
        return true;
      }
    }

    // Se não há handlers, navega para trás
    const isHome = location.pathname === '/' || location.pathname === '/home';
    if (!isHome) {
      navigate(-1);
      return true;
    }

    return false;
  }, [navigate, location.pathname]);

  // Handler de teclado global
  useEffect(() => {
    if (!isEnabled) return;

    let lastKeyTime = 0;
    const KEY_DELAY = 100; // Delay mínimo entre teclas para evitar spam

    const handleKeyDown = (event: KeyboardEvent) => {
      const now = Date.now();
      const target = event.target as HTMLElement;
      
      // Ignora se estiver em input de texto (exceto para navegação vertical e escape)
      const isTextInput = target.tagName === 'INPUT' && 
        ['text', 'search', 'email', 'url', 'tel'].includes((target as HTMLInputElement).type);
      const isTextArea = target.tagName === 'TEXTAREA';
      
      if ((isTextInput || isTextArea) && !['ArrowUp', 'ArrowDown', 'Escape'].includes(event.key)
        && !(event.key === 'Enter' && soMarcaCampos())) {
        return;
      }

      // Indica que está usando D-pad
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape'].includes(event.key)) {
        if (!isUsingDpad) {
          setIsUsingDpad(true);
          setShowHint(true);
          setTimeout(() => setShowHint(false), 6000);
        }
      }

      let handled = false;

      switch (event.key) {
        case 'ArrowUp':
        case 'ArrowDown':
        case 'ArrowLeft':
        case 'ArrowRight': {
          // Elemento que usa as setas laterais para si (a barra de progresso do
          // filme: voltar/avançar): elas não movem o foco, vão para ele.
          if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight')
            && currentFocusRef.current?.dataset.setasProprias === 'true' && document.activeElement === currentFocusRef.current) {
            return;
          }
          // Delay para evitar navegação muito rápida
          if (now - lastKeyTime < KEY_DELAY) {
            event.preventDefault();
            return;
          }
          // A tela ficou ocupada e as setas se acumularam: andar por todas de uma vez levava o foco
          // para longe de onde a pessoa queria. As velhas são descartadas.
          const idade = ehTv() ? idadeDaTecla(event) : 0;
          if (idade > (event.repeat ? 300 : 1500)) {
            event.preventDefault();
            return;
          }
          lastKeyTime = now;
          
          const direction = event.key.replace('Arrow', '').toLowerCase() as Direction;
          handled = moveFocus(direction);
          break;
        }
        case 'Enter':
          // LG: OK no campo marcado abre o teclado (foco nele); OK no campo já aberto fecha.
          if (soMarcaCampos() && campoDeTexto(currentFocusRef.current)) {
            const campo = currentFocusRef.current;
            if (document.activeElement === campo) campo.blur();
            else { editandoRef.current = campo; campo.focus({ preventScroll: true }); }
            handled = true;
            break;
          }
          if (currentFocusRef.current) {
            // Dispara click no elemento focado
            currentFocusRef.current.click();
            handled = true;
          }
          break;
        case ' ':
          // Espaço só ativa se não estiver em input
          if (currentFocusRef.current && !isTextInput && !isTextArea) {
            currentFocusRef.current.click();
            handled = true;
          }
          break;
        case 'Escape':
        case 'Backspace':
          if (event.key === 'Backspace' && (isTextInput || isTextArea)) {
            return; // Permite backspace em inputs
          }
          handled = handleBack();
          break;
      }

      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      } else if (ehTv() && event.key.startsWith('Arrow') && document.querySelector('.movie-player video')) {
        // LG: seta que o app não usou (ponta da fileira de botões) não pode cair no
        // vídeo do sistema, que avança/volta sozinho.
        event.preventDefault();
      }
    };

    document.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => document.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [isEnabled, moveFocus, handleBack, isUsingDpad]);

  // Suporte a Gamepad
  useEffect(() => {
    if (!isEnabled) return;

    let animationFrameId: number;
    const lastButtonStates = new Array(16).fill(false);
    let lastNavigationTime = 0;
    const NAVIGATION_DELAY = 150; // Delay entre navegações em ms

    const pollGamepad = () => {
      const gamepads = listaDeControles();
      const now = Date.now();

      for (const gamepad of gamepads) {
        if (!gamepad) continue;

        // Botões D-pad padrão
        const buttons = {
          dpadUp: gamepad.buttons[12]?.pressed ?? false,
          dpadDown: gamepad.buttons[13]?.pressed ?? false,
          dpadLeft: gamepad.buttons[14]?.pressed ?? false,
          dpadRight: gamepad.buttons[15]?.pressed ?? false,
          buttonA: gamepad.buttons[0]?.pressed ?? false,
          buttonB: gamepad.buttons[1]?.pressed ?? false,
        };

        // Verifica se passou tempo suficiente desde última navegação
        const canNavigate = now - lastNavigationTime >= NAVIGATION_DELAY;

        // Detectar mudanças de estado (edge detection)
        const wasUp = lastButtonStates[12];
        const wasDown = lastButtonStates[13];
        const wasLeft = lastButtonStates[14];
        const wasRight = lastButtonStates[15];
        const wasA = lastButtonStates[0];
        const wasB = lastButtonStates[1];

        // Navegação D-pad com delay
        if (canNavigate) {
          if (buttons.dpadUp && !wasUp) {
            moveFocus('up');
            lastNavigationTime = now;
          } else if (buttons.dpadDown && !wasDown) {
            moveFocus('down');
            lastNavigationTime = now;
          } else if (buttons.dpadLeft && !wasLeft) {
            moveFocus('left');
            lastNavigationTime = now;
          } else if (buttons.dpadRight && !wasRight) {
            moveFocus('right');
            lastNavigationTime = now;
          }
        }

        // Botões de ação (sem delay)
        if (buttons.buttonA && !wasA && currentFocusRef.current) {
          currentFocusRef.current.click();
        }
        if (buttons.buttonB && !wasB) {
          handleBack();
        }

        // Indica uso de controle
        const anyButtonPressed = Object.values(buttons).some(b => b);
        const anyWasPressed = [wasUp, wasDown, wasLeft, wasRight, wasA, wasB].some(b => b);
        if (anyButtonPressed && !anyWasPressed && !isUsingDpad) {
          setIsUsingDpad(true);
          setShowHint(true);
          setTimeout(() => setShowHint(false), 6000);
        }

        // Atualiza estados
        lastButtonStates[12] = buttons.dpadUp;
        lastButtonStates[13] = buttons.dpadDown;
        lastButtonStates[14] = buttons.dpadLeft;
        lastButtonStates[15] = buttons.dpadRight;
        lastButtonStates[0] = buttons.buttonA;
        lastButtonStates[1] = buttons.buttonB;

        // Analógico esquerdo
        const axisX = gamepad.axes[0] || 0;
        const axisY = gamepad.axes[1] || 0;
        const deadzone = 0.6;
        const wasAnalogActive = lastButtonStates[16];

        const isAnalogActive = Math.abs(axisX) > deadzone || Math.abs(axisY) > deadzone;

        if (isAnalogActive && !wasAnalogActive && canNavigate) {
          if (axisY < -deadzone) {
            moveFocus('up');
            lastNavigationTime = now;
          } else if (axisY > deadzone) {
            moveFocus('down');
            lastNavigationTime = now;
          } else if (axisX < -deadzone) {
            moveFocus('left');
            lastNavigationTime = now;
          } else if (axisX > deadzone) {
            moveFocus('right');
            lastNavigationTime = now;
          }
        }

        lastButtonStates[16] = isAnalogActive;
      }

      animationFrameId = requestAnimationFrame(pollGamepad);
    };

    const handleGamepadConnected = () => {
      if (!animationFrameId) {
        pollGamepad();
      }
    };

    window.addEventListener('gamepadconnected', handleGamepadConnected);

    // Inicia se já tem gamepad
    if (listaDeControles().some((gp) => gp)) {
      pollGamepad();
    }

    return () => {
      window.removeEventListener('gamepadconnected', handleGamepadConnected);
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
    };
  }, [isEnabled, moveFocus, handleBack, isUsingDpad]);

  // LG: campo de texto só fica com o foco quando a pessoa pediu (OK ou clique do Magic Remote).
  // O foco que chega por outro caminho (autoFocus, foco inicial da tela) vira só a marca, e o
  // teclado da TV não abre sozinho. Fechado o teclado, o campo solta o foco: as setas voltam
  // ao app.
  useEffect(() => {
    if (!isEnabled || !soMarcaCampos()) return;
    const aoApontar = (e: Event) => {
      const alvo = e.target as Element | null;
      const campo = alvo && alvo.closest ? alvo.closest('input, textarea') : null;
      if (campoDeTexto(campo)) editandoRef.current = campo;
    };
    const aoFocar = (e: FocusEvent) => {
      const campo = e.target as Element;
      if (!campoDeTexto(campo) || campo === editandoRef.current) return;
      campo.blur();
      setFocus(campo, false);
    };
    const aoSoltar = (e: FocusEvent) => {
      if (e.target === editandoRef.current) editandoRef.current = null;
    };
    const soltarCampo = () => {
      const ativo = document.activeElement;
      if (campoDeTexto(ativo)) ativo.blur();
    };
    // webOS avisa quando o teclado abre e fecha.
    const aoMudarTeclado = (e: Event) => {
      const visivel = (e as CustomEvent<{ visibility?: boolean }>).detail?.visibility;
      if (visivel === false) soltarCampo();
    };
    // Reserva: o teclado encolhe a janela (bem mais larga que 16:9, como em ajustarEscalaTv);
    // de volta à altura cheia, ele fechou.
    const comTeclado = () => window.innerHeight < window.innerWidth * 0.5;
    let tecladoAberto = comTeclado();
    const aoRedimensionar = () => {
      const agora = comTeclado();
      if (tecladoAberto && !agora) soltarCampo();
      tecladoAberto = agora;
    };
    document.addEventListener('mousedown', aoApontar, true);
    document.addEventListener('focus', aoFocar, true);
    document.addEventListener('blur', aoSoltar, true);
    window.addEventListener('keyboardStateChange', aoMudarTeclado);
    window.addEventListener('resize', aoRedimensionar);
    return () => {
      document.removeEventListener('mousedown', aoApontar, true);
      document.removeEventListener('focus', aoFocar, true);
      document.removeEventListener('blur', aoSoltar, true);
      window.removeEventListener('keyboardStateChange', aoMudarTeclado);
      window.removeEventListener('resize', aoRedimensionar);
    };
  }, [isEnabled, setFocus]);

  // Atualiza foco quando clica com mouse
  useEffect(() => {
    if (!isEnabled) return;

    const handleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      const focusable = target.closest<HTMLElement>(seletorFocavel());
      if (focusable) {
        setFocus(focusable, false);
        // NÃO desativa D-pad no clique - permite continuar usando D-pad após clique
        // Fora da TV o clique do mouse não deixa o anel de foco no botão (ficava uma borda
        // roxa grossa no que foi clicado). As setas continuam a partir dele e marcam de novo.
        if (!ehTv() && event.detail > 0) {
          focusable.classList.remove('dpad-focused');
          focusable.setAttribute('data-focused', 'false');
        }
      }
    };

    // Desativa indicador de D-pad APENAS após uso prolongado do mouse
    // Mas NUNCA limpa o foco atual
    let lastMouseX = 0;
    let lastMouseY = 0;
    let moveCount = 0;
    let lastMoveTime = 0;

    const handleMouseMove = (event: MouseEvent) => {
      const now = Date.now();
      
      // Reset contador se passou muito tempo desde último movimento
      if (now - lastMoveTime > 500) {
        moveCount = 0;
      }
      lastMoveTime = now;
      
      // Calcula distância movida
      const distance = Math.abs(event.clientX - lastMouseX) + Math.abs(event.clientY - lastMouseY);
      lastMouseX = event.clientX;
      lastMouseY = event.clientY;
      
      // Só conta como movimento real se moveu mais de 15px
      if (distance > 15) {
        moveCount++;
        // Precisa de 5 movimentos significativos consecutivos para considerar que voltou ao mouse
        // MAS não limpa o foco - apenas muda o indicador visual
        if (moveCount >= 5 && isUsingDpad) {
          setIsUsingDpad(false);
          moveCount = 0;
        }
      }
    };

    document.addEventListener('click', handleClick);
    document.addEventListener('mousemove', handleMouseMove, { passive: true });

    return () => {
      document.removeEventListener('click', handleClick);
      document.removeEventListener('mousemove', handleMouseMove);
    };
  }, [isEnabled, setFocus, isUsingDpad]);

  // Reset foco quando muda de página - MAS mantém o estado de navegação
  useEffect(() => {
    // Se estava usando D-pad, mantém o estado e foca no primeiro elemento após transição
    if (isUsingDpad) {
      // Delay para garantir que a página carregou completamente
      const timer = setTimeout(() => {
        // Verifica se o elemento atual ainda existe e está visível. No menu lateral da
        // TV não fica: escolhida a tela, o foco vai para ela e o menu fecha.
        if (currentFocusRef.current && visivel(currentFocusRef.current) && !currentFocusRef.current.closest('.menu-tv')) {
          // Elemento ainda existe, mantém o foco
          return;
        }
        
        // Elemento não existe mais, limpa e foca no primeiro
        if (currentFocusRef.current) {
          currentFocusRef.current.classList.remove('dpad-focused');
          currentFocusRef.current.setAttribute('data-focused', 'false');
        }
        // Sem conteúdo ainda: solta o foco do menu, que fecha (ele abre com o foco dentro).
        if (ehTv()) (document.activeElement as HTMLElement | null)?.blur?.();
        currentFocusRef.current = null;
        
        // Foca no primeiro elemento disponível
        const primeiro = primeiroDaTela(null, ehTv());
        if (primeiro) setFocus(primeiro);
      }, 300);
      
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // Na TV a tela não pode ficar sem foco: o controle precisa responder já na primeira tecla,
  // e de novo a cada tela nova (o foco antigo pode ter saído de cena).
  useEffect(() => {
    if (!isEnabled || !ehTv()) return;
    // Enquanto a tela carrega só o menu lateral tem botões, e o foco nele o abriria por cima de
    // tudo: espera o conteúdo. Se em 8 segundos nada chegou, o menu serve.
    let vezes = 0;
    const timer = setInterval(() => {
      vezes++;
      if (currentFocusRef.current && visivel(currentFocusRef.current)) { clearInterval(timer); return; }
      const primeiro = primeiroDaTela(null, vezes < 16);
      if (primeiro) { setFocus(primeiro); clearInterval(timer); }
    }, 500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEnabled, location.pathname]);

  // Na TV: o botão em foco saiu da página sem trocar de tela (entrou numa seção, mudou a grade):
  // o foco vai para o começo do que entrou no lugar.
  useEffect(() => {
    if (!isEnabled || !ehTv()) return;
    const timer = setInterval(() => {
      const atual = currentFocusRef.current;
      if (!atual || document.documentElement.contains(atual) || document.querySelector('video')) return;
      const primeiro = primeiroDaTela(null, true);
      if (primeiro) setFocus(primeiro);
    }, 400);
    return () => clearInterval(timer);
  }, [isEnabled, setFocus]);

  // Na TV: janela abriu, o foco entra nela; fechou, volta para onde estava (o cartão).
  useEffect(() => {
    if (!isEnabled || !ehTv()) return;
    let atual: HTMLElement | null = janelaAberta();
    const pilha: (HTMLElement | null)[] = [];
    let agendado = 0;
    const conferir = () => {
      agendado = 0;
      const nova = janelaAberta();
      if (nova === atual) return;
      if (nova && (!atual || !nova.contains(atual))) {
        pilha.push(currentFocusRef.current);
        const alvo = nova.querySelector<HTMLElement>('[data-autofocus], .vod-btn-assistir, button.primario')
          ?? Array.from(nova.querySelectorAll<HTMLElement>(seletorFocavel())).find(visivel) ?? null;
        if (alvo) setFocus(alvo);
      } else if (!nova || (atual && atual.contains(nova))) {
        const antes = pilha.pop();
        // contains, e não isConnected: o navegador da TV antiga não tem isConnected (dava sempre falso).
        if (antes && document.documentElement.contains(antes) && visivel(antes)) setFocus(antes);
      }
      atual = nova;
    };
    const obs = new MutationObserver(() => {
      if (!agendado) agendado = window.setTimeout(conferir, 80);
    });
    obs.observe(document.body, { childList: true, subtree: true });
    return () => { obs.disconnect(); if (agendado) clearTimeout(agendado); };
  }, [isEnabled, setFocus]);

  // O mesmo objeto enquanto nada muda: andar com o foco não redesenha quem usa o contexto
  // (o player inteiro, por exemplo).
  const contextValue = useMemo<DpadContextValue>(() => ({
    get focusedElement() { return currentFocusRef.current; },
    setFocus,
    moveFocus,
    focusFirst,
    focusElement,
    registerBackHandler,
    isEnabled,
    setEnabled,
    isUsingDpad,
  }), [setFocus, moveFocus, focusFirst, focusElement, registerBackHandler, isEnabled, isUsingDpad]);

  return (
    <DpadContext.Provider value={contextValue}>
      {children}
      <NavigationHint show={showHint && isUsingDpad} />
    </DpadContext.Provider>
  );
}

export default DpadNavigationProvider;

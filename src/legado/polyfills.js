/*
 * Polyfills do Ovion para navegadores antigos (TVs LG webOS 3–4 e Samsung Tizen 3–4,
 * Chromium 38 a 63). Só entram no pacote "legacy" (vite.config.ts, plugin-legacy), que
 * só esses navegadores baixam: o site moderno não carrega nada disto.
 *
 * Escrito em ES5 de propósito: este arquivo vai para o navegador sem passar pelo Babel.
 * O resto (Object.assign, URL, Array.from...) vem do core-js, numa lista feita à mão
 * (vite/polyfillsTv.ts); o IntersectionObserver vem de observadorLeve.js.
 */
(function () {
  'use strict';
  var w = window;
  var d = document;
  var EP = w.Element && w.Element.prototype;

  function definir(obj, nome, valor) {
    if (!obj || nome in obj) return;
    try {
      Object.defineProperty(obj, nome, { value: valor, configurable: true, writable: true });
    } catch (e) {
      obj[nome] = valor;
    }
  }

  // KeyboardEvent.key (Chrome 51): o controle remoto da TV manda keyCode. O app (D-pad,
  // player, atalhos) compara e.key: aqui ele nasce do keyCode.
  var TECLAS = {
    8: 'Backspace', 9: 'Tab', 13: 'Enter', 16: 'Shift', 17: 'Control', 18: 'Alt', 19: 'Pause',
    27: 'Escape', 32: ' ', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home',
    37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 45: 'Insert', 46: 'Delete',
    112: 'F1', 113: 'F2', 114: 'F3', 115: 'F4', 116: 'F5', 117: 'F6', 118: 'F7', 119: 'F8',
    120: 'F9', 121: 'F10', 122: 'F11', 123: 'F12',
    186: ';', 187: '=', 188: ',', 189: '-', 190: '.', 191: '/', 192: '`', 219: '[', 220: '\\', 221: ']', 222: "'",
    // Controle LG e Samsung
    412: 'MediaRewind', 413: 'MediaStop', 415: 'MediaPlay', 417: 'MediaFastForward',
    427: 'ChannelUp', 428: 'ChannelDown', 403: 'ColorF0Red', 404: 'ColorF1Green', 405: 'ColorF2Yellow',
    406: 'ColorF3Blue', 457: 'Info', 461: 'GoBack', 10009: 'GoBack', 10252: 'MediaPlayPause'
  };
  if (w.KeyboardEvent && !('key' in w.KeyboardEvent.prototype)) {
    try {
      Object.defineProperty(w.KeyboardEvent.prototype, 'key', {
        configurable: true,
        get: function () {
          var c = this.keyCode || this.which || 0;
          if (TECLAS[c]) return TECLAS[c];
          if (c >= 48 && c <= 57) return String.fromCharCode(c);
          if (c >= 96 && c <= 105) return String.fromCharCode(c - 48);
          if (c >= 65 && c <= 90) {
            var letra = String.fromCharCode(c);
            return this.shiftKey ? letra : letra.toLowerCase();
          }
          var id = this.keyIdentifier;
          if (id && id.indexOf('U+') !== 0) return id;
          return 'Unidentified';
        }
      });
    } catch (e) { /* segue sem key */ }
  }
  if (w.KeyboardEvent && !('code' in w.KeyboardEvent.prototype)) {
    try {
      Object.defineProperty(w.KeyboardEvent.prototype, 'code', {
        configurable: true,
        get: function () {
          var c = this.keyCode || 0;
          if (c >= 65 && c <= 90) return 'Key' + String.fromCharCode(c);
          if (c >= 48 && c <= 57) return 'Digit' + String.fromCharCode(c);
          return TECLAS[c] || '';
        }
      });
    } catch (e) { /* segue sem code */ }
  }

  // matches / closest (Chrome 41)
  if (EP) {
    definir(EP, 'matches', EP.webkitMatchesSelector || EP.msMatchesSelector);
    definir(EP, 'closest', function (sel) {
      var el = this;
      while (el && el.nodeType === 1) {
        if (el.matches(sel)) return el;
        el = el.parentElement || el.parentNode;
      }
      return null;
    });
    definir(EP, 'toggleAttribute', function (nome, forca) {
      var tem = this.hasAttribute(nome);
      var querer = forca === undefined ? !tem : !!forca;
      if (querer && !tem) this.setAttribute(nome, '');
      if (!querer && tem) this.removeAttribute(nome);
      return querer;
    });
    definir(EP, 'getAttributeNames', function () {
      var nomes = [];
      for (var i = 0; i < this.attributes.length; i++) nomes.push(this.attributes[i].name);
      return nomes;
    });
  }

  // ChildNode / ParentNode (Chrome 54): remove, append, prepend, before, after, replaceWith
  function paraNo(args) {
    var frag = d.createDocumentFragment();
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      frag.appendChild(a instanceof w.Node ? a : d.createTextNode(String(a)));
    }
    return frag;
  }
  var alvos = [w.Element, w.CharacterData, w.DocumentType];
  for (var i = 0; i < alvos.length; i++) {
    var P = alvos[i] && alvos[i].prototype;
    if (!P) continue;
    definir(P, 'remove', function () { if (this.parentNode) this.parentNode.removeChild(this); });
    definir(P, 'before', function () { if (this.parentNode) this.parentNode.insertBefore(paraNo(arguments), this); });
    definir(P, 'after', function () { if (this.parentNode) this.parentNode.insertBefore(paraNo(arguments), this.nextSibling); });
    definir(P, 'replaceWith', function () { if (this.parentNode) this.parentNode.replaceChild(paraNo(arguments), this); });
  }
  var pais = [w.Element, w.Document, w.DocumentFragment];
  for (var j = 0; j < pais.length; j++) {
    var Q = pais[j] && pais[j].prototype;
    if (!Q) continue;
    definir(Q, 'append', function () { this.appendChild(paraNo(arguments)); });
    definir(Q, 'prepend', function () { this.insertBefore(paraNo(arguments), this.firstChild); });
    definir(Q, 'replaceChildren', function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      this.appendChild(paraNo(arguments));
    });
  }

  // NodeList.forEach (Chrome 51) e iteração de HTMLCollection fica com o core-js.
  if (w.NodeList) definir(w.NodeList.prototype, 'forEach', Array.prototype.forEach);

  // requestIdleCallback (Chrome 47)
  if (!w.requestIdleCallback) {
    w.requestIdleCallback = function (fn) {
      var inicio = Date.now();
      return setTimeout(function () {
        fn({ didTimeout: false, timeRemaining: function () { return Math.max(0, 50 - (Date.now() - inicio)); } });
      }, 1);
    };
    w.cancelIdleCallback = function (id) { clearTimeout(id); };
  }

  // crypto.randomUUID (Chrome 92)
  var cr = w.crypto || w.msCrypto;
  if (cr && cr.getRandomValues && !cr.randomUUID) {
    try {
      cr.randomUUID = function () {
        var b = new Uint8Array(16);
        cr.getRandomValues(b);
        b[6] = (b[6] & 0x0f) | 0x40;
        b[8] = (b[8] & 0x3f) | 0x80;
        var h = [];
        for (var k = 0; k < 16; k++) h.push((b[k] + 0x100).toString(16).slice(1));
        return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' +
          h.slice(8, 10).join('') + '-' + h.slice(10, 16).join('');
      };
    } catch (e) { /* segue sem randomUUID */ }
  }

  // matchMedia(...).addEventListener (Chrome 45 trouxe o EventTarget no MediaQueryList)
  try {
    var mql = w.matchMedia && w.matchMedia('all');
    var MP = mql && Object.getPrototypeOf(mql);
    if (MP && !MP.addEventListener && MP.addListener) {
      MP.addEventListener = function (tipo, fn) { if (tipo === 'change') this.addListener(fn); };
      MP.removeEventListener = function (tipo, fn) { if (tipo === 'change') this.removeListener(fn); };
    }
  } catch (e) { /* segue */ }

  // document.scrollingElement (Chrome 44)
  if (!('scrollingElement' in d)) {
    try {
      Object.defineProperty(d, 'scrollingElement', { get: function () { return d.body || d.documentElement; } });
    } catch (e) { /* segue */ }
  }

  // scrollTo / scrollBy com objeto (Chrome 61) e scrollIntoView({ block }) (Chrome 61).
  // Sem animação: na TV antiga, rolar direto é mais leve. O teste é o scrollBehavior, que
  // chegou junto (Chrome 61): sem ele, nenhum desses aceita objeto.
  if (!('scrollBehavior' in d.documentElement.style)) {
    var rolarJanela = w.scrollTo;
    var posicao = function (el) {
      return el === w ? { x: w.pageXOffset, y: w.pageYOffset } : { x: el.scrollLeft, y: el.scrollTop };
    };
    var destino = function (el, a, b, relativo) {
      var atual = posicao(el);
      var x;
      var y;
      if (a !== null && typeof a === 'object') {
        x = a.left !== undefined ? +a.left : (relativo ? 0 : atual.x);
        y = a.top !== undefined ? +a.top : (relativo ? 0 : atual.y);
      } else {
        x = +a || 0;
        y = +b || 0;
      }
      return relativo ? { x: x + atual.x, y: y + atual.y } : { x: x, y: y };
    };
    var rolar = function (el, p) {
      if (el === w) rolarJanela.call(w, p.x, p.y);
      else { el.scrollLeft = p.x; el.scrollTop = p.y; }
    };
    w.scrollTo = function (a, b) { rolar(w, destino(w, a, b, false)); };
    w.scroll = w.scrollTo;
    w.scrollBy = function (a, b) { rolar(w, destino(w, a, b, true)); };
    if (EP) {
      EP.scrollTo = function (a, b) { rolar(this, destino(this, a, b, false)); };
      EP.scroll = EP.scrollTo;
      EP.scrollBy = function (a, b) { rolar(this, destino(this, a, b, true)); };
      var intoView = EP.scrollIntoView;
      EP.scrollIntoView = function (op) {
        if (op === undefined || typeof op === 'boolean') return intoView.call(this, op === undefined ? true : op);
        var bloco = (op && op.block) || 'start';
        if ((bloco === 'center' || bloco === 'nearest') && this.scrollIntoViewIfNeeded) {
          return this.scrollIntoViewIfNeeded(bloco === 'center');
        }
        return intoView.call(this, bloco !== 'end');
      };
    }
  }

  // video.play() devolve Promise só a partir do Chrome 50; antes, undefined. O app faz
  // `v.play().catch(...)` em vários lugares: sem isto, cada um quebrava com TypeError.
  // Na falha (formato não suportado etc.), a Promise rejeita no evento de erro do elemento.
  if (w.HTMLMediaElement) {
    var tocar = w.HTMLMediaElement.prototype.play;
    w.HTMLMediaElement.prototype.play = function () {
      var el = this;
      var r = tocar.apply(el, arguments);
      if (r && typeof r.then === 'function') return r;
      return new w.Promise(function (ok, falha) {
        if (!el.paused || el.readyState >= 3) { ok(); return; }
        function limpar() {
          el.removeEventListener('playing', foi);
          el.removeEventListener('error', erro);
        }
        function foi() { limpar(); ok(); }
        function erro() { limpar(); falha(el.error || new Error('play falhou')); }
        el.addEventListener('playing', foi);
        el.addEventListener('error', erro);
      });
    };
  }

  // HTMLElement.inert, dialog etc. ficam sem polyfill: o app só usa onde já testa se existe.
})();

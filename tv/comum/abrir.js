/*
 * App Ovion das TVs Samsung (Tizen) e LG (webOS).
 *
 * O app instalado é só a porta de entrada: confere a conexão e abre o próprio Ovion
 * (o mesmo site do notebook) em tela cheia, com `?tv=<marca>`. O site liga o modo TV
 * sozinho: escala de TV (1920 x 1080 lógicos) e navegação pelo controle remoto.
 * Como tudo vem do servidor, a TV recebe cada atualização do Ovion sem reinstalar.
 *
 * Escrito em ES5 de propósito: roda em Chromium antigo, sem polyfill.
 */
(function () {
  var MARCA = window.__OVION_MARCA__ === 'webos' ? 'webos' : 'tizen';
  var URL_OVION = String(window.__OVION_URL__ || 'https://ovion.tekvosoft.com/');
  if (URL_OVION.charAt(URL_OVION.length - 1) !== '/') URL_OVION += '/';
  var aviso = document.getElementById('aviso');
  var tentar = document.getElementById('tentar');
  var LIMITE_MS = 8000;
  var proxima = null;

  // Samsung só entrega ao app as teclas que ele pede.
  if (MARCA === 'tizen') {
    var teclas = ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaFastForward', 'MediaRewind',
      'ChannelUp', 'ChannelDown', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue', 'Info',
      '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    for (var i = 0; i < teclas.length; i++) {
      try { window.tizen.tvinputdevice.registerKey(teclas[i]); } catch (e) { /* tecla que esta TV não tem */ }
    }
  }

  function sair() {
    try { window.tizen.application.getCurrentApplication().exit(); return; } catch (e) { /* não é Samsung */ }
    try { if (window.webOS && window.webOS.platformBack) { window.webOS.platformBack(); return; } } catch (e) { /* segue */ }
    try { if (window.PalmSystem && window.PalmSystem.platformBack) { window.PalmSystem.platformBack(); return; } } catch (e) { /* segue */ }
    try { window.close(); } catch (e) { /* sem o que fazer */ }
  }

  var ORIGEM = (URL_OVION.match(/^https?:\/\/[^\/]+/) || [''])[0];
  var quadro = null;

  /*
   * Há TVs (LG de 2016-2017 com tela de 1280 x 720) que abrem o app numa janela de 1920 x 1080
   * mas mostram só os 1280 x 720 do canto de cima: o resto fica fora da tela. Nelas o site abre
   * num quadro (iframe) de 1920 x 1080 encolhido para a tela. O site vê 1920 x 1080 de verdade,
   * sem zoom, e sai igual ao das outras TVs. A conta é 1 (sem quadro) em quase toda TV.
   */
  function escalaDaTela() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    var sw = window.screen && screen.width;
    var sh = window.screen && screen.height;
    if (!w || !h || !sw || !sh) return 1;
    var e = Math.min(sw / w, sh / h);
    return e < 0.98 ? e : 1;
  }

  function focarQuadro() {
    try { quadro.focus(); } catch (e) { /* segue */ }
    try { quadro.contentWindow.focus(); } catch (e) { /* segue */ }
  }

  var mostrado = false;

  // Troca a tela "Abrindo o Ovion…" pelo quadro: quando o site avisa que começou ou, se o aviso
  // não vier, depois de um minuto (TV antiga lê o código devagar).
  function mostrarQuadro() {
    if (mostrado || !quadro) return;
    mostrado = true;
    quadro.style.visibility = 'visible';
    document.getElementById('tela').style.display = 'none';
    focarQuadro();
  }

  function abrirNoQuadro(escala) {
    quadro = document.createElement('iframe');
    quadro.setAttribute('allowfullscreen', '');
    quadro.setAttribute('allow', 'autoplay; fullscreen');
    var t = 'scale(' + escala + ')';
    quadro.style.cssText = 'position:absolute;left:0;top:0;border:0;margin:0;padding:0;background:#07060d;visibility:hidden;' +
      'width:' + window.innerWidth + 'px;height:' + window.innerHeight + 'px;' +
      '-webkit-transform-origin:0 0;transform-origin:0 0;-webkit-transform:' + t + ';transform:' + t;
    quadro.onload = function () { setTimeout(mostrarQuadro, 60000); };
    quadro.src = URL_OVION + '?tv=' + MARCA;
    document.body.appendChild(quadro);
  }

  // O site, dentro do quadro, avisa quando começou e pede para fechar o app (ele não alcança a TV).
  window.addEventListener('message', function (e) {
    if (!quadro || e.origin !== ORIGEM) return;
    if (e.data === 'ovion:pronto') mostrarQuadro();
    else if (e.data === 'ovion:sair') sair();
  });

  function abrir() {
    aviso.textContent = 'Abrindo o Ovion…';
    var escala = escalaDaTela();
    if (escala < 1) { abrirNoQuadro(escala); return; }
    window.location.replace(URL_OVION + '?tv=' + MARCA);
  }

  function semConexao() {
    aviso.textContent = 'Sem conexão com o Ovion. Confira a internet da TV.';
    tentar.hidden = false;
    try { tentar.focus(); } catch (e) { /* segue */ }
    clearTimeout(proxima);
    proxima = setTimeout(conferir, 15000);
  }

  // Confere se o servidor responde antes de sair desta tela: sem internet, a TV mostraria
  // uma página de erro dela, sem jeito de tentar de novo pelo controle.
  function conferir() {
    clearTimeout(proxima);
    tentar.hidden = true;
    aviso.textContent = 'Abrindo o Ovion…';
    var feito = false;
    function fim(ok) {
      if (feito) return;
      feito = true;
      if (ok) abrir(); else semConexao();
    }
    // Uma imagem do site: não depende de CORS (a página do app é file://).
    var img = new Image();
    img.onload = function () { fim(true); };
    img.onerror = function () { fim(false); };
    img.src = URL_OVION + 'favicon.png?t=' + new Date().getTime();
    setTimeout(function () { fim(false); }, LIMITE_MS);
  }

  tentar.onclick = conferir;
  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    // Com o quadro aberto, uma tecla que chegou aqui é foco que escapou: devolve ao site.
    if (quadro) { e.preventDefault(); focarQuadro(); return; }
    if (k === 10009 || k === 461 || k === 27 || k === 8) { e.preventDefault(); sair(); return; }
    if (k === 13 && !tentar.hidden) { e.preventDefault(); conferir(); }
  });

  conferir();
})();

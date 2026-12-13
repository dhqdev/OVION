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
  var tela = document.getElementById('tela');
  // Nada de tela de carregando: abre direto no Ovion. A marca e o aviso só aparecem se a
  // conferência demorar (internet lenta) ou falhar.
  function mostrar() { tela.className = ''; }
  var demorou = setTimeout(mostrar, 2500);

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

  /*
   * LG: o app abre em 1280 x 720 (appinfo.json). A LG de 2016-2017 com tela de 1280 x 720 só
   * desenhava o canto de 1280 x 720 de um app de 1920 x 1080; em 1280 x 720 toda TV mostra a
   * tela inteira (a de 1080p amplia). O site encaixa os 1920 x 1080 lógicos na janela sozinho.
   */
  function abrir() {
    aviso.textContent = 'Abrindo o Ovion…';
    window.location.replace(URL_OVION + '?tv=' + MARCA);
  }

  function semConexao() {
    clearTimeout(demorou);
    mostrar();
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
    if (k === 10009 || k === 461 || k === 27 || k === 8) { e.preventDefault(); sair(); return; }
    if (k === 13 && !tentar.hidden) { e.preventDefault(); conferir(); }
  });

  conferir();
})();

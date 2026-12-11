package com.ovion.tv;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * Ovion TV para TV Box, Android TV, Google TV e Fire TV.
 *
 * O app abre o próprio Ovion (o mesmo do notebook) numa WebView em tela cheia. O site
 * reconhece o app pelo "OvionTV" no user agent e liga o modo TV: tudo em escala de TV
 * (1920 x 1080 lógicos) e navegação pelo controle remoto (setas, OK e Voltar).
 * Como o código vem do servidor, o app atualiza junto com o site, sem reinstalar.
 */
public class MainActivity extends Activity {

    private WebView web;
    private FrameLayout raiz;
    private boolean semRede;

    @Override
    protected void onCreate(Bundle salvo) {
        super.onCreate(salvo);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.parseColor("#07060d"));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#07060d"));
        raiz.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(raiz);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setUserAgentString(s.getUserAgentString() + " OvionTV/" + BuildConfig.VERSION_NAME);

        web.addJavascriptInterface(new Ponte(), "OvionApp");
        web.setWebViewClient(new Cliente());
        // Sem tela cheia de vídeo à parte: o app já ocupa a tela toda e assim as teclas
        // do controle continuam chegando ao player do site.
        web.setWebChromeClient(new WebChromeClient());
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        if (salvo != null) web.restoreState(salvo);
        else web.loadUrl(BuildConfig.OVION_URL);
        web.requestFocus();
    }

    @Override
    protected void onSaveInstanceState(Bundle estado) {
        super.onSaveInstanceState(estado);
        web.saveState(estado);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        web.requestFocus();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            raiz.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }

    /**
     * A tecla Voltar do controle não chega à página: o app pede ao site para voltar
     * (fechar o player, a janela aberta, ir ao Início). Na tela inicial o site pede
     * "aperte de novo para sair" e chama OvionApp.sair().
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (k == KeyEvent.KEYCODE_BACK || k == KeyEvent.KEYCODE_ESCAPE) {
            if (e.getAction() == KeyEvent.ACTION_UP) voltar();
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    private void voltar() {
        if (semRede) { finish(); return; }
        web.evaluateJavascript(
                "(function(){if(window.__ovionVoltar){window.__ovionVoltar();return 1}return 0})()",
                valor -> {
                    if ("1".equals(valor)) return;
                    if (web.canGoBack()) web.goBack();
                    else finish();
                });
    }

    /** O que o site pode pedir ao app. */
    private class Ponte {
        @JavascriptInterface
        public void sair() {
            runOnUiThread(MainActivity.this::finish);
        }
    }

    private class Cliente extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest pedido) {
            Uri u = pedido.getUrl();
            String esquema = u.getScheme();
            // Página do Ovion e links http(s) abrem aqui dentro; o resto (intent:, market:) é ignorado.
            return esquema == null || !(esquema.equals("http") || esquema.equals("https"));
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest pedido, WebResourceError erro) {
            if (!pedido.isForMainFrame()) return;
            semRede = true;
            String html = "<html><body style=\"margin:0;background:#07060d;color:#fff;font-family:sans-serif;"
                    + "display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh\">"
                    + "<div style=\"font-size:34px;font-weight:800;letter-spacing:6px\">OVION</div>"
                    + "<p style=\"font-size:22px;color:#c4b5fd;margin:24px 0 36px\">Sem conexão com o Ovion agora.</p>"
                    + "<button autofocus onclick=\"location.href='" + BuildConfig.OVION_URL + "'\" "
                    + "style=\"font-size:22px;padding:14px 36px;border-radius:14px;border:0;"
                    + "background:linear-gradient(135deg,#a78bfa,#7c3aed);color:#fff\">Tentar de novo</button>"
                    + "</body></html>";
            v.loadDataWithBaseURL(BuildConfig.OVION_URL, html, "text/html", "utf-8", null);
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (url != null && url.startsWith(BuildConfig.OVION_URL) && !"about:blank".equals(url)) {
                // A página de erro também usa o endereço do Ovion: só zera quando o site respondeu.
                v.evaluateJavascript("!!document.getElementById('root')", valor -> {
                    if ("true".equals(valor)) semRede = false;
                });
            }
        }
    }
}

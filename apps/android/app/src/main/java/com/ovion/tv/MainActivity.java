package com.ovion.tv;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.util.ArrayList;
import java.util.List;

/**
 * App Android do Ovion, em dois sabores do mesmo código (app/build.gradle):
 *  - tv:      TV Box, Android TV, Google TV e Fire TV. O site reconhece o "OvionTV" no user
 *             agent e liga o modo TV (escala de TV e controle remoto).
 *  - celular: celulares e tablets Android.
 *
 * Os dois abrem o próprio Ovion (o mesmo site do notebook) numa WebView em tela cheia.
 * Como o código vem do servidor, o app atualiza junto com o site, sem reinstalar.
 */
public class MainActivity extends Activity {

    private static final int ESCOLHER_ARQUIVO = 7;
    private static final int PEDIR_CAPTURA = 8;
    private static final String FUNDO = "#07060d";

    private WebView web;
    private FrameLayout raiz;
    private boolean semRede;
    /** Vídeo em tela cheia (só no celular). */
    private View telaCheia;
    private WebChromeClient.CustomViewCallback fecharTelaCheia;
    /** Pedido de arquivo da página (comprovante do Pix, foto do perfil). */
    private ValueCallback<Uri[]> arquivoPedido;
    /** Pedido da página (microfone do chat, câmera do Ler QR code) esperando a permissão do Android. */
    private PermissionRequest capturaPedido;
    private String[] capturaRecursos;

    @Override
    protected void onCreate(Bundle salvo) {
        super.onCreate(salvo);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (BuildConfig.CELULAR && Build.VERSION.SDK_INT >= 21) {
            getWindow().setStatusBarColor(Color.parseColor(FUNDO));
            getWindow().setNavigationBarColor(Color.parseColor(FUNDO));
        }

        raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.parseColor(FUNDO));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor(FUNDO));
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
        s.setUserAgentString(s.getUserAgentString() + " " + BuildConfig.MARCA_UA + "/" + BuildConfig.VERSION_NAME);

        web.addJavascriptInterface(new Ponte(), "OvionApp");
        web.setWebViewClient(new Cliente());
        web.setWebChromeClient(new Cromo());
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

    @Override
    public void onRequestPermissionsResult(int pedido, String[] permissoes, int[] resultados) {
        if (pedido == PEDIR_CAPTURA && capturaPedido != null) {
            boolean tudo = resultados.length > 0;
            for (int r : resultados) if (r != PackageManager.PERMISSION_GRANTED) tudo = false;
            if (tudo) capturaPedido.grant(capturaRecursos);
            else capturaPedido.deny();
            capturaPedido = null;
            capturaRecursos = null;
            return;
        }
        super.onRequestPermissionsResult(pedido, permissoes, resultados);
    }

    @Override
    protected void onActivityResult(int pedido, int resultado, Intent dados) {
        if (pedido == ESCOLHER_ARQUIVO && arquivoPedido != null) {
            arquivoPedido.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultado, dados));
            arquivoPedido = null;
            return;
        }
        super.onActivityResult(pedido, resultado, dados);
    }

    /**
     * A tecla Voltar (do controle ou do celular) não chega à página: o app pede ao site para
     * voltar (fechar o player, a janela aberta, ir ao Início). Na TV, na tela inicial, o site
     * pede "aperte de novo para sair" e chama OvionApp.sair().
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
        if (telaCheia != null) { sairDaTelaCheia(); return; }
        if (semRede) { finish(); return; }
        web.evaluateJavascript(
                "(function(){if(window.__ovionVoltar){window.__ovionVoltar();return 1}return 0})()",
                valor -> {
                    if ("1".equals(valor)) return;
                    if (web.canGoBack()) web.goBack();
                    else finish();
                });
    }

    private void sairDaTelaCheia() {
        if (telaCheia == null) return;
        raiz.removeView(telaCheia);
        telaCheia = null;
        if (fecharTelaCheia != null) fecharTelaCheia.onCustomViewHidden();
        fecharTelaCheia = null;
        web.setVisibility(View.VISIBLE);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
        web.requestFocus();
    }

    /** Abre fora do app (WhatsApp, navegador). Devolve false se nada no aparelho abre o endereço. */
    private boolean abrirFora(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
            return true;
        } catch (ActivityNotFoundException ex) {
            return false;
        }
    }

    private static String hostDe(String url) {
        try { return Uri.parse(url).getHost(); } catch (Exception ex) { return null; }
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
            if (esquema == null) return true;
            if (!esquema.equals("http") && !esquema.equals("https")) {
                // whatsapp:, intent:, mailto:, tel: — o aparelho decide quem abre.
                abrirFora(u);
                return true;
            }
            // Páginas do Ovion ficam aqui dentro; outros sites (wa.me, pagamento) abrem fora,
            // e só ficam aqui se o aparelho não tiver navegador (TV Box simples).
            String nosso = hostDe(BuildConfig.OVION_URL);
            if (nosso != null && nosso.equals(u.getHost())) return false;
            return abrirFora(u);
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest pedido, WebResourceError erro) {
            if (!pedido.isForMainFrame()) return;
            semRede = true;
            String html = "<html><head><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"></head>"
                    + "<body style=\"margin:0;background:" + FUNDO + ";color:#fff;font-family:sans-serif;"
                    + "display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;text-align:center\">"
                    + "<div style=\"font-size:34px;font-weight:800;letter-spacing:6px\">OVION</div>"
                    + "<p style=\"font-size:20px;color:#c4b5fd;margin:24px 16px 36px\">Sem conexão com o Ovion agora.</p>"
                    + "<button autofocus onclick=\"location.href='" + BuildConfig.OVION_URL + "'\" "
                    + "style=\"font-size:20px;padding:14px 36px;border-radius:14px;border:0;"
                    + "background:linear-gradient(135deg,#a78bfa,#7c3aed);color:#fff\">Tentar de novo</button>"
                    + "</body></html>";
            v.loadDataWithBaseURL(BuildConfig.OVION_URL, html, "text/html", "utf-8", null);
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (url == null || !url.startsWith(BuildConfig.OVION_URL)) return;
            // A página de erro também usa o endereço do Ovion: só zera quando o site respondeu.
            v.evaluateJavascript("!!document.getElementById('root')", valor -> {
                if ("true".equals(valor)) semRede = false;
            });
        }
    }

    private class Cromo extends WebChromeClient {
        /**
         * Microfone (áudio no chat) e câmera (Ler QR code, para entrar em outro aparelho): só para o
         * próprio Ovion, no app de celular. Pede a permissão do Android na primeira vez.
         */
        @Override
        public void onPermissionRequest(PermissionRequest pedido) {
            boolean doOvion = pedido.getOrigin() != null && pedido.getOrigin().toString().startsWith(BuildConfig.OVION_URL.replaceAll("/+$", ""));
            List<String> recursos = new ArrayList<>();
            List<String> doAndroid = new ArrayList<>();
            for (String r : pedido.getResources()) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) {
                    recursos.add(r);
                    doAndroid.add(Manifest.permission.RECORD_AUDIO);
                } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) {
                    recursos.add(r);
                    doAndroid.add(Manifest.permission.CAMERA);
                } else {
                    pedido.deny();
                    return;
                }
            }
            if (!doOvion || recursos.isEmpty() || !BuildConfig.CELULAR) { pedido.deny(); return; }
            String[] liberar = recursos.toArray(new String[0]);
            if (Build.VERSION.SDK_INT >= 23) {
                List<String> faltam = new ArrayList<>();
                for (String p : doAndroid) {
                    if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED && !faltam.contains(p)) faltam.add(p);
                }
                if (!faltam.isEmpty()) {
                    if (capturaPedido != null) capturaPedido.deny();
                    capturaPedido = pedido;
                    capturaRecursos = liberar;
                    requestPermissions(faltam.toArray(new String[0]), PEDIR_CAPTURA);
                    return;
                }
            }
            pedido.grant(liberar);
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> retorno, FileChooserParams params) {
            if (arquivoPedido != null) arquivoPedido.onReceiveValue(null);
            arquivoPedido = retorno;
            try {
                startActivityForResult(params.createIntent(), ESCOLHER_ARQUIVO);
                return true;
            } catch (ActivityNotFoundException ex) {
                arquivoPedido = null;
                return false;
            }
        }

        /**
         * Vídeo em tela cheia: só no celular. Na TV o app já ocupa a tela toda, e sem a
         * tela cheia à parte as teclas do controle continuam chegando ao player do site.
         */
        @Override
        public void onShowCustomView(View vista, CustomViewCallback fechar) {
            if (!BuildConfig.CELULAR || telaCheia != null) { fechar.onCustomViewHidden(); return; }
            telaCheia = vista;
            fecharTelaCheia = fechar;
            raiz.addView(vista, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            web.setVisibility(View.GONE);
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }

        @Override
        public void onHideCustomView() {
            sairDaTelaCheia();
        }
    }
}

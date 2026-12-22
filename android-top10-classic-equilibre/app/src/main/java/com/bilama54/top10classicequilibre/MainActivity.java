package com.bilama54.top10classicequilibre;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Top 10 Cages Ancien + Équilibre (version comparative, règle cages d'avant audit + ⚖️ Équilibre) — coquille WebView de la PWA.
 *
 * - Charge https://bilama54-a11y.github.io/Bilama54/top10-classic-equilibre/ (plein écran).
 * - Service Worker activé (cache hors-ligne de la PWA) + stockage DOM (journal + préférences).
 * - Si le réseau est indisponible au premier lancement : repli sur l'app embarquée
 *   dans assets/www (copiée depuis top10-classic-equilibre/ au moment du build, instantané 16 championnats inclus).
 */
public class MainActivity extends Activity {

    private static final String APP_URL =
            "https://bilama54-a11y.github.io/Bilama54/top10-classic-equilibre/";
    private static final String FALLBACK_URL = "file:///android_asset/www/index.html";
    private static final String HOST_SUFFIX = "bilama54-a11y.github.io";

    private WebView webView;
    private boolean usedFallback = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // localStorage (journal, préférences)
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);            // repli hors-ligne embarqué
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.setBackgroundColor(Color.parseColor("#200a08"));
        webView.setWebChromeClient(new WebChromeClient());

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost() == null ? "" : uri.getHost();
                if (host.endsWith(HOST_SUFFIX)) {
                    return false;              // navigation interne : WebView
                }
                try {                          // liens tiers : navigateur système
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request,
                                        WebResourceError error) {
                if (Build.VERSION.SDK_INT >= 23 && request.isForMainFrame()
                        && !usedFallback && !view.getUrl().startsWith("file:")) {
                    usedFallback = true;       // pas de réseau : app embarquée
                    view.loadUrl(FALLBACK_URL);
                }
            }
        });

        // Service Worker (le SW de la PWA sert le cache hors-ligne)
        if (Build.VERSION.SDK_INT >= 24) {
            try {
                ServiceWorkerController controller = ServiceWorkerController.getInstance();
                controller.setServiceWorkerClient(new ServiceWorkerClient() {
                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                        return null;
                    }
                });
            } catch (Exception ignored) {
            }
        }

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(APP_URL);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}

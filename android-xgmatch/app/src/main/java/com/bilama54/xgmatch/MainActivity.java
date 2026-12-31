package com.bilama54.xgmatch;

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
 * XGMatch — conditions buts attendus (21 championnats D1 + D2).
 *
 * Coquille WebView : charge https://bilama54-a11y.github.io/Bilama54/xgmatch/
 * à chaque lancement → l'app se met à jour automatiquement dès qu'elle est
 * connectée (PWA toujours fraîche + données JSON rafraîchies toutes les 6 h).
 * Service Worker activé (cache hors-ligne) + stockage DOM (journal + préférences).
 * Si le réseau est indisponible au lancement : repli sur l'app embarquée dans
 * assets/www (copiée depuis xgmatch/ au build, instantané 21 ligues inclus).
 */
public class MainActivity extends Activity {

    private static final String APP_URL =
            "https://bilama54-a11y.github.io/Bilama54/xgmatch/";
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
        // Requis pour les modules ES (app.mjs / engine.mjs / fallback.js) et le JSON
        // embarqué chargés depuis file:///android_asset/www/ hors-ligne.
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);  // toujours la dernière version en ligne

        webView.setBackgroundColor(Color.parseColor("#0b0f1a"));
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
                String current = view.getUrl();
                if (Build.VERSION.SDK_INT >= 23 && request.isForMainFrame()
                        && !usedFallback && (current == null || !current.startsWith("file:"))) {
                    usedFallback = true;       // pas de réseau : app embarquée
                    view.loadUrl(FALLBACK_URL);
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                            WebResourceResponse errorResponse) {
                // Page absente (404) ou serveur en erreur : ne pas afficher la page
                // d'erreur du site, mais l'app embarquée (données incluses).
                String current = view.getUrl();
                if (request.isForMainFrame() && !usedFallback
                        && (current == null || !current.startsWith("file:"))) {
                    usedFallback = true;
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

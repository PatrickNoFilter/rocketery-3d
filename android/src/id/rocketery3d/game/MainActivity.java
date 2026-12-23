package id.rocketery3d.game;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Rocketery 3D - base-building / launch game (WebView + Three.js, all
 * assets bundled, playable offline). Only network use: the GitHub
 * self-update check (INTERNET permission); "Update now" hands the APK
 * download to the browser via ACTION_VIEW. Save in WebView localStorage.
 */
public class MainActivity extends Activity {
    private WebView wv;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Keep the screen awake during flights.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        wv = new WebView(this);
        WebSettings ws = wv.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setLoadWithOverviewMode(true);
        ws.setUseWideViewPort(true);
        wv.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
                    openExternal(url);
                    return true;
                }
                return false;   // file:// game assets stay in the WebView
            }
        });
        wv.setDownloadListener((url, userAgent, contentDisposition, mimeType, length) ->
            openExternal(url));
        setContentView(wv);
        immersive();
        if (savedInstanceState == null) {
            wv.loadUrl("file:///android_asset/www/index.html");
        }
    }

    private void openExternal(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception ignored) {
            // No browser available: stay in game, update check remains manual.
        }
    }

    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) immersive();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        wv.saveState(outState);
    }

    @Override
    protected void onRestoreInstanceState(Bundle savedInstanceState) {
        super.onRestoreInstanceState(savedInstanceState);
        wv.restoreState(savedInstanceState);
    }

    @Override
    public void onBackPressed() {
        // Close the Program panel first; exit only from the map.
        wv.evaluateJavascript(
            "(function(){var b=document.getElementById('updateBanner');" +
            "if(b&&b.style.display==='block'){b.style.display='none';return 'closed';}" +
            "var m=document.getElementById('menu');" +
            "if(m&&m.style.display==='block'){document.getElementById('menuClose').click();return 'closed';}" +
            "var p=document.getElementById('program');" +
            "if(p&&p.style.display==='block'){p.style.display='none';return 'closed';}" +
            "return 'none';})()",
            v -> {
                if ("\"closed\"".equals(v)) return;
                MainActivity.super.onBackPressed();
            });
    }
}

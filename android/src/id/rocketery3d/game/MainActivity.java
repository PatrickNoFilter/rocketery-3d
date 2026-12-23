package id.rocketery3d.game;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Rocketery 3D shell (v0.4.0): WebView + in-app HTML/assets self-update.
 *
 * The game is served from a fixed origin https://rocketery.local/ via
 * shouldInterceptRequest, from filesDir/www-current when a downloaded
 * bundle exists, else from the bundled assets/www. A fixed origin keeps
 * localStorage (the save) stable across bundle swaps.
 *
 * One-time save migration: pre-v0.4.0 builds loaded
 * file:///android_asset/www/index.html, so the save lives on the file://
 * origin. On first v0.4.0 launch the bundled page is loaded once from
 * file://, JS hands every localStorage entry to the bridge, and the
 * rocketery.local page restores them before the game reads its save.
 *
 * Update flow (bridge applyUpdate): download manifest JSON -> download
 * www zip with progress -> verify SHA-256 -> unzip to www-next ->
 * validate -> swap www-current to www-prev, www-next to www-current ->
 * reload. The new bundle must call bridge.ping(version) within 20 s or
 * the shell rolls back to www-prev (or the bundled assets). Any failure
 * keeps the old bundle; the app never bricks on a bad update.
 *
 * Only permission: INTERNET (update check/download). Game is offline.
 */
public class MainActivity extends Activity {
    private static final String ORIGIN = "https://rocketery.local/";
    private static final String PREFS = "rocketery-shell";
    private static final long VERIFY_TIMEOUT_MS = 20000;
    private static final long MIGRATE_TIMEOUT_MS = 8000;

    private WebView wv;
    private SharedPreferences prefs;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private volatile boolean updating = false;

    private final Runnable verifyWatchdog = new Runnable() {
        @Override public void run() {
            String pending = prefs.getString("pendingVerify", "");
            if (pending == null || pending.isEmpty()) return;
            // New bundle never pinged: roll back.
            prefs.edit().remove("pendingVerify").apply();
            File current = dir("www-current");
            File prev = dir("www-prev");
            deleteRecursive(current);
            if (prev.exists()) prev.renameTo(current);
            Toast.makeText(MainActivity.this,
                "Update v" + pending + " failed to start — rolled back.",
                Toast.LENGTH_LONG).show();
            loadGame();
        }
    };

    private final Runnable migrateWatchdog = new Runnable() {
        @Override public void run() {
            // Migration JS never reported; play on the new origin anyway.
            // Attempts are capped, and restore never overwrites a save.
            if (!prefs.getBoolean("saveMigrated", false)) loadGame();
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        wv = new WebView(this);
        WebSettings ws = wv.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setLoadWithOverviewMode(true);
        ws.setUseWideViewPort(true);
        wv.addJavascriptInterface(new Bridge(), "RocketeryShell");
        wv.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return handleNav(req.getUrl().toString());
            }
            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleNav(url);
            }
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view,
                                                              WebResourceRequest req) {
                Uri uri = req.getUrl();
                if (uri != null && "rocketery.local".equals(uri.getHost())) {
                    return serveBundle(uri.getPath());
                }
                return null;
            }
        });
        wv.setDownloadListener((url, userAgent, contentDisposition, mimeType, length) ->
            openExternal(url));
        setContentView(wv);
        immersive();
        if (savedInstanceState == null) {
            int attempts = prefs.getInt("migrateAttempts", 0);
            if (!prefs.getBoolean("saveMigrated", false) && attempts < 3) {
                prefs.edit().putInt("migrateAttempts", attempts + 1).apply();
                // Old origin, bundled page: JS collects localStorage and
                // calls submitMigratedSave, which switches to ORIGIN.
                wv.loadUrl("file:///android_asset/www/index.html");
                ui.postDelayed(migrateWatchdog, MIGRATE_TIMEOUT_MS);
            } else {
                loadGame();
            }
        }
    }

    private boolean handleNav(String url) {
        if (url == null) return false;
        if (url.startsWith(ORIGIN) || url.startsWith("file://")) return false;
        if (url.startsWith("http://") || url.startsWith("https://")) {
            openExternal(url);
            return true;
        }
        return false;
    }

    private void loadGame() {
        ui.removeCallbacks(migrateWatchdog);
        wv.loadUrl(ORIGIN + "index.html");
        String pending = prefs.getString("pendingVerify", "");
        if (pending != null && !pending.isEmpty()) {
            ui.removeCallbacks(verifyWatchdog);
            ui.postDelayed(verifyWatchdog, VERIFY_TIMEOUT_MS);
        }
    }

    /* ---------- bundle serving ---------- */

    private File dir(String name) { return new File(getFilesDir(), name); }

    private WebResourceResponse serveBundle(String path) {
        String rel = (path == null || path.equals("/")) ? "index.html"
                : path.replaceFirst("^/", "");
        if (rel.contains("..")) return notFound();
        try {
            File f = new File(dir("www-current"), rel);
            if (f.isFile()) {
                return response(rel, new FileInputStream(f));
            }
            try {
                return response(rel, getAssets().open("www/" + rel));
            } catch (IOException e) {
                return notFound();
            }
        } catch (Exception e) {
            return notFound();
        }
    }

    private WebResourceResponse response(String rel, InputStream in) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(mime(rel), "UTF-8", 200, "OK", headers, in);
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                new HashMap<String, String>(),
                new ByteArrayInputStream(new byte[0]));
    }

    private String mime(String rel) {
        String r = rel.toLowerCase();
        if (r.endsWith(".html")) return "text/html";
        if (r.endsWith(".js")) return "text/javascript";
        if (r.endsWith(".json")) return "application/json";
        if (r.endsWith(".css")) return "text/css";
        if (r.endsWith(".png")) return "image/png";
        if (r.endsWith(".svg")) return "image/svg+xml";
        return "application/octet-stream";
    }

    /* ---------- versions ---------- */

    private String shellVersion() {
        try {
            return getPackageManager()
                    .getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "0.0.0";
        }
    }

    private String readVersionJson(InputStream in) {
        try {
            byte[] buf = new byte[4096];
            int n = in.read(buf);
            in.close();
            if (n <= 0) return null;
            return new JSONObject(new String(buf, 0, n, "UTF-8"))
                    .optString("version", null);
        } catch (Exception e) {
            return null;
        }
    }

    private String bundleVersion() {
        File marker = new File(dir("www-current"), "version.json");
        if (marker.isFile()) {
            try {
                String v = readVersionJson(new FileInputStream(marker));
                if (v != null) return v;
            } catch (Exception ignored) { }
        }
        try {
            String v = readVersionJson(getAssets().open("www/version.json"));
            if (v != null) return v;
        } catch (Exception ignored) { }
        return shellVersion();
    }

    private static int cmpVersion(String a, String b) {
        String[] pa = a.split("\\."), pb = b.split("\\.");
        for (int i = 0; i < 3; i++) {
            int x = i < pa.length ? parseInt(pa[i]) : 0;
            int y = i < pb.length ? parseInt(pb[i]) : 0;
            if (x != y) return x - y;
        }
        return 0;
    }

    private static int parseInt(String s) {
        try { return Integer.parseInt(s.replaceAll("[^0-9]", "")); }
        catch (Exception e) { return 0; }
    }

    /* ---------- JS bridge (named class: d8 NPEs on anonymous
       @JavascriptInterface classes) ---------- */

    public class Bridge {
        @JavascriptInterface
        public String shellVersion() { return MainActivity.this.shellVersion(); }

        @JavascriptInterface
        public String bundleVersion() { return MainActivity.this.bundleVersion(); }

        @JavascriptInterface
        public boolean needsSaveMigration() {
            return !prefs.getBoolean("saveMigrated", false);
        }

        @JavascriptInterface
        public void submitMigratedSave(String json) {
            if (prefs.getBoolean("saveMigrated", false)) return;
            try {
                File f = new File(getFilesDir(), "migrated-save.json");
                FileOutputStream out = new FileOutputStream(f);
                out.write((json == null ? "{}" : json).getBytes("UTF-8"));
                out.close();
            } catch (Exception ignored) { }
            prefs.edit().putBoolean("saveMigrated", true).apply();
            ui.post(new Runnable() {
                @Override public void run() { loadGame(); }
            });
        }

        @JavascriptInterface
        public String takeMigratedSave() {
            File f = new File(getFilesDir(), "migrated-save.json");
            if (!f.isFile()) return "";
            try {
                byte[] buf = new byte[(int) f.length()];
                FileInputStream in = new FileInputStream(f);
                int off = 0, n;
                while ((n = in.read(buf, off, buf.length - off)) > 0) off += n;
                in.close();
                f.delete();
                return new String(buf, 0, off, "UTF-8");
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void ping(String version) {
            String pending = prefs.getString("pendingVerify", "");
            if (pending != null && pending.equals(version)) {
                prefs.edit().remove("pendingVerify").apply();
                ui.removeCallbacks(verifyWatchdog);
            }
        }

        @JavascriptInterface
        public void applyUpdate(final String manifestUrl) {
            if (updating) return;
            updating = true;
            new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        doApplyUpdate(manifestUrl);
                    } catch (Exception e) {
                        deleteRecursive(dir("www-next"));
                        jsError("Update failed: " + safeMsg(e) +
                                " Your current version is untouched.");
                    } finally {
                        updating = false;
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public boolean resetBundle() {
            deleteRecursive(dir("www-current"));
            deleteRecursive(dir("www-prev"));
            prefs.edit().remove("pendingVerify").apply();
            ui.post(new Runnable() {
                @Override public void run() { loadGame(); }
            });
            return true;
        }
    }

    private String safeMsg(Exception e) {
        String m = e.getMessage();
        if (m == null || m.isEmpty()) m = e.getClass().getSimpleName();
        if (m.length() > 120) m = m.substring(0, 120);
        return m + ".";
    }

    /* ---------- update download / verify / swap ---------- */

    private void doApplyUpdate(String manifestUrl) throws Exception {
        jsProgress(2, "Downloading update info…");
        JSONObject manifest = new JSONObject(fetchText(manifestUrl));
        String version = manifest.getString("version");
        String zipUrl = manifest.getString("zipUrl");
        String sha256 = manifest.getString("sha256").toLowerCase();
        long size = manifest.optLong("size", 0);
        if (cmpVersion(version, bundleVersion()) <= 0) {
            throw new IOException("v" + version + " is not newer than v" +
                    bundleVersion());
        }
        File zip = new File(getCacheDir(), "www-update.zip");
        download(zipUrl, zip, size);
        jsProgress(72, "Verifying download…");
        String actual = sha256Hex(zip);
        if (!actual.equals(sha256)) {
            zip.delete();
            throw new IOException("Checksum mismatch — download discarded");
        }
        jsProgress(78, "Unpacking…");
        File next = dir("www-next");
        deleteRecursive(next);
        unzip(zip, next);
        zip.delete();
        File marker = new File(next, "version.json");
        String bundled = marker.isFile()
                ? readVersionJson(new FileInputStream(marker)) : null;
        if (!new File(next, "index.html").isFile()
                || !new File(next, "game.js").isFile()
                || !version.equals(bundled)) {
            deleteRecursive(next);
            throw new IOException("Update package is incomplete");
        }
        jsProgress(92, "Applying update…");
        File current = dir("www-current");
        File prev = dir("www-prev");
        deleteRecursive(prev);
        if (current.exists() && !current.renameTo(prev)) {
            throw new IOException("Could not stage current version");
        }
        if (!next.renameTo(current)) {
            if (prev.exists()) prev.renameTo(current);   // roll back staging
            throw new IOException("Could not install new version");
        }
        prefs.edit().putString("pendingVerify", version).apply();
        jsProgress(100, "Restarting with v" + version + "…");
        ui.post(new Runnable() {
            @Override public void run() { loadGame(); }
        });
    }

    private HttpURLConnection open(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", "Rocketery3D/" + shellVersion());
        return c;
    }

    private String fetchText(String url) throws IOException {
        HttpURLConnection c = open(url);
        if (c.getResponseCode() != 200) {
            throw new IOException("HTTP " + c.getResponseCode() + " fetching manifest");
        }
        InputStream in = c.getInputStream();
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) {
            bos.write(buf, 0, n);
            if (bos.size() > 1024 * 1024) throw new IOException("Manifest too large");
        }
        in.close();
        return bos.toString("UTF-8");
    }

    private void download(String url, File dest, long expectedSize)
            throws IOException {
        HttpURLConnection c = open(url);
        if (c.getResponseCode() != 200) {
            throw new IOException("HTTP " + c.getResponseCode() + " downloading update");
        }
        long total = expectedSize > 0 ? expectedSize : c.getContentLength();
        InputStream in = c.getInputStream();
        OutputStream out = new FileOutputStream(dest);
        byte[] buf = new byte[16384];
        long done = 0;
        int n, lastPct = -1;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
            done += n;
            if (done > 64L * 1024 * 1024) {
                out.close(); in.close();
                throw new IOException("Update package too large");
            }
            if (total > 0) {
                int pct = 5 + (int) (done * 65 / total);
                if (pct != lastPct) {
                    lastPct = pct;
                    jsProgress(pct, "Downloading update… " +
                            (done * 100 / total) + "%");
                }
            }
        }
        out.close();
        in.close();
    }

    private String sha256Hex(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        InputStream in = new FileInputStream(f);
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        in.close();
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private void unzip(File zip, File destDir) throws IOException {
        destDir.mkdirs();
        String destPath = destDir.getCanonicalPath();
        ZipInputStream zin = new ZipInputStream(new FileInputStream(zip));
        ZipEntry entry;
        byte[] buf = new byte[16384];
        while ((entry = zin.getNextEntry()) != null) {
            File out = new File(destDir, entry.getName());
            if (!out.getCanonicalPath().startsWith(destPath + File.separator)) {
                zin.close();
                throw new IOException("Bad path in update package");
            }
            if (entry.isDirectory()) {
                out.mkdirs();
                continue;
            }
            File parent = out.getParentFile();
            if (parent != null) parent.mkdirs();
            OutputStream os = new FileOutputStream(out);
            int n;
            while ((n = zin.read(buf)) > 0) os.write(buf, 0, n);
            os.close();
            zin.closeEntry();
        }
        zin.close();
    }

    private void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteRecursive(k);
        }
        f.delete();
    }

    /* ---------- JS callbacks ---------- */

    private void jsProgress(final int pct, final String stage) {
        ui.post(new Runnable() {
            @Override public void run() {
                wv.evaluateJavascript(
                    "window.__rocketeryUpdateProgress&&" +
                    "window.__rocketeryUpdateProgress(" + pct + "," +
                    JSONObject.quote(stage) + ")", null);
            }
        });
    }

    private void jsError(final String msg) {
        ui.post(new Runnable() {
            @Override public void run() {
                wv.evaluateJavascript(
                    "window.__rocketeryUpdateError&&" +
                    "window.__rocketeryUpdateError(" +
                    JSONObject.quote(msg) + ")", null);
            }
        });
    }

    /* ---------- window / lifecycle ---------- */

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

package app.solless.tempest;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/*
 * Tempest for Android. The app's pages are inside the APK and are served at an address that Google
 * keeps free for this. What's reached outside: the home server for syncing, if there is one, and Google, by ML Kit (Read.java). This class keeps the files, takes PDFs
 * that other apps hand over, and puts the finished PDFs in Documents/Tempest.
 */
public class Main extends Activity {
    static final String HOST = "appassets.androidplatform.net", TAG = "Tempest";
    static final int PICK = 1;
    // names from Android 10's MediaStore, which is newer than the library this is compiled against
    static final String FOLDER = "relative_path", PENDING = "is_pending", NAME = "_display_name", TYPE = "mime_type";

    WebView web;
    FrameLayout root;
    Shelf shelf;
    SharedPreferences copies; // notebook id -> its PDF in Documents/Tempest
    ValueCallback<Uri[]> chosen;
    boolean full;
    final List<String[]> incoming = new ArrayList<String[]>(); // id, name, type
    int incomingCount;

    /* the pen's movements come as they happen, not gathered up once for each picture on the screen */
    static class Paper extends WebView {
        Paper(Context c) { super(c); }
        @Override public boolean onTouchEvent(MotionEvent e) {
            if (e.getActionMasked() == MotionEvent.ACTION_DOWN && e.getToolType(0) == MotionEvent.TOOL_TYPE_STYLUS) requestUnbufferedDispatch(e);
            return super.onTouchEvent(e);
        }
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        int black = Color.parseColor("#070707");
        getWindow().setStatusBarColor(black);
        getWindow().setNavigationBarColor(black);
        shelf = new Shelf(getFilesDir());
        copies = getSharedPreferences("copies", MODE_PRIVATE);
        Shelf.drop(new File(getCacheDir(), "in"));
        Shelf.drop(new File(getCacheDir(), "net"));
        root = new FrameLayout(this);
        root.setBackgroundColor(black);
        // Android 15 draws every app under the bars and the keyboard: keep the page clear of them
        if (Build.VERSION.SDK_INT >= 35) root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
                return in.consumeSystemWindowInsets();
            }
        });
        setContentView(root);
        openPage();
        if (saved == null) takeIntent(getIntent());
    }

    void openPage() {
        web = new Paper(this);
        web.setBackgroundColor(Color.parseColor("#070707"));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setTextZoom(100); // the page is laid out for its own letter sizes
        web.addJavascriptInterface(new Bridge(), "TempestAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (chosen != null) chosen.onReceiveValue(null);
                chosen = cb;
                boolean pdf = false;
                for (String t : params.getAcceptTypes()) pdf |= t.contains("pdf");
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(pdf ? "*/*" : "image/*");
                if (pdf) i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/pdf", "image/*"});
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(i, PICK); } catch (Exception e) { chosen = null; return false; }
                return true;
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl("https://" + HOST + "/index.html");
    }

    class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            if (!HOST.equals(req.getUrl().getHost())) return answer(403, "text/plain", new ByteArrayInputStream(new byte[0]));
            try { return serve(req.getUrl().getPath()); }
            catch (IOException e) { return answer(404, "text/plain", new ByteArrayInputStream(new byte[0])); }
        }
        @Override @SuppressWarnings("deprecation") public boolean shouldOverrideUrlLoading(WebView v, String url) { return !HOST.equals(Uri.parse(url).getHost()); }
        /* Android stopped the page, usually because memory ran out: open it again (what was written is on disk) */
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            if (v != web) return true;
            root.removeView(web);
            web.destroy();
            openPage();
            return true;
        }
    }

    WebResourceResponse serve(String path) throws IOException {
        if (path == null) throw new IOException("no path");
        if (path.equals("/_data/")) return answer(200, "application/json", Shelf.text(new JSONArray(shelf.list()).toString()));
        if (path.startsWith("/_data/")) {
            String name = path.substring(7);
            if (name.endsWith("/ink")) return answer(200, "application/json", shelf.ink(name.substring(0, name.length() - 4)));
            File f = shelf.path(name);
            if (f == null) throw new IOException("bad name");
            return answer(200, kind(name), new FileInputStream(f));
        }
        if (path.matches("/_net/\\d{1,9}")) return answer(200, "application/octet-stream", new FileInputStream(new File(getCacheDir(), "net/" + path.substring(6) + ".in")));
        if (path.startsWith("/_in/")) {
            if (!path.substring(5).matches("\\d{1,9}")) throw new IOException("bad name");
            return answer(200, "application/octet-stream", new FileInputStream(new File(getCacheDir(), "in/" + path.substring(5))));
        }
        if (path.contains("..")) throw new IOException("bad name");
        return answer(200, kind(path), getAssets().open("web" + (path.equals("/") ? "/index.html" : path)));
    }

    static WebResourceResponse answer(int code, String type, InputStream in) {
        Map<String, String> h = new HashMap<String, String>();
        h.put("Cache-Control", "no-store");
        h.put("X-Content-Type-Options", "nosniff");
        h.put("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'");
        boolean text = type.startsWith("text/") || type.equals("application/json");
        return new WebResourceResponse(type, text ? "utf-8" : null, code, code == 200 ? "OK" : code == 403 ? "Forbidden" : "Not found", h, in);
    }

    static String kind(String p) {
        String e = p.substring(p.lastIndexOf('.') + 1);
        if (e.equals("html") || e.equals("css")) return "text/" + e;
        if (e.equals("js")) return "text/javascript";
        if (e.equals("json")) return "application/json";
        if (e.equals("pdf")) return "application/pdf";
        if (e.equals("png") || e.equals("webp")) return "image/" + e;
        if (e.equals("jpg")) return "image/jpeg";
        if (e.equals("woff2") || e.equals("ttf")) return "font/" + e;
        return e.equals("txt") ? "text/plain" : "application/octet-stream";
    }

    void js(final String s) { runOnUiThread(new Runnable() { public void run() { if (web != null) web.evaluateJavascript(s, null); } }); }

    // ---- what the page can ask for; it calls these from a thread of its own, one at a time

    class Bridge {
        Shelf.Writing w;
        String copyId, copyFolder, copyName;

        @JavascriptInterface public boolean write(String name, String text) {
            try { shelf.write(name, text); return true; } catch (IOException e) { Log.w(TAG, e); return false; }
        }
        @JavascriptInterface public boolean begin(String name) {
            if (name.matches("_net/\\d{1,9}")) return start(new File(getCacheDir(), "net/" + name.substring(5) + ".out"));
            File f = shelf.path(name);
            return f != null && start(f);
        }
        boolean start(File f) {
            if (w != null) w.stop();
            w = null;
            try { w = new Shelf.Writing(f); return true; } catch (IOException e) { Log.w(TAG, e); return false; }
        }
        @JavascriptInterface public boolean more(String b64) {
            if (w == null) return false;
            try { w.out.write(Base64.decode(b64, Base64.DEFAULT)); return true; } catch (Exception e) { Log.w(TAG, e); w.stop(); w = null; return false; }
        }
        @JavascriptInterface public boolean done() {
            if (w == null) return false;
            try { w.done(); return true; } catch (IOException e) { Log.w(TAG, e); w.stop(); return false; } finally { w = null; }
        }
        @JavascriptInterface public void bin(String name) { if (Shelf.MOMENT.matcher(name).matches()) shelf.path(name).delete(); }
        @JavascriptInterface public void drop(String id) { if (Shelf.ID.matcher(id).matches()) Shelf.drop(new File(shelf.home(id), id)); }

        @JavascriptInterface public boolean copyBegin(String id, String folder, String name) {
            if (!Shelf.ID.matcher(id).matches()) return false;
            copyId = id;
            copyFolder = "Documents/Tempest/" + (folder.isEmpty() ? "" : Shelf.fileName(folder, "Folder") + "/");
            copyName = Shelf.fileName(name, "Notebook") + ".pdf";
            return start(new File(getCacheDir(), "copy.pdf"));
        }
        @JavascriptInterface public boolean copyDone() {
            if (!done()) return false;
            File f = new File(getCacheDir(), "copy.pdf");
            try { publish(copyId, copyFolder, copyName, f); return true; }
            catch (Exception e) { Log.w(TAG, e); return false; }
            finally { f.delete(); }
        }
        @JavascriptInterface public void uncopy(String id) {
            String u = copies.getString(id, null);
            if (u == null) return;
            try { getContentResolver().delete(Uri.parse(u), null, null); } catch (Exception e) { Log.w(TAG, e); }
            copies.edit().remove(id).commit();
        }
        @JavascriptInterface public boolean hand(String id, String how) {
            String u = copies.getString(id, null);
            if (u == null) return false;
            Uri uri = Uri.parse(u);
            Intent i;
            if (how.equals("share")) {
                i = new Intent(Intent.ACTION_SEND).setType("application/pdf").putExtra(Intent.EXTRA_STREAM, uri);
                i.setClipData(ClipData.newRawUri(null, uri));
            } else i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/pdf");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent c = Intent.createChooser(i, null);
            c.putExtra("android.intent.extra.EXCLUDE_COMPONENTS", new android.os.Parcelable[]{getComponentName()});
            try { startActivity(c); return true; } catch (Exception e) { Log.w(TAG, e); return false; }
        }

        @JavascriptInterface public String incoming() {
            JSONArray a = new JSONArray();
            synchronized (incoming) {
                for (String[] f : incoming) try { a.put(new JSONObject().put("id", f[0]).put("name", f[1]).put("type", f[2])); } catch (Exception ignored) { }
                incoming.clear();
            }
            return a.toString();
        }

        /* a picture copied in another app */
        @JavascriptInterface public boolean hasPicture() {
            try {
                ClipDescription d = ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).getPrimaryClipDescription();
                return d != null && d.hasMimeType("image/*");
            } catch (Exception e) { return false; }
        }
        @JavascriptInterface public String picture() {
            try {
                ClipData c = ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).getPrimaryClip();
                for (int i = 0; i < c.getItemCount(); i++) {
                    Uri u = c.getItemAt(i).getUri();
                    String t = u == null ? null : getContentResolver().getType(u);
                    if (t == null || !t.startsWith("image/")) continue;
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    InputStream in = getContentResolver().openInputStream(u);
                    try { Shelf.pour(in, out); } finally { in.close(); }
                    return "data:" + t + ";base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                }
            } catch (Exception e) { Log.w(TAG, e); }
            return "";
        }

        /* one question to the home server; the answer waits in a file, and the page is told */
        @JavascriptInterface public void find(final int id) {
            pool.execute(new Runnable() { public void run() { js("netDone(" + id + "," + Find.servers(47931) + ")"); } });
        }
        @JavascriptInterface public void net(final int id, final String ask) {
            pool.execute(new Runnable() { public void run() { js("netDone(" + id + "," + Away.reach(new File(getCacheDir(), "net"), id, ask) + ")"); } });
        }
        /* handwriting to words */
        @JavascriptInterface public void read(final int id, final String ask) {
            pool.execute(new Runnable() { public void run() { js("netDone(" + id + "," + Read.answer(ask).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ")"); } });
        }
        /* a newer version from the home server (Fresh.java) */
        @JavascriptInterface public void fresh(final int id, final String at, final boolean github) {
            pool.execute(new Runnable() { public void run() { js("netDone(" + id + "," + Fresh.look(Main.this, at, github) + ")"); } });
        }
        @JavascriptInterface public String freshInstall() { return Fresh.install(Main.this); }
        @JavascriptInterface public void netDrop(int id) {
            new File(getCacheDir(), "net/" + id + ".in").delete();
            new File(getCacheDir(), "net/" + id + ".out").delete();
        }

        @JavascriptInterface public void full(final boolean on) { runOnUiThread(new Runnable() { public void run() { full = on; bars(); } }); }
    }

    final java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newCachedThreadPool();

    /* The PDF with the writing on it, in Documents/Tempest: a file like any other, which stays if Tempest is removed. */
    void publish(String id, String folder, String name, File f) throws IOException {
        ContentResolver r = getContentResolver();
        String was = copies.getString(id, null);
        if (was != null) {
            Uri u = Uri.parse(was);
            try {
                if (!folder.equals(copies.getString(id + "/folder", "")) || !name.equals(copies.getString(id + "/name", ""))) {
                    ContentValues v = new ContentValues();
                    v.put(NAME, name);
                    v.put(FOLDER, folder);
                    if (r.update(u, v, null, null) < 1) throw new IOException("it's gone");
                }
                pour(f, r.openOutputStream(u, "wt"));
                remember(id, u, folder, name);
                return;
            } catch (Exception e) { // removed or taken over by another app, or the new name is taken: make a new one
                Log.w(TAG, e);
            }
        }
        ContentValues v = new ContentValues();
        v.put(NAME, name);
        v.put(TYPE, "application/pdf");
        v.put(FOLDER, folder);
        v.put(PENDING, 1);
        Uri u = r.insert(MediaStore.Files.getContentUri("external_primary"), v);
        if (u == null) throw new IOException("no place for it");
        try {
            pour(f, r.openOutputStream(u, "wt"));
            v = new ContentValues();
            v.put(PENDING, 0);
            r.update(u, v, null, null);
        } catch (IOException e) { r.delete(u, null, null); throw e; }
        remember(id, u, folder, name);
        if (was != null) try { r.delete(Uri.parse(was), null, null); } catch (Exception ignored) { } // only ever Tempest's own
    }

    void remember(String id, Uri u, String folder, String name) {
        copies.edit().putString(id, u.toString()).putString(id + "/folder", folder).putString(id + "/name", name).commit();
    }

    static void pour(File f, OutputStream out) throws IOException {
        if (out == null) throw new IOException("can't write there");
        InputStream in = new FileInputStream(f);
        try { Shelf.pour(in, out); } finally { in.close(); out.close(); }
    }

    // ---- files from other apps: "Open with" and "Share"

    void takeIntent(Intent i) {
        if (i == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        final List<Uri> uris = new ArrayList<Uri>();
        try {
            if (Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null) uris.add(i.getData());
            else if (Intent.ACTION_SEND.equals(i.getAction())) { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) uris.add(u); }
            else if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) { ArrayList<Uri> l = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (l != null) uris.addAll(l); }
        } catch (Exception e) { Log.w(TAG, e); }
        for (int k = uris.size() - 1; k >= 0; k--) { // never a file path, which could name one of Tempest's own files
            Uri u = uris.get(k);
            if (u == null || !"content".equals(u.getScheme())) uris.remove(k);
        }
        if (uris.isEmpty()) return;
        new Thread(new Runnable() { public void run() {
            for (Uri u : uris) {
                String name = "Shared", type = getContentResolver().getType(u);
                try {
                    Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
                    if (c != null) try { if (c.moveToFirst() && !c.isNull(0)) name = c.getString(0); } finally { c.close(); }
                } catch (Exception ignored) { }
                try {
                    File dir = new File(getCacheDir(), "in");
                    dir.mkdirs();
                    synchronized (incoming) { incomingCount++; }
                    String id = "" + incomingCount;
                    OutputStream out = new FileOutputStream(new File(dir, id));
                    InputStream in = getContentResolver().openInputStream(u);
                    try { Shelf.pour(in, out); } finally { out.close(); in.close(); }
                    synchronized (incoming) { incoming.add(new String[]{id, name, type == null ? "" : type}); }
                } catch (Exception e) { Log.w(TAG, e); }
            }
            js("window.tempestReady && tempestIn()"); // still starting? Then it asks by itself
        } }).start();
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); takeIntent(i); }

    @Override protected void onActivityResult(int req, int code, Intent data) {
        if (req != PICK || chosen == null) { super.onActivityResult(req, code, data); return; }
        Uri[] out = null;
        if (code == RESULT_OK && data != null) {
            ClipData c = data.getClipData();
            if (c != null) { out = new Uri[c.getItemCount()]; for (int i = 0; i < out.length; i++) out[i] = c.getItemAt(i).getUri(); }
            else if (data.getData() != null) out = new Uri[]{data.getData()};
        }
        chosen.onReceiveValue(out);
        chosen = null;
    }

    // ---- leaving, coming back, full screen

    @Override protected void onPause() { js("window.tempestHide && tempestHide()"); super.onPause(); }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.tempestBack ? tempestBack() : false", new ValueCallback<String>() {
            public void onReceiveValue(String v) { if (!"true".equals(v)) moveTaskToBack(true); }
        });
    }

    @SuppressWarnings("deprecation") void bars() {
        getWindow().getDecorView().setSystemUiVisibility(full ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION : 0);
    }

    @Override public void onWindowFocusChanged(boolean has) { super.onWindowFocusChanged(has); if (has && full) bars(); }
}

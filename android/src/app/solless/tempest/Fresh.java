package app.solless.tempest;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.util.Log;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import java.security.DigestInputStream;
import java.security.MessageDigest;

/*
 * Updates, from the home server this app syncs with (synchome/apps.go). A newer app is fetched and waits in the
 * cache until it's asked for. What makes it safe is Android itself: it only puts an app in this one's place that
 * was signed with the same key and is newer.
 */
public class Fresh extends BroadcastReceiver {
    static final String TAG = "Fresh";
    static File waiting;

    /* {"ready":"1.8.0"}, {} when there's nothing new, or {"error":...} */
    static synchronized String look(Context c, String at) {
        JSONObject out = new JSONObject();
        try {
            URL u = new URL(at);
            if (!u.getProtocol().matches("https?")) return "{}";
            String apps = u.getProtocol() + "://" + u.getAuthority() + "/v1/apps", app = "tempest";
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            if (!get(apps, b)) return "{}"; // an older server
            JSONObject all = new JSONObject(b.toString("UTF-8")).getJSONObject("apps");
            if (!all.has(app)) return "{}";
            JSONObject l = new JSONObject(new String(Base64.decode(all.getJSONObject(app).getString("list"), Base64.DEFAULT), "UTF-8"));
            String v = l.getString("version"), want = l.getJSONObject("files").optString("android.apk");
            if (!app.equals(l.getString("app")) || !v.matches("[0-9.]{3,20}") || want.isEmpty() || !newer(v, c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName)) return "{}";
            File dir = new File(c.getCacheDir(), "fresh"), to = new File(dir, v + ".apk");
            if (!to.exists() || !want.equals(sum(to))) {
                Shelf.drop(dir);
                dir.mkdirs();
                File part = new File(dir, "part");
                OutputStream o = new FileOutputStream(part);
                boolean got;
                try { got = get(apps + "/" + app + "/android.apk", o); } finally { o.close(); }
                if (!got || !want.equals(sum(part)) || !part.renameTo(to)) { part.delete(); return "{\"error\":\"It didn't arrive whole.\"}"; }
            }
            PackageInfo p = c.getPackageManager().getPackageArchiveInfo(to.getPath(), 0);
            if (p == null || !c.getPackageName().equals(p.packageName)) { to.delete(); return "{\"error\":\"It isn't this app.\"}"; }
            waiting = to;
            return out.put("ready", v).toString();
        } catch (Exception e) {
            Log.w(TAG, e);
            return "{\"error\":\"The home server couldn't be asked.\"}";
        }
    }

    static boolean get(String at, OutputStream to) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(at).openConnection(Proxy.NO_PROXY);
        try {
            h.setInstanceFollowRedirects(false);
            h.setUseCaches(false);
            h.setConnectTimeout(6000);
            h.setReadTimeout(60000);
            h.setRequestProperty("Accept-Encoding", "identity");
            if (h.getResponseCode() != 200) return false;
            InputStream in = h.getInputStream();
            try { Shelf.pour(in, to); } finally { in.close(); }
            return true;
        } finally { h.disconnect(); }
    }

    static String sum(File f) throws Exception {
        DigestInputStream in = new DigestInputStream(new FileInputStream(f), MessageDigest.getInstance("SHA-256"));
        byte[] b = new byte[1 << 16];
        try { while (in.read(b) >= 0) { } } finally { in.close(); }
        StringBuilder s = new StringBuilder();
        for (byte x : in.getMessageDigest().digest()) s.append(String.format("%02x", x));
        return s.toString();
    }

    static boolean newer(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length ? Integer.parseInt(x[i]) : 0, q = i < y.length ? Integer.parseInt(y[i]) : 0;
            if (p != q) return p > q;
        }
        return false;
    }

    /* "ok" once Android has it, "allow" when it must first be allowed to install, "" when that didn't work */
    static String install(Activity a) {
        File f = waiting;
        if (f == null || !f.exists()) return "";
        try {
            if (!a.getPackageManager().canRequestPackageInstalls()) {
                a.startActivity(new Intent("android.settings.MANAGE_UNKNOWN_APP_SOURCES", Uri.parse("package:" + a.getPackageName())));
                return "allow";
            }
            PackageInstaller i = a.getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            p.setAppPackageName(a.getPackageName());
            if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED); // after the first time, one tap is enough
            int id = i.createSession(p);
            PackageInstaller.Session s = i.openSession(id);
            try {
                OutputStream o = s.openWrite("app", 0, f.length());
                InputStream in = new FileInputStream(f);
                try { Shelf.pour(in, o); s.fsync(o); } finally { in.close(); o.close(); }
                int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0); // Android adds its answer to it
                s.commit(PendingIntent.getBroadcast(a, id, new Intent(a, Fresh.class), flags).getIntentSender());
            } finally { s.close(); }
            return "ok";
        } catch (Exception e) {
            Log.w(TAG, e);
            return "";
        }
    }

    /* Android's answer: usually that it wants to ask first */
    @Override @SuppressWarnings("deprecation") public void onReceive(Context c, Intent i) {
        int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ask != null) try { c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { Log.w(TAG, e); }
        } else if (s != PackageInstaller.STATUS_SUCCESS) Log.w(TAG, "not installed: " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
    }
}

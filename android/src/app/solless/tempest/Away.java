package app.solless.tempest;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/* The way to the home server: a page may not ask another computer itself. */
class Away {
    /* {"status":...,"headers":{...}}, or null when nothing answers. Only a sync server's own addresses. */
    static String reach(File dir, int id, String ask) {
        HttpURLConnection c = null;
        try {
            JSONObject q = new JSONObject(ask), h = q.getJSONObject("headers"), got = new JSONObject();
            URL u = new URL(q.getString("url"));
            if (!u.getProtocol().matches("https?") || !(u.getPath().equals("/hello") || u.getPath().startsWith("/v1/"))) return "null";
            dir.mkdirs();
            c = (HttpURLConnection) u.openConnection(Proxy.NO_PROXY);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(5000);
            c.setReadTimeout(Math.max(1000, q.getInt("timeout")));
            c.setRequestMethod(q.getString("method"));
            c.setRequestProperty("Accept-Encoding", "identity");
            for (Iterator<String> k = h.keys(); k.hasNext(); ) { String n = k.next(); c.setRequestProperty(n, h.getString(n)); }
            if (q.getBoolean("body")) {
                File f = new File(dir, id + ".out");
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(f.length());
                InputStream b = new FileInputStream(f);
                OutputStream o = c.getOutputStream();
                try { Shelf.pour(b, o); } finally { b.close(); o.close(); }
            }
            int status = c.getResponseCode();
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            OutputStream out = new FileOutputStream(new File(dir, id + ".in"));
            try { if (in != null) Shelf.pour(in, out); } finally { out.close(); if (in != null) in.close(); }
            for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) if (e.getKey() != null) got.put(e.getKey().toLowerCase(Locale.ROOT), e.getValue().get(0));
            if (got.has("content-length") && got.getLong("content-length") != new File(dir, id + ".in").length()) return "null";
            return new JSONObject().put("status", status).put("headers", got).toString();
        } catch (Exception e) {
            return "null";
        } finally { if (c != null) c.disconnect(); }
    }
}

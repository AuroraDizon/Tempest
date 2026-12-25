package app.solless.tempest;
import com.sun.net.httpserver.*;
import java.io.*;import java.net.*;import java.nio.file.*;import java.util.*;
/* Stands in for Android: the real Shelf.java, with Main's bridge reached over http. For android.js only. */
public class Fake {
    static Shelf.Writing w; static String copy;
    public static void main(String[] a) throws Exception {
        File dir = new File(a[0]), web = new File(a[1]), docs = new File(dir, "docs"); docs.mkdirs(); Shelf s = new Shelf(dir);
        HttpServer h = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        h.setExecutor(java.util.concurrent.Executors.newCachedThreadPool());
        h.createContext("/", x -> { String p = x.getRequestURI().getPath(); int code = 200; InputStream in; String type = "application/octet-stream";
            byte[] body = readAll(x.getRequestBody());
            try {
                if (p.equals("/_b/net")) { String[] q = new String(body, "UTF-8").split("\n", 2); in = Shelf.text(Away.reach(new File(dir, "net"), Integer.parseInt(q[0]), q[1])); }
                else if (p.equals("/_b/find")) in = Shelf.text(Find.servers(Integer.parseInt(System.getProperty("port", "47931"))));
                else if (p.startsWith("/_b/")) { in = Shelf.text(call(s, docs, p.substring(4), x.getRequestHeaders().getFirst("X-Arg"), body)); }
                else if (p.startsWith("/_net/")) in = new FileInputStream(new File(dir, "net/" + p.substring(6) + ".in"));
                else if (p.equals("/_data/")) { in = Shelf.text("[\"" + String.join("\",\"", s.list()) + "\"]"); if (s.list().isEmpty()) in = Shelf.text("[]"); }
                else if (p.startsWith("/_data/") && p.endsWith("/ink")) in = s.ink(p.substring(7, p.length() - 4));
                else if (p.startsWith("/_data/")) { File f = s.path(p.substring(7)); if (f == null) throw new IOException("bad name"); in = new FileInputStream(f); }
                else { if (p.equals("/")) p = "/index.html"; in = new FileInputStream(new File(web, p)); type = p.endsWith("html") ? "text/html" : p.endsWith("js") ? "text/javascript" : p.endsWith("css") ? "text/css" : type; }
            } catch (IOException e) { code = 404; in = Shelf.text(""); }
            x.getResponseHeaders().set("Content-Type", type); x.sendResponseHeaders(code, 0); OutputStream o = x.getResponseBody(); Shelf.pour(in, o); o.close(); });
        h.start(); System.out.println("http://127.0.0.1:" + h.getAddress().getPort() + "/");
    }
    static byte[] readAll(InputStream in) throws IOException { ByteArrayOutputStream o = new ByteArrayOutputStream(); Shelf.pour(in, o); return o.toByteArray(); }
    static synchronized String call(Shelf s, File docs, String f, String arg, byte[] body) throws IOException {
        String[] q = arg == null ? new String[0] : URLDecoder.decode(arg, "UTF-8").split("\n", -1);
        try { switch (f) {
            case "write": s.write(q[0], new String(body, "UTF-8")); return "true";
            case "begin": w = new Shelf.Writing(q[0].startsWith("_net/") ? new File(s.dir, "net/" + q[0].substring(5) + ".out") : s.path(q[0])); return "true";
            case "more": w.out.write(Base64.getDecoder().decode(new String(body, "UTF-8"))); return "true";
            case "done": w.done(); w = null; return "true";
            case "drop": Shelf.drop(new File(s.books, q[0])); return "true";
            case "copyBegin": { File d = q[1].isEmpty() ? docs : new File(docs, Shelf.fileName(q[1], "Folder")); d.mkdirs(); w = new Shelf.Writing(new File(d, Shelf.fileName(q[2], "Notebook") + ".pdf")); return "true"; }
        } } catch (Exception e) { return "false"; } return "true"; }
}

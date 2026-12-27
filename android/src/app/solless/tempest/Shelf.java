package app.solless.tempest;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.SequenceInputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.regex.Pattern;

/* Notebooks on disk, the same folders as on Windows (see shelf.go). Plain Java, so it can be tested
   without Android. */
class Shelf {
    static final Pattern ID = Pattern.compile("[A-Za-z0-9-]{1,40}");
    static final Pattern PATH = Pattern.compile("settings\\.json|[A-Za-z0-9-]{1,40}/(notebook\\.json|cover\\.jpg|(pages|files|pics|base)/[A-Za-z0-9-]{1,60}\\.(json|pdf|png|jpg))");
    /* a moment of Time warp (warp.js): the only single files that are ever deleted */
    static final Pattern MOMENT = Pattern.compile("warp-[A-Za-z0-9-]{1,35}/(pages|base)/[A-Za-z0-9-]{1,60}\\.json");
    final File dir, books;

    Shelf(File dir) { this.dir = dir; books = new File(dir, "notebooks"); }

    /* the file for a name the page asked for, or null if it isn't a name it may use */
    File path(String name) {
        if (name == null || !PATH.matcher(name).matches()) return null;
        return name.equals("settings.json") ? new File(dir, name) : new File(home(name), name);
    }

    /* moments of Time warp and what's kept of the library aren't notebooks, and stay apart from them */
    File home(String name) { return name.startsWith("warp-") ? new File(dir, "warp") : name.equals("library") || name.startsWith("library/") ? dir : books; }

    List<String> list() {
        List<String> out = new ArrayList<String>();
        String[] names = books.list();
        if (names != null) for (String n : names) if (ID.matcher(n).matches() && new File(books, n + "/notebook.json").exists()) out.add(n);
        Collections.sort(out);
        return out;
    }

    /* the ink of every page as one answer: {"page id": [...], ...} */
    InputStream ink(String id) throws IOException {
        if (!ID.matcher(id).matches()) throw new IOException("bad name");
        List<InputStream> parts = new ArrayList<InputStream>();
        String sep = "{";
        File[] fs = new File(books, id + "/pages").listFiles();
        if (fs != null) for (File f : fs) {
            String n = f.getName();
            if (!n.endsWith(".json") || !ID.matcher(n = n.substring(0, n.length() - 5)).matches()) continue;
            byte[] b = read(f);
            // a page that isn't whole must not take the others with it
            if (b.length < 2 || b[0] != '[' || b[b.length - 1] != ']') b = "null".getBytes("UTF-8");
            parts.add(text(sep + "\"" + n + "\":"));
            parts.add(new ByteArrayInputStream(b));
            sep = ",";
        }
        parts.add(text(sep.equals("{") ? "{}" : "}"));
        return new SequenceInputStream(Collections.enumeration(parts));
    }

    static InputStream text(String s) throws IOException { return new ByteArrayInputStream(s.getBytes("UTF-8")); }

    static byte[] read(File f) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        InputStream in = new FileInputStream(f);
        try { pour(in, out); } finally { in.close(); }
        return out.toByteArray();
    }

    static void pour(InputStream in, OutputStream out) throws IOException {
        byte[] b = new byte[65536];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
    }

    void write(String name, String s) throws IOException {
        File f = path(name);
        if (f == null) throw new IOException("bad name");
        Writing w = new Writing(f);
        try { w.out.write(s.getBytes("UTF-8")); w.done(); } catch (IOException e) { w.stop(); throw e; }
    }

    static boolean drop(File f) {
        File[] in = f.listFiles();
        if (in != null) for (File x : in) drop(x);
        return f.delete();
    }

    /* A file being written. It takes the old one's place only once it's whole, so a flat battery
       leaves either the old one or the new one. */
    static class Writing {
        final File to, tmp;
        final FileOutputStream out;
        Writing(File to) throws IOException {
            this.to = to;
            to.getParentFile().mkdirs();
            tmp = File.createTempFile("new-", ".tmp", to.getParentFile());
            out = new FileOutputStream(tmp);
        }
        void done() throws IOException {
            out.getFD().sync();
            out.close();
            if (!tmp.renameTo(to)) { tmp.delete(); throw new IOException("couldn't put " + to.getName() + " in place"); }
        }
        void stop() { try { out.close(); } catch (IOException ignored) { } tmp.delete(); }
    }

    /* a name that Android's storage takes */
    static String fileName(String s, String instead) {
        s = s == null ? "" : s.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1f]+", " ").replaceAll("\\s+", " ").replaceAll("^[ .]+|[ .]+$", "");
        if (s.length() > 100) s = s.substring(0, Character.isHighSurrogate(s.charAt(99)) ? 99 : 100).trim();
        return s.isEmpty() ? instead : s;
    }
}

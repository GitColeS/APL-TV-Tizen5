package com.knikt.apltv;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/* (3.1, #210) Movies and series from a folder, a memory card or a USB drive (js/folders.js): the same addresses and the same
   answers as desktop/folders.js, read through Android's own window and its document trees.

   What may be read, and by whom:
   - Only the folders the person chose in Android's window (ACTION_OPEN_DOCUMENT_TREE), for reading. APL TV asks for no
     storage permission: Android itself refuses all the rest (a document outside the tree is a SecurityException).
   - The page never gives a path nor receives an address of these documents: a number for the folder, a number for each file,
     found again in our own listing. The file's name is asked again when it opens: a video or a subtitle, nothing else.
   - Only this app's page and its player: from this device (127.0.0.1), under that name (Host), with the secret drawn at each
     start (the page's bridge gives it), after Helper's own look at where a page comes from.
   - Read only, with byte ranges. No path and no file name in the log. */
final class Folders {
    interface Log { void line(String s); }

    private static final Map<String, String> VIDEO = new HashMap<>();
    static {
        String[] v = { "mkv", "video/x-matroska", "webm", "video/webm", "mp4", "video/mp4", "m4v", "video/mp4", "mov", "video/mp4", "ts", "video/mp2t", "m2ts", "video/mp2t", "mts", "video/mp2t",
            "avi", "video/x-msvideo", "wmv", "video/x-ms-wmv", "mpg", "video/mpeg", "mpeg", "video/mpeg", "flv", "video/x-flv", "ogv", "video/ogg", "3gp", "video/3gpp" };
        for (int i = 0; i < v.length; i += 2) VIDEO.put(v[i], v[i + 1]);
    }
    private static boolean sub(String x) { return x.equals("srt") || x.equals("vtt") || x.equals("ass") || x.equals("ssa"); }
    private static final int MAX_FILES = 20000, MAX_DEEP = 9;
    private static final long SLOW = 12000;
    // never a film: what the systems put on a disk; at the top of a disk only, the system itself and the apps' own folder
    private static final Pattern SKIP = Pattern.compile("(?i)(?:\\..*|\\$(?:recycle|win|sys|get|extend).*|system volume information|lost\\+found|lost\\.dir|found\\.\\d+|@eadir|#recycle|node_modules)"),
        SKIP_TOP = Pattern.compile("(?i)(?:android|windows|program files(?: \\(x86\\))?|programdata|appdata)"),
        SEASON = Pattern.compile("(?i)(?:(?:s|season|saison|staffel|temporada|stagione|sezon|livre|book)[ ._-]*\\d{1,3}|specials?)"),
        ROUTE = Pattern.compile("/folder/([0-9a-f]{32})/([0-9a-f]{12})/(?:(list)|(check)/([0-9a-f]{20})|v/([0-9a-f]{20})\\.([0-9a-z]{2,4}))"),
        HOST = Pattern.compile("(?i)(?:127\\.0\\.0\\.1|localhost)(?::\\d{1,5})?"), RANGE = Pattern.compile("bytes=(\\d{0,15})-(\\d{0,15})"), SIG = Pattern.compile("(?:^|&)sig=([0-9a-f]{16})(?:&|$)"),
        SUBDIR = Pattern.compile("(?i)(?:subs?|subtitles?|vtt|srt)/.*");

    private static final class Fold { String id, doc; Uri uri; }
    private static final class One { String rel, doc; long size, added; }
    private static final class Book {
        String sig; final List<One> files; final Map<String, One> at = new HashMap<>();
        Book(List<One> l, String s) { files = l; sig = s; for (One x : l) at.put(idOf(x.rel), x); }
    }
    /* why a folder or a file can't be read: "away" (the drive), "gone" (the file), "unknown" (chosen again), "no" (not ours to give) */
    private static final class Why extends Exception { final String word; Why(String w) { super(w); word = w; } }

    final String key;
    private final Context ctx;
    private final ContentResolver cr;
    private final Log log;
    private List<Fold> folds = null;
    private final Map<String, Book> books = new HashMap<>();
    private final Map<String, Object> locks = new HashMap<>();

    Folders(Context c, Log l) {
        ctx = c.getApplicationContext(); cr = ctx.getContentResolver(); log = l;
        byte[] b = new byte[16];
        new SecureRandom().nextBytes(b);
        key = hex(b, 16);
    }
    private static String hex(byte[] b, int n) { StringBuilder s = new StringBuilder(); for (int i = 0; i < n; i++) s.append(String.format(Locale.US, "%02x", b[i])); return s.toString(); }
    private static MessageDigest sha() { try { return MessageDigest.getInstance("SHA-256"); } catch (Exception e) { throw new IllegalStateException(e); } }
    private static String idOf(String rel) { return hex(sha().digest(("apl folder\n" + rel).getBytes(StandardCharsets.UTF_8)), 10); }
    private static String extOf(String name) {
        int i = name.lastIndexOf('.');
        String x = i >= 0 ? name.substring(i + 1).toLowerCase(Locale.US) : "";
        return x.matches("[0-9a-z]{2,4}") ? x : "";
    }

    /* ---------- what is kept, in the app's own files: the folders, and for each its listing ---------- */
    private SharedPreferences prefs() { return ctx.getSharedPreferences("apl_folders", Context.MODE_PRIVATE); }
    private synchronized List<Fold> all() {
        if (folds != null) return folds;
        folds = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(prefs().getString("list", "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                Fold f = new Fold();
                f.id = o.getString("id"); f.uri = Uri.parse(o.getString("uri")); f.doc = o.getString("doc");
                if (f.id.matches("[0-9a-f]{12}")) folds.add(f);
            }
        } catch (Exception e) { log.line("folders: their list was not read"); }
        return folds;
    }
    private synchronized void save() {
        JSONArray a = new JSONArray();
        try { for (Fold f : all()) a.put(new JSONObject().put("id", f.id).put("uri", f.uri.toString()).put("doc", f.doc)); } catch (Exception e) { return; }
        prefs().edit().putString("list", a.toString()).apply();
    }
    private synchronized Fold byId(String id) { for (Fold f : all()) if (f.id.equals(id)) return f; return null; }
    private File bookFile(String id) { return new File(new File(ctx.getFilesDir(), "folders"), id + ".json"); }
    private Book book(String id) {
        synchronized (books) { if (books.containsKey(id)) return books.get(id); }
        Book b = null;
        File h = bookFile(id);
        if (h.exists()) try (FileInputStream in = new FileInputStream(h)) {
            byte[] raw = new byte[(int) h.length()];
            int got = 0, n;
            while (got < raw.length && (n = in.read(raw, got, raw.length - got)) > 0) got += n;
            JSONObject o = new JSONObject(new String(raw, 0, got, StandardCharsets.UTF_8));
            JSONArray a = o.getJSONArray("files");
            List<One> l = new ArrayList<>(a.length());
            for (int i = 0; i < a.length(); i++) {
                JSONArray y = a.getJSONArray(i);
                One x = new One();
                x.rel = y.getString(0); x.size = y.getLong(1); x.added = y.getLong(2); x.doc = y.getString(3);
                l.add(x);
            }
            b = new Book(l, o.getString("sig"));
        } catch (Exception e) { log.line("folders: a listing was not read (" + e.getClass().getSimpleName() + ")"); }
        synchronized (books) { books.put(id, b); }
        return b;
    }
    private void keep(String id, Book b) {
        File h = bookFile(id), t = new File(h.getPath() + ".tmp");
        try {
            if (h.getParentFile() != null) h.getParentFile().mkdirs();
            JSONArray a = new JSONArray();
            for (One x : b.files) a.put(new JSONArray().put(x.rel).put(x.size).put(x.added).put(x.doc));
            try (FileOutputStream o = new FileOutputStream(t)) { o.write(new JSONObject().put("sig", b.sig).put("files", a).toString().getBytes(StandardCharsets.UTF_8)); }
            if (!t.renameTo(h)) throw new IOException("rename");
        } catch (Exception e) { log.line("folders: a listing was not kept (" + e.getClass().getSimpleName() + ")"); }
    }

    /* ---------- Android's document trees ---------- */
    private static final String[] LOOK = { Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE };
    // a document's name and type as they are now; null: it is not there
    private String[] look(Fold f, String doc) throws Why {
        try (Cursor c = cr.query(DocumentsContract.buildDocumentUriUsingTree(f.uri, doc), LOOK, null, null, null)) {
            if (c == null || !c.moveToFirst()) return null;
            return new String[] { c.isNull(0) ? "" : c.getString(0), c.isNull(1) ? "" : c.getString(1) };
        } catch (SecurityException e) { throw new Why("unknown"); }
        catch (RuntimeException e) { return null; }
    }
    private boolean here(Fold f) { try { return look(f, f.doc) != null; } catch (Why e) { return false; } }
    /* A folder of our own chosen tree. Android looks at it too (it refuses a document outside the tree); its ids for the
       storages are paths, so a step back up is refused here before it is asked */
    private static boolean inside(Fold f, String doc) {
        if (doc == null || doc.isEmpty() || doc.equals(f.doc)) return false;
        for (String p : doc.split("[/:]", -1)) if (p.equals("..")) return false;
        if (!"com.android.externalstorage.documents".equals(f.uri.getAuthority())) return true;
        return doc.startsWith(f.doc.endsWith(":") || f.doc.endsWith("/") ? f.doc : f.doc + "/");
    }

    /* What Android's window gave (MainActivity.onActivityResult): kept, for reading only */
    String add(Uri uri) throws Exception {
        try { cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (SecurityException e) { log.line("folders: Android lends this folder until the next start only"); }
        Fold f = null;
        synchronized (this) { for (Fold x : all()) if (x.uri.equals(uri)) f = x; }
        boolean isNew = f == null;
        if (isNew) {
            f = new Fold();
            byte[] b = new byte[6];
            new SecureRandom().nextBytes(b);
            f.id = hex(b, 6); f.uri = uri; f.doc = DocumentsContract.getTreeDocumentId(uri);
        }
        String[] r = look(f, f.doc);
        if (r == null) throw new Why("away");
        if (isNew) synchronized (this) { all().add(f); save(); }
        // (a season chosen by itself: which show it is, its parent's name says)
        String name = r[0].trim(), up = "", path = f.doc.substring(f.doc.indexOf(':') + 1);
        String[] parts = path.split("/");
        if (parts.length > 1 && SEASON.matcher(name).matches()) up = parts[parts.length - 2];
        return new JSONObject().put("id", f.id).put("name", name.isEmpty() ? "USB" : name).put("up", up).put("drive", 0).toString();
    }
    boolean drop(String id) {
        Fold f = byId(id);
        if (f == null) return false;
        synchronized (this) { all().remove(f); save(); }
        synchronized (books) { books.remove(id); }
        bookFile(id).delete();
        // (3.8.1) the same folder may be the one of the downloads: Android keeps lending it then
        if (!Downloads.get(ctx).uses(f.uri)) try { cr.releasePersistableUriPermission(f.uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (SecurityException e) { }
        return true;
    }

    /* ---------- what a folder holds: one question to Android for each folder in it ---------- */
    private static final String[] LIST = { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED };
    private Book scan(Fold f) throws Why {
        Book was = book(f.id);
        List<One> found = new ArrayList<>();
        Map<String, One> old = new HashMap<>();
        if (was != null) for (One x : was.files) old.put(x.rel, x);
        List<String> broken = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        List<String[]> dirs = new ArrayList<>();
        dirs.add(new String[] { f.doc, "", "0" });
        boolean card = f.doc.endsWith(":");
        long now = System.currentTimeMillis() / 1000;
        for (int i = 0; i < dirs.size() && found.size() < MAX_FILES; i++) {
            String[] d = dirs.get(i);
            int deep = Integer.parseInt(d[2]);
            Cursor c = null;
            try {
                c = cr.query(DocumentsContract.buildChildDocumentsUriUsingTree(f.uri, d[0]), LIST, null, null, null);
                if (c == null) throw new IllegalStateException();
                while (c.moveToNext() && found.size() < MAX_FILES) {
                    String doc = c.getString(0), name = c.isNull(1) ? "" : c.getString(1), type = c.isNull(2) ? "" : c.getString(2);
                    if (name.isEmpty() || name.indexOf('/') >= 0 || !inside(f, doc) || SKIP.matcher(name).matches() || (deep == 0 && card && SKIP_TOP.matcher(name).matches()) || !seen.add(doc)) continue;
                    String rel = d[1].isEmpty() ? name : d[1] + "/" + name;
                    if (Document.MIME_TYPE_DIR.equals(type)) { if (deep < MAX_DEEP) dirs.add(new String[] { doc, rel, String.valueOf(deep + 1) }); continue; }
                    String x = extOf(name);
                    if (!VIDEO.containsKey(x) && !sub(x)) continue;
                    long size = c.isNull(3) ? 0 : c.getLong(3);
                    // (an empty file is one still being copied; .ts and .mts are a programmer's files too: a video weighs more)
                    if (size <= 0 || (size < 1000000 && (x.equals("ts") || x.equals("mts")))) continue;
                    One o = new One(), w = old.get(rel);
                    o.rel = rel; o.doc = doc; o.size = size;
                    // a film copied today keeps its old date on a USB stick: new here since the last look, it was added now
                    o.added = w != null ? w.added : was != null ? now : c.isNull(4) ? 0 : c.getLong(4) / 1000;
                    found.add(o);
                }
            } catch (SecurityException e) {
                if (d[1].isEmpty()) throw new Why("unknown");
            } catch (RuntimeException e) {
                if (d[1].isEmpty()) throw new Why("away");
                broken.add(d[1] + "/");             // what it held stays, below
            } finally { if (c != null) try { c.close(); } catch (RuntimeException e) { } }
        }
        if (!broken.isEmpty() && was != null) for (One x : was.files) for (String b : broken) if (x.rel.startsWith(b)) { found.add(x); break; }
        // pulled out while it was read: what was there before stays
        if ((found.isEmpty() || !broken.isEmpty()) && !here(f)) throw new Why("away");
        Collections.sort(found, (a, b) -> a.rel.compareTo(b.rel));
        MessageDigest h = sha();
        for (One x : found) h.update((x.rel + "\n" + x.size + "\n").getBytes(StandardCharsets.UTF_8));
        String sig = hex(h.digest(), 8);
        if (was != null && was.sig.equals(sig) && was.files.size() == found.size()) return was;
        Book b = new Book(found, sig);
        if (byId(f.id) != null) { synchronized (books) { books.put(f.id, b); } keep(f.id, b); }
        return b;
    }
    // one reading at a time for a folder
    private Book read(Fold f) throws Why {
        Object l;
        synchronized (locks) { l = locks.get(f.id); if (l == null) { l = new Object(); locks.put(f.id, l); } }
        synchronized (l) { return scan(f); }
    }

    /* ---------- one file ---------- */
    private static final class Opened { ParcelFileDescriptor fd; Uri uri; long size; String ext; }
    private Opened open(Fold f, String fid) throws Why {
        Book b = book(f.id);
        if (b == null) b = read(f);
        One x = b.at.get(fid);
        if (x == null) throw new Why("gone");
        if (!inside(f, x.doc)) throw new Why("no");
        String[] n = look(f, x.doc);
        if (n == null) throw new Why(here(f) ? "gone" : "away");
        String ext = extOf(n[0]);
        if (Document.MIME_TYPE_DIR.equals(n[1]) || (!VIDEO.containsKey(ext) && !sub(ext))) throw new Why("no");
        ParcelFileDescriptor p = null;
        try {
            Uri u = DocumentsContract.buildDocumentUriUsingTree(f.uri, x.doc);
            p = cr.openFileDescriptor(u, "r");
            // (-1: a pipe, from an app that keeps its files elsewhere: it can't be moved in)
            if (p == null || p.getStatSize() < 0) throw new IOException();
            Opened o = new Opened();
            o.fd = p; o.uri = u; o.size = p.getStatSize(); o.ext = ext;
            return o;
        } catch (IOException | RuntimeException e) {
            close(p);
            throw new Why(e instanceof SecurityException ? "no" : here(f) ? "gone" : "away");
        }
    }
    private static void close(ParcelFileDescriptor p) { if (p != null) try { p.close(); } catch (IOException e) { } }
    // the same, given up after a while: a disk that sleeps, a drive that never answers
    private <T> T within(long ms, Callable<T> c) throws Exception {
        FutureTask<T> t = new FutureTask<>(c);
        new Thread(t, "apl-folder").start();
        try { return t.get(ms, TimeUnit.MILLISECONDS); }
        catch (TimeoutException e) { throw new Why("away"); }
        catch (ExecutionException e) { throw e.getCause() instanceof Exception ? (Exception) e.getCause() : new IOException(); }
    }
    private Opened openIn(long ms, Fold f, String fid) throws Exception {
        AtomicBoolean late = new AtomicBoolean();
        try { return within(ms, () -> { Opened o = open(f, fid); if (late.get()) close(o.fd); return o; }); }
        catch (Why e) { late.set(true); throw e; }
    }
    /* The subtitles beside a video, and those of a "Subs" folder next to it (js/folders.js says which are its own) */
    private JSONArray beside(Fold f, String fid) {
        JSONArray out = new JSONArray();
        Book b = book(f.id);
        One x = b == null ? null : b.at.get(fid);
        if (x == null) return out;
        int cut = x.rel.lastIndexOf('/') + 1;
        String dir = x.rel.substring(0, cut), name = x.rel.substring(cut).replaceAll("\\.\\w+$", "").toLowerCase(Locale.ROOT);
        for (One y : b.files) {
            if (!sub(extOf(y.rel)) || !y.rel.startsWith(dir) || y.size > 6000000) continue;
            String rest = y.rel.substring(cut);
            boolean own = rest.indexOf('/') < 0 ? rest.toLowerCase(Locale.ROOT).startsWith(name) : SUBDIR.matcher(rest).matches();
            if (own && out.length() < 80) out.put(new JSONArray().put(idOf(y.rel) + "." + extOf(y.rel)).put(rest));
        }
        return out;
    }

    /* ---------- the helper's /folder/ addresses (Helper.java) ---------- */
    private static String words(int s) { return s == 200 ? "OK" : s == 206 ? "Partial Content" : s == 416 ? "Range Not Satisfiable" : "Status"; }
    private static void head(OutputStream out, int status, String type, long length, String more, String origin) throws IOException {
        String s = "HTTP/1.1 " + status + " " + words(status) + "\r\n" + (origin != null ? "Access-Control-Allow-Origin: " + origin + "\r\nVary: Origin\r\n" : "")
            + "Content-Type: " + type + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n" + more + "Content-Length: " + length + "\r\n\r\n";
        out.write(s.getBytes(StandardCharsets.UTF_8));
    }
    private static void answer(OutputStream out, int status, String js, String origin) throws IOException {
        byte[] b = js.getBytes(StandardCharsets.UTF_8);
        head(out, status, "application/json; charset=utf-8", b.length, "", origin);
        out.write(b);
        out.flush();
    }
    private static String why(String w) { return "{\"ok\":0,\"why\":\"" + w + "\"}"; }
    void handle(String method, String path, String query, String host, String from, String range, String origin, OutputStream out) {
        try { serve(method, path, query, host, from, range, origin, out); }
        catch (Exception e) { if (!(e instanceof java.net.SocketException)) log.line("folders: " + e.getClass().getSimpleName()); }          // (never its words: Android puts the path in them)
    }
    private void serve(String method, String path, String query, String host, String from, String range, String origin, OutputStream out) throws Exception {
        String a = String.valueOf(from).replace("::ffff:", "");
        if (!(a.equals("127.0.0.1") || a.equals("::1") || a.equals("0:0:0:0:0:0:0:1")) || host == null || !HOST.matcher(host).matches()) { answer(out, 403, "", origin); return; }
        boolean h = "HEAD".equals(method);
        if (!h && !"GET".equals(method)) { answer(out, 405, "", origin); return; }
        Matcher m = ROUTE.matcher(path);
        if (!m.matches() || !MessageDigest.isEqual(m.group(1).getBytes(StandardCharsets.US_ASCII), key.getBytes(StandardCharsets.US_ASCII))) { answer(out, 404, "", origin); return; }
        Fold f = byId(m.group(2));
        boolean video = m.group(6) != null;
        if (f == null) { answer(out, video ? 404 : 200, video ? "" : why("unknown"), origin); return; }
        if (m.group(3) != null) {
            try {
                Book b = within(150000, () -> read(f));
                Matcher s = SIG.matcher(query == null ? "" : query);
                if (s.find() && s.group(1).equals(b.sig)) { answer(out, 200, "{\"ok\":1,\"same\":1,\"sig\":\"" + b.sig + "\"}", origin); return; }
                StringBuilder t = new StringBuilder("{\"ok\":1,\"sig\":\"").append(b.sig).append("\",\"full\":").append(b.files.size() >= MAX_FILES ? 1 : 0).append(",\"files\":[");
                boolean first = true;
                for (One x : b.files) {
                    t.append(first ? "[\"" : ",[\"").append(idOf(x.rel)).append("\",").append(JSONObject.quote(x.rel)).append(",").append(x.size).append(",").append(x.added).append("]");
                    first = false;
                }
                answer(out, 200, t.append("]}").toString(), origin);
            } catch (Why e) { answer(out, 200, why(e.word), origin); }
            return;
        }
        if (m.group(4) != null) {
            try {
                Opened o = openIn(SLOW, f, m.group(5));
                close(o.fd);
                answer(out, 200, new JSONObject().put("ok", 1).put("size", o.size).put("subs", beside(f, m.group(5))).toString(), origin);
            } catch (Why e) { answer(out, 200, why(e.word.equals("no") ? "gone" : e.word), origin); }
            return;
        }
        Opened o;
        try { o = openIn(SLOW * 2, f, m.group(6)); } catch (Why e) { answer(out, e.word.equals("away") ? 503 : 404, "", origin); return; }
        long p = 0, z = o.size - 1;
        try (ParcelFileDescriptor fd = o.fd) {
            if (!o.ext.equals(m.group(7))) { answer(out, 404, "", origin); return; }
            Matcher n = RANGE.matcher(range == null ? "" : range);
            boolean part = n.matches() && !(n.group(1).isEmpty() && n.group(2).isEmpty());
            if (part) {
                if (n.group(1).isEmpty()) p = Math.max(0, o.size - Long.parseLong(n.group(2)));
                else { p = Long.parseLong(n.group(1)); if (!n.group(2).isEmpty()) z = Math.min(z, Long.parseLong(n.group(2))); }
            }
            String type = VIDEO.containsKey(o.ext) ? VIDEO.get(o.ext) : "application/octet-stream";
            if (p > z) { head(out, 416, type, 0, "Content-Range: bytes */" + o.size + "\r\n", origin); out.flush(); return; }
            head(out, part ? 206 : 200, type, z - p + 1, "Accept-Ranges: bytes\r\n" + (part ? "Content-Range: bytes " + p + "-" + z + "/" + o.size + "\r\n" : ""), origin);
            if (h) { out.flush(); return; }
        }
        /* Android closes an app that has a file open on a drive being pulled out: the film is read a few MB at a time (a little
           first, so that it starts at once), and its file is closed while the player takes them */
        byte[] buf = new byte[262144];
        while (p <= z) {
            int want = (int) Math.min(buf.length, z - p + 1), got = 0, k;
            try (ParcelFileDescriptor fd = cr.openFileDescriptor(o.uri, "r"); FileInputStream in = new FileInputStream(fd.getFileDescriptor())) {
                in.getChannel().position(p);
                while (got < want && (k = in.read(buf, got, want - got)) > 0) got += k;
            } catch (IOException | RuntimeException e) { log.line("folders: a video stopped (" + e.getClass().getSimpleName() + ")"); }          // (its words hold the path) the drive pulled out: the page asks why (check)
            if (got == 0) break;
            out.write(buf, 0, got);
            p += got;
            if (buf.length < 4194304) buf = new byte[buf.length * 2];
        }
        out.flush();
    }
}

package com.knikt.apltv;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.StatFs;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/* (2.5) js/downloads.js: movies and episodes of the person's own media server (Jellyfin, Emby, Plex) kept on the phone, to watch
   without a network. The page decides and draws; this does the transfer and keeps the files, in the app's own external files folder
   (getExternalFilesDir: no permission, removed with the app, never in the gallery):
       <files>/downloads/<id>/video.<ext>   the original file, no transcoding
                             poster.jpg, s0.eng.srt ...   the poster and the text subtitles, beside it
                             meta.json     what this class needs to go on (state, address, size)
   - the original file only, with Range: a cut (airplane mode, a server that stops, the app closed) goes on where it was; the
     length is compared with what the server said at the end, "size" if it differs.
   - one file at a time, in the order asked. Not on mobile data unless the person said yes (dlMobile): it waits for Wi-Fi.
   - Android 14 and later want a foreground service with a declared type for a long transfer the person asked for: DownloadService
     (type dataSync, a notification with the progress). Android 15 and 16 stop a dataSync service after about 6 hours in 24: its
     onTimeout pauses what is left ("stopped"), and the page goes on with it the next time APL TV opens.
   - DownloadManager was not used: it cannot pause, and it does not tell a refused key from a server that stopped.
   - (3.8.1, #223) The person can choose another folder in Android's own window (the phone's storage, a microSD card, a USB drive:
     ACTION_OPEN_DOCUMENT_TREE, no permission asked for the rest): the video of the next downloads is written right there under its
     own name ("Big Buck Bunny (2008).mkv"), so that a file manager and any other player have it. The poster, the subtitles and
     meta.json stay in the folder above. A card or a drive taken out keeps its downloads in the list ("away").
   Nothing here is a path the page gave: the folder is made from the id, which is checked, and the extension and the names of the
   small files are checked too. */
final class Downloads {
    interface Sink { void event(String json); }

    private static final Pattern ID = Pattern.compile("^[a-z0-9]{4,40}$"), NAME = Pattern.compile("^[a-z0-9][a-z0-9._-]{0,40}$");
    private static final String[] EXT = { "mkv", "mp4", "m4v", "avi", "mov", "ts", "webm", "wmv", "mpg", "mpeg", "flv", "ogv", "3gp" };
    private static Downloads me;

    static synchronized Downloads get(Context c) { if (me == null) me = new Downloads(c.getApplicationContext()); return me; }

    volatile Sink sink;
    private final Context ctx;
    private final File root;
    private final ArrayList<Item> items = new ArrayList<>();
    private Thread worker;
    private volatile boolean allowMobile = false;

    private static final class Item {
        String id, url = "", ext = "mkv", state = "queued", err = "";
        String tree = "", doc = "", name = "";          // (3.8.1) in a folder the person chose: the folder, the video in it, its name
        long size, got, total;
        JSONArray extras = new JSONArray();
        volatile boolean stop;                 // pause or cancel asked while it runs
        volatile HttpURLConnection conn;
        File dir;
    }

    private Downloads(Context c) {
        ctx = c;
        File base = c.getExternalFilesDir("downloads");
        root = base != null ? base : new File(c.getFilesDir(), "downloads");
        root.mkdirs();
        File[] dirs = root.listFiles();
        if (dirs == null) return;
        for (File d : dirs) {
            if (!d.isDirectory() || !ID.matcher(d.getName()).matches()) continue;
            try {
                JSONObject m = new JSONObject(new String(readAll(new File(d, "meta.json")), "UTF-8"));
                Item it = new Item();
                it.id = d.getName(); it.dir = d; it.ext = m.optString("ext", "mkv"); it.size = m.optLong("size");
                it.got = m.optLong("got"); it.total = m.optLong("total"); it.state = m.optString("state", "paused"); it.err = m.optString("err");
                it.extras = m.optJSONArray("extras") != null ? m.optJSONArray("extras") : new JSONArray();
                it.tree = m.optString("tree"); it.doc = m.optString("doc"); it.name = m.optString("name");
                // the app was stopped while it went on: "stopped", which the page resumes by itself (not a pause of the person's)
                if (!it.state.equals("done") && !it.state.equals("paused") && !it.state.equals("error")) { it.state = "paused"; it.err = "stopped"; }
                File part = new File(d, "video." + it.ext + ".part");
                if (!it.tree.isEmpty()) { items.add(it); continue; }              // looked for by check(), never while the app starts
                if (it.state.equals("done") && !new File(d, "video." + it.ext).exists()) { it.state = "error"; it.err = "gone"; }
                if (!it.state.equals("done") && part.exists()) it.got = part.length();
                items.add(it);
            } catch (Exception e) { /* a folder without a readable meta.json is not ours: left alone */ }
        }
    }

    private static byte[] readAll(File f) throws Exception {
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
        InputStream in = new java.io.FileInputStream(f);
        try { byte[] b = new byte[4096]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n); } finally { in.close(); }
        return o.toByteArray();
    }
    private void meta(Item it) {
        try {
            JSONObject m = new JSONObject();
            // the server's key is in those addresses: never written to the disk (a resume brings a fresh address from the page)
            JSONArray names = new JSONArray();
            for (int i = 0; i < it.extras.length(); i++) names.put(new JSONObject().put("name", it.extras.optJSONObject(i).optString("name")).put("url", ""));
            m.put("ext", it.ext); m.put("size", it.size); m.put("got", it.got); m.put("total", it.total); m.put("state", it.state); m.put("err", it.err); m.put("extras", names);
            m.put("name", it.name);
            if (!it.tree.isEmpty()) m.put("tree", it.tree).put("doc", it.doc);
            File tmp = new File(it.dir, "meta.json.tmp");
            FileOutputStream o = new FileOutputStream(tmp);
            try { o.write(m.toString().getBytes("UTF-8")); } finally { o.close(); }
            tmp.renameTo(new File(it.dir, "meta.json"));
        } catch (Exception e) { /* the next change writes it again */ }
    }
    private synchronized Item find(String id) { for (Item i : items) if (i.id.equals(id)) return i; return null; }

    // ---------- (3.8.1, #223) the folder the person chose ----------
    private SharedPreferences prefs() { return ctx.getSharedPreferences("apl_downloads", Context.MODE_PRIVATE); }
    private ContentResolver cr() { return ctx.getContentResolver(); }
    private static Uri top(String tree) { Uri t = Uri.parse(tree); return DocumentsContract.buildDocumentUriUsingTree(t, DocumentsContract.getTreeDocumentId(t)); }
    /* the folder's own name; null: its card or its drive is not there (or Android took the permission back) */
    private String nameOf(String tree) {
        try (Cursor c = cr().query(top(tree), new String[] { Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
            return c != null && c.moveToFirst() ? String.valueOf(c.getString(0)) : null;
        } catch (Exception e) { return null; }
    }
    private long sizeOf(String doc) {
        if (doc.isEmpty()) return 0;
        try (Cursor c = cr().query(Uri.parse(doc), new String[] { Document.COLUMN_SIZE }, null, null, null)) {
            return c != null && c.moveToFirst() && !c.isNull(0) ? c.getLong(0) : 0;
        } catch (Exception e) { return 0; }
    }
    private void erase(String doc) { if (!doc.isEmpty()) try { DocumentsContract.deleteDocument(cr(), Uri.parse(doc)); } catch (Exception e) { /* gone, or its card is out */ } }
    // a title as the name of a file: memory cards and USB drives refuse these signs, and a name that ends with a dot
    private static String clean(String s) {
        s = s.replaceAll("[\\p{Cntrl}<>:\"/\\\\|?*]+", " ").replaceAll("\\s+", " ").trim();
        if (s.length() > 110) s = s.substring(0, 110);
        return s.replaceAll("^\\.+|[. ]+$", "");
    }
    /* { name, here }: the folder the next downloads go to; name "": the app's own */
    String place() {
        String t = prefs().getString("tree", "");
        try {
            if (t.isEmpty()) return new JSONObject().put("name", "").put("here", true).toString();
            String n = nameOf(t);
            return new JSONObject().put("name", n != null && !n.isEmpty() ? n : prefs().getString("name", "")).put("here", n != null).toString();
        } catch (Exception e) { return "{}"; }
    }
    String inside() { prefs().edit().remove("tree").remove("name").apply(); return place(); }
    boolean uses(Uri tree) {
        String t = tree.toString();
        if (t.equals(prefs().getString("tree", ""))) return true;
        synchronized (this) { for (Item i : items) if (i.tree.equals(t)) return true; }
        return false;
    }
    /* What Android's window gave: tried with a small file, so that a folder that only reads is said now */
    String choose(Uri tree) {
        String t = tree.toString();
        try { cr().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (SecurityException e) { return "{\"error\":\"write\"}"; }
        String n = nameOf(t);
        if (n == null) return "{\"error\":\"away\"}";
        try {
            Uri d = DocumentsContract.createDocument(cr(), top(t), "application/octet-stream", "apl-tv-" + System.currentTimeMillis() + ".tmp");
            if (d == null) return "{\"error\":\"write\"}";
            erase(d.toString());
        } catch (Exception e) { return "{\"error\":\"write\"}"; }
        prefs().edit().putString("tree", t).putString("name", n).apply();
        return place();
    }
    /* The disk a folder is on, for the room left: Android's own provider names it in the folder's id ("primary:Movies", "1A2B-3C4D:") */
    private File disk(String tree) {
        try {
            Uri t = Uri.parse(tree);
            if (!"com.android.externalstorage.documents".equals(t.getAuthority())) return null;
            String v = DocumentsContract.getTreeDocumentId(t).split(":", 2)[0];
            if (v.equals("primary") || v.equals("home")) return Environment.getExternalStorageDirectory();
            for (File f : ctx.getExternalFilesDirs(null)) if (f != null && f.getPath().contains("/" + v + "/")) return f;
            return v.matches("[0-9A-Za-z-]{4,40}") ? new File("/storage/" + v) : null;
        } catch (Exception e) { return null; }
    }
    /* The videos of the chosen folders, looked for again, one question to Android for each folder: "away" (the card or the drive is
       out: it stays in the list, and plays from the server), "lost" (moved or deleted there). On its own thread: a USB drive may
       take seconds to answer. What changed is told to the page */
    private volatile boolean checking = false;
    private void check() {
        final ArrayList<Item> l = new ArrayList<>();
        synchronized (this) { if (checking) return; for (Item i : items) if (!i.tree.isEmpty() && (i.state.equals("done") || i.err.equals("lost"))) l.add(i); if (l.isEmpty()) return; checking = true; }
        new Thread(() -> {
            try {
                Map<String, Set<String>> held = new HashMap<>();
                for (Item i : l) {
                    if (!held.containsKey(i.tree)) {
                        Set<String> s = null;
                        Uri t = Uri.parse(i.tree);
                        try (Cursor c = cr().query(DocumentsContract.buildChildDocumentsUriUsingTree(t, DocumentsContract.getTreeDocumentId(t)), new String[] { Document.COLUMN_DOCUMENT_ID }, null, null, null)) {
                            if (c != null) { s = new HashSet<>(); while (c.moveToNext()) s.add(c.getString(0)); }
                        } catch (Exception e) { s = null; }
                        held.put(i.tree, s != null && s.isEmpty() && nameOf(i.tree) == null ? null : s);
                    }
                    Set<String> s = held.get(i.tree);
                    synchronized (this) {
                        if (!items.contains(i) || !(i.state.equals("done") || i.err.equals("lost"))) continue;
                        String was = i.state + i.err;
                        if (s == null) { i.state = "done"; i.err = "away"; }
                        else if (!i.doc.isEmpty() && s.contains(DocumentsContract.getDocumentId(Uri.parse(i.doc)))) { i.state = "done"; i.err = ""; }
                        else { i.state = "error"; i.err = "lost"; }
                        if (was.equals(i.state + i.err)) continue;
                        meta(i);
                    }
                    emit(i, false);
                }
            } finally { checking = false; }
        }, "apl-dl-check").start();
    }

    // ---------- what the page calls (MainActivity.Bridge) ----------
    synchronized String start(String json) {
        try {
            JSONObject o = new JSONObject(json);
            String id = o.optString("id"), url = o.optString("url"), ext = o.optString("ext");
            if (!ID.matcher(id).matches() || !(url.startsWith("http://") || url.startsWith("https://"))) return "bad";
            boolean okExt = false;
            for (String e : EXT) if (e.equals(ext)) okExt = true;
            if (!okExt) ext = "mkv";
            Item have = find(id);
            if (have != null) return "ok";
            Item it = new Item();
            it.id = id; it.url = url; it.ext = ext; it.size = Math.max(0, o.optLong("size")); it.total = it.size;
            it.dir = new File(root, id);
            it.tree = prefs().getString("tree", "");
            it.name = clean(o.optString("name"));
            if (it.name.isEmpty()) it.name = id;
            if (!it.tree.isEmpty() && nameOf(it.tree) == null) return "away";
            if (!it.dir.mkdirs() && !it.dir.isDirectory()) return "disk";
            JSONArray ex = o.optJSONArray("extras");
            if (ex != null) for (int i = 0; i < ex.length() && i < 12; i++) {
                JSONObject x = ex.optJSONObject(i);
                if (x == null) continue;
                String n = x.optString("name"), u = x.optString("url");
                if (NAME.matcher(n).matches() && !n.contains("..") && !n.startsWith("meta") && !n.startsWith("video") && (u.startsWith("http://") || u.startsWith("https://")))
                    it.extras.put(new JSONObject().put("name", n).put("url", u));
            }
            allowMobile = o.optBoolean("mobile", allowMobile);
            items.add(it);
            meta(it);
            wake();
            return "ok";
        } catch (Exception e) { return "bad"; }
    }
    synchronized void pause(String id) {
        Item it = find(id);
        if (it == null || it.state.equals("done")) return;
        it.stop = true; it.state = "paused"; it.err = "";
        HttpURLConnection c = it.conn; if (c != null) try { c.disconnect(); } catch (Exception e) {}
        meta(it); emit(it, false);
    }
    synchronized void resume(String id, String url) {
        Item it = find(id);
        if (it == null || it.state.equals("done")) return;
        if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) it.url = url;
        if (it.err.equals("lost")) { it.doc = ""; it.got = 0; }           // deleted there: from the start again
        // no room, a card out, a drive that takes no large file: another folder was chosen since, it goes there
        String to = prefs().getString("tree", "");
        if (it.err.matches("away|big|space|lost") && !to.equals(it.tree)) {
            final String old = it.doc;
            if (!old.isEmpty()) new Thread(() -> erase(old), "apl-dl-erase").start();
            new File(it.dir, "video." + it.ext + ".part").delete();
            it.tree = to; it.doc = ""; it.got = 0;
            if (it.name.isEmpty()) it.name = it.id;
        }
        it.stop = false; it.state = "queued"; it.err = "";
        meta(it); emit(it, false);
        wake();
    }
    void cancel(String id) { drop(id, false); }
    void remove(String id) { drop(id, false); }
    // out of the list; a finished video of the person's own folder stays where it is
    void forget(String id) { drop(id, true); }
    private void drop(String id, boolean keep) {
        Item it;
        synchronized (this) {
            it = find(id);
            if (it == null) return;
            it.stop = true; items.remove(it);
            HttpURLConnection c = it.conn; if (c != null) try { c.disconnect(); } catch (Exception e) {}
        }
        File[] fs = it.dir.listFiles();
        if (fs != null) for (File f : fs) f.delete();
        it.dir.delete();
        if (!it.tree.isEmpty() && !(keep && it.state.equals("done"))) new Thread(() -> erase(it.doc), "apl-dl-erase").start();
    }
    synchronized String list() {
        JSONArray a = new JSONArray();
        try { for (Item it : items) a.put(json(it, true)); } catch (Exception e) {}
        check();
        return a.toString();
    }
    String space() {
        try {
            String t = prefs().getString("tree", "");
            File at = t.isEmpty() ? root : disk(t);
            if (at == null) return "{}";                     // not said by Android: the download itself says when there is no room left
            StatFs s = new StatFs(at.getAbsolutePath());
            return new JSONObject().put("free", s.getAvailableBytes()).put("total", s.getTotalBytes()).toString();
        } catch (Exception e) { return "{}"; }
    }
    void mobile(boolean on) { allowMobile = on; }
    String net() { return netKind(); }

    private String netKind() {
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            Network n = cm.getActiveNetwork();
            if (n == null) return "none";
            NetworkCapabilities c = cm.getNetworkCapabilities(n);
            if (c == null || !c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return "none";
            return c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) && !c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ? "mobile" : "wifi";
        } catch (Exception e) { return "wifi"; }
    }

    // ---------- the page told ----------
    private JSONObject json(Item it, boolean full) throws Exception {
        JSONObject o = new JSONObject().put("id", it.id).put("state", it.state).put("got", it.got).put("total", it.total).put("err", it.err);
        if (full || it.state.equals("done")) {
            String d = Uri.fromFile(it.dir).toString();
            o.put("dir", d.endsWith("/") ? d : d + "/");
            if (!it.tree.isEmpty()) o.put("out", true);
            if (it.state.equals("done")) o.put("video", it.err.equals("away") ? "" : it.tree.isEmpty() ? Uri.fromFile(new File(it.dir, "video." + it.ext)).toString() : it.doc);
            File p = new File(it.dir, "poster.jpg");
            if (p.length() > 0) o.put("poster", Uri.fromFile(p).toString());
        }
        return o;
    }
    private void emit(Item it, boolean quiet) {
        Sink s = sink;
        try { if (s != null) s.event(json(it, false).toString()); } catch (Exception e) {}
        DownloadService.update(ctx, this);
    }

    // ---------- the work: one file at a time ----------
    private synchronized void wake() {
        if (worker != null && worker.isAlive()) { notifyAll(); return; }
        worker = new Thread(this::loop, "apl-downloads");
        worker.setDaemon(true);
        worker.start();
        DownloadService.begin(ctx);
    }
    private synchronized Item next() { for (Item i : items) if (i.state.equals("queued")) return i; return null; }
    private void loop() {
        while (true) {
            Item it;
            synchronized (this) {
                it = next();
                if (it == null) { worker = null; break; }
                it.state = "downloading"; it.stop = false; it.err = "";
            }
            emit(it, false);
            try { transfer(it); } catch (Throwable t) { fail(it, "other"); }
        }
        DownloadService.end(ctx);
    }
    synchronized String summary() {
        int n = 0, total = 0; long got = 0, all = 0; String name = "";
        for (Item i : items) if (i.state.equals("downloading") || i.state.equals("queued")) { n++; if (i.state.equals("downloading")) { got = i.got; all = i.total; } }
        return n + "|" + (all > 0 ? (int) (100 * got / all) : 0);
    }
    void timeout() {            // Android 15 and later: the long transfer's time is used up
        synchronized (this) {
            for (Item i : items) if (i.state.equals("downloading") || i.state.equals("queued")) {
                i.stop = true; i.state = "paused"; i.err = "stopped";
                HttpURLConnection c = i.conn; if (c != null) try { c.disconnect(); } catch (Exception e) {}
                meta(i); emit(i, false);
            }
        }
    }

    private synchronized boolean fail(Item it, String code) {
        if (it.stop && it.state.equals("paused")) return false;           // a pause or a cancel, not a failure
        it.state = "error"; it.err = code; meta(it); emit(it, false);
        return true;
    }
    private HttpURLConnection open(String u, long from) throws java.io.IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", "APL TV (Android)");
        c.setRequestProperty("Accept-Encoding", "identity");
        if (from > 0) c.setRequestProperty("Range", "bytes=" + from + "-");
        return c;
    }
    private void small(Item it) {
        // the poster and the subtitles beside the file: best effort, never a reason to stop
        for (int i = 0; i < it.extras.length(); i++) {
            JSONObject x = it.extras.optJSONObject(i);
            if (x == null || it.stop) continue;
            File f = new File(it.dir, x.optString("name"));
            if (f.length() > 0) continue;
            File tmp = new File(it.dir, x.optString("name") + ".tmp");
            try {
                HttpURLConnection c = open(x.optString("url"), 0);
                c.setReadTimeout(15000);
                if (c.getResponseCode() == 200) {
                    InputStream in = c.getInputStream(); FileOutputStream o = new FileOutputStream(tmp);
                    try { byte[] b = new byte[8192]; int n; long sum = 0; while ((n = in.read(b)) > 0 && sum < 8 * 1048576) { o.write(b, 0, n); sum += n; } } finally { o.close(); in.close(); }
                    tmp.renameTo(f);
                }
                c.disconnect();
            } catch (Exception e) { tmp.delete(); }
        }
    }
    private static long totalOf(String range) {          // "bytes 100-999/1000"
        try { return Long.parseLong(range.substring(range.indexOf('/') + 1).trim()); } catch (Exception e) { return -1; }
    }
    private static long startOf(String range) {
        try { return Long.parseLong(range.substring(range.indexOf(' ') + 1, range.indexOf('-')).trim()); } catch (Exception e) { return -1; }
    }

    private void transfer(Item it) {
        // Wi-Fi only (the default on mobile data): it waits, and goes on by itself when Wi-Fi comes
        while (!it.stop && netKind().equals("mobile") && !allowMobile) {
            synchronized (this) { if (!it.err.equals("wifi")) { it.state = "queued"; it.err = "wifi"; emit(it, false); } try { wait(4000); } catch (InterruptedException e) {} }
        }
        if (it.stop) return;
        synchronized (this) { if (it.err.equals("wifi")) { it.state = "downloading"; it.err = ""; } }
        small(it);
        File part = new File(it.dir, "video." + it.ext + ".part"), fin = new File(it.dir, "video." + it.ext);
        boolean chosen = !it.tree.isEmpty();                 // in the folder chosen
        for (int attempt = 0; attempt < 4 && !it.stop; attempt++) {
            if (netKind().equals("none")) { fail(it, "net"); return; }
            HttpURLConnection c = null;
            try {
                if (chosen && nameOf(it.tree) == null) { fail(it, "away"); return; }
                long have = chosen ? sizeOf(it.doc) : part.length();
                File at = chosen ? disk(it.tree) : it.dir;
                if (it.size > 0 && it.size - have > 0 && at != null) {
                    StatFs s = null;
                    try { s = new StatFs(at.getAbsolutePath()); } catch (IllegalArgumentException e) { /* this disk does not say */ }
                    if (s != null && s.getAvailableBytes() < it.size - have + 20L * 1048576) { fail(it, "space"); return; }
                }
                c = open(it.url, have);
                it.conn = c;
                int code = c.getResponseCode();
                if (it.stop) return;
                if (code == 401) { fail(it, "auth"); return; }
                if (code == 403) { fail(it, "forbidden"); return; }
                if (code == 404 || code == 410) { fail(it, "gone"); return; }
                if (code == 416 && have > 0) {          // already whole?
                    long t = totalOf(String.valueOf(c.getHeaderField("Content-Range")));
                    if (t == have) { finish(it, part, fin, t); return; }
                    empty(it, part); continue;
                }
                if (code != 200 && code != 206) { if (code >= 500 || code == 429) throw new java.io.IOException("HTTP " + code); fail(it, "other"); return; }
                long total, from = have;
                if (code == 206) {
                    String cr = c.getHeaderField("Content-Range");
                    if (cr == null || startOf(cr) != have) { empty(it, part); continue; }
                    total = totalOf(cr);
                } else {
                    from = 0; if (have > 0) empty(it, part);             // the server does not do Range: from the start
                    total = c.getContentLengthLong();
                }
                if (total <= 0) total = it.size;
                synchronized (this) { it.total = total; it.got = from; }
                java.io.Closeable out;
                RandomAccessFile raf = null; FileOutputStream doc = null;
                if (chosen) {
                    if (it.doc.isEmpty()) {
                        Uri d = DocumentsContract.createDocument(cr(), top(it.tree), "application/octet-stream", it.name + "." + it.ext + ".part");
                        if (d == null) { fail(it, "other"); return; }
                        synchronized (this) { it.doc = d.toString(); meta(it); }
                    }
                    ParcelFileDescriptor p = cr().openFileDescriptor(Uri.parse(it.doc), "rw");
                    if (p == null) { fail(it, "away"); return; }
                    out = doc = new ParcelFileDescriptor.AutoCloseOutputStream(p);
                } else out = raf = new RandomAccessFile(part, "rw");
                InputStream in = c.getInputStream();
                try {
                    if (raf != null) { raf.seek(from); raf.setLength(from); } else doc.getChannel().truncate(from).position(from);
                    byte[] buf = new byte[65536]; int n; long last = 0, saved = 0;
                    while (!it.stop && (n = in.read(buf)) > 0) {
                        if (raf != null) raf.write(buf, 0, n); else doc.write(buf, 0, n);
                        it.got += n;
                        long now = System.currentTimeMillis();
                        if (now - last > 900) { last = now; emit(it, true); if (now - saved > 4000) { saved = now; meta(it); } }
                    }
                } finally { try { in.close(); } catch (Exception e) {} try { out.close(); } catch (Exception e) {} }
                if (it.stop) { meta(it); return; }
                finish(it, part, fin, total);
                return;
            } catch (java.io.IOException e) {
                if (it.stop) return;
                String m = String.valueOf(e.getMessage());
                if (chosen && nameOf(it.tree) == null) { fail(it, "away"); return; }
                if (m.contains("EFBIG") || m.toLowerCase().contains("too large")) { fail(it, "big"); return; }          // a FAT32 card or drive: 4 GB a file
                if (m.contains("ENOSPC") || m.toLowerCase().contains("no space")) { fail(it, "space"); return; }
                if (attempt == 3 || netKind().equals("none")) { it.got = chosen ? sizeOf(it.doc) : part.length(); fail(it, "net"); return; }
                try { Thread.sleep(2000L * (attempt + 1)); } catch (InterruptedException x) {}
            } catch (RuntimeException e) {                 // Android refuses the folder: its card was taken out, or the permission taken back
                if (it.stop) return;
                fail(it, chosen && nameOf(it.tree) == null ? "away" : "other"); return;
            } finally { it.conn = null; if (c != null) try { c.disconnect(); } catch (Exception e) {} }
        }
    }
    // what is there of it is no use: from the start again
    private void empty(Item it, File part) {
        if (it.tree.isEmpty()) { part.delete(); return; }
        String d = it.doc;
        synchronized (this) { it.doc = ""; meta(it); }
        erase(d);
    }
    private void finish(Item it, File part, File fin, long total) {
        if (!it.tree.isEmpty()) {
            long len = sizeOf(it.doc);
            if (total > 0 && len != total) { it.got = len; fail(it, "size"); if (len > total) empty(it, part); return; }
            try {
                Uri d = DocumentsContract.renameDocument(cr(), Uri.parse(it.doc), it.name + "." + it.ext);
                synchronized (this) { if (d != null) it.doc = d.toString(); it.got = len; it.total = len; it.state = "done"; it.err = ""; }
            } catch (Exception e) { fail(it, "other"); return; }
            meta(it); emit(it, false);
            return;
        }
        // checked by its size: what is on the disk against what the server said
        if (total > 0 && part.length() != total) { it.got = part.length(); fail(it, "size"); if (part.length() > total) part.delete(); return; }
        fin.delete();
        if (!part.renameTo(fin)) { fail(it, "other"); return; }
        synchronized (this) { it.got = fin.length(); it.total = fin.length(); it.state = "done"; it.err = ""; }
        meta(it); emit(it, false);
    }

    // ---------- the foreground service the system wants for a long transfer ----------
    static void clearSink(Sink s) { if (me != null && me.sink == s) me.sink = null; }
}

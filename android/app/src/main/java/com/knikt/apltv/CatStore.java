package com.knikt.apltv;

import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/* (2.4.2) A big playlist's movies and series kept on this device's storage, not in the app's page: the Android twin of the
   Samsung and LG helper's catStore (app/service/service.js), the same files and the same answers. Crash reports #152 to
   #307: 16 of them Android (Fire TV Sticks, ADT-3, Xiaomi, X96Q2, a SHIELD with 1,270,000 titles), the page closed with
   all of them in the WebView. Asked to (/xlist keep), XList's rows are written here too, in the app's cache folder:
   c-<hash>-<kind>.rows (a row a line, as sent), .off (where each row starts), .cat (each row's category, as a number),
   .fold (each row's name as Search reads it), .ids (its number) and .json (what they are). The page keeps the newest
   titles of each category and asks for the others (/xq: Helper.java). Written as -n files, put in place once whole. */
final class CatStore {
    private static File dir;
    private static final Pattern NAME = Pattern.compile("^c-[0-9a-f]{16}-(movies|series)$");

    interface Out { void rows(String part) throws IOException; }

    /* The folder, once: the lists not asked for 30 days go (another playlist, one removed) */
    static synchronized File dir(File cache) {
        if (dir != null) return dir;
        File d = new File(cache, "catalogs");
        if (!d.isDirectory() && !d.mkdirs()) return null;
        File[] fs = d.listFiles();
        if (fs != null) for (File f : fs) {
            String n = f.getName();
            if (n.endsWith(".json") && System.currentTimeMillis() - f.lastModified() > 30L * 86400000L) drop(d, n.substring(0, n.length() - 5));
            else if (n.contains("-n.")) f.delete();             // one cut before its end
        }
        dir = d;
        return d;
    }
    static String name(String target, String kind) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-1").digest(target.getBytes(StandardCharsets.UTF_8));
            StringBuilder b = new StringBuilder("c-");
            for (int i = 0; i < 8; i++) b.append(String.format(Locale.US, "%02x", h[i] & 0xff));
            return b.append('-').append(kind).toString();
        } catch (Exception e) { return null; }
    }

    /* ---------- js/smart.js fold, the same (the page asks with words folded that way) ---------- */
    private static final Pattern MARKS = Pattern.compile("[\u0300-\u036f]"), AR_MARKS = Pattern.compile("[\u064B-\u065F\u0670\u0640]"),
        AR_ALEF = Pattern.compile("[\u0622\u0623\u0625\u0671]"), AR_PUNCT = Pattern.compile("[\u060C\u061B\u061F\u066A-\u066D\u06D4]"),
        OTHER = Pattern.compile("[^a-z0-9+\u0370-\u03FF\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0750-\u077F]+");
    static String fold(String s) {
        if (s == null) return "";
        // most names are plain letters: no Normalizer and no patterns for them (they made a 786,000 title list twice as slow)
        int n = s.length(); boolean plain = true;
        for (int i = 0; i < n && plain; i++) if (s.charAt(i) > 127) plain = false;
        if (plain) {
            StringBuilder b = new StringBuilder(n); boolean gap = false;
            for (int i = 0; i < n; i++) {
                char c = s.charAt(i);
                if (c >= 'A' && c <= 'Z') c += 32;
                if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '+') { if (gap && b.length() > 0) b.append(' '); gap = false; b.append(c); }
                else gap = true;
            }
            return b.toString();
        }
        s = s.toLowerCase(Locale.ROOT);
        StringBuilder b = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\u0142': b.append('l'); break;
                case '\u0153': b.append("oe"); break;
                case '\u00e6': b.append("ae"); break;
                case '\u00f8': b.append('o'); break;
                case '\u00df': b.append("ss"); break;
                case '\u0111': case '\u00f0': b.append('d'); break;
                case '\u00fe': b.append("th"); break;
                case '\u0131': b.append('i'); break;
                default: b.append(c);
            }
        }
        s = MARKS.matcher(Normalizer.normalize(b, Normalizer.Form.NFD)).replaceAll("");
        s = AR_PUNCT.matcher(AR_ALEF.matcher(AR_MARKS.matcher(s).replaceAll("")).replaceAll("\u0627").replace('\u0629', '\u0647').replace('\u0649', '\u064A')).replaceAll(" ");
        return OTHER.matcher(s).replaceAll(" ").trim();
    }

    /* ---------- writing, as XList reads ---------- */
    static final class W {
        final String name, kind; final String[] keys; final int ci;
        OutputStream rows, fold, ids;
        long pos = 0; int n = 0; volatile boolean failed = false;
        // written by a thread of its own, 2,000 rows at a time, while the next ones come (4 batches waiting at most)
        final ExecutorService ex = Executors.newSingleThreadExecutor(); final Semaphore room = new Semaphore(4);
        List<String[]> batch = new ArrayList<>(2048);
        long[] off = new long[65536]; int[] cat = new int[65536];
        final Map<String, Integer> cats = new HashMap<>(); final List<String> catList = new ArrayList<>();
        W(String name, String kind, String[] keys) {
            this.name = name; this.kind = kind; this.keys = keys;
            ci = Arrays.asList(keys).indexOf("category_id");
        }
        File f(String ext) { return new File(dir, name + "." + ext); }
    }
    static W open(File cache, String target, String kind, String[] keys) {
        if (dir(cache) == null) return null;
        String nm = name(target, kind);
        if (nm == null) return null;
        W w = new W(nm, kind, keys);
        try {
            w.rows = new BufferedOutputStream(new FileOutputStream(new File(dir, nm + "-n.rows")), 262144);
            w.fold = new BufferedOutputStream(new FileOutputStream(new File(dir, nm + "-n.fold")), 65536);
            w.ids = new BufferedOutputStream(new FileOutputStream(new File(dir, nm + "-n.ids")), 65536);
        } catch (Exception e) { abort(w); return null; }
        return w;
    }
    // json: the row as sent; row: its fields as JSON; name: its name as the provider wrote it
    static void row(W w, String json, String[] row, String name) {
        if (w == null || w.failed) return;
        // what is needed of it taken now (XList fills the same row again)
        w.batch.add(new String[]{ json, w.ci >= 0 && w.ci < row.length ? row[w.ci] : null, row.length > 0 ? row[0] : null, name });
        if (w.batch.size() >= 2000) flush(w);
    }
    private static void flush(final W w) {
        final List<String[]> b = w.batch;
        if (b.isEmpty()) return;
        w.batch = new ArrayList<>(2048);
        w.room.acquireUninterruptibly();
        try { w.ex.execute(() -> { try { for (String[] x : b) if (!w.failed) write(w, x[0], x[1], x[2], x[3]); } finally { w.room.release(); } }); }
        catch (Exception e) { w.room.release(); w.failed = true; }
    }
    private static void write(W w, String json, String c0, String id, String name) {
        try {
            int i = w.n++;
            if (i >= w.off.length) { w.off = Arrays.copyOf(w.off, w.off.length * 2); w.cat = Arrays.copyOf(w.cat, w.cat.length * 2); }
            byte[] b = json.getBytes(StandardCharsets.UTF_8);
            w.off[i] = w.pos;
            w.rows.write(b); w.rows.write('\n');
            w.pos += b.length + 1;
            String c = c0 != null ? plain(c0) : "";
            Integer x = w.cats.get(c);
            if (x == null) { x = w.catList.size(); w.cats.put(c, x); w.catList.add(c); }
            w.cat[i] = x;
            w.fold.write((fold(name) + "\n").getBytes(StandardCharsets.UTF_8));
            w.ids.write(((id != null ? id : "null") + "\n").getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) { w.failed = true; }
    }
    // a value as JSON, as text ("12" for 12 and "12")
    private static String plain(String js) {
        if (js.length() < 2 || js.charAt(0) != '"') return js;
        if (js.indexOf('\\') < 0) return js.substring(1, js.length() - 1);
        try { return new JSONArray("[" + js + "]").getString(0); } catch (Exception e) { return js; }
    }
    static void abort(W w) {
        if (w == null) return;
        w.failed = true;
        w.ex.shutdownNow();
        try { w.ex.awaitTermination(10, TimeUnit.SECONDS); } catch (InterruptedException ignored) {}
        for (OutputStream o : new OutputStream[]{ w.rows, w.fold, w.ids }) { try { if (o != null) o.close(); } catch (IOException ignored) {} }
        for (String x : new String[]{ "rows", "fold", "ids" }) new File(dir, w.name + "-n." + x).delete();
        w.off = null; w.cat = null;
    }
    static boolean end(W w) {
        if (w == null) return false;
        flush(w);
        w.ex.shutdown();
        try { if (!w.ex.awaitTermination(120, TimeUnit.SECONDS)) w.failed = true; } catch (InterruptedException e) { w.failed = true; }
        if (w.failed) { abort(w); return false; }
        try {
            w.rows.close(); w.fold.close(); w.ids.close();
            close(w.name);                                   // the copy of before let go
            ByteBuffer ob = ByteBuffer.allocate(w.n * 8).order(ByteOrder.LITTLE_ENDIAN), cb = ByteBuffer.allocate(w.n * 4).order(ByteOrder.LITTLE_ENDIAN);
            for (int i = 0; i < w.n; i++) { ob.putLong(w.off[i]); cb.putInt(w.cat[i]); }
            write(w.f("off"), ob.array()); write(w.f("cat"), cb.array());
            for (String x : new String[]{ "rows", "fold", "ids" }) {
                File to = w.f(x);
                to.delete();
                if (!new File(dir, w.name + "-n." + x).renameTo(to)) throw new IOException("can't rename " + x);
            }
            JSONObject m = new JSONObject();
            m.put("v", 1); m.put("kind", w.kind); m.put("fields", new JSONArray(Arrays.asList(w.keys))); m.put("n", w.n);
            m.put("cats", new JSONArray(w.catList)); m.put("size", w.pos); m.put("at", System.currentTimeMillis());
            write(w.f("json"), m.toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) { abort(w); return false; }
        w.off = null; w.cat = null;
        return true;
    }
    private static void write(File f, byte[] b) throws IOException { try (FileOutputStream o = new FileOutputStream(f)) { o.write(b); } }

    /* ---------- reading: a kept list opened for questions, let go 2 minutes after its last use ---------- */
    static final class R {
        String name, kind, fields; int n; long size; long[] off; int[] cat; List<String> cats = new ArrayList<>(); RandomAccessFile raf; long used;
        long endOf(int i) { return i + 1 < n ? off[i + 1] : size; }
    }
    private static final Map<String, R> open = new HashMap<>();
    static synchronized R get(String name) {
        long now = System.currentTimeMillis();
        for (Iterator<Map.Entry<String, R>> it = open.entrySet().iterator(); it.hasNext(); ) {
            R o = it.next().getValue();
            if (now - o.used > 120000 && !o.name.equals(name)) { try { o.raf.close(); } catch (IOException ignored) {} it.remove(); }
        }
        R r = open.get(name);
        if (r != null) { r.used = now; return r; }
        if (dir == null || name == null || !NAME.matcher(name).matches()) return null;
        try {
            JSONObject m = new JSONObject(new String(read(new File(dir, name + ".json")), StandardCharsets.UTF_8));
            r = new R();
            r.name = name; r.kind = m.getString("kind"); r.fields = m.getJSONArray("fields").toString(); r.n = m.getInt("n"); r.size = m.getLong("size");
            JSONArray cs = m.getJSONArray("cats");
            for (int i = 0; i < cs.length(); i++) r.cats.add(cs.getString(i));
            ByteBuffer ob = ByteBuffer.wrap(read(new File(dir, name + ".off"))).order(ByteOrder.LITTLE_ENDIAN), cb = ByteBuffer.wrap(read(new File(dir, name + ".cat"))).order(ByteOrder.LITTLE_ENDIAN);
            r.off = new long[r.n]; r.cat = new int[r.n];
            for (int i = 0; i < r.n; i++) { r.off[i] = ob.getLong(); r.cat[i] = cb.getInt(); }
            r.raf = new RandomAccessFile(new File(dir, name + ".rows"), "r");
            r.used = now;
            open.put(name, r);
            return r;
        } catch (Exception e) { return null; }
    }
    private static byte[] read(File f) throws IOException {
        byte[] b = new byte[(int) f.length()];
        try (FileInputStream in = new FileInputStream(f)) { int got = 0, k; while (got < b.length && (k = in.read(b, got, b.length - got)) > 0) got += k; }
        return b;
    }
    static synchronized void close(String name) {
        R r = open.remove(name);
        if (r != null) { try { r.raf.close(); } catch (IOException ignored) {} }
    }
    static void drop(String name) {
        if (dir == null || name == null || !NAME.matcher(name).matches()) return;
        close(name);
        drop(dir, name);
    }
    private static void drop(File d, String name) { for (String x : new String[]{ "rows", "off", "cat", "fold", "ids", "json" }) new File(d, name + "." + x).delete(); }

    /* ---------- the questions (Helper.java /xq, service.js catQuery) ---------- */
    static String head(R r) { return "{\"v\":1,\"kind\":" + XList.quote(r.kind) + ",\"fields\":" + r.fields + ",\"n\":" + r.n + ",\"rows\":["; }
    /* The rows' numbers for { op: "rows" (bits), "cat" (cat, max), "find" (words, max), "ids" (ids), "match" (titles, per,
       max) }; null: not a question */
    static int[] query(R r, JSONObject b) throws IOException {
        String op = b.optString("op");
        int max = Math.min(b.optInt("max", 50000), 400000);
        List<Integer> idx = new ArrayList<>();
        if (op.equals("rows") && b.has("bits")) {
            byte[] bits = Base64.decode(b.optString("bits"), Base64.DEFAULT);
            for (int i = 0; i < r.n; i++) if ((i >> 3) < bits.length && (bits[i >> 3] & (1 << (i & 7))) != 0) idx.add(i);
        } else if (op.equals("cat")) {
            int want = r.cats.indexOf(String.valueOf(b.opt("cat")));
            if (want >= 0) for (int i = 0; i < r.n && idx.size() < max; i++) if (r.cat[i] == want) idx.add(i);
        } else if (op.equals("find") && b.optJSONArray("words") != null) {
            JSONArray ws = b.optJSONArray("words");
            List<String> words = new ArrayList<>();
            for (int i = 0; i < ws.length(); i++) { String w = fold(ws.optString(i)); if (!w.isEmpty()) words.add(w); }
            if (words.isEmpty()) return null;
            java.util.Collections.sort(words, (x, y) -> y.length() - x.length());
            int lim = Math.min(max, 400), line = 0;
            try (BufferedReader in = lines(r, "fold")) {
                for (String l; (l = in.readLine()) != null && idx.size() < lim; line++) {
                    boolean ok = true;
                    for (int w = 0; w < words.size() && ok; w++) if (!l.contains(words.get(w))) ok = false;
                    if (ok) idx.add(line);
                }
            }
        } else if (op.equals("ids") && b.optJSONArray("ids") != null) {
            JSONArray a = b.optJSONArray("ids");
            Set<String> want = new HashSet<>();
            for (int i = 0; i < a.length() && i < 5000; i++) { Object v = a.opt(i); if (v instanceof String) want.add(XList.quote((String) v)); else if (v instanceof Number) want.add(v.toString()); }
            int line = 0;
            try (BufferedReader in = lines(r, "ids")) { for (String l; !want.isEmpty() && (l = in.readLine()) != null; line++) if (want.remove(l)) idx.add(line); }
        } else if (op.equals("match") && b.optJSONArray("titles") != null) {
            match(r, b.optJSONArray("titles"), Math.min(b.optInt("per", 6), 20), Math.min(max, 20000), idx);
            java.util.Collections.sort(idx);
        } else return null;
        int[] out = new int[idx.size()];
        for (int i = 0; i < out.length; i++) out[i] = idx.get(i);
        return out;
    }
    private static BufferedReader lines(R r, String ext) throws IOException {
        return new BufferedReader(new InputStreamReader(new FileInputStream(new File(dir, r.name + "." + ext)), StandardCharsets.UTF_8), 262144);
    }
    /* (service.js catMatch) The rows that may be these titles: a row is one when its name has all of a title's words, or has
       them written together ("spiderman", "spider man"); the app checks each one as it does its own */
    private static void match(R r, JSONArray titles, int per, int max, List<Integer> out) throws IOException {
        Map<String, List<Integer>> by = new HashMap<>();
        Set<String> starts = new HashSet<>();                  // the beginnings of the words looked for ("spider" of "spiderman")
        List<String[]> ws = new ArrayList<>(); List<String> joined = new ArrayList<>();
        int[] hits = new int[Math.min(titles.length(), 5000)];
        for (int p = 0; p < hits.length; p++) {
            JSONArray t = titles.optJSONArray(p);
            List<String> w = new ArrayList<>();
            if (t != null) for (int k = 0; k < t.length(); k++) { String x = t.optString(k); if (!x.isEmpty()) w.add(x); }
            String[] wa = w.toArray(new String[0]);
            ws.add(wa);
            StringBuilder j = new StringBuilder(); for (String x : wa) j.append(x);
            joined.add(j.toString());
            if (wa.length == 0) continue;
            String longest = wa[0];
            for (String x : wa) if (x.length() > longest.length()) longest = x;
            add(by, longest, p);
            if (wa.length > 1) add(by, j.toString(), p);
        }
        // two words of a name together are looked up only when the first can begin one of them (far fewer new texts)
        for (String k : by.keySet()) for (int i = 1; i < k.length(); i++) starts.add(k.substring(0, i));
        if (by.isEmpty()) return;
        int line = 0;
        try (BufferedReader in = lines(r, "fold")) {
            for (String l; (l = in.readLine()) != null; line++) {
                String[] lw = l.split(" ");
                Set<String> set = null; String all = null;
                boolean hit = false;
                for (int j = 0; j < lw.length && !hit; j++) {
                    for (int x = 0; x < 2 && !hit; x++) {
                        List<Integer> cs = x == 0 ? by.get(lw[j]) : j + 1 < lw.length && starts.contains(lw[j]) ? by.get(lw[j] + lw[j + 1]) : null;
                        if (cs == null) continue;
                        for (int p : cs) {
                            if (hits[p] >= per) continue;
                            if (set == null) { set = new HashSet<>(Arrays.asList(lw)); StringBuilder a = new StringBuilder(); for (String s : lw) a.append(s); all = a.toString(); }
                            boolean ok = true;
                            for (String w : ws.get(p)) if (!set.contains(w)) { ok = false; break; }
                            if (ok || all.contains(joined.get(p))) { hits[p]++; out.add(line); hit = true; break; }
                        }
                    }
                }
                if (out.size() >= max) return;
            }
        }
    }
    private static void add(Map<String, List<Integer>> by, String k, int p) { List<Integer> l = by.get(k); if (l == null) by.put(k, l = new ArrayList<>()); l.add(p); }

    /* The rows of numbers idx (ascending) given to out as /xlist sends them, about 256 KB at a time; a stretch of the file
       read at once when its rows are near (64 KB), 1 MB at most */
    static int send(R r, int[] idx, Out out) throws IOException {
        StringBuilder part = new StringBuilder();
        int k = 0, sent = 0;
        while (k < idx.length) {
            int a = k;
            long from = r.off[idx[a]], to = r.endOf(idx[a]);
            while (k + 1 < idx.length && r.off[idx[k + 1]] - to < 65536 && r.endOf(idx[k + 1]) - from < 1048576) { k++; to = r.endOf(idx[k]); }
            byte[] b = new byte[(int) (to - from)];
            synchronized (r) { r.raf.seek(from); r.raf.readFully(b); }
            for (int j = a; j <= k; j++) {
                int s0 = (int) (r.off[idx[j]] - from), e0 = (int) (r.endOf(idx[j]) - 1 - from);
                if (sent++ > 0) part.append(',');
                part.append(new String(b, s0, e0 - s0, StandardCharsets.UTF_8));
            }
            k++;
            if (part.length() > 256000) { out.rows(part.toString()); part.setLength(0); }
        }
        if (part.length() > 0) out.rows(part.toString());
        r.used = System.currentTimeMillis();
        return sent;
    }
}

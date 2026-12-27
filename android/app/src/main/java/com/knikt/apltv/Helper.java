package com.knikt.apltv;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.PushbackInputStream;
import java.io.Reader;
import java.io.BufferedOutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/* APL TV's helper on Android: the same service as on Samsung and LG (app/service/service.js), in Java,
   on port 8765 while the app is open, or the next free one (see start()).
   1. The phone setup page behind the QR code (the same page, generated from service.js at build time):
      http://<screen>:8765/?k=<code>, only with the code shown on the screen, only while it is shown.
   2. For the app only (requests from the screen itself): /fetch (a provider's answer, gzip opened),
      /epg and /epg/match (XMLTV guides read here and cut to what the app needs), /imdb (IMDb's daily
      ratings file), /log. */
final class Helper {
    /* (2.5.8) Two APL TVs on one device (GitHub's com.knikt.apltv and Google Play's com.aplsuite.apltv): the first one opened
       kept 8765 once in the background, where Android freezes it, and the second one's page waited for an answer that never
       came ("Loading channels…" for ever, on Reddit "I cannot add or view any playlists"). Each app has its own port now:
       8765, else the next free one, else any; its page asks which one (MainActivity.java helperPort), never another app's. */
    private static final int PORT = 8765, PORT_LAST = 8769;
    private volatile int port = 0;
    /* The port in use; right after the start, the time it takes to open it (half a second at most). 0: none */
    int port() {
        for (int i = 0; port == 0 && i < 25; i++) try { Thread.sleep(20); } catch (InterruptedException e) { break; }
        return port;
    }
    private static ServerSocket listen(int p) throws IOException {
        ServerSocket s = new ServerSocket();
        try { s.setReuseAddress(true); s.bind(new InetSocketAddress(p)); return s; }
        catch (IOException e) { try { s.close(); } catch (IOException x) {} throw e; }
    }
    // the port it had first (its page knows it), then 8765 to 8769, then any free one
    private ServerSocket open() throws IOException {
        if (port > 0) try { return listen(port); } catch (IOException e) { log("port " + port + ": " + e.getMessage()); }
        for (int p = PORT; p <= PORT_LAST; p++) try { return listen(p); } catch (IOException e) { log("port " + p + " is taken by another app"); }
        return listen(0);
    }
    private static final long SESSION_MS = 20 * 60 * 1000L, EPG_KEEP_MS = 10 * 60 * 1000L, IMDB_DAY = 24 * 3600 * 1000L;
    private static final String UA = "APL TV (Android)";
    private final Context ctx;
    private ServerSocket server;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private volatile boolean running = false;

    private final Object lock = new Object();
    private final Map<Integer, String> parts = new HashMap<>();          // (2.5.5) a file's pieces, until the app takes them
    private String sessionToken = null; private long sessionAt = 0; private int wrong = 0;
    // the phone editor (1.0.11): what the app sent, what the phone sends back
    private String editToken = null, editData = null, editSaved = null; private long editAt = 0; private int editWrong = 0;
    // (2.4) ends 4 hours after the phone's last request (or the TV's, while its code screen is shown): service.js the same
    private static final long EDIT_MS = 4 * 3600 * 1000L;
    private final List<JSONObject> pending = new ArrayList<>();
    private final LinkedList<String> logs = new LinkedList<>();
    private volatile boolean devLog = false;

    Helper(Context ctx) { this.ctx = ctx.getApplicationContext(); }

    /* ---------- the server ---------- */
    synchronized void start() {
        if (running) return;
        running = true;
        bg(() -> {
            try {
                server = open();
                port = server.getLocalPort();
                log("listening on " + port);
                while (running) {
                    Socket s = server.accept();
                    bg(() -> serve(s));
                }
            } catch (IOException e) {
                log("server: " + e.getMessage());
            } finally {
                running = false;
            }
        });
        bg(() -> {                     // guides are kept 10 minutes after their last use
            while (true) {
                try { Thread.sleep(60000); } catch (InterruptedException e) { return; }
                long now = System.currentTimeMillis();
                for (Iterator<Map.Entry<String, Epg>> it = epgCache.entrySet().iterator(); it.hasNext(); ) {
                    Epg e = it.next().getValue();
                    if (e.ready && now - Math.max(e.used, e.at) > EPG_KEEP_MS) it.remove();
                }
            }
        });
    }
    /* Every task of the service runs through this: on Android an error a thread does not catch closes the whole app
       (the page, the video, everything). A request that fails, even for lack of memory, is only that request. */
    private void bg(Runnable r) {
        pool.execute(() -> {
            try { r.run(); }
            catch (Throwable e) { log("background task: " + e); }
        });
    }
    /* Android says memory is short (MainActivity.onTrimMemory), or the page was stopped (it starts again from
       nothing): the guides kept here and IMDb's table are let go; they are read again when the app asks. */
    void trim(String why) {
        int n = 0;
        for (Iterator<Map.Entry<String, Epg>> it = epgCache.entrySet().iterator(); it.hasNext(); ) { if (it.next().getValue().ready) { it.remove(); n++; } }
        imdb = null;
        log("memory: " + why + ", " + n + " guide(s) let go");
    }
    /* Crash.java: the memory the guides and IMDb's table hold, let go at once (an error is being written down) */
    void dropAll() { epgCache.clear(); imdb = null; }
    /* Crash.java: the last lines of the helper's log, without credentials */
    JSONArray recent(int n) {
        JSONArray a = new JSONArray();
        synchronized (logs) {
            int skip = Math.max(0, logs.size() - n), i = 0;
            for (String l : logs) if (i++ >= skip) a.put(redact(l));
        }
        return a;
    }
    void pageGone(String why) {
        log("the page " + why + ": opened again");
        tsStop();
        trim("page opened again");
    }
    synchronized void stop() {
        running = false;
        try { if (server != null) server.close(); } catch (IOException ignored) {}
        pool.shutdownNow();
    }

    private Folders folders = null;
    synchronized Folders folders() { if (folders == null) folders = new Folders(ctx, this::log); return folders; }
    void note(String line) { log(line); }          // (3.0) Crash.java
    private void log(String line) {
        synchronized (logs) {
            logs.add(new java.text.SimpleDateFormat("HH:mm:ss", Locale.US).format(new java.util.Date()) + " [svc] " + line);
            while (logs.size() > 500) logs.removeFirst();
        }
    }
    private static String redact(String s) {
        return String.valueOf(s).replaceAll("(?i)(username|password)=([^&\\s\"]+)", "$1=***")
            .replaceAll("/folder/[0-9a-f]{32}", "/folder/***")          // (3.1) Folders.java
            .replaceAll("(?i)/(live|movie|series|timeshift)/[^/\\s\"]+/[^/\\s\"]+/", "/$1/***/***/");
    }

    private static final class Req {
        String method, path, query = "", origin = null, lang = "", remote = "", range = null, ua = null, host = null;
        boolean nv = false;            // (2.4) X-APL-NV: a Nuvio provider's request (nvFetch), never one of the helper's own
        Map<String, String> q = new HashMap<>();
        byte[] body = new byte[0];
        boolean sent = false;          // the answer has begun (relay): an error after that can only cut it
    }

    private void serve(Socket s) {
        try {
            s.setSoTimeout(30000);
            InputStream in = new BufferedInputStream(s.getInputStream());
            OutputStream out = s.getOutputStream();
            Req r = new Req();
            r.remote = s.getInetAddress() != null ? s.getInetAddress().getHostAddress() : "";
            String line = readLine(in);
            if (line == null || line.isEmpty()) { s.close(); return; }
            String[] parts = line.split(" ");
            if (parts.length < 2) { s.close(); return; }
            r.method = parts[0];
            String target = parts[1];
            int qi = target.indexOf('?');
            r.path = qi >= 0 ? target.substring(0, qi) : target;
            r.query = qi >= 0 ? target.substring(qi + 1) : "";
            for (String kv : r.query.split("&")) {
                if (kv.isEmpty()) continue;
                int e = kv.indexOf('=');
                try { r.q.put(URLDecoder.decode(e >= 0 ? kv.substring(0, e) : kv, "UTF-8"), URLDecoder.decode(e >= 0 ? kv.substring(e + 1) : "", "UTF-8")); } catch (Exception ignored) {}
            }
            int length = 0;
            String h;
            while ((h = readLine(in)) != null && !h.isEmpty()) {
                int c = h.indexOf(':');
                if (c < 0) continue;
                String k = h.substring(0, c).trim().toLowerCase(Locale.US), v = h.substring(c + 1).trim();
                if (k.equals("content-length")) { try { length = Integer.parseInt(v); } catch (Exception ignored) {} }
                else if (k.equals("origin")) r.origin = v;
                else if (k.equals("accept-language")) r.lang = v;
                else if (k.equals("range")) r.range = v;
                else if (k.equals("host")) r.host = v;           // (3.1) Folders.java
                else if (k.equals("user-agent")) r.ua = v;           // (2.1.4) passed on by proxy()
                else if (k.equals("x-apl-nv")) r.nv = true;
            }
            if (length > 0 && length <= 8000000) {          // the phone editor's playlist, sealed: a third bigger
                byte[] b = new byte[length]; int got = 0;
                while (got < length) { int n = in.read(b, got, length - got); if (n < 0) break; got += n; }
                r.body = got == length ? b : Arrays.copyOf(b, got);
            }
            handle(r, out);
        } catch (Exception e) {
            log("request: " + e.getMessage());
        } catch (OutOfMemoryError e) {
            log("request: not enough memory for it");
        } finally {
            try { s.close(); } catch (IOException ignored) {}
        }
    }
    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) >= 0) {
            if (c == '\n') break;
            if (c != '\r') b.write(c);
            if (b.size() > 16384) break;
        }
        if (c < 0 && b.size() == 0) return null;
        return b.toString("UTF-8");
    }

    private void send(OutputStream out, Req r, int status, String type, byte[] body) throws IOException {
        StringBuilder hd = new StringBuilder("HTTP/1.1 ").append(status).append(" ").append(status == 200 ? "OK" : status == 204 ? "No Content" : "Status").append("\r\n");
        String o = allowOrigin(r);
        if (o != null) hd.append("Access-Control-Allow-Origin: ").append(o).append("\r\nVary: Origin\r\n");
        hd.append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n");
        hd.append("Content-Type: ").append(type).append("\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: ").append(body.length).append("\r\n\r\n");
        out.write(hd.toString().getBytes(StandardCharsets.UTF_8));
        out.write(body);
        out.flush();
    }
    /* A provider's answer passed on as it arrives (chunked), instead of read whole first: a playlist of 100 MB took
       three times that in memory here, enough to close the app on a Fire TV Stick. Its first block is read before
       anything is sent, so a server that cuts at once still gets the 502 the page reads (core.js cut()); a cut
       later ends the answer without its last chunk, which the page sees as a failed request, never a short list. */
    private void relay(OutputStream out, Req r, Got g, String type) throws IOException {
        byte[] buf = new byte[65536];
        int n = readSome(g.in, buf);
        OutputStream bo = new BufferedOutputStream(out, 65536 + 16);
        r.sent = true;
        bo.write(chunkedHead(r, g.status, type));
        while (n > 0) {
            bo.write((Integer.toHexString(n) + "\r\n").getBytes(StandardCharsets.US_ASCII));
            bo.write(buf, 0, n);
            bo.write(CRLF);
            n = readSome(g.in, buf);
        }
        bo.write("0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
        bo.flush();
    }
    private byte[] chunkedHead(Req r, int status, String type) {
        StringBuilder hd = new StringBuilder("HTTP/1.1 ").append(status).append(" ").append(status == 200 ? "OK" : "Status").append("\r\n");
        String o = allowOrigin(r);
        if (o != null) hd.append("Access-Control-Allow-Origin: ").append(o).append("\r\nVary: Origin\r\n");
        hd.append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n");
        hd.append("Content-Type: ").append(type).append("\r\nCache-Control: no-store\r\nConnection: close\r\nTransfer-Encoding: chunked\r\n\r\n");
        return hd.toString().getBytes(StandardCharsets.UTF_8);
    }
    private static void chunk(OutputStream bo, String s) throws IOException {
        byte[] b = s.getBytes(StandardCharsets.UTF_8);
        if (b.length == 0) return;
        bo.write((Integer.toHexString(b.length) + "\r\n").getBytes(StandardCharsets.US_ASCII));
        bo.write(b);
        bo.write(CRLF);
    }
    private static final byte[] CRLF = { '\r', '\n' };
    /* Fills buf as far as the stream allows (a gzip stream gives a few bytes at a time); 0 at the end */
    private static int readSome(InputStream in, byte[] buf) throws IOException {
        int got = 0, k;
        while (got < buf.length && (k = in.read(buf, got, buf.length - got)) > 0) got += k;
        return got;
    }
    private void json(OutputStream out, Req r, int status, String js) throws IOException { send(out, r, status, "application/json; charset=utf-8", js.getBytes(StandardCharsets.UTF_8)); }
    private static String err(String m) { return "{\"error\":" + JSONObject.quote(m == null ? "error" : m) + "}"; }

    /* ---------- who may ask ---------- */
    private static List<String> lanAddresses() {
        List<String> out = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> ns = NetworkInterface.getNetworkInterfaces();
            while (ns != null && ns.hasMoreElements()) {
                NetworkInterface n = ns.nextElement();
                if (!n.isUp() || n.isLoopback()) continue;
                Enumeration<InetAddress> as = n.getInetAddresses();
                while (as.hasMoreElements()) { InetAddress a = as.nextElement(); if (a instanceof Inet4Address && !a.isLoopbackAddress()) out.add(a.getHostAddress()); }
            }
        } catch (Exception ignored) {}
        return out;
    }
    private static boolean isLocal(Req r) {
        String a = r.remote.replace("::ffff:", "");
        return a.equals("127.0.0.1") || a.equals("::1") || a.startsWith("0:0:0:0:0:0:0:1") || lanAddresses().contains(a);
    }
    /* A website opened on the device must not use this service: the app's own page (file://, "null")
       and the phone page served here are let in; requests without an Origin are not from a page. */
    private boolean originOk(Req r) {
        String o = r.origin;
        if (o == null || o.isEmpty() || o.equals("null") || o.matches("(?i)^(file|app|wgt):.*")) return true;
        Matcher m = Pattern.compile("(?i)^https?://([^/:]+)(?::(\\d+))?$").matcher(o);
        if (!m.find()) return false;
        String from = m.group(2) == null ? "80" : m.group(2), host = m.group(1);
        return from.equals(String.valueOf(port)) && (host.equals("127.0.0.1") || host.equals("localhost") || lanAddresses().contains(host));
    }
    private static String allowOrigin(Req r) { return r.origin == null || r.origin.isEmpty() ? null : r.origin; }

    /* ---------- the requests ---------- */
    private void handle(Req r, OutputStream out) throws Exception {
        if (r.nv) { send(out, r, 403, "text/plain", new byte[0]); return; }
        if (!originOk(r)) { log("refused a request from a website: " + r.origin); send(out, r, 403, "text/plain", new byte[0]); return; }
        if ("OPTIONS".equals(r.method)) { send(out, r, 204, "text/plain", new byte[0]); return; }
        boolean post = "POST".equals(r.method);
        String p = r.path;

        if (p.equals("/ping")) { json(out, r, 200, "{\"ok\":1,\"v\":\"android\",\"session\":" + (sessionToken != null) + ",\"bt\":1,\"card\":1}"); return; }
        // (2.0) APL TV's own torrent engine (Bt.java): for this device only, its cache in the app's cache folder
        if (p.startsWith("/bt/")) {
            if (!isLocal(r)) { json(out, r, 403, err("local only")); return; }
            if (p.startsWith("/bt/proxy/")) { proxy(r, out); return; }           // (2.1.4) no torrent engine needed
            Bt.setup(ctx.getCacheDir(), this::log);
            List<String> trs = new ArrayList<>();
            for (String kv : r.query.split("&")) if (kv.startsWith("tr=")) { try { trs.add(URLDecoder.decode(kv.substring(3), "UTF-8")); } catch (Exception ignored) {} }
            r.sent = true;
            Bt.handle(r.method, p, r.range, trs, new BufferedOutputStream(out, 65536));
            return;
        }
        // (3.1, #210) the movies of a folder or a USB drive the person chose: for this app alone (Folders.java)
        if (p.startsWith("/folder/")) { r.sent = true; folders().handle(r.method, p, r.query, r.host, r.remote, r.range, allowOrigin(r), new BufferedOutputStream(out, 65536)); return; }
        if (p.equals("/dev/log") && devLog) {
            StringBuilder b = new StringBuilder();
            synchronized (logs) { for (String l : logs) b.append(redact(l)).append("\n"); }
            send(out, r, 200, "text/plain; charset=utf-8", b.toString().getBytes(StandardCharsets.UTF_8)); return;
        }
        if (p.equals("/") || p.equals("/s")) {
            String k = r.q.get("k");
            boolean good = sessionOk(k);
            if (k != null && !good) wrongCode();
            send(out, r, 200, "text/html; charset=utf-8", phonePage(r.lang, good ? k : null).getBytes(StandardCharsets.UTF_8));
            return;
        }
        if (p.equals("/submit") && post) {
            JSONObject b = parse(r.body);
            if (b == null || !sessionOk(b.optString("k", null))) { wrongCode(); json(out, r, 403, "{\"ok\":0}"); return; }
            // a sealed box (2.0): only the app has its key (in the QR code, after "#"), and checks what is inside
            String box = b.optString("box", "");
            if (box.isEmpty() || box.length() > 40000) { json(out, r, 400, "{\"ok\":0}"); return; }
            JSONObject item = new JSONObject();
            item.put("box", box);
            synchronized (lock) { pending.add(item); while (pending.size() > 5) pending.remove(0); }
            log("phone sent a sealed source");
            json(out, r, 200, "{\"ok\":1}");
            return;
        }

        /* (2.5.5, #191) A playlist file chosen on the phone, in locked pieces (the app opens them), as service.js does: four at
           most wait here, the phone tries again until the app has taken them */
        if (p.equals("/submit/part") && post) {
            JSONObject b = parse(r.body);
            if (b == null || !sessionOk(b.optString("k", null))) { wrongCode(); json(out, r, 403, "{\"ok\":0}"); return; }
            String box = b.optString("box", "");
            int n = b.optInt("n", -1);
            if (box.isEmpty() || box.length() > 900000 || n < 0 || n >= 400) { json(out, r, 400, "{\"ok\":0}"); return; }
            boolean full;
            synchronized (lock) {
                full = !parts.containsKey(n) && parts.size() >= 4;
                if (!full) { parts.put(n, box); sessionAt = System.currentTimeMillis(); }
            }
            json(out, r, full ? 429 : 200, full ? "{\"ok\":0}" : "{\"ok\":1}");
            return;
        }

        // the video summaries' player (Sports): YouTube's embedded player on a page with an address (service.js ytPage)
        if (p.equals("/yt")) {
            byte[] page;
            try (InputStream in = ctx.getAssets().open("helper/yt.html")) { page = readAll(in); } catch (IOException e) { page = new byte[0]; }
            send(out, r, page.length > 0 ? 200 : 404, "text/html; charset=utf-8", page);
            return;
        }
        // the phone editor: its page, the playlist it edits, what it sends back
        if (p.equals("/edit")) {
            String k = r.q.get("k");
            boolean good = editOk(k);
            if (k != null && !good) editWrongCode();
            send(out, r, 200, "text/html; charset=utf-8", editPage(r.lang, good ? k : null).getBytes(StandardCharsets.UTF_8));
            return;
        }
        if (p.equals("/edit/data")) {
            if (!editOk(r.q.get("k"))) { editWrongCode(); json(out, r, 403, err("expired")); return; }
            String d; synchronized (lock) { d = editData; }
            send(out, r, 200, "application/json; charset=utf-8", (d != null ? d : "{}").getBytes(StandardCharsets.UTF_8));
            return;
        }
        if (p.equals("/edit/save") && post) {
            JSONObject b = parse(r.body);
            if (b == null || !editOk(b.optString("k", null)) || b.optJSONObject("data") == null) { editWrongCode(); json(out, r, 403, "{\"ok\":0}"); return; }
            synchronized (lock) { editSaved = b.getJSONObject("data").toString(); }
            if (!b.optBoolean("auto", false)) log("phone sent playlist changes");
            json(out, r, 200, "{\"ok\":1}");
            return;
        }

        // Everything below is for the app on this device only
        if (!isLocal(r)) { json(out, r, 403, err("local only")); return; }

        if (p.equals("/edit/start") && post) {
            if (r.body == null || r.body.length == 0) { json(out, r, 400, err("too big")); return; }
            JSONArray urls = new JSONArray();
            synchronized (lock) {
                // (2.4) the code screen shown again while the phone is still at it: the same code
                String keep = r.q.get("keep");
                boolean same = keep != null && keep.equals(editToken) && System.currentTimeMillis() - editAt < EDIT_MS;
                if (!same) { editToken = newToken(); editSaved = null; }
                editAt = System.currentTimeMillis(); editData = new String(r.body, StandardCharsets.UTF_8); editWrong = 0;
                for (String a : lanAddresses()) urls.put("http://" + a + ":" + port + "/edit?k=" + editToken);
                json(out, r, 200, "{\"token\":" + JSONObject.quote(editToken) + ",\"sealed\":1,\"urls\":" + urls + "}");   // sealed: the playlist comes locked (2.0)
            }
            return;
        }
        if (p.equals("/edit/pending")) {
            long keepAt; synchronized (lock) { keepAt = editAt; }
            if (!editOk(r.q.get("k"))) { json(out, r, 200, "{\"data\":null,\"expired\":true}"); return; }
            String sv;
            // the TV still shows the code: it stays valid; asked in the background (2.4): the phone's time only
            synchronized (lock) { sv = editSaved; editSaved = null; if (r.q.get("shown") == null) editAt = keepAt; }
            json(out, r, 200, "{\"data\":" + (sv != null ? sv : "null") + "}");
            return;
        }
        // timeshift (1.0.11)
        if (p.equals("/ts/start") && post) {
            JSONObject b = parse(r.body);
            String u = b == null ? "" : b.optString("url", "");
            if (!u.matches("(?i)^https?://.+")) { json(out, r, 400, err("no url")); return; }
            String alt = b.optString("alt", "");
            String e = tsStart(u, b.optString("ua", ""), alt.matches("(?i)^https?://.+") ? alt : "", b.optString("lang", ""), b.optInt("raw", 0) == 1);
            if (e != null) { json(out, r, 502, err(e)); return; }
            json(out, r, 200, tsInfo());
            return;
        }
        if (p.equals("/ts/info")) {
            TsRec t = tsRec;
            if (t == null || (r.q.get("id") != null && !r.q.get("id").equals(t.id))) { json(out, r, 404, err("none")); return; }
            json(out, r, 200, tsInfo());
            return;
        }
        if (p.equals("/ts/stream.ts")) {
            TsRec t = tsRec;
            if (t == null || (r.q.get("id") != null && !r.q.get("id").equals(t.id))) { json(out, r, 404, err("none")); return; }
            long at = System.currentTimeMillis();
            try { at = Long.parseLong(r.q.get("t")); } catch (Exception ignored) {}
            tsStream(t, out, at);
            return;
        }
        // (2.5.7) a channel kept as it is: its lists and its pieces
        if (p.equals("/ts/live.m3u8") || p.equals("/ts/v.m3u8") || p.equals("/ts/a.m3u8") || p.startsWith("/ts/p/")) {
            TsRec t = tsRec;
            if (t == null || t.raw == null || (r.q.get("id") != null && !r.q.get("id").equals(t.id))) { json(out, r, 404, err("none")); return; }
            rawServe(t, r, out, p);
            return;
        }
        if (p.equals("/ts/stop")) { tsStop(); json(out, r, 200, "{\"ok\":1}"); return; }
        // (2.0, #80) recordings
        if (p.equals("/rec/list")) {
            try {
                JSONObject o = new JSONObject(); JSONArray a = new JSONArray();
                synchronized (recLock) {
                    recLoad();
                    if (recList != null) for (int i = 0; i < recList.length(); i++) { JSONObject x = recList.optJSONObject(i); if (x != null) a.put(recPublic(x)); }
                    o.put("dir", recDirNow == null ? JSONObject.NULL : (recUsb ? "USB/" : "") + "APL TV Recordings"); o.put("usb", recUsb);
                    o.put("hls", 1);           // (2.4) HLS channels recorded too (recordings.js)
                }
                o.put("list", a);
                json(out, r, 200, o.toString());
            } catch (Exception e) { json(out, r, 500, err(e.getMessage())); }
            return;
        }
        if (p.equals("/rec/add") && post) {
            JSONObject b = parse(r.body);
            long now = System.currentTimeMillis();
            if (b == null || !b.optString("url").matches("(?i)^https?://.+") || b.optLong("end") <= now) { json(out, r, 400, err("fields")); return; }
            try {
                JSONObject rc = new JSONObject();
                synchronized (recLock) {
                    recLoad();
                    if (recDirNow == null) { json(out, r, 409, err("no_drive")); return; }
                    rc.put("id", Long.toString(now, 36) + Integer.toString((int) (Math.random() * 1296), 36));
                    rc.put("url", b.optString("url")); rc.put("ch", cut(b.optString("ch"), 120)); rc.put("title", cut(b.optString("title"), 200)); rc.put("logo", cut(b.optString("logo"), 500));
                    rc.put("start", Math.max(b.optLong("start"), now - 60000)); rc.put("end", b.optLong("end")); rc.put("state", "scheduled"); rc.put("bytes", 0);
                    // (2.4) the HLS address an Xtream .ts was made from, the playlist's User-Agent, the app's mark of the channel
                    if (b.optString("alt").matches("(?i)^https?://.+")) rc.put("alt", b.optString("alt"));
                    if (!b.optString("ua").isEmpty()) rc.put("ua", cut(b.optString("ua"), 200));
                    if (!b.optString("tag").isEmpty()) rc.put("tag", cut(b.optString("tag"), 40));
                    recList.put(rc);
                    if (rc.optLong("start") <= now + 1000) recBegin(rc); else { recSchedule(rc, now); recSave(); }
                }
                json(out, r, 200, "{\"id\":" + JSONObject.quote(rc.optString("id")) + ",\"state\":" + JSONObject.quote(rc.optString("state")) + "}");
            } catch (Exception e) { json(out, r, 500, err(e.getMessage())); }
            return;
        }
        if ((p.equals("/rec/stop") || p.equals("/rec/delete")) && post) {
            JSONObject b = parse(r.body);
            String id = b == null ? null : b.optString("id", null);
            JSONObject rc;
            synchronized (recLock) { recLoad(); rc = recFind(id); }
            if (rc == null) { json(out, r, 404, err("none")); return; }
            boolean on;
            synchronized (recLock) { on = recLive.containsKey(id) || recTimers.containsKey(id); }
            if (on) { try { rc.put("stopped", true); } catch (Exception e) {} recEnd(id, ""); }
            if (p.equals("/rec/delete")) {
                synchronized (recLock) {
                    recFile(rc).delete();
                    JSONArray keep = new JSONArray();
                    for (int i = 0; i < recList.length(); i++) { JSONObject x = recList.optJSONObject(i); if (x != null && !id.equals(x.optString("id"))) keep.put(x); }
                    recList = keep;
                    recSave();
                }
            }
            json(out, r, 200, "{\"ok\":1}");
            return;
        }
        if (p.startsWith("/rec/file/") && (p.endsWith(".ts") || p.endsWith(".mp4"))) {       // (2.4) .mp4: an HLS channel in fMP4
            String id = p.substring(10, p.lastIndexOf('.'));
            JSONObject rc;
            synchronized (recLock) { recLoad(); rc = recFind(id); }
            if (rc == null) { json(out, r, 404, err("none")); return; }
            recServe(out, r, rc);
            return;
        }
        if (p.equals("/edit/close")) { synchronized (lock) { editToken = null; editData = null; editSaved = null; } json(out, r, 200, "{\"ok\":1}"); return; }

        if (p.equals("/session") && post) {
            JSONArray urls = new JSONArray();
            synchronized (lock) {
                sessionToken = newToken(); sessionAt = System.currentTimeMillis(); wrong = 0; pending.clear(); parts.clear();
                for (String a : lanAddresses()) urls.put("http://" + a + ":" + port + "/?k=" + sessionToken);
                json(out, r, 200, "{\"token\":" + JSONObject.quote(sessionToken) + ",\"sealed\":1,\"files\":1,\"urls\":" + urls + "}");   // sealed: the phone's page locks what it sends (2.0)
            }
            return;
        }
        if (p.equals("/session/close")) { synchronized (lock) { sessionToken = null; pending.clear(); parts.clear(); } json(out, r, 200, "{\"ok\":1}"); return; }
        if (p.equals("/pending")) {
            if (!sessionOk(r.q.get("k"))) { json(out, r, 200, "{\"items\":[],\"expired\":true}"); return; }
            JSONArray a = new JSONArray();
            JSONObject pc = null;
            synchronized (lock) {
                for (JSONObject o : pending) a.put(o);
                pending.clear();
                if (!parts.isEmpty()) { pc = new JSONObject(); for (Map.Entry<Integer, String> e : parts.entrySet()) pc.put(String.valueOf(e.getKey()), e.getValue()); parts.clear(); }
            }
            json(out, r, 200, "{\"items\":" + a + (pc != null ? ",\"parts\":" + pc : "") + "}");
            return;
        }
        if (p.equals("/log") && post) {
            JSONObject b = parse(r.body);
            if (b != null) {
                devLog = b.optBoolean("dev", false);
                JSONArray lines = b.optJSONArray("lines");
                synchronized (logs) {
                    for (int i = 0; lines != null && i < lines.length(); i++) logs.add(lines.optString(i));
                    while (logs.size() > 500) logs.removeFirst();
                }
            }
            json(out, r, 200, "{\"ok\":1}");
            return;
        }
        if (p.equals("/dev/keys")) { json(out, r, 200, "{\"keys\":[]}"); return; }
        /* A request with the headers a Stalker (MAG) portal wants (a WebView cannot send a Cookie or a
           User-Agent of its own). Body: { url, headers }. */
        if (p.equals("/sget") && post) {
            JSONObject b = parse(r.body);
            if (b == null || !b.optString("url").matches("(?i)^https?://.*")) { json(out, r, 400, err("bad request")); return; }
            java.util.Map<String, String> hd = new java.util.HashMap<>();
            JSONObject h = b.optJSONObject("headers");
            if (h != null) for (java.util.Iterator<String> it = h.keys(); it.hasNext(); ) {
                String k = it.next();
                if (k.matches("(?i)^(cookie|user-agent|x-user-agent|authorization|referer|accept-language)$")) { String v = h.optString(k); hd.put(k, v.length() > 2000 ? v.substring(0, 2000) : v); }
            }
            String u = b.getString("url");
            try (Got g = get(u, b.optInt("t", 60000), 0, false, hd)) {
                relay(out, r, g, "text/plain; charset=utf-8");
            } catch (Exception e) { if (!r.sent) { log("stalker request failed " + redact(u) + ": " + e.getMessage()); json(out, r, 502, err(e.getMessage())); } else throw e; }
            return;
        }
        // (2.4.4) js/player.js tryNames: under which player's name this video is given (service.js who does the same)
        if (p.equals("/who") && post) {
            JSONObject b = parse(r.body);
            JSONArray names = b == null ? null : b.optJSONArray("names");
            if (names == null || !b.optString("url").matches("(?i)^https?://.*")) { json(out, r, 400, err("bad request")); return; }
            JSONArray tried = new JSONArray();
            JSONObject o = new JSONObject();
            int status = 0; String found = null;
            for (int i = 0; i < Math.min(6, names.length()) && found == null; i++) {
                String ua = names.optString(i).replaceAll("[\\r\\n]", " "), why = "";
                if (i > 0) Thread.sleep(500);        // an account for one screen: the connection just closed is let go first
                try { status = whoAsk(b.getString("url"), ua, 0, false); } catch (Exception e) { status = 0; why = String.valueOf(e.getMessage()); }
                tried.put(new JSONArray().put(ua).put(status > 0 ? (Object) status : why));
                if (status >= 200 && status < 300) found = ua;
                // gone, busy or in trouble: another name changes nothing
                else if (status > 0 && status != 401 && status != 403 && status != 406 && status != 451) break;
            }
            o.put("ua", found == null ? JSONObject.NULL : found).put("status", status).put("tried", tried);
            json(out, r, 200, o.toString());
            return;
        }
        // (2.4) js/nuvio.js: a Nuvio provider's request, as the provider wrote it (nvFetch; service.js does the same)
        if (p.equals("/nv/fetch") && post) {
            if (!isLocal(r)) { json(out, r, 403, err("local only")); return; }
            JSONObject b = parse(r.body);
            if (b == null || !b.optString("url").matches("(?i)^https?://.*")) { json(out, r, 400, err("bad request")); return; }
            Map<String, String> hd = new HashMap<>();
            JSONObject h = b.optJSONObject("headers");
            if (h != null) for (Iterator<String> it = h.keys(); it.hasNext() && hd.size() < 40; ) {
                String k = it.next();
                if (!k.matches("^[A-Za-z0-9-]{1,60}$") || k.matches("(?i)^(host|connection|content-length|transfer-encoding|keep-alive|upgrade|te|trailer|proxy-.*)$")) continue;
                String v = h.optString(k).replaceAll("[\\r\\n]", " ");
                hd.put(k, v.length() > 4000 ? v.substring(0, 4000) : v);
            }
            String m = b.optString("method", "GET").toUpperCase(Locale.US);
            if (!m.matches("^(GET|POST|HEAD|PUT|DELETE|OPTIONS)$")) m = "GET";
            String body = b.optString("body", "");
            if (body.length() > 250000) body = body.substring(0, 250000);
            int t = Math.min(Math.max(b.optInt("t", 20000), 1000), 60000);
            try { json(out, r, 200, nvFetch(b.getString("url"), m, hd, body, "manual".equals(b.optString("redirect")), t, b.optBoolean("lan"), 0).toString()); }
            catch (Exception e) { json(out, r, 502, err(e.getMessage())); }
            return;
        }
        if (p.equals("/fetch")) {
            String u = r.q.get("u");
            if (u == null || !u.matches("(?i)^https?://.*")) { json(out, r, 400, err("bad url")); return; }
            int t = 120000; try { t = Integer.parseInt(r.q.get("t")); } catch (Exception ignored) {}
            try (Got g = get(u, t)) {
                relay(out, r, g, g.type.toLowerCase(Locale.US).contains("json") ? "application/json; charset=utf-8" : "text/plain; charset=utf-8");
            } catch (Exception e) { if (!r.sent) { log("fetch failed " + redact(u) + ": " + e.getMessage()); json(out, r, 502, err(e.getMessage())); } else throw e; }
            return;
        }
        /* (2.1.3) A provider's list (Xtream) read here one item at a time, only the fields the app keeps, as rows (XList; the
           Samsung and LG helper's /xlist): the page no longer reads and holds the provider's whole JSON (js/helper.js xlist,
           js/data.js xBig). Body: { url, kind, ua }. The rows go out as they come; the answer begins with the first 256 KB of
           them, so a list that fails early still gets an error the page reads (it then asks itself), and a cut after that
           ends the answer without its last chunk: a failed request, never a short list. */
        if (p.equals("/xlist") && post) {
            JSONObject b = parse(r.body);
            final String kind = b == null ? "" : b.optString("kind");
            if (b == null || !b.optString("url").matches("(?i)^https?://.*") || !XList.FIELDS.containsKey(kind)) { json(out, r, 400, err("bad request")); return; }
            String u = b.getString("url"), ua = b.optString("ua");
            java.util.Map<String, String> hd = null;
            if (!ua.isEmpty() && ua.length() < 200) { hd = new java.util.HashMap<>(); hd.put("User-Agent", ua); }      // the one this provider wants
            long t0 = System.currentTimeMillis();
            // (2.4.2) keep: the rows written on this device's storage too (CatStore), for the app's questions after (/xq)
            CatStore.W st0 = null;
            try (Got g = get(u, 240000, 0, false, hd)) {
                if (g.status != 200) { log("list " + kind + ": HTTP " + g.status); json(out, r, g.status >= 400 ? g.status : 502, err("HTTP " + g.status)); return; }
                final CatStore.W st = b.optInt("keep", 0) == 1 && !kind.equals("live") ? CatStore.open(ctx.getCacheDir(), u, kind, XList.keys(kind)) : null;
                st0 = st;
                final OutputStream bo = new BufferedOutputStream(out, 65536 + 16);
                final String head = "{\"v\":1,\"kind\":" + XList.quote(kind) + ",\"fields\":" + new JSONArray(Arrays.asList(XList.keys(kind))) + (st != null ? ",\"store\":" + XList.quote(st.name) : "") + ",\"rows\":[";
                int n = XList.read(new InputStreamReader(g.in, StandardCharsets.UTF_8), kind, part -> {
                    if (!r.sent) { r.sent = true; bo.write(chunkedHead(r, 200, "application/json; charset=utf-8")); chunk(bo, head); }
                    else chunk(bo, ",");
                    chunk(bo, part);
                }, st == null ? null : (js, row, name) -> CatStore.row(st, js, row, name));
                if (!r.sent) { r.sent = true; bo.write(chunkedHead(r, 200, "application/json; charset=utf-8")); chunk(bo, head); }
                // whether the rows are kept here: said after them (a helper from before ends with "]}")
                boolean kept = st != null && CatStore.end(st);
                chunk(bo, st != null ? "],\"stored\":" + kept + "}" : "]}");
                bo.write("0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                bo.flush();
                log("list " + kind + ": " + n + " in " + (System.currentTimeMillis() - t0) + " ms" + (st != null ? (kept ? ", kept on this device's storage" : ", not kept (no room)") : ""));
            } catch (XList.NotAList e) {
                CatStore.abort(st0);
                log("list " + kind + ": not a list");
                if (!r.sent) json(out, r, 422, err("not a list"));
            } catch (Exception e) {
                CatStore.abort(st0);
                if (!r.sent) { log("list " + kind + " failed " + redact(u) + ": " + e.getMessage()); json(out, r, 502, err(e.getMessage())); }
                else { log("list " + kind + " cut: " + e.getMessage()); throw e; }
            }
            return;
        }
        /* (2.4.2) A kept list's rows (CatStore; the Samsung and LG helper's /xq): { store, op: "rows" (bits), "cat" (cat, max),
           "find" (words, max), "ids" (ids), "match" (titles, per, max), "drop" }, sent as /xlist sends them */
        if (p.equals("/xq") && post) {
            if (!isLocal(r)) { json(out, r, 403, err("local only")); return; }
            JSONObject b = parse(r.body);
            if (b == null || b.optString("store").isEmpty()) { json(out, r, 400, err("bad request")); return; }
            CatStore.dir(ctx.getCacheDir());
            if (b.optString("op").equals("drop")) { CatStore.drop(b.optString("store")); json(out, r, 200, "{\"ok\":1}"); return; }
            CatStore.R c = CatStore.get(b.optString("store"));
            if (c == null) { json(out, r, 404, err("no such list here")); return; }
            long t0 = System.currentTimeMillis();
            int[] idx = CatStore.query(c, b);
            if (idx == null) { json(out, r, 400, err("bad request")); return; }
            final OutputStream bo = new BufferedOutputStream(out, 65536 + 16);
            r.sent = true;
            bo.write(chunkedHead(r, 200, "application/json; charset=utf-8"));
            chunk(bo, CatStore.head(c));
            int sent = CatStore.send(c, idx, part -> chunk(bo, part));
            chunk(bo, "]}");
            bo.write("0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            bo.flush();
            log("catalog store " + b.optString("op") + ": " + sent + " rows in " + (System.currentTimeMillis() - t0) + " ms");
            return;
        }
        if (p.equals("/epg") && post) {
            JSONObject b = parse(r.body);
            if (b == null || !b.optString("url").matches("(?i)^https?://.*")) { json(out, r, 400, err("bad request")); return; }
            learnUa(b);
            Epg e;
            long now = System.currentTimeMillis();
            long from = b.optLong("from", now - 3 * 3600 * 1000L), to = b.optLong("to", now + 24 * 3600 * 1000L);
            // wide: these very hours (days chosen in Settings > TV Guide); without it, the copy as it is (a match far away reads nothing again)
            boolean wide = b.optInt("wide") == 1;
            try { e = loadXmltv(b.getString("url"), wide ? from : Long.MAX_VALUE, wide ? to : 0); } catch (Exception x) { json(out, r, 502, err(x.getMessage())); return; }
            /* (2.0.3) plots and pictures only for the programmes starting before descUntil: a big guide's answer for thousands of
               channels was tens of MB, all read at once by the page (a Fire TV Stick with 0.9 GB closed while reading it) */
            long descUntil = b.optLong("descUntil", Long.MAX_VALUE);
            StringBuilder sb = new StringBuilder("{\"v\":2,\"chans\":{");
            JSONArray want = b.optJSONArray("ids");
            List<String> ids = new ArrayList<>();
            if (want != null) for (int i = 0; i < want.length(); i++) ids.add(want.optString(i)); else ids.addAll(e.chans.keySet());
            boolean first = true;
            for (String id : ids) {
                List<Prog> list = e.chans.get(id);
                if (list == null) continue;
                if (!first) sb.append(','); first = false;
                sb.append(JSONObject.quote(id)).append(':');
                progs(sb, list, from, to, descUntil);
            }
            sb.append("},\"names\":");
            if (b.optBoolean("names")) sb.append(new JSONObject(e.names)); else sb.append("{}");
            sb.append(",\"total\":").append(e.count).append('}');
            json(out, r, 200, sb.toString());
            return;
        }
        if (p.equals("/epg/match") && post) {
            JSONObject b = parse(r.body);
            if (b == null || !b.optString("url").matches("(?i)^https?://.*") || b.optJSONArray("names") == null) { json(out, r, 400, err("bad request")); return; }
            learnUa(b);
            long now = System.currentTimeMillis();
            try {
                String res = matchXmltv(b.getString("url"), b.getJSONArray("names"), b.optLong("from", now - 4 * 3600 * 1000L), b.optLong("to", now + 26 * 3600 * 1000L));
                json(out, r, 200, "{\"chans\":" + res + "}");
            } catch (Exception x) { json(out, r, 502, err(x.getMessage())); }
            return;
        }
        if (p.equals("/imdb") && post) {
            JSONObject b = parse(r.body);
            JSONArray ids = b == null ? null : b.optJSONArray("ids");
            if (ids == null || ids.length() == 0) { json(out, r, 400, err("bad request")); return; }
            Imdb tab;
            try { tab = loadImdb(); } catch (Exception x) { json(out, r, 502, err(x.getMessage())); return; }
            StringBuilder sb = new StringBuilder("{\"ratings\":{");
            boolean first = true;
            for (int i = 0; i < Math.min(2000, ids.length()); i++) {
                String id = ids.optString(i);
                double v = tab.find(id);
                if (v <= 0) continue;
                if (!first) sb.append(','); first = false;
                sb.append(JSONObject.quote(id)).append(':').append(v);
            }
            sb.append("},\"at\":").append(tab.at).append('}');
            json(out, r, 200, sb.toString());
            return;
        }
        json(out, r, 404, err("not found"));
    }

    private static JSONObject parse(byte[] body) { try { return new JSONObject(new String(body, StandardCharsets.UTF_8)); } catch (Exception e) { return null; } }
    private static String cut(String s, int n) { s = s == null ? "" : s; return s.length() > n ? s.substring(0, n) : s; }

    /* ---------- the phone page (assets/helper, made from service.js by tools/make-android.py) ---------- */
    private boolean sessionOk(String k) {
        synchronized (lock) { return sessionToken != null && k != null && k.equals(sessionToken) && System.currentTimeMillis() - sessionAt < SESSION_MS; }
    }
    private void wrongCode() {
        synchronized (lock) { if (sessionToken != null && ++wrong >= 20) { log("too many wrong phone codes: session closed"); sessionToken = null; pending.clear(); } }
    }
    /* ---------- (2.0, #80) Recordings: a channel written to a USB drive (Android sees it as removable storage; none:
       the app's own storage), in "APL TV Recordings" (rec.json + one .ts each), as service.js does on the TVs. Android
       gives each app its own folder on a USB drive without asking (Android/data/<app>/files): the files stay there
       while APL TV is installed. The app must stay open while it records (Android may stop it in the background). */
    private final Object recLock = new Object();
    private final java.util.HashMap<String, RecJob> recLive = new java.util.HashMap<>();
    private final java.util.HashMap<String, java.util.concurrent.ScheduledFuture<?>> recTimers = new java.util.HashMap<>();
    private final java.util.concurrent.ScheduledExecutorService recClock = Executors.newSingleThreadScheduledExecutor();
    private JSONArray recList = null;
    private File recDirNow = null;
    private boolean recUsb = false;
    private static final class RecJob {
        JSONObject r; volatile boolean stopped; volatile Got got; java.io.FileOutputStream f;
        boolean alt;                                   // (2.4) the panel refused its .ts: its HLS address
        java.io.RandomAccessFile raf; long size;       // (2.4) the HLS recorder writes at known places (a cut piece taken off)
        volatile Hls hls;
        TsRec shift; ByteArrayOutputStream hold;       // (2.5.6) not a recording: a channel kept by the timeshift, a piece at a time
    }
    private File recDir() {
        File usb = null, own = null;
        try {
            File[] dirs = ctx.getExternalFilesDirs(null);
            for (File d : dirs) {
                if (d == null) continue;
                boolean removable = false;
                try { removable = android.os.Environment.isExternalStorageRemovable(d); } catch (Exception e) {}
                if (removable && usb == null) usb = d;
                else if (own == null) own = d;
            }
        } catch (Exception e) {}
        File base = usb != null ? usb : own != null ? own : ctx.getFilesDir();
        File d = new File(base, "APL TV Recordings");
        if (!d.exists()) d.mkdirs();
        recUsb = usb != null;
        return d.isDirectory() && d.canWrite() ? d : null;
    }
    private void recLoad() {
        synchronized (recLock) {
            File d = recDir();
            if (recList != null && d != null && d.equals(recDirNow)) return;
            recDirNow = d; recList = new JSONArray();
            if (d == null) return;
            try (InputStream in = new java.io.FileInputStream(new File(d, "rec.json"))) {
                JSONObject o = new JSONObject(new String(readAll(in), StandardCharsets.UTF_8));
                JSONArray a = o.optJSONArray("list");
                if (a != null) recList = a;
            } catch (Exception e) {}
            long now = System.currentTimeMillis();
            for (int i = 0; i < recList.length(); i++) {
                JSONObject r = recList.optJSONObject(i);
                if (r == null) continue;
                String st = r.optString("state");
                try {
                    // the app stopped meanwhile: what the file holds is the recording
                    if (st.equals("recording") && !recLive.containsKey(r.optString("id"))) { r.put("bytes", new File(d, r.optString("id") + "." + r.optString("ext", "ts")).length()); r.put("state", r.optLong("bytes") > 0 ? "done" : "failed"); }
                    if (st.equals("scheduled")) recSchedule(r, now);
                } catch (Exception e) {}
            }
            recSave();
        }
    }
    private void recSave() {
        if (recDirNow == null || recList == null) return;
        try (java.io.FileOutputStream f = new java.io.FileOutputStream(new File(recDirNow, "rec.json"))) {
            JSONObject o = new JSONObject(); o.put("v", 1); o.put("list", recList);
            f.write(o.toString().getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) { log("recordings: " + e.getMessage()); }
    }
    private JSONObject recFind(String id) {
        if (recList == null || id == null) return null;
        for (int i = 0; i < recList.length(); i++) { JSONObject r = recList.optJSONObject(i); if (r != null && id.equals(r.optString("id"))) return r; }
        return null;
    }
    private File recFile(JSONObject r) { return new File(recDirNow, r.optString("id") + "." + r.optString("ext", "ts")); }      // (2.4) .mp4: fMP4
    private void recSchedule(final JSONObject r, long now) throws Exception {
        if (r.optLong("end") <= now) { r.put("state", "failed"); r.put("err", "missed"); return; }
        final String id = r.optString("id");
        java.util.concurrent.ScheduledFuture<?> old = recTimers.remove(id);
        if (old != null) old.cancel(false);
        recTimers.put(id, recClock.schedule(() -> { synchronized (recLock) { recTimers.remove(id); recBegin(r); } }, Math.max(0, r.optLong("start") - now), java.util.concurrent.TimeUnit.MILLISECONDS));
    }
    private void recBegin(final JSONObject r) {
        if (recDirNow == null || "done".equals(r.optString("state")) || r.optBoolean("stopped")) return;
        final RecJob job = new RecJob();
        job.r = r;
        try {
            job.f = new java.io.FileOutputStream(recFile(r), true);
            r.put("state", "recording"); r.put("err", "");
        } catch (Exception e) { try { r.put("state", "failed"); r.put("err", "disk: " + e.getMessage()); } catch (Exception x) {} recSave(); return; }
        final String id = r.optString("id");
        recLive.put(id, job);
        recTimers.put(id, recClock.schedule(() -> recEnd(id, ""), Math.max(1000, r.optLong("end") - System.currentTimeMillis()), java.util.concurrent.TimeUnit.MILLISECONDS));
        recSave();
        log("recording " + id + " (" + r.optString("ch") + ")");
        bg(() -> recRun(job));
    }
    private void recRun(RecJob job) {
        byte[] buf = new byte[65536], rest;
        int retries = 0;
        while (!job.stopped) {
            // (2.4) an HLS address (m3u8) goes to the HLS recorder below; the HLS one an Xtream .ts was made from when the
            // panel refused its .ts (job.alt)
            String target = job.alt ? job.r.optString("alt") : job.r.optString("url");
            if (hlsIs(target)) { hlsRun(job, target, null, null); return; }
            Got g = null;
            try {
                // (2.4) the User-Agent the playlist's server is asked with (Settings, or the one it let in), as the player
                g = get(target, 30000, 0, false, recHeaders(job, null));
                job.got = g;
                if (g.status != 200) throw new IOException("HTTP " + g.status);
                // (2.4) an address that answers an HLS playlist (said by its type, or by its first bytes): recorded as HLS
                if (g.type.toLowerCase(Locale.US).contains("mpegurl")) {
                    String base = g.conn.getURL().toString(), text = new String(readMax(g.in, HLS_MAX_LIST, null), StandardCharsets.UTF_8);
                    g.close(); g = null;
                    hlsRun(job, target, text, base);
                    return;
                }
                boolean synced = false, first = true;
                rest = new byte[0];
                long okSince = System.currentTimeMillis();
                int n;
                while (!job.stopped && (n = g.in.read(buf)) > 0) {
                    if (first) {
                        first = false;
                        if (n >= 7 && new String(buf, 0, 7, StandardCharsets.ISO_8859_1).equals("#EXTM3U")) {
                            String base = g.conn.getURL().toString(), text = new String(readMax(g.in, HLS_MAX_LIST, Arrays.copyOf(buf, n)), StandardCharsets.UTF_8);
                            g.close(); g = null;
                            hlsRun(job, target, text, base);
                            return;
                        }
                    }
                    byte[] c = new byte[rest.length + n];
                    System.arraycopy(rest, 0, c, 0, rest.length);
                    System.arraycopy(buf, 0, c, rest.length, n);
                    int off = 0;
                    if (!synced) {                                         // start on a packet (0x47 every 188 bytes)
                        while (off + 376 < c.length && !(c[off] == 0x47 && c[off + 188] == 0x47 && c[off + 376] == 0x47)) off++;
                        if (off + 376 >= c.length) { rest = c; continue; }
                        synced = true;
                    }
                    int whole = (c.length - off) - ((c.length - off) % 188);
                    rest = java.util.Arrays.copyOfRange(c, off + whole, c.length);
                    if (whole <= 0) continue;
                    synchronized (recLock) {
                        if (job.stopped) break;
                        job.f.write(c, off, whole);
                        job.r.put("bytes", job.r.optLong("bytes") + whole);
                    }
                    if (retries > 0 && System.currentTimeMillis() - okSince > 60000) retries = 0;
                }
                if (job.stopped) break;
                throw new IOException("the channel stopped");
            } catch (Exception e) {
                if (job.stopped) break;
                String why = String.valueOf(e.getMessage());
                try { job.r.put("err", why); } catch (Exception x) {}
                if (job.r.optString("ua").isEmpty() && job.r.optLong("bytes") == 0 && (uaRefused(why) || uaCut(why))) {      // (2.5.6) as tsOther
                    try { job.r.put("ua", VLC_UA); } catch (Exception x) {}
                    log("recording " + job.r.optString("id") + ": " + why + ", asked again as VLC");
                    continue;
                }
                // (2.4) a panel that gives no MPEG-TS: its HLS address, when nothing was written yet and the answer said no
                // (not a busy account: 429, 458)
                if (!job.alt && !job.r.optString("alt").isEmpty() && job.r.optLong("bytes") == 0 && why.matches("HTTP 4\\d\\d") && !why.matches("HTTP 4(29|58)")) {
                    job.alt = true;
                    log("recording " + job.r.optString("id") + ": " + why + " for MPEG-TS, recorded from its HLS address");
                    continue;
                }
                long wait = ++retries > 10 ? 30000 : 5000;
                if (retries == 1 || retries % 10 == 0) log("recording " + job.r.optString("id") + ": " + e.getMessage() + ", again in " + wait / 1000 + " s");
                try { Thread.sleep(wait); } catch (InterruptedException x) { return; }
            } finally { if (g != null) g.close(); }
        }
    }
    // (2.4) a recording's own headers: the playlist's User-Agent; a piece's range, as it is (no gzip: the range counts bytes)
    private static Map<String, String> recHeaders(RecJob job, String range) {
        Map<String, String> h = new HashMap<>();
        if (!job.r.optString("ua").isEmpty()) h.put("User-Agent", job.r.optString("ua"));
        h.put("Accept-Encoding", "identity");
        if (range != null) h.put("Range", range);
        return h;
    }
    private static byte[] readMax(InputStream in, int max, byte[] first) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        if (first != null) b.write(first);
        byte[] buf = new byte[65536]; int n;
        while ((n = in.read(buf)) > 0) { b.write(buf, 0, n); if (b.size() > max) throw new IOException("too big"); }
        return b.toByteArray();
    }

    /* ---------- (2.4) HLS channels recorded too (service.js does the same on the TVs and computers) ----------
       A user's channels all came in HLS (m3u8): Record said "not possible". Here the playlist is read (a master: its best
       picture up to 1080p, the same one at each reading), then again every target duration, and each new piece is
       written once, in the order of its sequence number: MPEG-TS pieces to the .ts, fMP4 pieces (EXT-X-MAP) after their
       init, written once, to an .mp4 (their times moved to start at 0). AES-128 pieces are decrypted with their key. DRM
       (SAMPLE-AES, a key system), a key that can't be read, a sound sent apart from the picture: stopped, with a word the
       app shows (recordings.js errText). One piece at a time, written as it comes. */
    private static final int HLS_EDGE = 3, HLS_MAX_LIST = 4 * 1024 * 1024, HLS_MAX_H = 1080, HLS_IDX = 65536;
    private static final class HlsEnd extends Exception { final String code; HlsEnd(String why, String code) { super(why); this.code = code; } }
    private static final class HlsHttp extends IOException { final int status; HlsHttp(int s) { super("HTTP " + s); status = s; } }
    private static final class HKey { String m, uri, iv; }
    private static final class HMap { String uri; long[] range; HKey key; }
    private static final class HSeg { long seq; String uri; HKey key; HMap map; boolean disc; long[] range; double dur; long pdt, d; }
    private static final class HVar { long bw; int h; String uri, audio; Map<String, String> inf; }
    private static final class HList {
        boolean master, end; double target; long dseq;
        List<HVar> vars = new ArrayList<>(); List<String[]> media = new ArrayList<>(); List<HSeg> segs = new ArrayList<>();
    }
    private static final class Hls {
        String list, media, lastUri = "", kind = "", mapId = ""; byte[] mapBuf; long[] want; long next = -1;
        int fails, mediaFails, ok, missed, restarts, runFails; boolean apart, probed; double origin = Double.NaN;
        List<String[]> snd; Map<String, String> inf;                                             // (2.5.7) for the timeshift (rawRun)
        Map<Long, Long> scales = new HashMap<>(); Map<String, byte[]> keys = new HashMap<>();
        long refId, idxAt = -1, idxTime, pieceMoof = -1; Long pieceT; List<Object[]> frags;      // the fMP4 index (hlsIndex)
        long tsMax = -1, tsOff, pcrLast = -1; boolean tsSeen, tsDisc;                         // times moved on (tsShift)
        boolean firstMoof, pieceDisc; double nextT = Double.NaN, pieceStart = Double.NaN, td;      // (mp4Moof)
    }
    static boolean hlsIs(String u) {
        String s = u == null ? "" : u.toLowerCase(Locale.US), p = s.split("#")[0];
        return p.matches("(?s).*\\.m3u8(\\?.*)?$") || s.matches("(?s).*[?&](format|output|type)=m3u8.*");
    }
    private static Map<String, String> hlsAttrs(String s) {
        Map<String, String> o = new HashMap<>();
        Matcher m = Pattern.compile("([A-Z0-9-]+)=(\"[^\"]*\"|[^,]*)").matcher(s);
        while (m.find()) { String v = m.group(2); o.put(m.group(1), v.startsWith("\"") && v.length() >= 2 ? v.substring(1, v.length() - 1) : v); }
        return o;
    }
    private static String attr(Map<String, String> a, String k, String def) { String v = a.get(k); return v != null ? v : def; }
    private static long[] hlsRange(String v, long after) {
        Matcher m = Pattern.compile("^(\\d+)(?:@(\\d+))?").matcher(v == null ? "" : v.trim());
        return m.find() ? new long[] { Long.parseLong(m.group(1)), m.group(2) != null ? Long.parseLong(m.group(2)) : after } : null;
    }
    private static String abs(String base, String u) { try { return new URL(new URL(base), u).toString(); } catch (Exception e) { return ""; } }
    // EXT-X-PROGRAM-DATE-TIME in ms (2026-12-24T07:10:00.123Z, or +01:00, +0100); 0 when it can't be read
    static long hlsTime(String v) {
        Matcher m = Pattern.compile("^(\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d)(?:[.,](\\d+))?(Z|[+-]\\d\\d:?\\d\\d)?$").matcher(v);
        if (!m.find()) return 0;
        try {
            java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssZ", Locale.US);
            String z = m.group(3) == null || m.group(3).equals("Z") ? "+0000" : m.group(3).replace(":", "");
            return f.parse(m.group(1) + z).getTime() + (m.group(2) == null ? 0 : Math.round(Double.parseDouble("0." + m.group(2)) * 1000));
        } catch (Exception e) { return 0; }
    }
    // a playlist read: a master (vars, media: type, group, address, language, name, default) or a media one (target, segs, end); null when it is not one
    static HList hlsParse(String text, String base) {
        String[] lines = text.replace("\uFEFF", "").split("\r?\n");
        if (lines.length == 0 || !lines[0].trim().startsWith("#EXTM3U")) return null;
        HList p = new HList();
        long seq = 0; HKey key = null; HMap map = null; boolean disc = false; long[] range = null; Map<String, String> inf = null; double dur = 0; long pdt = 0;
        Map<String, Long> ends = new HashMap<>();
        for (int i = 1; i < lines.length; i++) {
            String t = lines[i].trim();
            if (t.isEmpty()) continue;
            if (!t.startsWith("#")) {
                String u = abs(base, t);
                if (u.isEmpty()) continue;
                if (inf != null) {
                    HVar v = new HVar();
                    try { v.bw = Long.parseLong(attr(inf, "BANDWIDTH", "0").trim()); } catch (Exception e) {}
                    Matcher r = Pattern.compile("x(\\d+)").matcher(attr(inf, "RESOLUTION", ""));
                    if (r.find()) v.h = Integer.parseInt(r.group(1));
                    v.uri = u; v.audio = attr(inf, "AUDIO", ""); v.inf = inf;
                    p.vars.add(v); inf = null;
                    continue;
                }
                if (range != null && range[1] < 0) range[1] = ends.containsKey(u) ? ends.get(u) : 0;
                if (range != null) ends.put(u, range[1] + range[0]);
                HSeg s = new HSeg();
                s.seq = seq++; s.uri = u; s.key = key; s.map = map; s.disc = disc; s.range = range; s.dur = dur; s.pdt = pdt;
                if (pdt > 0) pdt += Math.round(dur * 1000);
                p.segs.add(s);
                disc = false; range = null; dur = 0;
                continue;
            }
            int c = t.indexOf(':');
            String tag = (c < 0 ? t : t.substring(0, c)).toUpperCase(Locale.US), v = c < 0 ? "" : t.substring(c + 1);
            Map<String, String> a;
            switch (tag) {
                case "#EXT-X-STREAM-INF": p.master = true; inf = hlsAttrs(v); break;
                case "#EXT-X-MEDIA": a = hlsAttrs(v); p.media.add(new String[] { attr(a, "TYPE", ""), attr(a, "GROUP-ID", ""), a.containsKey("URI") ? abs(base, a.get("URI")) : "",
                    attr(a, "LANGUAGE", ""), attr(a, "NAME", ""), attr(a, "DEFAULT", "") }); break;
                case "#EXT-X-TARGETDURATION": try { p.target = Double.parseDouble(v.trim()); } catch (Exception e) {} break;
                case "#EXTINF": try { dur = Double.parseDouble(v.split(",")[0].trim()); } catch (Exception e) { dur = 0; } break;
                case "#EXT-X-MEDIA-SEQUENCE": try { seq = Long.parseLong(v.trim()); } catch (Exception e) {} break;
                case "#EXT-X-DISCONTINUITY": disc = true; pdt = 0; break;
                case "#EXT-X-DISCONTINUITY-SEQUENCE": try { p.dseq = Long.parseLong(v.trim()); } catch (Exception e) {} break;
                case "#EXT-X-PROGRAM-DATE-TIME": pdt = hlsTime(v.trim()); break;
                case "#EXT-X-BYTERANGE": range = hlsRange(v, -1); break;
                case "#EXT-X-ENDLIST": p.end = true; break;
                case "#EXT-X-KEY": {
                    a = hlsAttrs(v);
                    String method = attr(a, "METHOD", "NONE").toUpperCase(Locale.US), fmt = attr(a, "KEYFORMAT", "identity").toLowerCase(Locale.US);
                    // AES-128 with its key at an address: decrypted here; anything else (SAMPLE-AES, a DRM's key system): DRM
                    if (method.equals("NONE")) key = null;
                    else {
                        key = new HKey();
                        key.m = method.equals("AES-128") && fmt.equals("identity") && a.containsKey("URI") ? "AES-128" : "DRM";
                        key.uri = a.containsKey("URI") ? abs(base, a.get("URI")) : ""; key.iv = attr(a, "IV", "");
                    }
                    break;
                }
                case "#EXT-X-MAP": {
                    a = hlsAttrs(v);
                    if (!a.containsKey("URI")) { map = null; break; }
                    map = new HMap(); map.uri = abs(base, a.get("URI")); map.range = a.containsKey("BYTERANGE") ? hlsRange(a.get("BYTERANGE"), 0) : null; map.key = key;
                    break;
                }
                default: break;
            }
        }
        return p;
    }
    // the picture to record: the best up to 1080p (the smallest above when there is none), the same one at each reading
    static HVar hlsPick(List<HVar> vars, long[] want, int most) {
        if (want != null) for (HVar v : vars) if (v.bw == want[0] && v.h == want[1]) return v;
        List<HVar> ok = new ArrayList<>();
        for (HVar v : vars) if (v.h == 0 || v.h <= most) ok.add(v);
        HVar best = null;
        for (HVar v : ok.isEmpty() ? vars : ok) {
            if (best == null || (!ok.isEmpty() ? v.bw > best.bw : v.h < best.h || (v.h == best.h && v.bw > best.bw))) best = v;
        }
        return best;
    }
    // a piece's IV: given by the key, or its sequence number (RFC 8216, 5.2)
    private static byte[] hlsIv(HKey k, long seq) {
        byte[] iv = new byte[16];
        String h = k.iv == null ? "" : k.iv.replaceFirst("^0[xX]", "");
        if (h.matches("[0-9a-fA-F]{1,32}")) {
            StringBuilder z = new StringBuilder(h);
            while (z.length() < 32) z.insert(0, '0');
            for (int i = 0; i < 16; i++) iv[i] = (byte) Integer.parseInt(z.substring(2 * i, 2 * i + 2), 16);
            return iv;
        }
        for (int i = 0; i < 8; i++) iv[15 - i] = (byte) (seq >>> (8 * i));
        return iv;
    }
    /* The stream types an MPEG-TS piece's PMT lists (null: not found in these bytes). A master that sends its sound apart
       (EXT-X-MEDIA with an address) may still put it in the picture's pieces: only those without any are refused */
    static List<Integer> tsTypes(byte[] b, int len) {
        int pmt = -1;
        for (int i = 0; i + 188 <= len; i += 188) {
            if ((b[i] & 255) != 0x47 || (b[i + 1] & 0x40) == 0) continue;
            int pid = ((b[i + 1] & 0x1f) << 8) | (b[i + 2] & 255), o = i + 4;
            if ((b[i + 3] & 0x20) != 0) o += 1 + (b[i + 4] & 255);
            if (o >= i + 188) continue;
            o += 1 + (b[o] & 255);
            if (o + 12 > i + 188) continue;
            int end = Math.min(o + 3 + (((b[o + 1] & 0x0f) << 8) | (b[o + 2] & 255)) - 4, i + 188);
            if (pid == 0 && pmt < 0) {
                for (int k = o + 8; k + 4 <= end; k += 4) if ((((b[k] & 255) << 8) | (b[k + 1] & 255)) != 0) { pmt = ((b[k + 2] & 0x1f) << 8) | (b[k + 3] & 255); break; }
            } else if (pid == pmt) {
                List<Integer> types = new ArrayList<>();
                for (int j = o + 12 + (((b[o + 10] & 0x0f) << 8) | (b[o + 11] & 255)); j + 5 <= end; j += 5 + (((b[j + 3] & 0x0f) << 8) | (b[j + 4] & 255))) types.add(b[j] & 255);
                return types;
            }
        }
        return null;
    }
    static boolean tsHasSound(List<Integer> types) {
        if (types == null) return true;
        for (int t : types) if (t == 0x03 || t == 0x04 || t == 0x06 || t == 0x0f || t == 0x11 || t == 0x1c || (t >= 0x81 && t <= 0x87) || t == 0x8a) return true;
        return false;
    }
    /* fMP4 pieces keep the stream's own clock (a channel on air for hours: its first piece at 48 s, or at 5 h): each
       fragment's time (tfdt) is moved so the recording starts at 0, as an .mp4 player expects. One origin for every track
       (their own timescales, from the init), so they stay in sync */
    private interface Box { void on(String type, int start, int end); }
    private static long u32(byte[] b, int i) { return ((b[i] & 255L) << 24) | ((b[i + 1] & 255L) << 16) | ((b[i + 2] & 255L) << 8) | (b[i + 3] & 255L); }
    private static void put32(byte[] b, int i, long v) { b[i] = (byte) (v >>> 24); b[i + 1] = (byte) (v >>> 16); b[i + 2] = (byte) (v >>> 8); b[i + 3] = (byte) v; }
    private static void mp4Boxes(byte[] b, int s, int e, Box fn) {
        while (s + 8 <= e) {
            long size = u32(b, s); int hl = 8;
            String type = new String(b, s + 4, 4, StandardCharsets.ISO_8859_1);
            if (size == 1) { if (s + 16 > e) return; size = (u32(b, s + 8) << 32) | u32(b, s + 12); hl = 16; }
            else if (size == 0) size = e - s;
            if (size < hl || s + size > e) return;
            fn.on(type, s + hl, (int) (s + size));
            s += (int) size;
        }
    }
    // track_ID: timescale, from the init's moov (tkhd, mdhd); ref[0]: the picture's track (hdlr vide), else the first one
    static Map<Long, Long> mp4Scales(byte[] init, long[] ref) {
        Map<Long, Long> out = new HashMap<>();
        boolean[] vided = { false };
        mp4Boxes(init, 0, init.length, (t, s, e) -> {
            if (!t.equals("moov")) return;
            mp4Boxes(init, s, e, (t2, s2, e2) -> {
                if (!t2.equals("trak")) return;
                long[] idSc = new long[3];
                mp4Boxes(init, s2, e2, (t3, s3, e3) -> {
                    if (t3.equals("tkhd")) idSc[0] = u32(init, s3 + (init[s3] == 1 ? 20 : 12));
                    else if (t3.equals("mdia")) mp4Boxes(init, s3, e3, (t4, s4, e4) -> {
                        if (t4.equals("mdhd")) idSc[1] = u32(init, s4 + (init[s4] == 1 ? 20 : 12));
                        else if (t4.equals("hdlr") && s4 + 12 <= e4) idSc[2] = new String(init, s4 + 8, 4, StandardCharsets.ISO_8859_1).equals("vide") ? 1 : 0;
                    });
                });
                if (idSc[0] != 0 && idSc[1] != 0) {
                    out.put(idSc[0], idSc[1]);
                    if (ref[0] == 0 || (idSc[2] == 1 && !vided[0])) { ref[0] = idSc[0]; vided[0] = idSc[2] == 1; }
                }
            });
        });
        return out;
    }
    private static void mp4Moof(Hls h, byte[] b) {
        List<long[]> trafs = new ArrayList<>();          // { tfdt's place, version 1, timescale, time }
        mp4Boxes(b, 8, b.length, (t, s, e) -> {
            if (!t.equals("traf")) return;
            long[] x = { -1, 0, 90000, 0, 0 }, id = { 0 };
            mp4Boxes(b, s, e, (t2, s2, e2) -> { if (t2.equals("tfhd")) id[0] = u32(b, s2 + 4); else if (t2.equals("tfdt")) x[0] = s2; });
            if (x[0] < 0) return;
            int at = (int) x[0];
            x[1] = b[at] == 1 ? 1 : 0;
            Long sc = h.scales.get(id[0]);
            x[2] = sc != null && sc > 0 ? sc : 90000;
            x[3] = x[1] == 1 ? (u32(b, at + 4) << 32) | u32(b, at + 8) : u32(b, at + 4);
            x[4] = id[0];
            trafs.add(x);
        });
        // a piece's first moof: at a discontinuity, or a jump of more than 10 s, its times go on from the last piece's end
        if (h.firstMoof && !trafs.isEmpty()) {
            double t = Double.MAX_VALUE;
            for (long[] x : trafs) t = Math.min(t, x[3] / (double) x[2]);
            h.firstMoof = false;
            if (Double.isNaN(h.origin)) h.origin = t;
            else if (!Double.isNaN(h.nextT) && (h.pieceDisc || Math.abs(t - h.origin - h.nextT) > 10)) h.origin = t - h.nextT;
            h.pieceStart = t - h.origin;
        }
        for (long[] x : trafs) {
            long n = Math.max(0, Math.round(x[3] - h.origin * x[2]));
            if (h.pieceT == null && x[4] == h.refId) h.pieceT = n;
            int at = (int) x[0];
            if (x[1] == 1) { put32(b, at + 4, n >>> 32); put32(b, at + 8, n & 0xffffffffL); } else put32(b, at + 4, n & 0xffffffffL);
        }
    }
    private void recWrite(RecJob job, byte[] b, int off, int len) throws HlsEnd {
        if (len <= 0) return;
        if (job.shift != null) { if (!job.stopped) { job.hold.write(b, off, len); job.size += len; } return; }
        synchronized (recLock) {
            if (job.stopped) return;
            try { job.raf.seek(job.size); job.raf.write(b, off, len); }
            catch (IOException e) { throw new HlsEnd(String.valueOf(e.getMessage()), "disk: " + e.getMessage()); }
            job.size += len;
            try { job.r.put("bytes", job.r.optLong("bytes") + len); } catch (Exception ignored) {}
        }
    }
    // a piece's boxes as they come: a moof held whole to move its times, the rest written on; its sidx left out (it
    // tells a player the times and sizes of that piece alone: ExoPlayer took the first one for the whole file)
    private final class Mp4Piece {
        final RecJob job; final Hls h; byte[] head = new byte[0], box = null; int boxFill = 0; long left = 0; boolean skip = false;
        Mp4Piece(RecJob job, Hls h) { this.job = job; this.h = h; }
        void feed(byte[] c, int off, int len) throws HlsEnd {
            while (len > 0) {
                if (left > 0) { int n = (int) Math.min(left, len); if (!skip) recWrite(job, c, off, n); left -= n; off += n; len -= n; continue; }
                if (box != null) {
                    int n = Math.min(box.length - boxFill, len);
                    System.arraycopy(c, off, box, boxFill, n); boxFill += n; off += n; len -= n;
                    if (boxFill == box.length) { mp4Moof(h, box); recWrite(job, box, 0, box.length); box = null; }
                    continue;
                }
                // a box's header: 8 bytes (16 with a 64-bit size), gathered across chunks
                int take = Math.min(len, 16 - head.length);
                byte[] hd = new byte[head.length + take];
                System.arraycopy(head, 0, hd, 0, head.length); System.arraycopy(c, off, hd, head.length, take);
                off += take; len -= take;
                if (hd.length < 8 || (u32(hd, 0) == 1 && hd.length < 16)) { head = hd; continue; }
                head = new byte[0];
                long size = u32(hd, 0); int hl = 8;
                String type = new String(hd, 4, 4, StandardCharsets.ISO_8859_1);
                if (size == 1) { size = (u32(hd, 8) << 32) | u32(hd, 12); hl = 16; }
                skip = type.equals("sidx");
                if (type.equals("moof") && h.pieceMoof < 0) h.pieceMoof = job.size;      // where the index points
                if (size == 0) size = Long.MAX_VALUE;
                else if (size < hl) throw new HlsEnd("not fMP4", "format");
                if (type.equals("moof") && size <= 4194304) {
                    box = new byte[(int) size];
                    boxFill = (int) Math.min(hd.length, size);
                    System.arraycopy(hd, 0, box, 0, boxFill);
                    // more header bytes taken than the box holds: they belong to the next one
                    if (boxFill < hd.length) { int back = hd.length - boxFill; off -= back; len += back; }
                    if (boxFill == box.length) { mp4Moof(h, box); recWrite(job, box, 0, box.length); box = null; }
                } else {
                    left = size;
                    int n = (int) Math.min(left, hd.length);
                    if (!skip) recWrite(job, hd, 0, n);
                    left -= n;
                    if (n < hd.length) { int back = hd.length - n; off -= back; len += back; }
                }
            }
        }
    }
    // (2.4) an fMP4 recording is an .mp4: the file changes name while nothing is in it yet
    private boolean recExt(RecJob job, String ext) {
        if (job.shift != null) return ext.equals("ts");                // the timeshift is one MPEG-TS stream
        synchronized (recLock) {
            if (job.stopped) return false;
            if (job.r.optString("ext", "ts").equals(ext)) return true;
            if (job.r.optLong("bytes") > 0) return false;
            try { if (job.raf != null) job.raf.close(); } catch (IOException ignored) {}
            recFile(job.r).delete();
            try {
                if (ext.equals("ts")) job.r.remove("ext"); else job.r.put("ext", ext);
                job.raf = new java.io.RandomAccessFile(recFile(job.r), "rw"); job.size = 0;
            } catch (Exception e) { return false; }
            recSave();
            return true;
        }
    }
    private Got hlsGet(RecJob job, String url, long[] range) throws IOException {
        Got g = get(url, 30000, 0, false, recHeaders(job, range != null ? "bytes=" + range[1] + "-" + (range[1] + range[0] - 1) : null));
        job.got = g;
        if (g.status != 200 && g.status != 206) { g.close(); throw new HlsHttp(g.status); }
        return g;
    }
    // a playlist, a key or an init piece: whole, max bytes at most; out[0]: the address it came from
    private byte[] hlsSmall(RecJob job, String url, long[] range, int max, String[] out) throws IOException {
        Got g = hlsGet(job, url, range);
        try {
            if (out != null) out[0] = g.conn.getURL().toString();
            byte[] b = readMax(g.in, max, null);
            String cl = g.conn.getContentEncoding() == null ? g.conn.getHeaderField("Content-Length") : null;
            long want = -1;
            try { if (cl != null) want = Long.parseLong(cl.trim()); } catch (NumberFormatException ignored) {}
            if (want >= 0 && b.length < want) throw new IOException("cut");
            return b;
        } finally { g.close(); }
    }
    private boolean hlsSleep(RecJob job, long ms) {
        long until = System.currentTimeMillis() + Math.max(0, ms);
        while (!job.stopped && System.currentTimeMillis() < until) { try { Thread.sleep(Math.max(1, Math.min(250, until - System.currentTimeMillis()))); } catch (InterruptedException e) { return false; } }
        return !job.stopped;
    }
    private void hlsRun(RecJob job, String list, String text, String base) {
        String id = job.r.optString("id");
        synchronized (recLock) {
            if (job.stopped) return;
            if (job.hls == null) {
                if (job.shift == null) {
                    try { job.f.close(); } catch (IOException ignored) {}
                    try { job.raf = new java.io.RandomAccessFile(recFile(job.r), "rw"); job.size = job.raf.length(); }
                    catch (IOException e) { job.raf = null; }
                }
                job.hls = new Hls();
                log("recording " + id + ": HLS");
            }
        }
        if (job.raf == null && job.shift == null) { recEnd(id, "disk"); return; }
        Hls h = job.hls;
        h.list = list;
        long t0 = System.currentTimeMillis();
        int masters = 0;
        while (!job.stopped) {
            String url = h.media != null ? h.media : h.list;
            if (text == null) {
                t0 = System.currentTimeMillis();
                try { String[] fin = new String[1]; text = new String(hlsSmall(job, url, null, HLS_MAX_LIST, fin), StandardCharsets.UTF_8); base = fin[0]; }
                catch (Exception e) {
                    if (job.stopped) return;
                    // the picture's own address may have expired (a token in it): the master again after 3 tries
                    if (h.media != null && ++h.mediaFails >= 3) { h.media = null; h.mediaFails = 0; }
                    if (!hlsLater(job, h, String.valueOf(e.getMessage()))) return;
                    continue;
                }
            }
            HList p = hlsParse(text, base);
            text = null;
            if (p == null) { if (!hlsLater(job, h, "not a playlist")) return; continue; }
            if (p.master) {
                HVar v = hlsPick(p.vars, h.want, job.shift != null ? 2160 : HLS_MAX_H);
                if (v == null || ++masters > 3) { masters = 0; if (!hlsLater(job, h, v == null ? "no picture in the playlist" : "a master playlist in a loop")) return; continue; }
                if (h.want == null) log("recording " + id + ": " + p.vars.size() + " pictures, " + (v.h > 0 ? v.h + "p at " : "") + (v.bw / 1000) + " kb/s chosen");
                h.want = new long[] { v.bw, v.h };
                // its sound apart: every rendition of its group has its own address (none in the picture's pieces, RFC 8216 4.3.4.1)
                int n = 0, withUri = 0;
                for (String[] m : p.media) if (m[0].equalsIgnoreCase("AUDIO") && m[1].equals(v.audio)) { n++; if (!m[2].isEmpty()) withUri++; }
                h.apart = !v.audio.isEmpty() && n > 0 && withUri == n;
                h.inf = v.inf; h.snd = null;
                if (h.apart) { h.snd = new ArrayList<>(); for (String[] m : p.media) if (m[0].equalsIgnoreCase("AUDIO") && m[1].equals(v.audio)) h.snd.add(m); }
                h.media = v.uri;
                continue;
            }
            masters = 0;
            h.fails = 0; h.mediaFails = 0; h.td = p.target;
            /* (2.5.7) a panel that sends the player on to an address made for it (a token, a session): that one is read again,
               as players do. Asked at the first one each time, a provider counted a new viewer at every reading */
            if (h.media == null && base != null && !base.equals(h.list)) h.media = base;
            List<HSeg> segs = p.segs;
            long td = (long) (Math.max(1, Math.min(30, p.target > 0 ? p.target : 6)) * 1000);
            if (segs.isEmpty()) { if (!hlsSleep(job, td / 2)) return; continue; }
            for (HSeg s : segs) if (s.key != null && s.key.m.equals("DRM")) { hlsStop(job, "drm"); return; }
            String kind = segs.get(segs.size() - 1).map != null ? "mp4" : "ts";
            if (!kind.equals(h.kind)) {
                if (!recExt(job, kind)) { if (!job.stopped) hlsStop(job, h.kind.isEmpty() && job.shift == null ? "disk" : "format"); return; }
                h.kind = kind; h.mapId = ""; h.mapBuf = null;
                if (kind.equals("mp4") && h.apart) { hlsStop(job, "audio"); return; }
            }
            int from = 0;
            long first = segs.get(0).seq, last = segs.get(segs.size() - 1).seq;
            if (h.next < 0) from = Math.max(0, segs.size() - HLS_EDGE);                 // the live edge, as players start
            else if (last < h.next - 1) {
                // the numbers went back: the stream started again (from 0, or another server). After the last piece
                // written when it is still listed, else at the live edge
                from = -1;
                for (int i = segs.size() - 1; i >= 0 && from < 0; i--) if (segs.get(i).uri.equals(h.lastUri)) from = i + 1;
                if (from < 0) from = Math.max(0, segs.size() - HLS_EDGE);
                h.restarts++;
                log("recording " + id + ": the HLS stream started again (piece " + first + " after " + (h.next - 1) + ")");
            } else {
                if (first > h.next) { h.missed += (int) (first - h.next); log("recording " + id + ": " + (first - h.next) + " HLS pieces gone before they were read"); }
                while (from < segs.size() && segs.get(from).seq < h.next) from++;
            }
            boolean changed = from < segs.size();
            for (int i = from; i < segs.size() && !job.stopped; i++) {
                HSeg s = segs.get(i);
                Exception err = null;
                for (int tries = 0; ; tries++) {
                    try { hlsSeg(job, h, s); err = null; break; }
                    catch (HlsEnd e) { if (!job.stopped) hlsStop(job, e.code); return; }
                    catch (Exception e) {
                        err = e;
                        if (job.stopped) return;
                        int st = e instanceof HlsHttp ? ((HlsHttp) e).status : 0;
                        // a piece that fails is asked 3 times more (1, 2, 3 s later), then left (its absence noted)
                        if (st == 404 || st == 410 || tries >= (job.shift != null && job.shift.first.getCount() > 0 ? 1 : 3)) break;
                        if (!hlsSleep(job, 1000L * (tries + 1))) return;
                    }
                }
                h.next = s.seq + 1; h.lastUri = s.uri;
                if (err != null) {
                    h.missed++;
                    try { job.r.put("err", String.valueOf(err.getMessage())); } catch (Exception ignored) {}
                    log("recording " + id + ": HLS piece " + s.seq + " left out (" + err.getMessage() + ")");
                    // the network is gone: the playlist again (it waits longer and longer), not each piece of it
                    if (++h.runFails >= 2 && !(err instanceof HlsHttp)) { h.runFails = 0; break; }
                } else { h.ok++; h.runFails = 0; try { job.r.put("err", ""); } catch (Exception ignored) {} }
            }
            if (job.stopped) return;
            // (2.5.6) the timeshift: none of its first pieces could be read, the channel plays without it
            if (job.shift != null && changed && job.shift.first.getCount() > 0) { job.shift.failed = job.r.optString("err", "no piece"); job.stopped = true; return; }
            // the next reading: a target duration after the last one when it brought new pieces, half of it when not (RFC 8216 6.3.4)
            long wait = p.end && !changed ? 10000 : (changed ? td : td / 2) - (System.currentTimeMillis() - t0);
            if (p.end && !changed) try { job.r.put("err", "the channel stopped"); } catch (Exception ignored) {}
            if (!hlsSleep(job, Math.max(500, wait))) return;
        }
    }
    // the playlist could not be read: again in 2, 4, 8, 16, then every 30 s, until the end
    private boolean hlsLater(RecJob job, Hls h, String why) {
        long wait = Math.min(30000, 1000L << Math.min(5, ++h.fails));
        // (2.5.6) the timeshift: at once when nothing came yet, else after about 2 minutes without its playlist
        if (job.shift != null && job.shift.first.getCount() > 0) { job.shift.failed = why; job.stopped = true; return false; }
        if (job.shift != null && h.fails > 7) { tsEnd(job.shift, why); return false; }
        try { job.r.put("err", why); } catch (Exception ignored) {}
        if (h.fails == 1 || h.fails % 10 == 0) log("recording " + job.r.optString("id") + ": " + why + ", the playlist again in " + wait / 1000 + " s");
        return hlsSleep(job, wait);
    }
    // it stops there: a recording ends, a kept channel is let go
    private void hlsStop(RecJob job, String why) { if (job.shift != null) tsEnd(job.shift, why); else recEnd(job.r.optString("id"), why); }
    private void hlsSeg(RecJob job, Hls h, HSeg s) throws Exception {
        if (s.disc && h.ok > 0) log("recording " + job.r.optString("id") + ": HLS discontinuity at piece " + s.seq);
        // fMP4: the init piece first, once; another one later (a new format) can't follow in the same file
        if (s.map != null && h.kind.equals("mp4")) {
            String mid = s.map.uri + "@" + (s.map.range != null ? s.map.range[1] + "+" + s.map.range[0] : "");
            if (!mid.equals(h.mapId)) {
                byte[] b = hlsSmall(job, s.map.uri, s.map.range, 4 * 1024 * 1024, null);
                if (s.map.key != null) {
                    if (s.map.key.m.equals("DRM")) throw new HlsEnd("drm", "drm");
                    b = hlsDecrypt(hlsKey(job, h, s.map.key), hlsIv(s.map.key, s.seq), b);
                }
                if (h.mapBuf != null && !Arrays.equals(b, h.mapBuf)) throw new HlsEnd("another format", "format");
                if (h.mapBuf == null) {
                    if (job.size > 0) throw new HlsEnd("init after pieces", "format");
                    recWrite(job, b, 0, b.length);
                    // room for the index (hlsIndex): a free box until it is written
                    byte[] room = new byte[HLS_IDX];
                    put32(room, 0, HLS_IDX); System.arraycopy("free".getBytes(StandardCharsets.ISO_8859_1), 0, room, 4, 4);
                    recWrite(job, room, 0, room.length);
                    h.idxAt = b.length; h.frags = new ArrayList<>();
                }
                long[] ref = { 0 };
                h.mapId = mid; h.mapBuf = b; h.scales = mp4Scales(b, ref); h.refId = ref[0];
            }
        }
        byte[] key = s.key != null ? hlsKey(job, h, s.key) : null;
        hlsPiece(job, h, s, key);
    }
    // an AES-128 key: 16 bytes, kept while it is used. One the server refuses, or that isn't one: the recording stops
    private byte[] hlsKey(RecJob job, Hls h, HKey k) throws Exception {
        byte[] b = h.keys.get(k.uri);
        if (b != null) return b;
        try { b = hlsSmall(job, k.uri, null, 4096, null); }
        catch (HlsHttp e) { throw new HlsEnd(e.getMessage(), "key"); }
        catch (IOException e) { if ("too big".equals(e.getMessage())) throw new HlsEnd("key too big", "key"); throw e; }
        if (b.length != 16) throw new HlsEnd("key of " + b.length + " bytes", "key");
        if (h.keys.size() >= 8) h.keys.clear();
        h.keys.put(k.uri, b);
        return b;
    }
    private static javax.crypto.Cipher hlsCipher(byte[] key, byte[] iv, boolean padding) throws HlsEnd {
        try {
            javax.crypto.Cipher c = javax.crypto.Cipher.getInstance(padding ? "AES/CBC/PKCS5Padding" : "AES/CBC/NoPadding");
            c.init(javax.crypto.Cipher.DECRYPT_MODE, new javax.crypto.spec.SecretKeySpec(key, "AES"), new javax.crypto.spec.IvParameterSpec(iv));
            return c;
        } catch (Exception e) { throw new HlsEnd(String.valueOf(e.getMessage()), "key"); }
    }
    private static byte[] hlsDecrypt(byte[] key, byte[] iv, byte[] b) throws HlsEnd {
        javax.crypto.Cipher c = hlsCipher(key, iv, true);
        try { return c.doFinal(b); } catch (Exception e) { throw new HlsEnd(String.valueOf(e.getMessage()), "key"); }
    }
    /* A piece, written as it comes (decrypted as it comes). MPEG-TS: from its first packet, whole packets only. Cut on
       the way: what it wrote is taken off the file (asked again, it is written once) */
    private void hlsPiece(RecJob job, Hls h, HSeg s, byte[] key) throws Exception {
        final boolean ts = h.kind.equals("ts");
        final long at = job.size;
        // MPEG-TS: the padding is past its last whole packet and left out with it (a provider's odd padding stops nothing)
        javax.crypto.Cipher dec = key != null ? hlsCipher(key, hlsIv(s.key, s.seq), !ts) : null;
        Mp4Piece boxes = ts ? null : new Mp4Piece(job, h);
        h.pieceT = null; h.pieceMoof = -1;
        // the times moved at a discontinuity (tsShift, mp4Moof): as they were, when this piece is taken off again
        final long keepMax = h.tsMax, keepOff = h.tsOff, keepPcr = h.pcrLast;
        h.tsSeen = false; h.tsDisc = s.disc; h.firstMoof = true; h.pieceDisc = s.disc; h.pieceStart = Double.NaN;
        ByteArrayOutputStream probe = h.apart && !h.probed && ts ? new ByteArrayOutputStream() : null;
        byte[] rest = new byte[0];
        boolean synced = !ts;
        Got g = null;
        try {
            g = hlsGet(job, s.uri, s.range);
            String cl = g.conn.getContentEncoding() == null ? g.conn.getHeaderField("Content-Length") : null;
            long want = -1, got = 0;
            try { if (cl != null) want = Long.parseLong(cl.trim()); } catch (NumberFormatException ignored) {}
            byte[] buf = new byte[65536];
            boolean eof = false;
            while (!job.stopped && !eof) {
                byte[] c;
                int n = g.in.read(buf);
                if (n > 0) { got += n; c = dec != null ? dec.update(buf, 0, n) : Arrays.copyOf(buf, n); }
                else {
                    eof = true;
                    if (want >= 0 && got < want) throw new IOException("cut");
                    try { c = dec != null ? dec.doFinal() : null; }
                    catch (Exception e) { if (ts) throw new IOException(String.valueOf(e.getMessage())); throw new HlsEnd(String.valueOf(e.getMessage()), "key"); }
                }
                if (c == null || c.length == 0) {
                    if (!(eof && ts && synced && rest.length > 0)) continue;
                    c = new byte[0];                    // the first bytes held back (below), written at the end of a short piece
                }
                if (!ts) { boxes.feed(c, 0, c.length); continue; }
                byte[] d = c;
                if (rest.length > 0) { d = new byte[rest.length + c.length]; System.arraycopy(rest, 0, d, 0, rest.length); System.arraycopy(c, 0, d, rest.length, c.length); }
                int off = 0;
                if (!synced) {
                    while (off + 376 < d.length && !((d[off] & 255) == 0x47 && (d[off + 188] & 255) == 0x47 && (d[off + 376] & 255) == 0x47)) off++;
                    if (off + 376 >= d.length) {
                        if (d.length > 65536) throw new HlsEnd("not MPEG-TS", dec != null ? "key" : "format");     // a wrong key, or not a stream
                        rest = d; continue;
                    }
                    synced = true;
                }
                // its first 128 KB together: the times of every stream at its start say how they go on (tsShift)
                if (!h.tsSeen && !eof && d.length - off < 131072) { rest = Arrays.copyOfRange(d, off, d.length); continue; }
                int whole = (d.length - off) - ((d.length - off) % 188);
                rest = Arrays.copyOfRange(d, off + whole, d.length);
                tsShift(h, d, off, whole);
                if (probe != null && probe.size() < 262144) probe.write(d, off, whole);
                recWrite(job, d, off, whole);
            }
            if (job.stopped) return;
            if (ts && !synced && rest.length >= 376) throw new HlsEnd("not MPEG-TS", dec != null ? "key" : "format");
            if (probe != null) {
                h.probed = true;
                byte[] pb = probe.toByteArray();
                if (!tsHasSound(tsTypes(pb, pb.length))) throw new HlsEnd("sound apart", "audio");
            }
            if (job.shift != null) {                                    // a whole piece, its times going on from the last one: kept
                byte[] b = job.hold.toByteArray();
                job.hold.reset();
                try { if (b.length > 0) { job.shift.live = true; job.shift.err = ""; tsWrite(job.shift, b, 0, b.length); } }
                catch (IOException e) { throw new HlsEnd(String.valueOf(e.getMessage()), "disk: " + e.getMessage()); }
            }
            if (!ts && !Double.isNaN(h.pieceStart)) h.nextT = h.pieceStart + (s.dur > 0 ? s.dur : h.td > 0 ? h.td : 6);
            if (!ts && h.frags != null) { synchronized (recLock) { h.frags.add(new Object[] { h.pieceMoof >= 0 ? h.pieceMoof : at, h.pieceT, s.dur }); } hlsIndex(job, false); }
        } catch (HlsEnd e) {
            h.tsMax = keepMax; h.tsOff = keepOff; h.pcrLast = keepPcr;
            if (!e.code.startsWith("disk")) undo(job, at);
            throw e;
        } catch (Exception e) {
            h.tsMax = keepMax; h.tsOff = keepOff; h.pcrLast = keepPcr;
            undo(job, at);
            throw e;
        } finally { if (g != null) g.close(); }
    }
    /* MPEG-TS times kept going on. At a discontinuity (EXT-X-DISCONTINUITY: an ad, the channel's encoder started again)
       or a jump of more than 10 s, the stream's clock starts elsewhere: written as it is, a player took the file for 26
       hours long and stopped at the jump (ExoPlayer did). The times that follow (PCR, PTS, DTS) are moved to go on */
    private static final long TS_WRAP = 1L << 33, TS_JUMP = 10 * 90000L;
    private static long tsWrap(long d) { return ((d % TS_WRAP) + TS_WRAP) % TS_WRAP; }
    private static long tsSigned(long d) { d = tsWrap(d); return d >= TS_WRAP / 2 ? d - TS_WRAP : d; }
    /* A piece's first time decides: what follows it goes on 40 ms after the latest time written (every stream's: none
       overlaps the one before). Its smallest DTS (PTS without one) in the first bytes; else its first PCR, which runs
       behind the pictures' times by the stream's own delay (about 0.7 s): that much earlier */
    private static void tsDecide(Hls h, long v, boolean pcr) {
        h.tsSeen = true;
        if (h.tsMax < 0) { h.tsOff = 0; return; }
        long want = h.tsMax + 3600 - (pcr && h.pcrLast >= 0 ? Math.max(0, Math.min(180000, tsSigned(h.tsMax - h.pcrLast))) : 0);
        if (h.tsDisc || Math.abs(tsSigned(v + h.tsOff - want)) > TS_JUMP) h.tsOff = tsSigned(want - v);
    }
    private static long tsMove(Hls h, long v, boolean pcr) {
        if (!h.tsSeen) tsDecide(h, v, pcr);
        v = tsWrap(v + h.tsOff);
        if (pcr) h.pcrLast = v;
        return v;
    }
    private static long tsPts(byte[] b, int o) {
        return ((long) ((b[o] >> 1) & 7) << 30) | ((b[o + 1] & 255L) << 22) | (((b[o + 2] & 255L) >> 1) << 15) | ((b[o + 3] & 255L) << 7) | ((b[o + 4] & 255L) >> 1);
    }
    private static void tsPutPts(byte[] b, int o, long v) {
        b[o] = (byte) ((b[o] & 0xf0) | (((v >> 30) & 7) << 1) | 1);
        b[o + 1] = (byte) (v >> 22); b[o + 2] = (byte) ((((v >> 15) & 127) << 1) | 1); b[o + 3] = (byte) (v >> 7); b[o + 4] = (byte) (((v & 127) << 1) | 1);
    }
    // where a packet's PES header is (a PES start, not scrambled, an MPEG-2 header, a stream with times), else -1
    private static int tsPes(byte[] b, int i) {
        int afc = (b[i + 3] >> 4) & 3, o = (afc & 2) != 0 ? i + 5 + (b[i + 4] & 255) : i + 4;
        if ((b[i] & 255) != 0x47 || (afc & 1) == 0 || (b[i + 1] & 0x40) == 0 || (b[i + 3] & 0xc0) != 0 || o + 14 > i + 188
            || b[o] != 0 || b[o + 1] != 0 || b[o + 2] != 1 || (b[o + 6] & 0xc0) != 0x80) return -1;
        int sid = b[o + 3] & 255;
        return sid == 0xbc || sid == 0xbe || sid == 0xbf || (sid >= 0xf0 && sid <= 0xf2) || sid == 0xf8 || sid == 0xff ? -1 : o;
    }
    private static void tsShift(Hls h, byte[] b, int off, int len) {
        int end = off + len, o, f;
        long v;
        if (!h.tsSeen) {
            long min = -1;
            for (int i = off; i + 188 <= end; i += 188) {
                if ((o = tsPes(b, i)) < 0 || ((f = (b[o + 7] & 255) >> 6) & 2) == 0) continue;
                v = f == 3 && o + 19 <= i + 188 ? tsPts(b, o + 14) : tsPts(b, o + 9);
                if (min < 0 || tsSigned(v - min) < 0) min = v;
            }
            if (min >= 0) tsDecide(h, min, false);
        }
        for (int i = off; i + 188 <= end; i += 188) {
            if ((b[i] & 255) != 0x47) continue;
            if (((b[i + 3] >> 4) & 2) != 0 && (b[i + 4] & 255) >= 7 && (b[i + 5] & 0x10) != 0) {          // a PCR
                v = tsMove(h, ((b[i + 6] & 255L) << 25) | ((b[i + 7] & 255L) << 17) | ((b[i + 8] & 255L) << 9) | ((b[i + 9] & 255L) << 1) | ((b[i + 10] & 255L) >> 7), true);
                b[i + 6] = (byte) (v >> 25); b[i + 7] = (byte) (v >> 17); b[i + 8] = (byte) (v >> 9); b[i + 9] = (byte) (v >> 1);
                b[i + 10] = (byte) (((v & 1) << 7) | (b[i + 10] & 127));
            }
            if ((o = tsPes(b, i)) < 0) continue;
            f = (b[o + 7] & 255) >> 6;
            if ((f & 2) != 0) { v = tsMove(h, tsPts(b, o + 9), false); tsPutPts(b, o + 9, v); if (h.tsMax < 0 || tsSigned(v - h.tsMax) > 0) h.tsMax = v; }
            if (f == 3 && o + 19 <= i + 188) tsPutPts(b, o + 14, tsMove(h, tsPts(b, o + 14), false));
        }
    }
    /* An fMP4 recording's index (sidx), in the room left after its init: the size and length of each piece. Without it a
       player can't tell how long the file is nor go to a moment in it (ExoPlayer: no seeking, no duration). Written again
       every 15 s while it records (a recording watched as it grows), and at its end. 65536 bytes hold 5457 pieces (3 h of
       2 s pieces); more, and each line holds 2 pieces, or 3... */
    private void hlsIndex(RecJob job, boolean force) {
        Hls h = job.hls;
        if (h == null || !h.kind.equals("mp4") || h.frags == null || h.frags.isEmpty() || h.idxAt < 0) return;
        if (!force && System.currentTimeMillis() - h.idxTime < 15000) return;
        h.idxTime = System.currentTimeMillis();
        Long sc0 = h.scales.get(h.refId);
        long scale = sc0 != null && sc0 > 0 ? sc0 : 90000;
        List<long[]> refs = new ArrayList<>();
        List<Object[]> f;
        synchronized (recLock) { f = new ArrayList<>(h.frags); }
        for (int i = 0; i < f.size(); i++) {
            // the next piece's time says how long this one is; the playlist's own figure when they don't agree
            Long a = (Long) f.get(i)[1], b2 = i + 1 < f.size() ? (Long) f.get(i + 1)[1] : null;
            long d = a != null && b2 != null ? b2 - a : -1, guess = Math.round((Double) f.get(i)[2] * scale);
            if (d <= 0 || (guess > 0 && (d > guess * 3 || d * 3 < guess))) d = guess;
            refs.add(new long[] { (i + 1 < f.size() ? (Long) f.get(i + 1)[0] : job.size) - (Long) f.get(i)[0], Math.max(0, d) });
        }
        int per = (int) Math.ceil(refs.size() / (double) ((HLS_IDX - 48) / 12));
        if (per > 1) {
            List<long[]> g = new ArrayList<>();
            for (int i = 0; i < refs.size(); i += per) {
                long sz = 0, du = 0;
                for (int j = i; j < Math.min(i + per, refs.size()); j++) { sz += refs.get(j)[0]; du += refs.get(j)[1]; }
                g.add(new long[] { sz, du });
            }
            refs = g;
        }
        int n = refs.size(), len = 40 + 12 * n;
        byte[] b = new byte[len + 8];
        Long first = (Long) f.get(0)[1];
        long t0 = first != null ? first : 0;
        put32(b, 0, len); System.arraycopy("sidx".getBytes(StandardCharsets.ISO_8859_1), 0, b, 4, 4); put32(b, 8, 0x01000000L);   // version 1
        put32(b, 12, h.refId != 0 ? h.refId : 1); put32(b, 16, scale);
        put32(b, 20, t0 >>> 32); put32(b, 24, t0 & 0xffffffffL);
        put32(b, 28, 0); put32(b, 32, (Long) f.get(0)[0] - h.idxAt - len);                          // its first moof, past the free box
        b[36] = 0; b[37] = 0; b[38] = (byte) (n >>> 8); b[39] = (byte) n;
        for (int i = 0; i < n; i++) {
            put32(b, 40 + 12 * i, Math.min(refs.get(i)[0], 0x7fffffffL));
            put32(b, 44 + 12 * i, Math.min(refs.get(i)[1], 0xffffffffL));
            put32(b, 48 + 12 * i, 0x90000000L);                                                    // starts with a key frame
        }
        put32(b, len, HLS_IDX - len); System.arraycopy("free".getBytes(StandardCharsets.ISO_8859_1), 0, b, len + 4, 4);
        synchronized (recLock) {
            if (job.raf == null) return;
            try { job.raf.seek(h.idxAt); job.raf.write(b); } catch (IOException ignored) {}
        }
    }
    private void undo(RecJob job, long at) {
        if (job.shift != null) { job.hold.reset(); job.size = at; return; }
        synchronized (recLock) {
            if (job.stopped || job.size == at || job.raf == null) return;
            try { job.raf.setLength(at); } catch (IOException ignored) {}
            try { job.r.put("bytes", Math.max(0, job.r.optLong("bytes") - (job.size - at))); } catch (Exception ignored) {}
            job.size = at;
        }
    }
    private void recEnd(String id, String why) {
        final RecJob job;
        synchronized (recLock) {
            java.util.concurrent.ScheduledFuture<?> t = recTimers.remove(id);
            if (t != null) t.cancel(false);
            job = recLive.remove(id);
            JSONObject r = job != null ? job.r : recFind(id);
            if (job != null) job.stopped = true;
            if (r == null) return;
            try {
                r.put("state", r.optLong("bytes") > 0 ? "done" : "failed");
                if (why != null && !why.isEmpty()) r.put("err", why); else if (r.optLong("bytes") > 0) r.put("err", "");
            } catch (Exception e) {}
            recSave();
            if (job != null && job.hls != null) log("recording " + id + ": " + job.hls.ok + " HLS pieces written, " + job.hls.missed + " missed" + (job.hls.restarts > 0 ? ", the stream started again " + job.hls.restarts + " times" : ""));
            log("recording " + id + " " + r.optString("state") + " (" + (r.optLong("bytes") >> 20) + " MB)" + (why != null && !why.isEmpty() ? ": " + why : ""));
        }
        // closed apart, after: closing a live stream can wait on the network (a list asked meanwhile must not)
        if (job != null) bg(() -> {
            // the socket first: closing the stream of a live channel alone waits to read it to its end, which never comes
            try { if (job.got != null && job.got.conn != null) job.got.conn.disconnect(); } catch (Throwable e) {}
            try { if (job.got != null) job.got.close(); } catch (Throwable e) {}
            synchronized (recLock) {
                try { job.f.close(); } catch (Throwable e) {}
                try { hlsIndex(job, true); } catch (Throwable e) {}
                try { if (job.raf != null) job.raf.close(); } catch (Throwable e) {}
            }
        });
    }
    private JSONObject recPublic(JSONObject r) throws Exception {
        JSONObject o = new JSONObject();
        for (String k : new String[] { "id", "ch", "title", "start", "end", "state", "bytes", "err", "logo", "tag" }) o.put(k, r.opt(k) == null ? (k.equals("bytes") || k.equals("start") || k.equals("end") ? (Object) 0 : "") : r.opt(k));
        o.put("ext", r.optString("ext", "ts"));
        return o;
    }
    /* A recording read back: the file as it is now (it may still grow), with Range for seeking */
    private void recServe(OutputStream out, Req r, JSONObject rc) throws IOException {
        File f = recFile(rc);
        long size = f.length();
        if (!f.exists()) { json(out, r, 404, err("gone")); return; }
        long a = 0, b = size - 1;
        boolean part = false;
        java.util.regex.Matcher m = r.range == null ? null : java.util.regex.Pattern.compile("bytes=(\\d+)-(\\d*)").matcher(r.range);
        if (m != null && m.find()) { part = true; a = Long.parseLong(m.group(1)); if (!m.group(2).isEmpty()) b = Math.min(Long.parseLong(m.group(2)), size - 1); }
        if (a >= size) { out.write(("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */" + size + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8)); out.flush(); return; }
        StringBuilder hd = new StringBuilder("HTTP/1.1 ").append(part ? "206 Partial Content" : "200 OK").append("\r\n");
        String o = allowOrigin(r);
        if (o != null) hd.append("Access-Control-Allow-Origin: ").append(o).append("\r\nVary: Origin\r\n");
        hd.append("Content-Type: ").append("mp4".equals(rc.optString("ext")) ? "video/mp4" : "video/mp2t").append("\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: ").append(b - a + 1).append("\r\n");
        if (part) hd.append("Content-Range: bytes ").append(a).append("-").append(b).append("/").append(size).append("\r\n");
        hd.append("\r\n");
        out.write(hd.toString().getBytes(StandardCharsets.UTF_8));
        try (java.io.RandomAccessFile raf = new java.io.RandomAccessFile(f, "r")) {
            raf.seek(a);
            byte[] buf = new byte[65536];
            long left = b - a + 1;
            while (left > 0) { int n = raf.read(buf, 0, (int) Math.min(buf.length, left)); if (n <= 0) break; out.write(buf, 0, n); left -= n; }
        }
        out.flush();
    }
    /* ---------- timeshift: the live channel kept in pieces of about 4 s (60 min or 800 MB at most, in the app's
       cache), read back by the player from /ts/stream.ts?t=<time>, then followed as it comes. One channel at a time:
       the provider sees one connection, this one.
       (2.5.6, Reddit) "not working at all on one of my providers": asked with this app's own User-Agent (the player and the
       recordings send the playlist's), and MPEG-TS only. An HLS channel (its address, or what it answers) is read by the
       recorder's HLS reader (hlsRun), its pieces written here: a recording without a file (RecJob.shift). As service.js.
       (2.5.7, Reddit) "Pause is not available for this channel": fMP4 pieces and a sound sent apart can't be one MPEG-TS
       stream: kept as they come, given back as an HLS channel (rawRun). Only DRM can't be kept. ---------- */
    private static final long TS_SEG_MS = 4000, TS_MAX_MS = 60 * 60 * 1000L, TS_MAX_BYTES = 800L * 1024 * 1024;
    private static final class Seg { int n; long t, bytes; File file; boolean done; }
    private static final class TsRec {
        String id, url, err = ""; final ArrayList<Seg> segs = new ArrayList<>(); int next = 0, retries = 0; long total = 0, max = TS_MAX_BYTES, started = System.currentTimeMillis();
        volatile boolean stopped = false, live = false; volatile Got got;
        String ua = "", alt = "", lang = "", failed; boolean useAlt, rawOk; volatile RecJob job; volatile Raw raw;
        final java.util.concurrent.CountDownLatch first = new java.util.concurrent.CountDownLatch(1); volatile String why;     // its first bytes kept, or why not
    }
    private volatile TsRec tsRec = null;
    private final Object tsLock = new Object();
    private File tsDir() { File d = new File(ctx.getCacheDir(), "timeshift"); if (!d.exists()) d.mkdirs(); return d; }
    private void tsStop() {
        final TsRec t;
        synchronized (tsLock) { t = tsRec; tsRec = null; if (t != null) { t.stopped = true; for (Seg sg : t.segs) sg.file.delete(); } tsLock.notifyAll(); }
        if (t == null) return;
        RecJob j = t.job;
        if (j != null) j.stopped = true;
        if (t.why == null) t.why = "stopped";
        t.first.countDown();
        // the socket first, and apart: closing a live stream alone waits to read it to its end, and the provider still
        // counted that connection when the next channel was asked (2.5.6)
        for (Got g : new Got[] { t.got, j != null ? j.got : null }) try { if (g != null && g.conn != null) g.conn.disconnect(); } catch (Throwable ignored) {}
        rawStop(t, true);
        bg(() -> { for (Got g : new Got[] { t.got, j != null ? j.got : null }) try { if (g != null) g.close(); } catch (Throwable ignored) {} });
    }
    private RecJob tsJob(TsRec t) throws org.json.JSONException {
        RecJob j = new RecJob();
        j.shift = t; j.hold = new ByteArrayOutputStream();
        j.r = new JSONObject().put("id", "timeshift").put("ua", t.ua);
        t.job = j;
        if (t.stopped) j.stopped = true;
        return j;
    }
    // it can't be kept (any more): what is kept is read to its end
    private void tsEnd(TsRec t, String why) {
        RecJob j = t.job;
        if (j != null) j.stopped = true;
        t.live = false;
        if (t.stopped) return;
        if (t.first.getCount() > 0 && t.rawOk && t.raw == null && why.matches("format|audio") && j != null && j.hls != null) { rawRun(t, j.hls); return; }
        rawStop(t, false);
        if (t.first.getCount() > 0) { t.why = why; t.first.countDown(); return; }
        t.err = why;
        log("timeshift: gave up (" + why + ")");
        synchronized (tsLock) { tsLock.notifyAll(); }
    }
    private String tsInfo() {
        TsRec t = tsRec;
        if (t == null) return err("none");
        if (t.raw != null) return rawInfo(t);
        try {
            JSONObject o = new JSONObject();
            JSONArray a = new JSONArray();
            synchronized (tsLock) { for (Seg sg : t.segs) a.put(sg.t); o.put("from", t.segs.isEmpty() ? 0 : t.segs.get(0).t); o.put("bytes", t.total); }
            o.put("id", t.id); o.put("hls", 1); o.put("live", t.live); o.put("err", t.err); o.put("to", System.currentTimeMillis()); o.put("segs", a);
            return o.toString();
        } catch (Exception e) { return err(e.getMessage()); }
    }
    /* Starts reading the channel; null when its first bytes came, or why it could not */
    private String tsStart(String url, String ua, String alt, String lang, boolean rawOk) {
        tsStop();
        File[] old = tsDir().listFiles();
        if (old != null) for (File f : old) f.delete();
        final TsRec t = new TsRec();
        t.id = newToken(); t.url = url; t.ua = ua; t.alt = alt; t.lang = lang; t.rawOk = rawOk;
        t.max = Math.min(TS_MAX_BYTES, Math.max(0, tsDir().getUsableSpace() / 2));
        synchronized (tsLock) { tsRec = t; }
        log("timeshift: recording " + redact(url).replaceAll("^(https?://[^/]+).*$", "$1/...") + ", " + (t.max >> 20) + " MB at most");
        bg(() -> tsRun(t));
        String why = null;
        try { why = t.first.await(20, java.util.concurrent.TimeUnit.SECONDS) || rawReady(t, true) ? t.why : "timeout"; } catch (InterruptedException e) { why = "stopped"; }
        if (why != null) { if (tsRec == t) tsStop(); return why; }
        return null;
    }
    // a name the provider doesn't let in: refused, or its connection cut
    private static boolean uaCut(String why) { return why.matches("(?is).*(reset|end of stream|hang up|EPIPE|broken pipe).*"); }
    private static boolean uaRefused(String why) { return why.matches("HTTP 4\\d\\d") && !why.matches("HTTP 4(29|58)"); }     // (not a busy account)
    /* Refused before anything came: as VLC, which providers let in (no name known for that server: the player may play it
       with another name than this app's); then, for a panel that gives no MPEG-TS, the HLS address its .ts was made from */
    private boolean tsOther(TsRec t, String why) {
        if (t.stopped || !(uaRefused(why) || uaCut(why))) return false;
        if (t.ua.isEmpty()) { t.ua = VLC_UA; log("timeshift: " + why + ", asked again as VLC"); return true; }
        if (!t.useAlt && !t.alt.isEmpty() && uaRefused(why)) { t.useAlt = true; log("timeshift: " + why + " for MPEG-TS, its HLS address tried"); return true; }
        return false;
    }
    // the HLS reader stopped before its first piece: another way, or said
    private boolean tsAgain(TsRec t) {
        String why = t.failed;
        t.failed = null;
        if (why == null) return false;
        if (tsOther(t, why)) return true;
        tsEnd(t, why);
        return false;
    }
    private void tsRun(TsRec t) {
        byte[] buf = new byte[65536], rest;
        while (!t.stopped) {
            Got g = null;
            try {
                String target = t.useAlt ? t.alt : t.url;
                RecJob job = tsJob(t);
                if (hlsIs(target)) { hlsRun(job, target, null, null); if (tsAgain(t)) continue; return; }
                g = get(target, 20000, 0, false, recHeaders(job, null));
                t.got = g;
                if (g.status != 200) throw new IOException("HTTP " + g.status);
                // an address that answers an HLS playlist (said by its type, or by its first bytes): kept as HLS
                if (g.type.toLowerCase(Locale.US).contains("mpegurl")) {
                    String base = g.conn.getURL().toString(), text = new String(readMax(g.in, HLS_MAX_LIST, null), StandardCharsets.UTF_8);
                    g.close(); g = null;
                    hlsRun(job, target, text, base);
                    if (tsAgain(t)) continue;
                    return;
                }
                t.live = true; t.err = "";
                boolean synced = false, first = true, again = false;
                rest = new byte[0];
                int n;
                while (!t.stopped && (n = g.in.read(buf)) > 0) {
                    if (first) {
                        first = false;
                        if (n >= 7 && new String(buf, 0, 7, StandardCharsets.ISO_8859_1).equals("#EXTM3U")) {
                            String base = g.conn.getURL().toString(), text = new String(readMax(g.in, HLS_MAX_LIST, Arrays.copyOf(buf, n)), StandardCharsets.UTF_8);
                            g.close(); g = null;
                            hlsRun(job, target, text, base);
                            again = tsAgain(t);
                            if (again) break;
                            return;
                        }
                    }
                    byte[] c = new byte[rest.length + n];
                    System.arraycopy(rest, 0, c, 0, rest.length);
                    System.arraycopy(buf, 0, c, rest.length, n);
                    int off = 0;
                    if (!synced) {                                         // start on a packet (0x47 every 188 bytes)
                        while (off + 376 < c.length && !(c[off] == 0x47 && c[off + 188] == 0x47 && c[off + 376] == 0x47)) off++;
                        if (off + 376 >= c.length) {
                            // not a stream it can keep (a page, another format): said, not waited for
                            if (c.length > 262144 && t.first.getCount() > 0) { tsEnd(t, "not MPEG-TS"); return; }
                            rest = c; continue;
                        }
                        synced = true;
                    }
                    int whole = (c.length - off) - ((c.length - off) % 188);
                    rest = java.util.Arrays.copyOfRange(c, off + whole, c.length);
                    if (whole > 0) tsWrite(t, c, off, whole);
                }
                if (t.stopped) break;
                if (again) continue;
                throw new IOException("the channel stopped");
            } catch (Exception e) {
                String why = String.valueOf(e.getMessage());
                t.live = false;
                if (t.stopped) break;
                if (t.first.getCount() > 0) {
                    if (tsOther(t, why)) continue;
                    tsEnd(t, why);
                    return;
                }
                if (++t.retries > 5) { tsEnd(t, why); return; }
                log("timeshift: " + why + ", reconnecting");
                try { Thread.sleep(2000); } catch (InterruptedException x) { return; }
            } finally { if (g != null) g.close(); }
        }
    }
    private void tsWrite(TsRec t, byte[] c, int off, int len) throws IOException {
        long now = System.currentTimeMillis();
        Seg cur;
        synchronized (tsLock) {
            cur = t.segs.isEmpty() ? null : t.segs.get(t.segs.size() - 1);
            if (cur == null || cur.done || now - cur.t >= TS_SEG_MS) {
                if (cur != null) cur.done = true;
                cur = new Seg(); cur.n = t.next++; cur.t = now; cur.file = new File(tsDir(), "s" + cur.n + ".ts");
                t.segs.add(cur);
            }
        }
        try (java.io.FileOutputStream f = new java.io.FileOutputStream(cur.file, true)) { f.write(c, off, len); }
        synchronized (tsLock) {
            cur.bytes += len; t.total += len;
            if (t.retries > 0 && now - t.started > 60000) t.retries = 0;
            while (t.segs.size() > 2 && (t.total > t.max || now - t.segs.get(0).t > TS_MAX_MS)) { Seg o = t.segs.remove(0); t.total -= o.bytes; o.file.delete(); }
            tsLock.notifyAll();
        }
        t.first.countDown();                                       // kept from here: the player can read it
    }
    /* ---------- (2.5.7) a kept channel whose pieces can't be one MPEG-TS stream (service.js does the same) ----------
       fMP4 pieces, or a sound with a playlist of its own (many American channels): "Pause is not available for this
       channel". Its pieces are kept as they come (AES-128 taken off), the picture's and the sound's each in its own list,
       and the player reads them as an HLS channel of this device: /ts/live.m3u8?t=<time> starts at the piece of that
       moment, its lists (/ts/v.m3u8, /ts/a.m3u8) then grow as the channel comes. A list never loses its first pieces: the
       player's position keeps counting from the same one. Limits as above: 60 min, max bytes, the oldest files go first. */
    private static final int RAW_EDGE = 3;
    private static final class RawSeg { int n, map, bare; long t, bytes, d, pdt; double dur; File file; String line; }
    private static final class RawTrack {
        final String name; volatile String url; final RecJob job; final Hls h = new Hls(); final List<RawSeg> all = new ArrayList<>();
        int from, fails, want, map = -1; long next = -1, add, d; double clock, td; String lastUri = "", mapId = "", why = "";
        RawTrack(String name, String url, RecJob job) { this.name = name; this.url = url; this.job = job; }
    }
    private static final class Raw {
        String list; long[] want; Map<String, String> inf = new HashMap<>(); String[] snd; RawTrack v, a; final List<File> maps = new ArrayList<>();
        final java.util.LinkedHashMap<Integer, int[]> plays = new java.util.LinkedHashMap<>(); int n; long firstAt, pdtAt; double pdtT;
        List<RawTrack> tracks() { List<RawTrack> l = new ArrayList<>(); l.add(v); if (a != null) l.add(a); return l; }
    }
    private void rawStop(TsRec t, boolean files) {
        Raw raw = t.raw;
        if (raw == null) return;
        for (RawTrack k : raw.tracks()) {
            k.job.stopped = true;
            Got g = k.job.got;
            try { if (g != null && g.conn != null) g.conn.disconnect(); } catch (Throwable ignored) {}
        }
        if (files) synchronized (tsLock) {
            for (RawTrack k : raw.tracks()) for (int i = k.from; i < k.all.size(); i++) k.all.get(i).file.delete();
            for (File f : raw.maps) f.delete();
        }
    }
    // the sound to keep: the language heard, else the channel's own first one
    private static String[] rawSound(List<String[]> list, String lang) {
        List<String> l = java.util.Arrays.asList((lang == null ? "" : lang.toLowerCase(Locale.US)).split(","));      // "fr,fre,fra": the ways to write it
        for (String[] m : list) { String c = m[3].toLowerCase(Locale.US); if (!c.isEmpty() && (l.contains(c) || l.contains(c.split("-")[0]))) return m; }
        for (String[] m : list) if (m[5].equalsIgnoreCase("YES")) return m;
        return list.get(0);
    }
    private void rawRun(TsRec t, Hls h) {
        Raw raw = new Raw();
        try {
            raw.list = h.list; raw.want = h.want; if (h.inf != null) raw.inf = h.inf;
            raw.snd = h.snd != null && !h.snd.isEmpty() ? rawSound(h.snd, t.lang) : null;
            raw.v = new RawTrack("v", h.media != null ? h.media : h.list, rawJob(t));
            if (raw.snd != null) raw.a = new RawTrack("a", raw.snd[2], rawJob(t));
        } catch (org.json.JSONException e) { t.why = "format"; t.first.countDown(); return; }
        t.raw = raw;
        if (t.stopped) { rawStop(t, true); return; }
        log("timeshift: kept as it is" + (raw.snd != null ? ", its sound apart" + (raw.snd[3].isEmpty() ? "" : " (" + raw.snd[3] + ")") : ""));
        if (raw.a != null) { final RawTrack a = raw.a; bg(() -> rawTrack(t, a)); }
        final RawTrack v = raw.v;
        bg(() -> rawTrack(t, v));
    }
    private RecJob rawJob(TsRec t) throws org.json.JSONException {
        RecJob j = new RecJob();
        j.shift = t; j.r = new JSONObject().put("id", "timeshift").put("ua", t.ua);
        return j;
    }
    private void rawTrack(TsRec t, RawTrack k) {
        while (!k.job.stopped) {
            long t0 = System.currentTimeMillis();
            HList p = null; String why;
            try {
                String[] fin = new String[1];
                p = hlsParse(new String(hlsSmall(k.job, k.url, null, HLS_MAX_LIST, fin), StandardCharsets.UTF_8), fin[0]);
                why = "not a playlist";
                if (p != null && !p.master) k.url = fin[0];
            } catch (Exception e) { why = String.valueOf(e.getMessage()); }
            if (k.job.stopped) return;
            boolean changed = false;
            if (p == null || p.master) { if (!rawLater(t, k, why)) return; continue; }
            k.fails = 0;
            if (!p.segs.isEmpty()) {
                List<HSeg> todo;
                try { todo = rawNew(t, k, p); changed = !todo.isEmpty(); rawPieces(t, k, todo); }
                catch (HlsEnd e) { if (!k.job.stopped) tsEnd(t, e.code); return; }
                if (k.job.stopped) return;
                if (changed && k.all.isEmpty() && t.first.getCount() > 0) { if (!rawLater(t, k, k.why.isEmpty() ? "no piece" : k.why)) return; continue; }
            }
            long td = (long) (Math.max(1, Math.min(30, p.target > 0 ? p.target : 6)) * 1000);
            if (!hlsSleep(k.job, Math.max(500, p.end && !changed ? 10000 : (changed ? td : td / 2) - (System.currentTimeMillis() - t0)))) return;
        }
    }
    // a list that could not be read: at once said when nothing is kept yet, else again in 2, 4, 8... s, about 2 minutes
    private boolean rawLater(TsRec t, RawTrack k, String why) {
        k.fails++;
        boolean starting = t.first.getCount() > 0;
        if (starting ? k.fails > 1 : k.fails > 7) { tsEnd(t, why); return false; }
        if (!hlsSleep(k.job, starting ? 700 : Math.min(30000, 1000L << k.fails))) return false;
        if (k.fails % 3 == 0) try {
            // its address may have run out (a token in it): asked of the channel's own again
            Raw raw = t.raw; String[] fin = new String[1];
            HList p = hlsParse(new String(hlsSmall(k.job, raw.list, null, HLS_MAX_LIST, fin), StandardCharsets.UTF_8), fin[0]);
            HVar v = p != null && p.master ? hlsPick(p.vars, raw.want, 2160) : null;
            if (k == raw.v) { if (v != null) k.url = v.uri; else if (p != null && !p.master) k.url = fin[0]; }
            else if (v != null) {
                List<String[]> l = new ArrayList<>(); String[] same = null;
                for (String[] m : p.media) if (m[0].equalsIgnoreCase("AUDIO") && m[1].equals(v.audio) && !m[2].isEmpty()) { l.add(m); if (same == null && m[3].equals(raw.snd[3]) && m[4].equals(raw.snd[4])) same = m; }
                if (!l.isEmpty()) k.url = (same != null ? same : rawSound(l, t.lang))[2];
            }
        } catch (Exception ignored) {}
        return !k.job.stopped;
    }
    // the pieces of a list not kept yet
    private List<HSeg> rawNew(TsRec t, RawTrack k, HList p) throws HlsEnd {
        List<HSeg> segs = p.segs;
        long d = p.dseq; int from = 0, len = segs.size();
        for (HSeg s : segs) {
            if ((s.key != null && s.key.m.equals("DRM")) || (s.map != null && s.map.key != null && s.map.key.m.equals("DRM"))) throw new HlsEnd("drm", "drm");
            if (s.disc) d++;
            s.d = d; k.td = Math.max(k.td, Math.ceil(s.dur));
        }
        k.td = Math.max(k.td, Math.ceil(p.target));
        if (k.next < 0) {
            from = Math.max(0, len - RAW_EDGE);
            k.want = len - from;
            // its first piece came when the ones after it had still to: the newest one ends now
            k.clock = System.currentTimeMillis();
            for (int i = from; i < len; i++) k.clock -= segs.get(i).dur * 1000;
            // both lists say the time of their pieces: the sound's by the picture's
            long at = segs.get(from).pdt; Raw raw = t.raw;
            if (at > 0) synchronized (tsLock) { if (raw.pdtAt > 0) k.clock = raw.pdtT + at - raw.pdtAt; else { raw.pdtAt = at; raw.pdtT = k.clock; } }
        } else if (segs.get(len - 1).seq < k.next - 1) {
            // the numbers went back: the stream started again. After the last piece kept, else at the live edge
            from = -1;
            for (int i = len - 1; i >= 0 && from < 0; i--) if (segs.get(i).uri.equals(k.lastUri)) from = i + 1;
            if (from < 0) { from = Math.max(0, len - RAW_EDGE); k.add = k.d + 1 - segs.get(from).d; }
            else if (from > 0) k.add = k.d - segs.get(from - 1).d;
            log("timeshift: the HLS stream started again");
        } else while (from < len && segs.get(from).seq < k.next) from++;
        return segs.subList(from, len);
    }
    // the new pieces one after the other; one that fails is asked 3 times more, then left
    private void rawPieces(TsRec t, RawTrack k, List<HSeg> todo) throws HlsEnd {
        for (HSeg s : todo) {
            String why = null;
            for (int tries = 0; !k.job.stopped; tries++) {
                try { rawPiece(t, k, s); why = null; break; }
                catch (HlsEnd e) { if (!e.code.startsWith("disk") || tries >= 1) throw e; why = e.getMessage(); }
                catch (Exception e) {
                    why = String.valueOf(e.getMessage());
                    int st = e instanceof HlsHttp ? ((HlsHttp) e).status : 0;
                    if (st == 404 || st == 410 || tries >= (t.first.getCount() > 0 ? 1 : 3)) break;
                }
                if (!hlsSleep(k.job, 1000L * (tries + 1))) return;
            }
            if (k.job.stopped) return;
            k.next = s.seq + 1; k.lastUri = s.uri;
            if (why != null) { k.why = why; log("timeshift: HLS piece " + s.seq + " left out (" + why + ")"); }
        }
    }
    private void rawPiece(TsRec t, RawTrack k, HSeg s) throws Exception {
        Raw raw = t.raw;
        // the init piece of fMP4, kept once each time it changes
        if (s.map == null) { k.mapId = ""; k.map = -1; }
        else {
            String id = s.map.uri + "@" + (s.map.range != null ? s.map.range[1] + "+" + s.map.range[0] : "");
            if (!id.equals(k.mapId)) {
                byte[] b = hlsSmall(k.job, s.map.uri, s.map.range, 4 * 1024 * 1024, null);
                if (s.map.key != null) b = hlsDecrypt(hlsKey(k.job, k.h, s.map.key), hlsIv(s.map.key, s.seq), b);
                synchronized (tsLock) {
                    if (t.stopped) return;
                    int n = raw.maps.size(); File f = new File(tsDir(), "m" + n + ".mp4");
                    try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) { o.write(b); }
                    catch (IOException e) { throw new HlsEnd(String.valueOf(e.getMessage()), "disk: " + e.getMessage()); }
                    raw.maps.add(f); k.mapId = id; k.map = n;
                }
            }
        }
        byte[] key = s.key != null ? hlsKey(k.job, k.h, s.key) : null;
        Matcher m = Pattern.compile("(?i)\\.(aac|ac3|ec3|mp3|m4s|m4a|m4v|mp4|cmfv|cmfa)(\\?|$)").matcher(s.uri);
        String ext = s.map != null ? "m4s" : m.find() ? m.group(1).toLowerCase(Locale.US) : "ts";
        // (MPEG-TS: a provider's odd padding stops nothing, as hlsPiece; it is past the last whole packet)
        javax.crypto.Cipher dec = key != null ? hlsCipher(key, hlsIv(s.key, s.seq), !ext.equals("ts")) : null;
        RawSeg x = new RawSeg();
        x.n = k.all.size(); x.file = new File(tsDir(), k.name + x.n + "." + ext);
        boolean ok = false;
        try (Got g = hlsGet(k.job, s.uri, s.range)) {
            String cl = g.conn.getContentEncoding() == null ? g.conn.getHeaderField("Content-Length") : null;
            long want = -1, got = 0;
            try { if (cl != null) want = Long.parseLong(cl.trim()); } catch (NumberFormatException ignored) {}
            java.io.FileOutputStream o;
            try { o = new java.io.FileOutputStream(x.file); } catch (IOException e) { throw rawFull(t, e); }
            try {
                byte[] buf = new byte[65536]; int n;
                while ((n = g.in.read(buf)) > 0) {
                    if (k.job.stopped) return;
                    got += n;
                    byte[] b = buf;
                    if (dec != null) { b = dec.update(buf, 0, n); n = b == null ? 0 : b.length; }
                    if (n > 0) { try { o.write(b, 0, n); } catch (IOException e) { throw rawFull(t, e); } x.bytes += n; }
                }
                if (want >= 0 && got < want) throw new IOException("cut");
                if (dec != null) {
                    byte[] b;
                    try { b = dec.doFinal(); } catch (Exception e) { throw new HlsEnd(String.valueOf(e.getMessage()), "key"); }
                    if (b != null && b.length > 0) { try { o.write(b); } catch (IOException e) { throw rawFull(t, e); } x.bytes += b.length; }
                    if (ext.equals("ts") && x.bytes % 188 != 0) { x.bytes -= x.bytes % 188; o.getChannel().truncate(x.bytes); }
                }
            } finally { try { o.close(); } catch (IOException ignored) {} }
            if (x.bytes == 0) throw new IOException("empty");
            ok = !k.job.stopped;
        } finally { if (!ok) x.file.delete(); }
        if (!ok) return;
        x.dur = s.dur > 0 ? s.dur : 1; x.map = k.map; x.pdt = s.pdt;
        synchronized (tsLock) {
            if (t.stopped) { x.file.delete(); return; }
            RawSeg last = x.n > 0 ? k.all.get(x.n - 1) : null;
            x.t = last != null ? last.t + Math.round(last.dur * 1000) : Math.round(k.clock);
            x.d = Math.max(last != null ? last.d : 0, s.d + k.add);
            k.d = x.d;
            StringBuilder pre = new StringBuilder();
            if (last != null) {
                for (long i = last.d; i < x.d; i++) pre.append("#EXT-X-DISCONTINUITY\n");
                if (x.map != last.map || x.d != last.d) pre.append(rawHead(t, x));
            }
            x.bare = pre.length();
            x.line = pre + String.format(Locale.US, "#EXTINF:%.3f,\n", x.dur) + "p/" + x.file.getName() + "?id=" + t.id + "\n";
            k.all.add(x);
            t.total += x.bytes; t.live = true; t.err = "";
            rawTrim(t);
        }
        rawReady(t, false);
    }
    // the drive is full: the oldest half goes, and the piece is asked again
    private HlsEnd rawFull(TsRec t, IOException e) {
        synchronized (tsLock) { t.max = Math.max(20L << 20, t.total / 2); rawTrim(t); }
        return new HlsEnd(String.valueOf(e.getMessage()), "disk: " + e.getMessage());
    }
    // a piece's init and its time, as a list says them before it
    private static String rawHead(TsRec t, RawSeg x) {
        String o = x.map >= 0 ? "#EXT-X-MAP:URI=\"p/m" + x.map + ".mp4?id=" + t.id + "\"\n" : "";
        if (x.pdt > 0) {
            java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            o += "#EXT-X-PROGRAM-DATE-TIME:" + f.format(new java.util.Date(x.pdt)) + "\n";
        }
        return o;
    }
    // the player can start: its first pieces are here (as many as players want before they start), or 8 s went by with one of each
    private boolean rawReady(TsRec t, boolean now) {
        Raw raw = t.raw;
        if (raw == null) return false;
        synchronized (tsLock) {
            boolean one = true, all = true;
            for (RawTrack k : raw.tracks()) { if (k.all.isEmpty()) one = false; if (k.want == 0 || k.all.size() < k.want) all = false; }
            long at = System.currentTimeMillis();
            if (one && raw.firstAt == 0) raw.firstAt = at;
            if (!all && !(one && (now || at - raw.firstAt > 8000))) return false;
        }
        t.first.countDown();
        return true;
    }
    private void rawDrop(TsRec t, RawTrack k) { RawSeg x = k.all.get(k.from++); t.total -= x.bytes; x.file.delete(); }
    private void rawTrim(TsRec t) {
        RawTrack v = t.raw.v, a = t.raw.a; long now = System.currentTimeMillis();
        while (v.all.size() - v.from > 4 && (t.total > t.max || now - v.all.get(v.from).t > TS_MAX_MS)) {
            rawDrop(t, v);
            while (a != null && a.all.size() - a.from > 4 && a.all.get(a.from).t + a.all.get(a.from).dur * 1000 < v.all.get(v.from).t - 1000) rawDrop(t, a);
        }
    }
    // where it can start: any piece kept but the last two (players want a few ahead of them)
    private String rawInfo(TsRec t) {
        try {
            JSONObject o = new JSONObject(); JSONArray a = new JSONArray(); RawTrack v = t.raw.v;
            synchronized (tsLock) {
                int to = Math.max(v.from + 1, v.all.size() - RAW_EDGE + 1);
                for (int i = v.from; i < to && i < v.all.size(); i++) a.put(v.all.get(i).t);
                o.put("from", a.length() > 0 ? a.getLong(0) : 0); o.put("bytes", t.total);
            }
            o.put("id", t.id); o.put("hls", 1); o.put("m3u8", 1); o.put("live", t.live); o.put("err", t.err); o.put("to", System.currentTimeMillis()); o.put("segs", a);
            return o.toString();
        } catch (Exception e) { return err(e.getMessage()); }
    }
    private void rawServe(TsRec t, Req r, OutputStream out, String p) throws IOException {
        Raw raw = t.raw; RawTrack v = raw.v, a = raw.a; StringBuilder b = new StringBuilder();
        String M3 = "application/vnd.apple.mpegurl";
        if (p.equals("/ts/live.m3u8")) {
            long at = System.currentTimeMillis();
            try { at = Long.parseLong(r.q.get("t")); } catch (Exception ignored) {}
            synchronized (tsLock) {
                if (v.all.isEmpty() || (a != null && a.all.isEmpty())) { json(out, r, 404, err("none")); return; }
                int i = v.from, j = 0;
                while (i + 1 < v.all.size() - RAW_EDGE + 1 && v.all.get(i + 1).t <= at) i++;
                if (a != null) { j = a.from; while (j + 1 < a.all.size() && a.all.get(j + 1).t <= v.all.get(i).t + 100) j++; }
                raw.plays.put(++raw.n, new int[] { i, j, 0, 0 }); raw.plays.remove(raw.n - 20);
                String q = "?id=" + t.id + "&s=" + raw.n + "\n", res = attr(raw.inf, "RESOLUTION", ""), cod = attr(raw.inf, "CODECS", ""), bw = attr(raw.inf, "BANDWIDTH", "");
                b.append("#EXTM3U\n#EXT-X-VERSION:7\n");
                if (a != null) {
                    String name = raw.snd[4].replaceAll("[\"\r\n]", "");
                    b.append("#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"").append(name.isEmpty() ? "Audio" : name).append("\"").append(raw.snd[3].matches("[\\w-]+") ? ",LANGUAGE=\"" + raw.snd[3] + "\"" : "")
                     .append(",DEFAULT=YES,AUTOSELECT=YES,URI=\"a.m3u8").append(q.trim()).append("\"\n");
                }
                b.append("#EXT-X-STREAM-INF:BANDWIDTH=").append(bw.matches("\\d{1,12}") ? bw : "5000000").append(res.matches("\\d+x\\d+") ? ",RESOLUTION=" + res : "")
                 .append(cod.matches("[\\w.,\\- ]+") ? ",CODECS=\"" + cod + "\"" : "").append(a != null ? ",AUDIO=\"a\"" : "").append("\nv.m3u8").append(q);
            }
            send(out, r, 200, M3, b.toString().getBytes(StandardCharsets.UTF_8));
            return;
        }
        if (p.equals("/ts/v.m3u8") || p.equals("/ts/a.m3u8")) {
            int w = p.equals("/ts/a.m3u8") ? 1 : 0; RawTrack k = w == 1 ? a : v; int[] play = null;
            synchronized (tsLock) {
                try { play = raw.plays.get(Integer.parseInt(r.q.get("s"))); } catch (Exception ignored) {}
                if (play != null && k != null && play[w] < k.all.size()) {
                    int from = play[w], to = k.all.size(); RawSeg first = k.all.get(from);
                    /* its first reading: the first pieces alone. A player starts a live list near its end: at the moment asked for
                       this way, whatever the player; the next reading has everything up to now */
                    if (play[2 + w]++ == 0) to = Math.min(to, from + RAW_EDGE);
                    b.append("#EXTM3U\n#EXT-X-VERSION:").append(first.map >= 0 ? 7 : 3).append("\n#EXT-X-TARGETDURATION:").append((int) k.td).append("\n#EXT-X-MEDIA-SEQUENCE:").append(from)
                     .append("\n#EXT-X-DISCONTINUITY-SEQUENCE:").append(first.d).append("\n#EXT-X-START:TIME-OFFSET=0\n").append(rawHead(t, first)).append(first.line.substring(first.bare));
                    for (int i = from + 1; i < to; i++) b.append(k.all.get(i).line);
                    if (!t.err.isEmpty() && !t.live) b.append("#EXT-X-ENDLIST\n");
                }
            }
            if (b.length() == 0) { json(out, r, 404, err("none")); return; }
            send(out, r, 200, M3, b.toString().getBytes(StandardCharsets.UTF_8));
            return;
        }
        Matcher m = Pattern.compile("^/ts/p/([vam]\\d+\\.(\\w+))$").matcher(p);
        File f = m.find() ? new File(tsDir(), m.group(1)) : null;
        long size = f != null ? f.length() : 0;
        if (size == 0) { json(out, r, 404, err("none")); return; }
        String x = m.group(2), type = x.equals("ts") ? "video/mp2t" : x.equals("aac") ? "audio/aac" : x.equals("mp3") ? "audio/mpeg" : x.equals("ec3") ? "audio/eac3" : x.equals("ac3") ? "audio/ac3" : "video/mp4";
        long lo = 0, hi = size - 1;
        Matcher g = Pattern.compile("^bytes=(\\d+)-(\\d*)$").matcher(r.range == null ? "" : r.range);
        boolean part = g.find();
        if (part) { lo = Long.parseLong(g.group(1)); if (!g.group(2).isEmpty()) hi = Math.min(hi, Long.parseLong(g.group(2))); }
        if (lo > hi) { send(out, r, 416, "text/plain", new byte[0]); return; }
        String o = allowOrigin(r);
        try (java.io.RandomAccessFile in = new java.io.RandomAccessFile(f, "r")) {
            r.sent = true;
            out.write(("HTTP/1.1 " + (part ? "206 Partial Content" : "200 OK") + "\r\n" + (o != null ? "Access-Control-Allow-Origin: " + o + "\r\nVary: Origin\r\n" : "") + "Content-Type: " + type + "\r\nCache-Control: no-store\r\nAccept-Ranges: bytes\r\n"
                + (part ? "Content-Range: bytes " + lo + "-" + hi + "/" + size + "\r\n" : "") + "Content-Length: " + (hi - lo + 1) + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            in.seek(lo);
            byte[] buf = new byte[65536]; long left = hi - lo + 1; int n;
            while (left > 0 && (n = in.read(buf, 0, (int) Math.min(buf.length, left))) > 0) { out.write(buf, 0, n); left -= n; }
            out.flush();
        }
    }
    /* The buffer from the piece of that moment, then the channel as it comes, until the player closes */
    private void tsStream(TsRec t, OutputStream out, long at) throws IOException {
        int n;
        synchronized (tsLock) {
            int i = 0;
            while (i + 1 < t.segs.size() && t.segs.get(i + 1).t <= at) i++;
            n = t.segs.isEmpty() ? 0 : t.segs.get(i).n;
        }
        out.write(("HTTP/1.1 200 OK\r\nContent-Type: video/mp2t\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        long pos = 0;
        byte[] buf = new byte[65536];
        java.io.RandomAccessFile f = null;
        try {
            while (tsRec == t && !t.stopped) {
                Seg cur = null;
                synchronized (tsLock) {
                    for (Seg sg : t.segs) if (sg.n == n) { cur = sg; break; }
                    if (cur == null) {
                        if (!t.segs.isEmpty() && t.segs.get(0).n > n) { n = t.segs.get(0).n; pos = 0; if (f != null) { f.close(); f = null; } continue; }
                        if (!t.err.isEmpty()) return;
                        try { tsLock.wait(1000); } catch (InterruptedException e) { return; }
                        continue;
                    }
                }
                if (f == null) f = new java.io.RandomAccessFile(cur.file, "r");
                f.seek(pos);
                int got = f.read(buf);
                if (got > 0) { out.write(buf, 0, got); pos += got; continue; }
                boolean done; long size;
                synchronized (tsLock) { done = cur.done; size = cur.bytes; }
                if (done && pos >= size) { f.close(); f = null; n++; pos = 0; continue; }
                if (!t.err.isEmpty()) return;
                synchronized (tsLock) { try { tsLock.wait(500); } catch (InterruptedException e) { return; } }
            }
        } finally { if (f != null) try { f.close(); } catch (IOException ignored) {} }
    }

    private boolean editOk(String k) {
        synchronized (lock) {
            boolean ok = editToken != null && k != null && k.equals(editToken) && System.currentTimeMillis() - editAt < EDIT_MS;
            if (ok) editAt = System.currentTimeMillis();                 // (2.4) each request of the phone keeps it alive
            return ok;
        }
    }
    private void editWrongCode() {
        synchronized (lock) { if (editToken != null && ++editWrong >= 20) { log("too many wrong editor codes: closed"); editToken = null; editData = null; editSaved = null; } }
    }
    /** The language of the phone's pages (tools/make-android.py makes them in English, French, Polish, Italian, Portuguese, German, Turkish, Spanish, Arabic and Chinese). */
    private static String pageLang(String lang) {
        String l = lang == null ? "" : lang.toLowerCase(Locale.US);
        return l.startsWith("fr") ? "fr" : l.startsWith("pl") ? "pl" : l.startsWith("it") ? "it" : l.matches("pt[-_](pt|ao|mz|cv|gw|st|tl)\\b.*") ? "pt-pt" : l.startsWith("pt") ? "pt" : l.startsWith("de") ? "de" : l.startsWith("tr") ? "tr" : l.startsWith("es") ? "es" : l.startsWith("ar") ? "ar" : l.startsWith("zh") ? "zh" : "en";
    }
    private String editPage(String lang, String token) {
        String name = (token != null ? "edit-" : "edit-expired-") + pageLang(lang) + ".html";
        try (InputStream in = ctx.getAssets().open("helper/" + name)) {
            String html = new String(readAll(in), StandardCharsets.UTF_8);
            return token != null ? html.replace("\"__APLTV_TOKEN__\"", JSONObject.quote(token)) : html;
        } catch (IOException e) {
            return "<!doctype html><meta charset=utf-8><p>APL TV</p>";
        }
    }
    private static String newToken() {
        String A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        SecureRandom r = new SecureRandom();
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < 8; i++) s.append(A.charAt(r.nextInt(A.length())));
        return s.toString();
    }
    private String phonePage(String lang, String token) {
        String name = (token != null ? "phone-" : "expired-") + pageLang(lang) + ".html";
        try (InputStream in = ctx.getAssets().open("helper/" + name)) {
            String html = new String(readAll(in), StandardCharsets.UTF_8);
            return token != null ? html.replace("\"__APLTV_TOKEN__\"", JSONObject.quote(token)) : html;
        } catch (IOException e) {
            return "<!doctype html><meta charset=utf-8><p>APL TV</p>";
        }
    }

    /* (2.1.4) GET /bt/proxy/d=<site>&h=<name:value>…/<path>?<query>: a Stremio addon's link that needs headers the
       player can't send itself (behaviorHints.proxyHeaders), made by js/stremio.js linkOf, as Stremio's own server does
       and as service.js proxyStream on the TVs (#84): asked of the site with those headers and the player's byte range,
       passed on as it comes. These links answered 404 before. */
    private void proxy(Req r, OutputStream out) throws IOException {
        Matcher m = Pattern.compile("^/bt/proxy/([^/]+)(/.*)?$").matcher(r.path);
        String site = "";
        Map<String, String> given = new HashMap<>();
        if (m.find()) for (String kv : m.group(1).split("&")) {
            int i = kv.indexOf('=');
            String k = i < 0 ? kv : kv.substring(0, i), v;
            try { v = URLDecoder.decode(i < 0 ? "" : kv.substring(i + 1), "UTF-8"); } catch (Exception e) { continue; }
            if (k.equals("d")) site = v.replaceAll("/+$", "");
            else if (k.equals("h")) { int c = v.indexOf(':'); if (c > 0) given.put(v.substring(0, c).trim(), v.substring(c + 1).trim()); }
        }
        if (!site.matches("(?i)^https?://[^/?#\\s]+$")) { json(out, r, 400, err("bad proxy link")); return; }
        String target = site + (m.group(2) != null ? m.group(2) : "/") + (r.query.isEmpty() ? "" : "?" + r.query);
        boolean head = "HEAD".equals(r.method), hasUa = false;
        HttpURLConnection c = null;
        int status = 0;
        for (int hops = 0; ; hops++) {
            c = (HttpURLConnection) new URL(target).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setRequestMethod(head ? "HEAD" : "GET");
            c.setRequestProperty("Accept-Encoding", "identity");      // the bytes as they are: the player's ranges count them
            for (Map.Entry<String, String> h : given.entrySet()) {
                if (h.getKey().matches("(?i)^(host|connection|content-length|transfer-encoding)$")) continue;
                c.setRequestProperty(h.getKey(), h.getValue());
                if (h.getKey().equalsIgnoreCase("user-agent")) hasUa = true;
            }
            if (!hasUa) c.setRequestProperty("User-Agent", r.ua != null ? r.ua : UA);
            if (r.range != null) c.setRequestProperty("Range", r.range);
            try { status = c.getResponseCode(); }
            catch (IOException e) { c.disconnect(); log("stremio proxy: " + e.getMessage()); json(out, r, 502, err(String.valueOf(e.getMessage()))); return; }
            String loc = c.getHeaderField("Location");
            if (status >= 300 && status < 400 && loc != null && hops < 5) { target = new URL(new URL(target), loc).toString(); c.disconnect(); continue; }
            break;
        }
        if (status >= 400) log("stremio proxy: HTTP " + status + " from " + redact(target).replaceAll("^(https?://[^/]+).*$", "$1"));
        StringBuilder hd = new StringBuilder("HTTP/1.1 ").append(status).append(status == 200 ? " OK" : status == 206 ? " Partial Content" : " Status").append("\r\n");
        String o = allowOrigin(r);
        if (o != null) hd.append("Access-Control-Allow-Origin: ").append(o).append("\r\nVary: Origin\r\n");
        String[][] keep = { { "Content-Type", "content-type" }, { "Content-Length", "content-length" }, { "Content-Range", "content-range" },
                            { "Accept-Ranges", "accept-ranges" }, { "Last-Modified", "last-modified" }, { "ETag", "etag" } };
        boolean ranges = false;
        for (String[] k : keep) {
            String v = c.getHeaderField(k[1]);
            if (v == null) continue;
            hd.append(k[0]).append(": ").append(v).append("\r\n");
            if (k[1].equals("accept-ranges")) ranges = true;
        }
        if (!ranges && status == 206) hd.append("Accept-Ranges: bytes\r\n");
        hd.append("Connection: close\r\n\r\n");
        r.sent = true;
        BufferedOutputStream bo = new BufferedOutputStream(out, 65536);
        try {
            bo.write(hd.toString().getBytes(StandardCharsets.UTF_8));
            if (!head) {
                InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                if (in != null) {
                    byte[] buf = new byte[65536];
                    int n;
                    boolean live = c.getHeaderField("Content-Length") == null;          // (2.5) a radio (js/radio.js): each piece at once, not 64 KB (4 s) at a time
                    try { while ((n = in.read(buf)) > 0) { bo.write(buf, 0, n); if (live) bo.flush(); } } finally { try { in.close(); } catch (IOException ignored) {} }
                }
            }
            bo.flush();
        } finally { c.disconnect(); }       // the player left (a seek, Back): the site is let go
    }

    /* ---------- outgoing requests (redirects, gzip, providers with a broken certificate) ---------- */
    /* (2.4) A Nuvio provider's request (js/nuvio.js): someone else's code, run in the app's sandbox; only its requests
       come here, as it wrote them (method, headers, body, redirects followed or not). The answer back whole as JSON
       { status, url, headers, body }. Public addresses only, unless the provider's repository is itself on the home
       network (lan). */
    private static boolean nvPrivate(String host) {
        String h = host == null ? "" : host.toLowerCase(Locale.US).replaceAll("^\\[|\\]$", "");
        return h.isEmpty() || h.equals("localhost") || h.endsWith(".local") || h.matches("^(127|10|0)\\..*") || h.startsWith("192.168.") || h.matches("^172\\.(1[6-9]|2\\d|3[01])\\..*")
            || h.startsWith("169.254.") || h.equals("::1") || h.equals("::") || h.matches("^f[cd][0-9a-f]{2}:.*") || h.startsWith("fe80:");
    }
    /* (2.4) The name alone said nothing: localtest.me or 192-168-1-1.nip.io lead to this device or the home network, as
       2130706433 (127.0.0.1 in one number) or [::ffff:127.0.0.1] do. Every address of the name is checked (service.js
       does the same); plain http goes to the address checked, https by its name (Android keeps the answer 2 s, and a
       certificate for that name is needed: a device of the home network has none). */
    private static boolean nvBadV4(int a, int b, int c) {
        return a == 0 || a == 10 || a == 127 || (a == 100 && b >= 64 && b <= 127) || (a == 169 && b == 254) || (a == 172 && b >= 16 && b <= 31)
            || (a == 192 && b == 168) || (a == 192 && b == 0 && c == 0) || (a == 198 && (b == 18 || b == 19)) || a >= 224;
    }
    private static boolean nvBadIp(byte[] x) {
        if (x == null) return true;
        if (x.length == 4) return nvBadV4(x[0] & 255, x[1] & 255, x[2] & 255);
        if (x.length != 16) return true;
        int[] g = new int[8];
        for (int i = 0; i < 8; i++) g[i] = ((x[2 * i] & 255) << 8) | (x[2 * i + 1] & 255);
        if (g[0] == 0 && g[1] == 0 && g[2] == 0 && g[3] == 0 && g[4] == 0) return g[5] != 0xffff || nvBadV4(g[6] >> 8, g[6] & 255, g[7] >> 8);   // ::ffff:a.b.c.d, ::1, ::
        if (g[0] == 0x64 && g[1] == 0xff9b) return g[2] != 0 || g[3] != 0 || g[4] != 0 || g[5] != 0 || nvBadV4(g[6] >> 8, g[6] & 255, g[7] >> 8);   // NAT64
        if (g[0] == 0x2002) return nvBadV4(g[1] >> 8, g[1] & 255, g[2] >> 8);                                                                 // 6to4
        return (g[0] & 0xfe00) == 0xfc00 || (g[0] & 0xffc0) == 0xfe80 || (g[0] & 0xffc0) == 0xfec0 || (g[0] & 0xff00) == 0xff00
            || (g[0] == 0x2001 && g[1] == 0xdb8) || (g[0] == 0x100 && g[1] == 0 && g[2] == 0 && g[3] == 0);
    }
    // an IPv4 address written as one number or in hex (2130706433, 0x7f.1), as browsers read it; "" when it is not one
    static String nvAton(String h) {
        String[] p = h.split("\\.", -1);
        if (p.length > 4) return "";
        long[] n = new long[p.length];
        for (int i = 0; i < p.length; i++) {
            String x = p[i];
            try {
                if (x.matches("(?i)^0x[0-9a-f]*$")) n[i] = x.length() > 2 ? Long.parseLong(x.substring(2), 16) : 0;
                else if (x.matches("^0[0-7]+$")) n[i] = Long.parseLong(x, 8);
                else if (x.matches("^\\d+$")) n[i] = Long.parseLong(x);
                else return "";
            } catch (NumberFormatException e) { return ""; }
        }
        for (int i = 0; i < p.length - 1; i++) if (n[i] > 255) return "";
        long last = n[p.length - 1], max = 1L << (8 * (5 - p.length));
        if (last >= max) return "";
        long[] o = new long[4];
        for (int i = 0; i < p.length - 1; i++) o[i] = n[i];
        for (int i = 3; i >= p.length - 1; i--) { o[i] = last % 256; last /= 256; }
        return o[0] + "." + o[1] + "." + o[2] + "." + o[3];
    }
    // the helper's own ports (8765, and the next ones the computers' and TVs' helpers take): never asked by a provider
    private boolean nvHelperPort(int p) { return (p >= PORT && p <= PORT_LAST) || p == port; }
    private JSONObject nvFetch(String target, String method, Map<String, String> hd, String body, boolean manual, int t, boolean lan, int hops) throws Exception {
        URL url = new URL(target);
        String proto = url.getProtocol().toLowerCase(Locale.US), host = url.getHost() == null ? "" : url.getHost().toLowerCase(Locale.US).replaceAll("^\\[|\\]$", "");
        int port = url.getPort() > 0 ? url.getPort() : url.getDefaultPort();
        if (!(proto.equals("http") || proto.equals("https")) || host.isEmpty() || nvHelperPort(port) || (!lan && nvPrivate(host))) throw new IOException("address refused");
        String num = nvAton(host);
        InetAddress[] all = num.isEmpty() ? InetAddress.getAllByName(host) : new InetAddress[] { InetAddress.getByName(num) };
        if (all == null || all.length == 0) throw new IOException("address refused");
        // every address of the name: the home network only for a repository that is on it
        if (!lan) for (InetAddress a : all) if (nvBadIp(a.getAddress())) throw new IOException("address refused");
        InetAddress pick = all[0];
        for (InetAddress a : all) if (a instanceof Inet4Address) { pick = a; break; }
        URL to = url;
        if (proto.equals("http")) {
            String lit = pick.getHostAddress();
            int z = lit.indexOf('%');
            if (z >= 0) lit = lit.substring(0, z);
            to = new URL("http", pick instanceof Inet4Address ? lit : "[" + lit + "]", port, url.getFile());
        }
        HttpURLConnection c = (HttpURLConnection) to.openConnection();
        try {
            if (to != url) c.setRequestProperty("Host", url.getHost() + (url.getPort() > 0 ? ":" + url.getPort() : ""));
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(t); c.setReadTimeout(t);
            c.setRequestMethod(method);
            c.setRequestProperty("User-Agent", UA);
            c.setRequestProperty("Accept", "*/*");
            c.setRequestProperty("Accept-Encoding", "gzip");
            for (Map.Entry<String, String> e : hd.entrySet()) if (!e.getKey().equalsIgnoreCase("x-apl-nv")) c.setRequestProperty(e.getKey(), e.getValue());
            c.setRequestProperty("X-APL-NV", "1");          // (2.4) the helper refuses any request that carries it (handle)
            if (body != null && !body.isEmpty() && !method.equals("GET") && !method.equals("HEAD")) {
                byte[] bb = body.getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true); c.setFixedLengthStreamingMode(bb.length);
                try (OutputStream o = c.getOutputStream()) { o.write(bb); }
            }
            int status = c.getResponseCode();
            String loc = c.getHeaderField("Location");
            if (!manual && status >= 300 && status < 400 && loc != null && hops < 8) {
                String next = new URL(url, loc).toString();
                // a form sent, then sent elsewhere: asked there with GET, as browsers do
                boolean toGet = status == 303 || ((status == 301 || status == 302) && method.equals("POST"));
                Map<String, String> h2 = new HashMap<>();
                for (Map.Entry<String, String> e : hd.entrySet()) if (!toGet || !e.getKey().equalsIgnoreCase("content-type")) h2.put(e.getKey(), e.getValue());
                return nvFetch(next, toGet ? "GET" : method, h2, toGet ? "" : body, false, t, lan, hops + 1);
            }
            JSONObject h = new JSONObject();
            for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                if (e.getKey() == null || e.getValue() == null) continue;
                StringBuilder v = new StringBuilder();
                for (String s : e.getValue()) { if (v.length() > 0) v.append(", "); v.append(s); }
                h.put(e.getKey().toLowerCase(Locale.US), v.toString());
            }
            InputStream in = null;
            try { in = status >= 400 ? c.getErrorStream() : method.equals("HEAD") ? null : c.getInputStream(); } catch (IOException ignored) {}
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            if (in != null) {
                String enc = c.getContentEncoding() == null ? "" : c.getContentEncoding().toLowerCase(Locale.US);
                if (enc.contains("gzip")) in = new GZIPInputStream(in, 65536);
                byte[] buf = new byte[65536]; int n;
                try { while ((n = in.read(buf)) > 0) { bo.write(buf, 0, n); if (bo.size() > 6 * 1024 * 1024) throw new IOException("too big"); } }
                finally { in.close(); }
            }
            JSONObject o = new JSONObject();
            o.put("status", status); o.put("url", target); o.put("headers", h); o.put("body", new String(bo.toByteArray(), StandardCharsets.UTF_8));
            return o;
        } finally { c.disconnect(); }
    }

    /* (2.4.4) a video's first two bytes under a player's name: the answer's status only */
    private int whoAsk(String target, String ua, int hops, boolean insecure) throws IOException {
        URL url = new URL(target);
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        if (insecure && c instanceof HttpsURLConnection) {
            ((HttpsURLConnection) c).setSSLSocketFactory(trustAll().getSocketFactory());
            ((HttpsURLConnection) c).setHostnameVerifier((h, s) -> true);
        }
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(9000); c.setReadTimeout(9000);
        c.setRequestProperty("User-Agent", ua.isEmpty() ? UA : ua);
        c.setRequestProperty("Accept", "*/*"); c.setRequestProperty("Accept-Encoding", "identity"); c.setRequestProperty("Range", "bytes=0-1"); c.setRequestProperty("Connection", "close");
        try {
            int status = c.getResponseCode();
            String next = c.getHeaderField("Location"), type = c.getContentType();
            if (status >= 300 && status < 400 && next != null && hops < 6) return whoAsk(new URL(url, next).toString(), ua, hops + 1, insecure);
            return status < 300 && type != null && type.toLowerCase(Locale.US).contains("text/html") ? 403 : status;
        } catch (javax.net.ssl.SSLException e) {
            if (!insecure && tlsMayRelax(url.getHost())) return whoAsk(target, ua, hops, true);
            throw e;
        } finally { c.disconnect(); }
    }
    private static final class Got implements AutoCloseable {
        int status; String type = ""; InputStream in; HttpURLConnection conn;
        @Override public void close() { try { if (in != null) in.close(); } catch (IOException ignored) {} if (conn != null) conn.disconnect(); }
    }
    private Got get(String target, int timeoutMs) throws IOException { return get(target, timeoutMs, 0, false, null); }
    private Got get(String target, int timeoutMs, int hops, boolean insecure) throws IOException { return get(target, timeoutMs, hops, insecure, null); }
    private Got get(String target, int timeoutMs, int hops, boolean insecure, java.util.Map<String, String> extra) throws IOException {
        URL url = new URL(target);
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        if (insecure && c instanceof HttpsURLConnection) {
            HttpsURLConnection hc = (HttpsURLConnection) c;
            hc.setSSLSocketFactory(trustAll().getSocketFactory());
            hc.setHostnameVerifier((h, s) -> true);
        }
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(Math.min(timeoutMs, 20000));
        c.setReadTimeout(Math.min(timeoutMs, 60000));
        c.setRequestProperty("User-Agent", UA);
        c.setRequestProperty("Accept-Encoding", "gzip");
        c.setRequestProperty("Accept", "*/*");
        if (extra != null) for (java.util.Map.Entry<String, String> h : extra.entrySet()) c.setRequestProperty(h.getKey(), h.getValue());   // a Stalker portal's own headers
        int status;
        try { status = c.getResponseCode(); }
        catch (javax.net.ssl.SSLException e) {
            c.disconnect();
            if (!insecure && target.toLowerCase(Locale.US).startsWith("https:") && tlsMayRelax(url.getHost())) {
                log("certificate not valid (" + e.getMessage() + "), retried without the check");
                return get(target, timeoutMs, hops, true, extra);
            }
            throw e;
        }
        if (!insecure && c instanceof HttpsURLConnection) tlsVerified(url.getHost());
        if (status >= 300 && status < 400 && c.getHeaderField("Location") != null && hops < 6) {
            String next = new URL(url, c.getHeaderField("Location")).toString();
            c.disconnect();
            return get(next, timeoutMs, hops + 1, insecure, extra);
        }
        Got g = new Got();
        g.conn = c; g.status = status; g.type = c.getContentType() == null ? "" : c.getContentType();
        InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
        if (in == null) in = new java.io.ByteArrayInputStream(new byte[0]);
        String enc = c.getContentEncoding() == null ? "" : c.getContentEncoding().toLowerCase(Locale.US);
        if (enc.contains("gzip")) in = new GZIPInputStream(in, 65536);
        // A .gz file served as is: opened when its first bytes say gzip
        PushbackInputStream pb = new PushbackInputStream(new BufferedInputStream(in, 65536), 2);
        int b0 = pb.read(), b1 = b0 < 0 ? -1 : pb.read();
        if (b1 >= 0) pb.unread(b1);
        if (b0 >= 0) pb.unread(b0);
        g.in = b0 == 0x1f && b1 == 0x8b ? new GZIPInputStream(pb, 65536) : pb;
        return g;
    }
    /* (2.0) A server that showed a valid certificate once never gets the second try without the check: someone on the
       network could break its certificate on purpose to read a provider's login. Only a server whose own certificate
       was never valid (many IPTV providers) gets it. The servers' names kept in the app's own settings (tls_ok). */
    private void tlsVerified(String host) {
        if (host == null || host.isEmpty()) return;
        android.content.SharedPreferences p = ctx.getSharedPreferences("tls_ok", Context.MODE_PRIVATE);
        String h = host.toLowerCase(Locale.US);
        if (!p.getBoolean(h, false)) p.edit().putBoolean(h, true).apply();
    }
    private boolean tlsMayRelax(String host) {
        if (host == null) return false;
        boolean seen = ctx.getSharedPreferences("tls_ok", Context.MODE_PRIVATE).getBoolean(host.toLowerCase(Locale.US), false);
        if (seen) log("certificate not valid for a server that had a valid one: refused (" + host + ")");
        return !seen;
    }
    private static SSLContext trustAll() {
        try {
            SSLContext s = SSLContext.getInstance("TLS");
            s.init(null, new TrustManager[]{new X509TrustManager() {
                public void checkClientTrusted(X509Certificate[] c, String a) {}
                public void checkServerTrusted(X509Certificate[] c, String a) {}
                public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            }}, new SecureRandom());
            return s;
        } catch (Exception e) { throw new RuntimeException(e); }
    }
    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[65536]; int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        return b.toByteArray();
    }

    /* ---------- XMLTV, read as it arrives ---------- */
    private static final class Prog { long st, sp; String title, desc, pic; }
    private static final class Epg {
        long at, used, from, to; int count, cut; volatile boolean ready = false; Exception error;
        final Map<String, List<Prog>> chans = new HashMap<>();
        final Map<String, String> names = new HashMap<>();
    }
    private final ConcurrentHashMap<String, Epg> epgCache = new ConcurrentHashMap<>();
    /* A guide is hundreds of megabytes on some providers and a TV has a slow processor: blocks, attributes and
       times are read by hand (indexOf), and regexes are kept for the few programmes that pass the time window. */
    private static final String ID = "id=\"", CH = "channel=\"", START = "start=\"", STOP = "stop=\"";
    private static final Pattern TITLE = Pattern.compile("<title[^>]*>(.*?)</title>", Pattern.DOTALL), DESC = Pattern.compile("<desc[^>]*>(.*?)</desc>", Pattern.DOTALL),
        NAME = Pattern.compile("<display-name[^>]*>(.*?)</display-name>", Pattern.DOTALL), PIC = Pattern.compile("<icon[^>]*src=\"([^\"]*)\""),
        // (2.2, #105) a backdrop before the icon (often a poster), and the guide's TMDB id (js: service.js progPic)
        BACKDROP = Pattern.compile("<image\\b[^>]*\\btype=\"backdrop\"[^>]*>\\s*([^<\\s]+)\\s*</image>"), LANDPIC = Pattern.compile("<image\\b[^>]*\\borient=\"L\"[^>]*>\\s*([^<\\s]+)\\s*</image>"),
        TMDBID = Pattern.compile("<episode-num[^>]*system=\"themoviedb(?:\\.org)?\"[^>]*>\\s*(movie|tv)/(\\d+)", Pattern.CASE_INSENSITIVE),
        GENRE = Pattern.compile("<category[^>]*>\\s*([^<\\s][^<]{0,59})</category>"), AGE = Pattern.compile("<rating[^>]*>\\s*<value>\\s*([^<\\s][^<]{0,11})</value>"),
        CDATA = Pattern.compile("<!\\[CDATA\\[(.*?)\\]\\]>", Pattern.DOTALL), ENT = Pattern.compile("&(amp|lt|gt|quot|apos|#(\\d+)|#x([0-9a-fA-F]+));");

    // <new/>: never shown before. Always the last of progPic's lines, and sent alone for the hours without pictures (progs)
    private static final Pattern NEW = Pattern.compile("<new\\s*/?>");
    private static final String IS_NEW = "\nnew";

    private static String grab(Pattern p, String s) { Matcher m = p.matcher(s); return m.find() ? m.group(1) : null; }
    private static String progPic(String inner) {
        String url = null;
        if (inner.contains("<image")) { url = grab(BACKDROP, inner); if (url == null) url = grab(LANDPIC, inner); }
        if (url == null) url = grab(PIC, inner);
        url = url == null ? "" : decodeXml(url).trim();
        if (inner.contains("themoviedb")) {
            Matcher m = TMDBID.matcher(inner);
            if (m.find()) url += "\ntmdb:" + m.group(1).toLowerCase() + "/" + m.group(2);
        }
        // its genre and its age rating, for the Guide's header (js/epg.js factsOf)
        String cat = decodeXml(grab(GENRE, inner)).trim(), age = decodeXml(grab(AGE, inner)).trim();
        if (!cat.isEmpty()) url += "\ncat:" + cat;
        if (!age.isEmpty()) url += "\nage:" + age;
        if (NEW.matcher(inner).find()) url += IS_NEW;
        return url.isEmpty() ? null : url;
    }
    /* A programme's episode, put before its plot (#67), as in service.js: <episode-num system="onscreen"> ("S13E06"),
       else xmltv_ns ("12.5." counts from zero), and its <sub-title> */
    private static final Pattern SUB = Pattern.compile("<sub-title[^>]*>(.*?)</sub-title>", Pattern.DOTALL),
        ONSCREEN = Pattern.compile("<episode-num[^>]*system=\"onscreen\"[^>]*>(.*?)</episode-num>", Pattern.DOTALL),
        XMLTV_NS = Pattern.compile("<episode-num[^>]*system=\"xmltv_ns\"[^>]*>(.*?)</episode-num>", Pattern.DOTALL);
    private static int firstNum(String s) { try { return Integer.parseInt(s.split("/")[0].trim()); } catch (Exception e) { return -1; } }
    private static String epLine(String inner, String title) {
        if (inner.indexOf("<episode-num") < 0 && inner.indexOf("<sub-title") < 0) return "";
        String sub = decodeXml(grab(SUB, inner)).trim(), on = decodeXml(grab(ONSCREEN, inner)).trim(), num = "";
        if (!on.isEmpty() && on.length() <= 24) num = on;
        else {
            String ns = grab(XMLTV_NS, inner);
            if (ns != null) {
                String[] p = ns.replaceAll("\\s", "").split("\\.", -1);
                int s = p.length > 0 ? firstNum(p[0]) : -1, e = p.length > 1 ? firstNum(p[1]) : -1;
                if (e >= 0) num = (s >= 0 ? String.format(java.util.Locale.ROOT, "S%02d", s + 1) : "") + String.format(java.util.Locale.ROOT, "E%02d", e + 1);
                else if (s >= 0) num = String.format(java.util.Locale.ROOT, "S%02d", s + 1);
            }
        }
        if (sub.equals(title)) sub = "";
        return num.isEmpty() ? sub : sub.isEmpty() ? num : num + " · " + sub;
    }
    private static String withEp(String inner, String title, String desc) {
        String ep = epLine(inner, title), d = ep.isEmpty() ? desc : desc.isEmpty() ? ep : ep + "\n" + desc;
        return d.length() > 320 ? d.substring(0, 320) : d;
    }
    /* The value of an attribute, given as its name with the opening quote (id="); null when it is not there */
    private static String grab(String key, String s) {
        int a = s.indexOf(key);
        if (a < 0) return null;
        a += key.length();
        int b = s.indexOf('"', a);
        return b < 0 ? null : s.substring(a, b);
    }
    static String decodeXml(String s) {
        if (s == null) return "";
        if (s.indexOf('&') < 0 && s.indexOf("<![CDATA[") < 0) return s.trim();
        s = CDATA.matcher(s).replaceAll("$1");
        if (s.indexOf('&') < 0) return s.trim();
        Matcher m = ENT.matcher(s);
        StringBuffer b = new StringBuffer();
        while (m.find()) {
            String r;
            if (m.group(2) != null) r = new String(Character.toChars(Integer.parseInt(m.group(2))));
            else if (m.group(3) != null) r = new String(Character.toChars(Integer.parseInt(m.group(3), 16)));
            else switch (m.group(1).toLowerCase(Locale.US)) { case "amp": r = "&"; break; case "lt": r = "<"; break; case "gt": r = ">"; break; case "quot": r = "\""; break; default: r = "'"; }
            m.appendReplacement(b, Matcher.quoteReplacement(r));
        }
        m.appendTail(b);
        return b.toString().trim();
    }
    private static boolean digits(String s, int at, int n) {
        if (at + n > s.length()) return false;
        for (int i = at; i < at + n; i++) { char c = s.charAt(i); if (c < '0' || c > '9') return false; }
        return true;
    }
    private static int num(String s, int at, int n) { int v = 0; for (int i = at; i < at + n; i++) v = v * 10 + (s.charAt(i) - '0'); return v; }
    /* "20261112183000 +0100" in milliseconds, 0 when it is not a time. No Calendar and no regex: this runs
       twice for every programme of the guide. */
    static long xmltvTime(String s) {
        if (s == null) return 0;
        int n = s.length(), i = 0;
        while (i < n && s.charAt(i) <= ' ') i++;
        if (!digits(s, i, 12)) return 0;
        int y = num(s, i, 4), mo = num(s, i + 4, 2), d = num(s, i + 6, 2), h = num(s, i + 8, 2), mi = num(s, i + 10, 2), sec = 0;
        int p = i + 12;
        if (digits(s, p, 2)) { sec = num(s, p, 2); p += 2; }
        y += (mo - 1) / 12; mo = (mo - 1) % 12 + 1;                        // month 13 rolls over, as Calendar did
        int yy = mo <= 2 ? y - 1 : y;                                      // days since 1970-01-01 (civil calendar)
        long era = (yy >= 0 ? yy : yy - 399) / 400, yoe = yy - era * 400;
        long doy = (153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5 + d - 1, doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        long t = (era * 146097 + doe - 719468) * 86400000L + ((h * 60L + mi) * 60L + sec) * 1000L;
        while (p < n && Character.isWhitespace(s.charAt(p))) p++;
        if (p < n && (s.charAt(p) == '+' || s.charAt(p) == '-') && digits(s, p + 1, 4)) {
            int sign = s.charAt(p) == '-' ? -1 : 1;
            t -= sign * (num(s, p + 1, 2) * 60L + num(s, p + 3, 2)) * 60000L;
        }
        return t;
    }
    /* (3.1) how many guides are being read now (MainActivity: no pass of Java's memory meanwhile) */
    private final java.util.concurrent.atomic.AtomicInteger guidesRead = new java.util.concurrent.atomic.AtomicInteger();
    boolean readsGuide() { return guidesRead.get() > 0; }
    /* Reads a guide block by block; each <channel> or <programme> goes to "each" */
    private interface Blocks { void each(boolean programme, String attrs, String inner); }
    /* A guide whose server only lets some players in: the name the app learned for it, or VLC after a refusal
       (403) under APL TV's own name */
    private static final String VLC_UA = "VLC/3.0.21 LibVLC/3.0.21";
    private final ConcurrentHashMap<String, String> epgUa = new ConcurrentHashMap<>();
    private void learnUa(JSONObject b) { String ua = b.optString("ua"); if (!ua.isEmpty() && ua.length() < 200) epgUa.put(b.optString("url"), ua); }
    private void readXmltv(String target, int timeoutMs, Blocks each) throws IOException {
        String known = epgUa.get(target);
        Got first = get(target, timeoutMs, 0, false, known == null ? null : java.util.Collections.singletonMap("User-Agent", known));
        if ((first.status == 403 || first.status == 401) && known == null) {
            first.close();
            log("epg refused (" + first.status + "): asked again as VLC");
            first = get(target, timeoutMs, 0, false, java.util.Collections.singletonMap("User-Agent", VLC_UA));
            if (first.status == 200) epgUa.put(target, VLC_UA);
        }
        // Below the interface and the video: a guide can take minutes, and the remote must keep answering
        final int tid = android.os.Process.myTid(), before = android.os.Process.getThreadPriority(tid);
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);
        guidesRead.incrementAndGet();
        try (Got g = first) {
            if (g.status != 200) throw new IOException("HTTP " + g.status);
            Reader rd = new InputStreamReader(g.in, StandardCharsets.UTF_8);
            StringBuilder buf = new StringBuilder();
            char[] cb = new char[131072];
            int n;
            while ((n = rd.read(cb)) > 0) {
                buf.append(cb, 0, n);
                if (buf.length() < 262144) continue;
                int last = scan(buf.toString(), each);
                buf.delete(0, last);
                if (buf.length() > 4000000) buf.delete(0, buf.length() - 200000);   // a broken file: never grow without end
            }
            scan(buf.toString(), each);
        } finally {
            guidesRead.decrementAndGet();
            android.os.Process.setThreadPriority(before);
        }
    }
    /* Every whole <channel>...</channel> and <programme>...</programme> of s goes to "each"; returns where the
       last one ended, so the caller keeps the unfinished rest for the next read */
    static int scan(String s, Blocks each) {
        int last = 0, i = 0;
        final int len = s.length();
        while (true) {
            int lt = s.indexOf('<', i);
            if (lt < 0) break;
            boolean programme;
            if (s.startsWith("programme", lt + 1)) programme = true;
            else if (s.startsWith("channel", lt + 1)) programme = false;
            else { i = lt + 1; continue; }
            int after = lt + 1 + (programme ? 9 : 7);
            if (after >= len) break;                                       // the name is cut: wait for the rest
            char c = s.charAt(after);
            if (Character.isLetterOrDigit(c) || c == '_') { i = lt + 1; continue; }   // <channels>, <programmes>
            int gt = s.indexOf('>', after);
            if (gt < 0) break;
            String close = programme ? "</programme>" : "</channel>";
            int end = s.indexOf(close, gt + 1);
            if (end < 0) { i = lt + 1; continue; }                        // not closed (yet): the blocks after it still count
            each.each(programme, s.substring(after, gt), s.substring(gt + 1, end));
            i = last = end + close.length();
        }
        return last;
    }
    /* Sorted by start, and the programmes without their end ("stop": XMLTV lets them come so) given one: the start of the
       channel's next programme, an hour later for the last one (js: service.js guideEnds) */
    private static void sortEnds(List<Prog> l) {
        Collections.sort(l, (a, b) -> Long.compare(a.st, b.st));
        for (int i = 0, k, n = l.size(); i < n; i++) {
            Prog p = l.get(i);
            if (p.sp > p.st) continue;
            for (k = i + 1; k < n && l.get(k).st == p.st; ) k++;
            p.sp = k < n ? l.get(k).st : p.st + 3600000L;
        }
    }
    // not kept: over before from, or starting after to (one without its end: started more than a day before from)
    private static boolean skip(long st, long sp, long from, long to) { return (sp > st ? sp < from : st < from - 86400000L) || st > to; }
    /* wantFrom, wantTo: the hours asked (Settings > TV Guide: up to 7 days each way). A copy read for fewer is read again */
    private Epg loadXmltv(String target, long wantFrom, long wantTo) throws Exception {
        Epg mine = new Epg(), e = epgCache.putIfAbsent(target, mine);
        if (e != null) {
            synchronized (e) { while (!e.ready) e.wait(1000); }
            // (4 hours less will do at the end: a copy up to 3 hours old ends that much sooner)
            if (e.error == null && System.currentTimeMillis() - e.at < 3 * 3600 * 1000L && e.from <= wantFrom && e.to >= wantTo - 4 * 3600 * 1000L) { e.used = System.currentTimeMillis(); return e; }
            epgCache.remove(target, e);
            // (3.6) read again for more hours: with those it had too (the past days asked, then the days to come: read again each time)
            if (e.error == null && e.to > 0) {
                long week = 8 * 86400 * 1000L, t = System.currentTimeMillis();
                return loadXmltv(target, Math.min(wantFrom, Math.max(e.from, t - week)), Math.max(wantTo, Math.min(e.to, t + week)));
            }
            return loadXmltv(target, wantFrom, wantTo);
        }
        final long from = Math.min(System.currentTimeMillis() - 6 * 3600 * 1000L, wantFrom), to = Math.max(System.currentTimeMillis() + 3 * 86400 * 1000L, wantTo);
        mine.from = from; mine.to = to;
        final Room room = new Room();
        log("epg: loading " + redact(target));
        try {
            readXmltv(target, 240000, (programme, attrs, inner) -> {
                if (!programme) {
                    String id = grab(ID, attrs);
                    if (id != null) mine.names.put(decodeXml(id), decodeXml(grab(NAME, inner)));
                    return;
                }
                long st = xmltvTime(grab(START, attrs)), sp = xmltvTime(grab(STOP, attrs));
                if (st == 0 || skip(st, sp, from, to)) return;
                if (room.full) { mine.cut++; return; }
                String ch = decodeXml(grab(CH, attrs));
                if (ch.isEmpty()) return;
                Prog p = new Prog();
                p.st = st; p.sp = sp; p.title = decodeXml(grab(TITLE, inner));
                if (room.light) { p.desc = ""; if (NEW.matcher(inner).find()) p.pic = IS_NEW; }
                else { p.desc = withEp(inner, p.title, decodeXml(grab(DESC, inner))); p.pic = progPic(inner); }
                List<Prog> l = mine.chans.get(ch);
                if (l == null) { l = new ArrayList<>(); mine.chans.put(ch, l); }
                l.add(p);
                if ((++mine.count & 2047) == 0) room(room, mine);
            });
            for (List<Prog> l : mine.chans.values()) sortEnds(l);
            mine.at = mine.used = System.currentTimeMillis();
            log("epg: " + mine.count + " programmes, " + mine.chans.size() + " channels" + (mine.cut > 0 ? ", " + mine.cut + " more left out (not enough memory)" : ""));
        } catch (Exception x) {
            mine.error = x; epgCache.remove(target, mine);
            log("epg failed: " + x.getMessage());
            throw x;
        } catch (OutOfMemoryError x) {
            mine.chans.clear(); mine.names.clear();
            IOException io = new IOException("not enough memory on this device for this guide");
            mine.error = io; epgCache.remove(target, mine);
            log("epg failed: not enough memory");
            throw io;
        } finally {
            synchronized (mine) { mine.ready = true; mine.notifyAll(); }
        }
        return mine;
    }
    /* A guide on a device with little memory (a Fire TV Stick has 1 to 2 GB for everything): past 70 % of what the app
       may use, the other guides kept here are let go and the programmes are kept without their description; past 85 %,
       the rest of this guide is left out. Before, a guide too big for the memory closed the whole app. */
    private static final class Room { boolean light, full; long gcAt; }
    private Boolean small = null;
    private void room(Room m, Epg keep) {
        Runtime rt = Runtime.getRuntime();
        if (small == null) small = Crash.small(ctx);
        /* A device with little memory (a Fire TV Stick: 1 GB for everything): the app's own limit is far more than the
           device can give while a video plays and the page is open; guides stay within 45 % of it there */
        long max = small ? rt.maxMemory() * 45 / 85 : rt.maxMemory(), used = rt.totalMemory() - rt.freeMemory();
        if (used < max / 10 * 7) return;
        long now = System.currentTimeMillis();
        if (now - m.gcAt > 5000) {                 // what is in use, not what is only waiting to be collected
            m.gcAt = now;
            for (Iterator<Map.Entry<String, Epg>> it = epgCache.entrySet().iterator(); it.hasNext(); ) { Epg e = it.next().getValue(); if (e != keep && e.ready) it.remove(); }
            rt.gc();
            used = rt.totalMemory() - rt.freeMemory();
        }
        if (!m.light && used >= max / 10 * 7) { m.light = true; log("epg: memory is short (" + (used >> 20) + " of " + (max >> 20) + " MB), programmes kept without their description"); }
        if (!m.full && used >= max / 100 * 85) { m.full = true; log("epg: memory is full (" + (used >> 20) + " of " + (max >> 20) + " MB), the rest of this guide is left out"); }
    }
    private static void progs(StringBuilder sb, List<Prog> list, long from, long to, long descUntil) {
        sb.append('[');
        boolean first = true;
        for (Prog p : list) {
            if (p.sp <= from || p.st >= to) continue;
            if (!first) sb.append(','); first = false;
            boolean full = p.st < descUntil;
            sb.append('[').append(p.st).append(',').append(p.sp).append(',').append(JSONObject.quote(p.title)).append(',').append(JSONObject.quote(full ? p.desc : ""));
            if (full && p.pic != null) sb.append(',').append(JSONObject.quote(p.pic));        // (2.0) the programme's picture, for the channel cards
            else if (p.pic != null && p.pic.endsWith(IS_NEW)) sb.append(',').append(JSONObject.quote(IS_NEW));
            sb.append(']');
        }
        sb.append(']');
    }

    /* A channel name reduced to letters and digits, without accents or quality ("France 2 HD" -> "france2").
       js/epg.js and service.js have the same function: all must agree. */
    static String compact(String s) {
        s = s == null ? "" : s.toLowerCase(Locale.ROOT);
        s = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("[\\u0300-\\u036f]", "");
        s = s.replaceFirst("^\\s*[a-z]{2,3}\\s*[-|:]\\s+", "");
        return s.replaceAll("\\b(uhd|fhd|hd|sd|4k|hevc|h265|raw|backup|\\d{3,4}p)\\b", " ").replace("+", "plus").replaceAll("[^a-z0-9]+", "");
    }
    private String matchXmltv(String target, JSONArray names, long from, long to) throws Exception {
        final Map<String, Boolean> want = new HashMap<>();
        for (int i = 0; i < names.length(); i++) want.put(names.optString(i), true);
        final Map<String, List<String>> idTo = new HashMap<>();
        final Map<String, List<Prog>> out = new HashMap<>();
        final int[] count = {0};
        final Room room = new Room();
        log("epg match: " + redact(target) + " for " + names.length() + " names");
        try {
        readXmltv(target, 180000, (programme, attrs, inner) -> {
            if (!programme) {
                String id = decodeXml(grab(ID, attrs));
                if (id.isEmpty()) return;
                // a channel asked by its guide id ("#id:" + its tvg-id, js/epg.js): U.and.GOLD.HD.uk found as it is (#32)
                String byId = "#id:" + id.toLowerCase(Locale.ROOT);
                if (want.remove(byId) != null) {
                    List<String> l = idTo.get(id);
                    if (l == null) { l = new ArrayList<>(); idTo.put(id, l); }
                    l.add(byId);
                }
                Matcher dn = NAME.matcher(inner);
                while (dn.find()) {
                    String c = compact(decodeXml(dn.group(1)));
                    if (!c.isEmpty() && want.remove(c) != null) {
                        List<String> l = idTo.get(id);
                        if (l == null) { l = new ArrayList<>(); idTo.put(id, l); }
                        l.add(c);
                    }
                }
                return;
            }
            List<String> who = idTo.get(decodeXml(grab(CH, attrs)));
            if (who == null) return;
            long st = xmltvTime(grab(START, attrs)), sp = xmltvTime(grab(STOP, attrs));
            if (st == 0 || skip(st, sp, from, to) || room.full) return;
            Prog p = new Prog();
            p.st = st; p.sp = sp; p.title = decodeXml(grab(TITLE, inner));
            if (room.light) { p.desc = ""; if (NEW.matcher(inner).find()) p.pic = IS_NEW; }
            else { p.desc = withEp(inner, p.title, decodeXml(grab(DESC, inner))); p.pic = progPic(inner); }
            for (String n : who) { List<Prog> l = out.get(n); if (l == null) { l = new ArrayList<>(); out.put(n, l); } l.add(p); }
            if ((++count[0] & 2047) == 0) room(room, null);
        });
        } catch (OutOfMemoryError x) {
            out.clear();
            log("epg match failed: not enough memory");
            throw new IOException("not enough memory on this device for this guide");
        }
        StringBuilder sb = new StringBuilder("{");
        boolean first = true;
        for (Map.Entry<String, List<Prog>> e : out.entrySet()) {
            sortEnds(e.getValue());
            if (!first) sb.append(','); first = false;
            sb.append(JSONObject.quote(e.getKey())).append(':');
            progs(sb, e.getValue(), from - 1, Long.MAX_VALUE, Long.MAX_VALUE);
        }
        log("epg match: " + out.size() + " channels, " + count[0] + " programmes");
        return sb.append('}').toString();
    }

    /* ---------- IMDb ratings: IMDb's daily file (personal and non-commercial use), as in service.js ---------- */
    private static final class Imdb {
        long at; int n; int[] ids; byte[] r;
        double find(String id) {
            int k;
            try { k = Integer.parseInt(id.startsWith("tt") ? id.substring(2) : id); } catch (Exception e) { return 0; }
            int i = Arrays.binarySearch(ids, 0, n, k);
            return i >= 0 ? (r[i] & 0xff) / 10.0 : 0;
        }
    }
    private volatile Imdb imdb = null;
    private final Object imdbLock = new Object();
    private Imdb loadImdb() throws Exception {
        synchronized (imdbLock) {
            if (imdb != null && System.currentTimeMillis() - imdb.at < IMDB_DAY) return imdb;
            File f = new File(ctx.getCacheDir(), "imdb.bin");
            if (f.exists()) {
                try (DataInputStream in = new DataInputStream(new BufferedInputStream(new FileInputStream(f), 65536))) {
                    Imdb t = new Imdb();
                    t.at = in.readLong(); t.n = in.readInt();
                    if (System.currentTimeMillis() - t.at < IMDB_DAY && t.n > 0 && t.n < 10000000) {
                        t.ids = new int[t.n]; t.r = new byte[t.n];
                        for (int i = 0; i < t.n; i++) t.ids[i] = in.readInt();
                        in.readFully(t.r);
                        log("imdb ratings: " + t.n + " titles from the cache");
                        return imdb = t;
                    }
                } catch (Exception ignored) {}
            }
            log("imdb ratings: downloading");
            long[] keys = new long[1 << 21];
            int n = 0;
            try (Got g = get("https://datasets.imdbws.com/title.ratings.tsv.gz", 180000)) {
                if (g.status != 200) throw new IOException("HTTP " + g.status);
                BufferedReader rd = new BufferedReader(new InputStreamReader(g.in, StandardCharsets.UTF_8), 1 << 16);
                String line;
                while ((line = rd.readLine()) != null) {
                    int t1 = line.indexOf('\t'), t2 = t1 < 0 ? -1 : line.indexOf('\t', t1 + 1);
                    if (t1 < 3 || t2 < 0 || !line.startsWith("tt")) continue;
                    try {
                        if (Integer.parseInt(line.substring(t2 + 1).trim()) < 5) continue;     // a handful of votes is not a rating
                        int id = Integer.parseInt(line.substring(2, t1));
                        int rate = (int) Math.round(Double.parseDouble(line.substring(t1 + 1, t2)) * 10);
                        if (id <= 0 || rate <= 0) continue;
                        if (n == keys.length) keys = Arrays.copyOf(keys, keys.length * 2);
                        keys[n++] = (long) id * 256 + rate;
                    } catch (NumberFormatException ignored) {}
                }
            }
            if (n < 1000) throw new IOException("only " + n + " ratings");
            Arrays.sort(keys, 0, n);
            Imdb t = new Imdb();
            t.at = System.currentTimeMillis(); t.n = n; t.ids = new int[n]; t.r = new byte[n];
            for (int i = 0; i < n; i++) { t.r[i] = (byte) (keys[i] % 256); t.ids[i] = (int) (keys[i] / 256); }
            log("imdb ratings: " + n + " titles");
            try (DataOutputStream o = new DataOutputStream(new BufferedOutputStream(new FileOutputStream(f), 65536))) {
                o.writeLong(t.at); o.writeInt(n);
                for (int i = 0; i < n; i++) o.writeInt(t.ids[i]);
                o.write(t.r);
            } catch (Exception ignored) {}
            return imdb = t;
        }
    }
}

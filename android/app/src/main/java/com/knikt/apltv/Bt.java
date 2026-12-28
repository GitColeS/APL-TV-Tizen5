package com.knikt.apltv;

import android.os.StatFs;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/* (2.0) APL TV's own torrent engine on Android: the one of app/service/service.js (BT), in Java. A torrent from your
   Stremio addons plays without Stremio's app nor a debrid service. Written for APL TV from BitTorrent's
   specifications (BEP 3 peers, BEP 5 DHT, BEP 9/10 metadata, BEP 11 peer exchange, BEP 15 UDP trackers) with
   Java's own classes only: nothing from outside.
     GET /bt/<info hash>/<file index>[?tr=tracker:udp://…]  the file with byte ranges, its pieces fetched in the order
                                                              they are watched (-1: the biggest video of the torrent)
     GET /bt/stats                                           the swarms, as JSON
   The pieces are small files in a rolling cache (the app's cache folder): the ones far behind what is watched go
   when it is full, all of a torrent 2 minutes after its last request. Download only: nothing is sent to others. */
final class Bt {
    interface Logger { void log(String m); }
    private static Logger logger = m -> {};
    private static File cacheDir;
    private static long cacheMax = 700L << 20;
    private static final Map<String, Torrent> torrents = new ConcurrentHashMap<>();
    private static final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private static final ExecutorService pool = Executors.newCachedThreadPool();
    private static final SecureRandom rnd = new SecureRandom();
    private static final int BLOCK = 16384, MAX_PEERS = 50, PIPE = 20, IDLE_MS = 120000;
    private static final long AHEAD = 48L << 20;
    private static final byte[] PEER_ID = new byte[20];
    static {
        System.arraycopy("-AP0200-".getBytes(StandardCharsets.US_ASCII), 0, PEER_ID, 0, 8);
        byte[] r = new byte[12]; rnd.nextBytes(r); System.arraycopy(r, 0, PEER_ID, 8, 12);
    }
    private static final String[] DEFAULT_TRACKERS = { "udp://tracker.opentrackr.org:1337/announce", "udp://open.demonii.com:1337/announce", "udp://open.stealth.si:80/announce",
        "udp://tracker.torrent.eu.org:451/announce", "udp://exodus.desync.com:6969/announce", "udp://tracker.openbittorrent.com:6969/announce",
        "udp://explodie.org:6969/announce", "udp://tracker.dler.org:6969/announce", "udp://opentracker.i2p.rocks:6969/announce" };
    private static final String[][] DHT_BOOT = { { "router.bittorrent.com", "6881" }, { "dht.transmissionbt.com", "6881" }, { "router.utorrent.com", "6881" }, { "dht.libtorrent.org", "25401" } };

    private static void log(String m) { try { logger.log(m); } catch (Exception ignored) {} }
    private static long now() { return System.currentTimeMillis(); }

    /* ---------- the cache: the app's cache folder, a third of the free space, 150 MB to 2 GB ---------- */
    static synchronized void setup(File base, Logger l) {
        if (cacheDir != null) return;
        if (l != null) logger = l;
        File d = new File(base, "bt");
        if (!d.exists()) d.mkdirs();
        if (!d.isDirectory() || !d.canWrite()) { log("bt: no cache folder"); return; }
        cacheDir = d;
        File[] old = d.listFiles();
        if (old != null) for (File f : old) rmdir(f);
        try { StatFs st = new StatFs(d.getPath()); cacheMax = Math.max(150L << 20, Math.min(2048L << 20, st.getAvailableBytes() / 3)); } catch (Exception ignored) {}
        log("bt: cache " + d.getPath() + ", up to " + (cacheMax >> 20) + " MB");
    }
    private static void rmdir(File d) {
        if (d == null) return;
        File[] fs = d.listFiles();
        if (fs != null) for (File f : fs) f.delete();
        d.delete();
    }

    /* ---------- bencode ---------- */
    private static final class BDec {
        final byte[] b; int i; int infoStart = -1, infoEnd = -1;
        BDec(byte[] b, int i) { this.b = b; this.i = i; }
        Object next() {
            if (i >= b.length) throw new IllegalStateException("bencode");
            byte c = b[i];
            if (c == 'i') { int e = indexOf('e', i); long v = Long.parseLong(new String(b, i + 1, e - i - 1, StandardCharsets.US_ASCII)); i = e + 1; return v; }
            if (c == 'l') { i++; List<Object> l = new ArrayList<>(); while (b[i] != 'e') l.add(next()); i++; return l; }
            if (c == 'd') {
                i++; Map<String, Object> d = new HashMap<>();
                while (b[i] != 'e') {
                    String k = new String((byte[]) next(), StandardCharsets.ISO_8859_1);
                    int s = i; Object v = next();
                    if (k.equals("info")) { infoStart = s; infoEnd = i; }
                    d.put(k, v);
                }
                i++; return d;
            }
            int colon = indexOf(':', i), n = Integer.parseInt(new String(b, i, colon - i, StandardCharsets.US_ASCII));
            if (n < 0 || colon + 1 + n > b.length) throw new IllegalStateException("bencode");
            byte[] s = Arrays.copyOfRange(b, colon + 1, colon + 1 + n);
            i = colon + 1 + n;
            return s;
        }
        private int indexOf(char ch, int from) { for (int k = from; k < b.length; k++) if (b[k] == ch) return k; throw new IllegalStateException("bencode"); }
    }
    @SuppressWarnings("unchecked")
    private static void benc(Object x, ByteArrayOutputStream o) {
        try {
            if (x instanceof byte[]) { byte[] s = (byte[]) x; o.write((s.length + ":").getBytes(StandardCharsets.US_ASCII)); o.write(s); }
            else if (x instanceof String) benc(((String) x).getBytes(StandardCharsets.UTF_8), o);
            else if (x instanceof Number) o.write(("i" + ((Number) x).longValue() + "e").getBytes(StandardCharsets.US_ASCII));
            else if (x instanceof List) { o.write('l'); for (Object v : (List<Object>) x) benc(v, o); o.write('e'); }
            else if (x instanceof Map) { o.write('d'); for (Map.Entry<String, Object> e : new TreeMap<>((Map<String, Object>) x).entrySet()) { benc(e.getKey(), o); benc(e.getValue(), o); } o.write('e'); }
        } catch (IOException ignored) {}
    }
    private static byte[] benc(Object x) { ByteArrayOutputStream o = new ByteArrayOutputStream(); benc(x, o); return o.toByteArray(); }
    private static Map<String, Object> map(Object... kv) { Map<String, Object> m = new HashMap<>(); for (int i = 0; i + 1 < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]); return m; }
    private static List<String> compactPeers(byte[] b) {
        List<String> out = new ArrayList<>();
        for (int i = 0; i + 6 <= b.length; i += 6) out.add((b[i] & 255) + "." + (b[i + 1] & 255) + "." + (b[i + 2] & 255) + "." + (b[i + 3] & 255) + ":" + (((b[i + 4] & 255) << 8) | (b[i + 5] & 255)));
        return out;
    }
    private static String hex(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format(Locale.US, "%02x", x)); return s.toString(); }

    /* ---------- trackers (UDP: BEP 15, HTTP: BEP 3) ---------- */
    private static void announceUdp(Torrent t, String url) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("(?i)^udp://([^:/]+):(\\d+)").matcher(url);
        if (!m.find()) return;
        try (DatagramSocket s = new DatagramSocket()) {
            s.setSoTimeout(6000);
            InetAddress host = InetAddress.getByName(m.group(1));
            int port = Integer.parseInt(m.group(2));
            int tid = rnd.nextInt();
            ByteBuffer c = ByteBuffer.allocate(16);
            c.putLong(0x41727101980L).putInt(0).putInt(tid);
            s.send(new DatagramPacket(c.array(), 16, host, port));
            byte[] rb = new byte[4096];
            DatagramPacket rp = new DatagramPacket(rb, rb.length);
            s.receive(rp);
            ByteBuffer r = ByteBuffer.wrap(rb, 0, rp.getLength());
            if (rp.getLength() < 16 || r.getInt(0) != 0 || r.getInt(4) != tid) return;
            long conn = r.getLong(8);
            tid = rnd.nextInt();
            ByteBuffer a = ByteBuffer.allocate(98);
            a.putLong(conn).putInt(1).putInt(tid).put(t.hashBuf).put(PEER_ID).putLong(0).putLong(t.info != null ? 1 : 0x7fffffffL).putLong(0)
             .putInt(2).putInt(0).putInt(rnd.nextInt()).putInt(-1).putShort((short) 6881);
            s.send(new DatagramPacket(a.array(), 98, host, port));
            rp = new DatagramPacket(rb, rb.length);
            s.receive(rp);
            r = ByteBuffer.wrap(rb, 0, rp.getLength());
            if (rp.getLength() >= 20 && r.getInt(0) == 1 && r.getInt(4) == tid) t.addPeers(compactPeers(Arrays.copyOfRange(rb, 20, rp.getLength())), "tracker");
        } catch (Exception ignored) {}
    }
    private static String pct(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append('%').append(String.format(Locale.US, "%02x", x)); return s.toString(); }
    @SuppressWarnings("unchecked")
    private static void announceHttp(Torrent t, String url) {
        HttpURLConnection c = null;
        try {
            String u = url + (url.indexOf('?') >= 0 ? "&" : "?") + "info_hash=" + pct(t.hashBuf) + "&peer_id=" + pct(PEER_ID) + "&port=6881&uploaded=0&downloaded=0&left=" + (t.info != null ? 1 : 1000000000000L) + "&compact=1&event=started&numwant=80";
            c = (HttpURLConnection) new URL(u).openConnection();
            c.setConnectTimeout(8000); c.setReadTimeout(8000);
            InputStream in = c.getInputStream();
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[8192]; int n;
            while ((n = in.read(b)) > 0 && o.size() < 1 << 20) o.write(b, 0, n);
            Object r = new BDec(o.toByteArray(), 0).next();
            if (r instanceof Map) {
                Object p = ((Map<String, Object>) r).get("peers");
                if (p instanceof byte[]) t.addPeers(compactPeers((byte[]) p), "tracker");
                else if (p instanceof List) {
                    List<String> l = new ArrayList<>();
                    for (Object x : (List<Object>) p) if (x instanceof Map) { Map<String, Object> pm = (Map<String, Object>) x; l.add(new String((byte[]) pm.get("ip"), StandardCharsets.UTF_8) + ":" + pm.get("port")); }
                    t.addPeers(l, "tracker");
                }
            }
        } catch (Exception ignored) {
        } finally { if (c != null) c.disconnect(); }
    }

    /* ---------- the DHT (BEP 5): get_peers from the routers, then from the nodes nearest the torrent, 300 asks at most ---------- */
    @SuppressWarnings("unchecked")
    private static void dhtLookup(Torrent t) {
        byte[] id = new byte[20]; rnd.nextBytes(id);
        Set<String> asked = new HashSet<>();
        List<Object[]> cands = new ArrayList<>();          // { distance, host, port }
        int total = 0;
        long end = now() + 60000;
        try (DatagramSocket s = new DatagramSocket()) {
            s.setSoTimeout(1500);
            for (String[] b : DHT_BOOT) { cands.add(new Object[] { new byte[20], b[0], Integer.parseInt(b[1]) }); }
            byte[] rb = new byte[8192];
            while (now() < end && !t.dead && t.peerCount() < MAX_PEERS && total < 300) {
                cands.sort((x, y) -> cmp((byte[]) x[0], (byte[]) y[0]));
                int sent = 0;
                while (sent < 8 && !cands.isEmpty()) {
                    Object[] c = cands.remove(0);
                    String key = c[1] + ":" + c[2];
                    if (asked.contains(key)) continue;
                    asked.add(key); total++; sent++;
                    byte[] tx = new byte[2]; rnd.nextBytes(tx);
                    byte[] q = benc(map("t", tx, "y", "q", "q", "get_peers", "a", map("id", id, "info_hash", t.hashBuf)));
                    try { s.send(new DatagramPacket(q, q.length, InetAddress.getByName((String) c[1]), (Integer) c[2])); } catch (Exception ignored) {}
                }
                if (sent == 0 && cands.isEmpty()) break;
                long until = now() + 1500;
                while (now() < until) {
                    DatagramPacket p = new DatagramPacket(rb, rb.length);
                    try { s.receive(p); } catch (java.net.SocketTimeoutException e) { break; }
                    try {
                        Object o = new BDec(Arrays.copyOf(rb, p.getLength()), 0).next();
                        if (!(o instanceof Map)) continue;
                        Object r = ((Map<String, Object>) o).get("r");
                        if (!(r instanceof Map)) continue;
                        Map<String, Object> a = (Map<String, Object>) r;
                        if (a.get("values") instanceof List) { List<String> l = new ArrayList<>(); for (Object v : (List<Object>) a.get("values")) if (v instanceof byte[]) l.addAll(compactPeers((byte[]) v)); t.addPeers(l, "DHT"); }
                        if (a.get("nodes") instanceof byte[]) {
                            byte[] n = (byte[]) a.get("nodes");
                            for (int i = 0; i + 26 <= n.length; i += 26) {
                                byte[] d = new byte[20];
                                for (int k = 0; k < 20; k++) d[k] = (byte) (n[i + k] ^ t.hashBuf[k]);
                                String host = (n[i + 20] & 255) + "." + (n[i + 21] & 255) + "." + (n[i + 22] & 255) + "." + (n[i + 23] & 255);
                                int port = ((n[i + 24] & 255) << 8) | (n[i + 25] & 255);
                                if (port > 0 && !asked.contains(host + ":" + port)) cands.add(new Object[] { d, host, port });
                            }
                            if (cands.size() > 400) { cands.sort((x, y) -> cmp((byte[]) x[0], (byte[]) y[0])); cands.subList(200, cands.size()).clear(); }
                        }
                    } catch (Exception ignored) {}
                }
            }
        } catch (Exception ignored) {}
        log("bt " + t.shortH + ": DHT done, " + total + " nodes asked");
    }
    private static int cmp(byte[] a, byte[] b) { for (int i = 0; i < 20; i++) { int x = a[i] & 255, y = b[i] & 255; if (x != y) return x - y; } return 0; }

    /* ---------- one peer: its own thread reads, the torrent's state is changed under the torrent's lock ---------- */
    private static final class Peer implements Runnable {
        final Torrent t; final String addr;
        Socket sock; DataInputStream in; OutputStream out;
        volatile boolean dead;
        boolean choked = true; byte[] have; List<Integer> pendingHave;
        final Map<String, Long> inflight = new HashMap<>(); int nInflight;
        int extMeta, extPex; boolean noMeta; final Set<Integer> metaAsked = new HashSet<>();
        Peer(Torrent t, String addr) { this.t = t; this.addr = addr; }
        public void run() {
            try {
                String[] hp = addr.split(":");
                sock = new Socket();
                sock.connect(new InetSocketAddress(hp[0], Integer.parseInt(hp[1])), 8000);
                sock.setSoTimeout(90000);
                in = new DataInputStream(new BufferedInputStream(sock.getInputStream(), 65536));
                out = new BufferedOutputStream(sock.getOutputStream(), 32768);
                byte[] hs = new byte[68];
                hs[0] = 19; System.arraycopy("BitTorrent protocol".getBytes(StandardCharsets.US_ASCII), 0, hs, 1, 19);
                hs[25] = 0x10;                                              // the extension protocol (BEP 10)
                System.arraycopy(t.hashBuf, 0, hs, 28, 20); System.arraycopy(PEER_ID, 0, hs, 48, 20);
                synchronized (this) { out.write(hs); out.flush(); }
                byte[] rh = new byte[68];
                in.readFully(rh);
                if (rh[0] != 19 || !Arrays.equals(Arrays.copyOfRange(rh, 28, 48), t.hashBuf)) return;
                if ((rh[25] & 0x10) != 0) send(20, cat(new byte[] { 0 }, benc(map("m", map("ut_metadata", 1, "ut_pex", 2), "v", "APL TV", "reqq", 250))));
                send(2, null);                                              // interested
                while (!dead) {
                    int len = in.readInt();
                    if (len == 0) continue;
                    if (len < 0 || len > (1 << 20) + 64) return;
                    int id = in.readUnsignedByte();
                    byte[] p = new byte[len - 1];
                    in.readFully(p);
                    onMessage(id, p);
                }
            } catch (Exception ignored) {
            } finally { close(); }
        }
        void send(int id, byte[] p) {
            if (dead || out == null) return;
            int n = p == null ? 0 : p.length;
            try {
                synchronized (this) {
                    out.write(ByteBuffer.allocate(5).putInt(n + 1).put((byte) id).array());
                    if (n > 0) out.write(p);
                    out.flush();
                }
            } catch (IOException e) { close(); }
        }
        void close() {
            if (dead) return;
            dead = true;
            try { if (sock != null) sock.close(); } catch (IOException ignored) {}
            synchronized (t) { for (String k : inflight.keySet()) t.unrequest(k); inflight.clear(); nInflight = 0; t.dropPeer(this); }
        }
        boolean hasPiece(int i) { return have != null && (i >> 3) < have.length && (have[i >> 3] & (0x80 >> (i & 7))) != 0; }
        void request(int i, int begin, int len) { send(6, ByteBuffer.allocate(12).putInt(i).putInt(begin).putInt(len).array()); }
        @SuppressWarnings("unchecked")
        void onMessage(int id, byte[] p) {
            synchronized (t) {
                switch (id) {
                    case 0: choked = true; for (String k : inflight.keySet()) t.unrequest(k); inflight.clear(); nInflight = 0; break;
                    case 1: choked = false; t.fill(this); break;
                    case 4: {
                        int i = ByteBuffer.wrap(p).getInt();
                        if (have == null && t.info != null) have = new byte[(t.nPieces + 7) / 8];
                        if (have != null) { if ((i >> 3) < have.length) have[i >> 3] |= (byte) (0x80 >> (i & 7)); t.fill(this); }
                        else { if (pendingHave == null) pendingHave = new ArrayList<>(); pendingHave.add(i); }
                        break;
                    }
                    case 5: have = p; t.fill(this); break;
                    case 7: { ByteBuffer b = ByteBuffer.wrap(p); int i = b.getInt(), begin = b.getInt(); t.onBlock(this, i, begin, Arrays.copyOfRange(p, 8, p.length)); break; }
                    case 20: {
                        int eid = p[0] & 255;
                        BDec d = new BDec(p, 1);
                        Object o;
                        try { o = d.next(); } catch (Exception e) { break; }
                        if (!(o instanceof Map)) break;
                        Map<String, Object> m = (Map<String, Object>) o;
                        if (eid == 0) {
                            Object mm = m.get("m");
                            if (mm instanceof Map) {
                                Object a = ((Map<String, Object>) mm).get("ut_metadata"), b2 = ((Map<String, Object>) mm).get("ut_pex");
                                if (a instanceof Long) extMeta = ((Long) a).intValue();
                                if (b2 instanceof Long) extPex = ((Long) b2).intValue();
                            }
                            Object ms = m.get("metadata_size");
                            if (ms instanceof Long && (Long) ms > 0 && (Long) ms < 16 << 20) t.metaSize(((Long) ms).intValue());
                            if (t.info == null && extMeta > 0) t.askMeta(this);
                        } else if (eid == 1) {                                // ut_metadata (our id 1)
                            Object type = m.get("msg_type"), piece = m.get("piece");
                            if (type instanceof Long && (Long) type == 1 && piece instanceof Long) t.onMeta(((Long) piece).intValue(), Arrays.copyOfRange(p, d.i, p.length));
                            else if (type instanceof Long && (Long) type == 2) noMeta = true;
                        } else if (eid == 2 && m.get("added") instanceof byte[]) t.addPeers(compactPeers((byte[]) m.get("added")), "PEX");   // ut_pex (our id 2)
                        break;
                    }
                    default: break;
                }
            }
        }
    }
    private static byte[] cat(byte[] a, byte[] b) { byte[] o = Arrays.copyOf(a, a.length + b.length); System.arraycopy(b, 0, o, a.length, b.length); return o; }

    private static final class FileE { String name; long length, offset; }
    private static final class Info { String name; long plen, total; List<FileE> files = new ArrayList<>(); byte[] hashes; }
    private static final class Meta { int size, got; Map<Integer, byte[]> parts = new HashMap<>(); Map<Integer, long[]> asked = new HashMap<>(); }
    private static final class Prog { int n, have, writes; boolean[] got; Map<Integer, Object[]> req = new HashMap<>(); RandomAccessFile raf; }
    private static final class Reader { long pos, end, fileEnd; }

    /* ---------- one torrent ---------- */
    private static final class Torrent {
        final String hash, shortH; final byte[] hashBuf; final List<String> trackers = new ArrayList<>();
        final Map<String, Peer> peers = new HashMap<>(); final LinkedList<String> cands = new LinkedList<>(); final Set<String> seen = new HashSet<>();
        Info info; Meta meta; final List<Reader> readers = new ArrayList<>();
        long used = now(); final long born = now();
        final File dir; final Map<Integer, Long> onDisk = new HashMap<>(); long diskBytes, got; final LinkedList<long[]> speedLog = new LinkedList<>();
        byte[] done; int nPieces; final Map<Integer, Prog> prog = new HashMap<>(); List<Integer> wantList;
        volatile boolean dead; boolean saidPeers; ScheduledFuture<?> tickF, annF;

        Torrent(String hash, List<String> tr) {
            this.hash = hash; this.shortH = hash.substring(0, 8);
            hashBuf = new byte[20];
            for (int i = 0; i < 20; i++) hashBuf[i] = (byte) Integer.parseInt(hash.substring(i * 2, i * 2 + 2), 16);
            for (String u : tr) if (!trackers.contains(u)) trackers.add(u);
            for (String u : DEFAULT_TRACKERS) if (!trackers.contains(u)) trackers.add(u);
            dir = new File(cacheDir, hash); dir.mkdirs();
        }
        void start() {
            announce();
            pool.execute(() -> dhtLookup(this));
            tickF = timer.scheduleWithFixedDelay(this::tick, 2, 2, TimeUnit.SECONDS);
            annF = timer.scheduleWithFixedDelay(() -> { if (peerCount() < MAX_PEERS / 2) { announce(); pool.execute(() -> dhtLookup(this)); } }, 90, 90, TimeUnit.SECONDS);
            log("bt " + shortH + ": started, " + trackers.size() + " trackers");
        }
        void announce() {
            for (String u : trackers) {
                if (u.toLowerCase(Locale.US).startsWith("udp:")) pool.execute(() -> announceUdp(this, u));
                else if (u.toLowerCase(Locale.US).startsWith("http")) pool.execute(() -> announceHttp(this, u));
            }
        }
        synchronized int peerCount() { return peers.size(); }
        synchronized void addPeers(List<String> list, String from) {
            int n = 0;
            for (String a : list) if (!seen.contains(a) && !a.startsWith("0.") && !a.endsWith(":0")) { seen.add(a); cands.add(a); n++; }
            if (n > 0 && !saidPeers) { saidPeers = true; log("bt " + shortH + ": first peers from " + from + " after " + (now() - born) + " ms"); }
            connect();
        }
        synchronized void connect() {
            while (!dead && peers.size() < MAX_PEERS && !cands.isEmpty()) {
                String a = cands.removeFirst();
                Peer p = new Peer(this, a);
                peers.put(a, p);
                pool.execute(p);
            }
        }
        synchronized void dropPeer(Peer p) { if (peers.get(p.addr) == p) peers.remove(p.addr); timer.schedule(this::connect, 50, TimeUnit.MILLISECONDS); }

        /* the metadata (BEP 9): the info dictionary in 16 KiB parts, each asked to 3 peers at most at once, checked */
        void metaSize(int n) { if (meta == null && info == null) { meta = new Meta(); meta.size = n; } }
        void askMeta(Peer p) {
            if (meta == null || info != null || p.noMeta || p.extMeta <= 0) return;
            int count = (meta.size + BLOCK - 1) / BLOCK; long t0 = now();
            for (int i = 0; i < count; i++) {
                long[] a = meta.asked.get(i);
                if (a == null) { a = new long[2]; meta.asked.put(i, a); }
                if (meta.parts.containsKey(i) || p.metaAsked.contains(i) || (a[0] >= 3 && t0 - a[1] < 3000)) continue;
                if (a[0] >= 3) a[0] = 0;
                a[0]++; a[1] = t0; p.metaAsked.add(i);
                p.send(20, cat(new byte[] { (byte) p.extMeta }, benc(map("msg_type", 0, "piece", i))));
            }
        }
        @SuppressWarnings("unchecked")
        void onMeta(int i, byte[] data) {
            if (meta == null || info != null || meta.parts.containsKey(i)) return;
            meta.parts.put(i, data); meta.got++;
            int count = (meta.size + BLOCK - 1) / BLOCK;
            if (meta.got < count) return;
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            for (int k = 0; k < count; k++) { byte[] b = meta.parts.get(k); if (b != null) o.write(b, 0, b.length); }
            byte[] raw = Arrays.copyOf(o.toByteArray(), meta.size);
            try {
                if (!hex(MessageDigest.getInstance("SHA-1").digest(raw)).equals(hash)) { log("bt " + shortH + ": bad metadata, asked again"); int sz = meta.size; meta = new Meta(); meta.size = sz; for (Peer p : peers.values()) p.metaAsked.clear(); return; }
                setInfo((Map<String, Object>) new BDec(raw, 0).next());
            } catch (Exception e) { log("bt " + shortH + ": metadata: " + e.getMessage()); }
        }
        @SuppressWarnings("unchecked")
        void setInfo(Map<String, Object> d) {
            Info in = new Info();
            Object nm = d.containsKey("name.utf-8") ? d.get("name.utf-8") : d.get("name");
            in.name = nm instanceof byte[] ? new String((byte[]) nm, StandardCharsets.UTF_8) : "";
            in.plen = (Long) d.get("piece length");
            in.hashes = (byte[]) d.get("pieces");
            long off = 0;
            if (d.get("files") instanceof List) {
                for (Object fo : (List<Object>) d.get("files")) {
                    Map<String, Object> f = (Map<String, Object>) fo;
                    Object pl = f.containsKey("path.utf-8") ? f.get("path.utf-8") : f.get("path");
                    StringBuilder path = new StringBuilder();
                    if (pl instanceof List) for (Object x : (List<Object>) pl) { if (path.length() > 0) path.append('/'); path.append(new String((byte[]) x, StandardCharsets.UTF_8)); }
                    FileE fe = new FileE(); fe.name = path.toString(); fe.length = (Long) f.get("length"); fe.offset = off; off += fe.length; in.files.add(fe);
                }
            } else { FileE fe = new FileE(); fe.name = in.name; fe.length = (Long) d.get("length"); fe.offset = 0; off = fe.length; in.files.add(fe); }
            in.total = off;
            nPieces = (int) ((off + in.plen - 1) / in.plen);
            done = new byte[(nPieces + 7) / 8];
            info = in;
            log("bt " + shortH + ": metadata after " + (now() - born) + " ms: " + in.name + ", " + in.files.size() + " file(s), " + (off >> 20) + " MB, pieces of " + (in.plen >> 10) + " KB");
            for (Peer p : peers.values()) if (p.pendingHave != null && p.have == null) { p.have = new byte[(nPieces + 7) / 8]; for (int i : p.pendingHave) if ((i >> 3) < p.have.length) p.have[i >> 3] |= (byte) (0x80 >> (i & 7)); }
            notifyAll();
            for (Peer p : peers.values()) fill(p);
        }

        /* pieces */
        boolean has(int i) { return done != null && (done[i >> 3] & (0x80 >> (i & 7))) != 0; }
        long pieceLen(int i) { return i == nPieces - 1 ? info.total - (long) i * info.plen : info.plen; }
        /* the pieces wanted now, in order: for each reader, from where it reads to AHEAD further, then its file's end */
        List<Integer> wanted() {
            List<Integer> out = new ArrayList<>(); Set<Integer> s = new HashSet<>();
            for (Reader r : readers) {
                int a = (int) (r.pos / info.plen), b = (int) (Math.min(r.fileEnd - 1, r.pos + AHEAD) / info.plen);
                for (int i = a; i <= b; i++) if (i >= 0 && i < nPieces && s.add(i) && !has(i)) out.add(i);
            }
            for (Reader r : readers) { int last = (int) ((r.fileEnd - 1) / info.plen); for (int i = last; i >= last - 1 && i >= 0; i--) if (s.add(i) && !has(i)) out.add(i); }
            return out;
        }
        void fill(Peer p) {
            if (info == null || p.choked || p.dead || p.have == null) return;
            if (wantList == null) wantList = wanted();
            long t0 = now();
            for (int w = 0; w < wantList.size() && p.nInflight < PIPE; w++) {
                int i = wantList.get(w);
                if (!p.hasPiece(i) || has(i)) continue;
                Prog pr = prog.get(i);
                if (pr == null) { pr = new Prog(); pr.n = (int) ((pieceLen(i) + BLOCK - 1) / BLOCK); pr.got = new boolean[pr.n]; prog.put(i, pr); }
                boolean urgent = w < 2;
                for (int b = 0; b < pr.n && p.nInflight < PIPE; b++) {
                    if (pr.got[b]) continue;
                    Object[] rq = pr.req.get(b);
                    if (rq != null && rq[0] == p) continue;
                    if (rq != null && !(urgent && t0 - (Long) rq[1] > 3000) && t0 - (Long) rq[1] < 20000) continue;
                    pr.req.put(b, new Object[] { p, t0 });
                    p.inflight.put(i + ":" + b, t0); p.nInflight++;
                    p.request(i, b * BLOCK, (int) Math.min(BLOCK, pieceLen(i) - (long) b * BLOCK));
                }
            }
        }
        void unrequest(String k) {
            int c = k.indexOf(':');
            Prog pr = prog.get(Integer.parseInt(k.substring(0, c)));
            if (pr != null) pr.req.remove(Integer.parseInt(k.substring(c + 1)));
        }
        void onBlock(Peer p, int i, int begin, byte[] data) {
            String k = i + ":" + (begin / BLOCK);
            if (p.inflight.remove(k) != null) p.nInflight--;
            got += data.length;
            Prog pr = prog.get(i);
            int b = begin / BLOCK;
            if (pr == null || b >= pr.n || pr.got[b] || has(i)) { fill(p); return; }
            try {
                if (pr.raf == null) pr.raf = new RandomAccessFile(new File(dir, String.valueOf(i)), "rw");
                pr.raf.seek(begin); pr.raf.write(data);
            } catch (IOException e) { log("bt " + shortH + ": cache write: " + e.getMessage()); fill(p); return; }
            pr.got[b] = true; pr.have++; pr.req.remove(b);
            if (pr.have == pr.n) {
                try { pr.raf.close(); } catch (IOException ignored) {}
                pr.raf = null;
                final int piece = i;
                pool.execute(() -> verify(piece));
            }
            fill(p);
        }
        void verify(int i) {
            boolean ok = false;
            File f = new File(dir, String.valueOf(i));
            try (FileInputStream in = new FileInputStream(f)) {
                MessageDigest h = MessageDigest.getInstance("SHA-1");
                byte[] b = new byte[65536]; int n;
                while ((n = in.read(b)) > 0) h.update(b, 0, n);
                ok = Arrays.equals(h.digest(), Arrays.copyOfRange(info.hashes, i * 20, i * 20 + 20));
            } catch (Exception ignored) {}
            synchronized (this) {
                prog.remove(i);
                if (!ok) { log("bt " + shortH + ": piece " + i + " damaged, asked again"); f.delete(); wantList = null; return; }
                done[i >> 3] |= (byte) (0x80 >> (i & 7));
                onDisk.put(i, now()); diskBytes += pieceLen(i);
                wantList = null;
                trim();
                notifyAll();
                for (Peer p : peers.values()) fill(p);
            }
        }
        /* the rolling cache: over its size, the pieces furthest behind every reader go first */
        void trim() {
            long total = 0;
            for (Torrent t : torrents.values()) total += t.diskBytes;
            if (total <= cacheMax) return;
            long low = Long.MAX_VALUE;
            for (Reader r : readers) low = Math.min(low, r.pos / info.plen);
            if (low == Long.MAX_VALUE) low = 0;
            List<Integer> keys = new ArrayList<>();
            for (int i : onDisk.keySet()) if (i < low - 1) keys.add(i);
            Collections.sort(keys);
            Iterator<Integer> it = keys.iterator();
            while (total > cacheMax * 9 / 10 && it.hasNext()) {
                int i = it.next();
                new File(dir, String.valueOf(i)).delete();
                done[i >> 3] &= (byte) ~(0x80 >> (i & 7));
                onDisk.remove(i); diskBytes -= pieceLen(i); total -= pieceLen(i);
            }
        }
        synchronized void tick() {
            long t0 = now();
            speedLog.add(new long[] { t0, got }); if (speedLog.size() > 6) speedLog.removeFirst();
            if (readers.isEmpty() && t0 - used > IDLE_MS) { destroy(); return; }
            if (info != null) {
                wantList = null;
                for (Peer p : new ArrayList<>(peers.values())) {
                    Iterator<Map.Entry<String, Long>> it = p.inflight.entrySet().iterator();
                    while (it.hasNext()) { Map.Entry<String, Long> e = it.next(); if (t0 - e.getValue() > 25000) { it.remove(); p.nInflight--; unrequest(e.getKey()); } }
                    fill(p);
                }
            } else for (Peer p : peers.values()) if (p.extMeta > 0) askMeta(p);
            connect();
        }
        long speed() { if (speedLog.size() < 2) return 0; long[] a = speedLog.getFirst(), b = speedLog.getLast(); return (b[1] - a[1]) * 1000 / Math.max(1, b[0] - a[0]); }
        synchronized void destroy() {
            if (dead) return;
            dead = true;
            if (tickF != null) tickF.cancel(false);
            if (annF != null) annF.cancel(false);
            for (Peer p : new ArrayList<>(peers.values())) { p.dead = true; try { if (p.sock != null) p.sock.close(); } catch (IOException ignored) {} }
            for (Prog pr : prog.values()) if (pr.raf != null) try { pr.raf.close(); } catch (IOException ignored) {}
            torrents.remove(hash);
            rmdir(dir);
            notifyAll();
            log("bt " + shortH + ": stopped, " + (got >> 20) + " MB received");
        }
    }

    /* ---------- the file over HTTP (called from Helper's request thread) ---------- */
    private static String type(String name) {
        String e = name.replaceAll("(?s)^.*\\.", "").toLowerCase(Locale.US);
        switch (e) {
            case "mp4": case "m4v": return "video/mp4";
            case "mkv": return "video/x-matroska";
            case "webm": return "video/webm";
            case "avi": return "video/x-msvideo";
            case "ts": case "m2ts": return "video/mp2t";
            case "mov": return "video/quicktime";
            default: return "application/octet-stream";
        }
    }
    private static FileE pickFile(Info in, int idx) {
        if (idx >= 0 && idx < in.files.size()) return in.files.get(idx);
        FileE best = null;
        for (FileE f : in.files) if (f.name.toLowerCase(Locale.US).matches(".*\\.(mkv|mp4|m4v|avi|webm|ts|m2ts|mov)$") && (best == null || f.length > best.length)) best = f;
        if (best == null) for (FileE f : in.files) if (best == null || f.length > best.length) best = f;
        return best;
    }
    private static void head(OutputStream out, int status, String extra) throws IOException {
        out.write(("HTTP/1.1 " + status + " " + (status == 200 ? "OK" : status == 206 ? "Partial Content" : "Status") + "\r\n" + extra + "Connection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }
    static void handle(String method, String path, String range, List<String> trs, OutputStream out) throws IOException {
        if (cacheDir == null) { head(out, 503, "Content-Length: 0\r\n"); return; }
        if (path.equals("/bt/stats")) { byte[] b = stats().getBytes(StandardCharsets.UTF_8); head(out, 200, "Content-Type: application/json\r\nContent-Length: " + b.length + "\r\n"); out.write(b); out.flush(); return; }
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^/bt/([0-9a-fA-F]{40})/(-?\\d+)").matcher(path);
        if (!m.find()) { head(out, 404, "Content-Length: 0\r\n"); return; }
        String hash = m.group(1).toLowerCase(Locale.US);
        int idx = Integer.parseInt(m.group(2));
        List<String> tr = new ArrayList<>();
        for (String x : trs) { String u = x.replaceFirst("^tracker:", ""); if (u.matches("(?i)^(udp|https?)://.*")) tr.add(u); }
        Torrent t;
        synchronized (torrents) { t = torrents.get(hash); if (t == null) { t = new Torrent(hash, tr); torrents.put(hash, t); t.start(); } }
        Info in;
        synchronized (t) {
            t.used = now();
            long deadline = now() + 90000;
            while (t.info == null && !t.dead) {
                long w = deadline - now();
                if (w <= 0) { head(out, 504, "Content-Length: 0\r\n"); return; }
                try { t.wait(Math.min(w, 1000)); } catch (InterruptedException e) { return; }
            }
            if (t.dead) { head(out, 503, "Content-Length: 0\r\n"); return; }
            in = t.info;
        }
        FileE f = pickFile(in, idx);
        long size = f.length, start = 0, end = size - 1;
        java.util.regex.Matcher rm = java.util.regex.Pattern.compile("bytes=(\\d*)-(\\d*)").matcher(range == null ? "" : range);
        boolean ranged = rm.find();
        if (ranged) {
            String a = rm.group(1), b = rm.group(2);
            if (!a.isEmpty()) start = Long.parseLong(a);
            if (!b.isEmpty()) end = Math.min(Long.parseLong(b), size - 1);
            if (a.isEmpty() && !b.isEmpty()) { start = Math.max(0, size - Long.parseLong(b)); end = size - 1; }
        }
        if (start > end || start >= size) { head(out, 416, "Content-Range: bytes */" + size + "\r\nContent-Length: 0\r\n"); return; }
        head(out, ranged ? 206 : 200, "Content-Type: " + type(f.name) + "\r\nAccept-Ranges: bytes\r\nContent-Length: " + (end - start + 1) + "\r\nCache-Control: no-store\r\n" +
            (ranged ? "Content-Range: bytes " + start + "-" + end + "/" + size + "\r\n" : ""));
        if ("HEAD".equals(method)) return;
        Reader r = new Reader();
        r.pos = f.offset + start; r.end = f.offset + end + 1; r.fileEnd = f.offset + size;
        long first = now();
        synchronized (t) { t.readers.add(r); t.wantList = null; for (Peer p : t.peers.values()) t.fill(p); }
        try {
            byte[] buf = new byte[262144];
            while (r.pos < r.end) {
                int i = (int) (r.pos / in.plen);
                long waitedFrom = now();
                synchronized (t) {
                    while (!t.has(i) && !t.dead) {
                        if (now() - waitedFrom > 300000) return;
                        t.wantList = null;
                        for (Peer p : t.peers.values()) t.fill(p);
                        try { t.wait(1000); } catch (InterruptedException e) { return; }
                    }
                    if (t.dead) return;
                }
                long inPiece = r.pos - (long) i * in.plen;
                int len = (int) Math.min(Math.min(t.pieceLen(i) - inPiece, r.end - r.pos), buf.length);
                int n;
                try (RandomAccessFile raf = new RandomAccessFile(new File(t.dir, String.valueOf(i)), "r")) {
                    raf.seek(inPiece);
                    n = raf.read(buf, 0, len);
                } catch (IOException e) {
                    synchronized (t) { t.done[i >> 3] &= (byte) ~(0x80 >> (i & 7)); t.onDisk.remove(i); t.wantList = null; }
                    continue;
                }
                if (n <= 0) return;
                if (first > 0) { log("bt " + t.shortH + ": first bytes of " + f.name + " after " + (now() - first) + " ms"); first = 0; }
                out.write(buf, 0, n);
                r.pos += n;
                t.used = now();
            }
            out.flush();
        } finally {
            synchronized (t) { t.readers.remove(r); t.wantList = null; t.used = now(); }
        }
    }
    static String stats() {
        StringBuilder b = new StringBuilder("[");
        for (Torrent t : torrents.values()) {
            synchronized (t) {
                int unchoked = 0, has = 0;
                for (Peer p : t.peers.values()) { if (!p.choked) unchoked++; if (p.have != null) has++; }
                if (b.length() > 1) b.append(',');
                b.append("{\"hash\":\"").append(t.hash).append("\",\"name\":").append(org.json.JSONObject.quote(t.info != null ? t.info.name : ""))
                 .append(",\"peers\":").append(t.peers.size()).append(",\"has\":").append(has).append(",\"unchoked\":").append(unchoked).append(",\"known\":").append(t.cands.size())
                 .append(",\"speedKBs\":").append(t.speed() / 1024).append(",\"pieces\":").append(t.nPieces).append(",\"cachedMB\":").append(t.diskBytes >> 20)
                 .append(",\"readers\":").append(t.readers.size()).append('}');
            }
        }
        return b.append(']').toString();
    }
    static boolean busy() { for (Torrent t : torrents.values()) synchronized (t) { if (!t.readers.isEmpty()) return true; } return false; }
}

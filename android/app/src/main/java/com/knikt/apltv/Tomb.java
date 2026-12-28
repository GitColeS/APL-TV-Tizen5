package com.knikt.apltv;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/* (2.4, crash reports #125 #150 #198) Android's tombstone of a native crash (Android 12 and later,
   ApplicationExitInfo.getTraceInputStream), read into a few lines for the crash report: the signal, the abort
   message, the cause, the crashed thread and its first frames, the last error lines of the log. A protobuf
   (AOSP system/core/debuggerd/proto/tombstone.proto) read by hand: only the fields below, the rest skipped. */
final class Tomb {
    private final byte[] b;
    private int p, end;
    private Tomb(byte[] b, int p, int end) { this.b = b; this.p = p; this.end = end; }

    private long varint() {
        long v = 0; int s = 0;
        while (p < end && s < 64) { int x = b[p++] & 0xff; v |= (long) (x & 0x7f) << s; if ((x & 0x80) == 0) return v; s += 7; }
        return v;
    }
    // the next field: its number and kind, the bytes of a length-delimited one in [vs, ve)
    private int field, kind, vs, ve;
    private long num;
    private boolean next() {
        if (p >= end) return false;
        long key = varint();
        field = (int) (key >>> 3); kind = (int) (key & 7);
        switch (kind) {
            case 0: num = varint(); return true;
            case 1: p += 8; return p <= end;
            case 5: p += 4; return p <= end;
            case 2: { int n = (int) varint(); if (n < 0 || p + n > end) { p = end; return false; } vs = p; ve = p + n; p += n; return true; }
            default: p = end; return false;
        }
    }
    private String str() { return new String(b, vs, ve - vs, StandardCharsets.UTF_8); }
    private Tomb sub() { return new Tomb(b, vs, ve); }

    static String read(byte[] data) {
        Tomb t = new Tomb(data, 0, data.length);
        long tid = -1;
        String sig = "", abort = "", fault = "";
        List<String> causes = new ArrayList<>();
        List<Tomb> threads = new ArrayList<>();
        List<String> logs = new ArrayList<>();
        while (t.next()) {
            if (t.field == 6 && t.kind == 0) tid = t.num;
            else if (t.field == 10 && t.kind == 2) {                     // Signal
                Tomb s = t.sub(); String name = "", code = ""; boolean hasAddr = false; long addr = 0;
                while (s.next()) {
                    if (s.field == 2 && s.kind == 2) name = s.str();
                    else if (s.field == 4 && s.kind == 2) code = s.str();
                    else if (s.field == 8 && s.kind == 0) hasAddr = s.num != 0;
                    else if (s.field == 9 && s.kind == 0) addr = s.num;
                }
                sig = name + (code.isEmpty() ? "" : " (" + code + ")");
                if (hasAddr) fault = "0x" + Long.toHexString(addr);
            }
            else if (t.field == 14 && t.kind == 2) abort = t.str();
            else if (t.field == 15 && t.kind == 2) {                     // Cause
                Tomb c = t.sub();
                while (c.next()) if (c.field == 1 && c.kind == 2 && causes.size() < 3) causes.add(c.str());
            }
            else if (t.field == 16 && t.kind == 2) threads.add(t.sub());  // map<uint32, Thread> entry
            else if (t.field == 18 && t.kind == 2) {                     // LogBuffer
                Tomb lb = t.sub();
                while (lb.next()) {
                    if (lb.field != 2 || lb.kind != 2) continue;
                    Tomb m = lb.sub(); long prio = 0; String tag = "", msg = "", when = "";
                    while (m.next()) {
                        if (m.field == 1 && m.kind == 2) when = m.str();
                        else if (m.field == 4 && m.kind == 0) prio = m.num;
                        else if (m.field == 5 && m.kind == 2) tag = m.str();
                        else if (m.field == 6 && m.kind == 2) msg = m.str();
                    }
                    if (prio >= 6) { logs.add((when.length() > 18 ? when.substring(11, 19) + " " : "") + (prio >= 7 ? "F/" : "E/") + tag + ": " + msg.trim()); if (logs.size() > 40) logs.remove(0); }
                }
            }
        }
        StringBuilder o = new StringBuilder();
        o.append("signal ").append(sig.isEmpty() ? "?" : sig);
        if (!fault.isEmpty()) o.append(", fault address ").append(fault);
        o.append('\n');
        if (!abort.isEmpty()) o.append("abort: ").append(abort.length() > 400 ? abort.substring(0, 400) : abort).append('\n');
        for (String c : causes) o.append("cause: ").append(c).append('\n');
        // the thread that crashed (its id is the tombstone's tid), else the first one
        Tomb crashed = null;
        for (Tomb e : threads) {
            Tomb x = new Tomb(e.b, e.p, e.end); long key = -1; Tomb val = null;
            while (x.next()) { if (x.field == 1 && x.kind == 0) key = x.num; else if (x.field == 2 && x.kind == 2) val = x.sub(); }
            if (val != null && (key == tid || crashed == null)) { crashed = val; if (key == tid) break; }
        }
        if (crashed != null) {
            String name = ""; int n = 0;
            StringBuilder fr = new StringBuilder();
            while (crashed.next()) {
                if (crashed.field == 2 && crashed.kind == 2) name = crashed.str();
                else if (crashed.field == 4 && crashed.kind == 2 && n < 16) {
                    Tomb f = crashed.sub(); String fn = "", file = ""; long off = 0, rel = 0;
                    while (f.next()) {
                        if (f.field == 1 && f.kind == 0) rel = f.num;
                        else if (f.field == 4 && f.kind == 2) fn = f.str();
                        else if (f.field == 5 && f.kind == 0) off = f.num;
                        else if (f.field == 6 && f.kind == 2) file = f.str();
                    }
                    fr.append(String.format(java.util.Locale.ROOT, "#%02d %s", n++, file.isEmpty() ? "?" : file.substring(file.lastIndexOf('/') + 1)));
                    fr.append(fn.isEmpty() ? " pc 0x" + Long.toHexString(rel) : " (" + (fn.length() > 120 ? fn.substring(0, 120) : fn) + "+" + off + ")").append('\n');
                }
            }
            o.append("thread ").append(name.isEmpty() ? "?" : name).append(" (").append(tid).append(")\n").append(fr);
        }
        if (!logs.isEmpty()) {
            o.append("log errors:\n");
            for (int i = Math.max(0, logs.size() - 12); i < logs.size(); i++) { String l = logs.get(i); o.append(l.length() > 220 ? l.substring(0, 220) : l).append('\n'); }
        }
        String s = o.toString();
        return s.length() > 4000 ? s.substring(0, 4000) : s;
    }
}

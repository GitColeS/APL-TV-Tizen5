package com.knikt.apltv;

import android.app.ActivityManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.util.List;

/* What APL TV knows after it stopped without warning, for the page's "Oops" box (js/crash.js):
   - an error no part of the app caught: written to crash.json as it happens (the error and where, the helper's last
     lines, the memory), then Android closes the app as it always did;
   - its page stopped by Android or crashed while on screen (MainActivity.pageGone): the app went on with a new page;
   - Android 11 and later: why Android ended the app last time (memory, a crash in a system part, no answer…).
   The page reads it once at start-up (crashReport) and clears it when the person answered (crashDone). */
final class Crash {
    private Crash() {}
    private static final String FILE = "crash.json";
    private static volatile Helper helper;
    private static volatile JSONObject page;           // the page stopped while on screen, in this run

    /* At start-up, before anything else (MainActivity.onCreate); the helper once it exists (use) */
    static void use(Helper h) { helper = h; }
    static void note(String line) { Helper h = helper; if (h != null) h.note(line); }
    static void install(Context ctx) {
        final Context app = ctx.getApplicationContext();
        leftBefore(app);
        final Thread.UncaughtExceptionHandler before = Thread.getDefaultUncaughtExceptionHandler();
        if (before instanceof Writer) return;
        Thread.setDefaultUncaughtExceptionHandler(new Writer(app, before));
    }
    /* (3.0, crash report #404: a Shield, Android 11) A media key that Android passes on without saying which app sent it:
       media3's session (NowPlaying.java) refuses the empty name with an exception on the main thread, before any code of
       ours, and Android closed APL TV. media3's newest version still does. So the main thread's loop runs inside this
       one, which lets go of that one exception (the key does nothing) and passes every other on as before. */
    private static boolean looping;
    static void letNamelessKeysGo() {
        if (looping || Build.VERSION.SDK_INT < 28) return;
        looping = true;
        new Handler(Looper.getMainLooper()).post(() -> {
            for (;;) {
                try { Looper.loop(); return; }
                catch (IllegalArgumentException e) {
                    if (!nameless(e)) throw e;
                    Helper h = helper;
                    if (h != null) h.note("a media key without a sender: let go");
                }
            }
        });
    }
    private static boolean nameless(Throwable e) {
        if (!String.valueOf(e.getMessage()).contains("packageName")) return false;
        for (StackTraceElement s : e.getStackTrace()) if (s.getClassName().startsWith("androidx.media3.session.")) return true;
        return false;
    }
    private static final class Writer implements Thread.UncaughtExceptionHandler {
        private final Context app; private final Thread.UncaughtExceptionHandler before;
        Writer(Context app, Thread.UncaughtExceptionHandler before) { this.app = app; this.before = before; }
        @Override public void uncaughtException(Thread t, Throwable e) {
            try {
                Helper h = helper;
                if (h != null) h.dropAll();                  // the memory it held: a lack of memory leaves room to write
                StringWriter sw = new StringWriter();
                e.printStackTrace(new PrintWriter(sw));
                String stack = sw.toString();
                JSONObject o = new JSONObject();
                o.put("at", System.currentTimeMillis());
                o.put("thread", t.getName());
                o.put("error", stack.length() > 5000 ? stack.substring(0, 5000) : stack);
                o.put("memory", memory(app));
                if (h != null) o.put("service", h.recent(80));
                try (FileOutputStream f = new FileOutputStream(new File(app.getFilesDir(), FILE))) { f.write(o.toString().getBytes(StandardCharsets.UTF_8)); f.getFD().sync(); }
            } catch (Throwable ignored) {}
            if (before != null) before.uncaughtException(t, e);
            else { android.os.Process.killProcess(android.os.Process.myPid()); System.exit(10); }
        }
    }

    /* (2.4.2) The app left the screen (MainActivity.onPause) or came back to it (onResume), kept by Android at once. The
       page's own note (its black box, js/core.js) is written to the disk by WebView a few seconds later: a phone that
       closed the app from its recent apps right after leaving it kept the note "on screen", and the next start took
       it for a stop on screen (likely in crash reports #308 #262: phones, no reason from Android, opened again 0 to 2
       min later). */
    /* (3.0, crash report #409) On a thread of its own, one note after the other: written on the main thread, leaving APL TV
       waited for the disk, and the disk of a small TV that saves a list of 83,000 movies at that moment answers seconds
       later ("not responding, in the background"; 1.2 s on a PC's fast disk kept busy). Android's own way to write it
       later (apply) makes the app wait too, when it leaves the screen. The start no longer waits to read it either. */
    private static final java.util.concurrent.ExecutorService notes = java.util.concurrent.Executors.newSingleThreadExecutor(r -> { Thread t = new Thread(r, "apl-notes"); t.setDaemon(true); return t; });
    private static volatile java.util.concurrent.Future<Long> leftAt;           // the last run's, read when this one starts
    private static volatile long answeredAt = 0;                                // done(): the stop the person answered about, in this run
    private static void leftBefore(final Context c) {
        leftAt = notes.submit(() -> {
            SharedPreferences sp = c.getSharedPreferences("crash", Context.MODE_PRIVATE);
            long t = sp.getLong("leftAt", 0);
            if (t > 0) sp.edit().remove("leftAt").commit();
            return t;
        });
    }
    private static long left() {
        java.util.concurrent.Future<Long> f = leftAt;
        try { return f == null ? 0 : f.get(4, java.util.concurrent.TimeUnit.SECONDS); } catch (Exception e) { return 0; }
    }
    static void onScreen(Context ctx, final boolean on) {
        final Context c = ctx.getApplicationContext();
        final long now = System.currentTimeMillis();
        notes.execute(() -> {
            try {
                SharedPreferences.Editor e = c.getSharedPreferences("crash", Context.MODE_PRIVATE).edit();
                if (on) e.remove("leftAt").commit();
                else e.putLong("leftAt", now).commit();                         // written at once: Android may end the app next
            } catch (Exception ignored) {}
        });
    }

    /* MainActivity.pageGone, when the app was on screen */
    static void pageStopped(boolean crashed) {
        try { JSONObject o = new JSONObject(); o.put("crashed", crashed); o.put("at", System.currentTimeMillis()); page = o; } catch (Exception ignored) {}
    }

    /* For the page: { crash, page, exit, memory, service } (each one only when there is one) */
    static String report(Context c) {
        JSONObject o = new JSONObject();
        try {
            File f = new File(c.getFilesDir(), FILE);
            if (f.exists() && f.length() < 200000) {
                byte[] b = new byte[(int) f.length()];
                try (FileInputStream in = new FileInputStream(f)) { int got = 0; while (got < b.length) { int n = in.read(b, got, b.length - got); if (n < 0) break; got += n; } }
                o.put("crash", new JSONObject(new String(b, StandardCharsets.UTF_8)));
            }
            if (page != null) o.put("page", page);
            JSONObject x = lastExit(c);
            if (x != null) o.put("exit", x);
            long left = left();
            if (left > 0) o.put("left", left);         // (2.4.2) when the last run left the screen, never to come back
            // (2.5) when the device started: after the last run's end, that run ended with the device (its plug, a restart)
            o.put("boot", System.currentTimeMillis() - android.os.SystemClock.elapsedRealtime());
            o.put("memory", memory(c));
            Helper h = helper;
            if (h != null) o.put("service", h.recent(60));
        } catch (Exception ignored) {}
        return o.toString();
    }
    /* The person answered: the same stop is not offered again */
    static void done(Context c) {
        new File(c.getFilesDir(), FILE).delete();
        page = null;
        leftAt = null;
        final long now = answeredAt = System.currentTimeMillis();
        final Context app = c.getApplicationContext();
        notes.execute(() -> { try { app.getSharedPreferences("crash", Context.MODE_PRIVATE).edit().putLong("exitSeen", now).commit(); } catch (Exception ignored) {} });
    }

    /* Android 11 and later: why the app's last process ended, when it was not a normal end */
    private static JSONObject lastExit(Context c) {
        if (Build.VERSION.SDK_INT < 30) return null;
        try {
            ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            SharedPreferences sp = c.getSharedPreferences("crash", Context.MODE_PRIVATE);
            List<android.app.ApplicationExitInfo> list = am.getHistoricalProcessExitReasons(null, 0, 8);
            for (android.app.ApplicationExitInfo x : list) {
                if (!c.getPackageName().equals(x.getProcessName())) continue;     // the app itself, not its page's processes
                if (x.getTimestamp() <= Math.max(answeredAt, sp.getLong("exitSeen", 0))) return null;
                String r = reason(x.getReason());
                if (r == null) {
                    // its last end was a normal one: said, so the page does not take it for a stop on screen (an update
                    // of the app while it was open, the person who stopped it, the app quitting by itself)
                    String n = normal(x.getReason());
                    if (n == null) return null;
                    JSONObject o = new JSONObject();
                    o.put("normal", n);
                    o.put("at", x.getTimestamp());
                    return o;
                }
                JSONObject o = new JSONObject();
                o.put("reason", r);
                o.put("at", x.getTimestamp());
                if (x.getDescription() != null) o.put("desc", x.getDescription());
                o.put("importance", x.getImportance());                           // 100: on screen
                o.put("pss", x.getPss());
                if (x.getReason() == 6) { String t = anrTrace(x), w = Stuck.before(c, x.getTimestamp()); if (t != null || w != null) o.put("trace", (w != null ? w + "\n\n" : "") + (t != null ? t : "")); }   // REASON_ANR
                if (x.getReason() == 5 && Build.VERSION.SDK_INT >= 31) { String t = tombstone(x); if (t != null) o.put("trace", t); }   // (2.4) REASON_CRASH_NATIVE
                return o;
            }
        } catch (Exception ignored) {}
        return null;
    }
    /* (2.0.1) "not responding": what the app was doing then, the main thread's stack from Android's trace (a Shield
       froze 12 times and the reports could not say where, crash reports #68 and #80). */
    @android.annotation.TargetApi(30)
    private static String anrTrace(android.app.ApplicationExitInfo x) {
        try (java.io.InputStream in = x.getTraceInputStream()) {
            if (in == null) return null;
            return Anr.read(new java.io.BufferedReader(new java.io.InputStreamReader(in, "UTF-8")));         // (2.5) with the threads it waits for
        } catch (Exception e) { return null; }
    }
    /* (2.4, crash reports #125 #150 #198) "native crash": where, from Android's tombstone (Android 12 and later give it,
       a protobuf): the signal, the abort message, the crashed thread's name and its first frames (library and
       function), and the last error lines of the log. #150 and #198 closed a 2 GB TCL with no clue where: the WebView,
       the video decoder or the player. Read by hand (no protobuf library): only the fields used, the rest skipped. */
    @android.annotation.TargetApi(31)
    private static String tombstone(android.app.ApplicationExitInfo x) {
        try (java.io.InputStream in = x.getTraceInputStream()) {
            if (in == null) return null;
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[16384]; int n;
            while ((n = in.read(buf)) > 0 && bo.size() < (8 << 20)) bo.write(buf, 0, n);
            return Tomb.read(bo.toByteArray());
        } catch (Throwable e) { return "tombstone not read: " + e.getClass().getSimpleName(); }
    }
    private static String normal(int r) {
        switch (r) {
            case 1: return "the app quit";                // REASON_EXIT_SELF
            case 10: return "stopped by the person";      // REASON_USER_REQUESTED
            case 11: return "stopped by the person";      // REASON_USER_STOPPED
            case 15: return "the app changed";            // REASON_PACKAGE_STATE_CHANGE
            case 16: return "the app was updated";        // REASON_PACKAGE_UPDATED
            default: return null;
        }
    }
    private static String reason(int r) {
        switch (r) {
            case 3: return "low memory";                  // REASON_LOW_MEMORY
            case 4: return "crash";                       // REASON_CRASH
            case 5: return "native crash";                // REASON_CRASH_NATIVE
            case 6: return "not responding";              // REASON_ANR
            case 7: return "failed to start";             // REASON_INITIALIZATION_FAILURE
            case 9: return "too much memory or processor"; // REASON_EXCESSIVE_RESOURCE_USAGE
            case 2: return "signaled";                    // REASON_SIGNALED
            case 0: return "unknown";                     // REASON_UNKNOWN
            /* (2.1) the ones the reports left out (two Xiaomi phones on Android 16 closed with no reason said: their
               system's own memory cleaner lands in "other", with its words in the description) */
            case 8: return "a permission changed";        // REASON_PERMISSION_CHANGE
            case 12: return "a part it needs stopped";    // REASON_DEPENDENCY_DIED
            case 13: return "stopped by the system";      // REASON_OTHER
            case 14: return "frozen by the system";       // REASON_FREEZER
            default: return null;                         // quit, stopped by the person, updated, …
        }
    }

    /* A device with little memory (a Fire TV Stick: 1 GB): the app keeps less (Helper's guides, the video's buffer),
       and the page waits for nothing to play before its heavy work (js/core.js TV.SMALL) */
    /* Settings > Display > Light Mode, from the page (js/core.js TV.SMALL): it wins over the memory figure */
    static volatile Boolean forced = null;
    static boolean small(Context c) { Boolean f = forced; return f != null ? f : lowRam(c) || tv2g(c); }
    /* (3.1) less than 30 % of the device's memory is free, or it never had much */
    static boolean short30(Context c) {
        if (small(c)) return true;
        try {
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            ((ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(mi);
            return mi.availMem < mi.totalMem / 10 * 3;
        } catch (Throwable e) { return true; }
    }
    static boolean lowRam(Context c) {
        try {
            ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            return am.isLowRamDevice() || (mi.totalMem > 0 && mi.totalMem < 1600L * 1024 * 1024);
        } catch (Throwable e) { return false; }
    }
    /* (2.1.3) A TV or a box (no touch screen) of 2.5 GB or less: Light Mode by itself too, before the page says (js/core.js
       TV.TV_2G; crash report #125, a TCL of 2 GB). Under 2.5 GB, any device: no 4K first and a smaller video buffer
       (Player.java) */
    static final long SMALL_TV_MB = 2600;
    static long totalMb(Context c) {
        try {
            ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            return mi.totalMem > 0 ? mi.totalMem >> 20 : 0;
        } catch (Throwable e) { return 0; }
    }
    static boolean under2g5(Context c) { long mb = totalMb(c); return mb > 0 && mb < SMALL_TV_MB; }
    static boolean tv2g(Context c) { return !touch(c) && under2g5(c); }
    /* A phone or a tablet: a touch screen that is not a TV (MainActivity.isTouchDevice, js/core.js TV.TOUCH) */
    static boolean touch(Context c) {
        try {
            android.app.UiModeManager um = (android.app.UiModeManager) c.getSystemService(Context.UI_MODE_SERVICE);
            boolean tv = um != null && um.getCurrentModeType() == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION;
            return !tv && c.getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_TOUCHSCREEN);
        } catch (Throwable e) { return false; }
    }
    static String memoryJson(Context c) {
        try {
            ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            JSONObject o = new JSONObject();
            o.put("total", mi.totalMem >> 20); o.put("free", mi.availMem >> 20); o.put("small", lowRam(c)); o.put("heap", Runtime.getRuntime().maxMemory() >> 20);
            return o.toString();
        } catch (Exception e) { return "{}"; }
    }

    /* "Java heap 41 of 256 MB · RAM 1.4 of 1.9 GB free · low-RAM device · Android 9" */
    static String memory(Context c) {
        StringBuilder b = new StringBuilder();
        try {
            Runtime rt = Runtime.getRuntime();
            b.append("Java heap ").append((rt.totalMemory() - rt.freeMemory()) >> 20).append(" of ").append(rt.maxMemory() >> 20).append(" MB");
            ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            b.append(" · RAM ").append(String.format(java.util.Locale.US, "%.1f of %.1f GB free", mi.availMem / 1073741824.0, mi.totalMem / 1073741824.0));
            if (am.isLowRamDevice()) b.append(" · low-RAM device");
        } catch (Throwable ignored) {}
        b.append(" · Android ").append(Build.VERSION.RELEASE).append(" (").append(Build.VERSION.SDK_INT).append(")");
        return b.toString();
    }
}

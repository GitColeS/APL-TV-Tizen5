package com.knikt.apltv;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.os.SystemClock;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/* (3.0) "Not responding": Android's trace (Anr.java) shows that the main thread waits for the drawing, taken 5 to 10
   seconds late, but not what the device was doing: short of memory, its disk busy, or its processor (crash reports #369
   #405 #409 #411, TVs of 1.4 to 2 GB). A thread asks the main one for an answer each second; none for 3 seconds, and it
   writes down what holds the device: added to the report if Android ends the app, a line in the helper's log if the
   main thread answers again. It only reads, and does nothing the rest of the time. */
final class Stuck implements Runnable {
    private static final String FILE = "stuck.txt";
    private static final long SILENT = 3000;
    private static volatile boolean started = false;
    private final Context app;
    private volatile long answered = 0;
    private Stuck(Context c) { app = c; }

    static void watch(Context c) {
        if (started) return;
        started = true;
        Thread t = new Thread(new Stuck(c.getApplicationContext()), "apl-watch");
        t.setDaemon(true);
        t.start();
    }
    /* What was written during the stop that ended at this time (Crash.lastExit), or null */
    static String before(Context c, long end) {
        File f = new File(c.getFilesDir(), FILE);
        if (!f.exists() || f.length() > 20000 || Math.abs(end - f.lastModified()) > 180000) return null;
        byte[] b = new byte[(int) f.length()];
        try (FileInputStream in = new FileInputStream(f)) { int n = in.read(b); return n > 0 ? new String(b, 0, n, StandardCharsets.UTF_8) : null; }
        catch (Exception e) { return null; }
    }

    @Override public void run() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
        final Handler main = new Handler(Looper.getMainLooper());
        for (;;) {
            // uptimeMillis stops while the device sleeps: a TV in standby is not a stop
            final long asked = SystemClock.uptimeMillis();
            answered = 0;
            main.post(() -> answered = SystemClock.uptimeMillis());
            SystemClock.sleep(1000);
            while (answered == 0 && SystemClock.uptimeMillis() - asked < SILENT) SystemClock.sleep(250);
            if (answered != 0) continue;
            String said = null;
            try {
                said = look();
                try (FileOutputStream o = new FileOutputStream(new File(app.getFilesDir(), FILE))) { o.write(said.getBytes(StandardCharsets.UTF_8)); }
            } catch (Throwable ignored) {}
            while (answered == 0) SystemClock.sleep(250);
            Crash.note("the main thread did not answer for " + (answered - asked) / 100 / 10.0 + " s" + (said != null ? ": " + said.replace("\n", "; ") : ""));
        }
    }

    /* Where the main thread is, the threads that work or wait for the disk, the memory */
    private static String look() {
        StringBuilder b = new StringBuilder("main thread silent for 3 s, at ");
        StackTraceElement[] st = Looper.getMainLooper().getThread().getStackTrace();
        for (int i = 0; i < st.length && i < 8; i++) b.append(i > 0 ? " < " : "").append(st[i].getClassName().replaceAll("^.*\\.", "")).append('.').append(st[i].getMethodName());
        Map<String, long[]> one = threads();
        SystemClock.sleep(500);
        Map<String, long[]> two = threads();
        List<String> work = new ArrayList<>(), disk = new ArrayList<>();
        long pages = 0;
        for (Map.Entry<String, long[]> e : two.entrySet()) {
            long[] a = one.get(e.getKey()), z = e.getValue();
            String name = e.getKey().replaceAll("^\\d+ ", "");
            long ran = a == null ? 0 : (z[1] - a[1]) * 10;
            if (a != null) pages += z[2] - a[2];
            if (ran >= 50) work.add(name + " " + ran + " ms");
            if (z[0] == 'D' && (a == null || a[0] == 'D')) disk.add(name);
        }
        b.append("\nin the next half second, threads at work: ").append(work.isEmpty() ? "none" : few(work));
        b.append("\nthreads waiting for the disk: ").append(disk.isEmpty() ? "none" : few(disk)).append(", pages of memory read again from it: ").append(pages);
        b.append("\nmemory: ").append(memory());
        return b.toString();
    }
    private static String few(List<String> l) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < l.size() && i < 8; i++) b.append(i > 0 ? ", " : "").append(l.get(i));
        if (l.size() > 8) b.append(" and ").append(l.size() - 8).append(" more");
        return b.toString();
    }
    /* "id name" -> its state, the time it ran (hundredths of a second), the pages read from the disk */
    private static Map<String, long[]> threads() {
        Map<String, long[]> m = new HashMap<>();
        String[] ids = new File("/proc/self/task").list();
        if (ids == null) return m;
        for (String id : ids) {
            try (BufferedReader r = new BufferedReader(new FileReader("/proc/self/task/" + id + "/stat"))) {
                String l = r.readLine();
                int a = l.indexOf('('), z = l.lastIndexOf(')');
                String[] f = l.substring(z + 2).split(" ");
                m.put(id + " " + l.substring(a + 1, z), new long[] { f[0].charAt(0), Long.parseLong(f[11]) + Long.parseLong(f[12]), Long.parseLong(f[9]) });
            } catch (Exception gone) { /* a thread that ended meanwhile */ }
        }
        return m;
    }
    private static String memory() {
        StringBuilder b = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new FileReader("/proc/meminfo"))) {
            String l;
            while ((l = r.readLine()) != null) if (l.startsWith("MemAvailable") || l.startsWith("SwapFree") || l.startsWith("Dirty") || l.startsWith("Writeback:"))
                b.append(b.length() > 0 ? ", " : "").append(l.substring(0, l.indexOf(':'))).append(' ').append(Long.parseLong(l.replaceAll("\\D", "")) / 1024).append(" MB");
        } catch (Exception e) { return "?"; }
        return b.toString();
    }
}

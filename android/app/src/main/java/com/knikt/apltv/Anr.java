package com.knikt.apltv;

import java.io.BufferedReader;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/* (2.5) Android's trace of an app that stopped answering (ApplicationExitInfo.getTraceInputStream), read into a few lines
   for the crash report. The six of December (#174 #215 #244 #253 #280 #288) held the main thread alone, 40 lines of
   WebView without names: nothing said whether it waited for another thread or for a device short of memory. Now: what
   Android waited for, the memory's pressure (Android 12 and later), the main thread with those lines counted instead of
   written, the thread that holds the lock it waits for, and the two that draw (RenderThread, the WebView's GPU). */
final class Anr {
    private Anr() {}
    private static final Pattern HEAD = Pattern.compile("^\"([^\"]*)\".*\\btid=(\\d+)"), HELD = Pattern.compile("held by thread (\\d+)");
    private static final int MAIN = 60, OTHER = 14, LINES = 80000;

    static String read(BufferedReader r) throws IOException {
        List<String> top = new ArrayList<>(), cur = null, main = null;
        Map<Integer, List<String>> all = new HashMap<>();
        List<List<String>> draw = new ArrayList<>();
        String line; boolean memory = false;
        for (int n = 0; n < LINES && (line = r.readLine()) != null; n++) {
            String t = line.trim();
            if (line.startsWith("\"")) {
                cur = new ArrayList<>();
                cur.add(t);
                Matcher m = HEAD.matcher(t);
                if (m.find()) {
                    all.put(Integer.parseInt(m.group(2)), cur);
                    if (main == null && "main".equals(m.group(1))) main = cur;
                    else if (m.group(1).equals("RenderThread") || m.group(1).equals("CrGpuMain") || m.group(1).startsWith("Chrome_InProcGp")) draw.add(cur);
                }
            } else if (t.isEmpty()) cur = null;
            else if (cur != null) {
                // of the thread's own line of figures only its state and the time it ran (utm, stm: hundredths of a second)
                if (t.startsWith("| ") && !t.startsWith("| state=")) continue;
                if (cur.size() < (cur == main ? MAIN : OTHER)) cur.add(shorter(t));
            } else if (t.startsWith("Subject:")) top.add(t);
            else if (t.contains("/proc/pressure/")) memory = t.contains("/proc/pressure/memory");
            else if (memory && t.contains("avg10=")) top.add("memory pressure: " + t);
        }
        if (main == null) return null;
        StringBuilder b = new StringBuilder();
        for (String s : top) b.append(s).append('\n');
        write(b, main);
        List<List<String>> done = new ArrayList<>();
        for (String s : main) {
            Matcher m = HELD.matcher(s);
            if (!m.find()) continue;
            List<String> o = all.get(Integer.parseInt(m.group(1)));
            if (o != null && o != main && !done.contains(o)) { b.append("holds it: "); write(b, o); done.add(o); }
            break;
        }
        for (List<String> o : draw) if (!done.contains(o) && done.size() < 3) { write(b, o); done.add(o); }
        return b.toString();
    }
    private static final Pattern NAMELESS = Pattern.compile("^native: #\\d+ pc \\S+ +.*webview.*\\(\\?\\?\\?\\)$", Pattern.CASE_INSENSITIVE);
    // the frames of a library that gives no names: counted
    private static void write(StringBuilder b, List<String> l) {
        int same = 0;
        for (String s : l) {
            if (NAMELESS.matcher(s).matches()) { same++; continue; }
            if (same > 0) { b.append("native: ").append(same).append(" frames of the WebView without a name\n"); same = 0; }
            b.append(s).append('\n');
        }
        if (same > 0) b.append("native: ").append(same).append(" frames of the WebView without a name\n");
    }
    // the file without its folders, and without its build's number
    private static String shorter(String s) {
        return s.replaceAll(" \\(BuildId: [0-9a-f]+\\)", "").replaceAll(" \\(offset [0-9a-fx]+\\)", "").replaceAll("(?<= )/\\S*/(?=[^/\\s]+)", "");
    }
}

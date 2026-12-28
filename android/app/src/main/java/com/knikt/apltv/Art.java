package com.knikt.apltv;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/* (2.3) The pictures of Android's home screen (HomeScreen.java) and of the phone widget (HomeWidget.java), fetched on
   their own threads, never the page's. A channel's card on the TV's Home is made here: its logo on a dark tile, like
   APL TV's own channel cards (a logo given as it is was cut by the Home's 16:9 frame), its name when it has no logo.
   Cards are kept in the app's files and handed to the Home by ArtProvider; the widget's small pictures in the cache. */
final class Art {
    static final String CARDS = "home-art";
    private static final int W = 480, H = 270;
    // a logo that could not be fetched: tried again after 6 hours, not at every update
    private static final Map<String, Long> failed = new ConcurrentHashMap<>();

    static boolean web(String u) { return u != null && (u.startsWith("http://") || u.startsWith("https://")) && u.length() < 2000; }

    static String hash(String s) {
        try {
            StringBuilder hex = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-1").digest(s.getBytes("UTF-8"))) hex.append(String.format("%02x", b));
            return hex.toString();
        } catch (Exception e) { return String.valueOf(s.hashCode()); }
    }

    /* A channel's 16:9 card: the address ArtProvider gives it at ("content://…/<hash>.png"), or null */
    static String card(Context c, String logo, String name, Set<String> used) {
        File dir = new File(c.getFilesDir(), CARDS);
        if (!dir.isDirectory() && !dir.mkdirs()) return null;
        String withLogo = hash("card1\n" + logo + "\n" + name), plain = hash("card1\n\n" + name);
        File f = new File(dir, withLogo + ".png");
        if (!f.isFile() && web(logo)) {
            Long t = failed.get(logo);
            if (t == null || System.currentTimeMillis() - t > 6 * 3600 * 1000L) {
                Bitmap l = fetch(logo, 360, 180);
                if (l == null) failed.put(logo, System.currentTimeMillis());
                else { failed.remove(logo); save(draw(l, name), f); l.recycle(); }
            }
        }
        if (!f.isFile()) {
            f = new File(dir, plain + ".png");
            if (!f.isFile()) save(draw(null, name), f);
        }
        if (!f.isFile()) return null;
        used.add(f.getName());
        return "content://" + ArtProvider.auth(c) + "/" + f.getName();
    }

    /* The cards no channel uses any more go */
    static void prune(Context c, Set<String> used) {
        File[] l = new File(c.getFilesDir(), CARDS).listFiles();
        if (l != null) for (File f : l) if (!used.contains(f.getName())) f.delete();
    }

    private static Bitmap draw(Bitmap logo, String name) {
        Bitmap b = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        Paint bg = new Paint();
        bg.setShader(new LinearGradient(0, 0, W, H, 0xFF2C2C2E, 0xFF121214, Shader.TileMode.CLAMP));
        cv.drawRect(0, 0, W, H, bg);
        if (logo != null) {
            // as large as it fits in the middle 64 % x 56 %, never stretched
            float s = Math.min(W * 0.64f / logo.getWidth(), H * 0.56f / logo.getHeight());
            float w = logo.getWidth() * s, h = logo.getHeight() * s;
            Paint p = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
            cv.drawBitmap(logo, null, new RectF((W - w) / 2, (H - h) / 2, (W + w) / 2, (H + h) / 2), p);
        } else {
            Paint t = new Paint(Paint.ANTI_ALIAS_FLAG);
            t.setColor(0xFFFFFFFF);
            t.setTypeface(Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD));
            t.setTextAlign(Paint.Align.CENTER);
            String n = name == null ? "" : name.trim();
            if (n.length() > 28) n = n.substring(0, 27) + "…";
            float size = 64;
            t.setTextSize(size);
            while (size > 22 && t.measureText(n) > W * 0.86f) { size -= 4; t.setTextSize(size); }
            cv.drawText(n, W / 2f, H / 2f - (t.descent() + t.ascent()) / 2, t);
        }
        return b;
    }

    private static void save(Bitmap b, File f) {
        File tmp = new File(f.getPath() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            b.compress(Bitmap.CompressFormat.PNG, 100, out);
        } catch (Exception e) { tmp.delete(); return; }
        finally { b.recycle(); }
        if (!tmp.renameTo(f)) tmp.delete();
    }

    /* A small picture for the widget (fits in w x h, never stretched), kept in the cache: fetched once */
    static Bitmap thumb(Context c, String url, int w, int h) {
        if (!web(url)) return null;
        File dir = new File(c.getCacheDir(), "widget-art");
        File f = new File(dir, hash(w + "x" + h + "\n" + url) + ".png");
        if (f.isFile()) {
            Bitmap b = BitmapFactory.decodeFile(f.getPath());
            if (b != null) { f.setLastModified(System.currentTimeMillis()); return b; }
        }
        Long t = failed.get(url);
        if (t != null && System.currentTimeMillis() - t < 3600 * 1000L) return null;
        Bitmap b = fetch(url, w, h);
        if (b == null) { failed.put(url, System.currentTimeMillis()); return null; }
        float s = Math.min(1f, Math.min((float) w / b.getWidth(), (float) h / b.getHeight()));
        if (s < 1f) {
            Bitmap small = Bitmap.createScaledBitmap(b, Math.max(1, Math.round(b.getWidth() * s)), Math.max(1, Math.round(b.getHeight() * s)), true);
            if (small != b) b.recycle();
            b = small;
        }
        if (dir.isDirectory() || dir.mkdirs()) {
            try (FileOutputStream out = new FileOutputStream(f)) { b.compress(Bitmap.CompressFormat.PNG, 100, out); } catch (Exception e) { f.delete(); }
            // the cache stays small: the oldest pictures go past 120
            File[] l = dir.listFiles();
            if (l != null && l.length > 120) {
                java.util.Arrays.sort(l, (x, y) -> Long.compare(x.lastModified(), y.lastModified()));
                for (int i = 0; i < l.length - 100; i++) l[i].delete();
            }
        }
        return b;
    }

    /* A picture from the web, made smaller while read (a 2000 px poster never takes its full size in memory) */
    static Bitmap fetch(String url, int maxW, int maxH) {
        HttpURLConnection h = null;
        try {
            URL u = new URL(url);
            for (int hop = 0; hop < 4; hop++) {
                h = (HttpURLConnection) u.openConnection();
                h.setConnectTimeout(6000);
                h.setReadTimeout(8000);
                h.setInstanceFollowRedirects(false);       // followed below, http to https too
                h.setRequestProperty("User-Agent", "APL TV (Android)");
                int code = h.getResponseCode();
                String to = h.getHeaderField("Location");
                if (code >= 300 && code < 400 && to != null) { u = new URL(u, to); h.disconnect(); h = null; continue; }
                if (code != 200) return null;
                byte[] b = read(h.getInputStream(), 4 << 20);
                if (b == null) return null;
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(b, 0, b.length, o);
                if (o.outWidth <= 0 || o.outHeight <= 0) return null;
                int s = 1;
                while (o.outWidth / (s * 2) >= maxW && o.outHeight / (s * 2) >= maxH) s *= 2;
                BitmapFactory.Options d = new BitmapFactory.Options();
                d.inSampleSize = s;
                return BitmapFactory.decodeByteArray(b, 0, b.length, d);
            }
        } catch (Exception | OutOfMemoryError e) {
            return null;
        } finally {
            if (h != null) h.disconnect();
        }
        return null;
    }

    private static byte[] read(InputStream in, int max) throws java.io.IOException {
        try (InputStream i = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = i.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > max) return null;
            }
            return out.toByteArray();
        }
    }
}

package com.knikt.apltv;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Base64;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;

/* (2.0) APL TV updates its own .apk, without going to GitHub. js/updater.js reads update.json and update.sig (APL TV's
   repository) and hands them here: the signature is checked with the public key below (the private one never leaves
   Knikt's PC), the .apk it names is downloaded when newer, its size and SHA-256 checked, then installed when the page
   says nothing is playing. Android asks once to let APL TV install its updates (unknown sources); then, on Android 12
   and later, an update can go through without a click; older Android and Fire TV show their own "Install" screen.
   Only in GitHub's package (src/github): a store's has src/store's Updater, which installs nothing. */
final class Updater {
    private static final String KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEt53ElEGWpE5FLYtaI6eExZY2tFGlFTivFVOdQYbIURVHlpeZYF/1mxt+uXEeCPgARJAcbCWWvtdwe0sLU6glVw==";
    interface Events { void send(String json); }
    private static File ready;

    private static String q(String s) { return JSONObject.quote(s == null ? "" : s); }

    static boolean verify(String text, String sigB64) {
        try {
            PublicKey k = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.decode(KEY, Base64.DEFAULT)));
            Signature s = Signature.getInstance("SHA256withECDSA");
            s.initVerify(k);
            s.update(text.getBytes(StandardCharsets.UTF_8));
            return s.verify(Base64.decode(sigB64.trim(), Base64.DEFAULT));
        } catch (Exception e) { return false; }
    }
    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) { byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) md.update(b, 0, n); }
        StringBuilder sb = new StringBuilder();
        for (byte x : md.digest()) sb.append(String.format("%02x", x & 255));
        return sb.toString();
    }
    private static void download(String url, File to, long size) throws Exception {
        for (int hop = 0; hop < 5; hop++) {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000); c.setReadTimeout(60000);
            c.setRequestProperty("User-Agent", "APL TV");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) { url = new URL(new URL(url), c.getHeaderField("Location")).toString(); c.disconnect(); continue; }
            if (code != 200) { c.disconnect(); throw new Exception("HTTP " + code); }
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(to)) {
                byte[] b = new byte[65536]; int n; long got = 0;
                while ((n = in.read(b)) > 0) { got += n; if (got > size + 1048576) throw new Exception("too big"); out.write(b, 0, n); }
            } finally { c.disconnect(); }
            return;
        }
        throw new Exception("too many redirects");
    }
    static boolean canInstall(Context ctx) { return Build.VERSION.SDK_INT < 26 || ctx.getPackageManager().canRequestPackageInstalls(); }
    /* Android 12 and later, APL TV installed its own last update: the next one goes through without a click */
    static boolean silent(Context c) {
        if (Build.VERSION.SDK_INT < 31 || !canInstall(c)) return false;
        try { return c.getPackageName().equals(c.getPackageManager().getInstallSourceInfo(c.getPackageName()).getInstallingPackageName()); }
        catch (Exception e) { return false; }
    }

    /* update.json checked, then the newer .apk downloaded and checked: events { state: current|ready|error, version } */
    static void fetch(final Context ctx, final String manifest, final String sig, final Events ev) {
        new Thread(() -> {
            try {
                if (!verify(manifest, sig)) { ev.send("{\"state\":\"error\",\"error\":\"bad signature\"}"); return; }
                JSONObject a = new JSONObject(manifest).optJSONObject("android");
                long cur;
                if (Build.VERSION.SDK_INT >= 28) cur = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).getLongVersionCode();
                else cur = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionCode;
                if (a == null || a.optLong("code") <= cur) { ev.send("{\"state\":\"current\"}"); return; }
                String url = a.getString("url"), sha = a.getString("sha256"), ver = a.optString("version");
                long size = a.getLong("size");
                if (!url.startsWith("https://") && !url.startsWith("http://")) throw new Exception("bad address");
                File dir = new File(ctx.getCacheDir(), "update");
                dir.mkdirs();
                File[] old = dir.listFiles();
                File f = new File(dir, "apl-tv-" + ver.replaceAll("[^0-9.]", "") + ".apk");
                if (old != null) for (File o : old) if (!o.getName().equals(f.getName())) o.delete();
                if (!(f.exists() && f.length() == size && sha.equals(sha256(f)))) {
                    download(url, f, size);
                    if (f.length() != size || !sha.equals(sha256(f))) { f.delete(); ev.send("{\"state\":\"error\",\"error\":\"checksum\"}"); return; }
                }
                ready = f;
                ev.send("{\"state\":\"ready\",\"version\":" + q(ver) + ",\"canInstall\":" + canInstall(ctx) + "}");
            } catch (Exception e) { ev.send("{\"state\":\"error\",\"error\":" + q(e.getClass().getSimpleName() + ": " + e.getMessage()) + "}"); }
        }).start();
    }

    /* Android's screen where APL TV is allowed to install its updates (once) */
    static void allow(Activity act) {
        try { act.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + act.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
        catch (Exception e) { try { act.startActivity(new Intent(Settings.ACTION_SECURITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) {} }
    }

    /* Its own update installed while it was open: APL TV opens again (the "reopen" mark is set just before installing,
       so an update installed from elsewhere, APL TV not open, does not open it) */
    public static final class Replaced extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            android.content.SharedPreferences sp = c.getSharedPreferences("update", Context.MODE_PRIVATE);
            long at = sp.getLong("reopen", 0);
            sp.edit().remove("reopen").apply();
            if (System.currentTimeMillis() - at > 10 * 60000) return;
            try { c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) {}
        }
    }

    private static volatile int session = -1;                 // the install under way: only its own answers count
    private static volatile Activity asker;
    private static volatile Events told;

    /* (2.5.7) What Android's installer answers. Declared in the manifest and closed to the other apps (exported false), and
       asked for by its own name: up to Android 12, the receiver of before took the message of any app, and opened the
       screen that message carried (Google Play's "Intent Redirection"). */
    public static final class Status extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            Events ev = told;
            Activity act = asker;
            if (i == null || ev == null || act == null || session < 0 || i.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != session) return;
            int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, -999);
            if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = installScreen(c, i);
                if (confirm == null) { ev.send("{\"state\":\"failed\",\"error\":\"no install screen\"}"); return; }
                try { act.startActivity(confirm); } catch (Exception e) { ev.send("{\"state\":\"failed\",\"error\":" + q(e.getMessage()) + "}"); return; }
                ev.send("{\"state\":\"asking\"}");
            } else if (st != PackageInstaller.STATUS_SUCCESS) {
                ev.send("{\"state\":\"failed\",\"error\":" + q(st + " " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)) + "}");
            }
        }
    }
    /* Android's own "Install" screen and no other: a new intent, never the one received, with only its name, the number of
       our install and its plain values (no address, no file, no right given to another app), for a screen of the system */
    private static Intent installScreen(Context c, Intent from) {
        Intent got = from.getParcelableExtra(Intent.EXTRA_INTENT);
        if (got == null || got.getAction() == null || !got.getAction().startsWith("android.content.pm.action.")) return null;
        Intent safe = new Intent(got.getAction());
        ComponentName to = got.getComponent();
        if (to != null) safe.setComponent(to); else if (got.getPackage() != null) safe.setPackage(got.getPackage());
        if (c.getPackageName().equals(to != null ? to.getPackageName() : got.getPackage())) return null;
        // Android 11 and later may not say who answers (the manifest's queries ask for it): then its name alone is used
        ResolveInfo r = c.getPackageManager().resolveActivity(safe, 0);
        if (r != null && r.activityInfo != null && (r.activityInfo.applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) == 0) return null;
        try {
            Bundle x = got.getExtras();
            if (x != null) for (String k : x.keySet()) {
                Object v = x.get(k);
                if (v instanceof String) safe.putExtra(k, (String) v);
                else if (v instanceof Integer) safe.putExtra(k, (int) v);
                else if (v instanceof Long) safe.putExtra(k, (long) v);
                else if (v instanceof Boolean) safe.putExtra(k, (boolean) v);
            }
        } catch (RuntimeException ignored) {}
        return safe.putExtra(PackageInstaller.EXTRA_SESSION_ID, session).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    /* The ready .apk installed (PackageInstaller): events { state: installing|asking|failed } (success: Android restarts APL TV's process) */
    static void install(final Activity act, final Events ev, final boolean reopen) {
        final File f = ready;
        if (f == null || !f.exists()) { ev.send("{\"state\":\"failed\",\"error\":\"nothing downloaded\"}"); return; }
        if (!canInstall(act)) { ev.send("{\"state\":\"permission\"}"); return; }
        asker = act;
        told = ev;
        new Thread(() -> {
            try {
                PackageInstaller pi = act.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                p.setAppPackageName(act.getPackageName());
                if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                int id = pi.createSession(p);
                session = id;
                try (PackageInstaller.Session s = pi.openSession(id)) {
                    try (InputStream in = new FileInputStream(f); OutputStream out = s.openWrite("apltv.apk", 0, f.length())) {
                        byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n);
                        s.fsync(out);
                    }
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    PendingIntent pend = PendingIntent.getBroadcast(act, id, new Intent(act, Status.class), flags);
                    // reopened after the update only when it was installed in front of you (not when you had left APL TV);
                    // Android 14 and later refuse it anyway (an app opened from the background), the page says so first
                    if (reopen) act.getSharedPreferences("update", Context.MODE_PRIVATE).edit().putLong("reopen", System.currentTimeMillis()).apply();
                    ev.send("{\"state\":\"installing\"}");
                    s.commit(pend.getIntentSender());
                }
            } catch (Exception e) { ev.send("{\"state\":\"failed\",\"error\":" + q(e.getClass().getSimpleName() + ": " + e.getMessage()) + "}"); }
        }).start();
    }
}

package com.knikt.apltv;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Process;
import android.os.SystemClock;
import android.util.Log;

import androidx.tvprovider.media.tv.Channel;
import androidx.tvprovider.media.tv.ChannelLogoUtils;
import androidx.tvprovider.media.tv.PreviewProgram;
import androidx.tvprovider.media.tv.TvContractCompat;
import androidx.tvprovider.media.tv.WatchNextProgram;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/* (2.3) APL TV on the TV's own Home (Android TV 8 and later, Google TV): the movies and episodes you are watching in its
   Play Next row (Google TV: Continue Watching), and an "APL TV" row of your favorite channels with what is on now
   (Android TV's Home; Google TV shows no rows of apps). The page sends the very list of APL Launcher's Top Shelf
   (js/app.js pushShelf, Bridge.shelf); it is written here on a thread of its own, at most every 5 minutes while APL TV
   is on screen, and a moment after it leaves the screen. Each title and channel is a row of the TV's database
   (TvContract), found again by its id in APL TV: changed in place, taken away once finished or gone. Opened from the
   Home, APL TV starts on it (MainActivity takeRequest: resume=, channel=). Off in Settings > Privacy: all taken away.
   The phone widget (HomeWidget.java) is told of each new list too. */
final class HomeScreen {
    private static final String TAG = "APLTV";
    private static final long GAP = 5 * 60 * 1000L, SOON = 3000;
    private static Handler bg;
    private static String pending, lastSig = "";
    private static long lastRun = -GAP;
    private static Context app;

    /* Android TV or Google TV 8 and later (not a phone, not a Fire TV: Amazon's Home has none of this) */
    private static Boolean can;
    static boolean supported(Context c) {
        if (can != null) return can;
        boolean ok = false;
        try {
            PackageManager pm = c.getPackageManager();
            ok = Build.VERSION.SDK_INT >= 26 && !Crash.touch(c) && !"Amazon".equalsIgnoreCase(Build.MANUFACTURER)
                && pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK) && pm.resolveContentProvider(TvContractCompat.AUTHORITY, 0) != null;
        } catch (Exception e) { }
        return can = ok;
    }

    /* A new list from the page. away: APL TV just left the screen (written in a moment, not in 5 minutes) */
    static synchronized void push(Context c, String json, boolean away) {
        if (app == null) {
            app = c.getApplicationContext();
            HandlerThread t = new HandlerThread("apl-home", Process.THREAD_PRIORITY_BACKGROUND);
            t.start();
            bg = new Handler(t.getLooper());
        }
        pending = json;
        bg.removeCallbacks(WIDGET);
        bg.postDelayed(WIDGET, SOON);
        if (!supported(app)) return;
        bg.removeCallbacks(RUN);
        bg.postDelayed(RUN, away ? SOON : Math.max(SOON, lastRun + GAP - SystemClock.elapsedRealtime()));
    }

    private static final Runnable WIDGET = () -> HomeWidget.changed(app);
    private static final Runnable RUN = () -> {
        String json;
        synchronized (HomeScreen.class) { json = pending; lastRun = SystemClock.elapsedRealtime(); }
        if (json != null) write(app, json);
    };

    private static void write(Context c, String json) {
        try {
            JSONObject o = new JSONObject(json);
            boolean on = o.optBoolean("home", true);
            JSONArray cont = o.optJSONArray("continueWatching"), chans = o.optJSONArray("channels");
            // the same lists as last time (APL TV sends them every 5 minutes): nothing to write
            String sig = on ? String.valueOf(cont) + "\n" + chans + "\n" + o.optJSONObject("labels") : "off";
            if (sig.equals(lastSig)) return;
            long t0 = SystemClock.elapsedRealtime();
            if (!on) clear(c);
            else {
                watchNext(c, cont);
                channels(c, chans, o.optJSONObject("labels"));
            }
            lastSig = sig;
            Log.i(TAG, "home screen: " + (on ? (cont == null ? 0 : cont.length()) + " titles, " + (chans == null ? 0 : chans.length()) + " channels" : "off")
                + " in " + (SystemClock.elapsedRealtime() - t0) + " ms");
        } catch (Throwable e) {
            Log.w(TAG, "home screen: " + e);
        }
    }

    /* How the Home opens APL TV on something (MainActivity takeRequest), or on its Home page */
    static String open(Context c, String key, String value) {
        Intent i = new Intent(c, MainActivity.class);
        if (key != null) i.putExtra(key, value);
        return i.toUri(Intent.URI_INTENT_SCHEME);
    }

    private static String idOf(JSONObject x, String key) {
        JSONObject d = x == null ? null : x.optJSONObject("data");
        String id = d == null ? "" : d.optString(key, "");
        return id.isEmpty() || id.length() > 120 ? null : id;
    }

    /* ---------- Play Next (Continue Watching) ---------- */
    private static void watchNext(Context c, JSONArray list) throws org.json.JSONException {
        ContentResolver cr = c.getContentResolver();
        /* when each title was last written here: one written before and gone now was taken out by hand on the Home (the
           Android TV emulator's Home deletes its row; others only hide it) */
        SharedPreferences sp = c.getSharedPreferences("home", Context.MODE_PRIVATE);
        JSONObject wrote = new JSONObject(sp.getString("wrote", "{}")), written = new JSONObject();
        Map<String, WatchNextProgram> have = new HashMap<>();
        try (Cursor k = cr.query(TvContractCompat.WatchNextPrograms.CONTENT_URI, WatchNextProgram.PROJECTION, null, null, null)) {
            while (k != null && k.moveToNext()) {
                WatchNextProgram p = WatchNextProgram.fromCursor(k);
                String id = p.getInternalProviderId();
                // a row of ours with no id, or twice the same: it goes
                if (id == null || have.containsKey(id)) cr.delete(TvContractCompat.buildWatchNextProgramUri(p.getId()), null, null);
                else have.put(id, p);
            }
        }
        Set<String> keep = new HashSet<>();
        long now = System.currentTimeMillis();
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject x = list.optJSONObject(i);
            String id = idOf(x, "resume");
            if (id == null || !keep.add(id)) continue;
            long at = x.optLong("at", 0), before = wrote.optLong(id, 0);
            boolean told = at > 0 && at <= now;
            if (!told) at = now - i * 60000L;          // (a page before 2.3 says not when: kept in its order)
            WatchNextProgram old = have.get(id);
            // taken out of Play Next by hand on the Home (hidden, or its row deleted): back only once watched again since
            boolean away = old != null ? !old.isBrowsable() : before > 0;
            if (away && (!told || at <= Math.max(before, old != null ? old.getLastEngagementTimeUtcMillis() : 0))) {
                written.put(id, Math.max(before, 1));
                continue;
            }
            if (old != null && !old.isBrowsable()) { cr.delete(TvContractCompat.buildWatchNextProgramUri(old.getId()), null, null); old = null; }
            written.put(id, at);
            boolean episode = "series".equals(x.optString("kind")), next = x.optBoolean("next");
            String sub = x.optString("sub", ""), image = x.optString("image", ""), poster = x.optString("poster", "");
            WatchNextProgram.Builder b = new WatchNextProgram.Builder();
            b.setWatchNextType(next ? TvContractCompat.WatchNextPrograms.WATCH_NEXT_TYPE_NEXT : TvContractCompat.WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE)
             .setLastEngagementTimeUtcMillis(at)
             .setType(episode ? TvContractCompat.WatchNextPrograms.TYPE_TV_EPISODE : TvContractCompat.WatchNextPrograms.TYPE_MOVIE)
             .setTitle(x.optString("title", ""))
             .setDescription(sub.isEmpty() ? null : sub)
             .setInternalProviderId(id)
             .setContentId(id)
             .setIntentUri(Uri.parse(open(c, "resume", id)));
            if (episode && !sub.isEmpty()) b.setEpisodeTitle(sub);
            // a wide picture (the title's backdrop) fills the Home's card; a poster otherwise
            if (x.optBoolean("wide") && Art.web(image)) b.setPosterArtUri(Uri.parse(image)).setPosterArtAspectRatio(TvContractCompat.WatchNextPrograms.ASPECT_RATIO_16_9);
            else if (Art.web(poster)) b.setPosterArtUri(Uri.parse(poster)).setPosterArtAspectRatio(TvContractCompat.WatchNextPrograms.ASPECT_RATIO_2_3);
            else if (Art.web(image)) b.setPosterArtUri(Uri.parse(image)).setPosterArtAspectRatio(TvContractCompat.WatchNextPrograms.ASPECT_RATIO_16_9);
            // where you are: the Home draws its bar from the length and the minute (always written: a row changed in place
            // to the next episode kept the bar of the one before)
            long dur = x.optLong("dur", 0), pos = x.optLong("pos", 0);
            boolean bar = !next && dur > 0 && pos > 0 && pos < dur && dur < 24 * 3600;
            b.setDurationMillis(bar ? (int) (dur * 1000) : 0).setLastPlaybackPositionMillis(bar ? (int) (pos * 1000) : 0);
            if (old == null) cr.insert(TvContractCompat.WatchNextPrograms.CONTENT_URI, b.build().toContentValues());
            else cr.update(TvContractCompat.buildWatchNextProgramUri(old.getId()), b.build().toContentValues(), null, null);
        }
        // finished, taken out of Continue Watching, or from a playlist that is gone
        for (Map.Entry<String, WatchNextProgram> e : have.entrySet())
            if (!keep.contains(e.getKey())) cr.delete(TvContractCompat.buildWatchNextProgramUri(e.getValue().getId()), null, null);
        sp.edit().putString("wrote", written.toString()).apply();
    }

    /* ---------- the APL TV channel: your favorite channels ---------- */
    private static void channels(Context c, JSONArray list, JSONObject labels) {
        ContentResolver cr = c.getContentResolver();
        SharedPreferences sp = c.getSharedPreferences("home", Context.MODE_PRIVATE);
        long ch = sp.getLong("channel", -1);
        if (ch >= 0 && !exists(cr, TvContractCompat.buildChannelUri(ch))) ch = -1;     // taken away (the TV's data cleared)
        int n = list == null ? 0 : list.length();
        if (ch < 0 && n == 0) return;
        String about = labels == null ? "" : labels.optString("channels", "");
        if (ch < 0) {
            Channel.Builder cb = new Channel.Builder();
            cb.setType(TvContractCompat.Channels.TYPE_PREVIEW)
              .setDisplayName("APL TV")
              .setAppLinkIntentUri(Uri.parse(open(c, null, null)))
              .setInternalProviderId("apltv-channels");
            if (!about.isEmpty()) cb.setDescription(about);
            Uri u = cr.insert(TvContractCompat.Channels.CONTENT_URI, cb.build().toContentValues());
            if (u == null) { Log.w(TAG, "home screen: no channel made"); return; }
            ch = ContentUris.parseId(u);
            sp.edit().putLong("channel", ch).apply();
            Bitmap logo = BitmapFactory.decodeResource(c.getResources(), R.mipmap.ic_logo);        // a picture: the launcher icon is an xml since 2.4.3
            if (logo != null) ChannelLogoUtils.storeChannelLogo(c, ch, logo);
            // an app's first channel: on the Home without a question (only asked once: taken away by you, it stays away)
            TvContractCompat.requestChannelBrowsable(c, ch);
        }
        Map<String, Long> have = new HashMap<>();
        try (Cursor k = cr.query(TvContractCompat.buildPreviewProgramsUriForChannel(ch), PreviewProgram.PROJECTION, null, null, null)) {
            while (k != null && k.moveToNext()) {
                PreviewProgram p = PreviewProgram.fromCursor(k);
                String id = p.getInternalProviderId();
                if (id == null || have.containsKey(id)) cr.delete(TvContractCompat.buildPreviewProgramUri(p.getId()), null, null);
                else have.put(id, p.getId());
            }
        }
        Set<String> keep = new HashSet<>(), cards = new HashSet<>();
        long now = System.currentTimeMillis();
        for (int i = 0; i < n; i++) {
            JSONObject x = list.optJSONObject(i);
            String id = idOf(x, "channel");
            if (id == null || !keep.add(id)) continue;
            String name = x.optString("name", ""), on = x.optString("now", "");
            long start = x.optLong("start", 0), end = x.optLong("end", 0);
            boolean live = !on.isEmpty() && (end <= 0 || end > now);       // a programme that is over says nothing any more
            PreviewProgram.Builder b = new PreviewProgram.Builder();
            b.setChannelId(ch)
             .setType(TvContractCompat.PreviewPrograms.TYPE_CHANNEL)
             .setTitle(name)
             .setDescription(live ? on : null)
             .setInternalProviderId(id)
             .setContentId(id)
             .setIntentUri(Uri.parse(open(c, "channel", id)))
             .setWeight(n - i)
             .setLive(true);
            if (live && start > 0 && end > start) b.setStartTimeUtcMillis(start).setEndTimeUtcMillis(end);
            String card = Art.card(c, x.optString("logo", ""), name, cards);
            if (card != null) b.setPosterArtUri(Uri.parse(card)).setPosterArtAspectRatio(TvContractCompat.PreviewPrograms.ASPECT_RATIO_16_9);
            Long old = have.get(id);
            if (old == null) cr.insert(TvContractCompat.PreviewPrograms.CONTENT_URI, b.build().toContentValues());
            else cr.update(TvContractCompat.buildPreviewProgramUri(old), b.build().toContentValues(), null, null);
        }
        for (Map.Entry<String, Long> e : have.entrySet())
            if (!keep.contains(e.getKey())) cr.delete(TvContractCompat.buildPreviewProgramUri(e.getValue()), null, null);
        Art.prune(c, cards);
    }

    private static boolean exists(ContentResolver cr, Uri u) {
        try (Cursor k = cr.query(u, new String[] { TvContractCompat.Channels._ID }, null, null, null)) {
            return k != null && k.moveToFirst();
        } catch (Exception e) { return false; }
    }

    /* Off in Settings: Play Next and the channel's programs are taken away */
    private static void clear(Context c) {
        ContentResolver cr = c.getContentResolver();
        try (Cursor k = cr.query(TvContractCompat.WatchNextPrograms.CONTENT_URI, new String[] { TvContractCompat.WatchNextPrograms._ID }, null, null, null)) {
            while (k != null && k.moveToNext()) cr.delete(TvContractCompat.buildWatchNextProgramUri(k.getLong(0)), null, null);
        }
        SharedPreferences sp = c.getSharedPreferences("home", Context.MODE_PRIVATE);
        long ch = sp.getLong("channel", -1);
        /* the channel itself is kept, empty (the Home hides an empty row): only an app's first channel goes on the Home
           without a question, so one made again after On would stay hidden */
        if (ch >= 0) cr.delete(TvContractCompat.buildPreviewProgramsUriForChannel(ch), null, null);
        sp.edit().remove("wrote").apply();
        Art.prune(c, new HashSet<>());
    }
}

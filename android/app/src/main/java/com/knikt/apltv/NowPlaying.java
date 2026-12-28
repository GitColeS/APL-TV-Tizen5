package com.knikt.apltv;

import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Looper;

import androidx.annotation.Nullable;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.SimpleBasePlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.ui.PlayerNotificationManager;

import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/* (2.5) The lock screen, the notification and the system's media keys (Bluetooth, a keyboard, Google Assistant).
   What plays is the PAGE's (js/mediasession.js tells it through APLAndroid.nowPlaying: title, line under it, picture,
   length, place, which buttons serve a movie, an episode or a channel); what the buttons do is the page's too (they
   call back TV.mediaSession.native, so a button does what the remote's does). The session is over a player of its own
   that only describes this, not over ExoPlayer: a channel behind live has a length and a place that ExoPlayer does not know.
   A phone or a tablet: the lock screen (media3 MediaSession) and a notification. A TV: the session only, never a
   notification (the TV's own media keys and assistants).
   Where the app is left, the video waits (Player.suspend: it stops today, and keeps doing so): so the session says
   nothing then and the notification goes, there is no sound to control. Back on screen, they come again. */
final class NowPlaying {
    interface Page { void tell(String name, double arg); }

    private static final String CHANNEL = "nowplaying";
    private static final int NOTE = 7165;

    private final Activity act;
    private final Page page;
    private final boolean tv;
    private Face face;
    private MediaSession session;
    private PlayerNotificationManager notes;
    private boolean visible = true, noted = false;

    // what the page said last
    private boolean on = false, playing = false, seekBtn = false, trackBtn = false, seekto = false, hasNext = false, hasPrev = false, live = false;
    private String id = "", title = "", sub = "", art = "";
    private long durMs = 0, posMs = 0;
    private float rate = 1f;
    private volatile Bitmap bitmap = null;
    private String bitmapFor = "";

    NowPlaying(Activity act, Page page) {
        this.act = act; this.page = page;
        UiModeManager um = (UiModeManager) act.getSystemService(Context.UI_MODE_SERVICE);
        tv = um != null && um.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION
            || !act.getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_TOUCHSCREEN);
        try {
            face = new Face(Looper.getMainLooper());
            Intent open = new Intent(act, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pi = PendingIntent.getActivity(act, 1, open, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
            session = new MediaSession.Builder(act, face).setId("apltv").setSessionActivity(pi).build();
            Crash.letNamelessKeysGo();
        } catch (Throwable e) { session = null; }       // a device that refuses it: the app goes on without
    }

    /* ---------- from the page ---------- */
    void update(String json) {
        try {
            JSONObject o = new JSONObject(json);
            on = o.optBoolean("on", false);
            if (on) {
                String nid = o.optString("id", "");
                title = o.optString("title", ""); sub = o.optString("sub", "");
                String na = o.optString("art", "");
                live = o.optBoolean("live", false);
                durMs = Math.max(0, (long) (o.optDouble("dur", 0) * 1000)); posMs = Math.max(0, (long) (o.optDouble("pos", 0) * 1000));
                rate = (float) o.optDouble("rate", 1); if (!(rate > 0)) rate = 1f;
                playing = o.optBoolean("playing", false);
                seekBtn = o.optBoolean("seekBtn", false); trackBtn = o.optBoolean("trackBtn", false); seekto = o.optBoolean("seekto", false);
                hasNext = o.optBoolean("next", false); hasPrev = o.optBoolean("prev", false);
                // the picture is loaded once for a title (not at each change of place)
                if (!na.equals(art) || !nid.equals(id)) { art = na; bitmap = null; bitmapFor = ""; loadArt(na); }
                id = nid;
            }
        } catch (Exception e) { on = false; }
        refresh();
    }
    void visible(boolean v) { if (visible == v) return; visible = v; refresh(); }
    void release() {
        try { if (notes != null) { notes.setPlayer(null); notes = null; } } catch (Throwable ignored) {}
        try { if (session != null) { session.release(); session = null; } } catch (Throwable ignored) {}
    }

    private void refresh() {
        if (face == null) return;
        face.changed();
        boolean show = on && visible && !tv && session != null && Notify.can(act);
        if (show && !noted) startNote();
        else if (!show && noted) stopNote();
        else if (show && notes != null) notes.invalidate();
    }

    /* ---------- the notification (a phone, a tablet) ---------- */
    private void startNote() {
        try {
            NotificationManager nm = (NotificationManager) act.getSystemService(Context.NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "APL TV", NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false); ch.setSound(null, null);
                nm.createNotificationChannel(ch);
            }
            Intent open = new Intent(act, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            final PendingIntent pi = PendingIntent.getActivity(act, 2, open, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
            notes = new PlayerNotificationManager.Builder(act, NOTE, CHANNEL)
                .setMediaDescriptionAdapter(new PlayerNotificationManager.MediaDescriptionAdapter() {
                    @Override public CharSequence getCurrentContentTitle(androidx.media3.common.Player p) { return title; }
                    @Nullable @Override public PendingIntent createCurrentContentIntent(androidx.media3.common.Player p) { return pi; }
                    @Nullable @Override public CharSequence getCurrentContentText(androidx.media3.common.Player p) { return sub; }
                    @Nullable @Override public Bitmap getCurrentLargeIcon(androidx.media3.common.Player p, PlayerNotificationManager.BitmapCallback cb) { return bitmap; }
                }).setSmallIconResourceId(R.drawable.ic_notify).build();
            notes.setUseStopAction(false);
            notes.setUseNextActionInCompactView(false);
            notes.setUsePreviousActionInCompactView(false);
            notes.setColorized(false);
            notes.setPriority(androidx.core.app.NotificationCompat.PRIORITY_LOW);
            notes.setMediaSessionToken(session.getSessionCompatToken());
            notes.setPlayer(face);
            noted = true;
        } catch (Throwable e) { noted = false; notes = null; }          // no notification, no crash
    }
    private void stopNote() {
        noted = false;
        try { if (notes != null) { notes.setPlayer(null); notes = null; } } catch (Throwable ignored) {}
    }

    private void loadArt(final String url) {
        if (url == null || !url.startsWith("http")) return;
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(8000); c.setReadTimeout(8000);
                try (InputStream in = c.getInputStream()) {
                    BitmapFactory.Options o = new BitmapFactory.Options(); o.inSampleSize = 1;
                    Bitmap b = BitmapFactory.decodeStream(in, null, o);
                    if (b != null && url.equals(art)) {
                        if (b.getWidth() > 512) b = Bitmap.createScaledBitmap(b, 512, Math.max(1, b.getHeight() * 512 / b.getWidth()), true);
                        bitmap = b; bitmapFor = url;
                        act.runOnUiThread(() -> { if (notes != null) notes.invalidate(); });
                    }
                }
            } catch (Throwable ignored) { }
        }, "nowplaying-art").start();
    }

    /* ---------- the player the session and the notification see ---------- */
    private final class Face extends SimpleBasePlayer {
        Face(Looper l) { super(l); }
        void changed() { try { invalidateState(); } catch (Throwable ignored) {} }

        @Override protected State getState() {
            androidx.media3.common.Player.Commands.Builder cb = new androidx.media3.common.Player.Commands.Builder();
            if (!(on && visible)) return new State.Builder().setAvailableCommands(cb.build()).setPlaybackState(androidx.media3.common.Player.STATE_IDLE).build();
            cb.addAll(androidx.media3.common.Player.COMMAND_PLAY_PAUSE, androidx.media3.common.Player.COMMAND_GET_CURRENT_MEDIA_ITEM,
                androidx.media3.common.Player.COMMAND_GET_METADATA, androidx.media3.common.Player.COMMAND_GET_TIMELINE, androidx.media3.common.Player.COMMAND_STOP);
            if (seekto) cb.addAll(androidx.media3.common.Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM, androidx.media3.common.Player.COMMAND_SEEK_TO_MEDIA_ITEM);
            if (seekBtn) cb.addAll(androidx.media3.common.Player.COMMAND_SEEK_BACK, androidx.media3.common.Player.COMMAND_SEEK_FORWARD, androidx.media3.common.Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM);
            if (trackBtn && hasNext) cb.add(androidx.media3.common.Player.COMMAND_SEEK_TO_NEXT);
            if (trackBtn && hasPrev) cb.add(androidx.media3.common.Player.COMMAND_SEEK_TO_PREVIOUS);
            MediaMetadata.Builder md = new MediaMetadata.Builder().setTitle(title).setArtist(sub.isEmpty() ? null : sub).setDisplayTitle(title);
            if (art != null && art.startsWith("http")) md.setArtworkUri(Uri.parse(art));
            boolean hasLen = durMs > 0;
            MediaItemData item = new MediaItemData.Builder("apltv-now")
                .setMediaItem(new MediaItem.Builder().setMediaId(id).setMediaMetadata(md.build()).build())
                .setMediaMetadata(md.build())
                .setDurationUs(hasLen ? durMs * 1000 : C.TIME_UNSET)
                .setIsSeekable(hasLen && seekto)
                .setIsDynamic(false)
                .build();
            return new State.Builder()
                .setAvailableCommands(cb.build())
                .setPlayWhenReady(playing, androidx.media3.common.Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
                .setPlaybackState(androidx.media3.common.Player.STATE_READY)
                .setPlaylist(ImmutableList.of(item))
                .setCurrentMediaItemIndex(0)
                .setContentPositionMs(playing ? PositionSupplier.getExtrapolating(posMs, rate) : PositionSupplier.getConstant(posMs))
                .setPlaybackParameters(new PlaybackParameters(rate))
                .setSeekBackIncrementMs(10000).setSeekForwardIncrementMs(10000)
                .build();
        }
        @Override protected ListenableFuture<?> handleSetPlayWhenReady(boolean want) {
            playing = want; page.tell(want ? "play" : "pause", 0); changed();
            return Futures.immediateVoidFuture();
        }
        @Override protected ListenableFuture<?> handleStop() { page.tell("stop", 0); return Futures.immediateVoidFuture(); }
        @Override protected ListenableFuture<?> handleSeek(int index, long positionMs, int command) {
            if (command == androidx.media3.common.Player.COMMAND_SEEK_TO_NEXT || command == androidx.media3.common.Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM) page.tell("nexttrack", 0);
            else if (command == androidx.media3.common.Player.COMMAND_SEEK_TO_PREVIOUS || command == androidx.media3.common.Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM) page.tell("previoustrack", 0);
            else if (positionMs >= 0 && positionMs != C.TIME_UNSET) { posMs = positionMs; page.tell("seekto", positionMs / 1000.0); changed(); }
            return Futures.immediateVoidFuture();
        }
    }
}

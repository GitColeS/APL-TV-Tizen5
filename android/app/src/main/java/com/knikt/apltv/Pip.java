package com.knikt.apltv;

import android.annotation.TargetApi;
import android.app.Activity;
import android.app.AppOpsManager;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Rational;
import android.view.WindowManager;
import android.widget.FrameLayout;

/* (3.4, #224) Android's own Picture in Picture, on a phone or a tablet: APL TV left while a video plays full screen
   (Home, another app), the video goes on in the system's small window; its button in the player does it at once.
   The page and the video stay as they are, on their stage (MainActivity), which is only drawn smaller: nothing is laid
   out again, the subtitles (drawn by the page) come along, and the way back is immediate. The page hides the rest of
   the player meanwhile (js/osd.js sysPip). The window's buttons are the media session's (NowPlaying.java).
   Android 12 and later start it themselves as the app goes (setAutoEnterEnabled, the smooth way with the gestures);
   before, onUserLeaveHint does. A TV never: its remote cannot reach the window. */
final class Pip {
    private final Activity act;
    private final FrameLayout root, stage;
    private final Player player;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private boolean wanted = false;      // the page: a video full screen, and the setting on
    private boolean armed = false;       // Android was told to start it when APL TV is left (12 and later)
    private boolean on = false;          // in the small window, or asked for it
    private boolean small = false;       // the stage drawn smaller: until the window has its size back
    private long quietUntil = 0;         // one of our own windows opens (a file, a voice): not a way out

    static volatile boolean old = false;                                  // the development builds' (MainActivity sysPipOld)
    private static boolean auto() { return Build.VERSION.SDK_INT >= 31 && !old; }

    Pip(Activity act, FrameLayout root, FrameLayout stage, Player player) { this.act = act; this.root = root; this.stage = stage; this.player = player; }

    static boolean can(Activity a) {
        return Build.VERSION.SDK_INT >= 26 && Crash.touch(a) && a.getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }
    /* Android's settings list the apps that may (Special app access): turned off there, nothing opens */
    @TargetApi(26) @SuppressWarnings("deprecation")
    boolean allowed() {
        try {
            AppOpsManager m = (AppOpsManager) act.getSystemService(Context.APP_OPS_SERVICE);
            int r = m.checkOpNoThrow(AppOpsManager.OPSTR_PICTURE_IN_PICTURE, android.os.Process.myUid(), act.getPackageName());
            return r == AppOpsManager.MODE_ALLOWED || r == AppOpsManager.MODE_DEFAULT;
        } catch (Throwable t) { return true; }
    }
    void openSettings() {
        quiet();
        try { act.startActivity(new Intent("android.settings.PICTURE_IN_PICTURE_SETTINGS", Uri.parse("package:" + act.getPackageName()))); } catch (Exception ignored) { }
    }

    boolean on() { return on; }
    /* APL TV goes: whether the video may be on its way to the small window (onPause comes before Android says so) */
    boolean stays() { return on || armed; }

    void wanted(boolean w) { wanted = w; ui.removeCallbacks(tick); tick.run(); }
    void quiet() { quietUntil = android.os.SystemClock.elapsedRealtime() + 2000; arm(); }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            arm();
            if (on) root.setKeepScreenOn(player.running());      // a paused window lets the screen turn off
            if (wanted || on) ui.postDelayed(this, 1000);
        }
    };
    private boolean ready() { return wanted && player.running() && player.hasPicture() && android.os.SystemClock.elapsedRealtime() > quietUntil; }
    private void arm() {
        if (!auto()) return;
        boolean w = on ? armed : ready();
        if (w == armed && !w) return;
        armed = w;
        try { act.setPictureInPictureParams(params()); } catch (Throwable t) { armed = false; }
    }
    @TargetApi(26)
    private PictureInPictureParams params() {
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder();
        int w = stage.getWidth(), h = stage.getHeight();
        if (w > 0 && h > 0) {
            float r = Math.max(0.42f, Math.min(2.39f, w / (float) h));       // what Android takes
            b.setAspectRatio(Math.abs(r - 16f / 9f) < 0.02f ? new Rational(16, 9) : new Rational(Math.round(r * 1000), 1000));
            if (!on) { Rect at = new Rect(); if (stage.getGlobalVisibleRect(at)) b.setSourceRectHint(at); }
        }
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(armed);
        return b.build();
    }

    /* MainActivity.onUserLeaveHint: Android 8 to 11 */
    void leaving() { if (Build.VERSION.SDK_INT >= 26 && !auto() && ready()) enter(); }
    boolean enter() {
        if (Build.VERSION.SDK_INT < 26 || on) return on;
        try {
            on = true;                   // before Android's own word: the window changes size first on some
            if (!act.enterPictureInPictureMode(params())) on = false;
        } catch (Throwable t) { on = false; }
        return on;
    }
    /* Android's word: in the window, or out of it (full screen again, or closed) */
    void changed(boolean in) {
        on = in;
        if (in) {
            small = true;
            act.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            player.shareSound(true);
            fit(root.getWidth(), root.getHeight());
            ui.removeCallbacks(tick); tick.run();
        } else {
            root.setKeepScreenOn(false);
            act.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            player.shareSound(false);
        }
    }
    /* MainActivity.onResume: back on the screen. The window has its size a moment later, turned sideways for the video; where
       it does not turn, the page takes the size there is */
    void back() { ui.removeCallbacks(settle); ui.postDelayed(settle, 800); }
    private final Runnable settle = new Runnable() { @Override public void run() { if (!on && small) { whole(); root.requestLayout(); } } };
    private void whole() { small = false; stage.setScaleX(1f); stage.setScaleY(1f); }
    /* The window's size: true while the stage keeps its own and is only drawn to fit (MainActivity lays nothing out) */
    boolean fit(int w, int h) {
        if (!on && !small) return false;
        int sw = stage.getWidth(), sh = stage.getHeight();
        if (w <= 0 || h <= 0 || sw <= 0 || sh <= 0) return on;
        if (!on && (!wanted || (w >= sw && h >= sh))) { whole(); return false; }        // back, or the video ended meanwhile
        small = true;
        float k = Math.min(1f, Math.min(w / (float) sw, h / (float) sh));
        stage.setScaleX(k); stage.setScaleY(k);
        return true;
    }
}

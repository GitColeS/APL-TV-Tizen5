package com.knikt.apltv;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.service.notification.StatusBarNotification;

/* (2.3) APL TV's notifications: a friend invites you to watch, a friend asks to be your friend (js/friends.js).
   Only while APL TV is in the background (on screen, its own banner says it); a tap brings APL TV back, where the
   invitation waits in its banner and in Settings > Friends. Android 13 and later need the person's yes: asked once, on
   a phone or a tablet, when Friends is opened (a TV is never asked: Android TV shows almost none of them). */
final class Notify {
    private static final String CHANNEL = "friends", PERM = "android.permission.POST_NOTIFICATIONS";
    private Notify() {}

    private static NotificationManager manager(Context c) { return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); }
    private static String clip(String s, int max, String or) { if (s == null || s.length() == 0) return or; return s.length() > max ? s.substring(0, max) : s; }

    // whether one can be shown now (js/friends.js then looks a little more often in the background)
    static boolean can(Context c) {
        try {
            NotificationManager nm = manager(c);
            if (nm == null) return false;
            if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(PERM) != PackageManager.PERMISSION_GRANTED) return false;
            return Build.VERSION.SDK_INT < 24 || nm.areNotificationsEnabled();
        } catch (Exception e) { return false; }
    }

    static boolean show(Context c, String key, String title, String text, String channelName) {
        if (!can(c)) return false;
        try {
            NotificationManager nm = manager(c);
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) {
                if (nm.getNotificationChannel(CHANNEL) == null)
                    nm.createNotificationChannel(new NotificationChannel(CHANNEL, clip(channelName, 40, "Friends"), NotificationManager.IMPORTANCE_HIGH));
                b = new Notification.Builder(c, CHANNEL);
            } else {
                b = new Notification.Builder(c).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE);
            }
            Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            b.setSmallIcon(R.drawable.ic_notify).setColor(0xFFEE2119)
             .setContentTitle(clip(title, 140, "APL TV")).setContentText(clip(text, 140, ""))
             .setContentIntent(PendingIntent.getActivity(c, 0, open, flags)).setAutoCancel(true)
             .setCategory(Notification.CATEGORY_SOCIAL);
            nm.notify(CHANNEL, key == null ? 0 : key.hashCode(), b.build());
            return true;
        } catch (Exception e) { return false; }
    }

    // back on screen: its notifications go ("" : all of them)
    static void cancel(Context c, String key) {
        try {
            NotificationManager nm = manager(c);
            if (nm == null) return;
            if (key != null && key.length() > 0) { nm.cancel(CHANNEL, key.hashCode()); return; }
            if (Build.VERSION.SDK_INT >= 23) { for (StatusBarNotification n : nm.getActiveNotifications()) if (CHANNEL.equals(n.getTag())) nm.cancel(CHANNEL, n.getId()); }
            else nm.cancelAll();
        } catch (Exception e) {}
    }

    static void ask(Activity a) {
        if (Build.VERSION.SDK_INT < 33 || a.checkSelfPermission(PERM) == PackageManager.PERMISSION_GRANTED) return;
        SharedPreferences p = a.getSharedPreferences("notify", Context.MODE_PRIVATE);
        if (p.getBoolean("asked", false)) return;
        p.edit().putBoolean("asked", true).apply();
        a.requestPermissions(new String[] { PERM }, 23);
    }
}

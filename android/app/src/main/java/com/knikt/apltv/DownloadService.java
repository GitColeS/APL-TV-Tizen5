package com.knikt.apltv;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/* (2.5) The foreground service Android 14 and later want for a transfer the person asked for and that goes on with the app
   closed (Downloads.java does the work; this only keeps the process alive and shows the progress). Type dataSync
   (FOREGROUND_SERVICE_DATA_SYNC). Android 15 and 16 stop a dataSync service after about 6 hours in 24: onTimeout pauses what is
   left, marked "stopped", and the page goes on with it the next time APL TV opens. A notification that cannot be shown (the
   person refused them) does not stop the transfer: the system still keeps the process while the service runs. */
public class DownloadService extends Service {
    private static final String CH = "downloads";
    private static final int ID = 5207;
    private static volatile boolean up = false;

    static void begin(Context c) {
        try {
            Intent i = new Intent(c, DownloadService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Exception e) { /* started from the background where Android does not allow it: the transfer goes on while the app lives */ }
    }
    static void end(Context c) { try { c.stopService(new Intent(c, DownloadService.class)); } catch (Exception e) {} up = false; }
    static void update(Context c, Downloads d) {
        if (!up) return;
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.notify(ID, build(c, d.summary()));
        } catch (Exception e) {}
    }

    private static Notification build(Context c, String sum) {
        String[] p = sum.split("\\|");
        int n = 1, pc = 0;
        try { n = Integer.parseInt(p[0]); pc = Integer.parseInt(p[1]); } catch (Exception e) {}
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm.getNotificationChannel(CH) == null) nm.createNotificationChannel(new NotificationChannel(CH, c.getString(R.string.dl_channel), NotificationManager.IMPORTANCE_LOW));
            b = new Notification.Builder(c, CH);
        } else b = new Notification.Builder(c);
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        b.setSmallIcon(R.drawable.ic_notify).setContentTitle("APL TV").setContentText(n > 1 ? c.getString(R.string.dl_many, n, pc) : c.getString(R.string.dl_one, pc))
            .setOngoing(true).setOnlyAlertOnce(true).setProgress(100, pc, false).setContentIntent(PendingIntent.getActivity(c, 5207, open, fl));
        return b.build();
    }

    @Override public int onStartCommand(Intent in, int flags, int id) {
        try {
            Notification n = build(this, Downloads.get(this).summary());
            if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC); else startForeground(ID, n);
            up = true;
        } catch (Exception e) { up = false; }
        return START_NOT_STICKY;
    }
    // Android 15 and later
    @Override public void onTimeout(int startId, int fgsType) { Downloads.get(this).timeout(); stopSelf(); up = false; }
    @Override public void onTimeout(int startId) { Downloads.get(this).timeout(); stopSelf(); up = false; }
    @Override public void onDestroy() { up = false; super.onDestroy(); }
    @Override public IBinder onBind(Intent i) { return null; }
}

package com.knikt.apltv;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/* (2.3) APL TV's widget on a phone's or a tablet's home screen: your favorite channels with what is on now, then what
   you are watching (Continue Watching); a tap opens APL TV on it (MainActivity takeRequest: channel=, resume=), the
   title bar opens APL TV. Its lists are the page's Top Shelf (ShelfProvider's file, js/app.js pushShelf), read again
   each time the page sends new ones (HomeScreen.push) and every 30 minutes (a programme that is over goes). Resizable:
   a list that scrolls. Never on a TV (onlyOnPhones turns it off there). */
public class HomeWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, views(c, id));
        m.notifyAppWidgetViewDataChanged(ids, R.id.w_list);
    }

    private static RemoteViews views(Context c, int id) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.apltv_widget);
        Intent rows = new Intent(c, Items.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        rows.setData(Uri.parse(rows.toUri(Intent.URI_INTENT_SCHEME)));       // one list per widget
        v.setRemoteAdapter(R.id.w_list, rows);
        v.setEmptyView(R.id.w_list, R.id.w_empty);
        String empty = label(c, "empty");
        if (!empty.isEmpty()) v.setTextViewText(R.id.w_empty, empty);
        int immutable = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
        PendingIntent home = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_UPDATE_CURRENT | immutable);
        v.setOnClickPendingIntent(R.id.w_head, home);
        v.setOnClickPendingIntent(R.id.w_empty, home);
        // each row adds what to open (Rows.getViewAt): the template must take it (mutable)
        int mutable = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
        v.setPendingIntentTemplate(R.id.w_list, PendingIntent.getActivity(c, 1, new Intent(c, MainActivity.class), PendingIntent.FLAG_UPDATE_CURRENT | mutable));
        return v;
    }

    /* The page sent new lists (HomeScreen.push, on its thread): the widgets read them again; nothing when there is none */
    static void changed(Context c) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            int[] ids = m == null ? null : m.getAppWidgetIds(new ComponentName(c, HomeWidget.class));
            if (ids == null || ids.length == 0) return;
            for (int id : ids) m.updateAppWidget(id, views(c, id));
            m.notifyAppWidgetViewDataChanged(ids, R.id.w_list);
        } catch (Exception e) { android.util.Log.w("APLTV", "widget: " + e); }
    }

    /* A TV has no widgets of APL TV: offered on phones and tablets only (and on again if the same app moves to one) */
    static void onlyOnPhones(Context c) {
        try {
            PackageManager pm = c.getPackageManager();
            ComponentName me = new ComponentName(c, HomeWidget.class);
            int want = Crash.touch(c) ? PackageManager.COMPONENT_ENABLED_STATE_DEFAULT : PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
            if (pm.getComponentEnabledSetting(me) != want) pm.setComponentEnabledSetting(me, want, PackageManager.DONT_KILL_APP);
        } catch (Exception e) { }
    }

    private static JSONObject shelf(Context c) {
        try { String s = ShelfProvider.read(c); return s == null ? null : new JSONObject(s); } catch (Exception e) { return null; }
    }
    // the words the page sent in the screen's language (js/app.js pushShelf labels); "" before the first list
    private static String label(Context c, String key) {
        JSONObject o = shelf(c), l = o == null ? null : o.optJSONObject("labels");
        return l == null ? "" : l.optString(key, "");
    }

    /* The list's rows, made by Android's widget host when it shows them, on a thread of its own: the pictures are
       fetched here (Art.thumb keeps them) */
    public static class Items extends RemoteViewsService {
        @Override public RemoteViewsFactory onGetViewFactory(Intent i) { return new Rows(getApplicationContext()); }
    }

    private static final class Row {
        int type;                // 0 a title over a part, 1 a channel, 2 a movie or an episode
        String text = "", sub = "", key, value;
        Bitmap pic;
        int progress;
    }

    private static final class Rows implements RemoteViewsService.RemoteViewsFactory {
        private final Context c;
        private List<Row> rows = new ArrayList<>();
        Rows(Context c) { this.c = c; }

        @Override public void onCreate() { }
        @Override public void onDestroy() { rows = new ArrayList<>(); }
        @Override public int getCount() { return rows.size(); }
        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 3; }
        @Override public long getItemId(int i) { return i; }
        @Override public boolean hasStableIds() { return false; }

        @Override
        public void onDataSetChanged() {
            List<Row> out = new ArrayList<>();
            JSONObject o = shelf(c);
            if (o != null) {
                JSONObject labels = o.optJSONObject("labels");
                long now = System.currentTimeMillis();
                JSONArray chans = o.optJSONArray("channels");
                int n = chans == null ? 0 : Math.min(16, chans.length());
                for (int i = 0; i < n; i++) {
                    JSONObject x = chans.optJSONObject(i), d = x == null ? null : x.optJSONObject("data");
                    if (d == null || d.optString("channel", "").isEmpty()) continue;
                    if (out.isEmpty()) out.add(head(labels, "channels"));
                    Row r = new Row();
                    r.type = 1;
                    r.text = x.optString("name", "");
                    long end = x.optLong("end", 0);
                    r.sub = end > 0 && end <= now ? "" : x.optString("now", "");     // over: said no more
                    r.key = "channel"; r.value = d.optString("channel");
                    r.pic = Art.thumb(c, x.optString("logo", ""), 160, 90);
                    out.add(r);
                }
                JSONArray cont = o.optJSONArray("continueWatching");
                int m = cont == null ? 0 : Math.min(12, cont.length());
                boolean headed = false;
                for (int i = 0; i < m; i++) {
                    JSONObject x = cont.optJSONObject(i), d = x == null ? null : x.optJSONObject("data");
                    if (d == null || d.optString("resume", "").isEmpty()) continue;
                    if (!headed) { out.add(head(labels, "continueWatching")); headed = true; }
                    Row r = new Row();
                    r.type = 2;
                    r.text = x.optString("title", "");
                    r.sub = x.optString("sub", "");
                    r.progress = (int) Math.round(Math.max(0, Math.min(1, x.optDouble("progress", 0))) * 100);
                    r.key = "resume"; r.value = d.optString("resume");
                    String poster = x.optString("poster", "");
                    r.pic = Art.thumb(c, Art.web(poster) ? poster : x.optString("image", ""), 120, 180);
                    out.add(r);
                }
            }
            rows = out;
        }

        private Row head(JSONObject labels, String key) {
            Row r = new Row();
            r.type = 0;
            String t = labels == null ? "" : labels.optString(key, "");
            r.text = t.isEmpty() ? ("channels".equals(key) ? "Channels" : "Continue Watching") : t;
            return r;
        }

        @Override
        public RemoteViews getViewAt(int i) {
            List<Row> l = rows;
            if (i < 0 || i >= l.size()) return null;
            Row r = l.get(i);
            Intent open = new Intent();
            if (r.key != null) open.putExtra(r.key, r.value);
            RemoteViews v;
            if (r.type == 0) {
                v = new RemoteViews(c.getPackageName(), R.layout.apltv_widget_head);
                v.setTextViewText(R.id.w_text, r.text);
                v.setOnClickFillInIntent(R.id.w_text, open);
                return v;
            }
            v = new RemoteViews(c.getPackageName(), r.type == 1 ? R.layout.apltv_widget_channel : R.layout.apltv_widget_title);
            v.setTextViewText(R.id.w_text, r.text);
            v.setTextViewText(R.id.w_sub, r.sub);
            v.setViewVisibility(R.id.w_sub, r.sub.isEmpty() ? View.GONE : View.VISIBLE);
            if (r.pic != null) v.setImageViewBitmap(R.id.w_pic, r.pic);
            else v.setImageViewResource(R.id.w_pic, r.type == 1 ? R.drawable.apltv_widget_tv : R.mipmap.ic_launcher);
            if (r.type == 2) {
                v.setViewVisibility(R.id.w_bar, r.progress > 0 ? View.VISIBLE : View.GONE);
                v.setProgressBar(R.id.w_bar, 100, r.progress, false);
            }
            v.setOnClickFillInIntent(R.id.w_row, open);
            return v;
        }
    }
}

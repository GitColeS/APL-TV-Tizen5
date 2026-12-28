package com.knikt.apltv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.util.SparseIntArray;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

/* APL TV on Android: the same web app as on Samsung and LG, in a WebView, over the video.
   - The page (assets/app) is drawn transparent over the video plane (Player.java, ExoPlayer), as on
     Samsung where AVPlay is under the page.
   - The remote: the arrows, OK, Back, the media, channel, colour and number keys are sent to the page
     with Samsung's key codes, so the app's code is the same everywhere (while text is typed, the
     keys go to the keyboard instead).
   - window.APLAndroid: what the page asks of Android (the player, quitting, the helper service). */
public class MainActivity extends Activity {
    private WebView web;
    private Player player;
    private Helper helper;
    private volatile boolean editing = false;
    // What APL TV was opened for (APL Launcher's Top Shelf: resume=<title>, channel=<channel>…), read once by the page
    private volatile String request = "";

    private static final SparseIntArray KEYS = new SparseIntArray();
    static {
        KEYS.put(KeyEvent.KEYCODE_DPAD_UP, 38);
        KEYS.put(KeyEvent.KEYCODE_DPAD_DOWN, 40);
        KEYS.put(KeyEvent.KEYCODE_DPAD_LEFT, 37);
        KEYS.put(KeyEvent.KEYCODE_DPAD_RIGHT, 39);
        KEYS.put(KeyEvent.KEYCODE_DPAD_CENTER, 13);
        KEYS.put(KeyEvent.KEYCODE_ENTER, 13);
        KEYS.put(KeyEvent.KEYCODE_NUMPAD_ENTER, 13);
        KEYS.put(KeyEvent.KEYCODE_BUTTON_A, 13);
        KEYS.put(KeyEvent.KEYCODE_BACK, 10009);
        KEYS.put(KeyEvent.KEYCODE_BUTTON_B, 10009);
        KEYS.put(KeyEvent.KEYCODE_ESCAPE, 10009);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 10252);
        KEYS.put(KeyEvent.KEYCODE_HEADSETHOOK, 10252);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_PLAY, 415);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_PAUSE, 19);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_STOP, 413);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, 417);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_REWIND, 412);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_NEXT, 10233);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_PREVIOUS, 10232);
        KEYS.put(KeyEvent.KEYCODE_CHANNEL_UP, 427);
        KEYS.put(KeyEvent.KEYCODE_CHANNEL_DOWN, 428);
        KEYS.put(KeyEvent.KEYCODE_PAGE_UP, 427);
        KEYS.put(KeyEvent.KEYCODE_PAGE_DOWN, 428);
        KEYS.put(KeyEvent.KEYCODE_LAST_CHANNEL, 10190);
        KEYS.put(KeyEvent.KEYCODE_INFO, 457);
        KEYS.put(KeyEvent.KEYCODE_GUIDE, 458);
        KEYS.put(KeyEvent.KEYCODE_TV_INPUT, 10073);
        KEYS.put(KeyEvent.KEYCODE_PROG_RED, 403);
        KEYS.put(KeyEvent.KEYCODE_PROG_GREEN, 404);
        KEYS.put(KeyEvent.KEYCODE_PROG_YELLOW, 405);
        KEYS.put(KeyEvent.KEYCODE_PROG_BLUE, 406);
        KEYS.put(KeyEvent.KEYCODE_SEARCH, 170);          // a remote's or keyboard's search key: the quick search
        for (int i = 0; i <= 9; i++) KEYS.put(KeyEvent.KEYCODE_0 + i, 48 + i);
    }

    /* (2.0) a phone or a tablet: a touch screen, not a TV */
    boolean isTouchDevice() { return Crash.touch(this); }
    /* On a phone or a tablet the status and navigation bars hide while a video has the screen, and in the TV's layout (a
       swipe from the edge brings them back a moment). (3.6, asked by mail) In the phone's layout they stay, clear over the
       page, which leaves their room (safeInsets, as on an iPhone): hidden, your profile and Back sat 5 dp from the top,
       under the camera and where Android waits for its own swipe, and a tap there was often lost */
    @SuppressWarnings("deprecation")
    void immersive() {
        if (!isTouchDevice()) return;
        android.view.Window w = getWindow();
        w.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);
        if (android.os.Build.VERSION.SDK_INT >= 29) { w.setStatusBarContrastEnforced(false); w.setNavigationBarContrastEnforced(false); }
        int f = android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN;
        barsOn = barsStay();
        if (!barsOn) f |= android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | android.view.View.SYSTEM_UI_FLAG_FULLSCREEN | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;
        w.getDecorView().setSystemUiVisibility(f);
        if (android.os.Build.VERSION.SDK_INT >= 28) w.getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
    }
    /* The phone's layout (js/core.js fitPhone): held upright, or its short side under 600 dp; never with a video sideways */
    @SuppressWarnings("deprecation")
    private boolean barsStay() {
        if (videoLand) return false;
        if (getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_PORTRAIT) return true;
        // the page's own measure (screenSize over density); before the first layout, the whole screen's
        FrameLayout r = root;
        android.util.DisplayMetrics m = new android.util.DisplayMetrics();
        getWindowManager().getDefaultDisplay().getRealMetrics(m);
        int side = r != null && r.getWidth() > 0 && r.getHeight() > 0 ? Math.min(r.getWidth(), r.getHeight()) : Math.min(m.widthPixels, m.heightPixels);
        return side / getResources().getDisplayMetrics().density < 600;
    }
    /* The room of the bars and of the camera on each side of the window, in pixels (left, top, right, bottom), whether the
       bars show or not and never with the keyboard; told to the page when it changes */
    private volatile int[] edges = { 0, 0, 0, 0 };
    private boolean barsOn = true;
    @SuppressWarnings("deprecation")
    private void readEdges(android.view.WindowInsets i) {
        // Android's small window has no bars: the page behind it keeps its places (read again when it is full screen)
        if (android.os.Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode()) return;
        int[] e;
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets s = i.getInsetsIgnoringVisibility(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
            e = new int[] { s.left, s.top, s.right, s.bottom };
        } else {
            e = new int[] { i.getStableInsetLeft(), i.getStableInsetTop(), i.getStableInsetRight(), i.getStableInsetBottom() };
            android.view.DisplayCutout c = android.os.Build.VERSION.SDK_INT >= 28 ? i.getDisplayCutout() : null;
            if (c != null) e = new int[] { Math.max(e[0], c.getSafeInsetLeft()), Math.max(e[1], c.getSafeInsetTop()), Math.max(e[2], c.getSafeInsetRight()), Math.max(e[3], c.getSafeInsetBottom()) };
        }
        if (java.util.Arrays.equals(e, edges)) return;
        edges = e;
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('resize'))", null);
    }
    @Override
    public void onWindowFocusChanged(boolean hasFocus) { super.onWindowFocusChanged(hasFocus); if (hasFocus) immersive(); }
    @Override
    public void onConfigurationChanged(android.content.res.Configuration c) { super.onConfigurationChanged(c); if (pip == null || !pip.on()) immersive(); }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // (3.0) development builds: each wait for the disk on the main thread is said in Android's log, with its length
        if (BuildConfigDebug.on(this)) android.os.StrictMode.setThreadPolicy(new android.os.StrictMode.ThreadPolicy.Builder().detectDiskReads().detectDiskWrites().penaltyLog().build());
        Crash.install(this);              // an error no code catches: written down for the next start (js/crash.js)
        Stuck.watch(this);                // (3.0) a main thread that stops answering: what holds the device, for the report
        /* (2.5) js/downloads.js: a download's state and progress. (3.0) Off the main thread, as what the player reads on the
           disk the first time (its classes, what it learned about this device): the start and the first channel waited
           for a disk busy with the lists (crash reports #26 #174 #244) */
        new Thread(() -> {
            Downloads.get(getApplicationContext()).sink = json -> pageEvent("dl", json);
            Player.warm(getApplicationContext());
        }, "apl-warm").start();
        takeRequest(getIntent());
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        immersive();
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        this.root = root;
        touch = isTouchDevice();
        if (touch) root.setOnApplyWindowInsetsListener((v, i) -> { readEdges(i); return i; });
        // The page and the video are 16:9 (1920 x 1080): they go on a stage of that shape, as large as the
        // screen allows and centred. A screen of another shape (a phone, a tablet, MEmu's window) gets
        // black bars instead of a page cut on one side.
        final FrameLayout stage = new FrameLayout(this);
        root.addView(stage, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER));
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            int w = r - l, h = b - t;
            if (w <= 0 || h <= 0) return;
            if (pip != null && pip.fit(w, h)) return;       // (3.4, #224) Android's small window: drawn smaller, not laid out again
            if (touch && barsStay() != barsOn) v.post(this::immersive);      // (3.6) a foldable opened or closed
            int sw = Math.min(w, Math.round(h * 16f / 9f)), sh = Math.min(h, Math.round(sw * 9f / 16f));
            if (touch && h > w) { sw = w; sh = h; }      // (2.0) a phone held upright: the page fills it (js/core.js TV.PORTRAIT)
            FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) stage.getLayoutParams();
            if (p.width == sw && p.height == sh) return;
            p.width = sw; p.height = sh; p.gravity = Gravity.CENTER;
            stage.post(() -> { stage.setLayoutParams(p); stage.post(this::fitPage); });
        });

        this.stage = stage;
        // (Reddit, LazyPerspective7454) Zoom to Fill on a phone wider than 16:9: the picture goes past the stage (Player.placeView)
        if (touch) { root.setClipChildren(false); stage.setClipChildren(false); }
        player = new Player(this, stage);
        player.past = touch;
        if (Pip.can(this)) pip = new Pip(this, root, stage, player);
        nowPlaying = new NowPlaying(this, (name, arg) -> runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("window.TV&&TV.mediaSession&&TV.mediaSession.native&&TV.mediaSession.native(" + JSONObject.quote(name) + "," + arg + ")", null);
        }));
        tiles = new Tiles(this, stage);
        Runnable tellPause = () -> {
            if (web != null) web.evaluateJavascript("window.TV&&TV.mediaSession&&TV.mediaSession.native&&TV.mediaSession.native('pause',0)", null);
        };
        player.shareWith(tellPause, tiles);
        // (2.5.7) Amazon's version: the sound stops for Alexa and for the other apps (SoundFocus.java)
        if ("amazon".equals(getString(R.string.apl_store))) player.soundFocus();
        web = makePage();
        stage.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        player.attach(web);
        tiles.page(web);

        helper = new Helper(this);
        helper.start();
        Crash.use(helper);
        // (2.3) the phone widget is offered on phones and tablets only (HomeWidget.java)
        new Thread(() -> HomeWidget.onlyOnPhones(getApplicationContext()), "apl-widget").start();

        web.loadUrl(PAGE);
        web.requestFocus();
    }

    private static final String PAGE = "file:///android_asset/app/index.html";
    private FrameLayout stage;
    private Tiles tiles;
    private FrameLayout root;
    private boolean touch;
    private volatile boolean videoLand;          // a video has the screen, sideways (Bridge.landscape)
    /* The page: the WebView and its settings (made again when Android stopped the old one, pageGone) */
    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    /* (2.5.8) A TV that draws its apps in 4K (most give every app 1920 x 1080, whatever their panel): Settings > Display >
       Interface Resolution in 1080p, or Light Mode, lays the page out at 1080 pixels high and the graphics chip enlarges
       it (the page is a layer of its own, makePage). The video under it keeps the screen's own size (Player.java pageK). */
    private volatile boolean halfPage;
    private void fitPage() {
        if (web == null || stage == null || stage.getWidth() <= 0) return;
        int w = stage.getWidth(), h = stage.getHeight();
        boolean on = halfPage && !touch && h > 1500;
        int pw = on ? Math.round(w * 1080f / h) : FrameLayout.LayoutParams.MATCH_PARENT, ph = on ? 1080 : FrameLayout.LayoutParams.MATCH_PARENT;
        FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) web.getLayoutParams();
        if (p == null || (p.width == pw && p.height == ph)) return;
        p.width = pw; p.height = ph; p.gravity = Gravity.TOP | Gravity.START;
        web.setPivotX(0); web.setPivotY(0);
        web.setScaleX(on ? w / (float) pw : 1f); web.setScaleY(on ? h / 1080f : 1f);
        web.setLayoutParams(p);
        web.post(() -> { player.replace(); tiles.replace(); });
    }

    private WebView makePage() {
        /* The page takes a keyboard only while an older page types into it (editing, without typeText). Otherwise a
           keyboard stayed linked to the page (a WebView always says it takes text) and, with no field there, kept
           sending Left to put its cursor back, without end, a stream the page took for the remote (#40, seen with
           Gboard on the Android TV emulator: 23 Lefts a second) */
        WebView web = new WebView(this) {
            @Override public android.view.inputmethod.InputConnection onCreateInputConnection(android.view.inputmethod.EditorInfo o) {
                return editing ? super.onCreateInputConnection(o) : null;
            }
            @Override public boolean onCheckIsTextEditor() { return editing && super.onCheckIsTextEditor(); }
        };
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);

        WebSettings s = web.getSettings();
        /* (2.0.1) The page view taking the focus back (after typing, or shown again over a video) never puts it on a
           field of the page: Android's default focuses the first one, the page's hidden typing field (js/ui.js
           TV.editText), and the page then took every key of the remote for typing (nothing moved any more) */
        s.setNeedInitialFocus(false);
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        // The page comes from the app (file://) and talks to IPTV providers that send no CORS headers,
        // as Samsung and LG apps may.
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);          // the page is 1920 x 1080 (its viewport): scaled to the screen
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " APLTV-Android");
        s.setTextZoom(100);
        web.setInitialScale(0);
        web.setWebViewClient(new WebViewClient() {
            /* The page runs in a process of its own, which Android stops when memory is short (a Fire TV Stick), or
               which can crash. Without this, Android then closed the whole app: the page is made again instead. */
            @Override public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail d) {
                pageGone(view, d != null && d.didCrash());
                return true;
            }
        });
        /* (#164) a photo for a profile: the page's file field opens the phone's own picker; nothing is read but the picture chosen */
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, android.webkit.ValueCallback<android.net.Uri[]> cb, FileChooserParams p) {
                if (picking != null) picking.onReceiveValue(null);
                picking = cb;
                try {
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    // (2.5) Bring Your History asks for .csv/.zip (several files): any type, many; a photo field stays on images
                    boolean pics = true;
                    String[] acc = p != null ? p.getAcceptTypes() : null;
                    if (acc != null) for (String a : acc) if (a != null && a.length() > 0 && !a.startsWith("image/")) pics = false;
                    i.setType(pics ? "image/*" : "*/*");
                    if (!pics) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(Intent.createChooser(i, null), PICK);
                    return true;
                } catch (Exception e) { picking = null; return false; }
            }
        });
        if (BuildConfigDebug.on(this)) WebView.setWebContentsDebuggingEnabled(true);
        web.addJavascriptInterface(new Bridge(), "APLAndroid");
        /* (3.6) A phone turned: the videos were placed as soon as the page asked, often before its view had its new width (a small
           tile then sat at half its size, elsewhere). Placed again once it has it */
        web.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> { if (r - l == or - ol) return; if (player != null) player.replace(); if (tiles != null) tiles.replace(); });
        return web;
    }

    /* ---------- the page stopped by Android ----------
       The old WebView can't be used again: it goes, the video stops (the new page starts from Home), and a new one
       opens; at once when the app is on screen, otherwise when it comes back. A fourth time with less than two minutes
       between each: closed, as before, rather than starting again without end. */
    private volatile boolean visible = false, pageWanted = false;     // (2.3) volatile: read by Notify from the page's thread
    private int pageRestarts = 0;
    private long pageRestartAt = 0;
    private void pageGone(WebView dead, boolean crashed) {
        String why = crashed ? "crashed" : "was stopped by Android (memory)";
        android.util.Log.w("APLTV", "the page " + why);
        if (stage != null) stage.removeView(dead);
        if (dead != web) { dead.destroy(); return; }
        web = null;
        editing = false;
        still = false;
        endTyping(false, false);
        if (player != null) { player.page(null); player.close(); }
        if (tiles != null) { tiles.page(null); tiles.releaseNow(); }
        dead.destroy();
        if (helper != null) helper.pageGone(why);
        if (visible) Crash.pageStopped(crashed);           // the new page offers to send a report (js/crash.js)
        long now = android.os.SystemClock.elapsedRealtime();
        pageRestarts = now - pageRestartAt < 120000 ? pageRestarts + 1 : 1;
        pageRestartAt = now;
        if (pageRestarts > 3) { android.util.Log.w("APLTV", "the page keeps stopping: APL TV closes"); finishAndRemoveTask(); return; }
        if (visible) newPage(); else pageWanted = true;
    }
    private void newPage() {
        pageWanted = false;
        if (isFinishing() || isDestroyed()) return;
        web = makePage();
        stage.addView(web, Math.min(1, stage.getChildCount()), new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));   // over the video
        player.page(web);
        tiles.page(web);
        fitPage();
        web.loadUrl(PAGE);
        web.requestFocus();
    }

    /* ---------- what APL TV is opened for ----------
       Samsung's app control data and LG's launch parameters are Intent extras here: APL Launcher's Top Shelf
       opens APL TV with resume=<title> or channel=<channel> (js/app.js readRequest). Opened again while
       running: the page hears "appcontrol", as on Samsung. */
    // (2.0) profile, profileName, profileColor: APL Launcher's profile in use (js/app.js launcherProfile)
    private static final String[] REQUEST_KEYS = { "resume", "title", "channel", "tab", "search", "play", "profile", "profileName", "profileColor", "profileKid", "action" };
    private boolean takeRequest(Intent i) {
        if (i == null || i.getExtras() == null) return false;
        JSONObject o = new JSONObject();
        try {
            // (2.5) Share menu: the text of the share (a link, a name), cut short; the page reads it as "share"
            if (Intent.ACTION_SEND.equals(i.getAction())) {
                CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
                if (t != null && t.length() > 0) o.put("share", t.toString().substring(0, Math.min(t.length(), 600)));
            }
            for (String k : REQUEST_KEYS) {
                String v = i.getStringExtra(k);
                if (v != null && v.length() > 0 && v.length() <= 120) o.put(k, v);
            }
        } catch (Exception e) { return false; }
        if (o.length() == 0) return false;
        request = o.toString();
        return true;
    }
    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        if (takeRequest(i) && web != null)
            web.evaluateJavascript("(function(){var e=document.createEvent('Event');e.initEvent('appcontrol',false,false);window.dispatchEvent(e);})()", null);
    }

    /* ---------- the remote ---------- */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int code = KEYS.get(e.getKeyCode(), 0);
        if (web == null) return super.dispatchKeyEvent(e);
        if (still && e.getAction() == KeyEvent.ACTION_DOWN) wake();       // (2.0.1) the page comes back before it hears the key
        /* A key the screen's keyboard sends itself (an arrow to move its cursor, Enter, Delete) is never the remote:
           it goes to the field being typed in, or nowhere. Taken for the remote, a keyboard's own arrow ended the
           typing (#17), and a keyboard left linked to the page sent Left without end (#40). */
        if ((e.getFlags() & KeyEvent.FLAG_SOFT_KEYBOARD) != 0 && code != 10009) return typing || editing ? super.dispatchKeyEvent(e) : true;
        // Back's own key up after it ended the typing: the page never saw its key down
        if (swallowBackUp && e.getKeyCode() == KeyEvent.KEYCODE_BACK) { if (e.getAction() == KeyEvent.ACTION_UP) swallowBackUp = false; return true; }
        // Typing in Android's own field (#40): an open keyboard takes the keys before the app does. Back or an arrow
        // that reaches the app means no keyboard is on screen any more: the typing ends there, the text kept.
        if (typing) {
            int k = e.getKeyCode();
            boolean arrow = k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN || k == KeyEvent.KEYCODE_DPAD_LEFT || k == KeyEvent.KEYCODE_DPAD_RIGHT;
            if (code == 10009 || arrow) {
                if (e.getAction() == KeyEvent.ACTION_DOWN) { if (code == 10009) swallowBackUp = true; endTyping(true, true); }
                return true;
            }
            return super.dispatchKeyEvent(e);
        }
        if (code == 0) return super.dispatchKeyEvent(e);
        // Typing (an older page, without typeText): the keyboard and the page's text field have the keys
        if (editing && code != 10009) {
            /* An open keyboard takes the arrows before the app does (Android hands keys to the keyboard first). An
               arrow that reaches the app means no keyboard is on screen any more (Back closed it, or it never opened,
               as on some Fire TV): the typing ends there, like Done, instead of the remote doing nothing (#17) */
            int k = e.getKeyCode();
            if (e.getAction() == KeyEvent.ACTION_DOWN && (k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN || k == KeyEvent.KEYCODE_DPAD_LEFT || k == KeyEvent.KEYCODE_DPAD_RIGHT)) {
                editing = false; sendKey("keydown", 10009, false); sendKey("keyup", 10009, false);
                return true;
            }
            return super.dispatchKeyEvent(e);
        }
        if (e.getAction() == KeyEvent.ACTION_DOWN) sendKey("keydown", code, e.getRepeatCount() > 0);
        else if (e.getAction() == KeyEvent.ACTION_UP) sendKey("keyup", code, false);
        return true;
    }
    private void sendKey(String type, int code, boolean repeat) {
        web.evaluateJavascript("window.__aplKey&&__aplKey('" + type + "'," + code + "," + repeat + ")", null);
    }

    /* ---------- typing (#17, #40) ----------
       The screen's keyboard types into a field of Android's own, not into the page. A keyboard asks the field it
       types in about its text at every letter and waits for the answer; in the page, that answer waited for
       the page, which can be busy for seconds (a list of 174,000 titles, the guides loading), and Fire TV's
       keyboard froze until a force quit. Here the field answers at once, and what is typed reaches the page
       a letter at a time, without anyone waiting for it. The field itself is invisible: the page shows the text. */
    private android.widget.EditText field;
    private volatile boolean typing = false;
    private boolean swallowBackUp = false, quiet = false;
    private void startTyping(String value, String kind) {
        if (field == null) {
            field = new android.widget.EditText(this);
            field.setSingleLine(true);
            field.setAlpha(0f);
            field.setBackground(null);
            field.setFocusableInTouchMode(true);
            field.addTextChangedListener(new android.text.TextWatcher() {
                @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
                @Override public void onTextChanged(CharSequence s, int a, int b, int c) {}
                @Override public void afterTextChanged(android.text.Editable s) {
                    if (!typing || quiet || web == null) return;
                    web.evaluateJavascript("window.__aplTyped&&__aplTyped(" + JSONObject.quote(s.toString()) + ")", null);
                }
            });
            // Done, Search, Go, Enter: the typing ends with the text
            field.setOnEditorActionListener((v, id, ev) -> {
                if (ev != null && ev.getAction() != KeyEvent.ACTION_DOWN) return true;
                if (typing) endTyping(true, true);
                return true;
            });
            stage.addView(field, new FrameLayout.LayoutParams(600, 60, Gravity.TOP | Gravity.START));
        }
        int type = android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS;
        if ("secret".equals(kind)) type = android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD;
        else if ("url".equals(kind)) type = android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI;
        field.setInputType(type);
        field.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        quiet = true;
        field.setText(value == null ? "" : value);
        field.setSelection(field.getText().length());
        quiet = false;
        typing = true;
        field.setVisibility(View.VISIBLE);
        field.setFocusable(true);
        field.setFocusableInTouchMode(true);
        field.requestFocus();
        InputMethodManager im = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (im != null) {
            /* (an explicit ask (0) kept the keyboard on the page after the typing, on a phone: implicit there.)
               (2.3.5) A TV: explicit. Android's own keyboard code refuses an implicit ask when the keyboard opens in
               full screen, which is every keyboard on a landscape screen that doesn't say otherwise (TCL's T_IME on
               a TCL Android 9 TV: bound to APL TV, never shown). Gboard and Fire TV's keyboard showed anyway. */
            final int how = isTouchDevice() ? InputMethodManager.SHOW_IMPLICIT : 0;
            im.restartInput(field);
            im.showSoftInput(field, how);
            // a keyboard asked before the field had the window's focus doesn't open: asked again once it has. (2.0) A
            // touch screen: the finger's tap gives the focus back to the page just after, so the field takes it again
            Runnable again = () -> {
                if (!typing) return;
                if (!field.hasFocus()) { field.requestFocus(); im.restartInput(field); }
                if (field.hasFocus()) im.showSoftInput(field, how);
            };
            field.postDelayed(again, 250);
            if (isTouchDevice()) field.postDelayed(again, 600);
        }
    }
    /* (2.0) A phone or a tablet: the keyboard asked for plainly stays when the focus goes back to the page (a WebView
       always says it takes text). Android 11 and later: the window closes it whoever has the focus. */
    private void hideImeWindow() {
        if (!isTouchDevice() || android.os.Build.VERSION.SDK_INT < 30) return;
        try {
            android.view.WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) c.hide(android.view.WindowInsets.Type.ime());
        } catch (Exception e) { }
    }
    // tell: the page hears that the typing ended (it ended here: Done, Back, an arrow), with the text
    private void endTyping(boolean keep, boolean tell) {
        if (!typing) return;
        typing = false;
        String text = field == null ? "" : field.getText().toString();
        InputMethodManager im = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (im != null && field != null) im.hideSoftInputFromWindow(field.getWindowToken(), 0);
        hideImeWindow();
        if (field != null) { field.clearFocus(); field.setFocusable(false); }   // nothing gives it the focus back by itself
        /* (2.0) and it takes no touch: invisible (it is only see-through), its 600 x 60 at the top left took every tap
           there after a first typing (on a phone: the tabs Home, Live TV and Guide did nothing) */
        if (field != null) field.setVisibility(View.INVISIBLE);
        if (web != null) {
            web.requestFocus();
            /* The keyboard follows the focus to the page (a WebView always says it takes text): closed there too, and
               once more after the switch, which Android finishes a moment later */
            if (im != null) {
                final WebView w = web;
                im.hideSoftInputFromWindow(w.getWindowToken(), 0);
                w.postDelayed(() -> { if (!typing && !editing) { im.hideSoftInputFromWindow(w.getWindowToken(), 0); hideImeWindow(); } }, 200);
            }
            if (tell) web.evaluateJavascript("window.__aplTypeEnd&&__aplTypeEnd(" + keep + "," + JSONObject.quote(text) + ")", null);
        }
    }

    /* ---------- (2.0.1) a still page over a video ----------
       Light Mode on a TV: a video full screen with nothing drawn over it (no bar, no subtitles: js/osd.js decides), the
       page is hidden. It then draws nothing at all, and the screen shows the video alone: on a slow box the page's
       process used a tenth of the processor during a movie. The page keeps running (it hears the video's events), and
       comes back at the first key, or when it has something to show. */
    private boolean still = false;
    private void setStill(boolean on) {
        WebView w = web;
        if (w == null || touch || on == still) return;
        still = on;
        w.setVisibility(on ? View.INVISIBLE : View.VISIBLE);
        if (!on && !typing) w.requestFocus();
    }
    private void wake() {
        if (!still) return;
        setStill(false);
        if (web != null) web.evaluateJavascript("window.__aplStill&&__aplStill(false)", null);
    }
    @Override public boolean dispatchTouchEvent(android.view.MotionEvent e) { if (still) wake(); return super.dispatchTouchEvent(e); }
    @Override public boolean dispatchGenericMotionEvent(android.view.MotionEvent e) { if (still) wake(); return super.dispatchGenericMotionEvent(e); }

    /* ---------- the page's link to Android ---------- */
    /* (2.0) an event for the page (js/android.js __aplEvent), from any thread */
    void pageEvent(String name, String json) {
        final String js = "window.__aplEvent&&__aplEvent('" + name + "'," + json + ")";
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(js, null); });
    }
    /* (3.1) Android's window to choose a folder, for reading; null: none here, or the stand-in of Android TV that only says no */
    private Intent folderWindow() {
        try {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            i.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
            for (android.content.pm.ResolveInfo r : getPackageManager().queryIntentActivities(i, 0))
                if (r.activityInfo != null && !r.activityInfo.packageName.contains("frameworkpackagestubs")) return i;
        } catch (Exception e) { }
        return null;
    }
    public class Bridge {
        @JavascriptInterface public String platform() { return "android"; }
        /* (2.5.5, #191) js/settings.js: can this screen choose a file? Most Android TVs answer with a stand-in that only says no */
        @JavascriptInterface public boolean filePicker() {
            try {
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                for (android.content.pm.ResolveInfo r : getPackageManager().queryIntentActivities(i, 0))
                    if (r.activityInfo != null && !r.activityInfo.packageName.contains("frameworkpackagestubs")) return true;
            } catch (Exception e) { }
            return false;
        }
        /* (3.1, #210) js/folders.js: movies from a folder or a USB drive, chosen in Android's own window (Folders.java). The key
           is the secret of this start for their addresses; folderCan: many TVs have no such window */
        @JavascriptInterface public String folderKey() { return helper.folders().key; }
        @JavascriptInterface public boolean folderCan() { return folderWindow() != null; }
        @JavascriptInterface public void folderPick() {
            Intent i = folderWindow();
            if (i == null) { pageEvent("folder", "{\"error\":\"none\"}"); return; }
            runOnUiThread(() -> { try { startActivityForResult(i, REQ_FOLDER); } catch (Exception e) { pageEvent("folder", "{\"error\":\"start\"}"); } });
        }
        @JavascriptInterface public boolean folderDrop(String id) { return helper.folders().drop(String.valueOf(id)); }
        /* (2.5) Downloads (js/downloads.js, Downloads.java): the files of a title of the person's own media server, kept on the phone */
        @JavascriptInterface public String dlStart(String json) { return Downloads.get(MainActivity.this).start(json); }
        @JavascriptInterface public void dlPause(String id) { Downloads.get(MainActivity.this).pause(id); }
        @JavascriptInterface public void dlResume(String id, String url) { Downloads.get(MainActivity.this).resume(id, url); }
        @JavascriptInterface public void dlCancel(String id) { Downloads.get(MainActivity.this).cancel(id); }
        @JavascriptInterface public void dlRemove(String id) { Downloads.get(MainActivity.this).remove(id); }
        @JavascriptInterface public String dlList() { return Downloads.get(MainActivity.this).list(); }
        @JavascriptInterface public String dlSpace() { return Downloads.get(MainActivity.this).space(); }
        @JavascriptInterface public String dlNet() { return Downloads.get(MainActivity.this).net(); }
        /* (3.8.1, #223) the folder they go to: the app's own, or one chosen in Android's window (the phone, a microSD card, a USB drive) */
        @JavascriptInterface public String dlPlace() { return folderWindow() == null ? "" : Downloads.get(MainActivity.this).place(); }
        @JavascriptInterface public void dlForget(String id) { Downloads.get(MainActivity.this).forget(id); }
        @JavascriptInterface public String dlInside() { return Downloads.get(MainActivity.this).inside(); }
        @JavascriptInterface public void dlPick() {
            Intent i = folderWindow();
            if (i == null) { pageEvent("dlplace", "{\"error\":\"none\"}"); return; }
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            runOnUiThread(() -> { try { startActivityForResult(i, REQ_DOWNLOADS); } catch (Exception e) { pageEvent("dlplace", "{\"error\":\"none\"}"); } });
        }
        @JavascriptInterface public void dlMobile(boolean on) { Downloads.get(MainActivity.this).mobile(on); }
        /* (2.0) a phone or a tablet: a touch screen and not a TV (js/touch.js) */
        @JavascriptInterface public boolean touchScreen() { return isTouchDevice(); }
        /* "Sony BRAVIA XR A80L": for js/saver.js, which recognises OLED TV sets by their name */
        @JavascriptInterface public String model() { return android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL; }
        /* Whether 4K versions of a channel go first (js/player.js) */
        @JavascriptInterface public boolean canUhd() { return Player.canUhd(MainActivity.this); }
        @JavascriptInterface public boolean canZoom() { return true; }     // (2.1.2) Player.method: ZOOM
        /* The version of the package itself (.apk): the app's pages update themselves, the package doesn't */
        @JavascriptInterface public String version() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; } }
        @JavascriptInterface public void exit() { runOnUiThread(() -> { player.close(); finishAndRemoveTask(); }); }
        @JavascriptInterface public void background() { runOnUiThread(() -> moveTaskToBack(true)); }
        @JavascriptInterface public void startHelper() { helper.start(); }
        @JavascriptInterface public int helperPort() { return helper.port(); }      // (2.5.8) js/helper.js: this app's own helper
        /* Sports (js/sports.js): a match's video summary, opened in the YouTube app (or SmartTube, whichever the
           screen chooses). YouTube's own addresses only. */
        @JavascriptInterface public boolean openLink(String url) {
            if (url == null || !url.startsWith("https://www.youtube.com/watch?v=")) return false;
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                return true;
            } catch (Exception e) {
                return false;
            }
        }
        /* (2.0) A phone or a tablet: an addon's settings page (js/settings.js), opened in the browser. Web pages only;
           false when no browser takes it (a TV box: its QR code stays) */
        @JavascriptInterface public boolean openPage(String url) {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return false;
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url));
                i.addCategory(Intent.CATEGORY_BROWSABLE);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                return true;
            } catch (Exception e) {
                return false;
            }
        }
        /* (2.4, #137) A streaming service's page (js/person.js): its own app, the first of these packages that is installed
           (a TV's, then a phone's), opened. Package names only; the ones asked for are listed in the manifest (queries) */
        private Intent appIntent(String pkgs) {
            if (pkgs == null) return null;
            android.content.pm.PackageManager pm = getPackageManager();
            for (String p : pkgs.split(",")) {
                p = p.trim();
                if (!p.matches("[A-Za-z0-9_.]{3,100}")) continue;
                Intent i = pm.getLeanbackLaunchIntentForPackage(p);
                if (i == null) i = pm.getLaunchIntentForPackage(p);
                if (i != null) return i;
            }
            return null;
        }
        @JavascriptInterface public boolean hasApp(String pkgs) { try { return appIntent(pkgs) != null; } catch (Exception e) { return false; } }
        @JavascriptInterface public boolean openApp(String pkgs) {
            try {
                Intent i = appIntent(pkgs);
                if (i == null) return false;
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                return true;
            } catch (Exception e) {
                return false;
            }
        }
        // What APL TV was opened for, once ("" when nothing)
        @JavascriptInterface public String request() { String r = request; request = ""; return r; }
        /* (2.4, #84) Stop Live TV When Idle (js/idle.js): the screen left to its own saver and sleep, until a key */
        @JavascriptInterface public void keepScreenOn(boolean on) {
            runOnUiThread(() -> { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
        }
        /* (2.4, #96) the players of this screen that open a video (VLC, MX Player, Just Player…), browsers left out:
           [{ id: package, name }] for Settings > Playback > Player (js/external.js) */
        @JavascriptInterface public String videoPlayers() {
            org.json.JSONArray out = new org.json.JSONArray();
            try {
                android.content.pm.PackageManager pm = getPackageManager();
                java.util.HashSet<String> browsers = new java.util.HashSet<>();
                for (android.content.pm.ResolveInfo r : pm.queryIntentActivities(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse("https://example.com/")), 0)) browsers.add(r.activityInfo.packageName);
                Intent q = new Intent(Intent.ACTION_VIEW);
                q.setDataAndType(android.net.Uri.parse("http://127.0.0.1/video.mp4"), "video/*");
                java.util.HashSet<String> seen = new java.util.HashSet<>();
                for (android.content.pm.ResolveInfo r : pm.queryIntentActivities(q, 0)) {
                    String pkg = r.activityInfo.packageName;
                    if (pkg.equals(getPackageName()) || browsers.contains(pkg) || !seen.add(pkg)) continue;
                    JSONObject o = new JSONObject();
                    o.put("id", pkg);
                    o.put("name", String.valueOf(r.loadLabel(pm)));
                    out.put(o);
                }
            } catch (Exception e) {}
            return out.toString();
        }
        /* (2.4.2, #150) Search's microphone (js/mic.js): Android's own speech recognition (Google's, on Android TV, Google
           TV and phones), which listens until you stop speaking; its words come back in onActivityResult. canVoice false:
           nothing on this device recognizes speech (most Fire TVs), and Search shows no microphone. */
        @JavascriptInterface public boolean canVoice() {
            try { return voiceIntent("", "").resolveActivity(getPackageManager()) != null; } catch (Exception e) { return false; }
        }
        @JavascriptInterface public boolean voiceSearch(String lang, String prompt) {
            final Intent i = voiceIntent(lang, prompt);
            try { if (i.resolveActivity(getPackageManager()) == null) return false; } catch (Exception e) { return false; }
            runOnUiThread(() -> { try { startActivityForResult(i, REQ_VOICE); } catch (Exception e) { pageEvent("voice", "{\"error\":\"start\"}"); } });
            return true;
        }
        /* (2.4, #96) A video handed to one of them: { pkg, url, title, start (s), ua, list: [{ url, title }] }. The title
           and the start as MX Player, VLC and Just Player read them; the next episodes as MX Player's and Just
           Player's playlist. Where it stopped comes back in onActivityResult. */
        @JavascriptInterface public boolean openExternal(String json) {
            try {
                JSONObject o = new JSONObject(json);
                String url = o.getString("url"), pkg = o.optString("pkg", ""), title = o.optString("title", "");
                if (!(url.startsWith("http://") || url.startsWith("https://"))) return false;
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(android.net.Uri.parse(url), "video/*");
                if (!pkg.isEmpty()) i.setPackage(pkg);
                if (i.resolveActivity(getPackageManager()) == null) return false;
                long start = Math.round(o.optDouble("start", 0) * 1000);
                i.putExtra("title", title);
                if (start > 0) {
                    if (pkg.startsWith("com.mxtech.videoplayer")) i.putExtra("position", (int) start); else i.putExtra("position", start);
                    i.putExtra("from_start", false);
                }
                i.putExtra("return_result", true);
                String ua = o.optString("ua", "");
                if (!ua.isEmpty()) i.putExtra("headers", new String[] { "User-Agent", ua });
                org.json.JSONArray list = o.optJSONArray("list");
                if (list != null && list.length() > 0) {
                    int n = Math.min(list.length(), 30);
                    android.net.Uri[] uris = new android.net.Uri[n + 1];
                    String[] names = new String[n + 1];
                    uris[0] = android.net.Uri.parse(url); names[0] = title;
                    for (int k = 0; k < n; k++) { JSONObject x = list.getJSONObject(k); uris[k + 1] = android.net.Uri.parse(x.getString("url")); names[k + 1] = x.optString("title", ""); }
                    i.putExtra("video_list", uris);
                    i.putExtra("video_list.name", names);
                }
                final Intent go = i;
                runOnUiThread(() -> { try { startActivityForResult(go, REQ_EXTERNAL); } catch (Exception e) { pageEvent("external", "{\"failed\":true}"); } });
                return true;
            } catch (Exception e) {
                return false;
            }
        }
        /* (2.3) a friend's invitation or request while APL TV is in the background (js/friends.js, Notify.java); never
           while it is on screen, where its banner says it */
        @JavascriptInterface public boolean notify(String key, String title, String text, String channel) { return !visible && Notify.show(MainActivity.this, key, title, text, channel); }
        @JavascriptInterface public boolean notifyCan() { return Notify.can(MainActivity.this); }
        @JavascriptInterface public void notifyCancel(String key) { Notify.cancel(MainActivity.this, key); }
        @JavascriptInterface public void notifyAsk() { runOnUiThread(() -> Notify.ask(MainActivity.this)); }
        // APL Launcher's Top Shelf (ShelfProvider.java); (2.3) and Android's own Home and widget (HomeScreen.java)
        @JavascriptInterface public void shelf(String json) { ShelfProvider.write(MainActivity.this, json); HomeScreen.push(MainActivity.this, json, away); }
        /* (2.3) whether the TV's Home can show Play Next and the APL TV channel (Settings > Privacy) */
        @JavascriptInterface public boolean homeScreen() { return HomeScreen.supported(MainActivity.this); }
        @JavascriptInterface public void editing(boolean on) {
            editing = on;
            runOnUiThread(() -> {
                InputMethodManager im = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                WebView w = web;
                if (im == null || w == null) return;
                // the page takes a keyboard only while editing (makePage): its link is made again each way
                if (on) { w.requestFocus(); im.restartInput(w); im.showSoftInput(w, isTouchDevice() ? InputMethodManager.SHOW_IMPLICIT : 0); }
                else { im.hideSoftInputFromWindow(w.getWindowToken(), 0); im.restartInput(w); }
            });
        }
        /* Typing in Android's own field (#40): kind "text", "secret" or "url"; typeEnd when the page ended it (Back) */
        @JavascriptInterface public void typeText(String value, String kind) { runOnUiThread(() -> startTyping(value, kind)); }
        @JavascriptInterface public void typeEnd() { runOnUiThread(() -> endTyping(false, false)); }
        // The player (Player.java): the same calls as Samsung's AVPlay, through js/android.js
        @JavascriptInterface public void open(String url) { player.open(url); }
        @JavascriptInterface public void prepare() { player.prepare(); }
        // (2.5) what plays, for the lock screen, the notification and the media keys (js/mediasession.js, NowPlaying.java)
        @JavascriptInterface public void nowPlaying(String json) { final NowPlaying n = nowPlaying; if (n != null) runOnUiThread(() -> n.update(json)); }
        @JavascriptInterface public void play() { player.play(); }
        @JavascriptInterface public void pause() { player.pause(); }
        @JavascriptInterface public void stop() { player.stop(); }
        @JavascriptInterface public void close() { player.close(); }
        @JavascriptInterface public void seek(double ms, int id) { player.seek((long) ms, id); }
        @JavascriptInterface public double duration() { return player.duration(); }
        @JavascriptInterface public double position() { return player.position(); }
        @JavascriptInterface public void rect(double x, double y, double w, double h) { player.rect(x, y, w, h); }
        @JavascriptInterface public void method(String m) { player.method(m); }
        @JavascriptInterface public boolean canPick() { return getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_TOUCHSCREEN); }      // (#164)
        @JavascriptInterface public String tracks() { return player.tracksJson(); }
        @JavascriptInterface public String current() { return player.currentJson(); }
        @JavascriptInterface public void select(String type, int index) { player.select(type, index); }
        @JavascriptInterface public void subtitles(boolean on) { player.subtitles(on); }
        @JavascriptInterface public void property(String key, String value) { player.property(key, value); }
        @JavascriptInterface public boolean canBuffer() { return true; }     // (2.4.3) Player.property: BUFFER_MS
        @JavascriptInterface public void snapshot(int id) { player.snapshot(id); }
        /* (2.0) "play" or "amazon" when this package came from that store (make-android.py --store), else "": the store
           updates the package, so the calls below do nothing there (stores forbid an app installing its own .apk) */
        @JavascriptInterface public String store() { return getString(R.string.apl_store); }
        /* (2.0) its own updates (Updater.java): the page hands update.json and its signature, then says when to install */
        @JavascriptInterface public void apkFetch(String manifest, String sig) { if (store().isEmpty()) Updater.fetch(MainActivity.this, manifest, sig, json -> pageEvent("update", json)); }
        @JavascriptInterface public void apkInstall() { if (store().isEmpty()) Updater.install(MainActivity.this, json -> pageEvent("update", json), true); }
        /* (2.0) installed because you left APL TV: it is not opened again over the app you went to */
        @JavascriptInterface public void apkInstallOnLeave() { if (store().isEmpty()) Updater.install(MainActivity.this, json -> pageEvent("update", json), false); }
        @JavascriptInterface public void apkAllow() { if (store().isEmpty()) runOnUiThread(() -> Updater.allow(MainActivity.this)); }
        @JavascriptInterface public boolean apkCanInstall() { return Updater.canInstall(MainActivity.this); }
        @JavascriptInterface public boolean apkSilent() { return Updater.silent(MainActivity.this); }
        /* 1.0.11: Stream Info and the Quality button */
        @JavascriptInterface public String stats() { return player.stats(); }
        @JavascriptInterface public String videoTracks() { return player.videoJson(); }
        @JavascriptInterface public void selectVideo(int index) { player.selectVideo(index); }
        /* AV Sync, in milliseconds: + the sound later, - earlier (Settings > Playback) */
        @JavascriptInterface public void audioDelay(int ms) { Player.audioOffsetUs = Math.max(-2000, Math.min(2000, ms)) * 1000L; }
        /* (2.5) Channel Volume and Night Mode (js/audiofx.js): the gain in hundredths of a dB, and 0 off, 1 Night Mode, 2 Clearer Voices;
           audioFxPcm: false while Dolby or DTS goes through to the TV as it is (nothing can change its level here) */
        @JavascriptInterface public void audioFx(int centiDb, int mode) { com.knikt.apltv.fx.FxProcessor.centiDb = Math.max(-1200, Math.min(600, centiDb)); com.knikt.apltv.fx.FxProcessor.mode = mode; }
        @JavascriptInterface public boolean audioFxPcm() { return com.knikt.apltv.fx.FxProcessor.pcm; }
        @JavascriptInterface public void suspend() { player.suspend(); }
        /* (2.0.1) Tunneled playback (Settings > Playback): whether a decoder here can, and on or off */
        @JavascriptInterface public boolean canTunnel() { return Player.canTunnel(); }
        @JavascriptInterface public void tunneling(boolean on) { player.tunneling(on); }
        /* (2.4) Match Frame Rate (Settings > Playback): a TV whose screen has more than one refresh rate (Player.rateFound) */
        @JavascriptInterface public boolean canMatchRate() { return !isTouchDevice() && Player.canMatchRate(MainActivity.this); }
        @JavascriptInterface public void matchRate(boolean on) { player.matchRate(on); }
        /* (2.4, crash reports #150 #198) pictures over 1080 lines refused on this device (it closed during a 4K one) */
        @JavascriptInterface public void uhdOff(boolean on) { Player.noUhd = on; }
        /* (2.0.1) The page hidden over a video while nothing is drawn on it (js/osd.js), and shown again */
        @JavascriptInterface public void still(boolean on) { runOnUiThread(() -> setStill(on)); }
        /* js/crash.js: what Android knows about the last stop without warning, then "answered" */
        /* js/core.js TV.SMALL: { total, free (MB), small, heap } */
        @JavascriptInterface public String memory() { return Crash.memoryJson(MainActivity.this); }
        /* (2.5) js/core.js TV.tidy */
        @JavascriptInterface public void tidy() { tidyPage(); }
        /* (3.1) false: the device has room enough, nothing to give back */
        @JavascriptInterface public boolean tidyPage() { if (!Crash.short30(MainActivity.this)) return false; runOnUiThread(MainActivity.this::tidy); return true; }
        /* Light Mode as the page decided it (Automatic, On or Off in Settings) */
        @JavascriptInterface public void light(boolean on) { Crash.forced = on; }
        @JavascriptInterface public String crashReport() { return Crash.report(MainActivity.this); }
        @JavascriptInterface public void crashDone() { Crash.done(MainActivity.this); }
        /* Development builds only: an error on purpose, to try the "Oops" box ("java": in a thread, "page": the page's process) */
        @JavascriptInterface public void crashTest(String kind) {
            if (!BuildConfigDebug.on(MainActivity.this)) return;
            if ("stuck".equals(kind)) runOnUiThread(() -> android.os.SystemClock.sleep(6000));      // (3.0) Stuck.java
            else if ("page".equals(kind)) runOnUiThread(() -> { WebView w = web; if (w != null) w.loadUrl("chrome://crash"); });
            else new Thread(() -> { throw new IllegalStateException("APL TV crash test (development build)"); }, "crash-test").start();
        }
        @JavascriptInterface public void restore() { player.restore(); }
        /* (2.0) A phone held upright: whether it is, the screen's size ("1440x2560"), the page's width now (1080 upright,
           1920 sideways: where the video goes), and sideways only while a video plays full screen */
        @JavascriptInterface public boolean portrait() {
            return touch && getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_PORTRAIT;
        }
        @JavascriptInterface public String screenSize() { FrameLayout r = root; return r == null ? "" : r.getWidth() + "x" + r.getHeight(); }
        /* (3.6) "top,right,bottom,left" in the unit of screenSize: the bars' and the camera's room over the page, which may be
           narrower than the screen (a phone sideways), as on an iPhone (js/core.js fitPhone) */
        @JavascriptInterface public String safeInsets() {
            FrameLayout r = root, s = stage; int[] e = edges;
            if (r == null || s == null || !barsStay()) return "0,0,0,0";
            return Math.max(0, e[1] - s.getTop()) + "," + Math.max(0, e[2] - (r.getWidth() - s.getRight())) + "," + Math.max(0, e[3] - (r.getHeight() - s.getBottom())) + "," + Math.max(0, e[0] - s.getLeft());
        }
        @JavascriptInterface public void halfPage(boolean on) { halfPage = on; runOnUiThread(() -> fitPage()); }      // (2.5.8) js/core.js TV.uiRes
        @JavascriptInterface public void pageWidth(int w) { Player.pageW = w > 0 ? w : 1920; player.replace(); tiles.replace(); }
        /* (2.0) The main video's sound (js/player.js setMuted) and the multiview's other tiles (Tiles.java, js/multiview.js) */
        @JavascriptInterface public void volume(double v) { player.volume((float) Math.max(0, Math.min(1, v))); }
        @JavascriptInterface public void mvPlay(int i, String url, double x, double y, double w, double h) { tiles.play(i, url, x, y, w, h); }
        // (2.3) a movie or an episode in a tile: from a moment (s), and where it is now
        @JavascriptInterface public void mvPlayAt(int i, String url, double x, double y, double w, double h, double start) { tiles.play(i, url, x, y, w, h, start); }
        @JavascriptInterface public void mvTop(int i, boolean on) { tiles.top(i, on); }         // (3.6) said before mvPlay
        @JavascriptInterface public void mvPlace(int i, double x, double y, double w, double h) { tiles.move(i, x, y, w, h); }
        @JavascriptInterface public double mvPos(int i) { return tiles.pos(i); }
        @JavascriptInterface public double mvDur(int i) { return tiles.dur(i); }
        @JavascriptInterface public void mvVolume(int i, boolean on) { tiles.volume(i, on); }
        @JavascriptInterface public void mvStop(int i) { tiles.stop(i); }
        /* (3.4, #224) js/osd.js: whether this device has the small window, a video full screen that may go to it, the player's
           button (false: turned off for APL TV in Android's settings, their page opens), and its end (nothing plays any more) */
        @JavascriptInterface public boolean sysPipCan() { return pip != null; }
        @JavascriptInterface public void sysPipAuto(boolean on) { runOnUiThread(() -> { if (pip != null) pip.wanted(on); }); }
        @JavascriptInterface public boolean sysPipNow() {
            if (pip == null) return false;
            boolean ok = pip.allowed();
            runOnUiThread(() -> { if (ok) pip.enter(); else pip.openSettings(); });
            return ok;
        }
        @JavascriptInterface public void sysPipEnd() { runOnUiThread(() -> { if (pip != null && pip.on()) moveTaskToBack(true); }); }
        @JavascriptInterface public void landscape(boolean on) {
            if (!touch) return;
            videoLand = on;
            runOnUiThread(() -> {
                setRequestedOrientation(on ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                                           : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_USER);
                immersive();
            });
        }
        /* (3.8.1) A video sideways because the phone was turned (js/live.js): the same page, and the phone free to turn
           upright again, which closes it */
        @JavascriptInterface public void landscapeFree(boolean on) {
            if (!touch) return;
            videoLand = on;
            runOnUiThread(() -> {
                setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_USER);
                immersive();
            });
        }
        /* (2.0, 08/12) A phone held sideways gets the phone's own layout, as an iPhone does (js/core.js fitPhone): the
           page asks whether a video has the screen (it is laid out for the TV's 1920 then), and the screen's density, to
           know the screen's size in dp (a phone's short side is under 600 dp, a tablet's is not). Before, sideways was
           always the TV's layout, its words 2 mm high. */
        @JavascriptInterface public boolean videoStage() { return videoLand; }
        @JavascriptInterface public float density() { return getResources().getDisplayMetrics().density; }
        /* (3.4, #224) Development builds only: Android 8 to 11's way into the small window, on a newer one */
        @JavascriptInterface public void sysPipOld(boolean on) { if (BuildConfigDebug.on(MainActivity.this)) Pip.old = on; }
        /* Development builds only: our MP2 decoder before the device's, to try it on a device that has one (#33);
           the player is made again at the next video */
        @JavascriptInterface public void mp2First(boolean on) {
            if (!BuildConfigDebug.on(MainActivity.this)) return;
            Player.mp2First = on;
            runOnUiThread(() -> player.release());
        }
        /* (2.4) Development builds: try our Dolby decoder on a device that has its own */
        @JavascriptInterface public void ac3First(boolean on) {
            if (!BuildConfigDebug.on(MainActivity.this)) return;
            Player.ac3First = on;
            runOnUiThread(() -> player.release());
        }
        /* (2.4.2, #152) Development builds: a device MP2 decoder that gives no sound, on an emulator (mp2/Mp2Guard.java fake):
           1 one that fails, 2 one known as bad from the start, 3 one that gives only silence; 0 none, and all learned forgotten */
        @JavascriptInterface public void mp2Fake(int how) {
            if (!BuildConfigDebug.on(MainActivity.this)) return;
            com.knikt.apltv.mp2.Mp2Guard.fake = how;
            if (how == 0) com.knikt.apltv.mp2.Mp2Guard.forget();
            runOnUiThread(() -> player.release());
        }
        /* (2.5.7) Development builds: a chip's decoder that fails on small films (VideoGuard.java fake); 0 none, all learned forgotten */
        @JavascriptInterface public void videoFake(int how) {
            if (!BuildConfigDebug.on(MainActivity.this)) return;
            VideoGuard.fake = how;
            if (how == 0) VideoGuard.forget();
            runOnUiThread(() -> player.release());
        }
    }

    // (2.3) APL TV left the screen: the Home gets its lists in a moment (HomeScreen.push)
    private volatile boolean away = false;
    @Override protected void onPause() {
        super.onPause();
        away = true;
        Crash.onScreen(this, false);    // (2.4.2) kept at once, the page's own note a few seconds later (Crash.java)
        if (web == null) return;
        if (pip != null && pip.stays()) { leftLater = true; return; }       // (3.4, #224) the video goes on: the page too
        leavePage();
    }
    /* (3.4, #224) Android's Picture in Picture (Pip.java). onPause comes before Android says whether the small window
       opens: the page is then told it leaves only once APL TV is off the screen for good (onStop) */
    private Pip pip = null;
    private boolean leftLater = false;
    @Override protected void onUserLeaveHint() { super.onUserLeaveHint(); if (pip != null) pip.leaving(); }
    @Override public void onPictureInPictureModeChanged(boolean in, android.content.res.Configuration c) {
        super.onPictureInPictureModeChanged(in, c);
        if (pip != null) pip.changed(in);
        pageEvent("syspip", String.valueOf(in));
        if (!in) { immersive(); if (root != null) root.requestApplyInsets(); }
    }
    // a window of our own (a file to choose, a voice, another player): not a way out of APL TV
    @Override public void startActivityForResult(Intent i, int req, Bundle o) { if (pip != null) pip.quiet(); super.startActivityForResult(i, req, o); }
    private void leavePage() {
        wake();                     // (2.0.1) a still page is shown again: it then hears that APL TV leaves the screen
        // the page told it leaves the screen before its timers stop: a stop in the background is then no "Oops" (js/core.js)
        web.evaluateJavascript("window.TV&&TV.blackbox&&TV.blackbox.away&&TV.blackbox.away(true)", null);
        // APL Launcher's Top Shelf gets what you were just watching (js/app.js pushShelf)
        web.evaluateJavascript("window.TV&&TV.shelfNow&&TV.shelfNow()", null);
        web.onPause();
    }
    /* (2.4, #96) back from another player (Bridge.openExternal): where it stopped, in ms. MX Player and Just Player say
       "position" and "end_by", VLC "extra_position" and "extra_duration" */
    static final int REQ_EXTERNAL = 4096, REQ_VOICE = 4097, REQ_FOLDER = 4098, REQ_DOWNLOADS = 4099;
    // (2.4.2, #150) what Search's microphone asks Android: free speech, in the app's language, one answer
    Intent voiceIntent(String lang, String prompt) {
        Intent i = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_WEB_SEARCH);
        i.putExtra(android.speech.RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        if (lang != null && !lang.isEmpty()) i.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, lang);
        if (prompt != null && !prompt.isEmpty()) i.putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, prompt);
        return i;
    }
    private static final int PICK = 7164;
    private android.webkit.ValueCallback<android.net.Uri[]> picking = null;
    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == PICK) {
            android.net.Uri u = res == RESULT_OK && data != null ? data.getData() : null;
            android.net.Uri[] many = null;
            if (res == RESULT_OK && data != null && data.getClipData() != null) {
                android.content.ClipData cd = data.getClipData();
                many = new android.net.Uri[cd.getItemCount()];
                for (int n = 0; n < many.length; n++) many[n] = cd.getItemAt(n).getUri();
            }
            if (picking != null) picking.onReceiveValue(many != null ? many : (u == null ? null : new android.net.Uri[]{u}));
            picking = null;
            return;
        }
        if (req == REQ_FOLDER) {
            final android.net.Uri u = res == RESULT_OK && data != null ? data.getData() : null;
            if (u == null) { pageEvent("folder", "null"); return; }
            new Thread(() -> { String j; try { j = helper.folders().add(u); } catch (Exception e) { j = "{\"error\":\"open\"}"; } pageEvent("folder", j); }, "apl-folder").start();
            return;
        }
        if (req == REQ_DOWNLOADS) {
            final android.net.Uri u = res == RESULT_OK && data != null ? data.getData() : null;
            if (u == null) { pageEvent("dlplace", "null"); return; }
            new Thread(() -> pageEvent("dlplace", Downloads.get(this).choose(u)), "apl-dl-folder").start();
            return;
        }
        if (req == REQ_VOICE) {
            java.util.ArrayList<String> said = data != null ? data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS) : null;
            String t = said != null && !said.isEmpty() && said.get(0) != null ? said.get(0) : "";
            pageEvent("voice", "{\"text\":" + JSONObject.quote(t) + ",\"ok\":" + (res == RESULT_OK) + "}");
            return;
        }
        if (req != REQ_EXTERNAL) return;
        long pos = -1, dur = -1;
        boolean ended = false;
        Bundle x = data != null ? data.getExtras() : null;
        if (x != null) {
            Object p = x.get("position"), d = x.get("duration");
            if (p instanceof Number) pos = ((Number) p).longValue();
            if (d instanceof Number) dur = ((Number) d).longValue();
            Object vp = x.get("extra_position"), vd = x.get("extra_duration");
            if (vp instanceof Number) pos = ((Number) vp).longValue();
            if (vd instanceof Number) dur = ((Number) vd).longValue();
            ended = "playback_completion".equals(x.getString("end_by"));
        }
        pageEvent("external", "{\"pos\":" + pos + ",\"dur\":" + dur + ",\"ended\":" + ended + "}");
    }
    @Override protected void onResume() { super.onResume(); away = false; leftLater = false; Crash.onScreen(this, true); backPage(); if (pip != null) pip.back(); }
    private void backPage() { if (web != null) { web.onResume(); web.evaluateJavascript("window.TV&&TV.blackbox&&TV.blackbox.away&&TV.blackbox.away(false)", null); } }
    private NowPlaying nowPlaying;
    /* (2.5) What a start, a list read again or a page of covers left behind, given back at a calm moment (js/core.js TV.tidy)
       and a minute after APL TV was left. WebView listens to Android's "memory is short" through the application: told so,
       it cleans its page's memory and lets go of the pictures nobody sees. On an S7 edge with 243,000 titles: 440 MB to
       240 for the page, 100 to 50 for this side.
       (3.1, crash report #419: a Shield whose guide was being read stopped answering while the two passes of Java's memory
       ran) On screen, only the page, and only when the device is short of memory: Android cleans Java's side by itself (0 to
       8 MB more given back by the passes, 1 to 2 s of processor each on a slowed TV of 2 cores). They stay for the minute
       after APL TV was left: one of them, and never while a guide is being read (all it holds is in use). Runtime's: alone,
       Android's System.gc() does nothing. */
    private final android.os.Handler tidyLater = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable leftAMinute = () -> { if (!visible) { onTrimMemory(TRIM_MEMORY_BACKGROUND); tidy(); if (helper == null || !helper.readsGuide()) new Thread(() -> Runtime.getRuntime().gc(), "tidy").start(); } };
    private void tidy() {
        try { getApplication().onTrimMemory(TRIM_MEMORY_RUNNING_CRITICAL); } catch (Throwable t) { }
    }
    @Override protected void onStop() { super.onStop(); if (leftLater) { leftLater = false; leavePage(); } visible = false; tidyLater.postDelayed(leftAMinute, 60000); if (nowPlaying != null) nowPlaying.visible(false); if (player != null) player.suspend(); if (tiles != null) tiles.suspend(); }
    @Override protected void onStart() { super.onStart(); if (pip != null && pip.on()) { leftLater = true; backPage(); } visible = true; tidyLater.removeCallbacks(leftAMinute); if (nowPlaying != null) nowPlaying.visible(true); if (pageWanted) newPage(); if (player != null) player.restore(); if (tiles != null) tiles.restore(); }
    /* Android says memory is short: the guides the helper keeps go first (the page already has what it asked) */
    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (helper != null && (level == TRIM_MEMORY_RUNNING_LOW || level == TRIM_MEMORY_RUNNING_CRITICAL || level >= TRIM_MEMORY_MODERATE))
            helper.trim("Android asked to free memory (" + level + ")");
        /* (2.0.1) the page too, from "running low" on (a TCL with 2 GB heard 5, 10 then 15 as APL TV opened): it lets go of
           the lists and details it can make again (js/core.js TV.memoryLow). WebView frees its own pictures by itself. */
        if (level >= TRIM_MEMORY_RUNNING_LOW && level != TRIM_MEMORY_UI_HIDDEN) pageEvent("memory", String.valueOf(level));
    }
    @Override
    protected void onDestroy() {
        tidyLater.removeCallbacks(leftAMinute);
        if (helper != null) helper.stop();
        if (nowPlaying != null) { nowPlaying.release(); nowPlaying = null; }
        if (player != null) player.release();
        if (tiles != null) tiles.releaseNow();
        if (web != null) { web.removeJavascriptInterface("APLAndroid"); web.destroy(); }
        super.onDestroy();
    }

    /* Inspecting the page from a PC (chrome://inspect) only in debuggable builds */
    static final class BuildConfigDebug {
        static boolean on(Context c) { return (c.getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0; }
    }
}

/* APL TV for Linux, Windows and macOS (Electron).
   The same page as on the TVs (www/, copied from app/ by build.js), its helper (app/service/service.js: guides,
   torrents, subtitles, the phone page) running inside the app, and the window made for a big screen:
   full screen by default (F11 or Alt+Enter to leave it), the mouse hidden while the remote, a gamepad or the
   keyboard is used. */
"use strict";
const { app, BrowserWindow, Menu, ipcMain, shell, session, clipboard, screen, dialog, net } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");

// The helper knows it is not on a TV: no Tizen self-update (a computer gets its whole new version)
global.APLTV_PLATFORM = "Desktop " + process.platform;
const WWW = path.join(__dirname, "www");

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
// Hardware video decoding where the computer has it (Steam Deck: VA-API)
app.commandLine.appendSwitch("enable-features", "VaapiVideoDecoder,VaapiVideoDecodeLinuxGL,PlatformHEVCDecoderSupport");
app.commandLine.appendSwitch("ignore-gpu-blocklist");
// A movie's audio languages (an .mkv or .mp4 with French and English): Chromium lists them only with this
app.commandLine.appendSwitch("enable-blink-features", "AudioVideoTracks");
if (process.argv.includes("--apl-debug")) app.commandLine.appendSwitch("remote-debugging-port", "9223");

// a test of the update (winupdate.js) on this PC: its own data, nothing of the APL TV installed here
if (process.env.APLTV_UPDATE_TEST) app.setPath("userData", process.env.APLTV_UPDATE_TEST + "-data");
if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
/* Linux (SteamOS, a Steam Deck's desktop, any distribution): APL TV in the system's own application menu, with its
   icon and its window recognised (taskbar, Alt+Tab), and so in Steam's "Add a Non-Steam Game" list for Game Mode.
   Written at each start only when missing or when the app was moved (its path in Exec). */
function linuxMenuEntry() {
    // (2.0) the Flatpak brings its own entry (packaging/flatpak), and cannot write in your home folder
    if (process.platform !== "linux" || process.env.FLATPAK_ID) return;
    try {
        const share = path.join(os.homedir(), ".local", "share"), apps = path.join(share, "applications");
        const icons = path.join(share, "icons", "hicolor", "512x512", "apps"), file = path.join(apps, "apl-tv.desktop");
        const exec = process.env.APPIMAGE || process.execPath;
        const body = ["[Desktop Entry]", "Type=Application", "Version=1.0", "Name=APL TV", "GenericName=TV, Movies and Series",
            "GenericName[fr]=TV, films et séries", "GenericName[zh]=电视、电影和剧集",
            "Comment=Your playlists, live TV, guide, movies and series",
            "Comment[fr]=Tes playlists, la TV en direct, le guide, les films et les séries",
            "Comment[zh]=播放列表、电视直播、节目指南、电影和剧集",
            "Keywords[zh]=IPTV;电视;直播;节目指南;电影;剧集;Stremio;Xtream;M3U;",
            "Exec=\"" + exec + "\" %U", "Icon=apl-tv", "Terminal=false", "Categories=AudioVideo;Video;TV;Player;",
            "Keywords=IPTV;TV;Live;Guide;Movies;Series;Stremio;Xtream;M3U;", "StartupWMClass=APL TV", "StartupNotify=true", ""].join("\n");
        if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === body) return;
        fs.mkdirSync(apps, { recursive: true }); fs.mkdirSync(icons, { recursive: true });
        fs.copyFileSync(path.join(WWW, "icon.png"), path.join(icons, "apl-tv.png"));
        fs.writeFileSync(file, body);
        require("child_process").execFile("update-desktop-database", [apps], () => {});
        console.log("menu entry: " + file);
    } catch (e) { console.error("menu entry: " + e.message); }
}

/* Windows: APL TV in the Start menu, with its icon, and its window grouped as itself on the taskbar (pinned, it stays
   APL TV). Written at each start only when missing or when the app was moved; never when run from the sources. */
function windowsMenuEntry() {
    if (process.platform !== "win32" || process.defaultApp || process.env.APLTV_UPDATE_TEST) return;
    try {
        app.setAppUserModelId("com.knikt.apltv");
        const lnk = path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "APL TV.lnk");
        let cur = null;
        try { cur = shell.readShortcutLink(lnk); } catch (e) {}
        if (cur && cur.target === process.execPath) return;
        shell.writeShortcutLink(lnk, cur ? "replace" : "create", { target: process.execPath, description: "APL TV", appUserModelId: "com.knikt.apltv", icon: process.execPath, iconIndex: 0 });
        console.log("start menu: " + lnk);
    } catch (e) { console.error("start menu: " + e.message); }
}

let update = null;           // (#178) Windows: a new version of the app downloaded and installed (winupdate.js)
let ending = false;          // Windows is shutting down or signing out: nothing installed then
let certs = null;
function startHelper() {
    try {
        const svc = require(path.join(WWW, "service", "service.js"));
        svc.onStart();
        try { certs = require("./certs.js")(app, session, net, ipcMain, svc, (u) => uaOfHost.get(hostKey(u)) || ""); } catch (e) { console.error("certs: " + (e && e.stack || e)); }      // (3.4, #221)
        update = require("./winupdate.js")(app, svc);
    } catch (e) { console.error("helper: " + (e && e.stack || e)); }
}

/* (2.1.4) the window as you left it (#99: APL TV in a window beside your work): full screen or a window (F11 or
   Alt+Enter), its size and its place, kept in window.json of the app's own folder. A place on a screen that is no
   longer there is forgotten; --window still starts in a window. */
function winFile() { return path.join(app.getPath("userData"), "window.json"); }
function winState() {
    let st = {};
    try { st = JSON.parse(fs.readFileSync(winFile(), "utf8")) || {}; } catch (e) {}
    const b = st.bounds;
    if (!b || !(b.width >= 640 && b.height >= 360) || !screen.getAllDisplays().some((d) => {
        const a = d.workArea;
        return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 20 && b.y < a.y + a.height - 80;
    })) st.bounds = null;
    return st;
}
function saveWinState() {
    if (!win || win.isDestroyed()) return;
    try { fs.writeFileSync(winFile(), JSON.stringify({ full: win.isFullScreen(), max: win.isMaximized(), bounds: win.getNormalBounds() })); } catch (e) {}
}

function createWindow() {
    const st = winState(), b = st.bounds;
    win = new BrowserWindow({
        width: b ? b.width : 1280, height: b ? b.height : 720, minWidth: 640, minHeight: 360,
        x: b ? b.x : undefined, y: b ? b.y : undefined,
        fullscreen: process.argv.includes("--window") ? false : st.full !== false,
        backgroundColor: "#000000", title: "APL TV", autoHideMenuBar: true, show: false,
        icon: path.join(WWW, "icon.png"),
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
            // the preload reads which Steam Deck it is (/sys): not sandboxed; the page itself has no Node
            contextIsolation: true, nodeIntegration: false, sandbox: false,
            // As on the TVs: a provider's answers are read whatever its CORS headers (the page is APL TV's own files)
            webSecurity: false,
            backgroundThrottling: false
        }
    });
    // (2.0) a Mac keeps its menu bar: without it, Cmd+C and Cmd+V would not copy or paste in a text field
    Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { label: "View", submenu: [{ role: "togglefullscreen" }] }, { role: "windowMenu" }]) : null);
    win.once("ready-to-show", () => { if (st.max && !win.isFullScreen()) win.maximize(); win.show(); });
    win.webContents.on("context-menu", editMenu);
    win.on("close", saveWinState);
    win.on("query-session-end", () => { ending = true; });
    win.on("session-end", () => { ending = true; });
    win.loadFile(path.join(WWW, "index.html"));
    // Links meant for a browser (the Supporter page, GitHub…) open in the computer's browser, never inside APL TV
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: "deny" }; });
    win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("file:")) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
    win.webContents.on("before-input-event", (e, input) => {
        if (input.type !== "keyDown") return;
        if (input.key === "F11" || (input.key === "Enter" && input.alt)) { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
        if ((input.control || input.meta) && input.key.toLowerCase() === "q") { e.preventDefault(); app.quit(); }   // Ctrl+Q: quit
        if (input.key === "F12" && process.argv.includes("--apl-debug")) win.webContents.toggleDevTools();
    });
    win.on("closed", () => { win = null; });
}

// (2.5) Downloads (js/downloads.js): the files of the person's own media server kept on this computer (desktop/downloads.js)
let downloads = null;
try { downloads = require("./downloads.js")(app, ipcMain, () => win, dialog); } catch (e) { console.error("downloads: " + (e && e.stack || e)); }
// (3.0, #96, #122) Dolby Digital in movies, which Chromium can't decode (desktop/sound/)
try { require("./sound/main.js")(app, ipcMain, () => win, () => downloads, () => certs && certs.get); } catch (e) {
    console.error("sound: " + (e && e.stack || e));
    ipcMain.on("apl:sound-open", (x) => { x.returnValue = null; });      // (the page waits for this answer: no, then the film's own way)
}
// (3.1, #210) movies and series from a folder or a USB drive (js/folders.js, desktop/folders.js)
try { require("./folders.js").start(app, ipcMain, dialog, () => win); } catch (e) { console.error("folders: " + (e && e.stack || e)); }
ipcMain.on("apl:fullscreen", (e, on) => { if (win) win.setFullScreen(on === undefined ? !win.isFullScreen() : !!on); });
ipcMain.on("apl:quit", () => app.quit());
// Steam's own on-screen keyboard (the Steam Deck): what it types reaches the window as keys
ipcMain.on("apl:steam-keyboard", () => { shell.openExternal("steam://open/keyboard").catch(() => {}); });
ipcMain.on("apl:minimize", () => { if (win) win.minimize(); });
// (2.0, n°30) text the page copies (the list of your addons): the page itself may not write to the clipboard
// (3.4, a mail) the other way: the text to paste, asked by the page's own Paste key (the app's page only, not a frame in it)
ipcMain.on("apl:paste", (e) => { try { e.returnValue = win && e.senderFrame === win.webContents.mainFrame ? clipboard.readText().slice(0, 100000) : ""; } catch (x) { e.returnValue = ""; } });
let editWords = ["Cut", "Copy", "Paste", "Select All"];
ipcMain.on("apl:edit-words", (e, w) => { if (Array.isArray(w) && w.length === 4 && w.every((x) => typeof x === "string" && x)) editWords = w; });
/* The right button on a text field: the menu any computer's app shows there (Electron has none by itself) */
function editMenu(e, p) {
    if (!p.isEditable) return;
    const f = p.editFlags, wc = win.webContents;
    Menu.buildFromTemplate([
        { label: editWords[0], enabled: f.canCut, click: () => wc.cut() }, { label: editWords[1], enabled: f.canCopy, click: () => wc.copy() },
        { label: editWords[2], enabled: f.canPaste, click: () => wc.paste() }, { type: "separator" }, { label: editWords[3], enabled: f.canSelectAll, click: () => wc.selectAll() }
    ]).popup({ window: win });
}
ipcMain.on("apl:copy", (e, text) => { if (typeof text === "string" && text.length <= 100000) clipboard.writeText(text); });

/* (2.1) A server that only lets some players in (core.js remembered which name it lets in, or you gave one in the
   playlist's settings): its streams are asked with that name, as Samsung's and Android's players do. The page names
   the server before it plays (js/player.js deskUa); a server it sends the player on to (a redirect) gets the same
   name. Nothing is changed for the other servers; the hook is set only once a name is given. */
const uaOfHost = new Map();
let uaHooked = false;
function hostKey(u) { try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? u : "http://" + u).host.toLowerCase(); } catch (e) { return ""; } }
function hookUa() {
    if (uaHooked) return;
    uaHooked = true;
    const wr = session.defaultSession.webRequest, filter = { urls: ["http://*/*", "https://*/*"] };
    wr.onBeforeSendHeaders(filter, (d, cb) => {
        const ua = uaOfHost.get(hostKey(d.url));
        if (ua) d.requestHeaders["User-Agent"] = ua;
        cb({ requestHeaders: d.requestHeaders });
    });
    wr.onBeforeRedirect(filter, (d) => {
        const ua = uaOfHost.get(hostKey(d.url)), to = hostKey(d.redirectURL || "");
        if (ua && to && !uaOfHost.has(to)) uaOfHost.set(to, ua);
    });
}
ipcMain.on("apl:ua", (e, origin, ua) => {
    const h = hostKey(String(origin || ""));
    if (!h || h.length > 300) return;
    if (typeof ua === "string" && ua && ua.length <= 300 && !/[\r\n]/.test(ua)) { uaOfHost.set(h, ua); hookUa(); }
    else uaOfHost.delete(h);
});

/* (2.4, #96, #122) VLC or mpv installed on the computer (Settings > Playback > Player, js/external.js): they play
   Dolby Digital and DTS, which Chromium can't. Found where their installers and the systems put them, or on the PATH;
   never from the Flatpak (it can't start a program of the computer). Started on their own, with the video's title,
   where to start and the next episodes as their playlist; the page's addresses only (http and https). */
function findPlayers() {
    if (process.env.FLATPAK_ID) return [];
    const env = process.env, home = os.homedir(), win32 = process.platform === "win32";
    const places = win32 ? {
        vlc: [path.join(env.ProgramFiles || "C:\\Program Files", "VideoLAN", "VLC", "vlc.exe"), path.join(env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "VideoLAN", "VLC", "vlc.exe")],
        mpv: [path.join(env.ProgramFiles || "C:\\Program Files", "mpv", "mpv.exe"), path.join(env.LOCALAPPDATA || home, "Programs", "mpv", "mpv.exe"),
              path.join(home, "scoop", "apps", "mpv", "current", "mpv.exe"), path.join(env.ProgramData || "C:\\ProgramData", "chocolatey", "bin", "mpv.exe")]
    } : process.platform === "darwin" ? {
        vlc: ["/Applications/VLC.app/Contents/MacOS/VLC", path.join(home, "Applications/VLC.app/Contents/MacOS/VLC")],
        mpv: ["/Applications/mpv.app/Contents/MacOS/mpv", "/opt/homebrew/bin/mpv", "/usr/local/bin/mpv"]
    } : {
        vlc: ["/usr/bin/vlc", "/usr/local/bin/vlc", "/snap/bin/vlc", "/var/lib/flatpak/exports/bin/org.videolan.VLC", path.join(home, ".local/share/flatpak/exports/bin/org.videolan.VLC")],
        mpv: ["/usr/bin/mpv", "/usr/local/bin/mpv", "/snap/bin/mpv", "/var/lib/flatpak/exports/bin/io.mpv.Mpv", path.join(home, ".local/share/flatpak/exports/bin/io.mpv.Mpv")]
    };
    const dirs = String(env.PATH || "").split(path.delimiter).filter(Boolean), out = [];
    [["vlc", "VLC"], ["mpv", "mpv"]].forEach(([id, name]) => {
        const list = places[id].concat(dirs.map((d) => path.join(d, win32 ? id + ".exe" : id)));
        for (const f of list) { try { if (fs.statSync(f).isFile()) { out.push({ id, name, file: f }); return; } } catch (e) {} }
    });
    return out;
}
let players = null;
ipcMain.handle("apl:players", () => { if (!players) players = findPlayers(); return players.map((p) => ({ id: p.id, name: p.name })); });
ipcMain.on("apl:open-player", (e, o) => {
    if (!players) players = findPlayers();
    const web = (u) => typeof u === "string" && u.length < 8000 && /^https?:\/\/[^\s]+$/i.test(u);
    const p = o && players.find((x) => x.id === o.player);
    if (!p || !web(o.url)) return;
    const line = (t) => String(t || "").replace(/[\r\n]+/g, " ").slice(0, 300);
    const ua = typeof o.ua === "string" && o.ua.length < 300 && !/[\r\n]/.test(o.ua) ? o.ua : "";
    const items = [{ url: o.url, title: line(o.title), start: Math.max(0, Math.floor(+o.start || 0)) }]
        .concat((Array.isArray(o.list) ? o.list : []).filter((x) => x && web(x.url)).slice(0, 30).map((x) => ({ url: x.url, title: line(x.title), start: 0 })));
    const args = [];
    if (p.id === "vlc") {
        // VLC: an option after an address is that address's own (":meta-title", ":start-time"); closed at the end of the list
        args.push("--fullscreen", "--play-and-exit");
        if (ua) args.push("--http-user-agent=" + ua);
        items.forEach((it) => { args.push(it.url, ":meta-title=" + it.title); if (it.start) args.push(":start-time=" + it.start); });
    } else {
        // mpv: each address with its own options between --{ and --}
        args.push("--fs", "--force-window=immediate");
        if (ua) args.push("--user-agent=" + ua);
        items.forEach((it) => { args.push("--{", "--force-media-title=" + it.title); if (it.start) args.push("--start=" + it.start); args.push(it.url, "--}"); });
    }
    try {
        const child = require("child_process").spawn(p.file, args, { detached: true, stdio: "ignore" });
        child.on("error", () => {});
        child.unref();
    } catch (x) {}
});

/* (#178) the page asks (Settings > Check for Updates, and by itself every 6 hours when automatic updates are on) */
ipcMain.on("apl:update-can", (e) => { e.returnValue = !!(update && update.can); });
ipcMain.handle("apl:update-look", (e, base) => update ? update.look(base) : {});
ipcMain.handle("apl:update-fetch", (e) => update ? update.fetchIt((p) => { if (!e.sender.isDestroyed()) e.sender.send("apl:update-progress", p); }) : {});
ipcMain.handle("apl:update-install", () => { const ok = !!update && update.install(true); if (ok) setTimeout(() => app.quit(), 300); return ok; });
app.on("will-quit", () => { if (update && !ending && update.waiting()) update.install(false); });

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
    // Only what the page asks for, nothing more (no camera, no location…)
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === "fullscreen" || perm === "media" && false));
    // (2.0, n°128) a backup file (Settings, Move to Another Screen): straight to Downloads, with no dialog to answer
    // (a remote, a gamepad or a Steam Deck in its game mode cannot use one); a file of the same name is kept
    session.defaultSession.on("will-download", (e, item) => {
        const dir = app.getPath("downloads"), name = String(item.getFilename() || "APL TV.apltv.json").replace(/[\\/:*?"<>|]/g, "_");
        let p = path.join(dir, name), i = 1;
        while (fs.existsSync(p)) p = path.join(dir, name.replace(/(\.apltv)?\.json$/i, "") + " (" + (i++) + ").apltv.json");
        item.setSavePath(p);
    });
    startHelper();
    linuxMenuEntry();
    windowsMenuEntry();
    createWindow();
});
app.on("window-all-closed", () => app.quit());
/* Closed (its window, the system, a restart from SSH): the page first notes that it was left on purpose, so the next
   start shows no "Oops! APL TV stopped" */
let quitting = false;
app.on("before-quit", (e) => {
    if (quitting || !win || win.isDestroyed()) return;
    e.preventDefault();
    quitting = true;
    const done = () => app.quit();
    const t = setTimeout(done, 1500);
    win.webContents.executeJavaScript("window.TV && TV.blackbox && TV.blackbox.end('quit'), 1").catch(() => {}).finally(() => { clearTimeout(t); done(); });
});
// stopped by the system: the same note, then out at once (its other processes may be stopped already)
["SIGTERM", "SIGINT", "SIGHUP"].forEach((s) => process.on(s, () => {
    quitting = true;
    const out = () => app.exit(0);
    setTimeout(out, 800);
    if (win && !win.isDestroyed()) win.webContents.executeJavaScript("window.TV && TV.blackbox && TV.blackbox.end('quit'), 1").catch(() => {}).finally(out);
    else out();
}));

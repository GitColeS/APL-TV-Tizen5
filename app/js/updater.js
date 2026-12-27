/* ============================================================
   updater.js: APL TV's automatic updates, from GitHub (the same system as
   APL Launcher).

   On the screen, 30 s after start-up and then every 6 hours: reads
   app/version.json in APL TV's GitHub repository. If the version is
   newer, downloads the code, the styles and the page (a few hundred KB),
   keeps them on the screen (boot.js runs them from then on), then
   restarts APL TV as soon as nothing is playing or open (otherwise at
   the next start). Your playlists and settings are not touched.

   Each TV reads its own part of version.json ("platforms": tizen, webos,
   android). An update that changes a TV's own installed part (Samsung:
   permissions in config.xml, the helper service; LG: its package; Android:
   the app) cannot be done this way: a message then asks, just once, to run
   APL Launcher Setup again (Samsung) or to install the new .ipk / .apk.
   An update can also be held for one TV ("off").
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, U = global.TV_UPDATE;
    if (!U) return;
    /* (2.0) The App Store's iPhone and iPad version: no update of its own, the App Store brings them (Apple's rule
       2.5.2: no code downloaded that changes what the app does). The .ipa installed by hand keeps them. */
    if (TV.IOS && global.APLiOS && global.APLiOS.store) return;
    // every store's package too (2.5.7: Amazon's, Samsung's and LG's as Google Play's): the store tries each version, and brings it
    if (TV.STORE) return;

    var busy = false;
    // (2.0.3) a downloaded version boot.js set aside: why, once in the log (and so in a crash report)
    try {
        var gone = JSON.parse(global.localStorage.getItem(U.KEY) || "null");
        if (gone && gone.bad && gone.badWhy && !gone.badSaid) {
            TV.log("downloaded version " + gone.version + " was set aside at start: " + gone.badWhy);
            gone.badSaid = true; global.localStorage.setItem(U.KEY, JSON.stringify(gone));
        }
    } catch (e) {}
    /* (2.0) Settings > Update Channel: "stable" (version.json of the "main" branch) or "beta" (the "beta" branch, the
       new versions a few days early). Back to Stable, a beta running from a download is set aside (leaving). */
    var leaving = false, left = false;
    function beta() { return TV.pref("updateChannel") === "beta"; }
    /* (2.1) no "beta" branch on GitHub yet: Beta found nothing (HTTP 404 at every check, a crash report of 2.0.3) and
       never updated. A 404 there: the stable versions, until the next start. */
    var betaGone = false;
    function betaRaw() { return beta() && !betaGone ? U.BETA : ""; }
    function raw() { return global.TV_UPDATE_RAW || betaRaw() || U.RAW; }      // a test build may point elsewhere (dev.local.js)

    function getText(url) {
        return global.fetch(url + (url.indexOf("?") > -1 ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" })
            .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); });
    }
    // a file of the update channel (Beta with nothing there: the stable one's)
    function getRaw(name) {
        return getText(raw() + name).catch(function (e) {
            if (!betaRaw() || global.TV_UPDATE_RAW || !/HTTP 404/.test(e.message)) throw e;
            betaGone = true;
            TV.log("update channel Beta: nothing there yet (" + e.message + "), the stable versions");
            return getText(raw() + name);
        });
    }
    /* (2.4, #133, mail of 17/12) The downloaded version took 4.3 of the 5.2 million characters a page may keep on
       Chromium (its code with every comment and indentation): the favorites, hidden categories and settings had the
       rest, and once it was full their changes were not kept past the next start. Kept without the comment lines and
       the indentation: a fifth smaller, the same code (lines are never joined, so the code reads as before; js/boot.js
       sets a version that fails aside). */
    function slimText(text, css) {
        var lines = String(text).split("\n"), out = [], inC = false;
        for (var i = 0; i < lines.length; i++) {
            var t = lines[i].replace(/^[ \t]+/, "").replace(/[ \t\r]+$/, "");
            if (inC) {
                var e = t.indexOf("*/");
                if (e < 0) continue;
                inC = false; t = t.slice(e + 2).replace(/^[ \t]+/, "");
            } else if (t.slice(0, 2) === "/*") {
                var e2 = t.indexOf("*/", 2);
                if (e2 < 0) { inC = true; continue; }
                t = t.slice(e2 + 2).replace(/^[ \t]+/, "");
            }
            if ((!css && t.slice(0, 2) === "//") || !t) continue;
            out.push(t);
        }
        return out.join("\n");
    }
    function slim(bundle) {
        if (bundle.small || !bundle.files) return bundle;
        Object.keys(bundle.files).forEach(function (p) { bundle.files[p] = slimText(bundle.files[p], /\.css$/.test(p)); });
        bundle.small = 1;
        return bundle;
    }
    U.slimText = slimText;
    // the version downloaded before 2.4, as it was kept: made smaller once, at the next start
    function slimSaved() {
        try {
            var text = global.localStorage.getItem(U.KEY), b = text && JSON.parse(text);
            if (!b || b.small || !b.files) return 0;
            var small = JSON.stringify(slim(b));
            global.localStorage.setItem(U.KEY, small);
            TV.log("update: the downloaded version kept smaller (" + text.length + " to " + small.length + " characters)");
            return text.length - small.length;
        } catch (e) { TV.log("update: could not make the downloaded version smaller: " + e.message); return 0; }
    }
    setTimeout(function () { if (global.TV_BOOT_OK !== false) slimSaved(); }, 15000);
    TV.onFull(slimSaved);
    function save(bundle) {
        var text = JSON.stringify(slim(bundle));
        try { global.localStorage.setItem(U.KEY, text); return; } catch (e) {}
        // Not enough room: the old downloaded version goes first, then once more
        var old = null;
        try { old = global.localStorage.getItem(U.KEY); } catch (e4) {}
        try { global.localStorage.removeItem(U.KEY); global.localStorage.setItem(U.KEY, text); return; } catch (e2) {}
        /* (2.4.3, #163, PR #162 by heeeedi) The page's storage is a small fixed one (5.2 million characters on Chromium),
           whatever room the TV has: once what APL TV can fetch or make again had filled the rest, every update was
           refused, for good. That goes, a part at a time, until the update fits; never your things */
        var freed = 0, n;
        for (var i = 0; i < 12; i++) {
            n = TV.makeRoom(1);
            if (!n) break;
            freed += n;
            try { global.localStorage.setItem(U.KEY, text); TV.log("update: kept after making room (" + freed + " characters of caches, made again when needed)"); return; } catch (e3) {}
        }
        // (2.5.1, #184) the version in use comes back: without it the next start opened the one installed at first, months older
        if (old) try { global.localStorage.setItem(U.KEY, old); } catch (e5) {}
        TV.log("update: " + text.length + " characters do not fit in the page's storage" + (freed ? ", " + freed + " freed" : ""));
        throw new Error(T("not enough space on the screen"));
    }
    // what is fetched or worked out again by itself, the least missed first (js/core.js TV.makeRoom)
    ["logoInk", "sportsLogoTint", "sportsLogoLook2", "sportsLogos", "progArt", "stremioHas", "stremioImdb"].forEach(function (k) {
        TV.onFull(function () {
            var v = null;
            try { v = global.localStorage.getItem("apltv." + k); } catch (e) {}
            if (!v || v.length < 200) return 0;
            TV.drop(k);
            return v.length;
        });
    });

    /* (2.4.6) a file's length and a short sum of its text, as version.json gives it (tools/make-update-pack.js): GitHub
       goes on giving a changed file's old text for some 5 minutes, and an update taken then mixed two versions */
    function sumOf(text) {
        var h = 0, s = String(text);
        for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
        return s.length + "." + (h >>> 0).toString(36);
    }
    /* sumOf's end */
    var againTimer = null;
    /* manual: asked from Settings (messages shown) */
    function check(manual) {
        if (busy) return Promise.resolve();
        if (TV.PREVIEW && !TV.DESKTOP) { if (manual) TV.toast(T("Updates happen on the screen.")); return Promise.resolve(); }
        busy = true;
        if (manual) TV.toast(T("Checking for an update…"));
        return deskUpdate(manual).then(function (done) { return done ? undefined : pages(manual); }).then(function () { busy = false; }, function () { busy = false; });
    }
    /* (#178) Windows: the app itself, its pages in it, downloaded and installed (desktop/winupdate.js). By itself, it is
       installed when APL TV is left; asked for in Settings, at once if you want. false: nothing for the app, its pages then */
    var deskTold = "";
    function deskUpdate(manual) {
        var D = global.APLDesktop && global.APLDesktop.update;
        if (!D) return Promise.resolve(false);
        if (!manual && TV.player.state() !== "NONE") return Promise.resolve(false);              // 120 MB: not on top of a video
        return D.look(global.TV_UPDATE_RAW || betaRaw()).then(function (r) {
            if (r && r.error) TV.log("app update: " + r.error);
            if (!r || !r.version) return false;
            var v = r.version, said = 0;
            D.onProgress(function (p) { if (manual && p < 100 && Date.now() - said > 1500) { said = Date.now(); TV.toast(T("Downloading APL TV {v}… {p} %", { v: v, p: p })); } });
            TV.log("app update " + v + ": downloading");
            return D.fetch().then(function (f) {
                if (!f || !f.version) { TV.log("app update: " + (f && f.error || "?")); return false; }
                TV.log("app update " + v + " downloaded and checked");
                if (!manual) {
                    if (deskTold !== v) { deskTold = v; TV.toast(T("APL TV {v} is ready: it installs when you leave APL TV", { v: v })); }
                    return true;
                }
                TV.alert({ title: T("APL TV {v} is ready", { v: v }), message: T("APL TV closes, installs it and opens again, in less than a minute. Your playlists and settings stay."),
                    buttons: [{ label: T("Update Now"), run: function () { D.install().then(function (ok) { if (!ok) TV.toast(T("Update failed: {error}. Try again later.", { error: "setup" })); }); } }, { label: T("When I Leave APL TV") }] });
                return true;
            });
        }).catch(function (e) { TV.log("app update: " + (e && e.message)); return false; });
    }
    function pages(manual) {
        return getRaw("version.json").then(function (txt) {
            var v = JSON.parse(txt);
            // back from Beta: the stable version comes back, even when it is older than the beta that runs
            var now = leaving ? U.installed : U.running;
            if (!v || !v.version || U.cmp(v.version, now) <= 0) {
                if (leaving) { leaving = false; TV.toast(T("Back to the stable version {v}", { v: U.installed })); restartWhenIdle(); return; }
                if (manual) TV.toast(T("APL TV is up to date (version {v})", { v: U.running }));
                return;
            }
            // This TV's own part of the update: Samsung, LG and Android each have their own installed
            // part, so their own minimum version, and an update can be held for one of them
            var mine = (v.platforms && v.platforms[TV.PLATFORM]) || {};
            if (mine.off) {
                TV.log("update " + v.version + " is not out for " + TV.PLATFORM + " yet");
                if (manual) TV.toast(T("APL TV is up to date (version {v})", { v: U.running }));
                return;
            }
            var reinstall = mine.reinstall || (v.platforms ? null : v.reinstall);
            var loader = mine.loader || v.loader || 1;
            if (mine.notes) v.notes = mine.notes;
            // A version that failed to start is not downloaded again and again
            var prev = null;
            try { prev = JSON.parse(global.localStorage.getItem(U.KEY) || "null"); } catch (e) {}
            if (prev && prev.bad && prev.version === v.version && !manual) return;
            if (loader > U.LOADER || (reinstall && U.cmp(reinstall, U.installed) > 0)) {
                if (TV.ANDROID && apkOk()) { apkUpdate(manual); return; }          // (2.0) Android installs its new .apk itself
                if (TV.IOS) { TV.log("update " + v.version + " needs a new install of the iOS app"); return; }      // (2.0) its store updates it
                // (2.0) LG with the Homebrew Channel: the new .ipk installs itself when APL TV is left; without it, the message
                if (TV.WEBOS) return ipkUpdate(manual).then(function (ok) { if (!ok) reinstallNotice(v, manual); });
                reinstallNotice(v, manual);
                return;
            }
            /* (2.4.2) An iPhone or an iPad: the downloaded version never fits in its page storage (WebKit keeps 5 MB, some 2.5
               million characters of a text like this one, 3.8 million): "not enough space on the screen" at each check
               (crash report #306). Its new .ipa instead. */
            if (TV.IOS) { TV.log("update " + v.version + ": too big for the iPhone's page storage, its new .ipa to install"); reinstallNotice(v, manual); return; }
            // (2.5) a phone keeps the files only phones and computers load too (tools/make-build.py PHONE_ONLY); a TV does not
            var list = (TV.PHONE && TV.ANDROID && !TV.IOS || TV.DESKTOP) && v.phone_scripts ? v.phone_scripts : v.scripts;
            var paths = (list || []).concat(v.styles || []).filter(function (p) { return !/\.local\./.test(p) && /^(js|css)\/[\w.-]+\.(js|css)$/.test(p); });
            var files = {};
            return Promise.all(paths.map(function (p) { return getText(raw() + p).then(function (t) { files[p] = t; }); })).then(function () {
                var old = v.sums ? paths.filter(function (p) { return v.sums[p] && sumOf(files[p]) !== v.sums[p]; }) : [];
                if (old.length) {
                    TV.log("update " + v.version + ": GitHub still gives " + old.length + " old files (" + old.slice(0, 3).join(", ") + "), again in 10 minutes");
                    if (manual) TV.toast(T("APL TV {v} is still being put online: it is tried again in 10 minutes.", { v: v.version }));
                    clearTimeout(againTimer); againTimer = setTimeout(function () { check(false); }, 600000);
                    return;
                }
                save({ version: v.version, loader: loader, scripts: list, styles: v.styles, body: v.body || null, files: files, at: Date.now(), channel: betaRaw() ? "beta" : "stable" });       // (3.4) Beta with nothing there: a stable version, and said so
                leaving = false;
                TV.log("update " + v.version + " downloaded");
                restartWhenIdle();
                /* (#178) asked for in Settings: "it is ready" was all there was to see, the new version only started once back
                   on Home with nothing open; now it can start at once */
                if (manual) {
                    TV.alert({ title: T("APL TV {v} is ready", { v: v.version }), message: v.notes || "", buttons: [{ label: T("Restart Now"), run: function () { global.location.reload(); } }, { label: T("Later") }] });
                    return;
                }
                TV.toast(v.notes ? T("APL TV {v} is ready: {notes}", { v: v.version, notes: v.notes }) : T("APL TV {v} is ready", { v: v.version }));
            });
        }).catch(function (e) {
            TV.log("update check failed: " + (e && e.message));
            if (manual) TV.toast(T("Update failed: {error}. Try again later.", { error: (e && e.message) || T("no network") }));
        });
    }

    /* An update that needs this TV's own part installed again: said once per version (and each time it is asked for) */
    function reinstallNotice(v, manual) {
        if (!manual && TV.pref("updateNotified") === v.version) return;
        TV.setPref("updateNotified", v.version);
        TV.toast(TV.WEBOS ? T("APL TV {v} is out: install its new .ipk once", { v: v.version })
               : TV.IOS ? T("APL TV {v} is out: install its new .ipa once from github.com/Knikt/APL-TV/releases", { v: v.version })
               : TV.ANDROID && store() ? T("APL TV {v} is out: update it in {store}", { v: v.version, store: store() === "amazon" ? "Amazon Appstore" : "Google Play" })
               : TV.ANDROID ? T("APL TV {v} is out: install its new .apk once", { v: v.version })
               // (2.0) a computer (Windows, macOS, Linux, the Steam Deck's Flatpak): its own new file, from the Releases page
               : TV.DESKTOP ? T("APL TV {v} is out: download its new version once from github.com/Knikt/APL-TV/releases", { v: v.version })
                          : T("APL TV {v} is out: install it once with APL Launcher Setup on the PC", { v: v.version }));
    }

    /* (2.0) LG: the new .ipk, named by update.json signed with APL TV's key (the helper checks the signature, /svc/ipk),
       is downloaded, checked (SHA-256) and installed by the Homebrew Channel, as its own list does, when APL TV is left
       or quit: never in front of you (LG closes the app while it installs). Your playlists and settings stay. Without
       the Homebrew Channel (Developer Mode only): the message to install it. */
    var HBC = "luna://org.webosbrew.hbchannel.service/", ipkReady = null, ipkGoing = false;
    function hbcThere() {
        return new Promise(function (ok) {
            var done = false, t = setTimeout(function () { if (!done) { done = true; ok(false); } }, 5000);
            // checkRoot answers on every TV that has it (returnValue: whether it runs as root); a missing service says so
            TV.luna(HBC + "checkRoot", {}, function (m) { if (done) return; done = true; clearTimeout(t); ok(!!m && !m.errorText && m.errorCode === undefined); });
        });
    }
    function ipkUpdate(manual) {
        if (!TV.WEBOS || !TV.helper || !TV.helper.ipkInfo) return Promise.resolve(false);
        if (ipkReady) { if (manual) TV.toast(T("APL TV {v} is ready: it installs when you leave APL TV", { v: ipkReady.version })); return Promise.resolve(true); }
        return hbcThere().then(function (yes) {
            if (!yes) { TV.log("ipk update: no Homebrew Channel"); return false; }
            return TV.helper.ready().then(function () { return TV.helper.ipkInfo(global.TV_UPDATE_RAW || betaRaw(), TV.UHD_PAGE); }).then(function (r) {      // (2.5.8) in 4K: its 4K package
                if (r && r.state === "error") TV.log("ipk update: " + r.error);
                if (!r || r.state !== "ready" || U.cmp(r.version, U.installed) <= 0) return false;
                ipkReady = r;
                TV.log("ipk update " + r.version + " checked: the Homebrew Channel installs it when APL TV is left");
                TV.toast(T("APL TV {v} is ready: it installs when you leave APL TV", { v: r.version }));
                return true;
            });
        }).catch(function (e) { TV.log("ipk update: " + (e && e.message)); return false; });
    }
    function ipkInstall() {
        if (!ipkReady || ipkGoing) return false;
        ipkGoing = true;
        var r = ipkReady;
        TV.log("ipk update " + r.version + ": the Homebrew Channel installs it");
        TV.luna(HBC + "install", { ipkUrl: r.url, ipkHash: r.sha256, subscribe: true }, function (m) {
            if (m && m.returnValue === false) { TV.log("ipk update: " + (m.errorText || "refused")); ipkGoing = false; return; }
            if (m && m.statusText) TV.log("ipk update: " + m.statusText + (typeof m.progress === "number" ? " " + Math.round(m.progress) + " %" : ""));
        });
        return true;
    }
    document.addEventListener("visibilitychange", function () { if (document.hidden && TV.WEBOS && ipkReady) ipkInstall(); });
    /* (2.5.8) Settings > Display > Interface Resolution on LG: the other package of APL TV (1080p or 4K), checked the same way and
       installed at once by the Homebrew Channel. LG closes APL TV while it installs; it is opened again by hand. Never an
       older version than the one in use. "no-hbc", "none" (no such package online) or "going". */
    function ipkSwitch(uhd) {
        if (!TV.WEBOS || !TV.helper || !TV.helper.ipkInfo) return Promise.resolve("none");
        return hbcThere().then(function (yes) {
            if (!yes) return "no-hbc";
            return TV.helper.ready().then(function () { return TV.helper.ipkInfo(global.TV_UPDATE_RAW || betaRaw(), uhd); }).then(function (r) {
                if (r && r.state === "error") TV.log("interface resolution: " + r.error);
                if (!r || r.state !== "ready" || (!!uhd !== /-4k\.ipk$/.test(r.url || "")) || U.cmp(r.version, U.installed) < 0) return "none";
                ipkReady = r; ipkGoing = false;
                return ipkInstall() ? "going" : "none";
            });
        }).catch(function (e) { TV.log("interface resolution: " + (e && e.message)); return "none"; });
    }

    /* Restarts on the Home page with nothing open, or while APL TV is in the background */
    function restartWhenIdle() {
        setTimeout(function wait() {
            var hidden = document.hidden;
            var idle = TV.shell && TV.shell.current() === "home" && TV.topNav && TV.topNav() === TV.shell.screen &&
                       !TV.osd.playing() && !TV.detail.isOpen() && !(TV.multiview && TV.multiview.isOpen());
            if (!hidden && !idle) { setTimeout(wait, 20000); return; }
            global.location.reload();
        }, 4000);
    }

    /* Back to the version installed by APL Launcher Setup (or by hand) */
    function reset() {
        try { global.localStorage.removeItem(U.KEY); } catch (e) {}
        TV.toast(T("Going back to the installed version…"));
        setTimeout(function () { global.location.reload(); }, 1200);
    }

    /* (2.0) Samsung: the helper service (torrents, guides, subtitles…) updates itself too, signed with APL TV's key
       (service.js svcUpdate): no APL Launcher Setup again. Its new copy takes over when nothing is playing. */
    var svcAsked = 0;
    function serviceUpdate(manual) {
        if (!TV.TIZEN || !TV.helper || !TV.helper.svcUpdate || (!manual && Date.now() - svcAsked < 3 * 3600000)) return Promise.resolve();
        svcAsked = Date.now();
        return TV.helper.ready().then(function () { return TV.helper.svcUpdate(global.TV_UPDATE_RAW || betaRaw()); }).then(function (r) {
            if (r.state === "error") TV.log("helper update: " + r.error);
            if (r.state === "bad") TV.log("helper update " + r.version + " set aside: " + r.bad);
            if (r.state !== "ready") return;
            TV.log("helper update " + r.version + " ready");
            (function wait() {
                var busyNow = TV.osd.isOpen() || TV.player.state() !== "NONE" || (TV.multiview && TV.multiview.isOpen());
                if (busyNow) { setTimeout(wait, 30000); return; }
                TV.helper.svcRestart().then(function (x) {
                    if (x.ok) { TV.log("helper " + r.version + " running"); return; }
                    TV.log("helper update waits: " + (x.why || "?"));
                    if (/torrent/.test(x.why || "")) setTimeout(wait, 60000);
                });
            })();
        });
    }
    /* (2.0) Android: the new .apk, signed with APL TV's key, downloaded and installed by the app (Updater.java). Android
       asks once to let APL TV install its updates; then it installs when nothing is playing, by itself on Android 12 and
       later, else with Android's own "Install" screen (one click: Google's and Amazon's rule for apps outside their store). */
    function apkOk() { var A = global.APLAndroid; return !!(A && typeof A.apkFetch === "function") && !store(); }
    /* "play" or "amazon": the package came from that store, which updates it (stores forbid installing its own .apk) */
    function store() { var A = global.APLAndroid; try { return (A && typeof A.store === "function" && A.store()) || ""; } catch (e) { return ""; } }
    var apkAsked = 0, apkWaiting = false, apkPending = null, apkOnLeave = null;
    // back from Android's screen where APL TV was allowed: the update waiting goes on
    document.addEventListener("visibilitychange", function () {
        if (document.hidden && apkOnLeave && apkOk()) {
            TV.log("apk update " + apkOnLeave.version + " installing (APL TV left)");
            apkOnLeave = null;
            // you left APL TV: it is not opened again over what you went to (an older Android package: as before)
            if (typeof global.APLAndroid.apkInstallOnLeave === "function") global.APLAndroid.apkInstallOnLeave(); else global.APLAndroid.apkInstall();
            return;
        }
        if (!document.hidden && apkPending && apkOk() && global.APLAndroid.apkCanInstall()) { var a = apkPending; apkPending = null; setTimeout(function () { onApk(a); }, 1500); }
    });
    /* (2.4.6) The .apk's own updates stopped with 2.0.2: Google's Play Protect calls it harmful by mistake, and people would
       have seen that warning over their TV. The pages went on updating, the app around them did not: nobody in the crash
       reports had an app newer than 2.3.3 (Reddit: "AC3 still missing", films that judder; both are in the app since 2.4).
       - Fire TV has no Play Protect: its updates are back, from a list of their own (update-fire.json, signed the same way;
         update.json keeps no android part, which every version before this one would take on every device).
       - The others: said once, with what is missing and how to install it; and in Settings > Updates. */
    /* (3.4, #152) Said below APP_MIN: a Strong box installed with 2.4.1 had 3.2.1's pages, and its MP2 channels without sound:
       our own MP2 decoder is in the app since 2.4.2, and nothing told it was the app. APP_LAST: the last version that changed
       the app itself, offered quietly in Settings > Updates; and said (crash report #432: a TCL with the app of 2.5.9, four
       stops in a day) after a freeze, since that version no longer makes Android wait for the device's storage. */
    // (3.8.1) a phone or a tablet: 3.8.1's app (the downloads' folder, a channel full screen when the phone is turned); nothing new in it for a TV
    var APP_MIN = "2.5.7", APP_LAST = TV.PHONE ? "3.8.1" : "3.6.0";
    function appBelow(v) { return TV.ANDROID && !TV.IOS && !store() && !!U.installed && U.cmp(U.installed, v) < 0; }
    function newerApp() { return appBelow(APP_LAST); }
    function oldApp() { return appBelow(APP_MIN) || newerApp() && !!TV.crash && TV.crash.froze(); }
    function tellApp(asked) {
        if (!(asked ? newerApp() : oldApp()) || (!asked && TV.pref("oldAppTold") === APP_MIN + " " + U.installed)) return;
        TV.setPref("oldAppTold", APP_MIN + " " + U.installed);
        TV.log("told: a newer APL TV app to install (installed " + U.installed + ")");
        var steps = TV.FIRETV ? T("Open the Downloader app, type 9141513, then Install.")
            : TV.TOUCH ? T("Open aplsuite.com/download on this device and install the Android file. If Google Play Protect stops it, choose More details, then Install anyway: it is a false alarm we have reported to Google.")
            : T("Open the Downloader app, type 9141513, then Install. If Google Play Protect stops it, choose More details, then Install anyway: it is a false alarm we have reported to Google.");
        TV.alert({ title: T("Install the New APL TV App"), message: T("APL TV updates its pages by itself, but the app installed on this device is still {v}. The new one brings fixes for the sound, the picture and devices with little memory. Your playlists and settings stay.", { v: U.installed }) + "\n\n" + steps, buttons: [{ label: T("OK") }] });
    }
    function apkList() { return TV.FIRETV ? ["update-fire.json", "update-fire.sig"] : ["update.json", "update.sig"]; }
    function apkUpdate(manual) {
        // a manual check asks once (check() and TV.updater.check both come here: the .apk was downloaded twice at once)
        if (!TV.ANDROID || !apkOk() || Date.now() - apkAsked < (manual ? 15000 : 3 * 3600000)) return;
        apkAsked = Date.now();
        getRaw(apkList()[0]).then(function (j) { return Promise.all([j, getText(raw() + apkList()[1])]); }).then(function (r) {
            global.APLAndroid.apkFetch(r[0], r[1].trim());
        }).catch(function (e) { TV.log("apk update: " + e.message); });
    }
    function idleNow() {
        return TV.shell && TV.shell.current() === "home" && TV.topNav && TV.topNav() === TV.shell.screen &&
               !TV.osd.isOpen() && !TV.detail.isOpen() && !(TV.multiview && TV.multiview.isOpen()) && TV.player.state() === "NONE";
    }
    function onApk(a) {
        a = a || {};
        if (a.state === "error" || a.state === "failed") { TV.log("apk update: " + (a.error || a.state)); apkWaiting = false; return; }
        if (a.state === "installing" || a.state === "asking") { TV.log("apk update: " + a.state); return; }
        if (a.state === "permission") { askAllow(); return; }
        if (a.state !== "ready" || apkWaiting) return;
        TV.log("apk update " + a.version + " downloaded and checked");
        // without a click (Android 12+, its own last update): installed when you leave APL TV, never in front of you
        if (typeof global.APLAndroid.apkSilent === "function" && global.APLAndroid.apkSilent()) { apkOnLeave = a; TV.log("apk update " + a.version + ": installed when APL TV is left"); return; }
        apkWaiting = true;
        (function wait() {
            if (!idleNow()) { setTimeout(wait, 20000); return; }
            if (!global.APLAndroid.apkCanInstall()) { apkWaiting = false; apkPending = a; askAllow(a.version); return; }
            apkPending = null;
            /* Android 14 and later refuse to open an app from the background: after its update APL TV can't open again by
               itself (Updater.Replaced), so you are told before it closes */
            var noReopen = (parseInt((/Android (\d+)/.exec(navigator.userAgent) || [])[1], 10) || 0) >= 14;
            TV.toast(noReopen ? T("APL TV {v} is installing: open it again in a moment", { v: a.version }) : T("APL TV {v} is installing…", { v: a.version }));
            setTimeout(function () { global.APLAndroid.apkInstall(); }, noReopen ? 4000 : 1500);
        })();
    }
    function askAllow(v) {
        if (TV.pref("apkAllowAsked") === (v || "1") ) return;
        TV.setPref("apkAllowAsked", v || "1");
        TV.alert({ title: T("Let APL TV update itself"), message: T("Android asks once: allow APL TV to install its own updates. They are signed by APL TV, and then come by themselves, without going to GitHub."),
                   buttons: [{ label: T("Allow"), run: function () { global.APLAndroid.apkAllow(); } }, { label: T("Later") }] });
    }
    /* (2.0) Settings > Update Channel: looks at once in the other channel */
    function setChannel(ch) {
        ch = ch === "beta" ? "beta" : "stable";
        if (ch === (beta() ? "beta" : "stable")) return;
        TV.setPref("updateChannel", ch);
        if (ch === "stable" && U.fromBundle && U.channel === "beta") {
            try { global.localStorage.removeItem(U.KEY); } catch (e) {}
            leaving = left = true;
        }
        if (TV.PREVIEW && !TV.DESKTOP) return;
        check(true); serviceUpdate(true); apkUpdate(true);
    }
    function auto() { if (TV.pref("autoUpdate")) { check(false); serviceUpdate(false); apkUpdate(false); } }
    setTimeout(auto, 30000);
    setInterval(auto, 6 * 3600 * 1000);

    TV.updater = { check: function (manual) { var p = check(manual); serviceUpdate(!!manual); apkUpdate(!!manual); return p; }, reset: reset, service: serviceUpdate, onApk: onApk, apk: apkUpdate, running: function () { return U.running; },
                   // (2.0) LG: quitting APL TV with a new .ipk ready starts its install (true: give it a moment before closing)
                   ipkSwitch: ipkSwitch,
                   beforeExit: function () { return TV.WEBOS && ipkReady ? ipkInstall() : false; },
                   installed: function () { return U.installed; }, oldApp: oldApp, newerApp: newerApp, tellApp: tellApp, fromBundle: function () { return U.fromBundle; },
                   channel: function () { return beta() ? "beta" : "stable"; }, runsBeta: function () { return U.channel === "beta" && !left; }, setChannel: setChannel };
})(window);

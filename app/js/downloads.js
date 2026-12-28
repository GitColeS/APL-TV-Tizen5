/* ============================================================
   downloads.js (2.5): movies and episodes of YOUR OWN media server (Jellyfin, Emby, Plex: js/media.js) kept on this phone,
   tablet or computer, to watch without a network. Free for everybody.
   - Only from those servers: never from an IPTV playlist, a portal, Stremio or an addon (there is no button and no setting
     that says so). A server that forbids downloads to this user (Jellyfin's and Emby's Policy.EnableContentDownloading; Plex's
     refusal when the first one is asked, remembered) is obeyed: the button is not shown.
   - The original file is downloaded (no transcoding), with Range so that a cut goes on where it was, and checked by its size
     at the end. The native side does it and gives the files to the app (Android: android/.../Downloads.java, a foreground
     service; Windows, macOS, Linux: desktop/main.js; iPhone and iPad: the same calls APLAndroid.dl*, written in the iOS repo).
     This file only decides, asks and draws; it never makes a path: the native side makes it from the id.
   - A downloaded title plays from its file by itself (js/media.js resolve), with or without a network: resume point,
     subtitles downloaded beside the file (js/media.js textSubs, the subtitle menu of js/osd.js), next episode when it is here too.
     Without a network at the start, the page of Downloads opens first (js/app.js). What was watched offline is told to the
     server when the network is back (js/media.js report and played, with the place and, for Jellyfin, the day).
   - (3.8.1, #223) Where: the app's own folder, or one the person chooses (Android: the phone, a microSD card, a USB drive; a
     computer: any disk), where each video has its own name for a file manager and any other player. An iPhone shows them in its
     Files app. The poster and the subtitles stay in the app's folder.
   - Not on TVs and not in a browser: js/downloads.js is in tools/make-build.py PHONE_ONLY, so a Samsung or LG package and
     their updates do not hold it.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    var X = TV.media && TV.media.x;
    var STORE = "downloads", PEND = "dlPending", MOBILE = "dlMobile";
    var OK_EXT = ["mkv", "mp4", "m4v", "avi", "mov", "ts", "webm", "wmv", "mpg", "mpeg", "flv", "ogv", "3gp"];
    var GB = 1073741824, MB = 1048576, MARGIN = 150 * MB;

    /* ---------- the native side: the same calls everywhere ---------- */
    var A = global.APLAndroid, DK = global.APLDesktop, N = null;
    var picking = null;                     // Android's own window is open: its answer comes by js/android.js
    function ok(v) { return Promise.resolve(v); }
    function js(s, d) { try { return JSON.parse(s); } catch (e) { return d; } }
    // what the bridge answers: a string at once (Android), or a promise of it (iPhone and iPad: WKWebView's calls answer later)
    function pj(v, d) { return Promise.resolve(v).then(function (s) { return typeof s === "string" ? js(s, d) : (s === undefined || s === null ? d : s); }); }
    if (A && typeof A.dlStart === "function") N = {
        start: function (o) { return Promise.resolve(A.dlStart(JSON.stringify(o))); },
        pause: function (id) { A.dlPause(id); return ok(); },
        resume: function (id, url) { A.dlResume(id, url || ""); return ok(); },
        cancel: function (id) { A.dlCancel(id); return ok(); },
        remove: function (id) { A.dlRemove(id); return ok(); },
        list: function () { return pj(A.dlList(), []); },
        space: function () { return pj(A.dlSpace(), {}); },
        net: function () { return Promise.resolve(A.dlNet()).then(String); },
        mobile: function (on) { A.dlMobile(!!on); return ok(); },
        place: typeof A.dlPlace === "function" ? function () { return pj(A.dlPlace(), null); } : null,
        pick: function () { return new Promise(function (done) { if (picking) picking(null); picking = function (r) { picking = null; done(r); }; A.dlPick(); }); },
        inside: function () { return pj(A.dlInside(), null); },
        forget: function (id) { A.dlForget(id); return ok(); }
    };
    else if (TV.DESKTOP && DK && DK.dl) N = {
        start: function (o) { return DK.dl.start(o); },
        pause: function (id) { return DK.dl.pause(id); },
        resume: function (id, url) { return DK.dl.resume(id, url || ""); },
        cancel: function (id) { return DK.dl.cancel(id); },
        remove: function (id) { return DK.dl.remove(id); },
        list: function () { return DK.dl.list(); },
        space: function () { return DK.dl.space(); },
        net: function () { return ok(global.navigator.onLine === false ? "none" : "wifi"); },
        mobile: function () { return ok(); },
        place: DK.dl.place ? function () { return DK.dl.place(); } : null,
        pick: function () { return DK.dl.pick(); },
        inside: function () { return DK.dl.inside(); },
        forget: function (id) { return DK.dl.forget(id); }
    };

    /* a TV or a browser never offers it; a phone, a tablet and a computer do, when their native side is there */
    function can() { return !!N && !!X && !TV.TIZEN && !TV.WEBOS && !TV.WEB && (!!TV.PHONE || !!TV.DESKTOP || !!TV.IOS); }

    /* ---------- what is kept: one record a file, the native side knows the files ---------- */
    var recs = (function () { var s = TV.load(STORE, null); return s && Array.isArray(s.list) ? s.list : []; })();
    var live = {};                          // id -> { state, got, total, err, video, poster, subs } from the native side
    var pending = (function () { var p = TV.load(PEND, null); return p && typeof p === "object" ? p : {}; })();
    function save() { TV.save(STORE, { v: 1, list: recs }); }
    function byKey(k) { for (var i = 0; i < recs.length; i++) if (recs[i].key === k) return recs[i]; return null; }
    function byId(id) { for (var i = 0; i < recs.length; i++) if (recs[i].id === id) return recs[i]; return null; }
    function st(r) { return (live[r.id] && live[r.id].state) || (r.done ? "done" : "queued"); }
    function isDone(r) { return st(r) === "done"; }
    function hash(s) { var a = 5381, b = 52711, i; for (i = 0; i < s.length; i++) { var c = s.charCodeAt(i); a = ((a << 5) + a + c) | 0; b = ((b << 5) ^ b ^ c) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }
    function idOf(key) { return "d" + hash(key); }

    /* the address of a title of the media server: media:<source>:<jf|plex>:<id> (js/media.js); for Plex the id is the file's part */
    function parse(u) { var m = String(u || "").match(/^media:([^:]+):(jf|plex):(.+)$/); return m ? { src: m[1], kind: m[2], id: decodeURIComponent(m[3]) } : null; }
    function mediaUrl(it, ep) {
        if (ep) return parse(ep.url) ? ep.url : "";
        if (!it) return "";
        var vs = [it].concat(it.versions || []), i;
        for (i = 0; i < vs.length; i++) if (vs[i] && vs[i].kind !== "series" && parse(vs[i].url)) return vs[i].url;
        return "";
    }
    function sourceOf(key) { var p = parse(key), s = p && X.src0(p.src); return s && (s.type === "jellyfin" || s.type === "plex") ? s : null; }
    function seriesOwner(it) { var s = it && it.kind === "series" && it.src ? X.src0(it.src) : null; return s && (s.type === "jellyfin" || s.type === "plex") ? s : null; }

    /* ---------- sizes, said as a person says them ---------- */
    function fmt(b) {
        b = +b || 0;
        if (b >= GB) return T("{n} GB", { n: (b / GB).toLocaleString(TV.locale, { maximumFractionDigits: b >= 10 * GB ? 0 : 1 }) });
        return T("{n} MB", { n: Math.max(1, Math.round(b / MB)).toLocaleString(TV.locale) });
    }
    function pct(r) { var l = live[r.id] || {}, t = l.total || r.size || 0; return t > 0 ? Math.max(0, Math.min(100, Math.floor(100 * (l.got || 0) / t))) : 0; }

    /* ---------- the network ---------- */
    var netNow = "wifi";
    function online() { return global.navigator.onLine !== false && netNow !== "none"; }
    function readNet() { return N ? N.net().then(function (n) { netNow = n || "wifi"; return netNow; }, function () { return netNow; }) : ok(netNow); }

    /* ---------- what the server allows this user ---------- */
    var perm = {}, plexNo = TV.load("dlPlexNo", {}) || {};
    function askPolicy(src) {
        if (src.type === "plex") return ok(!plexNo[src.id]);
        return X.jfGet(src, "/Users/" + encodeURIComponent(src.userId || "")).then(function (u) { return !(u && u.Policy && u.Policy.EnableContentDownloading === false); });
    }
    /* true: allowed; false: forbidden; undefined: not known yet (no button) */
    function allowed(src, again) {
        var p = perm[src.id];
        if (src.type === "plex" && plexNo[src.id]) return false;
        if (p && Date.now() - p.at < 1800000) return p.ok;
        if (!p || !p.asking) {
            perm[src.id] = { ok: p ? p.ok : undefined, at: p ? p.at : 0, asking: true };
            askPolicy(src).then(function (v) { perm[src.id] = { ok: v, at: Date.now() }; if (again) again(); },
                function () { perm[src.id] = { ok: p ? p.ok : undefined, at: Date.now() - 1500000 }; });
        }
        return p ? p.ok : undefined;
    }

    /* ---------- the size of a file, and its kind (asked of the server, kept for the page) ---------- */
    var infos = {}, asking = {};
    function extOf(path, container) {
        var e = (String(path || "").match(/\.([a-z0-9]{2,4})$/i) || [])[1];
        e = e && e.toLowerCase();
        if (OK_EXT.indexOf(e) >= 0) return e;
        var c = String(container || "").toLowerCase().split(",")[0];
        c = c === "matroska" ? "mkv" : c === "mpegts" ? "ts" : c;
        return OK_EXT.indexOf(c) >= 0 ? c : "mkv";
    }
    // list: [{ key, rk }] -> the infos filled in
    function learn(src, list) {
        var todo = list.filter(function (x) { return !infos[x.key] && !asking[x.key]; });
        if (!todo.length) return ok();
        todo.forEach(function (x) { asking[x.key] = 1; });
        function done() { todo.forEach(function (x) { delete asking[x.key]; }); }
        if (src.type === "plex") {
            return todo.reduce(function (p, x) {
                return p.then(function () {
                    return X.plexGet(src, "/library/metadata/" + encodeURIComponent(x.rk), 8000).then(function (j) {
                        var m = j && j.MediaContainer && (j.MediaContainer.Metadata || [])[0], md = m && (m.Media || [])[0], pt = md && (md.Part || [])[0];
                        if (pt) infos[x.key] = { size: +pt.size || 0, ext: extOf(pt.file, pt.container || md.container) };
                    }).catch(function () {});
                });
            }, ok()).then(done, done);
        }
        var chunks = [], i;
        for (i = 0; i < todo.length; i += 40) chunks.push(todo.slice(i, i + 40));
        return chunks.reduce(function (p, c) {
            return p.then(function () {
                var ids = c.map(function (x) { return parse(x.key).id; });
                return X.jfGet(src, "/Users/" + src.userId + "/Items?" + X.qs({ Ids: ids.join(","), Fields: "MediaSources" }), 20000).then(function (j) {
                    ((j && j.Items) || []).forEach(function (m) {
                        var ms = (m.MediaSources || [])[0] || {}, k = "media:" + src.id + ":jf:" + m.Id;
                        infos[k] = { size: +ms.Size || 0, ext: extOf(ms.Path, ms.Container) };
                    });
                }).catch(function () {});
            });
        }, ok()).then(done, done);
    }

    /* ---------- the sentences ---------- */
    function errText(code) {
        return code === "space" ? T("There is no room left on this device. Free some space, then press Resume.")
            : code === "gone" ? T("This file is no longer on your server.")
            : code === "auth" ? T("Your sign-in to the server ended. Open the server in Settings and sign in again, then press Resume.")
            : code === "forbidden" ? T("Your server does not let you download.")
            : code === "size" ? T("The file did not come whole. Press Resume to try again.")
            : code === "wifi" ? T("Waiting for Wi-Fi.")
            : code === "away" ? T("The folder of the downloads is not there: plug in its card or its drive, or choose another folder.")
            : code === "lost" ? T("This file is no longer in the folder.")
            : code === "big" ? T("This card or this drive takes no file over 4 GB. Choose another folder, then press Resume.")
            : code === "net" ? T("The server stopped answering. Press Resume when it is back: it goes on where it stopped.")
            : T("The download stopped. Press Resume to try again.");
    }

    /* ---------- the files ---------- */
    function subName(s, i) { var l = String(s.lang || "xx").toLowerCase().replace(/[^a-z]/g, "").slice(0, 3) || "xx"; return "s" + i + "." + l + ".srt"; }
    function posterOf(it) { return (it && it.poster) || ""; }
    function snapItem(it) {
        var o = {}, k;
        ["id", "src", "name", "title", "year", "kind", "sid", "seriesId", "poster", "backdrop", "dur", "plot", "tmdb", "rating", "added", "cat"].forEach(function (f) { if (it[f] !== undefined && it[f] !== null) o[f] = it[f]; });
        o.url = it.url;
        return o;
    }
    function snapEp(ep) {
        var o = {};
        ["id", "season", "episode", "title", "url", "plot", "dur", "image"].forEach(function (f) { if (ep[f] !== undefined && ep[f] !== null) o[f] = ep[f]; });
        return o;
    }
    // a fresh address with the server's key (a key may have ended since): never kept
    function freshUrl(rec) {
        var src = X.src0(rec.src), p = parse(rec.key);
        if (!src || !p) return Promise.reject(new Error("no source"));
        if (p.kind === "plex") {
            return (src.base ? ok() : X.plexBase(src)).then(function () { return src.base + p.id + (p.id.indexOf("?") >= 0 ? "&" : "?") + "download=1&" + X.plexQ(src.token); });
        }
        return (src.token && src.base ? ok() : X.jfRelogin(src)).then(function () { return src.base + "/Items/" + encodeURIComponent(p.id) + "/Download?" + X.qs({ api_key: src.token }); });
    }
    function relogin(rec) {
        var src = X.src0(rec.src), p = parse(rec.key);
        if (!src) return Promise.reject(new Error("no source"));
        if (p && p.kind === "plex") return ok();
        return X.jfRelogin(src);
    }

    /* the name of the file in a folder the person chose: "Big Buck Bunny (2008)", "Sherlock Holmes S01E04 The Case…" (the native side
       takes out what a disk refuses) */
    function fileName(rec) {
        var e = rec.epSnap, s = rec.snap || {}, t = String((e && (s.title || s.name)) || rec.title || "").trim();
        function two(n) { return (n < 10 ? "0" : "") + n; }
        if (e) return t + " S" + two(+e.season || 0) + "E" + two(+e.episode || 0) + (e.title && !/^(?:episode|épisode)?\s*\d+$/i.test(e.title) && e.title !== t ? " " + e.title : "");
        return t + (rec.year ? " (" + rec.year + ")" : "");
    }

    /* ---------- before a download: a network, room, the mobile data question ---------- */
    function preflight(need) {
        return Promise.all([N.space().catch(function () { return {}; }), readNet()]).then(function (r) {
            var free = +(r[0] && r[0].free) || 0, net = r[1];
            if (net === "none" || !online()) { TV.toast(T("No network connection"), true); return false; }
            if (need && free && need + MARGIN > free) {
                TV.alert({ title: T("Not enough room"), message: T("This needs {need}, and {free} are free on this device.", { need: fmt(need), free: fmt(free) }) });
                return false;
            }
            if (net !== "mobile") return true;
            var m = TV.load(MOBILE, "ask");
            if (m === "yes") return true;
            if (m === "no") { TV.toast(T("Mobile data is off for downloads: it starts on Wi-Fi."), true); return true; }
            return new Promise(function (done) {
                TV.alert({ title: T("Download on mobile data?"), message: T("You are not on Wi-Fi. A film can take several GB of your mobile data."),
                    buttons: [{ label: T("Wi-Fi Only"), run: function () { TV.save(MOBILE, "no"); N.mobile(false); done(true); } },
                              { label: T("Use Mobile Data"), run: function () { TV.save(MOBILE, "yes"); N.mobile(true); done(true); } }], onCancel: function () { done(false); } });
            });
        });
    }

    /* ---------- start, pause, resume, cancel, remove ---------- */
    function refreshUi() { paintBound(); if (isOpen) draw(true); changed(); }
    var homeAt = 0;
    function changed() {
        var h = TV.views && TV.views.home;
        if (!h || Date.now() - homeAt < 4000) return;
        homeAt = Date.now();
        if (TV.shell && TV.shell.current && TV.shell.current() === "home" && !document.hidden && h.later) h.later(); else if (h.invalidate) h.invalidate();
    }
    function subsOf(it, ep, key) {
        if (!TV.media.textSubs) return Promise.resolve([]);
        return Promise.race([TV.media.textSubs({ url: key, item: it, ep: ep || null }), new Promise(function (r) { setTimeout(function () { r(null); }, 9000); })]).then(function (r) {
            return (r && r.subs ? r.subs : []).slice(0, 6);
        }, function () { return []; });
    }
    function start(it, ep, quiet) {
        var key = mediaUrl(it, ep), p = parse(key), src = sourceOf(key);
        if (!p || !src) return Promise.resolve(false);
        var have = byKey(key);
        if (have) { if (have.err || st(have) === "paused" || st(have) === "error") resume(have); return Promise.resolve(true); }
        var rk = p.kind === "plex" ? String(ep ? ep.id : it.sid || "") : p.id;
        return learn(src, [{ key: key, rk: rk }]).then(function () {
            var inf = infos[key] || {};
            return (quiet ? ok(true) : preflight(inf.size || 0)).then(function (go) {
                if (!go) return false;
                var rec = { id: idOf(key), key: key, src: src.id, kind: ep ? "episode" : "movie", item: it.id, title: it.title || it.name || "", year: it.year || 0, size: inf.size || 0, ext: inf.ext || "mkv",
                            dur: (ep ? ep.dur : it.dur) || 0, at: Date.now(), snap: snapItem(it), epSnap: ep ? snapEp(ep) : null, subs: [], poster: posterOf(it) };
                recs.push(rec); save();
                return subsOf(it, ep, key).then(function (subs) {
                    var extras = [];
                    if (rec.poster) extras.push({ name: "poster.jpg", url: rec.poster });
                    subs.forEach(function (s, i) { if (s.url) { var nm = subName(s, i); extras.push({ name: nm, url: s.url }); rec.subs.push({ file: nm, lang: s.lang || "", name: s.name || "" }); } });
                    return freshUrl(rec).then(function (url) {
                        return N.start({ id: rec.id, name: fileName(rec), url: url, ext: rec.ext, size: rec.size, extras: extras, mobile: TV.load(MOBILE, "ask") === "yes" });
                    });
                }).then(function (r) {
                    if (String(r) !== "ok") throw new Error("native: " + r);
                    live[rec.id] = { state: "queued", got: 0, total: rec.size };
                    save(); refreshUi();
                    if (!quiet) TV.toast(T("Downloading: {title}", { title: rec.title }), true);
                    return true;
                }).then(null, function (e) {                   // (3.8.1) the native side's own "no" too: it left a download that never moved
                    TV.log("downloads: " + (e && e.message));
                    recs = recs.filter(function (x) { return x !== rec; }); save();
                    if (e && e.message === "native: away") { TV.toast(errText("away"), true); return false; }
                    TV.toast(T("The download could not start. Is your server on?"), true);
                    return false;
                });
            });
        });
    }
    function pause(rec) { N.pause(rec.id); if (live[rec.id]) live[rec.id].state = "paused"; refreshUi(); }
    function resume(rec, auto) {
        return preflight(0).then(function (go) {
            if (!go) return;
            return freshUrl(rec).then(function (url) {
                rec.err = ""; if (!auto) rec.tries = 0; live[rec.id] = live[rec.id] || {}; live[rec.id].state = "queued"; live[rec.id].err = "";
                return N.resume(rec.id, url);
            }, function () { TV.toast(T("The download could not start. Is your server on?"), true); }).then(refreshUi);
        });
    }
    function drop(rec) { recs = recs.filter(function (x) { return x !== rec; }); delete live[rec.id]; save(); }
    function cancel(rec) { N.cancel(rec.id); drop(rec); refreshUi(); }
    function remove(rec) { N.remove(rec.id); drop(rec); refreshUi(); }

    /* what the native side tells: { id, state, got, total, err } */
    var paintAt = 0;
    function onNative(ev) {
        if (typeof ev === "string") ev = js(ev, null);
        if (!ev || !ev.id) return;
        var rec = byId(ev.id), l = live[ev.id] = live[ev.id] || {}, was = l.state;
        ["state", "got", "total", "err", "video", "poster", "dir"].forEach(function (k) { if (ev[k] !== undefined) l[k] = ev[k]; });
        if (!rec) { if (ev.state === "done" || ev.state === "paused" || ev.state === "error") N.remove(ev.id); return; }
        // the folder chosen, looked at again: its card is back, or taken out, or the file was moved
        if (ev.state === "done" && (was === "done" || rec.err === "lost")) { rec.done = true; rec.err = ""; save(); refreshUi(); return; }
        if (ev.state === "error" && ev.err === "lost") { rec.err = "lost"; rec.done = false; save(); refreshUi(); return; }
        if (ev.state === "done" && !rec.done) { rec.done = true; rec.size = l.total || rec.size; rec.err = ""; save(); TV.toast(T("Downloaded: {title}", { title: rec.title }), true); refreshUi(); flushSoon(); return; }
        if (ev.state === "error") {
            rec.err = ev.err || "other";
            // the key ended: signed in again and tried once more, by itself
            if (rec.err === "auth" && (rec.tries || 0) < 1) { rec.tries = 1; relogin(rec).then(function () { return resume(rec, true); }, function () {}); return; }
            if (rec.err === "forbidden") { var s = X.src0(rec.src); if (s && s.type === "plex") { plexNo[s.id] = 1; TV.save("dlPlexNo", plexNo); } else if (s) perm[s.id] = { ok: false, at: Date.now() }; }
            if (was !== "error") { TV.toast(errText(rec.err), true); }
            save(); refreshUi(); return;
        }
        if (ev.state !== was || Date.now() - paintAt > 900) { paintAt = Date.now(); refreshUi(); }
    }

    /* ---------- the buttons on a title's page (js/detail.js) ---------- */
    var bound = [], seasonFns = {};
    function bar(rec) { var s = st(rec); return s === "downloading" || s === "paused" || s === "queued" ? "<i class='dlb__bar'><b style='width:" + pct(rec) + "%'></b></i>" : ""; }
    function labelOf(rec, size) {
        if (!rec) return T("Download") + (size ? " · " + fmt(size) : "");
        var s = st(rec);
        if (s === "done") return T("Downloaded") + " · " + fmt(rec.size || (live[rec.id] || {}).total);
        if (s === "error") return T("Download stopped") + " · " + pct(rec) + "%";
        if (s === "paused") return T("Paused") + " · " + pct(rec) + "%";
        if (s === "queued") return T("Waiting") + "…";
        return T("Downloading") + " · " + pct(rec) + "%";
    }
    function menuFor(rec, again) {
        var s = st(rec), items = [];
        if (s === "done") {
            items.push({ label: T("Play"), icon: "play", run: function () { playRec(rec); } });
            items.push({ label: T("Remove Download"), sub: fmt(rec.size), icon: "trash", danger: true, run: function () { remove(rec); if (again) again(); } });
        } else {
            if (s === "paused" || s === "error") items.push({ label: T("Resume"), sub: rec.err ? errText(rec.err) : "", icon: "play", run: function () { resume(rec); } });
            else items.push({ label: T("Pause"), icon: "pause", run: function () { pause(rec); } });
            items.push({ label: T("Cancel Download"), icon: "close", danger: true, run: function () { cancel(rec); if (again) again(); } });
        }
        TV.menu(rec.title + (rec.kind === "episode" && rec.epSnap ? " · " + T("S{s} E{e}", { s: rec.epSnap.season, e: rec.epSnap.episode }) : ""), items);
    }
    /* a movie's page: add(cls, html, act) is detail.js's; again() draws the page again (the permission came) */
    function offerMovie(it, add, again) {
        if (!can() || it.kind === "series") return;
        var key = mediaUrl(it), src = key && sourceOf(key);
        if (!src) return;
        var okk = allowed(src, again);
        if (okk !== true) return;
        var rec = byKey(key), p = parse(key);
        // the size is asked once; the page is drawn again only when it comes (never in a loop)
        if (!rec && !infos[key] && !asking[key]) learn(src, [{ key: key, rk: p.kind === "plex" ? String(it.sid || "") : p.id }]).then(function () { if (infos[key] && again) again(); });
        var size = rec ? 0 : (infos[key] || {}).size;
        add("btn--dl", TV.icon("download", 28) + "<span class='dlb' data-dlk='" + esc(key) + "'><span class='dlb__t'>" + esc(labelOf(rec, size)) + "</span>" + (rec ? bar(rec) : "") + "</span>", function () {
            var r = byKey(key);
            if (!r) { start(it, null).then(function () { if (again) again(); }); return; }
            menuFor(r, again);
        });
    }
    /* a series' page: the season shown, in one press (one file after the other, in order) */
    function offerSeason(it, k, eps, add, again) {
        if (!can() || !eps || !eps.length) return;
        var src = seriesOwner(it);
        if (!src) return;
        if (allowed(src, again) !== true) return;
        var mine = eps.filter(function (e) { return parse(e.url); }), n = mine.length;
        if (!n) return;
        var have = mine.filter(function (e) { return byKey(e.url); }), done = have.filter(function (e) { return isDone(byKey(e.url)); });
        var keys = mine.map(function (e) { return e.url; }), p0 = parse(keys[0]);
        var unknown = mine.filter(function (e) { return !infos[e.url] && !asking[e.url]; });
        if (unknown.length) learn(src, unknown.map(function (e) { return { key: e.url, rk: p0.kind === "plex" ? String(e.id) : parse(e.url).id }; })).then(function () {
            if (again && keys.some(function (x) { return infos[x]; }) && !have.length) again();
        });
        var total = 0, sizes = 0;
        keys.forEach(function (x) { if (infos[x] && !byKey(x)) { total += infos[x].size; sizes++; } });
        // short, and as wide at 0 of 3 as at 3 of 3: "Season 1 · 23 MB", then "Season 1 · 2/3" (a thin line inside shows how far)
        function labelNow() {
            var h = mine.filter(function (e) { return byKey(e.url); }), d = h.filter(function (e) { return isDone(byKey(e.url)); });
            return T("Season {n}", { n: k }) + " · " + (!h.length ? (sizes === n && total ? fmt(total) : "0/" + n) : d.length + "/" + n);
        }
        var label = labelNow();
        seasonFns[it.id + "|" + k] = labelNow;
        add("btn--dl", TV.icon("download", 28) + "<span class='dlb dlb--season' data-dls='" + esc(it.id + "|" + k) + "'><span class='dlb__t'>" + esc(label) + "</span></span>", function () {
            var left = mine.filter(function (e) { return !byKey(e.url); });
            var items = [];
            if (left.length) items.push({ label: have.length ? T("Download the {n} Others", { n: left.length }) : T("Download the Whole Season"), sub: n + " · " + (total ? fmt(total) : ""), icon: "download", run: function () { season(it, left, again); } });
            if (have.some(function (e) { var r = byKey(e.url); return r && st(r) !== "done"; })) items.push({ label: T("Pause the Season"), icon: "pause", run: function () { have.forEach(function (e) { var r = byKey(e.url); if (r && (st(r) === "downloading" || st(r) === "queued")) pause(r); }); if (again) again(); } });
            if (have.some(function (e) { var r = byKey(e.url); return r && (st(r) === "paused" || st(r) === "error"); })) items.push({ label: T("Resume the Season"), icon: "play", run: function () { have.forEach(function (e) { var r = byKey(e.url); if (r && (st(r) === "paused" || st(r) === "error")) resume(r); }); } });
            if (have.length) items.push({ label: T("Remove the Season's Downloads"), icon: "trash", danger: true, run: function () { have.forEach(function (e) { var r = byKey(e.url); if (r) remove(r); }); if (again) again(); } });
            if (items.length === 1 && left.length) { items[0].run(); return; }
            TV.menu(T("Season {n}", { n: k }), items);
        });
    }
    function season(it, eps, again) {
        var total = 0;
        eps.forEach(function (e) { if (infos[e.url]) total += infos[e.url].size; });
        preflight(total).then(function (go) {
            if (!go) return;
            TV.toast(eps.length === 1 ? T("Downloading 1 episode") : T("Downloading {n} episodes, one after the other", { n: eps.length }), true);
            // in order: the native side takes them one at a time, as they come
            return eps.reduce(function (p, e) { return p.then(function () { return start(it, e, true); }); }, ok()).then(function () { if (again) again(); });
        });
    }
    /* the menu of an episode (held OK): its own lines */
    function epItems(it, ep, again) {
        if (!can() || !ep || !seriesOwner(it) || !parse(ep.url)) return [];
        var src = seriesOwner(it);
        if (allowed(src, again) !== true) return [];
        var rec = byKey(ep.url), size = (infos[ep.url] || {}).size, s = rec ? st(rec) : "";
        if (!rec) return [{ label: T("Download"), sub: size ? fmt(size) : "", icon: "download", run: function () { start(it, ep).then(function () { if (again) again(); }); } }];
        if (s === "done") return [{ label: T("Remove Download"), sub: fmt(rec.size), icon: "trash", run: function () { remove(rec); if (again) again(); } }];
        return [s === "paused" || s === "error" ? { label: T("Resume Download"), sub: pct(rec) + "%", icon: "play", run: function () { resume(rec); } } : { label: T("Pause Download"), sub: pct(rec) + "%", icon: "pause", run: function () { pause(rec); } },
                { label: T("Cancel Download"), icon: "close", run: function () { cancel(rec); if (again) again(); } }];
    }
    /* a small mark on an episode's card: downloaded, or how far */
    function epMark(ep) {
        var rec = ep && ep.url && byKey(ep.url);
        if (!rec || !can()) return "";
        var s = st(rec);
        return s === "done" ? TV.icon("download", 18) : pct(rec) + "%";
    }
    function paintBound() {
        var sn = document.querySelectorAll(".dlb--season[data-dls]"), j;
        for (j = 0; j < sn.length; j++) { var fn = seasonFns[sn[j].getAttribute("data-dls")], tt = sn[j].querySelector(".dlb__t"); if (fn && tt) tt.textContent = fn(); }
        var nodes = document.querySelectorAll(".dlb[data-dlk]"), i;
        for (i = 0; i < nodes.length; i++) {
            var key = nodes[i].getAttribute("data-dlk"), rec = byKey(key), t = nodes[i].querySelector(".dlb__t");
            if (t) t.textContent = labelOf(rec, rec ? 0 : (infos[key] || {}).size);
            var b = nodes[i].querySelector(".dlb__bar");
            if (rec && !b && bar(rec)) nodes[i].insertAdjacentHTML("beforeend", bar(rec));
            else if (b && rec && st(rec) !== "downloading" && st(rec) !== "paused" && st(rec) !== "queued") b.parentNode.removeChild(b);
            else if (b && rec) b.firstChild.style.width = pct(rec) + "%";
        }
    }

    /* ---------- playing from the file ---------- */
    var readyP = null;
    function local(url) {
        var rec = byKey(url);
        if (!rec || !rec.done) return null;
        return (readyP || ok()).then(function () { var l = live[rec.id]; return l && l.state === "done" && l.video ? l.video : ""; });
    }
    function localSubs(v) {
        var rec = v && byKey(String(v.url || ""));
        if (!rec || !rec.done || !rec.subs || !rec.subs.length) return null;
        return (readyP || ok()).then(function () {
            var l = live[rec.id];
            if (!l || !l.dir) return null;
            return { subs: rec.subs.map(function (s) { return { id: "dl:" + s.file, lang: s.lang, name: s.name, forced: false, url: l.dir + s.file }; }), pics: 0 };
        });
    }
    // the subtitle menu of the player (js/osd.js): the text ones downloaded beside the file
    function subItems(vod, use) {
        var rec = vod && byKey(String(vod.url || ""));
        if (!rec || !rec.done || !rec.subs || !rec.subs.length || !live[rec.id] || !live[rec.id].dir) return [];
        var dir = live[rec.id].dir;
        return rec.subs.map(function (s) {
            return { label: s.name || s.lang || T("Subtitles"), sub: T("Downloaded"), run: function () { use({ id: "dl:" + s.file, url: dir + s.file, name: s.name || s.lang || "", exact: true, from: T("Downloaded") }); } };
        });
    }
    function liveItem(rec) {
        try {
            var c = D.catalog(), kind = rec.kind === "movie" ? "movies" : "series", x = c && c[kind] && c[kind].byId && c[kind].byId.get(rec.item);
            return x || null;
        } catch (e) { return null; }
    }
    function epLabel(e) { return T("S{s} E{e}", { s: e.season, e: e.episode }) + (e.title ? " · " + e.title : ""); }
    function playRec(rec, start0) {
        var item = liveItem(rec) || rec.snap, title = item.title || item.name || rec.title;
        if (rec.kind === "movie") {
            var r = D.resumeOf(item.id), at = start0 !== undefined ? start0 : (r && !r.done && r.pos > D.BEGUN ? r.pos : 0);
            TV.osd.vod({ url: rec.key, item: item, title: title, sub: item.year ? String(item.year) : "", resumeKey: item.id, start: at, onClose: function () { if (isOpen) draw(true); } });
            return;
        }
        var all = recs.filter(function (x) { return x.kind === "episode" && x.item === rec.item && x.done && x.epSnap; })
            .sort(function (a, b) { return (a.epSnap.season - b.epSnap.season) || (a.epSnap.episode - b.epSnap.episode); });
        var i = all.indexOf(rec), nx = all[i + 1], pv = all[i - 1], ep = rec.epSnap, key = item.id + "|" + ep.id, rr = D.resumeOf(key);
        var at2 = start0 !== undefined ? start0 : (rr && !rr.done && rr.pos > D.BEGUN ? rr.pos : 0);
        TV.osd.vod({ url: rec.key, item: item, ep: ep, title: title, sub: epLabel(ep), resumeKey: key, start: at2,
            next: nx ? { ep: nx.epSnap, label: epLabel(nx.epSnap) } : null, prev: pv ? { ep: pv.epSnap, label: epLabel(pv.epSnap) } : null,
            onEpisode: function (e) { var t = recs.filter(function (x) { return x.item === rec.item && x.epSnap && x.epSnap.id === e.id; })[0]; if (t) playRec(t, 0); },
            onClose: function () { if (isOpen) draw(true); } });
    }

    /* ---------- what was watched without a network, told when it is back ---------- */
    var origReport = null, flushing = false;
    function hold(rec, event, pos, v) {
        var p = pending[rec.key] || { key: rec.key, at: 0, pos: 0 };
        if (event === "start" && pending[rec.key]) return;
        p.pos = Math.max(0, Math.round(pos || 0)); p.at = Date.now(); p.dur = rec.dur || 0; p.done = !!(v && v.ended) || (rec.dur > 0 && pos >= rec.dur * 0.94);
        p.sid = rec.kind === "movie" ? (rec.snap && rec.snap.sid) : null; p.ep = rec.epSnap ? { id: rec.epSnap.id, dur: rec.epSnap.dur || 0 } : null;
        pending[rec.key] = p; TV.save(PEND, pending);
    }
    function markPlayed(rec, p) {
        var src = X.src0(rec.src);
        if (!src) return ok(false);
        var item = { src: rec.src, sid: rec.snap && rec.snap.sid }, eps = rec.epSnap ? [{ id: rec.epSnap.id }] : null;
        if (src.type === "jellyfin" && src.token && src.base && src.userId) {
            var id = parse(rec.key).id, when = new Date(p.at).toISOString();
            return TV.http(src.base + "/Users/" + src.userId + "/PlayedItems/" + encodeURIComponent(id) + "?" + X.qs({ DatePlayed: when }), { method: "POST", headers: X.jfAuth(src, src.token), timeout: 10000 })
                .then(function (r) { return r.status >= 200 && r.status < 300; }, function () { return false; });
        }
        return TV.media.played(item, eps, true);
    }
    function flush() {
        if (flushing || !origReport || !online()) return;
        var keys = Object.keys(pending);
        if (!keys.length) return;
        flushing = true;
        keys.reduce(function (pr, key) {
            return pr.then(function () {
                var p = pending[key], rec = byKey(key);
                if (!rec) { delete pending[key]; return; }
                var vlike = { url: key, ended: p.done, item: { sid: p.sid, dur: p.dur }, ep: p.ep };
                return origReport(key, "start", p.pos, vlike).then(function (okk) {
                    if (!okk) return;
                    return origReport(key, "stop", p.done && p.dur ? p.dur : p.pos, vlike).then(function () { return p.done ? markPlayed(rec, p) : true; }).then(function () { delete pending[key]; TV.log("downloads: " + rec.title + " told to the server (" + p.pos + " s)"); });
                });
            });
        }, ok()).then(function () { flushing = false; TV.save(PEND, pending); }, function () { flushing = false; });
    }
    var flushTimer = 0;
    function flushSoon() { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 3000); }
    function wrapReport() {
        if (!TV.media || !TV.media.report || origReport) return;
        origReport = TV.media.report;
        TV.media.report = function (url, event, pos, v) {
            var rec = byKey(String(url || ""));
            if (!rec || !rec.done) return origReport.apply(this, arguments);
            if (!online()) { hold(rec, event, pos, v); return Promise.resolve(false); }
            return origReport.apply(this, arguments).then(function (okk) { if (!okk) hold(rec, event, pos, v); else if (Object.keys(pending).length) flushSoon(); return okk; });
        };
    }

    /* ---------- limits of the title itself: a kids profile, hidden titles ---------- */
    function visible(rec) {
        try {
            var x = liveItem(rec);
            if (TV.profiles.isKid()) return !!x && !D.isHidden(x);
            return !x || !D.isHidden(x);
        } catch (e) { return !TV.profiles.isKid(); }
    }
    function doneList() { return recs.filter(function (r) { return r.done && isDone(r) && visible(r); }); }

    /* ---------- the page of Downloads ---------- */
    var root, headEl, spaceEl, meterEl, chipsEl, gridClip, emptyEl, grid, chips = [], zone = "grid", isOpen = false, groups = [], free = 0, totalSpace = 0, cur = null;
    function groupsNow() {
        var out = [], bySeries = {}, list = recs.filter(visible).slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
        list.forEach(function (r) {
            if (r.kind === "movie") { out.push({ id: "dl:" + r.id, kind: "movie", title: r.title, year: r.year, poster: r.poster, recs: [r], at: r.at }); return; }
            var g = bySeries[r.item];
            if (!g) { g = bySeries[r.item] = { id: "dl:s:" + r.item, kind: "series", title: (r.snap && (r.snap.title || r.snap.name)) || r.title, year: (r.snap && r.snap.year) || 0, poster: r.poster, recs: [], at: r.at }; out.push(g); }
            g.recs.push(r);
        });
        return out;
    }
    function localPoster(g) { var r = g.recs[0], l = live[r.id]; return (l && l.poster) || ""; }
    function gstate(g) {
        var done = g.recs.filter(function (r) { return st(r) === "done"; }).length, bad = g.recs.filter(function (r) { return st(r) === "error"; }).length, n = g.recs.length;
        var run = g.recs.filter(function (r) { var s = st(r); return s === "downloading" || s === "queued"; })[0];
        return { done: done, n: n, bad: bad, run: run, size: g.recs.reduce(function (a, r) { return a + (r.size || (live[r.id] || {}).total || 0); }, 0) };
    }
    // its folder's card or drive is not there: it plays from the server meanwhile
    function away(r) { return st(r) === "done" && (live[r.id] || {}).err === "away"; }
    function subOf(g) {
        var s = gstate(g);
        if (g.kind === "movie") {
            var r = g.recs[0], ss = st(r);
            return ss === "done" ? (away(r) ? T("Not connected") : fmt(r.size)) : ss === "error" ? (r.err === "lost" ? T("No longer there") : T("Download stopped")) : ss === "paused" ? T("Paused") + " · " + pct(r) + "%" : ss === "queued" ? T("Waiting") + "…" : pct(r) + "%";
        }
        var base = s.n === 1 ? T("1 episode") : T("{n} episodes", { n: s.n });
        return s.done === s.n ? base + " · " + (g.recs.some(away) ? T("Not connected") : fmt(s.size)) : s.run ? base + " · " + pct(s.run) + "%" : s.bad ? base + " · " + T("Download stopped") : base;
    }
    function makeCard(g) {
        var c = el("div", "card card--poster dlc"), art = el("div", "card__art"), s = gstate(g);
        art.appendChild(el("div", "card__fallback", esc(g.title)));
        var url = localPoster(g) || g.poster;
        if (url) { var im = new Image(); im.onload = function () { var fb = art.querySelector(".card__fallback"); im.className = "card__img"; art.insertBefore(im, art.firstChild); if (fb) fb.style.display = "none"; }; im.src = url; }
        var live1 = g.kind === "movie" ? g.recs[0] : s.run;
        if (live1 && st(live1) !== "done") art.appendChild(el("div", "card__bar", "<i style='width:" + pct(live1) + "%'></i>"));
        else if (s.done === s.n) art.appendChild(el("div", "dlc__ok", TV.icon("download", 18)));
        c.appendChild(art);
        c.appendChild(el("div", "card__cap", esc(g.title)));
        c.appendChild(el("div", "card__sub", esc(subOf(g))));
        c._g = g;
        return c;
    }
    function build() {
        root = TV.$("dlpage");
        if (!root) { root = el("section", "dlp"); root.id = "dlpage"; document.body.appendChild(root); if (TV.motionWatch) TV.motionWatch(root); }
        root.innerHTML = "";
        headEl = el("div", "dlp__head");
        headEl.appendChild(el("div", "dlp__title", esc(T("Downloads"))));
        spaceEl = el("div", "dlp__space");
        meterEl = el("div", "dlp__meter", "<i></i>");
        headEl.appendChild(spaceEl); headEl.appendChild(meterEl);
        chipsEl = el("div", "dlp__chips");
        gridClip = el("div", "vod__grid dlp__grid");
        emptyEl = el("div", "dlp__empty");
        root.appendChild(headEl); root.appendChild(chipsEl); root.appendChild(emptyEl); root.appendChild(gridClip);
        grid = new TV.Grid({ clip: gridClip, cols: 7, cw: 256, ch: 444, viewH: 760, make: makeCard, onFocus: function () {} });
    }
    /* where the next downloads go (the native side keeps it) */
    var place = null;
    function readPlace() { return N.place ? N.place().then(function (p) { place = p && typeof p === "object" && p.name !== undefined ? p : null; }, function () {}) : ok(); }
    function choosePlace() {
        function told(p) {
            if (!p) return;
            if (p.error) { TV.toast(p.error === "write" ? T("APL TV can't write in this folder. Choose another one.") : T("This folder could not be opened."), true); return; }
            place = p; draw(true);
        }
        TV.menu(T("Folder of the Next Downloads"), [
            { label: T("In APL TV"), sub: T("Removed with the app"), icon: "download", check: !(place && place.name), run: function () { N.inside().then(told, function () {}); } },
            { label: T("Choose a Folder…"), sub: (place && place.name) || (TV.DESKTOP ? "" : T("This device, a memory card or a USB drive")), icon: "folder", check: !!(place && place.name), run: function () { N.pick().then(told, function () {}); } }]);
    }
    function chipsNow() {
        var list = [], watched = recs.filter(function (r) { return r.done && watchedRec(r); }).length;
        if (watched) list.push({ label: T("Remove What I Watched") + " (" + watched + ")", icon: "eyeCheck", run: removeWatched });
        if (place) list.push({ label: T("Folder") + " · " + (place.name || T("In APL TV")), icon: "folder", run: choosePlace });
        if (TV.PHONE || TV.IOS) {
            var m = TV.load(MOBILE, "ask");
            list.push({ label: m === "yes" ? T("Mobile Data: Allowed") : T("Wi-Fi Only"), icon: m === "yes" ? "wifi" : "wifiOff", run: function () { var v = TV.load(MOBILE, "ask") === "yes" ? "no" : "yes"; TV.save(MOBILE, v); N.mobile(v === "yes"); draw(true); } });
        }
        return list;
    }
    function drawChips() {
        var list = chipsNow();
        chipsEl.innerHTML = ""; chips = [];
        list.forEach(function (c, i) { var e = el("div", "chip", TV.icon(c.icon, 24) + "&nbsp;&nbsp;" + esc(c.label)); e._run = c.run; chipsEl.appendChild(e); chips.push(e); });
        chipsEl.style.display = list.length ? "" : "none";
        root.classList.toggle("has-chips", list.length > 0);
        if (!chips.length && zone === "chips") zone = "grid";
        paintChips();
    }
    var chipAt = 0;
    function paintChips() { chips.forEach(function (e, i) { if (zone === "chips" && i === chipAt) TV.grow(e); e.classList.toggle("is-focused", zone === "chips" && i === chipAt); }); }
    function drawSpace() {
        N.space().then(function (r) {
            free = +(r && r.free) || 0; totalSpace = +(r && r.total) || 0;
            var used = recs.reduce(function (a, x) { var l = live[x.id] || {}; return a + (x.done ? (x.size || l.total || 0) : (l.got || 0)); }, 0);
            if (!root) return;
            spaceEl.textContent = (used ? T("{used} used by downloads", { used: fmt(used) }) : T("Nothing downloaded yet")) + (free ? " · " + T("{free} free", { free: fmt(free) }) : "");
            meterEl.firstChild.style.width = (totalSpace && used ? Math.max(2, Math.min(100, Math.round(100 * used / totalSpace))) : 0) + "%";
        }, function () {});
    }
    function draw(same) {
        if (!isOpen || !root) return;
        groups = groupsNow();
        if (TV.vodFit && TV.vodFit(grid, gridClip)) same = false;
        if (same && grid.items.length) grid.update(groups); else grid.set(groups, 0);
        emptyEl.style.display = groups.length ? "none" : "";
        emptyEl.innerHTML = groups.length ? "" : "<div class='dlp__none'>" + esc(T("Nothing downloaded yet.")) + "</div><div class='dlp__hint'>" + esc(T("Open a movie or an episode of your Jellyfin, Emby or Plex server, then press Download. It plays here without a network.")) + "</div>";
        if (same) groups.forEach(function (g, i) { if (grid.cardAt(i)) grid.refreshCard(i); });
        drawChips(); drawSpace();
        if (!groups.length && zone === "grid") zone = chips.length ? "chips" : "grid";
        grid.setActive(zone === "grid" && groups.length > 0);
    }
    function open(o) {
        if (!can()) return;
        if (!root) build();
        o = o || {};
        isOpen = true; zone = "grid"; chipAt = 0; cur = o;
        root.classList.add("is-open");
        TV.pushNav(screen);
        draw(false);
        readNet().then(function () { flush(); });
        readPlace().then(function () { if (isOpen) draw(true); });
        // a card put back since, a file moved in its folder: asked again
        if (N.place) N.list().then(function (l) {
            (l || []).forEach(function (n) { var x = live[n.id]; if (x && byId(n.id) && (x.err !== (n.err || "") || x.video !== (n.video || ""))) onNative(n); });
        }, function () {});
    }
    function close() {
        if (!isOpen) return;
        isOpen = false;
        root.classList.remove("is-open");
        TV.popNav(screen);
        grid.set([], 0);
        var cb = cur && cur.onClose; cur = null;
        if (cb) cb();
    }
    function watchedRec(r) {
        try {
            var item = liveItem(r) || r.snap;
            return r.kind === "movie" ? D.watched(item) : D.watched(item, r.epSnap);
        } catch (e) { return false; }
    }
    function removeWatched() {
        var list = recs.filter(function (r) { return r.done && watchedRec(r); });
        if (!list.length) return;
        TV.alert({ title: T("Remove What I Watched"), message: T("{n} watched downloads will be removed from this device. They stay on your server.", { n: list.length }),
            buttons: [{ label: T("Cancel") }, { label: T("Remove"), danger: true, run: function () { list.forEach(function (r) { N.remove(r.id); drop(r); }); refreshUi(); } }] });
    }
    // OK on a card: a movie plays (or its menu), a series opens its episodes
    function act(g) {
        if (!g) return;
        if (g.kind === "movie") { var r = g.recs[0]; if (st(r) === "done") playRec(r); else menuFor(r, function () { draw(true); }); return; }
        episodes(g);
    }
    function episodes(g) {
        var list = g.recs.slice().sort(function (a, b) { var x = a.epSnap || {}, y = b.epSnap || {}; return ((x.season || 0) - (y.season || 0)) || ((x.episode || 0) - (y.episode || 0)); });
        TV.menu(g.title, function () {
            return list.filter(function (r) { return byId(r.id); }).map(function (r) {
                var s = st(r), e = r.epSnap || {};
                return { label: epLabel(e), sub: s === "done" ? fmt(r.size) : s === "error" ? T("Download stopped") : s === "paused" ? T("Paused") + " · " + pct(r) + "%" : s === "queued" ? T("Waiting") + "…" : pct(r) + "%", icon: s === "done" ? "play" : "download",
                    run: function () { if (s === "done") playRec(r); else menuFor(r, function () { draw(true); }); } };
            }).concat([{ label: T("Remove the Whole Series"), icon: "trash", danger: true, run: function () { g.recs.slice().forEach(function (r) { N.remove(r.id); drop(r); }); refreshUi(); } }]);
        });
    }
    function more(g) {
        if (!g) return;
        if (g.kind === "movie") { menuFor(g.recs[0], function () { draw(true); }); return; }
        episodes(g);
    }
    var screen = {
        backPress: function () { close(); },
        pointAt: function (target) {
            if (!grid || !target) return false;
            for (var i = 0; i < chips.length; i++) if (chips[i].contains(target)) { zone = "chips"; chipAt = i; grid.setActive(false); paintChips(); return true; }
            if (!gridClip.contains(target)) return false;
            var at = -1, k;
            for (k in grid.cards) if (grid.cards[k] && grid.cards[k].contains(target)) { at = +k; break; }
            if (at < 0) return false;
            if (zone !== "grid") { zone = "grid"; grid.setActive(true); paintChips(); }
            if (at !== grid.index) grid.focus(at);
            return true;
        },
        key: function (code) {
            var K = TV.KEY;
            if (TV.isBack(code)) { if (zone === "grid" && grid.index >= grid.cols && !TV.NATIVE) { grid.focus(0); TV.sound.tick(); return; } close(); return; }
            if (zone === "chips") {
                if (code === K.LEFT || code === K.RIGHT) { var n = chipAt + (code === K.LEFT ? -1 : 1); if (n < 0 || n >= chips.length) { TV.sound.edge(); return; } chipAt = n; TV.sound.tick(); paintChips(); return; }
                if (code === K.DOWN) { if (!groups.length) { TV.sound.edge(); return; } zone = "grid"; TV.sound.tick(); grid.setActive(true); paintChips(); return; }
                TV.sound.edge(); return;
            }
            var dir = { 37: "left", 38: "up", 39: "right", 40: "down" }[code];
            if (!dir) return;
            if (!grid.move(dir)) { if (dir === "up" && chips.length) { zone = "chips"; TV.sound.tick(); grid.setActive(false); paintChips(); } else TV.sound.edge(); }
        },
        ok: function () { if (zone === "chips") { if (chips[chipAt]) chips[chipAt]._run(); return; } act(grid.current()); },
        canHold: function () { return zone === "grid" && !!grid.current(); },
        longOk: function () { more(grid.current()); }
    };

    /* ---------- Home, Settings, the start ---------- */
    function homeItems() { return groupsNow().filter(function (g) { return g.recs.some(function (r) { return st(r) === "done"; }); }).slice(0, 30); }
    function shown() { return can() && doneList().length > 0; }
    function row() {
        return { label: T("Downloads"), acc: "chevron", icon: "download", desc: T("Movies and episodes of your Jellyfin, Emby or Plex server kept on this device, to watch without a network.") + (A && A.dlFiles ? " " + T("The iPhone's Files app shows them too, in the APL TV folder.") : ""), run: function () { open(); } };
    }
    /* js/app.js, before the playlists load: no network and something downloaded: this page first, not an error */
    function atStart() {
        if (!can()) return Promise.resolve(false);
        return (readyP || ok()).then(readNet).then(function () { return !online() && doneList().length > 0; });
    }
    function activate(g) { if (g && g.recs) act(g); else if (g && g.id) act(groupsNow().filter(function (x) { return x.id === g.id; })[0]); }

    /* ---------- the start of the module ---------- */
    function init() {
        if (!can()) return;
        if (!A && DK && DK.dl && DK.dl.on) DK.dl.on(onNative);            // a computer: its events come from the app's main process
        wrapReport();
        readyP = N.list().then(function (list) {
            var seen = {};
            (list || []).forEach(function (n) {
                seen[n.id] = 1;
                var rec = byId(n.id);
                live[n.id] = { state: n.state, got: n.got || 0, total: n.total || 0, err: n.err || "", video: n.video || "", poster: n.poster || "", dir: n.dir || "" };
                if (!rec) { (n.out ? N.forget : N.remove)(n.id); delete live[n.id]; return; }          // (out: in the person's own folder, theirs to keep)
                if (n.state === "done") { rec.done = true; rec.size = n.total || rec.size; } else rec.done = false;
            });
            // a record the files of which are gone (the app's data cleared, a storage removed): forgotten
            recs = recs.filter(function (r) { return seen[r.id]; });
            save();
        }, function () {}).then(readNet).then(function () {
            if (!online()) return;
            flushSoon();
            // stopped by the system (the app closed, the time of a long transfer used up): goes on where it was, by itself
            recs.forEach(function (r) { var l = live[r.id]; if (!r.done && l && l.state === "paused" && l.err === "stopped") resume(r); });
        });
        global.addEventListener("online", function () {
            readNet().then(function () {
                flushSoon();
                // a download stopped by the lost network goes on by itself
                recs.forEach(function (r) { if (!r.done && st(r) === "error" && (r.err === "net" || r.err === "wifi")) resume(r); });
                if (isOpen) draw(true);
            });
        });
        global.addEventListener("offline", function () { netNow = "none"; if (isOpen) draw(true); });
        if (TV.turned) TV.turned(function () { if (isOpen && root) draw(false); });
    }

    TV.downloads = { can: can, init: init, onNative: onNative, placed: function (r) { if (picking) picking(r); }, fileName: fileName, offerMovie: offerMovie, offerSeason: offerSeason, epItems: epItems, epMark: epMark, local: local, localSubs: localSubs, subItems: subItems,
                     open: open, close: close, isOpen: function () { return isOpen; }, shown: shown, row: row, atStart: atStart, homeItems: homeItems, card: makeCard, activate: activate, offline: function () { return !online(); },
                     flush: flush, recs: function () { return recs.slice(); }, live: function () { return live; }, pendingTold: function () { return pending; }, start: start, preflight: preflight,
                     removeKey: function (k) { var r = byKey(k); if (r) remove(r); return !!r; } };
    init();
})(window);

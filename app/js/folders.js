/* ============================================================
   folders.js (3.1, #210): movies and series from a folder or a USB
   drive of this device, without a media server. A playlist type of its
   own ("folder"), where a disk can really be read: Windows, macOS and
   Linux (desktop/folders.js), Android TV, Fire TV and Android phones
   (Folders.java), and (3.6.2, #225) the USB drives of Samsung and LG TVs
   (app/service/service.js usbMake): these have no window to choose with,
   the drives plugged in and their top folders are listed here instead.

   - The folder is chosen in the system's own window. This page never gives
     nor knows where it is: a number for the folder, a number for each file.
   - What the files are comes from their names ("Name (2019)",
     "Name.2019.1080p...", "Show/Season 1/Show S01E02"), with the words
     js/debrid.js already knows; posters and descriptions come from TMDB by
     the title, as for any playlist.
   - Read again at each start and with Refresh: the same files as before,
     nothing is made again. The drive away: its titles stay, and say so when
     they are opened.
   - It all stays on this device: these playlists' numbers begin with "fold",
     and js/account.js keeps out of the account everything that has one.
   Free for everybody.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, D = TV.data, N = TV.debrid.names, V = "1";          // V: another way of reading the names: made again
    var DK = global.APLDesktop && global.APLDesktop.folders, A = !DK && TV.ANDROID && !TV.IOS && global.APLAndroid && global.APLAndroid.folderKey ? global.APLAndroid : null;
    var U = !DK && !A && !TV.WEB && (TV.TIZEN || TV.WEBOS) && TV.HELPED;             // a TV: its helper reads the drive

    function can() { return !!(DK || A || U); }
    function byId(id) { return D.sources().filter(function (s) { return s.id === id && s.type === "folder"; })[0]; }
    function own(x) { return !!x && /^fold[a-z0-9]{8,}$/.test(String(x.src || "")); }
    /* A title that may be said out of this device (a friend's screen, the account's Passport): TMDB's name for it. Never the
       file's own ("Birthday 2019"): "" then */
    function named(x) {
        if (!own(x)) return x ? x.title || x.name || "" : "";
        var m = null;
        try { m = TV.meta && TV.meta.known ? TV.meta.known(x) : null; } catch (e) {}
        return m && m.tmdbId ? m.title || "" : "";
    }
    /* js/core.js redact: what goes in the log, and from there in a report: neither the secret of these addresses, nor a folder's
       name (made again when the list of playlists changes) */
    var said = null;
    function hush(t) {
        if (said === null) { said = []; try { said = D.sources().filter(function (s) { return s.type === "folder" && String(s.name || "").length > 1; }).map(function (s) { return String(s.name); }); } catch (e) {} }
        if (t.indexOf("/folder/") >= 0) t = t.replace(/\/folder\/[0-9a-f]{32}/g, "/folder/***");
        said.forEach(function (n) { if (t.indexOf(n) >= 0) t = t.split(n).join("a folder"); });
        return t;
    }
    function inLog(x) { return own(x) ? "a video of a folder" : x ? x.title || x.name || "" : ""; }
    // an error that says what to do already (js/whyfailed.js); code: "away", "gone", "unknown", "none", "nopick"
    function error(code) {
        var e = new Error(code === "away" ? T("Plug the drive back in.") : code === "gone" ? T("This file is no longer in the folder.") : code === "none" ? T("No movie or series in this folder.")
            : code === "nopick" ? T("This device has no window to choose a folder.")
            : code === "nodrive" ? T("No USB drive found. Plug one into this screen, wait a few seconds, then try again.")
            : code === "old" ? T("This needs the newest APL TV on this screen. Update it, turn the screen off and on, then try again.") : T("Choose this folder again."));
        e.clear = true; e.folder = code;
        return e;
    }

    /* ---------- the device ---------- */
    /* A TV's helper keeps nothing: this page says again, after each of its starts, where a folder is ({ at: the drive's place,
       rel: the folder in it, mb: the drive's size, which finds it again in another port }), and gets its secret back */
    var places = {}, uKey = "", told = {};
    function placeOf(id) {
        if (!places[id]) D.sources().forEach(function (s) { if (s.type === "folder" && s.usb && s.folder) places[s.folder] = s.usb; });
        return places[id];
    }
    function uAsk(path, ms) {
        return TV.helper.ready().then(function () { return TV.http(TV.helper.base() + "/usb/" + path, { timeout: ms || 15000 }); }).then(function (r) {
            if (r.status === 404 || r.status === 405) throw error("old");
            if (r.status !== 200) throw new Error("helper " + r.status);
            var j = JSON.parse(r.text);
            if (!j.ok) throw error(j.why);
            return j;
        });
    }
    function uUse(u) {
        return uAsk("use?at=" + encodeURIComponent(u.at) + "&rel=" + encodeURIComponent(u.rel || "") + "&mb=" + (u.mb || 0)).then(function (j) {
            uKey = j.key; told[j.id] = j.key; places[j.id] = { at: u.at, rel: u.rel || "", mb: u.mb || j.mb || 0 };
            return j;
        });
    }
    // as on the drive's box: 1,000 GB for a TB
    function bytes(mb) {
        var gb = mb * 1.048576 / 1000;
        return !mb ? "" : gb >= 995 ? T("{n} TB", { n: (gb / 1000).toLocaleString(TV.locale, { maximumFractionDigits: 1 }) }) : T("{n} GB", { n: Math.max(1, Math.round(gb)) });
    }
    function uPick() {
        return uAsk("drives").then(function (j) {
            if (!j.drives.length) throw error("nodrive");
            return new Promise(function (ok, ko) {
                function name(i) { return T("USB Drive") + (j.drives.length > 1 ? " " + (i + 1) : ""); }
                function take(d, i, rel) {
                    uUse({ at: d.at, rel: rel, mb: d.mb }).then(function (x) { ok({ id: x.id, name: rel || name(i), label: rel ? "" : name(i), up: "", drive: rel ? 0 : 1, usb: places[x.id] }); }, ko);
                }
                function drive(d, i) {
                    uAsk("dirs?at=" + encodeURIComponent(d.at)).then(function (x) {
                        if (!x.dirs.length) { take(d, i, ""); return; }
                        TV.menu([name(i), bytes(d.mb)].filter(Boolean).join(" · "), [{ label: T("The Whole Drive"), icon: "folder", run: function () { take(d, i, ""); } }].concat(x.dirs.map(function (n) { return { label: n, icon: "folder", run: function () { take(d, i, n); } }; })));
                    }).then(null, ko);
                }
                if (j.drives.length === 1) drive(j.drives[0], 0);
                else TV.menu(T("USB Drive"), j.drives.map(function (d, i) { return { label: name(i), sub: bytes(d.mb), icon: "folder", run: function () { drive(d, i); } }; }));
            });
        });
    }
    var waiting = null;
    function pick() {
        if (DK) return DK.pick();
        if (U) return uPick();
        return new Promise(function (ok, ko) {
            if (!A || !A.folderCan()) { ko(error("nopick")); return; }
            if (waiting) waiting(null);
            waiting = function (r) { waiting = null; if (r && r.error) ko(error("nopick")); else ok(r && r.id ? r : null); };
            A.folderPick();
        });
    }
    // Android: what the system's window gave (js/android.js)
    function onNative(r) { if (waiting) waiting(r); }
    // the helper's address for these files, with the secret of this start: only this page has it
    function base() { return TV.helper.base() + "/folder/" + (DK ? DK.key() : U ? uKey : A.folderKey()) + "/"; }
    function ask(path, ms) {
        if (!can()) return Promise.reject(error("unknown"));
        if (!U) return askNow(path, ms);
        var id = path.slice(0, 12), u = placeOf(id);
        if (!u) return Promise.reject(error("unknown"));
        // (the helper started again since: it knows neither this folder nor the secret this page has)
        return (told[id] && told[id] === uKey ? askNow(path, ms).then(null, function (e) { if (e.folder !== "unknown" && e.message !== "helper 404") throw e; return uUse(u).then(function () { return askNow(path, ms); }); })
            : uUse(u).then(function () { return askNow(path, ms); }));
    }
    function askNow(path, ms) {
        return TV.helper.ready().then(function () { return TV.http(base() + path, { timeout: ms }); }).then(function (r) {
            if (r.status !== 200) throw new Error("helper " + r.status);
            var j = JSON.parse(r.text);
            if (!j.ok) throw error(j.why);
            return j;
        });
    }
    function title() { return U ? T("A USB Drive") : T("A Folder or a USB Drive"); }
    function topOf(f) { return f.drive ? "" : (f.up ? f.up + "/" : "") + f.name; }
    function addNew(then) {
        pick().then(function (f) {
            if (!f) return;
            var had = D.sources().filter(function (s) { return s.type === "folder" && s.folder === f.id; })[0];
            then({ type: "folder", id: "fold" + TV.uid(), folder: f.id, top: topOf(f), name: f.label || (f.drive ? T("Drive {name}", { name: f.name }) : f.name), usb: f.usb }, had);
        }, function (e) { TV.alert({ title: title(), message: e.folder ? e.message : T("This folder could not be opened."), buttons: [{ label: T("OK") }] }); });
    }
    // the folder moved, or the drive has another number: the same playlist, what was watched stays
    function pickAgain(s, then) {
        pick().then(function (f) {
            if (!f) return;
            var old = s.folder;
            s.folder = f.id;
            D.updateSource(s.id, { folder: f.id, top: topOf(f), sig: "", error: "", usb: f.usb });
            if (old !== f.id) drop(old);
            then();
        }, function (e) { TV.toast(e.folder ? e.message : T("This folder could not be opened."), true); });
    }
    // a folder no playlist has any more: this device forgets it
    function drop(id) {
        if (!id || D.sources().some(function (s) { return s.type === "folder" && s.folder === id; })) return;
        try { if (DK) DK.drop(id); else if (A) A.folderDrop(id); } catch (e) {}
    }

    /* ---------- what a file is, from its name and its folders ----------
       -> { show, year, season, episode, last, name } or { title, year } */
    // folders that hold films, never a title of their own
    var SHELF = /^(?:(?:my |mes |mis |meine |i miei )?(?:movies?|films?|(?:tv ?|web ?)?(?:shows?|series?)|s[eé]ries?(?: tv)?|pel[ií]culas?|filme|serien|serie ?tv|dizi(?:ler)?|filmy?|seriale?|animes?|animations?|cartoons?|dessins anim[eé]s|kids|enfants|kinder|documentar(?:y|ies)|documentaires?|dokus?|videos?|vid[eé]os?|downloads?|t[eé]l[eé]chargements?|media|multimedia|usb|hd|4k|uhd|dvds?|blu-?rays?|new|watched|to watch|vus|[aà] voir|collections?|sagas?|tv|vf|vo|vostfr|multi|french|english|\d{1,3}|[a-z#]|[a-z] ?- ?[a-z]))$/i;
    var SPECIAL = /^(?:specials?|sp[eé]cia(?:l|les|ux)|especiales|speciali?|season 0+|saison 0+|staffel 0+|s0+|hors[ -]s[eé]ries?|ova|oav|bonus episodes?)$/i;
    var SEASON1 = /^(?:s|t|season|saison|staffel|temporada|stagione|sezon|series?|book|livre)[ ._-]*(\d{1,3})\b/i;
    // a camera's or an app's own numbering says nothing: the folder's name says more
    var MUTE = /^(?:movie|film|video|vid[eé]o|main|feature|title|untitled|file|disc|cd|part|vts|new|clip)?[\s._-]*\d{0,3}$/i;
    // "a-day-at-the-beach": words too (one dash is part of a name: "Spider-Man")
    function loose(t) { return /\s/.test(t) || !/-.+-/.test(t) ? t : t.replace(/-+/g, " ").trim(); }
    function digits(m, i) { return +(m[i] || 0); }
    function seasonOf(dir) {
        var w = N.words(dir), m;
        if (SPECIAL.test(w)) return 0;
        if ((m = SEASON1.exec(w))) return digits(m, 1);
        if ((m = N.SEASON.exec(w))) return +(m[1] || m[2] || m[3]);
        return -1;
    }
    function shelf(dir) { return SHELF.test(N.words(dir)); }
    function fold(s) { return TV.smart && TV.smart.fold ? TV.smart.fold(s) : String(s || "").toLowerCase(); }
    // 1: one name has all the words of the other; 2: it is made of its first letters ("BB" for "Breaking Bad"): the same show
    function alike(a, b) {
        var x = fold(a).split(/[^a-z0-9\u00c0-\uffff]+/).filter(Boolean), y = fold(b).split(/[^a-z0-9\u00c0-\uffff]+/).filter(Boolean), sm;
        if (!x.length || !y.length) return 0;
        sm = x.length < y.length ? x : y;
        if (sm.every(function (w) { return (sm === x ? y : x).indexOf(w) >= 0; })) return 1;
        return x.join("") === y.map(function (w) { return w.charAt(0); }).join("") || y.join("") === x.map(function (w) { return w.charAt(0); }).join("") ? 2 : 0;
    }
    /* The show's name: the folder's, above the season's, when it speaks of the same show (it often has the year); else what the
       file says before its number */
    function showOf(before, list) {
        var t = N.titleOf(before, true), f = null, i, g, sn;
        for (i = list.length - 1; i >= 0 && !f; i--) {
            if (shelf(list[i])) continue;
            sn = seasonOf(list[i]);
            g = sn >= 0 && (SPECIAL.test(N.words(list[i])) || SEASON1.test(N.words(list[i]))) ? null : N.titleOf(N.words(list[i]).replace(/[\s-]+(?:livre|book|vol(?:ume)?\.?) ?\d+$/i, ""), true);      // "Dark Season 1" has a name, "Season 1" has not
            if (g && /[^\s\d]/.test(g.title) || g && /^\d{2,4}$/.test(g.title)) f = g;
        }
        var good = /[^\s\d]/.test(t.title) || /^\d{2,4}$/.test(t.title);
        if (!good) return f || t;
        i = f ? alike(f.title, t.title) : 0;
        if (i) return { title: i === 2 && t.title.length > f.title.length ? t.title : f.title, year: f.year || t.year };
        return t;
    }
    // an episode's own name, after its number: "Show S01E02 - The Name 1080p" (shown when TMDB has none)
    function after(s) {
        var h = N.HARD.exec(s);
        return N.trimTitle((h ? s.slice(0, h.index) : s).replace(/^[\s\-_.:]+/, ""));
    }
    // top: the chosen folder's own name, after its parent's when it is a season ("Dark/Season 1")
    function what(path, top, alone) {
        var dirs = ((top ? top + "/" : "") + path).split("/"), file = dirs.pop().replace(/\.\w+$/, ""), s = N.words(file), season = -1, i, m, t, n;
        for (i = dirs.length - 1; i >= 0 && season < 0 && i >= dirs.length - 2; i--) season = seasonOf(dirs[i]);
        function ep(before, sn, a, b, rest) {
            var x = showOf(before, dirs);
            return x.title ? { show: loose(x.title), year: x.year, season: sn, episode: a, last: b > a && b - a < 6 ? b : a, name: after(rest || "") } : null;
        }
        for (i = 0; i < N.EPS.length; i++) if ((m = N.EPS[i].exec(s)) && (t = ep(s.slice(0, m.index), +m[1], +m[2], digits(m, 3), s.slice(m.index + m[0].length)))) return t;
        if (season >= 0) {
            // "Episode 5", "E05"
            if ((m = N.ONLY_EP.exec(s)) && (t = ep(s.slice(0, m.index), season, +m[1], 0, s.slice(m.index + m[0].length)))) return t;
            // "[Group] Show - 05 [1080p]", "Show - 05", "05 - The Name", "105 The Name" (season 1), "Show 05"
            m = N.HARD.exec(s); n = (m ? s.slice(0, m.index) : s).replace(/^\[[^\]]*\]\s*/, "").replace(/[\[(][^\])]*$/, "").replace(/[\[(][^\])]*[\])]/g, " ").trim();
            if ((m = /^(.+?)\s+-\s+(\d{1,4})(?:v\d)?(?=$|\s)(.*)$/.exec(n)) || (m = /^()(\d{1,4})(?=$|[\s.\-])(.*)$/.exec(n)) || (m = /^(.*?)[\s#](\d{1,3})(?:v\d)?()$/.exec(n))) {
                i = +m[2];
                if (season > 0 && i > 100 && Math.floor(i / 100) === season) i = i % 100;
                if (!(i >= 1900 && i <= 2100) && (t = ep(m[1], season, i, 0, m[3]))) return t;
            }
            // a daily show, by its date
            if ((m = /^(.+?)[\s-]+((?:19|20)\d{2})[\s.-](0[1-9]|1[0-2])[\s.-](0[1-9]|[12]\d|3[01])(?=$|\s)/.exec(s)) && (t = ep(m[1], +m[2], +m[3] * 100 + +m[4], 0, ""))) return t;
        } else if ((m = N.ONLY_EP.exec(s)) && m.index > 0 && !N.titleOf(file).year && !/star ?wars/i.test(s) && (t = ep(s.slice(0, m.index), 1, +m[1], 0, s.slice(m.index + m[0].length)))) return t;
        t = N.titleOf(file);
        // a film alone in its folder: "Alien (1979)/alien.mkv", "Some Film/movie.mp4"
        n = dirs.length ? dirs[dirs.length - 1] : "";
        if (alone && n && !shelf(n) && seasonOf(n) < 0 && !N.SEVERAL.test(N.words(n))) {
            var g = N.titleOf(n);
            if (g.title && (MUTE.test(t.title) || (g.year && !t.year))) t = g;
        }
        return { title: loose(t.title || N.trimTitle(s) || file), year: t.year };
    }
    // no sample, no trailer, no extra of a disc. An episode is never one (the series "Extras")
    function extra(path, size) {
        var i = path.lastIndexOf("/"), name = path.slice(i + 1).replace(/\.\w+$/, ""), w = N.words(name);
        if (N.EPS.some(function (r) { return r.test(w); })) return false;
        return N.EXTRA_DIR.test(path.slice(0, i + 1)) || N.EXTRA.test(name) || (/(?:^|[\s.\-_\[(])sample(?=$|[\s.\-_\])\d])/i.test(name) && size < 4e8);
    }

    /* ---------- the catalog: a few hundred files at a time, the screen answering in between ---------- */
    function address(src, f) { return "media:" + src.id + ":fd:" + f[0] + "." + String(/\.(\w+)$/.exec(f[1])[1]).toLowerCase(); }
    function slices(l, one) {
        return new Promise(function (done) {
            var i = 0;
            (function some() {
                var t0 = Date.now();
                while (i < l.length && Date.now() - t0 < 14) one(l[i], i++);
                if (i < l.length) setTimeout(some, 0); else done();
            })();
        });
    }
    // the best copy of an episode: your languages, then the picture (as js/debrid.js)
    function score(text) {
        return (TV.stremio && TV.stremio.langScore ? TV.stremio.langScore(text) : 0) + (/1080/.test(text) ? 15 : /2160p|4k/i.test(text) ? 11 : /720p/i.test(text) ? 8 : 4) + (TV.formatBonus ? TV.formatBonus(text) : 0);
    }
    function build(src, files, out) {
        var M = src.id + ":m", S = src.id + ":s", shows = {}, list = [], inDir = {}, movies = out.movies.items, series = out.series.items;
        function dirOf(p) { return p.slice(0, p.lastIndexOf("/") + 1); }
        return slices(files, function (f) {
            if (/\.(?:srt|vtt|ass|ssa)$/i.test(f[1]) || extra(f[1], f[2])) return;
            list.push(f);
            var d = dirOf(f[1]);
            inDir[d] = (inDir[d] || 0) + 1;
        }).then(function () {
            return slices(list, function (f) {
                var r = what(f[1], src.top || "", inDir[dirOf(f[1])] === 1), text = N.words(f[1].replace(/\//g, " ")), k, s, y, e, n, c;
                if (!r.show) {
                    n = N.tags(text);
                    if ((c = /\b(?:cd|dis[ck]|part|pt)[ .-]?([1-4])$/i.exec(N.words(f[1].slice(f[1].lastIndexOf("/") + 1).replace(/\.\w+$/, ""))))) n.push("CD " + c[1]);
                    movies.push({ src: src.id, id: src.id + "|f" + f[0], sid: "", kind: "movie", name: r.title + (r.year ? " (" + r.year + ")" : "") + (n.length ? " [" + n.join(" ") + "]" : ""), title: r.title, year: r.year,
                        poster: "", cat: M, rating: 0, added: f[3], ext: (/\.(\w+)$/.exec(f[1]) || [])[1].toLowerCase(), url: address(src, f) });
                    return;
                }
                // two shows of one name and two years ("Battlestar Galactica"): apart; without a year, with the first of them (below)
                k = N.showKey(r.show); y = r.year || 0;
                s = shows[k] || (shows[k] = {});
                s = s[y] || (s[y] = { title: r.show, eps: {}, added: 0 });
                s.added = Math.max(s.added, f[3] || 0);
                n = score(text);
                for (e = r.episode; e <= r.last; e++) {
                    c = r.season + "e" + e;
                    if (!s.eps[c] || s.eps[c].n < n) s.eps[c] = { n: n, e: { id: "s" + c, season: r.season, episode: e, title: r.last > r.episode ? "" : r.name, url: address(src, f) } };
                }
            });
        }).then(function () {
            Object.keys(shows).forEach(function (k) {
                var ys = shows[k], l = Object.keys(ys).filter(function (y) { return +y; }).sort(), none = ys[0], first;
                if (none && l.length) {
                    first = ys[l[0]];
                    Object.keys(none.eps).forEach(function (c) { if (!first.eps[c] || first.eps[c].n < none.eps[c].n) first.eps[c] = none.eps[c]; });
                    first.added = Math.max(first.added, none.added);
                } else if (none) l = ["0"];
                l.forEach(function (y) {
                    var s = ys[y], key = k + (l.length > 1 ? y : ""), eps = Object.keys(s.eps).map(function (c) { return s.eps[c].e; }).sort(function (a, b) { return a.season - b.season || a.episode - b.episode; });
                    series.push({ src: src.id, id: src.id + "|s" + key, seriesId: key, kind: "series", name: s.title + (+y ? " (" + y + ")" : ""), title: s.title, year: +y, poster: "", cat: S, rating: 0, added: s.added, eps: eps });
                });
            });
            [["movies", M], ["series", S]].forEach(function (k) {
                out[k[0]].items.sort(function (a, b) { return b.added - a.added || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
                out[k[0]].cats = out[k[0]].items.length ? [{ id: k[1], name: src.name, raw: src.name, tag: "", lang: "", adult: false, kind: k[0], count: 0 }] : [];
            });
            return out;
        });
    }

    /* ---------- js/data.js: the playlist's catalog ---------- */
    var looked = {}, came = {};              // when each folder was read; what look() has just read of one, for load()
    // the listing's signature this catalog was made from: the device answers "the same" at once
    function sigOf(s) { var c = D.catalogOf(s.id), p = String(s.sig || "").split(":"); return c && c.movies && c.series && !c.unfinished && p[0] === V && p[1] ? p[1] : ""; }
    function list(s, sig) { looked[s.id] = Date.now(); return ask(s.folder + "/list" + (sig ? "?sig=" + sig : ""), 180000); }
    function load(src, progress, out) {
        out.type = "folder";
        if (progress) progress(T("Reading the folder…"));
        var s = byId(src.id) || src, old = D.catalogOf(src.id), l = came[src.id], sig = old && (old.v || 1) >= out.v ? sigOf(s) : "";
        delete came[src.id];
        return (l ? Promise.resolve(l) : list(s, sig)).then(function (j) {
            if (j.same) { out.movies = old.movies; out.series = old.series; return out; }
            return build(s, j.files, out).then(function () {
                // nothing at all: an empty folder, or a drive whose place is there without it. What was there stays
                if (!out.movies.items.length && !out.series.items.length) throw error(old && (old.movies.items.length || old.series.items.length) ? "away" : "none");
                D.updateSource(src.id, { sig: V + ":" + j.sig });
                TV.log("folder: " + j.files.length + " files, " + out.movies.items.length + " movies, " + out.series.items.length + " series" + (j.full ? " (the first 20,000 files only)" : ""));
                return out;
            });
        });
    }
    /* Read again by itself: at the start, and when its tab opens. The same files: nothing moves. The drive away: nothing either
       (its titles say it when they are opened) */
    function look(s) {
        if (!can() || s.off || !D.forProfile(s) || !D.catalogOf(s.id)) return;
        if ((D.busy && D.busy()) || (TV.player && TV.player.current && TV.player.current())) { setTimeout(function () { var x = byId(s.id); if (x) look(x); }, 60000); return; }
        list(s, sigOf(s)).then(function (j) {
            if (j.same || !byId(s.id)) return;
            came[s.id] = j;
            return D.refresh([byId(s.id)]);
        }).then(null, function (e) { TV.log("folder: " + (e.folder || e.message)); });
    }
    function fresh() { D.sources().forEach(function (s) { if (s.type === "folder" && Date.now() - (looked[s.id] || 0) > 5 * 60000) look(s); }); }
    var begun = false;
    D.onChange(function () { said = null; });
    if (can()) D.onChange(function (w) { if (w === "catalog" && !begun) { begun = true; setTimeout(fresh, 6000); } });

    /* The link of a file, once the device says it is there: a drive that is away says so in seconds */
    var beside = {};                         // a file's subtitles, by its address
    function resolve(url) {
        var m = /^media:([^:]+):fd:([0-9a-f]{20})\.(\w{2,4})$/.exec(url), s = m && byId(m[1]);
        if (!s) return Promise.reject(new Error(T("This playlist is no longer there.")));
        return ask(s.folder + "/check/" + m[2], 20000).then(null, function (e) { if (e.message === "timeout") throw error("away"); throw e; }).then(function (j) {
            beside[url] = subsOf(j.subs || [], url);
            return base() + s.folder + "/v/" + m[2] + "." + m[3];
        });
    }
    function isFile(url) { return /^media:[^:]+:fd:/.test(String(url || "")); }
    /* js/osd.js: why a video of a folder does not play, or stopped. say(title, small, hint) once it is known; false: not one of these */
    function whyNot(v, e, say) {
        if (!v || !isFile(v.url)) return false;
        var s = D.sourceOf(v.item || {}) || {}, all = { away: 1, gone: 1, unknown: 1 }, k, words = String(e);
        function tell(c) { say(error(c).message, c === "away" ? T("This video is in “{name}”.", { name: s.name || "" }) : c === "unknown" ? T("Settings, {name}, Choose the Folder Again.", { name: s.name || "" }) : T("It was in “{name}”.", { name: s.name || "" })); }
        for (k in all) if (words === error(k).message) { tell(k); return true; }
        if (/DECOD|FORMAT_UNSUPPORTED|NOT_SUPPORTED|^CODECS/i.test(words)) return false;
        // it played, then nothing more came: the drive pulled out, or the video's own fault
        ask(s.folder + "/check/" + (/:fd:(\w+)/.exec(v.url) || [])[1], 20000).then(function () { say(""); }, function (x) { if (x.folder) tell(x.folder); else say(""); });
        return true;
    }

    /* ---------- the subtitles beside the file ----------
       "Film.srt", "Film.en.srt", "Film.fr.forced.ass", a "Subs" folder's. Read as text whatever their old code page is, .ass
       turned into plain lines, then drawn by APL TV like any other (js/osd.js) */
    var LANG = { english: "en", eng: "en", french: "fr", fre: "fr", fra: "fr", francais: "fr", "fran\u00e7ais": "fr", vf: "fr", vff: "fr", vfq: "fr", spanish: "es", spa: "es", espanol: "es", "espa\u00f1ol": "es", castellano: "es", latino: "es", german: "de", ger: "de", deu: "de", deutsch: "de",
        italian: "it", ita: "it", italiano: "it", portuguese: "pt", por: "pt", portugues: "pt", "portugu\u00eas": "pt", brazilian: "pt", pob: "pt", polish: "pl", pol: "pl", polski: "pl", turkish: "tr", tur: "tr", "t\u00fcrk\u00e7e": "tr", arabic: "ar", ara: "ar",
        chinese: "zh", chi: "zh", zho: "zh", chs: "zh", cht: "zh", russian: "ru", rus: "ru", dutch: "nl", dut: "nl", nld: "nl", nederlands: "nl", swedish: "sv", swe: "sv", danish: "da", dan: "da", norwegian: "no", nor: "no", finnish: "fi", fin: "fi",
        greek: "el", gre: "el", ell: "el", hebrew: "he", heb: "he", japanese: "ja", jpn: "ja", korean: "ko", kor: "ko", czech: "cs", cze: "cs", ces: "cs", hungarian: "hu", hun: "hu", romanian: "ro", rum: "ro", ron: "ro", bulgarian: "bg", bul: "bg", croatian: "hr", hrv: "hr",
        serbian: "sr", srp: "sr", ukrainian: "uk", ukr: "uk", vietnamese: "vi", vie: "vi", thai: "th", tha: "th", indonesian: "id", ind: "id", hindi: "hi", hin: "hi" };
    // the code page of an old file that is not in UTF-8, by its language
    var PAGE = { ru: "windows-1251", uk: "windows-1251", bg: "windows-1251", sr: "windows-1251", pl: "windows-1250", cs: "windows-1250", hu: "windows-1250", ro: "windows-1250", hr: "windows-1250", tr: "windows-1254", el: "windows-1253", he: "windows-1255", ar: "windows-1256", zh: "gb18030", ja: "shift_jis", ko: "euc-kr", th: "windows-874", vi: "windows-1258" };
    function langIn(text) {
        var l = "", codes = /^(?:en|fr|es|de|it|pt|pl|tr|ar|zh|ru|nl|sv|da|no|fi|el|he|ja|ko|cs|hu|ro|bg|hr|sr|uk|vi|th|hi)(?:-[a-z]{2,4})?$/;
        text.toLowerCase().split(/[\s._,()\[\]]+/).forEach(function (w) { if (l) return; if (codes.test(w)) l = w.slice(0, 2); else l = LANG[w] || LANG[w.split("-")[0]] || ""; });
        return l;
    }
    function subsOf(l, url) {
        var one = l.filter(function (x) { return x[1].indexOf("/") < 0; }), m = /:fd:(\w+)/.exec(url), out = [];
        // (a "Subs" folder next to several videos says nothing of which is whose, unless it has one folder each: the device gave them all)
        l.forEach(function (x) {
            var p = x[1].split("/"), f = p.pop().replace(/\.\w+$/, ""), rest = p.length ? f : f.slice(x[2] || 0), lang = langIn(rest), forced = /\bforc|\bforzad|\bforzat|\bwymusz/i.test(rest), sdh = /\b(?:sdh|cc|hi)\b/i.test(rest) && lang !== "hi";
            out.push({ id: "fd:" + x[0], f: x[0], ext: x[0].split(".")[1], lang: lang, forced: forced, name: rest.replace(/^[\s._-]+/, "").replace(/[._]+/g, " ").trim(), note: forced ? T("Forced") : sdh ? "SDH" : "" });
        });
        return m && out.length ? out.sort(function (a, b) { return (a.forced ? 1 : 0) - (b.forced ? 1 : 0); }).slice(0, one.length > 24 ? 24 : 40) : [];
    }
    function decode(buf, lang) {
        var b = new Uint8Array(buf), t = "", i, page = b[0] === 0xff && b[1] === 0xfe ? "utf-16le" : b[0] === 0xfe && b[1] === 0xff ? "utf-16be" : "utf-8";
        if (!global.TextDecoder) {                                  // (an old web view: UTF-8, else the letters of Western Europe)
            for (i = 0; i < b.length; i++) t += String.fromCharCode(b[i]);
            try { return decodeURIComponent(escape(t)); } catch (e) { return t; }
        }
        t = new TextDecoder(page).decode(b);
        if (page === "utf-8" && t.indexOf("\uFFFD") >= 0) try { t = new TextDecoder(PAGE[lang] || "windows-1252").decode(b); } catch (e) {}
        return t.replace(/^\uFEFF/, "");
    }
    /* .ass and .ssa as plain lines with their times: the signs placed on the picture and the drawings are left out */
    function plainAss(t) {
        var out = [], order = null, on = false;
        function time(x) { var m = /(\d+):(\d+):(\d+)[.:](\d+)/.exec(x || ""), p = function (n, k) { return ("000" + n).slice(-k); }; return m ? p(m[1], 2) + ":" + p(m[2], 2) + ":" + p(m[3], 2) + "," + (m[4] + "00").slice(0, 3) : ""; }
        t.replace(/\r/g, "").split("\n").forEach(function (l) {
            if (/^\s*\[/.test(l)) { on = /^\s*\[events\]/i.test(l); return; }
            if (!on) return;
            if (/^Format:/i.test(l)) { order = l.slice(7).split(",").map(function (x) { return x.trim().toLowerCase(); }); return; }
            if (!/^Dialogue:/i.test(l) || !order) return;
            var f = l.slice(9).split(","), n = order.indexOf("text"), text = f.slice(n).join(","), a = time(f[order.indexOf("start")]), z = time(f[order.indexOf("end")]);
            if (!a || !z || /\{[^}]*\\p[1-9]/.test(text) || /\{[^}]*\\(?:pos|move)\s*\(/.test(text)) return;
            text = text.replace(/\{[^}]*\}/g, "").replace(/\\N/g, "\n").replace(/\\[nh]/g, " ").replace(/\n{2,}/g, "\n").trim();
            if (text) out.push([a, a + " --> " + z + "\n" + text]);
        });
        return out.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }).map(function (x, i) { return (i + 1) + "\n" + x[1]; }).join("\n\n");
    }
    // a subtitle's text, ready for the player: an address of this page only
    var made = [];
    function textUrl(s, sub) {
        return new Promise(function (ok, ko) {
            var x = new XMLHttpRequest();
            x.open("GET", base() + s.folder + "/v/" + sub.f, true);
            x.responseType = "arraybuffer"; x.timeout = 20000;
            x.onload = function () {
                if (x.status !== 200 || !x.response || x.response.byteLength > 6e6) { ko(new Error("no subtitles")); return; }
                var t = decode(x.response, sub.lang), u;
                if (/^as?s[as]$/.test(sub.ext)) t = plainAss(t);
                u = URL.createObjectURL(new Blob([t], { type: "text/plain;charset=utf-8" }));
                made.push(u);
                while (made.length > 12) URL.revokeObjectURL(made.shift());
                ok(u);
            };
            x.onerror = x.ontimeout = function () { ko(new Error("no subtitles")); };
            x.send();
        });
    }
    function sourceOf(v) { var m = /^media:([^:]+):fd:/.exec(String(v && v.url || "")); return m ? byId(m[1]) : null; }
    function labelOf(sub) { return (sub.lang && TV.langs && TV.langs.name ? TV.langs.name(sub.lang) : "") || sub.name || T("Subtitles"); }
    function give(v, sub, use) {
        var s = sourceOf(v);
        if (!s) return;
        textUrl(s, sub).then(function (u) { use({ id: sub.id, url: u, name: labelOf(sub), lang: sub.lang, exact: true, near: true, from: T("Next to the video") }); }, function () { TV.toast(T("These subtitles could not be read.")); });
    }
    // the Subtitles menu's lines (js/osd.js); keep(language) remembers the choice for this title
    function subItems(v, use, keep) {
        return (v && beside[v.url] || []).map(function (sub) {
            return { id: sub.id, label: labelOf(sub), sub: [sub.note, T("Next to the video")].filter(Boolean).join(" · "), run: function () { give(v, sub, function (o) { use(o); keep(sub.lang || "file"); }); } };
        });
    }
    /* On by themselves, by your subtitle settings, when the file's own tracks gave none. A file put beside the film without its
       language in its name ("Film.srt") is what you want there, unless subtitles are off.
       wants: [this title's last choice, first language, second]; heard: the language spoken */
    function autoSub(v, wants, heard, use) {
        var l = v && beside[v.url] || [], hit = null;
        wants.forEach(function (w) {
            if (hit || !w || w === "off") return;
            if (w === "auto") { if (heard && heard === TV.lang) return; w = TV.lang; }
            hit = l.filter(function (x) { return !x.forced && x.lang === w; })[0] || l.filter(function (x) { return !x.forced && !x.lang; })[0] || null;
        });
        if (!hit) hit = l.filter(function (x) { return x.forced && x.lang === (heard || TV.lang); })[0];
        if (hit) give(v, hit, use);
    }
    // js/findline.js, js/media.js textSubs: the same ones, whole
    function textSubs(v) {
        var s = sourceOf(v), l = (beside[v.url] || []).slice(0, 8);
        if (!s) return Promise.resolve(null);
        return Promise.all(l.map(function (x) { return textUrl(s, x).then(function (u) { return { id: x.id, lang: x.lang, name: x.name, forced: x.forced, url: u }; }, function () { return null; }); })).then(function (r) { return { subs: r.filter(Boolean), pics: 0 }; });
    }

    /* ---------- Settings ---------- */
    // this playlist's own rows on its page (js/settings.js). kit: { again() }
    function rows(s, kit) {
        return [{ label: T("Choose the Folder Again"), icon: "folder", acc: "chevron", desc: T("When it moved, or for another copy of it. What you watched stays."), off: !can(), run: function () { pickAgain(s, kit.again); } }];
    }

    // Settings › Add a Playlist: its row's words
    function row() { return { label: title(), desc: U ? T("The movies and series of a drive plugged into this screen, with their posters.") : T("Movies and series kept on this device or a USB drive, with their posters.") }; }

    TV.folders = { can: can, row: row, addNew: addNew, onNative: onNative, drop: drop, rows: rows, own: own, named: named, inLog: inLog, hush: hush,
        load: load, seriesInfo: function () { return Promise.resolve({ seasons: {}, info: {} }); }, info: function () { return null; }, resolve: resolve, fresh: fresh, whyNot: whyNot,
        subItems: subItems, autoSub: autoSub, textSubs: textSubs,
        x: { what: what, build: build, extra: extra, plainAss: plainAss, decode: decode, subsOf: subsOf } };
})(window);

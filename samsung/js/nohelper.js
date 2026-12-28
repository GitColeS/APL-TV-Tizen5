/* ============================================================
   nohelper.js: (2.5.9) APL TV for Samsung's store, without its helper service (tools/make-samsung.py).
   Samsung keeps background services for its partners, so this package has none: nothing is started, nothing is asked on
   127.0.0.1. TV.helper (js/helper.js) is replaced here, as js/web.js does for a browser:
     - an address is asked by the app itself first; an answer the TV does not let it read (no CORS), or a request that needs
       headers of its own (a Stalker portal's cookie), goes through APL TV's relay (tools/relay/worker.js), which passes text
       only: a video always goes from the provider straight to the TV's player;
     - the provider's big lists and TV guide files are read piece by piece (js/readers.js);
     - the phone page is on APL TV's site (/send, tools/account/worker.js): what it sends is locked on the phone with a key
       that only the code on this screen holds;
     - YouTube's player (trailers, video summaries) is on a page of APL TV's site too (/yt).
   What only a helper can do (recordings, timeshift, the torrent engine, the radio on a phone, editing on a phone) has no
   function here: the app asks for those functions before it offers them (js/core.js TV.HELPED, TV.NO_HELPER).
   Only in Samsung's store package (samsung/js): the other versions of APL TV don't have this file.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV;
    if (!TV || !TV.NO_HELPER) return;
    var T = TV.t, before = TV.helper;
    function own(k, def) { try { return String(global.localStorage.getItem(k) || def).replace(/\/+$/, ""); } catch (e) { return def; } }
    var RELAY = own("apltv.relay", "https://relay.aplsuite.com"), ACCOUNT = own("apltv.accountServer", "https://apl-tv-account.apl-tv.workers.dev");
    var HERE = /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(RELAY);                      // a try on a PC, its own relay
    var HOUR = 3600 * 1000, DAY = 24 * HOUR;

    /* ---------- the relay ---------- */
    // an address of the home (a NAS, Jellyfin): never given to the relay, which could not reach it anyway
    function atHome(url) {
        var m = /^https?:\/\/(?:[^\/?#@]*@)?(\[[^\]]*\]|[^\/?#:]+)/i.exec(String(url)), h = m ? m[1].toLowerCase().replace(/^\[|\]$/g, "") : "";
        if (!h || (h.indexOf(".") < 0 && h.indexOf(":") < 0) || /\.(local|localhost|lan|home|internal|arpa)$/.test(h)) return true;
        return /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(h) || h === "::1" || /^(f[cd]|fe80:)/.test(h) && h.indexOf(":") >= 0;
    }
    function homeError() { return new Error(T("This server is on your home network and does not let the app read it. Try its address on the internet.")); }
    function packed(o) {
        var q = { url: String(o.url), method: o.method === "POST" ? "POST" : "GET", headers: o.headers || {}, app: "samsung-store" };
        if (q.method === "POST" && o.body) q.body = String(o.body);
        return JSON.stringify(q);
    }
    function relay(o, timeout) {
        if (!HERE && atHome(o.url)) return Promise.reject(homeError());
        // text/plain: a simple request for the screen (no preflight), read as JSON by the relay
        return TV.http(RELAY + "/v1/fetch", { method: "POST", body: packed(o), timeout: timeout || 120000, headers: { "Content-Type": "text/plain" } }).then(function (r) {
            if (r.status === 0) throw new Error("relay unreachable");
            return r;
        });
    }
    function viaRelay(url, headers, timeout) {
        return relay({ url: url, headers: headers }, timeout).then(function (r) {
            if (r.status >= 200 && r.status < 300) return r.text;
            var e = new Error("HTTP " + r.status); e.status = r.status; e.body = r.text; throw e;
        });
    }

    /* ---------- a big file opened, to be read as it comes ----------
       By the app itself; refused (no CORS, or a server that does not let in a TV's browser) through the relay, under the
       players' names a panel lets in, as TV.fetchText does for the small answers (js/core.js). */
    var REFUSED = { 401: 1, 403: 1, 404: 1, 406: 1, 451: 1 };
    function begin(url, opts) {
        return new Promise(function (ok, ko) {
            var late = false, t = setTimeout(function () { late = true; ko(new Error("timeout")); }, 60000);
            opts.cache = "no-store";                                // tens of MB: never in the browser's cache
            global.fetch(url, opts).then(function (r) {
                if (late) { try { r.body.cancel(); } catch (e) {} return; }
                clearTimeout(t); ok(r);
            }, function (e) { clearTimeout(t); ko(e || new Error("cut")); });
        });
    }
    function drop(r) { try { var c = r.body && r.body.cancel(); if (c && c.then) c.then(null, function () {}); } catch (e) {} }
    function source(r) {
        var rd = r.body.getReader();
        return { next: function () { return rd.read(); }, cancel: function () { return rd.cancel(); } };
    }
    function httpError(status) { var e = new Error("HTTP " + status); e.status = status; return e; }
    function open(url) {
        var known = TV.uaFor(url), RF = TV.relayFirst;
        function through(names, last) {
            if (!HERE && atHome(url)) return Promise.reject(last && last.status ? last : homeError());
            if (!names.length) return Promise.reject(last || new Error("refused"));
            var ua = names[0];
            return begin(RELAY + "/v1/fetch", { method: "POST", headers: { "Content-Type": "text/plain" }, body: packed({ url: url, headers: ua ? { "User-Agent": ua } : {} }) }).then(function (r) {
                if (r.ok && r.body) { if (ua) RF.ua(url, ua); return source(r); }
                if (!r.headers.get("X-Relay-Status")) {             // the relay's own words: another name changes nothing
                    return r.text().then(function (t) { throw new Error("relay: " + (String(t).slice(0, 80) || r.status)); });
                }
                drop(r);
                if (!REFUSED[r.status]) throw httpError(r.status);
                return through(names.slice(1), httpError(last && last.status && r.status === 404 ? last.status : r.status));
            });
        }
        function names(self) { return (known ? [known] : []).concat(self ? [""] : [], RF.names).filter(function (n, i, l) { return l.indexOf(n) === i; }); }
        if (known || RF.is(url)) return through(names(true));
        return begin(url, {}).then(function (r) {
            if (r.ok && r.body) return source(r);
            drop(r);
            if (!REFUSED[r.status]) throw httpError(r.status);
            return through(names(false), httpError(r.status));
        }, function (e) {
            if (e.message === "timeout") throw e;
            TV.log("big file: not readable by the app itself, through the relay: " + String(url).split("?")[0]);
            if (!atHome(url)) RF.set(url);
            return through(names(true));
        });
    }

    /* ---------- a provider's lists (js/data.js xBig) ----------
       The fields the app keeps, those of service.js XFIELDS ("a|b": the first of them that has a value) */
    var FIELDS = {
        live: ["stream_id", "name", "stream_icon", "category_id", "epg_channel_id", "tv_archive", "tv_archive_duration"],
        movies: ["stream_id", "name", "year|releaseDate|release_date", "tmdb|tmdb_id", "stream_icon", "category_id", "rating", "added", "container_extension"],
        series: ["series_id", "name", "releaseDate|release_date", "cover", "category_id", "rating", "last_modified", "backdrop_path"]
    }, NUMERIC = { stream_id: 1, series_id: 1, category_id: 1, rating: 1, added: 1, last_modified: 1, tmdb: 1, year: 1, tv_archive: 1, tv_archive_duration: 1 };
    var miss = "none";
    function xlist(url, kind, each) {
        var F = FIELDS[kind], t0 = Date.now(), all = [], n = 0, head;
        if (!F) { miss = "old"; return Promise.resolve(null); }
        head = { fields: F.map(function (f) { return f.split("|")[0]; }), rows: all };
        return open(url).then(function (src) {
            return TV.readers.run(src, { t: "start", mode: "list", fields: F, numeric: NUMERIC }, { rows: function (m) {
                var l = JSON.parse(m.s);
                n += l.length;
                if (each) return each(l, head.fields, head);
                for (var i = 0; i < l.length; i++) all.push(l[i]);
            } });
        }).then(function () {
            miss = "";
            if (each) head.streamed = n;
            TV.log("list " + kind + ": " + n + " read as they came in " + (Date.now() - t0) + " ms");
            return head;
        }, function (e) {
            miss = "error";
            TV.log("list " + kind + ": " + e.message + (n ? " after " + n : ""));
            if (n) throw e;                                         // cut on the way: as with the helper (js/data.js lost)
            return null;                                            // nothing given yet: the page asks itself, and says why
        });
    }

    /* ---------- a provider's TV guide file (js/epg.js) ----------
       Read once for all the channels of its playlist, then kept on the screen in parts (IndexedDB "gf:…", the texts
       js/readers.js gives), a part read again only for the channels asked. The same answers as the helper's /epg. */
    var FRESH = 3 * HOUR, guides = {}, turn = Promise.resolve();
    function hash(s) { var h = 5381, g = 52711, i, c; for (i = 0; i < s.length; i++) { c = s.charCodeAt(i); h = (h * 33) ^ c; g = (g * 31) ^ c; } return (h >>> 0).toString(36) + (g >>> 0).toString(36); }
    function room() { return TV.SMALL || TV.LOW_RAM ? 16e6 : 40e6; }
    // one big file at a time
    function inTurn(f) { var p = turn.then(f, f); turn = p.then(null, function () {}); return p; }
    function guideOf(url) {
        var h = hash(url), g = guides[h];
        if (!g) g = guides[h] = { url: url, h: h, idx: null, job: null, parts: {}, last: [], loaded: null };
        if (!g.loaded) g.loaded = TV.idb.get("gf:" + h).then(function (x) { if (x && x.v === 1 && x.url === url && Date.now() - x.at < DAY) g.idx = x; }, function () {});
        return g;
    }
    function eachSliced(list, f) {
        return new Promise(function (ok) {
            var i = 0;
            (function more() { for (var n = 0; i < list.length && n < 400; n++, i++) f(list[i]); if (i < list.length) setTimeout(more, 0); else ok(); })();
        });
    }
    // which of the file's channels: those of the playlists that have this guide, by their guide id, else by their name
    function wanted(g, names, asked) {
        var cat = TV.data.catalog(), fold = TV.smart.fold, src = {}, ids = {}, byName = {}, some = false, map = TV.pref("epgMap") || {};
        Object.keys(asked).forEach(function (id) { ids[id] = 1; });
        Object.keys(map).forEach(function (k) { if (map[k] && map[k].id) ids[map[k].id] = 1; });       // chosen by hand
        ((cat && cat.epg) || []).forEach(function (e) { if (e.url === g.url) src[e.src] = 1; });
        return eachSliced(((cat && cat.live.chans) || []).filter(function (c) { return src[c.src]; }), function (c) {
            if (c.epg) ids[c.epg] = 1;
            if (!c.epg || names[c.epg] === undefined) { byName[fold(c.cname || c.name)] = 1; some = true; }
        }).then(function () { return some ? eachSliced(Object.keys(names), function (id) { if (!ids[id] && byName[fold(names[id])]) ids[id] = 1; }) : null; })
            .then(function () { return Object.keys(ids); });
    }
    function readGuide(g, asked) {
        if (g.job) return g.job;
        g.job = inTurn(function () {
            var now = Date.now(), gen = now.toString(36), n = 0, t0 = now, idx = { v: 1, url: g.url, at: now, gen: gen, n: 0, ids: {}, asked: {}, names: {}, total: 0 }, mem = {}, memSize = 0;
            return open(g.url).then(function (src) {
                return TV.readers.run(src, { t: "start", mode: "guide", from: now - 6 * HOUR, to: now + 3 * DAY, plotTo: now + (TV.data.big && TV.data.big() ? 12 : 30) * HOUR, room: room() }, {
                    names: function (l) {
                        Object.keys(l).forEach(function (id) { idx.names[id] = l[id]; });
                        return wanted(g, l, asked).then(function (ids) { ids.forEach(function (id) { idx.asked[id] = 1; }); return ids; });
                    },
                    rows: function (m) {
                        var k = n++;
                        m.ids.forEach(function (id) { (idx.ids[id] = idx.ids[id] || []).push(k); });
                        return TV.idb.set("gf:" + g.h + ":" + gen + ":" + k, m.s).then(function (kept) {
                            if (kept !== false) return;
                            memSize += m.s.length;                  // the screen's storage is full: in memory, a little
                            if (memSize < 6e6) mem[k] = m.s;
                        });
                    }
                });
            }).then(function (end) {
                var old = g.idx;
                idx.n = n; idx.total = end.count; idx.at = Date.now();
                g.idx = idx; g.parts = mem; g.last = [];
                TV.log("guide file: " + Object.keys(idx.names).length + " channels in it, " + Object.keys(idx.ids).length + " kept, " + end.count + " programmes, " + Math.round(end.size / 1e5) / 10 + " MB, in " + Math.round((Date.now() - t0) / 1000) + " s");
                return TV.idb.set("gf:" + g.h, idx).then(function () { return tidy(g, old && old.gen); });
            }, function (e) {
                for (var i = 0; i < n; i++) TV.idb.del("gf:" + g.h + ":" + gen + ":" + i);
                throw e;
            });
        });
        function over() { g.job = null; }
        g.job.then(over, over);
        return g.job;
    }
    // the parts of the copy before go; the copies of guides no playlist has any more too
    function tidy(g, gen) {
        var book = TV.load("guideFiles", {}) || {}, cat = TV.data.catalog(), used = {}, p = [];
        ((cat && cat.epg) || []).forEach(function (e) { if (e.url) used[hash(e.url)] = 1; });
        if (gen && gen !== g.idx.gen) p.push(TV.idb.prune("gf:" + g.h + ":" + gen));
        book[g.h] = Date.now();
        Object.keys(book).forEach(function (h) { if (h !== g.h && !used[h] && Date.now() - book[h] > 2 * DAY) { delete book[h]; p.push(TV.idb.del("gf:" + h), TV.idb.prune("gf:" + h + ":")); } });
        TV.save("guideFiles", book);
        return Promise.all(p).then(null, function () {});
    }
    function part(g, idx, k) {
        for (var i = 0; i < g.last.length; i++) if (g.last[i].k === k && g.last[i].gen === idx.gen) return Promise.resolve(g.last[i].v);
        return Promise.resolve(g.parts[k] || TV.idb.get("gf:" + g.h + ":" + idx.gen + ":" + k)).then(function (s) {
            var v = null;
            try { v = s ? JSON.parse(s) : null; } catch (e) {}
            if (!v) { g.idx = null; throw new Error("the guide's copy is gone"); }                   // the storage was emptied: read again next time
            g.last.push({ k: k, gen: idx.gen, v: v });
            if (g.last.length > 2) g.last.shift();
            return v;
        });
    }
    /* A programme without its end ("stop": XMLTV lets it come so) lasts until the channel's next one starts, the last one an
       hour (service.js guideEnds). l: a channel's programmes, as they are in the file; those of from to to are given back. */
    function ends(l, from, to) {
        if (l.every(function (r) { return r[1] > r[0]; })) return l;
        l = l.slice().sort(function (a, b) { return a[0] - b[0]; });
        return l.map(function (r, i) {
            if (r[1] > r[0]) return r;
            for (var k = i + 1; k < l.length && l[k][0] === r[0];) k++;
            r = r.slice(); r[1] = k < l.length ? l[k][0] : r[0] + HOUR;
            return r;
        }).filter(function (r) { return r[1] >= from && r[0] <= to; });
    }
    function answer(g, ids, from, to, names, plotTo, stale) {
        var idx = g.idx, out = { v: 2, chans: {}, total: idx.total, at: idx.at }, by = {}, many = {};
        if (names) out.names = idx.names;
        if (stale) out.stale = true;
        ids.forEach(function (id) { var l = idx.ids[id]; if (!l) return; if (l.length > 1) many[id] = 1; l.forEach(function (k) { (by[k] = by[k] || []).push(id); }); });
        return Object.keys(by).reduce(function (p, k) {
            return p.then(function () { return part(g, idx, +k); }).then(function (v) {
                by[k].forEach(function (id) {
                    var l = v[id] || [], o = out.chans[id] = out.chans[id] || [];
                    for (var i = 0; i < l.length; i++) {
                        var r = l[i];
                        if (r[1] > r[0] && (r[1] < from || r[0] > to)) continue;
                        r = r.slice();
                        if (r[0] >= plotTo) r[3] = "";
                        o.push(r);
                    }
                });
            });
        }, Promise.resolve()).then(function () {
            Object.keys(many).forEach(function (id) { if (out.chans[id]) out.chans[id].sort(function (a, b) { return a[0] - b[0]; }); });
            Object.keys(out.chans).forEach(function (id) { out.chans[id] = ends(out.chans[id], from, to); });
            return out;
        });
    }
    function epg(url, ids, from, to, names, descUntil, fresh, stale) {
        var g = guideOf(url), plotTo = typeof descUntil === "number" ? descUntil : Infinity;
        ids = ids || [];
        return g.loaded.then(function () {
            var x = g.idx, age = x ? Date.now() - x.at : Infinity, asked = {}, lacks = false;
            if (x) ids.forEach(function (id) { if (!x.asked[id] && x.names[id] !== undefined) lacks = true; });
            if (x && age < FRESH && !lacks && !(fresh && age > 60000)) return answer(g, ids, from, to, names, plotTo);
            // asked again: with the channels already kept, so the others lose nothing
            if (x) Object.keys(x.asked).forEach(function (id) { asked[id] = 1; });
            ids.forEach(function (id) { asked[id] = 1; });
            var job = readGuide(g, asked);
            if (x && stale && !fresh && !lacks) { job.then(null, function (e) { TV.log("guide file: " + e.message); }); return answer(g, ids, from, to, names, plotTo, true); }
            return job.then(function () { return answer(g, ids, from, to, names, plotTo); }, function (e) {
                if (!g.idx) throw e;
                TV.log("guide file: " + e.message + ", the copy of before stays");
                return answer(g, ids, from, to, names, plotTo, true);
            });
        });
    }

    /* Your Guides (Settings › TV Guide), matched by the channels' names: the file read once, its answer kept 3 hours. The
       public guides come from APL TV's server only, as on the web: their files are not asked for by each TV */
    function epgMatch(url, names, from, to) {
        if ((TV.pref("myGuides") || []).indexOf(url) < 0) return Promise.reject(new Error("a public guide's file: from APL TV's server only"));
        var k = "gm:" + hash(url), who = hash(names.slice().sort().join("\n"));
        return TV.idb.get(k).then(function (x) {
            if (x && x.who === who && Date.now() - x.at < FRESH && x.s) return JSON.parse(x.s);
            return inTurn(function () {
                return open(url).then(function (src) { return TV.readers.run(src, { t: "start", mode: "match", names: names, from: from, to: to }); }).then(function (m) {
                    if (m.s.length < 8e6) TV.idb.set(k, { at: Date.now(), who: who, s: m.s });
                    return JSON.parse(m.s);
                });
            });
        }).then(function (j) { Object.keys(j.chans).forEach(function (n) { j.chans[n] = ends(j.chans[n], from, to); }); return j; });
    }

    /* ---------- the phone page, on APL TV's site ----------
       The code on the screen is an address with a key after "#", which a browser never sends. What the phone sends is locked
       with that key (AES-GCM) and left for an hour at most in boxes of the accounts server (/v1/move), given once; the
       boxes' names come from the key too: the server knows neither. Box "0": the playlist; a file's pieces are in others, before it. */
    var S = global.crypto && global.crypto.subtle, session = null;
    function b64u(a) { var s = "", i; a = new Uint8Array(a); for (i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
    function unb64u(s) { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; var b = atob(s), a = new Uint8Array(b.length), i; for (i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
    function utf8(s) { return new TextEncoder().encode(s); }
    // a box of this code, open: null when the phone has not left it yet (tools/account/worker.js sendPage leave)
    function box(s, place) {
        return S.digest("SHA-256", utf8("apl-tv-send-id:" + s.key + ":" + place)).then(function (h) {
            return TV.http(ACCOUNT + "/v1/move/" + b64u(h), { timeout: 30000 });
        }).then(function (r) {
            if (r.status === 404) return null;
            if (r.status !== 200) throw httpError(r.status);
            var p = String(JSON.parse(r.text).data).split(".");
            return S.decrypt({ name: "AES-GCM", iv: unb64u(p[0]), additionalData: utf8("apl-tv-send:" + place) }, s.aes, unb64u(p[1])).then(function (b) { return new Uint8Array(b); });
        });
    }
    /* the same code for a while when the page is opened again (it is drawn twice at times, and a phone may send just after it
       was left): what was sent meanwhile is still in its box. A code that brought something is never shown again */
    function start() {
        if (!S || !global.TextEncoder) return Promise.reject(new Error("crypto"));
        var s = session;
        if (!s || s.item || Date.now() - s.at > 40 * 60000) {
            s = session = { key: b64u(global.crypto.getRandomValues(new Uint8Array(16))), at: Date.now(), item: null, got: [], n: 0 };
            s.ready = S.importKey("raw", unb64u(s.key), "AES-GCM", false, ["decrypt"]);
        }
        s.on = Date.now(); s.next = 0;
        return s.ready.then(function (k) {
            s.aes = k;
            return { token: s.key.slice(0, 6), key: s.key, urls: [ACCOUNT + "/send#" + s.key], files: true };
        });
    }
    function pending(token, key) {
        var s = session, now = Date.now();
        if (!s || s.key !== key) return Promise.resolve({ expired: true });
        if (s.item) return piece(s);
        if (now - s.at > HOUR) return Promise.resolve({ expired: true });
        if (now < s.next) return Promise.resolve({ items: [] });
        // every 3 s, then less and less often when nobody scans the code
        s.next = now + (now - s.on < 4 * 60000 ? 2800 : now - s.on < 12 * 60000 ? 6000 : 15000);
        return box(s, "0").then(function (u) {
            if (!u) return { items: [] };
            var o = null, it;
            try { o = JSON.parse(new TextDecoder("utf-8").decode(u)); } catch (e) {}
            if (o) { delete o.parts; if (o.boxes > 0 && o.file) o.parts = 1; }                       // the same checks as what comes over the Wi-Fi
            it = o && before.phoneItem(o);
            if (!it) { session = null; return { expired: true }; }
            if (!it.file) { session = null; return { items: [it] }; }
            delete it.parts;
            s.item = it; s.n = Math.min(40, Math.floor(+o.boxes)); s.tag = String(o.tag || "").replace(/[^\w-]/g, "").slice(0, 24);
            return { items: [], more: true };
        });
    }
    // a file's pieces, one after the other, then its text
    function piece(s) {
        function whole(t) { session = null; s.item.text = t; return { items: [s.item] }; }
        if (s.got.length < s.n) return box(s, s.tag + ":" + (s.got.length + 1)).then(function (u) { if (!u) return whole(""); s.got.push(u); return { items: [], more: true }; }, function (e) { TV.log("phone page: " + e.message); return whole(""); });
        return TV.readers.run(TV.readers.pieces(s.got), { t: "start", mode: "raw" }).then(function (m) { return whole(m.s); }, function (e) { TV.log("phone page: " + e.message); return whole(""); });
    }

    function none() { return Promise.resolve(); }
    TV.helper = {
        WEB: true,                                              // js/nuvio.js: a request by the app itself first, then nvFetch
        PORT: 0,
        YT: ACCOUNT + "/yt",                                    // js/core.js TV.ytPage
        hasBt: function () { return false; },
        start: none,
        ready: none,
        down: function () { return false; },
        isOld: function () { return false; },
        version: function () { return "none"; },
        onOld: function () {},
        fetch: function (url, timeout) { return viaRelay(url, null, timeout); },
        sget: function (url, headers, timeout) { return viaRelay(url, headers, timeout); },
        nvFetch: function (o) {
            return relay(o, (o.t || 20000) + 5000).then(function (r) { return { status: r.status, url: String(o.url), headers: {}, body: r.text || "" }; });
        },
        xlist: xlist,
        xlistMiss: function () { return miss; },
        epg: epg,
        epgMatch: epgMatch,
        phoneItem: before.phoneItem,
        session: start,
        pending: pending,
        close: function () { if (session && session.item) session = null; return none(); }     // left in the middle of a file: another code next time
    };
    TV.log("no helper in this package: the relay at " + RELAY.replace(/^https?:\/\//, "") + " for what the app may not read itself");
})(window);

/* ============================================================
   podcasts.js: (3.0) podcasts, with a video or with sound only,
   without any playlist. Here: the feeds (RSS, read by us), what is
   kept (the shows followed, where each episode was left), the
   directory a search asks, and the sound that goes on while you
   browse. The pages are in js/podcastpages.js.
   A feed is asked for by the screen itself, at the address its maker
   gives: nothing goes through a server of ours (a browser's version
   has to go through its relay when the feed does not let pages in).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t;
    var MAX = 100;                         // the newest episodes kept of a show
    var CAP = 26e6;                        // characters read of one feed at most (the biggest seen: 10 million)

    /* ---------- the feed's words ---------- */
    var NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "\u2019", lsquo: "\u2018", rdquo: "\u201d", ldquo: "\u201c", hellip: "\u2026", ndash: "-", mdash: "-", eacute: "\u00e9", egrave: "\u00e8",
        agrave: "\u00e0", ccedil: "\u00e7", ecirc: "\u00ea", ocirc: "\u00f4", ucirc: "\u00fb", icirc: "\u00ee", acirc: "\u00e2", uuml: "\u00fc", ouml: "\u00f6", auml: "\u00e4", szlig: "\u00df", aacute: "\u00e1", iacute: "\u00ed", oacute: "\u00f3", uacute: "\u00fa", ntilde: "\u00f1", atilde: "\u00e3", otilde: "\u00f5" };
    function decode(s) {
        s = String(s || "");
        if (s.indexOf("&") < 0) return s;
        return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (m, e) {
            if (e.charAt(0) !== "#") return Object.prototype.hasOwnProperty.call(NAMED, e) ? NAMED[e] : NAMED[e.toLowerCase()] || m;
            var n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            if (!(n > 0) || n > 0x10ffff) return "";
            return n > 0xffff ? String.fromCharCode(0xd800 + ((n - 0x10000) >> 10), 0xdc00 + ((n - 0x10000) & 0x3ff)) : String.fromCharCode(n);
        });
    }
    // a value as written in the feed: its CDATA opened, else its entities read
    function raw(s) {
        s = String(s || "");
        if (s.indexOf("<![CDATA[") < 0) return decode(s);
        return s.replace(/<!\[CDATA\[([\s\S]*?)(\]\]>|$)/g, "$1");
    }
    // plain words out of it, whatever HTML is inside; max: cut at a word
    function plain(s, max) {
        s = raw(String(s || "").slice(0, max ? max * 8 + 400 : 4000));
        s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<(br|\/p|\/li|\/h\d|\/div)\b[^>]*>/gi, " ").replace(/<\/?[a-z!][^>]*(>|$)/gi, "");
        s = decode(decode(s)).replace(/[\u2012-\u2015]/g, "-").replace(/[\s\u200b\ufeff]+/g, " ").trim();
        if (max && s.length > max) { var c = s.lastIndexOf(" ", max); s = s.slice(0, c > max * 0.6 ? c : max).replace(/[\s,;:.-]+$/, "") + "\u2026"; }
        return s;
    }
    var TAGS = {};
    // the first <name>…</name> of a piece of the feed: found by its text, whatever the rest is worth as XML
    function tag(s, name) {
        var r = TAGS[name] || (TAGS[name] = new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + "\\s*>", "i")), m = r.exec(s);
        return m ? m[1] : "";
    }
    function attr(t, name) { var m = new RegExp("(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", "i").exec(t); return m ? decode(m[1] !== undefined ? m[1] : m[2]).trim() : ""; }
    // an address the screen may open: http and https only
    function web(u) { u = String(u || "").trim(); if (u.indexOf("//") === 0) u = "https:" + u; return /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : ""; }
    function yes(s) { return /^\s*(yes|true|explicit)\s*$/i.test(raw(s)); }
    // "3093", "51:33", "1:17:05": in seconds; what can't be a length (over a day): 0
    function seconds(s) {
        s = raw(s).trim();
        var p = /^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(s) ? s.split(":") : /^\d+(\.\d+)?$/.test(s) ? [s] : [], n = 0;
        p.forEach(function (x) { n = n * 60 + (parseFloat(x) || 0); });
        return n > 0 && n < 90000 ? Math.round(n) : 0;
    }
    var MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
    function when(s) {
        s = raw(s).trim();
        var t = Date.parse(s), m;
        if (t > 0) return t;
        m = /(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/i.exec(s);
        return m && MONTHS[m[2].toLowerCase()] !== undefined ? Date.UTC(+m[3], MONTHS[m[2].toLowerCase()], +m[1], +m[4] || 0, +m[5] || 0) : 0;
    }
    // a short name for a long one (an episode's own id, a feed's address): what is kept and synced stays small
    function hash(s) {
        var a = 0x811c9dc5, b = 0x1b873593, i, c;
        s = String(s);
        for (i = 0; i < s.length; i++) { c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 13; }
        return (a >>> 0).toString(36) + (b >>> 0).toString(36);
    }
    function idOf(u) { return hash(String(u || "").trim().replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase()); }

    /* Podcasting 2.0's other version of an episode with a picture: HLS first (it follows the connection), then the
       best MP4 up to 1080p, then one that says no size, then a bigger one */
    function videoOf(item) {
        var best = null, re = /<podcast:alternateEnclosure\b([^>]*[^\/])>([\s\S]*?)<\/podcast:alternateEnclosure>/gi, m;
        while ((m = re.exec(item))) {
            var ty = attr(m[1], "type").toLowerCase(), hls = /mpegurl/.test(ty), h = parseInt(attr(m[1], "height"), 10) || 0, br = parseFloat(attr(m[1], "bitrate")) || 0, src = null, s, one = /<podcast:source\b([^>]*)>/gi;
            if (!hls && !/^video\/(mp4|x-m4v|quicktime)/.test(ty)) continue;
            // an HLS list of a sound: it says so by its name, or by how little it needs
            if (hls && !h && (/audio|sound/i.test(attr(m[1], "title")) || (br > 0 && br < 330000))) continue;
            while (!src && (s = one.exec(m[2]))) src = web(attr(s[1], "uri"));
            if (!src) continue;
            var score = hls ? 9000 : h > 1080 ? 100 : h ? 1000 + h : 500;
            if (!best || score > best.score) best = { u: src, score: score };
        }
        return best ? best.u : "";
    }
    function kindOf(type, url) {
        type = String(type || "").toLowerCase();
        if (/^video\/|mpegurl/.test(type)) return "v";
        if (/^audio\//.test(type)) return "a";
        var x = (/\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(String(url)) || [])[1] || "";
        return /^(mp4|m4v|mov|m3u8|webm)$/i.test(x) ? "v" : /^(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i.test(x) ? "a" : "";
    }
    /* Chapters written in the feed itself (Podlove): [[seconds, title]…] */
    function inChapters(item) {
        var out = [], re = /<psc:chapter\b([^>]*)>/gi, m;
        while ((m = re.exec(item)) && out.length < 80) { var t = attr(m[1], "title"); if (t) out.push([seconds(attr(m[1], "start").replace(/\.\d+$/, "")), plain(t, 90)]); }
        return out.length > 1 ? out : null;
    }
    /* One <item>. Kept short on purpose: i id, t title, d date, l length, u sound, v picture, im its own art, ds what it is
       about, x explicit, c its chapters' address, ch its chapters */
    function readItem(s, art) {
        var a = s.indexOf("<content:encoded"), b = a >= 0 ? s.indexOf("</content:encoded>", a) : -1, body = "";
        if (b > a) { body = s.slice(a, Math.min(b, a + 9000)); s = s.slice(0, a) + s.slice(b + 18); }          // often the longest part, and the same words again
        var e = { i: "", t: "", d: 0, l: 0, u: "", v: "" }, m, re = /<enclosure\b([^>]*)>/gi;
        while ((m = re.exec(s))) {
            var u = web(attr(m[1], "url")), k = u && kindOf(attr(m[1], "type"), u);
            if (k === "v" && !e.v) e.v = u; else if (k === "a" && !e.u) e.u = u;
        }
        if (!e.v) e.v = videoOf(s);
        if (!e.u && !e.v) return null;                                          // a written post
        e.i = hash(raw(tag(s, "guid")).trim() || e.u || e.v);
        e.t = plain(tag(s, "title"), 200) || plain(tag(s, "itunes:title"), 200) || plain(tag(s, "pubDate"), 40);
        e.d = when(tag(s, "pubDate") || tag(s, "dc:date"));
        e.l = seconds(tag(s, "itunes:duration"));
        var ds = plain(tag(s, "description"), 420) || plain(tag(s, "itunes:summary"), 420) || plain(tag(s, "itunes:subtitle"), 420) || plain(body.replace(/^<content:encoded[^>]*>/, ""), 420);
        if (ds) e.ds = ds;
        m = /<itunes:image\b([^>]*)>/i.exec(s);
        var im = m && web(attr(m[1], "href"));
        if (im && im !== art) e.im = im;
        if (yes(tag(s, "itunes:explicit"))) e.x = 1;
        m = /<podcast:chapters\b([^>]*)>/i.exec(s);
        var c = m && web(attr(m[1], "url"));
        if (c) e.c = c;
        var ch = inChapters(s);
        if (ch) e.ch = ch;
        return e;
    }
    function readHead(s) {
        var o = { n: "", by: "", im: "", ds: "", l: "", x: 0, mv: "" }, m;
        s = s.replace(/<podcast:liveItem[\s\S]*?<\/podcast:liveItem>/gi, " ");
        var box = tag(s, "image");
        m = /<itunes:image\b([^>]*)>/i.exec(s);
        o.im = (m && web(attr(m[1], "href"))) || web(raw(tag(box, "url")));
        s = s.replace(/<image(?:\s[^>]*)?>[\s\S]*?<\/image\s*>/i, " ");
        o.n = plain(tag(s, "title"), 120) || plain(tag(s, "itunes:title"), 120);
        o.by = plain(tag(s, "itunes:author"), 80);
        o.ds = plain(tag(s, "description"), 700) || plain(tag(s, "itunes:summary"), 700) || plain(tag(s, "itunes:subtitle"), 700);
        o.l = raw(tag(s, "language")).trim().slice(0, 2).toLowerCase();
        if (yes(tag(s, "itunes:explicit"))) o.x = 1;
        o.mv = web(raw(tag(s, "itunes:new-feed-url")).trim());
        return o;
    }
    /* A feed read as it comes, one <item> after the other, by its text: a feed that is not good XML is read all the same,
       and the rest of a show with 20 years of episodes is never asked for. push(text): what came; step(ms): reads for that
       long at most, true while there is more to do; full: enough is known, the download can stop. A feed that starts with
       its oldest episode is read to its end, its last ones kept. */
    function reader() {
        var buf = "", at = 0, head = null, eps = [], seen = {}, r = { full: false, read: 0, items: 0 };
        function newestFirst() {
            var n = Math.min(10, eps.length >> 1), a = 0, b = 0, i;
            for (i = 0; i < n; i++) { a += eps[i].d; b += eps[eps.length - 1 - i].d; }
            return a >= b;
        }
        function take(s) {
            var again = s.lastIndexOf("<item");                                  // an episode never closed: the next one starts inside it
            if (again > 5) { take(s.slice(0, again)); take(s.slice(again)); return; }
            var e = null;
            try { e = readItem(s, head.im); } catch (x) { TV.log("podcast: an episode could not be read: " + x.message); }
            r.items++;
            if (!e || seen[e.i]) return;
            seen[e.i] = 1;
            eps.push(e);
        }
        r.push = function (t) { if (!r.full) { buf += t; r.read += t.length; } };
        r.step = function (ms) {
            var t0 = Date.now(), n = 0;
            while (!r.full) {
                var i = buf.indexOf("<item", at);
                while (i >= 0 && !/[\s>]/.test(buf.charAt(i + 5) || ">")) i = buf.indexOf("<item", i + 5);
                if (!head) { if (i < 0) { return false; } head = readHead(buf.slice(0, i)); }
                if (i < 0) { buf = buf.slice(Math.max(at, buf.length - 5)); at = 0; return false; }
                var j = buf.indexOf("</item>", i);
                if (j < 0) { buf = buf.length - i > 4e6 ? "" : buf.slice(i); at = 0; if (r.read > CAP) r.full = true; return false; }
                take(buf.slice(i, j));
                at = j + 7;
                if (eps.length >= MAX && newestFirst()) r.full = true;
                else if (eps.length > MAX * 2) eps = eps.slice(-MAX);
                if (++n % 4 === 0 && Date.now() - t0 >= (ms || 12)) { if (at > 2e6) { buf = buf.slice(at); at = 0; } return true; }
            }
            return false;
        };
        // what was read; null: this is no podcast
        r.end = function () {
            if (!head && buf) { head = readHead(buf.slice(0, 200000)); if (!/<(rss|channel|rdf:RDF)\b/i.test(buf.slice(0, 4000))) head = null; }
            else if (head && buf.indexOf("<item", at) >= 0 && !r.full) { var i = buf.indexOf("<item", at); take(buf.slice(i)); }       // cut before its end
            if (!head) return null;
            var l = eps.slice();
            if (l.some(function (e) { return e.d; })) l = l.map(function (e, k) { return [e, k]; }).sort(function (a, b) { return b[0].d - a[0].d || a[1] - b[1]; }).map(function (x) { return x[0]; });
            head.eps = l.slice(0, MAX);
            head.v = 0;
            head.eps.forEach(function (e) { if (e.v) head.v++; });
            return head;
        };
        return r;
    }

    /* ---------- the feeds asked for ---------- */
    function hostOf(u) { return (/^https?:\/\/([^\/?#]+)/i.exec(String(u)) || [])[1] || "?"; }          // all a log says of an address
    /* One request, its text read as it comes. The page reads the whole text again each time it looks at it: it looks when
       half as much more has come, not at each packet */
    function pull(url, r, timeout) {
        return new Promise(function (ok, no) {
            var x = new XMLHttpRequest(), seen = 0, over = false, busy = false, last = false, timer = null;
            function alive() { clearTimeout(timer); timer = setTimeout(function () { end(new Error("timeout")); }, timeout); }
            function end(e) {
                if (over) return;
                over = true; clearTimeout(timer);
                x.onreadystatechange = x.onprogress = null;
                try { x.abort(); } catch (z) {}
                if (e) no(e); else ok(r);
            }
            function work() {
                if (over) return;
                busy = r.step(12);
                if (busy) { setTimeout(work, 4); return; }
                if (r.full || last) end();
            }
            function look() {
                var t = "";
                try { t = x.responseText || ""; } catch (e) { return; }
                if (t.length > seen) { r.push(t.slice(seen)); seen = t.length; }
                if (!busy) work();
            }
            x.open("GET", url, true);
            x.onprogress = function (e) { alive(); if (x.status && (x.status < 200 || x.status >= 300)) return; if ((e.loaded || 0) >= Math.max(250000, seen * 1.5)) look(); };
            x.onreadystatechange = function () {
                if (x.readyState !== 4 || over) return;
                if (x.status < 200 || x.status >= 300) { var er = new Error("HTTP " + x.status); er.status = x.status; end(er); return; }
                last = true; look();
            };
            alive();
            try { x.send(null); } catch (e) { end(e); }
        });
    }
    /* A feed: asked by the page itself, else by the helper of this screen (many hosts don't let a page in), else, in a
       browser, by its relay */
    function fetchFeed(url) {
        var r = reader(), t0 = Date.now();
        function done(x) {
            var f = x.end();
            if (!f) { var e = new Error("no podcast"); e.none = true; throw e; }
            TV.log("podcast: " + hostOf(url) + ": " + f.eps.length + " episodes of " + x.items + " read, " + f.v + " with a picture, " + Math.round(x.read / 1000) + " k characters in " + (Date.now() - t0) + " ms");
            return f;
        }
        return pull(url, r, 20000).then(done, function (e) {
            var H = TV.helper;
            if (!H || !H.fetch || (e.status && e.status !== 401 && e.status !== 403 && e.status !== 406)) throw e;
            r = reader();
            if (H.WEB) return H.fetch(url, 60000).then(function (t) { r.push(t); return new Promise(function (ok) { (function go() { if (r.step(12)) setTimeout(go, 4); else ok(r); })(); }); }).then(done);
            return H.ready().then(function () { return pull(H.base() + "/fetch?u=" + encodeURIComponent(url) + "&t=60000", r, 30000); }).then(done);
        });
    }

    /* ---------- what is kept ----------
       "podcasts" (this profile's, synced): s: { show: { u its address, n name, i art, f followed, a 1: its sound preferred, at } },
       e: { episode: { p show, t seconds in, d length, x 1: played, at } }. Ids, addresses and places, nothing else. The
       episodes themselves are only on the screen (IndexedDB "pod:"), read again from the feed when they are not there. */
    function kid() { return !!(TV.profiles && TV.profiles.isKid && TV.profiles.isKid()); }
    function mem() { var d = TV.load("podcasts", null); if (!d || typeof d !== "object") d = {}; if (!d.s) d.s = {}; if (!d.e) d.e = {}; return d; }
    var KEEP = 300;
    function store(d) {
        var k = Object.keys(d.e), now = Date.now();
        if (k.length > KEEP) k.sort(function (a, b) { return (d.e[a].at || 0) - (d.e[b].at || 0); }).slice(0, k.length - KEEP).forEach(function (x) { delete d.e[x]; });
        var used = {};
        for (var e in d.e) used[d.e[e].p] = 1;
        for (var s in d.s) if (!d.s[s].f && !used[s] && now - (d.s[s].at || 0) > 60 * 86400000) delete d.s[s];
        TV.save("podcasts", d);
    }
    function changed(what) { heard.forEach(function (f) { try { f(what); } catch (e) { TV.log("podcast: " + e.message); } }); }
    var heard = [];
    function noteShow(d, sh) {
        var o = d.s[sh.id] || (d.s[sh.id] = { f: 0 });
        o.u = sh.u; o.n = String(sh.n || "").slice(0, 90); if (sh.im) o.i = sh.im.length < 400 ? sh.im : ""; o.at = Date.now();
        return o;
    }
    function follows(id) { var s = mem().s[id]; return !!(s && s.f); }
    function follow(sh, on) { var d = mem(); noteShow(d, sh).f = on ? 1 : 0; store(d); changed("follow"); if (TV.homeRows && TV.homeRows.changed) TV.homeRows.changed(); }
    function shown(id, s) { return { id: id, u: s.u, n: s.n, im: s.i || "" }; }
    function mine() {
        var d = mem(), out = [];
        for (var k in d.s) if (d.s[k].f && d.s[k].u && (!kid() || kidShow(k))) out.push(shown(k, d.s[k]));
        return out.sort(function (a, b) { return String(a.n).toLowerCase() < String(b.n).toLowerCase() ? -1 : 1; });
    }
    function showOf(id) { var s = mem().s[id]; return s && s.u ? shown(id, s) : starters().filter(function (x) { return x.id === id; })[0] || null; }
    function place(ep) { return mem().e[ep.i] || null; }
    // where an episode is: pos and len in seconds; done: played to its end (or said so)
    function setPlace(sh, ep, pos, len, done) {
        var d = mem(), o = { p: sh.id, t: Math.round(pos) || 0, d: Math.round(len) || ep.l || 0, at: Date.now() };
        if (done) { o.x = 1; o.t = 0; }
        if (!d.s[sh.id]) noteShow(d, sh);
        d.e[ep.i] = o;
        store(d);
        keepEp(sh, ep);
    }
    function mark(sh, ep, played) { setPlace(sh, ep, 0, ep.l, played); changed("place"); homeLater(); }
    function forget(ep) { var d = mem(); delete d.e[ep.i]; store(d); changed("place"); homeLater(); }
    function homeLater() { var h = TV.views && TV.views.home; if (h && h.later) h.later(); }
    // its sound rather than its picture, for a show that has both: asked once (its menu), then kept
    function listens(id) { var s = mem().s[id]; return !!(s && s.a); }
    function setListens(sh, on) { var d = mem(), o = d.s[sh.id] || noteShow(d, sh); if (on) o.a = 1; else delete o.a; o.at = Date.now(); store(d); }

    /* The book: the episodes the rows show (begun, and the newest of the shows followed), so that Home and the page have
       them at once, without opening each show's own list. Only on this screen. */
    var book = { eps: {}, last: {} }, bookP = null, bookT = null;
    function ready() {
        if (!bookP) bookP = Promise.resolve(TV.idb && TV.idb.get ? TV.idb.get("pod:book") : null).then(function (b) {
            if (b && b.eps && b.last) { for (var k in book.eps) b.eps[k] = book.eps[k]; for (var l in book.last) b.last[l] = book.last[l]; book = b; }
        }, function () {});
        return bookP;
    }
    function keepEp(sh, ep) { book.eps[ep.i] = { p: sh.id, e: ep }; saveBook(); }
    function saveBook() {
        if (bookT) return;
        bookT = setTimeout(function () {
            bookT = null;
            ready().then(function () {
                var d = mem(), want = {}, k;
                for (k in d.e) if (!d.e[k].x) want[k] = 1;
                for (k in book.last) { if (d.s[k] && d.s[k].f) book.last[k].ids.forEach(function (i) { want[i] = 1; }); else if (Date.now() - book.last[k].at > 7 * 86400000) delete book.last[k]; }
                for (k in book.eps) if (!want[k] && !(now && now.ep.i === k)) delete book.eps[k];
                if (TV.idb && TV.idb.set) TV.idb.set("pod:book", book);
            });
        }, 1500);
    }
    var open = {}, order = [];                       // the shows opened last, in memory (three on a TV)
    function hold(id, f) {
        open[id] = f; order = order.filter(function (x) { return x !== id; }); order.push(id);
        while (order.length > 3) delete open[order.shift()];
    }
    if (TV.onMemoryLow) TV.onMemoryLow(function () { open = {}; order = []; });
    var asking = {};
    /* A show's list: what this screen has of it at once (cached(f)), then the feed again when that is older than an hour
       (fresh: now). A promise of the newest list; the one it has when the feed does not answer */
    function load(sh, o) {
        o = o || {};
        var had = open[sh.id] ? Promise.resolve(open[sh.id]) : Promise.resolve(TV.idb && TV.idb.get ? TV.idb.get("pod:" + sh.id) : null).then(null, function () { return null; });
        return had.then(function (c) {
            if (c && c.f && c.f.eps) { hold(sh.id, c); if (o.cached) o.cached(c.f); if (!o.fresh && Date.now() - c.at < (o.age || 3600000)) return c.f; } else c = null;
            if (!asking[sh.id]) asking[sh.id] = fetchFeed(sh.u).then(function (f) {
                delete asking[sh.id];
                // an episode begun that the newest hundred no longer has: kept
                var have = {}, d = mem();
                f.eps.forEach(function (e) { have[e.i] = 1; });
                if (c) c.f.eps.forEach(function (e) { var p = d.e[e.i]; if (!have[e.i] && p && !p.x) f.eps.push(e); });
                var n = { at: Date.now(), f: f };
                hold(sh.id, n);
                if (TV.idb && TV.idb.set) TV.idb.set("pod:" + sh.id, n);
                learn(sh, f);
                return f;
            }, function (e) { delete asking[sh.id]; throw e; });
            return asking[sh.id].then(null, function (e) { TV.log("podcast: " + hostOf(sh.u) + ": " + (e && e.message)); if (c) return c.f; throw e; });
        });
    }
    // what a feed just read tells: its newest episodes, the show's name and art of now, its new address
    function learn(sh, f) {
        var d = mem(), s = d.s[sh.id], moved = f.mv && idOf(f.mv) !== idOf(sh.u);
        sh.n = f.n || sh.n; sh.im = f.im || sh.im;
        if (moved) { TV.log("podcast: " + hostOf(sh.u) + " moved to " + hostOf(f.mv)); sh.u = f.mv; }
        if (s && (s.n !== String(sh.n).slice(0, 90) || (sh.im && s.i !== sh.im) || moved)) { var at = s.at; noteShow(d, sh).at = moved ? Date.now() : at; TV.save("podcasts", d); }
        var ids = f.eps.slice(0, 5).map(function (e) { book.eps[e.i] = { p: sh.id, e: e }; return e.i; });
        f.eps.forEach(function (e) { var p = d.e[e.i]; if (p && !p.x) book.eps[e.i] = { p: sh.id, e: e }; });
        book.last[sh.id] = { at: Date.now(), ids: ids };
        saveBook();
    }
    function okFor(x) { return !kid() || (kidShow(x.show.id) && !x.ep.x); }
    function pair(id) { var b = book.eps[id], sh = b && showOf(b.p); return sh ? { id: "pod:" + id, show: sh, ep: b.e } : null; }
    // what is playing first, then the episodes begun, the last one touched first
    function begun() {
        var d = mem(), out = [];
        Object.keys(d.e).filter(function (k) { return !d.e[k].x && (d.e[k].t >= 15 || (now && now.ep.i === k)); }).sort(function (a, b) { return d.e[b].at - d.e[a].at; }).forEach(function (k) { var x = pair(k); if (x && okFor(x)) out.push(x); });
        if (now && !out.some(function (x) { return x.ep.i === now.ep.i; }) && okFor(now)) out.unshift({ id: "pod:" + now.ep.i, show: now.show, ep: now.ep });
        return out.slice(0, 20);
    }
    // the episodes of the last three weeks of the shows followed, neither played nor begun; two a show
    function news() {
        var d = mem(), out = [], since = Date.now() - 21 * 86400000;
        mine().forEach(function (s) {
            var l = book.last[s.id], n = 0;
            (l ? l.ids : []).forEach(function (i) { var x = pair(i); if (x && n < 2 && x.ep.d > since && !d.e[i] && okFor(x)) { n++; out.push(x); } });
        });
        return out.sort(function (a, b) { return b.ep.d - a.ep.d; }).slice(0, 24);
    }
    /* The shows followed asked again, one after the other, when their list is older than age; and those with an episode
       begun on another screen, which this one knows nothing of. Never under a video. */
    var going = null;
    function refresh(age) {
        if (going) return going;
        going = ready().then(function () {
            var d = mem(), todo = mine().filter(function (s) { return !book.last[s.id] || Date.now() - book.last[s.id].at > age; }), have = {};
            todo.forEach(function (s) { have[s.id] = 1; });
            for (var k in d.e) { var p = d.e[k].p; if (!d.e[k].x && !book.eps[k] && !have[p] && showOf(p) && !(book.last[p] && Date.now() - book.last[p].at < 86400000)) { have[p] = 1; todo.push(showOf(p)); } }
            return new Promise(function (ok) {
                (function next() {
                    var s = todo.shift();
                    if (!s) { ok(); return; }
                    if (TV.osd && TV.osd.isOpen && TV.osd.isOpen()) { setTimeout(function () { todo.unshift(s); next(); }, 20000); return; }
                    load(s, { fresh: true }).then(function () { changed("news"); homeLater(); }, function () {}).then(function () { setTimeout(next, 300); });
                })();
            });
        }).then(function () { going = null; }, function () { going = null; });
        return going;
    }

    /* ---------- finding a show ---------- */
    /* The directory a search asks, behind this one object: find(words) gives [{ u, n, im, by }]. fyyd.de is a free
       directory made for podcast players: no key, no account, open to any page (its own copies of the art are not: the
       show's own address of it is used). Podcast Index (a key), or another, takes
       its place here and nothing else changes. (Apple's has far more shows, but its terms are for promoting its store.) */
    var directory = {
        name: "fyyd",
        find: function (words) {
            return TV.fetchJSON("https://api.fyyd.de/0.2/search/podcast?count=30&title=" + encodeURIComponent(words), { timeout: 15000 }).then(function (j) {
                return (j && Array.isArray(j.data) ? j.data : []).map(function (x) { return { u: web(x.xmlURL), n: plain(x.title, 120), im: web(x.imgURL), by: plain(x.author, 80), at: Date.parse(x.lastpub) || 0 }; });
            });
        }
    };
    var found = {};
    function fold(s) { return TV.smart && TV.smart.fold ? TV.smart.fold(String(s || "")) : String(s || "").toLowerCase(); }
    // yours and the starting ones with these words in their name, at once, nothing asked
    function known(q) {
        var f = fold(q).trim(), seen = {}, out = [];
        if (f.length < 2) return out;
        mine().concat(starters()).forEach(function (s) { if (!seen[s.id] && fold(s.n + " " + (s.by || "")).indexOf(f) >= 0) { seen[s.id] = 1; out.push(s); } });
        return out;
    }
    function search(q) {
        var first = known(q), key = fold(q).trim();
        if (kid()) return Promise.resolve(first);
        function all(l) {
            var seen = {};
            first.forEach(function (s) { seen[s.id] = 1; });
            // a show that said nothing for four years goes after the others
            var old = Date.now() - 4 * 365 * 86400000;
            l = l.filter(function (x) { return x.u && x.n; }).map(function (x) { return { id: idOf(x.u), u: x.u, n: x.n, im: x.im, by: x.by, old: x.at > 0 && x.at < old ? 1 : 0 }; });
            return first.concat(l.filter(function (x) { return !x.old; }), l.filter(function (x) { return x.old; })).filter(function (x, i) { if (i < first.length) return true; if (seen[x.id]) return false; seen[x.id] = 1; return true; });
        }
        if (found[key]) return Promise.resolve(all(found[key]));
        return directory.find(q).then(function (l) { if (Object.keys(found).length > 20) found = {}; found[key] = l; return all(l); }, function (e) {
            TV.log("podcast: " + directory.name + ": " + (e && e.message));
            if (first.length) return first;
            throw e;
        });
    }
    /* An address typed: a feed, a list of shows (OPML, what podcast apps export), or a site that names its feed.
       { show, feed } or { list: [shows] } */
    function byAddress(u, hop) {
        u = String(u || "").trim();
        u = web(/^(feed|pcast|podcast|itpc):\/\//i.test(u) ? u.replace(/^[a-z]+:\/\//i, "https://") : /^feed:https?:/i.test(u) ? u.slice(5) : /^[a-z]+:\/\//i.test(u) ? u : "https://" + u);
        if (!u) return Promise.reject(new Error("address"));
        var sh = { id: idOf(u), u: u, n: "", im: "" };
        return fetchFeed(u).then(function (f) {
            sh.n = f.n || hostOf(u); sh.im = f.im; hold(sh.id, { at: Date.now(), f: f });
            if (TV.idb && TV.idb.set) TV.idb.set("pod:" + sh.id, { at: Date.now(), f: f });
            return { show: sh, feed: f };
        }, function (e) {
            if (!e || !e.none) throw e;
            return TV.fetchText(u, { timeout: 25000 }).then(function (t) {
                var l = opml(t);
                if (l.length) return { list: l };
                var m = /<link\b[^>]*type\s*=\s*["']application\/rss\+xml["'][^>]*>/i.exec(t.slice(0, 400000)), h = m && attr(m[0].replace(/^<link/i, ""), "href");
                if (h && !hop) { if (h.indexOf("//") === 0) h = "https:" + h; if (!/^https?:/i.test(h)) h = (h.charAt(0) === "/" ? /^https?:\/\/[^\/]+/i.exec(u)[0] : u.replace(/[?#].*$/, "").replace(/[^\/]*$/, "")) + h; return byAddress(h, true); }
                throw e;
            });
        });
    }
    function opml(t) {
        var out = [], seen = {}, re = /<outline\b([^>]*)>/gi, m;
        if (!/<opml\b/i.test(String(t).slice(0, 3000))) return out;
        while ((m = re.exec(t)) && out.length < 200) { var u = web(attr(m[1], "xmlUrl")), id = u && idOf(u); if (u && !seen[id]) { seen[id] = 1; out.push({ id: id, u: u, n: plain(attr(m[1], "title") || attr(m[1], "text"), 90) || hostOf(u), im: web(attr(m[1], "imageUrl")) }); } }
        return out;
    }
    function followAll(l) { var d = mem(), n = 0; l.forEach(function (s) { if (!(d.s[s.id] && d.s[s.id].f)) n++; noteShow(d, s).f = 1; }); store(d); changed("follow"); if (TV.homeRows && TV.homeRows.changed) TV.homeRows.changed(); return n; }

    /* ---------- a few shows to start with ----------
       Each one opened and played when this list was made (node tools/podcast-check.js --live asks them all again): public
       broadcasters, space agencies, universities and well known makers. The living ones first: TED's own video feeds stopped in
       2023 (a hundred talks each). [language, theme, name, address, art, by];
       theme: v with a picture, n news, s science, h history, c cinema and culture, k for children (the only ones a kids
       profile sees), kv for children with a picture */
    var START = [
        ["en", "vn", "Democracy Now!", "https://www.democracynow.org/podcast-video.xml", "https://assets.democracynow.org/assets/DN-Podcast-VIDEO-c7653c36fee413a3bc7447af1ebd42f39f27f1dfd49f2e60f389c3f31a70a448.jpg", "Democracy Now!"],
        ["en", "vs", "This Week in Tech", "https://feeds.twit.tv/twit_video_hd.xml", "https://elroy.twit.tv/sites/default/files/styles/twit_album_art_2048x2048/public/images/shows/This%20Week%20in%20Tech/album_art/hd/TWIT_albumart_standard_video.jpg", "TWiT"],
        ["en", "vs", "LINUX Unplugged", "https://feeds.jupiterbroadcasting.com/lup", "https://assets.fireside.fm/file/fireside-images/podcasts/images/f/f31a453c-fa15-491f-8618-3f71f1d565e5/cover.jpg", "Jupiter Broadcasting"],
        ["en", "vs", "Security Now", "https://feeds.twit.tv/sn_video_hd.xml", "https://elroy.twit.tv/sites/default/files/styles/twit_album_art_2048x2048/public/images/shows/Security%20Now/album_art/hd/SN_albumart_standard_video.jpg", "TWiT"],
        ["en", "vs", "TED Talks Science", "https://feeds.feedburner.com/iTunesPodcastTTScienceMedicine", "http://images.ted.com/images/ted/podcast/en/TED_Collections_Science_and_Medicine.png", "TED"],
        ["en", "kv", "TED Talks for Kids", "https://feeds.feedburner.com/iTunesPodcastTTKidsFamily", "http://images.ted.com/images/ted/podcast/en/TED_Collections_Kids_and_Family.png", "TED"],
        ["en", "vc", "TED Talks Art", "https://feeds.feedburner.com/iTunesPodcastTTArts", "http://images.ted.com/images/ted/podcast/en/TED_Collections_Art.png", "TED"],
        ["en", "vc", "TED Talks Music", "https://feeds.feedburner.com/iTunesPodcastTTMusic", "http://images.ted.com/images/ted/podcast/en/TED_Collections_Music.png", "TED"],
        ["en", "n", "Global News Podcast", "https://podcasts.files.bbci.co.uk/p02nq0gn.rss", "http://ichef.bbci.co.uk/images/ic/3000x3000/p0pc2j9y.jpg", "BBC World Service"],
        ["en", "n", "The Daily", "https://feeds.simplecast.com/54nAGcIl", "https://image.simplecastcdn.com/images/7f2f4c05-9c2f-4deb-82b7-b538062bc22d/73549bf1-94b3-40ff-8aeb-b4054848ec1b/3000x3000/the-daily-album-art-original.jpg?aid=rss_feed", "The New York Times"],
        ["en", "n", "Planet Money", "https://feeds.npr.org/510289/podcast.xml", "https://media.npr.org/assets/img/2022/10/24/pm_new_tile_2022_sq-e543deddd0a46a98be481b46e6a72efa6b52236f.jpg?s=1400&c=66&f=jpg", "NPR"],
        ["en", "s", "NASA's Curious Universe", "https://feeds.megaphone.fm/NATIONALAERONAUTICSANDSPACEADMINISTRATION8162188566", "https://megaphone-images.spotifycdn.com/podcasts/3c25fbae-6a1b-11ef-b25e-33943a7bea28/image/40d679c7583b1f4010567b2d6bf1412e.png?max-w=3000&max-h=3000&fit=crop&auto=format,compress", "NASA"],
        ["en", "s", "Houston We Have a Podcast", "https://feeds.megaphone.fm/nationalaeronauticsandspaceadministration1776343825", "https://megaphone-images.spotifycdn.com/podcasts/65e4d56e-6a1b-11ef-b576-83eaa7bf6c9e/image/908e541f8bbe46d55e84129c5fb3d3c0.png?max-w=3000&max-h=3000&fit=crop&auto=format,compress", "NASA"],
        ["en", "s", "Radiolab", "https://feeds.simplecast.com/EmVW7VGp", "https://image.simplecastcdn.com/images/2c9187d6-9dff-4257-bc55-469cf13afd48/60a2cfed-b8ca-460b-abb8-8ab0afb3fa8c/3000x3000/radiolab-showsquare-3000x3000.jpg?aid=rss_feed", "WNYC Studios"],
        ["en", "s", "Short Wave", "https://feeds.npr.org/510351/podcast.xml", "https://media.npr.org/assets/img/2022/09/23/short-wave_tile_npr-network-01_sq-c268cdb6be92867b01c6ef7e65aed8d605525779.jpg?s=1400&c=66&f=jpg", "NPR"],
        ["en", "s", "TED Tech", "https://feeds.acast.com/public/shows/67585c62102e6d4448d44969", "https://assets.pippa.io/shows/67585c62102e6d4448d44969/show-cover.jpg", "TED"],
        ["en", "h", "In Our Time", "https://podcasts.files.bbci.co.uk/b006qykl.rss", "http://ichef.bbci.co.uk/images/ic/3000x3000/p0p8dsw0.jpg", "BBC Radio 4"],
        ["en", "c", "99% Invisible", "https://feeds.simplecast.com/BqbsxVfO", "https://image.simplecastcdn.com/images/8436e3c1-2479-4466-ac48-fa58259960bb/a6d5b177-ab5d-430d-b3f2-b393a09d8101/3000x3000/sxm-cover-99percentinvisible-r2025-3000x3000-final.jpg?aid=rss_feed", "Roman Mars"],
        ["en", "c", "The Big Picture", "https://feeds.megaphone.fm/the-big-picture", "https://megaphone-images.spotifycdn.com/podcasts/c31ba87c-781a-11ea-821b-1fddd08f6464/image/2228f230a71927e99910b49d0e72d423.jpg?max-w=3000&max-h=3000&fit=crop&auto=format,compress", "The Ringer"],
        ["en", "c", "Hidden Brain", "https://feeds.simplecast.com/kwWc0lhf", "https://image.simplecastcdn.com/images/5982e1b7-239c-4b89-81f9-49df1f33fdae/dd71b17c-82bb-441d-a979-e16975aebc1c/3000x3000/hbtilewshankarfinal_rgbsimplecast.jpg?aid=rss_feed", "Shankar Vedantam"],
        ["en", "k", "Brains On!", "https://feeds.publicradio.org/public_feeds/brains-on/rss/rss", "https://megaphone-images.spotifycdn.com/podcasts/b89ea504-34f0-11f1-b10d-d70de597c917/image/083709759cb37d3dba5b50f178545727.png?max-w=3000&max-h=3000&fit=crop&auto=format,compress", "American Public Media"],
        ["en", "k", "Wow in the World", "https://rss.art19.com/wow-in-the-world", "https://content.production.cdn.art19.com/images/14/d3/c8/dc/14d3c8dc-9cd9-48ea-9a3d-d235825a529a/4bbf0e7addb317eb4e14fcf69fce5edd2f49ad28f14c2aeedbb7793877035bbd9de7a6f013a506a24426e12d4d3ab7dd254c9cea99272b7b9962e9aab283d120.jpeg", "Tinkercast"],
        ["fr", "vc", "Passe-moi les jumelles", "https://www.rts.ch/emissions/passe-moi-les-jumelles/podcast/?flux=rss", "https://img.rts.ch/articles/2019/image/82memp-26137449.image?w=1400&h=1400&extension=.jpg", "RTS"],
        ["fr", "vn", "Temps présent", "https://www.rts.ch/emissions/temps-present/podcast/?flux=rss", "https://img.rts.ch/articles/2024/image/boqoe8-28429612.image?w=1400&h=1400&extension=.png", "RTS"],
        ["fr", "h", "Affaires sensibles", "https://radiofrance-podcast.net/podcast09/rss_13940.xml", "https://www.radiofrance.fr/pikapi/images/7b50cf5f-f5bd-4dc4-8b1d-b08666768dcf/1400x1400?1798211310121", "France Inter"],
        ["fr", "h", "Le Cours de l'histoire", "https://radiofrance-podcast.net/podcast09/rss_10076.xml", "https://www.radiofrance.fr/pikapi/images/d8dd4d3d-0d36-4b42-acf1-e99d7b29be8e/1400x1400?1798153387183", "France Culture"],
        ["fr", "s", "La Science, CQFD", "https://radiofrance-podcast.net/podcast09/rss_14312.xml", "https://www.radiofrance.fr/pikapi/images/fb6bde0d-ad13-4c59-85ac-12c714d0bf49/1400x1400?1798215455975", "France Culture"],
        ["fr", "s", "La Terre au carré", "https://radiofrance-podcast.net/podcast09/rss_10212.xml", "https://www.radiofrance.fr/pikapi/images/786780d7-1273-4959-894c-52009150c1d2/1400x1400?1798207808284", "France Inter"],
        ["fr", "s", "Autour de la question", "https://www.rfi.fr/fr/podcasts/autour-question/podcast", "https://s.rfi.fr/media/display/f79ae67c-c908-11eb-95fa-005056bff430/w:1400/p:1x1/itunes-1400x1400-autourdelaquestion.jpg", "RFI"],
        ["fr", "n", "Entendez-vous l'éco ?", "https://radiofrance-podcast.net/podcast09/rss_10081.xml", "https://www.radiofrance.fr/pikapi/images/abe6a402-dc08-474f-bd39-fbde62c46fd1/1400x1400?1798181164606", "France Culture"],
        ["fr", "k", "Une histoire et... Oli", "https://radiofrance-podcast.net/podcast09/rss_19721.xml", "https://www.radiofrance.fr/pikapi/images/e9ad5830-54bd-4400-b908-5a51daa2b96c/1400x1400?1798183203541", "France Inter"],
        ["fr", "k", "Salut l'info !", "https://radiofrance-podcast.net/podcast09/rss_20689.xml", "https://www.radiofrance.fr/pikapi/images/ff2d16ff-1fb5-495d-bef8-23ab2a378fa4/1400x1400?1798184174166", "franceinfo"],
        ["de", "vs", "Terra X Lesch & Co", "https://www.zdf.de/rss/podcast/video/zdf/dokumentation/terra-x/lesch-und-co", "http://module.zdf.de/podcasts/lesch-to-go_1400x1400.jpg", "ZDF"],
        ["de", "vn", "tagesschau 20 Uhr", "https://www.tagesschau.de/multimedia/sendung/tagesschau_20_uhr/podcast-ts2000-video-100~podcast.xml", "https://images.tagesschau.de/image/eb0b0d74-03ac-45ec-9300-0851fd6823d3/AAABohhFAFQ/AAABnSStX0g/1x1-big/sendungslogo-tagesschau-100.jpg?overlay=4b852895-4b65-4038-87ff-8b7536238128&overlayModificationDate=AAABl3iUYys&width=3000", "ARD"],
        ["de", "vn", "tagesschau in 100 Sekunden", "https://www.tagesschau.de/multimedia/sendung/tagesschau_in_100_sekunden/podcast-ts100-video-100~podcast.xml", "https://images.tagesschau.de/image/559ce6ba-91f3-495c-b36d-77115c440dd0/AAABlqrVnMw/AAABnSStX0g/1x1-big/sendungslogo-tsh-100.jpg?width=3000", "ARD"],
        ["de", "vn", "heute journal", "https://www.zdf.de/rss/podcast/video/zdf/nachrichten/heute-journal", "http://module.zdf.de/podcasts/heute-journal_1400x1400.jpg", "ZDF"],
        ["de", "kv", "logo!", "https://www.zdf.de/rss/podcast/video/zdf/kinder/logo", "http://module.zdf.de/podcasts/logo_podcast_1400.jpg", "ZDF"],
        ["de", "h", "Geschichten aus der Geschichte", "https://geschichten-aus-der-geschichte.podigee.io/feed/mp3", "https://images.podigee-cdn.net/0x,splgRQXjP4tVMmmsqeE8cazFmS-xFvgt-5s0aBlRGFzA=/https://main.podigee-cdn.net/uploads/u32411/ebdadb54-5fbd-415b-9e23-7d1a7eeb3107.jpg", "Richard Hemmer, Daniel Meßner"],
        ["de", "h", "Zeitzeichen", "https://www1.wdr.de/mediathek/audio/zeitzeichen/zeitzeichen-podcast-100.podcast", "https://www1.wdr.de/mediathek/audio/sendereihen-bilder/wdr-sendereihenbild-zeitzeichen-neu100~_v-Podcast.jpg", "WDR"],
        ["de", "h", "Terra X History", "https://cdn.julephosting.de/podcasts/1357-terra-x-history-der-podcast/feed.rss", "https://cdn.julephosting.de/podcasts/1357-terra-x-history-der-podcast/1357_cover.jpg?v=2", "ZDF"],
        ["de", "s", "Forschung aktuell", "https://www.deutschlandfunk.de/forschung-aktuell-102.xml", "https://bilder.deutschlandfunk.de/91/e0/1a/6b/91e01a6b-19e8-4dd2-8e7f-00ae5e806205/hintergrund-wissen-und-bildung-cover-100-1920x1920.jpg", "Deutschlandfunk"],
        ["de", "k", "Die Maus zum Hören", "https://kinder.wdr.de/radio/diemaus/audio/diemaus-60/diemaus-60-106.podcast", "https://www1.wdr.de/mediathek/audio/sendereihen-bilder/mausradio-sendereihenbild-podcast-1-100~_v-Podcast.jpg", "WDR"],
        ["de", "k", "Mikado", "https://www.ndr.de/fernsehen/sendungen/extra_3/podcast4223.xml", "https://images.ndr.de/image/495bcd26-078c-4cd0-85d2-c91183b3a41e/AAABlPQEqos/AAABnSStX0g/1x1-big/podcast5374.jpg?overlay=a39befe7-da38-4309-9411-ff1f6ea1391e&overlayModificationDate=AAABl3iVc2c&width=3000", "NDR"],
        ["es", "s", "A hombros de gigantes", "https://www.rtve.es/api/programas/1873/audios.rss", "https://img.rtve.es/imagenes/a-hombros-de-gigantes/01756714534585.jpg", "RNE"],
        ["es", "h", "Documentos RNE", "https://api.rtve.es/api/programas/1938/audios.rss", "https://img.rtve.es/imagenes/documentos-rne/01779444479227.jpg", "RNE"],
        ["es", "s", "Universo curioso de la NASA", "https://feeds.megaphone.fm/NATIONALAERONAUTICSANDSPACEADMINISTRATION5412631684", "https://megaphone-images.spotifycdn.com/podcasts/9b631cc8-6a1b-11ef-b25e-63d319699039/image/e7c99f340129b39a8d5ebae79c5e5f40.png?max-w=3000&max-h=3000&fit=crop&auto=format,compress", "NASA"],
        ["es", "c", "Nadie Sabe Nada", "https://fapi-top.prisasd.com/podcast/playser/nadie_sabe_nada/itunestfp/podcast.xml", "https://sdmedia.playser.cadenaser.com/playser/image/20244/29/1714384845741_290.jpeg", "SER"],
        ["pt", "s", "Naruhodo", "https://feeds.simplecast.com/hwQVm5gy", "https://image.simplecastcdn.com/images/35e2db64-2d2f-4a5b-8291-d6b12131fb3d/076e15b7-8541-4754-9e2d-952bbd93ff83/3000x3000/screenshot-2023-06-27-at-09-10-18-overview-simplecast-dashboard.jpg?aid=rss_feed", "B9"],
        ["pt", "n", "O Assunto", "https://www.omnycontent.com/d/playlist/651a251e-06e1-47e0-9336-ac5a00f41628/04561b43-753d-4784-8e19-ac8b00e86411/3036d550-85b2-4301-b1e4-ac8b00e8641f/podcast.rss", "https://www.omnycontent.com/d/playlist/651a251e-06e1-47e0-9336-ac5a00f41628/04561b43-753d-4784-8e19-ac8b00e86411/3036d550-85b2-4301-b1e4-ac8b00e8641f/image.jpg?t=1668803692&size=Large", "g1"],
        ["pt", "n", "Linha Direta", "https://www.rfi.fr/br/podcasts/linha-direta/podcast", "https://s.rfi.fr/media/display/a80b496a-1c39-11ec-8b6a-005056bf30b7/w:1400/p:1x1/podcast-3000x3000-Linha%20Direta.jpg", "RFI Brasil"],
        ["pt", "c", "NerdCast", "https://api.jovemnerd.com.br/feed-nerdcast/", "https://megaphone-images.spotifycdn.com/podcasts/4adb4810-6e35-11f0-aab6-435e1b2473fa/image/749d9ceec478a5d865f55bbfaa021532.jpg?max-w=3000&max-h=3000&fit=crop&auto=format,compress", "Jovem Nerd"],
        ["pt-pt", "n", "A História do Dia", "https://www.omnycontent.com/d/playlist/b04d3ae5-22c4-41b6-b20a-aa54000ba759/608bb2e4-5b5f-49c9-9889-ae390106b3a2/e59accef-a2c2-4942-bd26-ae390108882b/podcast.rss", "https://www.omnycontent.com/d/programs/b04d3ae5-22c4-41b6-b20a-aa54000ba759/608bb2e4-5b5f-49c9-9889-ae390106b3a2/image.jpg?size=Large", "Observador"],
        ["pt-pt", "n", "Expresso da Manhã", "https://www.omnycontent.com/d/playlist/8c0a4104-a688-4e57-91fd-ad7b00d5dddd/064a2199-5efd-4493-91fd-ad8e00d05623/d386d7cf-461c-4185-8e79-ad8e00d05636/podcast.rss", "https://www.omnycontent.com/d/programs/8c0a4104-a688-4e57-91fd-ad7b00d5dddd/064a2199-5efd-4493-91fd-ad8e00d05623/image.jpg?size=Large", "Expresso"],
        ["pt-pt", "s", "90 Segundos de Ciência", "https://www.omnycontent.com/d/playlist/f175b1e3-ecc7-4dc5-8307-b3aa008ffd8a/236ecb80-0698-4af1-8dda-b40300f6c166/6a4802dc-624d-4ce2-bec6-b40300f6c172/podcast.rss", "https://www.omnycontent.com/d/playlist/f175b1e3-ecc7-4dc5-8307-b3aa008ffd8a/236ecb80-0698-4af1-8dda-b40300f6c166/6a4802dc-624d-4ce2-bec6-b40300f6c172/image.jpg?size=Large", "RTP Antena 1"],
        ["pt-pt", "c", "Última Edição", "https://www.omnycontent.com/d/playlist/f175b1e3-ecc7-4dc5-8307-b3aa008ffd8a/e651d26a-a9f9-4a35-a3d0-b40300f6b986/0b51039e-1a92-4506-b188-b40300f6b98d/podcast.rss", "https://www.omnycontent.com/d/playlist/f175b1e3-ecc7-4dc5-8307-b3aa008ffd8a/e651d26a-a9f9-4a35-a3d0-b40300f6b986/0b51039e-1a92-4506-b188-b40300f6b98d/image.jpg?size=Large", "RTP Antena 2"],
        ["it", "s", "Scientificast", "https://www.spreaker.com/show/1762253/episodes/feed", "https://d3wo5wojvuv7l.cloudfront.net/t_rss_itunes_square_1400/images.spreaker.com/original/cb2664e61bb1d62d07ac5c8723331a20.jpg", "Scientificast"],
        ["it", "s", "Darwin", "https://feeds.simplecast.com/QGnB4yVS", "https://image.simplecastcdn.com/images/bf3b8cf6-194a-498e-a0ac-e852163b44f9/c49ef3b3-8648-495f-aaf0-fc4274b358b8/3000x3000/24ore_podcast_darwin1400.jpg?aid=rss_feed", "Radio 24"],
        ["tr", "s", "Gelecek Bilimde", "https://anchor.fm/s/7138470/podcast/rss", "https://d3t3ozftmdmh3i.cloudfront.net/staging/podcast_uploaded_nologo/1087196/1087196-1764280509653-95b59537b6a2f.jpg", "Gelecek Bilimde"],
        ["ar", "h", "اسألوا التاريخ", "https://feeds.simplecast.com/1h1JA2Dr", "https://image.simplecastcdn.com/images/86af335b-1e28-4d68-9313-3de322181594/371dbcf0-3e2e-4c7b-950f-45820fbdafe6/3000x3000/d8-b9-d8-b1-d8-b6-20-d8-a7-d9-84-d8-a8-d9-88-d8-af-d9-83-d8-a7-d8-b3-d8-aa-207.jpg?aid=rss_feed", "عبدالرحمن السويّل"],
        ["ar", "h", "تاريخ على الهامش", "https://feeds.simplecast.com/eFsWh2P_", "https://image.simplecastcdn.com/images/3c7f9c39-d885-4f45-b6a5-97f64e797f5a/0dea9f76-42b7-4a23-8896-43a45d34d076/3000x3000/image.png?aid=rss_feed", "أربعة"],
        ["ar", "c", "بعد أمس", "https://www.omnycontent.com/d/playlist/9c074afa-3313-47e8-b802-a9f900789975/e54931fc-28a8-4b63-85fa-ab05007b29a8/13f1f6de-b3cf-436f-adce-ab0500824437/podcast.rss", "https://www.omnycontent.com/d/programs/9c074afa-3313-47e8-b802-a9f900789975/e54931fc-28a8-4b63-85fa-ab05007b29a8/image.jpg?t=1696292235&size=Large", "أثير"],
        ["pl", "n", "Raport o stanie świata", "https://anchor.fm/s/13a6bdec/podcast/rss", "https://d3t3ozftmdmh3i.cloudfront.net/production/podcast_uploaded_nologo/3196947/3196947-1668437151455-7af169d6730ac.jpg", "Dariusz Rosiak"],
        ["pl", "s", "Wszechnica FWW Nauka", "https://anchor.fm/s/1359afc0/podcast/rss", "https://d3t3ozftmdmh3i.cloudfront.net/staging/podcast_uploaded_nologo/3146448/3146448-1764151600155-eff34ef6fcd35.jpg", "Wszechnica FWW"],
        ["zh", "c", "声东击西", "https://etw.fm/rss", "https://cdn.fireside.fm/file/fireside-images-2024/podcasts/images/8/8dd8a56f-9636-415a-8c00-f9ca6778e511/cover.jpg?v=4", "ETW Studio"],
        ["zh", "s", "硅谷101", "https://sv101.fireside.fm/rss", "https://cdn.fireside.fm/file/fireside-images-2024/podcasts/images/f/f0f20376-8faf-4940-b920-84af6c734e2d/cover.jpg?v=6", "硅谷101"]
    ];
    var stl = null;
    function starters() {
        if (!stl) stl = START.map(function (x, k) { return { id: idOf(x[3]), k: k, l: x[0], th: x[1], n: x[2], u: x[3], im: x[4], by: x[5] || "" }; });
        return kid() ? stl.filter(function (x) { return x.th.charAt(0) === "k"; }) : stl;
    }
    function kidShow(id) { return starters.all().some(function (x) { return x.id === id && x.th.charAt(0) === "k"; }); }
    starters.all = function () { starters(); return stl; };
    /* The rows of a first visit: your language first, then English; the others only on their own row */
    function discover() {
        var me = TV.langKey === "pt-pt" ? "pt-pt" : String(TV.lang || "en").slice(0, 2), l = starters(), out = [], used = {};
        function near(x) { return x.l === me ? 0 : x.l === "en" ? 1 : 2; }
        function row(title, l2) { if (l2.length) out.push({ title: title, items: l2 }); l2.forEach(function (x) { used[x.id] = 1; }); }
        function of(th, far) { return l.filter(function (x) { return !used[x.id] && x.th.indexOf(th) >= 0 && near(x) < (far ? 3 : 2); }).sort(function (a, b) { return near(a) - near(b) || a.k - b.k; }); }
        if (kid()) {
            row(T("Videos"), of("v", true)); if (out[0]) out[0].video = true;
            row(T("Podcasts"), of("k", true));
            return out;
        }
        row(T("With Video"), of("v")); if (out[0]) out[0].video = true;
        row(T("News"), of("n")); row(T("Science"), of("s")); row(T("History"), of("h")); row(T("Cinema and Culture"), of("c")); row(T("For Kids"), of("k"));
        row(T("In Other Languages"), l.filter(function (x) { return !used[x.id]; }).sort(function (a, b) { return a.l < b.l ? -1 : a.l > b.l ? 1 : a.k - b.k; }));
        return out;
    }

    /* ---------- pictures ---------- */
    // hosts that give a smaller copy of their art when asked: 3000 dots a side are 36 MB once opened, for a card of 300
    var SMALL = [
        [/(ichef\.bbci\.co\.uk\/images\/ic\/)\d+x\d+\//, "$1480x480/"], [/(img\.rts\.ch\/.*?[?&]w=)\d+(&h=)\d+/, "$1480$2480"], [/(radiofrance\.fr\/pikapi\/images\/[\w-]+\/)\d+x\d+/, "$1400x400"],
        [/(omnycontent\.com\/d\/(?:programs|playlist)\/[^?]*\/image\.jpg).*$/, "$1?size=Medium"], [/(cloudfront\.net\/)t_rss_itunes_square_1400\//, "$1t_square_limited_480/"], [/(simplecastcdn\.com\/images\/.*\/)3000x3000\//, "$1640x640/"],
        [/^https:\/\/megaphone-images\.spotifycdn\.com\/(podcasts\/[^?]+).*$/, "https://megaphone.imgix.net/$1?w=480&h=480&fit=crop&auto=format,compress"], [/(\.fr\/media\/display\/[\w-]+\/w:)\d+\//, "$1480/"], [/(tedcdn\.com\/.*[?&]w=)\d{4}/, "$1640"],
        // (3.6, crash report #447) half of a first visit's covers still came 3000 dots a side
        [/^https?:\/\/images\.ted\.com\/([^?]+).*$/, "https://pi.tedcdn.com/r/images.ted.com/$1?w=480"], [/(images\.(?:tagesschau|ndr)\.de\/image\/.*[?&]width=)\d{4}/, "$1512"], [/(media\.npr\.org\/.*[?&]s=)\d{4}/, "$1600"],
        [/(\/twit_album_art_)\d{4}x\d{4}\//, "$1600x600/"], [/^https:\/\/assets\.pippa\.io\/(shows\/[^?]+).*$/, "https://open-images.acast.com/$1?height=480"], [/(\.fireside\.fm\/file\/fireside-images[^?]*\/cover)\.jpg/, "$1_small.jpg", "$1_medium.jpg"]          // 300 and 1400 dots: the second for a show's own page
    ];
    function smallArt(u, px) { for (var i = 0; i < SMALL.length; i++) if (SMALL[i][0].test(u)) return u.replace(SMALL[i][0], px > 320 && SMALL[i][2] || SMALL[i][1]); return u; }
    /* One picture at a time, drawn at the size it is shown and the big one let go: a page of big covers would take more
       memory than a TV has. Nothing is read back from it, so any host will do. */
    var picQ = [], picOn = 0, picRest = false;
    function art(node, url, px, done) { if (!url) { if (done) done(false); return; } picQ.push([node, url, px, done, false]); picNext(); }
    function picNext() {
        if (picRest || picOn >= (TV.LOW_RAM || TV.LITE ? 1 : 3) || !picQ.length) return;
        var j = picQ.shift(), im = new global.Image(), over = false, t = setTimeout(function () { end(false); }, 20000);
        picOn++;
        function end(good) {
            if (over) return;
            over = true; clearTimeout(t); picOn--;
            im.onload = im.onerror = null;
            /* (3.6, #447: an LG closed two seconds after this page opened, a channel in the corner) a big one is let go now, not
               when the browser thinks of it, and the next waits a moment: several of 34 MB were there together */
            if (im.naturalWidth * im.naturalHeight > 2e6 && !TV.DESKTOP && !TV.WEB) { picRest = true; setTimeout(function () { picRest = false; picNext(); }, 250); }
            im.removeAttribute("src");
            if (!good && !j[4] && smallArt(j[1], j[2]) !== j[1]) { j[4] = true; picQ.push(j); }          // the smaller copy is not there: the picture itself
            else if (j[3]) j[3](good);
            picNext();
        }
        im.onload = function () {
            var w = im.naturalWidth, h = im.naturalHeight, c = document.createElement("canvas"), g, m = Math.min(w, h);
            if (w < 40 || h < 40) { end(false); return; }
            c.width = c.height = Math.min(j[2], m);
            c.className = "pod__pic";
            try { g = c.getContext("2d"); g.drawImage(im, (w - m) / 2, (h - m) / 2, m, m, 0, 0, c.width, c.height); } catch (e) { end(false); return; }
            var old = j[0].querySelector(".pod__pic");
            if (old) j[0].removeChild(old);
            j[0].insertBefore(c, j[0].firstChild);
            j[0].classList.add("has-pic");
            end(true);
        };
        im.onerror = function () { end(false); };
        im.src = j[4] ? j[1] : smallArt(j[1], j[2]);
    }

    /* ---------- the sound ----------
       A player of its own, apart from the videos' (js/player.js), so that it goes on from page to page. A video, a channel
       or a trailer with its sound: it waits, where it was. */
    var now = null, tick = null, savedAt = 0, SPEEDS = [0.8, 1, 1.25, 1.5, 1.75, 2];
    function speed() { var v = +TV.pref("podSpeed"); return v >= 0.5 && v <= 3 ? v : 1; }
    function tell(what) { changed(what || "sound"); if (TV.mediaSession && TV.mediaSession.update) TV.mediaSession.update(); }
    function save(done) { if (now && (now.moved || done)) { setPlace(now.show, now.ep, now.pos, now.len, done); savedAt = Date.now(); } }
    function otherSound() {
        var P = TV.player;
        if (TV.ytPlaying) return true;
        if (!P || !P.state || P.state() !== "PLAYING") return false;
        return !(P.muted && P.muted() && !(TV.osd && TV.osd.isOpen && TV.osd.isOpen()));
    }
    function each() {
        if (!now) { clearInterval(tick); tick = null; return; }
        if (!now.a.paused && otherSound()) { now.waits = true; now.a.pause(); }
        if (!now.a.paused && Date.now() - savedAt > 15000) save();
        if (!now.a.paused) tell("time");
    }
    function play(sh, ep) {
        if (now && now.ep.i === ep.i && !now.bad) { toggle(true); return; }
        stop();
        if (TV.osd && TV.osd.pip && TV.osd.pip.on && TV.osd.pip.on()) TV.osd.pip.end();
        else if (otherSound() && TV.player && TV.player.stop) TV.player.stop();
        var p = place(ep), a = new global.Audio(), me = now = { id: "pod:" + ep.i, show: sh, ep: ep, a: a, pos: p && !p.x ? p.t : 0, len: ep.l || (p && p.d) || 0, wait: true, bad: false, moved: false, ch: ep.ch || null };
        if (me.len && me.pos > me.len - 10) me.pos = 0;
        var start = me.pos, tries = 0;
        function set() { try { a.playbackRate = speed(); } catch (e) {} if (start > 0) { try { a.currentTime = start; start = 0; } catch (e) {} } }
        a.preload = "auto";
        a.onloadedmetadata = function () { if (me !== now) return; if (isFinite(a.duration) && a.duration > 0) me.len = a.duration; set(); tell(); };
        a.ondurationchange = function () { if (me === now && isFinite(a.duration) && a.duration > 0) me.len = a.duration; };
        a.ontimeupdate = function () { if (me !== now || start > 0) return; me.pos = a.currentTime; if (me.pos > 1) me.moved = true; if (me.wait) { me.wait = false; tell(); } };
        a.onwaiting = function () { if (me === now) { me.wait = true; tell(); } };
        a.onplaying = function () { if (me === now) { me.wait = me.bad = false; try { a.playbackRate = speed(); } catch (e) {} tell(); } };
        a.onpause = function () { if (me === now && !a.ended) { save(); tell(); } };
        a.onplay = function () { if (me === now) tell(); };
        a.onended = function () { if (me !== now) return; me.pos = me.len; save(true); var x = now; now = null; end(x); tell("ended"); homeLater(); };
        a.onerror = function () {
            if (me !== now) return;
            // a connection cut on the way: once more, from where it was
            if (me.moved && !tries++) { start = me.pos; a.load(); go(); return; }
            me.bad = true; me.wait = false; save();
            TV.log("podcast: sound refused (" + (a.error ? a.error.code : "?") + "), " + hostOf(ep.u));
            if (!(TV.podcastPages && TV.podcastPages.listening())) TV.toast(T("This episode can't be played right now."), true);      // (its screen says it)
            tell();
        };
        function go() { var pr = a.play(); if (pr && pr.then) pr.then(null, function (e) { if (me === now && e && e.name === "NotAllowedError") { me.wait = false; tell(); } }); }
        a.src = ep.u;
        go();
        // begun: this show is known from now on, on the other screens too
        setPlace(sh, ep, me.pos, me.len, false);
        savedAt = Date.now();
        if (!tick) tick = setInterval(each, 1000);
        chapters(ep).then(function (l) { if (me === now && l) { me.ch = l; tell(); } });
        tell("start"); homeLater();
    }
    function end(x) { try { x.a.onpause = x.a.onended = x.a.onerror = x.a.ontimeupdate = null; x.a.pause(); x.a.removeAttribute("src"); x.a.load(); } catch (e) {} }
    function stop() { if (!now) return; save(); var x = now; now = null; end(x); tell("stop"); }
    function toggle(on) {
        if (!now) return false;
        var a = now.a;
        if (on === undefined) on = a.paused;
        now.waits = false;
        if (!on) { a.pause(); return false; }
        if (now.bad) { var x = now; now = null; end(x); play(x.show, x.ep); return true; }
        if (otherSound() && TV.player && TV.player.stop && !(TV.osd && TV.osd.isOpen && TV.osd.isOpen())) TV.player.stop();
        var p = a.play();
        if (p && p.then) p.then(null, function () {});
        return true;
    }
    function seek(sec, to) {
        if (!now) return;
        var t = Math.max(0, to ? sec : now.pos + sec);
        if (now.len) t = Math.min(t, now.len - 1);
        try { now.a.currentTime = t; } catch (e) { return; }
        now.pos = t; now.moved = true;
        tell();
    }
    function setSpeed(v) { TV.setPref("podSpeed", v); if (now) try { now.a.playbackRate = v; } catch (e) {} tell(); }
    /* An episode's chapters: in the feed, or in a small file of its own. [[seconds, title, picture]…] or null */
    var chMem = {};
    function chapters(ep) {
        if (ep.ch) return Promise.resolve(ep.ch);
        if (!ep.c) return Promise.resolve(null);
        if (chMem[ep.i]) return Promise.resolve(chMem[ep.i]);
        return TV.fetchJSON(ep.c, { timeout: 15000 }).then(function (j) {
            var l = (j && Array.isArray(j.chapters) ? j.chapters : []).filter(function (c) { return c && c.toc !== false && c.title && +c.startTime >= 0; }).slice(0, 120).map(function (c) { return [Math.round(+c.startTime), plain(c.title, 90), web(c.img)]; });
            l.sort(function (a, b) { return a[0] - b[0]; });
            chMem = {}; chMem[ep.i] = l.length > 1 ? l : null;
            return chMem[ep.i];
        }).then(null, function (e) { TV.log("podcast: chapters: " + (e && e.message)); return null; });
    }
    function chapterAt(l, t) { var i = -1; (l || []).forEach(function (c, k) { if (c[0] <= t + 0.5) i = k; }); return i; }
    /* What js/mediasession.js shows on a phone's lock screen and a computer's media keys (as TV.osd.info does) */
    function info() {
        if (!now) return null;
        return { id: now.id, kind: "movie", title: now.ep.t, sub: now.show.n, art: smallArt(now.ep.im || now.show.im || "", 480), seek: now.len > 0, pos: now.pos, dur: now.len, rate: speed(), live: false };
    }

    // the remote's own keys while nothing else plays: anywhere in the app
    if (TV.addHotkey) TV.addHotkey(function (code) {
        var K = TV.KEY;
        if (!now || (TV.osd && TV.osd.isOpen && TV.osd.isOpen()) || otherSound()) return false;     // a channel, a video: these keys are its own
        if (code === K.PLAYPAUSE) toggle(); else if (code === K.PLAY) toggle(true); else if (code === K.PAUSE) toggle(false);
        else if (code === K.STOP) stop(); else if (code === K.FF) seek(30); else if (code === K.RW) seek(-15); else return false;
        return true;
    });
    if (global.addEventListener) global.addEventListener("pagehide", function () { save(); });
    if (global.document && global.document.addEventListener) global.document.addEventListener("visibilitychange", function () { if (global.document.hidden) save(); });
    // the new episodes of the shows you follow, a while after the start and then twice a day: never in the way of it
    setTimeout(function () { if (on() && mine().length) refresh(6 * 3600000); }, 45000);
    setInterval(function () { if (on() && mine().length && !(global.document && global.document.hidden)) refresh(6 * 3600000); }, 3600000);
    function on() { return TV.pref("podcastsTab") !== false; }

    TV.podcasts = {
        on: on, kid: kid, ready: ready, refresh: refresh, begun: begun, news: news, mine: mine, follows: follows, follow: follow, followAll: followAll, load: load, place: place, setPlace: setPlace, mark: mark, forget: forget, listens: listens, setListens: setListens,
        search: search, known: known, byAddress: byAddress, discover: discover, directory: directory, art: art, chapters: chapters, chapterAt: chapterAt, onChange: function (f) { heard.push(f); },
        play: play, stop: stop, toggle: toggle, seek: seek, speed: speed, setSpeed: setSpeed, SPEEDS: SPEEDS, info: info, now: function () { return now; }, playing: function () { return !!now && !now.bad && !now.a.paused; },
        keep: keepEp, homeLater: homeLater,
        // tools/podcast-check.js
        test: { reader: reader, opml: opml, idOf: idOf, plain: plain, seconds: seconds, when: when, starters: function () { return starters.all(); }, smallArt: smallArt, fetchFeed: fetchFeed, setDirectory: function (d) { directory.name = d.name; directory.find = d.find; } }
    };
})(typeof window !== "undefined" ? window : this);

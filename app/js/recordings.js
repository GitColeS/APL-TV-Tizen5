/* ============================================================
   recordings.js (2.0, #80): a channel recorded to a USB drive plugged into the screen (a computer: its Videos
   folder): now, until the programme's end or for a time, or a programme of the guide at its time.
   The helper records (service.js on Samsung, LG and computers; Helper.java on Android) and keeps the list on the
   drive, so the screen must stay on while it records (on Samsung and LG with APL TV open). The recordings play back
   like a movie (seeking, pause) from the helper, even while they are being written.
   MPEG-TS channels are written as they come (an Xtream panel's channels from their .ts address, lighter), and (2.4)
   HLS ones too, piece by piece (the helpers read their playlist). A portal's (Stalker) link made at play time cannot be,
   nor a channel the helper found protected (DRM): (2.4) their menus say so (Record, not possible for this channel, and
   why) instead of leaving the line out.
   ============================================================ */
(function (global) {
    "use strict";
    var TV = global.TV, T = TV.t;
    var BEFORE = 60000, AFTER = 3 * 60000;
    var state = { list: [], dir: null, usb: false, known: false, hls: false }, timer = null;
    function D() { return TV.data; }

    /* (2.4, a user's mail: "did you remove recording?") An M3U made by an Xtream panel and asked in HLS
       (get.php?...&output=m3u8) gives its channels as /live/<user>/<pass>/<id>.m3u8: the same panel gives each one
       in MPEG-TS at <id>.ts, as for an Xtream account, so they are recorded too */
    var XTREAM_HLS = /\/live\/[^\/?#]+\/[^\/?#]+\/\d+\.m3u8(\?|$)/i, HLS = /\.m3u8(\?|#|$)/i;
    function streamOf(ch) { return String((D() && D().streamUrl(ch)) || ""); }
    function urlOf(ch) {
        var u = streamOf(ch);
        if (!/^https?:\/\//i.test(u)) return "";
        var src = D().sourceOf(ch), fm = src && src.account && src.account.formats;
        // (2.4) HLS too now: the panel's MPEG-TS address only when it gives one (an account that lists only m3u8 doesn't)
        if (((src && src.type === "xtream") || XTREAM_HLS.test(u)) && !(fm && fm.length && fm.indexOf("ts") < 0)) u = u.replace(/\.m3u8(\?|$)/i, ".ts$1");
        return u;
    }
    // (2.4) the HLS address a .ts one was made from: the helper records from it when the panel refuses its .ts
    function altOf(ch, u) { var o = streamOf(ch); return o !== u && HLS.test(o) ? o : ""; }
    // a screen that records (a helper that records: never in a browser, js/web.js)
    function recorder() { return !!TV.helper && !!TV.helper.recAdd && TV.HELPED; }
    /* (2.4) What the helper found about a channel it could not record (DRM, a key it could not read, its sound apart, a
       format it can't write), kept 7 days by a mark of its address (tag): its menus then say why at once */
    var CODES = { drm: 1, key: 1, audio: 1, format: 1 }, NO_DAYS = 7;
    function tagOf(u) { var h = 5381; for (var i = 0; i < u.length; i++) h = ((h << 5) + h + u.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + u.length.toString(36); }
    function marks() { var m = TV.load("recNo", {}); return m && typeof m === "object" ? m : {}; }
    function markOf(ch) {
        var u = urlOf(ch), m = u && marks()[tagOf(u)];
        return m && Date.now() - (m.at || 0) < NO_DAYS * 86400000 ? m.e : "";
    }
    function learn(list) {
        var m = marks(), n = 0, now = Date.now();
        list.forEach(function (r) { if (r.tag && CODES[r.err] && !m[r.tag]) { m[r.tag] = { e: r.err, at: now }; n++; } });
        if (!n) return;
        Object.keys(m).forEach(function (k) { if (now - (m[k].at || 0) > NO_DAYS * 86400000) delete m[k]; });
        TV.save("recNo", m);
    }
    function errText(r) {
        var e = String((r && r.err) || "");
        if (e === "drm") return T("This channel is protected (DRM): it cannot be recorded.");
        if (e === "key") return T("This channel is encrypted and its key could not be read: it cannot be recorded.");
        if (e === "audio") return T("This channel sends its sound apart from its picture: it cannot be recorded.");
        if (e === "format") return T("This channel's stream is in a format APL TV cannot record.");
        return e;
    }
    // an HLS channel needs a helper that records HLS (an older one on a TV, never updated, said nothing of it)
    function can(ch) { var u = ch && recorder() ? urlOf(ch) : ""; return !!u && (!HLS.test(u) || state.hls || !state.known) && !markOf(ch); }
    /* (2.4, same mail) Why a channel cannot be recorded. Its Record lines were left out of the menus without a word,
       so a playlist whose channels became HLS (or a portal) looked like recording taken out of APL TV */
    function whyNot(ch) {
        var u = streamOf(ch), e = markOf(ch);
        if (e) return errText({ err: e });
        if (/^stalker:/i.test(u)) return T("The channels of a portal (MAG, Stalker) get a new address each time they play: they cannot be recorded.");
        if (HLS.test(urlOf(ch)) && state.known && !state.hls) return T("Recording needs the new APL TV package, installed once.");
        return T("This channel's address cannot be recorded.");
    }
    function cannotItem(ch) {
        return { label: T("Record"), sub: T("Not possible for this channel"), icon: "rec", run: function () {
            TV.alert({ title: T("Record {name}", { name: ch.name }), message: whyNot(ch) });
        } };
    }
    function shown() { return state.list.filter(function (r) { return r.state === "done" || r.state === "recording"; }); }
    // Home's row: made again the next time Home shows (not while you browse it: its rows would jump)
    function changed() {
        var h = TV.views && TV.views.home;
        if (!h) return;
        if (TV.shell && TV.shell.current && TV.shell.current() === "home" && !document.hidden && h.later) h.later(); else if (h.invalidate) h.invalidate();
    }
    function refresh() {
        if (!TV.helper || !TV.helper.recList) return Promise.resolve(state);
        return TV.helper.recList().then(function (r) {
            var before = JSON.stringify(state.list.map(function (x) { return x.id + x.state; }));
            state = { list: r.list || [], dir: r.dir || null, usb: !!r.usb, known: true, hls: !!r.hls };
            learn(state.list);
            if (JSON.stringify(state.list.map(function (x) { return x.id + x.state; })) !== before) changed();
            // while one records or one is to come, looked at again every minute (its size, its end)
            clearTimeout(timer);
            if (state.list.some(function (x) { return x.state === "recording" || x.state === "scheduled"; })) timer = setTimeout(refresh, 60000);
            return state;
        }, function () { return state; });
    }
    function add(ch, title, start, end, quiet) {
        var u = urlOf(ch);
        // (2.4) the HLS address behind an Xtream .ts, the User-Agent the player sends that server, the channel's mark
        return TV.helper.recAdd({ url: u, alt: altOf(ch, u), ua: TV.vidUaFor(u), tag: tagOf(u), ch: ch.name, title: title || ch.name, logo: ch.logo || "", start: start, end: end }).then(function (r) {
            // (2.4) a channel found protected or unreadable a few seconds after its start: said, rather than an empty recording
            if (r && r.state === "recording" && r.id) setTimeout(function () { refresh().then(function () { var x = byId(r.id); if (x && CODES[x.err]) TV.toast(errText(x), true); }); }, 15000);
            if (quiet) { TV.log("rec: \"" + (title || ch.name) + "\" on " + ch.name + " scheduled by a series rule"); refresh(); return r; }
            TV.toast(r.state === "recording" ? T("Recording “{title}” until {time}", { title: title || ch.name, time: TV.hhmm(end) })
                                             : T("“{title}” will be recorded on {day} at {time}", { title: title || ch.name, day: TV.dayName(new Date(start)), time: TV.hhmm(start) }), true);
            refresh();
            return r;
        }, function (e) {
            if (quiet) { TV.log("rec: a series rule could not schedule (" + ((e && (e.status || e.message)) || "?") + ")"); throw e; }
            if (e && e.status === 409) TV.toast(T("Plug a USB drive into the screen to record."), true);
            else if (e && e.old) TV.toast(T("Recording needs the new APL TV package, installed once."), true);
            else TV.toast(T("The recording could not start ({e}).", { e: (e && e.message) || "?" }), true);
        });
    }
    function recordNow(ch) {
        var n = TV.epg && TV.epg.now(ch), cur = n && n.cur, now = Date.now(), items = [];
        if (cur && cur[1] > now + 60000) items.push({ label: T("Until the End of “{title}”", { title: cur[2] }), sub: TV.hhmm(cur[1]), run: function () { add(ch, cur[2], now, cur[1] + AFTER); } });
        [[30, T("30 Minutes")], [60, T("1 Hour")], [120, T("2 Hours")], [240, T("4 Hours")]].forEach(function (m) {
            items.push({ label: m[1], run: function () { add(ch, cur ? cur[2] : ch.name, now, now + m[0] * 60000); } });
        });
        TV.menu(T("Record {name}", { name: ch.name }), items);
    }
    /* ---------- (2.0, n°10) a series: every airing of a programme on its channel ----------
       A rule per programme and channel, kept on this screen (the drive is here): the guide's next two days are looked
       at when the guide changes and every hour, and each airing not yet planned is planned like one chosen by hand. */
    function norm(t) { return TV.smart.fold(String(t || "")).replace(/\s+/g, " ").trim(); }
    function rules() { var l = TV.load("recRules", []); return Array.isArray(l) ? l : []; }
    function ruleOf(ch, title) { var n = norm(title); return rules().filter(function (r) { return r.ch === ch.id && r.t === n; })[0] || null; }
    function addRule(ch, p) {
        var l = rules();
        l.push({ ch: ch.id, name: ch.name, t: norm(p[2]), title: p[2], at: Date.now() });
        TV.save("recRules", l);
        TV.toast(T("Every airing of “{title}” on {name} will be recorded", { title: p[2], name: ch.name }), true);
        applyRules();
    }
    function dropRule(r) {
        TV.save("recRules", rules().filter(function (x) { return !(x.ch === r.ch && x.t === r.t); }));
        TV.toast(T("“{title}” is no longer recorded by itself. What was already planned stays.", { title: r.title }), true);
    }
    var applying = false;
    function applyRules() {
        var l = rules();
        if (!l.length || applying || !TV.helper || !TV.helper.recAdd || !TV.epg || !D()) return;
        applying = true;
        refresh().then(function () {
            var now = Date.now(), jobs = [];
            l.forEach(function (r) {
                var ch = D().channel(r.ch);
                if (!ch || !can(ch)) return;
                TV.epg.range(ch, now, now + 2 * 86400000).forEach(function (p) {
                    if (p[1] <= now + 60000 || norm(p[2]) !== r.t) return;
                    /* already planned (by hand or before): a recording of that channel that holds it, or its end (one planned
                       here starts where a recording of the channel ends, below: a Steam Deck planned that airing again
                       at each look, twice in a minute, two connections at once) */
                    var dup = state.list.some(function (x) { return x.ch === ch.name && x.state !== "failed" && (x.end || 0) >= p[1] - 5 * 60000 && (x.start <= Math.max(now, p[0]) + 5 * 60000 || x.start < p[1] - 60000); });
                    if (!dup) jobs.push({ ch: ch, p: p, start: Math.max(now, p[0] - BEFORE), end: p[1] + AFTER });
                });
            });
            /* never two recordings of one channel at once (a provider often allows one connection): two episodes one after
               the other part at the guide's time, without their margins; one planned before ends where it ends */
            jobs.sort(function (a, b) { return a.p[0] - b.p[0]; });
            var last = {};
            jobs.forEach(function (j) {
                state.list.forEach(function (x) { if (x.ch === j.ch.name && x.state !== "failed" && x.start <= j.start && (x.end || 0) > j.start && x.end < j.p[1]) j.start = x.end; });
                var pv = last[j.ch.id];
                if (pv && pv.end > j.start) { pv.end = Math.max(pv.p[1], Math.min(pv.end, j.p[0])); j.start = Math.max(j.start, pv.end); }
                last[j.ch.id] = j;
            });
            var i = 0;
            (function next() {
                if (i >= jobs.length) { applying = false; return; }
                var j = jobs[i++];
                add(j.ch, j.p[2], j.start, j.end, true).then(next, function () { applying = false; });    // no drive: the next time
            })();
        }, function () { applying = false; });
    }
    /* (2.0, n°10) A match from Sports, on the channel that shows it: from 5 minutes before its start to the end of the
       guide's programme that holds it (2 h 30 when the guide says nothing), and 15 minutes more (extra time) */
    function matchItem(ch, title, start) {
        if (!can(ch) || !start) return null;
        var now = Date.now(), at = TV.epg && TV.epg.at(ch, start + 60000), p = at && at.cur;
        var end = p && p[1] - start >= 90 * 60000 && p[1] - start < 6 * 3600000 ? p[1] : start + 150 * 60000;
        if (end < now) return null;
        return { label: T("Record This Match"), icon: "rec", run: function () { add(ch, title || ch.name, Math.max(now, start - 5 * 60000), end + 15 * 60000); } };
    }
    // the menu lines for a channel (Live TV) or a programme of the guide (p: [start, end, title])
    function items(ch, p) {
        if (!can(ch)) return ch && recorder() ? [cannotItem(ch)] : [];
        var now = Date.now(), out = [];
        if (p && p[1] > now && p[0] > now) out.push({ label: T("Record This Program"), icon: "rec", run: function () { add(ch, p[2], p[0] - BEFORE, p[1] + AFTER); } });
        else if (p && p[1] > now) out.push({ label: T("Record This Program"), icon: "rec", run: function () { add(ch, p[2], now, p[1] + AFTER); } });
        if (!p || p[0] <= now) out.push({ label: T("Record Now…"), icon: "rec", run: function () { recordNow(ch); } });
        if (p && p[2]) {
            var rule = ruleOf(ch, p[2]);
            out.push(rule ? { label: T("Stop Recording Every Airing"), icon: "rec", run: function () { dropRule(rule); } }
                          : { label: T("Record Every Airing"), icon: "rec", run: function () { addRule(ch, p); } });
        }
        return out;
    }
    function label(r) {
        var d = new Date(r.start);
        return r.ch + " · " + TV.dayName(d) + " " + TV.hhmm(r.start) + (r.state === "recording" ? " · " + T("Recording…") : r.bytes ? " · " + Math.round(r.bytes / 1048576) + " MB" : "");
    }
    function play(r) {
        // (2.0) still recording: its length is the time written so far (the file's own grows with no end)
        var growing = r.state === "recording" ? function () { var it = byId(r.id) || r; return it.state === "recording" ? Math.max(1, (Math.min(Date.now(), it.end) - it.start) / 1000) : 0; } : null;
        TV.osd.vod({ url: TV.helper.recUrl(r.id, r.ext), item: { id: "rec:" + r.id, kind: "movie", name: r.title, title: r.title, logo: r.logo },
                     ep: null, title: r.title, sub: label(r), resumeKey: "rec:" + r.id, start: 0, noResume: true, lengthNow: growing });
    }
    function byId(id) { for (var i = 0; i < state.list.length; i++) if (state.list[i].id === id) return state.list[i]; return null; }
    function stop(r) { return TV.helper.recStop(r.id).then(refresh); }
    function remove(r) { return TV.helper.recDelete(r.id).then(refresh); }
    // a recording's own menu (Home's row, Settings)
    function menu(r, after) {
        var out = [];
        if (r.state === "done" || r.state === "recording") out.push({ label: T("Play"), icon: "play", run: function () { play(r); } });
        if (r.state === "recording") out.push({ label: T("Stop Recording"), icon: "pause", run: function () { stop(r).then(after); } });
        if (r.state === "scheduled") out.push({ label: T("Cancel This Recording"), icon: "trash", danger: true, run: function () { remove(r).then(after); } });
        else out.push({ label: T("Delete"), icon: "trash", danger: true, run: function () {
            TV.alert({ title: T("Delete “{title}”?", { title: r.title }), message: state.usb ? T("The file goes from the drive.") : "", buttons: [{ label: T("Cancel") },
                { label: T("Delete"), danger: true, run: function () { remove(r).then(after); } }] });
        } });
        TV.menu(r.title, out);
    }

    TV.rec = { can: can, items: items, shown: shown, list: function () { return state.list.slice(); }, where: function () { return state; },
               refresh: refresh, play: play, menu: menu, label: label, matchItem: matchItem, rules: rules, dropRule: dropRule, errText: errText };
    setTimeout(function () {
        if (TV.helper && TV.helper.ready) TV.helper.ready().then(function () { refresh(); applyRules(); }, function () {}); else { refresh(); applyRules(); }
        // the series rules: when the guide changes (a minute later, once it settled), and every hour
        var soon = null;
        if (TV.epg && TV.epg.onUpdate) TV.epg.onUpdate(function () { clearTimeout(soon); soon = setTimeout(applyRules, 60000); });
        setInterval(applyRules, 3600000);
    }, 6000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
})(window);

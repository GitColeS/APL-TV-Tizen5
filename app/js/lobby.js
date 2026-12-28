/* ============================================================
   lobby.js (2.5): the lobby poster. Any old tablet, computer or TV with
   a browser opens a page of APL TV's server and becomes the light box at
   the door of a cinema: Now Showing, with the poster of what this screen
   plays, its badges (4K, Dolby Vision, Dolby Atmos) and the time it ends;
   when nothing plays, Coming Soon, with titles of the house not watched
   yet, one after the other.

   Linked once (Settings > Lobby Poster): the tablet scans a QR code of
   this screen, or, without a camera, shows a code to type here. Then it
   stays linked for as long as it is used (js/room.js, 90 days without).

   This screen only writes to the room: "now" when something starts, stops,
   pauses or jumps, and every 10 minutes while it plays (a TV switched off
   says nothing: the poster then goes by itself), "soon" once a day. All of
   it sealed. Never an adult title nor one you hid: the poster is for
   everyone who comes in.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, D = TV.data, el = TV.el, R = TV.room;
    if (!R) return;
    var DAY = 86400000, KEEP = 600000, ref = TV.load("lobby", null), said = null, busy = false, failed = 0, onNow = 0, soonBusy = false, metaOf = {}, redraw = null, quiet = 0;

    function linked() { return !!(ref && ref.code && ref.key && ref.srv === TV.account.server()); }
    function keep(r) { ref = r; if (r) TV.save("lobby", r); else TV.drop("lobby"); }
    function short(u) { return String(u).replace(/^https?:\/\//, ""); }

    /* ---------- what plays ---------- */
    function brief(it, m) {
        return { t: (m && m.title) || (TV.folders.own(it) ? "APL TV" : it.title || it.name || ""), y: (m && m.year) || it.year || 0, p: R.tmdbPath(m && m.poster), lo: R.tmdbPath(m && m.logo),
                 g: (m && m.genres || []).slice(0, 2).join(", "), m: it.kind === "movie" && m ? m.runtime || 0 : 0, tl: String(m && m.tagline || "").slice(0, 160) };
    }
    function playing() {
        var v = TV.osd.vodNow(), st = TV.player.state(), it = v && v.item, key, m;
        if (!it || !R.mayShow(it) || (st !== "PLAYING" && st !== "PAUSED") || /^(rec|replay):/.test(String(it.id)) || it._yt) return null;
        key = it.id + (v.ep ? "|" + v.ep.id : "");
        // its page at TMDB (the poster, the logo, a line of it), known already most of the time
        if (metaOf.key !== key) {
            metaOf = { key: key, m: TV.meta.known(it) };
            if (!metaOf.m) TV.meta.lookup(it).then(function (x) { if (metaOf.key === key && x) { metaOf.m = x; tick(); } }, function () {});
        }
        m = metaOf.m;
        return { key: key, on: st === "PLAYING", p: Math.round(TV.player.position() * 1000), d: Math.round((TV.player.duration() || 0) * 1000), r: TV.player.speed() || 1,
                 x: brief(it, m), s: v.ep ? T("S{s} E{e}", { s: v.ep.season, e: v.ep.episode }) : "", b: TV.osd.badges() };
    }
    function tick() {
        if (!linked() || busy || !TV.supporter() || (failed && Date.now() - failed < 60000)) return;
        var n = playing(), t = Date.now(), same = n && said && said.sig === sig(n), at;
        // twice in a row: a stream opened again says nothing for a moment
        if (!n) { if (!said) soon(); else if (++quiet > 1) { said = null; quiet = 0; write({}, ["now"]); } return; }
        quiet = 0;
        if (same && said.on === n.on && said.r === n.r) {
            at = said.p + (said.on ? (t - said.at) * said.r : 0);
            if (Math.abs(n.p - at) < 5000 && t - said.at < KEEP) return;
        }
        // just started: its length and its badges come within a second or two
        if (!same && !n.d && t - (tick.first || (tick.first = t)) < 4000) return;
        tick.first = 0;
        said = { sig: sig(n), on: n.on, r: n.r, p: n.p, at: t };
        write({ now: { t: n.x.t, y: n.x.y, p: n.x.p, lo: n.x.lo, g: n.x.g, m: n.x.m, tl: n.x.tl, s: n.s, b: n.b, on: n.on, pos: n.p, d: n.d, r: n.r, at: t + off } });
    }
    function sig(n) { return [n.key, n.d, n.b.join(), n.x.p, n.x.lo].join("|"); }

    /* ---------- Coming Soon: once a day, when nothing plays ---------- */
    function soon() {
        var who = TV.profiles.current().id;
        if (soonBusy || !D.catalog() || (ref.soonAt && Date.now() - ref.soonAt < DAY && ref.who === who && ref.lang === TV.lang)) return;
        if (Date.now() - (TV.keyAt || 0) < 5000 || TV.osd.playing()) return;              // not under the remote's presses
        soonBusy = true;
        Promise.all([R.pick({ kind: "movies", n: 18 }), R.pick({ kind: "series", n: 6 })]).then(function (r) {
            var a = r[0], b = r[1], l = [];
            for (var i = 0; i < a.length || i / 3 < b.length; i++) { if (a[i]) l.push(a[i]); if (i % 3 === 2 && b[(i - 2) / 3]) l.push(b[(i - 2) / 3]); }
            l = l.map(function (x) { return brief(x.it, x.m); });
            if (!l.length) { soonBusy = false; return; }
            return write({ soon: { l: l }, look: look() }).then(function (ok) { soonBusy = false; if (ok && ref) { ref.soonAt = Date.now(); ref.who = who; ref.lang = TV.lang; keep(ref); TV.log("lobby poster: " + l.length + " titles coming soon"); } });
        }, function () { soonBusy = false; });
    }
    // the poster speaks this screen's language, and tells the time as it does
    function look() { return { lg: TV.lang, h12: /[ap]\.?\s?m/i.test(TV.hhmm(new Date())) }; }

    /* ---------- the room ---------- */
    // the minute said is the server's clock's: how far ours is comes with each answer (a second or so is enough here)
    var off = TV.load("lobbyOff", 0) || 0;
    function write(put, del) {
        var r = ref, t0 = Date.now();
        busy = true;
        return R.write(r, put, del).then(function (j) {
            busy = false; failed = 0;
            var o = j.now - (t0 + Date.now()) / 2;
            if (Math.abs(o - off) > 3000) { off = o; TV.save("lobbyOff", off); if (put.now) said = null; }          // said again, right this time
            if (j.on !== onNow) { onNow = j.on; if (redraw) redraw(); }
            return true;
        }, function (e) {
            busy = false; failed = Date.now(); said = null;
            // unlinked from the other side, or 90 days without a word: the room is gone
            if (e.code === "no_room" && ref === r) { TV.log("lobby poster: its room is over"); keep(null); if (redraw) redraw(); }
            return false;
        });
    }
    function ensure() { return linked() ? Promise.resolve(ref) : R.make("lobby").then(function (r) { keep(r); said = null; return r; }); }
    function greet() { ref.soonAt = 0; said = null; write({ look: look() }).then(function () { tick(); }); [4000, 9000].forEach(function (ms) { setTimeout(function () { if (linked() && !busy) write({}); }, ms); }); }
    function unlink() {
        var r = ref;
        keep(null); said = null; onNow = 0;
        R.over(r).then(null, function () {});
        TV.toast(T("The lobby poster is unlinked."));
    }

    /* ---------- Settings > Lobby Poster ---------- */
    function scan() {
        TV.toast(T("One moment…"));
        ensure().then(function () {
            var box = el("div", "sup phsubs"), note, t;
            box.appendChild(TV.qr.canvas(R.link(ref, "lobby"), 340));
            box.appendChild(note = el("div", "sup__url"));
            function count() { note.textContent = !onNow ? T("Waiting for the other screen…") : onNow > 1 ? T("{n} screens show the poster", { n: onNow }) : T("1 screen shows the poster"); }
            count(); greet();
            t = setInterval(function () { if (!document.body.contains(note) || !TV.$("alert").classList.contains("is-open")) { clearInterval(t); return; } if (!busy) write({}).then(count); }, 3000);
            TV.alert({ title: T("Lobby Poster"), message: T("Scan it with the camera of the tablet that will show the poster. It stays linked: next time, just open the page again."), node: box, buttons: [{ label: T("Done"), run: function () { if (redraw) redraw(); } }] });
            if (redraw) redraw();
        }, fail);
    }
    function fail(e) { TV.alert({ title: T("Lobby Poster"), message: e && e.code === "code" ? T("No screen shows this code. Check it, or open its page again.") : R.why(e) }); }
    function type() {
        TV.prompt({ title: T("The Code That Screen Shows"), placeholder: "ABC 123", value: "", onDone: function (v) {
            var c = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
            if (!c) return;
            if (c.length !== 6) { TV.toast(T("The code has 6 letters and numbers.")); return; }
            ensure().then(function (r) { return R.invite(c, { c: r.code, k: r.key }); }).then(function () {
                TV.toast(T("Linked: the poster comes in a few seconds."));
                greet();
                if (redraw) redraw();
            }).then(null, fail);
        } });
    }
    function page() {
        var rows = [], where = short(TV.account.server()) + "/lobby";
        if (linked()) rows.push({ label: T("Screens Showing the Poster"), value: String(onNow), icon: "film", desc: T("Now Showing while a movie or an episode plays here, Coming Soon the rest of the time. Never an adult title nor one you hid.") });
        rows.push({ label: T("Show a QR Code"), acc: "chevron", icon: "phone", desc: T("For a tablet or a phone with a camera."), run: scan });
        rows.push({ label: T("Type a Screen's Code"), acc: "chevron", icon: "keyboard", desc: T("For a TV or a computer: open {address} in its browser, and type here the code it shows.", { address: where }), run: type });
        if (linked()) rows.push({ label: T("Unlink"), danger: true, desc: T("The poster goes away from every screen that shows it."), run: function () { unlink(); if (redraw) redraw(); } });
        return { title: T("Lobby Poster"), icon: "film", rows: rows, rebuild: page,
                 desc: T("An old tablet, a computer or a TV with a browser becomes the poster at the door of your cinema: what plays here, in 4K or Dolby Vision, and when it ends.") };
    }
    TV.lobby = {
        row: function (push, draw) {
            redraw = function () { if (TV.shell.current() === "settings") draw(); };
            return { label: T("Lobby Poster"), acc: "chevron", icon: TV.supporter() ? "film" : "lock", value: linked() ? T("Linked") : "",
                     desc: T("An old tablet or computer shows the poster of what plays here, like at the cinema."),
                     run: function () { if (!TV.supporter()) { TV.becomeSupporter(T("The lobby poster")); return; } if (!R.can()) { TV.toast(T("This screen cannot encrypt your data, so it cannot use this."), true); return; } push(page()); if (linked()) write({}); } };
        },
        debug: function () { return { ref: ref, said: said, on: onNow, busy: busy, failed: failed, off: off, now: playing() }; },
        type: type, scan: scan, unlink: unlink
    };
    setTimeout(function () { setInterval(tick, 2000); }, 6000);
    // APL TV leaves the front of a TV: its picture stops, the poster too
    document.addEventListener("visibilitychange", function () { if (document.hidden && (TV.TIZEN || TV.WEBOS || TV.ANDROID) && !TV.STILL && said && linked()) { said = null; R.write(ref, null, ["now"], true).then(null, function () {}); } });
})(window);

/* ============================================================
   phonesubs.js (2.5): Everyone's own subtitles. The movie plays on
   the TV without subtitles (or with its own), and each phone shows the
   ones of its choice, in its language and at its size, on a black
   screen, at the right second. In the player: Subtitles > On Your
   Phone shows a QR code; the phone opens a page of APL TV's server (no
   app, no account), and stays with this TV for the evening, from one
   movie to the next.

   What a phone can choose: what the player offers here. OpenSubtitles'
   (this screen downloads and reads them once, whoever asked), a file's
   own text tracks read by APL TV's helper, and the video's own ones,
   which the TV's player only gives a line at a time: those are passed
   on as they come, one track at a time. A phone asks nothing of the
   provider, nor of OpenSubtitles.

   The room (js/room.js) keeps "video" (its title), "list" (what there is
   to choose), "tr:<n>" and "x:<n>:<i>" (a track's lines, in pieces) and
   "clock": the minute of the picture at a moment of the server's clock,
   its speed, playing or not. It is said again only when that is no
   longer true (a pause, a jump, a wait), so a phone goes on by itself.
   A line touched on a phone's script moves the picture here.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc, R = TV.room, X = TV.osd && TV.osd.text;
    if (!R || !X) return;
    var OFF_BY = 90, PIECE = 300, MOST = 12;                     // ms apart before the clock is said again; lines a piece; tracks kept
    var room = null, on = [], wants = {}, vid = "", tracks = {}, order = [], said = null, fast = null, slow = null, alone = 0, tried = "", listWas = "", mark = null;

    function perf() { return global.performance && global.performance.now ? global.performance.now() : Date.now(); }
    function cid(id) { var h = 5381; id = String(id); for (var i = 0; i < id.length; i++) h = ((h * 33) ^ id.charCodeAt(i)) >>> 0; return h.toString(36); }
    function saved() { var s = TV.load("subsRoom", null); return s && s.code && s.exp > Date.now() + 600000 && s.srv === TV.account.server() ? s : null; }
    function videoNow() { var v = TV.osd.vodNow(); return v && v.item ? { v: v, id: cid(v.item.id + (v.ep ? "|" + v.ep.id : "")) } : null; }

    /* ---------- the picture's minute, to a few hundredths of a second ----------
       A TV's player tells its time a few times a second, a little late: the latest it could have been is the right one
       (the biggest "time minus clock" of the last second) */
    var P = { raw: -1, at: 0, e: [] };
    function picture() {
        var now = perf(), raw = TV.player.exact(), rate = TV.player.speed() || 1, st = TV.player.state(), run = st === "PLAYING" && !TV.player.isBuffering(), best;
        if (raw !== P.raw) {
            var e = raw - now * rate, was = P.e.length ? P.e[P.e.length - 1].e : e;
            if (P.rate !== rate || Math.abs(e - was) > 400 || !run) P.e = [];
            P.raw = raw; P.at = now; P.rate = rate;
            P.e.push({ e: e, t: now });
        } else if (run && now - P.at > 1500) run = false;        // the picture does not move: it waits
        P.e = P.e.filter(function (x) { return now - x.t < 1200; });
        if (!run || !P.e.length) return { p: raw, on: run, r: rate };
        best = P.e.reduce(function (m, x) { return Math.max(m, x.e); }, -1e15);
        return { p: Math.max(raw, now * rate + best), on: true, r: rate };
    }
    function clock() {
        if (!room || !vid || !room.exact || !on.length) return;
        var c = picture(), at = room.now(), dl = X.delay() && X.drawn() ? { id: X.drawn(), ms: X.delay() } : null, gap;
        if (said && said.v === vid) {
            gap = Math.abs(c.p - (said.p + (said.on ? (at - said.at) * said.r : 0)));
            if (said.on === c.on && said.r === c.r && JSON.stringify(said.dl) === JSON.stringify(dl) && (gap < OFF_BY || (gap < 500 && at - said.at < 700))) return;
        }
        said = { v: vid, p: Math.round(c.p), at: Math.round(at), r: c.r, on: c.on, dl: dl };
        room.put("clock", said);
    }

    /* ---------- the video, and what there is to choose ---------- */
    function look() {
        if (!room) { resume(); return; }
        var n = videoNow(), dur;
        if (!n) {
            if (vid) { vid = ""; forget(); room.del("clock"); room.del("list"); room.del("video"); }
        } else {
            dur = Math.round((TV.player.duration() || 0) * 1000);
            if (n.id !== vid) { forget(); vid = n.id; mark = null; room.del("list"); room.del("clock"); X.find(); }
            var i = n.v.item, m = JSON.stringify([vid, dur]);
            if (m !== mark) { mark = m; room.put("video", { id: vid, t: i.title || i.name || "", s: n.v.ep ? T("S{s} E{e}", { s: n.v.ep.season, e: n.v.ep.episode }) : "", d: dur }); }
            list(); serve();
        }
        // nobody for 10 minutes: this screen leaves the room, still there for the next video
        if (on.length) alone = 0;
        else if (!alone) alone = Date.now();
        else if (Date.now() - alone > 600000) { tried = vid; out(false); }
    }
    function forget() { if (Object.keys(tracks).length) { room.del("tr:*"); room.del("x:*"); } Object.keys(tracks).forEach(function (k) { clearTimeout(tracks[k].t); }); tracks = {}; order = []; said = null; listWas = ""; if (ownNow) { X.silent(-1); ownNow = ""; } }
    function list() {
        var l = [], per = {}, os = X.found();
        X.own().forEach(function (t) { l.push({ i: "own:" + t.index, n: t.label, l: t.lang, r: t.sub, k: "live" }); });
        X.file().forEach(function (t) { l.push({ i: "file:" + t.num, n: t.label, l: t.lang, r: t.sub, k: "file" }); });
        (os.list || []).forEach(function (o) { per[o.lang] = (per[o.lang] || 0) + 1; if (per[o.lang] <= 8 && l.length < 260) l.push({ i: "os:" + o.id, n: o.name, l: o.lang, r: o.release, x: o.exact ? 1 : 0, k: "os" }); });
        var x = { v: vid, st: os.state === "idle" || os.state === "loading" ? "loading" : "ready", l: l }, s = JSON.stringify(x);
        if (s !== listWas) { listWas = s; room.put("list", x); }
    }
    /* each track a phone wants, once for all the phones */
    function serve() {
        var ids = {};
        on.forEach(function (m) { var w = wants[m]; if (w && w.v === vid && w.want) ids[w.want] = 1; });
        Object.keys(ids).forEach(function (id) { if (!tracks[id]) begin(id); });
        own(Object.keys(ids).filter(function (id) { return id.indexOf("own:") === 0; }));
    }
    function begin(id) {
        var t = tracks[id] = { id: id, r: 0, n: 0 }, my = vid;
        order.push(id);
        while (order.length > MOST) { var old = order.shift(); room.del("tr:" + cid(old)); room.del("x:" + cid(old) + ":*"); delete tracks[old]; }
        if (id.indexOf("os:") === 0) {
            var o = (X.found().list || []).filter(function (x) { return "os:" + x.id === id; })[0];
            if (!o) { bad(id); return; }
            X.read(o).then(function (c) { if (vid === my && room) { if (c.length) lines(t, c); else bad(id); } }, function (e) { TV.log("phone subtitles: " + e.message); if (vid === my && room) bad(id); });
        } else if (id.indexOf("file:") === 0) file(t, my);
    }
    function bad(id, why) { room.put("tr:" + cid(id), { i: id, n: 0, r: 0, e: why || "bad" }); }
    // a file's own track, read as the file comes: sent again when it has grown
    function file(t, my) {
        X.fileRead(t.id.slice(5)).then(function (f) {
            if (vid !== my || !room || tracks[t.id] !== t) return;
            if (f.cues.length !== t.n && (f.done || !t.at || Date.now() - t.at > 15000)) { t.at = Date.now(); lines(t, f.cues); }
            if (!f.done) t.t = setTimeout(function () { file(t, my); }, t.n ? 5000 : 1500); else if (!f.cues.length) bad(t.id);
        }, function () { if (vid === my && room && tracks[t.id] === t) t.t = setTimeout(function () { file(t, my); }, 6000); });
    }
    function lines(t, cues) {
        var c = cid(t.id), k = 0;
        t.n = cues.length; t.r++;
        for (var i = 0; i < cues.length; i += PIECE) room.put("x:" + c + ":" + k++, { r: t.r, l: cues.slice(i, i + PIECE).map(function (q) { return [q.s, q.e, q.h]; }) });
        room.put("tr:" + c, { i: t.id, n: k, r: t.r });
        TV.log("phone subtitles: " + cues.length + " lines given");
    }
    /* the video's own track: the player gives one at a time, line by line. Off on this screen, it is read without being
       shown; when the TV shows one itself, a phone can only have the same */
    var ownNow = "";
    function own(ids) {
        if (!ids.length) { if (ownNow) { X.silent(-1); ownNow = ""; } return; }
        var shown = X.shownOwn(), take = shown >= 0 ? "own:" + shown : ids.indexOf(ownNow) >= 0 ? ownNow : ids[0];
        if (shown < 0) X.silent(+take.slice(4));
        ownNow = take;
        ids.forEach(function (id) { var t = tracks[id]; if (!t) return; var s = id === take ? "live" : "one"; if (t.s !== s) { t.s = s; if (s === "live") room.put("tr:" + cid(id), { i: id, n: 0, r: 0, live: 1 }); else bad(id, "one"); } });
    }
    X.onLine(function (s) {
        if (!room || !ownNow || !on.length) return;
        room.say({ k: "line", i: ownNow, t: X.clean(s && s.text), p: Math.round(picture().p), d: Math.round(+(s && s.dur) || 0) });
    });

    /* ---------- the room ---------- */
    function into(ref, ready) {
        var r = room = R.enter(ref, {
            put: function (k, o) { if (k.indexOf("m:") === 0) { wants[k.slice(2)] = o || {}; if (vid) serve(); } },
            who: function (l) { on = l; said = null; phones(); },
            say: function (o) { if (o && o.k === "go" && o.v === vid && isFinite(o.ms)) { TV.log("phone subtitles: a line touched, to " + Math.round(o.ms / 1000) + " s"); TV.osd.voice.seekTo(o.ms / 1000); } },
            ready: function () { if (ready) { ready(true); ready = null; } },
            state: function (s) { if (s === "gone" && room === r) { TV.drop("subsRoom"); out(false); if (ready) { ready(false); ready = null; } } }
        });
        vid = ""; mark = null; said = null; alone = 0; wants = {}; on = [];
        clearInterval(fast); clearInterval(slow);
        fast = setInterval(clock, 100); slow = setInterval(look, 1000);
        look();
    }
    function out(end) {
        var r = room;
        clearInterval(fast); clearInterval(slow);
        if (!r) return;
        Object.keys(tracks).forEach(function (k) { clearTimeout(tracks[k].t); });
        tracks = {}; order = []; vid = ""; on = [];
        if (ownNow) { X.silent(-1); ownNow = ""; }
        room = null;
        if (end) { TV.drop("subsRoom"); r.end(0); } else r.leave();
        watch();
    }
    // the evening's room again, when a video starts: the phones are still on their page
    function resume() {
        var s = saved(), n;
        if (!s || room || !TV.supporter()) return;
        n = videoNow();
        if (n && n.id !== tried) { TV.log("phone subtitles: back in the room"); into(s); }
    }
    function watch() { clearInterval(slow); slow = null; if (saved()) slow = setInterval(look, 2000); }

    /* ---------- the QR code ---------- */
    var note = null;
    function phones() { if (note && document.body.contains(note)) note.textContent = !on.length ? T("No phone yet") : on.length > 1 ? T("{n} phones follow this TV", { n: on.length }) : T("1 phone follows this TV"); }
    function code() {
        var box = el("div", "sup phsubs");
        box.appendChild(TV.qr.canvas(room.link("subs"), 340));
        box.appendChild(note = el("div", "sup__url"));
        phones();
        TV.alert({ title: T("Subtitles on Your Phone"), message: T("Scan it with your phone's camera. The phone shows the subtitles you choose on a black screen, in time with the TV. Several phones can each have their own language."), node: box,
            buttons: [{ label: T("Done") }].concat(on.length ? [{ label: T("Stop for Everyone"), run: function () { out(true); TV.toast(T("The phones no longer follow this TV.")); } }] : []) });
    }
    function open() {
        if (!TV.supporter()) { TV.becomeSupporter(T("Subtitles on your phone")); return; }
        if (!R.can()) { TV.toast(T("This screen cannot encrypt your data, so it cannot use this."), true); return; }
        if (room && room.up()) { code(); return; }
        TV.toast(T("One moment…"));
        function fresh() { R.make("subs").then(function (ref) { TV.save("subsRoom", ref); if (room) out(false); into(ref); code(); }, function (e) { TV.alert({ title: T("Subtitles on Your Phone"), message: R.why(e) }); }); }
        var s = saved(), late;
        if (room) { out(false); }
        if (!s) { fresh(); return; }
        late = setTimeout(function () { late = null; out(false); fresh(); }, 5000);
        into(s, function (ok) { if (!late) return; clearTimeout(late); if (ok) code(); else fresh(); });
    }
    TV.phoneSubs = {
        open: open,
        // the player's Subtitles menu (js/osd.js subsItems)
        item: function (close) { return { label: T("On Your Phone"), lock: !TV.supporter(), value: on.length ? String(on.length) : "", sub: T("Your own language, on your phone's screen"), run: function () { close(); open(); } }; },
        debug: function () { return { ref: room && room.ref, up: !!room && room.up(), on: on, wants: wants, vid: vid, said: said, pic: picture(), srv: room ? room.now() : 0, own: ownNow, tracks: Object.keys(tracks).map(function (k) { return k + " " + tracks[k].n; }) }; },
        cut: function () { return room; }
    };
    setTimeout(watch, 4000);
})(window);

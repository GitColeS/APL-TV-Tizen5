/* ============================================================
   radio.js: (2.5, Supporter) The Radio's Commentary.

   The picture of the match on the screen, with the voice of YOUR radio
   instead of the channel's sound, or both (each its own level). The
   person adds the address of a radio (its http or https stream, or the
   .m3u or .pls file that names it): APL TV gives no list.

   The radio is ahead of the picture: a delay from 0 to 90 seconds, half a
   second at a time with ◀ ▶, kept for each channel and radio.

   Computers and Android: the stream is kept 100 s in the page's own sound
   buffer, and heard the delay later (Deck). More delay is heard at once
   (what was just said comes again), less too, and it stays true after a
   cut of the network. In the apps the stream comes through the helper
   (/bt/proxy/, as addons' films do): the page needs an answer it may read.
   The iPhone, and in a browser a radio that does not allow it: a plain
   player, held back by a pause (it keeps what comes meanwhile).
   Samsung and LG: their player holds the TV's only sound, and a second
   one would stop the picture: there the PHONE plays the radio, from the
   helper's own page on the Wi-Fi (service.js radioPage), the delay made by
   the helper; nothing goes through APL TV's servers.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, el = TV.el, esc = TV.esc;
    var MAX = 90, STEP = 0.5;
    // { list: [{ id, n, u }], set: { "channel|radio": { d, mix, r, c, at } }, last: { channel: radio } }
    function mem() { var m = TV.load("radio", null); if (!m || typeof m !== "object") m = {}; if (!m.list) m.list = []; if (!m.set) m.set = {}; if (!m.last) m.last = {}; return m; }
    function keep(m) { TV.save("radio", m); }
    function fan() { return !!(TV.supporter && TV.supporter()); }
    function kid() { return !!(TV.profiles && TV.profiles.isKid && TV.profiles.isKid()); }
    function chan() { return TV.osd && TV.osd.isOpen && TV.osd.isOpen() && !(TV.osd.vodNow && TV.osd.vodNow()) && TV.osd.current ? TV.osd.current() : null; }
    function keyOf(ch) { return String((ch && (ch.key || ch.id)) || ""); }
    function byId(id) { return mem().list.filter(function (r) { return r.id === id; })[0] || null; }
    // this screen plays it itself; else the phone does (Samsung, LG)
    function here() { return !TV.TIZEN && !TV.WEBOS && !!(TV.player.canMute && TV.player.canMute()); }
    function byPhone() { return !!(TV.TIZEN || TV.WEBOS) && !!(TV.helper && TV.helper.radio); }
    function canMix() { return here() && !!TV.player.setLevel; }
    function conf(ch, id) { var s = mem().set[keyOf(ch) + "|" + id]; return { d: s ? s.d : 0, mix: !!(s && s.mix), r: s && s.r !== undefined ? s.r : 100, c: s && s.c !== undefined ? s.c : 30 }; }
    function save(ch, id, f) {
        var m = mem(), k = keyOf(ch) + "|" + id, s = conf(ch, id), ks;
        Object.keys(f).forEach(function (x) { s[x] = f[x]; });
        s.at = Date.now();
        m.set[k] = s; m.last[keyOf(ch)] = id;
        ks = Object.keys(m.set);
        if (ks.length > 200) ks.sort(function (a, b) { return m.set[a].at - m.set[b].at; }).slice(0, 40).forEach(function (x) { delete m.set[x]; delete m.last[x.slice(0, x.lastIndexOf("|"))]; });
        keep(m);
        return s;
    }
    function say(d) { return T("{n} s", { n: d % 1 ? d.toFixed(1) : String(d) }); }

    /* ---------- the stream's address ----------
       A .pls or .m3u file holds the real one. -> Promise of { u, hls } */
    function resolve(u) {
        if (/\.m3u8([?#]|$)/i.test(u)) return Promise.resolve({ u: u, hls: true });
        if (!/\.(m3u|pls)([?#]|$)/i.test(u)) return Promise.resolve({ u: u });
        return TV.fetchText(u, { timeout: 15000 }).then(function (t) {
            if (/#EXT-X-/.test(t)) return { u: u, hls: true };
            var m = /^\s*(?:File\d+\s*=\s*)?(https?:\/\/\S+)/im.exec(t);
            if (!m) throw new Error("empty list");
            return { u: m[1], hls: /\.m3u8([?#]|$)/i.test(m[1]) };
        });
    }
    // through the helper: the same bytes, with an answer Web Audio may read. A browser: the radio itself
    function through(u) {
        var m = /^(https?:\/\/[^\/?#]+)(\/[^#]*)?/i.exec(u);
        if (!TV.HELPED || !TV.helper || !m) return Promise.resolve(u);
        return TV.helper.ready().then(function () { return TV.helper.base() + "/bt/proxy/d=" + encodeURIComponent(m[1]) + (m[2] || "/"); }, function () { return u; });
    }

    /* ---------- one radio playing, held back by d seconds ----------
       Read piece by piece (fetch) into the browser's own sound buffer (MediaSource, MP3 and AAC), its last 100 s kept:
       where the radio is now is known (live), so what is heard is moved to "now, less the delay" and stays there, also
       after the network made it wait. A second of cushion is always there: 0 means as soon as it can. Another kind of
       stream, an iPhone, a radio a browser may not read: a plain player, held back by a pause, brought forward within
       what it kept meanwhile.
       state: "" (starting), "wait" (its sound comes when the delay is there), "on" */
    var CUSHION = 1, KEEP = 100;
    function clock() { return Date.now() / 1000; }
    function Deck(url, d, level) { this.url = url; this.d = d; this.level = level; this.state = ""; this.tries = 0; this.dead = false; this.how = ""; this.n = 0; }
    Deck.prototype.start = function () {
        var me = this;
        return resolve(me.url).then(function (r) { me.hls = r.hls; return through(r.u); }).then(function (u) { me.src = u; if (!me.dead) me.open(me.hls || !global.MediaSource || !global.fetch); }).then(null, function (e) { me.fail(e); });
    };
    Deck.prototype.open = function (plain) {
        var me = this, a = document.createElement("audio"), my;
        me.close();
        my = ++me.n;
        me.a = a; me.how = plain ? "plain" : "buffer"; me.at = Date.now(); me.state = "";
        me.lead = null; me.from = null;
        a.preload = "auto";
        a.setAttribute("playsinline", "");
        a.volume = Math.max(0, Math.min(1, me.level));
        me.alive = function () { return !me.dead && me.n === my; };
        clearInterval(me.tick);
        me.tick = setInterval(function () { if (plain) me.tunePlain(); else me.tune(); }, 250);
        if (plain) me.plain(a); else me.read(a);
    };
    Deck.prototype.broken = function (why) {
        var me = this, plain = me.how === "plain", go = me.alive;
        if (!go()) return;
        me.n++;                                                      // what this try still says is not heard any more
        if (++me.tries > 7) { me.fail(new Error(why)); return; }
        TV.log("radio: " + why + ", again");
        me.timer = setTimeout(function () { if (!me.dead) me.open(plain); }, 1200 * me.tries);
    };
    Deck.prototype.read = function (a) {
        var me = this, go = me.alive, q = [], sb = null, ms;
        global.fetch(me.src, { cache: "no-store" }).then(function (r) {
            var ct = String(r.headers.get("content-type") || ""), type = /mpeg|mp3/i.test(ct) ? "audio/mpeg" : /aac|mp4a/i.test(ct) ? "audio/aac" : "", rd;
            if (!go()) { try { r.body.cancel(); } catch (e) {} return; }
            if (r.status !== 200) throw new Error("HTTP " + r.status);
            // another kind (Ogg, FLAC), or a browser without it: the plain player
            if (!type || !r.body || !global.MediaSource.isTypeSupported(type)) { try { r.body.cancel(); } catch (e) {} me.open(true); return; }
            ms = new global.MediaSource();
            ms.addEventListener("sourceopen", function () {
                if (sb || !go()) return;
                sb = me.sb = ms.addSourceBuffer(type);
                sb.addEventListener("updateend", function () {
                    if (!go()) return;
                    var n = sb.buffered.length, end = n ? sb.buffered.end(n - 1) : 0, lead = end - clock();
                    // the furthest it ever was ahead of the clock: where the radio is now
                    if (n && (me.lead === null || lead > me.lead)) me.lead = lead;
                    if (!q.length && n && sb.buffered.start(0) < me.live() - KEEP - 15) { sb.remove(0, me.live() - KEEP); return; }
                    put();
                });
                put();
            });
            me.blob = a.src = URL.createObjectURL(ms);
            rd = me.rd = r.body.getReader();
            (function next() {
                rd.read().then(function (x) {
                    if (!go()) return;
                    if (x.done) { me.broken("the radio ended its stream"); return; }
                    q.push(x.value); put(); next();
                }, function (e) { me.broken(e && e.message); });
            })();
        }).then(null, function (e) {
            if (!go()) return;
            // a browser, and a radio that does not let a page read it: the plain player may play it
            if (TV.WEB && me.lead === null && !/^HTTP/.test(e && e.message)) { me.open(true); return; }
            me.broken(e && e.message);
        });
        function put() {
            if (!sb || sb.updating || !q.length || ms.readyState !== "open") return;
            var n = 0, all;
            q.forEach(function (x) { n += x.length; });
            all = new Uint8Array(n); n = 0;
            q.forEach(function (x) { all.set(x, n); n += x.length; });
            q = [];
            try { sb.appendBuffer(all); } catch (e) { me.broken(e.message); }
        }
    };
    // where the radio is now, in the buffer's time
    Deck.prototype.live = function () { return clock() + this.lead; };
    // how late what is heard is, less the cushion: the delay as it really is
    Deck.prototype.real = function () { return this.how === "buffer" ? (this.lead === null || this.a.paused ? null : this.live() - CUSHION - this.a.currentTime) : this.from === null ? null : clock() - this.a.currentTime - this.from; };
    Deck.prototype.tune = function () {
        var a = this.a, b = this.sb && this.sb.buffered, to, n;
        if (this.still || this.lead === null || !b || !b.length) return;
        to = this.live() - CUSHION - this.d; n = b.length;
        if (to < b.start(0)) { if (!a.paused) a.pause(); this.state = "wait"; this.left = b.start(0) - to; return; }
        if (to > b.end(n - 1)) return;                                                // not come yet
        if (a.paused || Math.abs(a.currentTime - to) > 0.15) {
            if (!a.paused && Date.now() - (this.moved || 0) < 1500) return;
            this.moved = Date.now();
            a.currentTime = to;
            run(a);
        }
        this.state = "on";
        if (Date.now() - this.at > 8000) this.tries = 0;
    };
    function run(a) { var p = a.play(); if (p && p.catch) p.catch(function () {}); }
    Deck.prototype.plain = function (a) {
        var me = this, go = me.alive;
        a.addEventListener("playing", function () { if (go() && me.from === null) { me.from = clock() - a.currentTime; if (me.d > 0) a.pause(); } });
        a.addEventListener("error", function () { if (go()) me.broken("error " + (a.error && a.error.code)); });
        a.addEventListener("ended", function () { if (go()) me.broken("ended"); });
        if (me.hls && !a.canPlayType("application/vnd.apple.mpegurl")) {
            if (!global.Hls || !global.Hls.isSupported()) { me.fail(new Error("hls")); return; }
            me.h = new global.Hls({ enableWorker: false, backBufferLength: KEEP });
            me.h.on(global.Hls.Events.ERROR, function (x, e) { if (e && e.fatal && go()) me.broken("hls " + e.details); });
            me.h.loadSource(me.src);
            me.h.attachMedia(a);
        } else a.src = me.src;
        run(a);
    };
    Deck.prototype.tunePlain = function () {
        var late = this.real(), off;
        if (this.still || late === null) return;
        off = late - this.d;
        this.left = -off;
        this.state = this.a.paused && off < -0.2 ? "wait" : "on";
        if (this.a.paused) { if (off >= 0) run(this.a); return; }
        if (Math.abs(off) < 0.25) { this.skips = 0; if (Date.now() - this.at > 8000) this.tries = 0; return; }
        if (Date.now() - (this.moved || 0) < 2500) return;
        this.moved = Date.now();
        if (off < 0) { this.a.pause(); return; }
        // forward in what it kept while it waited; it does not let itself be moved: begun again
        this.skips = (this.skips || 0) + 1;
        if (this.skips > 2) { this.skips = 0; this.open(true); return; }
        try { this.a.currentTime += off; } catch (e) {}
    };
    Deck.prototype.setDelay = function (d) { this.d = d; this.moved = 0; if (this.a) { if (this.how === "plain") this.tunePlain(); else this.tune(); } };
    // the picture paused: the voice too
    Deck.prototype.pause = function (on) { this.still = on; if (on && this.a) this.a.pause(); else this.setDelay(this.d); };
    Deck.prototype.setLevel = function (v) { this.level = v; if (this.a) this.a.volume = Math.max(0, Math.min(1, v)); };
    Deck.prototype.close = function () {
        var a = this.a;
        clearTimeout(this.timer);
        this.n++;
        if (this.rd) { try { this.rd.cancel(); } catch (e) {} this.rd = null; }          // the radio let go
        if (this.h) { try { this.h.destroy(); } catch (e) {} this.h = null; }
        this.a = this.sb = null; this.lead = this.from = null;
        if (a) { try { a.pause(); a.removeAttribute("src"); a.load(); } catch (e) {} }
        if (this.blob) { try { URL.revokeObjectURL(this.blob); } catch (e) {} this.blob = ""; }
    };
    Deck.prototype.fail = function (e) { if (this.dead) return; this.dead = true; clearInterval(this.tick); this.close(); TV.log("radio: " + (e && e.message)); if (this.onFail) this.onFail(e); };
    Deck.prototype.stop = function () { this.dead = true; clearInterval(this.tick); this.close(); };

    /* ---------- the radio over the channel you watch ---------- */
    var now = null, watch = null;
    function channelSound() {
        if (!now || !here()) return;
        if (now.c.mix && canMix()) { TV.player.setMuted(false); TV.player.setLevel(now.c.c / 100); } else TV.player.setMuted(true);
    }
    function play(ch, id) {
        var r = byId(id);
        if (!r || !ch) return;
        stop();
        now = { ch: ch, id: id, r: r, c: conf(ch, id) };
        save(ch, id, {});
        if (!here()) { now.phone = true; phoneStart(); }
        else {
            now.deck = new Deck(r.u, now.c.d, now.c.r / 100);
            now.deck.onFail = function (e) {
                TV.toast(e && e.message === "hls" ? T("This screen can't play this kind of address (.m3u8): take your radio's MP3 or AAC one.") : T("{name} does not answer. Check its address.", { name: r.n }), true);
                stop();
                if (panel) panel.draw();
            };
            now.deck.start();
            channelSound();
        }
        TV.log("radio: " + (now.phone ? "on the phone" : "over " + ch.name) + ", " + now.c.d + " s later");
        clearInterval(watch);
        // another channel, or the player closed: the channel's own sound again
        watch = setInterval(function () {
            var c = chan(), pz, more;
            if (!now) return;
            if (!c || keyOf(c) !== keyOf(now.ch)) { stop(); return; }
            if (!now.deck) return;
            if (!now.c.mix) { if (!TV.player.muted()) channelSound(); } else TV.player.setLevel(now.c.c / 100);
            // the channel paused, or played behind live: the radio as much later
            pz = TV.player.state() === "PAUSED"; more = TV.osd.lateBy ? TV.osd.lateBy() / 1000 : 0;
            if (pz !== !!now.pz) { now.pz = pz; now.deck.pause(pz); }
            if (!pz && Math.abs(more - (now.more || 0)) > 0.7) { now.more = more; now.deck.setDelay(now.c.d + more); }
        }, 1000);
    }
    function stop() {
        clearInterval(watch);
        if (!now) return;
        var n = now;
        now = null;
        if (n.deck) { n.deck.stop(); if (TV.player.setLevel) TV.player.setLevel(1); TV.player.setMuted(false); }
        if (n.phone) { clearInterval(n.poll); if (n.quiet) TV.player.setMuted(false); if (TV.helper.radio) TV.helper.radio("close"); }
        if (panel) panel.draw();
    }
    function setDelay(d) {
        d = Math.max(0, Math.min(MAX, Math.round(d * 2) / 2));
        now.c = save(now.ch, now.id, { d: d });
        if (now.deck) now.deck.setDelay(d + (now.more || 0));
        else if (now.phone) TV.helper.radio("set", { d: d }).then(null, function () {});
    }

    /* The phone plays it (Samsung, LG): the helper takes the stream and gives it late; its page is the QR code's */
    function phoneStart() {
        var n = now;
        n.state = "";
        resolve(n.r.u).then(function (x) {
            if (x.hls) throw new Error("hls");
            return TV.helper.radio("start", { url: x.u, name: n.r.n, d: n.c.d });
        }).then(function (s) {
            if (now !== n) return;
            n.urls = s.urls; n.state = "ready";
            if (panel) panel.draw();
            // the delay changed on the phone: kept here; the radio's own trouble said
            n.poll = setInterval(function () {
                TV.helper.radio("state").then(function (j) {
                    if (now !== n) return;
                    var was = n.on;
                    n.on = !!j.on;
                    if (typeof j.d === "number" && j.d !== n.c.d) { n.c = save(n.ch, n.id, { d: j.d }); if (panel) panel.draw(); }
                    else if (panel && was !== n.on) panel.draw();
                }, function () {});
            }, 3000);
        }).then(null, function (e) {
            if (now !== n) return;
            TV.toast(e && e.old ? T("The radio on your phone needs the new APL TV package, installed once.") : e && e.message === "hls" ? T("This screen can't play this kind of address (.m3u8): take your radio's MP3 or AAC one.") : T("{name} does not answer. Check its address.", { name: n.r.n }), true);
            stop();
        });
    }

    /* ---------- the panel over the picture ----------
       ▲ ▼ its lines, ◀ ▶ change one; the finger and the mouse have - and + at each line's ends */
    var panel = null;
    function openPanel(id) {
        var ch = chan(), box, nav, rows = [], at = 1, qr = null;
        if (!ch) return;
        if (!fan()) { TV.becomeSupporter(T("The radio's commentary")); return; }
        if (panel) panel.close();
        id = id || (now && now.id) || mem().last[keyOf(ch)] || (mem().list[0] || {}).id;
        if (!id) { add(function (r) { openPanel(r.id); }); return; }
        if (!now || now.id !== id) play(ch, id);
        box = el("div", "rad glass");
        box.setAttribute("data-own-touch", "");
        document.body.appendChild(box);
        document.body.classList.add("has-mpanel");               // the player's bar out of the way
        function close() { if (!panel) return; panel = null; document.body.classList.remove("has-mpanel"); clearInterval(tick); TV.popNav(nav); if (box.parentNode) box.parentNode.removeChild(box); }
        function lines() {
            var l = mem().list, out = [];
            if (!now) return [{ t: T("Play Again"), run: function () { play(ch, id); draw(); } }, { t: T("Close"), run: close }];
            out.push({ t: T("Radio"), v: now.r.n, pick: true, run: choose, step: l.length > 1 ? function (n) { var i = l.map(function (r) { return r.id; }).indexOf(now.id); id = l[(i + n + l.length) % l.length].id; play(ch, id); } : null });
            out.push({ t: T("Delay"), v: say(now.c.d), big: true, step: function (n) { setDelay(now.c.d + n * (TV.isHeld() ? 2 : STEP)); } });
            if (canMix()) {
                out.push({ t: T("Sound"), v: now.c.mix ? T("Radio and Channel") : T("Radio Only"), pick: true, step: function () { now.c = save(ch, id, { mix: !now.c.mix }); channelSound(); }, run: function () { now.c = save(ch, id, { mix: !now.c.mix }); channelSound(); draw(); } });
                // an iPhone sets the sound of a page with its own buttons only
                if (!TV.IOS) out.push({ t: T("Radio Level"), v: now.c.r + "%", step: function (n) { now.c = save(ch, id, { r: Math.max(0, Math.min(100, now.c.r + n * 5)) }); now.deck.setLevel(now.c.r / 100); } });
                if (now.c.mix) out.push({ t: T("Channel Level"), v: now.c.c + "%", step: function (n) { now.c = save(ch, id, { c: Math.max(0, Math.min(100, now.c.c + n * 5)) }); channelSound(); } });
            }
            if (now.phone && TV.player.canMute()) out.push({ t: T("Channel's Sound"), v: now.quiet ? T("Off") : T("On"), pick: true, step: quietly, run: function () { quietly(); draw(); } });
            out.push({ t: T("Stop the Radio"), run: function () { stop(); close(); } });
            out.push({ t: T("Done"), run: close });
            return out;
        }
        function quietly() { now.quiet = !now.quiet; TV.player.setMuted(now.quiet); }
        function choose() {
            TV.menu(T("Radio"), mem().list.map(function (r) { return { label: r.n, check: now && r.id === now.id, focus: now && r.id === now.id, run: function () { id = r.id; play(ch, id); draw(); } }; }).concat([{ label: T("Add a Radio"), icon: "plus", run: function () { add(function (r) { id = r.id; play(ch, id); draw(); }); } }]));
        }
        function hint() {
            if (!now) return "";
            if (now.phone) return now.state !== "ready" ? T("Starting…") : now.on ? T("Your phone plays it. Mute the TV, then set the delay until the voice fits the picture.") : T("On this TV, your phone plays the radio: scan the code, on the same Wi-Fi.");
            var d = now.deck, s = Math.ceil(d.left || 0);
            return !d.state ? T("Starting…") : d.state === "wait" && s > 0 ? T("The radio is heard in {n} s.", { n: s }) : T("Add delay until the voice fits the picture.");
        }
        // at a line's ends: - and + for a number, an arrow for a choice
        function side(r, icon, cls) { return r.step ? "<i class='rad__s" + (r.pick ? cls + " is-arrow" : "") + "'>" + TV.icon(r.pick ? "right" : icon, 24) + "</i>" : ""; }
        function draw() {
            rows = lines();
            at = Math.max(0, Math.min(at, rows.length - 1));
            box.innerHTML = "<div class='rad__t'>" + TV.icon("radio", 34) + "<b>" + esc(T("Radio Commentary")) + "</b></div><div class='rad__h'>" + esc(hint()) + "</div>";
            var body = el("div", "rad__rows");
            rows.forEach(function (r, i) {
                var x = el("div", "rad__r" + (i === at ? " is-focused" : "") + (r.v === undefined ? " is-act" : "") + (r.big ? " is-big" : ""));
                x.innerHTML = r.v === undefined ? "<span>" + esc(r.t) + "</span>" : "<span>" + esc(r.t) + "</span>" + side(r, "less", " is-back") + "<em>" + esc(r.v) + "</em>" + side(r, "plus", "");
                var s = x.querySelectorAll(".rad__s");
                x.addEventListener("click", function (e) {
                    e.stopPropagation();
                    at = i;
                    if (r.step && s.length && (s[0].contains(e.target) || s[1].contains(e.target))) { r.step(s[0].contains(e.target) ? -1 : 1); draw(); } else if (r.run) r.run(); else draw();
                });
                body.appendChild(x);
            });
            box.appendChild(body);
            if (now && now.phone && now.urls && now.urls[0]) {
                if (!qr || qr._u !== now.urls[0]) { qr = el("div", "rad__qr"); qr._u = now.urls[0]; qr.appendChild(TV.qr.canvas(now.urls[0], 230)); }
                box.appendChild(qr);
            }
            box.classList.toggle("has-qr", !!(now && now.phone && now.urls));
        }
        var tick = setInterval(function () { var h = box.querySelector(".rad__h"), t = hint(); if (!chan()) { close(); return; } if (h && h.textContent !== t) h.textContent = t; }, 500);
        nav = { _rad: true,
            key: function (code) {
                var K = TV.KEY, r = rows[at];
                if (code === K.UP || code === K.DOWN) { var n = at + (code === K.UP ? -1 : 1); if (n < 0 || n >= rows.length) TV.sound.edge(); else { at = n; TV.sound.tick(); draw(); } return; }
                if (code === K.LEFT || code === K.RIGHT) { if (r && r.step) { r.step(code === K.LEFT ? -1 : 1); TV.sound.tick(); draw(); } else TV.sound.edge(); return; }
                if (TV.isBack(code)) close();
            },
            ok: function () { var r = rows[at]; if (r && r.run) r.run(); else if (r) { at = Math.min(at + 1, rows.length - 1); draw(); } } };
        panel = { close: close, draw: draw };
        TV.pushNav(nav);
        draw();
    }

    /* ---------- your radios ---------- */
    function add(done, was) {
        TV.prompt({ title: was ? T("Change the Address") : T("Add a Radio"), message: T("The address of your radio's stream (http or https), or of its .m3u or .pls file. Your radio's site often gives it."), value: was ? was.u : "", placeholder: "https://…/radio.mp3", url: true, onDone: function (u) {
            u = String(u).trim().replace(/^(?:https?:\/*)+(https?:\/\/)/i, "$1");
            if (u && !/^https?:\/\//i.test(u)) u = "https://" + u.replace(/^\/+/, "");
            if (!/^https?:\/\/[^\s\/]+\.?[^\s]*$/i.test(u)) { TV.toast(T("This is not an address."), true); return; }
            var guess = was ? was.n : u.replace(/^https?:\/\/(www\.|stream\.|icecast\.)?/i, "").split(/[\/:?]/)[0];
            setTimeout(function () {
                TV.prompt({ title: T("Its Name"), value: guess, placeholder: guess, onDone: function (n) { put(u, n); }, onCancel: function () { put(u, guess); } });
            }, 60);
        } });
        function put(u, n) {
            var m = mem(), r = was ? m.list.filter(function (x) { return x.id === was.id; })[0] : null;
            if (!r) { r = { id: "r" + Date.now().toString(36) }; m.list.push(r); if (m.list.length > 40) m.list.shift(); }
            r.u = u; r.n = String(n || "").trim().slice(0, 40) || T("Radio");
            keep(m);
            redraw();
            if (done) done(r);
        }
    }
    var kit = null;
    function title() { return T("Radio Commentary"); }
    function redraw() { if (kit) kit.redraw(title()); }
    function page() {
        var l = mem().list, rows = l.map(function (r) {
            return { label: r.n, desc: r.u, icon: "radio", acc: "chevron", run: function () {
                TV.menu(r.n, [{ label: T("Change the Address"), icon: "pencil", run: function () { add(null, r); } }, { label: T("Remove"), icon: "trash", danger: true, run: function () {
                    var m = mem();
                    m.list = m.list.filter(function (x) { return x.id !== r.id; });
                    Object.keys(m.set).forEach(function (k) { if (k.slice(-r.id.length - 1) === "|" + r.id) delete m.set[k]; });
                    Object.keys(m.last).forEach(function (k) { if (m.last[k] === r.id) delete m.last[k]; });
                    keep(m); redraw();
                } }]);
            } };
        });
        rows.push({ label: T("Add a Radio"), icon: "plus", acc: "chevron", desc: T("The address of your radio's stream (http or https), or of its .m3u or .pls file. Your radio's site often gives it."), run: function () { add(null); } });
        return { title: title(), icon: "radio", rows: rows, rebuild: page,
            desc: here() ? T("The match on the screen, your radio's voice over it. While you watch a channel: the player's menu, then Radio Commentary.")
                         : T("The match on the TV, your radio's voice on your phone, held back to fit the picture. While you watch a channel: the player's menu, then Radio Commentary.") };
    }

    TV.radio = {
        // js/osd.js: in the player's menu, during a match or once you have a radio
        playerItems: function (ch) {
            if (kid() || !(here() || byPhone())) return [];
            var match = !!(TV.sports && TV.sports.liveOn && TV.sports.liveOn(ch).length);
            if (!match && !(fan() && mem().list.length)) return [];
            return [{ label: title(), sub: now ? now.r.n : "", icon: fan() ? "radio" : "lock", check: !!now, run: function () { openPanel(); } }];
        },
        // js/settings.js
        row: function (k) {
            kit = k;
            if (!here() && !byPhone()) return null;
            return { label: title(), value: !fan() ? T("Supporter") : mem().list.length ? String(mem().list.length) : "", acc: "chevron", icon: fan() ? "radio" : "lock", desc: T("Your radio's commentary over the picture of a match, held back to fit it. You add your radios yourself."),
                run: function () { if (!fan()) { TV.becomeSupporter(T("The radio's commentary"), redraw); return; } k.push(page()); } };
        },
        page: page, open: openPanel, stop: stop, on: function () { return !!now; },
        debug: function () { return { now: now, how: now && now.deck ? now.deck.how : "", panel: !!panel, mem: mem() }; },
        test: TV.DEV ? { Deck: Deck, resolve: resolve, play: play, setDelay: setDelay } : undefined
    };
})(window);

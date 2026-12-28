/* ============================================================
   remote.js: (2.3) the phone as a remote, and Watch on TV.

   On a phone signed in to an APL TV account: Remote (your picture at
   the top, or Settings) shows a touch pad (a swipe or an edge: the
   arrows, its middle: OK, held: OK held), Back, Home, play and pause,
   the channels, the Guide, and a field that types on the TV (its
   search, or the keyboard open on it). From a channel, a movie or an
   episode (its page, or the player), Watch on TV starts it on the TV
   at the same minute: the TV finds it in its own playlists (by its
   name when its number differs), as Watch Together does.

   The screens of one account talk through APL TV's account server
   (tools/account/worker.js, /v1/remote/ws): a WebSocket each, to the
   account's own Durable Object, which passes a message to the screen
   it is for. What they say is sealed with a key made from the
   account's data key (js/account.js remote): the server only passes
   letters, and the screens of another account cannot reach them.

   A TV (Samsung, LG, Android TV, a computer) keeps its socket open
   while APL TV is in front and signed in (Settings > Account > Remote
   From Your Phone); a phone opens one when it needs it and closes it
   3 minutes later. A server without it (before 2.3) answers 404:
   nothing of this shows, and it is asked again 6 hours later.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, D = TV.data, el = TV.el, esc = TV.esc;
    var A = TV.account, R = A && A.remote;
    if (!R || typeof global.WebSocket !== "function") return;

    var PHONE = !!TV.PHONE;
    var CHECK_MS = 6 * 3600 * 1000, RETRY = [5, 10, 30, 60, 300], PING_MS = 30000, PONG_MS = 10000, IDLE_MS = 3 * 60000, AWAY_MS = 60000;
    var there = TV.load("remoteThere", null);          // { ok, at, srv }: the account server has it (asked every 6 hours)
    var ws = null, open = false, me = "", peers = [], tries = 0, away = false, usedAt = 0, tok = "";
    var retryT = null, pingT = null, pongT = null, awayT = null;
    var waiters = [], replies = {}, seen = {}, seenList = [], outQ = Promise.resolve(), inQ = Promise.resolve();
    var listeners = [], ui = null;

    /* ---------- is it there: signed in, and a server of 2.3 ---------- */
    function srv() { return A.server(); }
    function ok() { return !!(A.signedIn() && there && there.ok && there.srv === srv()); }
    function check(force) {
        if (!A.signedIn()) return Promise.resolve(false);
        if (!force && there && there.srv === srv() && Date.now() - there.at < CHECK_MS) return Promise.resolve(!!there.ok);
        return R.there().then(function () { return true; }, function (e) {
            if (e && e.status === 404) return false;                                // a server before 2.3
            throw e;                                                                // signed out elsewhere, no connection: as it was
        }).then(function (y) {
            var was = ok();
            there = { ok: y, at: Date.now(), srv: srv() };
            TV.save("remoteThere", there);
            if (ok() !== was) { TV.log("remote: " + (y ? "there" : "not on this server")); changed(); }
            return y;
        }, function () { return ok(); });                                          // no connection: as it was
    }
    function changed() {
        listeners.forEach(function (f) { try { f(); } catch (e) {} });
        if (ui) paintUi();
        if (TV.osd && TV.osd.iconsChanged) TV.osd.iconsChanged();
    }

    /* ---------- the socket ---------- */
    function wanted() {
        if (!ok() || !R.token()) return false;
        if (!PHONE) return TV.pref("phoneRemote") !== false && !away;
        return !!ui || Date.now() - usedAt < IDLE_MS || !!(TV.family && TV.family.waits());       // (2.5) a parent's phone: a child's question (js/family.js)
    }
    function connect() {
        clearTimeout(retryT); retryT = null;
        if (ws || !wanted()) return;
        var s;
        tok = R.token();
        try { s = new global.WebSocket(srv().replace(/^http/i, "ws") + "/v1/remote/ws", ["apl-tv-remote", tok]); }
        catch (e) { TV.log("remote: " + e.message); later(); return; }
        ws = s; open = false;
        s.onopen = function () {
            if (ws !== s) return;
            open = true; tries = 0;
            raw({ t: "hi", tv: PHONE ? 0 : 1 });
            beat();
            TV.log("remote: connected");
        };
        s.onmessage = function (e) { if (ws === s) got(e.data); };
        s.onclose = function (e) {
            if (ws !== s) return;
            dropped();
            TV.log("remote: closed (" + e.code + ")");
            // signed out from Your Screens or by a new password: the account's sync says so and signs this screen out
            if (e.code === 4001) { tries = RETRY.length - 1; try { A.syncNow().catch(function () {}); } catch (x) {} }
            later();
        };
        s.onerror = function () {};
    }
    function dropped() {
        ws = null; open = false; me = ""; peers = [];
        stopBeat();
        var l = waiters; waiters = [];
        l.forEach(function (w) { clearTimeout(w.t); w.res(null); });
        Object.keys(replies).forEach(function (id) { answer(id, { ok: false, why: "off" }); });
        changed();
    }
    function later() {
        clearTimeout(retryT); retryT = null;
        if (!wanted()) return;
        var s = RETRY[Math.min(tries++, RETRY.length - 1)];
        retryT = setTimeout(connect, s * 1000 * (0.8 + Math.random() * 0.4));
    }
    function hangUp(why) {
        clearTimeout(retryT); retryT = null;
        if (!ws) return;
        var s = ws;
        ws = null;
        try { s.close(1000, why || "bye"); } catch (e) {}
        dropped();
    }
    // a "ping" every 30 s (answered by Cloudflare without waking the server): no "pong" in 10 s, it starts again
    function beat() {
        stopBeat();
        pingT = setInterval(function () {
            if (!open || pongT) return;
            raw("ping");
            pongT = setTimeout(function () {
                pongT = null;
                TV.log("remote: no answer, again");
                var s = ws; ws = null;
                try { s.close(); } catch (e) {}
                dropped(); later();
            }, PONG_MS);
        }, PING_MS);
    }
    function stopBeat() { clearInterval(pingT); clearTimeout(pongT); pingT = pongT = null; }
    function raw(m) { if (!ws || !open) return false; try { ws.send(typeof m === "string" ? m : JSON.stringify(m)); return true; } catch (e) { return false; } }

    function got(d) {
        if (d === "pong") { clearTimeout(pongT); pongT = null; return; }
        var m;
        try { m = JSON.parse(d); } catch (e) { return; }
        if (!m) return;
        if (m.t === "peers") {
            me = String(m.me || "");
            peers = (m.list || []).filter(function (p) { return p && p.c && p.c !== me; });
            var l = waiters; waiters = [];
            l.forEach(function (w) { clearTimeout(w.t); w.res(tvs()); });
            changed();
            return;
        }
        if (m.t === "gone") {
            peers = peers.filter(function (p) { return p.c !== m.to; });
            Object.keys(replies).forEach(function (id) { if (replies[id].to === m.to) answer(id, { ok: false, why: "gone" }); });
            changed();
            return;
        }
        if (m.t === "msg" && typeof m.m === "string") {
            var from = m.from;
            inQ = inQ.then(function () {
                return R.open(m.m).then(function (txt) { take(from, JSON.parse(txt)); });
            }).catch(function (e) { TV.log("remote: a message left out (" + (e && e.message) + ")"); });
        }
    }
    // one message from another screen of the account (each once: its id is kept)
    function take(from, x) {
        if (!x || typeof x !== "object" || typeof x.id !== "string" || seen[x.id]) return;
        seen[x.id] = 1; seenList.push(x.id);
        if (seenList.length > 200) delete seen[seenList.shift()];
        if (x.k === "re") { answer(x.re, x); return; }
        if (x.k === "fam") { if (TV.family) TV.family.heard(x); return; }          // (2.5) js/family.js
        if (PHONE || TV.pref("phoneRemote") === false) return;
        if (x.k === "key") press(String(x.c || ""));
        else if (x.k === "hold") hold();
        else if (x.k === "text") { var r = typeIn(x.v, !!x.done); if (!r.ok || x.done) reply(from, x, r); }
        else if (x.k === "play") reply(from, x, playHere(x));
        else if (x.k === "open" && TV.sendlink) TV.sendlink.openHere(x).then(function (r) { reply(from, x, r); }, function () { reply(from, x, { ok: false, why: "missing" }); });      // (2.5) js/sendlink.js
    }
    function answer(id, r) { var w = replies[id]; if (!w) return; delete replies[id]; clearTimeout(w.t); w.done(r); }
    function newId() { return TV.uid() + Math.random().toString(36).slice(2, 8); }
    /* to one screen, sealed, in the order they were said; wait: ms to wait for its answer (the promise gives it, or
       { ok: false, why: "late" }) */
    function send(to, x, wait) {
        x.id = newId();
        usedAt = Date.now();
        var p = new Promise(function (res) {
            if (!wait) { res(null); return; }
            replies[x.id] = { to: to, done: res, t: setTimeout(function () { answer(x.id, { ok: false, why: "late" }); }, wait) };
        });
        outQ = outQ.then(function () { return R.seal(JSON.stringify(x)); })
            .then(function (m) { if (!raw({ t: "to", to: to, m: m })) answer(x.id, { ok: false, why: "off" }); })
            .catch(function () { answer(x.id, { ok: false, why: "off" }); });
        return p;
    }
    function reply(to, x, r) { send(to, { k: "re", re: x.id, ok: !!r.ok, why: r.why || "", name: r.name || "" }); }
    function tvs() { return peers.filter(function (p) { return p.tv; }); }
    // the TVs, once the socket is open and the server said who is there (null: no connection in 8 s)
    function ready() {
        usedAt = Date.now();
        if (open && me) return Promise.resolve(tvs());
        tries = 0;
        connect();
        return new Promise(function (res) {
            var w = { res: res };
            w.t = setTimeout(function () { waiters = waiters.filter(function (o) { return o !== w; }); res(null); }, 8000);
            waiters.push(w);
        });
    }

    /* ---------- the TV: what the phone asks ---------- */
    var NAMES = { up: "UP", down: "DOWN", left: "LEFT", right: "RIGHT", ok: "ENTER", back: "RETURN", pp: "PLAYPAUSE", chup: "CH_UP", chdown: "CH_DOWN", info: "INFO" };
    // the remote's key, as desktop/keys.js makes one (webOS's own codes for Back and the channels: TV.KEY has them)
    function fire(code, type, rep, on) {
        var e;
        try { e = new KeyboardEvent(type, { bubbles: true, cancelable: true, repeat: !!rep }); } catch (x) { return; }
        Object.defineProperty(e, "keyCode", { get: function () { return code; } });
        Object.defineProperty(e, "which", { get: function () { return code; } });
        e._aplKey = true;
        (on || document.activeElement || document.body || document).dispatchEvent(e);
    }
    function tap(code, on) { fire(code, "keydown", false, on); fire(code, "keyup", false, on); }
    function onTabs() { return !!(TV.topNav && TV.shell && TV.topNav() === TV.shell.screen); }
    function press(name) {
        var K = TV.KEY, player = !!(TV.osd && TV.osd.isOpen());
        if (name === "home") { if (TV.shell && TV.shell.home) TV.shell.home(); return; }
        if (name === "guide") {
            if (!player && onTabs() && TV.action("tab:guide")) return;
            tap(K.GUIDE);
            return;
        }
        var k = NAMES[name];
        if (k && K[k]) tap(K[k]);
    }
    // OK held 0.7 s (a channel's or a title's menu), as js/touch.js does for a finger held
    function hold() {
        var K = TV.KEY, n = 0;
        fire(K.ENTER, "keydown");
        var rep = setInterval(function () { if (++n > 14) { clearInterval(rep); fire(K.ENTER, "keyup"); return; } fire(K.ENTER, "keydown", true); }, 50);
    }
    // what is typed on the phone: in the field open on the TV, else in Search
    function typeIn(v, done) {
        v = String(v || "").slice(0, 200);
        var f = TV.typingField && TV.typingField(), ime = TV.$("ime");
        if (f) {
            f.value = v; f.dispatchEvent(new Event("input", { bubbles: true }));
            if (done) tap(13, f);
            return { ok: true };
        }
        if (typeof global.__aplTyped === "function") {                         // Android's own field (js/ui.js editText)
            global.__aplTyped(v);
            if (done) tap(TV.KEY.RETURN);
            return { ok: true };
        }
        if (ime && document.activeElement === ime) {
            ime.value = v; ime.dispatchEvent(new Event("input", { bubbles: true }));
            if (done) tap(13, ime);
            return { ok: true };
        }
        if (onTabs() && !(TV.osd && TV.osd.isOpen()) && TV.search && TV.views && TV.views.search) {
            if (TV.shell.current() !== "search") TV.shell.go("search", true);
            if (done) TV.search.ask(v);
            else { TV.search.type("clear"); if (v) TV.search.type(v.toLowerCase()); }
            return { ok: true };
        }
        return { ok: false, why: "nofield" };
    }
    function norm(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, ""); }
    function allowed(ch) { return !!ch && !(D.isHidden && D.isHidden(ch)) && !(!TV.pref("showAdult") && D.catOf(ch) && D.catOf(ch).adult); }
    // the phone's channel here: the same one, else one of the same name (its quality first), else its name as written
    function findChannel(c) {
        var ch = c.id ? D.channel(c.id) : null;
        if (allowed(ch)) return ch;
        var key = String(c.key || "").split(":").pop(), same = key ? D.channelsNamed(key) : [];
        if (same.length) return same.filter(function (x) { return x.q === c.q; })[0] || same[0];
        var cat = D.catalog(), n = norm(c.name), hit = null;
        if (n && cat) cat.live.chans.some(function (x) { if (norm(x.name) === n && allowed(x)) { hit = x; return true; } return false; });
        return hit;
    }
    function whoOpen() { var a = TV.$("alert"); return !!(a && a.classList.contains("is-open") && a.querySelector(".who")); }
    function playHere(x) {
        if (whoOpen()) return { ok: false, why: "who" };
        if (!D.catalog()) return { ok: false, why: "loading" };
        if (x.ch) {
            var ch = findChannel(x.ch);
            if (!ch) return { ok: false, why: "missing" };
            TV.log("remote: the phone's channel " + ch.name);
            TV.live.play(ch);
            return { ok: true, name: ch.name };
        }
        var it = x.ref ? D.fromRef(x.ref) : null;
        if (!it || D.isHidden(it)) return { ok: false, why: "missing" };
        TV.log("remote: the phone's " + (x.s ? "episode" : "movie") + " " + TV.folders.inLog(it) + " at " + Math.round(+x.pos || 0) + " s");
        TV.detail.playVersion(it, x.s ? { season: +x.s, episode: +x.e } : null, Math.max(0, +x.pos || 0));
        return { ok: true, name: it.title || it.name };
    }

    /* ---------- the phone: Watch on TV ---------- */
    function pickTv(list, title, then) {
        if (list.length === 1) { then(list[0]); return; }
        var last = TV.load("remoteTv", "");
        TV.menu(title, list.map(function (p) { return { label: p.d || "APL TV", icon: "tv", focus: p.d === last, run: function () { TV.save("remoteTv", p.d); then(p); } }; }));
    }
    function noTv() {
        TV.alert({ title: T("No TV Found"), message: T("Open APL TV on your TV, signed in to the same account, then try again.") });
    }
    function noLink() { TV.alert({ title: T("Watch on TV"), message: T("No connection to APL TV's server.") }); }
    // what plays (or the page shown): { ch } a channel, else { item, ep, pos } a movie or an episode
    function canSend(w) {
        if (!w) return false;
        if (w.ch) return !/^(rec|replay|tsh):/.test(String(w.ch.id || ""));
        var it = w.item;
        return !!it && (it.kind === "movie" || it.kind === "series") && !it._yt && !/^(rec|replay):/.test(String(it.id || ""));
    }
    function watchOnTv(w) {
        if (!canSend(w)) return;
        var x = { k: "play" }, label;
        if (w.ch) { x.ch = { id: w.ch.id, name: w.ch.name, key: w.ch.key || "", q: w.ch.q || "" }; label = w.ch.name; }
        else {
            x.ref = D.titleRef(w.item, true);
            label = w.item.title || w.item.name;
            if (w.ep) { x.s = +w.ep.season; x.e = +w.ep.episode; label += " · " + T("S{s} E{e}", { s: x.s, e: x.e }); }
            x.pos = Math.max(0, Math.round(+w.pos || 0));
        }
        TV.toast(T("Looking for your TV…"));
        ready().then(function (list) {
            if (list === null) { noLink(); return; }
            if (!list.length) { noTv(); return; }
            pickTv(list, T("Watch on TV"), function (tv) {
                TV.toast(T("Sending to {tv}…", { tv: tv.d }));
                send(tv.c, x, 15000).then(function (r) {
                    if (r && r.ok) { sent(tv, label, w.fromPlayer); return; }
                    var why = r && r.why;
                    if (why === "missing") TV.alert({ title: T("Not on This TV"), message: T("{title} is not in the playlists of {tv}.", { title: label, tv: tv.d }) });
                    else if (why === "who") TV.alert({ title: T("Watch on TV"), message: T("{tv} is asking who is watching. Choose a profile on it, then try again.", { tv: tv.d }) });
                    else if (why === "loading") TV.alert({ title: T("Watch on TV"), message: T("{tv} is still loading your playlists. Try again in a moment.", { tv: tv.d }) });
                    else TV.alert({ title: T("Watch on TV"), message: T("{tv} did not answer. Is APL TV open on it?", { tv: tv.d }) });
                });
            });
        });
    }
    /* (2.5, js/sendlink.js) Send It to the TV: a title's page opens on the TV (x: what the phone read in a link or a name) */
    function sendOpen(x, label) {
        TV.toast(T("Looking for your TV…"));
        ready().then(function (list) {
            if (list === null) { noLink(); return; }
            if (!list.length) { noTv(); return; }
            pickTv(list, T("Send to TV"), function (tv) {
                TV.toast(T("Sending to {tv}…", { tv: tv.d }));
                send(tv.c, x, 20000).then(function (r) {
                    var why = r && r.why;
                    if (r && r.ok) { TV.toast(why === "notin" ? T("{title} is not in the playlists of {tv}.", { title: label || (r.name || ""), tv: tv.d }) : T("Opened on {tv}", { tv: tv.d }), true); return; }
                    if (why === "playing") TV.alert({ title: T("Send to TV"), message: T("{tv} is playing something. Stop it there, then try again.", { tv: tv.d }) });
                    else if (why === "who") TV.alert({ title: T("Send to TV"), message: T("{tv} is asking who is watching. Choose a profile on it, then try again.", { tv: tv.d }) });
                    else if (why === "loading") TV.alert({ title: T("Send to TV"), message: T("{tv} is still loading your playlists. Try again in a moment.", { tv: tv.d }) });
                    else if (why === "missing") TV.alert({ title: T("Send to TV"), message: T("{tv} found nothing for this link. Try the title's name.", { tv: tv.d }) });
                    else TV.alert({ title: T("Send to TV"), message: T("{tv} did not answer. Is APL TV open on it?", { tv: tv.d }) });
                });
            });
        });
    }
    // played on the TV: from the player, this phone can stop here
    function sent(tv, label, fromPlayer) {
        TV.log("remote: " + label + " plays on " + tv.d);
        if (!fromPlayer || !(TV.osd && TV.osd.playing())) { TV.toast(T("Playing on {tv}", { tv: tv.d })); return; }
        TV.alert({ title: T("Playing on {tv}", { tv: tv.d }), message: label,
            buttons: [{ label: T("Stop on This Phone"), run: function () { if (TV.osd.playing()) TV.osd.close(); } }, { label: T("Keep Playing Here") }] });
    }

    /* ---------- the phone: the Remote ---------- */
    function target() {
        var l = tvs(), last = TV.load("remoteTv", "");
        for (var i = 0; i < l.length; i++) if (l[i].d === last) return l[i];
        return l[0] || null;
    }
    function sendKey(name) {
        var tv = target();
        if (!tv) { TV.sound.edge(); flash(); return; }
        TV.haptic("select");
        send(tv.c, { k: name === "hold" ? "hold" : "key", c: name });
    }
    function flash() { if (!ui) return; ui.state.classList.remove("is-flash"); void ui.state.offsetWidth; ui.state.classList.add("is-flash"); }
    var textT = null, textNoted = false;
    function sendText(v, done) {
        clearTimeout(textT); textT = null;
        var tv = target();
        if (!tv) { flash(); return; }
        send(tv.c, { k: "text", v: v, done: done ? 1 : 0 }, done ? 6000 : 4000).then(function (r) {
            if (r && r.why === "nofield" && (done || !textNoted)) { textNoted = true; TV.toast(T("Nothing to type into on the TV: close what is open on it, then type again.")); }
        });
    }
    function btn(k, icon, label) { return "<div class='rmt__btn' data-k='" + k + "'>" + TV.icon(icon, 40) + "<span>" + esc(label) + "</span></div>"; }
    function openUi() {
        if (ui || !PHONE) return;
        usedAt = Date.now();
        var root = el("div", "rmt");
        root.setAttribute("data-own-touch", "");
        root.innerHTML = "<div class='rmt__top'><div class='rmt__x'>" + TV.icon("close", 34) + "</div><div class='rmt__tv'><span class='rmt__name'></span><i class='rmt__more'>" + TV.icon("down", 26) + "</i></div></div>" +
            "<div class='rmt__state'></div>" +
            "<div class='rmt__pad'><i class='rmt__a is-up'>" + TV.icon("up", 44) + "</i><i class='rmt__a is-down'>" + TV.icon("down", 44) + "</i><i class='rmt__a is-left'>" + TV.icon("right", 44) + "</i><i class='rmt__a is-right'>" + TV.icon("right", 44) + "</i><b class='rmt__ok'>" + esc(T("OK")) + "</b></div>" +
            "<div class='rmt__keys'>" + btn("back", "chevron", T("Back")) + btn("home", "home", T("Home")) + btn("pp", "playpause", T("Play/Pause")) +
            btn("guide", "calendar", T("Guide")) + btn("chup", "up", T("Channel Up")) + btn("chdown", "down", T("Channel Down")) + "</div>" +
            "<div class='rmt__type'></div><div class='rmt__link'></div>";
        var tf = TV.textField({ kind: "search", icon: "keyboard", placeholder: T("Type on the TV"), enter: "send",
            onFocus: function () { textNoted = false; },
            onInput: function (v) { clearTimeout(textT); textT = setTimeout(function () { sendText(v, false); }, 300); },
            onDone: function (v) { sendText(v, true); tf.set(""); } });
        root.querySelector(".rmt__type").appendChild(tf.el);
        if (TV.sendlink) TV.sendlink.field(root.querySelector(".rmt__link"));          // (2.5) a link or a name for the TV to open
        document.body.appendChild(root);
        var nav = { key: function (code) { if (TV.isBack(code)) closeUi(); return true; }, ok: function () {}, noBack: function () { return true; } };
        ui = { root: root, nav: nav, tf: tf, name: root.querySelector(".rmt__name"), tv: root.querySelector(".rmt__tv"), state: root.querySelector(".rmt__state"), pad: root.querySelector(".rmt__pad") };
        TV.pushNav(nav);
        wireUi();
        paintUi();
        setTimeout(function () { if (ui) root.classList.add("is-on"); }, 20);
        TV.log("remote: opened on the phone");
        ready().then(function (l) { if (ui && l === null) paintUi(true); });
    }
    function closeUi() {
        if (!ui) return;
        var u = ui;
        ui = null;
        clearTimeout(textT);
        u.tf.blur();
        TV.popNav(u.nav);
        u.root.classList.remove("is-on");
        setTimeout(function () { if (u.root.parentNode) u.root.parentNode.removeChild(u.root); }, 260);
        usedAt = Date.now();
    }
    function paintUi(failed) {
        var l = tvs(), tv = target();
        ui.name.textContent = tv ? tv.d : T("Remote");
        ui.tv.classList.toggle("has-more", l.length > 1);
        ui.root.classList.toggle("is-off", !tv);
        if (tv) ui.state.innerHTML = "";
        else if (failed || (!ws && retryT)) ui.state.innerHTML = "<b>" + esc(T("Remote")) + "</b><span>" + esc(T("No connection to APL TV's server.")) + "</span>";
        else if (open && me) ui.state.innerHTML = "<b>" + esc(T("No TV Found")) + "</b><span>" + esc(T("Open APL TV on your TV, signed in to the same account, then try again.")) + "</span>";
        else ui.state.innerHTML = "<span>" + TV.spinner(40) + "</span>";
    }
    // the pad: a swipe moves (a step every 64 page pixels, the finger can keep going), a tap on an edge is that arrow,
    // in the middle OK, a finger held OK held
    function wireUi() {
        var root = ui.root, pad = ui.pad, p = null, STEP = 64;
        function up(t, cls) { var b = t && t.closest ? t.closest(cls) : null; return b && root.contains(b) ? b : null; }
        root.addEventListener("pointerdown", function (e) {
            var b = up(e.target, ".rmt__btn, .rmt__x, .rmt__tv");
            if (b) { b.classList.add("is-down"); return; }
            if (!up(e.target, ".rmt__pad")) return;
            e.preventDefault();
            try { pad.setPointerCapture(e.pointerId); } catch (x) {}
            p = { id: e.pointerId, x: e.clientX, y: e.clientY, ax: e.clientX, ay: e.clientY, moved: false, held: false };
            pad.classList.add("is-down");
            var mine = p;
            p.t = setTimeout(function () { if (p !== mine || p.moved) return; p.held = true; sendKey("hold"); TV.haptic("heavy"); }, 550);
        });
        root.addEventListener("pointermove", function (e) {
            if (!p || e.pointerId !== p.id) return;
            var dx = e.clientX - p.ax, dy = e.clientY - p.ay;
            if (!p.moved && Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 18) { p.moved = true; clearTimeout(p.t); }
            if (p.held) return;
            if (Math.abs(dx) >= STEP && Math.abs(dx) > Math.abs(dy)) { sendKey(dx > 0 ? "right" : "left"); p.ax += dx > 0 ? STEP : -STEP; p.ay = e.clientY; }
            else if (Math.abs(dy) >= STEP) { sendKey(dy > 0 ? "down" : "up"); p.ay += dy > 0 ? STEP : -STEP; p.ax = e.clientX; }
        });
        function end(e) {
            [].forEach.call(root.querySelectorAll(".is-down"), function (b) { b.classList.remove("is-down"); });
            var b = up(e.target, ".rmt__btn, .rmt__x, .rmt__tv");
            if (!p && b && e.type === "pointerup") {
                if (b.classList.contains("rmt__x")) { TV.sound.back(); closeUi(); return; }
                if (b.classList.contains("rmt__tv")) { var l = tvs(); if (l.length > 1) pickTv(l, T("Choose a TV"), function () { if (ui) paintUi(); }); return; }
                sendKey(b.getAttribute("data-k"));
                return;
            }
            if (!p || e.pointerId !== p.id) return;
            var q = p;
            p = null;
            clearTimeout(q.t);
            if (q.moved || q.held || e.type !== "pointerup") return;
            var r = pad.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, dx = e.clientX - cx, dy = e.clientY - cy;
            var dist = Math.sqrt(dx * dx + dy * dy) / (Math.min(r.width, r.height) / 2);
            if (dist < 0.45) sendKey("ok");
            else if (Math.abs(dx) > Math.abs(dy)) sendKey(dx > 0 ? "right" : "left");
            else sendKey(dy > 0 ? "down" : "up");
        }
        root.addEventListener("pointerup", end);
        root.addEventListener("pointercancel", end);
    }

    /* ---------- when it connects ---------- */
    var signedTok = R.token();
    if (A.onChange) A.onChange(function () {
        if (!A.signedIn()) { signedTok = ""; hangUp("signed out"); changed(); return; }
        var fresh = R.token() !== signedTok;                   // a sign in: asked again (another server, another account)
        signedTok = R.token();
        if (ws && R.token() !== tok) hangUp("another account");
        check(fresh).then(function () { if (!PHONE && !ws) { tries = 0; connect(); } });
    });
    if (TV.onPref) TV.onPref(function (k) { if (k === "phoneRemote" && !PHONE) { if (TV.pref("phoneRemote") === false) hangUp("off"); else { tries = 0; connect(); } } });
    document.addEventListener("visibilitychange", function () {
        if (PHONE) return;
        clearTimeout(awayT);
        if (document.hidden) { awayT = setTimeout(function () { away = true; hangUp("away"); }, AWAY_MS); return; }
        away = false;
        if (!ws) { tries = 0; connect(); }
    });
    global.addEventListener("online", function () { if (!ws) { tries = 0; connect(); } });
    setTimeout(function () { check(false).then(connect); }, 5000);          // (a phone: only when it is wanted)
    setInterval(function () {
        check(false).then(function () { if (!ws && !retryT) connect(); });
        if (PHONE && ws && !wanted()) hangUp("idle");
    }, 60000);

    /* ---------- the player's button, the pages' (js/osd.js, js/detail.js, js/live.js) ---------- */
    function can() { return PHONE && ok(); }
    if (TV.osd && TV.osd.addButton) TV.osd.addButton({ id: "totv", icon: "toTv", label: function () { return T("Watch on TV"); },
        show: function (m) {
            if (!can()) return false;
            if (m === "live") return canSend({ ch: TV.osd.current() });
            var v = TV.osd.vodNow();
            return !!v && canSend(v);
        },
        run: function () {
            var v = TV.osd.vodNow(), c = TV.osd.current();
            if (c && TV.osd.mode() === "live") watchOnTv({ ch: c, fromPlayer: true });
            else if (v) watchOnTv({ item: v.item, ep: v.ep, pos: TV.player.position(), fromPlayer: true });
        } });

    TV.remote = {
        can: can,                                          // a phone, signed in, on a server of 2.3: Remote and Watch on TV
        there: ok,                                         // the account server has it (a TV: its setting shows)
        open: openUi, close: closeUi, isOpen: function () { return !!ui; },
        canSend: function (w) { return can() && canSend(w); },
        watchOnTv: watchOnTv, sendOpen: sendOpen,
        // a menu's row: Watch on TV for this channel, movie or episode
        item: function (w) { return can() && canSend(w) ? { label: T("Watch on TV"), icon: "toTv", run: function () { watchOnTv(w); } } : null; },
        check: function () { return check(true); },
        // (2.5) js/family.js: a word to every other screen of the account; the link opened again; is it open
        tell: function (x) { ready().then(function () { peers.forEach(function (p) { send(p.c, Object.assign({}, x)); }); }); },
        wake: function () { if (!ws && wanted()) { tries = 0; connect(); } }, live: function () { return open; },
        onChange: function (f) { listeners.push(f); },
        debug: function () { return { ok: ok(), there: there, ws: !!ws, open: open, me: me, peers: peers, tries: tries, away: away, wanted: wanted() }; }
    };
})(window);

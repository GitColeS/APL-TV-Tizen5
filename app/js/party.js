/* ============================================================
   party.js: (2.0, n°7) Watch Together.

   Friends each on their own APL TV watch the same movie or episode at
   the same moment. One starts a party from the player (its menu, Watch
   Together): a code of 6 letters shows. The others type it in Settings >
   Watch Together > Join: APL TV finds the title in their own playlists
   (its name and year: each one plays from their own provider) and starts
   it at the same minute.

   Then anyone can pause, play or move in it: the others follow ("Sam
   paused"). The next episode goes for everyone too. A screen that fell
   behind (its stream waited) catches up by itself.

   APL TV's account server keeps the party (tools/account/worker.js,
   /v1/party): the title, where it is, playing or paused, and the first
   names of the screens, for 12 hours after its last change. No account
   needed: the code is the key. Each screen looks every 2 seconds while
   it is in a party, and says what it did at once.

   (2.3) A channel too (each one on the same channel of their own
   playlists, live is the same moment for everyone), a party started for
   a friend from a title's page (paused at its start until someone
   presses Play: js/friends.js), and reactions and short messages
   (js/reactions.js), brought by the same looks.

   (2.5) Watch Next: a list for the evening, kept with the party. Anyone
   in it adds movies or episodes (a title's page, the player's menu),
   moves or removes them. When a title ends, the first one of the list
   starts for everybody after a few seconds that anyone can stop; each
   screen plays it from its own playlists, and a screen that has not got
   it is told so and stays in the party. The list is not sealed, as the
   party's title is not: the same names, nothing more. A screen of 2.4.9
   ignores the list and is told the title that starts the old way.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, D = TV.data, el = TV.el, esc = TV.esc;
    var POLL = 2000, SLOW = 10000, DRIFT = 2, STILL = 0.7, JUMP = 4;     // seconds apart before a screen is put back in step (playing, paused)
    var P = null;                       // the party: { code, rev, title, pos, playing, at, members }
    var off = 0;                        // the server's clock minus ours (ms)
    var pollTimer = null, tickTimer = null, busy = false;
    var last = null;                    // what this screen played a second ago: { pos, playing, t }
    var quietUntil = 0;                 // a change made here from the party: not told back to it
    var pending = false;                // the party's title asked: its minute applied once it plays
    var lastDrift = 0, names = null, whoEl = null;     // whoEl: the code window's "With ..." line, kept up to date
    var Q = [], qv = -1, canQ = false, nextClose = null, nextT = null;    // (2.5) the list, its version, whether this server has it, the countdown on screen
    var lastSay = -1, sayFns = [];                      // (2.3) the last reaction or message seen (-1: not known yet, or a server before 2.3)

    function member() {
        var m = TV.load("partyMember", "");
        if (!/^[A-Za-z0-9_-]{8,24}$/.test(m)) {
            m = ""; var a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
            for (var i = 0; i < 16; i++) m += a.charAt(Math.floor(Math.random() * a.length));
            TV.save("partyMember", m);
        }
        return m;
    }
    // what the others read: the profile's name, else the kind of screen
    function myName() {
        var p = TV.profiles && TV.profiles.current ? TV.profiles.current() : null;
        return (p && p.name) || (TV.TIZEN ? "Samsung" : TV.WEBOS ? "LG" : TV.PHONE ? T("Phone") : TV.ANDROID ? "Android TV" : TV.DESKTOP ? T("Computer") : "APL TV");
    }
    function server() { return TV.account && TV.account.server ? TV.account.server() : "https://apl-tv-account.apl-tv.workers.dev"; }
    function api(method, path, body) {
        return global.fetch(server() + path, { method: method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" })
            .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || ("HTTP " + r.status)); e.code = j.error; throw e; } return j; }); });
    }
    function why(e) {
        var c = e && (e.code || e.message);
        return c === "no_party" ? T("No party has this code (or it ended).") : c === "full" ? T("This party is full.")
             : /Failed to fetch|NetworkError|Load failed/i.test(String(c)) ? T("No connection to APL TV's server.") : T("It did not work: {e}", { e: c });
    }
    function norm(c) { return String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6); }
    function shown(c) { return c.slice(0, 3) + " " + c.slice(3); }

    /* ---------- the title: what each screen finds in its own playlists ---------- */
    function now() { return TV.osd && TV.osd.vodNow ? TV.osd.vodNow() : null; }
    /* (2.3) a channel: its name as the playlists' channels are grouped (smart.js: "TF1 FHD", "FR| TF1" -> "tf1"), so
       each screen finds the same channel in its own playlists */
    function chanKey(ch) { return String(ch.key || "").split(":").pop() || String(ch.name || "").toLowerCase().replace(/[^a-z0-9]+/g, ""); }
    function liveTitle(ch) { var n = chanKey(ch); return { t: ch.name, k: "c:" + n, kind: "live", n: n, y: 0 }; }
    function isLive(t) { return !!t && t.kind === "live"; }
    // the channel playing in the player now (not a movie)
    function chanNow() { return TV.osd && TV.osd.isOpen && TV.osd.isOpen() && !now() && TV.osd.current ? TV.osd.current() : null; }
    function findChan(t) {
        var l = D.channelsNamed ? D.channelsNamed(t.n) : [];
        if (!l.length) return null;
        var fav = D.favIds ? D.favIds() : [], q = TV.smart && TV.smart.qualityRank ? TV.smart.qualityRank : function () { return 0; };
        // a favorite of yours first, then the best quality
        return l.slice().sort(function (a, b) { return ((fav.indexOf(b.id) >= 0) - (fav.indexOf(a.id) >= 0)) * 100 + q(b.q) - q(a.q); })[0];
    }
    // back to the tabs (a title's page, a menu…), as voice.js does, before a channel opens full screen
    function toTop() {
        var i;
        try { if (TV.osd.isOpen()) TV.osd.close(); } catch (e) {}
        for (i = 0; i < 12 && TV.person && TV.person.isOpen(); i++) TV.person.close();
        for (i = 0; i < 12 && TV.detail.isOpen(); i++) TV.detail.close();
        ["menu", "alert"].forEach(function (id) { var r = TV.$(id); if (r) r.classList.remove("is-open"); });
        for (i = 0; i < 12 && TV.topNav() && TV.topNav() !== TV.shell.screen; i++) TV.popNav(TV.topNav());
    }
    function titleOf(v) {
        var r = D.titleRef(v.item, true), t = { t: r.t, k: r.k, kind: r.kind, id: r.id, y: v.item.year || 0 };
        if (v.ep) { t.s = +v.ep.season; t.e = +v.ep.episode; }
        return t;
    }
    function keyOf(t) { return t ? t.k + (t.s ? "|" + t.s + "x" + t.e : "") : ""; }
    function find(t) { return t ? (isLive(t) ? findChan(t) : D.fromRef({ id: t.id, kind: t.kind, k: t.k, t: t.t })) : null; }
    function label(t) {
        return t.s ? t.t + " · " + T("S{s} E{e}", { s: t.s, e: t.e }) : t.t + (t.y ? " (" + t.y + ")" : "");
    }

    /* ---------- the party's minute, on this screen's clock ---------- */
    function expected(p) { return p.pos + (p.playing ? Math.max(0, (Date.now() + off - p.at) / 1000) : 0); }
    function state() {
        var s = TV.player.state();
        return { playing: s === "PLAYING", pos: TV.player.position(), ready: s === "PLAYING" || s === "PAUSED" };
    }
    // the party's state on this screen: its minute, playing or paused
    function apply(p) {
        if (isLive(p.title)) return;                    // (2.3) live: the same moment for everyone already
        var s = state();
        if (!s.ready) { pending = true; return; }
        pending = false;
        var at = expected(p);
        // (2.0) what the party just set is what this screen holds now: a Play pressed here next is seen (it was
        // lost when the picture, paused by the party, still said it was loading)
        quietUntil = Date.now() + 2500; last = { pos: at, playing: !!p.playing, t: Date.now() };
        if (Math.abs(s.pos - at) > (p.playing ? DRIFT : STILL)) TV.player.seekTo(at);
        if (p.playing && !s.playing) TV.player.resume();
        else if (!p.playing && s.playing) TV.player.pause();
    }
    // the party's title: started here at its minute (a movie at once, an episode from its series' page)
    // quiet (2.3): not found, nothing said here (an invitation says it its own way, js/friends.js)
    // stay (2.5): the title came from the list: a screen that has not got it is told so and stays in the party
    function open(t, quiet, stay) {
        var it = find(t);
        if (!it) {
            if (stay) { pending = false; TV.alert({ title: T("Not in Your Playlists"), message: T("{title} is not in your playlists, so this screen cannot play it with the others. You stay in the party: the others go on.", { title: label(t) }) }); return false; }
            if (!quiet) TV.alert({ title: T("Not in Your Playlists"), message: T("{title} is not in your playlists, so this screen cannot play it with the others. The party goes on without this screen.", { title: label(t) }) });
            leave(true);
            return false;
        }
        // (2.3) a channel: full screen, unless it already plays there
        if (isLive(t)) { var c = chanNow(); if (!c || chanKey(c) !== t.n) { toTop(); TV.live.play(it); } return true; }
        pending = true; quietUntil = Date.now() + 30000; last = null;
        TV.detail.playVersion(it, t.s ? { season: t.s, episode: t.e } : null, Math.max(0, expected(P)));
        return true;
    }

    /* ---------- what this screen does, told to the party ---------- */
    function push(act, title) {
        if (!P) return;
        var s = state(), b = { pos: Math.max(0, s.pos || 0), playing: !!s.playing, act: act, name: myName(), member: member() };
        if (title) b.title = title;
        api("PUT", "/v1/party/" + P.code, b).then(function (j) { got(j, 0, 0, true); }).catch(function (e) { TV.log("party push: " + (e && e.message)); });
    }
    function tick() {
        if (!P) return;
        // (2.3) a channel: another one chosen here leaves the party (the player closed: still in it, as for a movie)
        if (isLive(P.title)) {
            var c = chanNow();
            if (c && chanKey(c) !== P.title.n && Date.now() > quietUntil) { TV.toast(T("You left the party: another title plays here")); leave(true); }
            return;
        }
        var v = now();
        if (!v) { last = null; return; }
        if (keyOf(titleOf(v)) !== keyOf(P.title)) {
            if (Date.now() < quietUntil) return;
            // another episode of the same series, chosen here: for everyone; another title: this screen leaves
            var t = titleOf(v);
            if (t.k === P.title.k && t.s) { P.title = t; last = null; push("title", t); return; }
            TV.toast(T("You left the party: another title plays here"));
            leave(true);
            return;
        }
        var s = state(), at = Date.now();
        if (pending) { if (s.ready) apply(P); return; }
        /* (2.0) The stream waiting (Play or a jump makes it load a moment): what this screen held is kept, its clock
           stopped, so the Play or the jump is still told once it plays (it was forgotten: the others stayed paused) */
        if (!s.ready || TV.player.isBuffering()) { if (last) last.t = at; return; }
        if (last && at > quietUntil) {
            var exp = last.pos + (last.playing ? (at - last.t) / 1000 : 0);
            if (s.playing !== last.playing) push(s.playing ? "play" : "pause");
            else if (Math.abs(s.pos - exp) > JUMP) push("seek");
            // fell behind or ahead (a stream that waited): back to the party's minute, once in a while
            else if (P.playing && s.playing && Math.abs(s.pos - expected(P)) > DRIFT && at - lastDrift > 15000) {
                lastDrift = at; quietUntil = at + 2500; TV.log("party: back in step (" + Math.round(s.pos - expected(P)) + " s)");
                TV.player.seekTo(expected(P));
            }
        }
        last = { pos: s.pos, playing: s.playing, t: at };
    }

    /* ---------- what the party did, from the server ---------- */
    function got(j, t0, t1, mine) {
        if (!P || j.code !== P.code) return;
        if (t0) off = j.now - (t0 + t1) / 2;
        memberNews(j.members);
        heard(j);
        queued(j);
        if (j.rev <= P.rev) return;
        var before = P, changed = keyOf(j.title) !== keyOf(before.title);
        P = { code: j.code, rev: j.rev, title: j.title, pos: j.pos, playing: j.playing, at: j.at, members: j.members };
        TV.save("party", { code: P.code, at: Date.now() });
        if (mine || j.mine) return;
        var who = j.by || "APL TV";
        if (j.act === "pause") TV.toast(T("{name} paused", { name: who }));
        else if (j.act === "play") TV.toast(T("{name} pressed play", { name: who }));
        else if (j.act === "seek") TV.toast(T("{name} moved to {time}", { name: who, time: clock(j.pos) }));
        else if (j.act === "title") TV.toast(T("{name} chose {title}", { name: who, title: label(j.title) }));
        var v = now();
        if (changed) stopCount();
        if (changed || (v && keyOf(titleOf(v)) !== keyOf(j.title))) { if (v || changed) open(j.title, false, j.via === "queue"); return; }
        if (v) apply(P);
    }
    function memberNews(list) {
        var n = (list || []).filter(function (m) { return !m.me; }).map(function (m) { return m.n; });
        if (names) {
            n.forEach(function (x) { if (names.indexOf(x) < 0) TV.toast(T("{name} joined the party", { name: x })); });
            names.forEach(function (x) { if (n.indexOf(x) < 0) TV.toast(T("{name} left the party", { name: x })); });
        }
        names = n;
        if (P) P.members = list;
        // (2.0) the code window still open says who is in now (it stayed on "Nobody has joined yet" after a friend joined)
        if (whoEl && document.body.contains(whoEl)) whoEl.innerHTML = whoLine(n);
    }
    /* (2.3) the reactions and messages since the last one seen (js/reactions.js shows them); a server before 2.3 sends no sn */
    function heard(j) {
        if (typeof j.sn !== "number") return;
        if (lastSay >= 0) (j.says || []).forEach(function (x) { if (!x.mine && x.i > lastSay) sayFns.forEach(function (f) { try { f(x); } catch (e) {} }); });
        lastSay = Math.max(lastSay, j.sn);
    }
    function sayQ() { return "&s=" + (lastSay < 0 ? "new" : lastSay); }
    function say(k, v) {
        if (!P) return Promise.reject(new Error("no_party"));
        return api("POST", "/v1/party/" + P.code + "/say", { member: member(), name: myName(), k: k, v: v });
    }
    function clock(s) { s = Math.max(0, Math.round(s)); var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (x < 10 ? "0" : "") + x; }
    function poll() {
        clearTimeout(pollTimer);
        if (!P) return;
        if (busy) { pollTimer = setTimeout(poll, POLL); return; }
        busy = true;
        var t0 = Date.now(), code = P.code;
        api("GET", "/v1/party/" + code + "?m=" + member() + "&n=" + encodeURIComponent(myName()) + sayQ() + "&q=" + qv).then(function (j) {
            busy = false; got(j, t0, Date.now());
        }).catch(function (e) {
            busy = false;
            if (e && e.code === "no_party" && P && P.code === code) { TV.toast(T("The party ended")); leave(true); return; }
        }).then(function () { if (P) pollTimer = setTimeout(poll, document.hidden ? SLOW : POLL); });
    }
    function run() {
        clearInterval(tickTimer); tickTimer = setInterval(tick, 1000);
        poll();
    }

    /* ---------- (2.5) Watch Next ---------- */
    function resetQ() { Q = []; qv = -1; canQ = false; }
    // the list a look of the server brought (a server before 2.5 sends no qv: nothing is offered)
    function queued(j) {
        if (typeof j.qv !== "number") return;
        canQ = true;
        if (j.queue) Q = j.queue;
        qv = j.qv;
        if (j.hold && nextClose) stopCount(true);                 // someone pressed Stop
    }
    function qcall(op, o) {
        if (!P) return Promise.reject(new Error("no_party"));
        var b = { member: member(), name: myName(), op: op };
        for (var k in o) b[k] = o[k];
        return api("POST", "/v1/party/" + P.code + "/queue", b).then(function (j) { if (j.queue) { Q = j.queue; qv = j.qv; } return j; });
    }
    function qTitle(item, ep) { var t = titleOf({ item: item, ep: ep }); return t; }
    function qKey(t) { return keyOf(t); }
    // titles: [{ item, ep }] added at the end; what is already waiting or playing is left out by the server
    function add(list) {
        if (!P || !canQ) return Promise.resolve(0);
        var items = list.map(function (x) { return qTitle(x.item, x.ep); }), n0 = Q.length;
        return qcall("add", { items: items }).then(function (j) {
            var n = Q.length - n0;
            TV.toast(n > 0 ? (n === 1 ? T("Added to Watch Next") : T("{n} titles added to Watch Next", { n: n })) : T("Already in Watch Next"));
            return n;
        }, function (e) { TV.toast(why(e)); return 0; });
    }
    function stopCount(told) {
        clearInterval(nextT); nextT = null;
        if (nextClose) { var c = nextClose; nextClose = null; try { c(); } catch (e) {} if (told) TV.toast(T("The next title was stopped")); }
    }
    function startNext(force) {
        var head = Q[0];
        if (!head || !P) return;
        stopCount();
        qcall("next", { key: qKey(head), force: !!force }).then(function (j) {
            if (j.done) { got(j, 0, 0, true); open(P.title, false, true); }
            else if (j.held) TV.toast(T("The next title was stopped"));
        }, function () {});
    }
    /* The title that played here ended (js/osd.js asks): with a list, the first one starts for everybody after 8 seconds
       that anyone can stop. Returns what to call once the player has closed, else null */
    function endedHere() {
        if (!P || !canQ || !Q.length || isLive(P.title)) return null;
        var head = Q[0];
        return function () {
            if (!P || Q[0] !== head && (!Q[0] || qKey(Q[0]) !== qKey(head))) return;
            var left = 8, box = el("div", "wn"), cnt = el("div", "wn__in", "");
            box.appendChild(el("div", "wn__t", esc(label(head))));
            if (head.by) box.appendChild(el("div", "wn__by", esc(T("Added by {name}", { name: head.by }))));
            box.appendChild(cnt);
            function draw() { cnt.textContent = T("Starts in {n} s", { n: left }); }
            draw();
            stopCount();
            nextClose = TV.alert({ title: T("Watch Next"), node: box, buttons: [{ label: T("Play Now"), run: function () { nextClose = null; startNext(true); } },
                { label: T("Stop"), run: function () { nextClose = null; stopCount(); qcall("stop", {}).then(function () { TV.toast(T("The next title was stopped")); }, function () {}); } }],
                onCancel: function () { nextClose = null; stopCount(); qcall("stop", {}).then(null, function () {}); } });
            nextT = setInterval(function () { if (--left <= 0) { startNext(false); return; } draw(); }, 1000);
        };
    }
    // the episodes a press adds: after the last one of this series that waits, else after the one that plays, else from the one Play starts
    function episodesAfter(eps, k0, start) {
        var i = -1, k = null, j;
        Q.forEach(function (t) { if (t.k === k0 && t.s) k = t; });
        if (!k && P && P.title.k === k0 && P.title.s) k = P.title;
        if (k) { for (j = 0; j < eps.length; j++) if (+eps[j].season === +k.s && +eps[j].episode === +k.e) i = j; return i >= 0 ? eps.slice(i + 1, i + 41) : []; }
        i = start ? eps.indexOf(start) : 0;
        return eps.slice(Math.max(0, i), Math.max(0, i) + 40);
    }
    // o: { item, eps (all the episodes in order), start (the one Play would start), saga: [items] }
    function pageMenu(o) {
        var it = o.item, items = [];
        if (it.kind === "movie" || !o.eps) {
            items.push({ label: T("Add This Movie"), icon: "plus", run: function () { add([{ item: it }]); } });
            if (o.saga && o.saga.length > 1) {
                // in the order they came out (the page's own movie is not in its saga's list: it takes its place by its year)
                var saga = o.saga.map(function (x, i) { return { x: x, i: i, y: +x.year || 9999 }; }).sort(function (a, b) { return a.y - b.y || a.i - b.i; }).map(function (z) { return { item: z.x }; });
                items.push({ label: T("Add the Whole Saga") + "  ·  " + saga.length, icon: "plus", run: function () { add(saga); } });
            }
        } else {
            var first = episodesAfter(o.eps, D.titleRef(it).k, o.start), sn = first.length ? first[0].season : 0;
            var ofSeason = first.filter(function (e) { return e.season === sn; });
            function eps(l) { return l.map(function (e) { return { item: it, ep: e }; }); }
            if (first.length) items.push({ label: T("Add the Next Episode"), icon: "plus", run: function () { add(eps(first.slice(0, 1))); } });
            if (first.length > 1) items.push({ label: T("Add the Next {n} Episodes", { n: Math.min(5, first.length) }), icon: "plus", run: function () { add(eps(first.slice(0, 5))); } });
            if (ofSeason.length > 5) items.push({ label: T("Add the Rest of Season {n}", { n: sn }) + "  ·  " + ofSeason.length, icon: "plus", run: function () { add(eps(ofSeason)); } });
            if (!first.length) items.push({ label: T("No more episodes to add"), off: true, run: function () {} });
        }
        items.push({ label: T("Watch Next") + (Q.length ? "  ·  " + Q.length : ""), icon: "list", run: function () { listMenu(); } });
        TV.menu(T("Watch Next"), items);
    }
    function entryMenu(i) {
        var at = i, t = Q[i];
        TV.menu(label(t), function () {
            at = Math.max(0, Math.min(at, Q.length - 1));
            if (!Q.length) return [];
            return TV.moveItems(at, Q.length, function (d) {
                var cur = Q[at];
                return qcall("move", { i: at, to: at + d, key: qKey(cur) }).then(function () { at = Math.max(0, Math.min(Q.length - 1, at + d)); });
            }, "list").concat([{ label: T("Remove"), icon: "trash", danger: true, run: function () { var c = Q[at]; if (c) qcall("remove", { i: at, key: qKey(c) }).then(function () { TV.toast(T("Removed from Watch Next")); }, function (e) { TV.toast(why(e)); }); } }]);
        });
    }
    function myListPick() {
        var l = [];
        try { l = (D.itemsIn("movies", "mylist") || []).filter(function (x) { return TV.room && TV.room.mayShow(x); }).slice(0, 30); } catch (e) {}
        if (!l.length) { TV.toast(T("Your list has no movie yet")); return; }
        TV.menu(T("Add From My List"), l.map(function (x) { return { label: x.title || x.name, icon: "plus", run: function () { add([{ item: x }]); } }; }));
    }
    // the list: each title waiting, who added it; OK on one moves or removes it
    function listMenu() {
        if (!P || !canQ) return;
        if (!Q.length) {
            TV.alert({ title: T("Watch Next"), message: T("Nothing is waiting. Add movies or episodes, from a title's page, and each one starts for everybody when the one before ends."),
                buttons: [{ label: T("Add From My List"), run: myListPick }, { label: T("OK") }] });
            return;
        }
        TV.menu(T("Watch Next"), function () {
            var l = Q.map(function (t, i) { return { label: (i + 1) + ".  " + label(t), sub: t.by ? T("Added by {name}", { name: t.by }) : "", icon: "list", run: function () { entryMenu(i); } }; });
            l.push({ label: T("Add From My List"), icon: "plus", run: myListPick });
            l.push({ label: T("Clear the List"), icon: "trash", danger: true, run: function () { qcall("clear", {}).then(function () { TV.toast(T("Watch Next is empty")); }, function (e) { TV.toast(why(e)); }); } });
            return l;
        });
    }
    function queueItem() {
        if (!P || !canQ || isLive(P.title)) return null;
        return { label: T("Watch Next") + (Q.length ? "  ·  " + Q.length : ""), icon: "list", run: listMenu };
    }

    /* ---------- start, join, leave ---------- */
    function began(j, what) {
        P = { code: j.code, rev: j.rev, title: j.title, pos: j.pos, playing: j.playing, at: j.at, members: j.members };
        off = j.now - Date.now(); names = []; last = null; pending = false; lastSay = -1; resetQ(); queued(j);
        TV.save("party", { code: P.code, at: Date.now() });
        TV.log("party " + P.code + " " + (what || "started"));
        run();
        return P;
    }
    // o.quiet (2.3): no code shown (an invitation to friends follows, js/friends.js); gives the party
    function start(o) {
        var v = now(), ch = chanNow();
        if (!v && ch) return startLive(ch, o);
        if (!v || !v.item || (v.item.kind !== "movie" && v.item.kind !== "series")) { TV.toast(T("Start a movie or an episode first")); return Promise.reject(new Error("nothing")); }
        if (P) leave(true);                             // (2.3) a party of another title, left for this one
        var s = state();
        return api("POST", "/v1/party", { title: titleOf(v), pos: Math.max(0, s.pos || 0), playing: !!s.playing, name: myName(), member: member() }).then(function (j) {
            began(j);
            if (!(o && o.quiet)) showCode();
            return P;
        }, function (e) { TV.toast(why(e)); throw e; });
    }
    /* (2.3) for a friend, from a title's page: the party starts paused at that minute, and the title opens here paused
       too, until one of you presses Play */
    function startFor(item, ep, pos) {
        if (P) leave(true);
        return api("POST", "/v1/party", { title: titleOf({ item: item, ep: ep }), pos: Math.max(0, pos || 0), playing: false, name: myName(), member: member() }).then(function (j) {
            began(j, "started for a friend");
            open(P.title);
            return P;
        }, function (e) { TV.toast(why(e)); throw e; });
    }
    // (2.3) a channel: each one on the same channel of their own playlists
    function startLive(ch, o) {
        if (P) leave(true);
        return api("POST", "/v1/party", { title: liveTitle(ch), pos: 0, playing: true, name: myName(), member: member() }).then(function (j) {
            began(j, "started on a channel");
            quietUntil = Date.now() + 8000;
            if (!chanNow() || chanKey(chanNow()) !== P.title.n) open(P.title);
            if (!(o && o.quiet)) showCode();
            return P;
        }, function (e) { TV.toast(why(e)); throw e; });
    }
    /* cb (2.3, an invitation: js/friends.js): cb("joined") once it plays here, cb("missing", title) when it is not in
       this screen's playlists (nothing said here then), cb("") when it did not work */
    function join(code, cb) {
        code = norm(code);
        if (code.length !== 6) { TV.toast(T("A party's code has 6 letters and numbers.")); if (cb) cb(""); return; }
        if (P && P.code === code) { if (!cb) showCode(); else { if (!TV.party.playing()) open(P.title); cb("joined"); } return; }
        if (P) leave(true);
        var t0 = Date.now();
        api("GET", "/v1/party/" + code + "?m=" + member() + "&n=" + encodeURIComponent(myName()) + "&s=new").then(function (j) {
            off = j.now - (t0 + Date.now()) / 2;
            P = { code: j.code, rev: j.rev, title: j.title, pos: j.pos, playing: j.playing, at: j.at, members: j.members };
            names = j.members.filter(function (m) { return !m.me; }).map(function (m) { return m.n; });
            lastSay = typeof j.sn === "number" ? j.sn : -1;
            resetQ(); queued(j);
            TV.save("party", { code: P.code, at: Date.now() });
            TV.log("party " + P.code + " joined");
            var host = names.join(", ");
            if (!open(j.title, !!cb)) { if (cb) cb("missing", j.title); return; }
            TV.toast(host ? T("You joined the party of {names}", { names: host }) : T("You joined the party"));
            run();
            if (cb) cb("joined");
        }).catch(function (e) { TV.toast(why(e)); if (cb) cb(""); });
    }
    function leave(quiet) {
        if (!P) return;
        var code = P.code;
        P = null; names = null; pending = false; last = null; lastSay = -1; resetQ(); stopCount();
        clearTimeout(pollTimer); clearInterval(tickTimer);
        TV.save("party", null);
        api("POST", "/v1/party/" + code + "/leave", { member: member() }).catch(function () {});
        TV.log("party " + code + " left");
        if (!quiet) TV.toast(T("You left the party"));
    }
    function whoLine(others) { return TV.esc(others.length ? T("With {names}", { names: others.join(", ") }) : T("Nobody has joined yet")); }
    // the party's code, big, with who is in it
    function showCode() {
        if (!P) return;
        var box = el("div", "party");
        box.appendChild(el("div", "party__code", shown(P.code)));
        var others = (P.members || []).filter(function (m) { return !m.me; }).map(function (m) { return m.n; });
        box.appendChild(whoEl = el("div", "party__who", whoLine(others)));
        TV.alert({ title: T("Watch Together"), message: T("On their APL TV, your friends go to Settings > Watch Together > Join, and type this code. Each one plays {title} from their own playlists, at the same moment as you.", { title: label(P.title) }),
                   node: box, buttons: [{ label: T("OK") }, { label: T("Leave the Party"), danger: true, run: function () { leave(); } }] });
    }
    function askCode() {
        TV.prompt({ title: T("Join a Party"), placeholder: "ABC 123", value: "", onDone: function (v) { if (v) join(v); } });
    }

    // After a restart (an update, the app closed by the TV) within the hour: back in the party
    var was = TV.load("party", null);
    if (was && was.code && Date.now() - was.at < 3600000) setTimeout(function () {
        api("GET", "/v1/party/" + was.code + "?m=" + member() + "&n=" + encodeURIComponent(myName()) + "&s=new").then(function (j) {
            P = { code: j.code, rev: j.rev, title: j.title, pos: j.pos, playing: j.playing, at: j.at, members: j.members };
            lastSay = typeof j.sn === "number" ? j.sn : -1;
            names = j.members.filter(function (m) { return !m.me; }).map(function (m) { return m.n; });
            resetQ(); queued(j);
            TV.log("party " + P.code + " again after a restart");
            run();
        }).catch(function () { TV.save("party", null); });
    }, 8000);

    // the player's menu (js/osd.js) and Settings > Watch Together (js/settings.js)
    function menuItem() {
        return { label: P ? T("Watch Together") + "  ·  " + shown(P.code) : T("Watch Together"), icon: "person", run: function () { if (P) showCode(); else start().catch(function () {}); } };
    }
    TV.party = {
        active: function () { return !!P; }, code: function () { return P ? P.code : ""; }, title: function () { return P ? label(P.title) : ""; },
        members: function () { return P ? (P.members || []).map(function (m) { return m.n + (m.me ? " (" + T("this screen") + ")" : ""); }) : []; },
        names: function () { return P && names ? names.slice() : []; },         // (2.6) js/showtime.js: who else is there
        // the player closed here meanwhile: the party's title again, at its minute
        playing: function () { var v = now(), c = chanNow(); return !!(P && (isLive(P.title) ? c && chanKey(c) === P.title.n : v && keyOf(titleOf(v)) === keyOf(P.title))); },
        back: function () { if (P) open(P.title); },
        start: start, join: join, leave: leave, show: showCode, ask: askCode, menuItem: menuItem, norm: norm,
        // (2.5) Watch Next: js/osd.js (the menu, the end of a title), js/detail.js (a title's page), js/settings.js
        canQueue: function () { return !!P && canQ && !isLive(P.title); }, hasQueue: function () { return !!P && canQ && Q.length > 0; }, queueItem: queueItem, queueMenu: listMenu, pageMenu: pageMenu,
        endedHere: endedHere, queueSize: function () { return Q.length; }, queue: function () { return Q.slice(); }, add: add,
        // (2.3) js/friends.js and js/reactions.js
        startFor: startFor, startLive: startLive, label: label, titleOf: titleOf, has: function (t) { return !!find(t); }, liveTitle: liveTitle, titleNow: function () { return P ? P.title : null; },
        canSay: function () { return !!P && lastSay >= 0; }, say: say, onSay: function (f) { sayFns.push(f); }, name: myName,
        debug: function () { var v = now(); return { party: P, pending: pending, quiet: quietUntil - Date.now(), last: last, here: v ? keyOf(titleOf(v)) : null, off: off }; }
    };
})(window);

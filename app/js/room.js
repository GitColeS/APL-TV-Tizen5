/* ============================================================
   room.js (2.5): a room on APL TV's account server, shared by this
   screen and the phones around it: Choose Together (js/choose.js), a
   phone's own subtitles (js/phonesubs.js), the lobby poster
   (js/lobby.js).

   This screen opens it (an account with Supporter; the server checks
   the plan) and shows a QR code: the address of a page of the server,
   the room's code, and after "#" its key, which a browser never sends.
   Whoever scans it is in, free, without an account nor an app.

   Everything said in a room is sealed with that key (AES-GCM): titles,
   posters, names, votes, subtitles are only letters to the server
   (tools/account/worker.js, /v1/room). A room keeps slots (the last
   word of each thing: who comes later finds them) and passes messages;
   it ends by itself after a few hours, with all it held.

   The clock: each side knows how far its own is from the server's
   (asked a few times, the quickest answer kept): what the TV says of
   its minute holds on every phone within a few hundredths of a second.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, A = TV.account;
    // (a page served over http, web.aplsuite.com: js/account.js's own stand-in)
    var S = (global.crypto && global.crypto.subtle) || global.APLSubtle;
    var RETRY = [1, 2, 4, 8, 20], PING_MS = 25000, PONG_MS = 12000;

    function can() { return !!(A && S && global.crypto && typeof global.WebSocket === "function" && global.TextEncoder); }
    function b64u(a) { var s = ""; for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
    function unb64u(s) { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
    function rand(n) { return b64u(global.crypto.getRandomValues(new Uint8Array(n))); }
    function sha(s) { return S.digest("SHA-256", new TextEncoder().encode(s)).then(function (b) { return new Uint8Array(b); }); }
    // from the room's key: what opens the door (the server keeps its fingerprint) and what seals the words
    function keysOf(key) {
        return Promise.all([sha("apl-tv-room:" + key), sha("apl-tv-seal:" + key)]).then(function (r) {
            return S.importKey("raw", r[1], "AES-GCM", false, ["encrypt", "decrypt"]).then(function (k) { return { pass: b64u(r[0]).slice(0, 32), aes: k }; });
        });
    }
    function seal(k, o) {
        var iv = global.crypto.getRandomValues(new Uint8Array(12));
        return S.encrypt({ name: "AES-GCM", iv: iv }, k, new TextEncoder().encode(JSON.stringify(o))).then(function (c) { return b64u(iv) + "." + b64u(new Uint8Array(c)); });
    }
    function open(k, v) {
        var p = String(v).split(".");
        return S.decrypt({ name: "AES-GCM", iv: unb64u(p[0]) }, k, unb64u(p[1])).then(function (b) { return JSON.parse(new TextDecoder().decode(b)); });
    }
    function http(path, body) {
        return global.fetch(A.server() + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", keepalive: !!body._last }).then(function (r) {
            return r.json().then(null, function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "HTTP " + r.status); e.code = j.error; e.status = r.status; throw e; } return j; });
        });
    }
    function perf() { return global.performance && global.performance.now ? global.performance.now() : Date.now(); }

    /* A new room: the server gives its code. ref: { code, key, host, exp, srv }, enough to come back to it later */
    function make(kind) {
        if (!can()) return Promise.reject(new Error("no_crypto"));
        if (!A.signedIn()) { var e = new Error("signed_out"); e.code = "signed_out"; return Promise.reject(e); }
        var key = rand(16), host = rand(24);
        return keysOf(key).then(function (k) { return A.call("/v1/room", { body: { kind: kind, pass: k.pass, host: host } }); })
            .then(function (r) { TV.log("room: " + kind + " open"); return { code: r.code, key: key, host: host, exp: r.exp, srv: A.server() }; });
    }
    function why(e) {
        var c = String(e && (e.code || e.message) || "");
        return c === "supporter" ? T("This account is not a Supporter yet.") : c === "signed_out" ? T("Sign in to your APL TV account first.")
             : c === "slow" ? T("Too many tries: wait a little, then try again.") : c === "no_rooms" || c === "not_found" ? T("APL TV's server does not have this yet.")
             : /Failed to fetch|NetworkError|Load failed|timeout/i.test(c) ? T("No connection to APL TV's server.") : T("It did not work: {e}", { e: c });
    }

    /* This screen in its room, by a WebSocket. h: { put(k, o), who(on), say(o, from), ready(), state(s) }
       (s: "on", "off", "gone") */
    function enter(ref, h) {
        var ws = null, keys = null, up = false, dead = false, tries = 0, retryT = null, pingT = null, pongT = null;
        var kept = {}, wait = {}, first = keysOf(ref.key).then(function (k) { keys = k; }), outQ = first, inQ = Promise.resolve(), asked = {}, askN = 0, samples = [];
        var me = rand(9), r = { code: ref.code, ref: ref, on: [], off: 0, exact: false };

        function raw(m) { if (!ws || !up) return false; try { ws.send(typeof m === "string" ? m : JSON.stringify(m)); return true; } catch (e) { return false; } }
        function tell(what, a, b) { if (h[what]) try { h[what](a, b); } catch (e) { TV.log("room " + what + ": " + e.message); } }
        function connect() {
            clearTimeout(retryT); retryT = null;
            if (dead || ws || !keys) return;
            var s;
            try { s = new global.WebSocket(ref.srv.replace(/^http/i, "ws") + "/v1/room/ws?c=" + ref.code, ["apl-tv-room", keys.pass, me, ref.host]); }
            catch (e) { TV.log("room: " + e.message); later(); return; }
            ws = s;
            s.onopen = function () {
                if (ws !== s) return;
                up = true; tries = 0; samples = [];
                for (var i = 0; i < 5; i++) setTimeout(ask, i * 200);
                Object.keys(wait).forEach(function (k) { if (raw(wait[k])) delete wait[k]; });
                beat();
                tell("state", "on");
            };
            s.onmessage = function (e) { if (ws === s) got(e.data); };
            s.onclose = function (e) { if (ws === s) drop(e.code); };
            s.onerror = function () {};
        }
        function drop(code) {
            ws = null; up = false;
            clearInterval(pingT); clearTimeout(pongT); pongT = null;
            if (dead) return;
            if (code === 4004) { dead = true; TV.log("room: over"); tell("state", "gone"); return; }
            tell("state", "off");
            later();
        }
        function later() { if (dead || retryT) return; var s = RETRY[Math.min(tries++, RETRY.length - 1)]; retryT = setTimeout(connect, s * 1000 * (0.8 + Math.random() * 0.4)); }
        function beat() {
            clearInterval(pingT);
            pingT = setInterval(function () {
                if (!up) return;
                ask();
                if (pongT) return;
                raw("ping");
                pongT = setTimeout(function () { pongT = null; var s = ws; TV.log("room: no answer, again"); ws = null; up = false; clearInterval(pingT); try { s.close(); } catch (e) {} tell("state", "off"); tries = 0; later(); }, PONG_MS);
            }, PING_MS);
        }
        function ask() { var x = ++askN; asked[x] = perf(); if (!raw({ t: "time", x: x })) delete asked[x]; }
        function timed(m) {
            var t0 = asked[m.x], t1 = perf(), best;
            if (t0 === undefined) return;
            delete asked[m.x];
            samples.push({ d: t1 - t0, o: m.now + (t1 - t0) / 2 - t1, t: t1 });
            samples = samples.filter(function (s) { return t1 - s.t < 300000; }).slice(-40);
            best = samples[0];
            samples.forEach(function (s) { if (s.d < best.d) best = s; });
            r.off = best.o; r.exact = true;
        }
        function got(d) {
            var m;
            if (d === "pong") { clearTimeout(pongT); pongT = null; return; }
            try { m = JSON.parse(d); } catch (e) { return; }
            if (m.t === "time") { timed(m); return; }
            // one after the other: what is said keeps its order, opened or not
            inQ = inQ.then(function () {
                if (m.t === "put") return open(keys.aes, m.v).then(function (o) { tell("put", m.k, o); });
                if (m.t === "say") return open(keys.aes, m.v).then(function (o) { tell("say", o, m.from); });
                if (m.t === "room" || m.t === "who") { r.on = m.on || []; tell("who", r.on); }
                else if (m.t === "ready") tell("ready");
                else if (m.t === "err") TV.log("room: " + m.k + " refused (" + m.e + ")");
            }).then(null, function (e) { TV.log("room: a message left out (" + (e && e.message) + ")"); });
        }
        /* a slot: the last word on something, kept by the room for who comes later. The same one again: nothing sent */
        r.put = function (k, o) {
            var t = JSON.stringify(o);
            if (kept[k] === t) return;
            kept[k] = t;
            outQ = outQ.then(function () { return seal(keys.aes, o); }).then(function (v) { var m = { t: "put", k: k, v: v }; if (!raw(m)) wait[k] = m; }, function (e) { TV.log("room: " + e.message); });
        };
        r.del = function (k) {
            Object.keys(kept).forEach(function (x) { if (x === k || (/\*$/.test(k) && x.indexOf(k.slice(0, -1)) === 0)) { delete kept[x]; delete wait[x]; } });
            outQ = outQ.then(function () { var m = { t: "del", k: k }; if (!raw(m)) wait["-" + k] = m; });
        };
        r.say = function (o, to) { outQ = outQ.then(function () { return seal(keys.aes, o); }).then(function (v) { raw({ t: "say", to: to, v: v }); }, function () {}); };
        r.now = function () { return perf() + r.off; };                 // the server's clock (ms)
        r.link = function (page) { return linkOf(ref, page); };
        r.up = function () { return up; };
        // (2.5, talk) the host takes a phone out of its room: the server closes its socket and does not let its number in again
        r.kick = function (m) { raw({ t: "kick", m: m }); };
        r.leave = function () { dead = true; clearTimeout(retryT); clearInterval(pingT); clearTimeout(pongT); var s = ws; ws = null; up = false; if (s) try { s.close(1000, "bye"); } catch (e) {} };
        // the room over for everyone (after ms, for what was just said to arrive)
        r.end = function (ms) { setTimeout(function () { if (!raw({ t: "end" })) http("/v1/room/" + ref.code, { host: ref.host, end: true }).then(null, function () {}); r.leave(); }, ms || 0); };
        first.then(connect);
        return r;
    }
    function linkOf(ref, page) { return ref.srv + "/" + page + "?c=" + ref.code + "#" + ref.key; }

    /* Without a WebSocket, for who only says something now and then (js/lobby.js): slots written in one request */
    function write(ref, put, del, last) {
        if (!put) return http("/v1/room/" + ref.code, { host: ref.host, del: del, _last: !!last });
        return keysOf(ref.key).then(function (k) {
            var names = Object.keys(put || {});
            return Promise.all(names.map(function (n) { return seal(k.aes, put[n]); })).then(function (v) {
                var o = {};
                names.forEach(function (n, i) { o[n] = v[i]; });
                return http("/v1/room/" + ref.code, { host: ref.host, put: o, del: del || [], _last: !!last });
            });
        });
    }
    function over(ref) { return http("/v1/room/" + ref.code, { host: ref.host, end: true }); }

    /* A screen that shows a code (it has no camera): what it needs sealed for it alone (a one-time ECDH key), as a TV's
       sign-in with a phone does */
    function invite(code, what) {
        return A.call("/v1/room/pair/code/" + code).then(function (r) {
            return S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]).then(function (mine) {
                return S.importKey("jwk", JSON.parse(r.pub), { name: "ECDH", namedCurve: "P-256" }, false, []).then(function (pub) {
                    return S.deriveKey({ name: "ECDH", public: pub }, mine.privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
                }).then(function (k) {
                    var iv = global.crypto.getRandomValues(new Uint8Array(12));
                    return Promise.all([S.encrypt({ name: "AES-GCM", iv: iv }, k, new TextEncoder().encode(JSON.stringify(what))), S.exportKey("jwk", mine.publicKey)]).then(function (x) {
                        return { epub: { kty: x[1].kty, crv: x[1].crv, x: x[1].x, y: x[1].y }, iv: b64u(iv), ct: b64u(new Uint8Array(x[0])) };
                    });
                });
            });
        }).then(function (box) { return A.call("/v1/room/pair/approve", { body: { code: code, box: box } }); });
    }

    /* The TMDB titles a room may show: the pictures' own addresses only (a playlist's picture would give away its server) */
    function tmdbPath(u) { var m = /^https?:\/\/image\.tmdb\.org\/t\/p\/[a-z0-9_]+(\/[A-Za-z0-9_.-]+)$/i.exec(String(u || "")); return m ? m[1] : ""; }
    // never out of this screen: an adult title, one you hid, one a kids profile does not have
    function mayShow(it) { var D = TV.data, c = D.catOf(it) || {}; return !!it && !c.adult && !(TV.smart.isAdult && TV.smart.isAdult(it.name || it.title)) && !D.isHidden(it); }

    /* Titles of the house to propose (Choose Together's posters, the lobby's Coming Soon): My List, this week's trends, the
       best rated, the newest and some taken at random, one of each in turn, none watched nor started, each with its TMDB
       page (a poster, a length, a plot). o: { kind: "movies" | "series", n, genre, max (minutes), not: { id: 1 } }
       -> [{ it, m }] */
    function shuffled(l) { l = l.slice(); for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = l[i]; l[i] = l[j]; l[j] = x; } return l; }
    function pick(o) {
        var D = TV.data, cat = D.catalog(), part = cat && cat[o.kind], online = !!(TV.meta && TV.meta.enabled()), seen = {}, out = [], over = {};
        if (!part || !part.items.length) return Promise.resolve([]);
        if (o.kind === "series") D.watchedTitles(200).forEach(function (x) { if (x.item) over[x.item.id] = 1; });
        function fits(it) {
            if (!it || it._yt || !mayShow(it) || over[it.id] || (o.not && o.not[it.id]) || D.watched(it) || TV.likes.of(it.id) < 0) return false;
            var r = D.resumeOf(it.id);
            if (r && !r.done && r.pos > 300) return false;                       // begun: it is in Continue Watching
            var k = D.versionKey(it);
            if (seen[k]) return false;
            seen[k] = 1;
            return true;
        }
        // some of the whole catalog, without reading all of it (300,000 titles on some screens); its best copy
        function some(n) {
            var l = [], all = part.items, i, x, v;
            for (i = 0; i < n; i++) { x = all[Math.floor(Math.random() * all.length)]; if (!x) continue; if (all.length < 20000) { v = D.rankVersions(D.versionsOf(x)); x = v[0] || x; } l.push(x); }
            return l;
        }
        function lists() {
            if (o.genre) return D.genreItems(o.kind, o.genre, true).then(function (l) { return [shuffled(l || []).slice(0, 300)]; });
            // the trends and the best rated are found in the catalog the first time they are asked: 4 seconds for that
            return new Promise(function (ok) {
                var t0 = Date.now();
                (function look() {
                    var tr = online ? D.itemsIn(o.kind, "trend") : [], top = online ? D.itemsIn(o.kind, "top") : [];
                    if (online && (!tr.length || !D.topReady(o.kind)) && Date.now() - t0 < 4000) { setTimeout(look, 250); return; }
                    ok([shuffled(D.itemsIn(o.kind, "mylist")).slice(0, 15), shuffled(tr).slice(0, 30), shuffled(top).slice(0, 50), shuffled(D.itemsIn(o.kind, "new").slice(0, 80)).slice(0, 40), some(260)]);
                })();
            });
        }
        return lists().then(function (ls) {
            var queue = [], i = 0, more = true;
            while (more) { more = false; for (var j = 0; j < ls.length; j++) if (i < ls[j].length) { more = true; if (fits(ls[j][i])) queue.push(ls[j][i]); } i++; }
            if (!online) return queue.slice(0, o.n).map(function (it) { return { it: it, m: null }; });
            return (function next() {
                if (out.length >= o.n || !queue.length) return Promise.resolve(out.slice(0, o.n));
                return Promise.all(queue.splice(0, 20).map(function (it) { return TV.meta.lookup(it).then(function (m) { return { it: it, m: m }; }, function () { return null; }); })).then(function (l) {
                    // asked again of each one: its page can say it is of a theme you hid
                    l.forEach(function (x) { if (x && x.m && tmdbPath(x.m.poster) && mayShow(x.it) && !(o.max && !(x.m.runtime > 0 && x.m.runtime <= o.max))) out.push(x); });
                    if (o.some) o.some(out.length);
                    return next();
                });
            })();
        });
    }

    TV.room = { pick: pick, can: can, make: make, enter: enter, write: write, over: over, invite: invite, link: linkOf, why: why, tmdbPath: tmdbPath, mayShow: mayShow };
})(window);

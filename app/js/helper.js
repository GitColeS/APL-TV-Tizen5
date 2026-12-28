/* ============================================================
   helper.js: talks to APL TV's helper service (service/service.js).
   The service starts when needed and listens on port 8765 of the screen
   (Samsung: a Tizen web service; LG: the app's webOS JS service;
   Android: Helper.java inside the app).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, relaySequence = 0;
    function relayMeasurement() { return Date.now().toString(36) + (++relaySequence).toString(36); }
    var PORT = 8765;
    var bases = null, baseIndex = 0, starting = null, lastAnswer = "", hasBt = null;
    /* A helper that didn't start is not asked to start again for 10 minutes: each try took 17 s of the TV's time, and
       every guide and every lookup tried again (#27: a Tizen 6.0 TV where it never starts, tried every 20 s) */
    var deadUntil = 0, deadWhy = null, heard = false;
    /* (2.1, B1) The helper's own version, from its /ping ({"ok":1,"v":"2.0.3","upd":1}). On Samsung and LG it is part of
       the installed package and updates itself only from 2.0 on (/svc/update): a TV updated from 1.4.x keeps its 1.4.x
       helper (no /xlist, the whole guide in its memory) until APL TV is installed again once. Android's answers
       "android" (it is the app's own). null: not known yet. A 2.0 helper seen once on this screen is remembered
       ("helper2Seen"): only then does a silent helper mean its code never ran. */
    var hasCards = false, helperV = null, helperOld = null, oldCbs = [], versionAsked = false;
    function learn(text) {
        // Samsung and LG only: elsewhere the helper comes with the app (Android, iPhone, computers)
        var m = /"v"\s*:\s*"([^"]*)"/.exec(text), v = m ? m[1] : "", old = !!(TV.TIZEN || TV.WEBOS) && !/"upd"\s*:\s*1/.test(text) && !(parseInt(v, 10) >= 2);
        // (2.4.2) LG: the TV's memory, as its helper reads it (Light Mode's Automatic from the next start, js/core.js TV.LOW_RAM)
        if (/"card"\s*:\s*1/.test(text)) hasCards = true;               // (2.5) its phone page shows a picture (js/passport.js)
        var mm = /"mem"\s*:\s*(\d+)/.exec(text);
        if (TV.WEBOS && mm && +mm[1] > 0) try { global.localStorage.setItem("apltv.helperRamMB", mm[1]); } catch (e) {}
        if (helperV === v && helperOld === old) return;
        if (helperV !== null && helperV !== v) noXlist = false;         // another helper now (it updated itself): asked again
        helperV = v; helperOld = old;
        if (old) {
            TV.log("helper " + (v || "?") + ": reinstall APL TV once (a helper from before 2.0 never updates itself)");
            var cbs = oldCbs; oldCbs = [];
            cbs.forEach(function (cb) { try { cb(v); } catch (e) {} });
        } else if (TV.TIZEN && !TV.load("helper2Seen", 0)) TV.save("helper2Seen", 1);
    }
    /* (2.5) A helper from before 2.0 while the installed APL TV is of 2.0 or later is not ours: another APL TV on the same
       TV (an old copy under another name) holds the port, ours listens on the next one. The page kept that old one all the
       same: no list nor guide read by the helper, the whole catalog of several playlists in the page, and "install APL TV
       once again" said for nothing (crash reports #333, 2.4.5, and #185, where ours said "listening on 8766" one second
       later). Ours is waited for; the other one serves only when ours never answers, as before. */
    var stranger = "", strangerOk = false;
    function isStranger(text) {
        if (strangerOk || !(TV.TIZEN || TV.WEBOS) || !(parseInt(global.TV_UPDATE && global.TV_UPDATE.installed, 10) >= 2)) return false;
        var m = /"v"\s*:\s*"([^"]*)"/.exec(text);
        return !/"upd"\s*:\s*1/.test(text) && !(parseInt(m && m[1], 10) >= 2);
    }
    // the version asked once when the helper answered at once (already running: no ping on that way)
    function askVersion() {
        if (helperV !== null || versionAsked) return;
        versionAsked = true;
        ping(hosts()[baseIndex]).catch(function () {
            if (stranger && !strangerOk) startService().then(function () { noXlist = false; }, function () {});
        });
    }

    /* The phone pages' lock (2.0): what the phone and this app say to each other on the Wi-Fi is sealed with a key
       made here for each code. The key goes to the phone in the QR code's address after "#", which a browser never
       sends: the helper and anyone listening on the network only see sealed boxes. The same text as in
       service/service.js, whose phone pages use it (tools/check.py checks both are the same). */
    function lanBox() {
        var KS = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
            0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
            0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
            0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
            0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
            0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
        function rnd(n) {
            var c = typeof crypto !== "undefined" && crypto.getRandomValues ? crypto : typeof msCrypto !== "undefined" ? msCrypto : null;
            if (!c) throw new Error("no random numbers here");
            return c.getRandomValues(new Uint8Array(n));
        }
        function bin(u) {
            var s = "";
            for (var i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
            return s;
        }
        function bytes(s) { var out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
        function utf8(s) { return typeof TextEncoder !== "undefined" ? new TextEncoder().encode(s) : bytes(unescape(encodeURIComponent(s))); }
        function unutf8(u) { return typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8", { fatal: true }).decode(u) : decodeURIComponent(escape(bin(u))); }
        // a piece at a time (3.1): a big playlist was held six times over in memory, more than some TVs have left
        function b64u(u) {
            var s = "", i;
            for (i = 0; i < u.length; i += 0x6000) s += btoa(bin(u.subarray(i, i + 0x6000))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
            return s;
        }
        function unb64u(s) {
            s = String(s).replace(/-/g, "+").replace(/_/g, "/");
            while (s.length % 4) s += "=";
            return bytes(atob(s));
        }
        function join(parts) {
            var n = 0, i, out;
            for (i = 0; i < parts.length; i++) n += parts[i].length;
            out = new Uint8Array(n); n = 0;
            for (i = 0; i < parts.length; i++) { out.set(parts[i], n); n += parts[i].length; }
            return out;
        }
        /* SHA-256 (FIPS 180-4), fed in pieces */
        function sha() {
            var h = new Int32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]),
                w = new Int32Array(64), buf = new Uint8Array(64), n = 0, len = 0, me;
            function block(p, o) {
                var i, a, b, c, d, e, f, g, hh, t1, t2, x, y;
                for (i = 0; i < 16; i++, o += 4) w[i] = p[o] << 24 | p[o + 1] << 16 | p[o + 2] << 8 | p[o + 3];
                for (i = 16; i < 64; i++) {
                    x = w[i - 15]; y = w[i - 2];
                    w[i] = ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ x >>> 3) + w[i - 7] + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ y >>> 10) + w[i - 16] | 0;
                }
                a = h[0]; b = h[1]; c = h[2]; d = h[3]; e = h[4]; f = h[5]; g = h[6]; hh = h[7];
                for (i = 0; i < 64; i++) {
                    t1 = hh + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + KS[i] + w[i] | 0;
                    t2 = ((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c ^ b & c) | 0;
                    hh = g; g = f; f = e; e = d + t1 | 0; d = c; c = b; b = a; a = t1 + t2 | 0;
                }
                h[0] = h[0] + a | 0; h[1] = h[1] + b | 0; h[2] = h[2] + c | 0; h[3] = h[3] + d | 0;
                h[4] = h[4] + e | 0; h[5] = h[5] + f | 0; h[6] = h[6] + g | 0; h[7] = h[7] + hh | 0;
            }
            me = {
                update: function (p) {
                    var i = 0, L = p.length;
                    len += L;
                    if (n) { while (n < 64 && i < L) buf[n++] = p[i++]; if (n === 64) { block(buf, 0); n = 0; } }
                    for (; i + 64 <= L; i += 64) block(p, i);
                    while (i < L) buf[n++] = p[i++];
                    return me;
                },
                digest: function () {
                    var hi = Math.floor(len / 0x20000000), lo = len * 8 >>> 0, out = new Uint8Array(32), i;
                    buf[n++] = 0x80;
                    if (n > 56) { while (n < 64) buf[n++] = 0; block(buf, 0); n = 0; }
                    while (n < 56) buf[n++] = 0;
                    buf[56] = hi >>> 24; buf[57] = hi >>> 16; buf[58] = hi >>> 8; buf[59] = hi;
                    buf[60] = lo >>> 24; buf[61] = lo >>> 16; buf[62] = lo >>> 8; buf[63] = lo;
                    block(buf, 0);
                    for (i = 0; i < 8; i++) { out[4 * i] = h[i] >>> 24; out[4 * i + 1] = h[i] >>> 16; out[4 * i + 2] = h[i] >>> 8; out[4 * i + 3] = h[i]; }
                    return out;
                }
            };
            return me;
        }
        /* HMAC-SHA256 (RFC 2104) of the pieces, one after the other */
        function hmac(key, parts) {
            var k = key.length > 64 ? sha().update(key).digest() : key, ip = new Uint8Array(64), op = new Uint8Array(64), i, s;
            for (i = 0; i < 64; i++) { ip[i] = (k[i] || 0) ^ 0x36; op[i] = (k[i] || 0) ^ 0x5c; }
            s = sha().update(ip);
            for (i = 0; i < parts.length; i++) s.update(parts[i]);
            return sha().update(op).update(s.digest()).digest();
        }
        /* ChaCha20 (RFC 8439): a 32-byte key, a 12-byte nonce, the first block's counter */
        function qr(x, a, b, c, d) {
            var t;
            x[a] = x[a] + x[b] | 0; t = x[d] ^ x[a]; x[d] = t << 16 | t >>> 16;
            x[c] = x[c] + x[d] | 0; t = x[b] ^ x[c]; x[b] = t << 12 | t >>> 20;
            x[a] = x[a] + x[b] | 0; t = x[d] ^ x[a]; x[d] = t << 8 | t >>> 24;
            x[c] = x[c] + x[d] | 0; t = x[b] ^ x[c]; x[b] = t << 7 | t >>> 25;
        }
        function u32(b, o) { return b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24; }
        // into: where the result goes (data itself: hidden in its place, no second copy)
        function chacha(key, nonce, counter, data, into) {
            var L = data.length, out = into || new Uint8Array(L), s = new Int32Array(16), x = new Int32Array(16), ks = new Uint8Array(64), pos = 0, i, j, n, v;
            s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
            for (i = 0; i < 8; i++) s[4 + i] = u32(key, 4 * i);
            s[12] = counter; s[13] = u32(nonce, 0); s[14] = u32(nonce, 4); s[15] = u32(nonce, 8);
            while (pos < L) {
                x.set(s);
                for (j = 0; j < 10; j++) {
                    qr(x, 0, 4, 8, 12); qr(x, 1, 5, 9, 13); qr(x, 2, 6, 10, 14); qr(x, 3, 7, 11, 15);
                    qr(x, 0, 5, 10, 15); qr(x, 1, 6, 11, 12); qr(x, 2, 7, 8, 13); qr(x, 3, 4, 9, 14);
                }
                for (i = 0; i < 16; i++) { v = x[i] + s[i] | 0; ks[4 * i] = v; ks[4 * i + 1] = v >>> 8; ks[4 * i + 2] = v >>> 16; ks[4 * i + 3] = v >>> 24; }
                n = L - pos < 64 ? L - pos : 64;
                for (i = 0; i < n; i++) out[pos + i] = data[pos + i] ^ ks[i];
                pos += n;
                s[12] = s[12] + 1 | 0;
            }
            return out;
        }
        /* The box: 1 | nonce (12) | ChaCha20 of the text | HMAC-SHA256 (32) of the label, 0, and all before it.
           Two keys made from the one in the QR code: one to hide, one to check. */
        function keyOf(k) {
            var b = typeof k === "string" ? unb64u(k.replace(/^#/, "")) : k;
            if (!b || b.length !== 32) throw new Error("not a key");
            return { e: hmac(b, [utf8("apl-tv lan box: hide")]), m: hmac(b, [utf8("apl-tv lan box: check")]) };
        }
        function seal(key, label, text) {
            var k = keyOf(key), t = utf8(text), n = t.length, b = new Uint8Array(n + 45), nonce = rnd(12), ct = b.subarray(13, 13 + n);
            b[0] = 1; b.set(nonce, 1); ct.set(t); t = null;
            chacha(k.e, nonce, 1, ct, ct);
            b.set(hmac(k.m, [utf8(label), new Uint8Array(1), b.subarray(0, 13 + n)]), 13 + n);
            return b64u(b);
        }
        function open(key, label, box) {
            try {
                var k = keyOf(key), b = unb64u(box), d = 0, i, want, tag;
                if (b.length < 45 || b[0] !== 1) return null;
                tag = b.subarray(b.length - 32);
                want = hmac(k.m, [utf8(label), new Uint8Array(1), b.subarray(0, 1), b.subarray(1, 13), b.subarray(13, b.length - 32)]);
                for (i = 0; i < 32; i++) d |= want[i] ^ tag[i];
                if (d) return null;
                return unutf8(chacha(k.e, b.subarray(1, 13), 1, b.subarray(13, b.length - 32)));
            } catch (e) { return null; }
        }
        function isKey(k) { try { keyOf(k); return true; } catch (e) { return false; } }
        return { newKey: function () { return b64u(rnd(32)); }, isKey: isKey, seal: seal, open: open, sha256: function (u) { return sha().update(u).digest(); }, hmac: hmac, chacha: chacha };
    }
    var box = lanBox();
    // what the phone's page sent, opened with this code's key, and only what an item may hold (as the helper did before 2.0)
    function phoneItem(it, key) {
        var b = it, t;
        if (key) {
            t = it && typeof it.box === "string" ? box.open(key, "submit", it.box) : null;
            try { b = t === null ? null : JSON.parse(t); } catch (e) { b = null; }
            if (!b) { TV.log("phone: a box that does not open with this code's key, left out"); return null; }
        }
        if (!b || typeof b !== "object") return null;
        function s(v, n) { return String(v == null ? "" : v).slice(0, n); }
        var ty = b.type, item = { type: ty === "m3u" || ty === "stalker" || ty === "jellyfin" || ty === "plex" || ty === "key" ? ty : "xtream", name: s(b.name, 80), epg: s(b.epg, 2000) };
        if (b.tmdb) item.tmdb = String(b.tmdb).replace(/\s+/g, "").slice(0, 400);
        if (item.type === "m3u") { item.url = s(b.url, 4000); if (b.file && b.parts > 0 && b.parts < 400) { item.file = s(b.file, 120); item.parts = Math.floor(b.parts); } }
        else if (item.type === "stalker") {
            item.portal = s(b.portal, 400); item.mac = s(b.mac, 40);
            ["sn", "id1", "id2"].forEach(function (k) { if (b[k]) item[k] = s(b[k], 200); });
            // (2.0.2, #84) the box model chosen on the phone
            if (TV.stalker && TV.stalker.MODELS && TV.stalker.MODELS.indexOf(String(b.stb || "")) > 0) item.stb = String(b.stb);
        }
        else { item.server = s(b.server, 400); item.user = s(b.user, 200); item.pass = s(b.pass, 200); }
        // (2.5, #130) the User Agent typed on the phone (More options), as Settings › the playlist › User Agent
        if (b.ua && (item.type === "xtream" || item.type === "m3u")) item.ua = s(b.ua, 200).replace(/[\r\n]+/g, " ").trim();
        return item;
    }
    var fileOf = "", filePart = {};
    function withKey(s, key) {
        s.key = key;
        if (s.urls) s.urls = s.urls.map(function (u) { return u + "#" + key; });
        return s;
    }

    /* Samsung: the service is "<package>.Helper". Apps2Samsung can give the package another id on a TV (#22: an id
       blocked there, or taken by another app) and rewrites it in the installed files, not in the code that comes
       later through the automatic updates: the id is the running app's own. */
    /* Samsung: the service's own words at its start (service.js tellApp), through a message port: whether it started,
       its port, or why it couldn't open one (#62). In the log, so they are in a report. */
    (function listenService() {
        try {
            if (!global.tizen || !global.tizen.messageport || TV.WEBOS || TV.ANDROID) return;
            var lp = global.tizen.messageport.requestLocalMessagePort("apltv-helper");
            lp.addMessagePortListener(function (data) {
                (data || []).forEach(function (d) { if (d && d.key === "line") { heard = true; TV.log("helper says: " + d.value); if (/service error:.*typed array/.test(String(d.value))) TV.helperBroken = true; } });
            });
        } catch (e) { TV.log("helper messages: " + why(e)); }
    })();
    function serviceId() {
        try { var p = global.tizen.application.getCurrentApplication().appInfo.packageId; if (p) return p + ".Helper"; } catch (e) {}
        return "APLTVMedia.Helper";
    }
    function why(e) { return e ? (e.name && e.name !== "Error" ? e.name + ": " : "") + (e.message || e) : "?"; }

    /* The helper listens on 8765, or the next free port up to 8769 when another program holds it (#22: SmartThings on a
       Samsung on Tizen 9). The port that answered last time is tried first. */
    var PORTS = [8765, 8766, 8767, 8768, 8769];
    /* (2.5.8) Android: the app says which port its own helper took (Helper.java). Two APL TVs on one device, GitHub's and
       Google Play's: the page asked the other one's, frozen by Android in the background, and waited for ever. */
    function ownPort() { try { return TV.ANDROID && typeof global.APLAndroid.helperPort === "function" ? +global.APLAndroid.helperPort() || 0 : 0; } catch (e) { return 0; } }
    function useOwnPort() {
        var p = ownPort();
        if (!p || (bases && bases.length === 1 && PORT === p)) return;
        bases = ["http://127.0.0.1:" + p]; baseIndex = 0; PORT = p;
        if (TV.helper) TV.helper.PORT = p;
    }
    useOwnPort();
    try { var lastPort = parseInt(global.localStorage.getItem("apltv.helperPort"), 10); if (PORTS.indexOf(lastPort) > 0) PORTS = [lastPort].concat(PORTS.filter(function (p) { return p !== lastPort; })); } catch (e) {}
    function hosts() {
        if (bases) return bases;
        var ip = "", list = [];
        try { ip = (global.webapis && global.webapis.network && global.webapis.network.getIp()) || ""; } catch (e) {}
        PORTS.forEach(function (p) {
            if (TV.PREVIEW) { list.push("http://" + (global.location.hostname || "127.0.0.1") + ":" + p); return; }
            list.push("http://127.0.0.1:" + p);
            if (ip) list.push("http://" + ip + ":" + p);
        });
        bases = list;
        return list;
    }
    function portOf(base) { var m = /:(\d+)$/.exec(base || ""); return m ? parseInt(m[1], 10) : PORT; }

    /* On LG (webOS) the same helper runs as the app's JS service (com.knikt.apltv.service). The app stays
       subscribed to it: webOS keeps a service alive only while someone listens. */
    var WEBOS_SERVICE = "luna://com.knikt.apltv.service/", lunaKeep = null, lunaCall = null;
    function startWebos(resolve) {
        var done = false;
        function fin() { if (!done) { done = true; resolve(); } }
        // Already subscribed: one more "start" opens the port again if the service closed it while idle
        if (lunaKeep) lunaCall = TV.luna(WEBOS_SERVICE + "start", {}, fin);
        else lunaKeep = TV.luna(WEBOS_SERVICE + "start", { subscribe: true }, function (m) {
            if (m && m.returnValue === false) { TV.log("helper service: " + (m.errorText || "refused")); lunaKeep = null; }
            fin();
        });
        setTimeout(fin, 4000);
    }
    /* (2.0, #62) Tizen 9 and 10: launchAppControl and application.launch answer "launched", yet the helper's code
       never runs (heeeedi's checks on an S90H: not even its first line; the same in TizenBrew #234 #244 and
       tizen-youtube #101). The system's own module wrt:service starts it: new Service(id).start(). It is loaded once,
       through a module script; where it is missing (Tizen 8 and before), the usual launch, after 3 s at most. */
    var wrtSvc = null, wrtTried = false;
    function platformMajor() { try { return parseInt(global.tizen.systeminfo.getCapability("http://tizen.org/feature/platform.version"), 10) || 0; } catch (e) { return 0; } }
    function withWrtService(cb) {
        if (wrtSvc || wrtTried || platformMajor() < 9) { cb(); return; }
        wrtTried = true;
        var done = false;
        function once() { if (done) return; done = true; global.removeEventListener("apltv-wrt-service", once); wrtSvc = global.__apltvWrtService || null; cb(); }
        global.addEventListener("apltv-wrt-service", once);
        setTimeout(once, 3000);
        try {
            var sc = document.createElement("script");
            sc.type = "module";
            sc.text = "import { Service } from 'wrt:service'; window.__apltvWrtService = Service; window.dispatchEvent(new Event('apltv-wrt-service'));";
            sc.onerror = once;
            document.body.appendChild(sc);
        } catch (e) { once(); }
    }
    // Samsung: the service among the running apps (Tizen lists it, in about 30 ms on the M8); unknown = not running
    function alreadyRunning(id, cb) {
        var done = false;
        function fin(v) { if (!done) { done = true; cb(v); } }
        try {
            global.tizen.application.getAppsContext(function (list) {
                fin((list || []).some(function (c) { return c && c.appId === id; }));
            }, function () { fin(false); });
        } catch (e) { fin(false); }
        setTimeout(function () { fin(false); }, 1500);
    }
    function startService() {
        if (starting) return starting;
        /* After a failure, a minute before trying again (10 minutes before: #62, the attempt that failed had left the
           report's last lines, and the next ones were refused without a word); said in the log */
        if (Date.now() < deadUntil) { TV.log("helper: not tried again before " + TV.hhmm(deadUntil) + " (" + ((deadWhy && deadWhy.message) || "unavailable") + ")"); return Promise.reject(deadWhy || new Error("helper unavailable")); }
        lastAnswer = "";
        starting = new Promise(function (resolve) {
            /* (2.4, #125) "Starting…" for ever on a 2026 Samsung (firmware 1242): a start whose answer never comes (the
               system's callbacks, wrt:service's promise) held everything that needs the helper. After 20 s: waited for
               all the same (12 s more), then a clear "unavailable" with what the TV said, in the log too */
            var wd = setTimeout(function () {
                TV.log("helper: the TV did not answer its start in 20 s" + (lastAnswer ? " (" + lastAnswer + ")" : "") + ", waiting for the helper all the same");
                if (!lastAnswer) lastAnswer = "the TV did not answer the start";
                resolve();
            }, 20000);
            var resolve0 = resolve;
            resolve = function () { clearTimeout(wd); resolve0(); };
            if (TV.WEBOS) { startWebos(resolve); return; }
            // Android: the helper is part of the app (Helper.java), started with it
            if (TV.ANDROID) { try { global.APLAndroid.startHelper(); } catch (e) {} useOwnPort(); resolve(); return; }
            var T = global.tizen;
            if (!T || !T.application) { resolve(); return; }
            var id = serviceId();
            function plain(e) {
                if (e) TV.log("helper " + id + ": " + why(e));
                try { T.application.launch(id, resolve, function (e2) { TV.log("helper " + id + " not started: " + why(e2)); lastAnswer = why(e2); resolve(); }); }
                catch (e3) { TV.log("helper " + id + " not started: " + why(e3)); lastAnswer = why(e3); resolve(); }
            }
            var ok = function () {
                var pv = ""; try { pv = ", Tizen " + T.systeminfo.getCapability("http://tizen.org/feature/platform.version"); } catch (e) {}
                TV.log("helper " + id + " launched" + pv + ", waiting for its answer"); resolve();
            };
            function usual() {
                try { T.application.launchAppControl(new T.ApplicationControl("http://tizen.org/appcontrol/operation/service"), id, ok, plain); }
                catch (e) { plain(e); }
            }
            withWrtService(function () {
                if (!wrtSvc) { usual(); return; }
                /* wrt:service starts one more copy of a service that is already running (the M8, 06/12: a second one on
                   port 8766, twice the memory), where launchAppControl did nothing: a helper already running, busy or
                   just starting, is waited for first; started all the same if it stays silent (#62: listed, yet its
                   code never ran) */
                alreadyRunning(id, function (yes) {
                    if (!yes) { startWrt(); return; }
                    TV.log("helper " + id + ": already running, waiting for its answer");
                    waitUp(Date.now() + 6000).then(function () { resolve(); }, function () {        // it listens ~3 s after its start
                        TV.log("helper " + id + ": running but silent, started through wrt:service");
                        startWrt();
                    });
                });
            });
            /* (2.1, B1) a refusal is tried once more 2 s later (an S90H on Tizen 10: the first start refused, the second
               one a minute later worked, and launchAppControl in between did nothing there); a helper that runs by then
               is waited for, not started twice */
            function startWrt(again) {
                function refused(e) {
                    TV.log("helper " + id + ": wrt:service: " + why(e) + (again ? "" : ", tried again in 2 s"));
                    if (again) { usual(); return; }
                    setTimeout(function () {
                        alreadyRunning(id, function (yes) {
                            if (!yes) { startWrt(true); return; }
                            // as above: waited for, then started all the same if it stays silent
                            TV.log("helper " + id + ": running after all, waiting for its answer");
                            waitUp(Date.now() + 6000).then(function () { resolve(); }, function () { startWrt(true); });
                        });
                    }, 2000);
                }
                try {
                    var st = new wrtSvc(id).start();
                    TV.log("helper " + id + ": started through wrt:service (Tizen " + platformMajor() + ")" + (again ? ", second try" : ""));
                    if (st && typeof st.then === "function") {
                        // (2.4, #125) a promise that never settles: the usual start after 6 s
                        var settled = false;
                        st.then(function () { settled = true; ok(); }, function (e) { settled = true; refused(e); });
                        setTimeout(function () { if (!settled) { TV.log("helper " + id + ": wrt:service did not answer in 6 s, the usual start"); usual(); } }, 6000);
                    }
                    else ok();
                } catch (e) { refused(e); }
            }
        }).then(function () { return waitUp(Date.now() + 12000); });
        starting.then(function () { starting = null; deadUntil = 0; }, function (e) { starting = null; deadUntil = Date.now() + 60000; deadWhy = e; });
        return starting;
    }
    /* /ping answers 200 from APL TV's helper. Any other answer is another app on the port (#22: Tizenfy's phone page
       listens on 8765 too), said in the error. */
    function ping(base) {
        return TV.http(base + "/ping", { timeout: 1500 }).then(function (r) {
            if (r.status !== 200) { if (r.status) lastAnswer = "port " + portOf(base) + ": HTTP " + r.status + ", another app?"; throw new Error("no"); }
            // APL TV's own answer ({"ok":1,"v":…}): another program can answer 200 on one of these ports too
            if (r.text && !/"ok"\s*:\s*1/.test(r.text)) { lastAnswer = "port " + portOf(base) + ": another app answers"; throw new Error("no"); }
            if (r.text && isStranger(r.text)) {
                if (!stranger) TV.log("helper on port " + portOf(base) + ": an older APL TV's, not this one's (" + r.text.replace(/\s+/g, " ").slice(0, 60) + "): ours looked for on the other ports");
                stranger = base; lastAnswer = "port " + portOf(base) + ": an older APL TV's helper";
                throw new Error("no");
            }
            hasBt = /"bt"\s*:\s*1/.test(r.text || "");            // (2.0) its own torrent engine
            if (r.text) learn(r.text);                             // (2.1) its version: one from before 2.0?
            return base;
        });
    }
    // the address that answers: kept for the next requests, and for the next start
    function atHost(b) {
        baseIndex = hosts().indexOf(b);
        var p = portOf(b);
        if (p !== PORT) TV.log("helper on port " + p + (p === PORTS[0] ? "" : " (8765 is held by another program)"));
        answered = true;
        PORT = p; if (TV.helper) TV.helper.PORT = p;
        try { global.localStorage.setItem("apltv.helperPort", String(p)); } catch (e) {}
    }
    function waitUp(until) {
        return new Promise(function (resolve, reject) {
            (function again() {
                var list = hosts(), i = 0;
                (function tryNext() {
                    if (i >= list.length) {
                        if (Date.now() > until && stranger && !strangerOk) {
                            strangerOk = true;
                            TV.log("helper: ours never answered, the older one serves");
                            ping(stranger).then(function () { atHost(stranger); resolve(); }, reject);
                        } else if (Date.now() > until) {
                            // nothing said by the TV nor by another app: it started, or said so, but nothing answers (#62, Tizen 10)
                            if (!lastAnswer) lastAnswer = "no answer on ports " + list.map(portOf).join(", ");
                            // Samsung: not a word from its code either (service.js tells the app when it starts): it never ran (#62)
                            // (2.1, B1) said only where a 2.0 helper answered before: one from before 2.0 sends no word at all
                            if (global.tizen && !TV.WEBOS && !TV.ANDROID && !heard) TV.log(TV.load("helper2Seen", 0) ? "helper: its code never ran (no message from it since APL TV started)"
                                : "helper: no message from it (no 2.0 helper seen on this TV yet: one from before 2.0 sends none)");
                            TV.log("helper unavailable: " + lastAnswer); reject(new Error("helper unavailable, " + lastAnswer));
                        }
                        else setTimeout(again, 400);
                        return;
                    }
                    var b = list[i++];
                    ping(b).then(function () { atHost(b); resolve(); }, tryNext);
                })();
            })();
        });
    }

    /* One request; starts the service the first time */
    // (3.1) the guides being read by the helper now (js/core.js TV.tidy)
    var guidesN = 0;
    function guideCall(path, opts) {
        guidesN++;
        return call(path, opts).then(function (r) { guidesN--; return r; }, function (e) { guidesN--; throw e; });
    }
    function call(path, opts) {
        opts = opts || {};
        function once() {
            return TV.http(hosts()[baseIndex] + path, { method: opts.method || "GET", body: opts.body, timeout: opts.timeout || 60000,
                headers: opts.body ? { "Content-Type": "text/plain" } : null }).then(function (r) {
                if (r.status === 0) throw new Error("helper unreachable");
                return r;
            });
        }
        /* (2.5.8) Never asked blindly the first time: a program that holds the port without ever answering (another app,
           frozen by the system) kept the request waiting for its whole time, minutes. A /ping first (1.5 s at most), on
           each port, then the helper started. */
        if (!answered) return alive().then(null, startService).then(function () { return call(path, opts); });      // (atHost: it has answered)
        return once().then(function (r) { askVersion(); return r; }, function (e) {
            /* (2.4.3) A request that failed is not a helper that stopped: a provider that took more than 2 minutes had
               another copy started for each request waiting (crash report #317, Tizen 9: three helpers on ports 8766 to
               8768, twice and three times the memory, and the TV closed APL TV). It is asked first (/ping, on all its
               ports); started only when it says nothing. A request out of time is not asked again: it would wait as long */
            return alive().then(function () { return true; }, function () { return false; }).then(function (up) {
                if (!up) return startService().then(once);
                answered = true;
                if (e && e.message === "timeout") { TV.log("helper: " + path.split("?")[0] + " out of time, the helper itself answers"); throw e; }
                return once();
            });
        });
    }
    /* The helper asked whether it is there: its port of now, then each of its ports once. One that answered before and
       leaves the question waiting (not refused: it is busy, a big list being read) gets 8 s more */
    var answered = false;
    function alive() {
        var list = hosts(), slow = false;
        function one(b) { return ping(b).then(function () { atHost(b); }, function (e) { if (e && e.message === "timeout") slow = true; throw e; }); }
        return list.reduce(function (p, b) { return p.then(null, function () { return one(b); }); }, one(list[baseIndex] || list[0]))
            .then(null, function (e) { if (!answered || !slow) throw e; return waitUp(Date.now() + 8000); });
    }
    function json(r) { try { return JSON.parse(r.text); } catch (e) { throw new Error("helper: bad answer"); } }
    var noXlist = false;            // (2.0.3) a helper without /xlist (one from before; Android's has it since 2.1.3): not asked again
    var xlistMiss = "";             // (2.1) why the last list came back null: "old" (no /xlist), "down", "error"
    function xlistWhole(body, kind) {
        return call("/xlist", { method: "POST", timeout: 300000, body: body }).then(function (r) {
            if (r.status === 404 && !/HTTP 404/.test(r.text || "")) { noXlist = true; xlistMiss = "old"; return null; }
            if (r.status !== 200) { xlistMiss = "error"; TV.log("helper list " + kind + ": " + (r.status) + ", the page asks itself"); return null; }
            var j = json(r), ok = j && Array.isArray(j.rows) && Array.isArray(j.fields);
            xlistMiss = ok ? "" : "error";
            return ok ? j : null;
        }, function (e) { xlistMiss = "down"; TV.log("helper list " + kind + ": " + e.message + ", the page asks itself"); return null; });
    }
    /* (2.4.2) The helper's list read as it comes, its rows parsed by the piece (about 256 KB, as the helper sends them):
       the whole answer's text was in memory next to the rows it gave (a million titles: 200 to 400 MB of text; crash
       reports #152 to #307, Samsung TVs closed while a big playlist loaded). null: not this way (no answer on the port
       the helper had, another answer than 200, a browser without streams): asked the usual way (xlistWhole) */
    var streamOff = false;
    /* (2.4.3) A 404 to a question on a kept list: the list lost only when it is the helper's own answer ("no such list
       here", service.js catQuery, Helper.java). Any other 404 is another program now on the port the helper had (it
       started again on another one): the helper looked for again on its ports and asked once more (xq), never taken
       for a lost list (js/data.js reloaded the whole playlist, and Search no longer found the titles kept apart) */
    function notThere(text) {
        var e;
        if (/no such list here/.test(text || "")) { e = new Error("helper: not there"); e.gone = true; }
        else { e = new Error("helper: another answer on port " + PORT); e.moved = true; }
        return e;
    }
    function xlistStream(body, kind, each, path) {
        if (streamOff || !global.fetch || !global.TextDecoder || baseIndex < 0 || !hosts()[baseIndex]) return Promise.resolve(null);
        var t0 = Date.now();
        return global.fetch(hosts()[baseIndex] + (path || "/xlist"), { method: "POST", body: body, headers: { "Content-Type": "text/plain" } }).then(function (res) {
            if (res.status === 404 && path) return res.text().then(function (tx) { throw notThere(tx); }, function () { throw notThere(""); });
            if (res.status !== 200 || !res.body || !res.body.getReader) { if (res.status === 200) streamOff = true; return null; }
            var rd = res.body.getReader(), dec = new global.TextDecoder("utf-8"), buf = "", head = null, rows = [], idle = null, failed = null, n = 0;
            function batch(text) {
                var l;
                try { l = JSON.parse("[" + text + "]"); } catch (e) { return false; }
                n += l.length;
                if (each) each(l, head.fields, head);
                else for (var i = 0; i < l.length; i++) rows.push(l[i]);
                return true;
            }
            // the rows read so far parsed, the one begun kept for the next piece; a "],[" inside a name is not an end
            function take(end) {
                if (!head) {
                    var at = buf.indexOf('"rows":[');
                    if (at < 0) { if (end || buf.length > 65536) throw new Error("helper: bad answer"); return; }
                    head = JSON.parse(buf.slice(0, at) + '"rows":[]}');
                    buf = buf.slice(at + 8);
                }
                if (end) {
                    // (2.4.2) "],"stored":true}": the helper kept the rows on its storage (service.js catStore)
                    var tail = /\]\s*(,\s*"stored"\s*:\s*(true|false)\s*)?\}\s*$/.exec(buf);
                    if (tail && tail[2]) head.stored = tail[2] === "true";
                    buf = tail ? buf.slice(0, tail.index) : buf;
                    if (/\S/.test(buf) && !batch(buf)) throw new Error("helper: bad answer");
                    buf = "";
                    return;
                }
                var cut = buf.lastIndexOf("],["), tries = 0;
                while (cut > 0 && tries++ < 4 && !batch(buf.slice(0, cut + 1))) cut = buf.lastIndexOf("],[", cut - 1);
                if (cut > 0 && tries <= 4) buf = buf.slice(cut + 2);
                if (buf.length > 16000000) throw new Error("helper: bad answer");
            }
            return new Promise(function (resolve, reject) {
                function stop(e) { if (failed) return; failed = e; clearTimeout(idle); try { rd.cancel(); } catch (x) {} reject(e); }
                function wait() { clearTimeout(idle); idle = setTimeout(function () { stop(new Error("helper: no answer for 5 min")); }, 300000); }
                (function next() {
                    wait();
                    rd.read().then(function (r) {
                        if (failed) return;
                        try {
                            if (r.done) { buf += dec.decode(); take(true); clearTimeout(idle); }
                            else { buf += dec.decode(r.value, { stream: true }); take(false); next(); return; }
                        } catch (e) { stop(e); return; }
                        if (!head || !Array.isArray(head.fields)) { stop(new Error("helper: bad answer")); return; }
                        head.rows = rows;
                        if (each) head.streamed = n;
                        if (!path) TV.log("helper list " + kind + ": " + n + " read as they came in " + (Date.now() - t0) + " ms" + (head.store ? (head.stored ? ", kept by the helper" : ", the helper could not keep them") : ""));
                        resolve(head);
                    }, function (e) { stop(e || new Error("helper: cut")); });
                })();
            });
        }, function (e) { if (e && e.gone) throw e; return null; });
    }

    TV.helper = {
        PORT: PORT,
        // (2.0) the helper's address that answers (APL TV's own torrent engine: <base>/bt/…)
        base: function () { return hosts()[baseIndex]; },
        // the helper has APL TV's torrent engine (null: not asked yet; a helper started since says it at its ping)
        hasBt: function () { return hasBt; },
        start: startService,
        /* Answering now: the port that answered last, else started (#64: a frame on the helper's page showed the
           browser's "connection refused" page when the helper never started) */
        ready: function () { return ping(hosts()[baseIndex]).then(function () {}, function () { return startService(); }); },
        down: function () { return Date.now() < deadUntil; },
        /* (2.0) the helper's own update (Samsung, service.js svcUpdate): { state: "current"|"ready"|"error"… }; restart:
           the ready copy takes its place at once */
        svcUpdate: function (base) {
            return call("/svc/update" + (base ? "?base=" + encodeURIComponent(base) : ""), { timeout: 120000 }).then(function (r) {
                if (r.status === 404) return { state: "old" };
                try { return JSON.parse(r.text || "{}"); } catch (e) { return { state: "error", error: "answer" }; }
            }, function (e) { return { state: "error", error: e.message }; });
        },
        /* (2.0) LG: the new .ipk named by the signed update.json: { state: "ready", version, url, sha256 } or "none"|"error" */
        ipkInfo: function (base, uhd) {        // uhd: (2.5.8) its 4K package
            var q = (base ? ["base=" + encodeURIComponent(base)] : []).concat(uhd ? ["uhd=1"] : []);
            return call("/svc/ipk" + (q.length ? "?" + q.join("&") : ""), { timeout: 60000 }).then(function (r) {
                if (r.status === 404) return { state: "old" };
                try { return JSON.parse(r.text || "{}"); } catch (e) { return { state: "error", error: "answer" }; }
            }, function (e) { return { state: "error", error: e.message }; });
        },
        svcRestart: function () {
            return call("/svc/restart", { timeout: 8000 }).then(function (r) { try { return JSON.parse(r.text || "{}"); } catch (e) { return { ok: 0 }; } }, function (e) { return { ok: 0, why: e.message }; });
        },
        /* (2.4.5, #148) an MKV given as HLS by the helper on this screen: { hls, subs, audio }; no hls: why (kind, error) */
        // box: (2.4.7) "ts": in MPEG-TS, an HEVC 4K picture made ordinary; "bare": also without the notes between its pictures
        mkOpen: function (url, ua, box) {
            return call("/mk/open", { method: "POST", timeout: 25000, body: JSON.stringify({ url: url, ua: ua || "", box: box || "ts" }) }).then(function (r) {
                if (r.status !== 200) throw new Error("helper too old");
                return json(r);
            });
        },
        mkClose: function (hls) { call("/mk/close?id=" + encodeURIComponent((/\/mk\/(\w+)\//.exec(String(hls)) || [])[1] || ""), { timeout: 5000 }).then(null, function () {}); },
        // (2.4.7, #148) what the player asked the helper for, and got
        mkAsked: function (hls) { return TV.fetchJSON(String(hls).replace(/main\.m3u8.*$/, "asked"), { timeout: 3000, noProxy: true }); },
        mkCues: function (hls, track, from, to) {
            return TV.fetchJSON(String(hls).replace(/main\.m3u8.*$/, "cues?t=" + track + "&from=" + from.toFixed(1) + "&to=" + to.toFixed(1)), { timeout: 5000, noProxy: true });
        },
        /* (2.4.4) under which player's name a server gives this video: { ua (null: none), status, tried }; a helper from
           before (no /who): rejected */
        who: function (url, names) {
            return call("/who", { method: "POST", timeout: 60000, body: JSON.stringify({ url: url, names: names }) }).then(function (r) {
                if (r.status !== 200) throw new Error("helper too old");
                return json(r);
            });
        },
        /* A Stalker portal's request with its own headers (Cookie with the MAC, MAG User-Agent, token).
           An installed helper from before 1.0.7 does not know it: "needs the new install". */
        sget: function (url, headers, timeout) {
            return call("/sget", { method: "POST", body: JSON.stringify({ url: url, headers: headers || {}, t: timeout || 60000 }), timeout: (timeout || 60000) + 5000 }).then(function (r) {
                // a helper from before 1.0.7 answers its own "not found"; any other 404 is the server's
                if (r.status === 404 && /^\s*\{\s*"error"\s*:\s*"not found"\s*\}\s*$/.test(r.text || "")) { var n = new Error("helper too old"); n.old = true; throw n; }
                if (r.status >= 200 && r.status < 300) return r.text;
                var e = new Error("HTTP " + r.status); e.status = r.status; e.body = r.text; throw e;
            });
        },
        /* (2.4) A Nuvio provider's request as it wrote it (js/nuvio.js): { url, method, headers, body, redirect, t, lan } ->
           { status, url, headers, body }. A helper from before 2.4 does not know it (e.old) */
        nvFetch: function (o) {
            return call("/nv/fetch", { method: "POST", body: JSON.stringify(o), timeout: (o.t || 20000) + 5000 }).then(function (r) {
                if (r.status === 404) { var n = new Error("helper too old"); n.old = true; throw n; }
                if (r.status !== 200) { var e = new Error("HTTP " + r.status); try { e.message = JSON.parse(r.text).error || e.message; } catch (x) {} throw e; }
                return json(r);
            });
        },
        /* (2.5) js/radio.js: the radio's commentary on the phone (service.js radio…): start { url, name, d } -> { urls }, set { d },
           state -> { d, on }, close. A helper from before does not know it (e.old) */
        radio: function (what, body) {
            return call("/radio/" + what, { method: "POST", body: JSON.stringify(body || {}), timeout: 8000 }).then(function (r) {
                if (r.status === 404) { var n = new Error("helper too old"); n.old = true; throw n; }
                if (r.status !== 200) throw new Error("HTTP " + r.status);
                return json(r);
            });
        },
        /* A Stalker portal's movie through the helper, asked with the portal's headers (#30: its server refused the TV's
           own player, HTTP 403). Gives the address to play; a helper from before 1.4.6 doesn't have it (e.old). */
        relayFps: function (id) {
            return call("/px/fps?f=" + encodeURIComponent(id), { timeout: 2000 }).then(function (r) {
                return r.status === 200 ? +json(r).fps || 0 : 0;
            }).catch(function () { return 0; });
        },
        relay: function (url, id, headers) {
            return call("/px/hd", { method: "POST", body: JSON.stringify({ id: id, headers: headers || {} }), timeout: 5000 }).then(function (r) {
                if (r.status === 404) { var n = new Error("helper too old"); n.old = true; throw n; }
                if (r.status !== 200) throw new Error("relay: HTTP " + r.status);
                var name = String(url).split(/[?#]/)[0].split("/").pop().replace(/[^A-Za-z0-9._-]/g, "").slice(-60) || "x";     // index.m3u8: HLS to the player
                return hosts()[baseIndex] + "/px/f/" + name + "?h=" + encodeURIComponent(id) + "&u=" + encodeURIComponent(url) + "&f=" + relayMeasurement();
            });
        },
        /* #54: the address of a master playlist with its best picture only, its sound kept (the helper's /hls/best);
           checked once it answers a playlist, a helper from before 1.4.17 does not (e.old) */
        best: function (url) {
            var name = String(url).split(/[?#]/)[0].split("/").pop().replace(/[^A-Za-z0-9._-]/g, "").slice(-60) || "x.m3u8";
            if (!/\.m3u8$/i.test(name)) name += ".m3u8";         // (2.5, #134) a relinker's address that answered HLS: the player knows it by its name
            var path = "/hls/best/" + name + "?u=" + encodeURIComponent(url);
            return call(path, { timeout: 8000 }).then(function (r) {
                if (r.status === 404) { var n = new Error("helper too old"); n.old = true; throw n; }
                if (r.status !== 200 || !/^\s*#EXTM3U/.test(r.text || "")) throw new Error("best: HTTP " + r.status);
                return hosts()[baseIndex] + path;
            });
        },
        /* (2.4.2, #153) a live MPEG-TS channel through the helper, its 44.1 kHz MPEG sound made 48 kHz (service.js mpa): the
           address to play, "" when this helper can't (from before 2.4.2, or its version not known yet) */
        mpa: function (url) {
            var m = /^(\d+)\.(\d+)\.(\d+)/.exec(helperV || ""), n = m ? +m[1] * 10000 + +m[2] * 100 + +m[3] : 0;
            if (n < 20402 || helperOld) return "";
            var name = String(url).split(/[?#]/)[0].split("/").pop().replace(/[^A-Za-z0-9._-]/g, "").slice(-60) || "live";
            if (!/\.ts$/i.test(name)) name += ".ts";            // a TV's player knows MPEG-TS by its name
            return hosts()[baseIndex] + "/mpa/f/" + name + "?u=" + encodeURIComponent(url) + "&f=" + relayMeasurement();
        },
        // what its sound became there: "convert", "pass" (not 44.1 kHz Layer II), "slow" (too slow here), "" (not known)
        mpaInfo: function (url) {
            return call("/mpa/info?u=" + encodeURIComponent(url), { timeout: 4000 }).then(function (r) { try { return r.status === 200 ? String(json(r).state || "") : ""; } catch (e) { return ""; } }, function () { return ""; });
        },
        fetch: function (url, timeout) {
            return call("/fetch?u=" + encodeURIComponent(url) + "&t=" + (timeout || 120000), { timeout: (timeout || 120000) + 5000 }).then(function (r) {
                if (r.status >= 200 && r.status < 300) return r.text;
                var e = new Error("HTTP " + r.status); e.status = r.status; e.body = r.text; throw e;
            });
        },
        epg: function (url, ids, from, to, names, descUntil, fresh, stale, wide) {
            // ua: the player's name this server lets in, when it refused the screen's own requests (core.js)
            // descUntil (2.0.3): plots only for the programmes starting before it (a helper from before sends them all)
            var q = { url: url, ids: ids, from: from, to: to, names: !!names, ua: TV.uaFor(url) };
            if (typeof descUntil === "number") q.descUntil = descUntil;
            if (fresh) q.fresh = 1;                     // (2.0.3) the provider's guide read again, not the helper's copy
            if (stale) q.stale = 1;                     // (2.4, #138) nothing to show meanwhile: the helper's copy of before will do
            if (wide) q.wide = 1;                       // (3.6) these very hours: read again when the helper's copy has fewer
            return guideCall("/epg", { method: "POST", timeout: 300000, body: JSON.stringify(q) }).then(function (r) {
                if (r.status !== 200) throw new Error("guide: " + (json(r).error || r.status));
                return json(r);
            });
        },
        /* (2.0.3) A provider's list (Xtream) read by the helper one item at a time: { fields, rows } with only the fields
           the app keeps. null: the page asks for it itself (a helper from before, a refusal, no answer) */
        /* (2.4.2) each(rows, fields): given the rows as they come (each row let go once read), the answer's rows then empty
           and streamed their number */
        /* (2.4.2) keep: the helper keeps the rows on its storage too, for xq (its answer says "store" and "stored") */
        xlist: function (url, kind, each, keep) {
            if (noXlist) { xlistMiss = "old"; return Promise.resolve(null); }
            var q = { url: url, kind: kind, ua: TV.uaFor(url) };
            if (keep) q.keep = 1;
            var body = JSON.stringify(q);
            // (2.5.8) found first when it has not answered yet (call): this request has no time limit of its own
            if (!answered) return alive().then(null, startService).then(function () { return TV.helper.xlist(url, kind, each, keep); },
                function (e) { xlistMiss = "down"; TV.log("helper list " + kind + ": " + e.message + ", the page asks itself"); return null; });
            // (2.4.2) read as it comes (xlistStream), else as before: the whole answer, then its rows
            return xlistStream(body, kind, each).then(function (j) {
                if (j) { xlistMiss = ""; return j; }
                return xlistWhole(body, kind);
            }, function (e) { xlistMiss = "error"; TV.log("helper list " + kind + ": " + e.message); throw e; });       // cut on the way: as before (js/data.js lost)
        },
        /* (2.4.2) A list the helper keeps (xlist keep): { store, op: "rows" (bits) | "cat" (cat, max) | "find" (words, max) |
           "drop" }, its rows given to each(rows, fields) as they come. Rejects with e.gone when the helper no longer has it */
        xq: function (q, kind, each, again) {
            var body = JSON.stringify(q);
            if (q.op === "drop") return call("/xq", { method: "POST", timeout: 20000, body: body }).then(function () {}, function () {});
            return xlistStream(body, kind, each, "/xq").then(function (j) {
                if (j) return j;
                return call("/xq", { method: "POST", timeout: 120000, body: body }).then(function (r) {
                    if (r.status === 404) throw notThere(r.text);
                    if (r.status !== 200) throw new Error("helper: HTTP " + r.status);
                    var w = json(r);
                    if (!w || !Array.isArray(w.rows) || !Array.isArray(w.fields)) throw new Error("helper: bad answer");
                    if (each && w.rows.length) { each(w.rows, w.fields); w.streamed = w.rows.length; w.rows = []; }
                    return w;
                });
            }).then(null, function (e) {
                if (!e || !e.moved || again) throw e;
                TV.log(e.message + ": the helper looked for again on its ports");
                return waitUp(Date.now() + 4000).then(function () { return TV.helper.xq(q, kind, each, true); });
            });
        },
        // (2.1, B1) why the last xlist gave null (js/data.js loadXtream: a big playlist's movies kept when "old" or "down")
        xlistMiss: function () { return xlistMiss; },
        /* (2.1, B1) true when the helper answered and is from before 2.0 (a Samsung or LG updated from 1.4.x, never
           installed again: its helper never updates itself). Known after its first answer (/ping); onOld(cb) is told
           once it is known, at once when it already is: cb(version) */
        isOld: function () { return helperOld === true; },
        version: function () { return helperV; },
        guides: function () { return guidesN; },
        cards: function () { return hasCards; },
        onOld: function (cb) { if (helperOld === true) { try { cb(helperV); } catch (e) {} } else oldCbs.push(cb); },
        epgMatch: function (url, names, from, to) {
            return guideCall("/epg/match", { method: "POST", timeout: 240000, body: JSON.stringify({ url: url, names: names, from: from, to: to, ua: TV.uaFor(url) }) }).then(function (r) {
                if (r.status !== 200) throw new Error("guide: " + (json(r).error || r.status));
                return json(r);
            });
        },
        /* IMDb ratings from IMDb's daily file (the first call downloads it: up to a minute) */
        imdb: function (ids) {
            return call("/imdb", { method: "POST", timeout: 200000, body: JSON.stringify({ ids: ids }) }).then(function (r) {
                if (r.status !== 200) throw new Error("imdb: HTTP " + r.status);
                return json(r).ratings || {};
            });
        },
        /* The phone page's code: { token, urls, key }. A helper that seals (2.0) gets the key in the QR code's address; an
           older one (an Android package before 2.0) serves its own page, which sends in clear: no key then. */
        session: function () {
            return call("/session", { method: "POST", body: "{\"seal\":1,\"files\":1}" }).then(json).then(function (s) { return s && s.sealed ? withKey(s, box.newKey()) : s; });
        },
        /* Stremio's torrent engine started by the service (Samsung): { ok, base } (an older service: not known) */
        stremioEngine: function () {
            return call("/stremio/engine", { timeout: 32000 }).then(function (r) {
                if (r.status === 404) return { ok: false, old: true };
                return json(r);
            });
        },
        /* The phone editor (1.0.11): the playlist goes to the helper, the phone's changes come back */
        // (2.4) again: { token, key } of the code shown before, kept when the phone is still at it (a helper before 2.4 makes a new one)
        editStart: function (data, again) {
            function start(body) {
                return call("/edit/start" + (again && again.token ? "?keep=" + encodeURIComponent(again.token) : ""), { method: "POST", timeout: 30000, body: body }).then(function (r) {
                    if (r.status === 404) { var n = new Error("helper too old"); n.old = true; throw n; }
                    if (r.status !== 200) { var e2 = new Error("HTTP " + r.status); e2.status = r.status; throw e2; }
                    return json(r);
                });
            }
            // the playlist goes locked (2.0); a helper that doesn't say "sealed" has an older page: it gets it as it is
            var key = (again && again.key) || box.newKey();
            return start(JSON.stringify({ box: box.seal(key, "edit-data", JSON.stringify(data)) })).then(function (s) { return s && s.sealed ? withKey(s, key) : start(JSON.stringify(data)); });
        },
        // shown: the code is on screen (it keeps the code alive); without it, asked in the background (2.4)
        editPending: function (token, key, shown) {
            return call("/edit/pending?k=" + encodeURIComponent(token) + (shown ? "&shown=1" : ""), { timeout: 8000 }).then(json).then(function (r) {
                if (r && r.data && key) {
                    var t = typeof r.data.box === "string" ? box.open(key, "edit-save", r.data.box) : null;
                    try { r.data = t === null ? null : JSON.parse(t); } catch (e) { r.data = null; }
                    if (!r.data) TV.log("phone editor: a box that does not open with this code's key, left out");
                }
                return r;
            });
        },
        editClose: function () { return call("/edit/close", { timeout: 5000 }).catch(function () {}); },
        /* Timeshift (1.0.11): the service keeps the channel; the player reads it back from tsUrl */
        // max: (2.4.7) at most that many bytes (automatic timeshift); alt: (2.5.6) the HLS address an Xtream .ts was made from;
        // lang: (2.5.7) the language heard ("fr,fre,fra"); raw: this app plays a copy kept as it came (tsUrl's m3u8)
        tsStart: function (url, max, alt, lang) {
            // (2.5.6) the User-Agent the player sends that server, as recordings do
            return call("/ts/start", { method: "POST", timeout: 30000, body: JSON.stringify({ url: url, max: max || 0, ua: TV.vidUaFor(url), alt: alt || "", lang: lang || "", raw: 1 }) }).then(function (r) {
                if (r.status === 404) { var n = new Error("helper too old"); n.old = true; throw n; }
                if (r.status !== 200) { var e; try { e = new Error(JSON.parse(r.text).error); } catch (x) { e = new Error("HTTP " + r.status); } throw e; }
                return json(r);
            });
        },
        tsInfo: function (id) { return call("/ts/info?id=" + encodeURIComponent(id), { timeout: 6000 }).then(function (r) { if (r.status !== 200) throw new Error("none"); return json(r); }); },
        tsStop: function () { return call("/ts/stop", { timeout: 5000 }).catch(function () {}); },
        /* (2.0, #80) Recordings (js/recordings.js): the helper records and keeps them on the drive */
        recList: function () { return call("/rec/list", { timeout: 8000 }).then(function (r) { if (r.status === 404) return { list: [], old: true }; return json(r); }); },
        recAdd: function (o) {
            return call("/rec/add", { method: "POST", timeout: 30000, body: JSON.stringify(o) }).then(function (r) {
                if (r.status === 200) return json(r);
                var e = new Error("HTTP " + r.status); e.status = r.status; if (r.status === 404) e.old = true;
                throw e;
            });
        },
        recStop: function (id) { return call("/rec/stop", { method: "POST", timeout: 8000, body: JSON.stringify({ id: id }) }).catch(function () {}); },
        recDelete: function (id) { return call("/rec/delete", { method: "POST", timeout: 8000, body: JSON.stringify({ id: id }) }).catch(function () {}); },
        recUrl: function (id, ext) { return hosts()[baseIndex] + "/rec/file/" + encodeURIComponent(id) + (ext === "mp4" ? ".mp4" : ".ts"); },     // (2.4) .mp4: an HLS channel in fMP4
        tsUrl: function (id, t, m3u8) { return hosts()[baseIndex] + (m3u8 ? "/ts/live.m3u8?id=" : "/ts/stream.ts?id=") + encodeURIComponent(id) + "&t=" + Math.floor(t); },
        pending: function (token, key) {
            return call("/pending?k=" + encodeURIComponent(token), { timeout: 8000 }).then(json).then(function (r) {
                if (r && r.items) r.items = r.items.map(function (it) { return phoneItem(it, key); }).filter(Boolean);
                // (2.5.5, #191) the pieces of a file, opened one by one; the whole text goes with the item that names it
                if (token !== fileOf) { fileOf = token; filePart = {}; }
                if (r && r.parts) { Object.keys(r.parts).forEach(function (n) { var t = box.open(key, "part " + n, r.parts[n]); if (t !== null) filePart[n] = t; }); r.more = true; }
                if (r && r.items) r.items.forEach(function (it) {
                    if (!it.file) return;
                    var l = [], i;
                    for (i = 0; i < it.parts; i++) l.push(filePart[i]);
                    it.text = l.some(function (x) { return x === undefined; }) ? "" : l.join("");
                    delete it.parts; filePart = {};
                });
                return r;
            });
        },
        close: function () { return call("/session/close", { timeout: 5000 }).catch(function () {}); },
        phoneItem: phoneItem,                                  // (2.5.9) the same checks for what comes through our site (samsung/js/nohelper.js)
        shelf: function (data) { return call("/shelf", { method: "POST", timeout: 8000, body: JSON.stringify(data) }).catch(function () {}); },
        stalkerDisk: function (b) {
            return call("/stalker/catalog", { method: "POST", timeout: 60000, body: JSON.stringify(b) }).then(function (r) {
                if (r.status !== 200) throw new Error("catalog storage HTTP " + r.status);
                return json(r);
            });
        },
        sendLog: function (lines, dev, diagnostics) { return call("/log", { method: "POST", timeout: 8000, body: JSON.stringify({ lines: lines, dev: !!dev, diagnostics: !!diagnostics }) }).catch(function () {}); }
    };

    /* Development builds: the test remote. Each key is [keyCode, holdMs]; a keydown (and its repeats while
       held) then a keyup are dispatched to the page, as the real remote would. */
    function fire(type, code) {
        var e;
        try { e = new KeyboardEvent(type, { bubbles: true, cancelable: true }); } catch (x) { e = document.createEvent("Event"); e.initEvent(type, true, true); }
        try { Object.defineProperty(e, "keyCode", { get: function () { return code; } }); } catch (x) {}
        (document.activeElement || document.body).dispatchEvent(e);
    }
    var keyQueue = [], keyBusy = false;
    function pumpKeys() {
        if (keyBusy || !keyQueue.length) return;
        keyBusy = true;
        var k = keyQueue.shift(), code = k[0], hold = k[1] || 0;
        // Test switches (development builds): -1 sounds on/off, -2 animations on/off
        if (code < 0) {
            if (code === -1) TV.setPref("sounds", !TV.pref("sounds"));
            if (code === -2) { TV.setPref("motion", !TV.pref("motion")); document.body.classList.toggle("reduce-motion", !TV.pref("motion")); }
            if (code === -3) document.body.classList.toggle("t-noslide");
            if (code === -4) document.body.classList.toggle("t-noscale");
            if (code === -5) document.body.classList.toggle("t-noshadow");
            if (code === -6) document.body.classList.toggle("t-noart");
            TV.log("test switch " + code + ": sounds " + TV.pref("sounds") + ", motion " + TV.pref("motion") + ", noslide " + document.body.classList.contains("t-noslide") + ", noscale " + document.body.classList.contains("t-noscale") + ", noshadow " + document.body.classList.contains("t-noshadow") + ", noart " + document.body.classList.contains("t-noart"));
            keyBusy = false; pumpKeys(); return;
        }
        fire("keydown", code);
        var reps = Math.floor(hold / 100), i = 0;
        (function rep() {
            if (i++ < reps) { setTimeout(function () { fire("keydown", code); rep(); }, 100); return; }
            setTimeout(function () { fire("keyup", code); setTimeout(function () { keyBusy = false; pumpKeys(); }, 280); }, hold ? 30 : 120);
        })();
    }
    setInterval(function () {
        if (!TV.DEV || TV.PREVIEW) return;
        /* a page loaded from the PC (iPhone APLiOS.devPage, another origin than the app's own): helpers before 2.0 sent
           /dev/keys without the page's CORS answer, so the page asks for it through the helper's /fetch, which has it */
        var keysPath = TV.IOS && /^https?:$/.test(global.location.protocol) ? "/fetch?t=2500&u=" + encodeURIComponent(hosts()[baseIndex] + "/dev/keys") : "/dev/keys";
        call(keysPath, { timeout: 3000 }).then(function (r) {
            var j = json(r);
            if (!j.keys || !j.keys.length) return;
            // development builds: "js:…" runs a test in the app, its answer goes to the log
            j.keys = j.keys.filter(function (k) {
                if (typeof k !== "string" || k.indexOf("js:") !== 0) return true;
                // a script element (the page's rules allow inline scripts, not eval)
                var sc = document.createElement("script");
                sc.text = "(function(){try{var __o=(function(){" + k.slice(3) + ";})();TV.log('dev js: '+(typeof __o==='object'?JSON.stringify(__o):String(__o)).slice(0,6000));}catch(e){TV.log('dev js error: '+e.message);}})();";
                document.head.appendChild(sc); document.head.removeChild(sc);
                return false;
            });
            if (j.keys.length) { j.keys.forEach(function (k) { keyQueue.push(typeof k === "number" ? [k, 0] : k); }); pumpKeys(); }
        }).catch(function () {});
    }, 400);

    /* Development builds (js/dev.local.js sets TV.DEV): the app's log goes to the service, which shows it to the PC */
    var sent = 0, wasDiagnosing = false, storageAt = 0;
    setInterval(function () {
        var diagnosing = TV.TIZEN && !!TV.pref("t5debug");
        var changed = diagnosing !== wasDiagnosing;
        wasDiagnosing = diagnosing;
        if (!TV.DEV && !diagnosing && !changed) return;
        if (diagnosing && (changed || Date.now() - storageAt >= 60000) && global.navigator.storage && global.navigator.storage.estimate) {
            storageAt = Date.now();
            global.navigator.storage.estimate().then(function (e) {
                TV.log("storage: " + Math.round(e.usage / 1048576) + " MB used of " + Math.round(e.quota / 1048576) + " MB allowed");
            }).catch(function () {});
        }
        // counted over the app's life: the list keeps its last 300 lines, its length stops moving
        var fresh = (TV.logTotal || 0) - sent, lines = fresh > 0 ? TV.logs.slice(-Math.min(fresh, TV.logs.length)) : [];
        sent = TV.logTotal || 0;
        if (lines.length || changed) TV.helper.sendLog(lines, TV.DEV, diagnosing);
    }, 3000);
})(window);

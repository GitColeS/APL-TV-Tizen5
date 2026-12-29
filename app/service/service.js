/* ============================================================
   service/service.js: APL TV's helper, a Tizen web service (Node).

   1. The phone setup page. The app shows a QR code with
      http://<screen>:8765/?k=<code>. The phone opens it on the home Wi-Fi,
      you type or paste your playlist there, and it goes straight to the
      screen. No outside website: your logins never leave your home.
      The page only accepts a submission with the code shown on the screen,
      and only while the "Add from your phone" page is open on it.
   2. Network work the page cannot do itself, for the app only (requests
      from the screen itself, never from the network):
      /fetch  a provider's answer without CORS headers, gzip opened
      /epg    a TV guide (XMLTV, often .gz, often huge) read here and
              sent back already cut to the channels and hours needed.
   Stops on its own after 15 minutes without a request.
   ============================================================ */
"use strict";

/* (2.1.3) Samsung TVs of 2018 to 2020 (Tizen 4.0 to 5.5) run this service on Node 4. There, before Node 4.5,
   Buffer.from is Uint8Array's own ("TypeError: this is not a typed array") and Buffer.alloc does not exist: since 2.0
   the service stopped while it loaded on Tizen 5.5 (crash reports), at the torrent engine's first line. Both are given
   here through new Buffer(), only where the real ones are missing or broken: a newer Node keeps its own. Done before
   anything else, so an updated copy loaded below (svcCopy) has them too (and the stream's destroy(), the URL class). */
(function () {
    var B = Buffer, ok = false;
    try { var t = B.from("ab", "hex"); ok = B.isBuffer(t) && t.length === 1 && t[0] === 0xab && B.isBuffer(B.from([1, 2])); } catch (e) {}
    function own(name, fn) { Object.defineProperty(B, name, { value: fn, writable: true, configurable: true }); }
    if (!ok) own("from", function (v, enc, len) {
        if (typeof v === "number") throw new TypeError("\"value\" argument must not be a number");
        if (v instanceof ArrayBuffer) { var at = enc || 0; return new B(new Uint8Array(v, at, len === undefined ? v.byteLength - at : len)); }
        return enc === undefined ? new B(v) : new B(v, enc);
    });
    var allocOk = false;
    try { allocOk = typeof B.alloc === "function" && B.isBuffer(B.alloc(1)); } catch (e) {}
    if (!allocOk) {
        own("alloc", function (size, fill) { var b = new B(size); b.fill(fill === undefined ? 0 : fill); return b; });
        own("allocUnsafe", function (size) { return new B(size); });
    }
    /* Node 4 to 7: a stream made here (a PassThrough, a gunzip) has no destroy(), and the call threw where a provider's
       answer broke off (an error nothing caught: the service stopped). Here it says it is closed, and passes the error
       on to whoever listens for one. */
    var R = require("stream").Readable.prototype;
    if (typeof R.destroy !== "function") R.destroy = function (err) {
        if (this._aplGone) return this;
        this._aplGone = true;
        var self = this;
        process.nextTick(function () {
            if (err && self.listeners("error").length) self.emit("error", err);
            self.emit("close");
        });
        return this;
    };
    /* No URL class before Node 7 (url.URL; the global one came with Node 10): on Node 4 a redirect to a relative address,
       an HLS list's relative parts, failed with "URL is not a constructor". The same few fields from the old url
       module, as the global URL, so an updated copy (var URL = global.URL || ...) has it too. */
    var url = require("url");
    if (typeof global.URL !== "function" && typeof url.URL !== "function") {
        var LegacyURL = function (u, base) {
            var s = base === undefined ? String(u) : url.resolve(String(base), String(u)), p = url.parse(s);
            if (!p.protocol || (!p.host && /^(https?|ftp|wss?):$/i.test(p.protocol))) throw new TypeError("Invalid URL: " + s);
            this.href = p.href; this.protocol = p.protocol; this.host = p.host || ""; this.hostname = p.hostname || ""; this.port = p.port || "";
            this.pathname = p.pathname || ""; this.search = p.search || ""; this.hash = p.hash || ""; this.origin = p.protocol + "//" + this.host;
        };
        LegacyURL.prototype.toString = function () { return this.href; };
        global.URL = LegacyURL;
    }
})();

/* (2.0) This service updates itself on Samsung, without installing APL TV again: a newer copy, signed with APL TV's
   update key and checked byte for byte (svcUpdate below), waits in the app's data folder and runs instead of the
   installed one. A copy that does not start (twice in a row) is set aside, and the installed one runs again. */
var SVC_DIR = process.env.APLTV_SVC_DIR || "/opt/usr/home/owner/apps_rw/APLTVMedia/data/svc";      // (the variable: a test on the PC)
function vcmp(a, b) {
    var x = String(a || "0").split("."), y = String(b || "0").split(".");
    for (var i = 0; i < 3; i++) { var d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
}
var svcCopy = (function () {
    if (__dirname === SVC_DIR || global.APLTV_PLATFORM) return null;          // this is the copy; LG updates its whole package
    var fs0 = require("fs"), mf = SVC_DIR + "/meta.json", meta = null;
    try { meta = JSON.parse(fs0.readFileSync(mf, "utf8")); } catch (e) { return null; }
    try {
        if (!meta.version || meta.bad || vcmp(meta.version, "3.8.23") <= 0) return null;    // the installed version (VERSION below)
        if ((meta.tries || 0) >= 2) { meta.bad = "did not start twice"; fs0.writeFileSync(mf, JSON.stringify(meta)); return null; }
        meta.tries = (meta.tries || 0) + 1;
        fs0.writeFileSync(mf, JSON.stringify(meta));
        return require(SVC_DIR + "/service.js");
    } catch (e) {
        try { meta.bad = String(e && e.message || e).slice(0, 200); fs0.writeFileSync(mf, JSON.stringify(meta)); } catch (e2) {}
        return null;
    }
})();
if (svcCopy) { module.exports = svcCopy; return; }

var http = require("http");
var https = require("https");
var zlib = require("zlib");
var os = require("os");
// (2.4.2) the TV's memory in MB (the /ping answer: js/helper.js learn)
function totalMB() { try { return Math.round(os.totalmem() / 1048576) || 0; } catch (e) { return 0; } }
var crypto = require("crypto");
/* LG TVs of 2020 and before (webOS 5 and older) run Node 8: no http.get(address, options, callback), only
   (options, callback), so the options were taken for the callback and every guide failed with '"listener" argument
   must be a function' (#76); and no global URL. The address is cut into options here, which every Node knows. */
var URL = global.URL || require("url").URL;       // (2.1.3) Node 4: the one given at the top of this file
/* (2.0.1) a network without a route for IPv6: every request went to the server's IPv6 address first and failed
   (EHOSTUNREACH, ETIMEDOUT to 2606:...; crash reports #69, #82). After the first such failure, IPv4 only. */
var ipv4Only = false;
function noV6Route(e) {
    return !ipv4Only && !!e && /^(EHOSTUNREACH|ENETUNREACH|EADDRNOTAVAIL|ETIMEDOUT)$/.test(String(e.code || "")) && String(e.address || "").indexOf(":") >= 0;
}
function useIpv4(e, target) {
    ipv4Only = true;
    log("no IPv6 route (" + e.code + " " + e.address + "): IPv4 from now on, " + redact(target).replace(/^(https?:\/\/[^\/]+).*$/, "$1"));
}
function reqOpts(target, more) {
    var u = require("url").parse(target), o = { protocol: u.protocol, hostname: u.hostname, port: u.port, path: u.path };
    if (u.auth) o.auth = u.auth;
    if (ipv4Only) o.family = 4;
    Object.keys(more).forEach(function (k) { o[k] = more[k]; });
    return o;
}

var PORT = 8765, VERSION = "3.8.23";
var IDLE_MS = 15 * 60 * 1000, SESSION_MS = 20 * 60 * 1000;
var UA = "APL TV/" + VERSION + " (" + (global.APLTV_PLATFORM || "Tizen") + ")";

var session = null;           // { token, at }
var pending = [];             // what the phone sent, waiting for the app
var logs = [], devLog = false, diagnosticsLog = false;
var seenOrigins = {};
var epgCache = {};            // url -> { at, idx: { id: compact programmes (guidePack) }, names: { id: name }, icons, fd: the plots' file }
var server = null, idle = null;
var shelf = null;             // what APL Launcher shows from APL TV (Continue Watching, channels), sent by the app

function stopLater() {
    clearTimeout(idle);
    /* a computer: the helper lives in the app's own process (desktop/main.js) and nothing starts it again (js/helper.js
       only wakes Samsung, LG and Android helpers): it stays up as long as APL TV (2.0, a Steam Deck: after 15 minutes
       without a request, recordings, subtitles and the phone page found "no answer on ports 8765 to 8769") */
    if (/^Desktop/.test(String(global.APLTV_PLATFORM || ""))) return;
    idle = setTimeout(function () {
        if (BT && BT.busy()) { stopLater(); return; }    // a film from a torrent is being watched (one long request)
        if (proxyOpen > 0) { stopLater(); return; }      // (2.1.4) a film from an addon through /bt/proxy/ (#84)
        if (recBusy()) { stopLater(); return; }          // (#80) a recording is on, or one is to come
        if (radio) { stopLater(); return; }              // (2.5) the phone plays the radio's commentary (one long request)
        if (mpaOpen > 0) { stopLater(); return; }        // (2.4.2, #153) a channel whose sound is converted here (one long request)
        try { server.close(); } catch (e) {}
        server = null;                  // on LG the process can stay: the next "start" opens the port again
        try { tizen.application.getCurrentApplication().exit(); } catch (e) {}
    }, IDLE_MS);
}

/* The screen's addresses on the home network, the likeliest first: the phone page's QR code shows the first one. A
   computer also has addresses a phone cannot reach (169.254 when a network gave none, VMware's or VirtualBox's own
   networks, Tailscale or a VPN): they go last (2.0: a PC showed 169.254.83.107 in its QR code). */
function lanAddresses() {
    var out = [];
    try {
        var nets = os.networkInterfaces(), VIRTUAL = /vmware|virtualbox|vbox|vethernet|hyper-v|docker|wsl|tailscale|zerotier|vpn|^tun|^tap|^utun|^virbr|^br-/i;
        Object.keys(nets).forEach(function (n) {
            nets[n].forEach(function (a) {
                if (a.family !== "IPv4" && a.family !== 4 || a.internal) return;
                var ip = a.address, rank = /^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3;
                if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)) rank = 6;          // shared address space (Tailscale)
                if (VIRTUAL.test(n)) rank += 5;
                if (/^169\.254\./.test(ip)) rank = 9;
                out.push({ ip: ip, rank: rank, i: out.length });
            });
        });
    } catch (e) {}
    return out.sort(function (x, y) { return x.rank - y.rank || x.i - y.i; }).map(function (x) { return x.ip; });
}
function isLocal(req) {
    var a = String(req.socket && req.socket.remoteAddress || "").replace(/^::ffff:/, "");
    return a === "127.0.0.1" || a === "::1" || lanAddresses().indexOf(a) !== -1;
}

/* Security: a website opened in the screen's browser runs on the screen too (127.0.0.1), and must not use
   this service (to reach the home network through /fetch, or read the app's data). Browsers always say
   where a page comes from (Origin): the app's own pages (file://, shown as "null") and the phone page
   served here are let in; any other website is refused. Requests without an Origin are not from a page. */
function originOk(req) {
    var o = String(req.headers.origin || "");
    if (!o || o === "null" || /^(file|app|wgt):/i.test(o)) return true;
    var m = /^https?:\/\/([^\/:]+)(?::(\d+))?$/i.exec(o);
    return !!m && String(m[2] || "80") === String(PORT) && (m[1] === "127.0.0.1" || m[1] === "localhost" || lanAddresses().indexOf(m[1]) !== -1);
}
function cors(res) {
    var o = res._origin;
    if (o) { res.setHeader("Access-Control-Allow-Origin", o); res.setHeader("Vary", "Origin"); }
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    /* Recent web engines ask before a page calls the device itself (Private Network Access: a preflight with
       Access-Control-Request-Private-Network). Without this answer they refuse the call: a likely cause on Tizen 10,
       where nothing answered the app (#62) */
    res.setHeader("Access-Control-Allow-Private-Network", "true");
}
function send(res, status, body, type) {
    cors(res);
    res.writeHead(status, { "Content-Type": type || "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req, max, cb) {
    var chunks = [], size = 0, done = false;
    req.on("data", function (c) { size += c.length; if (size > max) { done = true; req.destroy(); cb(null); return; } chunks.push(c); });
    req.on("end", function () { if (!done) cb(Buffer.concat(chunks).toString("utf8")); });
    req.on("error", function () { if (!done) { done = true; cb(null); } });
}
function query(u) {
    var q = {}, i = u.indexOf("?");
    if (i < 0) return q;
    u.slice(i + 1).split("&").forEach(function (kv) {
        var p = kv.split("=");
        try { q[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || "").replace(/\+/g, " ")); } catch (e) {}
    });
    return q;
}
// the screen's own time, as in the app's lines (toISOString gave UTC: an hour behind them in France)
function hms(t, secs) {
    var d = t ? new Date(t) : new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; };
    return p(d.getHours()) + ":" + p(d.getMinutes()) + (secs === false ? "" : ":" + p(d.getSeconds()));
}
function log(line) {
    logs.push(hms() + " [svc] " + line);
    if (logs.length > 500) logs.shift();
}
/* Samsung: what matters at the start told to the app through a message port, not through the network (#62: on a
   Tizen 10 TV nothing answered on 8765 to 8769, and the service's own log can't be read when nothing answers). The
   app writes it in its log, so a report says whether the service started, which port it opened, or why it couldn't. */
var tellPort = null;
function tellApp(line) {
    try {
        if (typeof tizen === "undefined" || !tizen.messageport) return;
        if (!tellPort) {
            var pkg = "APLTVMedia";
            try { pkg = tizen.application.getCurrentApplication().appInfo.packageId || pkg; } catch (e) {}
            tellPort = tizen.messageport.requestRemoteMessagePort(pkg + ".TV", "apltv-helper");
        }
        tellPort.sendMessage([{ key: "line", value: String(line).slice(0, 300) }]);
    } catch (e) { tellPort = null; }
}
// an error nothing caught: told to the app before the service stops, as it would have without this
process.on("uncaughtException", function (e) {
    var m = "service error: " + ((e && e.stack) || e).toString().split("\n").slice(0, 3).join(" | ");
    log(m); tellApp(m);
    setTimeout(function () { process.exit(1); }, 200);
});
function redact(s) {
    return String(s).replace(/(username|password)=([^&\s"]+)/gi, "$1=***").replace(/\/(live|movie|series|timeshift)\/[^\/\s"]+\/[^\/\s"]+\//gi, "/$1/***/***/");
}

/* ---------- outgoing requests (redirects, gzip) ---------- */
var TLS_RETRY = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS|DEPTH_ZERO/i;
/* (2.0) A server that showed a valid certificate once never gets the second try without the check: someone on the
   network could break its certificate on purpose to read a provider's login. Only a server whose own certificate was
   never valid (many IPTV providers) gets it. Kept in SVC_DIR/tls-ok.json (the servers' names, nothing else). */
var TLS_OK_FILE = SVC_DIR + "/tls-ok.json", tlsOk = null;
function tlsOkMap() { if (!tlsOk) { try { tlsOk = JSON.parse(require("fs").readFileSync(TLS_OK_FILE, "utf8")) || {}; } catch (e) { tlsOk = {}; } } return tlsOk; }
function tlsHost(u) { try { return new URL(u).host.toLowerCase(); } catch (e) { return ""; } }
function tlsVerified(u) {
    var h = tlsHost(u), m = tlsOkMap();
    if (!h || m[h] || !/^https:/i.test(u)) return;
    m[h] = 1;
    try { require("fs").writeFile(TLS_OK_FILE, JSON.stringify(m), function () {}); } catch (e) {}
}
function tlsMayRelax(u) {
    if (!tlsOkMap()[tlsHost(u)]) return true;
    log("certificate not valid for a server that had a valid one: refused (" + tlsHost(u) + ")");
    return false;
}
function get(target, timeoutMs, cb, hops, insecure, extra) {
    hops = hops || 0;
    var lib = /^https:/i.test(target) ? https : http, finished = false;
    function finish(err, res) { if (finished) return; finished = true; clearTimeout(timer); cb(err, res); }
    var timer = setTimeout(function () { try { rq.destroy(); } catch (e) {} finish(new Error("timeout")); }, timeoutMs || 60000);
    var rq;
    try {
        var hd = { "User-Agent": UA, "Accept-Encoding": "gzip", "Accept": "*/*" };
        if (extra) Object.keys(extra).forEach(function (k) { hd[k] = extra[k]; });         // a Stalker portal's own headers
        rq = lib.get(reqOpts(target, { headers: hd, rejectUnauthorized: !insecure }), function (res) {
            if (!insecure) tlsVerified(target);
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) {
                res.resume();
                clearTimeout(timer); finished = true;
                var next = res.headers.location;
                if (!/^https?:/i.test(next)) next = new URL(next, target).toString();
                get(next, timeoutMs, cb, hops + 1, insecure, extra);
                return;
            }
            var stream = res, enc = String(res.headers["content-encoding"] || "");
            if (/gzip|deflate/i.test(enc)) stream = res.pipe(/gzip/i.test(enc) ? zlib.createGunzip() : zlib.createInflate());
            // A .gz file served as is: open it when its first bytes say gzip
            var first = true, out = new (require("stream").PassThrough)(), gun = null;
            stream.on("data", function (c) {
                if (first) { first = false; if (c[0] === 0x1f && c[1] === 0x8b) { gun = zlib.createGunzip(); gun.on("data", function (d) { out.write(d); }); gun.on("end", function () { out.end(); }); gun.on("error", function (e) { out.destroy(e); }); } }
                if (gun) gun.write(c); else out.write(c);
            });
            stream.on("end", function () { if (gun) gun.end(); else out.end(); });
            stream.on("error", function (e) { out.destroy(e); });
            finish(null, { status: res.statusCode, type: res.headers["content-type"] || "", body: out });
        });
        rq.on("error", function (e) {
            // IPTV providers often have expired or self-made certificates: once more without the check
            if (!insecure && /^https:/i.test(target) && TLS_RETRY.test(String(e.code || e.message)) && tlsMayRelax(target)) {
                if (finished) return;
                finished = true; clearTimeout(timer);
                log("certificate not valid (" + (e.code || e.message) + "), retried without the check: " + redact(target).replace(/^(https?:\/\/[^\/]+).*$/, "$1"));
                get(target, timeoutMs, cb, hops, true, extra);
                return;
            }
            if (noV6Route(e) && !finished) {
                finished = true; clearTimeout(timer);
                useIpv4(e, target);
                get(target, timeoutMs, cb, hops, insecure, extra);
                return;
            }
            finish(e);
        });
    } catch (e) { finish(e); }
}

/* ---------- (2.4.5, #148) a movie in MKV that Samsung's player never starts (js/player.js viaHelper) ----------
   Green Book's 4K copy on an S95F: every byte asked for arrived ("buffer at 99 %"), and the player never got ready, with
   its 4K mode or without. The same pictures and sound, untouched, are given to it in another box: HLS in fragmented MP4,
   made as it is read (what the iPhone's version does for every MKV). Made at its first use; Node 8 or later. */
var MKV = null;
function mkReady() {
    if (MKV) return MKV;
    if (!require("url").URL || !Buffer.alloc || +process.versions.node.split(".")[0] < 8) return null;
    MKV = makeMKV();
    MKV.setLog(function (s) { log("mkv " + s); });
    var small = totalMB() > 0 && totalMB() < 1600;
    MKV.config({ base: "http://127.0.0.1:" + PORT + "/mk/", ua: UA, ahead: small ? 1 : 2, keep: (small ? 24 : 48) * 1048576, target: 4, align: 8 });
    return MKV;
}
function makeMKV() {
var module = { exports: {} };
/* >>> tools/mkv/mkv.js (tools/mkv/embed.py, not edited here) */
/* The source of APL TV's MKV reader. Two copies are made of it, never edited by hand: ios/node/mkv.js (tools/make-ios.py)
   and the block makeMKV of app/service/service.js (tools/mkv/embed.py; (2.4.5, #148) a Samsung whose player never starts
   an MKV gets the same pictures and sound in this file's HLS).

   APL TV on iPhone and iPad: a film or an episode in MKV (Matroska) played by AVPlayer (ios/Sources/Player.swift).
   AVPlayer reads MP4 and HLS but not MKV, the box many providers put their films and episodes in. Nothing here is
   decoded or encoded again: the file's own pictures and sound only change boxes, into fragmented MP4 pieces of about
   6 seconds listed in an HLS playlist (VOD), which AVPlayer plays like any other film, with its own seeking, sound
   tracks and subtitles.
   - Where each piece starts: the file's index (its Cues: the key pictures and where they are in the file), read once
     after the file's head. Each piece is read from the provider by its bytes (a range): seeking never reads the file
     from its start.
   - One connection to the provider at a time (#34: many allow only one). The pieces are read one after the other on
     it, a few ahead of what AVPlayer asks, and it waits while AVPlayer has enough. A seek closes it and opens another
     where the picture now is.
   - Picture: H.264 and HEVC, as they are. Sound: AAC, AC-3 and E-AC-3, as they are, each a sound track of its own
     for AVPlayer (the player's sound choice). DTS, TrueHD, FLAC, Opus, Vorbis, MP3... are left out: the picture plays
     without sound when the film has nothing else, and the app says why.
   - Subtitles written as text (SRT, ASS, WebVTT): kept as the pieces are read, and given to the player (Player.swift)
     for the minute around what plays (/cues): it hands them to the page as AVPlayer's own subtitles would be. Not in
     the HLS: AVPlayer waits for a chosen subtitle track's pieces before it shows the picture, and here they come
     only as the film is read (the picture stood still). Subtitles that are pictures (PGS, VobSub) cannot: left out.
   On 127.0.0.1:8775, node/live.js handing over:
     GET /ios/open?u=<address>&mkv=1         {kind: "mkv", hls: <main playlist>} or {kind: "mkv-...", what} (live.js)
     GET /ios/mkv/<id>/main.m3u8             what the film holds: its picture and sound tracks
     GET /ios/mkv/<id>/v.m3u8, a<n>.m3u8                         each one's pieces
     GET /ios/mkv/<id>/v-init.mp4, a<n>-init.mp4                 what AVPlayer reads before the pieces
     GET /ios/mkv/<id>/v<k>.m4s, a<n>-<k>.m4s                    a piece
     GET /ios/mkv/<id>/cues?t=<n>&from=<s>&to=<s>                subtitle track n's lines between two times (as far
                                                                 as the film is read): {cues: [[start, end, text]]}
   Matroska's layout: matroska.org/technical/elements.html. MP4's boxes: ISO/IEC 14496-12 and 14496-15. AC-3 and
   E-AC-3 in MP4: ETSI TS 102 366 Annex F. Written here from those, no library. */
"use strict";
var http = require("http"), https = require("https"), zlib = require("zlib"), URLc = require("url").URL;

var TARGET = 6;                       // seconds a piece lasts at least (each starts on a key picture)
var AHEAD = 3;                        // pieces read ahead of the last one AVPlayer asked for
var KEEP_BYTES = 160 * 1048576;       // what may wait in memory, read ahead
var HEAD_BYTES = 262144;              // the file's head: its tracks, its table of contents
var TRIES = 5;
var log = function (s) { console.log("[mkv] " + s); };
var cur = null, PORT = +process.env.APLTV_LIVE_PORT || 8775;
var ALIGN = 0;                            // a TV: a picture's size given as the decoder has it (setup)
var BASE = "", UA0 = "APL TV (iOS)";      // the pieces' address and the name given when none is asked for (config)

function redact(s) {
    return String(s).replace(/(username|password)=([^&\s"]+)/gi, "$1=***").replace(/\/(live|movie|series|timeshift)\/[^\/\s"]+\/[^\/\s"]+\//gi, "/$1/***/***/");
}

/* ---------- EBML, Matroska's way of writing: an id, a size, then the content ---------- */
var E = { EBML: 0x1A45DFA3, DOCTYPE: 0x4282, SEGMENT: 0x18538067, SEEKHEAD: 0x114D9B74, SEEK: 0x4DBB, SEEKID: 0x53AB,
          SEEKPOS: 0x53AC, INFO: 0x1549A966, SCALE: 0x2AD7B1, DURATION: 0x4489, TRACKS: 0x1654AE6B, ENTRY: 0xAE,
          NUMBER: 0xD7, TYPE: 0x83, ENABLED: 0xB9, DEFAULT: 0x88, FORCED: 0x55AA, DEFDUR: 0x23E383, NAME: 0x536E,
          LANG: 0x22B59C, BCP47: 0x22B59D, CODEC: 0x86, PRIVATE: 0x63A2, VIDEO: 0xE0, PW: 0xB0, PH: 0xBA, DW: 0x54B0,
          DH: 0x54BA, DUNIT: 0x54B2, COLOUR: 0x55B0, MATRIX: 0x55B1, RANGE: 0x55B9, TRANSFER: 0x55BA, PRIMARIES: 0x55BB,
          AUDIO: 0xE1, RATE: 0xB5, OUTRATE: 0x78B5, CHANNELS: 0x9F, ENCODINGS: 0x6D80, ENCODING: 0x6240, ENCTYPE: 0x5033,
          ENCSCOPE: 0x5032, COMPRESSION: 0x5034, COMPALGO: 0x4254, COMPSETTINGS: 0x4255, ENCRYPTION: 0x5035,
          CLUSTER: 0x1F43B675, TIMESTAMP: 0xE7, SIMPLEBLOCK: 0xA3, BLOCKGROUP: 0xA0, BLOCK: 0xA1, BLOCKDUR: 0x9B,
          REFBLOCK: 0xFB, CUES: 0x1C53BB6B, CUEPOINT: 0xBB, CUETIME: 0xB3, CUEPOS: 0xB7, CUETRACK: 0xF7,
          CUECLUSTER: 0xF1, CHAPTERS: 0x1043A770, TAGS: 0x1254C367, ATTACHMENTS: 0x1941A469 };
// what can follow the clusters at the segment's own level: a cluster of unknown size ends there
var TOP = {}; [E.SEEKHEAD, E.INFO, E.TRACKS, E.CLUSTER, E.CUES, E.CHAPTERS, E.TAGS, E.ATTACHMENTS].forEach(function (i) { TOP[i] = 1; });

/* One number at b[p]: { v, next }. A size of all ones is unknown (Infinity). null: the bytes stop first. */
function vint(b, p, n, isId) {
    if (p >= n) return null;
    var first = b[p], len = 1, mask = 0x80;
    while (len <= 8 && !(first & mask)) { mask >>= 1; len++; }
    if (len > 8) return { v: -1, next: p + 1 };
    if (p + len > n) return null;
    var v = isId ? first : first & (mask - 1), ones = (first & (mask - 1)) === mask - 1;
    for (var i = 1; i < len; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 255) ones = false; }
    return { v: !isId && ones ? Infinity : v, next: p + len };
}
/* An element's head at b[p]: { id, at (where its content starts), size }; null: cut short */
function head(b, p, n) {
    var a = vint(b, p, n, true); if (!a) return null;
    if (a.v < 0) return { id: -1, at: p + 1, size: 0 };
    var c = vint(b, a.next, n, false); if (!c) return null;
    return { id: a.v, at: c.next, size: c.v };
}
function walk(b, s, e, fn) {
    var p = s;
    while (p < e) {
        var h = head(b, p, e);
        if (!h || h.id < 0 || h.size === Infinity || h.at + h.size > e) return;
        fn(h.id, h.at, h.at + h.size);
        p = h.at + h.size;
    }
}
function uint(b, s, e) { var v = 0; for (var i = s; i < e; i++) v = v * 256 + b[i]; return v; }
function float(b, s, e) { return e - s === 4 ? b.readFloatBE(s) : e - s === 8 ? b.readDoubleBE(s) : 0; }
function text(b, s, e) { while (e > s && b[e - 1] === 0) e--; return b.toString("utf8", s, e); }

/* ---------- the file's head: its table of contents, its clock, its tracks ---------- */
function parseSeeks(b, s, e, segAt, into) {
    walk(b, s, e, function (id, a, z) {
        if (id !== E.SEEK) return;
        var sid = 0, pos = -1;
        walk(b, a, z, function (i2, a2, z2) { if (i2 === E.SEEKID) sid = uint(b, a2, z2); else if (i2 === E.SEEKPOS) pos = uint(b, a2, z2); });
        if (sid && pos >= 0 && !into[sid]) into[sid] = segAt + pos;
    });
}
function parseInfo(b, s, e) {
    var o = { scale: 1000000, duration: 0 };
    walk(b, s, e, function (id, a, z) {
        if (id === E.SCALE) o.scale = uint(b, a, z) || 1000000;
        else if (id === E.DURATION) o.duration = float(b, a, z);
    });
    return o;
}
function parseTracks(b, s, e) {
    var out = [];
    walk(b, s, e, function (id, a, z) {
        if (id !== E.ENTRY) return;
        var t = { num: 0, type: 0, codec: "", priv: null, defDur: 0, name: "", lang: "eng", bcp47: "", isDefault: 1, forced: 0,
                  enabled: 1, pw: 0, ph: 0, dw: 0, dh: 0, dunit: 0, colour: null, rate: 8000, outRate: 0, ch: 1,
                  strip: null, inflate: false, inflatePriv: false, encrypted: false };
        walk(b, a, z, function (i, s2, e2) {
            switch (i) {
            case E.NUMBER: t.num = uint(b, s2, e2); break;
            case E.TYPE: t.type = uint(b, s2, e2); break;
            case E.ENABLED: t.enabled = uint(b, s2, e2); break;
            case E.DEFAULT: t.isDefault = uint(b, s2, e2); break;
            case E.FORCED: t.forced = uint(b, s2, e2); break;
            case E.DEFDUR: t.defDur = uint(b, s2, e2); break;
            case E.NAME: t.name = text(b, s2, e2); break;
            case E.LANG: t.lang = text(b, s2, e2); break;
            case E.BCP47: t.bcp47 = text(b, s2, e2); break;
            case E.CODEC: t.codec = text(b, s2, e2); break;
            case E.PRIVATE: t.priv = Buffer.from(b.subarray(s2, e2)); break;
            case E.VIDEO:
                walk(b, s2, e2, function (v, s3, e3) {
                    if (v === E.PW) t.pw = uint(b, s3, e3); else if (v === E.PH) t.ph = uint(b, s3, e3);
                    else if (v === E.DW) t.dw = uint(b, s3, e3); else if (v === E.DH) t.dh = uint(b, s3, e3);
                    else if (v === E.DUNIT) t.dunit = uint(b, s3, e3);
                    else if (v === E.COLOUR) {
                        var c = t.colour = { matrix: 2, range: 0, transfer: 2, primaries: 2 };
                        walk(b, s3, e3, function (k, s4, e4) {
                            if (k === E.MATRIX) c.matrix = uint(b, s4, e4); else if (k === E.RANGE) c.range = uint(b, s4, e4);
                            else if (k === E.TRANSFER) c.transfer = uint(b, s4, e4); else if (k === E.PRIMARIES) c.primaries = uint(b, s4, e4);
                        });
                    }
                });
                break;
            case E.AUDIO:
                walk(b, s2, e2, function (v, s3, e3) {
                    if (v === E.RATE) t.rate = float(b, s3, e3) || 8000; else if (v === E.OUTRATE) t.outRate = float(b, s3, e3);
                    else if (v === E.CHANNELS) t.ch = uint(b, s3, e3) || 1;
                });
                break;
            case E.ENCODINGS:
                walk(b, s2, e2, function (v, s3, e3) {
                    if (v !== E.ENCODING) return;
                    var type = 0, scope = 1, algo = -1, settings = null;
                    walk(b, s3, e3, function (k, s4, e4) {
                        if (k === E.ENCTYPE) type = uint(b, s4, e4); else if (k === E.ENCSCOPE) scope = uint(b, s4, e4);
                        else if (k === E.ENCRYPTION) type = 1;
                        else if (k === E.COMPRESSION) {
                            algo = 0;
                            walk(b, s4, e4, function (m, s5, e5) {
                                if (m === E.COMPALGO) algo = uint(b, s5, e5); else if (m === E.COMPSETTINGS) settings = Buffer.from(b.subarray(s5, e5));
                            });
                        }
                    });
                    if (type === 1) { t.encrypted = true; return; }
                    if (algo === 3 && settings && (scope & 1)) t.strip = settings;          // header stripping
                    else if (algo === 0) { if (scope & 1) t.inflate = true; if (scope & 2) t.inflatePriv = true; }
                    else if (algo > 0) t.encrypted = true;                                  // bzlib, lzo: not read here
                });
                break;
            }
        });
        if (t.inflatePriv && t.priv) { try { t.priv = zlib.inflateSync(t.priv); } catch (x) { t.priv = null; } }
        if (t.num) out.push(t);
    });
    return out;
}
function parseCues(b, s, e, segAt) {
    var out = [];
    walk(b, s, e, function (id, a, z) {
        if (id !== E.CUEPOINT) return;
        var time = -1;
        walk(b, a, z, function (i, s2, e2) {
            if (i === E.CUETIME) time = uint(b, s2, e2);
            else if (i === E.CUEPOS) {
                var tr = 0, pos = -1;
                walk(b, s2, e2, function (k, s3, e3) { if (k === E.CUETRACK) tr = uint(b, s3, e3); else if (k === E.CUECLUSTER) pos = uint(b, s3, e3); });
                if (time >= 0 && pos >= 0) out.push({ t: time, track: tr, pos: segAt + pos });
            }
        });
    });
    return out;
}

/* ---------- MP4's boxes ---------- */
function u8(v) { return Buffer.from([v & 255]); }
function u16(v) { var b = Buffer.alloc(2); b.writeUInt16BE(v & 0xFFFF); return b; }
function u32(v) { var b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0); return b; }
function u64(v) { var b = Buffer.alloc(8); b.writeUInt32BE(Math.floor(v / 4294967296) >>> 0, 0); b.writeUInt32BE((v % 4294967296) >>> 0, 4); return b; }
function box(type) {
    var parts = Array.prototype.slice.call(arguments, 1), body = Buffer.concat(parts), h = Buffer.alloc(8);
    h.writeUInt32BE(8 + body.length, 0); h.write(type, 4, 4, "latin1");
    return Buffer.concat([h, body]);
}
function full(type, version, flags) {
    var parts = Array.prototype.slice.call(arguments, 3);
    return box.apply(null, [type, u32(((version & 255) << 24) | (flags & 0xFFFFFF))].concat(parts));
}
var MATRIX = Buffer.concat([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);
function langCode(l) {
    var c = String(l || "und").toLowerCase().replace(/[^a-z]/g, "").slice(0, 3);
    if (c.length !== 3) c = "und";
    return ((c.charCodeAt(0) - 0x60) << 10) | ((c.charCodeAt(1) - 0x60) << 5) | (c.charCodeAt(2) - 0x60);
}
function initSegment(kind, timescale, w, h, entry, lang) {
    var video = kind === "v";
    var tkhd = full("tkhd", 0, 3, u32(0), u32(0), u32(1), u32(0), u32(0), Buffer.alloc(8), u16(0), u16(0), u16(video ? 0 : 0x0100), u16(0),
                    MATRIX, u32(video ? w * 65536 : 0), u32(video ? h * 65536 : 0));
    var mdhd = full("mdhd", 0, 0, u32(0), u32(0), u32(timescale), u32(0), u16(langCode(lang)), u16(0));
    var hdlr = full("hdlr", 0, 0, u32(0), Buffer.from(video ? "vide" : "soun", "latin1"), Buffer.alloc(12), Buffer.from((video ? "VideoHandler" : "SoundHandler") + "\0", "latin1"));
    var mhd = video ? full("vmhd", 0, 1, u16(0), u16(0), u16(0), u16(0)) : full("smhd", 0, 0, u16(0), u16(0));
    var dinf = box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1)));
    var stbl = box("stbl", full("stsd", 0, 0, u32(1), entry), full("stts", 0, 0, u32(0)), full("stsc", 0, 0, u32(0)),
                   full("stsz", 0, 0, u32(0), u32(0)), full("stco", 0, 0, u32(0)));
    var trak = box("trak", tkhd, box("mdia", mdhd, hdlr, box("minf", mhd, dinf, stbl)));
    var mvhd = full("mvhd", 0, 0, u32(0), u32(0), u32(1000), u32(0), u32(0x10000), u16(0x0100), Buffer.alloc(10), MATRIX, Buffer.alloc(24), u32(2));
    var mvex = box("mvex", full("trex", 0, 0, u32(1), u32(1), u32(0), u32(0), u32(0)));
    var ftyp = box("ftyp", Buffer.from("iso5", "latin1"), u32(512), Buffer.from("iso5iso6mp41", "latin1"));
    return Buffer.concat([ftyp, box("moov", mvhd, trak, mvex)]);
}
/* one piece: moof (where each picture or sound is, how long it lasts) then mdat (them) */
function fragment(seq, base, samples, video) {
    var n = samples.length, per = video ? 16 : 8, flags = 0x000001 | 0x000100 | 0x000200 | (video ? 0x000400 | 0x000800 : 0);
    var tr = Buffer.alloc(8 + n * per), size = 0;
    tr.writeUInt32BE(n, 0);
    for (var i = 0; i < n; i++) {
        var s = samples[i], o = 8 + i * per;
        tr.writeUInt32BE(Math.max(0, s.dur) >>> 0, o); tr.writeUInt32BE(s.data.length, o + 4);
        if (video) { tr.writeUInt32BE(s.key ? 0x02000000 : 0x01010000, o + 8); tr.writeInt32BE(s.cto | 0, o + 12); }
        size += s.data.length;
    }
    function build() {
        return box("moof", full("mfhd", 0, 0, u32(seq)),
                   box("traf", full("tfhd", 0, 0x020000, u32(1)), full("tfdt", 1, 0, u64(Math.max(0, base))), full("trun", video ? 1 : 0, flags, tr)));
    }
    var moof = build();
    tr.writeInt32BE(moof.length + 8, 4);           // where the first sample's bytes are, from the moof's start
    moof = build();
    var mh = Buffer.alloc(8); mh.writeUInt32BE(8 + size, 0); mh.write("mdat", 4, 4, "latin1");
    return [moof, mh].concat(samples.map(function (s) { return s.data; }));
}

/* ---------- the codecs: what AVPlayer is told about each track ---------- */
function hex2(v) { return (v < 16 ? "0" : "") + v.toString(16); }
function avcCodec(p) { return p && p.length > 4 ? "avc1." + hex2(p[1]) + hex2(p[2]) + hex2(p[3]) : "avc1.640028"; }
function hevcCodec(p) {
    if (!p || p.length < 13) return "hvc1.1.6.L120.90";
    var space = p[1] >> 6, tier = (p[1] >> 5) & 1, prof = p[1] & 31, compat = p.readUInt32BE(2), rev = 0;
    for (var i = 0; i < 32; i++) if (compat & (1 << i)) rev |= 1 << (31 - i);
    var s = "hvc1." + ["", "A", "B", "C"][space] + prof + "." + (rev >>> 0).toString(16).toUpperCase() + "." + (tier ? "H" : "L") + p[12];
    var cons = [p[6], p[7], p[8], p[9], p[10], p[11]];
    while (cons.length && !cons[cons.length - 1]) cons.pop();
    cons.forEach(function (c) { s += "." + c.toString(16).toUpperCase(); });
    return s;
}
var AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
function ascInfo(asc) {
    if (!asc || asc.length < 2) return null;
    var pos = 0;
    function read(n) { var v = 0; while (n--) { v = v * 2 + ((asc[pos >> 3] >> (7 - (pos & 7))) & 1); pos++; } return v; }
    var aot = read(5); if (aot === 31) aot = 32 + read(6);
    var fi = read(4), rate = fi === 15 ? read(24) : AAC_RATES[fi] || 48000, ch = read(4);
    return { aot: aot, rate: rate, ch: ch };
}
function makeAsc(t) {
    var aot = /MAIN/.test(t.codec) ? 1 : /SSR/.test(t.codec) ? 3 : /LTP/.test(t.codec) ? 4 : 2;
    var fi = AAC_RATES.indexOf(Math.round(t.rate)); if (fi < 0) fi = 3;
    var v = (aot << 11) | (fi << 7) | ((t.ch & 15) << 3);
    return Buffer.from([v >> 8, v & 255]);
}
function descr(tag, body) {
    var n = body.length;
    return Buffer.concat([Buffer.from([tag, 0x80 | ((n >> 21) & 127), 0x80 | ((n >> 14) & 127), 0x80 | ((n >> 7) & 127), n & 127]), body]);
}
function audioEntry(type, ch, rate, extra) {
    return box(type, Buffer.alloc(6), u16(1), Buffer.alloc(8), u16(ch), u16(16), u16(0), u16(0), u32(rate < 65536 ? rate * 65536 : 0), extra);
}
/* AC-3's first frame: what dac3 says */
function bitReader(b, from) {
    var pos = from * 8;
    return function (n) { var v = 0; while (n--) { v = v * 2 + ((b[pos >> 3] >> (7 - (pos & 7))) & 1); pos++; } return v; };
}
function ac3Info(f) {
    if (!f || f.length < 8 || f[0] !== 0x0B || f[1] !== 0x77) return null;
    var r = bitReader(f, 4), fscod = r(2), frmsizecod = r(6), bsid = r(5), bsmod = r(3), acmod = r(3);
    if (bsid > 10) return null;
    if ((acmod & 1) && acmod !== 1) r(2);
    if (acmod & 4) r(2);
    if (acmod === 2) r(2);
    var lfeon = r(1);
    return { fscod: fscod, bsid: bsid, bsmod: bsmod, acmod: acmod, lfeon: lfeon, brc: frmsizecod >> 1, rate: [48000, 44100, 32000][fscod] || 48000 };
}
var EAC3_RATES = [48000, 44100, 32000], EAC3_HALF = [24000, 22050, 16000], BLOCKS = [1, 2, 3, 6];
function eac3Frames(f) {
    var out = [], p = 0;
    while (f && p + 6 <= f.length && f[p] === 0x0B && f[p + 1] === 0x77) {
        var r = bitReader(f, p + 2), strmtyp = r(2), subid = r(3), frmsiz = r(11), fscod = r(2), blk = 3, rate;
        if (fscod === 3) { rate = EAC3_HALF[r(2)] || 24000; } else { blk = r(2); rate = EAC3_RATES[fscod]; }
        var acmod = r(3), lfeon = r(1), bsid = r(5), size = (frmsiz + 1) * 2, chanmap = 0;
        r(5); if (r(1)) r(8);
        if (acmod === 0) { r(5); if (r(1)) r(8); }
        if (strmtyp === 1 && r(1)) chanmap = r(16);
        out.push({ strmtyp: strmtyp, subid: subid, size: size, fscod: fscod === 3 ? 0 : fscod, rate: rate, blocks: BLOCKS[blk],
                   acmod: acmod, lfeon: lfeon, bsid: bsid, chanmap: chanmap });
        if (size < 6) break;
        p += size;
    }
    return out;
}
function dec3(frames) {
    var ind = [], kbps = 0;
    frames.forEach(function (s) {
        kbps += s.size * 8 * s.rate / (s.blocks * 256) / 1000;
        if (s.strmtyp !== 1) ind.push({ s: s, deps: 0, loc: 0 });
        else if (ind.length) {
            var last = ind[ind.length - 1], m = s.chanmap;
            last.deps++;
            // chanmap's places Lc/Rc .. Cvh (5 to 12) and LFE2 (14): dec3's chan_loc, in that order
            [5, 6, 7, 8, 9, 10, 11, 12, 14].forEach(function (place, i) { if ((m >> (15 - place)) & 1) last.loc |= 1 << (8 - i); });
        }
    });
    if (!ind.length) return null;
    var bits = [], push = function (v, n) { for (var i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
    push(Math.min(8191, Math.round(kbps)), 13); push(ind.length - 1, 3);
    ind.forEach(function (x) {
        push(x.s.fscod, 2); push(x.s.bsid, 5); push(0, 1); push(0, 1); push(0, 3); push(x.s.acmod, 3); push(x.s.lfeon, 1); push(0, 3);
        push(x.deps, 4); if (x.deps) push(x.loc, 9); else push(0, 1);
    });
    while (bits.length % 8) bits.push(0);
    var out = Buffer.alloc(bits.length / 8);
    for (var i = 0; i < bits.length; i++) if (bits[i]) out[i >> 3] |= 0x80 >> (i & 7);
    return out;
}

/* ---------- languages: HLS wants a BCP 47 tag ---------- */
var LANG2 = { eng: "en", fre: "fr", fra: "fr", ger: "de", deu: "de", spa: "es", ita: "it", por: "pt", dut: "nl", nld: "nl",
              rus: "ru", jpn: "ja", chi: "zh", zho: "zh", kor: "ko", ara: "ar", pol: "pl", tur: "tr", swe: "sv", nor: "no",
              nob: "nb", dan: "da", fin: "fi", gre: "el", ell: "el", heb: "he", hin: "hi", hun: "hu", cze: "cs", ces: "cs",
              rum: "ro", ron: "ro", bul: "bg", hrv: "hr", srp: "sr", slv: "sl", slo: "sk", slk: "sk", ukr: "uk", tha: "th",
              vie: "vi", ind: "id", may: "ms", msa: "ms", per: "fa", fas: "fa", cat: "ca", baq: "eu", eus: "eu", glg: "gl",
              ice: "is", isl: "is", est: "et", lav: "lv", lit: "lt", alb: "sq", sqi: "sq", bos: "bs", mac: "mk", mkd: "mk",
              tam: "ta", tel: "te", ben: "bn", urd: "ur", fil: "fil", tgl: "tl" };
function langTag(t) {
    if (t.bcp47 && t.bcp47 !== "und") return t.bcp47;
    var l = String(t.lang || "").toLowerCase();
    if (!l || l === "und" || l === "mul" || l === "zxx" || l === "mis") return "";
    return LANG2[l] || l;
}
function q(s) { return String(s).replace(/["\r\n]/g, "'"); }

/* ---------- subtitles: their words, as the page shows them (no styles, no tags) ---------- */
function subText(t, buf) {
    var s = buf.toString("utf8").replace(/\0+$/, "");
    if (/S_TEXT\/(ASS|SSA)|^S_(ASS|SSA)$/.test(t.codec)) {
        var i = 0, c = 0;
        while (c < 8 && i < s.length) { if (s[i] === ",") c++; i++; }
        if (c === 8) s = s.slice(i);
        if (/\{[^}]*\\p[1-9]/.test(s)) return "";                // a drawing, not words
        s = s.replace(/\\[Nn]/g, "\n").replace(/\\h/g, " ");
    }
    s = s.replace(/\r/g, "").replace(/\{[^}]*\}/g, "").replace(/<\/?[a-z][^>]*>/gi, "");
    return s.split("\n").map(function (x) { return x.trim(); }).filter(Boolean).join("\n");
}

/* ---------- one film ---------- */
function Session(id, url, ua) {
    this.id = id; this.url = url; this.ua = ua; this.used = Date.now(); this.closed = false;
    this.total = 0; this.segs = {}; this.subs = {}; this.subsDone = {}; this.waiters = []; this.bytes = 0;
    this.askV = -1; this.askA = -1; this.r = null; this.ticket = null; this.lastClose = 0; this.restartTimer = null; this.readBytes = 0;
}
/* A request to the provider, from byte `from` (to `to`, or the end), redirects followed, tried again a few times:
   a provider that allows one connection may still count the one just closed */
Session.prototype.fetch = function (from, to, cb) {
    var me = this, tries = 0;
    function attempt() {
        if (me.closed) return;
        var wait = Math.max(0, me.lastClose + 150 - Date.now());
        setTimeout(function () {
            if (me.closed) return;
            var ticket = me.ticket = { dead: false, rq: null, res: null };
            request(me.url, me.ua, from, to, ticket, 0, false, function (err, res) {
                if (ticket.dead || me.closed) { if (res) res.destroy(); return; }
                var bad = err ? err.message : res.statusCode >= 400 ? "HTTP " + res.statusCode : "";
                if (!bad && res.statusCode === 206) {
                    var cr = /bytes\s+(\d+)-\d+\/(\d+|\*)/i.exec(res.headers["content-range"] || "");
                    if (cr && +cr[1] !== from) bad = "the provider answered other bytes";
                    else if (cr && cr[2] !== "*") me.total = +cr[2];
                } else if (!bad && res.statusCode === 200 && res.headers["content-length"] && !me.total) me.total = +res.headers["content-length"];
                if (bad) {
                    if (res) res.resume();
                    me.drop(ticket);
                    // (2.4.4) refused before anything was read: twice, then the app asks under other players' names (js/player.js tryNames)
                    if (++tries >= (!me.readBytes && /^HTTP 4(01|03|06|51)$/.test(bad) ? 2 : TRIES) || /^HTTP 4(04|10)$/.test(bad)) { cb(new Error(bad)); return; }
                    log(me.id + ": " + bad + ", again (" + tries + ")");
                    setTimeout(attempt, 700 * tries);
                    return;
                }
                cb(null, res, ticket);
            });
        }, wait);
    }
    attempt();
};
Session.prototype.drop = function (ticket) {
    if (!ticket || ticket.dead) return;
    ticket.dead = true;
    try { if (ticket.res) ticket.res.destroy(); } catch (e) {}
    try { if (ticket.rq) ticket.rq.destroy(); } catch (e) {}
    this.lastClose = Date.now();
    if (this.ticket === ticket) this.ticket = null;
};
/* `len` bytes from `from` (fewer at the file's end): the connection is closed as soon as they are in. A provider that
   gives the whole file for a range starting at 0 is read only as far as needed. */
Session.prototype.read = function (from, len, cb, again) {
    var me = this;
    this.fetch(from, from + len - 1, function (err, res, ticket) {
        if (err) { cb(err); return; }
        var got = [], n = 0, done = false, skip = res.statusCode === 200 ? from : 0, last = Date.now();
        if (skip > 8 * 1048576) { me.drop(ticket); cb(new Error("the provider does not give a file from its middle")); return; }
        function finish() {
            if (done) return; done = true;
            clearInterval(stall);
            me.drop(ticket);
            cb(null, Buffer.concat(got).subarray(0, len));
        }
        /* a provider that answers, then sends nothing (seen on GitHub's Mac, an iPad's film head): after 12 s what came
           is kept, or the bytes are asked again (twice), instead of waiting until the player gives up (40 s) */
        var stall = setInterval(function () {
            if (done || me.closed) { clearInterval(stall); return; }
            if (Date.now() - last < 12000) return;
            if (n) { log(me.id + ": the provider stopped sending, " + n + " bytes kept"); finish(); return; }
            done = true; clearInterval(stall); me.drop(ticket);
            if ((again || 0) < 2) { log(me.id + ": nothing came for 12 s, asked again"); me.read(from, len, cb, (again || 0) + 1); }
            else cb(new Error("the provider sends nothing"));
        }, 1000);
        res.on("data", function (c) {
            last = Date.now();
            if (skip) { if (c.length <= skip) { skip -= c.length; return; } c = c.subarray(skip); skip = 0; }
            got.push(c); n += c.length; me.readBytes += c.length;
            if (n >= len) finish();
        });
        res.on("end", finish);
        // cut short: what came is kept (a table of contents may still be whole in it)
        res.on("error", function (e) { if (done) return; if (n) { finish(); return; } done = true; me.drop(ticket); cb(e); });
    });
};
/* a whole element at `pos` (the index, a table of contents) */
Session.prototype.element = function (pos, cb) {
    var me = this;
    this.read(pos, 65536, function (err, b) {
        if (err) { cb(err); return; }
        var h = head(b, 0, b.length);
        if (!h || h.id < 0 || h.size === Infinity) { cb(new Error("no element at " + pos)); return; }
        if (h.at + h.size <= b.length) { cb(null, h.id, b.subarray(h.at, h.at + h.size)); return; }
        if (h.size > 32 * 1048576) { cb(new Error("element too big")); return; }
        me.read(pos, h.at + h.size, function (e2, b2) {
            if (e2) { cb(e2); return; }
            if (b2.length < h.at + h.size) { cb(new Error("element cut short")); return; }
            cb(null, h.id, b2.subarray(h.at, h.at + h.size));
        });
    });
};

/* The file's head, its index, its tracks: what AVPlayer is given (cb gets live.js's answer) */
Session.prototype.start = function (cb) {
    var me = this;
    this.read(0, HEAD_BYTES, function (err, b) {
        if (err) { cb({ kind: "mkv", error: "head: " + err.message }); return; }
        var h = head(b, 0, b.length);
        if (!h || h.id !== E.EBML) { cb({ kind: "mkv", error: "not Matroska" }); return; }
        var p = h.at + h.size, sg = head(b, p, b.length);
        while (sg && sg.id === 0xEC) { p = sg.at + sg.size; sg = head(b, p, b.length); }
        if (!sg || sg.id !== E.SEGMENT) { cb({ kind: "mkv", error: "no segment" }); return; }
        var segAt = me.segAt = sg.at, seeks = {}, info = null, tracks = null;
        me.firstCluster = 0;
        p = sg.at;
        while (p < b.length) {
            var e = head(b, p, b.length);
            if (!e || e.id < 0 || e.size === Infinity) break;
            var end = e.at + e.size;
            if (e.id === E.CLUSTER) { me.firstCluster = p; break; }
            if (end > b.length) break;
            if (e.id === E.SEEKHEAD) parseSeeks(b, e.at, end, segAt, seeks);
            else if (e.id === E.INFO) info = parseInfo(b, e.at, end);
            else if (e.id === E.TRACKS) tracks = parseTracks(b, e.at, end);
            p = end;
        }
        var steps = [];
        if (!info && seeks[E.INFO]) steps.push(function (next) { me.element(seeks[E.INFO], function (er, id, c) { if (!er && id === E.INFO) info = parseInfo(c, 0, c.length); next(); }); });
        if (!tracks && seeks[E.TRACKS]) steps.push(function (next) { me.element(seeks[E.TRACKS], function (er, id, c) { if (!er && id === E.TRACKS) tracks = parseTracks(c, 0, c.length); next(); }); });
        // a second table of contents (at the file's end): where the index is, when the first does not say
        if (!seeks[E.CUES] && seeks[E.SEEKHEAD]) steps.push(function (next) { me.element(seeks[E.SEEKHEAD], function (er, id, c) { if (!er && id === E.SEEKHEAD) parseSeeks(c, 0, c.length, segAt, seeks); next(); }); });
        var cues = null;
        steps.push(function (next) {
            if (!seeks[E.CUES]) { next(); return; }
            me.cuesAt = seeks[E.CUES];
            me.element(seeks[E.CUES], function (er, id, c) { if (!er && id === E.CUES) cues = parseCues(c, 0, c.length, segAt); else if (er) log(me.id + ": index: " + er.message); next(); });
        });
        (function run() {
            if (me.closed) return;
            var f = steps.shift();
            if (f) { f(run); return; }
            me.setup(info || { scale: 1000000, duration: 0 }, tracks || [], cues, cb);
        })();
    });
};
var VIDEO_NAMES = { "V_MPEG4/ISO/ASP": "MPEG-4", "V_MPEG4/ISO/SP": "MPEG-4", "V_MPEG4/ISO/AP": "MPEG-4", "V_MPEG2": "MPEG-2", "V_MPEG1": "MPEG-1",
                    "V_MS/VFW/FOURCC": "AVI (VfW)", "V_VP8": "VP8", "V_VP9": "VP9", "V_AV1": "AV1", "V_THEORA": "Theora", "V_REAL/RV40": "RealVideo" };
function audioName(c) {
    if (/^A_DTS/.test(c)) return "DTS"; if (/^A_TRUEHD/.test(c)) return "TrueHD"; if (/^A_FLAC/.test(c)) return "FLAC";
    if (/^A_OPUS/.test(c)) return "Opus"; if (/^A_VORBIS/.test(c)) return "Vorbis"; if (/^A_MPEG\/L3/.test(c)) return "MP3";
    if (/^A_MPEG\/L2/.test(c)) return "MP2"; if (/^A_PCM/.test(c)) return "PCM"; if (/^A_ALAC/.test(c)) return "ALAC";
    return c.replace(/^A_/, "");
}
Session.prototype.setup = function (info, tracks, cues, cb) {
    var me = this;
    this.scale = info.scale;
    var tps = 1e9 / info.scale;                                           // the file's ticks per second
    this.tps = tps;
    var vids = tracks.filter(function (t) { return t.type === 1 && t.enabled; });
    if (!vids.length) { cb({ kind: "mkv-novideo", what: "MKV" }); return; }
    var v = vids[0];
    if (v.encrypted) { cb({ kind: "mkv-encrypted", what: "MKV (protected)" }); return; }
    if (v.codec === "V_MPEG4/ISO/AVC" && v.priv) { v.fourcc = "avc1"; v.cc = avcCodec(v.priv); }
    else if (v.codec === "V_MPEGH/ISO/HEVC" && v.priv) { v.fourcc = "hvc1"; v.cc = hevcCodec(v.priv); }
    else { var vn = VIDEO_NAMES[v.codec] || v.codec.replace(/^V_/, ""); cb({ kind: "mkv-video", what: "MKV (" + vn + ")", video: vn }); return; }
    this.v = v;
    v.kind = "v";
    /* (2.4.5, #148) Green Book's 4K: 3836x1916, a picture cut out of 3840x1920 by the video itself. The box says the whole
       one, as the decoder makes it: a few points more, the video's own cut still says what is shown. */
    if (ALIGN && v.pw && v.ph && (v.pw % ALIGN || v.ph % ALIGN)) {
        if (v.dw === v.pw && v.dh === v.ph) v.dw = v.dh = 0;
        v.pw = Math.ceil(v.pw / ALIGN) * ALIGN; v.ph = Math.ceil(v.ph / ALIGN) * ALIGN;
    }
    // (2.4.7, #148) a picture larger than HD, for a TV: made ordinary (above), unless it was asked for as it is
    v.fix = !!(this.ts && this.fix && v.fourcc === "hvc1" && v.pw > 1920);
    v.bare = !!(v.fix && this.bare);
    v.fd90 = v.defDur ? Math.round(v.defDur * 90000 / 1e9) : 0;

    var unsupported = [];
    this.a = [];
    tracks.forEach(function (t) {
        if (t.type !== 2 || !t.enabled) return;
        var ok = !t.encrypted;
        if (ok && /^A_AAC/.test(t.codec)) {
            t.asc = t.priv && t.priv.length >= 2 ? t.priv : makeAsc(t);
            var ai = ascInfo(t.asc) || { aot: 2, rate: t.rate, ch: t.ch };
            t.rate = ai.rate || Math.round(t.rate); t.ch = ai.ch || t.ch;
            t.cc = "mp4a.40." + (ai.aot === 5 || ai.aot === 29 ? ai.aot : 2);
            t.fmt = "aac"; t.per = 1024;
        } else if (ok && /^A_AC3/.test(t.codec)) { t.cc = "ac-3"; t.fmt = "ac3"; t.per = 1536; t.rate = Math.round(t.rate) || 48000; }
        else if (ok && /^A_EAC3/.test(t.codec)) { t.cc = "ec-3"; t.fmt = "eac3"; t.per = 1536; t.rate = Math.round(t.rate) || 48000; }
        else { unsupported.push(audioName(t.codec)); return; }
        t.kind = "a"; t.i = me.a.length;
        me.a.push(t);
    });
    this.s = [];
    tracks.forEach(function (t) {
        if (t.type !== 17 || !t.enabled || t.encrypted) return;
        if (!/^S_TEXT\/(UTF8|ASCII|ASS|SSA|WEBVTT)$|^S_(ASS|SSA)$|^D_WEBVTT/.test(t.codec)) return;
        t.kind = "s"; t.i = me.s.length;
        me.s.push(t);
    });
    this.byNum = {};
    [v].concat(this.a, this.s).forEach(function (t) { me.byNum[t.num] = t; });

    // where the pieces start: the index's key pictures, about TARGET seconds apart
    if (!cues || !cues.length) { cb({ kind: "mkv-noindex", what: "MKV (no index)" }); return; }
    var mine = cues.filter(function (c) { return c.track === v.num; });
    if (!mine.length) mine = cues;
    mine.sort(function (x, y) { return x.t - y.t || x.pos - y.pos; });
    var starts = [0], poss = [this.firstCluster || mine[0].pos], step = TARGET * tps;
    mine.forEach(function (c) {
        if (c.t <= 0) { poss[0] = Math.min(poss[0], c.pos); return; }
        if (c.t - starts[starts.length - 1] >= step) { starts.push(c.t); poss.push(c.pos); }
    });
    var durTicks = info.duration > 0 ? info.duration : mine[mine.length - 1].t + step;
    // a last piece shorter than a second goes with the one before
    if (starts.length > 1 && durTicks - starts[starts.length - 1] < tps) { starts.pop(); poss.pop(); }
    this.starts = starts; this.poss = poss; this.count = starts.length; this.durTicks = durTicks;
    this.durs = starts.map(function (s, k) { return ((k + 1 < starts.length ? starts[k + 1] : durTicks) - s) / tps; });
    var secs = durTicks / tps, total = this.total || 0, peak = 0;
    for (var k = 0; k + 1 < this.count; k++) peak = Math.max(peak, (poss[k + 1] - poss[k]) * 8 / Math.max(0.5, this.durs[k]));
    this.avgBw = total && secs ? Math.round(total * 8 / secs) : 8000000;
    this.peakBw = Math.round(Math.max(peak, this.avgBw) * 1.1);

    // the sound AVPlayer starts with: the file's default among those it reads
    var def = this.a.filter(function (t) { return t.isDefault; })[0] || this.a[0];
    this.a.forEach(function (t) { t.def = t === def; });
    var tag = v.fourcc + " " + v.pw + "x" + v.ph + ", " + this.a.map(function (t) { return t.fmt + (t.lang ? " " + t.lang : ""); }).join(" ") +
              (unsupported.length ? " (left out: " + unsupported.join(" ") + ")" : "") + ", " + this.s.length + " subtitles, " +
              this.count + " pieces, " + Math.round(secs) + " s";
    log(this.id + ": " + redact(this.url) + ": " + tag);
    var o = { kind: "mkv", hls: (BASE || "http://127.0.0.1:" + PORT + "/ios/mkv/") + this.id + "/main.m3u8", video: v.fourcc,
              audio: this.a.map(function (t) { return t.fmt; }).join(",") };
    // the subtitle tracks, for the player's list (their lines: /cues)
    o.subs = this.s.map(function (t, i) { return { lang: langTag(t), name: t.name || (t.forced ? "Forced" : "") || (langTag(t) ? "" : "Subtitles " + (i + 1)), forced: !!t.forced }; });
    if (!this.a.length && unsupported.length) o.noAudio = unsupported.filter(function (x, i, l) { return l.indexOf(x) === i; }).join(", ");
    cb(o);
    // the first piece read at once: AVPlayer asks for it next (and AC-3 needs a first frame for its description)
    this.restart(0);
};

/* ---------- the playlists ---------- */
Session.prototype.master = function () {
    if (this.ts) return this.list("t", "", ".ts");                        // (2.4.7) one list, no choice to make
    var me = this, out = ["#EXTM3U", "#EXT-X-VERSION:7", "#EXT-X-INDEPENDENT-SEGMENTS"], names = {};
    function unique(n, g) { var b = n, k = 2; while (names[g + "|" + n]) n = b + " (" + (k++) + ")"; names[g + "|" + n] = 1; return n; }
    this.a.forEach(function (t, i) {
        var l = langTag(t), n = unique(t.name || t.lang || "Sound " + (i + 1), "a");
        out.push("#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"aud\",NAME=\"" + q(n) + "\"" + (l ? ",LANGUAGE=\"" + q(l) + "\"" : "") +
                 ",DEFAULT=" + (t.def ? "YES" : "NO") + ",AUTOSELECT=YES,CHANNELS=\"" + t.ch + "\",URI=\"a" + i + ".m3u8\"");
    });
    var v = this.v, codecs = [v.cc];
    this.a.forEach(function (t) { if (codecs.indexOf(t.cc) < 0) codecs.push(t.cc); });
    var c = v.colour, range = c && c.transfer === 16 ? ",VIDEO-RANGE=PQ" : c && c.transfer === 18 ? ",VIDEO-RANGE=HLG" : "";
    var fps = v.defDur ? ",FRAME-RATE=" + (1e9 / v.defDur).toFixed(3) : "";
    out.push("#EXT-X-STREAM-INF:BANDWIDTH=" + this.peakBw + ",AVERAGE-BANDWIDTH=" + this.avgBw + ",CODECS=\"" + codecs.join(",") + "\",RESOLUTION=" +
             v.pw + "x" + v.ph + fps + range + (this.a.length ? ",AUDIO=\"aud\"" : "") + ",CLOSED-CAPTIONS=NONE");
    out.push("v.m3u8");
    return out.join("\n") + "\n";
};
Session.prototype.list = function (prefix, init, ext) {
    var td = Math.ceil(Math.max.apply(null, this.durs) + 0.001);
    var out = ["#EXTM3U", "#EXT-X-VERSION:" + (this.ts ? 3 : 7), "#EXT-X-TARGETDURATION:" + td, "#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-PLAYLIST-TYPE:VOD"].concat(this.ts ? [] : ["#EXT-X-INDEPENDENT-SEGMENTS"]);
    if (init) out.push("#EXT-X-MAP:URI=\"" + init + "\"");
    this.durs.forEach(function (d, k) { out.push("#EXTINF:" + d.toFixed(3) + ",", prefix + k + ext); });
    out.push("#EXT-X-ENDLIST");
    return out.join("\n") + "\n";
};

/* ---------- (2.4.7, #148) the same pieces as MPEG-TS ----------
   A Samsung TV that never starts this film in its MKV did not start it in MP4 pieces either (an S95F, Green Book in 4K).
   Its live channels in 4K are HEVC in MPEG-TS, and play: for a TV the pieces are made that way, picture and every sound
   track together, nothing encoded again. Times: 90 kHz; a picture's PTS is TS_ROOM after the file's, so that it never comes
   before its DTS (the B pictures). */
var TS_AT = 126000, TS_ROOM = 36000, TS_PAT = 0, TS_PMT = 0x100, TS_V = 0x101;
var CRC = (function () { var t = []; for (var i = 0; i < 256; i++) { var c = i << 24; for (var k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04C11DB7 : c << 1; t.push(c >>> 0); } return t; })();
function psi(id, ext, body) {
    var len = body.length + 9, b = Buffer.concat([Buffer.from([0, id, 0xB0 | (len >> 8), len & 255, ext >> 8, ext & 255, 0xC1, 0, 0]), body]), c = 0xFFFFFFFF;
    for (var i = 1; i < b.length; i++) c = ((c << 8) ^ CRC[((c >>> 24) ^ b[i]) & 255]) >>> 0;
    return Buffer.concat([b, u32(c)]);
}
function pts33(v, tag) {
    var hi = Math.floor(v / 1073741824) & 7, mid = Math.floor(v / 32768) & 0x7FFF, lo = v & 0x7FFF;
    return Buffer.from([(tag << 4) | (hi << 1) | 1, mid >> 7, ((mid & 127) << 1) | 1, lo >> 7, ((lo & 127) << 1) | 1]);
}
function pes(sid, pts, dts, data) {
    var both = dts !== null && dts !== pts, h = both ? Buffer.concat([pts33(pts, 3), pts33(dts, 1)]) : pts33(pts, 2), n = 3 + h.length + data.length;
    if (sid >= 0xE0 && sid < 0xF0 || n > 65535) n = 0;               // a picture's length is left open
    return Buffer.concat([Buffer.from([0, 0, 1, sid, n >> 8, n & 255, 0x84, both ? 0xC0 : 0x80, h.length]), h, data]);
}
/* one unit (a table, a picture, a few sounds) in packets of 188 bytes; o.pcr and o.key on its first one. o.fill: packets
   added at least, to end the piece on a whole turn of the counter (each piece can then be made on its own) */
function tsPackets(out, cc, pid, data, o) {
    o = o || {};
    var first = o.pcr !== undefined ? 8 : o.key ? 2 : 0, n = data.length <= 184 - first ? 1 : 1 + Math.ceil((data.length - (184 - first)) / 184), at = 0, i;
    if (o.turn) while ((cc[pid] + n) % 16) n++;
    if (out.len + n * 188 > out.buf.length) { var more = Buffer.allocUnsafe(Math.max(out.buf.length * 2, out.len + n * 188)); out.buf.copy(more, 0, 0, out.len); out.buf = more; }
    for (i = 0; i < n; i++) {
        var af = i ? 0 : first, left = data.length - at, take = Math.min(184 - af, n - i === 1 ? left : Math.max(Math.ceil(left / (n - i)), left - (n - i - 1) * 184)), pad = 184 - af - take, p = out.buf, b = out.len;
        out.len += 188;
        p[b] = 0x47; p[b + 1] = (i ? 0 : 0x40) | (pid >> 8); p[b + 2] = pid & 255; p[b + 3] = (af || pad ? 0x30 : 0x10) | (cc[pid] & 15);
        cc[pid]++;
        if (af || pad) {
            p.fill(0xFF, b + 4, b + 188 - take);
            p[b + 4] = af + pad - 1;
            if (p[b + 4] > 0) p[b + 5] = (i === 0 && o.key ? 0x40 : 0) | (i === 0 && o.pcr !== undefined ? 0x10 : 0);
            if (i === 0 && o.pcr !== undefined) { var c = Math.max(0, o.pcr); p.writeUInt32BE(Math.floor(c / 2) >>> 0, b + 6); p[b + 10] = ((c % 2) << 7) | 0x7E; p[b + 11] = 0; }
        }
        data.copy(p, b + 188 - take, at, at + take);
        at += take;
    }
}
/* (2.4.7, #148) What an HEVC film says of itself, made ordinary. The same TV plays another 4K film (3840x1600) and not
   Green Book: 3836x1916 cut out of 3840x1920, "High tier" level 5.0. The cut is taken off (the 4 points it hid are the
   encoder's own repeat of the edge), the tier and the level are the usual ones of a 4K film (Main, 5.1). Only these few
   bits of the VPS and the SPS change: every picture stays as it is. */
function unescaped(n) { var o = [], z = 0; for (var i = 0; i < n.length; i++) { if (z >= 2 && n[i] === 3) { z = 0; continue; } o.push(n[i]); z = n[i] ? 0 : z + 1; } return o; }
function escaped(o) { var r = [], z = 0; for (var i = 0; i < o.length; i++) { if (z >= 2 && o[i] <= 3) { r.push(3); z = 0; } r.push(o[i]); z = o[i] ? 0 : z + 1; } return Buffer.from(r); }
function spsRead(raw) {
    var pos = 16, o = {};                                                          // after the NAL's two bytes
    function u(n) { var v = 0; while (n--) { v = v * 2 + ((raw[pos >> 3] >> (7 - (pos & 7))) & 1); pos++; } return v; }
    function ue() { var z = 0; while (pos < raw.length * 8 && !u(1)) z++; return z ? Math.pow(2, z) - 1 + u(z) : 0; }
    u(4); var sub = u(3); u(1);
    o.ptl = pos >> 3; o.tier = (raw[o.ptl] >> 5) & 1; o.profile = raw[o.ptl] & 31; o.level = raw[o.ptl + 11];
    pos += 96;
    var pr = [], lv = [], i;
    for (i = 0; i < sub; i++) { pr.push(u(1)); lv.push(u(1)); }
    if (sub) for (i = sub; i < 8; i++) u(2);
    for (i = 0; i < sub; i++) { if (pr[i]) pos += 88; if (lv[i]) pos += 8; }
    ue(); o.chroma = ue(); if (o.chroma === 3) u(1);
    o.w = ue(); o.h = ue();
    o.cutAt = pos; o.cut = u(1) ? [ue(), ue(), ue(), ue()] : null; o.cutEnd = pos;      // left, right, top, bottom
    o.bits = 8 + ue(); ue(); ue();
    i = u(1) ? 0 : sub;
    for (; i <= sub; i++) { o.dpb = ue() + 1; o.reorder = ue(); ue(); }
    return o;
}
function ordinary(nal) {
    var type = (nal[0] >> 1) & 63, raw;
    if (type !== 32 && type !== 33) return nal;
    raw = unescaped(nal);
    if (type === 32) { raw[6] &= 0xDF; if (raw[17] >= 150 && raw[17] < 153) raw[17] = 153; return escaped(raw); }
    var s = spsRead(raw), out = raw;
    raw[s.ptl] &= 0xDF; if (raw[s.ptl + 11] >= 150 && raw[s.ptl + 11] < 153) raw[s.ptl + 11] = 153;
    if (s.cut) {
        // the bits before the cut, a 0 (no cut), and the bits after it, up to the end mark (the last 1)
        var last = raw.length * 8 - 1, bits = [], i;
        while (last > 0 && !((raw[last >> 3] >> (7 - (last & 7))) & 1)) last--;
        for (i = 0; i < s.cutAt; i++) bits.push((raw[i >> 3] >> (7 - (i & 7))) & 1);
        bits.push(0);
        for (i = s.cutEnd; i <= last; i++) bits.push((raw[i >> 3] >> (7 - (i & 7))) & 1);
        while (bits.length % 8) bits.push(0);
        out = [];
        for (i = 0; i < bits.length; i += 8) out.push((bits[i] << 7) | (bits[i + 1] << 6) | (bits[i + 2] << 5) | (bits[i + 3] << 4) | (bits[i + 4] << 3) | (bits[i + 5] << 2) | (bits[i + 6] << 1) | bits[i + 7]);
    }
    return escaped(out);
}
var SC = Buffer.from([0, 0, 0, 1]);
/* the parameter sets of the box (avcC, hvcC), as they are written before a key picture */
function paramSets(v) {
    var p = v.priv, out = [], i, k, n, l, at;
    if (v.fourcc === "avc1") {
        at = 5;
        for (k = 0; k < 2; k++) { n = p[at++] & (k ? 255 : 31); for (i = 0; i < n && at + 2 <= p.length; i++) { l = p.readUInt16BE(at); out.push(SC, p.subarray(at + 2, at + 2 + l)); at += 2 + l; } }
        return { size: (p[4] & 3) + 1, sets: Buffer.concat(out) };
    }
    at = 23;
    for (k = 0; k < p[22] && at + 3 <= p.length; k++) { n = p.readUInt16BE(at + 1); at += 3; for (i = 0; i < n && at + 2 <= p.length; i++) { l = p.readUInt16BE(at); var nal = p.subarray(at + 2, at + 2 + l), nt = (nal[0] >> 1) & 63; at += 2 + l; if (nt === 33) v.sps = nal; if (nt === 34) v.pps = nal; if (v.bare && nt > 34) continue; out.push(SC, v.fix ? ordinary(nal) : nal); } }
    return { size: (p[21] & 3) + 1, sets: Buffer.concat(out) };
}
/* (2.4.9, #148) what the first pictures of a film are made of, for the log of one that never starts: each part's kind and size
   ("39/5:24", a note of kind 5; 62 is Dolby Vision's). Nothing of the picture itself. */
function noteParts(v, f, size) {
    if (!v.parts) v.parts = [];
    if (v.parts.length >= 3) return;
    var at = 0, out = [], l, t, s, k;
    while (at + size <= f.length && out.length < 24) {
        l = f.readUIntBE(at, size); at += size;
        if (!l || at + l > f.length) break;
        t = (f[at] >> 1) & 63; s = "";
        if (t === 39 || t === 40) { k = at + 2; s = 0; while (f[k] === 255 && k < at + l) { s += 255; k++; } if (s + f[k] === 5 && !v.enc) v.enc = f.toString("latin1", k + 18, Math.min(at + l, k + 900)).replace(/[^ -~]+/g, " ").replace(/^.{0,12}?(x26[45])/, "$1").trim(); s = "/" + (s + f[k]); }      // (5: the encoder's own settings, x265 writes them)
        out.push(t + s + ":" + l);
        at += l;
    }
    v.parts.push(out.join(" "));
}
function annexB(v, f, key) {
    var ps = v.ps || (v.ps = paramSets(v)), hevc = v.fourcc !== "avc1", out = [Buffer.from(hevc ? [0, 0, 0, 1, 0x46, 1, 0x50] : [0, 0, 0, 1, 9, 0xF0])], at = 0;
    if (hevc) noteParts(v, f, ps.size);
    if (key) out.push(ps.sets);
    while (at + ps.size <= f.length) {
        var l = f.readUIntBE(at, ps.size), type = hevc ? (f[at + ps.size] >> 1) & 63 : f[at + ps.size] & 31;
        at += ps.size;
        if (!l || at + l > f.length) break;
        // (2.4.9, #148) bare: the pictures only, without the notes between them (HDR10+, mastering screen, Dolby Vision)
        if (v.bare && type > 34) { at += l; continue; }
        if (type !== (hevc ? 35 : 9)) out.push(SC, v.fix && (type === 32 || type === 33) ? ordinary(f.subarray(at, at + l)) : f.subarray(at, at + l));        // (its own delimiter: ours is there)
        at += l;
    }
    return Buffer.concat(out);
}
function adts(t, f) {
    var a = t.asc, v = (a[0] << 8) | a[1], aot = v >> 11, fi = (v >> 7) & 15, ch = (v >> 3) & 15, n = f.length + 7;
    var prof = aot === 5 || aot === 29 || aot > 4 ? 1 : aot - 1;                     // HE-AAC: its core, the rest is found in the sound
    if (fi > 12) { fi = AAC_RATES.indexOf(t.rate); if (fi < 0) fi = 3; }
    if (!ch) ch = t.ch === 8 ? 7 : Math.min(7, t.ch);
    return Buffer.concat([Buffer.from([0xFF, 0xF1, (prof << 6) | (fi << 2) | (ch >> 2), ((ch & 3) << 6) | (n >> 11), (n >> 3) & 255, ((n & 7) << 5) | 0x1F, 0xFC]), f]);
}
Session.prototype.tables = function () {
    var v = this.v, es = [], pat = psi(0, 1, Buffer.concat([u16(1), u16(0xE000 | TS_PMT)]));
    function stream(type, pid, desc) { es.push(Buffer.from([type]), u16(0xE000 | pid), u16(0xF000 | desc.length), desc); }
    stream(v.fourcc === "avc1" ? 0x1B : 0x24, TS_V, v.fourcc === "avc1" ? Buffer.alloc(0) : Buffer.from("\x05\x04HEVC", "latin1"));
    this.a.forEach(function (t) {
        var l = langTag(t), d = [], c = String(t.lang || l || "und").toLowerCase().replace(/[^a-z]/g, "").slice(0, 3);
        if (t.fmt !== "aac") d.push(Buffer.from("\x05\x04" + (t.fmt === "ac3" ? "AC-3" : "EAC3"), "latin1"));
        if (c.length === 3 && c !== "und") d.push(Buffer.from("\x0A\x04" + c + "\0", "latin1"));
        stream(t.fmt === "aac" ? 0x0F : t.fmt === "ac3" ? 0x81 : 0x87, TS_V + 1 + t.i, Buffer.concat(d));
    });
    function whole(b) { return b.length % 184 ? Buffer.concat([b, Buffer.alloc(184 - b.length % 184, 0xFF)]) : b; }
    return { pat: whole(pat), pmt: whole(psi(2, 1, Buffer.concat([u16(0xE000 | TS_V), u16(0xF000)].concat(es)))) };
};
Session.prototype.tsPiece = function (k) {
    var me = this, s = this.segs[k], v = this.v, out = { buf: Buffer.allocUnsafe(Math.max(65536, Math.round(s.bytes * 1.08) + 65536)), len: 0 }, cc = {}, tb = this.tb || (this.tb = this.tables()), units = [], d = s.vt.base;
    cc[TS_PAT] = cc[TS_PMT] = cc[TS_V] = 0;
    s.vt.samples.forEach(function (x) {
        var dts = d + TS_AT, pts = Math.max(dts, d + x.cto + TS_AT + TS_ROOM);
        units.push({ at: dts, pid: TS_V, key: x.key, dts: dts, make: function () { return pes(0xE0, pts, dts, annexB(v, x.data, x.key)); } });
        d += x.dur;
    });
    this.a.forEach(function (t) {
        var a = s.at[t.i], pid = TS_V + 1 + t.i, i = 0, at;
        cc[pid] = 0;
        if (!a) return;
        at = a.base;
        while (i < a.samples.length) {
            // a few sounds together (about a tenth of a second)
            var from = i, t0 = at;
            while (i < a.samples.length && (i === from || at - t0 < t.rate / 10)) { at += a.samples[i].dur; i++; }
            (function (list, pts) {
                units.push({ at: pts - TS_ROOM, pid: pid, make: function () {
                    return pes(t.fmt === "aac" ? 0xC0 + t.i : 0xBD, pts, null, Buffer.concat(list.map(function (x) { return t.fmt === "aac" ? adts(t, x.data) : x.data; })));
                } });
            })(a.samples.slice(from, i), Math.round(t0 * 90000 / t.rate) + TS_AT + TS_ROOM);
        }
    });
    units.forEach(function (u, i) { u.i = i; });
    units.sort(function (x, y) { return x.at - y.at || x.i - y.i; });
    var last = {};
    units.forEach(function (u) { last[u.pid] = u; });
    // the tables, sixteen times over the piece (a whole turn of their counters)
    var step = Math.max(1, Math.ceil(units.length / 16)), told = 0;
    function tell() { tsPackets(out, cc, TS_PAT, tb.pat); tsPackets(out, cc, TS_PMT, tb.pmt); told++; }
    units.forEach(function (u, i) {
        if (i % step === 0 && told < 16) tell();
        tsPackets(out, cc, u.pid, u.make(), { pcr: u.pid === TS_V ? u.dts - 63000 : undefined, key: u.key, turn: last[u.pid] === u });
    });
    while (told % 16) tell();
    return [out.buf.slice(0, out.len)];
};

/* ---------- the init segments ---------- */
Session.prototype.videoInit = function () {
    var v = this.v, w = v.pw, h = v.ph, dw = v.dw || w, dh = v.dh || h;
    if (v.dunit === 3 && dw && dh) { dw = Math.round(h * dw / dh); dh = h; }
    var kids = [box(v.fourcc === "avc1" ? "avcC" : "hvcC", v.priv)];
    if (dw && dh && dw * h !== dh * w) {
        var hs = dw * h, vs = dh * w, g = function (a, b) { return b ? g(b, a % b) : a; }, d = g(hs, vs);
        kids.push(box("pasp", u32(hs / d), u32(vs / d)));
    }
    if (v.colour) {
        var c = v.colour;
        kids.push(box("colr", Buffer.from("nclx", "latin1"), u16(c.primaries || 2), u16(c.transfer || 2), u16(c.matrix || 2), u8(c.range === 2 ? 0x80 : 0)));
    }
    var name = Buffer.alloc(32);
    var entry = box(v.fourcc, Buffer.alloc(6), u16(1), u16(0), u16(0), Buffer.alloc(12), u16(w), u16(h), u32(0x480000), u32(0x480000), u32(0), u16(1),
                    name, u16(0x18), u16(0xFFFF), Buffer.concat(kids));
    return initSegment("v", 90000, dw && dh ? Math.round(dw * h / dh) || w : w, h, entry, v.lang);
};
Session.prototype.audioInit = function (t) {
    var extra;
    if (t.fmt === "aac") {
        var dsi = descr(5, t.asc), br = 0;
        var dcd = descr(4, Buffer.concat([u8(0x40), u8(0x15), Buffer.alloc(3), u32(br), u32(br), dsi]));
        extra = full("esds", 0, 0, descr(3, Buffer.concat([u16(0), u8(0), dcd, descr(6, Buffer.from([2]))])));
    } else if (t.fmt === "ac3") {
        var a = ac3Info(t.first) || { fscod: t.rate === 44100 ? 1 : t.rate === 32000 ? 2 : 0, bsid: 8, bsmod: 0,
                                       acmod: t.ch >= 5 ? 7 : t.ch === 1 ? 1 : 2, lfeon: t.ch === 6 || t.ch === 3 ? 1 : 0, brc: 14 };
        var bits = (a.fscod << 22) | (a.bsid << 17) | (a.bsmod << 14) | (a.acmod << 11) | (a.lfeon << 10) | (a.brc << 5);
        extra = box("dac3", Buffer.from([(bits >> 16) & 255, (bits >> 8) & 255, bits & 255]));
    } else {
        var d = dec3(eac3Frames(t.first)) || dec3([{ strmtyp: 0, size: 1536, fscod: 0, rate: 48000, blocks: 6, acmod: t.ch >= 5 ? 7 : 2, lfeon: t.ch === 6 ? 1 : 0, bsid: 16 }]);
        extra = box("dec3", d);
    }
    return initSegment("a", t.rate, 0, 0, audioEntry(t.fmt === "aac" ? "mp4a" : t.fmt === "ac3" ? "ac-3" : "ec-3", t.ch, t.rate, extra), t.lang);
};

/* ---------- reading: one connection, one piece after the other ---------- */
Session.prototype.segOf = function (ts) {
    var lo = 0, hi = this.count - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (this.starts[mid] <= ts) lo = mid; else hi = mid - 1; }
    return lo;
};
Session.prototype.seg = function (k) {
    var s = this.segs[k];
    if (!s) s = this.segs[k] = { n: k, v: [], a: {}, bytes: 0, ready: false };
    return s;
};
Session.prototype.stopReading = function () {
    var r = this.r;
    if (r) { r.dead = true; this.drop(r.ticket); }
    this.r = null;
};
Session.prototype.restart = function (n) {
    if (this.closed) return;
    if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null; }
    this.stopReading();
    // pieces the reader that stops had begun: never finished, dropped (the new one makes them again)
    for (var k in this.segs) if (!this.segs[k].ready) { this.bytes -= this.segs[k].bytes; delete this.segs[k]; }
    for (var j in this.subs) if (!this.subsDone[j]) delete this.subs[j];
    this.askV = this.askA = n;
    var r = this.r = { n0: n, cur: n, firstOpen: n, pos: this.poss[n], parts: [], partsLen: 0, need: 0, skip: 0, inCluster: false,
                       clusterEnd: 0, clusterTs: 0, gotKey: false, vmax: -Infinity, amax: {}, next: {}, paused: false, dead: false,
                       ticket: null, res: null, bytes: 0, lost: 0, lastData: Date.now() };
    log(this.id + ": reading from piece " + n + (n ? " (" + Math.round(this.starts[n] / this.tps) + " s)" : ""));
    this.connect(r);
};
Session.prototype.connect = function (r) {
    var me = this;
    this.fetch(r.pos, null, function (err, res, ticket) {
        if (r.dead) { me.drop(ticket); return; }
        if (err) { log(me.id + ": " + err.message); r.dead = true; r.err = err.message; me.wake(); return; }
        r.ticket = ticket; r.res = res;
        // a provider that gives the whole file whatever is asked: read from its start, the bytes before skipped
        if (res.statusCode === 200 && r.pos > 0) {
            if (r.pos > 64 * 1048576) { log(me.id + ": the provider does not give a film from its middle"); r.dead = true; r.err = "no ranges"; me.drop(ticket); me.wake(); return; }
            r.skip = r.pos; r.pos = 0;
        }
        res.on("data", function (c) {
            if (r.dead) return;
            try { me.feed(r, c); } catch (e) { log(me.id + ": " + (e && e.stack || e).toString().split("\n").slice(0, 3).join(" | ")); me.lost(r, "bad data"); }
        });
        res.on("end", function () { if (!r.dead) me.atEnd(r); });
        res.on("error", function (e) { if (!r.dead) me.lost(r, e.message); });
    });
};
Session.prototype.feed = function (r, c) {
    r.bytes += c.length; this.readBytes += c.length;
    r.lastData = Date.now();
    if (r.skip) {
        if (c.length <= r.skip) { r.skip -= c.length; r.pos += c.length; return; }
        r.pos += r.skip; c = c.subarray(r.skip); r.skip = 0;
    }
    r.parts.push(c); r.partsLen += c.length;
    if (r.partsLen < r.need) return;                       // a block not yet whole
    var b = r.parts.length === 1 ? r.parts[0] : Buffer.concat(r.parts, r.partsLen), n = b.length, p = 0;
    r.parts = []; r.partsLen = 0; r.need = 0;
    while (p < n && !r.dead) {
        if (r.inCluster && r.clusterEnd !== Infinity && r.pos + p >= r.clusterEnd) r.inCluster = false;
        var h = head(b, p, n);
        if (!h) { r.need = (n - p) + 16; break; }
        if (h.id < 0) { this.lost(r, "not Matroska at " + (r.pos + p)); return; }
        if (!r.inCluster) {
            if (h.id === E.CLUSTER) { r.inCluster = true; r.clusterEnd = h.size === Infinity ? Infinity : r.pos + h.at + h.size; r.clusterTs = 0; p = h.at; continue; }
            if (h.id === E.CUES) { r.pos += p; this.atEnd(r, true); return; }      // the index after the last cluster
            if (h.size === Infinity) { this.lost(r, "element of unknown size"); return; }
        } else if (TOP[h.id]) { r.inCluster = false; continue; }                   // a cluster of unknown size ends
        else if (h.size === Infinity) { this.lost(r, "block of unknown size"); return; }
        var end = h.at + h.size;
        var wanted = r.inCluster && (h.id === E.SIMPLEBLOCK || h.id === E.BLOCKGROUP || h.id === E.TIMESTAMP);
        if (!wanted) {
            if (end <= n) { p = end; continue; }
            r.skip = end - n; p = n; break;
        }
        if (h.size > 64 * 1048576) { this.lost(r, "block too big"); return; }
        if (end > n) { r.need = end - p; break; }
        if (h.id === E.TIMESTAMP) r.clusterTs = uint(b, h.at, end);
        else if (h.id === E.SIMPLEBLOCK) this.block(r, b.subarray(h.at, end), true, false, 0);
        else this.group(r, b, h.at, end);
        p = end;
    }
    if (r.dead) return;
    if (p < n) { var rest = b.subarray(p); r.parts = [rest]; r.partsLen = rest.length; }
    r.pos += p;
    this.check(r);
    this.throttle(r);
};
Session.prototype.group = function (r, b, s, e) {
    var blk = null, refd = false, dur = 0;
    walk(b, s, e, function (id, a, z) {
        if (id === E.BLOCK) blk = b.subarray(a, z);
        else if (id === E.REFBLOCK) refd = true;
        else if (id === E.BLOCKDUR) dur = uint(b, a, z);
    });
    if (blk) this.block(r, blk, false, refd, dur);
};
function lace(d, p, flags) {
    var type = (flags >> 1) & 3;
    if (type === 0) return [d.subarray(p)];
    var count = d[p] + 1, sizes = [], i;
    p++;
    if (type === 1) {                                               // Xiph
        for (i = 0; i < count - 1; i++) { var s = 0, c; do { c = d[p++]; s += c; } while (c === 255 && p < d.length); sizes.push(s); }
    } else if (type === 3) {                                        // EBML
        var x = vint(d, p, d.length, false); if (!x) return null;
        sizes.push(x.v); p = x.next;
        for (i = 1; i < count - 1; i++) {
            var y = vint(d, p, d.length, false); if (!y) return null;
            var len = y.next - p, v = y.v === Infinity ? Math.pow(2, 7 * len) - 1 : y.v;
            sizes.push(sizes[i - 1] + v - (Math.pow(2, 7 * len - 1) - 1)); p = y.next;
        }
    } else {                                                        // fixed
        var each = Math.floor((d.length - p) / count);
        for (i = 0; i < count - 1; i++) sizes.push(each);
    }
    var used = 0; sizes.forEach(function (z) { used += z; });
    sizes.push(d.length - p - used);
    var out = [];
    for (i = 0; i < sizes.length; i++) { if (sizes[i] < 0 || p + sizes[i] > d.length) return null; out.push(d.subarray(p, p + sizes[i])); p += sizes[i]; }
    return out;
}
Session.prototype.block = function (r, d, simple, refd, dur) {
    var tn = vint(d, 0, d.length, false);
    if (!tn || d.length < tn.next + 3) return;
    var t = this.byNum[tn.v];
    if (!t) return;
    var o = tn.next, ts = r.clusterTs + d.readInt16BE(o), flags = d[o + 2];
    var frames = lace(d, o + 3, flags);
    if (!frames) return;
    if (t.strip) frames = frames.map(function (f) { return Buffer.concat([t.strip, f]); });
    if (t.inflate) frames = frames.map(function (f) { try { return zlib.inflateSync(f); } catch (e) { return f; } });
    if (t.kind === "v") {
        var key = simple ? (flags & 0x80) !== 0 : !refd;
        for (var i = 0; i < frames.length; i++) this.addVideo(r, ts, key && i === 0, frames[i]);
    } else if (t.kind === "a") {
        var at = ts;
        for (var j = 0; j < frames.length; j++) { var n = this.addAudio(r, t, at, frames[j]); at += n * this.tps / t.rate; }
    } else this.addSub(r, t, ts, dur, frames[0]);
};
Session.prototype.addVideo = function (r, ts, key, f) {
    if (!r.gotKey) {
        // a piece starts on its key picture: what comes before it in the cluster belongs to the piece before
        if (!key || ts < this.starts[r.n0]) return;
        r.gotKey = true;
    } else if (key) {
        while (r.cur + 1 < this.count && ts >= this.starts[r.cur + 1]) r.cur++;
    }
    if (ts > r.vmax) r.vmax = ts;
    var s = this.seg(r.cur);
    if (s.ready) return;
    s.v.push({ pts: ts, key: key, data: f });
    s.bytes += f.length; this.bytes += f.length;
};
Session.prototype.frameSamples = function (t, f) {
    if (t.fmt === "eac3" && f.length > 5 && f[0] === 0x0B && f[1] === 0x77) { var fs = f[4] >> 6; return 256 * (fs === 3 ? 6 : BLOCKS[(f[4] >> 4) & 3]); }
    return t.per;
};
Session.prototype.addAudio = function (r, t, ts, f) {
    var n = this.frameSamples(t, f);
    if (!t.first) {
        t.first = Buffer.from(f);
        if (t.fmt === "ac3") { var a = ac3Info(t.first); if (a) t.rate = a.rate; }
        else if (t.fmt === "eac3") { var e = eac3Frames(t.first); if (e.length) t.rate = e[0].rate; }
        this.wake();
    }
    if (ts < this.starts[r.n0]) return n;
    var k = this.segOf(ts), s = this.seg(k);
    if (ts > (r.amax[t.num] || -Infinity)) r.amax[t.num] = ts;
    if (s.ready) return n;
    (s.a[t.num] = s.a[t.num] || []).push({ ts: ts, data: f, n: n });
    s.bytes += f.length; this.bytes += f.length;
    return n;
};
Session.prototype.addSub = function (r, t, ts, dur, f) {
    if (ts < this.starts[r.n0]) return;
    var k = this.segOf(ts);
    if (this.subsDone[k]) return;
    var words = subText(t, f);
    if (!words) return;
    var len = dur || (t.defDur ? t.defDur / this.scale : 0) || 4 * this.tps;
    var m = this.subs[k] = this.subs[k] || {};
    (m[t.i] = m[t.i] || []).push({ s: ts / this.tps, e: (ts + len) / this.tps, text: words });
};
/* pieces whose picture is over and whose sound has gone past their end: ready for AVPlayer */
Session.prototype.check = function (r) {
    while (r.firstOpen < r.cur) {
        var k = r.firstOpen, s = this.segs[k];
        if (s && !s.ready) {
            var end = this.starts[k + 1], late = r.vmax >= end + 5 * this.tps;
            var ok = this.a.every(function (t) { return late || (r.amax[t.num] !== undefined && r.amax[t.num] >= end); });
            if (!ok) break;
            this.finish(r, k);
        } else if (!this.subsDone[k] && k >= r.n0) this.subsDone[k] = true;
        r.firstOpen++;
    }
};
Session.prototype.finish = function (r, k) {
    var me = this, s = this.seg(k);
    if (s.ready) return;
    s.ready = true;
    // the pictures: in the file's order (decoding), each with its time on screen. Decoding times are the same times
    // sorted, so a B picture can show before the one decoded ahead of it (trun version 1, offsets below zero).
    var f90 = 90000 / this.tps, fr = s.v || [], sorted = fr.map(function (x) { return x.pts; }).sort(function (a, b) { return a - b; });
    var D = sorted.map(function (x) { return Math.round(x * f90); }), fd = this.v.fd90;
    if (!fd) { var diffs = []; for (var i = 1; i < D.length; i++) if (D[i] > D[i - 1]) diffs.push(D[i] - D[i - 1]); diffs.sort(function (a, b) { return a - b; }); fd = diffs.length ? diffs[diffs.length >> 1] : 3750; }
    s.vt = { base: D.length ? D[0] : Math.round(this.starts[k] * f90), samples: fr.map(function (x, i) {
        return { dur: i + 1 < D.length ? Math.max(1, D[i + 1] - D[i]) : fd, data: x.data, key: x.key, cto: Math.round(x.pts * f90) - D[i] };
    }) };
    // the sound: one frame after the other, each as long as its samples, the first at the file's time (or right after
    // the piece before when this reader made it too, so nothing is lost or heard twice between pieces)
    s.at = {};
    this.a.forEach(function (t) {
        var list = s.a[t.num] || [], base = list.length ? Math.round(list[0].ts * t.rate / me.tps) : Math.round(me.starts[k] * t.rate / me.tps);
        var nx = r.next[t.num];
        if (list.length && nx !== undefined && Math.abs(nx - base) <= t.per) base = nx;
        var sum = 0;
        s.at[t.i] = { base: base, samples: list.map(function (x) { sum += x.n; return { dur: x.n, data: x.data }; }) };
        if (list.length) r.next[t.num] = base + sum;
    });
    s.v = null; s.a = null;
    this.subsDone[k] = true;
    this.wake();
};
Session.prototype.atEnd = function (r, sawIndex) {
    var pend = r.parts.length ? r.partsLen : 0, close = sawIndex || !this.total || r.pos + pend >= this.total - 4096;
    if (!close) { this.lost(r, "the provider stopped sending"); return; }
    log(this.id + ": the film is read to its end");
    for (var k = r.firstOpen; k < this.count; k++) {
        var s = this.segs[k];
        if (s && !s.ready) this.finish(r, k);
        else if (!s && k >= r.n0) this.subsDone[k] = true;
    }
    r.firstOpen = this.count; r.cur = this.count;
    r.dead = true; r.eof = true;
    this.drop(r.ticket);
    this.wake();
};
Session.prototype.lost = function (r, why) {
    if (r.dead) return;
    log(this.id + ": reading stopped at piece " + r.cur + ": " + why);
    r.dead = true;
    this.drop(r.ticket);
    // AVPlayer still waits for a piece: read again from the first one not finished
    var me = this, wanted = this.waiters.filter(function (w) { return w.kind !== "init" && !w.gone; });
    if (wanted.length && (r.lost || 0) < 4) {
        var from = r.firstOpen, again = r.lost + 1;
        setTimeout(function () { if (me.r === null || me.r === r) { me.restart(Math.min(from, me.count - 1)); if (me.r) me.r.lost = again; } }, 800 * again);
    } else this.wake();
};
/* AVPlayer has enough ahead: the connection waits (the provider sees a slow reader, not a new connection) */
Session.prototype.throttle = function (r) {
    if (!r.res || r.dead) return;
    var want = Math.max(this.askV, this.askA);
    this.waiters.forEach(function (w) { if (!w.gone && w.n > want && w.n <= r.cur + AHEAD + 1) want = w.n; });
    /* (2.4.7) never while a piece asked for is the one being read: back at the start of a 4K film, the pieces kept from
       before filled the memory allowed, the reader stopped at once, and the player waited a minute for nothing */
    var me = this, waited = this.waiters.some(function (w) { return !w.gone && w.kind !== "init" && w.n >= r.firstOpen && w.n <= r.cur && !(me.segs[w.n] && me.segs[w.n].ready); });
    var stop = !waited && r.cur > want && (r.cur > want + AHEAD || this.bytes > KEEP_BYTES);
    if (stop && !r.paused) { r.paused = true; r.res.pause(); }
    else if (!stop && r.paused) { r.paused = false; r.res.resume(); }
};
Session.prototype.forget = function () {
    var lo = Math.min(this.askV, this.askA) - 2, hi = Math.max(this.askV, this.askA) + AHEAD + 4;
    for (var k in this.segs) {
        var s = this.segs[k];
        if (s.ready && (+k < lo || +k > hi)) { this.bytes -= s.bytes; delete this.segs[k]; }
    }
    // (2.4.7) still too much (4K, after a jump): the pieces farthest from what plays go first
    if (this.bytes > KEEP_BYTES) {
        var me = this, at = Math.max(this.askV, this.askA), from = Math.min(this.askV, this.askA);
        Object.keys(this.segs).map(Number).filter(function (n) { return me.segs[n].ready && (n < from || n > at + AHEAD); })
            .sort(function (x, y) { return Math.abs(y - at) - Math.abs(x - at); })
            .forEach(function (n) { if (me.bytes > KEEP_BYTES) { me.bytes -= me.segs[n].bytes; delete me.segs[n]; } });
    }
};

/* ---------- what AVPlayer asks ---------- */
Session.prototype.ask = function (kind, n, track, req, res) {
    if (kind === "t") this.askV = this.askA = n; else if (kind === "v") this.askV = n; else if (kind === "a") this.askA = n;
    if (kind !== "init") this.forget();
    var w = { kind: kind, n: n, track: track, res: res, t0: Date.now(), gone: false };
    req.on("close", function () { if (!res.writableEnded) w.gone = true; });
    if (kind !== "init") {
        var s = this.segs[n];
        if (!(s && s.ready)) {
            // behind what the reader has finished (a piece let go since, after a seek back), or well ahead of it: read
            // again from there; the piece it is on, or one just after, comes as it is read
            var far = this.far(n);
            if (far && kind !== "a") this.restartSoon(n);
            else if (far) w.restartAt = Date.now() + 1500;      // sound asked first after a seek: its picture comes
        }
    }
    this.waiters.push(w);
    this.wake();
    if (this.r) this.throttle(this.r);
};
/* a subtitle track's lines between two times, as far as the film is read: the player asks every few seconds */
Session.prototype.cues = function (req) {
    var u = new URLc(req.url, "http://127.0.0.1"), t = +u.searchParams.get("t") || 0;
    var from = Math.max(0, +u.searchParams.get("from") || 0), to = Math.max(from, +u.searchParams.get("to") || from + 60);
    var out = [], k0 = Math.max(0, this.segOf(from * this.tps) - 1), k1 = this.segOf(to * this.tps);
    for (var k = k0; k <= k1; k++) {
        ((this.subs[k] || {})[t] || []).forEach(function (c) { if (c.e > from && c.s < to) out.push([+c.s.toFixed(3), +c.e.toFixed(3), c.text]); });
    }
    out.sort(function (a, b) { return a[0] - b[0]; });
    return { cues: out };
};
/* a piece the reader as it is will not make: one it has finished but let go (pieces below firstOpen are ready or
   gone), or one well ahead of it */
Session.prototype.far = function (n) {
    var r = this.r;
    return !r || r.dead || n < r.firstOpen || n > r.cur + 2;
};
Session.prototype.restartSoon = function (n) {
    var me = this;
    this.restartWant = n;
    if (this.restartTimer) return;
    this.restartTimer = setTimeout(function () {
        me.restartTimer = null;
        var k = me.restartWant, s = me.segs[k];
        // the reader got there meanwhile (it was only waiting): no new connection
        if ((s && s.ready) || !me.far(k)) return;
        me.restart(k);
    }, 40);
};
Session.prototype.wake = function () {
    var me = this, now = Date.now(), keep = [];
    this.waiters.forEach(function (w) {
        if (w.gone) return;
        var done = me.answer(w, now);
        if (!done) keep.push(w);
    });
    this.waiters = keep;
};
Session.prototype.answer = function (w, now) {
    var waited = now - w.t0, r = this.r;
    if (w.kind === "init") {
        var t = this.a[w.track];
        if (!t.first && t.fmt !== "aac" && waited < 20000) return false;
        send(w.res, 200, this.audioInit(t), "audio/mp4");
        return true;
    }
    var s = this.segs[w.n];
    if (s && s.ready) {
        this.got++; this.given += s.bytes;
        if (w.kind === "t") sendParts(w.res, this.tsPiece(w.n), "video/mp2t");
        else if (w.kind === "v") sendParts(w.res, fragment(w.n + 1, s.vt.base, s.vt.samples, true), "video/mp4");
        else { var a = s.at[w.track] || { base: 0, samples: [] }; sendParts(w.res, fragment(w.n + 1, a.base, a.samples, false), "audio/mp4"); }
        return true;
    }
    if (w.restartAt && now >= w.restartAt) {
        w.restartAt = 0;
        if (this.far(w.n)) this.restartSoon(w.n);
    }
    if (r && r.dead && r.err && !this.restartTimer) { send(w.res, 502, { error: r.err }); return true; }
    if (waited > 60000) { send(w.res, 504, { error: "piece " + w.n + " not read in time" }); return true; }
    return false;
};
/* what the player asked for, what it was given, and what the film says of its picture (its SPS) */
var last = null;
Session.prototype.told = function () {
    var said = "", parts = "";
    try {
        paramSets(this.v);
        parts = (this.v.parts || []).join(" | ") + (this.v.pps ? " · pps " + this.v.pps.toString("hex").slice(0, 80) : "");
        if (this.v.sps) { var q = spsRead(unescaped(this.v.sps)); said = q.w + "x" + q.h + (q.cut ? " cut " + q.cut.join(",") : "") + ", profile " + q.profile + (q.tier ? " High" : " Main") + " " + q.level / 30 + ", " + q.bits + " bits, " + q.dpb + " pictures kept, " + this.v.sps.toString("hex"); }
    } catch (e) {}
    return { id: this.id, asked: this.asked, got: this.got, bytes: this.given, sps: said, parts: parts, enc: (this.v && this.v.enc) || "" };
};
Session.prototype.close = function () {
    if (this.closed) return;
    if (this.v && this.asked) last = this.told();
    this.closed = true;
    this.stopReading();
    this.drop(this.ticket);
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.waiters.forEach(function (w) { if (!w.gone) try { send(w.res, 404, { error: "closed" }); } catch (e) {} });
    this.waiters = []; this.segs = {}; this.subs = {};
    log(this.id + ": closed (" + Math.round(this.readBytes / 1048576) + " MB read)");
};

/* ---------- a request to the provider ---------- */
function request(target, ua, from, to, ticket, hops, insecure, cb) {
    var u;
    try { u = new URLc(target); } catch (e) { cb(new Error("bad address")); return; }
    var lib = u.protocol === "https:" ? https : http, done = false;
    var headers = { "User-Agent": ua || UA0, "Accept": "*/*", "Connection": "close", "Range": "bytes=" + from + "-" + (to != null ? to : "") };
    var o = { protocol: u.protocol, hostname: u.hostname, port: u.port, path: u.pathname + u.search, rejectUnauthorized: !insecure, headers: headers };
    if (u.username) o.auth = decodeURIComponent(u.username) + ":" + decodeURIComponent(u.password || "");
    var rq = ticket.rq = lib.get(o, function (res) {
        if (done || ticket.dead) { res.destroy(); return; }
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) {
            done = true; clearTimeout(t); res.resume();
            request(new URLc(res.headers.location, target).toString(), ua, from, to, ticket, hops + 1, insecure, cb);
            return;
        }
        done = true; clearTimeout(t);
        ticket.res = res;
        cb(null, res);
    });
    var t = setTimeout(function () { if (done) return; done = true; try { rq.destroy(); } catch (e) {} cb(new Error("timeout")); }, 15000);
    rq.on("error", function (e) {
        if (done) return;
        if (!insecure && u.protocol === "https:" && /CERT|SELF_SIGNED|UNABLE_TO|ERR_TLS|EPROTO|altname/i.test(String(e.code || e.message))) {
            done = true; clearTimeout(t); request(target, ua, from, to, ticket, hops, true, cb); return;
        }
        done = true; clearTimeout(t); cb(e);
    });
}

/* ---------- the answers ---------- */
function send(res, code, body, type) {
    var b = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body), "utf8");
    res.writeHead(code, { "Content-Type": type || "application/json", "Content-Length": b.length, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
    res.end(b);
}
function sendParts(res, parts, type) {
    var n = 0; parts.forEach(function (p) { n += p.length; });
    res.writeHead(200, { "Content-Type": type, "Content-Length": n, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
    parts.forEach(function (p) { res.write(p); });
    res.end();
}
var M3U8 = "application/vnd.apple.mpegurl";
function handle(req, res, path) {
    var m = /^\/(?:ios\/mkv|mk)\/(\w+)\/([\w.-]+)$/.exec(path);
    if (!m) return false;
    var s = cur;
    if (m[2] === "asked" && last && last.id === m[1]) { send(res, 200, last); return true; }
    if (!s || s.id !== m[1] || !s.v) { send(res, 404, { error: "gone" }); return true; }
    var f = m[2], k;
    if (f !== "cues" && f !== "asked") { s.used = Date.now(); if (s.asked.length < 40) s.asked.push(f); }
    if (f === "main.m3u8") send(res, 200, s.master(), M3U8);
    else if (f === "v.m3u8") send(res, 200, s.list("v", "v-init.mp4", ".m4s"), M3U8);
    else if ((k = /^a(\d+)\.m3u8$/.exec(f)) && s.a[+k[1]]) send(res, 200, s.list("a" + k[1] + "-", "a" + k[1] + "-init.mp4", ".m4s"), M3U8);
    else if (f === "v-init.mp4") send(res, 200, s.videoInit(), "video/mp4");
    else if ((k = /^a(\d+)-init\.mp4$/.exec(f)) && s.a[+k[1]]) s.ask("init", 0, +k[1], req, res);
    else if ((k = /^v(\d+)\.m4s$/.exec(f)) && +k[1] < s.count) s.ask("v", +k[1], 0, req, res);
    else if ((k = /^a(\d+)-(\d+)\.m4s$/.exec(f)) && s.a[+k[1]] && +k[2] < s.count) s.ask("a", +k[2], +k[1], req, res);
    else if ((k = /^t(\d+)\.ts$/.exec(f)) && s.ts && +k[1] < s.count) s.ask("t", +k[1], 0, req, res);
    else if (f === "cues") send(res, 200, s.cues(req));
    else if (f === "asked") { send(res, 200, s.told()); return true; }          // (2.4.7, #148) for the log of a film that never starts
    else send(res, 404, { error: "none" });
    return true;
}

/* A film nobody reads for a while (paused, or AVPlayer gone without a close): the provider's connection is let go
   after a minute, what was read ahead after five; the film itself stays known until the player closes it */
setInterval(function () {
    var s = cur;
    if (!s) return;
    s.wake();
    var idle = Date.now() - s.used;
    if (idle > 60000 && s.r && !s.r.dead && !s.waiters.length) { log(s.id + ": not read for a minute, the connection is let go"); s.stopReading(); }
    // a provider that stops sending without closing: its connection given up, opened again where AVPlayer waits
    var r = s.r;
    if (r && !r.dead && !r.paused && r.res && Date.now() - r.lastData > 20000 && s.waiters.some(function (w) { return !w.gone && w.kind !== "init"; })) s.lost(r, "nothing comes for 20 s");
    if (idle > 300000 && s.bytes) { s.segs = {}; s.bytes = 0; }
    if (idle > 6 * 3600000) { s.close(); if (cur === s) cur = null; }
}, 1000).unref();

module.exports = {
    // o.ts: (2.4.7) MPEG-TS pieces (a Samsung TV)
    open: function (url, ua, cb, o) {
        if (cur) { cur.close(); cur = null; }
        var s = cur = new Session(Date.now().toString(36), url, ua);
        s.ts = !!(o && o.ts); s.fix = !!(o && o.fix); s.bare = !!(o && o.bare); s.asked = []; s.got = 0; s.given = 0;
        s.start(function (o) {
            if (cur !== s) { cb({ kind: "mkv", error: "closed" }); return; }
            if (!o.hls) { if (o.error) log(s.id + ": " + redact(url) + ": " + o.error); s.close(); cur = null; }
            cb(o);
        });
    },
    close: function (id) { if (cur && (!id || cur.id === id)) { cur.close(); cur = null; } },        // (id: that film only)
    handle: handle,
    // a TV: its own address, less read ahead (its helper has little memory), its own name
    config: function (o) { if (o.base) BASE = o.base; if (o.ua) UA0 = o.ua; if (o.ahead) AHEAD = o.ahead; if (o.keep) KEEP_BYTES = o.keep; if (o.target) TARGET = o.target; if (o.align) ALIGN = o.align; },
    setLog: function (f) { log = f; },
    _test: { vint: vint, head: head, ac3Info: ac3Info, eac3Frames: eac3Frames, dec3: dec3, hevcCodec: hevcCodec, subText: subText, ordinary: ordinary, spsRead: spsRead, unescaped: unescaped }
};
/* <<< tools/mkv/mkv.js */
return module.exports;
}

/* ---------- (2.4.4) which player's name a server lets in, for a video (js/player.js tryNames) ----------
   Many panels give their lists to anyone and refuse their movies to a player they don't know (an iPhone, report PYK2U8:
   the guide came, every movie answered HTTP 401). The video's first two bytes are asked under each name, one at a time,
   the connection closed as soon as the answer's status is there: { ua, status, tried: [[name, status]] }, ua null when
   all are refused. "" is APL TV's own name. */
function whoAsk(target, ua, hops, insecure, cb) {
    var done = false, rq = null, timer = setTimeout(function () { end(0, "timeout"); }, 9000);
    function end(status, why) { if (done) return; done = true; clearTimeout(timer); try { if (rq) rq.abort(); } catch (e) {} cb(status, why || ""); }
    try {
        rq = (/^https:/i.test(target) ? https : http).get(reqOpts(target, { headers: { "User-Agent": ua || UA, "Accept": "*/*", "Range": "bytes=0-1", "Connection": "close" }, rejectUnauthorized: !insecure }), function (res) {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) {
                var next = res.headers.location;
                if (!/^https?:/i.test(next)) next = new URL(next, target).toString();
                done = true; clearTimeout(timer); res.resume();
                whoAsk(next, ua, hops + 1, insecure, cb);
                return;
            }
            // a page instead of the video: a refusal said politely
            end(res.statusCode < 300 && /text\/html/i.test(res.headers["content-type"] || "") ? 403 : res.statusCode);
        });
        rq.on("error", function (e) {
            if (done) return;
            if (!insecure && /^https:/i.test(target) && TLS_RETRY.test(String(e.code || e.message)) && tlsMayRelax(target)) { done = true; clearTimeout(timer); whoAsk(target, ua, hops, true, cb); return; }
            end(0, e.code || e.message);
        });
    } catch (e) { end(0, e.message); }
}
function who(target, names, cb) {
    var tried = [], i = 0;
    (function next() {
        if (i >= names.length) { cb({ ua: null, status: tried.length ? tried[tried.length - 1][1] : 0, tried: tried }); return; }
        var ua = names[i++];
        whoAsk(target, ua, 0, false, function (status, why) {
            tried.push([ua, status || why]);
            if (status >= 200 && status < 300) { cb({ ua: ua, status: status, tried: tried }); return; }
            // gone, busy or in trouble: another name changes nothing
            if (status && [401, 403, 406, 451].indexOf(status) < 0) { cb({ ua: null, status: status, tried: tried }); return; }
            setTimeout(next, 500);                // an account for one screen: the connection just closed is let go first
        });
    })();
}

/* ---------- (2.4) a Nuvio provider's request (js/nuvio.js) ----------
   A provider is someone else's code: it runs in the app's sandbox, and only its requests come here, as it wrote them
   (its method, its headers, its body, its redirects followed or not, which a page cannot do). The answer goes back
   whole: { status, url, headers, body }. Public addresses only, never the home network, unless the provider's
   repository is itself on it (lan). */
var NV_MAX = 6 * 1024 * 1024;
function nvPrivate(host) {
    var h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
    return !h || h === "localhost" || /\.local$/.test(h) || /^(127|10|0)\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
        /^169\.254\./.test(h) || h === "::1" || h === "::" || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h);
}
/* (2.4) The name alone said nothing: localtest.me or 192-168-1-1.nip.io lead to this screen or the home network, as
   2130706433 (127.0.0.1 in one number) or [::ffff:127.0.0.1] do. Every address the name gives is checked, and the
   request goes to the one checked (a name that answers another address a moment later goes nowhere else). */
function nvV4(s) {
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(s));
    if (!m) return null;
    var b = [+m[1], +m[2], +m[3], +m[4]];
    return b.every(function (x) { return x <= 255; }) ? b : null;
}
// this screen, the home network, the operator's shared space (100.64/10), multicast and the reserved
function nvBadV4(b) {
    var a = b[0], c = b[1];
    return a === 0 || a === 10 || a === 127 || (a === 100 && c >= 64 && c <= 127) || (a === 169 && c === 254) || (a === 172 && c >= 16 && c <= 31) ||
        (a === 192 && c === 168) || (a === 192 && c === 0 && b[2] === 0) || (a === 198 && (c === 18 || c === 19)) || a >= 224;
}
// an IPv6 address as its 8 groups (its IPv4 end too: ::ffff:1.2.3.4), null when it is not one
function nvV6(s) {
    s = String(s).replace(/%.*$/, "");
    var tail = [], m = /^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s);
    if (m) { var v4 = nvV4(m[2]); if (!v4) return null; tail = [(v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]]; s = /::$/.test(m[1]) ? m[1] : m[1].slice(0, -1); }
    var halves = s.split("::");
    if (halves.length > 2) return null;
    function groups(x) { return x ? x.split(":") : []; }
    var a = groups(halves[0]), z = halves.length === 2 ? groups(halves[1]) : [], all;
    if (!a.concat(z).every(function (g) { return /^[0-9a-f]{1,4}$/i.test(g); })) return null;
    var fill = 8 - a.length - z.length - tail.length;
    if (halves.length === 2 ? fill < 1 : fill !== 0) return null;
    all = a.map(function (g) { return parseInt(g, 16); });
    for (var i = 0; i < fill; i++) all.push(0);
    return all.concat(z.map(function (g) { return parseInt(g, 16); }), tail);
}
function nvBadIp(ip) {
    var b = nvV4(ip);
    if (b) return nvBadV4(b);
    var g = nvV6(ip);
    if (!g) return true;                                              // not an address known here: refused
    function v4(x, y) { return nvBadV4([x >> 8, x & 255, y >> 8, y & 255]); }
    if (!g[0] && !g[1] && !g[2] && !g[3] && !g[4]) return g[5] === 0xffff ? v4(g[6], g[7]) : true;    // ::ffff:a.b.c.d, ::1, ::, ::a.b.c.d
    if (g[0] === 0x64 && g[1] === 0xff9b) return g[2] || g[3] || g[4] || g[5] ? true : v4(g[6], g[7]);  // NAT64
    if (g[0] === 0x2002) return v4(g[1], g[2]);                                                        // 6to4
    return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0 || (g[0] & 0xff00) === 0xff00 ||
        (g[0] === 0x2001 && g[1] === 0xdb8) || (g[0] === 0x100 && !g[1] && !g[2] && !g[3]);
}
// the helper's own ports (8765, or the next free one up to 8769): never asked by a provider, wherever
function nvHelperPort(port) { return port >= 8765 && port <= 8769; }
// an IPv4 address written as one number or in hex (2130706433, 0x7f.1): what browsers and most systems read it as
function nvAton(h) {
    var p = String(h).split("."), n = [], i, v;
    if (p.length > 4 || !p.every(function (x) { return /^(0x[0-9a-f]*|\d+)$/i.test(x); })) return "";
    for (i = 0; i < p.length; i++) { v = /^0x/i.test(p[i]) ? parseInt(p[i].slice(2) || "0", 16) : /^0\d/.test(p[i]) ? parseInt(p[i], 8) : parseInt(p[i], 10); if (isNaN(v)) return ""; n.push(v); }
    var last = n.pop(), max = Math.pow(256, 4 - n.length);
    if (n.some(function (x) { return x > 255; }) || last >= max) return "";
    for (i = n.length; i < 3; i++) n.push(0);
    for (i = 3; i >= p.length - 1; i--) { n[i] = last % 256; last = Math.floor(last / 256); }
    return n.join(".");
}
function nvResolve(host, cb) {
    if (require("net").isIP(host)) { cb(null, [host]); return; }
    var n = nvAton(host);
    if (n) { cb(null, [n]); return; }
    require("dns").lookup(host, { all: true }, function (e, list) {
        if (e) { cb(e); return; }
        cb(null, (list || []).map(function (x) { return String(x && x.address || x || ""); }).filter(Boolean));
    });
}
function nvFetch(o, cb, hops) {
    var u = require("url").parse(o.url), host = String(u.hostname || "").toLowerCase().replace(/^\[|\]$/g, ""), https0 = u.protocol === "https:";
    var port = parseInt(u.port, 10) || (https0 ? 443 : 80);
    if (!/^https?:$/.test(u.protocol || "") || !host || nvHelperPort(port) || (!o.lan && nvPrivate(host))) { cb(new Error("address refused")); return; }
    nvResolve(host, function (err, list) {
        if (err) { cb(err); return; }
        // every address of the name: the home network only for a repository that is on it, this screen's helper never
        if (!list.length || (!o.lan && list.some(nvBadIp))) { cb(new Error("address refused")); return; }
        // IPv4 first (as dns.lookup gave them on Node 4), the next one when an address cannot be reached
        list = list.filter(function (a) { return !!nvV4(a); }).concat(ipv4Only ? [] : list.filter(function (a) { return !nvV4(a); }));
        if (!list.length) { cb(new Error("no IPv4 address")); return; }
        nvSend(o, u, host, port, list, 0, cb, hops);
    });
}
function nvSend(o, u, host, port, list, at, cb, hops) {
    var done = false, rq = null, https0 = u.protocol === "https:", ip = list[at], got = false;
    function finish(err, r) { if (done) return; done = true; clearTimeout(timer); cb(err, r); }
    var timer = setTimeout(function () { try { rq.abort(); } catch (e) {} finish(new Error("timeout")); }, o.t);
    var hd = { "User-Agent": UA, "Accept": "*/*", "Accept-Encoding": "gzip, deflate" };
    Object.keys(o.headers).forEach(function (k) { if (!/^x-apl-nv$/i.test(k)) hd[k] = o.headers[k]; });
    if (o.body) hd["Content-Length"] = Buffer.byteLength(o.body);
    // the name the provider asked (its certificate, its site), at the address checked above
    hd.Host = u.host;
    // (2.4) said on every provider's request: the helper refuses any request that carries it (handler, start below)
    hd["X-APL-NV"] = "1";
    try {
        var ro = reqOpts(o.url, { method: o.method, headers: hd });
        ro.hostname = ip; ro.port = port; delete ro.host; delete ro.family;
        if (https0 && !require("net").isIP(host)) ro.servername = host;
        rq = (https0 ? https : http).request(ro, function (res) {
            got = true;
            var st = res.statusCode, loc = res.headers.location;
            if (!o.manual && st >= 300 && st < 400 && loc && hops < 8) {
                res.resume();
                if (done) return;
                done = true; clearTimeout(timer);
                var next = "";
                try { next = new URL(loc, o.url).toString(); } catch (e) {}
                if (!next) { cb(new Error("bad redirect")); return; }
                // a form sent, then sent elsewhere: asked there with GET, as browsers do (the next address checked again)
                var get2 = st === 303 || ((st === 301 || st === 302) && o.method === "POST"), h2 = {};
                Object.keys(o.headers).forEach(function (k) { if (!get2 || !/^content-type$/i.test(k)) h2[k] = o.headers[k]; });
                nvFetch({ url: next, method: get2 ? "GET" : o.method, headers: h2, body: get2 ? "" : o.body, manual: false, t: o.t, lan: o.lan }, cb, hops + 1);
                return;
            }
            var stream = res, enc = String(res.headers["content-encoding"] || ""), chunks = [], size = 0;
            if (/gzip/i.test(enc)) stream = res.pipe(zlib.createGunzip()); else if (/deflate/i.test(enc)) stream = res.pipe(zlib.createInflate());
            stream.on("data", function (c) {
                size += c.length;
                if (size > NV_MAX) { try { rq.abort(); } catch (e) {} finish(new Error("too big")); return; }
                chunks.push(c);
            });
            stream.on("end", function () {
                var h = {};
                Object.keys(res.headers).forEach(function (k) { var v = res.headers[k]; h[k] = Array.isArray(v) ? v.join(", ") : String(v); });
                finish(null, { status: st, url: o.url, headers: h, body: Buffer.concat(chunks).toString("utf8") });
            });
            stream.on("error", function (e) { finish(e); });
        });
        rq.on("error", function (e) {
            if (!got && !done && at + 1 < list.length && /^(ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|EADDRNOTAVAIL|ETIMEDOUT)$/.test(String(e.code || ""))) {
                done = true; clearTimeout(timer);
                nvSend(o, u, host, port, list, at + 1, cb, hops);
                return;
            }
            finish(e);
        });
        if (o.body) rq.write(o.body);
        rq.end();
    } catch (e) { finish(e); }
}

/* ---------- the relay of a Stalker portal's movies (#30) ----------
   Some portals give movie links that only a MAG box may open: the TV's own player was refused (HTTP 403), as the
   server wants a MAG box's name and the portal's cookie, which a TV's player can't send. The app gives the portal's
   headers once (POST /px/hd), then plays http://127.0.0.1:8765/px?h=<id>&u=<link>: the service asks with them, and
   in an HLS playlist every address (the next playlists, the pieces, the keys) comes back through here too. A piece
   or a file is passed on as it comes, its range included (seeking). Local requests only. */
/* Bounded, passive MPEG-TS observation. These are video presentation timestamps, not
   playlist quality labels, audio timestamps, arrival times or TV refresh rates. */
function relayFrameRate(points) {
    if (points.length < 12) return 0;
    points.sort(function (a, b) { return a - b; });
    var gaps = [];
    for (var i = 1; i < points.length; i++) {
        var d = points[i] - points[i - 1];
        if (d > 0) gaps.push(d);
    }
    if (gaps.length < 11) return 0;
    gaps.sort(function (a, b) { return a - b; });
    var mid = gaps[Math.floor(gaps.length / 2)], n = 0, framesTotal = 0, sum = 0, matched = 0;
    if (mid < 750 || mid > 9000) return 0; // 10–120 fps
    // A missing timestamp makes a gap of two or more frames. It is evidence of a
    // gap, not a different frame rate; still require many consecutive one-frame gaps.
    // Some encoders round timestamps to milliseconds: adjacent 60 fps frames
    // alternate 1440 and 1530 ticks even though the rate is stable.
    var tolerance = Math.max(mid * 0.04, 95);
    gaps.forEach(function (d) {
        var frames = Math.round(d / mid);
        if (frames < 1 || frames > 4 || Math.abs(d - mid * frames) > tolerance * frames) return;
        matched++; framesTotal += frames; sum += d;
        if (frames === 1) n++;
    });
    return matched >= gaps.length * 0.9 && n >= 11 && n >= gaps.length * 0.6 ? Math.round(9000000 * framesTotal / sum) / 100 : 0;
}
// Aggregate timing gaps only, never the stream URL or payload.
function relayGapSummary(points) {
    var p = points.slice().sort(function (a, b) { return a - b; }), counts = {}, gaps = [];
    for (var i = 1; i < p.length; i++) {
        var d = p[i] - p[i - 1];
        if (d <= 0) continue;
        d = Math.round(d / 10) * 10;
        counts[d] = (counts[d] || 0) + 1;
    }
    Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 8).forEach(function (k) { gaps.push(k + "x" + counts[k]); });
    return gaps.join(",") || "none";
}
function relayFrameSample(done) {
    var tail = Buffer.alloc ? Buffer.alloc(0) : new Buffer(0), locked = false, seen = 0, points = [], pid = -1, first = -1, last = false;
    function finish() {
        if (last) return;
        last = true;
        tail = null;
        done(relayFrameRate(points), points.length, seen, relayGapSummary(points));
    }
    function push(chunk) {
        if (last) return;
        var left = 12 * 1048576 - seen;
        if (chunk.length > left) chunk = chunk.slice(0, left);
        seen += chunk.length;
        var b = tail.length ? Buffer.concat([tail, chunk]) : chunk, i = 0;
        while (i + 188 <= b.length && points.length < 64) {
            if (!locked) {
                if (i + 376 >= b.length) break;
                if (b[i] !== 0x47 || b[i + 188] !== 0x47 || b[i + 376] !== 0x47) { i++; continue; }
                locked = true;
            } else if (b[i] !== 0x47) { locked = false; i++; continue; }
            var at = i, end = i + 188;
            i = end;
            if ((b[at + 1] & 0xc0) !== 0x40 || (b[at + 3] & 0xd0) !== 0x10) continue;
            var candidate = ((b[at + 1] & 0x1f) << 8) | b[at + 2];
            var p = at + 4;
            if (b[at + 3] & 0x20) {
                // A discontinuity makes the prior clock unsuitable for this sample.
                if (candidate === pid && b[p] && (b[p + 1] & 0x80)) { points = []; first = -1; }
                p += 1 + b[p];
            }
            if (p + 14 > end || b[p] || b[p + 1] || b[p + 2] !== 1 || (b[p + 3] & 0xf0) !== 0xe0 ||
                (b[p + 6] & 0xc0) !== 0x80 || !(b[p + 7] & 0x80) || b[p + 8] < 5) continue;
            if (pid < 0) pid = candidate;
            if (candidate !== pid) continue;
            p += 9;
            var tag = b[p] >> 4;
            if ((tag !== 2 && tag !== 3) || !(b[p] & b[p + 2] & b[p + 4] & 1)) continue;
            var pts = ((b[p] >> 1) & 7) * 1073741824 + b[p + 1] * 4194304 + ((b[p + 2] >> 1) & 127) * 32768 + b[p + 3] * 128 + (b[p + 4] >> 1);
            if (first < 0) first = pts;
            var relative = pts - first;
            if (relative > 4294967296) relative -= 8589934592;
            else if (relative < -4294967296) relative += 8589934592;
            points.push(relative);
        }
        if (points.length >= 64 || seen >= 12 * 1048576 || (!locked && seen >= 64 * 1024)) finish();
        else tail = Buffer.from ? Buffer.from(b.slice(i)) : new Buffer(b.slice(i));
    }
    return { push: push, finish: finish };
}
var relayFps = Object.create(null);
function validFpsId(id) { return typeof id === "string" && /^[a-z0-9]{8,40}$/.test(id); }
function watchRelayFrames(up, id) {
    if (!validFpsId(id)) return;
    if (!relayFps[id] && Object.keys(relayFps).length >= 32) delete relayFps[Object.keys(relayFps)[0]];
    var state = relayFps[id] || (relayFps[id] = { fps: 0, at: 0, active: false, measured: 0, failedLog: 0 });
    if (state.active || Date.now() - state.at < 8000) return;
    state.active = true;
    var sample = null, timer = null, ended = false;
    function close() {
        if (ended) return;
        ended = true; clearTimeout(timer);
        if (sample) sample.finish();
        up.removeListener("end", close); up.removeListener("close", close); up.removeListener("error", close);
        state.active = false;
    }
    function startSample() {
        if (ended) return;
        sample = relayFrameSample(function (fps, count, bytes, gaps) {
            up.removeListener("data", sample.push);
            sample = null; state.at = Date.now();
            if (fps) {
                if (state.fps !== fps) log("relay: estimated stream FPS " + fps + " from MPEG-TS video timestamps");
                state.fps = fps; state.measured = state.at;
            } else if (state.at - state.failedLog >= 60000) {
                state.failedLog = state.at;
                log("relay: FPS sample unavailable (" + count + " video timestamps, " + Math.round(bytes / 1024) + " KB inspected; gaps in 90kHz ticks: " + gaps + ")");
            }
            // Long-running streams must be sampled again: a single early sample can
            // contain a discontinuity, too few timestamps, or just the wrong data.
            if (!ended) timer = setTimeout(startSample, fps ? 30000 : 8000);
        });
        up.on("data", sample.push);
    }
    up.once("end", close); up.once("close", close); up.once("error", close);
    startSample();
}

var pxHeaders = {};
/* The address keeps the file's own name (index.m3u8, 0001.ts): a TV's player knows HLS by it */
function pxName(u) { var n = String(u).split(/[?#]/)[0].split("/").pop().replace(/[^A-Za-z0-9._-]/g, "").slice(-60); return n || "x"; }
function pxPath(u, h, f) { return "/px/f/" + pxName(u) + "?h=" + encodeURIComponent(h) + "&u=" + encodeURIComponent(u) + (validFpsId(f) ? "&f=" + f : ""); }
function pxRewrite(text, base, h, f) {
    return String(text).split(/\r?\n/).map(function (line) {
        var t = line.trim();
        if (!t) return line;
        try {
            if (t.charAt(0) === "#") return line.replace(/URI="([^"]+)"/g, function (m, u) { return 'URI="' + pxPath(new URL(u, base).toString(), h, f) + '"'; });
            return pxPath(new URL(t, base).toString(), h, f);
        } catch (e) { return line; }
    }).join("\n");
}
/* One request with those headers, redirects followed: the answer as it comes, and the address it came from (the
   base of a playlist's relative addresses) */
function pxGet(target, hd, cb, hops, insecure) {
    hops = hops || 0;
    var lib = /^https:/i.test(target) ? https : http, done = false, rq;
    function finish(err, res, url) { if (done) return; done = true; clearTimeout(timer); cb(err, res, url); }
    var timer = setTimeout(function () { try { rq.destroy(); } catch (e) {} finish(new Error("timeout")); }, 30000);
    try {
        var h = { "User-Agent": UA, "Accept": "*/*" };
        Object.keys(hd || {}).forEach(function (k) { h[k] = hd[k]; });
        rq = lib.get(reqOpts(target, { headers: h, rejectUnauthorized: !insecure }), function (res) {
            if (!insecure) tlsVerified(target);
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) {
                res.resume(); done = true; clearTimeout(timer);
                pxGet(new URL(res.headers.location, target).toString(), hd, cb, hops + 1, insecure);
                return;
            }
            finish(null, res, target);
        });
        rq.on("error", function (e) {
            if (noV6Route(e) && !done) { done = true; clearTimeout(timer); useIpv4(e, target); pxGet(target, hd, cb, hops, insecure); return; }
            if (!insecure && !done && /^https:/i.test(target) && TLS_RETRY.test(String(e.code || e.message)) && tlsMayRelax(target)) { done = true; clearTimeout(timer); pxGet(target, hd, cb, hops, true); return; }
            finish(e);
        });
    } catch (e) { finish(e); }
}
function pxServe(req, res, q) {
    if (!isLocal(req) || !/^https?:\/\//i.test(q.u || "")) { send(res, 400, { error: "bad request" }); return; }
    var hd = {}, saved = pxHeaders[q.h] || {};
    Object.keys(saved).forEach(function (k) { hd[k] = saved[k]; });
    /* (2.0) the range as the player asks it, "bytes=0-" too. That one was answered 200 (for ffmpeg on the PC), and
       Samsung's player then refused every portal movie or episode in .mp4 whose index is at its end ("prepare failed
       InvalidAccessError" at once, M8 07/12): it reads that index only when its first answer is a 206 */
    if (req.headers.range) hd.Range = req.headers.range;
    pxGet(q.u, hd, function (err, up, url) {
        if (err) { log("relay failed " + redact(q.u) + ": " + err.message); send(res, 502, { error: err.message }); return; }
        var type = String(up.headers["content-type"] || "");
        var playlist = /mpegurl/i.test(type) || /\.m3u8?(\?|$)/i.test(url.split("#")[0]);
        cors(res);
        if (up.statusCode >= 400) log("relay: HTTP " + up.statusCode + " for " + redact(url).replace(/^(https?:\/\/[^\/]+).*?([^\/?]*)(\?.*)?$/, "$1/.../$2"));
        if (playlist && up.statusCode < 400) {
            var chunks = [];
            up.on("data", function (c) { chunks.push(c); });
            up.on("end", function () {
                var text = Buffer.concat(chunks).toString("utf8");
                // rewritten, so whole: 200 even when the player asked a range of it (206 with another length broke ffmpeg)
                var body = Buffer.from(/^\s*#EXTM3U/.test(text) ? pxRewrite(text, url, q.h, q.f) : text, "utf8");
                res.writeHead(200, { "Content-Type": "application/vnd.apple.mpegurl", "Content-Length": body.length, "Cache-Control": "no-store" });
                res.end(body);
            });
            up.on("error", function () { try { res.end(); } catch (e) {} });
            return;
        }
        /* (2.1.3, #66) a picture (a provider's plain http channel logo the screen refused, js/ui.js) kept by the screen a day:
           drawn again in the guide's rows, it would come through here again each time */
        var out = { "Cache-Control": up.statusCode === 200 && !req.headers.range && /^image\//i.test(type) ? "private, max-age=86400" : "no-store" };
        ["content-type", "content-length", "content-range", "accept-ranges"].forEach(function (k) { if (up.headers[k]) out[k] = up.headers[k]; });
        res.writeHead(up.statusCode, out);
        if (up.statusCode < 300 && !/^image\//i.test(type)) watchRelayFrames(up, q.f);
        up.pipe(res);
        up.on("error", function () { try { res.end(); } catch (e) {} });
        res.on("close", function () { try { up.destroy(); } catch (e) {} });
    });
}

/* ---------- HLS with its sound apart: the best picture only (#54) ----------
   A master playlist whose sound is a separate track (EXT-X-MEDIA TYPE=AUDIO): Samsung's player then keeps its smallest
   picture (RAI 1: 720x408 while saying 5.6 Mb/s; the 1080p alone played in 1080p, without sound). Here the same master
   with only its best picture, its sound tracks kept, every address made whole (the player then asks the server
   itself, nothing passes through here): /hls/best/<name>.m3u8?u=<master>. Local requests only. */
function hlsBest(text, base) {
    var lines = String(text).split(/\r?\n/), head = [], media = [], best = null, bestBw = -1;
    var abs = function (u) { try { return new URL(u, base).toString(); } catch (e) { return u; } };
    for (var i = 0; i < lines.length; i++) {
        var t = lines[i].trim();
        if (!t) continue;
        if (/^#EXT-X-STREAM-INF:/i.test(t)) {
            var j = i + 1;
            while (j < lines.length && (!lines[j].trim() || lines[j].trim().charAt(0) === "#")) j++;
            if (j >= lines.length) break;
            var bw = +((/(?:^|[:,])BANDWIDTH=(\d+)/i.exec(t) || [])[1] || 0);
            if (bw > bestBw) { bestBw = bw; best = [t, abs(lines[j].trim())]; }
            i = j;
        } else if (/^#EXT-X-MEDIA:/i.test(t)) media.push(t.replace(/URI="([^"]+)"/g, function (m, u) { return 'URI="' + abs(u) + '"'; }));
        else if (/^#EXT(M3U|-X-VERSION|-X-INDEPENDENT-SEGMENTS)/i.test(t)) head.push(t);
    }
    if (!best) return null;
    return head.concat(media, best).join("\n") + "\n";
}
/* (2.5, #134) The master asked with the player's own User-Agent: a CDN's session token for the next playlists and the
   pieces (Akamai's hdntl, in RAI's relinker links) is salted with the User-Agent of the master's request, and the
   player asks those itself. Asked with the helper's name, every one of them was refused to Samsung's player
   ("prepare failed InvalidAccessError" after 25 s), and the channel went back to its smallest picture. */
function hlsBestServe(req, res, q) {
    if (!isLocal(req) || !/^https?:\/\//i.test(q.u || "")) { send(res, 400, { error: "bad request" }); return; }
    var hd = {};
    ["user-agent", "x-playback-session-id"].forEach(function (k) { if (req.headers[k]) hd[k === "user-agent" ? "User-Agent" : "X-Playback-Session-Id"] = String(req.headers[k]).slice(0, 500); });
    pxGet(q.u, hd, function (err, up, url) {
        if (err) { log("best picture: " + redact(q.u).replace(/^(https?:\/\/[^\/]+).*$/, "$1") + ": " + err.message); send(res, 502, { error: err.message }); return; }
        if (up.statusCode >= 400) log("best picture: HTTP " + up.statusCode + " for the master of " + redact(url).replace(/^(https?:\/\/[^\/]+).*$/, "$1"));
        var chunks = [];
        up.on("data", function (c) { chunks.push(c); });
        up.on("end", function () {
            var out = up.statusCode < 400 ? hlsBest(Buffer.concat(chunks).toString("utf8"), url) : null;
            if (!out) { send(res, 502, { error: "not a master playlist" }); return; }
            var body = Buffer.from(out, "utf8");
            cors(res);
            res.writeHead(200, { "Content-Type": "application/vnd.apple.mpegurl", "Content-Length": body.length, "Cache-Control": "no-store" });
            res.end(body);
        });
        up.on("error", function () { send(res, 502, { error: "read" }); });
    });
}

/* ---------- (2.4.2, #153) MPEG sound at 44.1 kHz played at 48 kHz, for Samsung TVs that stutter on it ----------
   Some Samsung TVs (an S85H of 2020) stutter on a channel whose sound is MPEG-1 Layer II at 44.1 kHz (384 kb/s), with
   their speakers or Bluetooth, in every app; the same sound at 48 kHz plays well. Samsung's player has no setting for
   it, so the app plays such a channel (MPEG-TS only) through here: /mpa/f/<name>.ts?u=<link>. Everything passes as it
   comes but that sound, decoded here, made 48 kHz and coded again as Layer II (256 kb/s stereo), on its own PID with
   its own times. All our own code, from ISO/IEC 11172-3 (the decoder is the one of the Android app, Mp2Decoder.java).
   Any other sound (48 kHz, AAC, AC-3, MP3) passes untouched. Local requests only. */
var mpa = (function () {
    var BR = [[0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
    var RATE = [[44100, 48000, 32000], [22050, 24000, 16000]];
    // quantization classes (table B.4): steps, bits per granule of 3, bits per code, and their signal to noise (C.5)
    var STEPS = [3, 5, 7, 9, 15, 31, 63, 127, 255, 511, 1023, 2047, 4095, 8191, 16383, 32767, 65535];
    var GBITS = [5, 7, 9, 10, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48];
    var CBITS = [5, 7, 3, 10, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
    var SNR = [7.00, 11.00, 16.00, 20.84, 25.28, 31.59, 37.75, 43.84, 49.89, 55.93, 61.96, 67.98, 74.01, 80.03, 86.05, 92.01, 98.01];
    var ROWS = [[0, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 16], [0, 1, 2, 3, 4, 5, 16], [0, 1, 16],
        [0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [0, 1, 3, 4, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], [0, 1, 3]];
    var NBAL = [4, 4, 3, 2, 4, 3, 4, 2];
    function rows(p) { var t = []; for (var i = 0; i < p.length; i += 2) for (var j = 0; j < p[i]; j++) t.push(p[i + 1]); return t; }
    var TABLES = [rows([3, 0, 8, 1, 12, 2, 4, 3]), rows([3, 0, 8, 1, 12, 2, 7, 3]), rows([2, 4, 6, 5]), rows([2, 4, 10, 5]), rows([4, 6, 7, 5, 19, 7])];
    // the synthesis window D of table B.3 (its first half, in 1/65536); the analysis window is D / 32
    var WH = [0, -1, -1, -1, -1, -1, -1, -2, -2, -2, -2, -3, -3, -4, -4, -5, -5, -6, -7, -7, -8, -9, -10, -11, -13, -14, -16, -17, -19, -21, -24, -26,
        -29, -31, -35, -38, -41, -45, -49, -53, -58, -63, -68, -73, -79, -85, -91, -97, -104, -111, -117, -125, -132, -139, -147, -154, -161, -169, -176, -183, -190, -196, -202, -208,
        213, 218, 222, 225, 227, 228, 228, 227, 224, 221, 215, 208, 200, 189, 177, 163, 146, 127, 106, 83, 57, 29, -2, -36, -72, -111, -153, -197, -244, -294, -347, -401,
        -459, -519, -581, -645, -711, -779, -848, -919, -991, -1064, -1137, -1210, -1283, -1356, -1428, -1498, -1567, -1634, -1698, -1759, -1817, -1870, -1919, -1962, -2001, -2032, -2057, -2075, -2085, -2087, -2080, -2063,
        2037, 2000, 1952, 1893, 1822, 1739, 1644, 1535, 1414, 1280, 1131, 970, 794, 605, 402, 185, -45, -288, -545, -814, -1095, -1388, -1692, -2006, -2330, -2663, -3004, -3351, -3705, -4063, -4425, -4788,
        -5153, -5517, -5879, -6237, -6589, -6935, -7271, -7597, -7910, -8209, -8491, -8755, -8998, -9219, -9416, -9585, -9727, -9838, -9916, -9959, -9966, -9935, -9863, -9750, -9592, -9389, -9139, -8840, -8492, -8092, -7640, -7134,
        6574, 5959, 5288, 4561, 3776, 2935, 2037, 1082, 70, -998, -2122, -3300, -4533, -5818, -7154, -8540, -9975, -11455, -12980, -14548, -16155, -17799, -19478, -21189, -22929, -24694, -26482, -28289, -30112, -31947, -33791, -35640,
        -37489, -39336, -41176, -43006, -44821, -46617, -48390, -50137, -51853, -53534, -55178, -56778, -58333, -59838, -61289, -62684, -64019, -65290, -66494, -67629, -68692, -69679, -70590, -71420, -72169, -72835, -73415, -73908, -74313, -74630, -74856, -74992,
        75038];
    var D = new Float64Array(512), C = new Float64Array(512), SCALE = new Float64Array(64), DCTF = [], i, n;
    for (i = 0; i <= 256; i++) { D[i] = WH[i] / 65536; if (i > 0 && i < 256) D[512 - i] = (i & 63) === 0 ? D[i] : -D[i]; }
    for (i = 0; i < 512; i++) C[i] = D[i] / 32;
    for (i = 0; i < 64; i++) SCALE[i] = Math.pow(2, 1 - i / 3);
    for (n = 2; n <= 32; n <<= 1) { var f = new Float64Array(n / 2); for (i = 0; i < n / 2; i++) f[i] = 0.5 / Math.cos((2 * i + 1) * Math.PI / (2 * n)); DCTF[n] = f; }

    /* A Layer II frame's length from its 4-byte header at b[o] (padding included), -1 when it is not one */
    function frameLen(b, o) {
        if (b[o] !== 0xFF || (b[o + 1] & 0xE0) !== 0xE0) return -1;
        var ver = (b[o + 1] >> 3) & 3, h2 = b[o + 2];
        if (ver < 2 || ((b[o + 1] >> 1) & 3) !== 2) return -1;
        var br = h2 >> 4, sr = (h2 >> 2) & 3;
        if (br === 0 || br === 15 || sr === 3) return -1;
        var lsf = ver === 3 ? 0 : 1;
        return Math.floor(144000 * BR[lsf][br] / RATE[lsf][sr]) + ((h2 >> 1) & 1);
    }
    function rateOf(b, o) { return RATE[((b[o + 1] >> 3) & 1) ^ 1][(b[o + 2] >> 2) & 3]; }

    /* In-place unnormalized DCT-II of x[xo..xo+n-1] (Lee), t is scratch: the decoder's matrixing */
    function dct(x, xo, t, to, n) {
        if (n === 1) return;
        var h = n >> 1, f = DCTF[n], k;
        for (k = 0; k < h; k++) { var p = x[xo + k], q = x[xo + n - 1 - k]; t[to + k] = p + q; t[to + h + k] = (p - q) * f[k]; }
        dct(t, to, x, xo, h);
        dct(t, to + h, x, xo + h, h);
        for (k = 0; k < h - 1; k++) { x[xo + 2 * k] = t[to + k]; x[xo + 2 * k + 1] = t[to + h + k] + t[to + h + k + 1]; }
        x[xo + n - 2] = t[to + h - 1];
        x[xo + n - 1] = t[to + n - 1];
    }

    /* Its transpose, an unnormalized DCT-III in place: X[i] = sum x[k] cos(pi k (2i+1) / 2n), the encoder's matrixing.
       Lee's steps backwards, each one transposed */
    function dct3(x, xo, t, to, n) {
        if (n === 1) return;
        var h = n >> 1, f = DCTF[n], k;
        t[to] = x[xo]; t[to + h] = x[xo + 1];
        for (k = 1; k < h; k++) { t[to + k] = x[xo + 2 * k]; t[to + h + k] = x[xo + 2 * k + 1] + x[xo + 2 * k - 1]; }
        dct3(t, to, x, xo, h);
        dct3(t, to + h, x, xo + h, h);
        for (k = 0; k < h; k++) { var e = t[to + k], o = t[to + h + k] * f[k]; x[xo + k] = e + o; x[xo + n - 1 - k] = e - o; }
    }

    /* ---- The decoder: one frame in, 1152 samples per channel out (-1..1) ---- */
    function Dec() {
        this.v = [new Float64Array(1024), new Float64Array(1024)]; this.vo = [0, 0];
        this.alloc = [new Int32Array(32), new Int32Array(32)]; this.scfsi = [new Int32Array(32), new Int32Array(32)];
        this.fac = [new Float64Array(96), new Float64Array(96)]; this.sb = [new Float64Array(96), new Float64Array(96)];
        this.tmp = new Float64Array(32); this.acc = new Float64Array(32); this.buf = null; this.pos = 0; this.nch = 0;
    }
    Dec.prototype.bits = function (n) {
        var b = this.buf, p = this.pos >>> 3, w = ((b[p] << 16) | (b[p + 1] << 8) | b[p + 2]) >>> 0;
        var r = (w >>> (24 - (this.pos & 7) - n)) & ((1 << n) - 1);
        this.pos += n;
        return r;
    };
    // out: [left, right] Float64Arrays, 1152 samples written at oo; returns the channels, -1 when broken
    Dec.prototype.frame = function (b, o, flen, out, oo) {
        var h1 = b[o + 1], h2 = b[o + 2], h3 = b[o + 3], lsf = ((h1 >> 3) & 1) ^ 1, crc = (h1 & 1) === 0;
        var rate = RATE[lsf][(h2 >> 2) & 3], kbps = BR[lsf][h2 >> 4], mode = h3 >> 6, nch = mode === 3 ? 1 : 2;
        var table;
        if (lsf === 1) table = TABLES[4];
        else {
            var per = kbps / nch;
            if ((per >= 56 && per <= 80) || (rate === 48000 && per >= 56)) table = TABLES[0];
            else if (rate !== 48000 && per >= 96) table = TABLES[1];
            else if (rate !== 32000 && per <= 48) table = TABLES[2];
            else table = TABLES[3];
        }
        var sbl = table.length, bound = mode === 1 ? Math.min(((h3 >> 4) & 3) * 4 + 4, sbl) : sbl, s, ch, c, k;
        if (nch === 2 && this.nch === 1) { this.v[1].fill ? this.v[1].fill(0) : zero(this.v[1]); this.vo[1] = 0; }
        // the frame and a few zero bytes after it: reading past a short frame stays in the copy
        if (!this.buf || this.buf.length < flen + 8) this.buf = new Uint8Array(flen + 264);
        for (k = 0; k < flen; k++) this.buf[k] = b[o + k];
        for (k = flen; k < flen + 8; k++) this.buf[k] = 0;
        this.pos = crc ? 48 : 32;
        var alloc = this.alloc, scfsi = this.scfsi, fac = this.fac;
        for (s = 0; s < sbl; s++) {
            var row = table[s], nb = NBAL[row], cl = ROWS[row];
            if (s < bound) { for (ch = 0; ch < nch; ch++) { c = this.bits(nb); alloc[ch][s] = c === 0 ? 0 : cl[c - 1] + 1; } }
            else { c = this.bits(nb); alloc[0][s] = alloc[1][s] = c === 0 ? 0 : cl[c - 1] + 1; }
        }
        for (s = 0; s < sbl; s++) for (ch = 0; ch < nch; ch++) if (alloc[ch][s]) scfsi[ch][s] = this.bits(2);
        for (s = 0; s < sbl; s++) for (ch = 0; ch < nch; ch++) {
            c = alloc[ch][s];
            if (!c) continue;
            var qm = 2 / STEPS[c - 1], f0, f1, f2;
            switch (scfsi[ch][s]) {
                case 0: f0 = SCALE[this.bits(6)]; f1 = SCALE[this.bits(6)]; f2 = SCALE[this.bits(6)]; break;
                case 1: f0 = f1 = SCALE[this.bits(6)]; f2 = SCALE[this.bits(6)]; break;
                case 2: f0 = f1 = f2 = SCALE[this.bits(6)]; break;
                default: f0 = SCALE[this.bits(6)]; f1 = f2 = SCALE[this.bits(6)]; break;
            }
            fac[ch][s] = f0 * qm; fac[ch][32 + s] = f1 * qm; fac[ch][64 + s] = f2 * qm;
        }
        var need = this.pos;
        for (s = 0; s < sbl; s++) {
            if (alloc[0][s]) need += 12 * GBITS[alloc[0][s] - 1];
            if (nch === 2 && s < bound && alloc[1][s]) need += 12 * GBITS[alloc[1][s] - 1];
        }
        if (need > flen * 8) return -1;
        var sb = this.sb;
        for (var gr = 0; gr < 12; gr++) {
            var part = (gr >> 2) * 32;
            for (s = 0; s < sbl; s++) {
                var chans = s < bound ? nch : 1;
                for (ch = 0; ch < chans; ch++) {
                    c = alloc[ch][s];
                    var x = sb[ch];
                    if (!c) {
                        x[s] = x[32 + s] = x[64 + s] = 0;
                        if (chans < nch) sb[1][s] = sb[1][32 + s] = sb[1][64 + s] = 0;
                        continue;
                    }
                    c--;
                    var v0, v1, v2, st = STEPS[c];
                    if (c === 0 || c === 1 || c === 3) { var w = this.bits(CBITS[c]); v0 = w % st; w = (w - v0) / st; v1 = w % st; v2 = (w - v1) / st; }
                    else { var nb2 = CBITS[c]; v0 = this.bits(nb2); v1 = this.bits(nb2); v2 = this.bits(nb2); }
                    var off = (st - 1) / 2, d0 = v0 - off, d1 = v1 - off, d2 = v2 - off, fc = fac[ch][part + s];
                    x[s] = d0 * fc; x[32 + s] = d1 * fc; x[64 + s] = d2 * fc;
                    if (chans < nch) { var g = fac[1][part + s], y = sb[1]; y[s] = d0 * g; y[32 + s] = d1 * g; y[64 + s] = d2 * g; }
                }
            }
            for (ch = 0; ch < nch; ch++) {
                var xx = sb[ch];
                for (s = sbl; s < 32; s++) xx[s] = xx[32 + s] = xx[64 + s] = 0;
                for (var slot = 0; slot < 3; slot++) this.synth(ch, xx, slot * 32, out[ch], oo + (gr * 3 + slot) * 32);
            }
        }
        this.nch = nch;
        return nch;
    };
    Dec.prototype.synth = function (ch, x, xo, out, oo) {
        dct(x, xo, this.tmp, 0, 32);
        var vb = this.v[ch], vo = (this.vo[ch] - 64) & 1023, i, j;
        this.vo[ch] = vo;
        for (i = 0; i < 16; i++) vb[vo + i] = x[xo + 16 + i];
        vb[vo + 16] = 0;
        for (i = 17; i < 48; i++) vb[vo + i] = -x[xo + 48 - i];
        for (i = 48; i < 64; i++) vb[vo + i] = -x[xo + i - 48];
        var acc = this.acc;
        for (j = 0; j < 32; j++) acc[j] = 0;
        for (i = 0; i < 8; i++) {
            var b1 = (vo + 128 * i) & 1023, b2 = (vo + 128 * i + 96) & 1023, d1 = 64 * i, d2 = d1 + 32;
            for (j = 0; j < 32; j++) acc[j] += vb[b1 + j] * D[d1 + j] + vb[b2 + j] * D[d2 + j];
        }
        for (j = 0; j < 32; j++) out[oo + j] = acc[j];
    };
    function zero(a) { for (var i = 0; i < a.length; i++) a[i] = 0; }

    /* ---- 44.1 to 48 kHz: a polyphase windowed sinc (160 up, 147 down, 32 taps a phase, Kaiser) ---- */
    var RS_L = 160, RS_M = 147, RS_K = 32, RS_H = null;
    function bessel0(x) { var s = 1, t = 1; for (var k = 1; k < 30; k++) { t *= (x / (2 * k)) * (x / (2 * k)); s += t; } return s; }
    function rsTable() {
        if (RS_H) return RS_H;
        var N = RS_L * RS_K, fc = 21500 / (RS_L * 44100), beta = 8, i0b = bessel0(beta), h = new Float64Array(N), p, k;
        for (var m = 0; m < N; m++) {
            var t = m - (N - 1) / 2, r = 2 * t / (N - 1), sinc = t === 0 ? 1 : Math.sin(2 * Math.PI * fc * t) / (2 * Math.PI * fc * t);
            h[m] = 2 * fc * sinc * bessel0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / i0b;
        }
        RS_H = new Float64Array(N);
        for (p = 0; p < RS_L; p++) {
            var sum = 0;
            for (k = 0; k < RS_K; k++) sum += h[p + k * RS_L];
            for (k = 0; k < RS_K; k++) RS_H[p * RS_K + k] = h[p + k * RS_L] / sum;      // each phase passes a constant as it is
        }
        return RS_H;
    }
    var RS_DELAY = (RS_L * RS_K - 1) / 2 / RS_L;                                       // in input samples
    function Rs() { this.h = rsTable(); this.x = [new Float64Array(RS_K - 1 + 1152), new Float64Array(RS_K - 1 + 1152)]; this.base = -(RS_K - 1); this.n = 0; }
    // 1152 input samples per channel in, the output samples appended to out ([l, r], from oo): their count
    Rs.prototype.run = function (inp, nch, out, oo) {
        var H = this.h, K = RS_K, ch, k, got = 0, last = this.base + K - 1 + 1152 - 1;    // the newest input sample's index
        for (ch = 0; ch < nch; ch++) this.x[ch].set(inp[ch].subarray(0, 1152), K - 1);
        for (ch = 0; ch < nch; ch++) {
            var x = this.x[ch], y = out[ch], u = this.n * RS_M, i0 = Math.floor(u / RS_L), p = u - i0 * RS_L, at = i0 - this.base, end = last - this.base;
            got = 0;
            while (at <= end) {
                var a = 0, hp = p * K;
                for (k = 0; k < K; k++) a += H[hp + k] * x[at - k];
                y[oo + got] = a;
                got++;
                p += RS_M;                                                               // 147 < 160: one input sample further at most
                if (p >= RS_L) { p -= RS_L; at++; }
            }
        }
        this.n += got;
        for (ch = 0; ch < nch; ch++) this.x[ch].copyWithin ? this.x[ch].copyWithin(0, 1152) : move(this.x[ch], 1152, K - 1);
        this.base += 1152;
        return got;
    };
    function move(a, from, n) { for (var i = 0; i < n; i++) a[i] = a[from + i]; }

    /* ---- The encoder: MPEG-1 Layer II at 48 kHz, 1152 samples per channel in, one frame out ---- */
    var ENC_TABLE = TABLES[0], ENC_SBL = 27;                                          // table B.2a: 48 kHz, 56 kb/s a channel and up
    var ATH = new Float64Array(32);                                                    // the threshold in quiet, in dB under full scale
    for (i = 0; i < 32; i++) {
        var fk = (i + 0.5) * 0.75;
        ATH[i] = 3.64 * Math.pow(fk, -0.8) - 6.5 * Math.exp(-0.6 * (fk - 3.3) * (fk - 3.3)) + 0.001 * Math.pow(fk, 4) - 96;
    }
    function Enc(nch) {
        this.nch = nch; this.kbps = nch === 2 ? 256 : 192; this.bytes = 144000 * this.kbps / 48000;
        this.hist = [new Float64Array(480 + 1152), new Float64Array(480 + 1152)];       // 480 samples before the frame's
        this.s = [new Float64Array(36 * 32), new Float64Array(36 * 32)];
        this.sf = [new Int32Array(96), new Int32Array(96)]; this.scfsi = [new Int32Array(32), new Int32Array(32)];
        this.idx = [new Int32Array(32), new Int32Array(32)]; this.lvl = [new Float64Array(32), new Float64Array(32)];
        this.mask = [new Float64Array(32), new Float64Array(32)];
        this.y = new Float64Array(64); this.bb = new Float64Array(32); this.t3 = new Float64Array(32);
        this.nm = new Float64Array(64); this.co = new Float64Array(64);
        for (var k = 0; k < 64; k++) { this.nm[k] = -1e9; this.co[k] = 1e9; }      // the subbands past 27: never
        this.out = null; this.bp = 0;
    }
    Enc.prototype.analyse = function (ch) {
        var h = this.hist[ch], S = this.s[ch], y = this.y, bb = this.bb, t, k, j, i2;
        for (t = 0; t < 36; t++) {
            var newest = 480 + t * 32 + 31;                                             // X[0], the newest of the 512
            for (k = 0; k < 64; k++) {
                var a = 0;
                for (j = 0; j < 8; j++) a += C[k + 64 * j] * h[newest - k - 64 * j];
                y[k] = a;
            }
            bb[0] = y[16];
            for (k = 1; k <= 16; k++) bb[k] = y[16 + k] + y[16 - k];
            for (k = 17; k < 32; k++) bb[k] = y[16 + k] - y[80 - k];
            dct3(bb, 0, this.t3, 0, 32);
            for (i2 = 0; i2 < 32; i2++) S[t * 32 + i2] = bb[i2];
        }
        if (h.copyWithin) h.copyWithin(0, 1152); else move(h, 1152, 480);
    };
    Enc.prototype.put = function (v, n) {
        var o = this.out, bp = this.bp;
        while (n > 0) {
            var byte = bp >> 3, room = 8 - (bp & 7), take = n < room ? n : room;
            o[byte] |= ((v >>> (n - take)) & ((1 << take) - 1)) << (room - take);
            n -= take; bp += take;
        }
        this.bp = bp;
    };
    var NSF = [3, 2, 1, 2];                                                            // scalefactors sent for each scfsi
    // the noise left over the mask in subband s if it gets its next allocation step (nm), and that step's bits (co)
    Enc.prototype.next = function (ch, s) {
        var k = ch * 32 + s, row = ENC_TABLE[s], a = this.idx[ch][s], lv = this.lvl[ch][s];
        if (lv < ATH[s] || a >= (1 << NBAL[row]) - 1) { this.nm[k] = -1e9; this.co[k] = 1e9; return; }      // not heard, or full
        var cls = ROWS[row][a];
        this.nm[k] = lv - (a ? SNR[ROWS[row][a - 1]] : 0) - this.mask[ch][s];
        this.co[k] = a ? 12 * (GBITS[cls] - GBITS[ROWS[row][a - 1]]) : 12 * GBITS[cls] + 2 + 6 * NSF[this.scfsi[ch][s]];
    };
    // the code of a sample already scaled to steps / 2: the nearest level, kept within them
    function quant(x, half) { var v = ((x + 65536.5) | 0) - 65536; return (v > half ? half : v < -half ? -half : v) + half; }     // |x| <= 32768: | 0 is floor
    // pcm: [l, r] of 1152 samples (-1..1) each; mode 0 stereo, 2 dual channel, 3 mono; out: a Buffer of this.bytes
    Enc.prototype.frame = function (pcm, mode, out) {
        var nch = this.nch, sbl = ENC_SBL, ch, s, p, t, k;
        for (ch = 0; ch < nch; ch++) { this.hist[ch].set(pcm[ch].subarray(0, 1152), 480); this.analyse(ch); }
        // scalefactors: the smallest that holds each part's peak (3 parts of 12 samples)
        for (ch = 0; ch < nch; ch++) {
            var S = this.s[ch], sf = this.sf[ch], sc = this.scfsi[ch], lv = this.lvl[ch];
            for (s = 0; s < sbl; s++) {
                for (p = 0; p < 3; p++) {
                    var m = 0;
                    for (t = p * 12; t < p * 12 + 12; t++) { var a = S[t * 32 + s]; if (a < 0) a = -a; if (a > m) m = a; }
                    var ix = 0, hiS = 62;                                                  // the biggest index whose scale still holds m
                    if (SCALE[62] >= m) ix = 62;
                    else while (hiS - ix > 1) { var mid = (ix + hiS) >> 1; if (SCALE[mid] >= m) ix = mid; else hiS = mid; }
                    sf[p * 32 + s] = ix;
                }
                // fewer scalefactors when the parts are close (2 steps, 4 dB): the biggest of them for all
                var a0 = sf[s], a1 = sf[32 + s], a2 = sf[64 + s], lo = Math.min(a0, a1, a2), hi = Math.max(a0, a1, a2);
                if (hi - lo <= 2) { sc[s] = 2; sf[s] = sf[32 + s] = sf[64 + s] = lo; }
                else if (Math.abs(a0 - a1) <= 2) { sc[s] = 1; sf[s] = sf[32 + s] = Math.min(a0, a1); }
                else if (Math.abs(a1 - a2) <= 2) { sc[s] = 3; sf[32 + s] = sf[64 + s] = Math.min(a1, a2); }
                else sc[s] = 0;
                lv[s] = 20 * Math.log(SCALE[lo]) * Math.LOG10E;                          // the subband's level, dB under full scale
            }
            // a simple mask: what the louder subbands nearby hide (spreading 3 dB a subband upwards, 8 downwards), or the quiet threshold
            var mk = this.mask[ch];
            for (s = 0; s < sbl; s++) {
                var best = ATH[s];
                for (k = 0; k < sbl; k++) { var mm = lv[k] - 20 - (k <= s ? 3 * (s - k) : 8 * (k - s)); if (mm > best) best = mm; }
                mk[s] = best;
            }
        }
        // bit allocation: the most audible noise first, while bits remain (each subband's next step known, the chosen one's
        // worked out again)
        var avail = this.bytes * 8 - 32, idx = this.idx, nm = this.nm, co = this.co, c2, best2, bi;
        for (s = 0; s < sbl; s++) avail -= NBAL[ENC_TABLE[s]] * nch;
        for (ch = 0; ch < nch; ch++) for (s = 0; s < sbl; s++) { idx[ch][s] = 0; this.next(ch, s); }
        for (;;) {
            bi = -1; best2 = -1e9;
            for (c2 = 0; c2 < 64; c2++) if (co[c2] <= avail && nm[c2] > best2) { best2 = nm[c2]; bi = c2; }
            if (bi < 0) break;
            ch = bi >> 5; s = bi & 31;
            avail -= co[bi]; idx[ch][s]++;
            this.next(ch, s);
        }
        // the frame
        var o = out; o.fill(0); this.out = o; this.bp = 0;
        this.put(0xFFF, 12); this.put(1, 1); this.put(2, 2); this.put(1, 1);           // sync, MPEG-1, Layer II, no CRC
        this.put(this.kbps === 256 ? 12 : 10, 4); this.put(1, 2); this.put(0, 1); this.put(0, 1);    // 256 or 192 kb/s, 48 kHz
        this.put(mode, 2); this.put(0, 2); this.put(0, 1); this.put(1, 1); this.put(0, 2);
        for (s = 0; s < sbl; s++) for (ch = 0; ch < nch; ch++) this.put(idx[ch][s], NBAL[ENC_TABLE[s]]);
        for (s = 0; s < sbl; s++) for (ch = 0; ch < nch; ch++) if (idx[ch][s]) this.put(this.scfsi[ch][s], 2);
        for (s = 0; s < sbl; s++) for (ch = 0; ch < nch; ch++) {
            if (!idx[ch][s]) continue;
            var f3 = this.sf[ch];
            switch (this.scfsi[ch][s]) {
                case 0: this.put(f3[s], 6); this.put(f3[32 + s], 6); this.put(f3[64 + s], 6); break;
                case 1: this.put(f3[s], 6); this.put(f3[64 + s], 6); break;
                case 2: this.put(f3[s], 6); break;
                default: this.put(f3[s], 6); this.put(f3[32 + s], 6); break;
            }
        }
        for (var gr = 0; gr < 12; gr++) {
            var part = (gr >> 2) * 32;
            for (s = 0; s < sbl; s++) for (ch = 0; ch < nch; ch++) {
                var ai = idx[ch][s];
                if (!ai) continue;
                var c = ROWS[ENC_TABLE[s]][ai - 1], st = STEPS[c], half = (st - 1) / 2, mul = st / 2 / SCALE[this.sf[ch][part + s]], S2 = this.s[ch], g0 = gr * 96 + s;
                var q0 = quant(S2[g0] * mul, half), q1 = quant(S2[g0 + 32] * mul, half), q2 = quant(S2[g0 + 64] * mul, half);
                if (c === 0 || c === 1 || c === 3) this.put(q0 + st * (q1 + st * q2), CBITS[c]);
                else { this.put(q0, CBITS[c]); this.put(q1, CBITS[c]); this.put(q2, CBITS[c]); }
            }
        }
        return o;
    };

    /* ---- MPEG-TS: the sound's PID taken out, its new frames put back (one a PES, its time on each) ---- */
    var WRAP = 8589934592, ENC_DELAY = 481;                                             // the two filter banks' delay, in samples
    function wrap(v) { v = v % WRAP; return v < 0 ? v + WRAP : v; }
    function sdiff(a, b) { var d = wrap(a - b); return d >= WRAP / 2 ? d - WRAP : d; }
    function readPts(b, o) { return ((b[o] >> 1) & 7) * 1073741824 + ((((b[o + 1] << 22) | ((b[o + 2] >> 1) << 15) | (b[o + 3] << 7) | (b[o + 4] >> 1)) >>> 0)); }
    function Track(pid) {
        this.pid = pid; this.mode = 0; this.held = []; this.es = Buffer.alloc(8192); this.len = 0; this.abs = 0; this.marks = [];
        this.sid = 0xC0; this.cc = 0; this.dec = null; this.rs = null; this.enc = null; this.anchor = null; this.inN = 0; this.outN = 0;
        this.pcm = null; this.pl = 0; this.tmp = null; this.rsOut = null; this.chMode = 0; this.skipped = 0; this.sync = false; this.frameBuf = null;
    }
    function Conv(say) {
        this.say = say || function () {}; this.rest = null; this.pmt = {}; this.tracks = {}; this.pcr = -1; this.out = [];
        this.ms = 0; this.sec = 0; this.slow = false; this.state = "";
    }
    Conv.prototype.push = function (chunk) {
        var b = chunk, o = 0;
        if (this.rest) { b = Buffer.concat([this.rest, chunk]); this.rest = null; }
        this.out = [];
        var t0 = Date.now();
        while (o + 188 <= b.length) {
            if (b[o] !== 0x47) { var nx = o + 1; while (nx < b.length && b[nx] !== 0x47) nx++; this.out.push(b.slice(o, nx)); o = nx; continue; }
            this.packet(b.slice(o, o + 188));
            o += 188;
        }
        if (o < b.length) this.rest = Buffer.from(b.slice(o));
        this.ms += Date.now() - t0;
        return this.out;
    };
    Conv.prototype.packet = function (p) {
        var pid = ((p[1] & 0x1F) << 8) | p[2], pusi = (p[1] & 0x40) !== 0, afc = (p[3] >> 4) & 3, at = 4;
        if (afc === 2 || afc === 0) { this.pass(p, pid); return; }
        if (afc === 3) at = 5 + p[4];
        if (at >= 188) { this.pass(p, pid); return; }
        if (pid === 0 && pusi) this.pat(p, at);
        else if (this.pmt[pid] && pusi) this.pmtRead(p, at);
        var tr = this.tracks[pid];
        if (!tr || tr.mode === 2 || this.slow) { this.pass(p, pid); return; }
        this.audio(tr, p, pusi, afc, at);
    };
    Conv.prototype.pass = function (p, pid) {
        var tr = this.tracks[pid];
        if (tr && tr.mode === 1 && !this.slow) { this.keepPcr(tr, p); return; }       // the old sound's packets carry no sound any more
        this.out.push(p);
    };
    Conv.prototype.pat = function (p, at) {
        var o = at + 1 + p[at];
        if (o + 8 > 188 || p[o] !== 0) return;
        var end = Math.min(188, o + 3 + (((p[o + 1] & 0x0F) << 8) | p[o + 2])) - 4;
        for (var i = o + 8; i + 4 <= end; i += 4) {
            var prog = (p[i] << 8) | p[i + 1], pid = ((p[i + 2] & 0x1F) << 8) | p[i + 3];
            if (prog) this.pmt[pid] = 1;
        }
    };
    Conv.prototype.pmtRead = function (p, at) {
        var o = at + 1 + p[at];
        if (o + 12 > 188 || p[o] !== 2) return;
        var end = Math.min(188, o + 3 + (((p[o + 1] & 0x0F) << 8) | p[o + 2])) - 4;
        this.pcr = ((p[o + 8] & 0x1F) << 8) | p[o + 9];
        var i = o + 12 + (((p[o + 10] & 0x0F) << 8) | p[o + 11]);
        while (i + 5 <= end) {
            var type = p[i], pid = ((p[i + 1] & 0x1F) << 8) | p[i + 2];
            if ((type === 3 || type === 4) && !this.tracks[pid]) this.tracks[pid] = new Track(pid);
            i += 5 + (((p[i + 3] & 0x0F) << 8) | p[i + 4]);
        }
    };
    // a dropped packet's clock (PCR) kept: the same adaptation field alone, no sound in it
    Conv.prototype.keepPcr = function (tr, p) {
        var afc = (p[3] >> 4) & 3;
        if ((afc !== 2 && afc !== 3) || p[4] < 7 || !(p[5] & 0x10)) return;
        var q = Buffer.alloc(188, 0xFF);
        q[0] = 0x47; q[1] = p[1] & 0x1F; q[2] = p[2]; q[3] = 0x20 | ((tr.cc + 15) & 15);     // no payload: its counter stays
        q[4] = 183; q[5] = p[5] & 0x90;                                                    // the discontinuity and PCR flags, then the PCR
        p.copy(q, 6, 6, 12);
        this.out.push(q);
    };
    Conv.prototype.audio = function (tr, p, pusi, afc, at) {
        if (tr.mode === 1) this.keepPcr(tr, p); else tr.held.push(p);
        if (pusi) {
            if (p[at] !== 0 || p[at + 1] !== 0 || p[at + 2] !== 1) return;
            tr.sid = p[at + 3];
            var hl = p[at + 8], flags = p[at + 7];
            if ((flags & 0x80) && at + 14 <= 188) tr.marks.push({ at: tr.abs + tr.len, pts: readPts(p, at + 9) });
            at += 9 + hl;
            if (at > 188) return;
        }
        var n = 188 - at;
        if (tr.len + n > tr.es.length) { var nb = Buffer.alloc(Math.max(tr.es.length * 2, tr.len + n)); tr.es.copy(nb, 0, 0, tr.len); tr.es = nb; }
        p.copy(tr.es, tr.len, at, 188);
        tr.len += n;
        this.frames(tr);
        if (tr.mode === 0 && tr.held.length > 400) this.decide(tr, 2, "no MPEG sound header found");
    };
    Conv.prototype.decide = function (tr, mode, why) {
        tr.mode = mode;
        this.say("PID " + tr.pid + ": " + why);
        if (mode === 2) { for (var i = 0; i < tr.held.length; i++) this.out.push(tr.held[i]); tr.es = null; tr.marks = []; }
        tr.held = [];
        if (mode === 1 && !this.state) this.state = "convert";
        if (mode === 2 && !this.state) this.state = "pass";
    };
    Conv.prototype.frames = function (tr) {
        var b = tr.es, o = 0;
        while (tr.mode !== 2 && o + 4 <= tr.len) {
            var fl = frameLen(b, o);
            if (fl < 0) { tr.sync = false; o++; continue; }
            if (o + fl > tr.len) break;
            // out of step: the next header right after it first (a real frame, not 0xFFF in the middle of one)
            if (!tr.sync) {
                if (o + fl + 4 > tr.len) break;
                if (frameLen(b, o + fl) < 0) { o++; continue; }
                tr.sync = true;
            }
            if (tr.mode === 0) {
                if (rateOf(b, o) !== 44100) { this.decide(tr, 2, "MPEG sound at " + rateOf(b, o) + " Hz: passed as it is"); return; }
                this.decide(tr, 1, "MPEG sound at 44.1 kHz: made 48 kHz");
                tr.chMode = (b[o + 3] >> 6) === 3 ? 3 : (b[o + 3] >> 6) === 2 ? 2 : 0;
                tr.dec = new Dec(); tr.rs = new Rs(); tr.enc = new Enc(tr.chMode === 3 ? 1 : 2);
                tr.tmp = [new Float64Array(1152), new Float64Array(1152)];
                tr.rsOut = [new Float64Array(1400), new Float64Array(1400)];
                tr.pcm = [new Float64Array(1152 + 1400), new Float64Array(1152 + 1400)];
                tr.frameBuf = Buffer.alloc(tr.enc.bytes);
            }
            this.one(tr, b, o, fl);
            o += fl;
        }
        if (tr.mode === 2 || !b) return;
        if (o > 0) { b.copy(b, 0, o, tr.len); tr.len -= o; tr.abs += o; }
        if (tr.len > 65536) { tr.abs += tr.len; tr.len = 0; }                              // no frame in 64 KB: dropped
    };
    Conv.prototype.one = function (tr, b, o, fl) {
        var at = tr.abs + o, pts = null;
        while (tr.marks.length && tr.marks[0].at <= at) pts = tr.marks.shift().pts;
        if (pts !== null) {
            if (tr.anchor === null) { tr.anchor = pts; tr.inN = 0; }
            else {
                var want = wrap(tr.anchor + tr.inN * 90000 / 44100);
                if (Math.abs(sdiff(pts, want)) > 9000) { this.say("PID " + tr.pid + ": its times jumped " + Math.round(sdiff(pts, want) / 90) + " ms"); tr.anchor = wrap(pts - tr.inN * 90000 / 44100); }
            }
        }
        if (tr.anchor === null) return;                                                    // no time known yet
        if (rateOf(b, o) !== 44100) { tr.skipped++; return; }
        var nch = tr.dec.frame(b, o, fl, tr.tmp, 0);
        if (nch < 0) { tr.skipped++; return; }
        tr.inN += 1152;
        if (nch === 1 && tr.enc.nch === 2) tr.tmp[1].set(tr.tmp[0]);
        if (nch === 2 && tr.enc.nch === 1) for (var i = 0; i < 1152; i++) tr.tmp[0][i] = (tr.tmp[0][i] + tr.tmp[1][i]) / 2;
        var got = tr.rs.run(tr.tmp, tr.enc.nch, tr.rsOut, 0), ch;
        for (ch = 0; ch < tr.enc.nch; ch++) tr.pcm[ch].set(tr.rsOut[ch].subarray(0, got), tr.pl);
        tr.pl += got;
        while (tr.pl >= 1152) {
            var f = tr.enc.frame(tr.pcm, tr.chMode, tr.frameBuf);
            var pts2 = wrap(Math.round(tr.anchor + 90000 * (tr.outN * 1152 - ENC_DELAY) / 48000 - 90000 * RS_DELAY / 44100));
            this.pes(tr, f, pts2);
            tr.outN++;
            for (ch = 0; ch < tr.enc.nch; ch++) tr.pcm[ch].copyWithin ? tr.pcm[ch].copyWithin(0, 1152, tr.pl) : move(tr.pcm[ch], 1152, tr.pl - 1152);
            tr.pl -= 1152;
            this.sec += 0.024;
        }
        // too slow for this screen (more than 70 % of the time, after 20 s of sound): the sound passes as it is again
        if (this.sec > 20 && this.ms > this.sec * 700) { this.slow = true; this.say("too slow here (" + Math.round(this.ms / this.sec) + " ms a second of sound): the sound passes as it is"); }
    };
    Conv.prototype.pes = function (tr, f, pts) {
        var len = 14 + f.length, pes = Buffer.alloc(len);
        pes[0] = 0; pes[1] = 0; pes[2] = 1; pes[3] = tr.sid;
        pes[4] = ((len - 6) >> 8) & 255; pes[5] = (len - 6) & 255;
        pes[6] = 0x84; pes[7] = 0x80; pes[8] = 5;                                          // aligned, a PTS
        pes[9] = 0x21 | ((Math.floor(pts / 1073741824) & 7) << 1);
        var lo = pts % 1073741824;
        pes[10] = (lo >>> 22) & 255; pes[11] = (((lo >>> 15) & 127) << 1) | 1; pes[12] = (lo >>> 7) & 255; pes[13] = ((lo & 127) << 1) | 1;
        f.copy(pes, 14);
        for (var o = 0; o < len; o += 184) {
            var q = Buffer.alloc(188, 0xFF), n = Math.min(184, len - o);
            q[0] = 0x47; q[1] = (o === 0 ? 0x40 : 0) | ((tr.pid >> 8) & 0x1F); q[2] = tr.pid & 255;
            if (n === 184) { q[3] = 0x10 | tr.cc; pes.copy(q, 4, o, o + 184); }
            else {
                var af = 183 - n;                                                          // the rest: stuffing in an adaptation field
                q[3] = 0x30 | tr.cc; q[4] = af;
                if (af > 0) q[5] = 0;
                pes.copy(q, 188 - n, o, o + n);
            }
            tr.cc = (tr.cc + 1) & 15;
            this.out.push(q);
        }
    };
    return { Conv: Conv, Dec: Dec, Enc: Enc, Rs: Rs, frameLen: frameLen };
})();
var mpaOpen = 0;               // (2.4.2) streams being converted now: the service does not stop under them
var mpaSeen = {};             // (2.4.2) a link: what its sound became here ("convert", "pass", "slow"), for the app (/mpa/info)
function mpaServe(req, res, q) {
    if (!isLocal(req) || !/^https?:\/\//i.test(q.u || "")) { send(res, 400, { error: "bad request" }); return; }
    var hd = {}, saved = pxHeaders[q.h] || {}, key = q.u;
    Object.keys(saved).forEach(function (k) { hd[k] = saved[k]; });
    // the name the player gives this server (js/core.js TV.uaFor), as when it asked it itself
    if (req.headers["user-agent"] && !hd["user-agent"] && !hd["User-Agent"]) hd["User-Agent"] = String(req.headers["user-agent"]).slice(0, 500);
    pxGet(q.u, hd, function (err, up, url) {
        if (err) { log("44.1 kHz sound: " + redact(q.u).replace(/^(https?:\/\/[^\/]+).*$/, "$1") + ": " + err.message); send(res, 502, { error: err.message }); return; }
        var type = String(up.headers["content-type"] || "");
        // an HLS playlist, a page, a refusal: not for here (the app goes back to the link as it is)
        if (up.statusCode >= 400 || /mpegurl|text\/|json/i.test(type) || /\.m3u8?(\?|$)/i.test(url.split("#")[0])) {
            up.resume();
            log("44.1 kHz sound: HTTP " + up.statusCode + " " + type.slice(0, 40) + ": not an MPEG-TS stream");
            send(res, up.statusCode >= 400 ? up.statusCode : 415, { error: "not MPEG-TS" });
            return;
        }
        var conv = new mpa.Conv(function (line) { log("44.1 kHz sound: " + line); }), broken = false, open = true;
        mpaOpen++;
        function gone() { if (open) { open = false; mpaOpen--; } }
        cors(res);
        res.writeHead(200, { "Content-Type": "video/mp2t", "Cache-Control": "no-store" });
        watchRelayFrames(up, q.f);
        up.on("data", function (c) {
            var out = [c];
            if (!broken) {
                try { out = conv.push(c); } catch (e) { broken = true; log("44.1 kHz sound: " + e.message + ", the stream passes as it is"); }
            }
            if (conv.state && mpaSeen[key] !== (conv.slow ? "slow" : conv.state)) {
                if (Object.keys(mpaSeen).length > 50) mpaSeen = {};
                mpaSeen[key] = conv.slow ? "slow" : conv.state;
            }
            if (!out.length) return;
            if (!res.write(out.length === 1 ? out[0] : Buffer.concat(out))) { up.pause(); res.once("drain", function () { up.resume(); }); }
        });
        up.on("end", function () { gone(); try { res.end(); } catch (e) {} });
        up.on("error", function () { gone(); try { res.end(); } catch (e) {} });
        res.on("close", function () { gone(); try { up.destroy(); } catch (e) {} });
    });
}

/* ---------- (3.6.2, #225) Movies and series of a USB drive, on a TV (js/folders.js) ----------
   What desktop/folders.js is to a computer. There is no system window to choose a folder with here: the page asks which
   drives are plugged in (/usb/drives) and what is at the top of one (/usb/dirs), and says which one it wants (/usb/use),
   again after each start of this service, which keeps nothing. Then the same addresses as on a computer:
     /folder/<secret>/<folder>/list, /check/<file>, /v/<file>.<ext>
   - Only the places where a TV puts its drives, never the TV's own storage. A file is served only when it is one of our own
     listing, still itself at that place (no link on the way), and a video or a subtitle.
   - For this screen alone (isLocal, originOk), with the secret drawn at each start. Read only. No name of a file or a folder
     in the log.
   - A drive is known by the size of its part: plugged into another port, it is found again under its new name.
   Old Node (0.12 on webOS 3 and 4, 4 on Samsung): callbacks, nothing that blocks this service for long. */
var usb = null;
function usbMake() {
    var fs = require("fs"), key = crypto.randomBytes(16).toString("hex"), folders = {};           // id -> { id, at, rel, mb, book, reading, root, seen }
    var VIDEO = { mkv: "video/x-matroska", webm: "video/webm", mp4: "video/mp4", m4v: "video/mp4", mov: "video/mp4", ts: "video/mp2t", m2ts: "video/mp2t", mts: "video/mp2t", avi: "video/x-msvideo",
        wmv: "video/x-ms-wmv", mpg: "video/mpeg", mpeg: "video/mpeg", flv: "video/x-flv", ogv: "video/ogg", "3gp": "video/3gpp" };
    var SUBS = { srt: 1, vtt: 1, ass: 1, ssa: 1 }, MAX_FILES = 20000, MAX_DEEP = 9, SLOW = 12000;
    // never a film: what the systems put on a disk; at its top only, a system itself, and our own recordings (they have their page)
    var SKIP = /^(?:\.(?!\.).*|\$(?:recycle|win|sys|get|extend).*|system volume information|lost\+found|lost\.dir|found\.\d+|@eadir|#recycle|node_modules)$/i, SKIP_TOP = /^(?:windows|program files(?: \(x86\))?|programdata|appdata|apl tv recordings)$/i;
    // files that are no folder and no video, by their name alone: not asked about one by one
    var OTHER = /\.(?:jpe?g|png|gif|webp|bmp|tiff?|heic|raw|cr2|nef|arw|dng|nfo|txt|pdf|docx?|xlsx?|pptx?|zip|rar|7z|iso|exe|msi|dll|apk|ipa|mp3|flac|wav|aac|m4a|ogg|wma|opus|url|lnk|ini|db|xml|json|html?|css|js|sub|idx|sup|par2|sfv|md5|torrent|part|crdownload|srf|mta|inf|log|ps[dt]|dat|bin)$/i;
    var ROUTE = /^\/folder\/([0-9a-f]{32})\/([0-9a-f]{12})\/(?:(list)|(check)\/([0-9a-f]{20})|v\/([0-9a-f]{20})\.([0-9a-z]{2,4}))$/;
    function hash(t, n) { return crypto.createHash("sha256").update(t, "utf8").digest("hex").slice(0, n); }
    function extOf(p) { var m = /\.([0-9a-z]{2,4})$/i.exec(p); return m ? m[1].toLowerCase() : ""; }
    function idOf(rel) { return hash("apl folder\n" + rel, 20); }
    function once(fn) { var done = false; return function () { if (done) return; done = true; fn.apply(null, arguments); }; }
    function within(ms, late, start, fn) {
        var end = once(function (v) { clearTimeout(t); fn(v); }), t = setTimeout(function () { end(late); }, ms);
        start(end);
    }
    // fn(one, then) on each, eight at a time, then done. (then may come at once: a loop, not a call within a call for each)
    function each(l, fn, done) {
        var i = 0, on = 0, inside = false, over = false;
        function then() { on--; if (!inside) more(); }
        function more() {
            inside = true;
            while (on < 8 && i < l.length) { on++; fn(l[i++], once(then)); }
            inside = false;
            if (!on && i >= l.length && !over) { over = true; done(); }
        }
        more();
    }

    /* ---------- the drives ---------- */
    // (tools/usb-check.js: "folder=its size in MB|...")
    var TEST = process.env.APLTV_USB_DIRS ? process.env.APLTV_USB_DIRS.split("|").map(function (x) { return { at: x.split("=")[0], mb: +x.split("=")[1] || 0, on: "yes" }; }) : null;
    // the drives plugged in now: [{ at, mb }]. Not a folder of the TV's own storage that only has a drive's name, nor the small
    // hidden part some drives begin with
    function drives() {
        var l = recCandidates().map(function (d) { return d.slice(0, d.lastIndexOf("/")); });
        l = TEST ? TEST.filter(function (d) { return fs.existsSync(d.at); })
            : l.map(function (p) { var w = recOnDrive(p + "/x"); return { at: p, mb: w.mb, on: w.on }; }).filter(function (d) { return d.on !== "no"; });
        var big = l.some(function (d) { return d.mb >= REC_SMALL; });
        return l.filter(function (d) { return !big || !d.mb || d.mb >= REC_SMALL; }).map(function (d) { return { at: d.at, mb: d.mb }; });
    }
    function okAt(at) { return TEST ? TEST.some(function (d) { return d.at === at; }) : /^\/(?:opt\/media|tmp\/usb|media|mnt\/media_rw|run\/media)\/[^\/]+(?:\/sd[a-z]\d+)?$/.test(at) && !/\/\.\.?(?:\/|$)/.test(at); }
    function okRel(rel) { return !rel || (rel.length < 1000 && !/^\/|\/$|\/\/|\\|\0/.test(rel) && !/(?:^|\/)\.\.?(?:\/|$)/.test(rel)); }
    function sameSize(a, b) { return !a || !b || Math.abs(a - b) <= Math.max(2, a / 2000); }
    function isDir(p) { try { return fs.lstatSync(p).isDirectory() || (fs.statSync(p).isDirectory() && okAt(p)); } catch (e) { return false; } }
    // where a folder is now, "" when its drive is away. Asked again after 3 s (a video is read in many pieces)
    function locate(f) {
        if (f.root && Date.now() - f.seen < 3000) return f.root;
        var l = drives(), first = l.filter(function (d) { return d.at === f.at && sameSize(f.mb, d.mb); }), others = f.mb ? l.filter(function (d) { return d.at !== f.at && d.mb && sameSize(f.mb, d.mb); }) : [];
        f.root = "";
        first.concat(others).forEach(function (d) {
            var p = d.at + (f.rel ? "/" + f.rel : "");
            if (f.root || !isDir(p)) return;
            try { f.root = fs.realpathSync(p).replace(/\\/g, "/"); f.at = d.at; f.seen = Date.now(); } catch (e) {}
        });
        return f.root;
    }
    function use(at, rel, mb) {
        if (!okAt(at) || !okRel(rel)) return null;
        if (!mb) drives().forEach(function (d) { if (d.at === at) mb = d.mb; });
        var id = hash("apl usb\n" + (mb ? mb + " MB" : at) + "\n" + rel, 12), f = folders[id];
        if (!f) f = folders[id] = { id: id, at: at, rel: rel, mb: mb || 0, book: null, reading: null, root: "", seen: 0 };
        return f;
    }

    /* ---------- what a folder holds: { sig, files: [[path inside, size, added, number]], at: number -> its place }; null: the drive is away ---------- */
    function scan(f, cb) {
        var root = locate(f), was = f.book, old = {}, found = [], broken = [], dirs = [["", 0]];
        if (!root) { cb(null); return; }
        if (was) was.files.forEach(function (x) { old["/" + x[0]] = x; });
        function next() {
            if (!dirs.length || found.length >= MAX_FILES) { end(); return; }
            var d = dirs.shift(), rel = d[0], deep = d[1];
            fs.readdir(root + (rel ? "/" + rel : ""), function (e, names) {
                if (e) {
                    if (!rel) { f.root = ""; cb(null); return; }
                    if (e.code !== "EACCES" && e.code !== "EPERM" && e.code !== "ENOENT") broken.push(rel + "/");
                    next(); return;
                }
                each(names, function (name, then) {
                    var r = rel ? rel + "/" + name : name, x = extOf(name), known = old["/" + r];
                    if (found.length >= MAX_FILES || SKIP.test(name) || (!deep && !f.rel && SKIP_TOP.test(name)) || OTHER.test(name)) { then(); return; }
                    if (known) { found.push(known); then(); return; }
                    fs.lstat(root + "/" + r, function (e2, st) {
                        if (e2 || st.isSymbolicLink()) { then(); return; }                  // a link is never followed
                        if (st.isDirectory()) { if (deep < MAX_DEEP) dirs.push([r, deep + 1]); then(); return; }
                        // (.ts and .mts are a programmer's files too: a video weighs more; an empty file is one still being copied)
                        if (st.isFile() && (VIDEO[x] || SUBS[x]) && st.size > 0 && !(/^m?ts$/.test(x) && st.size < 1e6) && found.length < MAX_FILES)
                            found.push([r, st.size, Math.round(Math.max(+st.mtime || 0, +st.birthtime || 0) / 1000), idOf(r)]);
                        then();
                    });
                }, next);
            });
        }
        function end() {
            if (broken.length && was) was.files.forEach(function (x) { if (broken.some(function (b) { return x[0].slice(0, b.length) === b; })) found.push(x); });
            // pulled out while it was read: what was there before stays
            if (!found.length || broken.length) { f.seen = 0; if (!locate(f)) { cb(null); return; } }
            found.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
            var h = crypto.createHash("sha256"), b = { sig: "", files: found, at: {} };
            found.forEach(function (x, i) { h.update(x[0] + "\n" + x[1] + "\n", "utf8"); b.at[x[3]] = i; });
            b.sig = h.digest("hex").slice(0, 16);
            log("usb: " + found.length + " videos and subtitles");
            f.book = b;
            cb(b);
        }
        next();
    }
    // one reading at a time for a folder
    function read(f, cb) {
        if (f.reading) { f.reading.push(cb); return; }
        f.reading = [cb];
        scan(f, function (b) { var l = f.reading; f.reading = null; l.forEach(function (fn) { fn(b); }); });
    }

    /* ---------- one file: cb({ fd, size, ext }), or a word: "away" (the drive), "gone" (the file), "no" (not ours to give) ---------- */
    function open(f, fid, cb) {
        if (!f.book) { read(f, function (b) { if (b) open(f, fid, cb); else cb("away"); }); return; }
        var i = f.book.at[fid], x = f.book.files[i], root = locate(f), p, no = function () { f.seen = 0; cb(locate(f) ? "gone" : "away"); };
        if (!root) { cb("away"); return; }
        if (!x) { cb("gone"); return; }
        if (!okRel(x[0]) || !(VIDEO[extOf(x[0])] || SUBS[extOf(x[0])])) { cb("no"); return; }
        p = root + "/" + x[0];
        fs.realpath(p, function (e, r) {
            if (e) { no(); return; }
            if (r.replace(/\\/g, "/") !== p) { cb("no"); return; }                          // a link on the way
            fs.lstat(p, function (e2, l) {
                if (e2) { no(); return; }
                if (!l.isFile()) { cb("no"); return; }
                fs.open(p, "r", function (e3, fd) {
                    if (e3) { no(); return; }
                    fs.fstat(fd, function (e4, st) {
                        if (e4 || !st.isFile() || st.ino !== l.ino) { fs.close(fd, function () {}); cb("no"); return; }
                        cb({ fd: fd, size: st.size, ext: extOf(p) });
                    });
                });
            });
        });
    }
    // the same, given up after a while: a drive that sleeps, or never answers
    function openIn(ms, f, fid, cb) {
        var late = false, t = setTimeout(function () { late = true; cb("away"); }, ms);
        open(f, fid, function (r) { if (late) { if (r.fd !== undefined) fs.close(r.fd, function () {}); return; } clearTimeout(t); cb(r); });
    }
    // the subtitles beside a video: those that begin with its name, and those of a "Subs" folder next to it
    function beside(f, fid) {
        var b = f.book, x = b && b.files[b.at[fid]], out = [];
        if (!x) return out;
        var cut = x[0].lastIndexOf("/") + 1, dir = x[0].slice(0, cut), name = x[0].slice(cut).replace(/\.\w+$/, "").toLowerCase();
        b.files.forEach(function (y) {
            if (out.length >= 80 || !SUBS[extOf(y[0])] || y[0].slice(0, cut) !== dir || y[1] > 6e6) return;
            var rest = y[0].slice(cut);
            if (rest.indexOf("/") < 0 ? rest.toLowerCase().slice(0, name.length) === name : /^(?:subs?|subtitles?|vtt|srt)\//i.test(rest)) out.push([y[3] + "." + extOf(y[0]), rest]);
        });
        return out;
    }

    function video(req, res, r, ext) {
        function close() { fs.close(r.fd, function () {}); }
        if (r.ext !== ext) { close(); send(res, 404, { error: "none" }); return; }
        var n = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(String(req.headers.range || "")), part = !!n && (n[1] !== "" || n[2] !== ""), a = 0, z = r.size - 1;
        if (part) { if (n[1] === "") a = Math.max(0, r.size - +n[2]); else { a = +n[1]; if (n[2] !== "") z = Math.min(z, +n[2]); } }
        var head = { "Content-Type": VIDEO[r.ext] || "application/octet-stream", "Accept-Ranges": "bytes", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
        if (a > z || (part && n[1] === "" && !+n[2])) { close(); head["Content-Range"] = "bytes */" + r.size; head["Content-Length"] = 0; res.writeHead(416, head); res.end(); return; }
        head["Content-Length"] = z - a + 1;
        if (part) head["Content-Range"] = "bytes " + a + "-" + z + "/" + r.size;
        res.writeHead(part ? 206 : 200, head);
        if (req.method === "HEAD") { close(); res.end(); return; }
        var s = fs.createReadStream("", { fd: r.fd, start: a, end: z, highWaterMark: 262144, autoClose: true });
        s.on("error", function (e) { log("usb: a video stopped (" + (e.code || "error") + ")"); try { res.destroy(); } catch (x) {} });        // the drive pulled out: the page asks why (check)
        res.on("close", function () { s.destroy(); });
        s.pipe(res);
    }

    return function (req, res, path, q) {
        if (req.method !== "GET" && req.method !== "HEAD") { send(res, 405, { error: "method" }); return; }
        // under this screen's own address (some Samsungs reach their service by the one of the home network only): a website whose
        // name points here is refused
        var host = String(req.headers.host || "").replace(/:\d{1,5}$/, "").toLowerCase();
        if (host !== "127.0.0.1" && host !== "localhost" && lanAddresses().indexOf(host) < 0) { send(res, 403, { error: "local only" }); return; }
        if (path === "/usb/drives") {
            var l = drives();
            log("usb: " + l.length + " drive" + (l.length === 1 ? "" : "s") + (l.length ? " (" + l.map(function (d) { return d.mb ? d.mb + " MB" : "size unknown"; }).join(", ") + ")" : ""));
            send(res, 200, { ok: 1, drives: l }); return;
        }
        if (path === "/usb/dirs") {
            var at = String(q.at || ""), names;
            if (!okAt(at) || !drives().some(function (d) { return d.at === at; })) { send(res, 200, { ok: 0, why: "away" }); return; }
            try { names = fs.readdirSync(at); } catch (e) { send(res, 200, { ok: 0, why: "away" }); return; }
            names = names.filter(function (n) { return !SKIP.test(n) && !SKIP_TOP.test(n) && !OTHER.test(n) && !VIDEO[extOf(n)] && !SUBS[extOf(n)] || /^\.\.\./.test(n); }).slice(0, 400).filter(function (n) { try { return fs.lstatSync(at + "/" + n).isDirectory(); } catch (e) { return false; } });
            send(res, 200, { ok: 1, dirs: names.sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; }).slice(0, 100) }); return;
        }
        if (path === "/usb/use") {
            var u = use(String(q.at || ""), String(q.rel || ""), Math.max(0, parseInt(q.mb, 10) || 0));
            if (!u) { send(res, 200, { ok: 0, why: "unknown" }); return; }
            send(res, 200, { ok: 1, id: u.id, mb: u.mb, key: key }); return;
        }
        var m = ROUTE.exec(path), f;
        if (!m || m[1] !== key) { send(res, 404, { error: "none" }); return; }
        f = Object.prototype.hasOwnProperty.call(folders, m[2]) ? folders[m[2]] : null;
        if (!f) { if (m[6]) send(res, 404, { error: "none" }); else send(res, 200, { ok: 0, why: "unknown" }); return; }
        if (m[3]) {
            within(150000, null, function (cb) { read(f, cb); }, function (b) {
                send(res, 200, !b ? { ok: 0, why: "away" } : b.sig === q.sig ? { ok: 1, same: 1, sig: b.sig }
                    : { ok: 1, sig: b.sig, full: b.files.length >= MAX_FILES ? 1 : 0, files: b.files.map(function (x) { return [x[3], x[0], x[1], x[2]]; }) });
            });
            return;
        }
        if (m[4]) {
            openIn(SLOW, f, m[5], function (r) {
                if (typeof r === "string") { send(res, 200, { ok: 0, why: r === "no" ? "gone" : r }); return; }
                fs.close(r.fd, function () {});
                send(res, 200, { ok: 1, size: r.size, subs: beside(f, m[5]) });
            });
            return;
        }
        openIn(SLOW * 2, f, m[6], function (r) {
            if (typeof r === "string") { send(res, r === "away" ? 503 : 404, { error: r }); return; }
            video(req, res, r, m[7]);
        });
    };
}

/* ---------- (2.0, #80) Recordings: a channel written to a USB drive (a computer: its Videos folder) ----------
   The app asks (local only): POST /rec/add { url, ch, title, start, end } records from start to end (now if start has
   passed); the list and the files stay on the drive, in "APL TV Recordings" (rec.json + one .ts file each), so another
   start, or another screen with the same drive, finds them. The service records by itself at the time while it runs:
   on Samsung and LG the TV must stay on with APL TV open. The player reads a recording back from /rec/file/<id>.ts
   (seeking with Range), even while it is being written. One channel at a time per recording; the provider sees the
   service's connection (an account for one screen can't record one channel and watch another). */
var REC_NAME = "APL TV Recordings", REC_MARGIN_END = 3 * 60000;
var rec = { dir: null, list: [], timers: {}, live: {}, loaded: false };
function recCandidates() {
    var fs = require("fs"), out = [];
    if (process.env.APLTV_REC_DIR) out.push(process.env.APLTV_REC_DIR);
    if (/^Desktop/.test(String(global.APLTV_PLATFORM || ""))) {
        var home = process.env.USERPROFILE || process.env.HOME || os.tmpdir();
        // (2.0) a Mac keeps its videos in Movies
        out.push(home + (process.platform === "darwin" ? "/Movies/" : "/Videos/") + REC_NAME);
        return out;
    }
    // Samsung: /opt/media/USBDriveA1…; LG: /tmp/usb/sda/sda1…, /media/…; the drive's own top folder, then ours in it
    ["/opt/media", "/tmp/usb", "/media", "/mnt/media_rw", "/run/media"].forEach(function (root) {
        var names = [];
        try { names = fs.readdirSync(root); } catch (e) { return; }
        names.forEach(function (d) {
            var p = root + "/" + d, inner = [];
            if (!/usb|sd[a-z]|drive|[0-9a-f]{4}-[0-9a-f]{4}/i.test(d)) return;
            try { inner = fs.readdirSync(p).filter(function (x) { return /^sd[a-z]\d+$/.test(x); }); } catch (e) {}
            if (inner.length) inner.forEach(function (x) { out.push(p + "/" + x + "/" + REC_NAME); });
            else out.push(p + "/" + REC_NAME);
        });
    });
    return out;
}
/* (3.6, #225: a Samsung's recording played on the TV, and was not on the drive once plugged into a PC) Is that folder on a
   drive, or an empty one of the TV's own storage that only has its name? A drive has a device number of its own, or its line
   in /proc/mounts. "": it can't be told */
function recOnDrive(dir) {
    var fs = require("fs"), top = dir.slice(0, dir.lastIndexOf("/")), m = "", lines, i, own = null, line = "", dev = "";
    try { own = fs.statSync(top).dev !== fs.statSync(top.slice(0, top.lastIndexOf("/")) || "/").dev; } catch (e) {}
    try { m = String(fs.readFileSync("/proc/mounts", "utf8")); } catch (e) {}
    lines = m.split("\n");
    for (i = 0; i < lines.length; i++) if ((lines[i].split(" ")[1] || "").replace(/\\040/g, " ") === top) { line = lines[i].split(" ")[2] || "?"; dev = lines[i].split(" ")[0]; }
    return { on: own || line ? "yes" : own === false && m ? "no" : "", type: line, mb: own || line ? recSize(top, dev) : 0 };
}
/* (3.6.1, #225: his 4 TB drive has two parts, the TV shows both, and APL TV recorded on the first one) A drive prepared by a
   Mac, by Windows or by its maker often starts with a small part of 100 to 500 MB that computers hide: a recording there
   plays on the TV, fills it at once, and is nowhere on the PC. The size of a part in MB, 0 when it can't be told */
var REC_SMALL = 1024;
function recSize(top, dev) {
    var fs = require("fs"), name = String(dev || "").split("/").pop(), l, i, w, x;
    try {
        l = String(fs.readFileSync("/proc/partitions", "utf8")).split("\n");
        for (i = 0; name && i < l.length; i++) { w = l[i].trim().split(/\s+/); if (w[3] === name && +w[2] > 0) return Math.max(1, Math.round(+w[2] / 1024)); }
    } catch (e) {}
    try { if (fs.statfsSync) { x = fs.statfsSync(top); return Math.round(x.blocks * x.bsize / 1048576); } } catch (e2) {}
    return 0;
}
/* the first place where a file can be written (a drive plugged in, not read-only); (3.6) those that are on a drive for sure
   first, (3.6.1) the small hidden parts after the others. rec.small: those parts with recordings of before */
var recSaid = "";
function recFindDir() {
    var fs = require("fs"), c = recCandidates();
    if (c.length && !/^Desktop/.test(String(global.APLTV_PLATFORM || ""))) {
        var where = c.map(function (d) { return { d: d, w: recOnDrive(d) }; });
        var rank = function (x) { return x.w.on === "no" ? 2 : x.w.mb && x.w.mb < REC_SMALL ? 1 : 0; };
        c = [0, 1, 2].reduce(function (a, n) { return a.concat(where.filter(function (x) { return rank(x) === n; })); }, []).map(function (x) { return x.d; });
        rec.small = where.filter(function (x) { return rank(x) === 1 && fs.existsSync(x.d + "/rec.json"); }).map(function (x) { return x.d; });
        var say = where.map(function (x) { return x.d.replace(/\/[^\/]*$/, "") + " (" + (x.w.on === "yes" ? "a drive" : x.w.on === "no" ? "NOT a drive: the screen's own storage" : "a drive or not: unknown") + (x.w.type ? ", " + x.w.type : "") + (x.w.mb ? ", " + x.w.mb + " MB" : "") + ")"; }).join(", ");
        if (say !== recSaid) { recSaid = say; log("recordings, places: " + say); }
    }
    for (var i = 0; i < c.length; i++) {
        var no = null;
        try {
            try { fs.mkdirSync(c[i], { recursive: true }); } catch (e) { try { fs.mkdirSync(c[i]); } catch (x) { if (x.code !== "EEXIST") no = x; } }
            var t = c[i] + "/.write-test";
            fs.writeFileSync(t, "1"); fs.unlinkSync(t);
            return c[i];
        } catch (e) { no = no || e; if (recNo[c[i]] !== no.code) { recNo[c[i]] = no.code; log("recordings: nothing can be written in " + c[i] + " (" + (no.code || no.message) + ")"); } }
    }
    return null;
}
var recNo = {};
/* (3.6.1, #225) The recordings an older APL TV left on the small hidden part stay in the list: played and deleted where they
   are (r.at). Those still to come go to the place used now */
function recOld() {
    var fs = require("fs"), left = [];
    (rec.small || []).forEach(function (d) {
        if (d === rec.dir) return;
        var l = [];
        try { l = JSON.parse(fs.readFileSync(d + "/rec.json", "utf8")).list || []; } catch (e) { return; }
        l.forEach(function (r) {
            if (!r || !r.id || rec.list.some(function (x) { return x.id === r.id; })) return;
            if (r.state !== "scheduled") r.at = d; else if (left.indexOf(d) < 0) left.push(d);
            rec.list.push(r);
        });
    });
    return left;                                       // the places they left: their lists are written after the new one
}
function recLoad() {
    // (3.6.1) while it records, the place stays the same (a drive's second part may come a moment after the first)
    if (rec.loaded && rec.dir && Object.keys(rec.live).length && require("fs").existsSync(rec.dir)) return rec.dir;
    var fs = require("fs"), dir = recFindDir(), small = (rec.small || []).join();
    if (dir === rec.dir && rec.loaded && small === rec.smallWas) return dir;
    rec.smallWas = small;
    Object.keys(rec.timers).forEach(function (k) { clearTimeout(rec.timers[k]); });
    rec.timers = {};
    rec.dir = dir; rec.loaded = true; rec.list = [];
    if (!dir) return null;
    try { rec.list = JSON.parse(fs.readFileSync(dir + "/rec.json", "utf8")).list || []; } catch (e) {}
    var left = recOld(), now = Date.now();
    rec.list.forEach(function (r) {
        // the service stopped meanwhile: what the file holds is the recording
        if (r.state === "recording" && !rec.live[r.id]) { try { r.bytes = fs.statSync(recFile(r)).size; } catch (e) {} r.state = r.bytes ? "done" : "failed"; }
        if (r.state === "scheduled") recSchedule(r, now);
    });
    recSave();
    left.forEach(recSaveAt);
    return dir;
}
function recSave() {
    if (!rec.dir) return;
    recSaveAt(rec.dir);
}
// at: the place whose list is written, with its own recordings only
function recSaveAt(at) {
    var l = rec.list.filter(function (r) { return (r.at || rec.dir) === at; });
    try { require("fs").writeFileSync(at + "/rec.json", JSON.stringify({ v: 1, list: l }, function (k, v) { return k === "at" ? undefined : v; })); } catch (e) { log("recordings: " + e.message); }
}
/* (3.6, #225) What was written goes to the drive at once, not when the TV finds the time: a drive unplugged in the minutes
   after a recording had neither the file nor its folder */
function recFlush(fd) {
    var fs = require("fs"), dir = rec.dir;
    function one(path, next) {
        fs.open(path, "r", function (e, f) { if (e) { next(); return; } fs.fsync(f, function () { fs.close(f, function () { next(); }); }); });
    }
    function rest() { if (dir) one(dir + "/rec.json", function () { one(dir, function () { one(dir.slice(0, dir.lastIndexOf("/")), function () { log("recordings: all of it is on the disk now"); }); }); }); }
    if (fd === null || fd === undefined) { rest(); return; }
    fs.fsync(fd, function (e) { if (e) log("recordings, fsync: " + e.message); fs.close(fd, function () { rest(); }); });
}
function recFile(r) { return (r.at || rec.dir) + "/" + r.id + "." + (r.ext || "ts"); }       // (2.4) .mp4: an HLS channel in fMP4
function recSchedule(r, now) {
    if (r.end <= now) { r.state = "failed"; r.err = "missed"; return; }
    clearTimeout(rec.timers[r.id]);
    rec.timers[r.id] = setTimeout(function () { delete rec.timers[r.id]; recBegin(r); }, Math.max(0, r.start - now));
}
function recBegin(r) {
    if (!rec.dir || r.state === "done" || r.stopped) return;
    var fs = require("fs");
    r.state = "recording"; r.err = ""; r.began = r.began || Date.now();
    var job = rec.live[r.id] = { r: r, fd: null, rq: null, retries: 0, stopped: false };
    try { job.fd = fs.openSync(recFile(r), "a"); } catch (e) { r.state = "failed"; r.err = "disk: " + e.message; delete rec.live[r.id]; recSave(); return; }
    rec.timers[r.id] = setTimeout(function () { recEnd(r, ""); }, Math.max(1000, r.end - Date.now()));
    recSave();
    log("recording " + r.id + " (" + String(r.ch || "").slice(0, 40) + ") until " + hms(r.end, false));
    recGo(job);
}
// (2.4) the address to record: an HLS one (m3u8) goes to the HLS recorder below; the HLS one an Xtream .ts was made from
// when the panel refused its .ts (job.alt)
function recGo(job) {
    var u = job.alt ? job.r.alt : job.r.url;
    if (hlsIs(u)) hlsStart(job, u, null, u); else recOpen(job, u, 0, false);
}
function recOpen(job, target, hops, insecure) {
    var r = job.r, lib = /^https:/i.test(target) ? https : http, rq;
    try {
        // (2.4) the User-Agent the playlist's server is asked with (Settings, or the one it let in: core.js), as the player
        rq = lib.get(reqOpts(target, { headers: { "User-Agent": r.ua || UA, "Accept": "*/*", "Connection": "keep-alive" }, rejectUnauthorized: !insecure }), function (res) {
            if (!insecure) tlsVerified(target);
            if (job.stopped) { res.destroy(); return; }
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) {
                res.resume();
                var next = res.headers.location;
                if (!/^https?:/i.test(next)) next = new URL(next, target).toString();
                recOpen(job, next, hops + 1, insecure);
                return;
            }
            if (res.statusCode !== 200) { res.resume(); recRetry(job, "HTTP " + res.statusCode); return; }
            // (2.4) an address that answers an HLS playlist (said by its type, or by its first bytes): recorded as HLS
            if (/mpegurl/i.test(String(res.headers["content-type"] || ""))) { recPlaylist(job, res, target, null); return; }
            var rest = null, synced = false, first = true;
            res.on("data", function (c) {
                if (job.stopped) return;
                if (first) { first = false; if (c.slice(0, 7).toString("ascii") === "#EXTM3U") { ["data", "end", "error"].forEach(function (k) { res.removeAllListeners(k); }); recPlaylist(job, res, target, c); return; } }
                if (rest) { c = Buffer.concat([rest, c]); rest = null; }
                if (!synced) {                                     // start on a packet (0x47 every 188 bytes)
                    var k = 0;
                    while (k + 376 < c.length && !(c[k] === 0x47 && c[k + 188] === 0x47 && c[k + 376] === 0x47)) k++;
                    if (k + 376 >= c.length) { rest = c; return; }
                    c = c.slice(k); synced = true;
                }
                var whole = c.length - (c.length % 188);
                if (whole < c.length) rest = c.slice(whole);
                if (!whole) return;
                try { require("fs").writeSync(job.fd, c, 0, whole); r.bytes = (r.bytes || 0) + whole; }
                catch (e) { recEnd(r, "disk: " + e.message); return; }
                if (job.retries && Date.now() - (job.okSince || 0) > 60000) job.retries = 0;
                job.okSince = job.okSince || Date.now();
            });
            res.on("end", function () { if (!job.stopped) recRetry(job, "the channel stopped"); });
            res.on("error", function (e) { if (!job.stopped) recRetry(job, e.message); });
        });
        rq.on("error", function (e) {
            if (job.stopped) return;
            if (!insecure && /^https:/i.test(target) && TLS_RETRY.test(String(e.code || e.message)) && tlsMayRelax(target)) { recOpen(job, target, hops, true); return; }
            recRetry(job, e.message);
        });
        rq.setTimeout(30000, function () { try { rq.destroy(new Error("timeout")); } catch (e) {} });
        job.rq = rq;
    } catch (e) { recRetry(job, e.message); }
}
// cut while recording: opened again until the end (every 5 s, then 30 s after 10 tries); what was written stays
// (2.5.6) a name the provider doesn't let in: refused, or its connection cut (core.js cut)
function uaCut(why) { return /reset|hang up|end of (stream|file)|EPIPE/i.test(why); }
function uaRefused(why) { return /^HTTP 4\d\d$/.test(why) && !/^HTTP 4(29|58)$/.test(why); }
function recRetry(job, why) {
    if (job.stopped) return;
    if (job.shift) { tsFail(job.shift, why); return; }
    job.okSince = 0;
    job.r.err = why;
    if (!job.r.bytes && !job.r.ua && (uaRefused(why) || uaCut(why))) {             // (2.5.6) as tsFail: a name the provider lets in
        job.r.ua = VLC_UA;
        log("recording " + job.r.id + ": " + why + ", asked again as VLC");
        recGo(job);
        return;
    }
    // (2.4) a panel that gives no MPEG-TS (an Xtream link asked in .ts, made from its HLS one): its HLS address, when
    // nothing was written yet and the answer said no (not a busy account: 429, 458)
    if (!job.r.bytes && job.r.alt && !job.alt && /^HTTP 4\d\d$/.test(why) && !/^HTTP 4(29|58)$/.test(why)) {
        job.alt = true;
        log("recording " + job.r.id + ": " + why + " for MPEG-TS, recorded from its HLS address");
        recGo(job);
        return;
    }
    var wait = ++job.retries > 10 ? 30000 : 5000;
    if (job.retries === 1 || job.retries % 10 === 0) log("recording " + job.r.id + ": " + why + ", again in " + wait / 1000 + " s");
    setTimeout(function () { if (!job.stopped && rec.live[job.r.id] === job) recGo(job); }, wait);
}
function recEnd(r, why) {
    if (r.shift) { tsEnd(r.shift, why); return; }                 // (2.5.6) not a recording: a channel kept by the timeshift
    var job = rec.live[r.id];
    clearTimeout(rec.timers[r.id]); delete rec.timers[r.id];
    if (job) {
        job.stopped = true;
        clearTimeout(job.timer);
        try { if (job.rq) job.rq.destroy(); } catch (e) {}
        try { hlsIndex(job, true); } catch (e) {}
        delete rec.live[r.id];
        if (job.hls) log("recording " + r.id + ": " + job.hls.ok + " HLS pieces written, " + job.hls.missed + " missed" + (job.hls.restarts ? ", the stream started again " + job.hls.restarts + " times" : ""));
    }
    r.state = r.bytes ? "done" : "failed";
    if (why) r.err = why; else if (r.state === "done") r.err = "";
    r.ended = Date.now();
    recSave();
    if (job) { recFlush(job.fd); job.fd = null; }
    log("recording " + r.id + " " + r.state + " (" + Math.round((r.bytes || 0) / 1048576) + " MB)" + (why ? ": " + why : ""));
}
function recBusy() { return Object.keys(rec.live).length > 0 || Object.keys(rec.timers).length > 0; }
// (2.4) ext: an HLS channel in fMP4 is an .mp4; tag: the app's mark of the channel (recordings.js: one that can't be recorded)
function recPublic(r) { return { id: r.id, ch: r.ch, title: r.title, start: r.start, end: r.end, state: r.state, bytes: r.bytes || 0, err: r.err || "", logo: r.logo || "", ext: r.ext || "ts", tag: r.tag || "" }; }
// a recording read back: the file as it is now (it may still grow), with Range for seeking
function recServe(req, res, r) {
    var fs = require("fs"), f = recFile(r), size = 0;
    try { size = fs.statSync(f).size; } catch (e) { send(res, 404, { error: "gone" }); return; }
    var m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ""), a = m ? +m[1] : 0, b = m && m[2] ? Math.min(+m[2], size - 1) : size - 1;
    if (a >= size) { res.writeHead(416, { "Content-Range": "bytes */" + size }); res.end(); return; }
    cors(res);
    // (2.4.2) no Object.assign: webOS 4's Node 0.12 has none (a recording answered 500 there)
    var head = { "Content-Type": r.ext === "mp4" ? "video/mp4" : "video/mp2t", "Accept-Ranges": "bytes", "Content-Length": b - a + 1, "Cache-Control": "no-store" };
    if (m) head["Content-Range"] = "bytes " + a + "-" + b + "/" + size;
    res.writeHead(m ? 206 : 200, head);
    var st = fs.createReadStream(f, { start: a, end: b });
    st.on("error", function () { try { res.end(); } catch (e) {} });
    req.on("close", function () { try { st.destroy(); } catch (e) {} });
    st.pipe(res);
}

/* ---------- (2.4) HLS channels recorded too ----------
   A user's channels all came in HLS (m3u8): Record said "not possible". Here the playlist is read (a master: its best
   picture up to 1080p, the same one at each reading), then again every target duration, and each new piece is written
   once, in the order of its sequence number, to the recording's file: MPEG-TS pieces to the .ts, fMP4 pieces (EXT-X-MAP)
   after their init, written once, to an .mp4. AES-128 pieces are decrypted with their key. DRM (SAMPLE-AES, a key
   system), a key that can't be read, a sound sent apart from the picture: stopped, with a word the app shows
   (recordings.js errText). One piece at a time, written as it comes: never more than a piece's few KB in memory. */
var HLS_EDGE = 3, HLS_MAX_LIST = 4 * 1024 * 1024, HLS_MAX_H = 1080, HLS_IDX = 65536;
function hlsIs(u) { return /\.m3u8(\?|#|$)/i.test(String(u || "").split("#")[0]) || /[?&](format|output|type)=m3u8/i.test(String(u || "")); }
function hlsErr(msg, end) { var e = new Error(msg); if (end) e.end = end; return e; }
// one request of the recorder: its User-Agent, redirects followed, the answer as it comes (30 s without a byte: cut)
function recGet(job, target, range, cb, hops, insecure) {
    hops = hops || 0;
    var lib = /^https:/i.test(target) ? https : http, done = false, rq = null;
    function finish(err, res) { if (done) return; done = true; clearTimeout(timer); cb(err, res, target); }
    var timer = setTimeout(function () { try { rq.abort(); } catch (e) {} finish(new Error("timeout")); }, 20000);
    try {
        var hd = { "User-Agent": job.r.ua || UA, "Accept": "*/*" };
        if (range) hd.Range = range;
        rq = lib.get(reqOpts(target, { headers: hd, rejectUnauthorized: !insecure }), function (res) {
            if (!insecure) tlsVerified(target);
            if (done || job.stopped) { res.resume(); try { rq.abort(); } catch (e) {} finish(new Error("stopped")); return; }
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) {
                res.resume(); done = true; clearTimeout(timer);
                var next = "";
                try { next = new URL(res.headers.location, target).toString(); } catch (e) {}
                if (!next) { cb(new Error("bad redirect")); return; }
                recGet(job, next, range, cb, hops + 1, insecure);
                return;
            }
            res.setTimeout(30000, function () { try { rq.abort(); } catch (e) {} res.emit("aborted"); });
            finish(null, res);
        });
        rq.on("error", function (e) {
            if (done) return;
            if (noV6Route(e)) { done = true; clearTimeout(timer); useIpv4(e, target); recGet(job, target, range, cb, hops, insecure); return; }
            if (!insecure && /^https:/i.test(target) && TLS_RETRY.test(String(e.code || e.message)) && tlsMayRelax(target)) { done = true; clearTimeout(timer); recGet(job, target, range, cb, hops, true); return; }
            finish(e);
        });
        job.rq = rq;
    } catch (e) { finish(e); }
}
// an answer's body passed on as it comes: cb(err) once, with an error when it was cut before its end
function recBody(job, res, onData, cb) {
    var got = 0, len = parseInt(res.headers["content-length"], 10), over = false;
    function end(err) { if (over) return; over = true; cb(err); }
    res.on("data", function (c) {
        if (over) return;
        if (job.stopped) { end(new Error("stopped")); return; }
        got += c.length;
        try { onData(c); } catch (e) { end(e); try { res.destroy(); } catch (x) {} }
    });
    res.on("end", function () { end(len >= 0 && got < len ? new Error("cut") : null); });
    res.on("aborted", function () { end(new Error("cut")); });
    res.on("error", function (e) { end(e); });
    res.on("close", function () { end(new Error("cut")); });
}
// a playlist, a key or an init piece: whole, max bytes at most
function recSmall(job, url, range, max, cb) {
    recGet(job, url, range, function (err, res, final) {
        if (err) { cb(err); return; }
        if (res.statusCode !== 200 && res.statusCode !== 206) { res.resume(); var e = new Error("HTTP " + res.statusCode); e.status = res.statusCode; cb(e); return; }
        var chunks = [], size = 0;
        recBody(job, res, function (c) { size += c.length; if (size > max) throw new Error("too big"); chunks.push(c); }, function (err2) {
            if (err2) cb(err2); else cb(null, Buffer.concat(chunks), final);
        });
    });
}
function hlsAttrs(s) {
    var o = {}, re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g, m;
    while ((m = re.exec(s))) o[m[1]] = m[2].charAt(0) === "\"" ? m[2].slice(1, -1) : m[2];
    return o;
}
function hlsRange(v, after) {
    var m = /^(\d+)(?:@(\d+))?/.exec(String(v || ""));
    return m ? { n: +m[1], o: m[2] !== undefined ? +m[2] : after } : null;
}
/* a playlist read: a master ({ master, vars: [{ bw, h, uri, audio, inf }], media: [{ type, group, uri, lang, name, def }] }) or a
   media one ({ target, dseq, segs: [{ seq, uri, key, map, disc, range, dur, pdt }], end }); null when it is not one */
function hlsParse(text, base) {
    var lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/);
    if (!/^#EXTM3U/.test((lines[0] || "").trim())) return null;
    var p = { master: false, vars: [], media: [], target: 0, dseq: 0, segs: [], end: false };
    var seq = 0, key = null, map = null, disc = false, range = null, inf = null, ends = {}, dur = 0, pdt = 0;
    function abs(u) { try { return new URL(u, base).toString(); } catch (e) { return ""; } }
    for (var i = 1; i < lines.length; i++) {
        var t = lines[i].trim(), a;
        if (!t) continue;
        if (t.charAt(0) !== "#") {
            var u = abs(t);
            if (!u) continue;
            if (inf) { p.vars.push({ bw: +inf.BANDWIDTH || 0, h: +((/x(\d+)/.exec(inf.RESOLUTION || "") || [])[1] || 0), uri: u, audio: inf.AUDIO || "", inf: inf }); inf = null; continue; }
            if (range && range.o < 0) range.o = ends[u] || 0;
            if (range) ends[u] = range.o + range.n;
            p.segs.push({ seq: seq++, uri: u, key: key, map: map, disc: disc, range: range, dur: dur, pdt: pdt });
            if (pdt) pdt += dur * 1000;
            disc = false; range = null; dur = 0;
            continue;
        }
        var c = t.indexOf(":"), tag = (c < 0 ? t : t.slice(0, c)).toUpperCase(), v = c < 0 ? "" : t.slice(c + 1);
        if (tag === "#EXT-X-STREAM-INF") { p.master = true; inf = hlsAttrs(v); }
        else if (tag === "#EXT-X-MEDIA") { a = hlsAttrs(v); p.media.push({ type: a.TYPE || "", group: a["GROUP-ID"] || "", uri: a.URI ? abs(a.URI) : "", lang: a.LANGUAGE || "", name: a.NAME || "", def: /^YES$/i.test(a.DEFAULT || "") }); }
        else if (tag === "#EXT-X-TARGETDURATION") p.target = parseFloat(v) || 0;
        else if (tag === "#EXTINF") dur = parseFloat(v) || 0;
        else if (tag === "#EXT-X-MEDIA-SEQUENCE") seq = parseInt(v, 10) || 0;
        else if (tag === "#EXT-X-DISCONTINUITY") { disc = true; pdt = 0; }
        else if (tag === "#EXT-X-DISCONTINUITY-SEQUENCE") p.dseq = parseInt(v, 10) || 0;
        else if (tag === "#EXT-X-PROGRAM-DATE-TIME") pdt = Date.parse(v.trim().replace(/([+-]\d\d)(\d\d)$/, "$1:$2")) || 0;
        else if (tag === "#EXT-X-BYTERANGE") range = hlsRange(v, -1);
        else if (tag === "#EXT-X-ENDLIST") p.end = true;
        else if (tag === "#EXT-X-KEY") {
            a = hlsAttrs(v);
            var method = String(a.METHOD || "NONE").toUpperCase(), fmt = String(a.KEYFORMAT || "identity").toLowerCase();
            // AES-128 with its key at an address: decrypted here; anything else (SAMPLE-AES, a DRM's key system): DRM
            key = method === "NONE" ? null : method === "AES-128" && fmt === "identity" && a.URI ? { m: method, uri: abs(a.URI), iv: a.IV || "" } : { m: "DRM" };
        } else if (tag === "#EXT-X-MAP") { a = hlsAttrs(v); map = a.URI ? { uri: abs(a.URI), range: a.BYTERANGE ? hlsRange(a.BYTERANGE, 0) : null, key: key } : null; }
    }
    return p;
}
// the picture to record: the best up to 1080p (the smallest above when there is none), the same one at each reading
function hlsPick(vars, want, most) {
    var i, best = null, ok = vars.filter(function (v) { return !v.h || v.h <= most; });
    if (want) for (i = 0; i < vars.length; i++) if (vars[i].bw === want.bw && vars[i].h === want.h) return vars[i];
    (ok.length ? ok : vars).forEach(function (v) {
        if (!best || (ok.length ? v.bw > best.bw : v.h < best.h || (v.h === best.h && v.bw > best.bw))) best = v;
    });
    return best;
}
// a piece's IV: given by the key, or its sequence number (RFC 8216, 5.2)
function hlsIv(k, seq) {
    var iv = Buffer.alloc(16), h = String(k.iv || "").replace(/^0x/i, "");
    if (/^[0-9a-f]{1,32}$/i.test(h)) { while (h.length < 32) h = "0" + h; return Buffer.from(h, "hex"); }
    iv.writeUInt32BE(Math.floor(seq / 4294967296) >>> 0, 8);
    iv.writeUInt32BE(seq >>> 0, 12);
    return iv;
}
/* The stream types an MPEG-TS piece's PMT lists (null: not found in these bytes). A master that sends its sound apart
   (EXT-X-MEDIA with an address) may still put it in the picture's pieces: only those without any are refused */
function tsTypes(b) {
    var pmt = -1;
    for (var i = 0; i + 188 <= b.length; i += 188) {
        if (b[i] !== 0x47 || !(b[i + 1] & 0x40)) continue;
        var pid = ((b[i + 1] & 0x1f) << 8) | b[i + 2], o = i + 4;
        if (b[i + 3] & 0x20) o += 1 + b[i + 4];
        if (o >= i + 188) continue;
        o += 1 + b[o];
        if (o + 12 > i + 188) continue;
        var end = Math.min(o + 3 + (((b[o + 1] & 0x0f) << 8) | b[o + 2]) - 4, i + 188);
        if (pid === 0 && pmt < 0) {
            for (var k = o + 8; k + 4 <= end; k += 4) if ((b[k] << 8) | b[k + 1]) { pmt = ((b[k + 2] & 0x1f) << 8) | b[k + 3]; break; }
        } else if (pid === pmt) {
            var types = [];
            for (var j = o + 12 + (((b[o + 10] & 0x0f) << 8) | b[o + 11]); j + 5 <= end; j += 5 + (((b[j + 3] & 0x0f) << 8) | b[j + 4])) types.push(b[j]);
            return types;
        }
    }
    return null;
}
function tsHasSound(types) {
    return !types || types.some(function (t) { return [0x03, 0x04, 0x06, 0x0f, 0x11, 0x1c, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x8a].indexOf(t) >= 0; });
}
/* (2.4) fMP4 pieces keep the stream's own clock (a channel on air for hours: its first piece at 48 s, or at 5 h): each
   fragment's time (tfdt) is moved so the recording starts at 0, as an .mp4 player expects (one waited for that time, or
   showed a length of 5 h). One origin for every track (their own timescales, from the init), so they stay in sync */
function mp4Boxes(b, s, e, fn) {
    while (s + 8 <= e) {
        var size = b.readUInt32BE(s), type = b.toString("ascii", s + 4, s + 8), hl = 8;
        if (size === 1) { if (s + 16 > e) return; size = b.readUInt32BE(s + 8) * 4294967296 + b.readUInt32BE(s + 12); hl = 16; }
        else if (size === 0) size = e - s;
        if (size < hl || s + size > e) return;
        fn(type, s + hl, s + size);
        s += size;
    }
}
// track_ID: timescale, from the init's moov (tkhd, mdhd); ref: the picture's track (hdlr vide), else the first one
function mp4Scales(init) {
    var out = { ref: 0 };
    mp4Boxes(init, 0, init.length, function (t, s, e) {
        if (t !== "moov") return;
        mp4Boxes(init, s, e, function (t2, s2, e2) {
            if (t2 !== "trak") return;
            var id = 0, sc = 0, vide = false;
            mp4Boxes(init, s2, e2, function (t3, s3, e3) {
                if (t3 === "tkhd") id = init.readUInt32BE(s3 + (init[s3] === 1 ? 20 : 12));
                else if (t3 === "mdia") mp4Boxes(init, s3, e3, function (t4, s4) {
                    if (t4 === "mdhd") sc = init.readUInt32BE(s4 + (init[s4] === 1 ? 20 : 12));
                    else if (t4 === "hdlr") vide = init.toString("ascii", s4 + 8, s4 + 12) === "vide";
                });
            });
            if (id && sc) { out[id] = sc; if (!out.ref || (vide && !out.vide)) { out.ref = id; out.vide = vide; } }
        });
    });
    return out;
}
function mp4Moof(job, b) {
    var h = job.hls, sc = h.scales || {}, trafs = [];
    mp4Boxes(b, 8, b.length, function (t, s, e) {
        if (t !== "traf") return;
        var id = 0, at = -1;
        mp4Boxes(b, s, e, function (t2, s2) { if (t2 === "tfhd") id = b.readUInt32BE(s2 + 4); else if (t2 === "tfdt") at = s2; });
        if (at >= 0) trafs.push({ at: at, v1: b[at] === 1, sc: sc[id] || 90000, id: id });
    });
    trafs.forEach(function (x) { x.t = x.v1 ? b.readUInt32BE(x.at + 4) * 4294967296 + b.readUInt32BE(x.at + 8) : b.readUInt32BE(x.at + 4); });
    // a piece's first moof: at a discontinuity, or a jump of more than 10 s, its times go on from the last piece's end
    if (h.firstMoof && trafs.length) {
        var t = Math.min.apply(Math, trafs.map(function (x) { return x.t / x.sc; }));
        h.firstMoof = false;
        if (h.origin === undefined) h.origin = t;
        else if (h.nextT !== undefined && (h.pieceDisc || Math.abs(t - h.origin - h.nextT) > 10)) h.origin = t - h.nextT;
        h.pieceStart = t - h.origin;
    }
    trafs.forEach(function (x) {
        var n = Math.max(0, Math.round(x.t - h.origin * x.sc));
        if (h.pieceT === null && x.id === sc.ref) h.pieceT = n;
        if (x.v1) { b.writeUInt32BE(Math.floor(n / 4294967296) >>> 0, x.at + 4); b.writeUInt32BE(n % 4294967296, x.at + 8); }
        else b.writeUInt32BE(n % 4294967296, x.at + 4);
    });
    return b;
}
/* a piece's boxes as they come: a moof held whole (a few KB) to move its times, the rest written on. Its sidx is left
   out: it tells a player the times and sizes of that piece alone (ExoPlayer took the first one for the whole file) */
function mp4Piece(job) {
    var head = null, left = 0, box = null, boxLen = 0, skip = false;
    return function (c) {
        while (c.length) {
            if (left > 0) { var n = Math.min(left, c.length); if (!skip) recWrite(job, c.slice(0, n)); left -= n; c = c.slice(n); continue; }
            if (box) {
                var take = c.slice(0, boxLen - box.length);
                box = Buffer.concat([box, take]); c = c.slice(take.length);
                if (box.length === boxLen) { recWrite(job, mp4Moof(job, box)); box = null; }
                continue;
            }
            head = head ? Buffer.concat([head, c]) : c;
            c = head.slice(0, 0);
            if (head.length < 8 || (head.readUInt32BE(0) === 1 && head.length < 16)) return;
            var size = head.readUInt32BE(0), type = head.toString("ascii", 4, 8), hl = 8;
            if (size === 1) { size = head.readUInt32BE(8) * 4294967296 + head.readUInt32BE(12); hl = 16; }
            c = head; head = null;
            skip = type === "sidx";
            if (type === "moof" && job.hls.pieceMoof === null) job.hls.pieceMoof = job.size;      // where the index points
            if (size === 0) left = Infinity;
            else if (size < hl) throw hlsErr("not fMP4", "format");
            else if (type === "moof" && size <= 4194304) { box = c.slice(0, 0); boxLen = size; }
            else left = size;
        }
    };
}
// (2.4) an fMP4 recording is an .mp4: the file changes name while nothing is in it yet
function recExt(job, ext) {
    var fs = require("fs"), r = job.r;
    if ((r.ext || "ts") === ext) return true;
    if (job.shift) return false;                                   // the timeshift is one MPEG-TS stream
    if (r.bytes) return false;
    try { fs.closeSync(job.fd); } catch (e) {}
    try { fs.unlinkSync(recFile(r)); } catch (e) {}
    if (ext === "ts") delete r.ext; else r.ext = ext;
    if (!recRw(job)) return false;
    recSave();
    return true;
}
/* The HLS recorder writes at known places (r+): a piece cut on the way is taken off the file again. Windows too, where a
   file opened to append can't be cut (a piece asked again was in the file twice) */
function recRw(job) {
    if (job.shift) return true;
    var fs = require("fs");
    try { if (job.fd !== null) fs.closeSync(job.fd); } catch (e) {}
    job.fd = null;
    try { job.fd = fs.openSync(recFile(job.r), "r+"); } catch (e) { try { job.fd = fs.openSync(recFile(job.r), "w+"); } catch (x) { return false; } }
    try { job.size = fs.fstatSync(job.fd).size; } catch (e) { job.size = 0; }
    return true;
}
// (2.4) an address that answered a playlist instead of MPEG-TS: read whole, then recorded as HLS (asked again at it)
function recPlaylist(job, res, target, first) {
    var chunks = first ? [first] : [], size = first ? first.length : 0;
    recBody(job, res, function (c) { size += c.length; if (size > HLS_MAX_LIST) throw new Error("too big"); chunks.push(c); }, function (err) {
        if (job.stopped) return;
        if (err) { recRetry(job, err.message); return; }
        hlsStart(job, job.alt ? job.r.alt : job.r.url, Buffer.concat(chunks).toString("utf8"), target);
    });
}
function hlsStart(job, url, text, final) {
    var r = job.r;
    if (!job.hls) {
        if (!recRw(job)) { recEnd(r, "disk"); return; }
        job.hls = { list: url, media: null, want: null, next: -1, lastUri: "", kind: "", keys: {}, mapId: "", mapBuf: null,
                    fails: 0, mediaFails: 0, ok: 0, missed: 0, restarts: 0, apart: false, probe: null, runFails: 0 };
        log("recording " + r.id + ": HLS");
    } else job.hls.list = url;
    if (text) hlsGot(job, url, text, final, Date.now()); else hlsLoad(job);
}
function hlsLoad(job) {
    if (job.stopped) return;
    var h = job.hls, url = h.media || h.list, t0 = Date.now();
    recSmall(job, url, "", HLS_MAX_LIST, function (err, buf, final) {
        if (job.stopped) return;
        if (err) {
            // the picture's own address may have expired (a token in it): the master again after 3 tries
            if (h.media && ++h.mediaFails >= 3) { h.media = null; h.mediaFails = 0; }
            hlsLater(job, err.message);
            return;
        }
        hlsGot(job, url, buf.toString("utf8"), final, t0);
    });
}
// the playlist could not be read: again in 2, 4, 8, 16, then every 30 s, until the end
function hlsLater(job, why) {
    var h = job.hls, wait = Math.min(30000, 1000 * Math.pow(2, Math.min(5, ++h.fails)));
    if (job.shift && job.shift.onFirst) { tsFail(job.shift, why); return; }
    if (job.shift && h.fails > 7) { tsEnd(job.shift, why); return; }                              // about 2 minutes without its playlist
    job.r.err = why;
    if (h.fails === 1 || h.fails % 10 === 0) log("recording " + job.r.id + ": " + why + ", the playlist again in " + wait / 1000 + " s");
    clearTimeout(job.timer);
    job.timer = setTimeout(function () { hlsLoad(job); }, wait);
}
function hlsGot(job, url, text, final, t0) {
    var h = job.hls, r = job.r, p = hlsParse(text, final);
    if (!p) { hlsLater(job, "not a playlist"); return; }
    if (p.master) {
        var v = hlsPick(p.vars, h.want, job.shift ? 2160 : HLS_MAX_H);
        if (!v) { hlsLater(job, "no picture in the playlist"); return; }
        if (!h.want) log("recording " + r.id + ": " + p.vars.length + " pictures, " + (v.h ? v.h + "p at " : "") + Math.round(v.bw / 1000) + " kb/s chosen");
        h.want = { bw: v.bw, h: v.h };
        // its sound apart: every rendition of its group has its own address (none in the picture's pieces, RFC 8216 4.3.4.1)
        var snd = p.media.filter(function (m) { return /^AUDIO$/i.test(m.type) && m.group === v.audio; });
        h.apart = !!v.audio && snd.length > 0 && snd.every(function (m) { return !!m.uri; });
        h.snd = h.apart ? snd : null; h.inf = v.inf;                  // (2.5.7) for the timeshift (rawGo)
        if (h.media === v.uri && url === v.uri) { hlsLater(job, "a master playlist in a loop"); return; }
        h.media = v.uri;
        hlsLoad(job);
        return;
    }
    h.fails = 0; h.mediaFails = 0; h.td = p.target;
    /* (2.5.7) a panel that sends the player on to an address made for it (a token, a session): that one is read again, as
       players do. Asked at the first one each time, a provider counted a new viewer at every reading */
    if (!h.media && final && final !== h.list) h.media = final;
    var segs = p.segs;
    if (!segs.length) { hlsNext(job, p, t0, false); return; }
    if (segs.some(function (s) { return s.key && s.key.m === "DRM"; })) { recEnd(r, "drm"); return; }
    var kind = segs[segs.length - 1].map ? "mp4" : "ts";
    if (h.kind !== kind) {
        if (!recExt(job, kind)) { recEnd(r, h.kind || job.shift ? "format" : "disk"); return; }
        h.kind = kind;
        h.mapId = ""; h.mapBuf = null;
        if (kind === "mp4" && h.apart) { recEnd(r, "audio"); return; }
    }
    var from = 0, first = segs[0].seq, last = segs[segs.length - 1].seq;
    if (h.next < 0) from = Math.max(0, segs.length - HLS_EDGE);                 // the live edge, as players start
    else if (last < h.next - 1) {
        // the numbers went back: the stream started again (from 0, or another server). After the last piece written
        // when it is still listed, else at the live edge
        from = -1;
        for (var i = segs.length - 1; i >= 0 && from < 0; i--) if (segs[i].uri === h.lastUri) from = i + 1;
        if (from < 0) from = Math.max(0, segs.length - HLS_EDGE);
        h.restarts++;
        log("recording " + r.id + ": the HLS stream started again (piece " + first + " after " + (h.next - 1) + ")");
    } else {
        if (first > h.next) { h.missed += first - h.next; log("recording " + r.id + ": " + (first - h.next) + " HLS pieces gone before they were read"); }
        while (from < segs.length && segs[from].seq < h.next) from++;
    }
    var todo = segs.slice(from);
    hlsWrite(job, todo, 0, 0, function () {
        // (2.5.6) the timeshift: none of its first pieces could be read, the channel plays without it
        if (job.shift && job.shift.onFirst && todo.length) { tsFail(job.shift, job.r.err || "no piece"); return; }
        hlsNext(job, p, t0, todo.length > 0);
    });
}
// the next reading: a target duration after the last one when it brought new pieces, half of it when not (RFC 8216 6.3.4)
function hlsNext(job, p, t0, changed) {
    if (job.stopped) return;
    var td = Math.max(1, Math.min(30, p.target || 6)) * 1000, wait = p.end && !changed ? 10000 : (changed ? td : td / 2) - (Date.now() - t0);
    if (p.end && !changed) job.r.err = "the channel stopped";
    clearTimeout(job.timer);
    job.timer = setTimeout(function () { hlsLoad(job); }, Math.max(500, wait));
}
// the new pieces, one after the other; one that fails is asked 3 times more (1, 2, 3 s later), then left (its absence noted)
function hlsWrite(job, todo, i, tries, done) {
    if (job.stopped) return;
    if (i >= todo.length) { done(); return; }
    var s = todo[i], h = job.hls, r = job.r;
    hlsSeg(job, s, function (err) {
        if (job.stopped) return;
        if (err && err.end) { recEnd(r, err.end); return; }
        if (err && err.disk) { recEnd(r, "disk: " + err.message); return; }
        if (err && err.status !== 404 && err.status !== 410 && tries < (job.shift && job.shift.onFirst ? 1 : 3)) {
            clearTimeout(job.timer);
            job.timer = setTimeout(function () { hlsWrite(job, todo, i, tries + 1, done); }, 1000 * (tries + 1));
            return;
        }
        h.next = s.seq + 1; h.lastUri = s.uri;
        if (err) {
            h.missed++; r.err = err.message;
            log("recording " + r.id + ": HLS piece " + s.seq + " left out (" + err.message + ")");
            // the network is gone: the playlist again (it waits longer and longer), not each piece of it
            if (++h.runFails >= 2 && err.status === undefined) { h.runFails = 0; done(); return; }
        } else { h.ok++; h.runFails = 0; r.err = ""; }
        hlsWrite(job, todo, i + 1, 0, done);
    });
}
function hlsSeg(job, s, cb) {
    if (s.disc && job.hls.ok) log("recording " + job.r.id + ": HLS discontinuity at piece " + s.seq);
    hlsMap(job, s, function (err) {
        if (err) { cb(err); return; }
        if (!s.key) { hlsPiece(job, s, null, cb); return; }
        hlsKey(job, s.key, function (err2, key) { if (err2) cb(err2); else hlsPiece(job, s, key, cb); });
    });
}
// an AES-128 key: 16 bytes, kept while it is used. One the server refuses, or that isn't one: the recording stops
function hlsKey(job, k, cb) {
    var h = job.hls;
    if (h.keys[k.uri]) { cb(null, h.keys[k.uri]); return; }
    recSmall(job, k.uri, "", 4096, function (err, buf) {
        if (err) { if (err.status) err.end = "key"; cb(err); return; }
        if (buf.length !== 16) { cb(hlsErr("key of " + buf.length + " bytes", "key")); return; }
        if (Object.keys(h.keys).length >= 8) h.keys = {};
        h.keys[k.uri] = buf;
        cb(null, buf);
    });
}
function hlsDecrypt(key, iv, buf) {
    var d = crypto.createDecipheriv("aes-128-cbc", key, iv);
    return Buffer.concat([d.update(buf), d.final()]);
}
function recWrite(job, buf) {
    if (job.stopped || !buf.length) return;
    if (job.shift) { job.hold.push(buf); job.size += buf.length; return; }
    try { require("fs").writeSync(job.fd, buf, 0, buf.length, job.size); } catch (e) { e.disk = true; throw e; }
    job.size += buf.length; job.r.bytes = (job.r.bytes || 0) + buf.length;
}
// fMP4: the init piece first, once; another one later (a new format) can't follow in the same file
function hlsMap(job, s, cb) {
    var h = job.hls, m = s.map;
    if (!m || h.kind !== "mp4") { cb(null); return; }
    var id = m.uri + "@" + (m.range ? m.range.o + "+" + m.range.n : "");
    if (h.mapId === id) { cb(null); return; }
    recSmall(job, m.uri, m.range ? "bytes=" + m.range.o + "-" + (m.range.o + m.range.n - 1) : "", 4 * 1024 * 1024, function (err, buf) {
        if (err) { cb(err); return; }
        function use(b) {
            if (h.mapBuf && !b.equals(h.mapBuf)) { cb(hlsErr("another format", "format")); return; }
            try {
                if (!h.mapBuf) {
                    if (job.size) { cb(hlsErr("init after pieces", "format")); return; }
                    recWrite(job, b);
                    // room for the index (hlsIndex): a free box until it is written
                    var room = Buffer.alloc(HLS_IDX);
                    room.writeUInt32BE(HLS_IDX, 0); room.write("free", 4, 4, "ascii");
                    recWrite(job, room);
                    h.idxAt = b.length; h.frags = [];
                }
            } catch (e) { cb(e); return; }
            h.mapId = id; h.mapBuf = b; h.scales = mp4Scales(b);
            cb(null);
        }
        if (!m.key) { use(buf); return; }
        if (m.key.m === "DRM") { cb(hlsErr("drm", "drm")); return; }
        hlsKey(job, m.key, function (err2, key) {
            if (err2) { cb(err2); return; }
            try { use(hlsDecrypt(key, hlsIv(m.key, s.seq), buf)); } catch (e) { cb(hlsErr(e.message, "key")); }
        });
    });
}
/* A piece, written as it comes (decrypted as it comes). MPEG-TS: from its first packet, whole packets only. Cut on
   the way: what it wrote is taken off the file (asked again, it is written once) */
function hlsPiece(job, s, key, cb) {
    var h = job.hls, at = job.size, ts = h.kind === "ts", rest = null, synced = !ts, dec = null, probe = h.apart && !h.ok && !h.probe ? [] : null, probed = 0;
    var boxes = ts ? null : mp4Piece(job);
    h.pieceT = null; h.pieceMoof = null;
    // the times moved at a discontinuity (tsShift, mp4Moof): as they were, when this piece is taken off again
    var keep = [h.tsMax, h.tsOff, h.pcrLast];
    h.tsSeen = false; h.tsDisc = !!s.disc; h.firstMoof = true; h.pieceDisc = !!s.disc; h.pieceStart = undefined;
    try {
        if (key) dec = crypto.createDecipheriv("aes-128-cbc", key, hlsIv(s.key, s.seq));
        // MPEG-TS: the padding is past its last whole packet and left out with it (a provider's odd padding stops nothing)
        if (dec && ts) dec.setAutoPadding(false);
    } catch (e) { cb(hlsErr(e.message, "key")); return; }
    function put(c, last) {
        if (ts) {
            if (rest) { c = c && c.length ? Buffer.concat([rest, c]) : rest; rest = null; }
            if (!c || !c.length) return;
            if (!synced) {
                var k = 0;
                while (k + 376 < c.length && !(c[k] === 0x47 && c[k + 188] === 0x47 && c[k + 376] === 0x47)) k++;
                if (k + 376 >= c.length) {
                    if (c.length > 65536) throw hlsErr("not MPEG-TS", dec ? "key" : "format");     // a wrong key, or not a stream
                    rest = c; return;
                }
                c = c.slice(k); synced = true;
            }
            // its first 128 KB together: the times of every stream at its start say how they go on (tsShift)
            if (!h.tsSeen && !last && c.length < 131072) { rest = c; return; }
            var whole = c.length - (c.length % 188);
            if (whole < c.length) rest = c.slice(whole);
            c = c.slice(0, whole);
            tsShift(h, c);
        } else if (!c || !c.length) return;
        if (boxes) { boxes(c); return; }
        if (probe && probed < 262144) { probe.push(c); probed += c.length; }
        recWrite(job, c);
    }
    function undo() {
        h.tsMax = keep[0]; h.tsOff = keep[1]; h.pcrLast = keep[2];
        if (job.stopped || job.size === at) return;
        if (job.shift) { job.hold = []; job.size = at; return; }
        try { require("fs").ftruncateSync(job.fd, at); } catch (e) {}
        job.r.bytes = Math.max(0, (job.r.bytes || 0) - (job.size - at)); job.size = at;
    }
    recGet(job, s.uri, s.range ? "bytes=" + s.range.o + "-" + (s.range.o + s.range.n - 1) : "", function (err, res) {
        if (err) { cb(err); return; }
        if (res.statusCode !== 200 && res.statusCode !== 206) { res.resume(); var e = new Error("HTTP " + res.statusCode); e.status = res.statusCode; cb(e); return; }
        recBody(job, res, function (c) { put(dec ? dec.update(c) : c); }, function (err2) {
            if (!err2) { try { put(dec ? dec.final() : null, true); } catch (e) { err2 = e.disk || ts || !dec ? e : hlsErr(e.message, "key"); } }
            if (!err2 && ts && !synced && rest && rest.length >= 376) err2 = hlsErr("not MPEG-TS", dec ? "key" : "format");
            if (err2) { if (!err2.disk) undo(); cb(err2); return; }
            if (probe) {
                h.probe = true;
                if (!tsHasSound(tsTypes(Buffer.concat(probe)))) { undo(); cb(hlsErr("sound apart", "audio")); return; }
            }
            if (job.shift) tsPiece(job);
            if (!ts && h.pieceStart !== undefined) h.nextT = h.pieceStart + (s.dur || h.td || 6);
            if (!ts && h.frags) { h.frags.push([h.pieceMoof !== null ? h.pieceMoof : at, h.pieceT, s.dur || 0]); hlsIndex(job, false); }
            cb(null);
        });
    });
}
/* MPEG-TS times kept going on. At a discontinuity (EXT-X-DISCONTINUITY: an ad, the channel's encoder started again) or
   a jump of more than 10 s, the stream's clock starts elsewhere: written as it is, a player took the file for 26 hours
   long and stopped at the jump (ExoPlayer did). The times that follow (PCR, PTS, DTS) are moved to go on from the last one */
var TS_WRAP = 8589934592, TS_JUMP = 10 * 90000;
function tsSigned(d) { d = ((d % TS_WRAP) + TS_WRAP) % TS_WRAP; return d >= TS_WRAP / 2 ? d - TS_WRAP : d; }
/* A piece's first time decides: what follows it goes on 40 ms after the latest time written (every stream's: none
   overlaps the one before). Its smallest DTS (PTS without one) in the first bytes; else its first PCR, which runs behind
   the pictures' times by the stream's own delay (about 0.7 s): that much earlier */
function tsDecide(h, v, pcr) {
    h.tsSeen = true;
    if (h.tsMax === undefined) { h.tsOff = 0; return; }
    var want = h.tsMax + 3600 - (pcr && h.pcrLast !== undefined ? Math.max(0, Math.min(180000, tsSigned(h.tsMax - h.pcrLast))) : 0);
    if (h.tsDisc || Math.abs(tsSigned(v + h.tsOff - want)) > TS_JUMP) h.tsOff = tsSigned(want - v);
}
function tsMove(h, v, pcr) {
    if (!h.tsSeen) tsDecide(h, v, pcr);
    v = (((v + h.tsOff) % TS_WRAP) + TS_WRAP) % TS_WRAP;
    if (pcr) h.pcrLast = v;
    return v;
}
function tsPts(b, o) { return ((b[o] >> 1) & 7) * 1073741824 + (((b[o + 1] << 22) | ((b[o + 2] >> 1) << 15) | (b[o + 3] << 7) | (b[o + 4] >> 1)) >>> 0); }
function tsPutPts(b, o, v) {
    var lo = v % 1073741824;
    b[o] = (b[o] & 0xf0) | ((Math.floor(v / 1073741824) & 7) << 1) | 1;
    b[o + 1] = (lo >>> 22) & 255; b[o + 2] = (((lo >>> 15) & 127) << 1) | 1; b[o + 3] = (lo >>> 7) & 255; b[o + 4] = ((lo & 127) << 1) | 1;
}
// where a packet's PES header is (a PES start, not scrambled, an MPEG-2 header, a stream with times), else -1
function tsPes(b, i) {
    var afc = (b[i + 3] >> 4) & 3, o = afc & 2 ? i + 5 + b[i + 4] : i + 4;
    if (b[i] !== 0x47 || !(afc & 1) || !(b[i + 1] & 0x40) || (b[i + 3] & 0xc0) || o + 14 > i + 188 || b[o] !== 0 || b[o + 1] !== 0 || b[o + 2] !== 1 || (b[o + 6] & 0xc0) !== 0x80) return -1;
    var sid = b[o + 3];
    return sid === 0xbc || sid === 0xbe || sid === 0xbf || (sid >= 0xf0 && sid <= 0xf2) || sid === 0xf8 || sid === 0xff ? -1 : o;
}
function tsShift(h, b) {
    var i, o, f, v;
    if (!h.tsSeen) {
        var min;
        for (i = 0; i + 188 <= b.length; i += 188) {
            if ((o = tsPes(b, i)) < 0 || !((f = b[o + 7] >> 6) & 2)) continue;
            v = f === 3 && o + 19 <= i + 188 ? tsPts(b, o + 14) : tsPts(b, o + 9);
            if (min === undefined || tsSigned(v - min) < 0) min = v;
        }
        if (min !== undefined) tsDecide(h, min, false);
    }
    for (i = 0; i + 188 <= b.length; i += 188) {
        if (b[i] !== 0x47) continue;
        if (((b[i + 3] >> 4) & 2) && b[i + 4] >= 7 && (b[i + 5] & 0x10)) {                           // a PCR
            v = tsMove(h, b[i + 6] * 33554432 + (((b[i + 7] << 17) | (b[i + 8] << 9) | (b[i + 9] << 1) | (b[i + 10] >> 7)) >>> 0), true);
            var r = v % 33554432;
            b[i + 6] = Math.floor(v / 33554432) & 255; b[i + 7] = (r >>> 17) & 255; b[i + 8] = (r >>> 9) & 255; b[i + 9] = (r >>> 1) & 255;
            b[i + 10] = ((r & 1) << 7) | (b[i + 10] & 127);
        }
        if ((o = tsPes(b, i)) < 0) continue;
        f = b[o + 7] >> 6;
        if (f & 2) { v = tsMove(h, tsPts(b, o + 9), false); tsPutPts(b, o + 9, v); if (h.tsMax === undefined || tsSigned(v - h.tsMax) > 0) h.tsMax = v; }
        if (f === 3 && o + 19 <= i + 188) tsPutPts(b, o + 14, tsMove(h, tsPts(b, o + 14), false));
    }
}
/* An fMP4 recording's index (sidx), in the room left after its init: the size and length of each piece. Without it a
   player can't tell how long the file is nor go to a moment in it (ExoPlayer: no seeking, no duration). Written again
   every 15 s while it records (a recording watched as it grows), and at its end. 65536 bytes hold 5457 pieces (3 h of
   2 s pieces); more, and each line holds 2 pieces, or 3... */
function hlsIndex(job, force) {
    var h = job.hls;
    if (!h || h.kind !== "mp4" || !h.frags || !h.frags.length || job.fd === null) return;
    if (!force && Date.now() - (h.idxTime || 0) < 15000) return;
    h.idxTime = Date.now();
    var sc = h.scales || {}, scale = sc[sc.ref] || 90000, f = h.frags, refs = [], i, j;
    for (i = 0; i < f.length; i++) {
        // the next piece's time says how long this one is; the playlist's own figure when they don't agree
        var d = i + 1 < f.length && f[i][1] !== null && f[i + 1][1] !== null ? f[i + 1][1] - f[i][1] : -1, guess = Math.round(f[i][2] * scale);
        if (d <= 0 || (guess > 0 && (d > guess * 3 || d * 3 < guess))) d = guess;
        refs.push([(i + 1 < f.length ? f[i + 1][0] : job.size) - f[i][0], Math.max(0, d)]);
    }
    var per = Math.ceil(refs.length / Math.floor((HLS_IDX - 48) / 12));
    if (per > 1) {
        var g = [];
        for (i = 0; i < refs.length; i += per) { var sz = 0, du = 0; for (j = i; j < Math.min(i + per, refs.length); j++) { sz += refs[j][0]; du += refs[j][1]; } g.push([sz, du]); }
        refs = g;
    }
    var n = refs.length, len = 40 + 12 * n, b = Buffer.alloc(len + 8), t0 = f[0][1] || 0;
    b.writeUInt32BE(len, 0); b.write("sidx", 4, 4, "ascii"); b.writeUInt32BE(0x01000000, 8);         // version 1
    b.writeUInt32BE(sc.ref || 1, 12); b.writeUInt32BE(scale, 16);
    b.writeUInt32BE(Math.floor(t0 / 4294967296), 20); b.writeUInt32BE(t0 % 4294967296, 24);
    b.writeUInt32BE(0, 28); b.writeUInt32BE(f[0][0] - h.idxAt - len, 32);                            // its first moof, past the free box
    b.writeUInt16BE(0, 36); b.writeUInt16BE(n, 38);
    for (i = 0; i < n; i++) {
        b.writeUInt32BE(Math.min(refs[i][0], 0x7fffffff), 40 + 12 * i);
        b.writeUInt32BE(Math.min(refs[i][1], 0xffffffff), 44 + 12 * i);
        b.writeUInt32BE(0x90000000, 48 + 12 * i);                                                    // starts with a key frame
    }
    b.writeUInt32BE(HLS_IDX - len, len); b.write("free", len + 4, 4, "ascii");
    try { require("fs").writeSync(job.fd, b, 0, b.length, h.idxAt); } catch (e) {}
}

/* ---------- timeshift: the live channel kept in a buffer, to pause it and go back in it ----------
   The app asks for it (POST /ts/start, local only): the service then reads the channel (MPEG-TS) itself, in pieces
   of about 4 s kept in files (60 min or 400 MB at most, the oldest go first), and the player reads it back from
   here: /ts/stream.ts?t=<time> starts at the piece of that moment and follows the channel as it comes. One channel
   at a time: the provider sees one connection, the service's.
   (2.5.6, Reddit) "not working at all on one of my providers": it asked with this service's own User-Agent (a provider
   that lets in only the players it knows said no, the player and the recordings send the playlist's), and it kept
   MPEG-TS only. An HLS channel (its address, or what it answers) is now read by the recorder's own HLS reader (hlsStart),
   its pieces written here one after the other: r.job, a recording without a file (job.shift).
   (2.5.7, Reddit) "Pause is not available for this channel": fMP4 pieces and a sound sent apart from the picture can't be
   one MPEG-TS stream: kept as they come, given back as an HLS channel (rawGo). Only DRM can't be kept. */
var TS_DIR = (global.APLTV_TMP || "/tmp") + "/apltv-ts", TS_SEG_MS = 4000, TS_MAX_MS = 60 * 60 * 1000, TS_MAX_BYTES = global.APLTV_TS_MAX || 400 * 1024 * 1024;
var tsRec = null;             // { id, url, segs: [{ n, t, bytes, file, done }], total, rq, res, err, waiters, retries, started }
function tsFile(n) { return TS_DIR + "/s" + n + ".ts"; }
function tsStop() {
    var r = tsRec;
    tsRec = null;
    if (!r) return;
    r.stopped = true;
    try { if (r.rq) r.rq.destroy(); } catch (e) {}
    tsJobStop(r);
    rawStop(r, true);
    r.segs.forEach(function (sg) { try { require("fs").unlinkSync(sg.file); } catch (e) {} });
    tsWake(r);
}
// the HLS reader of a kept channel: let go
function tsJobStop(r) {
    var j = r.job;
    r.job = null;
    if (!j) return;
    j.stopped = true; j.hold = [];
    clearTimeout(j.timer);
    try { if (j.rq) j.rq.destroy(); } catch (e) {}
}
function tsJob(r) {
    tsJobStop(r);
    var u = r.useAlt ? r.alt : r.url;
    return r.job = { shift: r, hold: [], size: 0, stopped: false, rq: null, fd: null, r: { id: "timeshift", ch: "", url: u, ua: r.ua, bytes: 0, shift: r } };
}
// its address read: HLS with the recorder's reader, MPEG-TS as it comes
function tsGo(r) {
    var u = r.useAlt ? r.alt : r.url;
    if (hlsIs(u)) hlsStart(tsJob(r), u, null, u); else tsOpen(r, u, 0, false);
}
// a whole HLS piece (its times already going on from the last one): kept
function tsPiece(job) {
    var b = Buffer.concat(job.hold);
    job.hold = [];
    if (job.stopped || !b.length) return;
    job.shift.live = true; job.shift.err = "";
    tsWrite(job.shift, b);
}
// it can't be kept (any more): what is kept is read to its end
function tsEnd(r, why) {
    if (r.stopped) return;
    if (r.onFirst && r.rawOk && !r.raw && /^(format|audio)$/.test(why) && r.job && r.job.hls) { rawGo(r, r.job.hls); return; }
    rawStop(r, false);
    tsJobStop(r);
    r.live = false;
    if (r.onFirst) { var f = r.onFirst; r.onFirst = null; f(new Error(why)); return; }
    r.err = why;
    log("timeshift: gave up (" + why + ")");
    tsWake(r);
}
function tsWake(r) { var w = r.waiters; r.waiters = []; w.forEach(function (f) { try { f(); } catch (e) {} }); }
function tsOpen(r, target, hops, insecure) {
    var lib = /^https:/i.test(target) ? https : http;
    var rq;
    try {
        rq = lib.get(reqOpts(target, { headers: { "User-Agent": r.ua || UA, "Accept": "*/*", "Connection": "keep-alive" }, rejectUnauthorized: !insecure }), function (res) {
            if (!insecure) tlsVerified(target);
            if (r.stopped) { res.destroy(); return; }
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) {
                res.resume();
                var next = res.headers.location;
                if (!/^https?:/i.test(next)) next = new URL(next, target).toString();
                tsOpen(r, next, hops + 1, insecure);
                return;
            }
            if (res.statusCode !== 200) { res.resume(); tsFail(r, "HTTP " + res.statusCode); return; }
            // (2.5.6) an address that answers an HLS playlist (said by its type, or by its first bytes): kept as HLS
            if (/mpegurl/i.test(String(res.headers["content-type"] || ""))) { recPlaylist(tsJob(r), res, target, null); return; }
            r.err = ""; r.live = true;
            var rest = null, synced = false, first = true;
            res.on("data", function (c) {
                if (r.stopped) return;
                if (first) {
                    first = false;
                    if (c.slice(0, 7).toString("ascii") === "#EXTM3U") {
                        ["data", "end", "error"].forEach(function (k) { res.removeAllListeners(k); });
                        recPlaylist(tsJob(r), res, target, c);
                        return;
                    }
                }
                if (rest) { c = Buffer.concat([rest, c]); rest = null; }
                if (!synced) {                                     // start on a packet (0x47 every 188 bytes)
                    var k = 0;
                    while (k + 376 < c.length && !(c[k] === 0x47 && c[k + 188] === 0x47 && c[k + 376] === 0x47)) k++;
                    if (k + 376 >= c.length) {
                        // not a stream it can keep (a page, another format): said, not waited for
                        if (c.length > 262144 && r.onFirst) { tsEnd(r, "not MPEG-TS"); res.destroy(); return; }
                        rest = c; return;
                    }
                    c = c.slice(k); synced = true;
                }
                var whole = c.length - (c.length % 188);
                if (whole < c.length) rest = c.slice(whole);
                if (whole) tsWrite(r, c.slice(0, whole));
            });
            res.on("end", function () { if (!r.stopped) tsFail(r, "the channel stopped"); });
            res.on("error", function (e) { if (!r.stopped) tsFail(r, e.message); });
        });
        rq.on("error", function (e) {
            if (r.stopped) return;
            if (!insecure && /^https:/i.test(target) && TLS_RETRY.test(String(e.code || e.message)) && tlsMayRelax(target)) { tsOpen(r, target, hops, true); return; }
            tsFail(r, e.message);
        });
        rq.setTimeout(20000, function () { try { rq.destroy(new Error("timeout")); } catch (e) {} });
        r.rq = rq;
    } catch (e) { tsFail(r, e.message); }
}
function tsFail(r, why) {
    if (r.stopped) return;
    tsJobStop(r);
    r.live = false;
    /* (2.5.6) refused, and no name known for that server: as VLC, which providers let in (the player may play it with the
       TV's own name, and this service's is another one). Not a busy account: 429, 458 */
    if (r.onFirst && !r.ua && (uaRefused(why) || uaCut(why))) {
        r.ua = VLC_UA;
        log("timeshift: " + why + ", asked again as VLC");
        tsGo(r);
        return;
    }
    // a panel that gives no MPEG-TS: the HLS address its .ts was made from, as recRetry
    if (r.onFirst && r.alt && !r.useAlt && uaRefused(why)) {
        r.useAlt = true;
        log("timeshift: " + why + " for MPEG-TS, its HLS address tried");
        tsGo(r);
        return;
    }
    if (r.onFirst) { var f = r.onFirst; r.onFirst = null; f(new Error(why)); return; }
    // cut while it played: opened again (5 times at most, 2 s apart); what was kept stays
    if (++r.retries > 5) { r.err = why; log("timeshift: gave up (" + why + ")"); tsWake(r); return; }
    log("timeshift: " + why + ", reconnecting");
    clearTimeout(r.again);
    r.again = setTimeout(function () { if (tsRec === r) tsGo(r); }, 2000);
}
function tsWrite(r, buf) {
    var fs = require("fs"), now = Date.now(), cur = r.segs[r.segs.length - 1];
    if (!cur || cur.done || now - cur.t >= TS_SEG_MS) {
        if (cur) cur.done = true;
        cur = { n: r.next++, t: now, bytes: 0, done: false };
        cur.file = tsFile(cur.n);
        r.segs.push(cur);
    }
    try { fs.appendFileSync(cur.file, buf); } catch (e) {
        // the screen's memory is full: the buffer gets smaller (the oldest half goes), and goes on
        if (r.segs.length < 6) { tsFail(r, "disk: " + e.message); return; }
        r.max = Math.max(20 * 1024 * 1024, Math.floor(r.total / 2));
        log("timeshift: memory full at " + Math.round(r.total / 1048576) + " MB, buffer now " + Math.round(r.max / 1048576) + " MB");
        while (r.segs.length > 2 && r.total > r.max) { var o = r.segs.shift(); r.total -= o.bytes; try { fs.unlinkSync(o.file); } catch (x) {} }
        try { fs.appendFileSync(cur.file, buf); } catch (e2) { tsFail(r, "disk: " + e2.message); return; }
    }
    cur.bytes += buf.length; r.total += buf.length;
    // kept from here: the app's player can read it (2.5.6: with something in it, no longer at the server's first word)
    if (r.onFirst) { var f = r.onFirst; r.onFirst = null; f(null); }
    if (r.retries && now - r.started > 60000) r.retries = 0;
    // the oldest pieces go: 60 min, or 400 MB
    while (r.segs.length > 2 && (r.total > r.max || now - r.segs[0].t > TS_MAX_MS)) {
        var old = r.segs.shift();
        r.total -= old.bytes;
        try { fs.unlinkSync(old.file); } catch (e) {}
    }
    tsWake(r);
}
/* most: (2.4.7) at most that many bytes kept (automatic timeshift keeps every channel watched: less than a pause you ask for)
   (2.5.6) ua: the User-Agent the player sends that server; alt: the HLS address an Xtream .ts was made from
   (2.5.7) lang: the language heard, for a channel that sends each one apart; rawOk: the app knows /ts/live.m3u8 */
function tsStart(url, most, ua, alt, lang, rawOk, cb) {
    tsStop();
    var fs = require("fs");
    try { fs.mkdirSync(TS_DIR, { recursive: true }); } catch (e) { try { fs.mkdirSync(TS_DIR); } catch (x) {} }   // Node 8: no recursive
    try { fs.readdirSync(TS_DIR).forEach(function (f) { try { fs.unlinkSync(TS_DIR + "/" + f); } catch (e) {} }); } catch (e) {}
    var r = tsRec = { id: newToken(), url: url, segs: [], next: 0, total: 0, max: most > 0 ? Math.min(TS_MAX_BYTES, Math.max(20 * 1024 * 1024, most)) : TS_MAX_BYTES, waiters: [], retries: 0, started: Date.now(), err: "", live: false,
                      ua: ua, alt: alt, lang: lang, raw: null, rawOk: rawOk, useAlt: false, job: null, stopped: false };
    var done = false;
    r.onFirst = function (err) { if (done) return; done = true; clearTimeout(t); if (err) { if (tsRec === r) tsStop(); cb(err); } else cb(null, r); };
    var t = setTimeout(function () { if (r.onFirst && !(r.raw && rawReady(r, true))) r.onFirst(new Error("timeout")); }, 20000);
    log("timeshift: recording " + redact(url).replace(/^(https?:\/\/[^\/]+).*$/, "$1/…"));
    tsGo(r);
}
function tsInfo(r) {
    if (r.raw) return rawInfo(r);
    return { id: r.id, hls: 1, live: r.live, err: r.err, max: r.max, from: r.segs.length ? r.segs[0].t : 0, to: Date.now(), bytes: r.total, segs: r.segs.map(function (sg) { return sg.t; }) };
}
/* ---------- (2.5.7) a kept channel whose pieces can't be one MPEG-TS stream ----------
   fMP4 pieces, or a sound with a playlist of its own (many American channels): "Pause is not available for this channel".
   Its pieces are kept as they come (AES-128 taken off), the picture's and the sound's each in its own list, and the
   player reads them as an HLS channel of this device: /ts/live.m3u8?t=<time> starts at the piece of that moment, its
   lists (/ts/v.m3u8, /ts/a.m3u8) then grow as the channel comes. A list never loses its first pieces: the player's
   position keeps counting from the same one. Limits as above: 60 min, r.max bytes, the oldest files go first.
   A track: { name: "v" | "a", url, job, all: [{ n, t, dur, bytes, file, ext, d, map, line }], from: the first one still here } */
var RAW_EDGE = 3;
function rawJob(r) { return { shift: r, hold: [], stopped: false, rq: null, timer: null, hls: { keys: {} }, r: { id: "timeshift", ch: "", ua: r.ua, shift: r } }; }
function rawStop(r, files) {
    var raw = r.raw;
    if (!raw) return;
    raw.tracks.forEach(function (t) {
        t.job.stopped = true;
        clearTimeout(t.job.timer);
        try { if (t.job.rq) t.job.rq.destroy(); } catch (e) {}
        if (files) t.all.slice(t.from).forEach(function (x) { try { require("fs").unlinkSync(x.file); } catch (e) {} });
    });
    if (files) raw.maps.forEach(function (f) { try { require("fs").unlinkSync(f); } catch (e) {} });
}
// the sound to keep: the language heard, else the channel's own first one
function rawSound(list, lang) {
    var l = String(lang || "").toLowerCase().split(","), i;               // "fr,fre,fra": the ways to write it
    for (i = 0; i < list.length; i++) if (list[i].lang && (l.indexOf(list[i].lang.toLowerCase()) >= 0 || l.indexOf(list[i].lang.toLowerCase().split("-")[0]) >= 0)) return list[i];
    for (i = 0; i < list.length; i++) if (list[i].def) return list[i];
    return list[0];
}
function rawGo(r, h) {
    function track(name, url) { return { name: name, url: url, job: rawJob(r), all: [], from: 0, next: -1, lastUri: "", fails: 0, want: 0, mapId: "", map: -1, clock: 0, add: 0, d: 0, td: 0 }; }
    var snd = h.snd ? rawSound(h.snd, r.lang) : null, raw;
    tsJobStop(r);
    raw = r.raw = { list: h.list, want: h.want, inf: h.inf || {}, snd: snd, tracks: [track("v", h.media || h.list)], maps: [], plays: {}, n: 0, pdt: null, first: 0 };
    if (snd) raw.tracks.push(track("a", snd.uri));
    log("timeshift: kept as it is" + (snd ? ", its sound apart" + (snd.lang ? " (" + snd.lang + ")" : "") : ""));
    raw.tracks.forEach(function (t) { rawLoad(r, t); });
}
function rawLoad(r, t) {
    if (t.job.stopped) return;
    var t0 = Date.now();
    recSmall(t.job, t.url, "", HLS_MAX_LIST, function (err, buf, final) {
        if (t.job.stopped) return;
        var p = err ? null : hlsParse(buf.toString("utf8"), final);
        if (!p || p.master) { rawLater(r, t, err ? err.message : "not a playlist"); return; }
        t.url = final || t.url;
        rawGot(r, t, p, t0);
    });
}
// a list that could not be read: at once said when nothing is kept yet, else again in 2, 4, 8... s, about 2 minutes
function rawLater(r, t, why) {
    t.fails++;
    if (r.onFirst ? t.fails > 1 : t.fails > 7) { tsEnd(r, why); return; }
    clearTimeout(t.job.timer);
    t.job.timer = setTimeout(function () {
        // its address may have run out (a token in it): asked of the channel's own again
        if (t.fails % 3 === 0) rawAgain(r, t); else rawLoad(r, t);
    }, r.onFirst ? 700 : Math.min(30000, 1000 * Math.pow(2, t.fails)));
}
function rawAgain(r, t) {
    var raw = r.raw;
    recSmall(t.job, raw.list, "", HLS_MAX_LIST, function (err, buf, final) {
        if (t.job.stopped) return;
        var p = err ? null : hlsParse(buf.toString("utf8"), final), v = p && p.master ? hlsPick(p.vars, raw.want, 2160) : null;
        if (!p || (p.master && !v)) { rawLater(r, t, err ? err.message : "not a playlist"); return; }
        if (t.name === "v") t.url = v ? v.uri : final;
        else if (v) {
            var l = p.media.filter(function (m) { return /^AUDIO$/i.test(m.type) && m.group === v.audio && m.uri; }), same = l.filter(function (m) { return m.lang === raw.snd.lang && m.name === raw.snd.name; })[0];
            if (same || l.length) t.url = (same || rawSound(l, r.lang)).uri;
        }
        rawLoad(r, t);
    });
}
function rawNext(r, t, p, t0, changed) {
    if (t.job.stopped) return;
    var td = Math.max(1, Math.min(30, p.target || 6)) * 1000;
    clearTimeout(t.job.timer);
    t.job.timer = setTimeout(function () { rawLoad(r, t); }, Math.max(500, p.end && !changed ? 10000 : (changed ? td : td / 2) - (Date.now() - t0)));
}
function rawGot(r, t, p, t0) {
    var segs = p.segs, raw = r.raw, from = 0, i, d = p.dseq;
    t.fails = 0;
    if (!segs.length) { rawNext(r, t, p, t0, false); return; }
    if (segs.some(function (s) { return (s.key && s.key.m === "DRM") || (s.map && s.map.key && s.map.key.m === "DRM"); })) { tsEnd(r, "drm"); return; }
    segs.forEach(function (s) { if (s.disc) d++; s.d = d; t.td = Math.max(t.td, Math.ceil(s.dur)); });
    t.td = Math.max(t.td, Math.ceil(p.target));
    if (t.next < 0) {
        from = Math.max(0, segs.length - RAW_EDGE);
        t.want = segs.length - from;
        // its first piece came when the ones after it had still to: the newest one ends now
        t.clock = Date.now();
        for (i = from; i < segs.length; i++) t.clock -= segs[i].dur * 1000;
        // both lists say the time of their pieces: the sound's by the picture's
        if (segs[from].pdt) { if (raw.pdt) t.clock = raw.pdt.t + segs[from].pdt - raw.pdt.at; else raw.pdt = { t: t.clock, at: segs[from].pdt }; }
    } else if (segs[segs.length - 1].seq < t.next - 1) {
        // the numbers went back: the stream started again. After the last piece kept, else at the live edge
        from = -1;
        for (i = segs.length - 1; i >= 0 && from < 0; i--) if (segs[i].uri === t.lastUri) from = i + 1;
        if (from < 0) { from = Math.max(0, segs.length - RAW_EDGE); t.add = t.d + 1 - segs[from].d; }
        else if (from) t.add = t.d - segs[from - 1].d;
        log("timeshift: the HLS stream started again");
    } else while (from < segs.length && segs[from].seq < t.next) from++;
    var todo = segs.slice(from);
    rawPieces(r, t, todo, 0, 0, function () {
        if (r.onFirst && todo.length && !t.all.length) { rawLater(r, t, t.why || "no piece"); return; }
        rawNext(r, t, p, t0, todo.length > 0);
    });
}
// the new pieces one after the other; one that fails is asked 3 times more, then left
function rawPieces(r, t, todo, i, tries, done) {
    if (t.job.stopped) return;
    if (i >= todo.length) { done(); return; }
    var s = todo[i];
    rawPiece(r, t, s, function (err) {
        if (t.job.stopped) return;
        if (err && err.end) { tsEnd(r, err.end); return; }
        if (err && err.disk && tries >= 1) { tsEnd(r, "disk: " + err.message); return; }
        if (err && err.status !== 404 && err.status !== 410 && tries < (r.onFirst ? 1 : 3)) {
            clearTimeout(t.job.timer);
            t.job.timer = setTimeout(function () { rawPieces(r, t, todo, i, tries + 1, done); }, 1000 * (tries + 1));
            return;
        }
        t.next = s.seq + 1; t.lastUri = s.uri;
        if (err) { t.why = err.message; log("timeshift: HLS piece " + s.seq + " left out (" + err.message + ")"); }
        rawPieces(r, t, todo, i + 1, 0, done);
    });
}
// the init piece of fMP4, kept once each time it changes
function rawMap(r, t, s, cb) {
    var m = s.map;
    if (!m) { t.mapId = ""; t.map = -1; cb(null); return; }
    var id = m.uri + "@" + (m.range ? m.range.o + "+" + m.range.n : "");
    if (t.mapId === id) { cb(null); return; }
    recSmall(t.job, m.uri, m.range ? "bytes=" + m.range.o + "-" + (m.range.o + m.range.n - 1) : "", 4 * 1024 * 1024, function (err, buf) {
        if (err) { cb(err); return; }
        function use(b) {
            var n = r.raw.maps.length, f = TS_DIR + "/m" + n + ".mp4";
            try { require("fs").writeFileSync(f, b); } catch (e) { e.disk = true; cb(e); return; }
            r.raw.maps.push(f); t.mapId = id; t.map = n;
            cb(null);
        }
        if (!m.key) { use(buf); return; }
        hlsKey(t.job, m.key, function (err2, key) {
            if (err2) { cb(err2); return; }
            var out;
            try { out = hlsDecrypt(key, hlsIv(m.key, s.seq), buf); } catch (e) { cb(hlsErr(e.message, "key")); return; }
            use(out);
        });
    });
}
function rawPiece(r, t, s, cb) {
    rawMap(r, t, s, function (err) {
        if (err) { cb(err); return; }
        if (!s.key) { get(null); return; }
        hlsKey(t.job, s.key, function (err2, key) { if (err2) cb(err2); else get(key); });
    });
    function get(key) {
        var fs = require("fs"), n = t.all.length, x = (/\.(aac|ac3|ec3|mp3|m4s|m4a|m4v|mp4|cmfv|cmfa)(\?|$)/i.exec(s.uri) || [])[1], ext = s.map ? "m4s" : x ? x.toLowerCase() : "ts";
        var file = TS_DIR + "/" + t.name + n + "." + ext, fd = null, size = 0, dec = null;
        function drop(e) { try { if (fd !== null) fs.closeSync(fd); fd = null; fs.unlinkSync(file); } catch (x2) {} cb(e); }
        function put(b) {
            if (!b || !b.length) return;
            try { fs.writeSync(fd, b, 0, b.length); } catch (e) {
                // the screen's memory is full: the oldest half goes, and the piece is asked again
                e.disk = true; r.max = Math.max(20 * 1024 * 1024, Math.floor(r.total / 2)); rawTrim(r); throw e;
            }
            size += b.length;
        }
        recGet(t.job, s.uri, s.range ? "bytes=" + s.range.o + "-" + (s.range.o + s.range.n - 1) : "", function (err, res) {
            if (err) { cb(err); return; }
            if (res.statusCode !== 200 && res.statusCode !== 206) { res.resume(); var e = new Error("HTTP " + res.statusCode); e.status = res.statusCode; cb(e); return; }
            // (MPEG-TS: a provider's odd padding stops nothing, as hlsPiece; it is past the last whole packet)
            try { if (key) { dec = crypto.createDecipheriv("aes-128-cbc", key, hlsIv(s.key, s.seq)); if (ext === "ts") dec.setAutoPadding(false); } } catch (e1) { res.resume(); cb(hlsErr(e1.message, "key")); return; }
            try { fd = fs.openSync(file, "w"); } catch (e2) { res.resume(); e2.disk = true; cb(e2); return; }
            recBody(t.job, res, function (c) { put(dec ? dec.update(c) : c); }, function (err2) {
                if (!err2 && dec) { try { put(dec.final()); } catch (e3) { err2 = e3.disk ? e3 : hlsErr(e3.message, "key"); } }
                if (!err2 && !size) err2 = new Error("empty");
                if (err2 || t.job.stopped) { drop(err2 || new Error("stopped")); return; }
                try { if (dec && ext === "ts" && size % 188) { size -= size % 188; fs.ftruncateSync(fd, size); } fs.closeSync(fd); } catch (e4) {}
                fd = null;
                rawKeep(r, t, s, { n: n, dur: s.dur || 1, bytes: size, file: file, ext: ext, map: t.map });
                cb(null);
            });
        });
    }
}
function rawKeep(r, t, s, x) {
    var last = t.all[x.n - 1];
    x.t = Math.round(last ? last.t + last.dur * 1000 : t.clock);
    x.d = Math.max(last ? last.d : 0, s.d + t.add);
    t.d = x.d;
    x.pdt = s.pdt;
    // what comes before it in a list, after the piece before
    x.line = "#EXTINF:" + x.dur.toFixed(3) + ",\np/" + t.name + x.n + "." + x.ext + "\n";
    if (last) {
        var pre = "";
        for (var k = last.d; k < x.d; k++) pre += "#EXT-X-DISCONTINUITY\n";
        if (x.map !== last.map || x.d !== last.d) pre += rawMapLine(x) + rawTime(x);
        x.line = pre + x.line;
        x.bare = pre.length;
    } else x.bare = 0;
    t.all.push(x);
    r.total += x.bytes; r.live = true; r.err = "";
    rawTrim(r);
    rawReady(r, false);
}
function rawMapLine(x) { return x.map >= 0 ? "#EXT-X-MAP:URI=\"p/m" + x.map + ".mp4\"\n" : ""; }
function rawTime(x) { return x.pdt ? "#EXT-X-PROGRAM-DATE-TIME:" + new Date(x.pdt).toISOString() + "\n" : ""; }
// the player can start: its first pieces are here (as many as players want before they start), or 8 s went by with one of each
function rawReady(r, now) {
    var raw = r.raw, one, all;
    if (!r.onFirst) return true;
    one = raw.tracks.every(function (t) { return t.all.length > 0; });
    all = raw.tracks.every(function (t) { return t.want && t.all.length >= t.want; });
    if (one && !raw.first) raw.first = Date.now();
    if (!all && !(one && (now || Date.now() - raw.first > 8000))) return false;
    var f = r.onFirst; r.onFirst = null; f(null);
    return true;
}
function rawTrim(r) {
    var fs = require("fs"), v = r.raw.tracks[0], a = r.raw.tracks[1], now = Date.now();
    function drop(t) { var x = t.all[t.from++]; r.total -= x.bytes; try { fs.unlinkSync(x.file); } catch (e) {} }
    while (v.all.length - v.from > 4 && (r.total > r.max || now - v.all[v.from].t > TS_MAX_MS)) {
        drop(v);
        while (a && a.all.length - a.from > 4 && a.all[a.from].t + a.all[a.from].dur * 1000 < v.all[v.from].t - 1000) drop(a);
    }
}
// where it can start: any piece kept but the last two (players want a few ahead of them)
function rawInfo(r) {
    var v = r.raw.tracks[0], l = v.all.slice(v.from, Math.max(v.from + 1, v.all.length - RAW_EDGE + 1));
    return { id: r.id, hls: 1, m3u8: 1, live: r.live, err: r.err, max: r.max, from: l.length ? l[0].t : 0, to: Date.now(), bytes: r.total, segs: l.map(function (x) { return x.t; }) };
}
function rawList(r, t, play, k) {
    var from = play[t.name], l = t.all, first = l[from], to = l.length, td = t.td, out, i;
    if (!first) return "";
    /* its first reading: the first pieces alone. A player starts a live list near its end: at the moment asked for this
       way, whatever the player; the next reading has everything up to now */
    if (!play["r" + t.name]) { play["r" + t.name] = 1; to = Math.min(to, from + RAW_EDGE); }
    out = "#EXTM3U\n#EXT-X-VERSION:" + (first.map >= 0 ? 7 : 3) + "\n#EXT-X-TARGETDURATION:" + td + "\n#EXT-X-MEDIA-SEQUENCE:" + from + "\n#EXT-X-DISCONTINUITY-SEQUENCE:" + first.d + "\n#EXT-X-START:TIME-OFFSET=0\n" + rawMapLine(first) + rawTime(first) + first.line.slice(first.bare);
    for (i = from + 1; i < to; i++) out += l[i].line;
    return out.replace(/((?:^|\n|")p\/[vam]\d+\.\w+)/g, "$1?id=" + r.id) + (r.err && !r.live ? "#EXT-X-ENDLIST\n" : "");
}
function rawServe(req, res, r, path, q) {
    var raw = r.raw, v = raw.tracks[0], a = raw.tracks[1], fs = require("fs"), M3 = "application/vnd.apple.mpegurl", i, j, k, play, at, inf;
    function text(b) { cors(res); res.writeHead(200, { "Content-Type": M3, "Cache-Control": "no-store" }); res.end(b); }
    if (path === "/ts/live.m3u8") {
        if (!v.all.length || (a && !a.all.length)) { send(res, 404, { error: "none" }); return; }
        at = +q.t || Date.now();
        i = v.from;
        while (i + 1 < v.all.length - RAW_EDGE + 1 && v.all[i + 1].t <= at) i++;
        play = { v: i };
        if (a) { j = a.from; while (j + 1 < a.all.length && a.all[j + 1].t <= v.all[i].t + 100) j++; play.a = j; }
        k = ++raw.n; raw.plays[k] = play; delete raw.plays[k - 20];
        inf = raw.inf;
        at = "#EXT-X-STREAM-INF:BANDWIDTH=" + (+inf.BANDWIDTH || 5000000) + (/^\d+x\d+$/.test(inf.RESOLUTION || "") ? ",RESOLUTION=" + inf.RESOLUTION : "") + (/^[\w.,\- ]+$/.test(inf.CODECS || "") ? ",CODECS=\"" + inf.CODECS + "\"" : "");
        text("#EXTM3U\n#EXT-X-VERSION:7\n" + (a ? "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"" + (raw.snd.name.replace(/["\r\n]/g, "") || "Audio") + "\"" + (/^[\w-]+$/.test(raw.snd.lang) ? ",LANGUAGE=\"" + raw.snd.lang + "\"" : "") +
            ",DEFAULT=YES,AUTOSELECT=YES,URI=\"a.m3u8?id=" + r.id + "&s=" + k + "\"\n" : "") + at + (a ? ",AUDIO=\"a\"" : "") + "\nv.m3u8?id=" + r.id + "&s=" + k + "\n");
        return;
    }
    if (path === "/ts/v.m3u8" || path === "/ts/a.m3u8") {
        play = raw.plays[+q.s];
        at = path === "/ts/a.m3u8" ? a : v;
        if (!play || !at) { send(res, 404, { error: "none" }); return; }
        text(rawList(r, at, play));
        return;
    }
    var f = /^\/ts\/p\/([vam]\d+\.(\w+))$/.exec(path), type = !f ? "" : f[2] === "ts" ? "video/mp2t" : f[2] === "aac" ? "audio/aac" : f[2] === "mp3" ? "audio/mpeg" : /^e?[ac]*c3$/.test(f[2]) ? "audio/" + (f[2] === "ec3" ? "eac3" : "ac3") : "video/mp4", size;
    try { size = fs.statSync(TS_DIR + "/" + f[1]).size; } catch (e) { send(res, 404, { error: "none" }); return; }
    var m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ""), lo = m ? +m[1] : 0, hi = m && m[2] ? Math.min(size - 1, +m[2]) : size - 1, head = { "Content-Type": type, "Cache-Control": "no-store", "Accept-Ranges": "bytes" };
    if (lo > hi) { res.writeHead(416); res.end(); return; }
    cors(res);
    head["Content-Length"] = hi - lo + 1;
    if (m) head["Content-Range"] = "bytes " + lo + "-" + hi + "/" + size;
    res.writeHead(m ? 206 : 200, head);
    if (req.method === "HEAD") { res.end(); return; }
    var st = fs.createReadStream(TS_DIR + "/" + f[1], { start: lo, end: hi });
    st.on("error", function () { try { res.destroy(); } catch (e) {} });
    res.on("close", function () { try { st.destroy(); } catch (e) {} });
    st.pipe(res);
}
/* The buffer from the piece of that moment, then the channel as it comes, until the player closes */
function tsStream(req, res, t) {
    var r = tsRec, fs = require("fs");
    var i = 0;
    while (i + 1 < r.segs.length && r.segs[i + 1].t <= t) i++;
    var sg = r.segs[i], n = sg ? sg.n : 0, pos = 0, fd = null, closed = false, buf = Buffer.alloc(65536);
    cors(res);
    res.writeHead(200, { "Content-Type": "video/mp2t", "Cache-Control": "no-store", "X-Start": String(sg ? sg.t : Date.now()) });
    req.on("close", function () { closed = true; if (fd !== null) { try { fs.closeSync(fd); } catch (e) {} fd = null; } });
    function segOf(k) { for (var j = 0; j < r.segs.length; j++) if (r.segs[j].n === k) return r.segs[j]; return null; }
    function pump() {
        if (closed || tsRec !== r) { try { res.end(); } catch (e) {} return; }
        var cur = segOf(n);
        if (!cur) {                                            // gone (too old), or not there yet
            if (r.segs.length && r.segs[0].n > n) { n = r.segs[0].n; pos = 0; if (fd !== null) { try { fs.closeSync(fd); } catch (e) {} fd = null; } return pump(); }
            if (r.err) { try { res.end(); } catch (e) {} return; }
            r.waiters.push(pump); return;
        }
        if (fd === null) { try { fd = fs.openSync(cur.file, "r"); } catch (e) { r.waiters.push(pump); return; } }
        var got = 0;
        try { got = fs.readSync(fd, buf, 0, buf.length, pos); } catch (e) { got = 0; }
        if (got > 0) {
            pos += got;
            if (res.write(Buffer.from(buf.slice(0, got)))) setImmediate(pump); else res.once("drain", pump);
            return;
        }
        if (cur.done && pos >= cur.bytes) { try { fs.closeSync(fd); } catch (e) {} fd = null; n++; pos = 0; return setImmediate(pump); }
        if (r.err) { try { res.end(); } catch (e) {} return; }
        r.waiters.push(pump);                                  // the newest piece: wait for more
    }
    pump();
}

/* ---------- IMDb ratings ----------
   The app first asks a free per-title source (Cinemeta), which has no rating yet for many new titles.
   IMDb publishes all its ratings once a day (title.ratings.tsv.gz, ~9 MB, for personal and
   non-commercial use): read here once a day, kept compact (title number and rating, ~5 MB, sorted for
   a quick search), and saved in /tmp so a restarted service does not download it again. */
var IMDB_URL = "https://datasets.imdbws.com/title.ratings.tsv.gz", IMDB_FILE = "/tmp/apltv-imdb.bin", IMDB_DAY = 24 * 3600 * 1000;
var imdbTab = null, imdbWaiting = null;
function imdbFind(tab, id) {
    var n = parseInt(String(id).replace(/^tt/, ""), 10);
    if (!(n > 0)) return 0;
    var lo = 0, hi = tab.n - 1;
    while (lo <= hi) {
        var mid = (lo + hi) >> 1, v = tab.ids[mid];
        if (v === n) return tab.r[mid] / 10;
        if (v < n) lo = mid + 1; else hi = mid - 1;
    }
    return 0;
}
function loadImdb(cb) {
    if (imdbTab && Date.now() - imdbTab.at < IMDB_DAY) { cb(null, imdbTab); return; }
    if (imdbWaiting) { imdbWaiting.push(cb); return; }
    imdbWaiting = [cb];
    var fs = require("fs");
    function done(err, tab) {
        if (tab) imdbTab = tab;
        if (err) log("imdb ratings: " + err.message);
        var w = imdbWaiting; imdbWaiting = null;
        w.forEach(function (fn) { fn(imdbTab ? null : err, imdbTab); });
    }
    fs.readFile(IMDB_FILE, function (e, buf) {
        try {
            if (!e && buf.length > 12) {
                var at = buf.readDoubleLE(0), n = buf.readUInt32LE(8);
                if (Date.now() - at < IMDB_DAY && buf.length === 12 + n * 5) {
                    var ids = new Uint32Array(n), r = new Uint8Array(n);
                    new Uint8Array(ids.buffer).set(buf.slice(12, 12 + n * 4));
                    r.set(buf.slice(12 + n * 4));
                    log("imdb ratings: " + n + " titles from /tmp");
                    done(null, { at: at, n: n, ids: ids, r: r });
                    return;
                }
            }
        } catch (x) {}
        download();
    });
    function download() {
        log("imdb ratings: downloading");
        get(IMDB_URL, 180000, function (err, res) {
            if (err) { done(err); return; }
            if (res.status !== 200) { res.body.resume(); done(new Error("HTTP " + res.status)); return; }
            // id * 256 + rating*10 in one number: one native sort puts them in order
            var cap = 1 << 21, keys = new Float64Array(cap), n = 0, rest = "", header = true;
            function line(s) {
                if (header) { header = false; if (s.indexOf("tconst") === 0) return; }
                var t1 = s.indexOf("\t"), t2 = s.indexOf("\t", t1 + 1);
                if (t1 < 3 || t2 < 0) return;
                if (parseInt(s.slice(t2 + 1), 10) < 5) return;               // a handful of votes is not a rating
                var id = parseInt(s.slice(2, t1), 10), rate = Math.round(parseFloat(s.slice(t1 + 1, t2)) * 10);
                if (!(id > 0) || !(rate > 0)) return;
                if (n === cap) { var bigger = new Float64Array(cap * 2); bigger.set(keys); keys = bigger; cap *= 2; }
                keys[n++] = id * 256 + rate;
            }
            res.body.setEncoding("utf8");
            res.body.on("data", function (chunk) {
                var parts = (rest + chunk).split("\n");
                rest = parts.pop();
                for (var i = 0; i < parts.length; i++) line(parts[i]);
            });
            res.body.on("error", function (e) { done(e); });
            res.body.on("end", function () {
                try {
                    if (rest) line(rest);
                    if (n < 1000) { done(new Error("only " + n + " ratings")); return; }
                    var sorted = keys.subarray(0, n);
                    if (sorted.sort) sorted.sort(); else Array.prototype.sort.call(sorted, function (a, b) { return a - b; });
                    var ids = new Uint32Array(n), r = new Uint8Array(n);
                    for (var i = 0; i < n; i++) { var k = sorted[i]; r[i] = k % 256; ids[i] = (k - r[i]) / 256; }
                    keys = null;
                    var tab = { at: Date.now(), n: n, ids: ids, r: r };
                    log("imdb ratings: " + n + " titles");
                    done(null, tab);
                    var out = Buffer.alloc ? Buffer.alloc(12 + n * 5) : new Buffer(12 + n * 5);
                    out.writeDoubleLE(tab.at, 0); out.writeUInt32LE(n, 8);
                    var view = new Uint8Array(out.buffer, out.byteOffset || 0, out.length);
                    view.set(new Uint8Array(ids.buffer, 0, n * 4), 12);
                    view.set(r, 12 + n * 4);
                    fs.writeFile(IMDB_FILE, out, function () {});
                } catch (x) { done(x); }
            });
        });
    }
}

/* ---------- XMLTV, read as it arrives ---------- */
/* A programme's episode, put before its plot (#67): <episode-num system="onscreen"> as written ("S13E06"), else
   xmltv_ns ("12.5." counts from zero: S13E06), and its <sub-title> ("Birds of Prey") */
function pad2(n) { return n < 10 ? "0" + n : String(n); }
function epLine(inner, title) {
    if (inner.indexOf("<episode-num") < 0 && inner.indexOf("<sub-title") < 0) return "";
    var sub = decodeXml((inner.match(/<sub-title[^>]*>([\s\S]*?)<\/sub-title>/) || [])[1]).trim(), num = "";
    var on = decodeXml((inner.match(/<episode-num[^>]*system="onscreen"[^>]*>([\s\S]*?)<\/episode-num>/) || [])[1]).trim();
    if (on && on.length <= 24) num = on;
    else {
        var ns = (inner.match(/<episode-num[^>]*system="xmltv_ns"[^>]*>([\s\S]*?)<\/episode-num>/) || [])[1];
        var p = ns ? String(ns).replace(/\s/g, "").split(".") : [];
        var s = parseInt((p[0] || "").split("/")[0], 10), e = parseInt((p[1] || "").split("/")[0], 10);
        if (e >= 0) num = (s >= 0 ? "S" + pad2(s + 1) : "") + "E" + pad2(e + 1);
        else if (s >= 0) num = "S" + pad2(s + 1);
    }
    if (sub && sub === title) sub = "";
    return [num, sub].filter(Boolean).join(" · ");
}
function withEp(inner, title, desc) { var ep = epLine(inner, title); return (ep ? ep + (desc ? "\n" + desc : "") : desc).slice(0, 320); }
/* (2.2, #105) A programme's picture for the channel cards: an explicit backdrop (<image type="backdrop">, or one said
   to be landscape) before the <icon>, which is often a poster; and the TMDB id the guide gives (<episode-num
   system="themoviedb.org">movie/603</episode-num>), after a line break, so the app asks TMDB for that very title */
function progPic(inner) {
    var url = "";
    if (inner.indexOf("<image") >= 0) {
        var bd = inner.match(/<image\b[^>]*\btype="backdrop"[^>]*>\s*([^<\s]+)\s*<\/image>/) || inner.match(/<image\b[^>]*\borient="L"[^>]*>\s*([^<\s]+)\s*<\/image>/);
        if (bd) url = bd[1];
    }
    if (!url) url = (inner.match(/<icon[^>]*src="([^"]*)"/) || [])[1] || "";
    url = url ? decodeXml(url).trim() : "";
    if (inner.indexOf("themoviedb") >= 0) {
        var tm = inner.match(/<episode-num[^>]*system="themoviedb(?:\.org)?"[^>]*>\s*(movie|tv)\/(\d+)/i);
        if (tm) url += "\ntmdb:" + tm[1].toLowerCase() + "/" + tm[2];
    }
    // its genre and its age rating, for the Guide's header (js/epg.js factsOf)
    var cat = inner.match(/<category[^>]*>\s*([^<\s][^<]{0,59})<\/category>/), age = inner.match(/<rating[^>]*>\s*<value>\s*([^<\s][^<]{0,11})<\/value>/);
    if (cat) url += "\ncat:" + decodeXml(cat[1]).trim();
    if (age) url += "\nage:" + decodeXml(age[1]).trim();
    if (isNew(inner)) url += "\nnew";
    return url;
}
// <new/>: never shown before. Always the last of progPic's lines, and sent alone for the hours without pictures (guideProgs)
function isNew(inner) { return /<new\s*\/?>/.test(inner); }
function decodeXml(s) {
    return String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, function (m, n, d, h) {
        if (d) return String.fromCharCode(parseInt(d, 10));
        if (h) return String.fromCharCode(parseInt(h, 16));
        return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[n.toLowerCase()];
    }).trim();
}
function xmltvTime(s) {
    var m = String(s || "").match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/);
    if (!m) return 0;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    if (m[7]) { var sign = m[7][0] === "-" ? -1 : 1; t -= sign * ((+m[7].slice(1, 3)) * 60 + (+m[7].slice(3, 5))) * 60000; }
    return t;
}
/* Memory: a provider's guide is a few hundred MB as text. It was kept here whole 10 minutes after its last use (it was
   3 h: the service held ~200 MB on the M8, and the screen then had to swap), and the app took all of it at once.
   (2.0.3) Kept compact now (guideStore below): times and titles here, plots and pictures in a file on the screen's own
   storage. The compact copy leaves memory 30 minutes after its last use; its files stay 3 hours, read back by a
   helper started again instead of downloading the whole guide again. */
var EPG_KEEP_MS = 30 * 60 * 1000;
setInterval(function () {
    Object.keys(epgCache).forEach(function (k) { var c = epgCache[k]; if (c && !c.waiting && Date.now() - (c.used || c.at) > EPG_KEEP_MS) { guideClose(c); delete epgCache[k]; } });
}, 60 * 1000);
/* A guide whose server only lets some players in: the name the app learned for it (core.js), or VLC after a
   refusal (403) under APL TV's own name */
var epgUa = {}, VLC_UA = "VLC/3.0.21 LibVLC/3.0.21";
function getGuide(target, ms, cb) {
    get(target, ms, function (err, res) {
        if (!err && (res.status === 403 || res.status === 401) && !epgUa[target]) {
            res.body.resume();
            log("epg refused (" + res.status + "): asked again as VLC");
            get(target, ms, function (e2, r2) { if (!e2 && r2.status === 200) epgUa[target] = VLC_UA; cb(e2, r2); }, 0, false, { "User-Agent": VLC_UA });
            return;
        }
        cb(err, res);
    }, 0, false, epgUa[target] ? { "User-Agent": epgUa[target] } : undefined);
}
/* ---------- (2.0.3) a provider's lists (Xtream) read here, the app gets only what it keeps ----------
   get_vod_streams of a big account is 50 to 150 MB of JSON with twenty fields per movie: the page held that text, then
   all its objects, at once (the Samsung crash reports of 09/12 with 100,000 movies and more closed right then). Here it
   is read one movie at a time as it arrives, and the app gets a list of rows with the few fields it uses: about a fifth.
   The rows' order is XFIELDS[kind], sent with them; "a|b": the first of those fields that has a value, sent as a (js/data.js
   reads a || b the same way). */
var XFIELDS = {
    live: ["stream_id", "name", "stream_icon", "category_id", "epg_channel_id", "tv_archive", "tv_archive_duration"],
    movies: ["stream_id", "name", "year|releaseDate|release_date", "tmdb|tmdb_id", "stream_icon", "category_id", "rating", "added", "container_extension"],
    series: ["series_id", "name", "releaseDate|release_date", "cover", "category_id", "rating", "last_modified", "backdrop_path"]
};
// only these: a name ("1917") or a guide id stays text
var NUMERIC = { stream_id: 1, series_id: 1, category_id: 1, rating: 1, added: 1, last_modified: 1, tmdb: 1, year: 1, tv_archive: 1, tv_archive_duration: 1 };
function xList(target, kind, ua, res, keep) {
    var alts = XFIELDS[kind].map(function (k) { return k.split("|"); }), keys = alts.map(function (a) { return a[0]; }), t0 = Date.now();
    get(target, 240000, function (err, r) {
        if (err) { send(res, 502, { error: err.message }); return; }
        if (r.status !== 200) { r.body.resume(); send(res, r.status >= 400 ? r.status : 502, { error: "HTTP " + r.status }); return; }
        var buf = "", pos = 0, depth = 0, objAt = -1, started = false, failed = false, n = 0, out = [], outLen = 0;
        // (2.4.2) keep: the rows written on this device's storage too (catStore), for the app's questions after (/xq)
        var st = keep && kind !== "live" ? catStoreOpen(target, kind, keys) : null;
        function fail(why) {
            if (failed) return; failed = true;
            try { r.body.destroy(); } catch (e) {}
            if (st) { catStoreAbort(st); st = null; }
            if (!started) send(res, 422, { error: why }); else { try { res.destroy(); } catch (e) {} }
            log("list " + kind + ": " + why);
        }
        function flush(end) {
            if (!out.length && !end) return;
            if (st && out.length) catStoreWrite(st, out);
            var part = out.join(","); out = []; outLen = 0;
            if (!started) {
                started = true; cors(res);
                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
                res.write('{"v":1,"kind":' + JSON.stringify(kind) + ',"fields":' + JSON.stringify(keys) + (st ? ',"store":' + JSON.stringify(st.name) : "") + ',"rows":[' + part);
            } else if (part) res.write("," + part);
        }
        r.body.setEncoding("utf8");
        r.body.on("data", function (chunk) {
            if (failed) return;
            buf += chunk;
            var L = buf.length, i = pos, c;
            if (!depth && objAt < 0 && n === 0 && !started) {
                var first = buf.replace(/^[\s\ufeff]+/, "").charAt(0);
                if (!first) return;
                if (first !== "[") { fail("not a list"); return; }
            }
            while (i < L) {
                c = buf.charCodeAt(i);
                if (c === 34) {                                   // a string: to its closing quote
                    var j = i + 1, k;
                    for (;;) {
                        k = buf.indexOf('"', j);
                        if (k < 0) break;
                        var b = k - 1, bs = 0;
                        while (b > i && buf.charCodeAt(b) === 92) { bs++; b--; }
                        if (bs % 2 === 0) break;
                        j = k + 1;
                    }
                    if (k < 0) break;                             // the rest comes with the next piece
                    i = k + 1; continue;
                }
                if (c === 123 || c === 91) { if (depth === 1 && c === 123) objAt = i; depth++; }
                else if (c === 125 || c === 93) {
                    depth--;
                    if (depth === 1 && c === 125 && objAt >= 0) {
                        var o = null;
                        try { o = JSON.parse(buf.slice(objAt, i + 1)); } catch (e) {}
                        objAt = -1;
                        if (o && typeof o === "object") {
                            var row = new Array(keys.length), last = -1;
                            for (var f = 0; f < keys.length; f++) {
                                var al = alts[f], v = o[al[0]];
                                for (var x = 1; x < al.length && (v === undefined || v === null || v === ""); x++) v = o[al[x]];
                                if (keys[f] === "backdrop_path") v = Array.isArray(v) ? v[0] : v;
                                // "1950", "100", "7.5" sent as numbers when they read back the same (a number costs the page no string)
                                else if (NUMERIC[keys[f]] && typeof v === "string" && v.length < 16 && /^(0|[1-9]\d*)(\.\d*[1-9])?$/.test(v) && String(+v) === v) v = +v;
                                if (v !== undefined && v !== null && v !== "") { row[f] = v; last = f; } else row[f] = null;
                            }
                            row.length = last + 1;
                            var js = JSON.stringify(row);
                            if (st) catStoreRow(st, row, o.name);
                            out.push(js); outLen += js.length; n++;
                            if (outLen > 256000) flush(false);
                        }
                    }
                    if (depth === 0) { i++; break; }
                }
                i++;
            }
            // what is read goes; an object begun stays whole for the next piece
            if (objAt >= 0) { buf = buf.slice(objAt); pos = i - objAt; objAt = 0; }
            else { buf = buf.slice(i); pos = 0; }
            if (buf.length > 8000000) fail("an item too big");
        });
        r.body.on("end", function () {
            if (failed) return;
            if (!started && n === 0 && !/^\s*\[\s*\]?\s*$/.test(buf) && buf.replace(/\s+/g, "")) { fail("not a list"); return; }
            flush(true);
            // (2.4.2) whether the rows are kept here: said after them (a helper from before ends with "]}")
            var kept = st ? catStoreEnd(st) : false;
            res.end(st ? '],"stored":' + kept + "}" : "]}");
            log("list " + kind + ": " + n + " in " + (Date.now() - t0) + " ms" + (st ? (kept ? ", kept on this device's storage" : ", not kept (no room)") : ""));
        });
        r.body.on("error", function (e) { fail(e.message); });
    }, 0, false, ua ? { "User-Agent": ua } : undefined);
}
function learnUa(b) { if (b && typeof b.ua === "string" && b.ua && b.ua.length < 200) epgUa[b.url] = b.ua; }
/* ---------- (2.4.2) a big playlist's movies and series kept on this device's storage, not in the app's page ----------
   Crash reports #152 to #307: Samsung and LG TVs closed with 200,000 to 1,270,000 titles in the page (some 350 MB for
   all of it). Asked to (/xlist keep), the rows read above are written here too, in the guides' folder: c-<hash>-<kind>
   .rows (a row a line, as sent), .off (where each row starts), .cat (each row's category, as a number), .fold (each
   row's name as Search reads it), .ids (its number) and .json (what they are). The page keeps the newest titles of each category and asks
   for the rest (/xq): rows by their number, a category's, the ones whose name has words. Written as -n files, put in
   place once whole: a failed reading keeps the copy of before. */
var CAT_FOLD = { "\u0142": "l", "\u0153": "oe", "\u00e6": "ae", "\u00f8": "o", "\u00df": "ss", "\u0111": "d", "\u00f0": "d", "\u00fe": "th", "\u0131": "i" }, CAT_FOLD_RE = /[\u0142\u0153\u00e6\u00f8\u00df\u0111\u00f0\u00fe\u0131]/g;
// js/smart.js fold, the same (both sides must agree: the page asks with words folded that way)
function catFold(s) {
    s = String(s || "").toLowerCase();
    s = s.replace(CAT_FOLD_RE, function (c) { return CAT_FOLD[c]; });
    try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
    s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[\u0622\u0623\u0625\u0671]/g, "\u0627").replace(/\u0629/g, "\u0647").replace(/\u0649/g, "\u064A")
         .replace(/[\u060C\u061B\u061F\u066A-\u066D\u06D4]/g, " ");
    return s.replace(/[^a-z0-9+\u0370-\u03FF\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0750-\u077F]+/g, " ").trim();
}
function catName(target, kind) { return "c-" + crypto.createHash("sha1").update(String(target)).digest("hex").slice(0, 16) + "-" + kind; }
function catStoreOpen(target, kind, keys) {
    var fs = require("fs"), dir = guideDir();
    if (!dir) return null;
    var st = { name: catName(target, kind), dir: dir, kind: kind, keys: keys, n: 0, pos: 0, off: new Float64Array(65536), cat: new Int32Array(65536), cats: {}, catList: [], fold: [], ids: [], ci: keys.indexOf("category_id") };
    try { st.fd = fs.openSync(dir + "/" + st.name + "-n.rows", "w"); st.ff = fs.openSync(dir + "/" + st.name + "-n.fold", "w"); st.fi = fs.openSync(dir + "/" + st.name + "-n.ids", "w"); }
    catch (e) { log("catalog store: " + e.message); catStoreAbort(st); return null; }
    return st;
}
function catStoreRow(st, row, name) {
    if (st.failed) return;
    var i = st.n++;
    if (i >= st.off.length) {
        var o2 = new Float64Array(st.off.length * 2); o2.set(st.off); st.off = o2;
        var c2 = new Int32Array(st.cat.length * 2); c2.set(st.cat); st.cat = c2;
    }
    var c = st.ci >= 0 ? row[st.ci] : null, k = c === null || c === undefined ? "" : String(c), x = st.cats[k];
    if (x === undefined) { x = st.cats[k] = st.catList.length; st.catList.push(k); }
    st.cat[i] = x;
    st.fold.push(catFold(name));
    st.ids.push(JSON.stringify(row[0] === undefined ? null : row[0]));
}
function catStoreWrite(st, lines) {
    if (st.failed) return;
    var fs = require("fs"), at = st.n - lines.length;
    try {
        var b = Buffer.from(lines.join("\n") + "\n", "utf8"), p = st.pos;
        for (var i = 0; i < lines.length; i++) { st.off[at + i] = p; p += Buffer.byteLength(lines[i], "utf8") + 1; }
        fs.writeSync(st.fd, b, 0, b.length, st.pos); st.pos += b.length;
        var f = Buffer.from(st.fold.join("\n") + "\n", "utf8"); st.fold = [];
        fs.writeSync(st.ff, f, 0, f.length);
        var d = Buffer.from(st.ids.join("\n") + "\n", "utf8"); st.ids = [];
        fs.writeSync(st.fi, d, 0, d.length);
    } catch (e) { log("catalog store: " + e.message); catStoreAbort(st); }
}
function catStoreAbort(st) {
    var fs = require("fs");
    st.failed = true;
    try { if (st.fd !== undefined) fs.closeSync(st.fd); } catch (e) {}
    try { if (st.ff !== undefined) fs.closeSync(st.ff); } catch (e) {}
    try { if (st.fi !== undefined) fs.closeSync(st.fi); } catch (e) {}
    ["rows", "fold", "ids"].forEach(function (x) { try { fs.unlinkSync(st.dir + "/" + st.name + "-n." + x); } catch (e) {} });
    st.off = st.cat = null; st.fold = []; st.ids = [];
}
function catStoreEnd(st) {
    if (st.failed) return false;
    var fs = require("fs"), base = st.dir + "/" + st.name;
    try {
        fs.closeSync(st.fd); fs.closeSync(st.ff); fs.closeSync(st.fi); st.fd = st.ff = st.fi = undefined;
        catClose(st.name);                          // the copy of before let go (a file still open can't be replaced on Windows)
        var off = Buffer.from(st.off.buffer, 0, st.n * 8), cat = Buffer.from(st.cat.buffer, 0, st.n * 4);
        fs.writeFileSync(base + ".off", off); fs.writeFileSync(base + ".cat", cat);
        fs.renameSync(base + "-n.rows", base + ".rows"); fs.renameSync(base + "-n.fold", base + ".fold"); fs.renameSync(base + "-n.ids", base + ".ids");
        fs.writeFileSync(base + ".json", JSON.stringify({ v: 1, kind: st.kind, fields: st.keys, n: st.n, cats: st.catList, size: st.pos, at: Date.now() }));
    } catch (e) { log("catalog store: " + e.message); catStoreAbort(st); return false; }
    st.off = st.cat = null;
    return true;
}
/* A kept list opened for questions: its index read once, let go 2 minutes after its last use */
var catOpen = {};
setInterval(function () { Object.keys(catOpen).forEach(function (k) { if (Date.now() - catOpen[k].used > 120000) catClose(k); }); }, 30000);
function catClose(name) {
    var c = catOpen[name];
    if (!c) return;
    delete catOpen[name];
    try { require("fs").closeSync(c.fd); } catch (e) {}
}
function catGet(name) {
    if (!/^c-[0-9a-f]{16}-(movies|series)$/.test(String(name))) return null;
    var c = catOpen[name], fs = require("fs"), dir = guideDir();
    if (c) { c.used = Date.now(); return c; }
    if (!dir) return null;
    try {
        var base = dir + "/" + name, m = JSON.parse(fs.readFileSync(base + ".json", "utf8")), ob = fs.readFileSync(base + ".off"), cb = fs.readFileSync(base + ".cat");
        // the files' bytes copied into arrays of their own (a Buffer's place in memory may not suit a Float64Array)
        var off = new Float64Array(m.n), cat = new Int32Array(m.n);
        for (var i = 0; i < m.n; i++) { off[i] = ob.readDoubleLE(i * 8); cat[i] = cb.readInt32LE(i * 4); }
        c = catOpen[name] = { name: name, meta: m, off: off, cat: cat, fd: fs.openSync(base + ".rows", "r"), used: Date.now() };
        return c;
    } catch (e) { return null; }
}
function catDrop(name) {
    if (!/^c-[0-9a-f]{16}-(movies|series)$/.test(String(name))) return;
    var fs = require("fs"), dir = guideDir();
    catClose(name);
    if (dir) ["rows", "off", "cat", "fold", "ids", "json"].forEach(function (x) { try { fs.unlinkSync(dir + "/" + name + "." + x); } catch (e) {} });
}
// the kept lists not asked for 30 days go (another playlist, one removed)
function catSweep() {
    var fs = require("fs"), dir = guideDir();
    if (!dir) return;
    try {
        fs.readdirSync(dir).forEach(function (f) {
            var m = /^(c-[0-9a-f]{16}-(movies|series))\.json$/.exec(f);
            if (!m) return;
            try { if (Date.now() - fs.statSync(dir + "/" + f).mtime.getTime() > 30 * 86400000) catDrop(m[1]); } catch (e) {}
        });
    } catch (e) {}
}
setTimeout(catSweep, 60000);
/* The rows of numbers idx (ascending) sent as /xlist sends them; read a stretch of the file at a time */
function catSend(c, idx, res, what) {
    var fs = require("fs"), m = c.meta, t0 = Date.now(), k = 0, sent = 0, gone = false;
    res.on("close", function () { gone = true; });
    cors(res);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.write('{"v":1,"kind":' + JSON.stringify(m.kind) + ',"fields":' + JSON.stringify(m.fields) + ',"n":' + m.n + ',"rows":[');
    function endOf(i) { return i + 1 < m.n ? c.off[i + 1] : m.size; }
    (function next() {
        var buf = [], len = 0;
        while (!gone && k < idx.length && len < 256000) {
            // a stretch: the next rows asked as long as they are near (64 KB), 1 MB at most
            var a = k, from = c.off[idx[a]], to = endOf(idx[a]);
            while (k + 1 < idx.length && c.off[idx[k + 1]] - to < 65536 && endOf(idx[k + 1]) - from < 1048576) { k++; to = endOf(idx[k]); }
            var b = Buffer.alloc(to - from);
            try { fs.readSync(c.fd, b, 0, b.length, from); } catch (e) { log("catalog store: " + e.message); k = idx.length; break; }
            for (var j = a; j <= k; j++) { var s = b.toString("utf8", c.off[idx[j]] - from, endOf(idx[j]) - 1 - from); buf.push(s); len += s.length; }
            k++;
        }
        if (gone) return;
        var part = buf.length ? (sent ? "," : "") + buf.join(",") : "";
        sent += buf.length;
        if (k < idx.length) { if (res.write(part)) setImmediate(next); else res.once("drain", next); return; }
        res.end(part + "]}");
        c.used = Date.now();
        log("catalog store " + what + ": " + sent + " rows in " + (Date.now() - t0) + " ms");
    })();
}
// one of a kept list's files (.fold, .ids) read a piece at a time: fn(text of whole lines, the first one's number);
// fn true: stop there
function catChunks(c, ext, fn) {
    var fs = require("fs"), dir = guideDir(), fd, line = 0, rest = "", pos = 0, b = Buffer.alloc(1048576);
    try { fd = fs.openSync(dir + "/" + c.name + "." + ext, "r"); } catch (e) { return; }
    try {
        for (;;) {
            var got = fs.readSync(fd, b, 0, b.length, pos);
            if (!got) return;
            pos += got;
            // a piece ends at its last whole line (a letter of several bytes never cut: \n is one byte)
            var end = got;
            while (end > 0 && b[end - 1] !== 10) end--;
            if (!end) { rest += b.toString("utf8", 0, got); continue; }
            var text = rest + b.toString("utf8", 0, end);
            rest = b.toString("utf8", end, got);
            if (fn(text, line)) return;
            for (var k = text.indexOf("\n"); k >= 0; k = text.indexOf("\n", k + 1)) line++;
        }
    } finally { try { fs.closeSync(fd); } catch (e) {} }
}
// each line of them given to fn(line, its number); fn true: stop there
function catLines(c, ext, fn) {
    catChunks(c, ext, function (text, first) {
        var lines = text.split("\n");
        for (var i = 0; i < lines.length - 1; i++) if (fn(lines[i], first + i)) return true;
        return false;
    });
}
// the numbers of the rows whose folded name has all these words (the longest looked for first), max of them
function catFind(c, words, max) {
    var out = [];
    words = words.slice().sort(function (x, y) { return y.length - x.length; });
    catLines(c, "fold", function (l, i) {
        for (var w = 0; w < words.length; w++) if (l.indexOf(words[w]) === -1) return false;
        out.push(i);
        return out.length >= max;
    });
    return out;
}
// the rows of these numbers (as the provider gives them: 123, "abc")
function catIds(c, ids) {
    var want = {}, n = 0, out = [];
    ids.forEach(function (v) { if (typeof v === "number" || typeof v === "string") { var k = JSON.stringify(v); if (!want[k]) { want[k] = 1; n++; } } });
    if (n) catLines(c, "ids", function (l, i) { if (want[l]) { out.push(i); delete want[l]; n--; } return n <= 0; });
    return out;
}
/* (2.4.2) The rows that may be these titles (the app's Home rows, View Catalog, Universes: TMDB's lists against your
   playlist, js/data.js findTitles): titles as their folded words; a row is one when its name has all of a title's
   words, or has them written together ("spiderman", "spider man"). The app then checks each one as it does its own. A
   title's word looked up in a table for each word of each name: one reading of the names for the whole list. */
function catMatch(c, titles, per, max) {
    var by = {}, ws = [], joined = [], hits = [], out = [];
    titles.forEach(function (t, p) {
        var w = (Array.isArray(t) ? t : []).map(function (x) { return String(x); }).filter(Boolean);
        if (!w.length) return;
        ws[p] = w; joined[p] = w.join(""); hits[p] = 0;
        var longest = w.slice().sort(function (a, b) { return b.length - a.length; })[0];
        (by[longest] = by[longest] || []).push(p);
        if (w.length > 1) (by[joined[p]] = by[joined[p]] || []).push(p);
    });
    var keys = Object.keys(by);
    if (!keys.length) return out;
    // the words looked for at once: one pattern, the longest first (4 times quicker than each name cut into words)
    var re = new RegExp("(?:^|[ \\n])(" + keys.sort(function (a, b) { return b.length - a.length; }).map(function (k) { return k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("|") + ")(?=[ \\n]|$)", "g");
    catChunks(c, "fold", function (text, first) {
        var m, line = first, at = 0;
        re.lastIndex = 0;
        while ((m = re.exec(text))) {
            var from = m.index + (m[0].length - m[1].length), s0 = text.lastIndexOf("\n", from - 1) + 1, e0 = text.indexOf("\n", from);
            if (e0 < 0) e0 = text.length;
            for (var k = text.indexOf("\n", at); k >= 0 && k < s0; k = text.indexOf("\n", k + 1)) line++;
            at = s0;
            var lw = text.slice(s0, e0).split(" "), set = {}, all = lw.join(""), cs = by[m[1]], done = false;
            for (var z = 0; z < lw.length; z++) set[lw[z]] = 1;
            for (var q = 0; q < cs.length && !done; q++) {
                var p = cs[q], ok = true;
                if (hits[p] >= per) continue;
                for (var x = 0; x < ws[p].length && ok; x++) if (!set[ws[p][x]]) ok = false;
                if (ok || all.indexOf(joined[p]) >= 0) { hits[p]++; out.push(line); done = true; }
            }
            if (out.length >= max) return true;
            re.lastIndex = e0;                                   // one row once: on to the next line
        }
        return false;
    });
    return out;
}
/* POST /xq { store, op, ... }: "rows" (bits: base64, a bit for each row, the first row's the lowest of the first byte),
   "cat" (cat: the provider's category, max), "find" (words: folded, max), "ids" (ids), "match" (titles: lists of
   folded words, per: rows for each at most), "drop". The rows go in the order they are kept. */
function catQuery(b, res) {
    if (b.op === "drop") { catDrop(b.store); send(res, 200, { ok: 1 }); return; }
    var c = catGet(b.store), idx = [], i, max = Math.min(+b.max || 50000, 400000);
    if (!c) { send(res, 404, { error: "no such list here" }); return; }
    var n = c.meta.n;
    if (b.op === "rows" && typeof b.bits === "string") {
        var bits = Buffer.from(b.bits, "base64");
        for (i = 0; i < n; i++) if (bits[i >> 3] & (1 << (i & 7))) idx.push(i);
    } else if (b.op === "cat") {
        var want = c.meta.cats.indexOf(String(b.cat));
        if (want >= 0) for (i = 0; i < n && idx.length < max; i++) if (c.cat[i] === want) idx.push(i);
    } else if (b.op === "find" && Array.isArray(b.words) && b.words.length) {
        idx = catFind(c, b.words.map(catFold).filter(Boolean), Math.min(max, 400));
    } else if (b.op === "ids" && Array.isArray(b.ids)) {
        idx = catIds(c, b.ids.slice(0, 5000)).sort(function (x, y) { return x - y; });
    } else if (b.op === "match" && Array.isArray(b.titles)) {
        idx = catMatch(c, b.titles.slice(0, 5000), Math.min(+b.per || 6, 20), Math.min(max, 20000)).sort(function (x, y) { return x - y; });
    } else { send(res, 400, { error: "bad request" }); return; }
    catSend(c, idx, res, b.op);
}
/* ---------- (2.0.3) the provider's guide kept compact ----------
   For each channel: start and end times (seconds after GUIDE_BASE, two Int32Arrays), the titles, and where its plot
   and picture are in the guide's file ([plot, picture] as one JSON line). 150,000 programmes: a few MB here instead of
   ~200. No folder to write in: the plots stay here, as before. */
var GUIDE_BASE = 1700000000, GUIDE_FRESH_MS = 3 * 3600 * 1000, guideDirSeen;
function guideDir() {
    if (guideDirSeen !== undefined) return guideDirSeen;
    var fs = require("fs"), c = [], plat = String(global.APLTV_PLATFORM || "");
    if (process.env.APLTV_GUIDE_DIR) c.push(process.env.APLTV_GUIDE_DIR);
    if (/^Desktop/.test(plat)) c.push(process.platform === "win32" ? (process.env.LOCALAPPDATA || os.tmpdir()) + "/APL TV/guides"
        : (process.env.XDG_CACHE_HOME || ((process.env.HOME || os.tmpdir()) + (process.platform === "darwin" ? "/Library/Caches" : "/.cache"))) + "/apl-tv/guides");
    if (plat === "iOS" && global.APLTV_TMP) c.push(global.APLTV_TMP + "/guides");
    // Samsung: the app's own storage (never /tmp: it is the TV's memory); LG: its internal storage
    c.push("/opt/usr/home/owner/apps_rw/APLTVMedia/data/guides");
    if (process.env.HOME) c.push(process.env.HOME + "/apps_rw/APLTVMedia/data/guides");
    c.push("/media/internal/.apltv-guides", "/media/developer/temp/apltv-guides");
    guideDirSeen = null;
    for (var i = 0; i < c.length && !guideDirSeen; i++) {
        try {
            try { fs.mkdirSync(c[i], { recursive: true }); } catch (e) { try { fs.mkdirSync(c[i]); } catch (x) {} }   // Node 8: no recursive
            var t = c[i] + "/.write-test";
            fs.writeFileSync(t, "1"); fs.unlinkSync(t);
            guideDirSeen = c[i];
        } catch (e) {}
    }
    log("guides kept in " + (guideDirSeen ? guideDirSeen : "memory (no folder to write in)"));
    if (guideDirSeen) guideSweep(guideDirSeen);
    return guideDirSeen;
}
// the files of guides older than 6 hours (another provider, a guide no longer used) go
function guideSweep(dir) {
    var fs = require("fs");
    try {
        fs.readdirSync(dir).forEach(function (f) {
            if (!/^g-[0-9a-f]+(-n)?\.(dat|idx)$/.test(f)) return;
            // (2.4, #138) a day (it was 6 hours): the copy of before is given at the start while the new file is read
            try { if (Date.now() - fs.statSync(dir + "/" + f).mtime.getTime() > 24 * 3600 * 1000) fs.unlinkSync(dir + "/" + f); } catch (e) {}
        });
    } catch (e) {}
}
/* A string cut from the text being read keeps that whole piece of text alive in V8 (a "sliced" string): 468,000 titles
   held 260 MB of the guide's text. A copy of its own is kept instead. */
function ownStr(x) { return x ? Buffer.from(String(x), "utf8").toString("utf8") : ""; }
function guideFile(target) { return "g-" + crypto.createHash("sha1").update(String(target)).digest("hex").slice(0, 16); }
function guideClose(entry) { if (entry && entry.fd !== null && entry.fd !== undefined) { try { require("fs").closeSync(entry.fd); } catch (e) {} entry.fd = null; } }
// a programme's plot and picture: from the file, or from memory without a folder
function guideDesc(entry, c, i) {
    if (c.d) return c.d[i] || null;
    if (c.o[i] < 0 || entry.fd === null || entry.fd === undefined) return null;
    try {
        var buf = Buffer.alloc ? Buffer.alloc(c.l[i]) : new Buffer(c.l[i]);
        require("fs").readSync(entry.fd, buf, 0, c.l[i], c.o[i]);
        return JSON.parse(buf.toString("utf8"));
    } catch (e) { return null; }
}
/* A channel's programmes between from and to, as the app knows them: [start, end, title, plot(, picture)]. The plots
   only for the programmes starting before descUntil (2.0.3: a big guide's plots for 30 hours of 5,000 channels were
   most of the answer the page had to read at once). */
function guideProgs(entry, id, from, to, descUntil) {
    var c = entry.idx[id];
    if (!c) return null;
    var out = [];
    for (var i = 0; i < c.n; i++) {
        var st = (c.s[i] + GUIDE_BASE) * 1000, sp = (c.e[i] + GUIDE_BASE) * 1000;
        if (sp <= from || st >= to) continue;
        var dp = st < descUntil ? guideDesc(entry, c, i) : null, p = [st, sp, c.t[i], dp && dp[0] || ""];
        if (dp && dp[1]) p.push(dp[1]);
        else if (c.w[i]) p.push("\nnew");
        out.push(p);
    }
    return out;
}
/* XMLTV lets a programme come without its end ("stop"): it lasts until the channel's next one starts (not a copy of it at
   the same time), the last one an hour. Those programmes were left out: a guide without ends was empty. s, e: the starts and
   the ends, sorted by start. Helper.java and samsung/js/nohelper.js do the same. */
function guideEnds(s, e, n, hour) {
    for (var i = 0, k; i < n; i++) {
        if (e[i] > s[i]) continue;
        for (k = i + 1; k < n && s[k] === s[i];) k++;
        e[i] = k < n ? s[k] : s[i] + hour;
    }
}
// not kept: over before from, or starting after to (one without its end: started more than a day before from)
function guideSkip(st, sp, from, to) { return (sp > st ? sp < from : st < from - 86400000) || st > to; }
// the parsed lists turned compact (sorted by start)
function guidePack(tmp, ram) {
    var idx = {};
    Object.keys(tmp).forEach(function (id) {
        var a = tmp[id], n = a.s.length, order = new Array(n), i;
        for (i = 0; i < n; i++) order[i] = i;
        order.sort(function (x, y) { return a.s[x] - a.s[y]; });
        var c = { n: n, s: new Int32Array(n), e: new Int32Array(n), t: new Array(n), o: new Int32Array(n), l: new Int32Array(n), d: ram ? new Array(n) : null, w: {} };        // w: the new ones
        for (i = 0; i < n; i++) {
            var k = order[i];
            c.s[i] = a.s[k]; c.e[i] = a.e[k]; c.t[i] = a.t[k]; c.o[i] = a.o[k]; c.l[i] = a.l[k];
            if (ram) c.d[i] = a.d[k];
            if (a.w[k]) c.w[i] = 1;
        }
        guideEnds(c.s, c.e, n, 3600);
        idx[id] = c;
    });
    return idx;
}
// the compact copy written next to its file, so that a helper started again reads it back (3 hours)
function guideSave(entry, name) {
    var dir = guideDir();
    if (!dir || entry.ram) return;
    setTimeout(function () {
        try {
            var chans = {};
            Object.keys(entry.idx).forEach(function (id) {
                var c = entry.idx[id];
                chans[id] = [Array.prototype.slice.call(c.s), Array.prototype.slice.call(c.e), c.t, Array.prototype.slice.call(c.o), Array.prototype.slice.call(c.l), c.w];
            });
            require("fs").writeFileSync(dir + "/" + name + ".idx", JSON.stringify({ v: 1, at: entry.at, from: entry.from, to: entry.to, count: entry.count, names: entry.names, icons: entry.icons, chans: chans }));
        } catch (e) { log("epg: index not saved: " + e.message); }
    }, 2000);
}
// stale (2.4, #138): a copy up to a day old will do (the app has none of its own to show meanwhile)
function guideRead(name, stale) {
    var dir = guideDir(), fs = require("fs"), max = stale ? 24 * 3600 * 1000 : GUIDE_FRESH_MS;
    if (!dir) return null;
    try {
        var st = fs.statSync(dir + "/" + name + ".idx");
        if (Date.now() - st.mtime.getTime() > max) return null;
        var j = JSON.parse(fs.readFileSync(dir + "/" + name + ".idx", "utf8"));
        if (!j || j.v !== 1 || !j.chans || Date.now() - j.at > max) return null;
        var entry = { at: j.at, from: j.from, to: j.to, count: j.count || 0, names: j.names || {}, icons: j.icons || {}, idx: {}, fd: fs.openSync(dir + "/" + name + ".dat", "r"), waiting: null };
        Object.keys(j.chans).forEach(function (id) {
            var a = j.chans[id];
            entry.idx[id] = { n: a[0].length, s: Int32Array.from ? Int32Array.from(a[0]) : new Int32Array(a[0]), e: Int32Array.from ? Int32Array.from(a[1]) : new Int32Array(a[1]),
                              t: a[2], o: Int32Array.from ? Int32Array.from(a[3]) : new Int32Array(a[3]), l: Int32Array.from ? Int32Array.from(a[4]) : new Int32Array(a[4]), d: null, w: a[5] || {} };
        });
        return entry;
    } catch (e) { return null; }
}
/* (2.4, #138) stale: the app has no guide of its own to show (a first start, or its copy is over a day old). A copy of
   this helper up to a day old is then given at once, marked stale, while the new file is read behind it (the app asks
   again 10 minutes later); before, nothing came until the whole file was read again (up to 4 minutes). */
var guideBusy = {};
/* win: { from, to } the hours asked (Settings > TV Guide: up to 7 days each way). A copy read for fewer is read again
   (4 hours less will do at the end: a copy up to 3 hours old ends that much sooner) */
function guideCovers(c, win) { return !win || ((c.from || c.at - 6 * 3600000) <= win.from && (c.to || c.at + 3 * 86400000) >= win.to - 4 * 3600000); }
function loadXmltv(target, cb, fresh, stale, win) {
    var c = epgCache[target], busy = guideBusy[target];
    if (busy && busy.waiting && !guideCovers(busy, win) && !(c && !c.waiting && stale)) {
        busy.waiting.push(function (e) { if (e) cb(e); else loadXmltv(target, cb, false, stale, win); });
        return;
    }
    // fresh: the app asked for the provider's guide again (its Refresh); a copy of the last minute is that one already
    if (c && !c.waiting && Date.now() - c.at < (fresh ? 60000 : GUIDE_FRESH_MS) && guideCovers(c, win)) { c.used = Date.now(); cb(null, c); return; }
    if (c && c.waiting) { c.waiting.push(cb); return; }
    var name = guideFile(target), back = c || fresh ? null : guideRead(name, stale);
    if (back) {
        back.used = Date.now();
        epgCache[target] = back;
        c = back;
        log("epg: " + back.count + " programmes, " + Object.keys(back.idx).length + " channels, read back from the screen's storage" + (Date.now() - back.at > GUIDE_FRESH_MS ? " (" + Math.round((Date.now() - back.at) / 60000) + " min old)" : ""));
        if (Date.now() - back.at < GUIDE_FRESH_MS && guideCovers(back, win)) { cb(null, back); return; }
    }
    if (c && stale && !fresh) {
        c.used = Date.now(); c.stale = true;
        // the new file read once at a time, and not again for 10 minutes after one that failed
        if (!busy && !(Date.now() - (c.tried || 0) < 600000)) { c.tried = Date.now(); guideFetch(target, name, c, null, win); }
        cb(null, c);
        return;
    }
    if (busy) { busy.waiting.push(cb); return; }
    // (3.6) read again for more hours: with those it had too (the past days asked, then the days to come: read again each time)
    if (c && win && !fresh) win = { from: Math.min(win.from, Math.max(c.from || Infinity, Date.now() - 8 * 86400000)), to: Math.max(win.to, Math.min(c.to || 0, Date.now() + 8 * 86400000)) };
    if (c && !busy) { guideClose(c); delete epgCache[target]; c = null; }
    guideFetch(target, name, c, cb, win);
}
// the provider's file read; old: the copy given meanwhile, which stays until this one is whole
function guideFetch(target, name, old, cb, win) {
    var fs = require("fs"), dir = guideDir(), fd = null, pos = 0;
    // (2.4) written beside the copy in use, put in its place once whole (a failed download keeps the copy of before)
    if (dir) { try { fd = fs.openSync(dir + "/" + name + "-n.dat", "w"); } catch (e) { fd = null; } }
    var entry = { at: 0, idx: {}, names: {}, icons: {}, waiting: cb ? [cb] : [], count: 0, fd: null, ram: fd === null };
    var tmp = {};
    guideBusy[target] = entry;
    if (!old) epgCache[target] = entry;
    var from = entry.from = Math.min(Date.now() - 6 * 3600 * 1000, win ? win.from : Infinity), to = entry.to = Math.max(Date.now() + 3 * 86400 * 1000, win ? win.to : 0);
    log("epg: loading " + redact(target) + (old ? ", the copy of before given meanwhile" : ""));
    getGuide(target, 240000, function (err, res) {
        function done(e) {
            var w = entry.waiting; entry.waiting = null;
            delete guideBusy[target];
            if (fd !== null) { try { fs.closeSync(fd); } catch (x) {} fd = null; }
            if (!e) {
                entry.idx = guidePack(tmp, entry.ram); tmp = null;
                if (!entry.ram) {
                    // the copy of before let go first (a file still open can't be replaced on Windows)
                    if (old) guideClose(old);
                    if (epgCache[target] && epgCache[target] !== entry) guideClose(epgCache[target]);
                    try {
                        try { fs.unlinkSync(dir + "/" + name + ".idx"); } catch (x) {}
                        fs.renameSync(dir + "/" + name + "-n.dat", dir + "/" + name + ".dat");
                        entry.fd = fs.openSync(dir + "/" + name + ".dat", "r");
                    } catch (x) { e = x; }
                }
            }
            if (e) {
                if (!old || epgCache[target] === entry) delete epgCache[target];
                if (dir) { try { fs.unlinkSync(dir + "/" + name + "-n.dat"); } catch (x) {} }
                log("epg failed: " + e.message + (old ? " (the copy of before still given)" : ""));
            }
            else { entry.at = Date.now(); epgCache[target] = entry; log("epg: " + entry.count + " programmes, " + Object.keys(entry.idx).length + " channels" + (entry.ram ? "" : ", plots on the screen's storage")); guideSave(entry, name); }
            w.forEach(function (fn) { fn(e, entry); });
        }
        if (err) { done(err); return; }
        if (res.status !== 200) { res.body.resume(); done(new Error("HTTP " + res.status)); return; }
        var buf = "";
        res.body.setEncoding("utf8");
        res.body.on("data", function (chunk) {
            buf += chunk;
            var re = /<(programme|channel)\b([^>]*)>([\s\S]*?)<\/\1>/g, m, last = 0;
            while ((m = re.exec(buf))) {
                last = re.lastIndex;
                var attrs = m[2], inner = m[3];
                if (m[1] === "channel") {
                    var id = (attrs.match(/id="([^"]*)"/) || [])[1];
                    if (!id) continue;
                    var dn = (inner.match(/<display-name[^>]*>([\s\S]*?)<\/display-name>/) || [])[1];
                    var ic = (inner.match(/<icon[^>]*src="([^"]*)"/) || [])[1];
                    entry.names[ownStr(decodeXml(id))] = ownStr(decodeXml(dn));
                    if (ic) entry.icons[ownStr(decodeXml(id))] = ownStr(decodeXml(ic));
                    continue;
                }
                var ch = decodeXml((attrs.match(/channel="([^"]*)"/) || [])[1]);
                var st = xmltvTime((attrs.match(/start="([^"]*)"/) || [])[1]), sp = xmltvTime((attrs.match(/stop="([^"]*)"/) || [])[1]);
                if (!ch || !st || guideSkip(st, sp, from, to)) continue;
                var title = ownStr(decodeXml((inner.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1]));
                var desc = withEp(inner, title, decodeXml((inner.match(/<desc[^>]*>([\s\S]*?)<\/desc>/) || [])[1]));
                var pic = progPic(inner);                // (2.0) the programme's picture, for the channel cards (2.2: its backdrop first, and its TMDB id)
                var a = tmp[ch] || (tmp[ch = ownStr(ch)] = { s: [], e: [], t: [], o: [], l: [], d: entry.ram ? [] : null, w: {} });
                if (isNew(inner)) a.w[a.s.length] = 1;
                a.s.push(Math.round(st / 1000) - GUIDE_BASE); a.e.push(Math.round(sp / 1000) - GUIDE_BASE); a.t.push(title);
                if (!desc && !pic) { a.o.push(-1); a.l.push(0); if (a.d) a.d.push(null); }
                else if (a.d) { a.o.push(-1); a.l.push(0); a.d.push([ownStr(desc), ownStr(pic)]); }
                else {
                    var line = Buffer.from(JSON.stringify([desc, pic]) + "\n", "utf8");
                    try { fs.writeSync(fd, line, 0, line.length, pos); a.o.push(pos); a.l.push(line.length); pos += line.length; }
                    catch (x) { a.o.push(-1); a.l.push(0); }
                }
                entry.count++;
            }
            buf = buf.slice(last);
            if (buf.length > 4000000) buf = buf.slice(-200000);   // a broken file: never grow without end
        });
        res.body.on("end", function () { done(null); });
        res.body.on("error", function (e) { done(e); });
    });
}

/* A channel name reduced to letters and digits, without accents or quality ("France 2 HD" -> "france2").
   epg.js has the same function: both sides must agree. */
function compact(s) {
    s = String(s || "").toLowerCase();
    try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
    s = s.replace(/^\s*[a-z]{2,3}\s*[-|:]\s+/, "");          // "IT - Rai 1": the country written before the name
    return s.replace(/\b(uhd|fhd|hd|sd|4k|hevc|h265|raw|backup|\d{3,4}p)\b/g, " ").replace(/\+/g, "plus").replace(/[^a-z0-9]+/g, "");
}
/* A public guide read as it arrives: only the channels whose names the app asked for are kept */
function matchXmltv(target, names, from, to, cb) {
    var want = {}, idTo = {}, out = {}, icons = {}, count = 0;
    names.forEach(function (n) { want[n] = 1; });
    log("epg match: " + redact(target) + " for " + names.length + " names");
    getGuide(target, 180000, function (err, res) {
        if (err) { cb(err); return; }
        if (res.status !== 200) { res.body.resume(); cb(new Error("HTTP " + res.status)); return; }
        var buf = "", done = false;
        res.body.setEncoding("utf8");
        res.body.on("data", function (chunk) {
            buf += chunk;
            var re = /<(programme|channel)\b([^>]*)>([\s\S]*?)<\/\1>/g, m, last = 0;
            while ((m = re.exec(buf))) {
                last = re.lastIndex;
                if (m[1] === "channel") {
                    var id = decodeXml((m[2].match(/id="([^"]*)"/) || [])[1]);
                    if (!id) continue;
                    // a channel asked by its guide id ("#id:" + its tvg-id, js/epg.js): U.and.GOLD.HD.uk found as it is (#32)
                    var byId = "#id:" + id.toLowerCase();
                    // the channel's logo (<icon src>), kept for each name it answers to: the app shows it for a channel with none of its own
                    var ic = decodeXml((m[3].match(/<icon[^>]*\ssrc="([^"]*)"/) || [])[1]);
                    if (!/^https?:\/\//i.test(ic)) ic = "";
                    if (want[byId]) { (idTo[id] = idTo[id] || []).push(byId); if (ic) icons[byId] = ic; delete want[byId]; }
                    var dn, dre = /<display-name[^>]*>([\s\S]*?)<\/display-name>/g;
                    while ((dn = dre.exec(m[3]))) {
                        var c = compact(decodeXml(dn[1]));
                        if (c && want[c]) { (idTo[id] = idTo[id] || []).push(c); if (ic) icons[c] = ic; delete want[c]; }
                    }
                    continue;
                }
                var ch = decodeXml((m[2].match(/channel="([^"]*)"/) || [])[1]), who = idTo[ch];
                if (!who) continue;
                var st = xmltvTime((m[2].match(/start="([^"]*)"/) || [])[1]), sp = xmltvTime((m[2].match(/stop="([^"]*)"/) || [])[1]);
                if (!st || guideSkip(st, sp, from, to)) continue;
                var pt = decodeXml((m[3].match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1]);
                var pp = progPic(m[3]);
                var p = [st, sp, pt, withEp(m[3], pt, decodeXml((m[3].match(/<desc[^>]*>([\s\S]*?)<\/desc>/) || [])[1]))].concat(pp ? [pp] : []);
                who.forEach(function (n) { (out[n] = out[n] || []).push(p); });
                count++;
            }
            buf = buf.slice(last);
            if (buf.length > 4000000) buf = buf.slice(-200000);
        });
        res.body.on("end", function () {
            if (done) return; done = true;
            Object.keys(out).forEach(function (k) {
                var l = out[k].sort(function (a, b) { return a[0] - b[0]; }), e = l.map(function (p) { return p[1]; });
                if (l.every(function (p) { return p[1] > p[0]; })) return;
                guideEnds(l.map(function (p) { return p[0]; }), e, l.length, 3600000);
                out[k] = l.map(function (p, i) { return [p[0], e[i]].concat(p.slice(2)); }).filter(function (p) { return p[1] >= from; });
            });
            log("epg match: " + Object.keys(out).length + " channels, " + count + " programmes, " + Object.keys(icons).length + " logos");
            cb(null, out, icons);
        });
        res.body.on("error", function (e) { if (!done) { done = true; cb(e); } });
    });
}

/* ---------- the phone pages' lock (2.0) ----------
   What the phone and the app say to each other on the Wi-Fi is sealed with a key the app makes for each code. The
   key travels in the QR code's address after "#", which a browser never sends: this service and anyone listening
   on the network only see sealed boxes. ChaCha20 (RFC 8439) then HMAC-SHA256 (RFC 2104), written here because a
   page on http://192.168.x.x has no crypto.subtle. Never run by this service: its text goes into the phone pages.
   The same text in app/js/helper.js (tools/check.py checks both; tools/lanbox-check.js checks it against OpenSSL). */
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

/* ---------- the phone page ---------- */
function phoneCss() {
    return "*{box-sizing:border-box;margin:0;padding:0}body{font:17px -apple-system,BlinkMacSystemFont,'SF Pro Text',Roboto,sans-serif;background:#000;color:#fff;" +
        "min-height:100vh;background:radial-gradient(120% 70% at 20% 0%,#1d2639 0%,#0b0d13 55%,#000 100%);padding:28px 20px 60px}" +
        "h1{font-size:34px;font-weight:700;letter-spacing:-.5px;margin:18px 0 6px}h1 span{color:rgba(255,255,255,.6);font-weight:400}p.sub{color:rgba(255,255,255,.62);margin-bottom:26px;line-height:1.4}" +
        ".seg{display:flex;background:rgba(118,118,128,.24);border-radius:12px;padding:3px;margin-bottom:22px}.seg button{flex:1;border:0;background:none;color:#fff;font:600 15px inherit;padding:10px 2px;border-radius:9px}" +
        ".seg button.on{background:rgba(255,255,255,.9);color:#000}.card{background:rgba(255,255,255,.08);border-radius:16px;overflow:hidden;margin-bottom:14px;box-shadow:inset 0 1px 0 rgba(255,255,255,.12)}" +
        "label{display:block;padding:12px 16px 0;font-size:13px;color:rgba(255,255,255,.55);text-transform:uppercase;letter-spacing:.6px}" +
        "input,select{width:100%;border:0;background:none;color:#fff;font:17px inherit;padding:6px 16px 14px;outline:none}select{-webkit-appearance:none;appearance:none}option{color:#000}.card+.card{margin-top:0}.row{border-top:1px solid rgba(255,255,255,.08)}" +
        ".hint{font-size:14px;color:rgba(255,255,255,.5);margin:2px 4px 22px;line-height:1.4}button.go{width:100%;border:0;border-radius:14px;background:#fff;color:#000;font:600 18px inherit;padding:16px;margin-top:8px}" +
        "button.go:disabled{opacity:.5}.msg{margin-top:16px;text-align:center;color:#ff6961}.auto{margin-top:8px;text-align:center;color:#8e8e93;font-size:14px}.draft{background:#2c2c2e;border-radius:14px;padding:12px 14px;margin:12px 0}.draft p{margin:0 0 10px}.draft .sm{margin-right:8px}.done{text-align:center;padding-top:60px}.done .big{font-size:80px}.done h2{font-size:28px;margin:16px 0 8px}" +
        ".done p{color:rgba(255,255,255,.65)}.hide{display:none}" +
        "button.more{display:block;border:0;background:none;color:#0a84ff;font:17px inherit;padding:2px 4px 20px}";
}
/* The phone page in Polish, keyed by its English texts (the French is written next to each one below) */
var PHONE_PL = {
    "Or choose a file on this phone": "Albo wybierz plik na tym telefonie",
    "This file is too big (40 MB at most).": "Ten plik jest za du\u017cy (najwy\u017cej 40 MB).",
    "This file is not an M3U playlist.": "Ten plik nie jest playlist\u0105 M3U.",
    "This code has expired": "Ten kod wygasł",
    "On the screen, open APL TV › Settings › Add a playlist › From your phone, then scan the new code.": "Na ekranie otwórz APL TV › Ustawienia › Dodaj playlistę › Z telefonu, a potem zeskanuj nowy kod.",
    "Send your playlist to the screen. It goes straight to it on your Wi-Fi, through no other website.": "Wyślij playlistę na ekran. Trafi na niego bezpośrednio przez Twoją sieć Wi-Fi, bez pośrednictwa żadnej strony internetowej.",
    "Server": "Serwer",
    "Username": "Nazwa użytkownika",
    "Password": "Hasło",
    "The three details your provider gave you. A get.php link pasted in Server works too.": "Trzy dane od Twojego dostawcy. Możesz też wkleić link get.php w polu Serwer.",
    "Playlist address (M3U)": "Adres playlisty (M3U)",
    "Paste the link of your M3U playlist.": "Wklej link do playlisty M3U.",
    "Portal address": "Adres portalu",
    "MAC address": "Adres MAC",
    "The portal (MAG, Ministra) and the MAC address your provider registered. The serial number and device IDs only if it asks for them.": "Portal (MAG, Ministra) i adres MAC zarejestrowany przez dostawcę. Numer seryjny i identyfikatory urządzenia tylko wtedy, gdy ich wymaga.",
    "Box model": "Model dekodera",
    "Serial number (optional)": "Numer seryjny (opcjonalnie)",
    "Device ID 1 (optional)": "ID urządzenia 1 (opcjonalnie)",
    "Device ID 2 (optional)": "ID urządzenia 2 (opcjonalnie)",
    "Your Jellyfin or Emby server: its address, your user name and your password.": "Twój serwer Jellyfin lub Emby: jego adres, nazwa użytkownika i hasło.",
    "Plex links with a code: tap the button below, a code appears on the TV, then type it on plex.tv/link with this phone.": "Plex łączy się za pomocą kodu: stuknij przycisk poniżej, a gdy na telewizorze pojawi się kod, wpisz go na plex.tv/link na tym telefonie.",
    "Name (optional)": "Nazwa (opcjonalnie)",
    "My TV": "Mój telewizor",
    "TV guide address, XMLTV (optional)": "Adres przewodnika TV, XMLTV (opcjonalnie)",
    "Send to the screen": "Wyślij na ekran",
    "Sent!": "Wysłano!",
    "Look at your screen: APL TV is loading your playlist.": "Spójrz na ekran: APL TV wczytuje Twoją playlistę.",
    "Show the Plex code on the TV": "Pokaż kod Plex na telewizorze",
    "Fill in the server, the username and the password.": "Wpisz serwer, nazwę użytkownika i hasło.",
    "Fill in the portal and a MAC address like 00:1A:79:12:34:56.": "Wpisz portal i adres MAC, np. 00:1A:79:12:34:56.",
    "Fill in the server's address and your user name.": "Wpisz adres serwera i nazwę użytkownika.",
    "Paste the playlist's link.": "Wklej link do playlisty.",
    "Look at your TV: the Plex code is there. Type it on plex.tv/link.": "Spójrz na telewizor: jest na nim kod Plex. Wpisz go na plex.tv/link.",
    "This code has expired: scan the new one on the screen.": "Ten kod wygasł: zeskanuj nowy kod z ekranu.",
    "The screen did not answer. Is the phone on the same Wi-Fi?": "Ekran nie odpowiedział. Czy telefon jest w tej samej sieci Wi-Fi?",
    "TMDB key (optional)": "Klucz TMDB (opcjonalnie)",
    "For posters, summaries and ratings: your free key from themoviedb.org (Settings › API). You can send it alone.": "Do plakatów, opisów i ocen: Twój darmowy klucz z themoviedb.org (Ustawienia › API). Możesz wysłać sam klucz.",
    "Look at your screen: APL TV is checking your TMDB key.": "Spójrz na ekran: APL TV sprawdza Twój klucz TMDB.",
    "Sent locked, with a key only your screen knows.": "Wysyłane w zabezpieczonej formie, z kluczem, który zna tylko Twój ekran.",
    "Scan the code on the screen": "Zeskanuj kod z ekranu",
    "Open this page with your phone's camera, pointed at the code on the screen: the code carries the key that locks what you send.": "Otwórz tę stronę aparatem telefonu skierowanym na kod na ekranie: kod zawiera klucz, który zabezpiecza to, co wysyłasz.",
    // (2.5, #130)
    "More options": "Więcej opcji",
    "User agent (optional)": "User agent (opcjonalnie)",
    "The name APL TV gives your provider's server, for its lists and its streams. Empty: automatic (APL TV tries the names players use if the server refuses it).": "Nazwa, którą APL TV przedstawia się serwerowi dostawcy, dla jego list i strumieni. Puste: automatycznie (APL TV próbuje nazw używanych przez odtwarzacze, jeśli serwer ją odrzuci)."
};
/* The phone page in Italian, keyed by its English texts */
var PHONE_IT = {
    "Or choose a file on this phone": "Oppure scegli un file su questo telefono",
    "This file is too big (40 MB at most).": "Questo file \u00e8 troppo grande (massimo 40 MB).",
    "This file is not an M3U playlist.": "Questo file non \u00e8 una playlist M3U.",
    "This code has expired": "Questo codice è scaduto",
    "On the screen, open APL TV › Settings › Add a playlist › From your phone, then scan the new code.": "Sullo schermo, apri APL TV › Impostazioni › Aggiungi una playlist › Dal telefono, poi inquadra il nuovo codice.",
    "Send your playlist to the screen. It goes straight to it on your Wi-Fi, through no other website.": "Invia la tua playlist allo schermo. Arriva direttamente attraverso il tuo Wi-Fi, senza passare da nessun altro sito.",
    "Server": "Server",
    "Username": "Nome utente",
    "Password": "Password",
    "The three details your provider gave you. A get.php link pasted in Server works too.": "I tre dati che ti ha dato il fornitore. Funziona anche un link get.php incollato in Server.",
    "Playlist address (M3U)": "Indirizzo della playlist (M3U)",
    "Paste the link of your M3U playlist.": "Incolla il link della tua playlist M3U.",
    "Portal address": "Indirizzo del portale",
    "MAC address": "Indirizzo MAC",
    "The portal (MAG, Ministra) and the MAC address your provider registered.": "Il portale (MAG, Ministra) e l'indirizzo MAC registrato dal fornitore.",
    "Your Jellyfin or Emby server: its address, your user name and your password.": "Il tuo server Jellyfin o Emby: il suo indirizzo, il tuo nome utente e la tua password.",
    "Plex links with a code: tap the button below, a code appears on the TV, then type it on plex.tv/link with this phone.": "Plex si collega con un codice: tocca il pulsante qui sotto, sulla TV appare un codice, poi scrivilo su plex.tv/link con questo telefono.",
    "Name (optional)": "Nome (facoltativo)",
    "My TV": "La mia TV",
    "TV guide address, XMLTV (optional)": "Indirizzo guida TV, XMLTV (facoltativo)",
    "Send to the screen": "Invia allo schermo",
    "Sent!": "Inviato!",
    "Look at your screen: APL TV is loading your playlist.": "Guarda lo schermo: APL TV sta caricando la tua playlist.",
    "Show the Plex code on the TV": "Mostra il codice Plex sulla TV",
    "Fill in the server, the username and the password.": "Inserisci il server, il nome utente e la password.",
    "Fill in the portal and a MAC address like 00:1A:79:12:34:56.": "Inserisci il portale e un indirizzo MAC come 00:1A:79:12:34:56.",
    "Fill in the server's address and your user name.": "Inserisci l'indirizzo del server e il tuo nome utente.",
    "Paste the playlist's link.": "Incolla il link della playlist.",
    "Look at your TV: the Plex code is there. Type it on plex.tv/link.": "Guarda la TV: c'è il codice Plex. Scrivilo su plex.tv/link.",
    "This code has expired: scan the new one on the screen.": "Questo codice è scaduto: inquadra quello nuovo sullo schermo.",
    "The screen did not answer. Is the phone on the same Wi-Fi?": "Lo schermo non ha risposto. Il telefono è sulla stessa rete Wi-Fi?",
    "TMDB key (optional)": "Chiave TMDB (facoltativa)",
    "For posters, summaries and ratings: your free key from themoviedb.org (Settings › API). You can send it alone.": "Per locandine, trame e valutazioni: la tua chiave gratuita di themoviedb.org (Settings › API). Puoi inviarla da sola.",
    "Look at your screen: APL TV is checking your TMDB key.": "Guarda lo schermo: APL TV sta controllando la tua chiave TMDB.",
    "The portal (MAG, Ministra) and the MAC address your provider registered. The serial number and device IDs only if it asks for them.": "Il portale (MAG, Ministra) e l'indirizzo MAC registrato dal fornitore. Il numero di serie e i Device ID solo se li richiede.",
    "Box model": "Modello del box",
    "Serial number (optional)": "Numero di serie (facoltativo)",
    "Device ID 1 (optional)": "Device ID 1 (facoltativo)",
    "Device ID 2 (optional)": "Device ID 2 (facoltativo)",
    "Sent locked, with a key only your screen knows.": "Inviato protetto, con una chiave che conosce solo il tuo schermo.",
    "Scan the code on the screen": "Inquadra il codice sullo schermo",
    "Open this page with your phone's camera, pointed at the code on the screen: the code carries the key that locks what you send.": "Apri questa pagina con la fotocamera del telefono puntata sul codice sullo schermo: il codice contiene la chiave che protegge ciò che invii.",
    // (2.5, #130)
    "More options": "Altre opzioni",
    "User agent (optional)": "User agent (facoltativo)",
    "The name APL TV gives your provider's server, for its lists and its streams. Empty: automatic (APL TV tries the names players use if the server refuses it).": "Il nome che APL TV dà al server del tuo fornitore, per le sue liste e i suoi flussi. Vuoto: automatico (APL TV prova i nomi usati dai lettori se il server lo rifiuta)."
};
/* The phone page in Portuguese (Brazil), keyed by its English texts */
var EUROPEAN = /^pt[-_](pt|ao|mz|cv|gw|st|tl)\b/i;          // a phone in the Portuguese of Portugal, not of Brazil
var PHONE_PT = {
    "Or choose a file on this phone": "Ou escolha um arquivo neste celular",
    "This file is too big (40 MB at most).": "Este arquivo \u00e9 grande demais (m\u00e1ximo de 40 MB).",
    "This file is not an M3U playlist.": "Este arquivo n\u00e3o \u00e9 uma playlist M3U.",
    "This code has expired": "Este código expirou",
    "On the screen, open APL TV › Settings › Add a playlist › From your phone, then scan the new code.": "Na tela, abra APL TV › Configurações › Adicionar uma playlist › Pelo celular e escaneie o novo código.",
    "Send your playlist to the screen. It goes straight to it on your Wi-Fi, through no other website.": "Envie sua playlist para a tela. Ela vai direto pelo seu Wi-Fi, sem passar por nenhum outro site.",
    "Server": "Servidor",
    "Username": "Usuário",
    "Password": "Senha",
    "The three details your provider gave you. A get.php link pasted in Server works too.": "Os três dados que seu provedor passou. Um link get.php colado em Servidor também funciona.",
    "Playlist address (M3U)": "Endereço da playlist (M3U)",
    "Paste the link of your M3U playlist.": "Cole o link da sua playlist M3U.",
    "Portal address": "Endereço do portal",
    "MAC address": "Endereço MAC",
    "The portal (MAG, Ministra) and the MAC address your provider registered.": "O portal (MAG, Ministra) e o endereço MAC que seu provedor cadastrou.",
    "Your Jellyfin or Emby server: its address, your user name and your password.": "Seu servidor Jellyfin ou Emby: o endereço, seu nome de usuário e sua senha.",
    "Plex links with a code: tap the button below, a code appears on the TV, then type it on plex.tv/link with this phone.": "O Plex conecta com um código: toque no botão abaixo, um código aparece na TV, depois digite-o em plex.tv/link com este celular.",
    "Name (optional)": "Nome (opcional)",
    "My TV": "Minha TV",
    "TV guide address, XMLTV (optional)": "Endereço do guia de TV, XMLTV (opcional)",
    "Send to the screen": "Enviar para a tela",
    "Sent!": "Enviado!",
    "Look at your screen: APL TV is loading your playlist.": "Olhe para a tela: o APL TV está carregando sua playlist.",
    "Show the Plex code on the TV": "Mostrar o código do Plex na TV",
    "Fill in the server, the username and the password.": "Preencha o servidor, o usuário e a senha.",
    "Fill in the portal and a MAC address like 00:1A:79:12:34:56.": "Preencha o portal e um endereço MAC como 00:1A:79:12:34:56.",
    "Fill in the server's address and your user name.": "Preencha o endereço do servidor e seu nome de usuário.",
    "Paste the playlist's link.": "Cole o link da playlist.",
    "Look at your TV: the Plex code is there. Type it on plex.tv/link.": "Olhe para a TV: o código do Plex está lá. Digite-o em plex.tv/link.",
    "This code has expired: scan the new one on the screen.": "Este código expirou: escaneie o novo na tela.",
    "The screen did not answer. Is the phone on the same Wi-Fi?": "A tela não respondeu. O celular está no mesmo Wi-Fi?",
    "TMDB key (optional)": "Chave do TMDB (opcional)",
    "For posters, summaries and ratings: your free key from themoviedb.org (Settings › API). You can send it alone.": "Para pôsteres, sinopses e notas: sua chave gratuita do themoviedb.org (Configurações › API). Você pode enviá-la sozinha.",
    "Look at your screen: APL TV is checking your TMDB key.": "Olhe para a tela: o APL TV está verificando sua chave do TMDB.",
    "The portal (MAG, Ministra) and the MAC address your provider registered. The serial number and device IDs only if it asks for them.": "O portal (MAG, Ministra) e o endereço MAC que seu provedor cadastrou. O número de série e os IDs do aparelho só se ele pedir.",
    "Box model": "Modelo do aparelho",
    "Serial number (optional)": "Número de série (opcional)",
    "Device ID 1 (optional)": "ID do aparelho 1 (opcional)",
    "Device ID 2 (optional)": "ID do aparelho 2 (opcional)",
    "Sent locked, with a key only your screen knows.": "Enviado protegido, com uma chave que só a sua tela conhece.",
    "Scan the code on the screen": "Escaneie o código na tela",
    "Open this page with your phone's camera, pointed at the code on the screen: the code carries the key that locks what you send.": "Abra esta página com a câmera do celular apontada para o código na tela: o código traz a chave que protege o que você envia.",
    // (2.5, #130)
    "More options": "Mais opções",
    "User agent (optional)": "User agent (opcional)",
    "The name APL TV gives your provider's server, for its lists and its streams. Empty: automatic (APL TV tries the names players use if the server refuses it).": "O nome que o APL TV dá ao servidor do seu provedor, para as listas e os streams. Vazio: automático (o APL TV tenta os nomes usados pelos players se o servidor o recusar)."
};
// Portugal's (js/i18n.js: Brazil's are above)
var PHONE_PTPT = {
    "Or choose a file on this phone": "Ou escolha um ficheiro neste telem\u00f3vel",
    "This file is too big (40 MB at most).": "Este ficheiro \u00e9 demasiado grande (m\u00e1ximo de 40 MB).",
    "This file is not an M3U playlist.": "Este ficheiro n\u00e3o \u00e9 uma playlist M3U.",
    "This code has expired": "Este c\u00f3digo expirou",
    "On the screen, open APL TV \u203a Settings \u203a Add a playlist \u203a From your phone, then scan the new code.": "No ecr\u00e3, abra APL TV \u203a Defini\u00e7\u00f5es \u203a Adicionar uma playlist \u203a Pelo telem\u00f3vel e leia o novo c\u00f3digo.",
    "Send your playlist to the screen. It goes straight to it on your Wi-Fi, through no other website.": "Envie a sua playlist para o ecr\u00e3. Vai diretamente pelo seu Wi-Fi, sem passar por nenhum outro site.",
    "Server": "Servidor",
    "Username": "Utilizador",
    "Password": "Palavra-passe",
    "The three details your provider gave you. A get.php link pasted in Server works too.": "Os tr\u00eas dados que o seu fornecedor lhe deu. Um link get.php colado em Servidor tamb\u00e9m funciona.",
    "Playlist address (M3U)": "Endere\u00e7o da playlist (M3U)",
    "Paste the link of your M3U playlist.": "Cole o link da sua playlist M3U.",
    "Portal address": "Endere\u00e7o do portal",
    "MAC address": "Endere\u00e7o MAC",
    "The portal (MAG, Ministra) and the MAC address your provider registered.": "O portal (MAG, Ministra) e o endere\u00e7o MAC que o seu fornecedor adicionou.",
    "Your Jellyfin or Emby server: its address, your user name and your password.": "O seu servidor Jellyfin ou Emby: o endere\u00e7o, o seu nome de utilizador e a sua palavra-passe.",
    "Plex links with a code: tap the button below, a code appears on the TV, then type it on plex.tv/link with this phone.": "O Plex liga com um c\u00f3digo: toque no bot\u00e3o abaixo, um c\u00f3digo aparece na TV, depois escreva-o em plex.tv/link com este telem\u00f3vel.",
    "Name (optional)": "Nome (opcional)",
    "My TV": "A minha TV",
    "TV guide address, XMLTV (optional)": "Endere\u00e7o do guia de TV, XMLTV (opcional)",
    "Send to the screen": "Enviar para o ecr\u00e3",
    "Sent!": "Enviado!",
    "Look at your screen: APL TV is loading your playlist.": "Olhe para o ecr\u00e3: o APL TV est\u00e1 a carregar a sua playlist.",
    "Show the Plex code on the TV": "Mostrar o c\u00f3digo do Plex na TV",
    "Fill in the server, the username and the password.": "Preencha o servidor, o utilizador e a palavra-passe.",
    "Fill in the portal and a MAC address like 00:1A:79:12:34:56.": "Preencha o portal e um endere\u00e7o MAC como 00:1A:79:12:34:56.",
    "Fill in the server's address and your user name.": "Preencha o endere\u00e7o do servidor e o seu nome de utilizador.",
    "Paste the playlist's link.": "Cole o link da playlist.",
    "Look at your TV: the Plex code is there. Type it on plex.tv/link.": "Olhe para a TV: o c\u00f3digo do Plex est\u00e1 l\u00e1. Escreva-o em plex.tv/link.",
    "This code has expired: scan the new one on the screen.": "Este c\u00f3digo expirou: leia o novo no ecr\u00e3.",
    "The screen did not answer. Is the phone on the same Wi-Fi?": "O ecr\u00e3 n\u00e3o respondeu. O telem\u00f3vel est\u00e1 no mesmo Wi-Fi?",
    "TMDB key (optional)": "Chave do TMDB (opcional)",
    "For posters, summaries and ratings: your free key from themoviedb.org (Settings \u203a API). You can send it alone.": "Para posters, sinopses e notas: a sua chave gratuita do themoviedb.org (Defini\u00e7\u00f5es \u203a API). Pode envi\u00e1-la sozinha.",
    "Look at your screen: APL TV is checking your TMDB key.": "Olhe para o ecr\u00e3: o APL TV est\u00e1 a verificar a sua chave do TMDB.",
    "The portal (MAG, Ministra) and the MAC address your provider registered. The serial number and device IDs only if it asks for them.": "O portal (MAG, Ministra) e o endere\u00e7o MAC que o seu fornecedor adicionou. O n\u00famero de s\u00e9rie e os IDs do aparelho s\u00f3 se ele os pedir.",
    "Box model": "Modelo do aparelho",
    "Serial number (optional)": "N\u00famero de s\u00e9rie (opcional)",
    "Device ID 1 (optional)": "ID do aparelho 1 (opcional)",
    "Device ID 2 (optional)": "ID do aparelho 2 (opcional)",
    "Sent locked, with a key only your screen knows.": "Enviado protegido, com uma chave que s\u00f3 o seu ecr\u00e3 conhece.",
    "Scan the code on the screen": "Leia o c\u00f3digo no ecr\u00e3",
    "Open this page with your phone's camera, pointed at the code on the screen: the code carries the key that locks what you send.": "Abra esta p\u00e1gina com a c\u00e2mara do telem\u00f3vel apontada para o c\u00f3digo no ecr\u00e3: o c\u00f3digo traz a chave que protege o que envia.",
    "More options": "Mais op\u00e7\u00f5es",
    "User agent (optional)": "User agent (opcional)",
    "The name APL TV gives your provider's server, for its lists and its streams. Empty: automatic (APL TV tries the names players use if the server refuses it).": "O nome que o APL TV d\u00e1 ao servidor do seu fornecedor, para as listas e os streams. Vazio: autom\u00e1tico (o APL TV tenta os nomes usados pelos leitores se o servidor o recusar)."
};
/* The phone page in German, keyed by its English texts */
var PHONE_DE = {
    "Or choose a file on this phone": "Oder w\u00e4hle eine Datei auf diesem Handy",
    "This file is too big (40 MB at most).": "Diese Datei ist zu gro\u00df (h\u00f6chstens 40 MB).",
    "This file is not an M3U playlist.": "Diese Datei ist keine M3U-Playlist.",
    "This code has expired": "Dieser Code ist abgelaufen",
    "On the screen, open APL TV › Settings › Add a playlist › From your phone, then scan the new code.": "Öffne auf dem Bildschirm APL TV › Einstellungen › Playlist hinzufügen › Vom Handy und scann dann den neuen Code.",
    "Send your playlist to the screen. It goes straight to it on your Wi-Fi, through no other website.": "Schick deine Playlist an den Bildschirm. Sie geht direkt über dein WLAN dorthin und nicht über eine andere Website.",
    "Server": "Server",
    "Username": "Benutzername",
    "Password": "Passwort",
    "The three details your provider gave you. A get.php link pasted in Server works too.": "Die drei Angaben von deinem Anbieter. Ein get.php-Link im Feld „Server“ funktioniert auch.",
    "Playlist address (M3U)": "Adresse der Playlist (M3U)",
    "Paste the link of your M3U playlist.": "Füg den Link deiner M3U-Playlist ein.",
    "Portal address": "Portal-Adresse",
    "MAC address": "MAC-Adresse",
    "The portal (MAG, Ministra) and the MAC address your provider registered.": "Das Portal (MAG, Ministra) und die MAC-Adresse, die dein Anbieter registriert hat.",
    "Your Jellyfin or Emby server: its address, your user name and your password.": "Dein Jellyfin- oder Emby-Server: seine Adresse, dein Benutzername und dein Passwort.",
    "Plex links with a code: tap the button below, a code appears on the TV, then type it on plex.tv/link with this phone.": "Plex verknüpft sich über einen Code: Tipp auf die Schaltfläche unten, dann erscheint auf dem Fernseher ein Code, den du mit diesem Handy auf plex.tv/link eingibst.",
    "Name (optional)": "Name (optional)",
    "My TV": "Mein Fernseher",
    "TV guide address, XMLTV (optional)": "Adresse des TV-Programms, XMLTV (optional)",
    "Send to the screen": "An den Bildschirm senden",
    "Sent!": "Gesendet!",
    "Look at your screen: APL TV is loading your playlist.": "Schau auf deinen Bildschirm: APL TV lädt deine Playlist.",
    "Show the Plex code on the TV": "Plex-Code auf dem Fernseher anzeigen",
    "Fill in the server, the username and the password.": "Gib den Server, den Benutzernamen und das Passwort ein.",
    "Fill in the portal and a MAC address like 00:1A:79:12:34:56.": "Gib das Portal und eine MAC-Adresse wie 00:1A:79:12:34:56 ein.",
    "Fill in the server's address and your user name.": "Gib die Adresse des Servers und deinen Benutzernamen ein.",
    "Paste the playlist's link.": "Füg den Link der Playlist ein.",
    "Look at your TV: the Plex code is there. Type it on plex.tv/link.": "Schau auf deinen Fernseher: Dort steht der Plex-Code. Gib ihn auf plex.tv/link ein.",
    "This code has expired: scan the new one on the screen.": "Dieser Code ist abgelaufen: Scann den neuen auf dem Bildschirm.",
    "The screen did not answer. Is the phone on the same Wi-Fi?": "Der Bildschirm hat nicht geantwortet. Ist das Handy im selben WLAN?",
    "TMDB key (optional)": "TMDB-Schlüssel (optional)",
    "For posters, summaries and ratings: your free key from themoviedb.org (Settings › API). You can send it alone.": "Für Poster, Zusammenfassungen und Bewertungen: dein kostenloser Schlüssel von themoviedb.org (Einstellungen › API). Du kannst ihn auch allein senden.",
    "Look at your screen: APL TV is checking your TMDB key.": "Schau auf deinen Bildschirm: APL TV prüft deinen TMDB-Schlüssel.",
    "Sent locked, with a key only your screen knows.": "Geschützt gesendet, mit einem Schlüssel, den nur dein Bildschirm kennt.",
    "Scan the code on the screen": "Scann den Code auf dem Bildschirm",
    "Open this page with your phone's camera, pointed at the code on the screen: the code carries the key that locks what you send.": "Öffne diese Seite mit der Handykamera, auf den Code am Bildschirm gerichtet: Der Code enthält den Schlüssel, der schützt, was du sendest.",
    "The portal (MAG, Ministra) and the MAC address your provider registered. The serial number and device IDs only if it asks for them.": "Das Portal (MAG, Ministra) und die MAC-Adresse, die dein Anbieter registriert hat. Seriennummer und Geräte-IDs nur, wenn er sie verlangt.",
    "Box model": "Box-Modell",
    "Serial number (optional)": "Seriennummer (optional)",
    "Device ID 1 (optional)": "Geräte-ID 1 (optional)",
    "Device ID 2 (optional)": "Geräte-ID 2 (optional)",
    // (2.5, #130)
    "More options": "Weitere Optionen",
    "User agent (optional)": "User-Agent (optional)",
    "The name APL TV gives your provider's server, for its lists and its streams. Empty: automatic (APL TV tries the names players use if the server refuses it).": "Der Name, den APL TV dem Server deines Anbieters nennt, für seine Listen und Streams. Leer: automatisch (APL TV probiert die Namen von Playern, wenn der Server ihn ablehnt)."
};
/* The phone page in Turkish, keyed by its English texts */
var PHONE_TR = {
    "Or choose a file on this phone": "Ya da bu telefondan bir dosya se\u00e7in",
    "This file is too big (40 MB at most).": "Bu dosya \u00e7ok b\u00fcy\u00fck (en fazla 40 MB).",
    "This file is not an M3U playlist.": "Bu dosya bir M3U listesi de\u011fil.",
    "This code has expired": "Bu kodun s\u00fcresi doldu",
    "On the screen, open APL TV \u203a Settings \u203a Add a playlist \u203a From your phone, then scan the new code.": "Ekranda APL TV \u203a Ayarlar \u203a Oynatma Listesi Ekle \u203a Telefonunuzdan'\u0131 a\u00e7\u0131n, sonra yeni kodu taray\u0131n.",
    "Send your playlist to the screen. It goes straight to it on your Wi-Fi, through no other website.": "Oynatma listenizi ekrana g\u00f6nderin. Ba\u015fka bir web sitesinden ge\u00e7meden, do\u011frudan Wi-Fi a\u011f\u0131n\u0131z \u00fczerinden gider.",
    "Server": "Sunucu",
    "Username": "Kullan\u0131c\u0131 ad\u0131",
    "Password": "Parola",
    "The three details your provider gave you. A get.php link pasted in Server works too.": "Sa\u011flay\u0131c\u0131n\u0131z\u0131n verdi\u011fi \u00fc\u00e7 bilgi. Sunucu alan\u0131na yap\u0131\u015ft\u0131r\u0131lan bir get.php ba\u011flant\u0131s\u0131 da olur.",
    "Playlist address (M3U)": "Oynatma listesi adresi (M3U)",
    "Paste the link of your M3U playlist.": "M3U oynatma listenizin ba\u011flant\u0131s\u0131n\u0131 yap\u0131\u015ft\u0131r\u0131n.",
    "Portal address": "Portal adresi",
    "MAC address": "MAC adresi",
    "The portal (MAG, Ministra) and the MAC address your provider registered.": "Portal (MAG, Ministra) ve sa\u011flay\u0131c\u0131n\u0131z\u0131n kaydetti\u011fi MAC adresi.",
    "The portal (MAG, Ministra) and the MAC address your provider registered. The serial number and device IDs only if it asks for them.": "Portal (MAG, Ministra) ve sa\u011flay\u0131c\u0131n\u0131z\u0131n kaydetti\u011fi MAC adresi. Seri numaras\u0131 ve cihaz kimlikleri yaln\u0131zca sa\u011flay\u0131c\u0131 isterse.",
    "Box model": "Kutu modeli",
    "Serial number (optional)": "Seri numaras\u0131 (iste\u011fe ba\u011fl\u0131)",
    "Device ID 1 (optional)": "Cihaz kimli\u011fi 1 (iste\u011fe ba\u011fl\u0131)",
    "Device ID 2 (optional)": "Cihaz kimli\u011fi 2 (iste\u011fe ba\u011fl\u0131)",
    "Your Jellyfin or Emby server: its address, your user name and your password.": "Jellyfin veya Emby sunucunuz: adresi, kullan\u0131c\u0131 ad\u0131n\u0131z ve parolan\u0131z.",
    "Plex links with a code: tap the button below, a code appears on the TV, then type it on plex.tv/link with this phone.": "Plex bir kodla ba\u011flan\u0131r: a\u015fa\u011f\u0131daki d\u00fc\u011fmeye dokunun, TV'de bir kod g\u00f6r\u00fcn\u00fcr, sonra bu telefonla plex.tv/link adresine yaz\u0131n.",
    "Name (optional)": "Ad (iste\u011fe ba\u011fl\u0131)",
    "My TV": "TV'm",
    "TV guide address, XMLTV (optional)": "TV rehberi adresi, XMLTV (iste\u011fe ba\u011fl\u0131)",
    "Send to the screen": "Ekrana g\u00f6nder",
    "Sent!": "G\u00f6nderildi!",
    "Look at your screen: APL TV is loading your playlist.": "Ekran\u0131n\u0131za bak\u0131n: APL TV oynatma listenizi y\u00fckl\u00fcyor.",
    "Show the Plex code on the TV": "Plex kodunu TV'de g\u00f6ster",
    "Fill in the server, the username and the password.": "Sunucuyu, kullan\u0131c\u0131 ad\u0131n\u0131 ve parolay\u0131 girin.",
    "Fill in the portal and a MAC address like 00:1A:79:12:34:56.": "Portal\u0131 ve 00:1A:79:12:34:56 gibi bir MAC adresi girin.",
    "Fill in the server's address and your user name.": "Sunucunun adresini ve kullan\u0131c\u0131 ad\u0131n\u0131z\u0131 girin.",
    "Paste the playlist's link.": "Oynatma listesinin ba\u011flant\u0131s\u0131n\u0131 yap\u0131\u015ft\u0131r\u0131n.",
    "Look at your TV: the Plex code is there. Type it on plex.tv/link.": "TV'nize bak\u0131n: Plex kodu orada. plex.tv/link adresine yaz\u0131n.",
    "This code has expired: scan the new one on the screen.": "Bu kodun s\u00fcresi doldu: ekrandaki yeni kodu taray\u0131n.",
    "The screen did not answer. Is the phone on the same Wi-Fi?": "Ekran yan\u0131t vermedi. Telefon ayn\u0131 Wi-Fi a\u011f\u0131nda m\u0131?",
    "TMDB key (optional)": "TMDB anahtar\u0131 (iste\u011fe ba\u011fl\u0131)",
    "For posters, summaries and ratings: your free key from themoviedb.org (Settings \u203a API). You can send it alone.": "Posterler, \u00f6zetler ve puanlar i\u00e7in: themoviedb.org'dan \u00fccretsiz anahtar\u0131n\u0131z (Settings \u203a API). Tek ba\u015f\u0131na da g\u00f6nderebilirsiniz.",
    "Look at your screen: APL TV is checking your TMDB key.": "Ekran\u0131n\u0131za bak\u0131n: APL TV, TMDB anahtar\u0131n\u0131z\u0131 kontrol ediyor.",
    "Sent locked, with a key only your screen knows.": "Yaln\u0131zca ekran\u0131n\u0131z\u0131n bildi\u011fi bir anahtarla kilitli g\u00f6nderilir.",
    "Scan the code on the screen": "Ekrandaki kodu taray\u0131n",
    "Open this page with your phone's camera, pointed at the code on the screen: the code carries the key that locks what you send.": "Bu sayfay\u0131 telefonunuzun kameras\u0131n\u0131 ekrandaki koda tutarak a\u00e7\u0131n: kod, g\u00f6nderdiklerinizi kilitleyen anahtar\u0131 ta\u015f\u0131r.",
    // (2.5, #130)
    "More options": "Daha fazla se\u00e7enek",
    "User agent (optional)": "User agent (iste\u011fe ba\u011fl\u0131)",
    "The name APL TV gives your provider's server, for its lists and its streams. Empty: automatic (APL TV tries the names players use if the server refuses it).": "APL TV'nin sa\u011flay\u0131c\u0131n\u0131z\u0131n sunucusuna listeleri ve yay\u0131nlar\u0131 i\u00e7in verdi\u011fi ad. Bo\u015f: otomatik (sunucu reddederse APL TV oynat\u0131c\u0131lar\u0131n kulland\u0131\u011f\u0131 adlar\u0131 dener)."
};
/* The phone page in Spanish, keyed by its English texts */
var PHONE_ES = {
    "Or choose a file on this phone": "O elige un archivo en este tel\u00e9fono",
    "This file is too big (40 MB at most).": "Este archivo es demasiado grande (40 MB como m\u00e1ximo).",
    "This file is not an M3U playlist.": "Este archivo no es una lista M3U.",
    "This code has expired": "Este c\u00f3digo ha caducado",
    "On the screen, open APL TV \u203a Settings \u203a Add a playlist \u203a From your phone, then scan the new code.": "En la pantalla, abre APL TV \u203a Ajustes \u203a A\u00f1adir una lista \u203a Desde el m\u00f3vil y escanea el c\u00f3digo nuevo.",
    "Send your playlist to the screen. It goes straight to it on your Wi-Fi, through no other website.": "Env\u00eda tu lista a la pantalla. Llega directamente por tu wifi, sin pasar por ninguna otra web.",
    "Server": "Servidor",
    "Username": "Usuario",
    "Password": "Contrase\u00f1a",
    "The three details your provider gave you. A get.php link pasted in Server works too.": "Los tres datos que te dio tu proveedor. Un enlace get.php pegado en Servidor tambi\u00e9n sirve.",
    "Playlist address (M3U)": "Direcci\u00f3n de la lista (M3U)",
    "Paste the link of your M3U playlist.": "Pega el enlace de tu lista M3U.",
    "Portal address": "Direcci\u00f3n del portal",
    "MAC address": "Direcci\u00f3n MAC",
    "The portal (MAG, Ministra) and the MAC address your provider registered.": "El portal (MAG, Ministra) y la direcci\u00f3n MAC que registr\u00f3 tu proveedor.",
    "The portal (MAG, Ministra) and the MAC address your provider registered. The serial number and device IDs only if it asks for them.": "El portal (MAG, Ministra) y la direcci\u00f3n MAC que registr\u00f3 tu proveedor. El n\u00famero de serie y los ID del dispositivo, solo si los pide.",
    "Box model": "Modelo del decodificador",
    "Serial number (optional)": "N\u00famero de serie (opcional)",
    "Device ID 1 (optional)": "ID de dispositivo 1 (opcional)",
    "Device ID 2 (optional)": "ID de dispositivo 2 (opcional)",
    "Your Jellyfin or Emby server: its address, your user name and your password.": "Tu servidor Jellyfin o Emby: su direcci\u00f3n, tu usuario y tu contrase\u00f1a.",
    "Plex links with a code: tap the button below, a code appears on the TV, then type it on plex.tv/link with this phone.": "Plex se vincula con un c\u00f3digo: toca el bot\u00f3n de abajo, aparece un c\u00f3digo en la TV y escr\u00edbelo en plex.tv/link con este m\u00f3vil.",
    "Name (optional)": "Nombre (opcional)",
    "My TV": "Mi TV",
    "TV guide address, XMLTV (optional)": "Direcci\u00f3n de la gu\u00eda de TV, XMLTV (opcional)",
    "Send to the screen": "Enviar a la pantalla",
    "Sent!": "\u00a1Enviado!",
    "Look at your screen: APL TV is loading your playlist.": "Mira tu pantalla: APL TV est\u00e1 cargando tu lista.",
    "Show the Plex code on the TV": "Mostrar el c\u00f3digo de Plex en la TV",
    "Fill in the server, the username and the password.": "Rellena el servidor, el usuario y la contrase\u00f1a.",
    "Fill in the portal and a MAC address like 00:1A:79:12:34:56.": "Rellena el portal y una direcci\u00f3n MAC como 00:1A:79:12:34:56.",
    "Fill in the server's address and your user name.": "Rellena la direcci\u00f3n del servidor y tu usuario.",
    "Paste the playlist's link.": "Pega el enlace de la lista.",
    "Look at your TV: the Plex code is there. Type it on plex.tv/link.": "Mira tu TV: ah\u00ed est\u00e1 el c\u00f3digo de Plex. Escr\u00edbelo en plex.tv/link.",
    "This code has expired: scan the new one on the screen.": "Este c\u00f3digo ha caducado: escanea el nuevo en la pantalla.",
    "The screen did not answer. Is the phone on the same Wi-Fi?": "La pantalla no ha respondido. \u00bfEst\u00e1 el m\u00f3vil en la misma wifi?",
    "TMDB key (optional)": "Clave de TMDB (opcional)",
    "For posters, summaries and ratings: your free key from themoviedb.org (Settings \u203a API). You can send it alone.": "Para carteles, sinopsis y notas: tu clave gratuita de themoviedb.org (Settings \u203a API). Puedes enviarla sola.",
    "Look at your screen: APL TV is checking your TMDB key.": "Mira tu pantalla: APL TV est\u00e1 comprobando tu clave de TMDB.",
    "Sent locked, with a key only your screen knows.": "Se env\u00eda cifrado, con una clave que solo conoce tu pantalla.",
    "Scan the code on the screen": "Escanea el c\u00f3digo de la pantalla",
    "Open this page with your phone's camera, pointed at the code on the screen: the code carries the key that locks what you send.": "Abre esta p\u00e1gina con la c\u00e1mara del m\u00f3vil, apuntando al c\u00f3digo de la pantalla: el c\u00f3digo lleva la clave que cifra lo que env\u00edas.",
    "More options": "M\u00e1s opciones",
    "User agent (optional)": "User agent (opcional)",
    "The name APL TV gives your provider's server, for its lists and its streams. Empty: automatic (APL TV tries the names players use if the server refuses it).": "El nombre que APL TV le da al servidor de tu proveedor, para sus listas y sus emisiones. Vac\u00edo: autom\u00e1tico (APL TV prueba los nombres que usan los reproductores si el servidor lo rechaza)."
};
/* The phone page in Arabic, keyed by its English texts */
// (2.5.7, #194) Simplified Chinese
var PHONE_ZH = {"Or choose a file on this phone": "或选择此手机上的文件", "This file is too big (40 MB at most).": "此文件太大（最大 40 MB）。", "This file is not an M3U playlist.": "此文件不是 M3U 播放列表。", "This code has expired": "此二维码已过期", "On the screen, open APL TV › Settings › Add a playlist › From your phone, then scan the new code.": "请在屏幕上打开 APL TV › 设置 › 添加播放列表 › 用手机，然后扫描新的二维码。", "Send your playlist to the screen. It goes straight to it on your Wi-Fi, through no other website.": "把播放列表发送到屏幕。它通过你的 Wi-Fi 直接传送，不经过任何其他网站。", "Server": "服务器", "Username": "用户名", "Password": "密码", "The three details your provider gave you. A get.php link pasted in Server works too.": "服务商给你的三项信息。也可以把 get.php 链接粘贴到“服务器”中。", "Playlist address (M3U)": "播放列表地址（M3U）", "Paste the link of your M3U playlist.": "粘贴你的 M3U 播放列表链接。", "Portal address": "门户地址", "MAC address": "MAC 地址", "The portal (MAG, Ministra) and the MAC address your provider registered.": "门户（MAG、Ministra）和服务商登记的 MAC 地址。", "The portal (MAG, Ministra) and the MAC address your provider registered. The serial number and device IDs only if it asks for them.": "门户（MAG、Ministra）和服务商登记的 MAC 地址。序列号和设备 ID 仅在服务商要求时填写。", "Box model": "盒子型号", "Serial number (optional)": "序列号（可选）", "Device ID 1 (optional)": "设备 ID 1（可选）", "Device ID 2 (optional)": "设备 ID 2（可选）", "Your Jellyfin or Emby server: its address, your user name and your password.": "你的 Jellyfin 或 Emby 服务器：地址、用户名和密码。", "Plex links with a code: tap the button below, a code appears on the TV, then type it on plex.tv/link with this phone.": "Plex 通过代码关联：点按下方按钮，电视上会显示代码，然后用此手机在 plex.tv/link 输入。", "Name (optional)": "名称（可选）", "My TV": "我的电视", "TV guide address, XMLTV (optional)": "节目单地址，XMLTV（可选）", "Send to the screen": "发送到屏幕", "Sent!": "已发送！", "Look at your screen: APL TV is loading your playlist.": "请看屏幕：APL TV 正在加载你的播放列表。", "Show the Plex code on the TV": "在电视上显示 Plex 代码", "Fill in the server, the username and the password.": "请填写服务器、用户名和密码。", "Fill in the portal and a MAC address like 00:1A:79:12:34:56.": "请填写门户和 MAC 地址，例如 00:1A:79:12:34:56。", "Fill in the server's address and your user name.": "请填写服务器地址和用户名。", "Paste the playlist's link.": "请粘贴播放列表链接。", "Look at your TV: the Plex code is there. Type it on plex.tv/link.": "请看电视：Plex 代码已显示。请在 plex.tv/link 输入。", "This code has expired: scan the new one on the screen.": "此二维码已过期：请扫描屏幕上的新二维码。", "The screen did not answer. Is the phone on the same Wi-Fi?": "屏幕没有响应。手机是否在同一 Wi-Fi 下？", "TMDB key (optional)": "TMDB 密钥（可选）", "For posters, summaries and ratings: your free key from themoviedb.org (Settings › API). You can send it alone.": "用于海报、简介和评分：你在 themoviedb.org 的免费密钥（Settings › API）。可以单独发送。", "Look at your screen: APL TV is checking your TMDB key.": "请看屏幕：APL TV 正在检查你的 TMDB 密钥。", "Sent locked, with a key only your screen knows.": "加密发送，只有你的屏幕知道密钥。", "Scan the code on the screen": "扫描屏幕上的二维码", "Open this page with your phone's camera, pointed at the code on the screen: the code carries the key that locks what you send.": "请用手机相机对准屏幕上的二维码打开此页面：二维码中含有加密所发内容的密钥。", "More options": "更多选项", "User agent (optional)": "User agent（可选）", "The name APL TV gives your provider's server, for its lists and its streams. Empty: automatic (APL TV tries the names players use if the server refuses it).": "APL TV 向服务商服务器报出的名称，用于列表和播放。留空：自动（如果服务器拒绝，APL TV 会尝试常见播放器的名称）。"};
var PHONE_AR = {
    "Or choose a file on this phone": "\u0623\u0648 \u0627\u062e\u062a\u0631 \u0645\u0644\u0641\u064b\u0627 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u0647\u0627\u062a\u0641",
    "This file is too big (40 MB at most).": "\u0647\u0630\u0627 \u0627\u0644\u0645\u0644\u0641 \u0643\u0628\u064a\u0631 \u062c\u062f\u064b\u0627 (40 \u0645\u064a\u063a\u0627\u0628\u0627\u064a\u062a \u0643\u062d\u062f \u0623\u0642\u0635\u0649).",
    "This file is not an M3U playlist.": "\u0647\u0630\u0627 \u0627\u0644\u0645\u0644\u0641 \u0644\u064a\u0633 \u0642\u0627\u0626\u0645\u0629 \u062a\u0634\u063a\u064a\u0644 M3U.",
    "This code has expired": "\u0627\u0646\u062a\u0647\u062a \u0635\u0644\u0627\u062d\u064a\u0629 \u0647\u0630\u0627 \u0627\u0644\u0631\u0645\u0632",
    "On the screen, open APL TV \u203a Settings \u203a Add a playlist \u203a From your phone, then scan the new code.": "\u0639\u0644\u0649 \u0627\u0644\u0634\u0627\u0634\u0629\u060c \u0627\u0641\u062a\u062d APL TV \u203a \u0627\u0644\u0625\u0639\u062f\u0627\u062f\u0627\u062a \u203a \u0625\u0636\u0627\u0641\u0629 \u0642\u0627\u0626\u0645\u0629 \u062a\u0634\u063a\u064a\u0644 \u203a \u0645\u0646 \u0647\u0627\u062a\u0641\u0643\u060c \u062b\u0645 \u0627\u0645\u0633\u062d \u0627\u0644\u0631\u0645\u0632 \u0627\u0644\u062c\u062f\u064a\u062f.",
    "Send your playlist to the screen. It goes straight to it on your Wi-Fi, through no other website.": "\u0623\u0631\u0633\u0644 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u062a\u0634\u063a\u064a\u0644 \u0625\u0644\u0649 \u0627\u0644\u0634\u0627\u0634\u0629. \u062a\u0635\u0644 \u0625\u0644\u064a\u0647\u0627 \u0645\u0628\u0627\u0634\u0631\u0629\u064b \u0639\u0628\u0631 \u0634\u0628\u0643\u0629 Wi-Fi \u0644\u062f\u064a\u0643\u060c \u062f\u0648\u0646 \u0627\u0644\u0645\u0631\u0648\u0631 \u0628\u0623\u064a \u0645\u0648\u0642\u0639 \u0622\u062e\u0631.",
    "Server": "\u0627\u0644\u062e\u0627\u062f\u0645",
    "Username": "\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062a\u062e\u062f\u0645",
    "Password": "\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631",
    "The three details your provider gave you. A get.php link pasted in Server works too.": "\u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u062b\u0644\u0627\u062b\u0629 \u0627\u0644\u062a\u064a \u0623\u0639\u0637\u0627\u0643 \u0625\u064a\u0627\u0647\u0627 \u0645\u0632\u0648\u0651\u062f\u0643. \u064a\u0645\u0643\u0646\u0643 \u0623\u064a\u0636\u064b\u0627 \u0644\u0635\u0642 \u0631\u0627\u0628\u0637 get.php \u0641\u064a \u062e\u0627\u0646\u0629 \u0627\u0644\u062e\u0627\u062f\u0645.",
    "Playlist address (M3U)": "\u0639\u0646\u0648\u0627\u0646 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u062a\u0634\u063a\u064a\u0644 (M3U)",
    "Paste the link of your M3U playlist.": "\u0627\u0644\u0635\u0642 \u0631\u0627\u0628\u0637 \u0642\u0627\u0626\u0645\u0629 M3U \u0644\u062f\u064a\u0643.",
    "Portal address": "\u0639\u0646\u0648\u0627\u0646 \u0627\u0644\u0628\u0648\u0627\u0628\u0629",
    "MAC address": "\u0639\u0646\u0648\u0627\u0646 MAC",
    "The portal (MAG, Ministra) and the MAC address your provider registered.": "\u0627\u0644\u0628\u0648\u0627\u0628\u0629 (MAG\u060c Ministra) \u0648\u0639\u0646\u0648\u0627\u0646 MAC \u0627\u0644\u0645\u0633\u062c\u064e\u0651\u0644 \u0644\u062f\u0649 \u0645\u0632\u0648\u0651\u062f\u0643.",
    "The portal (MAG, Ministra) and the MAC address your provider registered. The serial number and device IDs only if it asks for them.": "\u0627\u0644\u0628\u0648\u0627\u0628\u0629 (MAG\u060c Ministra) \u0648\u0639\u0646\u0648\u0627\u0646 MAC \u0627\u0644\u0645\u0633\u062c\u064e\u0651\u0644 \u0644\u062f\u0649 \u0645\u0632\u0648\u0651\u062f\u0643. \u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u062a\u0633\u0644\u0633\u0644\u064a \u0648\u0645\u0639\u0631\u0651\u0641\u0627\u062a \u0627\u0644\u062c\u0647\u0627\u0632 \u0641\u0642\u0637 \u0625\u0646 \u0637\u0644\u0628\u0647\u0627.",
    "Box model": "\u0637\u0631\u0627\u0632 \u0627\u0644\u062c\u0647\u0627\u0632",
    "Serial number (optional)": "\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u062a\u0633\u0644\u0633\u0644\u064a (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)",
    "Device ID 1 (optional)": "\u0645\u0639\u0631\u0651\u0641 \u0627\u0644\u062c\u0647\u0627\u0632 1 (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)",
    "Device ID 2 (optional)": "\u0645\u0639\u0631\u0651\u0641 \u0627\u0644\u062c\u0647\u0627\u0632 2 (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)",
    "Your Jellyfin or Emby server: its address, your user name and your password.": "\u062e\u0627\u062f\u0645 Jellyfin \u0623\u0648 Emby \u0644\u062f\u064a\u0643: \u0639\u0646\u0648\u0627\u0646\u0647 \u0648\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062a\u062e\u062f\u0645 \u0648\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631.",
    "Plex links with a code: tap the button below, a code appears on the TV, then type it on plex.tv/link with this phone.": "\u064a\u0631\u062a\u0628\u0637 Plex \u0628\u0631\u0645\u0632: \u0627\u0636\u063a\u0637 \u0627\u0644\u0632\u0631 \u0623\u062f\u0646\u0627\u0647 \u0641\u064a\u0638\u0647\u0631 \u0631\u0645\u0632 \u0639\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632\u060c \u062b\u0645 \u0627\u0643\u062a\u0628\u0647 \u0641\u064a plex.tv/link \u0645\u0646 \u0647\u0630\u0627 \u0627\u0644\u0647\u0627\u062a\u0641.",
    "Name (optional)": "\u0627\u0644\u0627\u0633\u0645 (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)",
    "My TV": "\u062a\u0644\u0641\u0627\u0632\u064a",
    "TV guide address, XMLTV (optional)": "\u0639\u0646\u0648\u0627\u0646 \u062f\u0644\u064a\u0644 \u0627\u0644\u0628\u0631\u0627\u0645\u062c\u060c XMLTV (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)",
    "Send to the screen": "\u0625\u0631\u0633\u0627\u0644 \u0625\u0644\u0649 \u0627\u0644\u0634\u0627\u0634\u0629",
    "Sent!": "\u062a\u0645 \u0627\u0644\u0625\u0631\u0633\u0627\u0644!",
    "Look at your screen: APL TV is loading your playlist.": "\u0627\u0646\u0638\u0631 \u0625\u0644\u0649 \u0634\u0627\u0634\u062a\u0643: APL TV \u064a\u062d\u0645\u0651\u0644 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u062a\u0634\u063a\u064a\u0644 \u0644\u062f\u064a\u0643.",
    "Show the Plex code on the TV": "\u0625\u0638\u0647\u0627\u0631 \u0631\u0645\u0632 Plex \u0639\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632",
    "Fill in the server, the username and the password.": "\u0623\u062f\u062e\u0644 \u0627\u0644\u062e\u0627\u062f\u0645 \u0648\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062a\u062e\u062f\u0645 \u0648\u0643\u0644\u0645\u0629 \u0627\u0644\u0645\u0631\u0648\u0631.",
    "Fill in the portal and a MAC address like 00:1A:79:12:34:56.": "\u0623\u062f\u062e\u0644 \u0627\u0644\u0628\u0648\u0627\u0628\u0629 \u0648\u0639\u0646\u0648\u0627\u0646 MAC \u0645\u062b\u0644 00:1A:79:12:34:56.",
    "Fill in the server's address and your user name.": "\u0623\u062f\u062e\u0644 \u0639\u0646\u0648\u0627\u0646 \u0627\u0644\u062e\u0627\u062f\u0645 \u0648\u0627\u0633\u0645 \u0627\u0644\u0645\u0633\u062a\u062e\u062f\u0645.",
    "Paste the playlist's link.": "\u0627\u0644\u0635\u0642 \u0631\u0627\u0628\u0637 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u062a\u0634\u063a\u064a\u0644.",
    "Look at your TV: the Plex code is there. Type it on plex.tv/link.": "\u0627\u0646\u0638\u0631 \u0625\u0644\u0649 \u062a\u0644\u0641\u0627\u0632\u0643: \u0631\u0645\u0632 Plex \u0647\u0646\u0627\u0643. \u0627\u0643\u062a\u0628\u0647 \u0641\u064a plex.tv/link.",
    "This code has expired: scan the new one on the screen.": "\u0627\u0646\u062a\u0647\u062a \u0635\u0644\u0627\u062d\u064a\u0629 \u0647\u0630\u0627 \u0627\u0644\u0631\u0645\u0632: \u0627\u0645\u0633\u062d \u0627\u0644\u0631\u0645\u0632 \u0627\u0644\u062c\u062f\u064a\u062f \u0639\u0644\u0649 \u0627\u0644\u0634\u0627\u0634\u0629.",
    "The screen did not answer. Is the phone on the same Wi-Fi?": "\u0644\u0645 \u062a\u0633\u062a\u062c\u0628 \u0627\u0644\u0634\u0627\u0634\u0629. \u0647\u0644 \u0627\u0644\u0647\u0627\u062a\u0641 \u0639\u0644\u0649 \u0634\u0628\u0643\u0629 Wi-Fi \u0646\u0641\u0633\u0647\u0627\u061f",
    "TMDB key (optional)": "\u0645\u0641\u062a\u0627\u062d TMDB (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)",
    "For posters, summaries and ratings: your free key from themoviedb.org (Settings \u203a API). You can send it alone.": "\u0644\u0644\u0645\u0644\u0635\u0642\u0627\u062a \u0648\u0627\u0644\u0645\u0644\u062e\u0635\u0627\u062a \u0648\u0627\u0644\u062a\u0642\u064a\u064a\u0645\u0627\u062a: \u0645\u0641\u062a\u0627\u062d\u0643 \u0627\u0644\u0645\u062c\u0627\u0646\u064a \u0645\u0646 themoviedb.org (Settings \u203a API). \u064a\u0645\u0643\u0646\u0643 \u0625\u0631\u0633\u0627\u0644\u0647 \u0648\u062d\u062f\u0647.",
    "Look at your screen: APL TV is checking your TMDB key.": "\u0627\u0646\u0638\u0631 \u0625\u0644\u0649 \u0634\u0627\u0634\u062a\u0643: APL TV \u064a\u062a\u062d\u0642\u0642 \u0645\u0646 \u0645\u0641\u062a\u0627\u062d TMDB \u0644\u062f\u064a\u0643.",
    "Sent locked, with a key only your screen knows.": "\u064a\u064f\u0631\u0633\u064e\u0644 \u0645\u0634\u0641\u0651\u0631\u064b\u0627 \u0628\u0645\u0641\u062a\u0627\u062d \u0644\u0627 \u062a\u0639\u0631\u0641\u0647 \u0625\u0644\u0627 \u0634\u0627\u0634\u062a\u0643.",
    "Scan the code on the screen": "\u0627\u0645\u0633\u062d \u0627\u0644\u0631\u0645\u0632 \u0627\u0644\u0638\u0627\u0647\u0631 \u0639\u0644\u0649 \u0627\u0644\u0634\u0627\u0634\u0629",
    "Open this page with your phone's camera, pointed at the code on the screen: the code carries the key that locks what you send.": "\u0627\u0641\u062a\u062d \u0647\u0630\u0647 \u0627\u0644\u0635\u0641\u062d\u0629 \u0628\u0643\u0627\u0645\u064a\u0631\u0627 \u0647\u0627\u062a\u0641\u0643 \u0645\u0648\u062c\u0651\u0647\u0629\u064b \u0625\u0644\u0649 \u0627\u0644\u0631\u0645\u0632 \u0639\u0644\u0649 \u0627\u0644\u0634\u0627\u0634\u0629: \u064a\u062d\u0645\u0644 \u0627\u0644\u0631\u0645\u0632 \u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0627\u0644\u0630\u064a \u064a\u0634\u0641\u0651\u0631 \u0645\u0627 \u062a\u0631\u0633\u0644\u0647.",
    "More options": "\u062e\u064a\u0627\u0631\u0627\u062a \u0623\u062e\u0631\u0649",
    "User agent (optional)": "User agent (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)",
    "The name APL TV gives your provider's server, for its lists and its streams. Empty: automatic (APL TV tries the names players use if the server refuses it).": "\u0627\u0644\u0627\u0633\u0645 \u0627\u0644\u0630\u064a \u064a\u0639\u0637\u064a\u0647 APL TV \u0644\u062e\u0627\u062f\u0645 \u0645\u0632\u0648\u0651\u062f\u0643\u060c \u0644\u0642\u0648\u0627\u0626\u0645\u0647 \u0648\u0628\u062b\u0651\u0647. \u0641\u0627\u0631\u063a: \u062a\u0644\u0642\u0627\u0626\u064a (\u064a\u062c\u0631\u0651\u0628 APL TV \u0627\u0644\u0623\u0633\u0645\u0627\u0621 \u0627\u0644\u062a\u064a \u062a\u0633\u062a\u062e\u062f\u0645\u0647\u0627 \u0627\u0644\u0645\u0634\u063a\u0651\u0644\u0627\u062a \u0625\u0630\u0627 \u0631\u0641\u0636\u0647 \u0627\u0644\u062e\u0627\u062f\u0645)."
};
function phonePage(lang, token, ok, sealed, files) {
    var fr = /^fr/i.test(lang || ""), pl = /^pl/i.test(lang || ""), it = /^it/i.test(lang || ""), pt = /^pt/i.test(lang || ""), de = /^de/i.test(lang || ""), tr = /^tr/i.test(lang || ""), es = /^es/i.test(lang || ""), ar = /^ar/i.test(lang || ""), zh = /^zh/i.test(lang || ""), html = ar ? "<html dir=rtl lang=ar>" : zh ? "<html lang=zh-CN>" : "<html>";
    function t(en, f) { return fr ? f : (pl && PHONE_PL[en]) || (it && PHONE_IT[en]) || (pt && EUROPEAN.test(lang) && PHONE_PTPT[en]) || (pt && PHONE_PT[en]) || (de && PHONE_DE[en]) || (tr && PHONE_TR[en]) || (es && PHONE_ES[en]) || (ar && PHONE_AR[en]) || (zh && PHONE_ZH[en]) || en; }
    var css = phoneCss();
    if (!ok) {
        return "<!doctype html>" + html + "<head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>APL TV</title><style>" + css + "</style></head><body>" +
            "<div class=done><div class=big>⌛</div><h2>" + t("This code has expired", "Ce code a expiré") + "</h2><p>" +
            t("On the screen, open APL TV › Settings › Add a playlist › From your phone, then scan the new code.", "Sur l'écran, ouvre APL TV › Réglages › Ajouter une playlist › Depuis le téléphone, puis scanne le nouveau code.") + "</p></div></body></html>";
    }
    return "<!doctype html>" + html + "<head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>APL TV</title><style>" + css + "</style></head><body>" +
        "<div id=form><h1>APL <span>TV</span></h1><p class=sub>" + t("Send your playlist to the screen. It goes straight to it on your Wi-Fi, through no other website.", "Envoie ta playlist à l'écran. Elle y va directement par ton Wi-Fi, sans passer par aucun site.") + "</p>" +
        "<div class=seg><button id=bx class=on type=button>Xtream</button><button id=bm type=button>M3U</button><button id=bs type=button>Stalker</button><button id=bj type=button>Jellyfin</button><button id=bp type=button>Plex</button></div>" +
        "<div id=fx><div class=card><label>" + t("Server", "Serveur") + "</label><input id=server inputmode=url autocapitalize=off autocorrect=off placeholder='http://example.com:8080'>" +
        "<div class=row><label>" + t("Username", "Identifiant") + "</label><input id=user autocapitalize=off autocorrect=off></div>" +
        "<div class=row><label>" + t("Password", "Mot de passe") + "</label><input id=pass type=password autocapitalize=off autocorrect=off></div></div>" +
        "<p class=hint>" + t("The three details your provider gave you. A get.php link pasted in Server works too.", "Les trois infos données par ton fournisseur. Un lien get.php collé dans Serveur marche aussi.") + "</p></div>" +
        "<div id=fm class=hide><div class=card><label>" + t("Playlist address (M3U)", "Adresse de la playlist (M3U)") + "</label><input id=url inputmode=url autocapitalize=off autocorrect=off placeholder='http://…/playlist.m3u'></div>" +
        "<p class=hint>" + t("Paste the link of your M3U playlist.", "Colle le lien de ta playlist M3U.") + "</p>" +
        (files ? "<button class=more id=pf type=button>" + t("Or choose a file on this phone", "Ou choisis un fichier sur ce téléphone") + "</button><input type=file id=file class=hide>" : "") + "</div>" +
        "<div id=fs class=hide><div class=card><label>" + t("Portal address", "Adresse du portail") + "</label><input id=portal inputmode=url autocapitalize=off autocorrect=off placeholder='http://example.com:8080/c/'>" +
        "<div class=row><label>" + t("MAC address", "Adresse MAC") + "</label><input id=mac autocapitalize=characters autocorrect=off placeholder='00:1A:79:12:34:56'></div>" +
        // (2.0.2, #84) the MAG box the portal expects, as in Settings > the playlist > Box Model
        "<div class=row><label>" + t("Box model", "Modèle de boîtier") + "</label><select id=stb>" +
            ["MAG250", "MAG254", "MAG256", "MAG270", "MAG322", "MAG324", "MAG349", "MAG351", "MAG420", "MAG424", "MAG520", "MAG524"].map(function (m) { return "<option>" + m + "</option>"; }).join("") + "</select></div>" +
        "<div class=row><label>" + t("Serial number (optional)", "Numéro de série (facultatif)") + "</label><input id=sn autocapitalize=characters autocorrect=off></div>" +
        "<div class=row><label>" + t("Device ID 1 (optional)", "ID d'appareil 1 (facultatif)") + "</label><input id=id1 autocapitalize=characters autocorrect=off></div>" +
        "<div class=row><label>" + t("Device ID 2 (optional)", "ID d'appareil 2 (facultatif)") + "</label><input id=id2 autocapitalize=characters autocorrect=off></div></div>" +
        "<p class=hint>" + t("The portal (MAG, Ministra) and the MAC address your provider registered. The serial number and device IDs only if it asks for them.", "Le portail (MAG, Ministra) et l'adresse MAC enregistrée par ton fournisseur. Le numéro de série et les ID d'appareil seulement s'il les demande.") + "</p></div>" +
        "<div id=fj class=hide><div class=card><label>" + t("Server", "Serveur") + "</label><input id=jserver inputmode=url autocapitalize=off autocorrect=off placeholder='http://192.168.1.20:8096'>" +
        "<div class=row><label>" + t("Username", "Nom d'utilisateur") + "</label><input id=juser autocapitalize=off autocorrect=off></div>" +
        "<div class=row><label>" + t("Password", "Mot de passe") + "</label><input id=jpass type=password autocapitalize=off autocorrect=off></div></div>" +
        "<p class=hint>" + t("Your Jellyfin or Emby server: its address, your user name and your password.", "Ton serveur Jellyfin ou Emby : son adresse, ton nom d'utilisateur et ton mot de passe.") + "</p></div>" +
        "<div id=fp class=hide><p class=hint>" + t("Plex links with a code: tap the button below, a code appears on the TV, then type it on plex.tv/link with this phone.", "Plex se relie avec un code : touche le bouton ci-dessous, un code s'affiche sur la TV, puis tape-le sur plex.tv/link avec ce t\u00E9l\u00E9phone.") + "</p></div>" +
        "<div class=card id=fe><label>" + t("Name (optional)", "Nom (facultatif)") + "</label><input id=name placeholder='" + t("My TV", "Ma TV") + "'>" +
        "<div class=row id=fepg><label>" + t("TV guide address, XMLTV (optional)", "Adresse du guide TV, XMLTV (facultatif)") + "</label><input id=epg inputmode=url autocapitalize=off autocorrect=off></div></div>" +
        // (2.5, #130) the User Agent a provider asks for (Xtream, M3U), as the TV's Settings › the playlist › User Agent: folded away
        "<div id=fua><button class=more id=more type=button>" + t("More options", "Plus d'options") + "</button><div id=fuab class=hide><div class=card><label>" + t("User agent (optional)", "User agent (facultatif)") + "</label>" +
        "<input id=ua autocapitalize=off autocorrect=off spellcheck=false placeholder='IPTV Smarters'></div><p class=hint>" +
        t("The name APL TV gives your provider's server, for its lists and its streams. Empty: automatic (APL TV tries the names players use if the server refuses it).", "Le nom qu'APL TV donne au serveur de ton fournisseur, pour ses listes et ses flux. Vide : automatique (APL TV essaie les noms des lecteurs si le serveur le refuse).") + "</p></div></div>" +
        "<div class=card><label>" + t("TMDB key (optional)", "Clé TMDB (facultatif)") + "</label><input id=tmdb autocapitalize=off autocorrect=off spellcheck=false></div>" +
        "<p class=hint>" + t("For posters, summaries and ratings: your free key from themoviedb.org (Settings › API). You can send it alone.", "Pour les affiches, les résumés et les notes : ta clé gratuite de themoviedb.org (Paramètres › API). Tu peux l'envoyer seule.") + "</p>" +
        "<button class=go id=go type=button>" + t("Send to the screen", "Envoyer à l'écran") + "</button><div class=msg id=msg></div>" +
        "<p id=lock class=hint style='text-align:center;margin-top:18px'>\uD83D\uDD12 " + t("Sent locked, with a key only your screen knows.", "Envoyé verrouillé, avec une clé que seul ton écran connaît.") + "</p></div>" +
        "<div id=nokey class='done hide'><div class=big>\uD83D\uDCF7</div><h2>" + t("Scan the code on the screen", "Scanne le code affiché à l'écran") + "</h2><p>" +
        t("Open this page with your phone's camera, pointed at the code on the screen: the code carries the key that locks what you send.", "Ouvre cette page avec l'appareil photo du téléphone, pointé sur le code affiché à l'écran : le code contient la clé qui verrouille ce que tu envoies.") + "</p></div>" +
        "<div id=done class='done hide'><div class=big>✓</div><h2>" + t("Sent!", "C'est envoyé !") + "</h2><p id=donep>" + t("Look at your screen: APL TV is loading your playlist.", "Regarde ton écran : APL TV charge ta playlist.") + "</p></div>" +
        "<script>var K=" + JSON.stringify(token).replace(/</g, "\\u003c") + ",mode='xtream',B=(" + lanBox.toString() + ")(),KEY=location.hash.slice(1);function $(i){return document.getElementById(i)}" +
        // sealed: the app makes a key for this code (2.0); an older app, still open while this service updated itself, doesn't
        "var SEAL=" + (sealed ? 1 : 0) + ";if(SEAL&&!B.isKey(KEY)){$('form').className='hide';$('nokey').className='done'}if(!SEAL)$('lock').className='hide';" +
        "var M={xtream:['bx','fx'],m3u:['bm','fm'],stalker:['bs','fs'],jellyfin:['bj','fj'],plex:['bp','fp']};" +
        "function sw(m){mode=m;for(var k in M){$(M[k][0]).className=k==m?'on':'';$(M[k][1]).className=k==m?'':'hide'}$('fe').className=m=='plex'?'card hide':'card';$('fepg').className=m=='jellyfin'?'row hide':'row';$('fua').className=m=='xtream'||m=='m3u'?'':'hide';" +
        "$('go').textContent=m=='plex'?" + JSON.stringify(t("Show the Plex code on the TV", "Afficher le code Plex sur la TV")) + ":" + JSON.stringify(t("Send to the screen", "Envoyer \u00E0 l'\u00E9cran")) + "}" +
        "$('more').onclick=function(){$('more').className='hide';$('fuab').className=''};" +
        "$('bx').onclick=function(){sw('xtream')};$('bm').onclick=function(){sw('m3u')};$('bs').onclick=function(){sw('stalker')};$('bj').onclick=function(){sw('jellyfin')};$('bp').onclick=function(){sw('plex')};" +
        // (2.5.5) opened from "From a File" on the screen: the M3U page first
        "if(/[?&]m=m3u/.test(location.search))sw('m3u');" +
        "$('go').onclick=function(){var b={type:mode,name:$('name').value,epg:$('epg').value,tmdb:$('tmdb').value.trim()};if((mode=='xtream'||mode=='m3u')&&$('ua').value.trim())b.ua=$('ua').value.trim().slice(0,200);" +
        "var only=function(m){if(b.tmdb){b.type='key';return true}$('msg').textContent=m;return false};" +
        "if(mode=='xtream'){b.server=$('server').value;b.user=$('user').value;b.pass=$('pass').value;if(!b.server||(!/get\\.php/i.test(b.server)&&(!b.user||!b.pass))){if(!only(" + JSON.stringify(t("Fill in the server, the username and the password.", "Remplis le serveur, l'identifiant et le mot de passe.")) + "))return}}" +
        "else if(mode=='stalker'){b.portal=$('portal').value;b.mac=$('mac').value;b.stb=$('stb').value;b.sn=$('sn').value.trim();b.id1=$('id1').value.trim();b.id2=$('id2').value.trim();if(!b.portal||b.mac.replace(/[^0-9a-f]/gi,'').length!=12){if(!only(" + JSON.stringify(t("Fill in the portal and a MAC address like 00:1A:79:12:34:56.", "Remplis le portail et une adresse MAC comme 00:1A:79:12:34:56.")) + "))return}}" +
        "else if(mode=='jellyfin'){b.server=$('jserver').value;b.user=$('juser').value;b.pass=$('jpass').value;b.epg='';if(!b.server||!b.user){if(!only(" + JSON.stringify(t("Fill in the server's address and your user name.", "Remplis l'adresse du serveur et ton nom d'utilisateur.")) + "))return}}" +
        "else if(mode=='plex'){b.name='';b.epg=''}" +
        "else if(FT){b.file=FN;b.url=''}" +
        "else{b.url=$('url').value;if(!b.url){if(!only(" + JSON.stringify(t("Paste the playlist's link.", "Colle le lien de la playlist.")) + "))return}}" +
        "$('go').disabled=true;$('msg').textContent='';if(b.file){sendParts(function(n){b.parts=n;post(b)});return}post(b)};" +
        // (2.5.5) a file: its text cut in pieces, each one locked with its place, then the item that names it
        "var FT='',FN='',NOANS=" + JSON.stringify(t("The screen did not answer. Is the phone on the same Wi-Fi?", "L'écran n'a pas répondu. Le téléphone est-il sur le même Wi-Fi ?")) + ";" +
        "function sendParts(done){var P=[],i=0,e,n=0,fails=0;while(i<FT.length){e=Math.min(FT.length,i+150000);if(e<FT.length&&(FT.charCodeAt(e-1)&0xFC00)==0xD800)e--;P.push(FT.slice(i,e));i=e}" +
        "function bad(){if(++fails>40){$('go').disabled=false;$('msg').textContent=NOANS;return}setTimeout(next,700)}" +
        "function next(){if(n>=P.length){done(P.length);return}$('msg').textContent=Math.round(n*100/P.length)+' %';var x=new XMLHttpRequest();x.open('POST','/submit/part');x.setRequestHeader('Content-Type','application/json');" +
        "x.onload=function(){if(x.status==200){n++;fails=0;next()}else if(x.status==429)setTimeout(next,250);else if(x.status==403){$('go').disabled=false;$('msg').textContent=" + JSON.stringify(t("This code has expired: scan the new one on the screen.", "Ce code a expiré : scanne le nouveau sur l'écran.")) + "}else bad()};x.onerror=bad;" +
        "x.send(JSON.stringify({k:K,n:n,box:B.seal(KEY,'part '+n,P[n])}))}next()}" +
        "if($('pf')){$('pf').onclick=function(){$('file').click()};$('file').onchange=function(){var f=$('file').files[0];if(!f)return;" +
        "if(f.size>40000000){$('msg').textContent=" + JSON.stringify(t("This file is too big (40 MB at most).", "Ce fichier est trop gros (40 Mo maximum).")) + ";return}" +
        "var r=new FileReader(),old=false;r.onload=function(){var s=String(r.result||'');if(!old&&s.indexOf('\\uFFFD')>=0){old=true;r.readAsText(f,'windows-1252');return}" +
        "if(!/#EXTM3U|#EXTINF/i.test(s.slice(0,4096))){FT='';$('msg').textContent=" + JSON.stringify(t("This file is not an M3U playlist.", "Ce fichier n'est pas une playlist M3U.")) + ";return}" +
        "FT=s;FN=f.name.slice(0,120);$('url').value='';$('pf').textContent=FN;$('msg').textContent=''};r.readAsText(f)};$('url').oninput=function(){if(FT&&$('url').value){FT='';FN='';$('pf').textContent=" + JSON.stringify(t("Or choose a file on this phone", "Ou choisis un fichier sur ce téléphone")) + "}}}" +
        "function post(b){var x=new XMLHttpRequest();x.open('POST','/submit');x.setRequestHeader('Content-Type','application/json');" +
        "x.onload=function(){if(x.status==200){$('form').className='hide';$('done').className='done';if(b.type=='key')$('donep').textContent=" + JSON.stringify(t("Look at your screen: APL TV is checking your TMDB key.", "Regarde ton écran : APL TV vérifie ta clé TMDB.")) + ";else if(mode=='plex')$('donep').textContent=" + JSON.stringify(t("Look at your TV: the Plex code is there. Type it on plex.tv/link.", "Regarde ta TV : le code Plex y est. Tape-le sur plex.tv/link.")) + "}else{$('go').disabled=false;$('msg').textContent=x.status==403?" + JSON.stringify(t("This code has expired: scan the new one on the screen.", "Ce code a expiré : scanne le nouveau sur l'écran.")) + ":" + JSON.stringify(t("The screen did not answer. Is the phone on the same Wi-Fi?", "L'écran n'a pas répondu. Le téléphone est-il sur le même Wi-Fi ?")) + "}};" +
        "x.onerror=function(){$('go').disabled=false;$('msg').textContent=" + JSON.stringify(t("The screen did not answer. Is the phone on the same Wi-Fi?", "L'écran n'a pas répondu. Le téléphone est-il sur le même Wi-Fi ?")) + "};x.send(JSON.stringify(SEAL?{k:K,box:B.seal(KEY,'submit',JSON.stringify(b))}:(b.k=K,b)))}" +
        "</script></body></html>";
}

/* ---------- the phone editor: your categories (hidden, order), your groups of channels, your favorites ----------
   The app sends what it has (POST /edit/start, local only) and gets a code; the phone opens /edit?k=CODE, changes
   things and sends them back (POST /edit/save); the app takes them (GET /edit/pending, local only). The page's
   script (editScript) runs on the phone: it is sent as text. */
var edit = null;              // { token, at, data, saved, wrong }
/* (2.4, a mail of 17/12) The code expired while a long list was arranged on the phone (30 minutes after the TV left its
   code screen): now each request of the phone keeps it alive, and it ends 4 hours after the phone's last one (or the
   TV's, while its code screen is shown) */
var EDIT_MS = 4 * 3600 * 1000;
function editOk(k) {
    var ok = !!(edit && k && k === edit.token && Date.now() - edit.at < EDIT_MS);
    if (ok) edit.at = Date.now();
    return ok;
}
function editWrong() { if (edit && ++edit.wrong >= 20) { log("too many wrong editor codes: closed"); edit = null; } }
var EDIT_TEXT = {
    en: { "cardHow": "Your card is here. Press and hold the picture to save it or to share it.", "cardSave": "Save the Picture", "adSub": "The addons of your TV. Copy their list to put the same ones on another screen of the family, or paste a list below to add its addons to this TV.", "adNone": "No addons on the TV yet.", "adMine": "With your settings \ud83d\udd12", "adMineHint": "The addons marked \ud83d\udd12 carry your settings in their link, your debrid key too: share them only with your family.", "adCopy": "Copy the list", "adCopied": "Copied! Paste it on the other screen: Add an Addon \u203a Type or Paste the Link, or in this page on its phone.", "adCopyHand": "Select the list above and copy it.", "adShare": "Share", "adAdd": "Add addons", "adAddHint": "Paste the links of the addons to add: a list copied from another screen, or links from Stremio, Nuvio or a website.", "adSend": "Add them on the TV", "adNoLink": "No addon link here: they end with /manifest.json or start with stremio://.", "adSent": "Look at your TV: APL TV is adding the addons.", sub: "Hide or move your categories, make your groups of channels, order your favorites, rename or hide channels. Then send it all to the TV.", cats: "Categories", groups: "Groups", favs: "Favorites",
          live: "TV", movies: "Movies", series: "Series", catsHint: "The switch hides or shows a category everywhere on the TV; Hide all / Show all do the whole list, or just what your search finds (\u201Car\u201D, \u201Cadult\u201D\u2026). Hold \u2261 and drag to move one, or tap categories to select them, then move, hide or show them all at once.", none: "Nothing here.",
          groupsHint: "Your own lists of channels, shown in Live TV and the Guide after Favorites. Hold \u2261 and drag to move a channel.", rename: "Rename", del: "Delete", addChans: "Add channels", newGroup: "New group",
          favsHint: "Your favorite channels, in the order the TV shows them. Hold \u2261 and drag to move one.", noChans: "No channels yet.", search: "Search a channel", done: "Done", noMatch: "No channel with this name.",
          groupName: "Name of the group", delGroup: "Delete the group \u201C{name}\u201D?", send: "Send to the TV", sent: "Sent!", sentHow: "Look at your TV: your changes are there.",
          again: "Keep editing", expired: "This code has expired", expiredHow: "On the TV, open APL TV \u203A Settings \u203A Edit on Your Phone, then scan the new code.",
          noAnswer: "The TV did not answer. Is the phone on the same Wi-Fi?", error: "Something went wrong. Scan the code again.", loading: "Loading your playlist\u2026",
          autoWait: "Changes waiting to go to the TV\u2026", autoSaved: "On the TV at {time}", autoRetry: "The TV does not answer: your changes are kept on this phone, it tries again.",
          autoExpired: "This code has expired. Your changes are kept on this phone: on the TV, open Edit on Your Phone again and scan the code to send them.",
          draftHas: "Changes made on this phone at {time} did not reach the TV.", draftSend: "Send them", draftDrop: "Forget them",
          allOf: "All of \u201C{name}\u201D \u00B7 {n}",
          findCat: "Search a category", noCat: "No category with this name.", sel1: "1 selected", seln: "{n} selected", toTop: "To the top", toBottom: "To the bottom",
          moveAfter: "Put after\u2026", placeHint: "Now tap the category they should come after.", cancel: "Cancel",
          hideAll: "Hide all", showAll: "Show all", hideN: "Hide these {n}", showN: "Show these {n}", hideSel: "Hide", showSel: "Show", shownOf: "{n} of {t} shown on the TV",
          names: "Channels", namesHint: "Give a channel the name you want: the TV shows it everywhere (Live TV, the guide, search, Continue) and keeps it when your playlist updates. Leave it empty to get the provider's name back. Hide takes a channel out of Live TV, the guide and search; your favorites and groups keep it.",
          hideCh: "Hide", showCh: "Show", hiddenCh: "Hidden",
          renamed: "Renamed", findChan: "Search a channel to rename or hide", newName: "Name of the channel", was: "was {name}", reset: "Provider's name", typeMore: "Type a few letters of the channel.",
          noKey: "Scan the code on the TV", noKeyHow: "Open this page with your phone's camera, pointed at the code on the TV: the code carries the key that locks your playlist on the Wi-Fi." },
    fr: { "cardHow": "Ta carte est l\u00e0. Garde le doigt sur l'image pour l'enregistrer ou la partager.", "cardSave": "Enregistrer l'image", "adSub": "Les addons de ta TV. Copie leur liste pour mettre les m\u00eames sur un autre \u00e9cran de la famille, ou colle une liste plus bas pour ajouter ses addons \u00e0 cette TV.", "adNone": "Aucun addon sur la TV pour l'instant.", "adMine": "Avec tes r\u00e9glages \ud83d\udd12", "adMineHint": "Les addons marqu\u00e9s \ud83d\udd12 portent tes r\u00e9glages dans leur lien, ta cl\u00e9 debrid aussi : partage-les seulement avec ta famille.", "adCopy": "Copier la liste", "adCopied": "Copi\u00e9 ! Colle-la sur l'autre \u00e9cran : Ajouter un addon \u203a Taper ou coller le lien, ou dans cette page sur son t\u00e9l\u00e9phone.", "adCopyHand": "S\u00e9lectionne la liste ci-dessus et copie-la.", "adShare": "Partager", "adAdd": "Ajouter des addons", "adAddHint": "Colle les liens des addons \u00e0 ajouter : une liste copi\u00e9e depuis un autre \u00e9cran, ou des liens de Stremio, Nuvio ou d'un site.", "adSend": "Les ajouter sur la TV", "adNoLink": "Aucun lien d'addon ici : ils finissent par /manifest.json ou commencent par stremio://.", "adSent": "Regarde ta TV : APL TV ajoute les addons.", sub: "Masque ou d\u00E9place tes cat\u00E9gories, fais tes groupes de cha\u00EEnes, range tes favoris, renomme ou masque tes cha\u00EEnes. Puis envoie tout \u00E0 la TV.", cats: "Cat\u00E9gories", groups: "Groupes", favs: "Favoris",
          live: "TV", movies: "Films", series: "S\u00E9ries", catsHint: "L'interrupteur masque ou affiche une cat\u00E9gorie partout sur la TV ; Tout masquer / Tout afficher font toute la liste, ou seulement ce que trouve ta recherche (\u00AB ar \u00BB, \u00AB adult \u00BB\u2026). Maintiens \u2261 et fais glisser pour en d\u00E9placer une, ou touche des cat\u00E9gories pour les s\u00E9lectionner, puis les d\u00E9placer, masquer ou afficher d'un coup.", none: "Rien ici.",
          groupsHint: "Tes propres listes de cha\u00EEnes, dans la TV en direct et le Guide apr\u00E8s les Favoris. Maintiens \u2261 et fais glisser pour d\u00E9placer une cha\u00EEne.", rename: "Renommer", del: "Supprimer", addChans: "Ajouter des cha\u00EEnes", newGroup: "Nouveau groupe",
          favsHint: "Tes cha\u00EEnes favorites, dans l'ordre o\u00F9 la TV les montre. Maintiens \u2261 et fais glisser pour en d\u00E9placer une.", noChans: "Pas encore de cha\u00EEne.", search: "Chercher une cha\u00EEne", done: "OK", noMatch: "Aucune cha\u00EEne avec ce nom.",
          groupName: "Nom du groupe", delGroup: "Supprimer le groupe \u00AB {name} \u00BB ?", send: "Envoyer \u00E0 la TV", sent: "C'est envoy\u00E9 !", sentHow: "Regarde ta TV : tes changements y sont.",
          again: "Continuer \u00E0 modifier", expired: "Ce code a expir\u00E9", expiredHow: "Sur la TV, ouvre APL TV \u203A R\u00E9glages \u203A Modifier sur ton t\u00E9l\u00E9phone, puis scanne le nouveau code.",
          noAnswer: "La TV n'a pas r\u00E9pondu. Le t\u00E9l\u00E9phone est-il sur le m\u00EAme Wi-Fi ?", error: "Un probl\u00E8me est survenu. Scanne \u00E0 nouveau le code.", loading: "Chargement de ta playlist\u2026",
          autoWait: "Des changements attendent d'aller \u00e0 la TV\u2026", autoSaved: "Sur la TV \u00e0 {time}", autoRetry: "La TV ne r\u00e9pond pas : tes changements restent sur ce t\u00e9l\u00e9phone, elle r\u00e9essaie.",
          autoExpired: "Ce code a expir\u00e9. Tes changements restent sur ce t\u00e9l\u00e9phone : sur la TV, rouvre Modifier sur ton t\u00e9l\u00e9phone et scanne le code pour les envoyer.",
          draftHas: "Des changements faits sur ce t\u00e9l\u00e9phone \u00e0 {time} ne sont pas arriv\u00e9s sur la TV.", draftSend: "Les envoyer", draftDrop: "Les oublier",
          allOf: "Toute la cat\u00e9gorie \u00AB {name} \u00BB \u00B7 {n}",
          findCat: "Chercher une cat\u00E9gorie", noCat: "Aucune cat\u00E9gorie avec ce nom.", sel1: "1 s\u00E9lectionn\u00E9e", seln: "{n} s\u00E9lectionn\u00E9es", toTop: "Tout en haut", toBottom: "Tout en bas",
          moveAfter: "Placer apr\u00E8s\u2026", placeHint: "Touche maintenant la cat\u00E9gorie apr\u00E8s laquelle les mettre.", cancel: "Annuler",
          hideAll: "Tout masquer", showAll: "Tout afficher", hideN: "Masquer ces {n}", showN: "Afficher ces {n}", hideSel: "Masquer", showSel: "Afficher", shownOf: "{n} sur {t} affich\u00E9es sur la TV",
          names: "Cha\u00EEnes", namesHint: "Donne \u00E0 une cha\u00EEne le nom que tu veux : la TV l'affiche partout (TV en direct, guide, recherche, Reprendre) et le garde quand ta playlist se met \u00E0 jour. Laisse vide pour retrouver le nom du fournisseur. Masquer retire une cha\u00EEne de la TV en direct, du guide et de la recherche ; tes favoris et tes groupes la gardent.",
          hideCh: "Masquer", showCh: "Afficher", hiddenCh: "Masqu\u00E9es",
          renamed: "Renomm\u00E9es", findChan: "Chercher une cha\u00EEne \u00E0 renommer ou masquer", newName: "Nom de la cha\u00EEne", was: "avant : {name}", reset: "Nom du fournisseur", typeMore: "Tape quelques lettres de la cha\u00EEne.",
          noKey: "Scanne le code affich\u00E9 sur la TV", noKeyHow: "Ouvre cette page avec l'appareil photo du t\u00E9l\u00E9phone, point\u00E9 sur le code affich\u00E9 sur la TV : le code contient la cl\u00E9 qui verrouille ta playlist sur le Wi-Fi." },
    pl: { "cardHow": "Oto twoja karta. Przytrzymaj obraz, aby go zapisa\u0107 lub udost\u0119pni\u0107.", "cardSave": "Zapisz obraz", "adSub": "Dodatki twojego telewizora. Skopiuj ich list\u0119, aby mie\u0107 te same na innym ekranie w rodzinie, albo wklej poni\u017cej list\u0119, aby doda\u0107 jej dodatki do tego telewizora.", "adNone": "Na telewizorze nie ma jeszcze dodatk\u00f3w.", "adMine": "Z twoimi ustawieniami \ud83d\udd12", "adMineHint": "Dodatki oznaczone \ud83d\udd12 maj\u0105 twoje ustawienia w linku, tak\u017ce klucz debrid: udost\u0119pniaj je tylko rodzinie.", "adCopy": "Kopiuj list\u0119", "adCopied": "Skopiowano! Wklej j\u0105 na drugim ekranie: Dodaj dodatek \u203a Wpisz lub wklej link, albo na tej stronie na jego telefonie.", "adCopyHand": "Zaznacz list\u0119 powy\u017cej i skopiuj j\u0105.", "adShare": "Udost\u0119pnij", "adAdd": "Dodaj dodatki", "adAddHint": "Wklej linki dodatk\u00f3w do dodania: list\u0119 skopiowan\u0105 z innego ekranu albo linki ze Stremio, Nuvio lub ze strony internetowej.", "adSend": "Dodaj je na telewizorze", "adNoLink": "Brak tu linku do dodatku: ko\u0144cz\u0105 si\u0119 na /manifest.json albo zaczynaj\u0105 od stremio://.", "adSent": "Sp\u00f3jrz na telewizor: APL TV dodaje dodatki.", sub: "Ukrywaj lub przeno\u015B kategorie, tw\u00F3rz grupy kana\u0142\u00F3w, uk\u0142adaj ulubione, zmieniaj nazwy kana\u0142\u00F3w lub je ukrywaj. Potem wy\u015Blij wszystko do telewizora.", cats: "Kategorie", groups: "Grupy", favs: "Ulubione",
          live: "TV", movies: "Filmy", series: "Seriale", catsHint: "Prze\u0142\u0105cznik ukrywa lub pokazuje kategori\u0119 wsz\u0119dzie na telewizorze. Przytrzymaj \u2261 i przeci\u0105gnij, aby przenie\u015B\u0107 kategori\u0119, albo stuknij kategorie, aby je zaznaczy\u0107 i przenie\u015B\u0107 wszystkie naraz.", none: "Nic tu nie ma.",
          groupsHint: "Twoje w\u0142asne listy kana\u0142\u00F3w, widoczne w TV na \u017Cywo i w Przewodniku po Ulubionych. Przytrzymaj \u2261 i przeci\u0105gnij, aby przenie\u015B\u0107 kana\u0142.", rename: "Zmie\u0144 nazw\u0119", del: "Usu\u0144", addChans: "Dodaj kana\u0142y", newGroup: "Nowa grupa",
          favsHint: "Twoje ulubione kana\u0142y w kolejno\u015Bci, w jakiej pokazuje je telewizor. Przytrzymaj \u2261 i przeci\u0105gnij, aby przenie\u015B\u0107 kana\u0142.", noChans: "Brak kana\u0142\u00F3w.", search: "Szukaj kana\u0142u", done: "Gotowe", noMatch: "Brak kana\u0142u o tej nazwie.",
          groupName: "Nazwa grupy", delGroup: "Usun\u0105\u0107 grup\u0119 \u201E{name}\u201D?", send: "Wy\u015Blij do telewizora", sent: "Wys\u0142ano!", sentHow: "Sp\u00F3jrz na telewizor: zmiany ju\u017C tam s\u0105.",
          again: "Edytuj dalej", expired: "Ten kod wygas\u0142", expiredHow: "Na telewizorze otw\u00F3rz APL TV \u203A Ustawienia \u203A Edytuj na telefonie, a potem zeskanuj nowy kod.",
          noAnswer: "Telewizor nie odpowiedzia\u0142. Czy telefon jest w tej samej sieci Wi-Fi?", error: "Co\u015B posz\u0142o nie tak. Zeskanuj kod ponownie.", loading: "Wczytywanie playlisty\u2026",
          findCat: "Szukaj kategorii", noCat: "Brak kategorii o tej nazwie.", sel1: "Zaznaczone: 1", seln: "Zaznaczone: {n}", toTop: "Na g\u00F3r\u0119", toBottom: "Na d\u00F3\u0142",
          moveAfter: "Umie\u015B\u0107 za\u2026", placeHint: "Teraz stuknij kategori\u0119, za kt\u00F3r\u0105 maj\u0105 si\u0119 znale\u017A\u0107.", cancel: "Anuluj",
          hideAll: "Ukryj wszystkie", showAll: "Poka\u017C wszystkie", hideN: "Ukryj znalezione ({n})", showN: "Poka\u017C znalezione ({n})", hideSel: "Ukryj", showSel: "Poka\u017C", shownOf: "Widoczne na telewizorze: {n} z {t}",
          names: "Nazwy", namesHint: "Nadaj kana\u0142owi dowoln\u0105 nazw\u0119: telewizor poka\u017Ce j\u0105 wsz\u0119dzie (TV na \u017Cywo, przewodnik, wyszukiwanie, Kontynuuj ogl\u0105danie) i zachowa j\u0105 po aktualizacji playlisty. Zostaw pole puste, aby przywr\u00F3ci\u0107 nazw\u0119 od dostawcy.",
          hideCh: "Ukryj", showCh: "Poka\u017C", hiddenCh: "Ukryte",
          renamed: "Ze zmienion\u0105 nazw\u0105", findChan: "Wyszukaj kana\u0142, aby zmieni\u0107 nazw\u0119 lub go ukry\u0107", newName: "Nazwa kana\u0142u", was: "wcze\u015Bniej: {name}", reset: "Nazwa od dostawcy", typeMore: "Wpisz kilka liter nazwy kana\u0142u.",
          noKey: "Zeskanuj kod z telewizora", noKeyHow: "Otw\u00F3rz t\u0119 stron\u0119 aparatem telefonu skierowanym na kod na telewizorze: kod zawiera klucz, kt\u00F3ry zabezpiecza Twoj\u0105 playlist\u0119 w sieci Wi-Fi.", "autoWait": "Zmiany czekają na wysłanie do telewizora…", "autoSaved": "Na telewizorze o {time}", "autoRetry": "Telewizor nie odpowiada: twoje zmiany zostają na tym telefonie, próba zostanie powtórzona.", "autoExpired": "Ten kod wygasł. Twoje zmiany zostają na tym telefonie: na telewizorze otwórz ponownie Edytuj na telefonie i zeskanuj kod, aby je wysłać.", "draftHas": "Zmiany zrobione na tym telefonie o {time} nie dotarły do telewizora.", "draftSend": "Wyślij je", "draftDrop": "Odrzuć je", "allOf": "Cała kategoria „{name}” · {n}" },
    it: {"cardHow": "Ecco la tua cartolina. Tieni premuta l'immagine per salvarla o condividerla.", "cardSave": "Salva l'immagine", "adSub": "Gli addon della tua TV. Copia la loro lista per avere gli stessi su un altro schermo di famiglia, oppure incolla una lista qui sotto per aggiungere i suoi addon a questa TV.", "adNone": "Ancora nessun addon sulla TV.", "adMine": "Con le tue impostazioni \ud83d\udd12", "adMineHint": "Gli addon segnati con \ud83d\udd12 portano le tue impostazioni nel link, anche la tua chiave debrid: condividili solo con la tua famiglia.", "adCopy": "Copia la lista", "adCopied": "Copiata! Incollala sull'altro schermo: Aggiungi un addon \u203a Scrivi o incolla il link, oppure in questa pagina sul suo telefono.", "adCopyHand": "Seleziona la lista qui sopra e copiala.", "adShare": "Condividi", "adAdd": "Aggiungi addon", "adAddHint": "Incolla i link degli addon da aggiungere: una lista copiata da un altro schermo, o link da Stremio, Nuvio o da un sito.", "adSend": "Aggiungili sulla TV", "adNoLink": "Nessun link di addon qui: finiscono con /manifest.json o iniziano con stremio://.", "adSent": "Guarda la TV: APL TV sta aggiungendo gli addon.", "sub":"Nascondi o sposta le categorie, crea i tuoi gruppi di canali, ordina i preferiti. Poi invia tutto alla TV.","cats":"Categorie","groups":"Gruppi","favs":"Preferiti","live":"TV","movies":"Film","series":"Serie","catsHint":"L'interruttore nasconde o mostra una categoria ovunque sulla TV; Nascondi tutto / Mostra tutto agiscono su tutto l'elenco, o solo su ciò che trova la ricerca (“ar”, “adult”…). Tieni premuto ≡ e trascina per spostarne una, o tocca le categorie per selezionarle, poi spostale, nascondile o mostrale tutte insieme.","none":"Niente qui.","groupsHint":"Le tue liste di canali, in TV in diretta e nella Guida dopo i Preferiti. Tieni premuto ≡ e trascina per spostare un canale.","rename":"Rinomina","del":"Elimina","addChans":"Aggiungi canali","newGroup":"Nuovo gruppo","favsHint":"I tuoi canali preferiti, nell'ordine in cui la TV li mostra. Tieni premuto ≡ e trascina per spostarne uno.","noChans":"Ancora nessun canale.","search":"Cerca un canale","done":"Fine","noMatch":"Nessun canale con questo nome.","groupName":"Nome del gruppo","delGroup":"Eliminare il gruppo “{name}”?","send":"Invia alla TV","sent":"Inviato!","sentHow":"Guarda la TV: le tue modifiche sono lì.","again":"Continua a modificare","expired":"Questo codice è scaduto","expiredHow":"Sulla TV, apri APL TV › Impostazioni › Modifica dal telefono, poi inquadra il nuovo codice.","noAnswer":"La TV non ha risposto. Il telefono è sulla stessa rete Wi-Fi?","error":"Qualcosa è andato storto. Inquadra di nuovo il codice.","loading":"Caricamento della playlist…","findCat":"Cerca una categoria","noCat":"Nessuna categoria con questo nome.","sel1":"1 selezionata","seln":"{n} selezionate","toTop":"In cima","toBottom":"In fondo","moveAfter":"Metti dopo…","placeHint":"Ora tocca la categoria dopo la quale metterle.","cancel":"Annulla","hideAll":"Nascondi tutto","showAll":"Mostra tutto","hideN":"Nascondi queste {n}","showN":"Mostra queste {n}","hideSel":"Nascondi","showSel":"Mostra","shownOf":"{n} su {t} visibili sulla TV","names":"Nomi","namesHint":"Dai a un canale il nome che vuoi: la TV lo mostra ovunque (TV in diretta, guida, ricerca, Continua a guardare) e lo mantiene quando la playlist si aggiorna. Lascia vuoto per tornare al nome del fornitore.","renamed":"Rinominati","findChan":"Cerca un canale da rinominare","newName":"Nome del canale","was":"prima: {name}","reset":"Nome del fornitore","typeMore":"Scrivi qualche lettera del canale.","hideCh":"Nascondi","showCh":"Mostra","hiddenCh":"Nascosti", "autoWait": "Modifiche in attesa di arrivare alla TV…", "autoSaved": "Sulla TV alle {time}", "autoRetry": "La TV non risponde: le tue modifiche restano su questo telefono, si riprova.", "autoExpired": "Questo codice è scaduto. Le tue modifiche restano su questo telefono: sulla TV, riapri Modifica dal telefono e inquadra il codice per inviarle.", "draftHas": "Le modifiche fatte su questo telefono alle {time} non sono arrivate alla TV.", "draftSend": "Inviale", "draftDrop": "Scartale", "allOf": "Tutta la categoria “{name}” · {n}", "noKey": "Inquadra il codice sulla TV", "noKeyHow": "Apri questa pagina con la fotocamera del telefono puntata sul codice della TV: il codice porta la chiave che protegge la tua playlist sul Wi-Fi."},
    "pt-pt": {"cardHow": "O seu cart\u00e3o est\u00e1 aqui. Mantenha o dedo na imagem para guardar ou partilhar.", "cardSave": "Guardar a imagem", "adSub": "Os complementos da sua TV. Copie a lista deles para ter os mesmos noutro ecr\u00e3 da fam\u00edlia, ou cole uma lista abaixo para adicionar os complementos dela a esta TV.", "adNone": "Nenhum complemento na TV ainda.", "adMine": "Com as suas defini\u00e7\u00f5es \ud83d\udd12", "adMineHint": "Os complementos marcados com \ud83d\udd12 levam as suas defini\u00e7\u00f5es no link, a sua chave debrid tamb\u00e9m: partilhe s\u00f3 com a sua fam\u00edlia.", "adCopy": "Copiar a lista", "adCopied": "Copiada! Cole no outro ecr\u00e3: Adicionar um complemento \u203a Escrever ou colar o link, ou nesta p\u00e1gina no telem\u00f3vel dessa pessoa.", "adCopyHand": "Selecione a lista acima e copie.", "adShare": "Partilhar", "adAdd": "Adicionar complementos", "adAddHint": "Cole os links dos complementos a adicionar: uma lista copiada de outro ecr\u00e3, ou links do Stremio, do Nuvio ou de um site.", "adSend": "Adicionar na TV", "adNoLink": "Nenhum link de complemento aqui: eles terminam com /manifest.json ou come\u00e7am com stremio://.", "adSent": "Olhe para a TV: o APL TV est\u00e1 a adicionar os complementos.", "sub": "Oculte ou mova as suas categorias, crie os seus grupos de canais, organize os seus favoritos, renomeie ou oculte canais. Depois envie tudo para a TV.", "cats": "Categorias", "groups": "Grupos", "favs": "Favoritos", "live": "TV", "movies": "Filmes", "series": "S\u00e9ries", "catsHint": "O bot\u00e3o oculta ou mostra uma categoria em toda a TV; Ocultar tudo / Mostrar tudo valem para a lista inteira, ou s\u00f3 para o que a sua pesquisa encontra (\u201car\u201d, \u201cadult\u201d\u2026). Mantenha \u2261 premido e arraste para mover uma, ou toque nas categorias para as selecionar e depois mova, oculte ou mostre todas de uma vez.", "none": "Nada aqui.", "groupsHint": "As suas pr\u00f3prias listas de canais, na TV em direto e no Guia depois dos Favoritos. Mantenha \u2261 premido e arraste para mover um canal.", "rename": "Renomear", "del": "Eliminar", "addChans": "Adicionar canais", "newGroup": "Novo grupo", "favsHint": "Os seus canais favoritos, pela ordem em que a TV os mostra. Mantenha \u2261 premido e arraste para mover um.", "noChans": "Nenhum canal ainda.", "search": "Pesquisar um canal", "done": "OK", "noMatch": "Nenhum canal com este nome.", "groupName": "Nome do grupo", "delGroup": "Eliminar o grupo \u201c{name}\u201d?", "send": "Enviar para a TV", "sent": "Enviado!", "sentHow": "Olhe para a TV: as suas altera\u00e7\u00f5es est\u00e3o l\u00e1.", "again": "Continuar a editar", "expired": "Este c\u00f3digo expirou", "expiredHow": "Na TV, abra APL TV \u203a Defini\u00e7\u00f5es \u203a Editar no telem\u00f3vel e leia o novo c\u00f3digo.", "noAnswer": "A TV n\u00e3o respondeu. O telem\u00f3vel est\u00e1 no mesmo Wi-Fi?", "error": "Algo correu mal. Leia o c\u00f3digo de novo.", "loading": "A carregar a sua playlist\u2026", "findCat": "Pesquisar uma categoria", "noCat": "Nenhuma categoria com este nome.", "sel1": "1 selecionada", "seln": "{n} selecionadas", "toTop": "Para o topo", "toBottom": "Para o fim", "moveAfter": "Colocar depois de\u2026", "placeHint": "Agora toque na categoria depois da qual elas devem ficar.", "cancel": "Cancelar", "hideAll": "Ocultar tudo", "showAll": "Mostrar tudo", "hideN": "Ocultar estas {n}", "showN": "Mostrar estas {n}", "hideSel": "Ocultar", "showSel": "Mostrar", "shownOf": "{n} de {t} mostradas na TV", "names": "Canais", "namesHint": "D\u00ea ao canal o nome que quiser: a TV mostra-o em todo o lado (TV em direto, guia, pesquisa, Continuar) e mant\u00e9m-no quando a sua playlist \u00e9 atualizada. Deixe vazio para voltar ao nome do fornecedor. Ocultar tira um canal da TV em direto, do guia e da pesquisa; os seus favoritos e grupos mant\u00eam-no.", "hideCh": "Ocultar", "showCh": "Mostrar", "hiddenCh": "Ocultos", "renamed": "Renomeados", "findChan": "Pesquisar um canal para renomear ou ocultar", "newName": "Nome do canal", "was": "antes: {name}", "reset": "Nome do fornecedor", "typeMore": "Escreva algumas letras do canal.", "noKey": "Leia o c\u00f3digo na TV", "noKeyHow": "Abra esta p\u00e1gina com a c\u00e2mara do telem\u00f3vel apontada para o c\u00f3digo na TV: o c\u00f3digo traz a chave que protege a sua playlist no Wi-Fi.", "autoWait": "Altera\u00e7\u00f5es a esperar para ir para a TV\u2026", "autoSaved": "Na TV \u00e0s {time}", "autoRetry": "A TV n\u00e3o responde: as suas altera\u00e7\u00f5es ficam neste telem\u00f3vel, que volta a tentar.", "autoExpired": "Este c\u00f3digo expirou. As suas altera\u00e7\u00f5es ficam neste telem\u00f3vel: na TV, abra de novo Editar no telem\u00f3vel e leia o c\u00f3digo para as enviar.", "draftHas": "Altera\u00e7\u00f5es feitas neste telem\u00f3vel \u00e0s {time} n\u00e3o chegaram \u00e0 TV.", "draftSend": "Enviar", "draftDrop": "Descartar", "allOf": "Toda a categoria \u201c{name}\u201d \u00b7 {n}"},
    pt: {"cardHow": "Seu cart\u00e3o est\u00e1 aqui. Mantenha o dedo na imagem para salvar ou compartilhar.", "cardSave": "Salvar a imagem", "adSub": "Os complementos da sua TV. Copie a lista deles para ter os mesmos em outra tela da fam\u00edlia, ou cole uma lista abaixo para adicionar os complementos dela a esta TV.", "adNone": "Nenhum complemento na TV ainda.", "adMine": "Com suas configura\u00e7\u00f5es \ud83d\udd12", "adMineHint": "Os complementos marcados com \ud83d\udd12 levam suas configura\u00e7\u00f5es no link, sua chave debrid tamb\u00e9m: compartilhe s\u00f3 com sua fam\u00edlia.", "adCopy": "Copiar a lista", "adCopied": "Copiada! Cole na outra tela: Adicionar um complemento \u203a Digitar ou colar o link, ou nesta p\u00e1gina no celular dela.", "adCopyHand": "Selecione a lista acima e copie.", "adShare": "Compartilhar", "adAdd": "Adicionar complementos", "adAddHint": "Cole os links dos complementos a adicionar: uma lista copiada de outra tela, ou links do Stremio, do Nuvio ou de um site.", "adSend": "Adicionar na TV", "adNoLink": "Nenhum link de complemento aqui: eles terminam com /manifest.json ou come\u00e7am com stremio://.", "adSent": "Olhe a TV: o APL TV est\u00e1 adicionando os complementos.", "sub": "Oculte ou mova suas categorias, crie seus grupos de canais, organize seus favoritos, renomeie ou oculte canais. Depois envie tudo para a TV.", "cats": "Categorias", "groups": "Grupos", "favs": "Favoritos", "live": "TV", "movies": "Filmes", "series": "Séries", "catsHint": "O botão oculta ou mostra uma categoria em toda a TV; Ocultar tudo / Mostrar tudo valem para a lista inteira, ou só para o que sua busca encontra (“ar”, “adult”…). Segure ≡ e arraste para mover uma, ou toque nas categorias para selecioná-las e depois mova, oculte ou mostre todas de uma vez.", "none": "Nada aqui.", "groupsHint": "Suas próprias listas de canais, na TV ao vivo e no Guia depois dos Favoritos. Segure ≡ e arraste para mover um canal.", "rename": "Renomear", "del": "Excluir", "addChans": "Adicionar canais", "newGroup": "Novo grupo", "favsHint": "Seus canais favoritos, na ordem em que a TV os mostra. Segure ≡ e arraste para mover um.", "noChans": "Nenhum canal ainda.", "search": "Buscar um canal", "done": "OK", "noMatch": "Nenhum canal com este nome.", "groupName": "Nome do grupo", "delGroup": "Excluir o grupo “{name}”?", "send": "Enviar para a TV", "sent": "Enviado!", "sentHow": "Olhe para a TV: suas mudanças estão lá.", "again": "Continuar editando", "expired": "Este código expirou", "expiredHow": "Na TV, abra APL TV › Configurações › Editar no celular e escaneie o novo código.", "noAnswer": "A TV não respondeu. O celular está no mesmo Wi-Fi?", "error": "Algo deu errado. Escaneie o código de novo.", "loading": "Carregando sua playlist…", "findCat": "Buscar uma categoria", "noCat": "Nenhuma categoria com este nome.", "sel1": "1 selecionada", "seln": "{n} selecionadas", "toTop": "Para o topo", "toBottom": "Para o fim", "moveAfter": "Colocar depois de…", "placeHint": "Agora toque na categoria depois da qual elas devem ficar.", "cancel": "Cancelar", "hideAll": "Ocultar tudo", "showAll": "Mostrar tudo", "hideN": "Ocultar estas {n}", "showN": "Mostrar estas {n}", "hideSel": "Ocultar", "showSel": "Mostrar", "shownOf": "{n} de {t} mostradas na TV", "names": "Canais", "namesHint": "Dê ao canal o nome que quiser: a TV o mostra em todo lugar (TV ao vivo, guia, busca, Continuar) e o mantém quando sua playlist é atualizada. Deixe vazio para voltar ao nome do provedor. Ocultar tira um canal da TV ao vivo, do guia e da busca; seus favoritos e grupos o mantêm.", "hideCh": "Ocultar", "showCh": "Mostrar", "hiddenCh": "Ocultos", "renamed": "Renomeados", "findChan": "Buscar um canal para renomear ou ocultar", "newName": "Nome do canal", "was": "antes: {name}", "reset": "Nome do provedor", "typeMore": "Digite algumas letras do canal.", "noKey": "Escaneie o código na TV", "noKeyHow": "Abra esta página com a câmera do celular apontada para o código na TV: o código traz a chave que protege sua playlist no Wi-Fi.", "autoWait": "Mudanças esperando para ir para a TV…", "autoSaved": "Na TV às {time}", "autoRetry": "A TV não responde: suas mudanças ficam neste celular, ele tenta de novo.", "autoExpired": "Este código expirou. Suas mudanças ficam neste celular: na TV, abra de novo Editar no celular e escaneie o código para enviá-las.", "draftHas": "Mudanças feitas neste celular às {time} não chegaram à TV.", "draftSend": "Enviar", "draftDrop": "Descartar", "allOf": "Toda a categoria “{name}” · {n}"},
    de: {"cardHow": "Hier ist deine Karte. Halte das Bild gedr\u00fcckt, um es zu speichern oder zu teilen.", "cardSave": "Bild sichern", "adSub": "Die Addons deines Fernsehers. Kopier ihre Liste, um dieselben auf einem anderen Bildschirm der Familie zu haben, oder f\u00fcg unten eine Liste ein, um ihre Addons zu diesem Fernseher hinzuzuf\u00fcgen.", "adNone": "Noch keine Addons auf dem Fernseher.", "adMine": "Mit deinen Einstellungen \ud83d\udd12", "adMineHint": "Die mit \ud83d\udd12 markierten Addons tragen deine Einstellungen im Link, auch deinen Debrid-Schl\u00fcssel: teil sie nur mit deiner Familie.", "adCopy": "Liste kopieren", "adCopied": "Kopiert! F\u00fcg sie auf dem anderen Bildschirm ein: Addon hinzuf\u00fcgen \u203a Link eingeben oder einf\u00fcgen, oder auf dieser Seite auf seinem Handy.", "adCopyHand": "Markier die Liste oben und kopier sie.", "adShare": "Teilen", "adAdd": "Addons hinzuf\u00fcgen", "adAddHint": "F\u00fcg die Links der Addons ein: eine von einem anderen Bildschirm kopierte Liste oder Links von Stremio, Nuvio oder einer Website.", "adSend": "Auf dem Fernseher hinzuf\u00fcgen", "adNoLink": "Hier ist kein Addon-Link: Sie enden mit /manifest.json oder beginnen mit stremio://.", "adSent": "Schau auf deinen Fernseher: APL TV f\u00fcgt die Addons hinzu.", "sub":"Blende deine Kategorien aus oder verschieb sie, erstell Sendergruppen, sortier deine Favoriten, benenn Sender um oder blende sie aus. Schick dann alles an den Fernseher.","cats":"Kategorien","groups":"Gruppen","favs":"Favoriten","live":"TV","movies":"Filme","series":"Serien","catsHint":"Mit dem Schalter blendest du eine Kategorie überall auf dem Fernseher aus oder ein. „Alle ausblenden“ und „Alle einblenden“ gelten für die ganze Liste oder nur für die Suchtreffer („de“, „adult“ …). Halte ≡ gedrückt und zieh, um eine Kategorie zu verschieben. Oder tipp mehrere Kategorien an und verschieb, blende aus oder ein, alle auf einmal.","none":"Hier ist nichts.","groupsHint":"Deine eigenen Senderlisten, im Live-TV und im Programm nach den Favoriten angezeigt. Halte ≡ gedrückt und zieh, um einen Sender zu verschieben.","rename":"Umbenennen","del":"Löschen","addChans":"Sender hinzufügen","newGroup":"Neue Gruppe","favsHint":"Deine Lieblingssender, in der Reihenfolge, in der der Fernseher sie zeigt. Halte ≡ gedrückt und zieh, um einen zu verschieben.","noChans":"Noch keine Sender.","search":"Sender suchen","done":"Fertig","noMatch":"Kein Sender mit diesem Namen.","groupName":"Name der Gruppe","delGroup":"Die Gruppe „{name}“ löschen?","send":"An den Fernseher senden","sent":"Gesendet!","sentHow":"Schau auf deinen Fernseher: Deine Änderungen sind da.","again":"Weiter bearbeiten","expired":"Dieser Code ist abgelaufen","expiredHow":"Öffne am Fernseher APL TV › Einstellungen › Am Handy bearbeiten und scann dann den neuen Code.","noAnswer":"Der Fernseher hat nicht geantwortet. Ist das Handy im selben WLAN?","error":"Etwas ist schiefgelaufen. Scann den Code noch einmal.","loading":"Deine Playlist wird geladen …","findCat":"Kategorie suchen","noCat":"Keine Kategorie mit diesem Namen.","sel1":"1 ausgewählt","seln":"{n} ausgewählt","toTop":"Ganz nach oben","toBottom":"Ganz nach unten","moveAfter":"Danach einfügen …","placeHint":"Tipp jetzt auf die Kategorie, hinter der sie stehen sollen.","cancel":"Abbrechen","hideAll":"Alle ausblenden","showAll":"Alle einblenden","hideN":"Diese {n} ausblenden","showN":"Diese {n} einblenden","hideSel":"Ausblenden","showSel":"Einblenden","shownOf":"{n} von {t} auf dem Fernseher sichtbar","names":"Sender","namesHint":"Gib einem Sender den Namen, den du willst. Der Fernseher zeigt ihn überall an (Live-TV, Programm, Suche, Weiterschauen) und behält ihn auch, wenn deine Playlist aktualisiert wird. Lass das Feld leer, um den Namen des Anbieters zurückzubekommen. „Ausblenden“ nimmt einen Sender aus Live-TV, Programm und Suche, in Favoriten und Gruppen bleibt er erhalten.","hideCh":"Ausblenden","showCh":"Einblenden","hiddenCh":"Ausgeblendet","renamed":"Umbenannt","findChan":"Sender zum Umbenennen oder Ausblenden suchen","newName":"Name des Senders","was":"vorher: {name}","reset":"Name des Anbieters","typeMore":"Gib ein paar Buchstaben des Senders ein.", "autoWait": "Änderungen warten darauf, an den Fernseher zu gehen …", "autoSaved": "Um {time} auf dem Fernseher", "autoRetry": "Der Fernseher antwortet nicht: Deine Änderungen bleiben auf diesem Handy, es wird erneut versucht.", "autoExpired": "Dieser Code ist abgelaufen. Deine Änderungen bleiben auf diesem Handy: Öffne am Fernseher noch einmal „Am Handy bearbeiten“ und scann den Code, um sie zu senden.", "draftHas": "Änderungen, die um {time} auf diesem Handy gemacht wurden, sind nicht beim Fernseher angekommen.", "draftSend": "Jetzt senden", "draftDrop": "Verwerfen", "allOf": "Die ganze Kategorie „{name}“ · {n}", "noKey": "Scann den Code auf dem Fernseher", "noKeyHow": "Öffne diese Seite mit der Handykamera, auf den Code am Fernseher gerichtet: Der Code enthält den Schlüssel, der deine Playlist im WLAN schützt."},
    tr: {"cardHow": "Kart\u0131n\u0131z burada. Kaydetmek veya payla\u015fmak i\u00e7in resme bas\u0131l\u0131 tutun.", "cardSave": "Resmi kaydet", "adSub": "TV'nizin eklentileri. Ailedeki ba\u015fka bir ekrana ayn\u0131lar\u0131n\u0131 koymak i\u00e7in listelerini kopyalay\u0131n ya da eklentilerini bu TV'ye eklemek i\u00e7in a\u015fa\u011f\u0131ya bir liste yap\u0131\u015ft\u0131r\u0131n.", "adNone": "TV'de hen\u00fcz eklenti yok.", "adMine": "Ayarlar\u0131n\u0131zla \ud83d\udd12", "adMineHint": "\ud83d\udd12 i\u015faretli eklentiler ba\u011flant\u0131lar\u0131nda ayarlar\u0131n\u0131z\u0131, debrid anahtar\u0131n\u0131z\u0131 da ta\u015f\u0131r: yaln\u0131zca ailenizle payla\u015f\u0131n.", "adCopy": "Listeyi kopyala", "adCopied": "Kopyaland\u0131! Di\u011fer ekrana yap\u0131\u015ft\u0131r\u0131n: Eklenti Ekle \u203a Ba\u011flant\u0131y\u0131 Yaz\u0131n veya Yap\u0131\u015ft\u0131r\u0131n ya da o ekran\u0131n telefonunda bu sayfaya.", "adCopyHand": "Yukar\u0131daki listeyi se\u00e7ip kopyalay\u0131n.", "adShare": "Payla\u015f", "adAdd": "Eklenti ekle", "adAddHint": "Eklenecek eklentilerin ba\u011flant\u0131lar\u0131n\u0131 yap\u0131\u015ft\u0131r\u0131n: ba\u015fka bir ekrandan kopyalanm\u0131\u015f bir liste ya da Stremio, Nuvio veya bir web sitesinden ba\u011flant\u0131lar.", "adSend": "TV'ye ekle", "adNoLink": "Burada eklenti ba\u011flant\u0131s\u0131 yok: ba\u011flant\u0131lar /manifest.json ile biter veya stremio:// ile ba\u015flar.", "adSent": "TV'nize bak\u0131n: APL TV eklentileri ekliyor.", "sub": "Kategorilerinizi gizleyin veya ta\u015f\u0131y\u0131n, kanal gruplar\u0131n\u0131z\u0131 olu\u015fturun, favorilerinizi s\u0131ralay\u0131n, kanallar\u0131 yeniden adland\u0131r\u0131n veya gizleyin. Sonra hepsini TV'ye g\u00f6nderin.", "cats": "Kategoriler", "groups": "Gruplar", "favs": "Favoriler", "live": "TV", "movies": "Filmler", "series": "Diziler", "catsHint": "Anahtar bir kategoriyi TV'nin her yerinde gizler veya g\u00f6sterir; T\u00fcm\u00fcn\u00fc gizle / T\u00fcm\u00fcn\u00fc g\u00f6ster t\u00fcm listeye ya da yaln\u0131zca araman\u0131z\u0131n bulduklar\u0131na uygulan\u0131r (\u201car\u201d, \u201cadult\u201d\u2026). Birini ta\u015f\u0131mak i\u00e7in \u2261 simgesini bas\u0131l\u0131 tutup s\u00fcr\u00fckleyin ya da kategorilere dokunarak se\u00e7in, sonra hepsini birden ta\u015f\u0131y\u0131n, gizleyin veya g\u00f6sterin.", "none": "Burada bir \u015fey yok.", "groupsHint": "Kendi kanal listeleriniz; Canl\u0131 TV'de ve Rehber'de Favoriler'den sonra g\u00f6sterilir. Bir kanal\u0131 ta\u015f\u0131mak i\u00e7in \u2261 simgesini bas\u0131l\u0131 tutup s\u00fcr\u00fckleyin.", "rename": "Yeniden adland\u0131r", "del": "Sil", "addChans": "Kanal ekle", "newGroup": "Yeni grup", "favsHint": "Favori kanallar\u0131n\u0131z, TV'nin g\u00f6sterdi\u011fi s\u0131rayla. Birini ta\u015f\u0131mak i\u00e7in \u2261 simgesini bas\u0131l\u0131 tutup s\u00fcr\u00fckleyin.", "noChans": "Hen\u00fcz kanal yok.", "search": "Kanal ara", "done": "Bitti", "noMatch": "Bu adla kanal yok.", "groupName": "Grup ad\u0131", "delGroup": "\u201c{name}\u201d grubu silinsin mi?", "send": "TV'ye g\u00f6nder", "sent": "G\u00f6nderildi!", "sentHow": "TV'nize bak\u0131n: de\u011fi\u015fiklikleriniz orada.", "again": "D\u00fczenlemeye devam et", "expired": "Bu kodun s\u00fcresi doldu", "expiredHow": "TV'de APL TV \u203a Ayarlar \u203a Telefonunuzda D\u00fczenleyin'i a\u00e7\u0131n, sonra yeni kodu taray\u0131n.", "noAnswer": "TV yan\u0131t vermedi. Telefon ayn\u0131 Wi-Fi a\u011f\u0131nda m\u0131?", "error": "Bir sorun olu\u015ftu. Kodu yeniden taray\u0131n.", "loading": "Oynatma listeniz y\u00fckleniyor\u2026", "findCat": "Kategori ara", "noCat": "Bu adla kategori yok.", "sel1": "1 se\u00e7ildi", "seln": "{n} se\u00e7ildi", "toTop": "En \u00fcste", "toBottom": "En alta", "moveAfter": "\u015eunun sonras\u0131na koy\u2026", "placeHint": "\u015eimdi bunlar\u0131n sonras\u0131na gelece\u011fi kategoriye dokunun.", "cancel": "Vazge\u00e7", "hideAll": "T\u00fcm\u00fcn\u00fc gizle", "showAll": "T\u00fcm\u00fcn\u00fc g\u00f6ster", "hideN": "Bu {n} \u00f6\u011feyi gizle", "showN": "Bu {n} \u00f6\u011feyi g\u00f6ster", "hideSel": "Gizle", "showSel": "G\u00f6ster", "shownOf": "{t} i\u00e7inden {n} tanesi TV'de g\u00f6r\u00fcn\u00fcyor", "names": "Kanallar", "namesHint": "Bir kanala istedi\u011finiz ad\u0131 verin: TV bu ad\u0131 her yerde g\u00f6sterir (Canl\u0131 TV, rehber, arama, Devam) ve oynatma listeniz g\u00fcncellendi\u011finde korur. Sa\u011flay\u0131c\u0131n\u0131n verdi\u011fi ada d\u00f6nmek i\u00e7in bo\u015f b\u0131rak\u0131n. Gizle, kanal\u0131 Canl\u0131 TV'den, rehberden ve aramadan kald\u0131r\u0131r; favorileriniz ve gruplar\u0131n\u0131z onu korur.", "hideCh": "Gizle", "showCh": "G\u00f6ster", "hiddenCh": "Gizli", "renamed": "Yeniden adland\u0131r\u0131lanlar", "findChan": "Yeniden adland\u0131rmak veya gizlemek i\u00e7in kanal aray\u0131n", "newName": "Kanal ad\u0131", "was": "\u00f6nceki: {name}", "reset": "Sa\u011flay\u0131c\u0131n\u0131n verdi\u011fi ad", "typeMore": "Kanal\u0131n birka\u00e7 harfini yaz\u0131n.", "noKey": "TV'deki kodu taray\u0131n", "noKeyHow": "Bu sayfay\u0131 telefonunuzun kameras\u0131n\u0131 TV'deki koda tutarak a\u00e7\u0131n: kod, Wi-Fi'da oynatma listenizi kilitleyen anahtar\u0131 ta\u015f\u0131r.", "autoWait": "Değişiklikler TV'ye gönderilmeyi bekliyor…", "autoSaved": "TV'de: {time}", "autoRetry": "TV yanıt vermiyor: değişiklikleriniz bu telefonda saklanıyor, yeniden deneniyor.", "autoExpired": "Bu kodun süresi doldu. Değişiklikleriniz bu telefonda saklanıyor: TV'de Telefonunuzda Düzenleyin'i yeniden açın ve göndermek için kodu tarayın.", "draftHas": "Bu telefonda {time} saatinde yapılan değişiklikler TV'ye ulaşmadı.", "draftSend": "Gönder", "draftDrop": "Yoksay", "allOf": "“{name}” kategorisinin tümü · {n}"},
    es: {"cardHow": "Aqu\u00ed est\u00e1 tu tarjeta. Mant\u00e9n pulsada la imagen para guardarla o compartirla.", "cardSave": "Guardar la imagen", "adSub": "Los complementos de tu TV. Copia su lista para poner los mismos en otra pantalla de la familia, o pega abajo una lista para a\u00f1adir sus complementos a esta TV.", "adNone": "Todav\u00eda no hay complementos en la TV.", "adMine": "Con tus ajustes \ud83d\udd12", "adMineHint": "Los complementos marcados con \ud83d\udd12 llevan tus ajustes en su enlace, tambi\u00e9n tu clave debrid: comp\u00e1rtelos solo con tu familia.", "adCopy": "Copiar la lista", "adCopied": "\u00a1Copiado! P\u00e9galo en la otra pantalla: A\u00f1adir un complemento \u203a Escribir o pegar el enlace, o en esta p\u00e1gina en su m\u00f3vil.", "adCopyHand": "Selecciona la lista de arriba y c\u00f3piala.", "adShare": "Compartir", "adAdd": "A\u00f1adir complementos", "adAddHint": "Pega los enlaces de los complementos: una lista copiada de otra pantalla, o enlaces de Stremio, Nuvio o una web.", "adSend": "A\u00f1adirlos en la TV", "adNoLink": "Aqu\u00ed no hay enlaces de complementos: terminan en /manifest.json o empiezan por stremio://.", "adSent": "Mira tu TV: APL TV est\u00e1 a\u00f1adiendo los complementos.", "sub": "Oculta o mueve tus categor\u00edas, crea grupos de canales, ordena tus favoritos, cambia el nombre de los canales u oc\u00faltalos. Despu\u00e9s env\u00edalo todo a la TV.", "cats": "Categor\u00edas", "groups": "Grupos", "favs": "Favoritos", "live": "TV", "movies": "Pel\u00edculas", "series": "Series", "catsHint": "El interruptor oculta o muestra una categor\u00eda en toda la TV; Ocultar todo / Mostrar todo afecta a toda la lista, o solo a lo que encuentra tu b\u00fasqueda (\u00abar\u00bb, \u00abadultos\u00bb\u2026). Mant\u00e9n pulsado \u2261 y arrastra para mover una, o toca varias categor\u00edas para seleccionarlas y moverlas, ocultarlas o mostrarlas a la vez.", "none": "Nada por aqu\u00ed.", "groupsHint": "Tus propias listas de canales, en TV en directo y en la Gu\u00eda despu\u00e9s de Favoritos. Mant\u00e9n pulsado \u2261 y arrastra para mover un canal.", "rename": "Cambiar nombre", "del": "Eliminar", "addChans": "A\u00f1adir canales", "newGroup": "Grupo nuevo", "favsHint": "Tus canales favoritos, en el orden en que los muestra la TV. Mant\u00e9n pulsado \u2261 y arrastra para mover uno.", "noChans": "Todav\u00eda no hay canales.", "search": "Buscar un canal", "done": "Listo", "noMatch": "Ning\u00fan canal con ese nombre.", "groupName": "Nombre del grupo", "delGroup": "\u00bfEliminar el grupo \u00ab{name}\u00bb?", "send": "Enviar a la TV", "sent": "\u00a1Enviado!", "sentHow": "Mira tu TV: tus cambios ya est\u00e1n ah\u00ed.", "again": "Seguir editando", "expired": "Este c\u00f3digo ha caducado", "expiredHow": "En la TV, abre APL TV \u203a Ajustes \u203a Editar en el m\u00f3vil y escanea el c\u00f3digo nuevo.", "noAnswer": "La TV no ha respondido. \u00bfEst\u00e1 el m\u00f3vil en la misma wifi?", "error": "Algo ha fallado. Vuelve a escanear el c\u00f3digo.", "loading": "Cargando tu lista\u2026", "autoWait": "Cambios a la espera de llegar a la TV\u2026", "autoSaved": "En la TV a las {time}", "autoRetry": "La TV no responde: tus cambios se guardan en este m\u00f3vil y se vuelve a intentar.", "autoExpired": "Este c\u00f3digo ha caducado. Tus cambios siguen en este m\u00f3vil: en la TV, abre otra vez Editar en el m\u00f3vil y escanea el c\u00f3digo para enviarlos.", "draftHas": "Los cambios hechos en este m\u00f3vil a las {time} no llegaron a la TV.", "draftSend": "Enviarlos", "draftDrop": "Descartarlos", "allOf": "Todo \u00ab{name}\u00bb \u00b7 {n}", "findCat": "Buscar una categor\u00eda", "noCat": "Ninguna categor\u00eda con ese nombre.", "sel1": "1 seleccionada", "seln": "{n} seleccionadas", "toTop": "Al principio", "toBottom": "Al final", "moveAfter": "Poner despu\u00e9s de\u2026", "placeHint": "Ahora toca la categor\u00eda detr\u00e1s de la que deben ir.", "cancel": "Cancelar", "hideAll": "Ocultar todo", "showAll": "Mostrar todo", "hideN": "Ocultar estas {n}", "showN": "Mostrar estas {n}", "hideSel": "Ocultar", "showSel": "Mostrar", "shownOf": "{n} de {t} visibles en la TV", "names": "Canales", "namesHint": "Dale a un canal el nombre que quieras: la TV lo muestra en todas partes (TV en directo, la gu\u00eda, la b\u00fasqueda, Seguir viendo) y lo conserva cuando se actualiza tu lista. D\u00e9jalo vac\u00edo para recuperar el nombre del proveedor. Ocultar quita un canal de TV en directo, de la gu\u00eda y de la b\u00fasqueda; tus favoritos y grupos lo conservan.", "hideCh": "Ocultar", "showCh": "Mostrar", "hiddenCh": "Oculto", "renamed": "Con otro nombre", "findChan": "Busca un canal para cambiarle el nombre u ocultarlo", "newName": "Nombre del canal", "was": "antes {name}", "reset": "Nombre del proveedor", "typeMore": "Escribe unas letras del canal.", "noKey": "Escanea el c\u00f3digo de la TV", "noKeyHow": "Abre esta p\u00e1gina con la c\u00e1mara del m\u00f3vil, apuntando al c\u00f3digo de la TV: el c\u00f3digo lleva la clave que protege tu lista en la wifi."},
    ar: {"cardHow": "\u0628\u0637\u0627\u0642\u062a\u0643 \u0647\u0646\u0627. \u0627\u0636\u063a\u0637 \u0645\u0637\u0648\u0644\u064b\u0627 \u0639\u0644\u0649 \u0627\u0644\u0635\u0648\u0631\u0629 \u0644\u062d\u0641\u0638\u0647\u0627 \u0623\u0648 \u0645\u0634\u0627\u0631\u0643\u062a\u0647\u0627.", "cardSave": "\u062d\u0641\u0638 \u0627\u0644\u0635\u0648\u0631\u0629", "adSub": "\u0627\u0644\u0625\u0636\u0627\u0641\u0627\u062a \u0639\u0644\u0649 \u062a\u0644\u0641\u0627\u0632\u0643. \u0627\u0646\u0633\u062e \u0642\u0627\u0626\u0645\u062a\u0647\u0627 \u0644\u0648\u0636\u0639 \u0627\u0644\u0625\u0636\u0627\u0641\u0627\u062a \u0646\u0641\u0633\u0647\u0627 \u0639\u0644\u0649 \u0634\u0627\u0634\u0629 \u0623\u062e\u0631\u0649 \u0641\u064a \u0627\u0644\u0639\u0627\u0626\u0644\u0629\u060c \u0623\u0648 \u0627\u0644\u0635\u0642 \u0642\u0627\u0626\u0645\u0629 \u0623\u062f\u0646\u0627\u0647 \u0644\u062a\u062b\u0628\u064a\u062a \u0625\u0636\u0627\u0641\u0627\u062a\u0647\u0627 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u062a\u0644\u0641\u0627\u0632.", "adNone": "\u0644\u0627 \u0625\u0636\u0627\u0641\u0627\u062a \u0639\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632 \u0628\u0639\u062f.", "adMine": "\u0645\u0639 \u0625\u0639\u062f\u0627\u062f\u0627\u062a\u0643 \ud83d\udd12", "adMineHint": "\u0627\u0644\u0625\u0636\u0627\u0641\u0627\u062a \u0627\u0644\u0645\u0639\u0644\u0651\u0645\u0629 \u0628\u0640 \ud83d\udd12 \u062a\u062d\u0645\u0644 \u0625\u0639\u062f\u0627\u062f\u0627\u062a\u0643 \u0641\u064a \u0631\u0627\u0628\u0637\u0647\u0627\u060c \u0648\u0645\u0646\u0647\u0627 \u0645\u0641\u062a\u0627\u062d debrid: \u0634\u0627\u0631\u0643\u0647\u0627 \u0645\u0639 \u0639\u0627\u0626\u0644\u062a\u0643 \u0641\u0642\u0637.", "adCopy": "\u0646\u0633\u062e \u0627\u0644\u0642\u0627\u0626\u0645\u0629", "adCopied": "\u062a\u0645 \u0627\u0644\u0646\u0633\u062e! \u0627\u0644\u0635\u0642\u0647\u0627 \u0639\u0644\u0649 \u0627\u0644\u0634\u0627\u0634\u0629 \u0627\u0644\u0623\u062e\u0631\u0649: \u062a\u062b\u0628\u064a\u062a \u0625\u0636\u0627\u0641\u0629 \u203a \u0643\u062a\u0627\u0628\u0629 \u0627\u0644\u0631\u0627\u0628\u0637 \u0623\u0648 \u0644\u0635\u0642\u0647\u060c \u0623\u0648 \u0641\u064a \u0647\u0630\u0647 \u0627\u0644\u0635\u0641\u062d\u0629 \u0639\u0644\u0649 \u0647\u0627\u062a\u0641\u0647\u0627.", "adCopyHand": "\u062d\u062f\u0651\u062f \u0627\u0644\u0642\u0627\u0626\u0645\u0629 \u0623\u0639\u0644\u0627\u0647 \u0648\u0627\u0646\u0633\u062e\u0647\u0627.", "adShare": "\u0645\u0634\u0627\u0631\u0643\u0629", "adAdd": "\u062a\u062b\u0628\u064a\u062a \u0625\u0636\u0627\u0641\u0627\u062a", "adAddHint": "\u0627\u0644\u0635\u0642 \u0631\u0648\u0627\u0628\u0637 \u0627\u0644\u0625\u0636\u0627\u0641\u0627\u062a: \u0642\u0627\u0626\u0645\u0629 \u0645\u0646\u0633\u0648\u062e\u0629 \u0645\u0646 \u0634\u0627\u0634\u0629 \u0623\u062e\u0631\u0649\u060c \u0623\u0648 \u0631\u0648\u0627\u0628\u0637 \u0645\u0646 Stremio \u0623\u0648 Nuvio \u0623\u0648 \u0623\u062d\u062f \u0627\u0644\u0645\u0648\u0627\u0642\u0639.", "adSend": "\u062a\u062b\u0628\u064a\u062a\u0647\u0627 \u0639\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632", "adNoLink": "\u0644\u0627 \u064a\u0648\u062c\u062f \u0631\u0627\u0628\u0637 \u0625\u0636\u0627\u0641\u0629 \u0647\u0646\u0627: \u062a\u0646\u062a\u0647\u064a \u0627\u0644\u0631\u0648\u0627\u0628\u0637 \u0628\u0640 /manifest.json \u0623\u0648 \u062a\u0628\u062f\u0623 \u0628\u0640 stremio://.", "adSent": "\u0627\u0646\u0638\u0631 \u0625\u0644\u0649 \u062a\u0644\u0641\u0627\u0632\u0643: APL TV \u064a\u062b\u0628\u0651\u062a \u0627\u0644\u0625\u0636\u0627\u0641\u0627\u062a.", "sub": "\u0623\u062e\u0641\u0650 \u0641\u0626\u0627\u062a\u0643 \u0623\u0648 \u0627\u0646\u0642\u0644\u0647\u0627\u060c \u0648\u0623\u0646\u0634\u0626 \u0645\u062c\u0645\u0648\u0639\u0627\u062a \u0642\u0646\u0648\u0627\u062a\u0643\u060c \u0648\u0631\u062a\u0651\u0628 \u0645\u0641\u0636\u0644\u062a\u0643\u060c \u0648\u0623\u0639\u062f \u062a\u0633\u0645\u064a\u0629 \u0627\u0644\u0642\u0646\u0648\u0627\u062a \u0623\u0648 \u0623\u062e\u0641\u0650\u0647\u0627. \u062b\u0645 \u0623\u0631\u0633\u0644 \u0643\u0644 \u0634\u064a\u0621 \u0625\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632.", "cats": "\u0627\u0644\u0641\u0626\u0627\u062a", "groups": "\u0627\u0644\u0645\u062c\u0645\u0648\u0639\u0627\u062a", "favs": "\u0627\u0644\u0645\u0641\u0636\u0644\u0629", "live": "\u0627\u0644\u062a\u0644\u0641\u0627\u0632", "movies": "\u0627\u0644\u0623\u0641\u0644\u0627\u0645", "series": "\u0627\u0644\u0645\u0633\u0644\u0633\u0644\u0627\u062a", "catsHint": "\u0627\u0644\u0645\u0641\u062a\u0627\u062d \u064a\u062e\u0641\u064a \u0627\u0644\u0641\u0626\u0629 \u0623\u0648 \u064a\u0638\u0647\u0631\u0647\u0627 \u0641\u064a \u0643\u0644 \u0645\u0643\u0627\u0646 \u0639\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632\u061b \u0625\u062e\u0641\u0627\u0621 \u0627\u0644\u0643\u0644 \u0648\u0625\u0638\u0647\u0627\u0631 \u0627\u0644\u0643\u0644 \u064a\u0634\u0645\u0644\u0627\u0646 \u0627\u0644\u0642\u0627\u0626\u0645\u0629 \u0643\u0644\u0647\u0627\u060c \u0623\u0648 \u0645\u0627 \u064a\u062c\u062f\u0647 \u0628\u062d\u062b\u0643 \u0641\u0642\u0637 (\u00abar\u00bb\u060c \u00abadult\u00bb\u2026). \u0627\u0636\u063a\u0637 \u0645\u0637\u0648\u0651\u0644\u064b\u0627 \u0639\u0644\u0649 \u2261 \u0648\u0627\u0633\u062d\u0628 \u0644\u0646\u0642\u0644 \u0641\u0626\u0629\u060c \u0623\u0648 \u0627\u0644\u0645\u0633 \u0627\u0644\u0641\u0626\u0627\u062a \u0644\u062a\u062d\u062f\u064a\u062f\u0647\u0627 \u062b\u0645 \u0627\u0646\u0642\u0644\u0647\u0627 \u0623\u0648 \u0623\u062e\u0641\u0650\u0647\u0627 \u0623\u0648 \u0623\u0638\u0647\u0631\u0647\u0627 \u062f\u0641\u0639\u0629 \u0648\u0627\u062d\u062f\u0629.", "none": "\u0644\u0627 \u0634\u064a\u0621 \u0647\u0646\u0627.", "groupsHint": "\u0642\u0648\u0627\u0626\u0645 \u0627\u0644\u0642\u0646\u0648\u0627\u062a \u0627\u0644\u062e\u0627\u0635\u0629 \u0628\u0643\u060c \u062a\u0638\u0647\u0631 \u0641\u064a \u0627\u0644\u0628\u062b \u0627\u0644\u0645\u0628\u0627\u0634\u0631 \u0648\u0627\u0644\u062f\u0644\u064a\u0644 \u0628\u0639\u062f \u0627\u0644\u0645\u0641\u0636\u0644\u0629. \u0627\u0636\u063a\u0637 \u0645\u0637\u0648\u0651\u0644\u064b\u0627 \u0639\u0644\u0649 \u2261 \u0648\u0627\u0633\u062d\u0628 \u0644\u0646\u0642\u0644 \u0642\u0646\u0627\u0629.", "rename": "\u0625\u0639\u0627\u062f\u0629 \u062a\u0633\u0645\u064a\u0629", "del": "\u062d\u0630\u0641", "addChans": "\u0625\u0636\u0627\u0641\u0629 \u0642\u0646\u0648\u0627\u062a", "newGroup": "\u0645\u062c\u0645\u0648\u0639\u0629 \u062c\u062f\u064a\u062f\u0629", "favsHint": "\u0642\u0646\u0648\u0627\u062a\u0643 \u0627\u0644\u0645\u0641\u0636\u0644\u0629 \u0628\u0627\u0644\u062a\u0631\u062a\u064a\u0628 \u0627\u0644\u0630\u064a \u064a\u0639\u0631\u0636\u0647 \u0627\u0644\u062a\u0644\u0641\u0627\u0632. \u0627\u0636\u063a\u0637 \u0645\u0637\u0648\u0651\u0644\u064b\u0627 \u0639\u0644\u0649 \u2261 \u0648\u0627\u0633\u062d\u0628 \u0644\u0646\u0642\u0644 \u0642\u0646\u0627\u0629.", "noChans": "\u0644\u0627 \u0642\u0646\u0648\u0627\u062a \u0628\u0639\u062f.", "search": "\u0627\u0644\u0628\u062d\u062b \u0639\u0646 \u0642\u0646\u0627\u0629", "done": "\u062a\u0645", "noMatch": "\u0644\u0627 \u0642\u0646\u0627\u0629 \u0628\u0647\u0630\u0627 \u0627\u0644\u0627\u0633\u0645.", "groupName": "\u0627\u0633\u0645 \u0627\u0644\u0645\u062c\u0645\u0648\u0639\u0629", "delGroup": "\u062d\u0630\u0641 \u0627\u0644\u0645\u062c\u0645\u0648\u0639\u0629 \u00ab{name}\u00bb\u061f", "send": "\u0625\u0631\u0633\u0627\u0644 \u0625\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632", "sent": "\u062a\u0645 \u0627\u0644\u0625\u0631\u0633\u0627\u0644!", "sentHow": "\u0627\u0646\u0638\u0631 \u0625\u0644\u0649 \u062a\u0644\u0641\u0627\u0632\u0643: \u062a\u063a\u064a\u064a\u0631\u0627\u062a\u0643 \u0647\u0646\u0627\u0643.", "again": "\u0645\u062a\u0627\u0628\u0639\u0629 \u0627\u0644\u062a\u0639\u062f\u064a\u0644", "expired": "\u0627\u0646\u062a\u0647\u062a \u0635\u0644\u0627\u062d\u064a\u0629 \u0647\u0630\u0627 \u0627\u0644\u0631\u0645\u0632", "expiredHow": "\u0639\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632\u060c \u0627\u0641\u062a\u062d APL TV \u203a \u0627\u0644\u0625\u0639\u062f\u0627\u062f\u0627\u062a \u203a \u0627\u0644\u062a\u0639\u062f\u064a\u0644 \u0645\u0646 \u0647\u0627\u062a\u0641\u0643\u060c \u062b\u0645 \u0627\u0645\u0633\u062d \u0627\u0644\u0631\u0645\u0632 \u0627\u0644\u062c\u062f\u064a\u062f.", "noAnswer": "\u0644\u0645 \u064a\u0633\u062a\u062c\u0628 \u0627\u0644\u062a\u0644\u0641\u0627\u0632. \u0647\u0644 \u0627\u0644\u0647\u0627\u062a\u0641 \u0639\u0644\u0649 \u0634\u0628\u0643\u0629 Wi-Fi \u0646\u0641\u0633\u0647\u0627\u061f", "error": "\u062d\u062f\u062b \u062e\u0637\u0623 \u0645\u0627. \u0627\u0645\u0633\u062d \u0627\u0644\u0631\u0645\u0632 \u0645\u062c\u062f\u062f\u064b\u0627.", "loading": "\u062c\u0627\u0631\u064d \u062a\u062d\u0645\u064a\u0644 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u062a\u0634\u063a\u064a\u0644\u2026", "autoWait": "\u062a\u063a\u064a\u064a\u0631\u0627\u062a \u0628\u0627\u0646\u062a\u0638\u0627\u0631 \u0627\u0644\u0648\u0635\u0648\u0644 \u0625\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632\u2026", "autoSaved": "\u0639\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632 \u0641\u064a {time}", "autoRetry": "\u0627\u0644\u062a\u0644\u0641\u0627\u0632 \u0644\u0627 \u064a\u0633\u062a\u062c\u064a\u0628: \u062a\u063a\u064a\u064a\u0631\u0627\u062a\u0643 \u0645\u062d\u0641\u0648\u0638\u0629 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u0647\u0627\u062a\u0641\u060c \u0648\u062a\u064f\u0639\u0627\u062f \u0627\u0644\u0645\u062d\u0627\u0648\u0644\u0629.", "autoExpired": "\u0627\u0646\u062a\u0647\u062a \u0635\u0644\u0627\u062d\u064a\u0629 \u0647\u0630\u0627 \u0627\u0644\u0631\u0645\u0632. \u062a\u063a\u064a\u064a\u0631\u0627\u062a\u0643 \u0645\u062d\u0641\u0648\u0638\u0629 \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u0647\u0627\u062a\u0641: \u0639\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632\u060c \u0627\u0641\u062a\u062d \u00ab\u0627\u0644\u062a\u0639\u062f\u064a\u0644 \u0645\u0646 \u0647\u0627\u062a\u0641\u0643\u00bb \u0645\u062c\u062f\u062f\u064b\u0627 \u0648\u0627\u0645\u0633\u062d \u0627\u0644\u0631\u0645\u0632 \u0644\u0625\u0631\u0633\u0627\u0644\u0647\u0627.", "draftHas": "\u0627\u0644\u062a\u063a\u064a\u064a\u0631\u0627\u062a \u0627\u0644\u062a\u064a \u0623\u064f\u062c\u0631\u064a\u062a \u0639\u0644\u0649 \u0647\u0630\u0627 \u0627\u0644\u0647\u0627\u062a\u0641 \u0641\u064a {time} \u0644\u0645 \u062a\u0635\u0644 \u0625\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632.", "draftSend": "\u0625\u0631\u0633\u0627\u0644\u0647\u0627", "draftDrop": "\u062a\u062c\u0627\u0647\u0644\u0647\u0627", "allOf": "\u0643\u0644 \u00ab{name}\u00bb \u00b7 {n}", "findCat": "\u0627\u0644\u0628\u062d\u062b \u0639\u0646 \u0641\u0626\u0629", "noCat": "\u0644\u0627 \u0641\u0626\u0629 \u0628\u0647\u0630\u0627 \u0627\u0644\u0627\u0633\u0645.", "sel1": "\u0627\u0644\u0645\u062d\u062f\u062f: 1", "seln": "\u0627\u0644\u0645\u062d\u062f\u062f: {n}", "toTop": "\u0625\u0644\u0649 \u0627\u0644\u0623\u0639\u0644\u0649", "toBottom": "\u0625\u0644\u0649 \u0627\u0644\u0623\u0633\u0641\u0644", "moveAfter": "\u0648\u0636\u0639 \u0628\u0639\u062f\u2026", "placeHint": "\u0627\u0644\u0645\u0633 \u0627\u0644\u0622\u0646 \u0627\u0644\u0641\u0626\u0629 \u0627\u0644\u062a\u064a \u064a\u062c\u0628 \u0623\u0646 \u062a\u0623\u062a\u064a \u0628\u0639\u062f\u0647\u0627.", "cancel": "\u0625\u0644\u063a\u0627\u0621", "hideAll": "\u0625\u062e\u0641\u0627\u0621 \u0627\u0644\u0643\u0644", "showAll": "\u0625\u0638\u0647\u0627\u0631 \u0627\u0644\u0643\u0644", "hideN": "\u0625\u062e\u0641\u0627\u0621 \u0647\u0630\u0647 ({n})", "showN": "\u0625\u0638\u0647\u0627\u0631 \u0647\u0630\u0647 ({n})", "hideSel": "\u0625\u062e\u0641\u0627\u0621", "showSel": "\u0625\u0638\u0647\u0627\u0631", "shownOf": "\u064a\u0638\u0647\u0631 {n} \u0645\u0646 {t} \u0639\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632", "names": "\u0627\u0644\u0642\u0646\u0648\u0627\u062a", "namesHint": "\u0623\u0639\u0637\u0650 \u0627\u0644\u0642\u0646\u0627\u0629 \u0627\u0644\u0627\u0633\u0645 \u0627\u0644\u0630\u064a \u062a\u0631\u064a\u062f\u0647: \u064a\u0639\u0631\u0636\u0647 \u0627\u0644\u062a\u0644\u0641\u0627\u0632 \u0641\u064a \u0643\u0644 \u0645\u0643\u0627\u0646 (\u0627\u0644\u0628\u062b \u0627\u0644\u0645\u0628\u0627\u0634\u0631\u060c \u0627\u0644\u062f\u0644\u064a\u0644\u060c \u0627\u0644\u0628\u062d\u062b\u060c \u0627\u0644\u0645\u062a\u0627\u0628\u0639\u0629) \u0648\u064a\u062d\u062a\u0641\u0638 \u0628\u0647 \u0639\u0646\u062f \u062a\u062d\u062f\u064a\u062b \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u062a\u0634\u063a\u064a\u0644. \u0627\u062a\u0631\u0643\u0647 \u0641\u0627\u0631\u063a\u064b\u0627 \u0644\u0627\u0633\u062a\u0639\u0627\u062f\u0629 \u0627\u0633\u0645 \u0627\u0644\u0645\u0632\u0648\u0651\u062f. \u0627\u0644\u0625\u062e\u0641\u0627\u0621 \u064a\u0632\u064a\u0644 \u0627\u0644\u0642\u0646\u0627\u0629 \u0645\u0646 \u0627\u0644\u0628\u062b \u0627\u0644\u0645\u0628\u0627\u0634\u0631 \u0648\u0627\u0644\u062f\u0644\u064a\u0644 \u0648\u0627\u0644\u0628\u062d\u062b\u061b \u0648\u062a\u0628\u0642\u0649 \u0641\u064a \u0645\u0641\u0636\u0644\u062a\u0643 \u0648\u0645\u062c\u0645\u0648\u0639\u0627\u062a\u0643.", "hideCh": "\u0625\u062e\u0641\u0627\u0621", "showCh": "\u0625\u0638\u0647\u0627\u0631", "hiddenCh": "\u0645\u062e\u0641\u064a\u0629", "renamed": "\u0623\u064f\u0639\u064a\u062f\u062a \u062a\u0633\u0645\u064a\u062a\u0647\u0627", "findChan": "\u0627\u0628\u062d\u062b \u0639\u0646 \u0642\u0646\u0627\u0629 \u0644\u0625\u0639\u0627\u062f\u0629 \u062a\u0633\u0645\u064a\u062a\u0647\u0627 \u0623\u0648 \u0625\u062e\u0641\u0627\u0626\u0647\u0627", "newName": "\u0627\u0633\u0645 \u0627\u0644\u0642\u0646\u0627\u0629", "was": "\u0643\u0627\u0646 {name}", "reset": "\u0627\u0633\u0645 \u0627\u0644\u0645\u0632\u0648\u0651\u062f", "typeMore": "\u0627\u0643\u062a\u0628 \u0628\u0639\u0636 \u0623\u062d\u0631\u0641 \u0627\u0644\u0642\u0646\u0627\u0629.", "noKey": "\u0627\u0645\u0633\u062d \u0627\u0644\u0631\u0645\u0632 \u0639\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632", "noKeyHow": "\u0627\u0641\u062a\u062d \u0647\u0630\u0647 \u0627\u0644\u0635\u0641\u062d\u0629 \u0628\u0643\u0627\u0645\u064a\u0631\u0627 \u0647\u0627\u062a\u0641\u0643 \u0645\u0648\u062c\u0651\u0647\u0629\u064b \u0625\u0644\u0649 \u0627\u0644\u0631\u0645\u0632 \u0639\u0644\u0649 \u0627\u0644\u062a\u0644\u0641\u0627\u0632: \u064a\u062d\u0645\u0644 \u0627\u0644\u0631\u0645\u0632 \u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0627\u0644\u0630\u064a \u064a\u062d\u0645\u064a \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u062a\u0634\u063a\u064a\u0644 \u0639\u0644\u0649 \u0634\u0628\u0643\u0629 Wi-Fi."},
    zh: {"cardHow": "你的卡片在这里。长按图片即可保存或分享。", "cardSave": "保存图片", "adSub": "你电视上的插件。复制它们的列表，即可在家中另一块屏幕上使用相同的插件；也可在下方粘贴列表，把其中的插件添加到这台电视。", "adNone": "电视上还没有插件。", "adMine": "含你的设置 🔒", "adMineHint": "带 🔒 的插件链接中含有你的设置，包括你的 debrid 密钥：请只与家人分享。", "adCopy": "复制列表", "adCopied": "已复制！请在另一块屏幕上粘贴：添加插件 › 输入或粘贴链接，或在该屏幕的手机页面中粘贴。", "adCopyHand": "请选中上方的列表并复制。", "adShare": "分享", "adAdd": "添加插件", "adAddHint": "粘贴要添加的插件链接：从另一块屏幕复制的列表，或来自 Stremio、Nuvio 或网站的链接。", "adSend": "添加到电视", "adNoLink": "这里没有插件链接：它们以 /manifest.json 结尾，或以 stremio:// 开头。", "adSent": "请看电视：APL TV 正在添加插件。", "sub": "隐藏或移动分类，创建频道分组，排列收藏，重命名或隐藏频道。然后全部发送到电视。", "cats": "分类", "groups": "分组", "favs": "收藏", "live": "直播", "movies": "电影", "series": "剧集", "catsHint": "开关可在电视上的所有位置隐藏或显示一个分类；“全部隐藏”和“全部显示”作用于整个列表，或仅作用于搜索结果（“ar”、“adult”…）。按住 ≡ 并拖动可移动一个分类，也可以点按多个分类选中它们，然后一次移动、隐藏或显示。", "none": "这里什么都没有。", "groupsHint": "你自己的频道列表，在“直播”和“节目单”中显示在收藏之后。按住 ≡ 并拖动可移动频道。", "rename": "重命名", "del": "删除", "addChans": "添加频道", "newGroup": "新建分组", "favsHint": "你收藏的频道，顺序与电视上显示的一致。按住 ≡ 并拖动可移动。", "noChans": "还没有频道。", "search": "搜索频道", "done": "完成", "noMatch": "没有此名称的频道。", "groupName": "分组名称", "delGroup": "删除分组“{name}”？", "send": "发送到电视", "sent": "已发送！", "sentHow": "请看电视：你的更改已生效。", "again": "继续编辑", "expired": "此二维码已过期", "expiredHow": "请在电视上打开 APL TV › 设置 › 在手机上编辑，然后扫描新的二维码。", "noAnswer": "电视没有响应。手机是否在同一 Wi-Fi 下？", "error": "出了点问题。请重新扫描二维码。", "loading": "正在加载你的播放列表…", "autoWait": "更改正等待发送到电视…", "autoSaved": "已于 {time} 发送到电视", "autoRetry": "电视没有响应：你的更改保存在此手机上，正在重试。", "autoExpired": "此二维码已过期。你的更改保存在此手机上：请在电视上重新打开“在手机上编辑”，并扫描二维码以发送。", "draftHas": "{time} 在此手机上所做的更改未送达电视。", "draftSend": "发送", "draftDrop": "放弃", "allOf": "“{name}”的全部频道 · {n}", "findCat": "搜索分类", "noCat": "没有此名称的分类。", "sel1": "已选 1 项", "seln": "已选 {n} 项", "toTop": "移到最前", "toBottom": "移到最后", "moveAfter": "放到…之后", "placeHint": "现在请点按它们要排在其后的分类。", "cancel": "取消", "hideAll": "全部隐藏", "showAll": "全部显示", "hideN": "隐藏这 {n} 项", "showN": "显示这 {n} 项", "hideSel": "隐藏", "showSel": "显示", "shownOf": "电视上显示 {n} / {t} 项", "names": "频道", "namesHint": "给频道取你想要的名称：电视会在所有位置显示它（直播、节目单、搜索、继续观看），播放列表更新后也会保留。留空则恢复服务商的名称。“隐藏”会把频道从直播、节目单和搜索中移除；收藏和分组中仍会保留。", "hideCh": "隐藏", "showCh": "显示", "hiddenCh": "已隐藏", "renamed": "已重命名", "findChan": "搜索要重命名或隐藏的频道", "newName": "频道名称", "was": "原名：{name}", "reset": "服务商的名称", "typeMore": "输入频道名称的几个字。", "noKey": "扫描电视上的二维码", "noKeyHow": "请用手机相机对准电视上的二维码打开此页面：二维码中含有在 Wi-Fi 上加密播放列表的密钥。"}
};
var EDIT_CSS = ".r{display:flex;align-items:center;gap:8px;padding:10px 12px;border-top:1px solid rgba(255,255,255,.08)}.card>.r:first-child{border-top:0}" +
    ".r .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.r small{color:rgba(255,255,255,.5);font-size:13px;margin-left:4px}.r.off .n{opacity:.45}" +
    "button.mv{border:0;background:rgba(255,255,255,.1);color:#fff;width:38px;height:34px;border-radius:9px;font-size:14px;flex:none}button.red{color:#ff6961}" +
    "button.sw{border:0;width:51px;height:31px;border-radius:16px;background:rgba(120,120,128,.4);position:relative;flex:none}button.sw i{position:absolute;left:2px;top:2px;width:27px;height:27px;border-radius:14px;background:#fff;transition:left .15s}" +
    "button.sw.on{background:#34c759}button.sw.on i{left:22px}button.sm{border:0;background:rgba(255,255,255,.12);color:#fff;font:600 14px inherit;padding:7px 10px;border-radius:9px;flex:none}" +
    "button.add{display:block;width:100%;border:0;border-top:1px solid rgba(255,255,255,.08);background:none;color:#0a84ff;font:600 16px inherit;padding:13px 14px;text-align:left}" +
    "button.go2{width:100%;border:0;border-radius:14px;background:rgba(255,255,255,.12);color:#fff;font:600 17px inherit;padding:14px;margin:6px 0 14px}.r.head{background:rgba(255,255,255,.05)}" +
    ".bar{position:sticky;bottom:0;padding:16px 0 6px;background:linear-gradient(rgba(0,0,0,0),#000 35%)}.empty{padding:16px;color:rgba(255,255,255,.5);text-align:center}#kinds{margin-top:-8px}" +
    ".ov{position:fixed;left:0;top:0;right:0;bottom:0;background:#0b0d13;overflow:auto;padding:16px 16px 40px;z-index:5}.ovh{display:flex;gap:8px;position:sticky;top:0;background:#0b0d13;padding-bottom:10px;z-index:1}" +
    ".ovh input{flex:1;background:rgba(255,255,255,.1);border-radius:12px;padding:12px 14px}.r.pick .ck{color:#0a84ff;font-size:20px;width:28px;text-align:center;flex:none}.r.pick.on .ck{color:#34c759}" +
    // Arabic: from right to left
    "[dir=rtl] button.sw i{left:auto;right:2px;transition:right .15s}[dir=rtl] button.sw.on i{left:auto;right:22px}[dir=rtl] button.add{text-align:right}[dir=rtl] .r small{margin:0 4px 0 0}[dir=rtl] .hd{margin:0 0 0 -6px}" +
    // dragging (the handle), selecting several categories, searching one
    ".hd{flex:none;width:40px;height:36px;margin-right:-6px;display:flex;align-items:center;justify-content:center;font-size:26px;line-height:1;color:rgba(255,255,255,.5);" +
    "touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;cursor:grab}.card.dragging{overflow:visible}.dragging .r{transition:transform .15s}" +
    ".r.drag{position:relative;z-index:5;transition:none;background:#2a2e38;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.65)}.bar{z-index:6}" +
    ".r .sc{flex:none;width:24px;height:24px;border-radius:12px;border:2px solid rgba(255,255,255,.35);position:relative}" +
    ".r.sel{background:rgba(10,132,255,.2)}.r.sel .sc{background:#0a84ff;border-color:#0a84ff}.r.sel .sc:after{content:'';position:absolute;left:6px;top:2px;width:6px;height:11px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)}" +
    "input.find{display:block;background:rgba(255,255,255,.1);border-radius:12px;padding:12px 14px;margin:0 0 12px;-webkit-appearance:none}" +
    ".selbox{background:#1f232c;border-radius:16px;padding:10px;margin-bottom:10px;box-shadow:0 -4px 24px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.1)}" +
    ".selbar{display:flex;align-items:center;gap:8px}.selbar span{flex:1;font-size:15px;line-height:1.3;color:rgba(255,255,255,.9);padding-left:6px}" +
    ".selacts{display:flex;gap:8px;margin-top:10px}.selacts button{flex:1;padding:12px 4px;background:rgba(255,255,255,.14)}" +
    "@keyframes fl{from{background:rgba(52,199,89,.4)}to{background:rgba(52,199,89,0)}}.r.flash{animation:fl 1.8s ease-out}" +
    ".bulk{display:flex;gap:8px;margin:0 0 8px}.bulk button{flex:1;padding:11px 4px}.cnt{font-size:13px;color:rgba(255,255,255,.5);margin:0 0 10px 4px}" +
    ".placing .r{box-shadow:inset 3px 0 0 #0a84ff}.placing .r.sel{opacity:.45;box-shadow:none}.placing .sw,.placing .hd{pointer-events:none;opacity:.35}" +
    "textarea.ta{display:block;width:100%;background:rgba(255,255,255,.1);color:#fff;border:0;border-radius:12px;padding:12px 14px;margin:0 0 10px;font:14px/1.45 ui-monospace,Menlo,Consolas,monospace;resize:vertical;-webkit-appearance:none;outline:0}" +
    "label.adh{padding:22px 4px 6px}" +
    ".r .n2{overflow:hidden;text-overflow:ellipsis}.r .n2 small{display:block;margin:2px 0 0;overflow:hidden;text-overflow:ellipsis}";
function editScript() {
    var D = null, sealed = false, tab = "cats", kind = "live", picker = null, byId = {}, filter = "", placing = false, drag = null, nameQ = "", withMine = false;
    var app = document.getElementById("app");
    function $(id) { return document.getElementById(id); }
    function h(v) { return String(v === null || v === undefined ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; }); }
    function fold(v) { v = String(v || "").toLowerCase(); return v.normalize ? v.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : v; }
    function seg(id, items, cur) { return "<div class=seg id=" + id + ">" + items.map(function (it) { return "<button type=button data-v='" + it[0] + "' class='" + (it[0] === cur ? "on" : "") + "'>" + h(it[1]) + "</button>"; }).join("") + "</div>"; }
    function listOf(l) { return l === "f" ? D.favs : D.groups[+l.slice(1)].ids; }
    function cats() { return D.kinds[kind] || []; }
    function selCount() { var n = 0; cats().forEach(function (c) { if (c.sel) n++; }); return n; }
    function chanRows(ids, l) {
        if (!ids.length) return "<div class=empty>" + h(L.noChans) + "</div>";
        return ids.map(function (id, i) {
            var c = byId[id];
            return "<div class=r data-row=" + i + "><span class=n>" + h(c ? c[1] : id) + (c && c[2] ? " <small>" + h(c[2]) + "</small>" : "") + "</span>" +
                "<button class='mv red' data-a=cdel data-l=" + l + " data-i=" + i + ">\u2715</button><span class=hd>\u2261</span></div>";
        }).join("");
    }
    function draw() {
        if (D.addons) { drawAddons(); return; }
        var html = "<h1>APL <span>TV</span></h1><p class=sub>" + h(L.sub) + "</p>" + (offer ? "<div class=draft><p>" + h(L.draftHas.replace("{time}", hhmm(offer.at))) + "</p><button class=sm data-a=dsend>" + h(L.draftSend) + "</button><button class=sm data-a=ddrop>" + h(L.draftDrop) + "</button></div>" : "") + seg("tabs", [["cats", L.cats], ["groups", L.groups], ["favs", L.favs], ["names", L.names]], tab);
        if (tab === "cats") {
            html += seg("kinds", [["live", L.live], ["movies", L.movies], ["series", L.series]], kind) + "<p class=hint>" + h(L.catsHint) + "</p>";
            if (cats().length > 8) html += "<input class=find id=find type=search placeholder='" + h(L.findCat) + "' value='" + h(filter) + "' autocomplete=off autocorrect=off autocapitalize=off>";
            html += "<div class=bulk id=bulk></div><div class=cnt id=cnt></div><div class=card id=cats data-list=cats></div>";
        } else if (tab === "groups") {
            html += "<p class=hint>" + h(L.groupsHint) + "</p>";
            D.groups.forEach(function (g, gi) {
                html += "<div class=card data-list=g" + gi + "><div class='r head'><span class=n>" + h(g.name) + " <small>" + g.ids.length + "</small></span>" +
                    "<button class=sm data-a=gren data-g=" + gi + ">" + h(L.rename) + "</button><button class='sm red' data-a=gdel data-g=" + gi + ">" + h(L.del) + "</button></div>" +
                    chanRows(g.ids, "g" + gi) + "<button class=add data-a=gadd data-g=" + gi + ">+ " + h(L.addChans) + "</button></div>";
            });
            html += "<button class=go2 data-a=gnew>+ " + h(L.newGroup) + "</button>";
        } else if (tab === "names") {
            // your names: the ones renamed first, then a search for the one to rename (issue #6)
            html += "<p class=hint>" + h(L.namesHint) + "</p>";
            var ren = Object.keys(D.names).filter(function (id) { return byId[id]; });
            if (ren.length) html += "<p class=cnt>" + h(L.renamed) + "</p><div class=card>" + ren.map(function (id) {
                return "<div class=r><span class='n n2'>" + h(D.names[id]) + " <small>" + h(L.was.replace("{name}", byId[id][3] || byId[id][1])) + "</small></span>" +
                    "<button class=sm data-a=nren data-id='" + h(id) + "'>" + h(L.rename) + "</button><button class='mv red' data-a=nreset data-id='" + h(id) + "'>\u2715</button></div>";
            }).join("") + "</div>";
            var hid = Object.keys(D.hid).filter(function (id) { return byId[id]; });
            if (hid.length) html += "<p class=cnt>" + h(L.hiddenCh) + "</p><div class=card>" + hid.map(function (id) {
                return "<div class='r off'><span class='n n2'>" + h(D.names[id] || byId[id][1]) + " <small>" + h(byId[id][2]) + "</small></span>" +
                    "<button class=sm data-a=nshow data-id='" + h(id) + "'>" + h(L.showCh) + "</button></div>";
            }).join("") + "</div>";
            html += "<input class=find id=nfind type=search placeholder='" + h(L.findChan) + "' value='" + h(nameQ) + "' autocomplete=off autocorrect=off autocapitalize=off><div id=nres></div>";
        } else {
            html += "<p class=hint>" + h(L.favsHint) + "</p><div class=card data-list=f>" + chanRows(D.favs, "f") + "<button class=add data-a=fadd>+ " + h(L.addChans) + "</button></div>";
        }
        html += "<div class=bar id=bar></div>";
        app.innerHTML = html;
        if (tab === "cats") { drawCats(); var f = $("find"); if (f) f.oninput = function () { filter = this.value; drawCats(); }; }
        if (tab === "names") { drawNames(); var nf = $("nfind"); if (nf) nf.oninput = function () { nameQ = this.value; drawNames(); }; }
        drawBar();
    }
    /* The channels found for a name (two letters at least): each with Rename */
    function drawNames() {
        var box = $("nres"), q = fold(nameQ).trim(), all = D.chans || [], out = [];
        if (!box) return;
        if (q.length < 2) { box.innerHTML = "<div class=empty>" + h(L.typeMore) + "</div>"; return; }
        for (var i = 0; i < all.length && out.length < 80; i++) if (fold(all[i][1] + " " + (all[i][3] || "")).indexOf(q) >= 0) out.push(all[i]);
        box.innerHTML = out.length ? "<div class=card>" + out.map(function (c) {
            var mine = D.names[c[0]], off = !!D.hid[c[0]];
            return "<div class='r" + (off ? " off" : "") + "'><span class='n n2'>" + h(mine || c[1]) + " <small>" + h(mine ? L.was.replace("{name}", c[3] || c[1]) : c[2]) + "</small></span>" +
                "<button class=sm data-a=nren data-id='" + h(c[0]) + "'>" + h(L.rename) + "</button>" +
                "<button class=sm data-a=" + (off ? "nshow" : "nhide") + " data-id='" + h(c[0]) + "'>" + h(off ? L.showCh : L.hideCh) + "</button></div>";
        }).join("") + "</div>" : "<div class=empty>" + h(L.noMatch) + "</div>";
    }
    /* The categories of one kind: tap to select (several at once), the switch hides, the handle drags (not while searching) */
    function drawCats() {
        var box = $("cats"), list = cats(), q = fold(filter).trim(), out = "", shown = 0;
        if (!box) return;
        list.forEach(function (c, i) {
            if (q && fold(c.name).indexOf(q) < 0) return;
            shown++;
            out += "<div class='r" + (c.off ? " off" : "") + (c.sel ? " sel" : "") + (c.flash ? " flash" : "") + "' data-row=" + i + ">" +
                "<span class=sc data-a=sel data-i=" + i + "></span><span class=n data-a=sel data-i=" + i + ">" + h(c.name) + " <small>" + h(c.count) + "</small></span>" +
                "<button class='sw" + (c.off ? "" : " on") + "' data-a=sw data-i=" + i + "><i></i></button>" + (q ? "" : "<span class=hd>\u2261</span>") + "</div>";
        });
        box.innerHTML = shown ? out : "<div class=empty>" + h(list.length ? L.noCat : L.none) + "</div>";
        // hide or show the whole list, or what the search finds
        var bulk = $("bulk"), cnt = $("cnt"), on = 0;
        list.forEach(function (c) { if (!c.off) on++; });
        if (bulk) bulk.innerHTML = list.length ? "<button class=sm data-a=hideall>" + h(q ? L.hideN.replace("{n}", shown) : L.hideAll) + "</button><button class=sm data-a=showall>" + h(q ? L.showN.replace("{n}", shown) : L.showAll) + "</button>" : "";
        if (cnt) cnt.textContent = list.length ? L.shownOf.replace("{n}", on).replace("{t}", list.length) : "";
        box.className = "card" + (placing ? " placing" : "");
    }
    function drawBar() {
        var b = $("bar"), n = tab === "cats" ? selCount() : 0, top = "";
        if (!b) return;
        if (!n) placing = false;
        if (placing) top = "<div class=selbox><div class=selbar><span>" + h(L.placeHint) + "</span><button class=sm data-a=pcancel>" + h(L.cancel) + "</button></div></div>";
        else if (n) top = "<div class=selbox><div class=selbar><span>" + h((n === 1 ? L.sel1 : L.seln).replace("{n}", n)) + "</span><button class=sm data-a=sclear>" + h(L.cancel) + "</button></div>" +
            "<div class=selacts><button class=sm data-a=stop>\u2191 " + h(L.toTop) + "</button><button class=sm data-a=sbottom>\u2193 " + h(L.toBottom) + "</button><button class=sm data-a=splace>" + h(L.moveAfter) + "</button></div>" +
            "<div class=selacts><button class=sm data-a=shide>" + h(L.hideSel) + "</button><button class=sm data-a=sshow>" + h(L.showSel) + "</button></div></div>";
        b.innerHTML = top + "<button class=go id=send data-a=send>" + h(L.send) + "</button><div class=msg id=msg></div><div class=auto id=auto>" + h(autoMsg) + "</div>";
    }
    /* The selected categories, in their order: to the top, to the bottom, or right after another one */
    function moveSel(where, after) {
        var list = cats(), picked = [], rest = [];
        list.forEach(function (c) { (c.sel ? picked : rest).push(c); });
        if (!picked.length) return;
        var k = where === "top" ? 0 : where === "bottom" ? rest.length : rest.indexOf(list[after]) + 1;
        picked.forEach(function (c) { c.sel = false; c.flash = true; });
        D.kinds[kind] = rest.slice(0, k).concat(picked, rest.slice(k));
    }
    /* What just moved flashes green, and comes into view if it is not */
    function showMoved() {
        var el = app.querySelector(".r.flash");
        if (el) {
            var r = el.getBoundingClientRect();
            if (r.top < 70 || r.bottom > window.innerHeight - 170) { try { el.scrollIntoView({ block: "center" }); } catch (x) { el.scrollIntoView(); } }
        }
        if (D.kinds[kind]) D.kinds[kind].forEach(function (c) { c.flash = false; });
    }

    /* ---- dragging a row by its handle (categories, a group's channels, favorites). The page scrolls by itself near
       the top and the bottom of the screen, so a category can go from the end of a long list to its start in one go. ---- */
    function scrollY() { return window.pageYOffset || document.documentElement.scrollTop || 0; }
    function point(e) { var t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]); return t || e; }
    function dragStart(e) {
        if (drag || picker || placing) return;
        var hd = e.target && e.target.closest ? e.target.closest(".hd") : null;
        if (!hd) return;
        var row = hd.parentNode, box = row.parentNode, rows = [].slice.call(box.querySelectorAll(".r[data-row]")), s = scrollY();
        if (rows.length < 2 || !box.getAttribute("data-list")) return;
        if (e.cancelable) e.preventDefault();
        drag = { box: box, key: box.getAttribute("data-list"), row: row, rows: rows, from: rows.indexOf(row), y0: point(e).clientY, s0: s, h: row.offsetHeight,
            mids: rows.map(function (r) { var b = r.getBoundingClientRect(); return b.top + s + b.height / 2; }) };
        drag.to = drag.from; drag.y = drag.y0;
        box.className += " dragging"; row.className += " drag";
        drag.raf = requestAnimationFrame(tick);
    }
    function place() {
        var d = drag, dy = d.y - d.y0 + scrollY() - d.s0, center = d.mids[d.from] + dy, to = 0, i;
        d.row.style.transform = "translateY(" + dy + "px)";
        for (i = 0; i < d.mids.length; i++) if (i !== d.from && d.mids[i] < center) to++;
        if (to === d.to) return;
        d.to = to;
        for (i = 0; i < d.rows.length; i++) {
            if (i === d.from) continue;
            var sh = d.from < to && i > d.from && i <= to ? -d.h : d.from > to && i >= to && i < d.from ? d.h : 0;
            d.rows[i].style.transform = sh ? "translateY(" + sh + "px)" : "";
        }
    }
    // only once the finger goes toward an edge: a row taken near the bottom does not run away by itself
    function tick() {
        if (!drag) return;
        var y = drag.y, bar = $("bar"), low = (bar ? bar.getBoundingClientRect().top : window.innerHeight - 100) - 30, v = 0;
        if (y < 90 && y < drag.y0 - 8) v = -Math.min(32, Math.ceil((90 - y) / 3));
        else if (y > low && y > drag.y0 + 8) v = Math.min(32, Math.ceil((y - low) / 3));
        if (v) { window.scrollBy(0, v); place(); }
        drag.raf = requestAnimationFrame(tick);
    }
    function dragMove(e) { if (!drag) return; if (e.cancelable) e.preventDefault(); drag.y = point(e).clientY; place(); }
    function dragEnd() {
        if (!drag) return;
        var d = drag, list = d.key === "cats" ? cats() : listOf(d.key);
        drag = null;
        cancelAnimationFrame(d.raf);
        if (d.to !== d.from && d.from >= 0) { var it = list.splice(d.from, 1)[0]; list.splice(d.to, 0, it); if (it && typeof it === "object") it.flash = true; }
        draw();
        showMoved();
    }
    if (window.PointerEvent) {
        document.addEventListener("pointerdown", function (e) { if (!e.button) dragStart(e); });
        document.addEventListener("pointermove", dragMove);
        document.addEventListener("pointerup", dragEnd);
        document.addEventListener("pointercancel", dragEnd);
        // a finger on a handle never scrolls the page (older iPhones ignore touch-action)
        document.addEventListener("touchstart", function (e) { if (e.target && e.target.closest && e.target.closest(".hd")) e.preventDefault(); }, { passive: false });
        document.addEventListener("touchmove", function (e) { if (drag) e.preventDefault(); }, { passive: false });
    } else {
        document.addEventListener("touchstart", dragStart, { passive: false });
        document.addEventListener("touchmove", dragMove, { passive: false });
        document.addEventListener("touchend", dragEnd);
        document.addEventListener("touchcancel", dragEnd);
    }

    // (2.4) a whole category at once: its name typed, then "All of" it (as OK held on a category on the TV)
    function catChans(name) { return (D.chans || []).filter(function (c) { return c[2] === name && c[4] !== "a"; }).map(function (c) { return c[0]; }); }
    function drawPicker() {
        var q = fold(picker.q).trim(), list = listOf(picker.target), out = [], all = D.chans || [], cs = [], seen = {};
        // the channels kept under another playlist's number (found by their name on the TV) are not offered twice
        for (var i = 0; i < all.length && out.length < 150; i++) if (all[i][4] !== "a" && (!q || fold(all[i][1]).indexOf(q) >= 0)) out.push(all[i]);
        for (var j = 0; q.length > 1 && j < all.length && cs.length < 8; j++) { var cn = all[j][2]; if (cn && !seen[cn] && all[j][4] !== "a" && fold(cn).indexOf(q) >= 0) { seen[cn] = 1; cs.push(cn); } }
        var cats0 = cs.map(function (n) {
            var ids = catChans(n), missing = ids.filter(function (id) { return list.indexOf(id) < 0; }).length;
            return "<div class='r pick" + (missing ? "" : " on") + "' data-a=pcat data-v='" + h(n) + "'><span class=n>" + h(L.allOf.replace("{name}", n).replace("{n}", ids.length)) + "</span><span class=ck>" + (missing ? "+" : "\u2713") + "</span></div>";
        }).join("");
        $("res").innerHTML = (cats0 ? "<div class=card>" + cats0 + "</div>" : "") + (out.length ? "" : "<div class=empty>" + h(L.noMatch) + "</div>") + "<div class=card>" + out.map(function (c) {
            var on = list.indexOf(c[0]) >= 0;
            return "<div class='r pick" + (on ? " on" : "") + "' data-id='" + h(c[0]) + "'><span class=n>" + h(c[1]) + " <small>" + h(c[2]) + "</small></span><span class=ck>" + (on ? "\u2713" : "+") + "</span></div>";
        }).join("") + "</div>";
    }
    function openPicker(target) {
        picker = { target: target, q: "" };
        var ov = document.createElement("div");
        ov.className = "ov"; ov.id = "ov";
        ov.innerHTML = "<div class=ovh><input id=q placeholder='" + h(L.search) + "' autocomplete=off autocorrect=off><button class=sm id=ovx data-a=pdone>" + h(L.done) + "</button></div><div id=res></div>";
        document.body.appendChild(ov);
        $("q").oninput = function () { picker.q = this.value; drawPicker(); };
        drawPicker();
        $("q").focus();
    }
    function closePicker() { var ov = $("ov"); if (ov) ov.parentNode.removeChild(ov); picker = null; draw(); }
    /* (2.0, n°30) The addons of the screen: their list to copy (another screen of the family), a list to send to it.
       The addons set up with your debrid key carry it in their link: left out of the list unless you say so. */
    function addonsText() {
        return D.addons.filter(function (a) { return withMine || !a.mine; }).map(function (a) { return a.n + ": " + a.u; }).join("\n");
    }
    function drawAddons() {
        var any = D.addons.some(function (a) { return a.mine; });
        var html = "<h1>APL <span>TV</span></h1><p class=sub>" + h(L.adSub) + "</p><div class=card>" + (D.addons.length ? D.addons.map(function (a) {
            return "<div class='r" + (a.mine && !withMine ? " off" : "") + "'><span class='n n2'>" + h(a.n) + (a.mine ? " \uD83D\uDD12" : "") +
                "<small>" + h(String(a.u).replace(/^https?:\/\/([^\/]+).*$/i, "$1")) + "</small></span></div>";
        }).join("") : "<div class=empty>" + h(L.adNone) + "</div>") + "</div>";
        if (any) html += "<div class=card><div class=r><span class=n>" + h(L.adMine) + "</span><button type=button class='sw" + (withMine ? " on" : "") + "' data-a=admine><i></i></button></div></div>" +
            "<p class=hint>" + h(L.adMineHint) + "</p>";
        if (D.addons.length) html += "<textarea class=ta id=adout rows=5 autocapitalize=off autocorrect=off spellcheck=false>" + h(addonsText()) + "</textarea>" +
            "<div class=bulk><button type=button class=sm data-a=adcopy>" + h(L.adCopy) + "</button>" + (navigator.share ? "<button type=button class=sm data-a=adshare>" + h(L.adShare) + "</button>" : "") + "</div>" +
            "<div class=msg id=admsg></div>";
        html += "<label class=adh>" + h(L.adAdd) + "</label><p class=hint>" + h(L.adAddHint) + "</p>" +
            "<textarea class=ta id=adin rows=5 autocapitalize=off autocorrect=off spellcheck=false placeholder='https://\u2026/manifest.json'></textarea>" +
            "<div class=bar><button type=button class=go id=send data-a=adsend>" + h(L.adSend) + "</button><div class=msg id=msg></div></div>";
        app.innerHTML = html;
    }
    function copyAddons() {
        var ta = $("adout"), t = ta.value;
        function ok() { $("admsg").textContent = L.adCopied; }
        function byHand() {
            var done = false;
            try { ta.focus(); ta.select(); ta.setSelectionRange(0, t.length); done = document.execCommand("copy"); } catch (e) {}
            if (done) { ta.blur(); ok(); } else $("admsg").textContent = L.adCopyHand;
        }
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(ok, byHand); else byHand();
    }
    function shareAddons() { try { navigator.share({ title: "APL TV", text: $("adout").value }).catch(function () {}); } catch (e) {} }
    function sendAddons() {
        var urls = [];
        $("adin").value.replace(/(stremio:\/\/|https?:\/\/)/gi, " $1").split(/[\s,;]+/).forEach(function (p) {
            p = p.replace(/^[(<"']+|[)>"'.]+$/g, "");
            if (/^(stremio:\/\/\S+|https?:\/\/\S+\/manifest\.json(\?\S*)?)$/i.test(p) && urls.indexOf(p) < 0) urls.push(p);
        });
        if (!urls.length) { $("msg").textContent = L.adNoLink; return; }
        var data = { addons: urls.slice(0, 60) };
        var b = { k: K, data: sealed ? { box: B.seal(KEY, "edit-save", JSON.stringify(data)) } : data };
        $("send").disabled = true; $("msg").textContent = "";
        var x = new XMLHttpRequest();
        x.open("POST", "/edit/save");
        x.setRequestHeader("Content-Type", "application/json");
        x.onload = function () {
            if (x.status === 200) app.innerHTML = "<div class=done><div class=big>\u2713</div><h2>" + h(L.sent) + "</h2><p>" + h(L.adSent) + "</p><br><button class=go2 data-a=again>" + h(L.again) + "</button></div>";
            else { $("send").disabled = false; $("msg").textContent = x.status === 403 ? L.expired : L.noAnswer; }
        };
        x.onerror = function () { $("send").disabled = false; $("msg").textContent = L.noAnswer; };
        x.send(JSON.stringify(b));
    }
    function stateNow() {
        var d = { kinds: {}, groups: D.groups, favs: D.favs, names: D.names, hidden: Object.keys(D.hid) };
        Object.keys(D.kinds).forEach(function (k) { d.kinds[k] = D.kinds[k].map(function (c) { return { key: c.key, off: !!c.off }; }); });
        return d;
    }
    // locked with the QR code's key, as the playlist came; done(status): 0 when the TV did not answer
    function post(data, auto, done) {
        var b = { k: K, auto: auto ? 1 : 0, data: sealed ? { box: B.seal(KEY, "edit-save", JSON.stringify(data)) } : data };
        var x = new XMLHttpRequest();
        x.open("POST", "/edit/save");
        x.setRequestHeader("Content-Type", "application/json");
        x.timeout = 20000;
        x.onload = function () { done(x.status); };
        x.onerror = x.ontimeout = function () { done(0); };
        x.send(JSON.stringify(b));
    }
    function send() {
        var s = JSON.stringify(stateNow());
        $("send").disabled = true; $("msg").textContent = "";
        post(JSON.parse(s), false, function (st) {
            if (st === 200) { lastSent = s; keepDraft(s, true); app.innerHTML = "<div class=done><div class=big>\u2713</div><h2>" + h(L.sent) + "</h2><p>" + h(L.sentHow) + "</p><br><button class=go2 data-a=again>" + h(L.again) + "</button></div>"; }
            else { if ($("send")) $("send").disabled = false; if ($("msg")) $("msg").textContent = st === 403 ? L.autoExpired : L.noAnswer; if (st === 403) autoOff = true; }
        });
    }
    /* (2.4, a mail of 17/12) Sent as you go: the code expired while a long list was being arranged, and all of it was
       lost. Each change goes to the TV a few seconds after the last one, and stays on this phone until the TV has it:
       a page opened with a new code offers to send it again. */
    var DRAFT = "apltvEditDraft", lastSent = "", lastSeen = "", changedAt = 0, sending = false, autoOff = false, autoMsg = "", offer = null;
    function hhmm(t) { var d = t ? new Date(t) : new Date(); return (d.getHours() < 10 ? "0" : "") + d.getHours() + ":" + (d.getMinutes() < 10 ? "0" : "") + d.getMinutes(); }
    function readDraft() { try { return JSON.parse(localStorage.getItem(DRAFT) || "null"); } catch (e) { return null; } }
    function keepDraft(s, sent) { try { localStorage.setItem(DRAFT, JSON.stringify({ at: Date.now(), data: s, sent: !!sent })); } catch (e) {} }
    function setAuto(t) { autoMsg = t; var a = $("auto"); if (a) a.textContent = t; }
    function autoTick() {
        if (!D || D.addons || autoOff) return;
        var s = JSON.stringify(stateNow());
        if (s !== lastSeen) { lastSeen = s; changedAt = Date.now(); if (s !== lastSent) { keepDraft(s, false); setAuto(L.autoWait); } return; }
        if (s === lastSent || sending || Date.now() - changedAt < 2500) return;
        sending = true;
        post(JSON.parse(s), true, function (st) {
            sending = false;
            if (st === 200) { lastSent = s; keepDraft(s, true); setAuto(L.autoSaved.replace("{time}", hhmm())); }
            else if (st === 403) { autoOff = true; setAuto(L.autoExpired); }
            else { changedAt = Date.now() + 5000; setAuto(L.autoRetry); }
        });
    }
    // a draft of another time put back on this page (the categories it knows in its order, the rest after)
    function takeDraft(d) {
        if (!d) return;
        if (Array.isArray(d.groups)) D.groups = d.groups;
        if (Array.isArray(d.favs)) D.favs = d.favs;
        if (d.names && typeof d.names === "object") D.names = d.names;
        if (Array.isArray(d.hidden)) { D.hid = {}; d.hidden.forEach(function (id) { D.hid[id] = 1; }); }
        Object.keys(d.kinds || {}).forEach(function (k) {
            if (!D.kinds[k]) return;
            var by = {}, out = [];
            D.kinds[k].forEach(function (c) { by[c.key] = c; });
            d.kinds[k].forEach(function (x) { var c = by[x.key]; if (c) { c.off = !!x.off; out.push(c); delete by[x.key]; } });
            D.kinds[k].forEach(function (c) { if (by[c.key]) out.push(c); });
            D.kinds[k] = out;
        });
    }
    document.addEventListener("click", function (e) {
        var t = e.target;
        while (t && t.nodeType === 1 && !(t.getAttribute("data-a") || t.getAttribute("data-v") || t.getAttribute("data-id"))) t = t.parentNode;
        var found = !!(t && t.nodeType === 1);
        var a = found ? t.getAttribute("data-a") : null, v = found ? t.getAttribute("data-v") : null, id = found ? t.getAttribute("data-id") : null,
            i = found ? +t.getAttribute("data-i") : -1, g = found ? +t.getAttribute("data-g") : -1, l = found ? t.getAttribute("data-l") : null;
        if (picker) {
            if (a === "pdone") { closePicker(); return; }
            if (a === "pcat" && v !== null) {
                var pl0 = listOf(picker.target), ids0 = catChans(v), miss0 = ids0.filter(function (x) { return pl0.indexOf(x) < 0; });
                if (miss0.length) miss0.forEach(function (x) { pl0.push(x); });
                else ids0.forEach(function (x) { var k0 = pl0.indexOf(x); if (k0 >= 0) pl0.splice(k0, 1); });
                drawPicker(); return;
            }
            if (id !== null) { var pl = listOf(picker.target), k = pl.indexOf(id); if (k >= 0) pl.splice(k, 1); else pl.push(id); drawPicker(); }
            return;
        }
        if (D && D.addons) {
            if (a === "admine") { withMine = !withMine; drawAddons(); }
            else if (a === "adcopy") copyAddons();
            else if (a === "adshare") shareAddons();
            else if (a === "adsend") sendAddons();
            else if (a === "again") drawAddons();
            return;
        }
        // "Put after...": the category tapped now is the one the selection goes after
        if (placing && tab === "cats") {
            if (a === "pcancel") { placing = false; drawCats(); drawBar(); return; }
            var r = e.target;
            while (r && r.nodeType === 1 && r.getAttribute("data-row") === null) r = r.parentNode;
            if (r && r.nodeType === 1 && r.parentNode && r.parentNode.id === "cats") {
                var at = +r.getAttribute("data-row"), c = cats()[at];
                if (!c || c.sel) return;
                moveSel("after", at); placing = false; filter = ""; draw(); showMoved();
                return;
            }
            if (!v && a !== "send") return;
            placing = false;
        }
        if (!found) return;
        if (v) { if (t.parentNode.id === "tabs") tab = v; else { kind = v; filter = ""; } draw(); return; }
        var cs = cats();
        if (a === "sel") { if (cs[i]) cs[i].sel = !cs[i].sel; drawCats(); drawBar(); return; }
        if (a === "sw") { if (cs[i]) cs[i].off = !cs[i].off; drawCats(); return; }
        if (a === "hideall" || a === "showall") {
            var fq = fold(filter).trim();
            cs.forEach(function (x) { if (!fq || fold(x.name).indexOf(fq) >= 0) x.off = a === "hideall"; });
            drawCats(); return;
        }
        if (a === "shide" || a === "sshow") { cs.forEach(function (x) { if (x.sel) { x.off = a === "shide"; x.sel = false; } }); drawCats(); drawBar(); return; }
        if (a === "stop" || a === "sbottom") { moveSel(a === "stop" ? "top" : "bottom"); filter = ""; draw(); showMoved(); return; }
        if (a === "splace") { placing = true; drawCats(); drawBar(); return; }
        if (a === "sclear") { cs.forEach(function (x) { x.sel = false; }); drawCats(); drawBar(); return; }
        if (a === "cdel") listOf(l).splice(i, 1);
        else if (a === "gnew") { var nm = prompt(L.groupName, ""); if (nm && nm.trim()) D.groups.push({ id: "", name: nm.trim().slice(0, 40), ids: [] }); }
        else if (a === "gren") { var nn = prompt(L.groupName, D.groups[g].name); if (nn && nn.trim()) D.groups[g].name = nn.trim().slice(0, 40); }
        else if (a === "gdel") { if (confirm(L.delGroup.replace("{name}", D.groups[g].name))) D.groups.splice(g, 1); }
        else if (a === "gadd") { openPicker("g" + g); return; }
        else if (a === "nren" && id !== null) {
            var c0 = byId[id], nv = prompt(L.newName, D.names[id] || (c0 ? c0[3] || c0[1] : ""));
            if (nv === null) return;
            nv = nv.replace(/\s+/g, " ").trim().slice(0, 60);
            // the provider's own name typed back, or nothing: no name of yours
            if (!nv || (c0 && nv === (c0[3] || c0[1]))) delete D.names[id]; else D.names[id] = nv;
        }
        else if (a === "nreset" && id !== null) delete D.names[id];
        else if (a === "nhide" && id !== null) D.hid[id] = 1;
        else if (a === "nshow" && id !== null) delete D.hid[id];
        else if (a === "fadd") { openPicker("f"); return; }
        else if (a === "send") { send(); return; }
        else if (a === "dsend") { try { takeDraft(JSON.parse(offer.data)); } catch (er) {} offer = null; }
        else if (a === "ddrop") { offer = null; keepDraft(lastSent, true); }
        else if (a !== "again") return;
        draw();
    });
    app.innerHTML = "<div class=done><p>" + h(L.loading) + "</p></div>";
    var x = new XMLHttpRequest();
    x.open("GET", "/edit/data?k=" + encodeURIComponent(K));
    x.onload = function () {
        if (x.status !== 200) { app.innerHTML = "<div class=done><div class=big>\u231B</div><h2>" + h(L.expired) + "</h2><p>" + h(L.expiredHow) + "</p></div>"; return; }
        try { D = JSON.parse(x.responseText); } catch (er) { D = null; }
        // the playlist comes locked with the key in this page's address after "#" (an app before 2.0: as it is)
        if (D && typeof D.box === "string") {
            var t = B.isKey(KEY) ? B.open(KEY, "edit-data", D.box) : null;
            if (t === null) { app.innerHTML = "<div class=done><div class=big>\uD83D\uDCF7</div><h2>" + h(L.noKey) + "</h2><p>" + h(L.noKeyHow) + "</p></div>"; return; }
            try { D = JSON.parse(t); } catch (er) { D = null; }
            sealed = true;
        }
        // (2.5) a picture for this phone (the Cinema Passport's card, js/passport.js)
        if (D && /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(D.card || "")) {
            app.innerHTML = "<h1>APL <span>TV</span></h1><p class=sub>" + h(L.cardHow) + "</p><img alt='' style='display:block;width:100%;border-radius:18px' src='" + D.card + "'>" +
                "<p style='margin-top:20px'><a style='display:block;padding:16px;border-radius:14px;background:#fff;color:#000;font-weight:600;font-size:18px;text-align:center;text-decoration:none' download='apl-tv.jpg' href='" + D.card + "'>" + h(L.cardSave) + "</a></p>";
            return;
        }
        if (!D || (!D.kinds && !Array.isArray(D.addons))) { app.textContent = L.error; return; }
        D.groups = D.groups || []; D.favs = D.favs || []; D.names = D.names && typeof D.names === "object" ? D.names : {};
        D.hid = {}; (Array.isArray(D.hidden) ? D.hidden : []).forEach(function (id) { D.hid[id] = 1; });
        (D.chans || []).forEach(function (c) { byId[c[0]] = c; });
        if (!D.addons) {
            lastSent = lastSeen = JSON.stringify(stateNow());
            var dr = readDraft();
            if (dr && !dr.sent && typeof dr.data === "string" && dr.data !== lastSent) offer = dr;
            setInterval(autoTick, 1000);
        }
        draw();
    };
    x.onerror = function () { app.textContent = L.noAnswer; };
    x.send();
}
/* ---------- the video summaries' player (Sports): YouTube's own embedded player, on a page of this service ----------
   YouTube's player refuses a page without an address (the app's own, file://: "error 153"), so the app shows this
   page in a frame: http://127.0.0.1:8765/yt?v=ID. The app drives it with messages (play/pause, ±10 s, stop) and
   hears back the time, the length and what goes wrong. The same page for Android (written into the .apk). */
function ytPage() {
    return "<!doctype html><html><head><meta charset=utf-8><meta name=referrer content=strict-origin-when-cross-origin>" +
        "<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#p{position:fixed;left:0;top:0;width:100%;height:100%;border:0;transform-origin:0 0}</style></head>" +
        "<body><div id=p></div><script>(" + ytScript.toString() + ")();</" + "script><script src='https://www.youtube.com/iframe_api'></" + "script></body></html>";
}
function ytScript() {
    var m = /[?&]v=([A-Za-z0-9_-]{6,20})/.exec(location.search), v = m && m[1], pl = null, muted = false, started = false;
    /* cue=1: made ready ahead, while you are still on the match's page (YouTube's player takes 3 s of the TV's
       time to start, and the video stuttered through them); it plays at the first "play" */
    var cue = /[?&]cue=1/.test(location.search), going = !cue, ticking = null;
    /* mute=1 (Home's trailer on a phone, js/home.js): muted before anything plays, and says so; mute / unmute then */
    var startMuted = /[?&]mute=1/.test(location.search);
    // a screen that refuses sound without a press leaves the video unstarted (-1) or cued (5): muted then, the first
    // OK gives the sound back. Still loading (3) is not that: waited for, up to 10 s
    function watch() {
        var waited = 0;
        setTimeout(function check() {
            if (started) return;
            waited += 1000;
            var s = pl.getPlayerState ? pl.getPlayerState() : -1;
            if (waited < 3000 || (s === 3 && waited < 10000)) { setTimeout(check, 1000); return; }
            pl.mute(); muted = true; pl.playVideo(); send({ muted: 1, note: "muted to start (state " + s + ")" });
        }, 1000);
        if (!ticking) ticking = setInterval(function () {
            if (!pl || !pl.getCurrentTime) return;
            var o = { t: pl.getCurrentTime(), d: pl.getDuration(), state: pl.getPlayerState() }, q = pl.getPlaybackQuality ? pl.getPlaybackQuality() : "";
            if (q && q !== "unknown" && q !== saidQ) { saidQ = q; o.q = q; }           // the quality playing, said once each time it changes
            send(o);
        }, 500);
    }
    function send(o) { o.apltvYt = 1; try { parent.postMessage(JSON.stringify(o), "*"); } catch (e) {} }
    /* (2.1.4) 1080p or better: YouTube's player picks its quality from its own size, and Home's trailer on a phone
       (a box of 1000 x 560) or a summary in a small window got 480p or 720p. The player is made at least 1920 x 1080
       (the same shape as its frame), then drawn smaller to fit: it asks for 1080p, more on a bigger screen. */
    function big() {
        var el = document.getElementById("p"), w = window.innerWidth || 1920, h = window.innerHeight || 1080, k = Math.max(1, 1920 / w, 1080 / h);
        if (!el) return;
        el.style.width = Math.ceil(w * k) + "px"; el.style.height = Math.ceil(h * k) + "px";
        el.style.transform = k > 1 ? "scale(" + (1 / k) + ")" : "";
    }
    big();
    window.addEventListener("resize", function () { big(); });
    function best() { try { pl.setPlaybackQuality("highres"); } catch (x) {} }
    var saidQ = "";
    // YouTube's automatic subtitles off (they come back with the captions module, loaded once the video plays)
    function noCaptions() {
        try { pl.setOption("captions", "track", {}); } catch (x) {}
        try { pl.unloadModule("captions"); pl.unloadModule("cc"); } catch (x) {}
    }
    window.onerror = function (msg) { send({ note: "script error " + msg }); };
    send({ note: "page up" });
    window.onYouTubeIframeAPIReady = function () {
        send({ note: "YouTube's player loaded" });
        if (!v) { send({ error: "no video" }); return; }
        pl = new YT.Player("p", { width: "100%", height: "100%", videoId: v, host: "https://www.youtube-nocookie.com",
            playerVars: { autoplay: cue ? 0 : 1, controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3, cc_load_policy: 0, fs: 0, disablekb: 1, modestbranding: 1, vq: "hd1080", origin: location.origin },
            events: {
                onReady: function (e) {
                    big(); best();          // YouTube's player put in the box's place: made big again
                    noCaptions();
                    if (startMuted) { e.target.mute(); muted = true; }
                    send({ ready: 1, d: e.target.getDuration() });
                    if (startMuted) send({ muted: 1 });
                    if (going) { e.target.playVideo(); watch(); }
                },
                onApiChange: function () { noCaptions(); },
                onStateChange: function (e) {
                    if (e.data === 1 && !started) { started = true; best(); noCaptions(); setTimeout(noCaptions, 1500); }
                    send({ state: e.data });
                },
                onError: function (e) { send({ error: e.data }); }
            } });
    };
    window.addEventListener("message", function (ev) {
        var c; try { c = JSON.parse(ev.data); } catch (x) { return; }
        if (!c || !c.apltvCmd) return;
        if (!pl || !pl.getPlayerState) { if (c.apltvCmd === "play") going = true; return; }   // pressed before it was ready: it plays when ready
        if (c.apltvCmd === "toggle") {
            if (muted) { pl.unMute(); muted = false; send({ muted: 0 }); if (pl.getPlayerState() !== 1) pl.playVideo(); return; }
            if (pl.getPlayerState() === 1) pl.pauseVideo(); else pl.playVideo();
        } else if (c.apltvCmd === "play") { pl.playVideo(); if (!going) { going = true; watch(); } }
        else if (c.apltvCmd === "pause") pl.pauseVideo();
        else if (c.apltvCmd === "seek") pl.seekTo(Math.max(0, pl.getCurrentTime() + (+c.by || 0)), true);
        else if (c.apltvCmd === "stop") pl.stopVideo();
        else if (c.apltvCmd === "mute") { pl.mute(); muted = true; send({ muted: 1 }); }
        else if (c.apltvCmd === "unmute") { pl.unMute(); muted = false; send({ muted: 0 }); }
    });
}
function editPage(lang, token, ok) {
    var L = {}, mine = EDIT_TEXT[/^fr/i.test(lang || "") ? "fr" : /^pl/i.test(lang || "") ? "pl" : /^it/i.test(lang || "") ? "it" : EUROPEAN.test(lang || "") ? "pt-pt" : /^pt/i.test(lang || "") ? "pt" : /^de/i.test(lang || "") ? "de" : /^tr/i.test(lang || "") ? "tr" : /^es/i.test(lang || "") ? "es" : /^ar/i.test(lang || "") ? "ar" : /^zh/i.test(lang || "") ? "zh" : "en"] || EDIT_TEXT.en, k;
    for (k in EDIT_TEXT.en) L[k] = mine[k] || EDIT_TEXT.en[k];          // a text not translated yet: in English
    var head = "<!doctype html><html" + (/^ar/i.test(lang || "") ? " dir=rtl lang=ar" : /^zh/i.test(lang || "") ? " lang=zh-CN" : "") + "><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>APL TV</title><style>" + phoneCss() + EDIT_CSS + "</style></head><body>";
    if (!ok) return head + "<div class=done><div class=big>\u231B</div><h2>" + L.expired + "</h2><p>" + L.expiredHow + "</p></div></body></html>";
    return head + "<div id=app></div><script>var K=" + JSON.stringify(token).replace(/</g, "\\u003c") + ",L=" + JSON.stringify(L).replace(/</g, "\\u003c") +
        ",B=(" + lanBox.toString() + ")(),KEY=location.hash.slice(1);(" + editScript.toString() + ")();</" + "script></body></html>";
}

function newToken() {
    var A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", s = "", b = crypto.randomBytes(8);
    for (var i = 0; i < 8; i++) s += A[b[i] % A.length];
    return s;
}
function sessionOk(k) { return !!(session && k && k === session.token && Date.now() - session.at < SESSION_MS); }
/* A wrong code counts: after 20 the session is closed (the TV shows a new code) */
function wrongCode() { if (session && ++session.wrong >= 20) { log("too many wrong phone codes: session closed"); session = null; pending = []; } }

/* Stremio's torrent engine (Samsung). Stremio's app for Samsung TVs brings it as a service of its own
   (IkWsFHtOY9.StremioService, port 11470), which the TV lets only Stremio start; the app (APL TV) is paused as soon
   as it is in the background, so this service does it: Stremio's app opens, its engine starts (about 4 s), and
   APL TV comes back to the front. The engine then stays ready until the TV is switched off. */
var STREMIO_APP = "IkWsFHtOY9.Stremio", stremioWaiting = null;
function stremioPing(ip, cb) {
    var done = false, r = http.get({ host: ip, port: 11470, path: "/settings", timeout: 1500 }, function (x) { x.resume(); if (!done) { done = true; cb(x.statusCode === 200); } });
    r.on("error", function () { if (!done) { done = true; cb(false); } });
    r.setTimeout(1500);              // (2.1.3) the option alone does nothing before Node 6.8 (Tizen 4.0 to 5.5: Node 4)
    r.on("timeout", function () { r.destroy(); });
}
function stremioEngine(cb) {
    if (stremioWaiting) { stremioWaiting.push(cb); return; }
    stremioWaiting = [cb];
    var ip = lanAddresses()[0] || "127.0.0.1", t0 = Date.now(), base = "http://" + ip + ":11470";
    function fin(r) { var l = stremioWaiting || []; stremioWaiting = null; l.forEach(function (f) { try { f(r); } catch (e) {} }); }
    stremioPing(ip, function (up) {
        if (up) { fin({ ok: true, base: base, started: false }); return; }
        var T = typeof tizen !== "undefined" ? tizen : null;
        if (!T || !T.application) { fin({ ok: false, error: "no tizen" }); return; }
        var me = "APLTVMedia.TV";
        try { me = T.application.getCurrentApplication().appInfo.packageId + ".TV"; } catch (e) {}
        function back() { try { T.application.launch(me, function () {}, function () {}); } catch (e) {} }
        try {
            T.application.launch(STREMIO_APP, function () {
                (function poll() {
                    stremioPing(ip, function (ok) {
                        if (ok) { back(); log("stremio engine started in " + (Date.now() - t0) + " ms"); fin({ ok: true, base: base, started: true, ms: Date.now() - t0 }); }
                        else if (Date.now() - t0 < 25000) setTimeout(poll, 400);
                        else { back(); fin({ ok: false, error: "the engine did not start" }); }
                    });
                })();
            }, function (e) { fin({ ok: false, missing: true, error: String(e && e.message || e) }); });
        } catch (e) { fin({ ok: false, error: e.message }); }
    });
}

/* ---------- (2.1.4) a Stremio addon's link that needs headers (#84) ----------
   GET /bt/proxy/d=<site>&h=<name:value>…/<path>?<query>, made by js/stremio.js linkOf for a stream whose
   behaviorHints.proxyHeaders asks for headers the screen's player can't send (a Referer, a User-Agent…), as Stremio's
   own server does: the request goes on to the site with those headers and the player's byte range, and the answer
   comes back as it is, a piece at a time. Only for the screen itself (the /bt/ block above). Before, these links
   answered 404 here: the TV said "Format error" for films that Stremio played (#84, report 3HS27N). */
var proxyOpen = 0;              // films playing through it: the service doesn't stop under them (stopLater)
function proxyStream(req, res, path, u) {
    var m = /^\/bt\/proxy\/([^\/]+)(\/.*)?$/.exec(path), site = "", given = {};
    if (m) m[1].split("&").forEach(function (kv) {
        var i = kv.indexOf("="), k = i < 0 ? kv : kv.slice(0, i), v;
        try { v = decodeURIComponent(i < 0 ? "" : kv.slice(i + 1)); } catch (e) { return; }
        if (k === "d") site = v.replace(/\/+$/, "");
        else if (k === "h") { var c = v.indexOf(":"); if (c > 0) given[v.slice(0, c).trim()] = v.slice(c + 1).trim(); }
    });
    if (!/^https?:\/\/[^\/?#\s]+$/i.test(site)) { send(res, 400, { error: "bad proxy link" }); return; }
    var qi = u.indexOf("?"), target = site + (m[2] || "/") + (qi >= 0 ? u.slice(qi) : "");
    var hdr = {}, hasUa = false;
    Object.keys(given).forEach(function (k) { if (/^(host|connection|content-length|transfer-encoding)$/i.test(k)) return; hdr[k] = given[k]; if (/^user-agent$/i.test(k)) hasUa = true; });
    // the player's own name when the addon gives none: what the site would have seen without this service
    if (!hasUa) hdr["User-Agent"] = req.headers["user-agent"] || UA;
    if (req.headers.range) hdr.Range = req.headers.range;
    var method = req.method === "HEAD" ? "HEAD" : "GET", up = null, closed = false, counted = true;
    proxyOpen++;
    function done() { if (counted) { counted = false; proxyOpen--; stopLater(); } }
    function cut() { if (up) { try { if (up.abort) up.abort(); else up.destroy(); } catch (e) {} } }
    res.on("finish", done);
    res.on("close", function () { closed = true; done(); cut(); });
    (function go(url, hops) {
        var mod = /^https:/i.test(url) ? https : http;
        try { up = mod.request(reqOpts(url, { method: method, headers: hdr }), answer); }
        catch (e) { log("stremio proxy: " + e.message); send(res, 502, { error: e.message }); done(); return; }
        function answer(r) {
            if (closed) { r.resume(); return; }
            if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && hops < 5) { r.resume(); go(require("url").resolve(url, r.headers.location), hops + 1); return; }
            var out = {};
            ["content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag"].forEach(function (k) { if (r.headers[k]) out[k] = r.headers[k]; });
            if (!out["accept-ranges"] && r.statusCode === 206) out["accept-ranges"] = "bytes";
            if (r.statusCode >= 400) log("stremio proxy: HTTP " + r.statusCode + " from " + redact(url).replace(/^(https?:\/\/[^\/]+).*$/, "$1"));
            cors(res);
            res.writeHead(r.statusCode, out);
            r.on("error", function () { try { res.end(); } catch (e) {} });
            r.pipe(res);
        }
        up.on("error", function (e) {
            if (closed) return;
            if (noV6Route(e)) { useIpv4(e, url); go(url, hops); return; }
            log("stremio proxy: " + e.message);
            if (!res.headersSent) send(res, 502, { error: e.message }); else res.end();
        });
        up.setTimeout(30000, cut);      // a site that stops sending: the player tries again (a new range)
        up.end();
    })(target, 0);
}

/* ---------- (2.5) the radio's commentary on the phone (js/radio.js) ----------
   A Samsung or LG TV has one sound at a time: its player's. The phone plays the radio there, from a page of this helper on
   the Wi-Fi: the stream the person gave is read here, its last 95 seconds kept in memory, and given to the phone d
   seconds late (a plain <audio>: it goes on with the phone locked, and no answer the page may not read). One radio at a
   time, let go 3 minutes after the last listener. The page says how late its sound really is ("age" of what it was first
   given, less what it played) and asks again until it is right.
     POST /radio/start {url, name, d} (this screen only) -> {urls}; /radio/set {d}, /radio/state {id} -> {d, on, wait, age},
     /radio/close; GET /radio?k= the page, /radio/s?k=&d=&id= the sound */
var radio = null, RADIO_KEEP = 95000, RADIO_MAX = 12 * 1024 * 1024;
function radioStop() {
    var r = radio;
    radio = null;
    if (!r) return;
    clearInterval(r.clock); clearTimeout(r.again);
    try { if (r.rq) r.rq.abort(); } catch (e) {}
    r.out.forEach(function (o) { try { o.res.end(); } catch (e) {} });
}
function radioStart(o) {
    radioStop();
    var r = radio = { token: newToken(), url: String(o.url), name: String(o.name || "").slice(0, 60), d: radioD(o.d), ring: [], base: 0, size: 0, out: [], type: "audio/mpeg", used: Date.now(), error: "", wrong: 0 };
    r.clock = setInterval(function () { radioFeed(r); }, 100);
    radioPull(r, r.url, 0, false);
    return r;
}
function radioD(d) { return Math.max(0, Math.min(90, Math.round((parseFloat(d) || 0) * 100) / 100)); }
function radioPull(r, url, hops, insecure) {
    if (radio !== r) return;
    var over = false, skip = 0;
    function again(why) { if (over || radio !== r) return; over = true; if (why) { r.error = why; log("radio: " + why); } r.again = setTimeout(function () { radioPull(r, r.url, 0, insecure); }, 2000); }
    try {
        r.rq = (/^https:/i.test(url) ? https : http).get(reqOpts(url, { headers: { "User-Agent": UA, "Accept": "*/*" }, rejectUnauthorized: !insecure }), function (res) {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) { over = true; res.resume(); radioPull(r, require("url").resolve(url, res.headers.location), hops + 1, insecure); return; }
            if (res.statusCode !== 200) { res.resume(); again("HTTP " + res.statusCode); return; }
            r.type = String(res.headers["content-type"] || "audio/mpeg"); r.error = "";
            res.on("data", function (c) {
                var t = Date.now();
                // the seconds a radio sends at once at the start are older than "now": left out, so each byte's time is right
                if (!skip) skip = t + 700;
                if (t < skip || radio !== r) return;
                r.ring.push({ t: t, b: c }); r.size += c.length;
                while (r.ring.length && (t - r.ring[0].t > RADIO_KEEP || r.size > RADIO_MAX)) { r.size -= r.ring.shift().b.length; r.base++; }
            });
            res.on("end", function () { again("the radio ended its stream"); });
            res.on("error", function (e) { again(e.message); });
            res.on("close", function () { again("the radio was cut"); });
        });
        r.rq.on("error", function (e) {
            if (over) return;
            if (!insecure && /CERT|SELF_SIGNED|certificate|UNABLE_TO/i.test(e.code + " " + e.message) && tlsMayRelax(url)) { over = true; radioPull(r, url, hops, true); return; }
            again(e.message);
        });
        r.rq.setTimeout(20000, function () { try { r.rq.abort(); } catch (e) {} again("no sound for 20 s"); });
    } catch (e) { again(e.message); }
}
// each listener gets every piece d seconds after it came
function radioFeed(r) {
    var now = Date.now();
    if (r.out.length) r.used = now;
    if (now - r.used > 180000) { log("radio: no one listens, let go"); radioStop(); return; }
    r.out = r.out.filter(function (o) {
        if (o.gone) return false;
        if (o.at < r.base) o.at = r.base;
        for (var i = o.at - r.base; i < r.ring.length && r.ring[i].t + o.d <= now; i++) {
            if (o.t0 === null) { o.t0 = r.ring[i].t; }
            try { o.res.write(r.ring[i].b); } catch (e) { return false; }
            o.at++;
        }
        // a phone that takes nothing any more: let go
        if (o.res.connection && o.res.connection.bufferSize > 4 * 1024 * 1024) { try { o.res.end(); } catch (e) {} return false; }
        return true;
    });
}
function radioListen(r, req, res, q) {
    var o = { res: res, d: radioD(q.d) * 1000, id: String(q.id || "").slice(0, 20), t0: null, at: r.base + r.ring.length, gone: false }, from = Date.now() - radioD(q.d) * 1000;
    for (var i = 0; i < r.ring.length; i++) if (r.ring[i].t >= from) { o.at = r.base + i; break; }
    r.out.forEach(function (x) { if (x.id === o.id) { x.gone = true; try { x.res.end(); } catch (e) {} } });
    if (r.out.length >= 6) { send(res, 503, { error: "full" }); return; }
    cors(res);
    res.writeHead(200, { "Content-Type": r.type, "Cache-Control": "no-store", "Connection": "close" });
    res.on("close", function () { o.gone = true; });
    res.on("error", function () { o.gone = true; });
    r.out.push(o);
    radioFeed(r);
}
function radioState(r, id) {
    var o = r.out.filter(function (x) { return !x.gone && x.id === id; })[0], now = Date.now(), next = r.ring.length ? r.ring[0].t : 0;
    return { d: r.d, name: r.name, on: r.out.filter(function (x) { return !x.gone; }).length, error: r.error, age: o && o.t0 !== null ? (now - o.t0) / 1000 : null,
             wait: o && o.t0 === null ? Math.max(0, Math.round(((r.ring[o.at - r.base] ? r.ring[o.at - r.base].t : next ? now : now) + o.d - now) / 1000)) : 0 };
}
function radioRoute(req, res, path, q, local) {
    var r = radio, what = path.slice(7);
    if (path === "/radio") {
        var ok = !!r && q.k === r.token;
        if (r && q.k && !ok && ++r.wrong > 30) radioStop();
        send(res, 200, radioPage(req.headers["accept-language"], ok ? r : null), "text/html; charset=utf-8");
        return;
    }
    if (what === "s") { if (!r || q.k !== r.token) { send(res, 404, { error: "gone" }); return; } radioListen(r, req, res, q); return; }
    if (req.method !== "POST" || ["start", "set", "state", "close"].indexOf(what) < 0) { send(res, 404, { error: "not found" }); return; }
    readBody(req, 8000, function (body) {
        var b = null;
        try { b = JSON.parse(body || "{}"); } catch (e) {}
        if (!b) { send(res, 400, { error: "bad request" }); return; }
        if (!local && !(r && b.k === r.token)) { send(res, 403, { error: "gone" }); return; }
        if (what === "start") {
            if (!local || !/^https?:\/\//i.test(b.url || "")) { send(res, 400, { error: "bad request" }); return; }
            r = radioStart(b);
            send(res, 200, { ok: 1, urls: lanAddresses().map(function (a) { return "http://" + a + ":" + PORT + "/radio?k=" + r.token; }) });
            return;
        }
        if (what === "close") { if (local) radioStop(); send(res, 200, { ok: 1 }); return; }
        if (!r) { send(res, 200, { gone: 1 }); return; }
        if (what === "set") r.d = radioD(b.d);
        send(res, 200, radioState(r, String(b.id || "")));
    });
}
var RADIO_TEXT = {      // play, pause, delay, how, wait, no answer, expired
    en: ["Play", "Pause", "Delay", "Mute the TV, then add delay until the voice fits the picture. Stay on the TV's Wi-Fi.", "The radio is heard in {n} s.", "The radio does not answer.", "This code has expired. On the TV, open Radio Commentary again."],
    fr: ["Écouter", "Pause", "Retard", "Coupe le son de la TV, puis ajoute du retard jusqu'à ce que la voix colle à l'image. Reste sur le Wi-Fi de la TV.", "On entend la radio dans {n} s.", "La radio ne répond pas.", "Ce code a expiré. Sur la TV, ouvre à nouveau Commentaires de la radio."],
    es: ["Escuchar", "Pausa", "Retraso", "Silencia la TV y añade retraso hasta que la voz encaje con la imagen. Sigue en el Wi-Fi de la TV.", "La radio se oye en {n} s.", "La radio no responde.", "Este código ha caducado. En la TV, abre otra vez Comentarios de la radio."],
    de: ["Anhören", "Pause", "Verzögerung", "Schalte den TV stumm und erhöhe die Verzögerung, bis die Stimme zum Bild passt. Bleib im WLAN des TVs.", "Das Radio ist in {n} s zu hören.", "Das Radio antwortet nicht.", "Dieser Code ist abgelaufen. Öffne am TV noch einmal Radiokommentar."],
    it: ["Ascolta", "Pausa", "Ritardo", "Togli l'audio alla TV, poi aggiungi ritardo finché la voce segue l'immagine. Resta sul Wi-Fi della TV.", "La radio si sente tra {n} s.", "La radio non risponde.", "Questo codice è scaduto. Sulla TV, riapri Commento della radio."],
    pl: ["Słuchaj", "Pauza", "Opóźnienie", "Wycisz telewizor, a potem zwiększaj opóźnienie, aż głos zgra się z obrazem. Zostań w Wi-Fi telewizora.", "Radio słychać za {n} s.", "Radio nie odpowiada.", "Ten kod wygasł. Na telewizorze otwórz jeszcze raz Komentarz radiowy."],
    "pt-pt": ["Ouvir", "Pausar", "Atraso", "Tire o som da TV e aumente o atraso até a voz acompanhar a imagem. Fique no Wi-Fi da TV.", "A rádio ouve-se daqui a {n} s.", "A rádio não responde.", "Este código expirou. Na TV, abra de novo Relato da rádio."],
    pt: ["Ouvir", "Pausar", "Atraso", "Tire o som da TV e aumente o atraso até a voz acompanhar a imagem. Fique no Wi-Fi da TV.", "O rádio começa em {n} s.", "O rádio não responde.", "Este código expirou. Na TV, abra de novo Narração do rádio."],
    tr: ["Dinle", "Duraklat", "Gecikme", "TV'nin sesini kapatın, sonra ses görüntüye uyana kadar gecikme ekleyin. TV'nin Wi-Fi ağında kalın.", "Radyo {n} sn sonra duyulur.", "Radyo yanıt vermiyor.", "Bu kodun süresi doldu. TV'de Radyo Anlatımı'nı yeniden açın."],
    ar: ["استماع", "إيقاف مؤقت", "التأخير", "اكتم صوت التلفاز، ثم زد التأخير حتى يطابق الصوت الصورة. ابقَ على شبكة Wi-Fi نفسها.", "يُسمع الراديو بعد {n} ث.", "الراديو لا يجيب.", "انتهت صلاحية هذا الرمز. افتح تعليق الراديو على التلفاز من جديد."],
    zh: ["播放", "暂停", "延迟", "请将电视静音，然后增加延迟，直到声音与画面同步。手机请保持连接电视所在的 Wi-Fi。", "{n} 秒后可听到电台。", "电台没有响应。", "此二维码已过期。请在电视上重新打开“电台解说”。"]
};
function radioPage(lang, r) {
    var l = String(lang || "").slice(0, 2).toLowerCase(), t = RADIO_TEXT[EUROPEAN.test(lang || "") ? "pt-pt" : l] || RADIO_TEXT.en, tags = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };
    function e(s) { return String(s).replace(/[&<>"']/g, function (c) { return tags[c]; }); }
    var head = "<!doctype html><html lang='" + (RADIO_TEXT[l] ? l : "en") + "'" + (l === "ar" ? " dir=rtl" : "") + "><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>APL TV</title><style>" +
        "*{box-sizing:border-box;margin:0;padding:0}body{font:17px -apple-system,BlinkMacSystemFont,Roboto,sans-serif;color:#fff;min-height:100vh;background:radial-gradient(120% 70% at 20% 0%,#1d2639 0%,#0b0d13 55%,#000 100%);padding:34px 22px 60px;text-align:center}" +
        "h1{font-size:28px;margin:0 0 4px;word-wrap:break-word}p{color:rgba(255,255,255,.62);line-height:1.45;font-size:15px}#go{width:128px;height:128px;border:0;border-radius:64px;background:#fff;color:#000;font-family:inherit;font-size:18px;font-weight:600;margin:34px 0 18px;padding:4px}" +
        "#st{min-height:24px}.d{margin:30px auto 22px;max-width:360px;padding:18px 16px;border-radius:24px;background:rgba(255,255,255,.08)}.d small{display:block;color:rgba(255,255,255,.6);margin-bottom:8px}" +
        "#v{display:block;font-size:44px;line-height:1.1;margin-bottom:14px;font-variant-numeric:tabular-nums}.r{display:flex;justify-content:center}.r button{width:56px;height:56px;margin:0 6px;padding:0;border:0;border-radius:28px;background:rgba(255,255,255,.16);color:#fff;font-family:inherit;font-size:19px;font-weight:600}" +
        "input{width:100%;margin-top:20px;accent-color:#0a84ff}</style></head><body>";
    if (!r) return head + "<h1 style='margin-top:20vh'>APL TV</h1><p>" + e(t[6]) + "</p></body></html>";
    return head + "<h1>" + e(r.name) + "</h1><button id=go>" + e(t[0]) + "</button><p id=st></p><div class=d><small>" + e(t[2]) + "</small><b id=v dir=ltr></b><div class=r dir=ltr><button data-s=-5>-5</button><button data-s=-0.5>-</button><button data-s=0.5>+</button><button data-s=5>+5</button></div>" +
        "<input id=sl type=range min=0 max=90 step=0.5 dir=ltr></div><p>" + e(t[3]) + "</p><script>(" + radioScript.toString() + ")(" + JSON.stringify({ k: r.token, d: r.d, name: r.name, t: t }).replace(/</g, "\\u003c") + ")</" + "script></body></html>";
}
function radioScript(o) {
    var a = new Audio(), want = o.d, req = 0, id = "", on = false, last = 0, lag = 0, n = 0, t = o.t, late = null;
    function $(x) { return document.getElementById(x); }
    function show() { $("v").textContent = (want % 1 ? want.toFixed(1) : want) + " s"; $("sl").value = want; $("go").textContent = on ? t[1] : t[0]; }
    function post(what, b, cb) {
        var x = new XMLHttpRequest();
        b.k = o.k; b.id = id;
        x.open("POST", "/radio/" + what); x.timeout = 5000;
        x.onload = function () { var j = null; try { j = JSON.parse(x.responseText); } catch (e) {} if (cb) cb(x.status === 200 ? j : { gone: 1 }); };
        x.send(JSON.stringify(b));
    }
    // lag: how long this phone takes from the first byte to its sound; asked for so much earlier
    function start() { id = "p" + Date.now().toString(36) + (n++); req = Math.max(0, want - lag); last = Date.now(); a.src = "/radio/s?k=" + o.k + "&d=" + req.toFixed(2) + "&id=" + id; var p = a.play(); if (p && p.catch) p.catch(function () {}); }
    function stop() { a.pause(); a.removeAttribute("src"); a.load(); }
    function set(d) { want = Math.max(0, Math.min(90, Math.round(d * 2) / 2)); show(); clearTimeout(late); late = setTimeout(function () { post("set", { d: want }); if (on) start(); }, 450); }
    $("go").onclick = function () { on = !on; if (on) start(); else stop(); show(); $("st").textContent = ""; };
    Array.prototype.forEach.call(document.querySelectorAll("[data-s]"), function (b) { b.onclick = function () { set(want + parseFloat(b.getAttribute("data-s"))); }; });
    $("sl").oninput = function () { set(parseFloat(this.value)); };
    a.onended = a.onerror = function () { if (on && Date.now() - last > 1500) setTimeout(function () { if (on) start(); }, 1500); };
    try { if (navigator.mediaSession && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title: o.name, artist: "APL TV" }); } catch (e) {}
    // this phone's own time, from its last listening (a second and a half the first time)
    lag = 1.5;
    try { lag = Math.max(0, Math.min(10, parseFloat(localStorage.getItem("aplRadioLag") || "1.5"))) || 0; } catch (e) {}
    window.radioNow = function () { return { want: want, req: req, lag: lag, real: window.radioReal, n: n }; };
    setInterval(function () {
        var t0 = Date.now();
        post("state", {}, function (j) {
            var half = (Date.now() - t0) / 2000, real, off;
            if (!j || j.gone) { if (on) { on = false; stop(); show(); } $("st").textContent = t[6]; return; }
            if (!late && j.d !== want) { want = j.d; show(); if (on) start(); return; }
            late = Date.now() - last < 1200 ? late : null;
            $("st").textContent = !on ? "" : j.error && !j.age ? t[5] : j.wait > 0 ? t[4].replace("{n}", j.wait) : "";
            if (!on || j.age === null || a.paused || !a.currentTime) return;
            // how late this phone's sound is, for real; too far from what is wanted: asked again, 3 s of sound later
            real = window.radioReal = j.age + half - a.currentTime; off = real - want;
            if (Math.abs(off) > 0.45 && a.currentTime > 3 && (off < 0 || req > 0) && Date.now() - last > 5000) { lag = Math.max(0, Math.min(20, lag + off)); try { localStorage.setItem("aplRadioLag", lag.toFixed(2)); } catch (e) {} start(); }
        });
    }, 1500);
    show();
}

/* Packed Stalker VOD parts on disk. Only the app on this TV can access them. */
function stalkerDisk(b, res) {
    var fs = require("fs"), root = guideDir();
    if (!root || !b || !/^cat[ms]:[a-zA-Z0-9_-]{1,64}$/.test(b.key || "")) return send(res, 400, { error: "catalog storage unavailable" });
    var base = root + "/stalker-" + b.key.replace(":", "-"), pointer = base + "/current";
    function jsonFile(file) { return JSON.parse(fs.readFileSync(file, "utf8")); }
    function current() {
        try { return fs.readFileSync(pointer, "utf8"); } catch (e) { if (e.code === "ENOENT") return ""; throw e; }
    }
    function valid(id) { return typeof id === "string" && /^[a-f0-9]{24}$/.test(id); }
    function clear(id) {
        if (!valid(id)) return;
        var dir = base + "/" + id;
        try {
            fs.readdirSync(dir).forEach(function (f) { if (/^(?:head|\d+)\.json$/.test(f)) fs.unlinkSync(dir + "/" + f); });
            fs.rmdirSync(dir);
        } catch (e) { if (e.code !== "ENOENT") throw e; }
    }
    function flush(path) {
        var fd = fs.openSync(path, "r");
        try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    }
    function write(file, value) {
        var data = JSON.stringify(value);
        fs.writeFileSync(file, data);
        flush(file);
        if (fs.readFileSync(file, "utf8") !== data) throw new Error("catalog verification failed");
    }
    try {
        var old = current(), id = b.id, dir, part;
        if (b.op === "read") {
            if (!valid(old)) return send(res, 200, "null");
            var snapshot = b.part !== undefined && valid(b.id) ? b.id : old;
            if (b.part !== undefined && !(Number.isInteger(b.part) && b.part >= 0 && b.part < 10000)) throw new Error("invalid part");
            var file = base + "/" + snapshot + "/" + (b.part === undefined ? "head" : b.part) + ".json";
            if (b.part !== undefined) return send(res, 200, fs.readFileSync(file));
            var head = jsonFile(file);
            head.diskGeneration = snapshot;
            return send(res, 200, head);
        }
        if (b.op === "begin") {
            try { fs.mkdirSync(base); } catch (e) { if (e.code !== "EEXIST") throw e; }
            // Discard abandoned staging directories while leaving the committed snapshot alone.
            fs.readdirSync(base).forEach(function (stale) {
                if (valid(stale) && stale !== old && Date.now() - +fs.statSync(base + "/" + stale).mtime > 600000) clear(stale);
            });
            id = crypto.randomBytes(12).toString("hex");
            dir = base + "/" + id;
            fs.mkdirSync(dir);
            if (b.copy && valid(old)) {
                var from = base + "/" + old, head = jsonFile(from + "/head.json");
                for (part = 0; part < (head.parts || 0); part++) {
                    var name = "/" + part + ".json";
                    try { fs.linkSync(from + name, dir + name); } catch (e) {
                        fs.writeFileSync(dir + name, fs.readFileSync(from + name));
                        flush(dir + name);
                    }
                }
            }
            return send(res, 200, { id: id });
        }
        if (b.op === "drop") {
            if (old) {
                fs.unlinkSync(pointer);
                fs.readdirSync(base).forEach(clear);
            }
            return send(res, 200, { ok: 1 });
        }
        if (!valid(id) || id === old) throw new Error("invalid catalog staging directory");
        dir = base + "/" + id;
        if (b.op === "put") {
            if (!Number.isInteger(b.part) || b.part < 0 || b.part >= 10000 || !Array.isArray(b.value)) throw new Error("invalid catalog part");
            // An append may link existing chunks into staging. Never overwrite a linked chunk.
            if (fs.existsSync(dir + "/" + b.part + ".json")) throw new Error("catalog part already staged");
            write(dir + "/" + b.part + ".json", b.value);
            return send(res, 200, { ok: 1 });
        }
        if (b.op !== "commit" || !b.value || !Array.isArray(b.value.cats)) throw new Error("invalid catalog header");
        var h = b.value;
        if (h.packed === 3) {
            if (!Number.isInteger(h.parts) || h.parts < 0 || h.parts > 10000) throw new Error("invalid catalog part count");
            var count = 0;
            for (part = 0; part < h.parts; part++) {
                var rows = jsonFile(dir + "/" + part + ".json");
                if (!Array.isArray(rows)) throw new Error("invalid catalog rows");
                count += rows.length;
            }
            if (count !== h.n) throw new Error("catalog row count changed");
        } else if (!Array.isArray(h.rows || h.items)) throw new Error("invalid legacy catalog");
        write(dir + "/head.json", h);
        flush(dir);
        fs.writeFileSync(pointer + ".next", id);
        flush(pointer + ".next");
        fs.renameSync(pointer + ".next", pointer);
        flush(base);
        flush(root);
        return send(res, 200, { ok: 1 });
    } catch (e) {
        log("stalker catalog files: " + e.message);
        return send(res, 500, { error: "could not read or save catalog files" });
    }
}

function handler(req, res) {
    stopLater();
    var u = req.url || "/", path = u.split("?")[0], q = query(u), local = isLocal(req);
    if (!originOk(req)) { log("refused a request from a website: " + String(req.headers.origin).slice(0, 80)); res.writeHead(403); res.end(); return; }
    if (devLog && req.headers.origin && !seenOrigins[req.headers.origin] && Object.keys(seenOrigins).length < 6) { seenOrigins[req.headers.origin] = 1; log("origin seen: " + req.headers.origin); }
    res._origin = req.headers.origin && req.headers.origin !== "null" ? req.headers.origin : (req.headers.origin === "null" ? "null" : "");
    if (req.method === "OPTIONS") { cors(res); res.writeHead(204); res.end(); return; }

    // (2.4.2) mem: the TV's memory in MB (LG: Light Mode's Automatic, js/core.js TV.LOW_RAM)
    if (path === "/ping") { send(res, 200, { ok: 1, v: VERSION, session: !!session, bt: 1, upd: 1, card: 1, stalkerDisk: 1, relayFps: 1, copy: __dirname === SVC_DIR ? 1 : 0, mem: totalMB() }); return; }
    // (2.0) LG: the new package named by update.json, its signature checked with APL TV's key; the page then has the
    // Homebrew Channel download it, check its SHA-256 and install it (js/updater.js ipkUpdate)
    if (path === "/svc/ipk") {
        if (!local) { send(res, 403, { error: "local only" }); return; }
        var ipkBase = q.base && /^https?:\/\//i.test(q.base) ? q.base : UPDATE_BASE;
        signedManifest(ipkBase.replace(/\/?$/, "/"), function (e, m) {
            if (e) { send(res, 200, { state: "error", error: e.message }); return; }
            var w = q.uhd === "1" ? m.webos4k : m.webos;       // (2.5.8) the package LG draws in 4K
            if (!w || !w.version || !/^https?:\/\//i.test(w.url || "") || !/^[0-9a-f]{64}$/.test(w.sha256 || "")) { send(res, 200, { state: "none" }); return; }
            send(res, 200, { state: "ready", version: w.version, url: w.url, sha256: w.sha256, size: w.size || 0 });
        });
        return;
    }
    if (path === "/svc/update" || path === "/svc/restart") {
        if (!local) { send(res, 403, { error: "local only" }); return; }
        if (path === "/svc/restart") {
            var why = svcSwapNow();
            send(res, 200, why ? { ok: 0, why: why } : { ok: 1 });
            return;
        }
        var ub = (u.split("?")[1] || "").split("&").filter(function (kv) { return kv.indexOf("base=") === 0; })[0];
        var base = ub ? decodeURIComponent(ub.slice(5)) : UPDATE_BASE;
        if (!/^https?:\/\//i.test(base)) base = UPDATE_BASE;
        svcUpdate(base.replace(/\/?$/, "/"), function (r) { send(res, 200, r); });
        return;
    }
    // (3.6.2, #225) a TV: the videos of its USB drives (usbMake above, which checks who asks and what)
    if ((path.indexOf("/folder/") === 0 || path.indexOf("/usb/") === 0) && !global.APLTV_FOLDERS && !/^Desktop/.test(String(global.APLTV_PLATFORM || ""))) {
        if (!local) { send(res, 403, { error: "local only" }); return; }
        (usb || (usb = usbMake()))(req, res, path, q);
        return;
    }
    // (3.1, #210) a computer: the videos of the folders the person chose (desktop/folders.js, which checks who asks and what)
    if (path.indexOf("/folder/") === 0) {
        if (!local || !global.APLTV_FOLDERS) { send(res, 404, { error: "none" }); return; }
        cors(res);
        global.APLTV_FOLDERS(req, res);
        return;
    }
    // (2.0) APL TV's own torrent engine (BT above): for the screen itself only; its cache in the app's data folder
    if (path.indexOf("/bt/") === 0) {
        if (!local) { send(res, 403, { error: "local only" }); return; }
        if (path.indexOf("/bt/proxy/") === 0) { proxyStream(req, res, path, u); return; }      // (2.1.4) no torrent engine needed
        /* (2.1.3) the torrent engine is made at the first of these requests, not when the service loads: one of its lines
           stopped the whole service on Tizen 5.5 (Node 4), and most screens never use it */
        if (!BT) {
            try { BT = makeBT(); }
            catch (e) { log("bt: the torrent engine does not start here: " + e.message); send(res, 503, { error: "torrent engine: " + e.message }); return; }
        }
        if (!btReady) {
            btReady = true;
            // (2.0) a computer (desktop/): the user's own cache folder
            var deskDir = /^Desktop/.test(String(global.APLTV_PLATFORM || "")) ? (process.platform === "win32" ? (process.env.LOCALAPPDATA || os.tmpdir()) + "/APL TV/bt"
                : (process.env.XDG_CACHE_HOME || ((process.env.HOME || os.tmpdir()) + (process.platform === "darwin" ? "/Library/Caches" : "/.cache"))) + "/apl-tv/bt") : "";
            if (deskDir) { try { require("fs").mkdirSync(deskDir, { recursive: true }); } catch (e) {} }
            BT.setup({ log: log, noTmp: true, dirs: [deskDir].concat(btDirs()).filter(Boolean) });
        }
        var trs = [], bq = {};
        (u.split("?")[1] || "").split("&").forEach(function (kv) { var p = kv.split("="); if (p[0] === "tr") { try { trs.push(decodeURIComponent(p[1] || "")); } catch (e) {} } else if (p[0] === "n") bq.n = p[1]; });
        bq.tr = trs;
        BT.handle(req, res, path, bq);
        return;
    }
    if (path === "/stremio/engine") {
        if (!local) { send(res, 403, { error: "local only" }); return; }
        stremioEngine(function (r) { send(res, 200, r); });
        return;
    }

    if (path === "/" || path === "/s") {
        var good = sessionOk(q.k);
        if (q.k && !good) wrongCode();
        send(res, 200, phonePage(req.headers["accept-language"], good ? q.k : "", good, good && session.sealed, good && session.takesFiles), "text/html; charset=utf-8");
        return;
    }
    /* (2.5.5, #191) A playlist file chosen on the phone, in locked pieces (the app opens them): four at most wait here,
       the phone tries again until the app has taken them, so this service never holds the whole file */
    if (path === "/submit/part" && req.method === "POST") {
        readBody(req, 900000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !sessionOk(b.k)) { wrongCode(); send(res, 403, { ok: 0 }); return; }
            if (!session.takesFiles || typeof b.box !== "string" || !(b.n >= 0 && b.n < 400)) { send(res, 400, { ok: 0 }); return; }
            session.parts = session.parts || {};
            if (session.parts[b.n] === undefined && Object.keys(session.parts).length >= 4) { send(res, 429, { ok: 0 }); return; }
            session.parts[b.n] = b.box;
            session.at = Date.now();
            send(res, 200, { ok: 1 });
        });
        return;
    }
    if (path === "/submit" && req.method === "POST") {
        readBody(req, 60000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !sessionOk(b.k)) { wrongCode(); send(res, 403, { ok: 0 }); return; }
            var item;
            if (session.sealed) {
                // a sealed box (2.0): only the app on this screen has its key, and checks what is inside
                if (typeof b.box !== "string" || !b.box || b.box.length > 40000) { send(res, 400, { ok: 0 }); return; }
                item = { box: b.box };
            } else {
                // an app from before 2.0 (its page sends in clear): what an item may hold
                item = { type: b.type === "m3u" ? "m3u" : b.type === "stalker" ? "stalker" : b.type === "jellyfin" ? "jellyfin" : b.type === "plex" ? "plex" : b.type === "key" ? "key" : "xtream", name: String(b.name || "").slice(0, 80), epg: String(b.epg || "").slice(0, 2000) };
                if (b.tmdb) item.tmdb = String(b.tmdb).replace(/\s+/g, "").slice(0, 400);
                if (item.type === "m3u") item.url = String(b.url || "").slice(0, 4000);
                else if (item.type === "stalker") {
                    item.portal = String(b.portal || "").slice(0, 400); item.mac = String(b.mac || "").slice(0, 40);
                    ["sn", "id1", "id2"].forEach(function (k) { if (b[k]) item[k] = String(b[k]).slice(0, 200); });
                    if (/^MAG\d{3}$/.test(String(b.stb || "")) && b.stb !== "MAG250") item.stb = String(b.stb);
                }
                else { item.server = String(b.server || "").slice(0, 400); item.user = String(b.user || "").slice(0, 200); item.pass = String(b.pass || "").slice(0, 200); }
                if (b.ua && (item.type === "xtream" || item.type === "m3u")) item.ua = String(b.ua).slice(0, 200);      // (2.5, #130)
            }
            pending.push(item);
            if (pending.length > 5) pending.shift();
            log("phone sent a " + (item.box ? "sealed source" : item.type + " source"));
            send(res, 200, { ok: 1 });
        });
        return;
    }

    // the phone editor (its page, the playlist it edits, what it sends back)
    if (path === "/radio" || path.indexOf("/radio/") === 0) { radioRoute(req, res, path, q, local); return; }          // (2.5) js/radio.js
    if (path === "/yt") { send(res, 200, ytPage(), "text/html; charset=utf-8"); return; }
    if (path === "/edit") {
        var eok = editOk(q.k);
        if (q.k && !eok) editWrong();
        send(res, 200, editPage(req.headers["accept-language"], eok ? q.k : "", eok), "text/html; charset=utf-8");
        return;
    }
    if (path === "/edit/data") {
        if (!editOk(q.k)) { editWrong(); send(res, 403, { error: "expired" }); return; }
        send(res, 200, edit.data, "application/json; charset=utf-8");
        return;
    }
    if (path === "/edit/save" && req.method === "POST") {
        readBody(req, 6000000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !editOk(b.k) || !b.data) { editWrong(); send(res, 403, { ok: 0 }); return; }
            edit.saved = JSON.stringify(b.data);
            if (!b.auto) log("phone sent playlist changes");
            send(res, 200, { ok: 1 });
        });
        return;
    }

    // Everything below is for the app on this screen only
    if (!local) { send(res, 403, { error: "local only" }); return; }

    if (path === "/edit/start" && req.method === "POST") {
        readBody(req, 8000000, function (body) {
            if (!body) { send(res, 400, { error: "too big" }); return; }
            // (2.4) the code screen shown again while the phone is still at it: the same code, the phone goes on
            var same = !!(q.keep && edit && q.keep === edit.token && Date.now() - edit.at < EDIT_MS);
            edit = { token: same ? edit.token : newToken(), at: Date.now(), data: body, saved: same ? edit.saved : null, wrong: 0 };
            send(res, 200, { token: edit.token, sealed: 1, urls: lanAddresses().map(function (a) { return "http://" + a + ":" + PORT + "/edit?k=" + edit.token; }) });
        });
        return;
    }
    if (path === "/edit/pending") {
        var keepAt = edit && edit.at;
        if (!editOk(q.k)) { send(res, 200, { data: null, expired: true }); return; }
        var sv = edit.saved; edit.saved = null;
        // the TV still shows the code: it stays valid; (2.4) asked in the background (the code screen left): the phone's time
        if (!q.shown) edit.at = keepAt;
        send(res, 200, "{\"data\":" + (sv || "null") + "}", "application/json; charset=utf-8");
        return;
    }
    if (path === "/edit/close") { edit = null; send(res, 200, { ok: 1 }); return; }
    // timeshift (1.0.11)
    if (path === "/ts/start" && req.method === "POST") {
        readBody(req, 20000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !/^https?:\/\//i.test(String(b.url || ""))) { send(res, 400, { error: "no url" }); return; }
            tsStart(String(b.url), +b.max || 0, String(b.ua || "").slice(0, 200), /^https?:\/\//i.test(String(b.alt || "")) ? String(b.alt) : "", String(b.lang || "").slice(0, 120), !!b.raw, function (err, r) { if (err) send(res, 502, { error: err.message }); else send(res, 200, tsInfo(r)); });
        });
        return;
    }
    if (path === "/ts/info") { if (!tsRec || (q.id && q.id !== tsRec.id)) { send(res, 404, { error: "none" }); return; } send(res, 200, tsInfo(tsRec)); return; }
    if (path === "/ts/stream.ts") {
        if (!tsRec || (q.id && q.id !== tsRec.id)) { send(res, 404, { error: "none" }); return; }
        tsStream(req, res, +q.t || Date.now());
        return;
    }
    // (2.5.7) a channel kept as it is: its lists and its pieces
    if (path === "/ts/live.m3u8" || path === "/ts/v.m3u8" || path === "/ts/a.m3u8" || path.indexOf("/ts/p/") === 0) {
        if (!tsRec || !tsRec.raw || (q.id && q.id !== tsRec.id)) { send(res, 404, { error: "none" }); return; }
        rawServe(req, res, tsRec, path, q);
        return;
    }
    if (path === "/ts/stop") { tsStop(); send(res, 200, { ok: 1 }); return; }
    // (2.0, #80) recordings
    if (path === "/rec/list") {
        var rdir = recLoad();
        // (2.4) hls: this helper records HLS channels (an older one on a TV said nothing)
        send(res, 200, { dir: rdir ? rdir.replace(/^.*[\/\\](?=[^\/\\]+[\/\\]APL TV Recordings$)/, "") : null, usb: !!rdir && !/^Desktop/.test(String(global.APLTV_PLATFORM || "")), hls: 1,
                         list: rec.list.map(recPublic).sort(function (a, b) { return b.start - a.start; }) });
        return;
    }
    if (path === "/rec/add" && req.method === "POST") {
        readBody(req, 20000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !/^https?:\/\//i.test(String(b.url || "")) || !(+b.end > Date.now())) { send(res, 400, { error: "fields" }); return; }
            if (!recLoad()) { send(res, 409, { error: "no_drive" }); return; }
            var r = { id: Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), url: String(b.url), ch: String(b.ch || "").slice(0, 120), title: String(b.title || "").slice(0, 200),
                      logo: String(b.logo || "").slice(0, 500), start: Math.max(+b.start || 0, Date.now() - 60000), end: +b.end, state: "scheduled", bytes: 0 };
            // (2.4) the HLS address an Xtream .ts was made from, the playlist's User-Agent, the app's mark of the channel
            if (/^https?:\/\//i.test(String(b.alt || ""))) r.alt = String(b.alt);
            if (b.ua) r.ua = String(b.ua).slice(0, 200);
            if (b.tag) r.tag = String(b.tag).slice(0, 40);
            rec.list.push(r);
            if (r.start <= Date.now() + 1000) recBegin(r); else { recSchedule(r, Date.now()); recSave(); }
            stopLater();
            send(res, 200, { id: r.id, state: r.state });
        });
        return;
    }
    if ((path === "/rec/stop" || path === "/rec/delete") && req.method === "POST") {
        readBody(req, 2000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            recLoad();
            var r = b && rec.list.filter(function (x) { return x.id === b.id; })[0];
            if (!r) { send(res, 404, { error: "none" }); return; }
            if (rec.live[r.id] || rec.timers[r.id]) { r.stopped = true; recEnd(r, ""); }
            if (path === "/rec/delete") {
                try { require("fs").unlinkSync(recFile(r)); } catch (e) {}
                rec.list = rec.list.filter(function (x) { return x !== r; });
                if (r.at) recSaveAt(r.at); else recSave();
            }
            send(res, 200, { ok: 1 });
        });
        return;
    }
    var rf = /^\/rec\/file\/([a-z0-9]+)\.(ts|mp4)$/.exec(path);
    if (rf) {
        recLoad();
        var rr = rec.list.filter(function (x) { return x.id === rf[1]; })[0];
        if (!rr) { send(res, 404, { error: "none" }); return; }
        recServe(req, res, rr);
        return;
    }

    if (path === "/session" && req.method === "POST") {
        readBody(req, 2000, function (body) {
            var o = null;
            try { o = JSON.parse(body); } catch (e) {}
            // seal: the app puts a key in the QR code and opens the boxes (2.0); "sealed" in the answer: this service can
            session = { token: newToken(), at: Date.now(), wrong: 0, sealed: !!(o && o.seal), takesFiles: !!(o && o.seal && o.files) };
            pending = [];
            // files: a playlist chosen on the phone can come too (/submit/part)
            send(res, 200, { token: session.token, sealed: 1, files: 1, urls: lanAddresses().map(function (a) { return "http://" + a + ":" + PORT + "/?k=" + session.token; }) });
        });
        return;
    }
    if (path === "/session/close") { session = null; pending = []; send(res, 200, { ok: 1 }); return; }
    if (path === "/pending") {
        if (!sessionOk(q.k)) { send(res, 200, { items: [], expired: true }); return; }
        var items = pending, parts = session.parts; pending = [];
        session.parts = null;
        send(res, 200, parts ? { items: items, parts: parts } : { items: items });
        return;
    }
    /* A request with the headers a Stalker (MAG) portal wants: the TV's browser refuses to send a Cookie or
       a User-Agent of its own. Body: { url, headers }. Local only, like everything here. */
    if (path === "/px/hd" && req.method === "POST") {
        if (!isLocal(req)) { send(res, 403, { error: "local only" }); return; }
        readBody(req, 20000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !b.id) { send(res, 400, { error: "bad request" }); return; }
            var hd = {};
            Object.keys(b.headers || {}).forEach(function (k) { if (/^(cookie|user-agent|x-user-agent|authorization|referer|accept-language)$/i.test(k)) hd[k] = String(b.headers[k]).slice(0, 2000); });
            pxHeaders[String(b.id).slice(0, 80)] = hd;
            send(res, 200, { ok: 1 });
        });
        return;
    }
    if (path === "/px/fps") {
        if (!local || req.method !== "GET") { send(res, 403, { error: "local only" }); return; }
        var sample = validFpsId(q.f) && relayFps[q.f];
        send(res, 200, { fps: sample && Date.now() - sample.measured < 60000 && sample.fps || 0 }); return;
    }
    if (path === "/px" || path.indexOf("/px/f/") === 0) { pxServe(req, res, q); return; }
    if (path.indexOf("/hls/best/") === 0) { hlsBestServe(req, res, q); return; }
    if (path.indexOf("/mpa/f/") === 0) { mpaServe(req, res, q); return; }          // (2.4.2, #153)
    if (path === "/mpa/info") { send(res, 200, { ok: 1, state: (q.u && mpaSeen[q.u]) || "" }); return; }
    if (path === "/sget" && req.method === "POST") {
        readBody(req, 20000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !/^https?:\/\//i.test(b.url || "")) { send(res, 400, { error: "bad request" }); return; }
            var hd = {};
            Object.keys(b.headers || {}).forEach(function (k) { if (/^(cookie|user-agent|x-user-agent|authorization|referer|accept-language)$/i.test(k)) hd[k] = String(b.headers[k]).slice(0, 2000); });
            get(b.url, parseInt(b.t, 10) || 60000, function (err, r) {
                if (err) { log("stalker request failed " + redact(b.url) + ": " + err.message); send(res, 502, { error: err.message }); return; }
                cors(res);
                res.writeHead(r.status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
                r.body.pipe(res);
                r.body.on("error", function () { try { res.end(); } catch (e) {} });
            }, 0, false, hd);
        });
        return;
    }
    // (2.4.5, #148) js/player.js viaHelper: an MKV as HLS, for the player of this screen only
    if (path === "/mk/open" && req.method === "POST") {
        if (!isLocal(req)) { send(res, 403, { error: "local only" }); return; }
        readBody(req, 20000, function (body) {
            var b = null, m = mkReady();
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !/^https?:\/\//i.test(b.url || "")) { send(res, 400, { error: "bad request" }); return; }
            if (!m) { send(res, 200, { kind: "old", error: "Node " + process.versions.node }); return; }
            m.open(String(b.url), String(b.ua || "").replace(/[\r\n]/g, " ").slice(0, 200), function (o) { send(res, 200, o); }, { ts: /^(ts|ts0|bare)$/.test(b.box), fix: b.box === "ts" || b.box === "bare", bare: b.box === "bare" });
        });
        return;
    }
    if (path === "/mk/close") { if (MKV) MKV.close(q.id || ""); send(res, 200, { ok: 1 }); return; }
    if (path.indexOf("/mk/") === 0) {
        if (!MKV || !isLocal(req) || !MKV.handle(req, res, path)) send(res, 404, { error: "gone" });
        return;
    }
    // (2.4.4) js/player.js tryNames: under which player's name this video is given
    if (path === "/who" && req.method === "POST") {
        readBody(req, 20000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !/^https?:\/\//i.test(b.url || "") || !Array.isArray(b.names)) { send(res, 400, { error: "bad request" }); return; }
            who(String(b.url), b.names.slice(0, 6).map(function (n) { return String(n || "").replace(/[\r\n]/g, " ").slice(0, 200); }), function (r) { send(res, 200, r); });
        });
        return;
    }
    // (2.4) js/nuvio.js: a Nuvio provider's request, as the provider wrote it (nvFetch)
    if (path === "/nv/fetch" && req.method === "POST") {
        if (!isLocal(req)) { send(res, 403, { error: "local only" }); return; }
        readBody(req, 300000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !/^https?:\/\//i.test(b.url || "")) { send(res, 400, { error: "bad request" }); return; }
            var hd = {}, n = 0, m = String(b.method || "GET").toUpperCase();
            Object.keys(b.headers || {}).forEach(function (k) {
                if (++n > 40 || !/^[A-Za-z0-9-]{1,60}$/.test(k) || /^(host|connection|content-length|transfer-encoding|keep-alive|upgrade|te|trailer|proxy-.*)$/i.test(k)) return;
                hd[k] = String(b.headers[k]).replace(/[\r\n]/g, " ").slice(0, 4000);
            });
            if (!/^(GET|POST|HEAD|PUT|DELETE|OPTIONS)$/.test(m)) m = "GET";
            nvFetch({ url: String(b.url), method: m, headers: hd, body: typeof b.body === "string" && m !== "GET" && m !== "HEAD" ? b.body.slice(0, 250000) : "",
                      manual: b.redirect === "manual", t: Math.min(Math.max(parseInt(b.t, 10) || 20000, 1000), 60000), lan: !!b.lan }, function (err, r) {
                if (err) { send(res, 502, { error: err.message }); return; }
                send(res, 200, r);
            }, 0);
        });
        return;
    }
    if (path === "/fetch") {
        if (!/^https?:\/\//i.test(q.u || "")) { send(res, 400, { error: "bad url" }); return; }
        get(q.u, parseInt(q.t, 10) || 120000, function (err, r) {
            if (err) { log("fetch failed " + redact(q.u) + ": " + err.message); send(res, 502, { error: err.message }); return; }
            cors(res);
            res.writeHead(r.status, { "Content-Type": /json/i.test(r.type) ? "application/json; charset=utf-8" : "text/plain; charset=utf-8", "Cache-Control": "no-store" });
            r.body.pipe(res);
            r.body.on("error", function () { try { res.end(); } catch (e) {} });
        });
        return;
    }
    if (path === "/epg" && req.method === "POST") {
        readBody(req, 4000000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !/^https?:\/\//i.test(b.url || "")) { send(res, 400, { error: "bad request" }); return; }
            learnUa(b);
            var from = b.from || Date.now() - 3 * 3600 * 1000, to = b.to || Date.now() + 24 * 3600 * 1000;
            loadXmltv(b.url, function (err, e) {
                if (err) { send(res, 502, { error: err.message }); return; }
                // (2.0.3) plots only before descUntil (an app from before asks none: all of them, as it expects)
                var descUntil = typeof b.descUntil === "number" ? b.descUntil : Infinity;
                var want = b.ids || Object.keys(e.idx), out = {}, names = {};
                want.forEach(function (id) {
                    var list = guideProgs(e, id, from, to, descUntil);
                    if (list) out[id] = list;
                });
                if (b.names) names = e.names;
                e.used = Date.now();
                // (2.4, #138) a copy older than 3 hours (asked for with stale): its time, so the app asks again
                send(res, 200, { v: 2, chans: out, names: names, total: e.count, at: e.at, stale: !!e.stale });
            }, !!b.fresh, !!b.stale, b.wide ? { from: from, to: to } : null);
        });
        return;
    }
    /* (2.0.3) a provider's list, read here (xList above); the app's own address with its login: from the screen only */
    if (path === "/xlist" && req.method === "POST") {
        if (!local) { send(res, 403, { error: "local only" }); return; }
        readBody(req, 20000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !/^https?:\/\//i.test(b.url || "") || !XFIELDS[b.kind]) { send(res, 400, { error: "bad request" }); return; }
            xList(b.url, b.kind, typeof b.ua === "string" && b.ua.length < 200 ? b.ua : "", res, !!b.keep);
        });
        return;
    }
    // (2.4.2) a kept list's rows: by number, a category's, the ones a search finds (catQuery)
    if (path === "/stalker/catalog" && req.method === "POST") {
        if (!local || !req.headers.origin || !originOk(req)) { send(res, 403, { error: "app only" }); return; }
        readBody(req, 24000000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            stalkerDisk(b, res);
        });
        return;
    }
    if (path === "/xq" && req.method === "POST") {
        if (!local) { send(res, 403, { error: "local only" }); return; }
        readBody(req, 4000000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || typeof b.store !== "string") { send(res, 400, { error: "bad request" }); return; }
            catQuery(b, res);
        });
        return;
    }
    if (path === "/imdb" && req.method === "POST") {
        readBody(req, 200000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !b.ids || !b.ids.length) { send(res, 400, { error: "bad request" }); return; }
            loadImdb(function (err, tab) {
                if (err || !tab) { send(res, 502, { error: (err && err.message) || "no ratings" }); return; }
                var out = {};
                b.ids.slice(0, 2000).forEach(function (id) { var r = imdbFind(tab, id); if (r) out[id] = r; });
                send(res, 200, { ratings: out, at: tab.at });
            });
        });
        return;
    }
    if (path === "/epg/match" && req.method === "POST") {
        readBody(req, 2000000, function (body) {
            var b = null;
            try { b = JSON.parse(body); } catch (e) {}
            if (!b || !/^https?:\/\//i.test(b.url || "") || !b.names) { send(res, 400, { error: "bad request" }); return; }
            learnUa(b);
            matchXmltv(b.url, b.names, b.from || Date.now() - 4 * 3600 * 1000, b.to || Date.now() + 26 * 3600 * 1000, function (err, out, icons) {
                if (err) { send(res, 502, { error: err.message }); return; }
                send(res, 200, { chans: out, icons: icons || {} });
            });
        });
        return;
    }
    /* APL Launcher's Top Shelf: the app sends it (local only); the launcher on the same screen reads it.
       Kept in /tmp too, so it can be read while the service is asleep. No addresses or credentials in it. */
    if (path === "/shelf" && req.method === "POST") {
        if (!local) { send(res, 403, { error: "local only" }); return; }
        readBody(req, 200000, function (body) {
            try { shelf = JSON.parse(body); require("fs").writeFile("/tmp/apltv-shelf.json", JSON.stringify(shelf), function () {}); send(res, 200, { ok: 1 }); }
            catch (e) { send(res, 400, { error: "bad shelf" }); }
        });
        return;
    }
    if (path === "/shelf") {
        if (!local) { send(res, 403, { error: "local only" }); return; }
        if (shelf) { send(res, 200, shelf); return; }
        require("fs").readFile("/tmp/apltv-shelf.json", "utf8", function (err, txt) {
            if (err) { send(res, 404, { error: "no shelf yet" }); return; }
            try { shelf = JSON.parse(txt); send(res, 200, shelf); } catch (e) { send(res, 404, { error: "no shelf yet" }); }
        });
        return;
    }
    if (path === "/log" && req.method === "POST") {
        readBody(req, 200000, function (body) {
            try {
                var b = JSON.parse(body);
                devLog = !!b.dev;
                if (local) {
                    if (diagnosticsLog && !b.diagnostics && !devLog) logs.length = 0;
                    diagnosticsLog = !!b.diagnostics;
                }
                if (devLog || diagnosticsLog) {
                    (b.lines || []).forEach(function (l) { logs.push(String(l)); });
                    while (logs.length > 500) logs.shift();
                }
            } catch (e) {}
            send(res, 200, { ok: 1 });
        });
        return;
    }
    send(res, 404, { error: "not found" });
}

/* While testing, the PC reads the app's log here (only when the app turned it on) */
function devHandler(req, res) {
    var path = (req.url || "/").split("?")[0];
    // the page's own origin gets the CORS answer here too (a page served by the PC: iPhone APLiOS.devPage)
    if (req.headers.origin && originOk(req)) res._origin = req.headers.origin;
    if (path === "/hls-debug" && req.method === "GET" && diagnosticsLog && originOk(req)) {
        send(res, 200, logs.map(redact).join("\n") + "\n", "text/plain; charset=utf-8"); return true;
    }
    if (path === "/dev/log" && devLog) { send(res, 200, logs.map(redact).join("\n"), "text/plain; charset=utf-8"); return true; }
    // Test remote (development builds only): keys go to the app itself, not through the screen's input devices
    if (path === "/dev/key" && devLog && req.method === "POST") {
        readBody(req, 4000, function (body) {
            try { var b = JSON.parse(body); (b.keys || []).forEach(function (k) { devKeys.push(k); }); } catch (e) {}
            send(res, 200, { ok: 1, queued: devKeys.length });
        });
        return true;
    }
    if (path === "/dev/keys" && isLocal(req)) { var k = devKeys; devKeys = []; send(res, 200, { keys: k }); return true; }
    // (2.0) iOS development builds: the screen's picture as JPEG (ios/node/main.js APLTV_DEV_SHOT, which asks the app)
    if (path === "/dev/shot" && devLog && req.method === "GET" && typeof global.APLTV_DEV_SHOT === "function") {
        global.APLTV_DEV_SHOT(function (js) { devKeys.push("js:" + js); }, function (err, jpg) {
            if (err) { send(res, 504, { error: String(err) }); return; }
            res.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": jpg.length, "Cache-Control": "no-store" });
            res.end(jpg);
        });
        return true;
    }
    // Test of the automatic updates (development builds only): a version put in /tmp/apltv-update from the PC
    var um = /^\/dev\/update\/((?:js|css)\/[\w.-]+\.(?:js|css)|version\.json)$/.exec(path);
    if (um && devLog && req.method === "GET" && isLocal(req)) {
        require("fs").readFile("/tmp/apltv-update/" + um[1], "utf8", function (err, txt) {
            if (err) send(res, 404, { error: "not found" }); else send(res, 200, txt, "text/plain; charset=utf-8");
        });
        return true;
    }
    return false;
}
/* ---------- (2.0) APL TV's own torrent engine ----------
   A torrent from your Stremio addons plays without Stremio's app nor a debrid service. Written for APL TV from
   BitTorrent's own specifications (BEP 3 peers, BEP 5 DHT, BEP 9/10 metadata, BEP 11 peer exchange, BEP 15 UDP
   trackers), with Node's own modules only: nothing from outside.
     GET /bt/<info hash>/<file index>[?tr=tracker:udp://…]   the file, with byte ranges, its pieces fetched in the order
                                                               they are watched (-1: the biggest video of the torrent)
     GET /bt/stats                                            the swarms, as JSON
   The pieces are kept as small files in a rolling cache (the app's data folder, never /tmp, which is memory on a
   Samsung): the ones far behind what is watched go when it is full, and all of a torrent 2 minutes after its last
   request. Download only: the screen never sends anything to the others.
   (2.1.3) Made at the first /bt request (makeBT), not when the service loads: BT stays null until then. */
var BT = null;
// the torrent cache's folders on a TV: the app's data (flash) first (makeBT setup)
function btDirs() {
    return ["/opt/usr/home/owner/apps_rw/APLTVMedia/data/bt", process.env.HOME ? process.env.HOME + "/apps_rw/APLTVMedia/data/bt" : "",
            "/media/internal/.apltv-bt", "/media/developer/temp/apltv-bt"].filter(Boolean);
}
/* (2.4, #131) The pieces a helper stopped in the middle of a film left behind (the storage full, the TV turned off): they
   stayed on the TV until the next torrent. Cleared a moment after the helper starts, unless the engine already runs. */
function btLeftovers() {
    if (BT) return;
    var fs2 = require("fs"), n = 0;
    btDirs().forEach(function (d) {
        var list = [];
        try { list = fs2.readdirSync(d); } catch (e) { return; }
        list.forEach(function (h) {
            if (!/^[0-9a-f]{40}$/i.test(h)) return;
            var sub = d + "/" + h;
            try { fs2.readdirSync(sub).forEach(function (f) { try { fs2.unlinkSync(sub + "/" + f); } catch (e) {} }); fs2.rmdirSync(sub); n++; } catch (e) {}
        });
    });
    if (n) log("bt: " + n + " torrent cache folder(s) left from before removed");
}
function makeBT() {
    var net = require("net"), dgram = require("dgram"), fs = require("fs"), pth = require("path"), crypto = require("crypto");
    var FC = fs.constants || require("constants");          // (2.1.3) Node 4 has no fs.constants (Tizen 4.0 to 5.5)
    var http = require("http"), https = require("https"), os = require("os");
    var BLOCK = 16384, MAX_PEERS = 50, PIPE = 20, AHEAD = 48 * 1048576, IDLE_MS = 120000;
    var PEER_ID = Buffer.concat([Buffer.from("-AP0200-"), crypto.randomBytes(12)]);
    var DEFAULT_TRACKERS = ["udp://tracker.opentrackr.org:1337/announce", "udp://open.demonii.com:1337/announce", "udp://open.stealth.si:80/announce",
        "udp://tracker.torrent.eu.org:451/announce", "udp://exodus.desync.com:6969/announce", "udp://tracker.openbittorrent.com:6969/announce",
        "udp://explodie.org:6969/announce", "udp://tracker.dler.org:6969/announce", "udp://opentracker.i2p.rocks:6969/announce"];
    var DHT_BOOT = [["router.bittorrent.com", 6881], ["dht.transmissionbt.com", 6881], ["router.utorrent.com", 6881], ["dht.libtorrent.org", 25401]];
    var log = function () {}, cacheDir = null, cacheMax = 700 * 1048576, torrents = {};
    /* (2.4, #131) The cache's size: a third of the free space, 150 MB to 2 GB, and always 200 MB left to the TV. A Samsung's
       helper (Node 4 to 16) has no fs.statfs (Node 18.15): it kept 700 MB whatever the TV had, and a 2018 TV said
       "Insufficient storage space" in the middle of a film. The system's df says it there; unknown: 150 MB. Measured again
       at each torrent and every 2 minutes while one downloads; a full storage (ENOSPC) shrinks it at once. */
    var CACHE_MIN = 150 * 1048576, CACHE_TOP = 2048 * 1048576, KEEP_FREE = 200 * 1048576, measuredAt = 0, measuring = false, fullSaid = false;
    function dfFree(out) {
        // "Filesystem 1024-blocks Used Available Capacity Mounted on" then the numbers: Available is the number before the
        // percentage (a busybox df without -P puts a long device name on a line of its own)
        var w = String(out || "").trim().split(/\r?\n/).slice(1).join(" ").trim().split(/\s+/);
        for (var i = 1; i < w.length; i++) if (/^\d+%$/.test(w[i]) && /^\d+$/.test(w[i - 1])) return +w[i - 1] * 1024;
        return null;
    }
    function freeSpace(dir, cb) {
        if (fs.statfs) { fs.statfs(dir, function (err, st) { cb(!err && st ? st.bavail * st.bsize : null, "statfs"); }); return; }
        var cp = null;
        try { cp = require("child_process"); } catch (e) { cb(null, ""); return; }
        function df(args, next) {
            try { cp.execFile("df", args.concat([dir]), { timeout: 4000 }, function (err, out) { var f = err ? null : dfFree(out); if (f === null && next) next(); else cb(f, "df"); }); }
            catch (e) { if (next) next(); else cb(null, ""); }
        }
        df(["-P", "-k"], function () { df(["-k"], null); });
    }
    function cachedBytes() { var t = 0; Object.keys(torrents).forEach(function (h) { t += torrents[h].diskBytes; }); return t; }
    function sizeFor(free) {
        if (free === null || !(free >= 0)) return CACHE_MIN;
        var room = free + cachedBytes(), want = Math.max(CACHE_MIN, Math.min(CACHE_TOP, Math.floor(room / 3)));
        return Math.max(32 * 1048576, Math.min(want, room - KEEP_FREE));
    }
    function measure(why) {
        if (!cacheDir || measuring) return;
        measuring = true; measuredAt = Date.now();
        freeSpace(cacheDir, function (free, how) {
            measuring = false;
            var before = cacheMax;
            cacheMax = sizeFor(free);
            if (why || Math.abs(before - cacheMax) > 32 * 1048576)
                log("bt: cache " + cacheDir + ", up to " + Math.round(cacheMax / 1048576) + " MB (" + (free === null ? "free space unknown" : Math.round(free / 1048576) + " MB free, by " + how) + ")");
            if (cacheMax < before) Object.keys(torrents).forEach(function (h) { if (torrents[h].info) torrents[h].trim(); });
        });
    }
    // the storage is full: the cache keeps half of what it has (32 MB at least), until the next measure says more
    function storageFull(t, err) {
        var had = cachedBytes();
        cacheMax = Math.max(32 * 1048576, Math.min(cacheMax, Math.floor(had / 2)));
        if (!fullSaid) { fullSaid = true; log("bt " + t.short + ": the storage is full (" + (err && err.code || err) + "): cache down to " + Math.round(cacheMax / 1048576) + " MB"); }
        Object.keys(torrents).forEach(function (h) { if (torrents[h].info) torrents[h].trim(); });
        measuredAt = Date.now();
    }

    /* ---------- bencode ---------- */
    function bdec(b, i) {
        var c = b[i], e, j, l, d, k, v;
        if (c === 0x69) { e = b.indexOf(0x65, i); return { v: parseInt(b.toString("ascii", i + 1, e), 10), end: e + 1 }; }
        if (c === 0x6c) { l = []; j = i + 1; while (b[j] !== 0x65) { if (j >= b.length) throw new Error("bencode"); v = bdec(b, j); l.push(v.v); j = v.end; } return { v: l, end: j + 1 }; }
        if (c === 0x64) {
            d = {}; j = i + 1;
            while (b[j] !== 0x65) { if (j >= b.length) throw new Error("bencode"); k = bdec(b, j); v = bdec(b, k.end); d[k.v.toString("binary")] = v.v; if (k.v.toString() === "info") d.__info = [k.end, v.end]; j = v.end; }
            return { v: d, end: j + 1 };
        }
        e = b.indexOf(0x3a, i);
        if (e < 0) throw new Error("bencode");
        var n = parseInt(b.toString("ascii", i, e), 10);
        if (!(n >= 0) || e + 1 + n > b.length) throw new Error("bencode");
        return { v: b.slice(e + 1, e + 1 + n), end: e + 1 + n };
    }
    function benc(x) {
        if (Buffer.isBuffer(x)) return Buffer.concat([Buffer.from(x.length + ":"), x]);
        if (typeof x === "string") return benc(Buffer.from(x));
        if (typeof x === "number") return Buffer.from("i" + Math.floor(x) + "e");
        if (Array.isArray(x)) return Buffer.concat([Buffer.from("l")].concat(x.map(benc), [Buffer.from("e")]));
        var parts = [Buffer.from("d")];
        Object.keys(x).filter(function (k) { return x[k] !== undefined; }).sort().forEach(function (k) { parts.push(benc(k), benc(x[k])); });
        parts.push(Buffer.from("e"));
        return Buffer.concat(parts);
    }
    function compactPeers(buf) {
        var out = [];
        for (var i = 0; i + 6 <= buf.length; i += 6) out.push(buf[i] + "." + buf[i + 1] + "." + buf[i + 2] + "." + buf[i + 3] + ":" + buf.readUInt16BE(i + 4));
        return out;
    }

    /* ---------- trackers (UDP: BEP 15, HTTP: BEP 3) ---------- */
    function announceUdp(t, url) {
        var m = /^udp:\/\/([^:\/]+):(\d+)/i.exec(url);
        if (!m) return;
        var sock = dgram.createSocket("udp4"), tid = crypto.randomBytes(4), done = false;
        function end() { if (!done) { done = true; try { sock.close(); } catch (e) {} } }
        var timer = setTimeout(end, 12000);
        sock.on("error", end);
        sock.on("message", function (msg) {
            if (msg.length < 8 || msg.readUInt32BE(4) !== tid.readUInt32BE(0)) return;
            var action = msg.readUInt32BE(0);
            if (action === 0 && msg.length >= 16) {
                var conn = msg.slice(8, 16);
                tid = crypto.randomBytes(4);
                var a = Buffer.alloc(98);
                conn.copy(a, 0); a.writeUInt32BE(1, 8); tid.copy(a, 12); t.hashBuf.copy(a, 16); PEER_ID.copy(a, 36);
                a.writeUInt32BE(0, 56); a.writeUInt32BE(0, 60);                      // downloaded
                a.writeUInt32BE(0, 64); a.writeUInt32BE(t.info ? 1 : 0x7fffffff, 68); // left
                a.writeUInt32BE(0, 72); a.writeUInt32BE(0, 76);                      // uploaded
                a.writeUInt32BE(2, 80); a.writeUInt32BE(0, 84); crypto.randomBytes(4).copy(a, 88);
                a.writeInt32BE(-1, 92); a.writeUInt16BE(6881, 96);
                sock.send(a, 0, a.length, +m[2], m[1]);
            } else if (action === 1 && msg.length >= 20) {
                var peers = compactPeers(msg.slice(20));
                t.addPeers(peers, "tracker");
                clearTimeout(timer); end();
            } else if (action === 3) { clearTimeout(timer); end(); }
        });
        var c = Buffer.alloc(16);
        c.writeUInt32BE(0x417, 0); c.writeUInt32BE(0x27101980, 4); c.writeUInt32BE(0, 8); tid.copy(c, 12);
        try { sock.send(c, 0, c.length, +m[2], m[1]); } catch (e) { end(); }
    }
    function pct(buf) { var s = ""; for (var i = 0; i < buf.length; i++) s += "%" + (buf[i] < 16 ? "0" : "") + buf[i].toString(16); return s; }
    function announceHttp(t, url) {
        var u = url + (url.indexOf("?") >= 0 ? "&" : "?") + "info_hash=" + pct(t.hashBuf) + "&peer_id=" + pct(PEER_ID) + "&port=6881&uploaded=0&downloaded=0&left=" + (t.info ? 1 : 1e12) + "&compact=1&event=started&numwant=80";
        var lib = /^https:/i.test(u) ? https : http;
        try {
            var req = lib.get(reqOpts(u, { timeout: 12000 }), function (res) {     // (2.0.1) (options, callback): old Node too
                var parts = [];
                res.on("data", function (d) { parts.push(d); });
                res.on("end", function () {
                    try {
                        var r = bdec(Buffer.concat(parts), 0).v;
                        if (Buffer.isBuffer(r.peers)) t.addPeers(compactPeers(r.peers), "tracker");
                        else if (Array.isArray(r.peers)) t.addPeers(r.peers.map(function (p) { return p.ip.toString() + ":" + p.port; }), "tracker");
                    } catch (e) {}
                });
            });
            req.setTimeout(12000);       // (2.1.3) the option alone does nothing before Node 6.8
            req.on("timeout", function () { req.abort(); });
            req.on("error", function () {});
        } catch (e) {}
    }

    /* ---------- the DHT (BEP 5): who has this torrent ----------
       get_peers from the routers, then from the nodes nearest the torrent's hash, until enough peers or 300 asks */
    function dhtLookup(t) {
        var sock = dgram.createSocket("udp4"), id = crypto.randomBytes(20), asked = {}, cands = [], inflight = 0, total = 0, done = false;
        function dist(nid) { var d = Buffer.alloc(20); for (var i = 0; i < 20; i++) d[i] = nid[i] ^ t.hashBuf[i]; return d; }
        function ask(host, port) {
            var key = host + ":" + port;
            if (asked[key] || done || total >= 300) return;
            asked[key] = 1; total++; inflight++;
            var tx = crypto.randomBytes(2), q = benc({ t: tx, y: "q", q: "get_peers", a: { id: id, info_hash: t.hashBuf } });
            try { sock.send(q, 0, q.length, port, host); } catch (e) {}
            setTimeout(function () { inflight--; pump(); }, 1500);
        }
        function pump() {
            if (done) return;
            if (t.dead || t.peerCount() >= MAX_PEERS || (total >= 300 && inflight <= 0)) { finish(); return; }
            cands.sort(function (a, b) { return Buffer.compare(a.d, b.d); });
            while (inflight < 8 && cands.length) { var c = cands.shift(); ask(c.host, c.port); }
            if (!cands.length && inflight <= 0) finish();
        }
        function finish() { if (done) return; done = true; try { sock.close(); } catch (e) {} log("bt " + t.short + ": DHT done, " + total + " nodes asked"); }
        sock.on("error", function () { finish(); });
        sock.on("message", function (msg) {
            var r;
            try { r = bdec(msg, 0).v; } catch (e) { return; }
            var a = r.r;
            if (!a) return;
            if (Array.isArray(a.values)) t.addPeers(a.values.reduce(function (acc, v) { return acc.concat(compactPeers(v)); }, []), "DHT");
            if (Buffer.isBuffer(a.nodes)) for (var i = 0; i + 26 <= a.nodes.length; i += 26) {
                var nid = a.nodes.slice(i, i + 20), host = a.nodes[i + 20] + "." + a.nodes[i + 21] + "." + a.nodes[i + 22] + "." + a.nodes[i + 23], port = a.nodes.readUInt16BE(i + 24);
                if (port && !asked[host + ":" + port]) cands.push({ d: dist(nid), host: host, port: port });
            }
            if (cands.length > 400) { cands.sort(function (x, y) { return Buffer.compare(x.d, y.d); }); cands.length = 200; }
            pump();
        });
        sock.bind(0, function () { DHT_BOOT.forEach(function (b) { ask(b[0], b[1]); }); });
        setTimeout(finish, 60000);
    }

    /* ---------- one peer ---------- */
    function Peer(t, addr) {
        var self = this, hp = addr.split(":");
        this.t = t; this.addr = addr; this.buf = Buffer.alloc(0); this.shook = false; this.choked = true; this.have = null; this.inflight = {}; this.nInflight = 0;
        this.ext = {}; this.got = 0; this.at = Date.now();
        this.sock = net.connect({ host: hp[0], port: +hp[1] });
        this.sock.setTimeout(10000);
        this.sock.on("connect", function () {
            self.sock.setTimeout(60000);
            var res = Buffer.alloc(8); res[5] = 0x10;                      // the extension protocol (BEP 10)
            self.sock.write(Buffer.concat([Buffer.from([19]), Buffer.from("BitTorrent protocol"), res, t.hashBuf, PEER_ID]));
        });
        this.sock.on("data", function (d) { self.buf = self.buf.length ? Buffer.concat([self.buf, d]) : d; try { self.parse(); } catch (e) { self.close(); } });
        this.sock.on("timeout", function () { self.close(); });
        this.sock.on("error", function () { self.close(); });
        this.sock.on("close", function () { self.close(); });
    }
    Peer.prototype.send = function (id, payload) {
        if (this.dead) return;
        var p = payload || Buffer.alloc(0), h = Buffer.alloc(5);
        h.writeUInt32BE(p.length + 1, 0); h[4] = id;
        try { this.sock.write(Buffer.concat([h, p])); } catch (e) {}
    };
    Peer.prototype.close = function () {
        if (this.dead) return;
        this.dead = true;
        try { this.sock.destroy(); } catch (e) {}
        var t = this.t;
        Object.keys(this.inflight).forEach(function (k) { t.unrequest(k); });
        t.dropPeer(this);
    };
    Peer.prototype.hasPiece = function (i) { return !!this.have && !!(this.have[i >> 3] & (0x80 >> (i & 7))); };
    Peer.prototype.parse = function () {
        var t = this.t;
        if (!this.shook) {
            if (this.buf.length < 68) return;
            if (this.buf[0] !== 19 || this.buf.slice(28, 48).compare(t.hashBuf) !== 0) { this.close(); return; }
            this.shook = true;
            this.extOk = !!(this.buf[25] & 0x10);
            this.buf = this.buf.slice(68);
            if (this.extOk) this.send(20, Buffer.concat([Buffer.from([0]), benc({ m: { ut_metadata: 1, ut_pex: 2 }, v: "APL TV", reqq: 250 })]));
            this.send(2);                                                // interested
        }
        while (this.buf.length >= 4) {
            var len = this.buf.readUInt32BE(0);
            if (len > 1048576 + 64) { this.close(); return; }
            if (this.buf.length < 4 + len) return;
            var msg = this.buf.slice(4, 4 + len);
            this.buf = this.buf.slice(4 + len);
            if (len) this.onMessage(msg[0], msg.slice(1));
            if (this.dead) return;
        }
    };
    Peer.prototype.onMessage = function (id, p) {
        var t = this.t;
        switch (id) {
            case 0: this.choked = true; var self = this; Object.keys(this.inflight).forEach(function (k) { t.unrequest(k); }); this.inflight = {}; this.nInflight = 0; break;
            case 1: this.choked = false; t.fill(this); break;
            case 4: if (!this.have && t.info) this.have = Buffer.alloc(Math.ceil(t.nPieces / 8)); if (this.have) { var i = p.readUInt32BE(0); this.have[i >> 3] |= 0x80 >> (i & 7); t.fill(this); } else this.pendingHave = (this.pendingHave || []).concat([p.readUInt32BE(0)]); break;
            case 5: this.have = Buffer.from(p); t.fill(this); break;
            case 7: t.onBlock(this, p.readUInt32BE(0), p.readUInt32BE(4), p.slice(8)); break;
            case 20: this.onExt(p[0], p.slice(1)); break;
        }
    };
    Peer.prototype.onExt = function (eid, p) {
        var t = this.t, r, d;
        try { r = bdec(p, 0); } catch (e) { return; }
        d = r.v;
        if (eid === 0) {
            var m = d.m || {};
            this.ext.ut_metadata = m.ut_metadata; this.ext.ut_pex = m.ut_pex;
            if (d.metadata_size > 0 && d.metadata_size < 16 * 1048576) t.metaSize(d.metadata_size);
            if (!t.info && this.ext.ut_metadata) t.askMeta(this);
            return;
        }
        if (eid === 1) {                                                  // ut_metadata (our id 1)
            if (d.msg_type === 1) t.onMeta(this, d.piece, p.slice(r.end));
            else if (d.msg_type === 2) this.noMeta = true;
            return;
        }
        if (eid === 2 && Buffer.isBuffer(d.added)) t.addPeers(compactPeers(d.added), "PEX");    // ut_pex (our id 2)
    };
    Peer.prototype.request = function (i, begin, len) {
        var b = Buffer.alloc(12);
        b.writeUInt32BE(i, 0); b.writeUInt32BE(begin, 4); b.writeUInt32BE(len, 8);
        this.send(6, b);
    };

    /* ---------- one torrent ---------- */
    function Torrent(hash, trackers) {
        this.hash = hash; this.short = hash.slice(0, 8); this.hashBuf = Buffer.from(hash, "hex");
        this.trackers = trackers.concat(DEFAULT_TRACKERS).filter(function (u, i, a) { return a.indexOf(u) === i; });
        this.peers = {}; this.cands = []; this.seen = {};
        this.info = null; this.meta = null; this.metaWait = [];
        this.readers = []; this.used = Date.now(); this.born = Date.now();
        this.dir = cacheDir ? pth.join(cacheDir, hash) : null;
        this.onDisk = {}; this.diskBytes = 0; this.got = 0; this.speedLog = [];
        try { if (this.dir) fs.mkdirSync(this.dir); } catch (e) {}
        var self = this;
        this.announce();
        dhtLookup(this);
        this.timer = setInterval(function () { self.tick(); }, 2000);
        this.ann = setInterval(function () { if (self.peerCount() < MAX_PEERS / 2) { self.announce(); dhtLookup(self); } }, 90000);
        log("bt " + this.short + ": started, " + this.trackers.length + " trackers");
    }
    Torrent.prototype.announce = function () {
        var self = this;
        this.trackers.forEach(function (u) { if (/^udp:/i.test(u)) announceUdp(self, u); else if (/^https?:/i.test(u)) announceHttp(self, u); });
    };
    Torrent.prototype.peerCount = function () { return Object.keys(this.peers).length; };
    Torrent.prototype.addPeers = function (list, from) {
        var n = 0, self = this;
        list.forEach(function (a) { if (!self.seen[a] && !/^0\.|:0$/.test(a)) { self.seen[a] = 1; self.cands.push(a); n++; } });
        if (n && !this.saidPeers) { this.saidPeers = true; log("bt " + this.short + ": first peers from " + from + " after " + (Date.now() - this.born) + " ms"); }
        this.connect();
    };
    Torrent.prototype.connect = function () {
        while (!this.dead && this.peerCount() < MAX_PEERS && this.cands.length) {
            var a = this.cands.shift();
            this.peers[a] = new Peer(this, a);
        }
    };
    Torrent.prototype.dropPeer = function (p) { if (this.peers[p.addr] === p) delete this.peers[p.addr]; var self = this; setTimeout(function () { self.connect(); }, 50); };

    /* the metadata (BEP 9): the info dictionary in 16 KiB parts, checked against the torrent's hash */
    Torrent.prototype.metaSize = function (n) { if (!this.meta && !this.info) this.meta = { size: n, parts: [], got: 0, asked: {} }; };
    Torrent.prototype.askMeta = function (p) {
        var m = this.meta;
        if (!m || this.info || p.noMeta) return;
        var count = Math.ceil(m.size / BLOCK), now = Date.now();
        p.metaAsked = p.metaAsked || {};
        for (var i = 0; i < count; i++) {
            var a = m.asked[i] || (m.asked[i] = { n: 0, at: 0 });
            if (m.parts[i] || p.metaAsked[i] || (a.n >= 3 && now - a.at < 3000)) continue;
            if (a.n >= 3) a.n = 0;
            a.n++; a.at = now; p.metaAsked[i] = 1;
            p.send(20, Buffer.concat([Buffer.from([p.ext.ut_metadata]), benc({ msg_type: 0, piece: i })]));
        }
    };
    Torrent.prototype.onMeta = function (p, i, data) {
        var m = this.meta;
        if (!m || this.info || m.parts[i]) return;
        m.parts[i] = data; m.got++;
        if (m.got < Math.ceil(m.size / BLOCK)) return;
        var raw = Buffer.concat(m.parts).slice(0, m.size);
        if (crypto.createHash("sha1").update(raw).digest("hex") !== this.hash) { log("bt " + this.short + ": bad metadata, asked again"); this.meta = { size: m.size, parts: [], got: 0, asked: {} }; return; }
        this.setInfo(bdec(raw, 0).v);
    };
    Torrent.prototype.setInfo = function (info) {
        var name = (info["name.utf-8"] || info.name || Buffer.from("")).toString(), plen = info["piece length"], files = [], off = 0;
        if (Array.isArray(info.files)) info.files.forEach(function (f) {
            var path = (f["path.utf-8"] || f.path || []).map(function (x) { return x.toString(); }).join("/");
            files.push({ name: path, length: f.length, offset: off }); off += f.length;
        });
        else { files.push({ name: name, length: info.length, offset: 0 }); off = info.length; }
        this.info = { name: name, plen: plen, files: files, total: off, hashes: info.pieces };
        this.nPieces = Math.ceil(off / plen);
        this.done = Buffer.alloc(Math.ceil(this.nPieces / 8));
        this.prog = {};                     // piece -> { got: [], n, have: count, req: { block: [peer, time] } }
        log("bt " + this.short + ": metadata after " + (Date.now() - this.born) + " ms: " + name + ", " + files.length + " file(s), " + Math.round(off / 1048576) + " MB, pieces of " + Math.round(plen / 1024) + " KB");
        var self = this;
        Object.keys(this.peers).forEach(function (k) { var p = self.peers[k]; if (p.pendingHave && !p.have) { p.have = Buffer.alloc(Math.ceil(self.nPieces / 8)); p.pendingHave.forEach(function (i) { p.have[i >> 3] |= 0x80 >> (i & 7); }); } });
        this.metaWait.splice(0).forEach(function (fn) { fn(); });
        Object.keys(this.peers).forEach(function (k) { self.fill(self.peers[k]); });
    };
    Torrent.prototype.whenInfo = function (fn) { if (this.info) fn(); else this.metaWait.push(fn); };

    /* pieces */
    Torrent.prototype.has = function (i) { return !!(this.done[i >> 3] & (0x80 >> (i & 7))); };
    Torrent.prototype.pieceLen = function (i) { return i === this.nPieces - 1 ? this.info.total - i * this.info.plen : this.info.plen; };
    /* the pieces wanted now, in order: for each reader, from where it reads up to AHEAD further, then the end of its
       file (a container's index: MP4's moov, MKV's cues) */
    Torrent.prototype.wanted = function () {
        var self = this, out = [], seen = {};
        function add(i) { if (i >= 0 && i < self.nPieces && !seen[i]) { seen[i] = 1; if (!self.has(i)) out.push(i); } }
        this.readers.forEach(function (r) {
            var a = Math.floor(r.pos / self.info.plen), b = Math.floor(Math.min(r.fileEnd - 1, r.pos + AHEAD) / self.info.plen);
            for (var i = a; i <= b; i++) add(i);
        });
        this.readers.forEach(function (r) { var last = Math.floor((r.fileEnd - 1) / self.info.plen); add(last); add(last - 1); });
        return out;
    };
    Torrent.prototype.fill = function (p) {
        if (!this.info || p.choked || p.dead || !p.have) return;
        var want = this.wantList || (this.wantList = this.wanted()), now = Date.now();
        for (var w = 0; w < want.length && p.nInflight < PIPE; w++) {
            var i = want[w];
            if (!p.hasPiece(i) || this.has(i)) continue;
            var pr = this.prog[i] || (this.prog[i] = { n: Math.ceil(this.pieceLen(i) / BLOCK), got: {}, have: 0, req: {} });
            // the first wanted piece: a block slow at another peer is asked here too (end of a piece, a slow peer)
            var urgent = w < 2;
            for (var b = 0; b < pr.n && p.nInflight < PIPE; b++) {
                if (pr.got[b]) continue;
                var rq = pr.req[b];
                if (rq && rq[0] === p) continue;
                if (rq && !(urgent && now - rq[1] > 3000) && now - rq[1] < 20000) continue;
                pr.req[b] = [p, now];
                var k = i + ":" + b;
                p.inflight[k] = now; p.nInflight++;
                p.request(i, b * BLOCK, Math.min(BLOCK, this.pieceLen(i) - b * BLOCK));
            }
        }
    };
    Torrent.prototype.unrequest = function (k) {
        var ib = k.split(":"), pr = this.prog && this.prog[ib[0]];
        if (pr && pr.req[ib[1]]) delete pr.req[ib[1]];
    };
    Torrent.prototype.onBlock = function (p, i, begin, data) {
        var k = i + ":" + (begin / BLOCK);
        if (p.inflight[k]) { delete p.inflight[k]; p.nInflight--; }
        p.got += data.length; this.got += data.length;
        var pr = this.prog && this.prog[i], b = begin / BLOCK;
        if (!pr || pr.got[b] || this.has(i) || !this.dir) { this.fill(p); return; }
        pr.got[b] = 1; pr.have++;
        delete pr.req[b];
        var self = this;
        pr.writes = (pr.writes || 0) + 1;
        function write(fd) {
            fs.write(fd, data, 0, data.length, begin, function (err) {
                pr.writes--;
                // (2.4, #131) not written: the piece fails its check and is asked again; a full storage shrinks the cache
                if (err && err.code === "ENOSPC") storageFull(self, err);
                if (pr.have === pr.n && !pr.writes) { var f = pr.fd; pr.fd = null; fs.close(f, function () { self.verify(i); }); }
            });
        }
        if (pr.fd) write(pr.fd);
        else {
            (pr.queue = pr.queue || []).push(write);
            if (!pr.opening) {
                pr.opening = true;
                fs.open(pth.join(this.dir, String(i)), FC.O_RDWR | FC.O_CREAT, 420, function (err, fd) {
                    pr.opening = false;
                    /* (2.4, #131) its blocks counted as received stayed so: the piece was never asked again and the film stopped
                       there. Forgotten now, asked again later. */
                    if (err) {
                        log("bt " + self.short + ": cache write: " + err.message); pr.queue = [];
                        if (self.prog && self.prog[i] === pr) { delete self.prog[i]; self.wantList = null; }
                        if (err.code === "ENOSPC") storageFull(self, err);
                        return;
                    }
                    pr.fd = fd;
                    pr.queue.splice(0).forEach(function (w) { w(fd); });
                });
            }
        }
        this.fill(p);
    };
    Torrent.prototype.verify = function (i) {
        var self = this, file = pth.join(this.dir, String(i)), h = crypto.createHash("sha1"), s = fs.createReadStream(file);
        s.on("data", function (d) { h.update(d); });
        s.on("error", function () {});
        s.on("end", function () {
            var ok = h.digest().compare(self.info.hashes.slice(i * 20, i * 20 + 20)) === 0;
            delete self.prog[i];
            if (!ok) { log("bt " + self.short + ": piece " + i + " damaged, asked again"); try { fs.unlinkSync(file); } catch (e) {} self.wantList = null; return; }
            self.done[i >> 3] |= 0x80 >> (i & 7);
            self.onDisk[i] = Date.now(); self.diskBytes += self.pieceLen(i);
            self.wantList = null;
            self.readers.forEach(function (r) { if (r.wake) r.wake(); });
            if (self.subs) self.subs.run();                                      // (2.0) the subtitles in this piece
            self.trim();
            Object.keys(self.peers).forEach(function (k) { self.fill(self.peers[k]); });
        });
    };
    /* the rolling cache: over its size, the pieces furthest behind every reader go first */
    Torrent.prototype.trim = function () {
        var total = 0, self = this;
        Object.keys(torrents).forEach(function (h) { total += torrents[h].diskBytes; });
        if (total <= cacheMax) return;
        var low = Infinity;
        this.readers.forEach(function (r) { low = Math.min(low, Math.floor(r.pos / self.info.plen)); });
        if (low === Infinity) low = 0;
        var keys = Object.keys(this.onDisk).map(Number).filter(function (i) { return i < low - 1; }).sort(function (a, b) { return a - b; });
        /* (2.4, #131) then, still over it (a smaller cache, or a jump back in the film), the pieces outside every reader's
           next AHEAD bytes, the furthest first */
        // (a reader's last two pieces stay: wanted() always asks for them, its file's index)
        var plen = this.info.plen, near = function (i) { return self.readers.some(function (r) { var a = Math.floor(r.pos / plen), e = Math.floor((r.fileEnd - 1) / plen); return (i >= a && i <= a + Math.ceil(AHEAD / plen)) || i >= e - 1 && i <= e; }); };
        var far = !this.readers.length ? [] : Object.keys(this.onDisk).map(Number).filter(function (i) { return i >= low - 1 && !near(i); }).sort(function (a, b) { return b - a; });
        keys = keys.concat(far);
        while (total > cacheMax * 0.9 && keys.length) {
            var i = keys.shift();
            try { fs.unlinkSync(pth.join(this.dir, String(i))); } catch (e) {}
            this.done[i >> 3] &= ~(0x80 >> (i & 7));
            delete this.onDisk[i]; this.diskBytes -= this.pieceLen(i); total -= this.pieceLen(i);
        }
    };
    Torrent.prototype.tick = function () {
        var self = this, now = Date.now();
        this.speedLog.push([now, this.got]); if (this.speedLog.length > 6) this.speedLog.shift();
        if (!this.readers.length && now - this.used > IDLE_MS) { this.destroy(); return; }
        if (now - measuredAt > 120000) measure();                   // (2.4, #131) the free space, again
        if (this.info) {
            this.wantList = null;
            Object.keys(this.peers).forEach(function (k) {
                var p = self.peers[k];
                Object.keys(p.inflight).forEach(function (q) { if (now - p.inflight[q] > 25000) { delete p.inflight[q]; p.nInflight--; self.unrequest(q); } });
                self.fill(p);
            });
        }
        else Object.keys(this.peers).forEach(function (k) { var p = self.peers[k]; if (p.ext.ut_metadata) self.askMeta(p); });
        this.connect();
    };
    Torrent.prototype.speed = function () { var l = this.speedLog; return l.length > 1 ? Math.round((l[l.length - 1][1] - l[0][1]) * 1000 / Math.max(1, l[l.length - 1][0] - l[0][0])) : 0; };
    Torrent.prototype.destroy = function () {
        if (this.dead) return;
        this.dead = true;
        clearInterval(this.timer); clearInterval(this.ann);
        var self = this;
        Object.keys(this.peers).forEach(function (k) { self.peers[k].close(); });
        Object.keys(this.prog || {}).forEach(function (i) { var pr = self.prog[i]; if (pr.fd) try { fs.closeSync(pr.fd); } catch (e) {} });
        if (this.subs) this.subs.close();
        delete torrents[this.hash];
        rmdir(this.dir);
        log("bt " + this.short + ": stopped, " + Math.round(this.got / 1048576) + " MB received");
    };
    function rmdir(d) { if (!d) return; try { fs.readdirSync(d).forEach(function (f) { try { fs.unlinkSync(pth.join(d, f)); } catch (e) {} }); fs.rmdirSync(d); } catch (e) {} }

    /* ---------- (2.0) the subtitles inside an .mkv, for the screens that skip them ----------
       Samsung's player lists no ASS/SSA subtitles: an anime with 12 of them in the file showed none. The engine reads
       them from the pieces it already has, cluster by cluster (never asking for more), and APL TV draws them
       (js/osd.js): GET /bt/<hash>/<index>/subs?n=<track> gives that track's lines found so far. Each piece is looked
       at when it arrives, in any order (Samsung's player reads the end of the file first, then jumps where you go):
       the clusters starting in it are noted, and each is read once all its pieces are there. */
    var SUBTOP = { 0x1F43B675: 1, 0x1C53BB6B: 1, 0x1549A966: 1, 0x1654AE6B: 1, 0x114D9B74: 1, 0x1254C367: 1, 0x1941A469: 1, 0x1043A770: 1 };
    function ebml(b, p, isId) {
        if (p >= b.length) return null;
        var first = b[p], len = 1, mask = 0x80;
        while (len <= 8 && !(first & mask)) { mask >>= 1; len++; }
        if (len > 8 || p + len > b.length) return null;
        var v = isId ? first : first & (mask - 1), ones = (first & (mask - 1)) === mask - 1;
        for (var i = 1; i < len; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 255) ones = false; }
        return { v: !isId && ones ? -1 : v, len: len };
    }
    function uintB(b) { var v = 0; for (var i = 0; i < b.length; i++) v = v * 256 + b[i]; return v; }
    function SubScan(t, f) {
        this.t = t; this.f = f; this.pos = f.offset; this.end = f.offset + f.length;
        this.tc = 0; this.scale = 1000000; this.tracks = null; this.list = null; this.cues = {}; this.seen = {};
        this.fd = null; this.fdI = -1; this.done = false; this.bad = false; this.lines = 0;
        this.scanned = {}; this.pending = {}; this.parsed = {};
    }
    /* bytes of the file from the pieces on disk only; null: a piece is missing (this.miss) */
    SubScan.prototype.bytes = function (abs, len) {
        var t = this.t;
        len = Math.max(0, Math.min(len, this.end - abs));
        var out = Buffer.alloc(len), got = 0;
        while (got < len) {
            var i = Math.floor((abs + got) / t.info.plen);
            if (!t.has(i)) { this.miss = i; return null; }
            var off = abs + got - i * t.info.plen, n = Math.min(len - got, t.pieceLen(i) - off);
            if (this.fdI !== i) {
                this.close();
                try { this.fd = fs.openSync(pth.join(t.dir, String(i)), "r"); this.fdI = i; } catch (e) { this.miss = i; return null; }
            }
            var r = 0;
            try { r = fs.readSync(this.fd, out, got, n, off); } catch (e) {}
            if (r !== n) { this.miss = i; return null; }
            got += n;
        }
        return out;
    };
    SubScan.prototype.close = function () { if (this.fd !== null) { try { fs.closeSync(this.fd); } catch (e) {} } this.fd = null; this.fdI = -1; };
    /* an element's head: { id, at, size } (size -1: unknown); null: a piece is missing; false: not EBML here */
    SubScan.prototype.head = function (abs, lim) {
        var b = this.bytes(abs, Math.min(12, (lim || this.end) - abs));
        if (!b) return null;
        var a = ebml(b, 0, true), c = a && ebml(b, a.len, false);
        if (!a || !c) return false;
        return { id: a.v, at: abs + a.len + c.len, size: c.v };
    };
    SubScan.prototype.kids = function (b, fn) {
        var p = 0;
        while (p < b.length) {
            var a = ebml(b, p, true), c = a && ebml(b, p + a.len, false);
            if (!a || !c || c.v < 0) return;
            var s = p + a.len + c.len;
            if (s + c.v > b.length) return;
            fn(a.v, b.slice(s, s + c.v));
            p = s + c.v;
        }
    };
    SubScan.prototype.readTracks = function (b) {
        var self = this;
        this.tracks = {}; this.list = [];
        this.kids(b, function (id, e) {
            if (id !== 0xAE) return;
            var num = 0, type = 0, codec = "", lang = "eng", bcp = "", name = "", forced = false, def = true;
            self.kids(e, function (k, v) {
                var s = function () { return v.toString("utf8").replace(/\0+$/, "").trim(); };
                if (k === 0xD7) num = uintB(v); else if (k === 0x83) type = uintB(v); else if (k === 0x86) codec = s();
                else if (k === 0x22B59C) lang = s(); else if (k === 0x22B59D) bcp = s(); else if (k === 0x536E) name = s();
                else if (k === 0x55AA) forced = uintB(v) === 1; else if (k === 0x88) def = uintB(v) === 1;
            });
            if (type === 17 && /^S_TEXT\//i.test(codec)) { self.tracks[num] = codec; self.list.push({ num: num, codec: codec, lang: bcp || lang, name: name, forced: forced, def: def }); }
        });
        log("bt " + this.t.short + ": text subtitles in the file: " + (Object.keys(this.tracks).map(function (n) { return n + " " + self.tracks[n]; }).join(", ") || "none"));
    };
    SubScan.prototype.block = function (h) {
        var blk = null, dur = -1;
        if (h.id === 0xA3) {
            var f1 = this.bytes(h.at, 2); if (!f1) return null;
            var n1 = ebml(f1, 0, false); if (!n1 || !this.tracks[n1.v]) return 0;
            blk = this.bytes(h.at, h.size); if (!blk) return null;
        } else {
            // a BlockGroup: the track of its Block first (a picture can be in one too: skipped without reading it)
            var p = h.at, end = h.at + h.size;
            while (p < end) {
                var c = this.head(p, end); if (c === null) return null; if (!c || c.size < 0) return 0;
                if (c.id === 0xA1) {
                    var f2 = this.bytes(c.at, 2); if (!f2) return null;
                    var n2 = ebml(f2, 0, false); if (!n2 || !this.tracks[n2.v]) return 0;
                    blk = this.bytes(c.at, c.size); if (!blk) return null;
                } else if (c.id === 0x9B) { var db = this.bytes(c.at, c.size); if (!db) return null; dur = uintB(db); }
                p = c.at + c.size;
            }
            if (!blk) return 0;
        }
        var n = ebml(blk, 0, false);
        if (!n || blk.length < n.len + 3) return 0;
        var rel = blk.readInt16BE(n.len), flags = blk[n.len + 2];
        if (flags & 0x06) return 0;                                              // laced: never subtitles
        var codec = this.tracks[n.v], text = blk.slice(n.len + 3).toString("utf8");
        var s = Math.round((this.tc + rel) * this.scale / 1e6), e = dur >= 0 ? s + Math.round(dur * this.scale / 1e6) : s + 4000;
        if (/^S_TEXT\/(ASS|SSA)$/i.test(codec)) { var parts = text.split(","); if (parts.length < 9) return 0; text = parts.slice(8).join(","); }
        var key = n.v + ":" + s + ":" + text;
        if (this.seen[key]) return 0;
        this.seen[key] = 1; this.lines++;
        (this.cues[n.v] = this.cues[n.v] || []).push([s, e, text]);
        return 0;
    };
    /* the file's start: Info (the time unit) and Tracks (which tracks are text subtitles, their languages) */
    SubScan.prototype.header = function () {
        var self = this, h0 = this.head(this.f.offset);
        if (!h0) { if (h0 === false) this.bad = true; return; }
        if (h0.id !== 0x1A45DFA3 || h0.size < 0) { this.bad = true; return; }
        var h1 = this.head(h0.at + h0.size);
        if (!h1) { if (h1 === false) this.bad = true; return; }
        if (h1.id !== 0x18538067) { this.bad = true; return; }
        var p = h1.at, n = 0;
        while (p < this.end && n++ < 64) {
            var h = this.head(p);
            if (!h) { if (h === false) this.bad = true; return; }
            if (h.id === 0x1F43B675) break;
            if (h.size < 0) { this.bad = true; return; }
            if (h.id === 0x1549A966 && h.size < 4096) {
                var ib = this.bytes(h.at, h.size); if (!ib) return;
                this.kids(ib, function (k, v) { if (k === 0x2AD7B1) self.scale = uintB(v) || 1000000; });
            } else if (h.id === 0x1654AE6B && h.size < 1048576) {
                var tb = this.bytes(h.at, h.size); if (!tb) return;
                this.readTracks(tb);
                return;
            }
            p = h.at + h.size;
        }
        this.tracks = {}; this.list = [];
        log("bt " + this.t.short + ": no track list before the first cluster, no subtitles read");
    };
    var SIG = Buffer.from([0x1F, 0x43, 0xB6, 0x75]);
    /* the clusters starting in piece j (a cluster's id, its size, then its Timecode or a CRC-32 first) */
    SubScan.prototype.scanPiece = function (j) {
        var t = this.t, s = Math.max(this.f.offset, j * t.info.plen), e = Math.min(this.end, (j + 1) * t.info.plen);
        if (e <= s) { this.scanned[j] = 1; return; }
        var b = this.bytes(s, e - s);
        if (!b) return;
        this.scanned[j] = 1;
        for (var k = b.indexOf(SIG); k >= 0; k = b.indexOf(SIG, k + 4)) {
            var at = s + k;
            if (this.parsed[at] || this.pending[at]) continue;
            var z = ebml(b, k + 4, false);
            if (!z || z.v <= 0 || z.v > 64 * 1048576) continue;
            var c = k + 4 + z.len;
            if (c < b.length && b[c] !== 0xE7 && b[c] !== 0xBF) continue;
            this.pending[at] = { at: at + 4 + z.len, end: at + 4 + z.len + z.v };
        }
    };
    /* one cluster, all its pieces there: its subtitle blocks */
    SubScan.prototype.cluster = function (c) {
        var p = c.at, tc = false, steps = 0;
        while (p < c.end && steps++ < 50000) {
            var h = this.head(p, c.end);
            if (!h || h.size < 0 || h.at + h.size > c.end) return;
            if (h.id === 0xE7) { var cb = this.bytes(h.at, Math.min(8, h.size)); if (!cb) return; this.tc = uintB(cb); tc = true; }
            else if ((h.id === 0xA3 || h.id === 0xA0) && tc) { if (this.block(h) === null) return; }
            p = h.at + h.size;
        }
    };
    SubScan.prototype.run = function () {
        var t = this.t;
        if (t.dead || this.bad || this.done || !t.info) return;
        if (!this.tracks) {
            this.header();
            if (!this.tracks) return;
            if (!this.list.length) { this.done = true; return; }                 // no text subtitles: nothing to read
        }
        var plen = t.info.plen, first = Math.floor(this.f.offset / plen), last = Math.floor((this.end - 1) / plen), self = this, n = 0;
        for (var j = first; j <= last; j++) if (!this.scanned[j] && t.has(j)) this.scanPiece(j);
        Object.keys(this.pending).forEach(function (k) {
            var c = self.pending[k];
            if (c.end > self.end) { delete self.pending[k]; return; }
            for (var p = Math.floor(+k / plen); p <= Math.floor((c.end - 1) / plen); p++) if (!t.has(p)) return;
            delete self.pending[k]; self.parsed[k] = 1; n++;
            self.cluster(c);
        });
        if (n && !this.said && this.lines) { this.said = true; log("bt " + t.short + ": first subtitle lines read (" + this.lines + ")"); }
    };
    function subsReply(res, hash, idx, q) {
        var t = torrents[hash], out = { cues: [], wait: true };
        if (t && t.info) {
            var f = pickFile(t.info, idx);
            if (!/\.mkv$/i.test(f.name)) out = { cues: [], none: true };
            else {
                if (!t.subs || t.subs.f !== f) { if (t.subs) t.subs.close(); t.subs = new SubScan(t, f); }
                var sc = t.subs;
                sc.run();
                out = { cues: q.n ? sc.cues[+q.n] || [] : [], tracks: sc.list || null, lines: sc.lines, done: sc.done, bad: sc.bad };
            }
        }
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
        res.end(JSON.stringify(out));
    }

    /* ---------- the file over HTTP ---------- */
    var TYPES = { mp4: "video/mp4", m4v: "video/mp4", mkv: "video/x-matroska", webm: "video/webm", avi: "video/x-msvideo", ts: "video/mp2t", m2ts: "video/mp2t", mov: "video/quicktime", mp3: "audio/mpeg" };
    function pickFile(info, idx) {
        if (idx >= 0 && idx < info.files.length) return info.files[idx];
        var vids = info.files.filter(function (f) { return /\.(mkv|mp4|m4v|avi|webm|ts|m2ts|mov)$/i.test(f.name); });
        return (vids.length ? vids : info.files).slice().sort(function (a, b) { return b.length - a.length; })[0];
    }
    function serve(req, res, hash, idx, trackers) {
        if (!torrents[hash] && Date.now() - measuredAt > 60000) measure();     // (2.4, #131) a new torrent: the free space now
        var t = torrents[hash] || (torrents[hash] = new Torrent(hash, trackers));
        t.used = Date.now();
        var gaveUp = false, waitT = setTimeout(function () { gaveUp = true; try { res.writeHead(504, { "Content-Type": "text/plain" }); res.end("no metadata"); } catch (e) {} }, 90000);
        req.on("close", function () { gaveUp = true; clearTimeout(waitT); });
        t.whenInfo(function () {
            if (gaveUp) return;
            clearTimeout(waitT);
            var f = pickFile(t.info, idx), size = f.length, start = 0, end = size - 1, m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
            if (m) { if (m[1]) start = +m[1]; if (m[2]) end = Math.min(+m[2], size - 1); if (!m[1] && m[2]) { start = Math.max(0, size - +m[2]); end = size - 1; } }
            if (start > end || start >= size) { res.writeHead(416, { "Content-Range": "bytes */" + size }); res.end(); return; }
            var ext = (f.name.match(/\.([a-z0-9]+)$/i) || [])[1] || "", head = { "Content-Type": TYPES[ext.toLowerCase()] || "application/octet-stream", "Accept-Ranges": "bytes", "Content-Length": end - start + 1, "Cache-Control": "no-store" };
            if (m) head["Content-Range"] = "bytes " + start + "-" + end + "/" + size;
            res.writeHead(m ? 206 : 200, head);
            if (req.method === "HEAD") { res.end(); return; }
            var r = { pos: f.offset + start, end: f.offset + end + 1, fileEnd: f.offset + size, wake: null, first: Date.now() }, closed = false;
            if (/\.mkv$/i.test(f.name) && (!t.subs || t.subs.f !== f)) { if (t.subs) t.subs.close(); t.subs = new SubScan(t, f); }   // (2.0) its subtitles, read as it comes
            t.readers.push(r); t.wantList = null;
            Object.keys(t.peers).forEach(function (k) { t.fill(t.peers[k]); });
            function stop() { closed = true; var i = t.readers.indexOf(r); if (i >= 0) t.readers.splice(i, 1); t.used = Date.now(); t.wantList = null; }
            req.on("close", stop); res.on("close", stop);
            (function next() {
                if (closed) return;
                if (r.pos >= r.end) { stop(); res.end(); return; }
                var i = Math.floor(r.pos / t.info.plen);
                if (!t.has(i)) { r.wake = function () { r.wake = null; next(); }; t.wantList = null; return; }
                var inPiece = r.pos - i * t.info.plen, len = Math.min(t.pieceLen(i) - inPiece, r.end - r.pos, 262144);
                fs.open(pth.join(t.dir, String(i)), "r", function (err, fd) {
                    if (err) { t.done[i >> 3] &= ~(0x80 >> (i & 7)); delete t.onDisk[i]; r.wake = function () { r.wake = null; next(); }; t.wantList = null; return; }
                    var b = Buffer.alloc(len);
                    fs.read(fd, b, 0, len, inPiece, function (e2, n) {
                        fs.close(fd, function () {});
                        if (closed) return;
                        if (e2 || !n) { stop(); res.end(); return; }
                        if (r.first) { log("bt " + t.short + ": first bytes of " + f.name + " after " + (Date.now() - r.first) + " ms"); r.first = 0; }
                        r.pos += n; t.used = Date.now();
                        if (res.write(n === len ? b : b.slice(0, n))) next(); else res.once("drain", next);
                    });
                });
            })();
        });
    }
    function stats() {
        return Object.keys(torrents).map(function (h) {
            var t = torrents[h], unchoked = 0, has = 0;
            Object.keys(t.peers).forEach(function (k) { if (!t.peers[k].choked) unchoked++; if (t.peers[k].have) has++; });
            return { hash: h, name: t.info ? t.info.name : "", peers: t.peerCount(), has: has, unchoked: unchoked, known: t.cands.length, speedKBs: Math.round(t.speed() / 1024),
                     pieces: t.info ? t.nPieces : 0, cachedMB: Math.round(t.diskBytes / 1048576), readers: t.readers.map(function (r) { return Math.round(r.pos / 1048576); }) };
        });
    }
    /* the cache's folder: the app's data (flash), never /tmp (memory on a Samsung) unless nothing else; its size: a
       third of the free space, 150 MB to 2 GB (sizeFor) */
    function setup(o) {
        log = o.log || log;
        var dirs = (o.dirs || []).concat(o.noTmp ? [] : [process.env.HOME && pth.join(process.env.HOME, "apltv-bt"), pth.join(os.tmpdir(), "apltv-bt")]).filter(Boolean);
        for (var i = 0; i < dirs.length && !cacheDir; i++) {
            try { try { fs.mkdirSync(dirs[i]); } catch (e) {} fs.accessSync(dirs[i], fs.constants ? fs.constants.W_OK : 2); cacheDir = dirs[i]; } catch (e) {}
        }
        if (cacheDir) { try { fs.readdirSync(cacheDir).forEach(function (h) { rmdir(pth.join(cacheDir, h)); }); } catch (e) {} }
        // (2.4, #131) 150 MB until the free space is known (statfs, else df: a Samsung's Node has no statfs)
        cacheMax = CACHE_MIN;
        if (cacheDir) measure(true);
        else log("bt: no cache folder");
    }
    /* /bt/<hash>/<index>?tr=… and /bt/stats */
    function handle(req, res, path, q) {
        if (!cacheDir) { res.writeHead(503, { "Content-Type": "text/plain" }); res.end("no cache folder"); return; }
        if (path === "/bt/stats") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(stats())); return; }
        var sm = /^\/bt\/([0-9a-fA-F]{40})\/(-?\d+)\/subs$/.exec(path);
        if (sm) { subsReply(res, sm[1].toLowerCase(), +sm[2], q); return; }
        var m = /^\/bt\/([0-9a-fA-F]{40})\/(-?\d+)/.exec(path);
        if (!m) { res.writeHead(404); res.end(); return; }
        var tr = [].concat(q.tr || []).map(function (x) { return String(x).replace(/^tracker:/, ""); }).filter(function (x) { return /^(udp|https?):\/\//i.test(x); });
        serve(req, res, m[1].toLowerCase(), +m[2], tr);
    }
    function busy() { return Object.keys(torrents).some(function (h) { return torrents[h].readers.length > 0; }); }
    function stopAll() { Object.keys(torrents).forEach(function (h) { torrents[h].destroy(); }); }
    return { setup: setup, handle: handle, stats: stats, busy: busy, stopAll: stopAll, _bdec: bdec, _benc: benc,
             _dfFree: dfFree, _sizeFor: sizeFor, _cacheMax: function () { return cacheMax; } };
}

var btReady = false;
var devKeys = [];

/* ---------- (2.0) updates of this service, signed ----------
   GET /svc/update[?base=…]: reads update.json and update.sig (APL TV's GitHub repository, or base), checks the
   signature with the public key below (the private one never leaves Knikt's PC), downloads the service file it names,
   checks its size and SHA-256, and keeps it in SVC_DIR for the next start. GET /svc/restart: the new copy takes this
   one's place in the same process, at once (on a Samsung with Vetro the process is shared with it: never killed).
   Samsung only: LG installs its whole new package. */
var UPDATE_KEY = "-----BEGIN PUBLIC KEY-----\n" + "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEt53ElEGWpE5FLYtaI6eExZY2tFGlFTivFVOdQYbIURVHlpeZYF/1mxt+uXEeCPgARJAcbCWWvtdwe0sLU6glVw==".replace(/(.{64})/g, "$1\n").replace(/\n$/, "") + "\n-----END PUBLIC KEY-----\n";
var UPDATE_BASE = "https://raw.githubusercontent.com/Knikt/APL-TV/main/app/";
function svcMeta(change) {
    var fs1 = require("fs"), mf = SVC_DIR + "/meta.json", m = {};
    try { m = JSON.parse(fs1.readFileSync(mf, "utf8")); } catch (e) {}
    if (change) { change(m); try { fs1.writeFileSync(mf, JSON.stringify(m)); } catch (e) {} }
    return m;
}
/* (3.0, crash report #401) The Node of older Samsung TVs (4.4.3, 2018) does not know the authority that signs GitHub's
   certificate (Let's Encrypt, ISRG Root X1): "unable to get local issuer certificate", so their helper never updated.
   The second try brings that authority along (public, valid until 2035) and still checks the certificate. */
var ISRG_X1 = "-----BEGIN CERTIFICATE-----\n" + "MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAwTzELMAkGA1UEBhMCVVMxKTAnBgNVBAoTIEludGVybmV0IFNlY3VyaXR5IFJlc2VhcmNoIEdyb3VwMRUwEwYDVQQDEwxJU1JHIFJvb3QgWDEwHhcNMTUwNjA0MTEwNDM4WhcNMzUwNjA0MTEwNDM4WjBPMQswCQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJuZXQgU2VjdXJpdHkgUmVzZWFyY2ggR3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBYMTCCAiIwDQYJKoZIhvcNAQEBBQADggIPADCCAgoCggIBAK3oJHP0FDfzm54rVygch77ct984kIxuPOZXoHj3dcKi/vVqbvYATyjb3miGbESTtrFj/RQSa78f0uoxmyF+0TM8ukj13Xnfs7j/EvEhmkvBioZxaUpmZmyPfjxwv60pIgbz5MDmgK7iS4+3mX6UA5/TR5d8mUgjU+g4rk8Kb4Mu0UlXjIB0ttov0DiNewNwIRt18jA8+o+u3dpjq+sWT8KOEUt+zwvo/7V3LvSye0rgTBIlDHCNAymg4VMk7BPZ7hm/ELNKjD+Jo2FR3qyHB5T0Y3HsLuJvW5iB4YlcNHlsdu87kGJ55tukmi8mxdAQ4Q7e2RCOFvu396j3x+UCB5iPNgiV5+I3lg02dZ77DnKxHZu8A/lJBdiB3QW0KtZB6awBdpUKD9jf1b0SHzUvKBds0pjBqAlkd25HN7rOrFleaJ1/ctaJxQZBKT5ZPt0m9STJEadao0xAH0ahmbWnOlFuhjuefXKnEgV4We0+UXgVCwOPjdAvBbI+e0ocS3MFEvzG6uBQE3xDk3SzynTnjh8BCNAw1FtxNrQHusEwMFxIt4I7mKZ9YIqioymCzLq9gwQbooMDQaHWBfEbwrbwqHyGO0aoSCqI3Haadr8faqU9GY/rOPNk3sgrDQoo//fb4hVC1CLQJ13hef4Y53CIrU7m2Ys6xt0nUW7/vGT1M0NPAgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQWBBR5tFnme7bl5AFzgAiIyBpY9umbbjANBgkqhkiG9w0BAQsFAAOCAgEAVR9YqbyyqFDQDLHYGmkgJykIrGF1XIpu+ILlaS/V9lZLubhzEFnTIZd+50xx+7LSYK05qAvqFyFWhfFQDlnrzuBZ6brJFe+GnY+EgPbk6ZGQ3BebYhtF8GaV0nxvwuo77x/Py9auJ/GpsMiu/X1+mvoiBOv/2X/qkSsisRcOj/KKNFtY2PwByVS5uCbMiogziUwthDyC3+6WVwW6LLv3xLfHTjuCvjHIInNzktHCgKQ5ORAzI4JMPJ+GslWYHb4phowim57iaztXOoJwTdwJx4nLCgdNbOhdjsnvzqvHu7UrTkXWStAmzOVyyghqpZXjFaH3pO3JLF+l+/+sKAIuvtd7u+Nxe5AW0wdeRlN8NwdCjNPElpzVmbUq4JUagEiuTDkHzsxHpFKVK7q4+63SM1N95R1NbdWhscdCb+ZAJzVcoyi3B43njTOQ5yOf+1CceWxG1bQVs5ZufpsMljq4Ui0/1lvh+wjChP4kqKOJ2qxq4RgqsahDYVvTH9w7jXbyLeiNdd8XM2w9U/t7y0Ff/9yi0GE44Za4rF2LN9d11TPAmRGunUHBcnWEvgJBQl9nJEiU0Zsnvgc/ubhPgXRR4Xq37Z0j4r7g1SgEEzwxA57demyPxgcYxn/eR44/KJ4EBs+lVDR3veyJm+kXQ99b21/+jh5Xos1AnX5iItreGCc=".replace(/(.{64})/g, "$1\n").replace(/\n$/, "") + "\n-----END CERTIFICATE-----\n";
function getBuf(url, max, cb, hops, roots) {
    var mod = /^https:/i.test(url) ? https : http, done = false;
    function end(e, b) { if (!done) { done = true; cb(e, b); } }
    var o = { headers: { "User-Agent": UA } }; if (roots) o.ca = [ISRG_X1];
    var req = mod.get(reqOpts(url, o), function (res) {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 4) {
            res.resume(); getBuf(require("url").resolve(url, res.headers.location), max, cb, (hops || 0) + 1, roots); return;
        }
        if (res.statusCode !== 200) { res.resume(); end(new Error("HTTP " + res.statusCode)); return; }
        var parts = [], got = 0;
        res.on("data", function (d) { got += d.length; if (got > max) { req.abort(); end(new Error("too big")); return; } parts.push(d); });
        res.on("end", function () { end(null, Buffer.concat(parts)); });
        res.on("error", end);
    });
    req.on("error", function (e) {
        if (!done && !roots && /ISSUER_CERT|local issuer|UNABLE_TO_VERIFY/i.test(String(e.code || "") + " " + e.message)) { done = true; getBuf(url, max, cb, hops, true); return; }
        end(e);
    });
    req.setTimeout(60000, function () { req.abort(); end(new Error("timeout")); });
}
/* The signed list of an update: { manifest } when its signature is APL TV's own, an error otherwise */
function signedManifest(base, cb) {
    getBuf(base + "update.json?t=" + Date.now(), 200000, function (e, text) {
        if (e) { cb(new Error("update.json: " + e.message)); return; }
        getBuf(base + "update.sig?t=" + Date.now(), 4000, function (e2, sig) {
            if (e2) { cb(new Error("update.sig: " + e2.message)); return; }
            var ok = false;
            try { ok = crypto.createVerify("SHA256").update(text).verify(UPDATE_KEY, Buffer.from(String(sig).trim(), "base64")); } catch (x) {}
            if (!ok) { cb(new Error("bad signature")); return; }
            var m = null;
            try { m = JSON.parse(text.toString("utf8")); } catch (x) {}
            if (!m || !m.version) { cb(new Error("unreadable update.json")); return; }
            cb(null, m);
        });
    });
}
/* The ready copy, newer than this one, starts in this one's place: this server and its torrents stop, the copy's
   onStart runs and wrt-service's later calls go to it */
function svcSwapNow() {
    var m = svcMeta(), file = SVC_DIR + "/service.js";
    if (global.APLTV_PLATFORM || !m.version || m.bad || vcmp(m.version, VERSION) <= 0) return "nothing newer";
    if (BT && BT.busy()) return "a torrent is playing";
    var copy;
    try {
        svcMeta(function (x) { x.tries = (x.tries || 0) + 1; });
        delete require.cache[require.resolve(file)];
        copy = require(file);
        if (!copy || typeof copy.onStart !== "function") throw new Error("no onStart");
    } catch (e) { svcMeta(function (x) { x.bad = String(e && e.message || e).slice(0, 200); }); return "the copy does not load: " + (e && e.message); }
    log("service " + VERSION + " hands over to " + m.version);
    clearTimeout(idle);
    try { if (BT) BT.stopAll(); } catch (e) {}
    var old = server; server = null;
    try { old.close(); } catch (e) {}
    /* (2.0) the app's connection kept open (keep-alive) stayed with this old code: a development build's requests every
       400 ms never let it rest, and for 8 minutes the app talked to the old service while the copy listened (M8 07/12).
       Closed as soon as it rests between two requests (the app then opens a new one, to the copy); a request under way
       (a video through the relay) ends first. Node 18.2 and later; an older Node closes them after 5 s of rest. */
    var rests = 0, closer = setInterval(function () {
        try { if (old.closeIdleConnections) old.closeIdleConnections(); } catch (e) {}
        if (++rests >= 60) clearInterval(closer);
    }, 500);
    ["start", "onStart", "onRequest", "onExit"].forEach(function (k) { if (typeof copy[k] === "function") module.exports[k] = copy[k]; });
    setTimeout(function () { copy.onStart(); }, 300);
    return "";
}
var svcBusy = false;
function svcUpdate(base, cb) {
    var fs1 = require("fs");
    if (global.APLTV_PLATFORM) { cb({ state: "package" }); return; }                    // LG: its package updates
    if (svcBusy) { cb({ state: "busy" }); return; }
    svcBusy = true;
    function out(r) { svcBusy = false; cb(r); }
    signedManifest(base, function (e, m) {
        if (e) { log("service update: " + e.message); out({ state: "error", error: e.message }); return; }
        var s = m.service;
        if (!s || !s.file || !/^service\/[\w.-]+\.js$/.test(s.file) || vcmp(s.version, VERSION) <= 0) { out({ state: "current", version: VERSION }); return; }
        var meta = svcMeta();
        if (meta.version === s.version && meta.sha256 === s.sha256) { out({ state: meta.bad ? "bad" : "ready", version: s.version, bad: meta.bad || undefined }); return; }
        getBuf(base + s.file + "?t=" + Date.now(), 8 * 1048576, function (e2, b) {
            if (e2) { out({ state: "error", error: "download: " + e2.message }); return; }
            var h = crypto.createHash("sha256").update(b).digest("hex");
            if (b.length !== s.size || h !== s.sha256) { log("service update " + s.version + ": the file is not the signed one"); out({ state: "error", error: "checksum" }); return; }
            try {
                try { fs1.mkdirSync(SVC_DIR); } catch (x) {}
                fs1.writeFileSync(SVC_DIR + "/service.next.js", b);
                fs1.renameSync(SVC_DIR + "/service.next.js", SVC_DIR + "/service.js");
                fs1.writeFileSync(SVC_DIR + "/meta.json", JSON.stringify({ version: s.version, sha256: s.sha256, tries: 0, at: Date.now() }));
            } catch (x) { out({ state: "error", error: "write: " + x.message }); return; }
            log("service update " + s.version + " downloaded and checked, it runs at the next start");
            out({ state: "ready", version: s.version });
        });
    });
}

function start() {
    if (server) return;
    tellApp("service " + VERSION + " starting (Node " + process.version + ", " + process.platform + ")");
    setTimeout(function () { try { recLoad(); if (recBusy()) stopLater(); } catch (e) { log("recordings: " + e.message); } }, 3000);   // (#80) the recordings to come, timed again
    setTimeout(function () { try { btLeftovers(); } catch (e) { log("bt leftovers: " + e.message); } }, 20000);     // (2.4, #131)
    server = http.createServer(function (req, res) {
        // (2.4) a Nuvio provider's request (nvSend says so on each): never one of the helper's own, whatever its address
        if (req.headers["x-apl-nv"]) { res.writeHead(403); res.end(); return; }
        try { if (devHandler(req, res)) return; handler(req, res); }
        catch (e) { log("error " + e.message); try { send(res, 500, { error: e.message }); } catch (e2) {} }
    });
    /* 8765 first; when another program holds it, the next free one up to 8769 (#22: on a Samsung on Tizen 9, SmartThings
       itself listens on 8765). The app looks for the helper on the same ports (js/helper.js). */
    var tries = 0;
    server.on("error", function (e) {
        if (e && e.code === "EADDRINUSE" && tries < 4) {
            tries++;
            log("port " + PORT + " is taken by another program: " + (PORT + 1) + " instead");
            PORT++;
            setTimeout(function () { try { server.listen(PORT, "0.0.0.0"); } catch (x) { log("server: " + x.message); tellApp("service: no port, " + x.message); } }, 50);
            return;
        }
        log("server: " + e.message);
        tellApp("service: no port (" + (e && e.code || "") + " " + e.message + ")");
    });
    server.on("listening", function () {
        log("listening on " + PORT); tellApp("service listening on " + PORT);
        if (__dirname === SVC_DIR) svcMeta(function (m) { m.tries = 0; m.ok = Date.now(); }); // (2.0) the updated copy started
    });
    try { server.listen(PORT, "0.0.0.0"); } catch (e) { log("server: " + e.message); tellApp("service: listen failed, " + e.message); }
    stopLater();
}

module.exports.start = function () { start(); stopLater(); };
module.exports.phonePage = phonePage;      // tools/make-android.py: the same phone page for the Android helper
module.exports.editPage = editPage;
module.exports.signedManifest = signedManifest;      // (#178) desktop/winupdate.js: the new version for Windows
module.exports.UPDATE_BASE = UPDATE_BASE;
module.exports.tlsVerified = tlsVerified;      // (3.4, #221) desktop/certs.js: the same rule for a computer's player
module.exports.tlsKnown = function (u) { return !!tlsOkMap()[tlsHost(u)]; };
module.exports.mpa = mpa;                // (2.4.2) the 44.1 kHz sound converter, for the tests on the PC
module.exports.ytPage = ytPage;          // and the summaries' player        // and the phone editor
module.exports.onStart = function () { start(); };
module.exports.onRequest = function () { start(); };
module.exports.onExit = function () { clearTimeout(idle); try { server.close(); } catch (e) {} server = null; };
if (!global.APLTV_NO_START) { try { start(); } catch (e) {} }

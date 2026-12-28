/* (3.0, #96, #122) The Dolby sound of movies on a computer: how it is had without a second connection to the server (many IPTV
   providers allow one). The <video> is given the movie through here: the bytes go on to it unchanged (ranges, status, type, size),
   and on their way readers.js takes the Dolby frames out of them. js/sound.desktop.js (page.js) then asks for those frames, and
   plays them in time with the picture.

   - One connection to the server at a time for a movie: when the <video> asks for another place, the one before is closed first,
     and a server that still counts it (it refuses for a moment) is asked again, for 10 s at most.
   - The request is made by Chromium's own network, in the window's session, as the <video> makes its own: same proxy and VPN,
     same certificates, same cookies, same name (User-Agent), the one chosen for a server included (main.js hookUa).
   - The address stays here: the page gets http://127.0.0.1:<port>/<secret>/v/<number>. Only this computer reaches it (127.0.0.1),
     only with the secret drawn at each start, and only this app's page (its Origin, the Host it asks). Nothing is written to the disk.
   - A file of the disk: only those of the Downloads folder (desktop/downloads.js).
   open(o) and close(id) come from the page through main.js; `get` can be replaced (tools/desktop-sound-check.js, without Electron). */
"use strict";
const http = require("http"), https = require("https"), fs = require("fs"), crypto = require("crypto");
const { Movie } = require("./readers.js");

const PASS = ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified", "cache-control", "expires"];
const BUSY = [401, 403, 429, 456, 458, 459, 461, 462, 503, 509], WAITS = [250, 500, 900, 1500, 2200, 2800, 2800];

/* One request, its redirects followed: { stop() }, and cb(err, { status, headers, url, body }) once. Node's own (the tests) */
function nodeGet(url, headers, cb) {
    let q = null, stopped = false, left = 8;
    const go = (u) => {
        q = (u.startsWith("https:") ? https : http).get(u, { headers, agent: false }, (r) => {
            if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && left-- > 0) { r.resume(); go(new URL(r.headers.location, u).href); return; }
            cb(null, { status: r.statusCode, headers: r.headers, url: u, body: r });
        });
        q.on("error", (e) => { if (!stopped) cb(e); });
    };
    go(url);
    return { stop() { stopped = true; q.destroy(); } };
}
/* The same through Chromium's network (Electron's net) */
function chromiumGet(net, session) {
    return (url, headers, cb) => {
        const q = net.request({ url, session, useSessionCookies: true, redirect: "follow", cache: "no-store" });
        let to = url, stopped = false, body = null;
        for (const k of Object.keys(headers)) q.setHeader(k, headers[k]);
        q.on("redirect", (s, m, u) => { to = u; });
        q.on("response", (r) => {
            const h = {};
            for (const k of Object.keys(r.headers)) h[k] = Array.isArray(r.headers[k]) ? r.headers[k][0] : r.headers[k];
            body = r;
            cb(null, { status: r.statusCode, headers: h, url: to, body: r });
        });
        q.on("error", (e) => { if (stopped) return; if (body) body.emit("error", e); else cb(e); });
        q.end();
        return { stop() { stopped = true; try { q.abort(); } catch (e) { /* over already */ } } };
    };
}
// a file of the disk, as a server would give it
function fileGet(path, headers, cb) {
    let s = null, stopped = false;
    fs.stat(path, (e, st) => {
        if (stopped) return;
        if (e || !st.isFile()) { cb(null, { status: 404, headers: {}, url: "", body: null }); return; }
        const m = /bytes=(\d+)-(\d*)/.exec(headers.Range || ""), a = m ? +m[1] : 0, b = m && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
        if (a >= st.size) { cb(null, { status: 416, headers: { "content-range": "bytes */" + st.size }, url: "", body: null }); return; }
        s = fs.createReadStream(path, { start: a, end: b, highWaterMark: 262144 });
        cb(null, { status: 206, headers: { "content-type": /\.(mp4|m4v|mov)$/i.test(path) ? "video/mp4" : "video/x-matroska", "content-length": String(b - a + 1), "content-range": "bytes " + a + "-" + b + "/" + st.size, "accept-ranges": "bytes" }, url: "", body: s });
    });
    return { stop() { stopped = true; if (s) s.destroy(); } };
}

/* o: { get, local(url) -> a path or "", tell(id, what), log(text), max } */
module.exports = function (o) {
    const get = o.get || nodeGet, log = o.log || (() => {}), tell = o.tell || (() => {});
    const key = crypto.randomBytes(16).toString("hex"), films = new Map();
    let server = null, port = 0, count = 0;

    function start(cb) {
        if (port) { cb(port); return; }
        if (server) { server.once("listening", () => cb(port)); return; }
        server = http.createServer(serve);
        server.on("listening", () => { port = server.address().port; });
        server.once("listening", () => cb(port));
        server.on("error", (e) => { log("sound relay: " + e.message); if (!port) { server = null; cb(0); } });
        server.listen(0, "127.0.0.1");
    }
    /* A movie: { url, just: the <video> has this very moment let go of its own connection to it } */
    function open(x, cb) {
        const url = String(x && x.url || ""), path = /^file:/i.test(url) ? (o.local && o.local(url)) || "" : "";
        if (!path && !/^https?:\/\//i.test(url)) { cb(null); return; }
        start((p) => {
            if (!p) { cb(null); return; }
            const id = String(++count), film = { id, url, path, to: "", movie: new Movie({ max: o.max }), turn: null, up: null, ears: new Set(), seen: x.just ? Date.now() : 0, asks: 0, waits: 0 };
            film.movie.onReady = () => tell(id, Object.assign({ what: "tracks" }, film.movie.info()));
            film.movie.onFrames = () => { for (const e of film.ears) e(); };
            films.set(id, film);
            // one movie at a time: whatever was still open is closed
            for (const f of films.values()) if (f !== film && !x.keep) close(f.id);
            const base = "http://127.0.0.1:" + p + "/" + key;
            cb({ id, video: base + "/v/" + id, sound: base + "/s/" + id });
        });
    }
    function close(id) {
        const f = films.get(String(id));
        if (!f) return;
        films.delete(f.id);
        f.turn = null;
        if (f.up) { f.up.stop(); f.up = null; }
        for (const e of f.ears) e(true);
        f.ears.clear();
        f.movie.onFrames = f.movie.onReady = null;
    }

    function serve(q, r) {
        const from = q.headers.origin, u = new URL(q.url, "http://127.0.0.1"), p = u.pathname.split("/");
        const known = p[1] && p[1].length === key.length && crypto.timingSafeEqual(Buffer.from(p[1]), Buffer.from(key));
        if (!known || q.method !== "GET" || q.headers.host !== "127.0.0.1:" + port || (from && from !== "null" && !/^file:\/\/$/.test(from))) { r.writeHead(403); r.end(); return; }
        if (from) r.setHeader("Access-Control-Allow-Origin", from);
        r.setHeader("X-Content-Type-Options", "nosniff");
        const f = films.get(p[3]);
        if (!f) { r.writeHead(404); r.end(); return; }
        if (p[2] === "v") picture(f, q, r); else if (p[2] === "s") sound(f, u.searchParams, r); else { r.writeHead(404); r.end(); }
    }

    /* The <video>'s request, passed on */
    function picture(f, q, r) {
        const me = f.turn = {}, range = /^bytes=\d*-\d*$/.test(q.headers.range || "") ? q.headers.range : "bytes=0-";
        let tries = 0, body = null;
        if (f.up) { f.up.stop(); f.up = null; f.seen = Date.now(); }
        const mine = () => f.turn === me && !r.destroyed && films.has(f.id);
        r.on("close", () => { if (f.turn !== me) return; f.turn = null; if (f.up) { f.up.stop(); f.up = null; f.seen = Date.now(); } });
        const again = (why) => {
            // a server that still counts the connection just closed: a little later. Refused with nothing of ours before it: said
            const n = tries++;
            if (n >= WAITS.length || (n > 0 && !f.seen)) return false;
            f.waits++;
            log("sound relay: the server answers " + why + ", asked again in " + WAITS[n] + " ms");
            setTimeout(ask, WAITS[n]);
            return true;
        };
        const ask = () => {
            if (!mine()) return;
            const at = f.to || f.url, head = { Range: range, Accept: "*/*", "Accept-Encoding": "identity;q=1, *;q=0" };
            f.asks++;
            const up = f.up = (f.path ? fileGet : get)(f.path || at, head, (e, a) => {
                if (!mine() || f.up !== up) { up.stop(); return; }
                if (e) {
                    f.up = null;
                    if (again(e.code || e.message)) return;
                    r.destroy();
                    return;
                }
                if (a.status >= 400 && a.status !== 416) {
                    up.stop(); f.up = null;
                    // the place it sent us to may have been good once only: the address itself again
                    if (f.to) { f.to = ""; f.seen = f.seen || Date.now(); }
                    if (BUSY.includes(a.status) && again("HTTP " + a.status)) return;
                    r.writeHead(a.status); r.end();
                    return;
                }
                if (a.url && a.url !== f.url) f.to = a.url;
                const h = {};
                for (const k of PASS) if (a.headers[k] !== undefined) h[k] = a.headers[k];
                r.writeHead(a.status, h);
                if (!a.body || a.status === 416) { r.end(); return; }
                const cr = /bytes (\d+)-\d+\/(\d+)/.exec(a.headers["content-range"] || ""), c = f.movie.cursor(cr ? +cr[1] : 0);
                if (cr) f.movie.size = +cr[2]; else if (a.status === 200 && +a.headers["content-length"] > 0) f.movie.size = +a.headers["content-length"];
                f.seen = Date.now();
                body = a.body;
                body.on("data", (d) => {
                    if (!mine()) return;
                    if (!r.write(d)) { body.pause(); r.once("drain", () => body.resume()); }
                    try { c.push(d); } catch (x) { if (!f.said) { f.said = 1; log("sound relay: " + x.message); } }      // (a damaged file: the picture goes on)
                });
                body.on("end", () => { if (f.up === up) f.up = null; f.seen = Date.now(); r.end(); });
                body.on("error", () => { if (f.up === up) f.up = null; r.destroy(); });
                body.on("aborted", () => { if (f.up === up) f.up = null; r.destroy(); });
            });
        };
        ask();
    }

    /* The Dolby frames of one track from a time on, as they come: for each its size (4 bytes), its time in seconds (8 bytes,
       both the way the computer counts) and its bytes; a size of 0: the end of the movie */
    function sound(f, p, r) {
        const it = f.movie.reader(+p.get("track"), Math.max(0, +p.get("t") || 0));
        let full = false, over = false;
        r.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" });
        r.flushHeaders();
        const pump = (gone) => {
            if (over) return;
            if (gone) { over = true; clearInterval(tick); r.destroy(); return; }
            for (let x; !full && (x = it.next());) {
                const h = Buffer.alloc(12);
                h.writeUInt32LE(x.d.length, 0); h.writeDoubleLE(x.t, 4);
                r.write(h);
                if (!r.write(x.d)) { full = true; r.once("drain", () => { full = false; pump(); }); }
            }
            if (!full && it.done) { over = true; clearInterval(tick); f.ears.delete(pump); r.end(Buffer.alloc(12)); }
        };
        const tick = setInterval(pump, 200, false);
        f.ears.add(pump);
        r.on("close", () => { over = true; clearInterval(tick); f.ears.delete(pump); });
        pump();
    }
    /* The tracks of a file read beside it (page.js asks only where a second connection is no harm): its first bytes, and its end
       when an MP4 has its tables there; 8 MB at most */
    function look(url, cb) {
        const path = /^file:/i.test(url) ? (o.local && o.local(url)) || "" : "", m = new Movie({ max: 1 });
        if (!path && !/^https?:\/\//i.test(url)) { cb(null); return; }
        let left = 12, over = false, up = null;
        const end = (r) => { if (over) return; over = true; clearTimeout(late); if (up) up.stop(); cb(r); };
        const late = setTimeout(() => end(null), 20000);
        const step = (at) => {
            if (m.ready) { end(m.info()); return; }
            if (m.none || left-- <= 0 || (m.size && at >= m.size)) { end(null); return; }
            up = (path ? fileGet : get)(path || url, { Range: "bytes=" + at + "-" + (at + 699999), Accept: "*/*", "Accept-Encoding": "identity;q=1, *;q=0" }, (e, a) => {
                if (e || over || a.status !== 206 || !a.body) { end(null); return; }
                const c = m.cursor(at), cr = /\/(\d+)/.exec(a.headers["content-range"] || "");
                if (cr) m.size = +cr[1];
                a.body.on("data", (d) => { if (over) return; try { c.push(d); } catch (x) { end(null); } if (m.ready) end(m.info()); });
                a.body.on("end", () => { if (!over) step(m.top ? m.top.at + m.top.got : c.pos); });
                a.body.on("error", () => end(null));
            });
        };
        step(0);
    }
    return { open, close, look, info: (id) => { const f = films.get(String(id)); return f ? f.movie.info() : null; }, films, stop() { for (const id of [...films.keys()]) close(id); if (server) server.close(); }, port: () => port };
};
module.exports.chromiumGet = chromiumGet;
module.exports.nodeGet = nodeGet;

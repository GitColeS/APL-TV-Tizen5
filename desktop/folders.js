/* (3.1, #210) Movies and series from a folder or a USB drive, on a computer (js/folders.js): the folders the person chose, what
   is in them, and their videos given to the page by the helper (app/service/service.js hands every /folder/ address over here).

   What may be read, and by whom:
   - A folder comes in by the system's own window only (pick). The page never gives a path, nor receives the folder's: it knows
     a number for each folder and one for each file. The real path of a chosen folder is noted once, links resolved.
   - A file is served only when it is one of our own listing, when its real path (links resolved again, now) is still inside
     the chosen folder's, and when that real file is a video or a subtitle. No address holds a path, so there is no ".." to
     refuse: anything that is not one of our numbers is a 404. A link or a junction is never listed nor followed.
   - Only this app's page asks: from this computer (127.0.0.1), with the secret drawn at each start (given by the preload alone),
     under this computer's own name (Host: a website whose name points here is refused), after the helper's own look at where the
     page comes from (service.js originOk).
   - Read only, with byte ranges. No path and no file name in any log: an error is said by its code alone.

   A drive pulled out: "away", quickly, never a wait without end. On Windows a drive is known by its serial number: another
   one under the same letter is not listed in its place, and the right one is found again under another letter. */
"use strict";
const fs = require("fs"), fsp = fs.promises, path = require("path"), crypto = require("crypto");

const VIDEO = { mkv: "video/x-matroska", webm: "video/webm", mp4: "video/mp4", m4v: "video/mp4", mov: "video/mp4", ts: "video/mp2t", m2ts: "video/mp2t", mts: "video/mp2t", avi: "video/x-msvideo",
    wmv: "video/x-ms-wmv", mpg: "video/mpeg", mpeg: "video/mpeg", flv: "video/x-flv", ogv: "video/ogg", "3gp": "video/3gpp" };
const SUBS = { srt: 1, vtt: 1, ass: 1, ssa: 1 };
const MAX_FILES = 20000, MAX_DEEP = 9, SLOW = 12000;
const WIN = process.platform === "win32", ANYCASE = WIN || process.platform === "darwin";
// never a film: what the systems and the network drives put on a disk; at the top of a disk only, the system itself
const SKIP = /^(?:\.(?!\.).*|\$(?:recycle|win|sys|get|extend).*|system volume information|lost\+found|lost\.dir|found\.\d+|@eadir|#recycle|node_modules)$/i, SKIP_TOP = /^(?:windows|program files(?: \(x86\))?|programdata|appdata)$/i;
const ROUTE = /^\/folder\/([0-9a-f]{32})\/([0-9a-f]{12})\/(?:(list)|(check)\/([0-9a-f]{20})|v\/([0-9a-f]{20})\.([0-9a-z]{2,4}))$/;

const extOf = (p) => { const m = /\.([0-9a-z]{2,4})$/i.exec(p); return m ? m[1].toLowerCase() : ""; };
const idOf = (rel) => crypto.createHash("sha256").update("apl folder\n" + rel).digest("hex").slice(0, 20);
// two paths compared as the system does (a Mac may write an accent in two ways)
const plain = (p) => ANYCASE ? p.normalize("NFC").toLowerCase() : p;
const same = (a, b) => plain(a) === plain(b);
const inside = (root, p) => { const r = plain(root.endsWith(path.sep) ? root : root + path.sep), x = plain(p); return x.length > r.length && x.startsWith(r); };
// the real path, every link resolved (some virtual drives refuse the system's own answer: Node's, link by link, then)
const real = (p) => fsp.realpath(p).catch((e) => { if (e.code === "ENOENT") throw e; return new Promise((ok, ko) => fs.realpath(p, (x, r) => x ? ko(x) : ok(r))); });
const within = (ms, p, late) => new Promise((ok, ko) => { const t = setTimeout(() => ok(late), ms); p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); ko(e); }); });

/* o: { dir: where the list of the folders is kept, choose(): the system's window -> a path or "", log(text) } */
module.exports = function (o) {
    const key = crypto.randomBytes(16).toString("hex"), FILE = path.join(o.dir, "folders.json"), log = o.log || (() => {});
    let folders = null;                    // [{ id, path, dev }]
    const books = new Map(), busy = new Map();       // what each folder holds: { sig, files: [[path inside, size, added]], at: id -> its place }

    /* ---------- what is kept: the folders, and for each its listing (a title plays at once after a start) ---------- */
    function write(file, v) { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + ".tmp", JSON.stringify(v)); fs.renameSync(file + ".tmp", file); } catch (e) { log("folders: not kept (" + e.code + ")"); } }
    function all() {
        if (folders) return folders;
        folders = [];
        try { folders = JSON.parse(fs.readFileSync(FILE, "utf8")).list.filter((f) => f && /^[0-9a-f]{12}$/.test(f.id) && typeof f.path === "string" && path.isAbsolute(f.path)); } catch (e) { /* none yet */ }
        return folders;
    }
    const save = () => write(FILE, { v: 1, list: all() });
    const byId = (id) => all().find((f) => f.id === id);
    const bookFile = (id) => path.join(o.dir, "folders", id + ".json");
    function bookOf(files, sig) {
        const b = { sig, files, at: new Map() };
        files.forEach((f, i) => b.at.set(idOf(f[0]), i));
        return b;
    }
    function book(id) {
        if (books.has(id)) return books.get(id);
        let b = null;
        try { const j = JSON.parse(fs.readFileSync(bookFile(id), "utf8")); if (Array.isArray(j.files)) b = bookOf(j.files.filter((f) => Array.isArray(f) && typeof f[0] === "string"), String(j.sig)); } catch (e) { /* none yet */ }
        books.set(id, b);
        return b;
    }

    /* ---------- where a folder is now ---------- */
    const serial = (st) => WIN ? BigInt.asUintN(32, st.dev).toString(16) : "";
    async function here(f, p) {
        try {
            const st = await fsp.stat(p, { bigint: true });
            return st.isDirectory() && (!f.dev || serial(st) === f.dev) && same(await real(p), p);
        } catch (e) { return false; }
    }
    async function locate(f) {
        if (await here(f, f.path)) return f.path;
        if (!WIN || !f.dev || !/^[a-z]:\\/i.test(f.path)) return "";
        for (const c of "DEFGHIJKLMNOPQRSTUVWXYZC") {
            const p = c + f.path.slice(1), r = await within(1500, here(f, p), null);
            if (r === null) return "";                 // a letter that never answers (a network drive that is gone): no longer looked for
            if (r) { f.path = p; save(); return p; }
        }
        return "";
    }
    async function add(p) {
        const root = await real(p), st = await fsp.stat(root, { bigint: true });
        if (!st.isDirectory()) return null;
        let f = all().find((x) => same(x.path, root) && (!x.dev || x.dev === serial(st)));
        if (!f) { f = { id: crypto.randomBytes(6).toString("hex"), path: root, dev: serial(st) }; all().push(f); }
        // a whole drive has no name of its own on Windows: its letter ("E:")
        const base = path.basename(root), name = base || root.replace(/[\\/]+$/, "") || "/";
        save();
        // (a season chosen by itself: which show it is, its parent's name says)
        const up = /^(?:(?:s|season|saison|staffel|temporada|stagione|sezon|livre|book)[ ._-]*\d{1,3}|specials?)$/i.test(base) ? path.basename(path.dirname(root)) : "";
        return { id: f.id, name, up, drive: base ? 0 : 1 };
    }
    async function pick() {
        const p = await o.choose();
        return p ? add(p) : null;
    }
    function drop(id) {
        if (!byId(id)) return false;
        folders = all().filter((f) => f.id !== id);
        books.delete(id);
        save();
        try { fs.unlinkSync(bookFile(id)); } catch (e) { /* none */ }
        return true;
    }

    /* ---------- what a folder holds ----------
       Every folder's names are read again (a memory stick does not say reliably what changed in it), but only the files that
       were not there before are asked for their size and their date. null: the drive is away */
    async function scan(f) {
        const root = await locate(f);
        if (!root) return null;
        const was = book(f.id), old = new Map(), found = [], fresh = [], broken = [], dirs = [["", 0]];
        if (was) was.files.forEach((x) => old.set(x[0], x));
        while (dirs.length && found.length + fresh.length < MAX_FILES) {
            const [rel, deep] = dirs.shift();
            let list;
            try { list = await fsp.readdir(path.join(root, rel), { withFileTypes: true }); }
            catch (e) {
                if (!rel) return null;
                if (e.code !== "EACCES" && e.code !== "EPERM" && e.code !== "ENOENT") broken.push(rel + "/");      // (what it held stays, below)
                continue;
            }
            for (const d of list) {
                const name = d.name, r = rel ? rel + "/" + name : name;
                if (SKIP.test(name) || (!deep && SKIP_TOP.test(name))) continue;
                let dir = d.isDirectory(), file = d.isFile();
                if (d.isSymbolicLink()) {
                    /* A link is never followed: what it leads to was not chosen. But Windows says "link" for a file kept in OneDrive
                       too, which is where it says it is: that one is taken */
                    try { const p = path.join(root, r); if (!WIN || !same(await real(p), p)) continue; const st = await fsp.stat(p); dir = st.isDirectory(); file = st.isFile(); } catch (e) { continue; }
                }
                if (dir) { if (deep < MAX_DEEP) dirs.push([r, deep + 1]); continue; }
                const x = extOf(name);
                if (!file || !(VIDEO[x] || SUBS[x])) continue;
                if (old.has(r)) found.push(old.get(r)); else fresh.push(r);
                if (found.length + fresh.length >= MAX_FILES) break;
            }
        }
        for (let i = 0; i < fresh.length; i += 16) {
            const l = await Promise.all(fresh.slice(i, i + 16).map((r) => fsp.lstat(path.join(root, r)).then((st) => [r, st], () => null)));
            // (.ts and .mts are a programmer's files too: a video weighs more; an empty file is one still being copied)
            for (const y of l) if (y && y[1].size > 0 && !(/\.m?ts$/i.test(y[0]) && y[1].size < 1e6)) found.push([y[0], y[1].size, Math.round(Math.max(y[1].mtimeMs || 0, y[1].birthtimeMs || 0) / 1000)]);
        }
        if (broken.length && was) was.files.forEach((x) => { if (broken.some((b) => x[0].startsWith(b))) found.push(x); });
        // pulled out while it was read: what was there before stays
        if (!found.length || broken.length) { if (!(await here(f, root))) return null; }
        found.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
        const h = crypto.createHash("sha256");
        found.forEach((x) => h.update(x[0] + "\n" + x[1] + "\n"));
        const sig = h.digest("hex").slice(0, 16);
        if (was && was.sig === sig && was.files.length === found.length) return was;
        const b = bookOf(found, sig);
        if (byId(f.id)) { books.set(f.id, b); write(bookFile(f.id), { v: 1, sig, files: found }); }
        return b;
    }
    // one reading at a time for a folder
    function read(f) {
        if (!busy.has(f.id)) busy.set(f.id, scan(f).finally(() => busy.delete(f.id)));
        return busy.get(f.id);
    }

    /* ---------- one file: { fh, size, ext }, or a word: "away" (the drive), "gone" (the file), "no" (not ours to give) ---------- */
    async function open(f, fid) {
        const b = book(f.id) || await read(f), x = b && b.files[b.at.get(fid)];
        if (!b) return "away";
        if (!x) return "gone";
        const root = await locate(f);
        if (!root) return "away";
        const rel = x[0], p = path.join(root, rel);
        let r, fh = null;
        try { r = await real(p); } catch (e) { return e.code === "ENOENT" && await here(f, root) ? "gone" : "away"; }
        // inside the chosen folder, itself where it was listed (no link on the way), and a video or a subtitle by its real name
        if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(rel) || !inside(root, r) || !same(r, path.normalize(p)) || !(VIDEO[extOf(r)] || SUBS[extOf(r)])) return "no";
        try {
            const l = await fsp.lstat(r, { bigint: true });
            if (!l.isFile()) return "no";
            fh = await fsp.open(r, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
            const st = await fh.stat({ bigint: true });
            // the very file that was looked at, still at that place now that it is open
            if (!st.isFile() || st.ino !== l.ino || !same(await real(p), r)) { await fh.close(); return "no"; }
            return { fh, size: Number(st.size), ext: extOf(r) };
        } catch (e) {
            if (fh) fh.close().catch(() => {});
            return await here(f, root) ? "gone" : "away";
        }
    }
    // the same, given up after a while: a disk that sleeps, a drive that never answers
    async function openIn(ms, f, fid) {
        const p = open(f, fid), r = await within(ms, p, "late");
        if (r === "late") p.then((x) => { if (x.fh) x.fh.close(); }).catch(() => {});
        return r === "late" ? "away" : r;
    }
    /* The subtitles beside a video: the ones that begin with its name, and those of a "Subs" folder next to it (js/folders.js
       says which are its own, and their language) */
    function beside(f, fid) {
        const b = book(f.id), x = b && b.files[b.at.get(fid)];
        if (!x) return [];
        const cut = x[0].lastIndexOf("/") + 1, dir = x[0].slice(0, cut), name = x[0].slice(cut).replace(/\.\w+$/, "").toLowerCase(), out = [];
        for (const y of b.files) {
            if (!SUBS[extOf(y[0])] || !y[0].startsWith(dir) || y[1] > 6e6) continue;
            const rest = y[0].slice(cut), own = rest.indexOf("/") < 0 ? rest.toLowerCase().startsWith(name) : /^(?:subs?|subtitles?|vtt|srt)\//i.test(rest);
            if (own && out.length < 80) out.push([idOf(y[0]) + "." + extOf(y[0]), rest]);
        }
        return out;
    }

    /* ---------- the helper's /folder/ addresses ---------- */
    function safe(a) { const x = Buffer.from(a), y = Buffer.from(key); return x.length === y.length && crypto.timingSafeEqual(x, y); }
    function end(res, status, body) {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        res.end(body ? JSON.stringify(body) : "");
    }
    async function handle(req, res) {
        const from = String(req.socket && req.socket.remoteAddress || "").replace(/^::ffff:/, ""), url = String(req.url || ""), q = url.indexOf("?"), m = ROUTE.exec(q < 0 ? url : url.slice(0, q));
        if ((from !== "127.0.0.1" && from !== "::1") || !/^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/i.test(String(req.headers.host || ""))) { end(res, 403); return; }
        if (req.method !== "GET" && req.method !== "HEAD") { end(res, 405); return; }
        if (!m || !safe(m[1])) { end(res, 404); return; }
        const f = byId(m[2]);
        // a folder of another computer, or one whose list was lost: it is chosen again
        if (!f) { end(res, m[6] ? 404 : 200, m[6] ? null : { ok: 0, why: "unknown" }); return; }
        if (m[3]) {
            const b = await within(150000, read(f), null), sig = (/[?&]sig=([0-9a-f]{16})(?:&|$)/.exec(url) || [])[1];
            end(res, 200, !b ? { ok: 0, why: "away" } : b.sig === sig ? { ok: 1, same: 1, sig } : { ok: 1, sig: b.sig, full: b.files.length >= MAX_FILES ? 1 : 0, files: b.files.map((x) => [idOf(x[0]), x[0], x[1], x[2]]) });
            return;
        }
        if (m[4]) {
            const r = await openIn(SLOW, f, m[5]);
            if (typeof r === "string") { end(res, 200, { ok: 0, why: r === "no" ? "gone" : r }); return; }
            r.fh.close().catch(() => {});
            end(res, 200, { ok: 1, size: r.size, subs: beside(f, m[5]) });
            return;
        }
        const r = await openIn(SLOW * 2, f, m[6]);
        if (typeof r === "string") { end(res, r === "away" ? 503 : 404); return; }
        if (r.ext !== m[7]) { r.fh.close().catch(() => {}); end(res, 404); return; }
        const n = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(String(req.headers.range || "")), part = !!n && (n[1] !== "" || n[2] !== "");
        let a = 0, z = r.size - 1;
        if (part) { if (n[1] === "") a = Math.max(0, r.size - +n[2]); else { a = +n[1]; if (n[2] !== "") z = Math.min(z, +n[2]); } }
        const head = { "Content-Type": VIDEO[r.ext] || "application/octet-stream", "Accept-Ranges": "bytes", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
        if (a > z || (part && n[1] === "" && !+n[2])) { r.fh.close().catch(() => {}); head["Content-Range"] = "bytes */" + r.size; head["Content-Length"] = 0; res.writeHead(416, head); res.end(); return; }
        head["Content-Length"] = z - a + 1;
        if (part) head["Content-Range"] = "bytes " + a + "-" + z + "/" + r.size;
        res.writeHead(part ? 206 : 200, head);
        if (req.method === "HEAD") { r.fh.close().catch(() => {}); res.end(); return; }
        const s = r.fh.createReadStream({ start: a, end: z, highWaterMark: 262144 });
        s.on("error", (e) => { log("folders: a video stopped (" + e.code + ")"); res.destroy(); });      // the drive pulled out: the page asks why (check)
        res.on("close", () => s.destroy());
        s.pipe(res);
    }

    return { key: () => key, pick, add, drop, list: () => all().map((f) => f.id),
        handle: (req, res) => { handle(req, res).catch((e) => { log("folders: " + (e && e.code || "error")); if (!res.headersSent) end(res, 500); else res.destroy(); }); } };
};

/* desktop/main.js: the system's window, the page's few questions, and the helper told where to send /folder/ */
module.exports.start = function (app, ipcMain, dialog, getWin) {
    let F = null;
    const get = () => F || (F = module.exports({
        dir: app.getPath("userData"), log: (t) => { if (process.argv.includes("--apl-debug")) console.log(t); },
        choose: async () => {
            const w = getWin(), opts = { properties: ["openDirectory", "dontAddToRecent"] }, r = await (w ? dialog.showOpenDialog(w, opts) : dialog.showOpenDialog(opts));
            return r.canceled ? "" : r.filePaths[0] || "";
        }
    }));
    global.APLTV_FOLDERS = (req, res) => get().handle(req, res);
    ipcMain.on("apl:folder-key", (e) => { e.returnValue = get().key(); });
    ipcMain.handle("apl:folder-pick", () => get().pick().catch(() => null));
    ipcMain.handle("apl:folder-drop", (e, id) => get().drop(String(id)));
};

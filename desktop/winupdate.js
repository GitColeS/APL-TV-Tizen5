/* (#178) Windows: a new version of the whole app (its window, its helper, its pages), downloaded and installed by APL TV.
   Before, "Check for Updates" said a version was ready and only the pages followed, once back on Home; the program itself
   had to be downloaded and installed by hand.
   - What to install comes from update.json, signed with APL TV's key (the helper checks the signature: service.js
     signedManifest); the installer's size and SHA-256 are the ones of that list, checked when it is downloaded and once
     more before it runs.
   - The installer (desktop/setup) takes over: "/update" shows a small window and opens APL TV again, "/S" says nothing
     (a version ready, installed when you leave APL TV). Playlists and settings are in another folder, never touched.
   - A copy unpacked from the .zip is updated where it is, without shortcuts nor a line in Windows' list of apps. */
"use strict";
const fs = require("fs"), path = require("path"), http = require("http"), https = require("https"), crypto = require("crypto");
const OFFICIAL = /^https:\/\/raw\.githubusercontent\.com\/Knikt\/APL-TV\/[\w.-]+\/app\/$/;

module.exports = function (app, svc) {
    const debug = process.argv.includes("--apl-debug"), exe = process.execPath, dir = path.dirname(exe);
    const can = process.platform === "win32" && (!process.defaultApp || !!process.env.APLTV_UPDATE_TEST) && !!svc && typeof svc.signedManifest === "function";
    let part = null, ready = null, going = null, started = false;

    function newer(a, b) {
        const x = String(a).split("."), y = String(b).split(".");
        for (let i = 0; i < 4; i++) { const d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (d) return d > 0; }
        return false;
    }
    /* which version is there for this computer: { version } or {} */
    function look(base) {
        if (!can) return Promise.resolve({});
        base = typeof base === "string" && (OFFICIAL.test(base) || (debug && /^http:\/\/127\.0\.0\.1:\d+\//.test(base))) ? base : svc.UPDATE_BASE;
        return new Promise((ok) => svc.signedManifest(base, (e, m) => {
            if (e) { ok({ error: e.message }); return; }
            const w = m.windows;
            if (!w || !/^[\d.]{3,20}$/.test(String(w.version)) || !/^https?:\/\//.test(String(w.url)) || !/^[0-9a-f]{64}$/.test(String(w.sha256)) || !newer(w.version, app.getVersion())) { ok({}); return; }
            part = w;
            ok({ version: w.version });
        }));
    }
    function sumOf(file) {
        return new Promise((ok) => {
            const h = crypto.createHash("sha256"), s = fs.createReadStream(file);
            s.on("error", () => ok("")); s.on("data", (b) => h.update(b)); s.on("end", () => ok(h.digest("hex")));
        });
    }
    function get(url, hops, cb) {
        const req = (/^https:/i.test(url) ? https : http).get(url, { headers: { "User-Agent": "APL-TV" } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) {
                res.resume();
                const to = new URL(res.headers.location, url).href;
                if (!debug && !/^https:/i.test(to)) { cb(new Error("not https")); return; }
                get(to, hops + 1, cb);
                return;
            }
            if (res.statusCode !== 200) { res.resume(); cb(new Error("HTTP " + res.statusCode)); return; }
            cb(null, res);
        });
        req.setTimeout(60000, () => req.destroy(new Error("timeout")));
        req.on("error", (e) => cb(e));
    }
    /* the installer, downloaded and checked: { version } or { error }. say(percent) as it comes */
    function fetchIt(say) {
        if (!part) return Promise.resolve({ error: "nothing to download" });
        if (ready && ready.version === part.version) return Promise.resolve({ version: ready.version });
        if (going) return going;
        const w = part, folder = path.join(app.getPath("temp"), "APL TV update"), file = path.join(folder, "APL-TV-Setup-" + w.version + ".exe"), tmp = file + ".part";
        going = (async () => {
            fs.mkdirSync(folder, { recursive: true });
            // one of another version is of no use any more
            for (const n of fs.readdirSync(folder)) if (path.join(folder, n) !== file) { try { fs.unlinkSync(path.join(folder, n)); } catch (e) {} }
            if (!fs.existsSync(file) || await sumOf(file) !== w.sha256) {
                await new Promise((ok, no) => {
                    let end = false;
                    const stop = (e) => { if (!end) { end = true; no(e); } };
                    get(w.url, 0, (e, res) => {
                        if (e) { stop(e); return; }
                        const out = fs.createWriteStream(tmp), all = +w.size || +res.headers["content-length"] || 0;
                        let got = 0, last = -1;
                        res.on("data", (b) => {
                            got += b.length;
                            if (all && got > all + 1024) { res.destroy(); stop(new Error("too long")); return; }
                            const p = all ? Math.floor(got / all * 100) : 0;
                            if (p !== last) { last = p; try { say(p); } catch (x) {} }
                        });
                        res.on("aborted", () => stop(new Error("cut")));
                        res.on("error", stop); out.on("error", stop);
                        out.on("finish", () => { if (!end) { end = true; ok(); } });
                        res.pipe(out);
                    });
                });
                if (await sumOf(tmp) !== w.sha256) { fs.unlinkSync(tmp); throw new Error("not the file of the signed list"); }
                fs.renameSync(tmp, file);
            }
            ready = { version: w.version, file, sha256: w.sha256 };
            return { version: w.version };
        })().catch((e) => ({ error: e && e.message || String(e) })).then((r) => { going = null; return r; });
        return going;
    }
    /* the installer started (reopen: with its window, APL TV opened again at the end; else quietly). The caller quits */
    function install(reopen) {
        if (!ready || started) return false;
        let ok = false;
        try { ok = crypto.createHash("sha256").update(fs.readFileSync(ready.file)).digest("hex") === ready.sha256; } catch (e) {}
        if (!ok) { ready = null; return false; }
        const mine = fs.existsSync(path.join(dir, "Uninstall APL TV.exe"));
        const args = [reopen ? "/update" : "/S", "/D=" + (process.env.APLTV_UPDATE_TEST || dir)].concat(mine ? [] : ["/noshortcuts"]);
        try {
            const child = require("child_process").spawn(ready.file, args, { detached: true, stdio: "ignore" });
            child.on("error", (e) => console.error("update: " + e.message));
            child.unref();
            started = true;
        } catch (e) { console.error("update: " + e.message); return false; }
        return true;
    }
    return { can, look, fetchIt, install, waiting: () => !!ready && !started };
};

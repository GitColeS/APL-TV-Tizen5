/* (3.4, #221) Why a video's server gives nothing to this computer, and a server whose certificate is not valid.
   Many IPTV providers have an expired or self-made certificate. The helper (app/service/service.js) reads their list all the
   same, once more without the check; Chromium refused their channels and their movies: a full list, and nothing that
   plays ("TS Exception", "video error 4 Format error"). The same rule here: only a server the player was just refused by,
   and never one that showed a valid certificate once (someone on the network could break it on purpose to read a login).
   Asked by js/player.js deskWhy after a failure, before any picture: nothing changes for a stream that plays. */
"use strict";
const { chromiumGet } = require("./sound/relay.js");

module.exports = function (app, session, net, ipcMain, svc, uaOf) {
    const letIn = new Set(), notValid = new Map(), may = new Set();     // servers let in for this run; the names whose certificate is not valid
    const at = (u) => { try { return new URL(u); } catch (e) { return null; } };
    const host = (u) => { const a = at(u); return a && a.protocol === "https:" ? a.host.toLowerCase() : ""; };
    const name = (u) => { const a = at(u); return a ? a.hostname.toLowerCase().replace(/^\[|\]$/g, "") : ""; };
    const once = (u) => svc.tlsKnown(u);                               // showed a valid certificate once
    const relax = (why) => /ERR_CERT_(?!REVOKED|KNOWN_INTERCEPTION)/.test(why);
    /* A session of its own asks: Chromium keeps its first answer about a certificate, and the window's would stay a refusal.
       Nothing of it is written to the disk. */
    const own = session.fromPartition("apl-why", { cache: false });
    own.setCertificateVerifyProc((q, cb) => {
        const n = String(q.hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
        if (q.errorCode === 0) { cb(-3); return; }
        if (relax(q.verificationResult) && may.has(n)) { notValid.set(n, String(q.verificationResult).replace("net::", "")); cb(0); } else cb(-3);
    });
    // the window's own requests: the <video>, hls.js and mpegts.js
    app.on("certificate-error", (e, wc, url, why, cert, cb) => {
        if (letIn.has(host(url)) && relax(why) && !once(url)) { e.preventDefault(); cb(true); }
    });
    // the answer to one request, cut off at once: { status, chain } or { error, chain }; chain: the https servers it went through
    function ask(url) {
        return new Promise((ok) => {
            const chain = [];
            let over = false, q = null;
            const end = (r) => { if (over) return; over = true; clearTimeout(t); try { if (q) q.abort(); } catch (e) { /* over already */ } r.chain = chain; ok(r); };
            const go = (u) => { if (!host(u)) return; chain.push(u); if (once(u)) may.delete(name(u)); else may.add(name(u)); };
            const t = setTimeout(() => end({ error: "ERR_TIMED_OUT" }), 8000);
            try {
                go(url);
                q = net.request({ url, session: own, redirect: "manual", cache: "no-store" });
                q.setHeader("User-Agent", uaOf(url) || session.defaultSession.getUserAgent());
                let hops = 0;
                q.on("redirect", (s, m, u) => { if (++hops > 8) { end({ error: "ERR_TOO_MANY_REDIRECTS" }); return; } go(u); q.followRedirect(); });
                q.on("response", (r) => { r.on("error", () => {}); end({ status: r.statusCode }); });
                q.on("error", (e) => end({ error: (/ERR_[A-Z0-9_]+/.exec(String(e && e.message || e)) || ["ERR_FAILED"])[0] }));
                q.end();
            } catch (e) { end({ error: "ERR_FAILED" }); }
        });
    }
    /* { status } the server's answer, { error } the network's word (ERR_NAME_NOT_RESOLVED, ERR_CONNECTION_RESET...), and
       again: true when a certificate was the reason, and its server is let in now */
    ipcMain.handle("apl:why", async (e, url) => {
        if (!/^https?:\/\//i.test(url) || url.length > 4000) return null;
        const r = await ask(url);
        let cert = "", fresh = false;
        r.chain.forEach((u) => {
            const bad = notValid.get(name(u));
            if (!bad) { if (r.status) svc.tlsVerified(u); return; }
            if (once(u)) return;
            cert = bad;
            if (!letIn.has(host(u))) { letIn.add(host(u)); fresh = true; }
        });
        return { status: r.status || 0, error: r.error || "", cert, again: fresh && r.status >= 200 && r.status < 300 };
    });
    // the Dolby sound's requests (sound/relay.js), made here and not by the window: the same servers
    const window_ = chromiumGet(net, session.defaultSession), mine = chromiumGet(net, own);
    return { get: (url, headers, cb) => letIn.has(host(url)) && !once(url)
        ? mine(url, Object.assign({ "User-Agent": uaOf(url) || session.defaultSession.getUserAgent() }, headers), cb) : window_(url, headers, cb) };
};

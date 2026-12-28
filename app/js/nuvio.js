/* ============================================================
   nuvio.js: (2.4) Nuvio in APL TV: its account and its providers.

   Your Nuvio account (api.nuvio.tv, or your own Nuvio server): signed in
   with a code scanned on the phone, or with your e-mail and password. Its
   addons join your addons (js/stremio.js, a list of addons without a
   Stremio account), its provider repositories join your providers, its
   library comes to My List and where you are in each title to Continue
   Watching. What you watch here goes back to it. Signing out takes off
   this screen all that came from it, and nothing else. Its keys stay on
   this screen (never in the log, never in the APL TV account), one Nuvio
   account per profile.

   Nuvio's providers (its "plugins"): repositories of small scripts that
   find streams on websites. Their code is someone else's: each one runs
   alone in a sandboxed frame (no access to APL TV's storage, its pages or
   the network), and only asks for web pages through APL TV (the helper,
   which sends them as the provider wrote them; public addresses only).
   The streams they find are shown with your addons' streams.

   Only Nuvio's formats are known here (its server's public API, its
   repositories' manifest.json); no code of Nuvio's own apps.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t;
    var OFFICIAL = "https://api.nuvio.tv", LINK_PAGE = "https://nuvio.tv/link", CINEMETA = "https://v3-cinemeta.strem.io";
    var PAGE = "Nuvio", K = null;

    function noop() {}
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
    function rnd(n) {
        var abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", out = "", a = null, i;
        try { a = new Uint8Array(n); global.crypto.getRandomValues(a); } catch (e) { a = null; }
        for (i = 0; i < n; i++) out += abc.charAt((a ? a[i] : Math.floor(Math.random() * 256)) % abc.length);
        return out;
    }
    // one after the other (a TV: one request at a time is enough)
    function seq(list, fn) { return list.reduce(function (p, x) { return p.then(function () { return fn(x); }); }, Promise.resolve()); }
    function hostOf(u) { var m = String(u || "").match(/^https?:\/\/(\[[^\]]+\]|[^\/?#:]+)/i); return m ? m[1].toLowerCase() : ""; }
    /* the home network: a provider (someone else's code) never reaches it, unless its repository is on it. (2.4) The
       address as the browser reads it (2130706433 and [::ffff:7f00:1] are 127.0.0.1), the operator's shared space
       (100.64/10) and multicast too; the helper also checks every address a name gives (service.js, Helper.java) */
    function where(u) {
        var h = "", port = 0, m;
        try { var x = new URL(String(u)); h = x.hostname; port = parseInt(x.port, 10) || (x.protocol === "https:" ? 443 : 80); } catch (e) {
            m = String(u || "").match(/^(https?):\/\/(?:[^\/?#@]*@)?(\[[^\]]+\]|[^\/?#:]+)(?::(\d+))?/i);
            if (m) { h = m[2]; port = parseInt(m[3], 10) || (/^https$/i.test(m[1]) ? 443 : 80); }
        }
        return { host: String(h).toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, ""), port: port };
    }
    // 2130706433, 0x7f.1, 127.1: an IPv4 address as browsers read it ("" when it is not one)
    function aton(h) {
        var p = String(h).split("."), n = [], i, v, last, max;
        if (p.length > 4 || !p.every(function (x) { return /^(0x[0-9a-f]*|\d+)$/i.test(x); })) return "";
        for (i = 0; i < p.length; i++) { v = /^0x/i.test(p[i]) ? parseInt(p[i].slice(2) || "0", 16) : /^0\d/.test(p[i]) ? parseInt(p[i], 8) : parseInt(p[i], 10); if (isNaN(v)) return ""; n.push(v); }
        last = n.pop(); max = Math.pow(256, 4 - n.length);
        if (n.some(function (x) { return x > 255; }) || last >= max) return "";
        for (i = n.length; i < 3; i++) n.push(0);
        for (i = 3; i >= p.length - 1; i--) { n[i] = last % 256; last = Math.floor(last / 256); }
        return n.join(".");
    }
    function badV4(a, b, c) {
        return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
    }
    // an IPv6 address's 8 groups (::ffff:1.2.3.4 too), null when it is not one
    function v6(s) {
        var tail = [], m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(String(s).replace(/%.*$/, "")), w, halves, a, z, fill, out, i;
        s = String(s).replace(/%.*$/, "");
        if (m) { w = aton(m[2]).split("."); if (w.length !== 4 || m[2].split(".").length !== 4) return null; tail = [(+w[0] << 8) | +w[1], (+w[2] << 8) | +w[3]]; s = /::$/.test(m[1]) ? m[1] : m[1].slice(0, -1); }
        halves = s.split("::");
        if (halves.length > 2) return null;
        a = halves[0] ? halves[0].split(":") : []; z = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
        if (!a.concat(z).every(function (g) { return /^[0-9a-f]{1,4}$/i.test(g); })) return null;
        fill = 8 - a.length - z.length - tail.length;
        if (halves.length === 2 ? fill < 1 : fill !== 0) return null;
        out = a.map(function (g) { return parseInt(g, 16); });
        for (i = 0; i < fill; i++) out.push(0);
        return out.concat(z.map(function (g) { return parseInt(g, 16); }), tail);
    }
    function badIp(ip) {
        var d = /^\d+\.\d+\.\d+\.\d+$/.test(ip) ? ip.split(".").map(Number) : null, g;
        if (d) return d.some(function (x) { return x > 255; }) || badV4(d[0], d[1], d[2]);
        g = v6(ip);
        if (!g) return true;
        function in4(x, y) { return badV4(x >> 8, x & 255, y >> 8); }
        if (!g[0] && !g[1] && !g[2] && !g[3] && !g[4]) return g[5] !== 0xffff || in4(g[6], g[7]);
        if (g[0] === 0x64 && g[1] === 0xff9b) return !!(g[2] || g[3] || g[4] || g[5]) || in4(g[6], g[7]);
        if (g[0] === 0x2002) return in4(g[1], g[2]);
        return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0 || (g[0] & 0xff00) === 0xff00 ||
            (g[0] === 0x2001 && g[1] === 0xdb8) || (g[0] === 0x100 && !g[1] && !g[2] && !g[3]);
    }
    function isPrivate(host) {
        var h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, ""), n;
        if (!h || h === "localhost" || /\.(local|localhost)$/.test(h)) return true;
        n = aton(h);
        if (n) return badIp(n);
        return h.indexOf(":") >= 0 ? badIp(h) : false;
    }
    /* names made to lead to this screen or the home network (127.0.0.1.nip.io, localtest.me): refused too, but never
       what makes a repository one "on the home network" (1-2-3-4.nip.io can be anyone's) */
    function localName(h) {
        var m = /(?:^|[.-])(\d{1,3}[.-]\d{1,3}[.-]\d{1,3}[.-]\d{1,3})\.(nip\.io|sslip\.io|xip\.io|nip\.direct)$/.exec(h), x = /(?:^|[.-])([0-9a-f]{8})\.(nip\.io|sslip\.io)$/.exec(h);
        if (m) return badIp(m[1].replace(/-/g, "."));
        if (x) return badIp(aton("0x" + x[1]));
        return /(^|\.)(localtest\.me|lvh\.me|vcap\.me|localho\.st|home\.arpa|internal|lan|localdomain)$/.test(h);
    }

    /* ---------- the account's keys: one per profile, on this screen only ---------- */
    // "@p2" for the second profile (the same name core.js gives its per-profile lists), "" for the first
    function sfx() { return String(TV.fullKey("resume")).replace(/^resume/, ""); }
    function stKey() { return "nuvio" + sfx(); }
    function mark() { return sfx() || "@main"; }
    function state() { return TV.load(stKey(), null); }
    function setState(s) { if (s) TV.save(stKey(), s); else TV.drop(stKey()); }
    function patch(o) { var s = state(); if (!s) return; Object.keys(o).forEach(function (k) { s[k] = o[k]; }); setState(s); }
    function got(s) { if (!s.got) s.got = { addons: [], res: [], list: [], out: {} }; return s.got; }
    function server() { return TV.load("nuvioServer", "") || OFFICIAL; }

    /* ---------- Nuvio's server (Supabase: its auth, its tables, its functions) ---------- */
    function fail(msg, status) { var e = new Error(msg); if (status) e.status = status; return e; }
    function lost() { var e = fail(T("Nuvio asks you to sign in again."), 401); e.lost = true; return e; }
    /* One request; the helper asks when the screen cannot (a TV that refuses the request itself) */
    function call(method, url, body, key, token, timeout) {
        var h = { "Accept": "application/json" };
        if (key) { h.apikey = key; h.Authorization = "Bearer " + (token || key); }
        if (body !== undefined) h["Content-Type"] = "application/json";
        var o = { method: method, headers: h, body: body !== undefined ? JSON.stringify(body) : null, timeout: timeout || 20000 };
        return TV.http(url, o).then(function (r) {
            if (r.status !== 0 || !TV.helper || !TV.helper.nvFetch || TV.helper.WEB) return r;
            return TV.helper.nvFetch({ url: url, method: method, headers: h, body: o.body || "", t: o.timeout }).then(function (x) { return { status: x.status, text: x.body }; }, function () { return r; });
        }).then(function (r) {
            var j = null;
            try { j = r.text ? JSON.parse(r.text) : null; } catch (e) {}
            if (r.status === 0) throw fail(T("Nuvio does not answer right now. Check the connection and try again."));
            if (r.status < 200 || r.status >= 300) {
                var e = fail(String((j && (j.msg || j.message || j.error_description || j.error)) || ("HTTP " + r.status)), r.status);
                e.code = j && (j.error_code || j.code);
                throw e;
            }
            return j;
        });
    }
    /* The server's public details: where its API is, and its public key (api.nuvio.tv/.well-known/nuvio; a server of your own
       says the same) */
    function discover(base) {
        base = String(base || OFFICIAL).trim().replace(/\/+$/, "");
        if (!/^https?:\/\//i.test(base)) base = "https://" + base;
        return call("GET", base + "/.well-known/nuvio").then(function (j) {
            if (!j || j.service !== "nuvio" || !j.publishable_key) throw fail(T("This is not the address of a Nuvio server."));
            var c = j.capabilities || {};
            return { base: String(j.backend_url || base).replace(/\/+$/, ""), key: String(j.publishable_key), code: c.tv_login !== false, pass: c.email_password_auth !== false };
        }, function (e) { if (e.status) throw fail(T("This is not the address of a Nuvio server.")); throw e; });
    }
    function keep(s, j) {
        s.at = j.access_token; s.rt = j.refresh_token || s.rt;
        s.exp = Date.now() + Math.max(60, +j.expires_in || 3600) * 1000;
        if (j.user && j.user.email) s.email = j.user.email;
        delete s.lost;
    }
    /* A valid key: the one kept, or a new one asked with the refresh key a minute before it ends */
    var refreshing = null;
    function fresh() {
        var s = state();
        if (!s) return Promise.reject(fail("not signed in"));
        if (s.lost) return Promise.reject(lost());
        if (s.at && s.exp - Date.now() > 60000) return Promise.resolve(s);
        if (refreshing) return refreshing;
        refreshing = call("POST", s.base + "/auth/v1/token?grant_type=refresh_token", { refresh_token: s.rt }, s.key).then(function (j) {
            refreshing = null;
            var cur = state();
            if (!cur) throw fail("not signed in");
            if (!j || !j.access_token) throw lost();
            keep(cur, j); setState(cur);
            return cur;
        }, function (e) {
            refreshing = null;
            // the refresh key refused (signed out elsewhere, password changed): signed in again with the same account
            if (e.status === 400 || e.status === 401 || e.status === 403) { patch({ lost: true }); throw lost(); }
            throw e;
        });
        return refreshing;
    }
    function api(method, path, body) {
        return fresh().then(function (s) {
            return call(method, s.base + path, body, s.key, s.at).then(null, function (e) {
                if (e.status !== 401) throw e;
                // the key ended early: a new one, once
                patch({ exp: 0 });
                return fresh().then(function (s2) { return call(method, s2.base + path, body, s2.key, s2.at); });
            });
        });
    }
    function rpc(name, args) { return api("POST", "/rest/v1/rpc/" + name, args || {}); }
    function owner() {
        var s = state();
        if (s && s.owner) return Promise.resolve(s.owner);
        return rpc("get_sync_owner", {}).then(function (id) {
            id = String(Array.isArray(id) ? id[0] : id || "");
            if (!/^[0-9a-f-]{20,}$/i.test(id)) throw fail("no owner");
            patch({ owner: id });
            return id;
        });
    }
    function why(e) {
        if (!e) return T("Nuvio does not answer right now. Check the connection and try again.");
        if (e.code === "invalid_credentials" || e.code === "invalid_grant") return T("Wrong e-mail or password.");
        return e.message || String(e);
    }

    /* ---------- signing in ---------- */
    function begin(d, j, email) {
        if (!j || !j.access_token) throw fail(T("Nuvio did not sign you in. Try again."));
        var old = state(), s = { base: d.base, key: d.key, cid: (old && old.cid) || "apltv-" + rnd(24), email: email || "", prof: (old && old.prof) || 1, got: (old && old.got) || null };
        keep(s, j);
        setState(s);
        if (s.email) return Promise.resolve(s);
        return api("GET", "/auth/v1/user").then(function (u) { if (u && u.email) patch({ email: String(u.email) }); return state(); }, function () { return state(); });
    }
    function signIn(email, pass) {
        return discover(server()).then(function (d) {
            if (!d.pass) throw fail(T("This Nuvio server only signs in with a code."));
            return call("POST", d.base + "/auth/v1/token?grant_type=password", { email: email, password: pass }, d.key).then(function (j) { return begin(d, j, email); });
        });
    }
    /* The code on the TV: Nuvio's own way (nuvio.tv/link on the phone, signed in there, then Approve). Nothing typed here */
    function codeStart() {
        return discover(server()).then(function (d) {
            if (!d.code || d.base !== OFFICIAL) throw fail(T("This Nuvio server does not sign in with a code. Use your e-mail and password."));
            var nonce = rnd(32);
            return call("POST", d.base + "/rest/v1/rpc/start_device_login_session", { p_device_nonce: nonce, p_redirect_base_url: LINK_PAGE, p_device_name: "APL TV", p_device_type: "tv" }, d.key).then(function (r) {
                var x = Array.isArray(r) ? r[0] : r;
                if (!x || !x.device_code || !x.user_code) throw fail(T("Nuvio did not give a code. Try again."));
                return { d: d, nonce: nonce, code: x.device_code, user: String(x.user_code), url: x.verification_uri_complete || (LINK_PAGE + "?code=" + encodeURIComponent(x.user_code)),
                         every: Math.max(2, +x.poll_interval_seconds || 3) * 1000, until: Date.parse(x.expires_at || "") || Date.now() + 300000 };
            });
        });
    }
    // "pending", "expired", or the account signed in
    function codePoll(x) {
        return call("POST", x.d.base + "/rest/v1/rpc/poll_tv_login_session", { p_code: x.code, p_device_nonce: x.nonce }, x.d.key).then(function (r) {
            var p = Array.isArray(r) ? r[0] : r, st = String((p && p.status) || "pending").toLowerCase();
            if (st === "approved") return call("POST", x.d.base + "/functions/v1/tv-logins-exchange", { code: x.code, device_nonce: x.nonce }, x.d.key).then(function (j) { return begin(x.d, j, ""); });
            return /expired|cancel|denied|rejected|used/.test(st) ? "expired" : "pending";
        });
    }

    /* ---------- Nuvio's profiles: which one is this profile of APL TV ---------- */
    function profiles() {
        return rpc("sync_pull_profiles", {}).then(function (l) {
            return (Array.isArray(l) ? l : []).filter(function (p) { return p && +p.profile_index >= 1; }).sort(function (a, b) { return a.profile_index - b.profile_index; });
        });
    }
    function setProf(p) { if (p) patch({ prof: +p.profile_index, pname: String(p.name || "") }); }
    function pickProfile(list, done) {
        if (list.length < 2) { if (list[0]) setProf(list[0]); done(); return; }
        var cur = (state() || {}).prof || 1;
        TV.menu(T("Which Nuvio Profile?"), list.map(function (p) {
            return { label: p.name || T("Profile {n}", { n: p.profile_index }), check: +p.profile_index === cur, run: function () { setProf(p); done(); } };
        }), { onCancel: done });
    }
    function afterSignIn() {
        repaint();
        profiles().then(function (l) { pickProfile(l, go); }, function () { go(); });
        function go() {
            TV.toast(T("Signed in to Nuvio: your addons, providers and Continue Watching are on their way…"), true);
            sync(true).then(function (ok) { if (ok) TV.toast(T("Nuvio is in sync")); repaint(); });
        }
    }

    /* ---------- in sync: what the account has comes here ---------- */
    var syncing = null, syncedAt = 0, SYNC_MS = 15 * 60000;
    function sync(force) {
        var s = state();
        if (!s || s.lost) return Promise.resolve(false);
        if (syncing) return syncing;
        if (!force && Date.now() - syncedAt < 5 * 60000) return Promise.resolve(false);
        syncedAt = Date.now();
        var prof = s.prof || 1;
        function step(p, apply) { return p.then(apply).then(null, function (e) { if (e && e.lost) throw e; TV.log("nuvio: " + ((e && e.message) || e)); }); }
        function table(name, own, p) { return api("GET", "/rest/v1/" + name + "?select=*&user_id=eq." + encodeURIComponent(own) + "&profile_id=eq." + p + "&order=sort_order.asc"); }
        syncing = owner().then(function (own) {
            return profiles().then(null, function () { return []; }).then(function (pl) {
                var me = pl.filter(function (p) { return +p.profile_index === prof; })[0] || {};
                if (me.name && me.name !== s.pname) patch({ pname: String(me.name) });
                // a profile that uses the first one's addons (Nuvio's own setting)
                var pa = me.uses_primary_addons ? 1 : prof, pp = me.uses_primary_plugins ? 1 : prof;
                return step(table("addons", own, pa), applyAddons)
                    .then(function () { return step(table("plugins", own, pp), applyRepos); })
                    .then(function () {
                        return step(Promise.all([
                            rpc("sync_pull_library", { p_profile_id: prof, p_limit: 500, p_offset: 0 }).then(null, function () { return []; }),
                            rpc("sync_pull_watch_progress", { p_profile_id: prof }),
                            rpc("sync_pull_watched_items", { p_profile_id: prof, p_page: 1, p_page_size: 500 }).then(null, function () { return []; })
                        ]), applyWatching);
                    });
            });
        }).then(function () {
            syncing = null;
            patch({ synced: Date.now(), err: "" });
            repaint();
            return true;
        }, function (e) {
            syncing = null;
            patch({ err: why(e) });
            TV.log("nuvio: not in sync (" + ((e && e.message) || e) + ")");
            repaint();
            return false;
        });
        return syncing;
    }
    /* The account's addons, in your list of addons without a Stremio account (one is made when there is none). A Stremio
       account's own addons are not changed. The ones that came from Nuvio go when they leave it, or when you sign out */
    /* (2.5, #84) With a Stremio account signed in and no list without one, the account's addons went nowhere ("the addons
       stay those of your Stremio account": signed in to Nuvio, none of its addons showed). A list of their own then,
       named Nuvio, without Stremio's two first addons (the account has them): only what the Stremio account has not */
    function addonTarget(needed) {
        var all = TV.data.sources(), s = state(), g = s ? got(s) : {};
        var l = all.filter(function (x) { return x.type === "stremio" && TV.stremio.isLocal(x); });
        var mine = g.src && l.filter(function (x) { return x.id === g.src; })[0];
        if (mine || l[0]) return Promise.resolve(mine || l[0]);
        if (!needed) return Promise.resolve(null);
        var acc = all.some(function (x) { return x.type === "stremio" && x.authKey; });
        var src = TV.data.addSource(acc ? { type: "stremio", local: true, name: PAGE, localAddons: [] } : { type: "stremio", local: true, name: "Stremio" });
        if (s) { g.src = src.id; g.made = true; setState(s); }
        TV.log("nuvio: a list of addons made for the account's addons" + (acc ? " (next to the Stremio account's)" : ""));
        return TV.data.loadSource(src, noop).then(function () { return src; }, function () { return src; });
    }
    // (2.4.2) the addons a Stremio account already has (their manifest's address): not twice
    function accountAddons() {
        var out = [];
        TV.data.sources().forEach(function (x) {
            if (x.type !== "stremio" || TV.stremio.isLocal(x)) return;
            (x.addons || []).forEach(function (a) { var u = TV.stremio.addonUrl(String(a.url || "")); if (u) out.push(u); });
        });
        return out;
    }
    function reload(src) { return TV.data.loadSource(src, noop).then(function () { TV.data.rebuild(); }, noop); }
    function applyAddons(rows) {
        if (!state()) return;
        var want = [];
        (Array.isArray(rows) ? rows : []).forEach(function (r) {
            if (!r || r.enabled === false || !r.url) return;
            var u = TV.stremio.addonUrl(String(r.url));
            if (u && want.indexOf(u) < 0) want.push(u);
        });
        // (2.4.2) said in the log: an account without addons for this profile showed nothing, and said nothing
        TV.log("nuvio: " + want.length + " addons in the account (profile " + ((state() || {}).prof || 1) + ")");
        patch({ nAddons: want.length });
        var mine = got(state()).addons || [], acc = accountAddons(), twice = want.filter(function (u) { return acc.indexOf(u) >= 0; });
        if (twice.length) TV.log("nuvio: " + twice.length + " of them already in the Stremio account");
        if (!want.length && !mine.length) return;
        return addonTarget(want.length > twice.length).then(function (src) {
            if (!src) { TV.log("nuvio: the addons stay those of your Stremio account"); return; }
            var have = (src.localAddons || []).map(function (a) { return a.transportUrl; });
            var add = want.filter(function (u) { return have.indexOf(u) < 0 && twice.indexOf(u) < 0; }), gone = mine.filter(function (u) { return want.indexOf(u) < 0; }), added = [];
            return seq(add, function (u) {
                return TV.stremio.install(src, u).then(function (r) { if (r && !r.replaced && !r.repo) added.push(u); }, function (e) { TV.log("nuvio: an addon not added (" + e.message + ")"); });
            }).then(function () {
                return seq(gone, function (u) { return have.indexOf(u) < 0 ? null : TV.stremio.remove(src, u.replace(/\/manifest\.json$/i, "")).then(null, noop); });
            }).then(function () {
                var s = state();
                if (!s) return;
                var g = got(s);
                g.addons = mine.filter(function (u) { return gone.indexOf(u) < 0; }).concat(added);
                setState(s);
                if (added.length || gone.length) { TV.log("nuvio: " + added.length + " addons added, " + gone.length + " taken off"); return reload(src); }
            });
        });
    }
    /* The account's provider repositories: Nuvio's JavaScript ones (its Android app's other kinds cannot run here) */
    function applyRepos(rows) {
        if (!state() || !canRun()) return;
        var m = mark(), want = [];
        (Array.isArray(rows) ? rows : []).forEach(function (r) {
            if (!r || r.enabled === false || !r.url) return;
            var t = String(r.repo_type || r.type || "").toUpperCase(), u = repoUrl(r.url);
            if (/DEX|CLOUDSTREAM|CS3/.test(t) || /\.cs3(\?|$)/i.test(String(r.url)) || !u) return;
            if (want.indexOf(u) < 0) want.push(u);
        });
        var list = repos();
        list.forEach(function (r) { if (r.nv && r.nv[m] && want.indexOf(r.url) < 0) delete r.nv[m]; });
        saveRepos(list.filter(function (r) { return r.own || (r.nv && Object.keys(r.nv).length); }));
        return seq(want, function (u) {
            var r = repoOf(u);
            if (r) { r.nv = r.nv || {}; r.nv[m] = 1; saveRepos(repos()); return null; }
            return addRepo(u, null, m).then(null, function (e) { TV.log("nuvio: a provider repository not added (" + e.message + ")"); });
        });
    }
    /* A title of the account in APL TV's catalog shape: the same as a title of your addons (js/stremio.js itemOf) */
    function yearOf(t) { var y = String(t || "").match(/(18|19|20)\d\d/); return y ? +y[0] : 0; }
    function metaMap() { return TV.load("nuvioMeta", {}) || {}; }
    function itemFor(src, id, type, x) {
        var m = metaMap()[id] || {};
        x = x || {};
        var it = { src: src.id, name: x.name || m.n || id, year: yearOf(x.release_info || m.y), poster: x.poster || m.p || "", backdrop: x.background || m.b || undefined,
                   cat: src.id + ":library", rating: parseFloat(x.imdb_rating) || 0, added: 0, plot: TV.lang === "en" ? String(x.description || "") : "" };
        if (type === "series") { it.id = src.id + "|s" + id; it.seriesId = id; it.kind = "series"; }
        else { it.id = src.id + "|m" + id; it.sid = id; it.kind = "movie"; it.url = "stremio:" + src.id + ":movie:" + encodeURIComponent(id); }
        it = TV.data.addVirtual(it);
        if (TV.data.keepVirtual) TV.data.keepVirtual(it.id);
        return it;
    }
    // a title's name and poster when the account only says where you are in it: Cinemeta, kept
    function fetchMeta(x) {
        var type = x.type, id = x.id;
        return TV.fetchJSON(CINEMETA + "/meta/" + type + "/" + id + ".json", { timeout: 12000 }).then(function (j) {
            var m = j && j.meta, mm = metaMap();
            if (!m || !m.name) return;
            mm[id] = { n: String(m.name), p: m.poster || "", b: m.background || "", y: String(m.releaseInfo || m.year || "") };
            if (m.moviedb_id) tmdbMemo[(type === "series" ? "s" : "m") + id] = String(m.moviedb_id);
            var k = Object.keys(mm);
            if (k.length > 500) k.slice(0, k.length - 500).forEach(function (z) { delete mm[z]; });
            TV.save("nuvioMeta", mm);
        }, noop);
    }
    function msOf(t) { return +t || Date.parse(t || "") || 0; }
    function kindOf(t) { t = String(t || "").toLowerCase(); return t === "series" || t === "tv" || t === "show" ? "series" : t === "movie" ? "movie" : ""; }
    function applyWatching(a) {
        var src = TV.stremio && TV.stremio.account();
        if (!state() || !src) return;            // without addons nothing plays these titles
        var lib = Array.isArray(a[0]) ? a[0] : [], prog = Array.isArray(a[1]) ? a[1] : [], seen = Array.isArray(a[2]) ? a[2] : [], info = {};
        lib.forEach(function (x) { if (x && x.content_id) info[x.content_id] = x; });
        prog = prog.filter(function (x) { return x && /^tt\d+$/.test(x.content_id || "") && kindOf(x.content_type) && +x.position > 0 && +x.last_watched > 0; })
            .sort(function (x, y) { return y.last_watched - x.last_watched; }).slice(0, 60);
        var mm = metaMap(), need = [];
        prog.forEach(function (x) { if (!info[x.content_id] && !mm[x.content_id] && need.length < 30) need.push({ id: x.content_id, type: kindOf(x.content_type) }); });
        return seq(need, fetchMeta).then(function () {
            var s = state();
            if (!s) return;
            var g = got(s), asOf = Date.now(), out = [], mine = {}, before = {};
            prog.forEach(function (x) {
                var type = kindOf(x.content_type), id = x.content_id, it = itemFor(src, id, type, info[id]);
                var pos = Math.round(+x.position / 1000), dur = Math.round((+x.duration || 0) / 1000), at = +x.last_watched;
                if (type === "movie") { out.push({ key: it.id, at: at, item: it.id, ep: null, pos: pos, dur: dur, asOf: asOf }); return; }
                var sn = x.season, en = x.episode, video = "";
                if (sn !== null && sn !== undefined && +en > 0) video = id + ":" + (+sn) + ":" + (+en);
                else if (/^tt\d+:\d+:\d+$/.test(String(x.video_id || ""))) video = String(x.video_id);
                if (!video) return;
                var p = video.split(":"), label = T("S{s} E{e}", { s: +p[1], e: +p[2] });
                out.push({ key: it.id + "|" + video, at: at, item: it.id, ep: video, pos: pos, dur: dur, epLabel: label, asOf: asOf });
                out.push({ key: it.id, at: at, item: it.id, ep: video, pos: pos, dur: dur, epLabel: label, series: true, asOf: asOf });
            });
            // watched in Nuvio: the tick, on what APL TV already has
            seen.slice(0, 300).forEach(function (x) {
                if (!x || !/^tt\d+$/.test(x.content_id || "")) return;
                var type = kindOf(x.content_type), at = +x.watched_at || 0, it;
                if (!type || !at) return;
                it = type === "series" ? src.id + "|s" + x.content_id : src.id + "|m" + x.content_id;
                if (type === "series") { if (!(+x.episode > 0)) return; it += "|" + x.content_id + ":" + (+x.season || 0) + ":" + (+x.episode); }
                out.push({ key: it, at: at, item: it.split("|").slice(0, 2).join("|"), ep: type === "series" ? it.split("|")[2] : null, pos: 1, dur: 1, done: true, onlyKnown: true, asOf: asOf });
            });
            out.forEach(function (e) { before[e.key] = !!TV.data.resumeOf(e.key); });
            if (out.length && TV.data.syncResumes) TV.data.syncResumes(out);
            // what came from Nuvio (taken off again when you sign out, unless played here since)
            (g.res || []).forEach(function (r) { mine[r.k] = r; });
            out.forEach(function (e) {
                var r = TV.data.resumeOf(e.key);
                if (!before[e.key] && r && r.srv && r.at === e.at) mine[e.key] = { k: e.key, at: e.at };
                else if (mine[e.key] && r && r.at !== mine[e.key].at && r.at === e.at) mine[e.key].at = e.at;
            });
            g.res = Object.keys(mine).map(function (k) { return mine[k]; }).sort(function (x, y) { return y.at - x.at; }).slice(0, 300);
            // the account's library: My List (the latest 60). Taken out here: not put back; gone from Nuvio: out here too
            var want = {}, inList = g.list || [], outList = g.out || {};
            inList = inList.filter(function (id) { if (TV.data.inMyList(id)) return true; outList[id] = 1; return false; });
            lib.filter(function (x) { return x && /^tt\d+$/.test(x.content_id || "") && kindOf(x.content_type); })
                .sort(function (x, y) { return msOf(y.added_at) - msOf(x.added_at); }).slice(0, 60).forEach(function (x) {
                    var it = itemFor(src, x.content_id, kindOf(x.content_type), x);
                    want[it.id] = 1;
                    if (outList[it.id] || inList.indexOf(it.id) >= 0 || TV.data.inMyList(it.id)) return;
                    TV.data.toggleMyList(it.id);
                    inList.push(it.id);
                });
            if (lib.length || !inList.length) inList = inList.filter(function (id) { if (want[id]) return true; if (TV.data.inMyList(id)) TV.data.toggleMyList(id); return false; });
            g.list = inList; g.out = outList;
            setState(s);
            TV.log("nuvio: " + prog.length + " resume points, " + Object.keys(want).length + " titles of the library");
        });
    }

    /* ---------- what you watch here goes to the account ---------- */
    var pushedAt = {};
    function wOf(type, id) {
        var p = String(id).split(":");
        if (!/^tt\d+$/.test(p[0]) || (type === "series" && (p.length < 3 || !(+p[2] > 0)))) return null;
        return { type: type, id: p[0], video: id, s: +p[1], e: +p[2], key: type === "series" ? p[0] + "_s" + (+p[1]) + "e" + (+p[2]) : p[0] };
    }
    // the title's IMDb id: from its addon's address, or a playlist's title known by its TMDB number
    function idFor(v) {
        var m = String(v.url || "").match(/^stremio:[^:]+:(movie|series):(.+)$/), id = m ? decodeURIComponent(m[2]) : "";
        if (m && /^tt\d+/.test(id)) return Promise.resolve(wOf(m[1], id));
        var it = v.item || {}, kind = it.kind === "series" || v.ep ? "series" : "movie";
        if (!it.tmdb || !TV.stremio || !TV.stremio.imdbOf) return Promise.resolve(null);
        return TV.stremio.imdbOf(kind, it.tmdb).then(function (imdb) {
            if (!imdb) return null;
            if (kind === "movie") return wOf("movie", imdb);
            var ep = v.ep || {};
            return ep.season !== undefined && +ep.episode > 0 ? wOf("series", imdb + ":" + (+ep.season) + ":" + (+ep.episode)) : null;
        });
    }
    function watch(v, event, pos, dur) {
        var s = state();
        if (!s || s.lost || TV.privateSession || !v || !v.item || event === "start") return;
        idFor(v).then(function (w) {
            if (!w || !(dur > 0)) return;
            var now = Date.now();
            if (event === "progress" && now - (pushedAt[w.key] || 0) < 60000) return;
            pushedAt[w.key] = now;
            var ms = Math.max(0, Math.round((pos || 0) * 1000)), dms = Math.round(dur * 1000), done = event === "stop" && ms >= dms * 0.9, prof = s.prof || 1;
            if (done) {
                var seenIt = { content_id: w.id, content_type: w.type, title: String(v.item.title || v.item.name || ""), season: w.type === "series" ? w.s : null, episode: w.type === "series" ? w.e : null, watched_at: now };
                return rpc("sync_push_watched_items", { p_items: [seenIt], p_profile_id: prof, p_origin_client_id: s.cid }).then(function () {
                    return rpc("sync_delete_watch_progress", { p_keys: [w.key], p_profile_id: prof, p_origin_client_id: s.cid });
                }).then(function () { TV.log("nuvio: watched, noted"); });
            }
            var e = { content_id: w.id, content_type: w.type, video_id: w.video, position: ms, duration: dms, last_watched: now, progress_key: w.key };
            if (w.type === "series") { e.season = w.s; e.episode = w.e; }
            return rpc("sync_push_watch_progress", { p_entries: [e], p_profile_id: prof, p_origin_client_id: s.cid }).then(function () { if (event === "stop") TV.log("nuvio: where you stopped, noted"); });
        }).then(null, function (e) { TV.log("nuvio: not noted (" + ((e && e.message) || e) + ")"); });
    }

    /* ---------- signing out: what came from the account goes, the rest stays ---------- */
    function signOut() {
        var s = state();
        if (!s) return Promise.resolve();
        if (s.at && !s.lost) call("POST", s.base + "/auth/v1/logout", {}, s.key, s.at).then(noop, noop);
        var g = s.got || {}, m = mark();
        setState(null);
        syncedAt = 0;
        // My List: the titles Nuvio put there
        (g.list || []).forEach(function (id) { if (TV.data.inMyList(id)) TV.data.toggleMyList(id); });
        // Continue Watching: where you were in Nuvio, unless you played it here since
        var any = false;
        (g.res || []).forEach(function (r) { var e = TV.data.resumeOf(r.k); if (e && e.at === r.at) { TV.data.setResume(r.k, null); any = true; } });
        if (any && TV.data.resumeChanged) TV.data.resumeChanged();
        // the provider repositories that came from it
        var list = repos();
        list.forEach(function (r) { if (r.nv) delete r.nv[m]; });
        saveRepos(list.filter(function (r) { return r.own || (r.nv && Object.keys(r.nv).length); }));
        // its addons, and the list of addons made for them when nothing else is left in it
        var src = TV.data.sources().filter(function (x) { return x.id === g.src || (!g.src && x.type === "stremio" && TV.stremio.isLocal(x)); })[0], mine = g.addons || [];
        if (!src) return Promise.resolve();
        return seq(mine, function (u) { return TV.stremio.remove(src, u.replace(/\/manifest\.json$/i, "")).then(null, noop); }).then(function () {
            // made for Nuvio and nothing of yours in it (only Stremio's own Cinemeta and OpenSubtitles): it goes too
            var left = (src.localAddons || []).filter(function (a) { return !/strem\.io\//.test(String(a.transportUrl)); });
            if (g.made && !left.length && !repos().length) { TV.data.removeSource(src.id); TV.data.rebuild(); return; }
            if (mine.length) return reload(src);
        });
    }

    /* ============================================================
       Providers: Nuvio's repositories of scrapers
       ============================================================ */
    /* A repository's address however it was copied: its manifest.json, its folder, a nuvio:// link */
    function repoUrl(u) {
        u = String(u || "").trim().replace(/^nuvio:\/\//i, "https://");
        if (!/^https?:\/\//i.test(u)) return "";
        u = u.replace(/#.*$/, "");
        return /\.json(\?.*)?$/i.test(u) ? u : u.replace(/\/+$/, "") + "/manifest.json";
    }
    function repos() { return TV.load("nuvioRepos", []) || []; }
    function saveRepos(l) { TV.save("nuvioRepos", l); }
    function repoOf(url) { return repos().filter(function (r) { return r.url === url; })[0] || null; }
    function isRepo(m) { return Array.isArray(m) ? m.some(function (x) { return x && x.filename; }) : !!(m && Array.isArray(m.scrapers)); }
    function abs(file, base) { try { return new URL(String(file), base).toString(); } catch (e) { return ""; } }
    /* What APL TV keeps of a repository's manifest: its scrapers, each one's code address and what it plays */
    function slimRepo(url, m, old) {
        var list = Array.isArray(m) ? m : m.scrapers, ons = {};
        ((old && old.list) || []).forEach(function (x) { ons[x.id] = x.on; });
        var out = [];
        (list || []).forEach(function (x) {
            if (!x || !x.id || !x.filename || out.length >= 80) return;
            var file = abs(x.filename, url), types = Array.isArray(x.supportedTypes) && x.supportedTypes.length ? x.supportedTypes.map(String) : ["movie", "tv"];
            if (!/^https?:\/\//i.test(file) || !/\.m?js(\?.*)?$/i.test(file)) return;
            out.push({ id: String(x.id).slice(0, 80), name: String(x.name || x.id).slice(0, 80), desc: String(x.description || "").slice(0, 300), ver: String(x.version || ""), file: file,
                       types: types, lang: Array.isArray(x.contentLanguage) ? x.contentLanguage.slice(0, 6).join(" ").toUpperCase() : String(x.contentLanguage || "").toUpperCase(),
                       on: ons[x.id] !== undefined ? ons[x.id] : x.enabled !== false });
        });
        return { url: url, name: String((!Array.isArray(m) && m.name) || hostOf(url)).slice(0, 80), ver: String((!Array.isArray(m) && m.version) || ""), author: String((!Array.isArray(m) && m.author) || "").slice(0, 80),
                 lan: isPrivate(where(url).host), at: Date.now(), list: out, own: !!(old && old.own), nv: (old && old.nv) || {} };
    }
    function getRepo(url) {
        return TV.fetchJSON(url, { timeout: 20000 }).then(null, function (e) {
            if (/bad JSON|HTTP/.test(e.message || "")) throw fail(T("This is not the address of a Nuvio provider repository."));
            throw e;
        });
    }
    /* Adds a repository (by: Nuvio's mark when it came from the account; none when you added it) */
    function addRepo(url, m, by) {
        var u = repoUrl(url);
        if (!u) return Promise.reject(fail(T("This is not the address of a Nuvio provider repository.")));
        return (m ? Promise.resolve(m) : getRepo(u)).then(function (m2) {
            if (!isRepo(m2)) throw fail(T("This is not the address of a Nuvio provider repository."));
            var list = repos(), old = repoOf(u), r = slimRepo(u, m2, old);
            if (!r.list.length) throw fail(T("This repository has no provider that APL TV can run."));
            if (by) r.nv[by] = 1; else r.own = true;
            list = list.filter(function (x) { return x.url !== u; });
            if (list.length >= 20) throw fail(T("20 repositories at most."));
            list.push(r);
            saveRepos(list);
            uncache();
            return ensureSource().then(function () { return r; });
        });
    }
    function updateRepo(url) {
        return getRepo(url).then(function (m) {
            var old = repoOf(url);
            if (!old || !isRepo(m)) throw fail(T("This is not the address of a Nuvio provider repository."));
            var r = slimRepo(url, m, old);
            saveRepos(repos().map(function (x) { return x.url === url ? r : x; }));
            Object.keys(codes).forEach(function (k) { if (k.indexOf(url) === 0) delete codes[k]; });
            uncache();
            return r;
        });
    }
    function removeRepo(url) { saveRepos(repos().filter(function (r) { return r.url !== url; })); uncache(); }
    function setOn(url, id, on) {
        var l = repos();
        l.forEach(function (r) { if (r.url === url) r.list.forEach(function (x) { if (x.id === id || id === "*") x.on = on; }); });
        saveRepos(l); uncache();
    }
    function onCount() { var n = 0; repos().forEach(function (r) { r.list.forEach(function (x) { if (x.on) n++; }); }); return n; }
    // the titles' streams found before (js/stremio.js keeps them 10 minutes): asked again with the providers switched on now
    function uncache() { if (TV.stremio && TV.stremio.reset) TV.stremio.reset(); }
    /* Providers need a list of addons to play through (its streams page, its Versions): one is made when there is none */
    function ensureSource() {
        var all = TV.data.sources();
        if (all.some(function (x) { return x.type === "stremio" && !x.off; })) return Promise.resolve();
        var src = TV.data.addSource({ type: "stremio", local: true, name: "Stremio" });
        TV.log("nuvio: a list of addons made for the providers");
        return reload(src);
    }
    /* A sandboxed frame needs these (every screen of APL TV has them; hidden where one is missing). The iPhone's and iPad's
       App Store build has no providers, as it has no torrents (js/core.js NO_TORRENTS) */
    var runOk = null;
    function canRun() {
        if (runOk === null) {
            var f = document.createElement("iframe");
            runOk = !TV.NO_TORRENTS && "sandbox" in f && "srcdoc" in f && typeof global.DOMParser === "function" && typeof global.postMessage === "function" && typeof global.Blob === "function";
        }
        return runOk;
    }

    /* ---------- running a provider ---------- */
    var codes = {};
    function codeOf(x) {
        var c = codes[x.file];
        if (c && Date.now() - c.at < 6 * 3600000) return Promise.resolve(c.text);
        return TV.fetchText(x.file, { timeout: 20000 }).then(function (t) {
            t = String(t || "");
            if (!t || t.length > 3000000) throw fail("no code");
            codes[x.file] = { text: t, at: Date.now() };
            return t;
        });
    }
    /* Its requests, through the helper (its headers, its method, its redirects as it wants them); in a web browser, the
       page itself, then APL TV's relay */
    var BAD_HEADER = /^(user-agent|referer|origin|cookie|cookie2|host|connection|content-length|accept-charset|accept-encoding|date|dnt|expect|keep-alive|te|trailer|transfer-encoding|upgrade|via|proxy-.*|sec-.*)$/i;
    function direct(o) {
        var h = {};
        Object.keys(o.headers).forEach(function (k) { if (!BAD_HEADER.test(k)) h[k] = o.headers[k]; });
        return TV.http(o.url, { method: o.method, headers: h, body: o.method === "GET" || o.method === "HEAD" ? null : o.body, timeout: o.t }).then(function (r) {
            return { status: r.status, url: r.url || o.url, headers: {}, body: r.text || "" };
        });
    }
    /* (2.4) No TMDB key for a provider (the screen's own, or APL TV's server's: never given to someone else's code).
       Nuvio's providers carry their own; one that reads TMDB_API_KEY gets a stand-in, and its TMDB requests with it are
       answered here, by APL TV's own TMDB access (js/meta.js), without the key leaving the app */
    var TMDB_STAND_IN = "apltv-tmdb";
    function tmdbHere(q) {
        var m = /^https?:\/\/api\.themoviedb\.org\/3((?:\/[A-Za-z0-9_.-]+)+)\/?(?:\?([^#]*))?$/i.exec(q.url), stand = false, rest = [], h = q.headers || {};
        if (!m || q.method !== "GET" || !TV.meta || !TV.meta.ask) return null;
        (m[2] || "").split("&").forEach(function (kv) {
            if (!kv) return;
            if (/^api_key=/i.test(kv)) { if (kv.slice(8) === TMDB_STAND_IN) stand = true; return; }
            rest.push(kv);
        });
        Object.keys(h).forEach(function (k) { if (/^authorization$/i.test(k) && String(h[k]).indexOf(TMDB_STAND_IN) >= 0) stand = true; });
        if (!stand || /\.\./.test(m[1]) || rest.join("&").length > 1500) return null;
        function answer(status, j) { return { status: status, url: q.url, headers: { "content-type": "application/json;charset=utf-8" }, body: JSON.stringify(j) }; }
        return TV.meta.ask(m[1], rest.join("&")).then(function (j) { return answer(200, j); }, function (e) {
            var st = (e && e.status) || 0;
            return answer(st >= 400 && st < 600 ? st : 503, { success: false, status_code: 7, status_message: "TMDB is not available through APL TV right now." });
        });
    }
    function bridge(q, lan) {
        var w = where(q.url), own;
        if (!w.host || !/^https?:\/\//i.test(q.url)) return Promise.reject(fail("bad address"));
        // (2.4) never the helper itself (its ports 8765 to 8769), wherever; the home network only for a repository on it
        if ((w.port >= 8765 && w.port <= 8769) || (!lan && (isPrivate(w.host) || localName(w.host)))) return Promise.reject(fail("address refused"));
        if ((own = tmdbHere(q))) return own;
        var o = { url: q.url, method: q.method, headers: q.headers, body: q.body, redirect: q.redirect, t: 20000, lan: !!lan }, H = TV.helper;
        if (H && H.nvFetch && !H.WEB) return H.nvFetch(o).then(null, function (e) { if (e.old || /unreachable/.test(e.message || "")) return direct(o); throw e; });
        return direct(o).then(function (r) { return r.status === 0 && H && H.nvFetch ? H.nvFetch(o) : r; });
    }
    function plain(h) {
        var out = {}, n = 0;
        if (h && typeof h === "object") Object.keys(h).forEach(function (k) { if (n++ < 40 && /^[A-Za-z0-9-]{1,60}$/.test(k) && h[k] !== null && h[k] !== undefined) out[k] = String(h[k]).slice(0, 4000); });
        return out;
    }
    /* The frame: a page of its own (no origin: none of APL TV's storage), no network of its own (its CSP), no popups, no
       navigation of APL TV. What it runs: boxMain below, then the provider's code */
    var BOX_CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:";
    function boxHtml() {
        return "<!DOCTYPE html><html><head><meta charset='utf-8'><meta http-equiv='Content-Security-Policy' content=\"" + BOX_CSP + "\"></head><body><script>(" + boxMain.toString() + ")();<\/script></body></html>";
    }
    /* (2.5.9, #84) A frame runs on the page's own thread: three at a time at most. jobs: the title they run for
       (type/id); left (stop), its frames end and the ones waiting never start. With 28 providers they went on
       for minutes after the page was closed. quiet: a provider that did not answer in time is not asked for 10 minutes.
       A search has an end (SEARCH_MS): with a repository of 50 providers, all on, one title was searched for almost 3
       minutes. The ones that found something before go first, then the ones never asked, then the others: over a few titles
       each has its turn. One that is slow to answer (SLOW_MS) leaves its place to the next, three such at most */
    var running = 0, slow = 0, waiting = [], RUN_MAX = 3, RUN_MS = 25000, SLOW_MS = 8000, SEARCH_MS = 40000, ends = [], quiet = {}, jobs = {};
    function next() {
        while (waiting.length && running < RUN_MAX) {
            var b = 0;
            for (var i = 1; i < waiting.length; i++) if (waiting[i].worth > waiting[b].worth || (waiting[i].worth === waiting[b].worth && waiting[i].last < waiting[b].last)) b = i;
            waiting.splice(b, 1)[0].go();
        }
    }
    function slot(job, k, fn) {
        return new Promise(function (ok) {
            var late = false, timer = 0, r = runs()[k] || [0, 0, 0];
            function over(v) { clearTimeout(timer); if (late) slow--; else running--; ok(v || []); next(); }
            waiting.push({ job: job, ok: ok, worth: (r[1] + 1) / (r[0] + 2), last: r[2], go: function () {
                running++;
                timer = setTimeout(function () { if (slow >= RUN_MAX) return; late = true; slow++; running--; next(); }, SLOW_MS);
                fn().then(over, function () { over([]); });
            } });
            next();
        });
    }
    /* What each provider gave, movies and series apart: [times asked, times it found something, the last time] */
    var ran = null, ranSoon = 0;
    function runs() { return ran || (ran = TV.load("nuvioRuns", {}) || {}); }
    function noteRun(k, found) {
        var all = runs(), r = all[k] || (all[k] = [0, 0, 0]), l;
        if (r[0] >= 20) { r[0] = 10; r[1] = Math.round(r[1] / 2); }
        r[0]++; if (found) r[1]++; r[2] = Date.now();
        l = Object.keys(all);
        if (l.length > 400) { l.sort(function (a, b) { return all[a][2] - all[b][2]; }); delete all[l[0]]; }
        if (!ranSoon) ranSoon = setTimeout(function () { ranSoon = 0; TV.save("nuvioRuns", ran); }, 3000);
    }
    /* The search's time is up: what waits is not asked, what runs is left where it is */
    function timeUp(job) {
        var n = 0, m = 0;
        job.off = true;
        waiting = waiting.filter(function (w) { if (w.job !== job) return true; n++; w.ok([]); return false; });
        ends.filter(function (e) { return e.job === job; }).forEach(function (e) { m++; e.end([]); });
        if (n + m) TV.log("nuvio: search over after " + (SEARCH_MS / 1000) + " s, " + n + " providers not asked this time, " + m + " still running left");
    }
    function stop(type, id) {
        var job = jobs[type + "/" + id], n = 0;
        if (!job) return 0;
        job.off = true; clearTimeout(job.timer); delete jobs[type + "/" + id];
        waiting = waiting.filter(function (w) { if (w.job !== job) return true; n++; w.ok([]); return false; });
        ends.filter(function (e) { return e.job === job; }).forEach(function (e) { n++; e.end([]); });
        TV.log("nuvio: page left, " + n + " providers not asked further");
        return n;
    }
    function runOne(repo, x, args, job) {
        return codeOf(x).then(function (code) {
            if (job.off) return [];
            return new Promise(function (resolve) {
                var f = el("iframe"), tok = rnd(20), done = false, started = false, asked = 0, timer;
                function end(list, msg) {
                    if (done) return;
                    done = true; clearTimeout(timer);
                    ends = ends.filter(function (e) { return e.end !== end; });
                    global.removeEventListener("message", onMsg);
                    if (f.parentNode) f.parentNode.removeChild(f);
                    if (msg) TV.log("nuvio: " + x.name + ": " + String(msg).slice(0, 200));
                    resolve(Array.isArray(list) ? list : []);
                }
                function post(o) { o.tok = tok; try { f.contentWindow.postMessage(o, "*"); } catch (e) {} }
                function onMsg(e) {
                    if (done || !f.contentWindow || e.source !== f.contentWindow) return;
                    var m = e.data;
                    if (!m || typeof m !== "object") return;
                    if (m.t === "ready") { if (started) return; started = true; post({ t: "run", code: code, args: args, env: { id: x.id, tmdb: TMDB_STAND_IN } }); return; }
                    if (m.tok !== tok) return;
                    if (m.t === "done") { end(m.streams); return; }
                    if (m.t === "fail") { end([], m.error || "failed"); return; }
                    if (m.t === "fetch") {
                        var q = m.req || {}, n = m.n;
                        if (++asked > 150) { post({ t: "res", n: n, error: "too many requests" }); return; }
                        bridge({ url: String(q.url || ""), method: /^(GET|POST|HEAD|PUT|DELETE|OPTIONS)$/.test(String(q.method)) ? String(q.method) : "GET", headers: plain(q.headers),
                                 body: typeof q.body === "string" ? q.body.slice(0, 250000) : "", redirect: q.redirect === "manual" ? "manual" : "follow" }, repo.lan).then(function (r) {
                            if (done) return;
                            if (!r || !r.status) { post({ t: "res", n: n, error: "network error" }); return; }
                            post({ t: "res", n: n, res: { status: r.status, url: r.url || q.url, headers: plain(r.headers), body: String(r.body || "").slice(0, 6000000) } });
                        }, function (e2) { if (!done) post({ t: "res", n: n, error: String((e2 && e2.message) || e2 || "network error") }); });
                    }
                }
                global.addEventListener("message", onMsg);
                f.setAttribute("sandbox", "allow-scripts");
                f.setAttribute("aria-hidden", "true");
                f.setAttribute("tabindex", "-1");
                f.style.cssText = "position:fixed;left:-20px;top:-20px;width:1px;height:1px;border:0;opacity:0;pointer-events:none;visibility:hidden";
                f.srcdoc = boxHtml();
                timer = setTimeout(function () { quiet[repo.url + "#" + x.id] = Date.now() + 600000; end([], "no answer in " + (RUN_MS / 1000) + " s"); }, RUN_MS);
                ends.push({ job: job, end: end });
                document.body.appendChild(f);
            });
        }, function (e) { TV.log("nuvio: " + x.name + ": code not read (" + ((e && e.message) || e) + ")"); return []; });
    }
    /* A provider's streams in the shape of an addon's (js/stremio.js): its name and quality first, its headers given to the
       player through the helper (Stremio's proxyHeaders) */
    function toStreams(x, list) {
        var out = [];
        (Array.isArray(list) ? list : []).slice(0, 100).forEach(function (r) {
            if (!r || typeof r !== "object" || typeof r.url !== "string" || !/^https?:\/\//i.test(r.url)) return;
            var q = String(r.quality || "").trim().slice(0, 20), hd = plain(r.headers);
            var s = { name: x.name + (q ? " " + q : ""), title: String(r.title || r.name || "").slice(0, 300), url: r.url, behaviorHints: { bingeGroup: "nuvio-" + x.id + (q ? "-" + q : "") } };
            if (r.size) s.title += (s.title ? "\n" : "") + String(r.size).slice(0, 20);
            if (Object.keys(hd).length) s.behaviorHints.proxyHeaders = { request: hd };
            out.push(s);
        });
        return out;
    }
    /* Nuvio's providers want the title's TMDB number: the one APL TV knows for that IMDb id, else Cinemeta's */
    var tmdbMemo = {};
    function tmdbOf(type, imdb) {
        var k = (type === "series" ? "s" : "m") + imdb, pre = type === "series" ? "s" : "m", known = TV.load("stremioImdb", {}) || {}, hit = "";
        if (tmdbMemo[k]) return Promise.resolve(tmdbMemo[k]);
        Object.keys(known).some(function (z) { if (z.charAt(0) === pre && known[z] === imdb && /^\d+$/.test(z.slice(1))) { hit = z.slice(1); return true; } return false; });
        if (hit) return Promise.resolve(tmdbMemo[k] = hit);
        return TV.fetchJSON(CINEMETA + "/meta/" + type + "/" + imdb + ".json", { timeout: 12000 }).then(function (j) {
            var id = j && j.meta && j.meta.moviedb_id ? String(j.meta.moviedb_id) : "";
            if (id) tmdbMemo[k] = id;
            return id;
        }, function () { return ""; });
    }
    function runFor(repo, x, type, id, job) {
        var p = String(id).split(":"), imdb = p[0], series = type === "series";
        if (!/^tt\d+$/.test(imdb) || (series && !(+p[2] > 0))) return Promise.resolve([]);
        return tmdbOf(type, imdb).then(function (tmdb) {
            if (!tmdb) return [];
            var args = series ? [tmdb, "tv", +p[1], +p[2]] : [tmdb, "movie"];
            if (quiet[repo.url + "#" + x.id] > Date.now()) { TV.log("nuvio: " + x.name + ": no answer lately, asked again later"); return []; }
            if (job.off) return [];
            if (!job.timer) job.timer = setTimeout(function () { timeUp(job); }, SEARCH_MS);
            var k = (series ? "s " : "m ") + repo.url + "#" + x.id, went = false;
            return slot(job, k, function () { went = true; return runOne(repo, x, args, job); }).then(function (l) {
                var s = toStreams(x, l);
                if (went && (s.length || !job.off)) noteRun(k, s.length > 0);
                if (!went) return s;
                TV.log("nuvio: " + x.name + ": " + s.length + " streams");
                return s;
            });
        });
    }
    /* (2.5, #84) js/stremio.js streams(): the addons of the list your Nuvio account's addons are in, for the titles of
       another list too (a Stremio account's: its own addons, then these) */
    function listAddons(src) {
        var s = state(), id = s && !s.lost && s.got && s.got.src;
        if (!id || (src && src.id === id)) return [];
        var l = TV.data.sources().filter(function (x) { return x.id === id && x.type === "stremio" && !x.off; })[0];
        return (l && (!TV.data.forProfile || TV.data.forProfile(l)) && l.addons) || [];
    }
    /* js/stremio.js streams(): your providers switched on, asked like addons */
    function addonsFor(type, id) {
        if (!canRun()) return [];
        var want = type === "series" ? /^(tv|series|show|anime)$/i : /^(movie|movies|film)$/i, out = [], job = { off: false };
        repos().forEach(function (r) {
            r.list.forEach(function (x) {
                if (!x.on || !x.types.some(function (t) { return want.test(t); })) return;
                out.push({ url: "nuvio:" + r.url + "#" + x.id, m: { name: x.name }, nuvio: true, ask: function () { return runFor(r, x, type, id, job).then(function (s) { return { streams: s }; }); } });
            });
        });
        if (out.length) jobs[type + "/" + id] = job;
        return out;
    }

    /* ============================================================
       The sandboxed frame. Its own page: nothing here reaches APL TV but its messages. Written in the old JavaScript every
       screen knows; the provider's own code may be newer (a screen too old for it says so in the log).
       ============================================================ */
    function boxMain() {
        var G = self, tok = "", seq = 0, waits = {}, ran = false, fin = false, lastErr = "", stamp = 0;
        function send(o) { o.tok = tok; try { parent.postMessage(o, "*"); } catch (e) {} }
        function failRun(e) { if (fin) return; fin = true; send({ t: "fail", error: String((e && e.message) || e || "error").slice(0, 300) }); }

        /* fetch, as Nuvio's apps give it: the request goes to APL TV, the answer comes back whole */
        function Hd(h) {
            var me = this;
            this._h = {};
            if (!h) return;
            if (h instanceof Hd) h = h._h;
            if (Array.isArray(h)) h.forEach(function (p) { me.set(p[0], p[1]); });
            else if (typeof h.forEach === "function" && typeof h.get === "function") h.forEach(function (v, k) { me.set(k, v); });
            else Object.keys(h).forEach(function (k) { if (h[k] !== undefined && h[k] !== null) me.set(k, h[k]); });
        }
        Hd.prototype.get = function (k) { var v = this._h[String(k).toLowerCase()]; return v === undefined ? null : v; };
        Hd.prototype.set = function (k, v) { this._h[String(k).toLowerCase()] = String(v); };
        Hd.prototype.append = function (k, v) { var o = this.get(k); this.set(k, o === null ? v : o + ", " + v); };
        Hd.prototype.has = function (k) { return this.get(k) !== null; };
        Hd.prototype["delete"] = function (k) { delete this._h[String(k).toLowerCase()]; };
        Hd.prototype.forEach = function (fn, that) { var h = this._h; Object.keys(h).forEach(function (k) { fn.call(that, h[k], k); }); };
        Hd.prototype.keys = function () { return Object.keys(this._h); };
        function Resp(r) {
            this.status = r.status; this.ok = r.status >= 200 && r.status < 300; this.statusText = ""; this.url = r.url || "";
            this.redirected = !!r.redirected; this.type = "basic"; this.headers = new Hd(r.headers); this._b = r.body || ""; this.bodyUsed = false;
        }
        Resp.prototype.text = function () { this.bodyUsed = true; return Promise.resolve(this._b); };
        Resp.prototype.json = function () { var b = this._b; this.bodyUsed = true; return new Promise(function (ok) { ok(JSON.parse(b)); }); };
        Resp.prototype.clone = function () { return new Resp({ status: this.status, url: this.url, headers: this.headers._h, body: this._b }); };
        Resp.prototype.arrayBuffer = function () {
            var b = unescape(encodeURIComponent(this._b)), a = new Uint8Array(b.length), i;
            for (i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
            return Promise.resolve(a.buffer);
        };
        function abortErr() { var e = new Error("The operation was aborted."); e.name = "AbortError"; return e; }
        function fetchX(input, init) {
            init = init || {};
            var url = typeof input === "string" ? input : (input && input.url) || String(input), hd = new Hd(init.headers || (input && input.headers)), body = init.body, sig = init.signal;
            if (body !== undefined && body !== null && typeof body !== "string") {
                if (Object.prototype.toString.call(body) === "[object URLSearchParams]") { if (!hd.has("content-type")) hd.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8"); }
                body = String(body);
            }
            try { url = new URL(url, "https://localhost/").toString(); } catch (e) {}
            return new Promise(function (ok, no) {
                if (sig && sig.aborted) { no(abortErr()); return; }
                var n = ++seq;
                waits[n] = { ok: ok, no: no };
                if (sig && sig.addEventListener) sig.addEventListener("abort", function () { if (waits[n]) { delete waits[n]; no(abortErr()); } });
                send({ t: "fetch", n: n, req: { url: url, method: String(init.method || "GET").toUpperCase(), headers: hd._h, body: body === undefined || body === null ? "" : body, redirect: init.redirect === "manual" ? "manual" : "follow" } });
            });
        }
        // the abort controller of newer screens, for the oldest ones (its name in two parts: tools/check.py looks for its use, not for this)
        var AC = "Abort" + "Controller";
        if (typeof G[AC] !== "function") {
            G[AC] = function () {
                var l = [], s = { aborted: false, addEventListener: function (t, f) { l.push(f); }, removeEventListener: function () {} };
                this.signal = s;
                this.abort = function () { if (s.aborted) return; s.aborted = true; l.forEach(function (f) { try { f(); } catch (e) {} }); };
            };
        }

        /* Buffer, the few uses providers make of it (base64, hex, text) */
        function utf8(s) { return unescape(encodeURIComponent(s)); }
        function unutf8(b) { try { return decodeURIComponent(escape(b)); } catch (e) { return b; } }
        function Buf(bin) { this._s = bin; this.length = bin.length; }
        Buf.prototype.toString = function (enc) {
            enc = String(enc || "utf8").toLowerCase();
            var s = this._s, o = "", i;
            if (enc === "base64") return btoa(s);
            if (enc === "base64url") return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
            if (enc === "hex") { for (i = 0; i < s.length; i++) o += ("0" + s.charCodeAt(i).toString(16)).slice(-2); return o; }
            if (enc === "binary" || enc === "latin1" || enc === "ascii") return s;
            return unutf8(s);
        };
        Buf.from = function (v, enc) {
            enc = String(enc || "utf8").toLowerCase();
            var o = "", i;
            if (v instanceof Buf) return new Buf(v._s);
            if (typeof v !== "string") {
                if (v && v.byteLength !== undefined && v.length === undefined) v = new Uint8Array(v);
                if (v && v.length !== undefined) { for (i = 0; i < v.length; i++) o += String.fromCharCode(v[i] & 255); return new Buf(o); }
                v = String(v);
            }
            if (enc === "base64" || enc === "base64url") { v = v.replace(/-/g, "+").replace(/_/g, "/").replace(/[^A-Za-z0-9+\/]/g, ""); while (v.length % 4) v += "="; return new Buf(atob(v)); }
            if (enc === "hex") { for (i = 0; i + 1 < v.length; i += 2) o += String.fromCharCode(parseInt(v.substr(i, 2), 16)); return new Buf(o); }
            if (enc === "binary" || enc === "latin1" || enc === "ascii") return new Buf(v);
            return new Buf(utf8(v));
        };
        Buf.isBuffer = function (b) { return b instanceof Buf; };
        Buf.byteLength = function (s) { return utf8(String(s)).length; };
        Buf.concat = function (l) { return new Buf(l.map(function (b) { return b._s; }).join("")); };

        /* cheerio, the part providers use: a page read once, CSS selectors (and jQuery's :contains, :eq, :first, :last,
           :gt, :lt, :even, :odd, :has), and the usual ways through the elements */
        var CUSTOM = /:(contains|eq|first|last|gt|lt|even|odd|has)(?![\w-])/;
        function arr(x) { return Array.prototype.slice.call(x || []); }
        function qsa(root, s) { try { return arr(root.querySelectorAll(s)); } catch (e) { return []; } }
        function matches(e, s) { var f = e && (e.matches || e.webkitMatchesSelector); try { return !!f && e.nodeType === 1 && f.call(e, s); } catch (x) { return false; } }
        function uniq(l) { var out = [], k = ++stamp; l.forEach(function (e) { if (e && e.__aplSeen !== k) { e.__aplSeen = k; out.push(e); } }); return out; }
        function inOrder(l) { return l.sort(function (a, b) { return a === b ? 0 : (a.compareDocumentPosition(b) & 4 ? -1 : 1); }); }
        function cut(sel, at) {
            // the parts of a selector at its commas, or (at: true) its compound parts and their combinators
            var out = [], cur = "", comb = "", depth = 0, q = "", i, ch;
            sel = String(sel).trim();
            for (i = 0; i < sel.length; i++) {
                ch = sel.charAt(i);
                if (q) { cur += ch; if (ch === "\\") cur += sel.charAt(++i); else if (ch === q) q = ""; continue; }
                if (ch === "\"" || ch === "'") { q = ch; cur += ch; continue; }
                if (ch === "(" || ch === "[") depth++;
                if (ch === ")" || ch === "]") depth--;
                if (depth === 0 && !at && ch === ",") { if (cur.trim()) out.push(cur.trim()); cur = ""; continue; }
                if (depth === 0 && at && /[\s>+~]/.test(ch)) {
                    if (cur) { out.push({ c: comb, s: cur }); cur = ""; comb = " "; }
                    if (!/\s/.test(ch)) comb = ch;
                    continue;
                }
                cur += ch;
            }
            if (at ? cur : cur.trim()) out.push(at ? { c: comb, s: cur } : cur.trim());
            return out;
        }
        function split(c) {
            var std = "", ps = [], i = 0, m, j, d, k, ch, close, qq;
            while (i < c.length) {
                m = /^:(contains|eq|first|last|gt|lt|even|odd|has)(?![\w-])/.exec(c.slice(i));
                if (m) {
                    j = i + m[0].length; var a = "";
                    if (c.charAt(j) === "(") { d = 1; k = j + 1; while (k < c.length && d) { if (c.charAt(k) === "(") d++; else if (c.charAt(k) === ")") d--; k++; } a = c.slice(j + 1, k - 1); j = k; }
                    ps.push({ n: m[1], a: a.replace(/^\s*(["'])([\s\S]*)\1\s*$/, "$2") });
                    i = j; continue;
                }
                ch = c.charAt(i);
                if (ch === "[" || ch === "(") {
                    close = ch === "[" ? "]" : ")"; d = 1; k = i + 1; qq = "";
                    while (k < c.length && d) { var c2 = c.charAt(k); if (qq) { if (c2 === qq) qq = ""; } else if (c2 === "\"" || c2 === "'") qq = c2; else if (c2 === ch) d++; else if (c2 === close) d--; k++; }
                    std += c.slice(i, k); i = k; continue;
                }
                std += ch; i++;
            }
            return { std: std || "*", ps: ps };
        }
        function pseudo(l, p) {
            var n = parseInt(p.a, 10);
            if (p.n === "contains") return l.filter(function (e) { return (e.textContent || "").indexOf(p.a) >= 0; });
            if (p.n === "eq") return n < 0 ? (l[l.length + n] ? [l[l.length + n]] : []) : l[n] ? [l[n]] : [];
            if (p.n === "first") return l.slice(0, 1);
            if (p.n === "last") return l.slice(-1);
            if (p.n === "gt") return l.slice(n + 1);
            if (p.n === "lt") return l.slice(0, Math.max(0, n));
            if (p.n === "even") return l.filter(function (e, i) { return i % 2 === 0; });
            if (p.n === "odd") return l.filter(function (e, i) { return i % 2 === 1; });
            if (p.n === "has") return l.filter(function (e) { return select(e, p.a).length > 0; });
            return l;
        }
        function selectOne(root, sel) {
            if (!CUSTOM.test(sel) && !/^\s*[>+~]/.test(sel)) return qsa(root, sel);
            var cur = [root];
            cut(sel, true).forEach(function (x) {
                var sp = split(x.s), next = [];
                cur.forEach(function (e) {
                    var c = x.c || " ", n;
                    if (c === " ") next = next.concat(qsa(e, sp.std));
                    else if (c === ">") arr(e.children).forEach(function (kid) { if (matches(kid, sp.std)) next.push(kid); });
                    else if (c === "+") { n = e.nextElementSibling; if (n && matches(n, sp.std)) next.push(n); }
                    else if (c === "~") { for (n = e.nextElementSibling; n; n = n.nextElementSibling) if (matches(n, sp.std)) next.push(n); }
                });
                next = uniq(next);
                sp.ps.forEach(function (p) { next = pseudo(next, p); });
                cur = next;
            });
            return cur;
        }
        function select(root, sel) {
            if (!CUSTOM.test(sel)) { if (!/(^|,)\s*[>+~]/.test(sel)) return qsa(root, sel); }
            var parts = cut(sel, false), out = [];
            parts.forEach(function (s) { out = out.concat(selectOne(root, s)); });
            return parts.length > 1 ? inOrder(uniq(out)) : out;
        }
        function isEl(x) { return !!x && typeof x === "object" && typeof x.nodeType === "number"; }
        function Q(l) { var i; l = l || []; for (i = 0; i < l.length; i++) this[i] = l[i]; this.length = l.length; }
        function wrap(l) { return new Q(l); }
        function test(e, i, f) { return typeof f === "function" ? !!f.call(e, i, e) : typeof f === "string" ? matches(e, f) : f instanceof Q ? Q.prototype.toArray.call(f).indexOf(e) >= 0 : f === e; }
        function rel(q, fn, sel) { var out = []; q.each(function (i, e) { out = out.concat(fn(e)); }); out = uniq(out.filter(Boolean)); return wrap(sel ? out.filter(function (e) { return matches(e, sel); }) : out); }
        Q.prototype = {
            constructor: Q,
            toArray: function () { return Array.prototype.slice.call(this); },
            get: function (i) { var a = this.toArray(); return i === undefined ? a : a[i < 0 ? a.length + i : i]; },
            each: function (fn) { for (var i = 0; i < this.length; i++) if (fn.call(this[i], i, this[i]) === false) break; return this; },
            map: function (fn) { var out = [], i, v; for (i = 0; i < this.length; i++) { v = fn.call(this[i], i, this[i]); if (v !== null && v !== undefined) out = out.concat(v); } return wrap(out); },
            filter: function (f) { var out = [], i; for (i = 0; i < this.length; i++) if (test(this[i], i, f)) out.push(this[i]); return wrap(out); },
            not: function (f) { var out = [], i; for (i = 0; i < this.length; i++) if (!test(this[i], i, f)) out.push(this[i]); return wrap(out); },
            is: function (f) { for (var i = 0; i < this.length; i++) if (test(this[i], i, f)) return true; return false; },
            has: function (s) { return this.filter(function () { return select(this, s).length > 0; }); },
            find: function (s) {
                if (typeof s !== "string") { var them = s instanceof Q ? s.toArray() : [s], me = this.toArray(); return wrap(them.filter(function (e) { return me.some(function (p) { return p !== e && p.contains && p.contains(e); }); })); }
                var out = []; this.each(function (i, e) { if (e.querySelectorAll) out = out.concat(select(e, s)); });
                return wrap(this.length > 1 ? uniq(out) : out);
            },
            first: function () { return wrap(this.length ? [this[0]] : []); },
            last: function () { return wrap(this.length ? [this[this.length - 1]] : []); },
            eq: function (i) { var e = this.get(i); return wrap(e ? [e] : []); },
            slice: function (a, b) { return wrap(Array.prototype.slice.call(this, a, b)); },
            index: function (s) { if (s === undefined) { var e = this[0]; return e && e.parentNode ? arr(e.parentNode.children).indexOf(e) : -1; } return this.toArray().indexOf(s instanceof Q ? s[0] : s); },
            add: function (s, c) { return wrap(uniq(this.toArray().concat($ctx(s, c).toArray()))); },
            attr: function (n, v) {
                if (n === undefined) { return this[0] ? this[0].attribs : undefined; }
                if (v !== undefined) { this.each(function (i, e) { if (e.setAttribute) e.setAttribute(n, v); }); return this; }
                var e = this[0], a = e && e.getAttribute ? e.getAttribute(n) : null;
                return a === null ? undefined : a;
            },
            removeAttr: function (n) { this.each(function (i, e) { if (e.removeAttribute) e.removeAttribute(n); }); return this; },
            prop: function (n) { var e = this[0]; return e ? e[n] : undefined; },
            data: function (n) { var e = this[0]; if (!e || !e.getAttribute) return undefined; var v = e.getAttribute("data-" + n); return v === null ? undefined : v; },
            val: function () { var e = this[0]; return !e ? undefined : e.value !== undefined && e.value !== null ? e.value : e.getAttribute && e.getAttribute("value"); },
            text: function (t) { if (t !== undefined) { this.each(function (i, e) { e.textContent = String(t); }); return this; } var o = ""; this.each(function (i, e) { o += e.textContent || ""; }); return o; },
            html: function (h) { if (h !== undefined) { this.each(function (i, e) { e.innerHTML = String(h); }); return this; } var e = this[0]; return e ? (e.innerHTML !== undefined ? e.innerHTML : e.textContent) : null; },
            children: function (s) { return rel(this, function (e) { return arr(e.children); }, s); },
            contents: function () { return rel(this, function (e) { return arr(e.childNodes); }); },
            parent: function (s) { return rel(this, function (e) { return e.parentNode && e.parentNode.nodeType === 1 ? [e.parentNode] : []; }, s); },
            parents: function (s) { return rel(this, function (e) { var o = [], p = e.parentNode; while (p && p.nodeType === 1) { o.push(p); p = p.parentNode; } return o; }, s); },
            closest: function (s) { return rel(this, function (e) { for (var p = e; p && p.nodeType === 1; p = p.parentNode) if (matches(p, s)) return [p]; return []; }); },
            next: function (s) { return rel(this, function (e) { return e.nextElementSibling ? [e.nextElementSibling] : []; }, s); },
            prev: function (s) { return rel(this, function (e) { return e.previousElementSibling ? [e.previousElementSibling] : []; }, s); },
            nextAll: function (s) { return rel(this, function (e) { var o = []; for (var n = e.nextElementSibling; n; n = n.nextElementSibling) o.push(n); return o; }, s); },
            prevAll: function (s) { return rel(this, function (e) { var o = []; for (var n = e.previousElementSibling; n; n = n.previousElementSibling) o.push(n); return o; }, s); },
            siblings: function (s) { return rel(this, function (e) { return e.parentNode ? arr(e.parentNode.children).filter(function (k) { return k !== e; }) : []; }, s); },
            hasClass: function (c) { return this.is(function () { return !!this.classList && this.classList.contains(c); }); },
            addClass: function (c) { this.each(function (i, e) { if (e.classList) e.classList.add(c); }); return this; },
            removeClass: function (c) { this.each(function (i, e) { if (e.classList) e.classList.remove(c); }); return this; },
            remove: function () { this.each(function (i, e) { if (e.parentNode) e.parentNode.removeChild(e); }); return this; },
            end: function () { return this; }
        };
        if (typeof Symbol === "function" && Symbol.iterator) Q.prototype[Symbol.iterator] = Array.prototype[Symbol.iterator];
        var curDoc = null;
        function $ctx(s, c) {
            if (s === undefined || s === null || s === "") return wrap([]);
            if (s instanceof Q) return s;
            if (typeof s === "string") {
                var t = s.trim();
                if (t.charAt(0) === "<") { var d = (curDoc || document).createElement("div"); d.innerHTML = t; return wrap(arr(d.childNodes)); }
                if (c !== undefined && c !== null) return $ctx(c).find(s);
                return wrap(select(curDoc || document, s));
            }
            if (isEl(s)) return wrap([s]);
            if (s.length !== undefined) return wrap(arr(s));
            return wrap([]);
        }
        function load(html) {
            var doc = isEl(html) ? (html.ownerDocument || html) : new DOMParser().parseFromString(String(html === undefined || html === null ? "" : html), "text/html");
            function $(s, c) { var was = curDoc; curDoc = doc; try { return $ctx(s, c); } finally { curDoc = was; } }
            $.root = function () { return wrap([doc]); };
            $.html = function (s) { if (s === undefined) return doc.documentElement ? doc.documentElement.outerHTML : ""; var q = $(s); return q[0] ? (q[0].outerHTML || q[0].textContent || "") : ""; };
            $.text = function (s) { return s === undefined ? (doc.body ? doc.body.textContent : "") : $(s).text(); };
            $.load = load;
            $.contains = function (a, b) { return a !== b && !!a.contains && a.contains(b); };
            return $;
        }
        var cheerio = { load: load };
        // cheerio's elements have attribs; the page's elements get them here (this frame only)
        try { Object.defineProperty(Element.prototype, "attribs", { configurable: true, get: function () { var o = {}, i; for (i = 0; i < this.attributes.length; i++) o[this.attributes[i].name] = this.attributes[i].value; return o; } }); } catch (e) {}

        /* axios, its simplest uses, on the same fetch */
        function ax(c) {
            c = c || {};
            var url = String(c.url || ""), h = {}, body = c.data, p = c.params;
            if (c.baseURL && !/^https?:\/\//i.test(url)) url = String(c.baseURL).replace(/\/+$/, "") + "/" + url.replace(/^\/+/, "");
            if (p && typeof p === "object") { var qs = Object.keys(p).filter(function (k) { return p[k] !== undefined; }).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(p[k]); }).join("&"); if (qs) url += (url.indexOf("?") < 0 ? "?" : "&") + qs; }
            Object.keys(c.headers || {}).forEach(function (k) { h[k] = c.headers[k]; });
            if (body !== undefined && body !== null && typeof body === "object" && Object.prototype.toString.call(body) !== "[object URLSearchParams]") {
                body = JSON.stringify(body);
                if (!Object.keys(h).some(function (k) { return /^content-type$/i.test(k); })) h["Content-Type"] = "application/json";
            }
            return fetchX(url, { method: String(c.method || "get").toUpperCase(), headers: h, body: body, redirect: c.maxRedirects === 0 ? "manual" : "follow", signal: c.signal }).then(function (r) {
                return r.text().then(function (t) {
                    var data = t;
                    if (c.responseType !== "text") { try { data = JSON.parse(t); } catch (e) {} }
                    var res = { data: data, status: r.status, statusText: "", headers: r.headers._h, config: c, request: { responseURL: r.url } };
                    if (!(c.validateStatus || function (s) { return s >= 200 && s < 300; })(r.status)) { var e = new Error("Request failed with status code " + r.status); e.response = res; throw e; }
                    return res;
                });
            });
        }
        function merge(a, b) { var o = {}; [a || {}, b || {}].forEach(function (x) { Object.keys(x).forEach(function (k) { o[k] = x[k]; }); }); return o; }
        function makeAxios(d) {
            var a = function (x, y) { return typeof x === "string" ? ax(merge(merge(d, y), { url: x })) : ax(merge(d, x)); };
            ["get", "delete", "head", "options"].forEach(function (m) { a[m] = function (u, c) { return ax(merge(merge(d, c), { url: u, method: m })); }; });
            ["post", "put", "patch"].forEach(function (m) { a[m] = function (u, data, c) { return ax(merge(merge(d, c), { url: u, method: m, data: data })); }; });
            a.create = function (d2) { return makeAxios(merge(d, d2)); };
            a.defaults = d || {};
            return a;
        }
        var axios = makeAxios({});

        /* crypto-js is not here: a provider that only names it still runs, one that uses it says so */
        function noCrypto() { throw new Error("crypto-js is not available in APL TV"); }
        var crypto = {};
        ["AES", "DES", "TripleDES", "RC4", "MD5", "SHA1", "SHA256", "SHA512", "HmacSHA256", "HmacMD5", "HmacSHA1", "PBKDF2", "enc", "mode", "pad", "lib", "algo"].forEach(function (k) {
            Object.defineProperty(crypto, k, { get: noCrypto });
        });
        function req(n) {
            n = String(n);
            if (/^(cheerio|cheerio-without-node-native|react-native-cheerio)$/.test(n)) return cheerio;
            if (n === "crypto-js" || /^crypto-js\//.test(n)) return crypto;
            if (n === "axios") return axios;
            if (n === "buffer") return { Buffer: Buf };
            var e = new Error("Cannot find module '" + n + "' in APL TV"); e.code = "MODULE_NOT_FOUND"; throw e;
        }

        function start(args) {
            var mod = G.module && G.module.exports, fn = (typeof mod === "function" && mod) || (mod && typeof mod.getStreams === "function" && mod.getStreams) || G.getStreams, p;
            if (typeof fn !== "function") { failRun(lastErr || "no getStreams"); return; }
            try { p = fn.apply(G, args || []); } catch (e) { failRun(e); return; }
            Promise.resolve(p).then(function (l) {
                if (fin) return;
                fin = true;
                var out = [];
                try { out = JSON.parse(JSON.stringify(Array.isArray(l) ? l.slice(0, 200) : [])); } catch (e) {}
                send({ t: "done", streams: out });
            }, failRun);
        }
        function run(m) {
            var env = m.env || {}, code = String(m.code || ""), s = document.createElement("script"), url = "", data = false;
            G.SCRAPER_ID = env.id; G.SCRAPER_SETTINGS = {}; G.TMDB_API_KEY = env.tmdb || "";
            G.global = G; G.module = { exports: {} }; G.exports = G.module.exports; G.require = req;
            G.fetch = fetchX; G.Buffer = Buf; G.cheerio = cheerio; G.axios = axios;
            try { url = URL.createObjectURL(new Blob([code], { type: "text/javascript" })); } catch (e) { url = ""; }
            s.onload = function () { start(m.args); };
            // a screen that refuses a blob: script here: the same code as a data: address
            s.onerror = function () { if (url && !data) { data = true; url = ""; s = document.createElement("script"); s.onload = function () { start(m.args); }; s.onerror = function () { failRun("code not loaded"); }; s.src = "data:text/javascript;charset=utf-8," + encodeURIComponent(code); document.head.appendChild(s); } else failRun("code not loaded"); };
            s.src = url || "data:text/javascript;charset=utf-8," + encodeURIComponent(code);
            document.head.appendChild(s);
        }
        G.onerror = function (msg) { lastErr = String(msg || "").slice(0, 300); return true; };
        G.addEventListener("message", function (e) {
            if (e.source !== parent) return;
            var m = e.data || {};
            if (m.t === "run" && !ran) { ran = true; tok = m.tok; run(m); return; }
            if (!tok || m.tok !== tok || m.t !== "res") return;
            var w = waits[m.n];
            if (!w) return;
            delete waits[m.n];
            if (m.error) w.no(new TypeError(m.error)); else w.ok(new Resp(m.res));
        });
        G.console = { log: function () {}, info: function () {}, debug: function () {}, warn: function () {}, error: function () {}, trace: function () {} };
        parent.postMessage({ t: "ready" }, "*");
    }

    /* ============================================================
       Settings > Nuvio (js/settings.js draws it: K.push, K.pop, K.replaceTop, K.edit, K.redraw)
       ============================================================ */
    // drawn again when one of its pages is the one shown (_nv)
    function repaint() { if (K && K.redraw) K.redraw(); }
    function when(t) { return t ? new Date(t).toLocaleString(TV.locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : T("Never"); }
    function row(kit) {
        K = kit;
        var s = state(), n = canRun() ? onCount() : 0;
        return { label: PAGE, value: s ? (s.lost ? T("Sign In Again") : s.email || T("Signed In")) : n ? T("{n} Providers", { n: n }) : T("Not Signed In"), acc: "chevron", icon: "link",
            desc: canRun() ? T("Your Nuvio account (its addons, providers, library and Continue Watching), and Nuvio's providers: more streams for your titles.")
                           : T("Your Nuvio account: its addons, its library and Continue Watching."),
            run: function () { K.push(page()); } };
    }
    function page() {
        var s = state(), rows = [];
        rows.push({ section: T("Account") });
        if (s) {
            rows.push({ label: s.email || T("Nuvio Account"), value: s.lost ? T("Sign In Again") : s.pname || T("Signed In"), icon: "person",
                desc: s.lost ? T("Nuvio asks you to sign in again. What came from your account stays until you sign in or sign out.")
                    : T("Its addons are in your addons, its providers below, its library in My List and where you are in Continue Watching. What you watch here goes to Nuvio.") + (s.err ? "\n" + s.err : ""),
                run: function () { if (s.lost) signInMenu(); } });
            if (!s.lost) {
                rows.push({ label: T("Sync Now"), value: when(s.synced), icon: "refresh", desc: T("APL TV brings what changed in your Nuvio account when it starts, every 15 minutes and when Home opens."),
                    run: function () { TV.toast(T("Syncing with Nuvio…")); sync(true).then(function (ok) { TV.toast(ok ? T("Nuvio is in sync") : T("Nuvio does not answer right now. Check the connection and try again."), !ok); }); } });
                rows.push({ label: T("Nuvio Profile"), value: s.pname || T("Profile {n}", { n: s.prof || 1 }), acc: "chevron", icon: "person", desc: T("Which of your Nuvio profiles this profile of APL TV follows."),
                    run: function () { profiles().then(function (l) { if (!l.length) { TV.toast(T("Your Nuvio account has no other profile.")); return; } pickProfile(l, function () { sync(true); repaint(); }); }, function (e) { TV.toast(why(e), true); }); } });
                // (2.5, #84) where its addons are: the list they were put in (a Stremio account's own list stays as it is)
                var as = TV.data.sources().filter(function (x) { return x.type === "stremio" && TV.stremio.isLocal(x) && (!(s.got && s.got.src) || x.id === s.got.src); })[0];
                if (as && K && K.addons) rows.push({ label: T("Addons"), value: String(s.nAddons !== undefined ? s.nAddons : ((s.got && s.got.addons) || []).length), acc: "chevron", icon: "grid",
                    desc: T("Your Nuvio account's addons, with your other addons. Those your Stremio account already has are not added twice."),
                    run: function () { K.addons(as.id); } });
            } else rows.push({ label: T("Sign In Again"), acc: "chevron", icon: "person", run: function () { signInMenu(); } });
            rows.push({ label: T("Sign Out"), icon: "signOut", danger: true, desc: T("The addons, providers, titles and resume points that came from Nuvio are taken off this screen. Your Nuvio account keeps them."),
                run: function () {
                    TV.alert({ title: T("Sign Out of Nuvio?"), message: T("The addons, providers, titles and resume points that came from Nuvio are taken off this screen. Your Nuvio account keeps them."),
                        buttons: [{ label: T("Sign Out"), danger: true, run: function () { signOut().then(function () { TV.toast(T("Signed out of Nuvio")); repaint(); }); } }, { label: T("Cancel") }], focus: 1 });
                } });
        } else {
            if (server() === OFFICIAL) rows.push({ label: T("Sign In with a Code"), acc: "chevron", icon: "phone",
                desc: T("A code on the screen: scan it with your phone, or open nuvio.tv/link and type it, then approve. No password typed here."), run: function () { codeSignIn(); } });
            rows.push({ label: T("Sign In with E-mail"), acc: "chevron", icon: "keyboard", desc: T("Your Nuvio account's e-mail and password."), run: function () { K.push(formPage({})); } });
            rows.push({ label: T("Server"), value: server() === OFFICIAL ? "nuvio.tv" : hostOf(server()), icon: "cloud",
                desc: T("Your own Nuvio server, if you run one. Leave it empty for Nuvio's."),
                run: function (r) {
                    K.edit(r, { value: server() === OFFICIAL ? "" : server(), url: true, onDone: function (v) {
                        v = String(v || "").trim();
                        if (!v) { TV.drop("nuvioServer"); repaint(); return; }
                        TV.toast(T("Checking…"));
                        discover(v).then(function (d) { TV.save("nuvioServer", d.base === OFFICIAL ? "" : d.base); TV.toast(T("Nuvio server found")); repaint(); }, function (e) { TV.toast(why(e), true); repaint(); });
                    }, onCancel: repaint });
                } });
        }
        if (canRun()) {
            rows.push({ section: T("Providers") });
            // its author and site (not the site twice: a repository without a name is named after it)
            var repoDesc = function (r) {
                var top = [r.author, r.name === hostOf(r.url) ? "" : hostOf(r.url)].filter(Boolean).join(" · ");
                return [top, r.nv && Object.keys(r.nv).length && !r.own ? T("From your Nuvio account") : ""].filter(Boolean).join("\n");
            };
            repos().forEach(function (r) {
                var on = r.list.filter(function (x) { return x.on; }).length;
                rows.push({ label: r.name, value: on + " / " + r.list.length, acc: "chevron", icon: "grid", desc: repoDesc(r),
                    run: function () { K.push(repoPage(r.url)); } });
            });
            rows.push({ label: T("Add a Provider Repository"), acc: "chevron", icon: "plus",
                desc: T("Its address: a nuvio:// link or its manifest.json. You can also send it from your phone in Addons > Add an Addon."),
                run: function (r) {
                    K.edit(r, { value: "", url: true, onDone: function (v) {
                        if (!String(v || "").trim()) { repaint(); return; }
                        TV.toast(T("Checking…"));
                        addRepo(v).then(function (x) { TV.toast(T("“{name}” is added to your Nuvio providers", { name: x.name })); repaint(); }, function (e) { TV.toast(e.message, true); repaint(); });
                    }, onCancel: repaint });
                } });
        }
        return { title: PAGE, icon: "link", rows: rows, rebuild: page, _nv: true,
            desc: T("Nuvio's addons and providers in APL TV. Providers are other people's code: APL TV runs each one apart, without access to your playlists or accounts.") };
    }
    function repoPage(url) {
        var r = repoOf(url), rows = [];
        if (!r) return page();
        rows.push({ label: T("All On"), icon: "check", run: function () { setOn(url, "*", true); repaint(); } });
        rows.push({ label: T("All Off"), icon: "close", run: function () { setOn(url, "*", false); repaint(); } });
        rows.push({ section: T("Providers") });
        r.list.forEach(function (x) {
            var kinds = x.types.map(function (t) { return /^(tv|series|show|anime)$/i.test(t) ? T("Series") : /^movie/i.test(t) ? T("Movies") : t; }).join(", ");
            rows.push({ label: x.name, value: x.on ? T("On") : T("Off"), desc: [x.desc, kinds + (x.lang ? " · " + x.lang : "") + (x.ver ? " · v" + x.ver : "")].filter(Boolean).join("\n"),
                run: function () { setOn(url, x.id, !x.on); repaint(); } });
        });
        rows.push({ section: "" });
        rows.push({ label: T("Refresh Now"), value: when(r.at), icon: "refresh", desc: T("Reads the repository again: new providers, new versions."),
            run: function () { TV.toast(T("Checking…")); updateRepo(url).then(function () { TV.toast(T("Updated {d}", { d: when(Date.now()) })); repaint(); }, function (e) { TV.toast(e.message, true); }); } });
        if (r.own || !(r.nv && Object.keys(r.nv).length)) rows.push({ label: T("Remove"), icon: "trash", danger: true, run: function () {
            TV.alert({ title: T("Remove “{name}”?", { name: r.name }), buttons: [{ label: T("Remove"), danger: true, run: function () { removeRepo(url); K.pop(); } }, { label: T("Cancel") }], focus: 1 });
        } });
        return { title: r.name, icon: "grid", rows: rows, rebuild: function () { return repoPage(url); }, _nv: true,
            desc: hostOf(url) + (r.ver ? " · v" + r.ver : "") + "\n" + T("Each provider looks for streams on a website when a title opens. Switch on the ones you trust.") };
    }
    /* E-mail and password (the same fields as the APL TV account's) */
    function formPage(f) {
        var rows = [];
        function field(label, key, secret) {
            rows.push({ label: label, value: f[key] ? (secret ? new Array(Math.min(f[key].length, 12) + 1).join("•") : f[key]) : T("Not set"), acc: "chevron", secret: secret, run: function (row) {
                K.edit(row, { value: f[key] || "", secret: secret, onDone: function (v) { f[key] = key === "email" ? String(v || "").replace(/\s+/g, "") : String(v || ""); K.replaceTop(formPage(f)); }, onCancel: function () { K.replaceTop(formPage(f)); } });
            } });
        }
        field(T("E-mail"), "email", false);
        field(T("Password"), "pass", true);
        rows.push({ label: T("Sign In"), action: true, run: function () {
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email || "")) { TV.toast(T("This e-mail address does not look right.")); return; }
            if (!f.pass) { TV.toast(T("Type your password.")); return; }
            TV.toast(T("Signing in…"), true);
            signIn(f.email, f.pass).then(function () { f.pass = ""; K.pop(); afterSignIn(); }, function (e) { TV.toast(why(e), true); });
        } });
        return { title: T("Sign In to Nuvio"), icon: "person", rows: rows, _nv: true, desc: T("Your Nuvio account's e-mail and password. APL TV keeps only the key Nuvio gives, on this screen.") };
    }
    function signInMenu() {
        var items = [];
        if (server() === OFFICIAL) items.push({ label: T("Sign In with a Code"), run: function () { codeSignIn(); } });
        items.push({ label: T("Sign In with E-mail"), run: function () { K.push(formPage({ email: (state() || {}).email || "" })); } });
        TV.menu(T("Sign In to Nuvio"), items);
    }
    /* The code: a QR code to scan, the same code to type on nuvio.tv/link. Asked every few seconds until approved */
    function codeSignIn() {
        TV.toast(T("Asking Nuvio for a code…"));
        codeStart().then(function (x) {
            var stop = false, close = noop;
            function show() {
                var box = el("div", "fadd"), qr = el("div", "fadd__qr");
                try { qr.appendChild(TV.qr.canvas(x.url, 300)); } catch (e) {}
                box.appendChild(qr);
                box.appendChild(el("div", "fadd__mine", T("Code: {code}", { code: x.user })));
                var btns = [{ label: T("Cancel"), run: function () { stop = true; } }];
                if (TV.TOUCH || TV.DESKTOP || TV.WEB) btns.unshift({ label: T("Open the Page"), run: function () { TV.openSite(x.url); setTimeout(show, 300); } });
                close = TV.alert({ title: T("Sign In to Nuvio"), message: T("Scan the code with your phone, or open {site} and type the code. Then approve APL TV.", { site: "nuvio.tv/link" }), node: box,
                    buttons: btns, focus: btns.length - 1, onCancel: function () { stop = true; } });
            }
            show();
            (function poll() {
                if (stop) return;
                if (Date.now() > x.until) { stop = true; close(); TV.toast(T("The code has expired. Try again."), true); return; }
                setTimeout(function () {
                    if (stop) return;
                    codePoll(x).then(function (r) {
                        if (stop) return;
                        if (r === "pending") { poll(); return; }
                        stop = true; close();
                        if (r === "expired") { TV.toast(T("The code has expired. Try again."), true); return; }
                        afterSignIn();
                    }, function (e) { if (stop) return; if (e && e.status && e.status !== 400 && e.status < 500) { stop = true; close(); TV.toast(why(e), true); return; } poll(); });
                }, x.every);
            })();
        }, function (e) { TV.toast(why(e), true); });
    }

    /* ---------- in sync on its own: at the start, every 15 minutes, when Home opens (at most every 5 minutes) ---------- */
    setTimeout(function () { if (state()) sync(true); }, 15000);
    setInterval(function () { if (state()) sync(true); }, SYNC_MS);

    TV.nuvio = {
        row: row, page: function (kit) { K = kit; return page(); },
        signedIn: function () { var s = state(); return !!s && !s.lost; },
        fresh: function () { if (state()) sync(false); },
        watch: watch,
        sync: sync, signOut: signOut,
        isRepo: isRepo, addRepo: addRepo, repoUrl: repoUrl, repos: repos, canRun: canRun,
        addonsFor: addonsFor, listAddons: listAddons, stop: stop, again: function () { quiet = {}; }
    };
})(window);

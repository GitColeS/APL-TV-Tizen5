/* ============================================================
   debrid.js (3.0): the debrid services (Real-Debrid, AllDebrid, Premiumize,
   TorBox) as sources of their own, in Settings > Playlists.
   1. The accounts: signed in with a code shown on the screen, or with a key.
      Each one is a source { type: "debrid", svc, key, name, server }.
   2. The links: a torrent your addons find plays through the first service
      that has it; the next one takes over when one does not (js/stremio.js).
   3. My Cloud: the movies and series already in the account, as a library in
      the catalog's shape (js/data.js), their names read from the files'.
   4. Magnet links, typed here or pasted on the phone.
   Nothing of it in the store packages (TV.NO_TORRENTS). A key goes only to
   its service and is never written in the log.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, esc = TV.esc;
    /* client: the public id of APL TV at a service, given once the app is registered there. While it is empty, that
       service is added with its key only; filled in, its sign-in with a code shows by itself (signIn below). */
    var SVC = {
        realdebrid: { name: "Real-Debrid", tag: "RD", host: "https://real-debrid.com", site: "real-debrid.com/apitoken", api: "https://api.real-debrid.com/rest/1.0", auth: "https://api.real-debrid.com/oauth/v2", client: "" },
        alldebrid: { name: "AllDebrid", tag: "AD", host: "https://alldebrid.com", site: "alldebrid.com/apikeys", api: "https://api.alldebrid.com", pin: true },
        premiumize: { name: "Premiumize", tag: "PM", host: "https://www.premiumize.me", site: "premiumize.me/account", api: "https://www.premiumize.me/api", auth: "https://www.premiumize.me/token", client: "" },
        torbox: { name: "TorBox", tag: "TB", host: "https://torbox.app", site: "torbox.app/settings", api: "https://api.torbox.app/v1/api", pin: true }
    };
    var ORDER = ["realdebrid", "alldebrid", "premiumize", "torbox"], DAY = 86400000;

    /* ---------- the accounts ---------- */
    function all() { return TV.NO_TORRENTS ? [] : (TV.load("sources", []) || []).filter(function (s) { return s && s.type === "debrid" && SVC[s.svc]; }); }
    // the ones asked for a link, in your order: signed in, turned on, of this profile
    function active() {
        var D = TV.data;
        return all().filter(function (s) { return (s.key || s.oauth) && !s.off && (!D || !D.forProfile || D.forProfile(s)); })
            .map(function (s, i) { return [s.pri || 0, i, s]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (x) { return x[2]; });
    }
    function byId(id) { return all().filter(function (s) { return s.id === id; })[0]; }
    function nameOf(d) { return SVC[d.svc].name; }
    function print(s) {                                          // a short number for a text (a key is never kept twice)
        var a = 5381, b = 52711;
        for (var i = 0; i < s.length; i++) { a = (a * 33 ^ s.charCodeAt(i)) >>> 0; b = (b * 31 + s.charCodeAt(i)) >>> 0; }
        return a.toString(36) + b.toString(36);
    }
    /* Before 3.0 there was one service, its key saved alone ("debrid"): it becomes a source, once. The old key stays for a
       screen of the account not updated yet; one typed again there later comes here too. */
    function migrate() {
        var old = TV.NO_TORRENTS ? null : TV.load("debrid", null);
        if (!old || !SVC[old.svc] || !old.key) return false;
        var mark = old.svc + ":" + print(String(old.key));
        if (TV.load("debridMoved", "") === mark) return false;
        var list = (TV.load("sources", []) || []).slice(), mine = list.filter(function (s) { return s && s.type === "debrid" && s.svc === old.svc; })[0];
        if (!mine) {
            mine = shape(old.svc); mine.id = TV.uid(); mine.key = String(old.key).trim();
            list.push(mine);
            // it served every profile: the ones with playlists of their own keep it
            if (TV.profiles) TV.profiles.list().forEach(function (p) { if (p.srcs && p.srcs.length) TV.profiles.update(p.id, { srcs: p.srcs.concat([mine.id]) }); });
        } else if (!mine.oauth) mine.key = String(old.key).trim();
        if (TV.save("sources", list) === false) return false;
        TV.save("debridMoved", mark);
        TV.log("debrid: " + SVC[old.svc].name + " is now a source of its own");
        return true;
    }
    function shape(svc) { return { type: "debrid", svc: svc, name: SVC[svc].name, server: SVC[svc].host }; }
    // the services changed: what was known of the torrents and their links is asked again
    function changed() { has = {}; links = {}; mem = {}; if (TV.stremio && TV.stremio.reset) TV.stremio.reset(); }

    /* ---------- one request ---------- */
    function form(o) {
        var out = [];
        Object.keys(o).forEach(function (k) { [].concat(o[k]).forEach(function (v) { out.push(encodeURIComponent(k) + "=" + encodeURIComponent(v)); }); });
        return out.join("&");
    }
    function clear(text, more) { var e = new Error(text), k; e.clear = true; for (k in more || {}) e[k] = more[k]; return e; }
    function refused(d) { return clear(T("{name} refused your key. Sign in again in Settings › {name}.", { name: nameOf(d) }), { auth: true }); }
    /* A web request and its JSON; the services' own errors said with their name. A GET this screen may not read goes
       through the helper. d: whose account (none for a sign-in's own requests) */
    function ask(svc, d, method, url, o) {
        o = o || {};
        var hd = o.headers || {}, body = null, name = SVC[svc].name;
        if (o.form) { body = form(o.form); hd["Content-Type"] = "application/x-www-form-urlencoded"; }
        else if (o.json) { body = JSON.stringify(o.json); hd["Content-Type"] = "application/json"; }
        else if (o.data) body = o.data;
        return TV.http(url, { method: method, headers: hd, body: body, timeout: o.timeout || 15000 }).then(function (r) {
            if (r.status === 0 && method === "GET" && TV.helper && TV.helper.sget) return TV.helper.sget(url, hd, o.timeout || 15000).then(function (t) { return { status: 200, text: t }; }, function () { return r; });
            return r;
        }).then(function (r) {
            var j = null;
            try { j = r.text ? JSON.parse(r.text) : null; } catch (e) {}
            var said = j && (j.error && (j.error.message || j.error) || j.detail || j.message);
            if (d && (r.status === 401 || r.status === 403 || (j && /bad_token|AUTH_BAD_APIKEY|AUTH_MISSING|BAD_TOKEN|invalid api key|not logged in|NO_AUTH/i.test(JSON.stringify([j.error, j.error_code, j.detail, j.message]))))) throw refused(d);
            if (r.status === 0) throw clear(T("{name} can't be reached from this TV right now.", { name: name }));
            if (r.status >= 300 || (j && (j.success === false || j.status === "error"))) throw clear(name + ": " + (typeof said === "string" ? said : "HTTP " + r.status), { status: r.status, answer: j });
            return j || {};
        });
    }
    // the same with the account's key: Bearer, or "apikey" for a Premiumize key (no question asked first by the browser)
    function req(d, method, path, o) {
        o = o || {};
        return bearer(d).then(function (token) {
            var url = SVC[d.svc].api + path;
            if (d.svc === "premiumize" && !d.tok) {
                if (o.form) o.form.apikey = token; else url += (url.indexOf("?") < 0 ? "?" : "&") + "apikey=" + encodeURIComponent(token);
            } else o.headers = { Authorization: "Bearer " + token };
            if (d.svc === "alldebrid") url += (url.indexOf("?") < 0 ? "?" : "&") + "agent=apltv";
            return ask(d.svc, d, method, url, o);
        });
    }
    /* Real-Debrid signed in with a code: a key of an hour, asked again with what the sign-in left (kept in memory only) */
    var hourly = {};
    function bearer(d) {
        if (!d.oauth) return Promise.resolve(String(d.key || ""));
        var h = hourly[d.oauth.id];
        if (h && h.till > Date.now()) return Promise.resolve(h.token);
        return ask("realdebrid", d, "POST", SVC.realdebrid.auth + "/token", { form: { client_id: d.oauth.id, client_secret: d.oauth.sec, code: d.oauth.refresh, grant_type: "http://oauth.net/grant_type/device/1.0" } }).then(function (j) {
            if (!j.access_token) throw refused(d);
            hourly[d.oauth.id] = { token: j.access_token, till: Date.now() + Math.max(60, (+j.expires_in || 3600) - 120) * 1000 };
            if (d.id && j.refresh_token && j.refresh_token !== d.oauth.refresh) TV.data.updateSource(d.id, { oauth: { id: d.oauth.id, sec: d.oauth.sec, refresh: j.refresh_token } });
            return j.access_token;
        });
    }
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function ms(v) { var n = typeof v === "number" ? v * 1000 : Date.parse(String(v || "")); return n > 0 ? n : 0; }

    /* ---------- the subscription ---------- */
    // { exp: its end (ms, 0 when there is none), free: no subscription }; kept as the source's account, so the
    // subscription's end is said at the start once a day in its last week, like a playlist's (js/app.js warnExpiry)
    function who(d) {
        var p = d.svc === "realdebrid" ? req(d, "GET", "/user").then(function (u) { return +u.premium > 0 ? ms(u.expiration) || Date.now() + u.premium * 1000 : 0; })
            : d.svc === "alldebrid" ? req(d, "GET", "/v4/user").then(function (j) { var u = j.data && j.data.user || {}; return u.isPremium === false ? 0 : ms(+u.premiumUntil || 0); })
            : d.svc === "premiumize" ? req(d, "GET", "/account/info").then(function (j) { return ms(+j.premium_until || 0); })
            : req(d, "GET", "/user/me").then(function (j) { return ms(j.data && j.data.premium_expires_at); });
        return p.then(function (exp) { return { exp: exp, free: !exp, at: Date.now() }; });
    }
    function daysLeft(exp, now) { return Math.ceil((exp - (now || Date.now())) / DAY); }
    function leftText(a) {
        if (!a) return T("Not Checked");
        if (!a.exp) return T("None");
        var n = daysLeft(a.exp);
        return n < 1 ? T("Ended") : n === 1 ? T("1 day left") : T("{n} days left", { n: n });
    }

    /* ---------- signing in ---------- */
    // a key or what a code gave, checked with the service, then kept. One account per service: another one replaces it
    function connect(svc, cred) {
        var d = shape(svc), D = TV.data;
        d.key = String(cred.key || "").trim();
        if (cred.oauth) d.oauth = cred.oauth;
        if (cred.tok) d.tok = 1;
        return who(d).then(function (acc) {
            var mine = all().filter(function (s) { return s.svc === svc; })[0], id;
            if (mine) { id = mine.id; D.updateSource(id, { key: d.key, oauth: d.oauth, tok: d.tok, account: acc, error: "", off: false }); }
            else { d.account = acc; id = D.addSource(d).id; }
            // the single key of before, for a screen of the account not updated yet
            var old = TV.load("debrid", null);
            if (old && old.svc === svc && d.key) { TV.save("debrid", { svc: svc, key: d.key }); TV.save("debridMoved", svc + ":" + print(d.key)); }
            changed();
            TV.log("debrid: " + SVC[svc].name + " signed in");
            return byId(id);
        });
    }
    function remove(id) {
        var s = byId(id), old = TV.load("debrid", null);
        if (!s) return;
        if (old && old.svc === s.svc) TV.save("debrid", null);          // or it would come back on a new screen
        TV.save("dbWait", waiting().filter(function (w) { return w.s !== id; }));
        TV.data.removeSource(id);
        TV.idb.del("dbx:" + id);
        changed();
    }
    function hasCode(svc) { return !!(SVC[svc].pin || SVC[svc].client); }
    /* A sign-in with a code: { code, url (the QR code's), site (shown), expires, wait(), check() -> null, or what connect()
       takes once it is allowed }, in the shape of Settings' code page (js/settings.js codePage) */
    function code(svc) {
        var S = SVC[svc], t0 = Date.now();
        function link(c, url, site, secs, every, check) { return { code: c, url: url, site: site, expires: t0 + (+secs || 600) * 1000, wait: function () { return (every || 5) * 1000; }, check: check }; }
        if (svc === "alldebrid") return ask(svc, null, "GET", S.api + "/v4.1/pin/get?agent=apltv").then(function (j) {
            var p = j.data || {};
            if (!p.pin) throw new Error("no code");
            return link(p.pin, p.user_url || "https://alldebrid.com/pin/?pin=" + encodeURIComponent(p.pin), "alldebrid.com/pin", p.expires_in, 5, function () {
                return ask(svc, null, "POST", S.api + "/v4/pin/check?agent=apltv", { form: { pin: p.pin, check: p.check } }).then(function (k) { return k.data && k.data.activated && k.data.apikey ? { key: k.data.apikey } : null; }, function (e) {
                    if (/EXPIRED/i.test(JSON.stringify(e.answer || ""))) e.again = true;
                    throw e;
                });
            });
        });
        if (svc === "torbox") return ask(svc, null, "GET", S.api + "/user/auth/device/start?app=" + encodeURIComponent("APL TV")).then(function (j) {
            var p = j.data || {}, url = p.friendly_verification_url || p.verification_url;
            if (!p.code || !p.device_code || !url) throw new Error("no code");
            return link(p.code, p.verification_url || url, url.replace(/[?#].*$/, ""), 600, p.interval, function () {
                return ask(svc, null, "POST", S.api + "/user/auth/device/token", { json: { device_code: p.device_code } }).then(function (k) {
                    var a = k.data, key = a && (a.access_token || a.token || a.api_key) || (typeof a === "string" ? a : "");
                    return key ? { key: key } : null;
                }, function (e) { if (e.status) return null; throw e; });         // not allowed yet: an error of theirs, asked again
            });
        });
        if (svc === "realdebrid") return ask(svc, null, "GET", S.auth + "/device/code?client_id=" + encodeURIComponent(S.client) + "&new_credentials=yes").then(function (p) {
            return link(p.user_code, p.direct_verification_url || p.verification_url, String(p.verification_url || "real-debrid.com/device"), p.expires_in, p.interval, function () {
                return ask(svc, null, "GET", S.auth + "/device/credentials?client_id=" + encodeURIComponent(S.client) + "&code=" + encodeURIComponent(p.device_code)).then(function (k) {
                    if (!k.client_id || !k.client_secret) return null;
                    return ask(svc, null, "POST", S.auth + "/token", { form: { client_id: k.client_id, client_secret: k.client_secret, code: p.device_code, grant_type: "http://oauth.net/grant_type/device/1.0" } })
                        .then(function (t) { return t.refresh_token ? { oauth: { id: k.client_id, sec: k.client_secret, refresh: t.refresh_token } } : null; });
                }, function (e) { if (e.status) return null; throw e; });
            });
        });
        return ask(svc, null, "POST", S.auth, { form: { response_type: "device_code", client_id: S.client } }).then(function (p) {
            return link(p.user_code, p.verification_uri, String(p.verification_uri || "premiumize.me/device"), p.expires_in, p.interval, function () {
                return ask(svc, null, "POST", S.auth, { form: { grant_type: "device_code", code: p.device_code, client_id: S.client } })
                    .then(function (k) { return k.access_token ? { key: k.access_token, tok: 1 } : null; }, function (e) { if (e.status) return null; throw e; });
            });
        });
    }

    /* ---------- which torrents are ready ----------
       TorBox and Premiumize say it for any torrent; for each service, the ones already in its cloud are too. Kept for the
       session: has[source][hash] = true or false (nothing when that service cannot tell). */
    var has = {}, links = {}, mem = {};
    function check(hashes) {
        hashes = hashes.map(function (h) { return String(h).toLowerCase(); }).filter(function (h, i, l) { return l.indexOf(h) === i; }).slice(0, 80);
        return Promise.all(active().map(function (d) {
            var mine = has[d.id] = has[d.id] || {}, left = hashes.filter(function (h) { return mine[h] === undefined; });
            if (!left.length) return null;
            return index(d.id).then(function (x) {
                var got = {};
                ((x && x.t) || []).forEach(function (t) { if (t[2]) got[t[2]] = t[0]; });
                left = left.filter(function (h) { if (got[h] === undefined) return true; mine[h] = true; return false; });
                if (!left.length || (d.svc !== "torbox" && d.svc !== "premiumize")) return;
                return (d.svc === "torbox" ? req(d, "GET", "/torrents/checkcached?hash=" + left.join(",") + "&format=list&list_files=false").then(function (j) {
                    var have = {}; (Array.isArray(j.data) ? j.data : j.data ? Object.keys(j.data).map(function (k) { return j.data[k]; }) : []).forEach(function (t) { if (t && t.hash) have[String(t.hash).toLowerCase()] = 1; });
                    left.forEach(function (h) { mine[h] = !!have[h]; });
                }) : req(d, "GET", "/cache/check?" + left.map(function (h) { return "items[]=" + h; }).join("&")).then(function (j) {
                    left.forEach(function (h, i) { mine[h] = !!(j.response && j.response[i]); });
                }));
            }).then(null, function (e) { TV.log("debrid: " + nameOf(d) + ", which are ready: " + e.message); });
        }));
    }
    // true: one of your services has it; false: none of them has it, they all said so; undefined: not known
    function ready(h) {
        var l = active(), no = 0;
        for (var i = 0; i < l.length; i++) { var v = (has[l[i].id] || {})[h]; if (v) return true; if (v === false) no++; }
        return l.length && no === l.length ? false : undefined;
    }
    // "TB+", "RD": the services that have it, else the first one asked
    function tag(h) {
        var l = active(), on = l.filter(function (d) { return (has[d.id] || {})[h]; }).map(function (d) { return SVC[d.svc].tag + "+"; });
        return on.length ? on.join(" ") : l.length ? SVC[l[0].svc].tag : "";
    }

    /* ---------- a torrent's direct link ---------- */
    var VIDEO = /\.(mkv|mp4|m4v|avi|mov|ts|m2ts|webm|wmv|mpe?g|flv)$/i;
    function base(p) { return String(p || "").split("/").pop(); }
    /* The file of a torrent a stream means: its name first (the addon's), then its place in the torrent, then the biggest video */
    function pickFile(files, idx, name, oneBased) {
        var vids = files.filter(function (f) { return VIDEO.test(f.name); });
        if (name) { var byName = files.filter(function (f) { return base(f.name).toLowerCase() === String(name).toLowerCase(); })[0]; if (byName) return byName; }
        if (idx >= 0) { var byIdx = files.filter(function (f) { return f.id === (oneBased ? idx + 1 : idx); })[0]; if (byIdx && VIDEO.test(byIdx.name)) return byIdx; }
        return vids.sort(function (a, b) { return b.size - a.size; })[0] || null;
    }
    function notReady(d, pct, more) {
        var e = clear(T("{name} is getting this torrent ({n} %). It plays once it's ready: try again in a few minutes.", { name: nameOf(d), n: Math.max(0, Math.min(99, Math.round(pct || 0))) }), more);
        e.notReady = true; return e;
    }
    function noFile(d) { return clear(T("{name} found no video in this torrent.", { name: nameOf(d) })); }
    /* How each service gives a torrent's file. w: { hash, magnet, idx, name, quick }; quick: another service is there to take
       over, so one that has to fetch the torrent first says so at once. An error tells what it began (id: its torrent, made
       by us), so that it is taken back when another service played it. */
    var GET = {
        torbox: function (d, w) {
            var fd = new FormData(); fd.append("magnet", w.magnet); fd.append("allow_zip", "false");
            return req(d, "POST", "/torrents/createtorrent", { data: fd }).then(function (j) {
                var id = j.data && (j.data.torrent_id || j.data.id);
                if (!id) throw clear("TorBox: " + (j.detail || "no torrent"));
                return (function look(n) {
                    return req(d, "GET", "/torrents/mylist?id=" + id + "&bypass_cache=true").then(function (l) {
                        var t = l.data || {};
                        if (!(t.download_finished || t.download_present)) {
                            if (n < (w.quick ? 1 : 4)) return wait(1500).then(function () { return look(n + 1); });
                            throw notReady(d, (t.progress || 0) * 100);
                        }
                        var f = pickFile((t.files || []).map(function (x) { return { id: x.id, name: x.name || x.short_name || "", size: x.size || 0 }; }), w.idx, w.name, false);
                        if (!f) throw noFile(d);
                        return OPEN.torbox(d, id, f.id);
                    });
                })(0);
            });
        },
        realdebrid: function (d, w) {
            return req(d, "POST", "/torrents/addMagnet", { form: { magnet: w.magnet } }).then(function (j) {
                var id = j.id, chosen = false, ours = false;
                if (!id) throw clear("Real-Debrid: no torrent");
                return (function look(n) {
                    return req(d, "GET", "/torrents/info/" + id).then(function (t) {
                        // (only one added these last two minutes is ours: the same magnet may have been there before)
                        ours = Math.abs(Date.now() - (Date.parse(t.added || "") || 0)) < 120000;
                        if (t.status === "waiting_files_selection" && !chosen) {
                            var f = pickFile((t.files || []).map(function (x) { return { id: x.id, name: x.path || "", size: x.bytes || 0 }; }), w.idx, w.name, true);
                            if (!f) throw noFile(d);
                            chosen = true;
                            return req(d, "POST", "/torrents/selectFiles/" + id, { form: { files: String(f.id) } }).then(function () { return wait(800); }).then(function () { return look(n + 1); });
                        }
                        if (t.status === "downloaded" && t.links && t.links.length) return unrestrict(d, t.links[0]).then(function (u) { return u.download; });
                        if (/error|dead|virus/.test(t.status || "")) throw clear("Real-Debrid: " + t.status);
                        if (n < (w.quick ? 2 : 8)) return wait(1500).then(function () { return look(n + 1); });
                        throw notReady(d, t.progress);
                    });
                })(0).then(null, function (e) { e.made = ours ? id : 0; throw e; });
            });
        },
        alldebrid: function (d, w) {
            return req(d, "POST", "/v4/magnet/upload", { form: { "magnets[]": w.magnet } }).then(function (j) {
                var mg = j.data && j.data.magnets && j.data.magnets[0], id = mg && mg.id;
                if (!id) throw clear("AllDebrid: " + ((mg && mg.error && mg.error.message) || "no torrent"));
                return (function look(n) {
                    return req(d, "POST", "/v4.1/magnet/status", { form: { id: String(id) } }).then(function (s) {
                        var x = magnetsOf(s)[0];
                        if (!x || x.statusCode !== 4) {
                            if (x && x.statusCode > 4) throw clear("AllDebrid: " + (x.status || "error"));
                            if (n < (w.quick ? 1 : 6)) return wait(1500).then(function () { return look(n + 1); });
                            // (only one of these last two minutes is ours: the same magnet may have been there before)
                            throw notReady(d, x && x.size ? (x.downloaded || 0) / x.size * 100 : 0, { made: x && Math.abs(Date.now() - ms(+x.uploadDate || 0)) < 120000 ? id : 0 });
                        }
                        return adFiles(d, [id]).then(function (m) {
                            var f = pickFile(m[id] || [], w.idx, w.name, false);
                            if (!f) throw noFile(d);
                            return adUnlock(d, f.link);
                        });
                    });
                })(0);
            });
        },
        premiumize: function (d, w) {
            return req(d, "POST", "/transfer/directdl", { form: { src: w.magnet } }).then(function (j) {
                var files = (j.content || []).map(function (x, i) { return { id: i, name: x.path || "", size: +x.size || 0, link: x.link }; });
                var f = pickFile(files, w.idx, w.name, false);
                if (!f) throw noFile(d);
                return f.link;
            }, function (e) {
                if (e.auth) throw e;
                // not in its cache: Premiumize fetches it first, unless another service may have it
                if (w.quick) throw notReady(d, 0, { idle: true });
                return req(d, "POST", "/transfer/create", { form: { src: w.magnet } }).then(function () { throw notReady(d, 0); }, function () { throw notReady(d, 0); });
            });
        }
    };
    function takeBack(d, id) {
        if (!id) return;
        (d.svc === "realdebrid" ? req(d, "DELETE", "/torrents/delete/" + id) : d.svc === "alldebrid" ? req(d, "POST", "/v4/magnet/delete", { form: { id: String(id) } }) : Promise.resolve()).then(null, function () {});
    }
    function unrestrict(d, link) { return req(d, "POST", "/unrestrict/link", { form: { link: link } }); }
    function magnetsOf(j) { var m = j.data && j.data.magnets; return Array.isArray(m) ? m : m && m.id !== undefined ? [m] : m ? Object.keys(m).map(function (k) { return m[k]; }) : []; }
    // AllDebrid's files of some torrents: { id: [{ id: place, name, size, link }] }
    function adFiles(d, ids) {
        return req(d, "POST", "/v4/magnet/files", { form: { "id[]": ids.map(String) }, timeout: 30000 }).then(function (j) {
            var out = {};
            magnetsOf(j).forEach(function (m) {
                var l = out[m.id] = [];
                (function walk(list, dir) { (list || []).forEach(function (e) { if (e.e) walk(e.e, dir + e.n + "/"); else if (e.l) l.push({ id: l.length, name: dir + e.n, size: e.s || 0, link: e.l }); }); })(m.files, "");
            });
            return out;
        });
    }
    function adUnlock(d, link) {
        return req(d, "POST", "/v4/link/unlock", { form: { link: link } }).then(function (u) { if (u.data && u.data.link) return u.data.link; throw notReady(d, 0); });
    }

    /* The link of a version found by an addon: "debrid:<hash>:<file's place>:<file's name>" (js/stremio.js linkOf). The
       services known to have it first, then the ones that cannot tell, in your order; each one that lacks it or refuses
       leaves it to the next. None has it: the first of them fetches it, and says how far it is. */
    function link(marker) {
        var m = /^debrid:([0-9a-f]{40}):(-?\d+):(.*)$/i.exec(marker || ""), l = active();
        if (!l.length) return Promise.reject(clear(T("Add a debrid service first: Settings › Add a Playlist › Debrid Service.")));
        if (!m) return Promise.reject(new Error("bad debrid link"));
        var h = m[1].toLowerCase(), k = m.slice(1).join(":"), w = { hash: h, magnet: "magnet:?xt=urn:btih:" + h, idx: +m[2], name: decodeURIComponent(m[3] || "") }, now = links[k], t0 = Date.now();
        if (now && (now.p || Date.now() - now.at < 30 * 60000)) return now.p || Promise.resolve(now.url);
        var fails = [];
        function want(d, quick) { return GET[d.svc](d, { hash: h, magnet: w.magnet, idx: w.idx, name: w.name, quick: quick }).then(function (url) {
            if (!url || !/^https?:\/\//i.test(url)) throw clear(nameOf(d) + ": no link");
            TV.log("debrid: " + nameOf(d) + " link in " + (Date.now() - t0) + " ms" + (fails.length ? ", after " + fails.map(function (f) { return nameOf(f.d); }).join(", ") : ""));
            return url;
        }); }
        function known(d) { return (has[d.id] || {})[h]; }
        var p = (l.length > 1 ? Promise.race([check([h]), wait(3000)]) : Promise.resolve()).then(function () {
            var tries = l.length === 1 ? l : l.filter(known).concat(l.filter(function (d) { return known(d) === undefined; })), i = 0;
            return (function next() {
                var d = tries[i++];
                if (!d) return nobody();
                return want(d, l.length > 1).then(null, function (e) {
                    if (!e.notReady && !e.auth) TV.log("debrid: " + e.message);
                    if (l.length > 1) TV.log("debrid: not from " + nameOf(d) + (i < tries.length ? ", " + nameOf(tries[i]) + " is asked" : ""));
                    fails.push({ d: d, e: e });
                    return next();
                });
            })().then(function (url) { fails.forEach(function (f) { takeBack(f.d, f.e.made); }); return url; });
        });
        function nobody() {
            var on = fails.filter(function (f) { return f.e.notReady && !f.e.idle; })[0];
            if (on) { fails.forEach(function (f) { if (f !== on) takeBack(f.d, f.e.made); }); fails = []; throw on.e; }
            // nobody began to fetch it: the first service that did not refuse does
            var able = l.filter(function (d) { return !fails.some(function (f) { return f.d === d && !f.e.notReady; }); })[0];
            if (able && l.length > 1) { var was = fails; fails = []; return want(able, false).then(null, function (e) { was.forEach(function (f) { if (f.d !== able) takeBack(f.d, f.e.made); }); throw e; }); }
            throw fails[0].e;
        }
        links[k] = { p: p };
        return p.then(function (url) { links[k] = { at: Date.now(), url: url }; return url; }, function (e) { delete links[k]; throw e; });
    }

    /* ---------- My Cloud: what the account holds ----------
       Kept on this screen as a small index, in its database ("dbx:<source>"): { t: [[id, name, hash, added (s), files]] },
       files: [[id, path, size]] of its videos only, or null while its list is not known (Real-Debrid and AllDebrid give it
       torrent by torrent: a big account's comes in the background, a season's when its page opens). */
    function index(id) {
        var now = mem[id];
        if (!now) { now = mem[id] = { p: TV.idb.get("dbx:" + id).then(null, function () { return null; }) }; }
        clearTimeout(now.timer);
        now.timer = setTimeout(function () { if (mem[id] === now) delete mem[id]; }, 10 * 60000);        // a big one does not stay in memory
        return now.p;
    }
    function keepIndex(id, x) { if (mem[id]) clearTimeout(mem[id].timer); mem[id] = { p: Promise.resolve(x) }; return TV.idb.set("dbx:" + id, x); }
    var LIST = {
        realdebrid: function (d) {
            var out = [];
            return (function page(n) {
                return req(d, "GET", "/torrents?limit=2500&page=" + n, { timeout: 60000 }).then(function (j) {
                    var l = Array.isArray(j) ? j : [];
                    l.forEach(function (t) {
                        if (t.status !== "downloaded") return;
                        // one link: its name says it all; a pack's name does not say which episode it is
                        var one = (t.links || []).length === 1 && !packOf(t.filename);
                        out.push([String(t.id), String(t.filename || ""), String(t.hash || "").toLowerCase(), Math.round(ms(t.added) / 1000), one ? [["", String(t.filename || ""), +t.bytes || 0]] : null]);
                    });
                    return l.length >= 2500 && n < 10 ? page(n + 1) : out;
                });
            })(1);
        },
        alldebrid: function (d) {
            return req(d, "POST", "/v4.1/magnet/status", { form: {}, timeout: 60000 }).then(function (j) {
                return magnetsOf(j).filter(function (m) { return m.statusCode === 4; }).map(function (m) { return [String(m.id), String(m.filename || ""), String(m.hash || "").toLowerCase(), +m.uploadDate || 0, null]; });
            });
        },
        torbox: function (d) {
            return req(d, "GET", "/torrents/mylist?bypass_cache=true", { timeout: 60000 }).then(function (j) {
                return (Array.isArray(j.data) ? j.data : []).filter(function (t) { return t.download_finished || t.download_present; }).map(function (t) {
                    return [String(t.id), String(t.name || ""), String(t.hash || "").toLowerCase(), Math.round(ms(t.created_at) / 1000), videos((t.files || []).map(function (f) { return [String(f.id), f.name || f.short_name || "", +f.size || 0]; }))];
                });
            });
        },
        premiumize: function (d) {
            return req(d, "GET", "/item/listall", { timeout: 60000 }).then(function (j) {
                var by = {}, out = [];
                (j.files || []).forEach(function (f) {
                    var path = String(f.path || f.name || "").replace(/^\/+/, ""), dir = path.indexOf("/") > 0 ? path.split("/")[0] : "", t = dir && by["$" + dir];
                    if (!t) { t = [dir ? "f" + print(dir) : "i", dir || path, "", 0, []]; if (dir) by["$" + dir] = t; out.push(t); }
                    t[3] = Math.max(t[3], +f.created_at || 0);
                    t[4].push([String(f.id), path, +f.size || 0]);
                });
                out.forEach(function (t) { t[4] = videos(t[4]); });
                return out;
            });
        }
    };
    // the files' lists of some torrents (the services that do not give them with the list): each entry's 5th place filled
    function learn(d, list) {
        if (d.svc === "alldebrid") {
            var parts = [], i;
            for (i = 0; i < list.length; i += 40) parts.push(list.slice(i, i + 40));
            return parts.reduce(function (p, l) {
                return p.then(function () { return adFiles(d, l.map(function (t) { return t[0]; })); }).then(function (m) { l.forEach(function (t) { t[4] = videos((m[t[0]] || []).map(function (f) { return [String(f.id), f.name, f.size]; })); }); });
            }, Promise.resolve());
        }
        if (d.svc !== "realdebrid") return Promise.resolve();
        var at = 0, stop = null;
        function lane() {
            var t = list[at++];
            if (!t || stop) return Promise.resolve();
            return req(d, "GET", "/torrents/info/" + t[0]).then(function (j) {
                t[4] = videos((j.files || []).filter(function (f) { return f.selected; }).map(function (f) { return [String(f.id), String(f.path || "").replace(/^\/+/, ""), +f.bytes || 0]; }));
            }, function (e) { if (e.status === 404) t[4] = []; else stop = e; }).then(lane);
        }
        return Promise.all([lane(), lane(), lane(), lane()]).then(function () { if (stop) throw stop; });
    }
    /* The link of a file of My Cloud */
    var OPEN = {
        torbox: function (d, tid, fid) {
            return bearer(d).then(function (key) { return req(d, "GET", "/torrents/requestdl?token=" + encodeURIComponent(key) + "&torrent_id=" + encodeURIComponent(tid) + "&file_id=" + encodeURIComponent(fid) + "&zip_link=false&redirect=false"); }).then(function (r) { return r.data; });
        },
        /* One link per file chosen, in an order Real-Debrid does not promise: the one at the same place first, its name
           compared with the file's, then the others until the right one */
        realdebrid: function (d, tid, fid, path) {
            return req(d, "GET", "/torrents/info/" + encodeURIComponent(tid)).then(function (t) {
                var l = t.links || [], sel = (t.files || []).filter(function (f) { return f.selected; }), at = 0, first = null, i = 0;
                if (!l.length) throw notReady(d, t.progress);
                sel.forEach(function (f, n) { if (String(f.id) === fid) { at = n; path = path || f.path; } });
                var order = linkOrder(l.length, sel.length, at);
                return (function next() {
                    if (i >= order.length || i >= 12) { if (first) return first; throw noFile(d); }
                    return unrestrict(d, l[order[i++]]).then(function (u) {
                        var name = plain(base(u.filename));
                        if (/\.(rar|zip|7z)$/i.test(u.filename || "")) return next();
                        if (l.length === 1 || !path || name === plain(base(path))) return u.download;
                        first = first || u.download;
                        return next();
                    });
                })();
            });
        },
        alldebrid: function (d, tid, fid) { return adFiles(d, [tid]).then(function (m) { var f = (m[tid] || [])[+fid]; if (!f) throw noFile(d); return adUnlock(d, f.link); }); },
        premiumize: function (d, tid, fid) { return req(d, "GET", "/item/details?id=" + encodeURIComponent(fid)).then(function (j) { return j.link || j.stream_link; }); }
    };
    function plain(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, ""); }
    // the links' places in the order to try them: the file's own place, then its neighbors, nearest first
    function linkOrder(links, files, at) {
        var out = [], i;
        if (links !== files) at = Math.min(at, links - 1);
        for (i = 0; i < links; i++) out.push(i);
        return out.sort(function (a, b) { return Math.abs(a - at) - Math.abs(b - at) || a - b; });
    }
    function resolve(url) {
        var m = /^media:([^:]+):db:([^:]+):(.*)$/.exec(String(url)), d = m && byId(m[1]);
        if (!m) return Promise.reject(new Error("bad media address"));
        if (!d) return Promise.reject(clear(T("This playlist is no longer there.")));
        var tid = decodeURIComponent(m[2]), fid = decodeURIComponent(m[3]), k = m[1] + ":" + m[2] + ":" + m[3], now = links[k];
        if (now && Date.now() - now.at < 30 * 60000) return Promise.resolve(now.url);
        return index(d.id).then(function (x) {
            var t = ((x && x.t) || []).filter(function (y) { return y[0] === tid; })[0], f = t && (t[4] || []).filter(function (y) { return y[0] === fid; })[0];
            return OPEN[d.svc](d, tid, fid, f ? f[1] : "");
        }).then(function (u) {
            if (!u || !/^https?:\/\//i.test(u)) throw clear(nameOf(d) + ": no link");
            links[k] = { at: Date.now(), url: u };
            return u;
        });
    }

    /* ---------- the names of the files ---------- */
    // what a release adds after the title: cut there. HARD: never in a title; SOFT: cut from the end only ("The French
    // Dispatch", "Charlotte's Web" and "A Complete Unknown" stay whole)
    var HARD = /(?:^|[\s\[(,-])(2160p|1440p|1080[pi]|720p|576[pi]|480p|360p|4k|uhd|fhd|blu-?ray|bd-?rip|br-?rip|bd-?remux|remux|web-?dl|web-?rip|hdtv|hd-?rip|dvd-?rip|dvd-?scr|dvd[59r]?|hd-?cam|cam-?rip|telesync|[xh][ .]?26[45]|hevc|avc|xvid|divx|av1|aac(?:\d.*)?|e?ac-?3|ddp?\+?\d[ .]\d|dts(?:-?hd)?|true-?hd|atmos|10-?bits?|hdr(?:10)?\+?|dolby vision|vostfr|truefrench|subfrench|multi(?:\d|-?subs?)?)(?=$|[\s\])+,.-])/i;
    var SOFT = /[\s,-]+(web|hd|sd|cam|ts|multi|french|english|german|italian|spanish|castellano|latino|ita|eng|fre|ger|esp|vff?|vfq|vfi|vo|dubbed|subbed|dual|dual audio|proper|repack|rerip|internal|limited|extended(?: cut| edition)?|unrated|uncut|remastered|theatrical(?: cut)?|director'?s cut|final cut|imax(?: enhanced)?|open matte|criterion|complete|integrale?|int[eé]grale|3d|dv|v\d)$/i;
    var EPS = [/\bS(\d{1,2})[ ._-]*E(\d{1,4})(?:(?:[ ._-]*E|-)(\d{1,3})(?![\dp]))?/i, /(?:^|[^\dA-Za-z])(\d{1,2})x(\d{2,3})(?:-(?:\d{1,2}x)?(\d{2,3}))?(?![\dA-Za-z])/i,
        /\b(?:Season|Saison|Staffel|Temporada|Stagione|Sezon)[ ._-]*(\d{1,2})[ ._,-]*(?:Episode|[EÉ]pisode|Folge|Episodio|Cap[ií]tulo|Odcinek|Ep|E)[ ._-]*(\d{1,3})/i];
    var ONLY_EP = /(?:^|[\s(\[-])(?:Episode|[EÉ]pisode|Folge|Episodio|Cap[ií]tulo|Odcinek|Ep|E)[ .-]*(\d{1,4})\b/i;
    var SEASON = /(?:^|[\s(\[.-])(?:S(\d{1,2})(?![\dE])|(?:Seasons?|Saisons?|Staffeln?|Temporadas?|Stagion[ei]|Sezon\w*)[ ._-]*(\d{1,2})(?!\d)|(\d)(?:st|nd|rd|th) Season)/i;
    var PACK = /\b(?:S\d{1,2}[ ._]?-[ ._]?S?\d{1,2}|(?:Complete|Full|All)[ ._](?:Series|Seasons?)|S[eé]rie[ ._]Compl[eè]te|Int[eé]grale|Mini-?Series)\b/i;
    var SEVERAL = /\b(trilogy|trilogie|duology|quadrilogy|tetralogy|pentalogy|hexalogy|collection|anthology|saga|filmography|movies|films|pack)\b/i;
    // a file's or a folder's name as words: "The.Office.US.S01" -> "The Office US S01"; "S.W.A.T" stays itself
    function words(s) {
        s = String(s || "").replace(/^\s*[\[(]\s*(?:https?:\/\/)?(?:www\.)?[\w-]+\.(?:com|org|net|to|cc|me|tv|mx|li|pw|ws|se|re|lol|io|eu|cam|ph|rs|am|bz)\s*[\])]\s*[-_ ]*/i, "")
            .replace(/^\s*(?:https?:\/\/)?www\.[\w-]+\.[a-z]{2,6}(?:\s*-\s*|[\s_]+)/i, "").replace(/_/g, " ");
        var keep = [];
        s = s.replace(/(^|[\s.\[(-])((?:[A-Za-z]\.){2,}(?:[A-Za-z](?=[\s.\])-]|$)|(?=[A-Za-z0-9]{2}|[\s\])-]|$)))/g, function (all, a, b) { keep.push(b.length % 2 ? b : b.replace(/\.?$/, ".")); return a + "\u0001" + (keep.length - 1) + "\u0001 "; });
        if (/\s/.test(s.trim().replace(/\u0001\d+\u0001\s*/g, ""))) s = s.replace(/(\S)\.(?=\S)/g, "$1 ");          // "Mr. & Mrs. Smith" keeps its dots
        else s = s.replace(/\./g, " ");
        return s.replace(/\u0001(\d+)\u0001\s*/g, function (all, i) { return keep[+i] + " "; }).replace(/\s+/g, " ").trim();
    }
    // dated: the year came just after it: only a language in capitals can still hang there ("Titre FRENCH 2019")
    function trimTitle(s, dated) {
        s = String(s || "");
        for (var i = 0; i < 8; i++) { var was = s; s = s.replace(/[\s\-|:.,_~+]+$/, "").replace(/[\[(][^\])]*$/, "").replace(dated ? /\s(?:MULTI|FRENCH|TRUEFRENCH|VOSTFR|VFF?|VFQ|PROPER|REPACK)$/ : SOFT, ""); if (s === was) break; }
        s = s.replace(/[\[(][^\])]*[\])]/g, " ").replace(/\s+/g, " ").replace(/^[\s\-|:.,_~+\])]+|[\s\-|:,_~+\[(]+$/g, "").replace(/([a-z\d])\.$/, "$1");
        // "breaking bad": each word's first letter in capitals, as everywhere else
        return s === s.toLowerCase() ? s.replace(/(^|[\s-])([a-zà-ÿ])/g, function (a, b, c) { return b + c.toUpperCase(); }) : s;
    }
    // the title and the year of a movie's or a show's name
    function titleOf(name, isShow) {
        var s = words(name), year = 0, at = -1, m, now = new Date().getFullYear() + 1, re = /(^|[\s\[(.,-])((?:19|20)\d{2})(?=$|[\s\])., -])/g;
        if ((m = /^[\[(]((?:19|20)\d{2})[\])]\s*(.+)$/.exec(s))) { year = +m[1]; s = m[2]; }
        var hard = HARD.exec(s), end = hard ? hard.index : s.length, season = isShow ? SEASON.exec(s) || PACK.exec(s) : null;
        if (season && season.index > 0) end = Math.min(end, season.index);
        // the last year before the quality; never the first word ("2012", "1917", "2001: A Space Odyssey"), nor one to come
        while (!year && (m = re.exec(s))) { var p = m.index + m[1].length; if (p > 0 && p <= end && +m[2] >= 1900 && +m[2] <= now) { at = p; } re.lastIndex = m.index + m[0].length; }
        if (at > 0) { year = +s.slice(at, at + 4); end = at; }
        else if (!year && hard && (m = /[\s\[(.,-]((?:19|20)\d{2})(?=$|[\s\])., -])/.exec(s.slice(end))) && +m[1] <= now) year = +m[1];     // "Title FRENCH DVDRIP 2004"
        return { title: trimTitle(s.slice(0, end), at > 0), year: year };
    }
    // a pack of episodes (its name has a season and no episode): { title, year }, else null
    function packOf(name) {
        var s = words(name);
        if (EPS.some(function (r) { return r.test(s); })) return null;
        var m = SEASON.exec(s) || (SEVERAL.test(s) ? null : PACK.exec(s));
        if (!m || !m.index) return null;
        var t = titleOf(s, true);
        return t.title ? t : null;
    }
    /* What a file is: { show, year, season, episode, last } or { title, year }. path: in its torrent; top: the torrent's name;
       alone: it is the torrent's only video, so the torrent's name may say more than the file's */
    function read(path, top, alone) {
        var dirs = String(path || "").split("/"), file = dirs.pop().replace(VIDEO, ""), s = words(file), i, m, t, season = 0;
        if (top && VIDEO.test(top)) top = top.replace(VIDEO, "");
        if (top && dirs.indexOf(top) < 0) dirs.unshift(top);
        var pack = top ? packOf(top) : null;
        function show(before) {
            if (pack) return pack;                                 // the same show for all its episodes, whatever each file is called
            var n = titleOf(before, true);
            // (a file named "S01E01" or "01 - Pilot": the nearest folder that has a title)
            for (var k = dirs.length - 1; !/[^\s\d]/.test(n.title) && !(n.title && /^\d{2,4}$/.test(n.title) && k < 0) && k >= 0; k--) { var g = titleOf(cutEp(dirs[k]), true); if (g.title && !/^(?:season|saison|staffel|temporada|stagione|specials?|s\d+)\s*\d*$/i.test(g.title)) n = g; }
            return n;
        }
        function cutEp(n) { var w = words(n); EPS.forEach(function (r) { var x = r.exec(w); if (x && x.index > 0) w = w.slice(0, x.index); }); return w; }
        for (i = dirs.length - 1; i >= 0 && !season; i--) if ((m = SEASON.exec(words(dirs[i])))) season = +(m[1] || m[2] || m[3]);
        for (i = 0; i < EPS.length; i++) if ((m = EPS[i].exec(s))) {
            t = show(s.slice(0, m.index));
            var last = +m[3] || 0, ep = +m[2];
            return { show: t.title, year: t.year, season: +m[1], episode: ep, last: last > ep && last - ep < 6 ? last : ep };
        }
        // "[Group] Show - 05 [1080p]", or "Show - 05" in a season's folder
        if ((m = /^\[[^\]]+\]\s*(.+?)\s+-\s+(\d{1,4})(?:v\d)?(?=$|\s|\[|\()/.exec(s) || ((season || pack) && /^(.+?)\s+-\s+(\d{1,3})(?:v\d)?(?=$|\s|\[|\()/.exec(s)))) {
            var sn = SEASON.exec(" " + m[1]);
            t = show(sn ? (" " + m[1]).slice(0, sn.index + 1) : m[1]);
            return { show: t.title, year: t.year, season: sn ? +(sn[1] || sn[2] || sn[3]) : season || 1, episode: +m[2], last: +m[2] };
        }
        // a daily show, by its date
        if ((m = /^(.+?)[\s-]+((?:19|20)\d{2})[\s.-](0[1-9]|1[0-2])[\s.-](0[1-9]|[12]\d|3[01])(?=$|\s)/.exec(s))) { t = show(m[1]); return { show: t.title, year: 0, season: +m[2], episode: +m[3] * 100 + +m[4], last: +m[3] * 100 + +m[4] }; }
        // (without a season, a name with a year is a movie: "Star Wars Episode 1 (1999)")
        if ((m = ONLY_EP.exec(s)) && (season || pack || (m.index > 0 && !titleOf(file).year))) { t = show(m.index > 0 ? s.slice(0, m.index) : ""); if (t.title) return { show: t.title, year: t.year, season: season || 1, episode: +m[1], last: +m[1] }; }
        // "01 - Pilot" in a season's folder
        if (season && (m = /^(\d{1,3})(?=$|[\s.-])/.exec(s))) { t = show(""); if (t.title) return { show: t.title, year: t.year, season: season, episode: +m[1], last: +m[1] }; }
        t = titleOf(file);
        // the folder says more: a year the file has not, or the file's name is no title ("abc-1080p", "movie")
        for (i = dirs.length - 1; i >= 0; i--) {
            var g = titleOf(dirs[i]);
            if (!g.title || SEVERAL.test(words(dirs[i])) || !(alone || i > 0)) continue;
            if (!t.title || (g.year && !t.year)) { t = g; break; }
        }
        return { title: t.title || trimTitle(s) || file, year: t.year };
    }
    /* A torrent's videos to show: no sample, no trailer, no extra, no advertisement of the group that made it */
    var EXTRA_DIR = /(?:^|\/)(?:samples?|trailers?|extras?|featurettes?|bonus(?:es)?|behind the scenes|deleted scenes|interviews?|promos?|proof|screens?|nc(?:op|ed)s?)(?:\/|$)/i;
    var EXTRA = /(?:[\s.\-_\[(](?:trailer|teaser|featurette|deleted ?scenes?|behind ?the ?scenes|making ?of|nc(?:op|ed)\d*|creditless (?:op|ed)[^/]*)[\])]?\d*|^(?:trailer|teaser|featurette|rarbg(?:\.com|\.to)?|etrg|yts?(?:\.\w+)?))$/i;
    function videos(files) {
        var l = files.filter(function (f) { return VIDEO.test(f[1]); }), big = l.reduce(function (n, f) { return Math.max(n, f[2]); }, 0);
        return l.filter(function (f) {
            var parts = f[1].split("/"), name = parts.pop().replace(VIDEO, ""), dir = parts.slice(1).join("/"), size = f[2];
            if (EXTRA_DIR.test(dir) || EXTRA.test(name) || (parts.length === 1 && EXTRA_DIR.test(parts[0]))) return false;
            if (/(?:^|[\s.\-_\[(])sample(?=$|[\s.\-_\])\d])/i.test(name) && (size < 4e8 || l.length > 1)) return false;
            // a small clip beside the movie (an episode is never one)
            return !(size && size < 1e8 && size < big / 12 && !EPS.some(function (r) { return r.test(words(name)); }));
        }).map(function (f) { return [f[0], f[1], f[2]]; });
    }

    /* ---------- the catalog ---------- */
    var LANGS = [["MULTI", /\bmulti\b/i], ["VOSTFR", /\bvostfr\b/i], ["VF", /\b(vff?|vfq|vfi|truefrench|french)\b/i]];
    function tags(t) {
        var q = /\b(2160p|4k|uhd)\b/i.test(t) ? "4K" : /\b(1080[pi]|fhd)\b/i.test(t) ? "FHD" : /\b720p\b/i.test(t) ? "HD" : "", l = LANGS.filter(function (x) { return x[1].test(t); }).map(function (x) { return x[0]; });
        return [q].concat(TV.formatsOf ? TV.formatsOf(t) : [], l.slice(0, 1)).filter(Boolean);
    }
    function showKey(title) { return print((TV.smart ? TV.smart.fold(title) : title.toLowerCase()).replace(/[\s'’:.,!?&\-]+/g, "")); }
    function address(src, tid, fid) { return "media:" + src.id + ":db:" + encodeURIComponent(tid) + ":" + encodeURIComponent(fid); }
    /* The index as movies and series. A few torrents at a time, the screen answering in between. */
    function build(src, x, out) {
        var shows = {}, list = x.t || [], i = 0, M = src.id + ":cloud", S = src.id + ":cloudtv";
        function show(title, year, added) {
            var k = showKey(title), s = shows[k];
            if (!s) { s = shows[k] = { src: src.id, id: src.id + "|s" + k, seriesId: k, kind: "series", name: title, title: title, year: 0, poster: "", cat: S, rating: 0, added: 0, _y: {} }; out.series.items.push(s); }
            if (year) s._y[year] = 1;
            s.added = Math.max(s.added, added);
        }
        function one(t) {
            var fs = t[4], p;
            if (!fs) { p = packOf(t[1]); if (p) show(p.title, p.year, t[3]); return; }
            fs.forEach(function (f) {
                var r = read(f[1], t[0] === "i" ? "" : t[1], fs.length === 1);
                if (r.show) { show(r.show, r.year, t[3]); return; }
                var g = tags(words(f[1]) + " " + words(t[1])), cd = /\b(?:cd|dis[ck]|part)[ .-]?([1-4])$/i.exec(words(base(f[1]).replace(VIDEO, "")));
                if (cd && fs.length > 1) g.push("CD " + cd[1]);
                out.movies.items.push({ src: src.id, id: src.id + "|m" + t[0] + "_" + f[0], sid: "", kind: "movie", name: r.title + (r.year ? " (" + r.year + ")" : "") + (g.length ? " [" + g.join(" ") + "]" : ""), title: r.title, year: r.year,
                    poster: "", cat: M, rating: 0, added: t[3], ext: (/\.(\w+)$/.exec(f[1]) || [])[1] || "", url: address(src, t[0], f[0]) });
            });
        }
        return new Promise(function (done) {
            (function some() {
                var t0 = Date.now();
                while (i < list.length && Date.now() - t0 < 20) one(list[i++]);
                if (i < list.length) { setTimeout(some, 0); return; }
                // a show's year only when its files agree (a season's own year is not the show's)
                out.series.items.forEach(function (s) { var y = Object.keys(s._y); if (y.length === 1) { s.year = +y[0]; s.name = s.title + " (" + y[0] + ")"; } delete s._y; });
                [["movies", M], ["series", S]].forEach(function (k) {
                    out[k[0]].items.sort(function (a, b) { return b.added - a.added; });
                    out[k[0]].cats = out[k[0]].items.length ? [{ id: k[1], name: "My Cloud", raw: "My Cloud", tag: "", lang: "", adult: false, kind: k[0], count: 0 }] : [];
                });
                done(out);
            })();
        });
    }
    /* js/data.js: the source's catalog. The files' lists already known are kept (a torrent never changes) */
    var lastLoad = {}, NOW_MAX = 120;
    function load(src, progress, out) {
        out.type = "debrid";
        if (progress) progress(T("Reading your cloud…"));
        return who(src).then(function (acc) {
            out.account = acc;
            if (src.noCloud) return out;
            return Promise.all([LIST[src.svc](src), index(src.id)]).then(function (r) {
                var list = r[0], old = {};
                ((r[1] && r[1].t) || []).forEach(function (t) { if (t[4]) old[t[0]] = t[4]; });
                list.forEach(function (t) { if (!t[4] && old[t[0]]) t[4] = old[t[0]]; });
                var x = { v: 1, at: Date.now(), t: list }, left = unknown(list);
                lastLoad[src.id] = Date.now();
                // the newest ones now, the rest behind
                return learn(src, left.slice(0, src.svc === "alldebrid" ? 400 : NOW_MAX)).then(null, function (e) { TV.log("debrid: files of " + nameOf(src) + ": " + e.message); }).then(function () {
                    has[src.id] = {};
                    return Promise.all([keepIndex(src.id, x), build(src, x, out)]);
                }).then(function () {
                    TV.log("debrid: " + nameOf(src) + ": " + list.length + " torrents, " + out.movies.items.length + " movies, " + out.series.items.length + " series" + (unknown(list).length ? ", " + unknown(list).length + " to read" : ""));
                    if (unknown(list).length) behind(src.id);
                    watch();
                    return out;
                });
            });
        });
    }
    // the torrents whose files must be read to know what they are (a season's wait for its page), the newest first
    function unknown(list) { return list.filter(function (t) { return !t[4] && !packOf(t[1]); }).sort(function (a, b) { return b[3] - a[3]; }); }
    var busy = {};
    function behind(id) {
        if (busy[id]) return;
        busy[id] = true;
        var n = 0;
        (function more() {
            setTimeout(function () {
                var src = byId(id);
                if (!src || src.off || src.noCloud) { delete busy[id]; return; }
                index(id).then(function (x) {
                    var left = x ? unknown(x.t) : [];
                    if (!left.length) { delete busy[id]; if (n) again(id); return; }
                    // 40 files' lists every 16 seconds: well under what Real-Debrid allows (250 requests a minute)
                    return learn(src, left.slice(0, src.svc === "alldebrid" ? 400 : 40)).then(function () { n++; if (n % 5 === 0 || left.length <= 40) keepIndex(id, x); more(); });
                }).then(null, function (e) { TV.log("debrid: files of " + nameOf(src) + ", later: " + e.message); delete busy[id]; });
            }, 16000);
        })();
    }
    function again(id) { var s = byId(id); lastLoad[id] = Date.now(); return s && !s.off && TV.data.refresh ? TV.data.refresh([s]) : Promise.resolve(); }
    /* A series' page: its episodes. The seasons not read yet are, now. */
    function seriesInfo(src, item) {
        return index(src.id).then(function (x) {
            var key = item.seriesId, mine = ((x && x.t) || []).filter(function (t) {
                if (!t[4]) { var p = packOf(t[1]); return !!p && showKey(p.title) === key; }
                return t[4].some(function (f) { var r = read(f[1], t[0] === "i" ? "" : t[1], t[4].length === 1); return r.show && showKey(r.show) === key; });
            }), left = mine.filter(function (t) { return !t[4]; });
            return learn(src, left).then(function () { if (left.length) keepIndex(src.id, x); }, function (e) { if (left.length === mine.length) throw e; TV.log("debrid: a season of " + item.title + ": " + e.message); }).then(function () { return { seasons: episodes(src, key, mine), info: {} }; });
        });
    }
    // the best copy of each episode: your languages, then the picture
    function episodes(src, key, list) {
        var by = {}, out = {};
        list.forEach(function (t) {
            (t[4] || []).forEach(function (f) {
                var r = read(f[1], t[0] === "i" ? "" : t[1], t[4].length === 1);
                if (!r.show || showKey(r.show) !== key) return;
                var text = words(f[1]) + " " + words(t[1]), n = (TV.stremio && TV.stremio.langScore ? TV.stremio.langScore(text) : 0) + (/1080/.test(text) ? 15 : /2160p|4k/i.test(text) ? 11 : /720p/i.test(text) ? 8 : 4) + (TV.formatBonus ? TV.formatBonus(text) : 0) + (TV.codecBonus ? TV.codecBonus(text) : 0);
                for (var e = r.episode; e <= r.last; e++) {
                    var k = r.season + "x" + e;
                    if (by[k] && by[k].n >= n) continue;
                    by[k] = { n: n, e: { id: t[0] + ":" + f[0] + (e > r.episode ? ":" + e : ""), season: r.season, episode: e, title: "", url: address(src, t[0], f[0]), image: "", plot: "", dur: 0 } };
                }
            });
        });
        Object.keys(by).forEach(function (k) { var e = by[k].e; (out[e.season] = out[e.season] || []).push(e); });
        Object.keys(out).forEach(function (s) { out[s].sort(function (a, b) { return a.episode - b.episode; }); });
        return out;
    }
    // js/library.js: its tab opens: read again when it is a few minutes old
    function fresh(id) { var s = byId(id); if (s && !s.off && !s.noCloud && Date.now() - (lastLoad[id] || 0) > 5 * 60000 && Date.now() - (s.at || 0) > 5 * 60000) again(id); }

    /* ---------- magnet links ---------- */
    // a magnet link, or a torrent's number alone: { hash, magnet, name }, else null
    function magnetOf(text) {
        text = String(text || "").trim();
        var m = /magnet:\?[^\s"'<>]+/i.exec(text), h = m ? /xt=urn:btih:([0-9a-f]{40}|[a-z2-7]{32})(?![0-9a-z])/i.exec(m[0]) : /^([0-9a-f]{40})$/i.exec(text);
        if (!h) return null;
        var hex = h[1].toLowerCase(), dn = m && /[?&]dn=([^&]+)/i.exec(m[0]), name = "";
        if (hex.length === 32) hex = hex.split("").map(function (c) { var n = "abcdefghijklmnopqrstuvwxyz234567".indexOf(c); return ("0000" + n.toString(2)).slice(-5); }).join("").replace(/[01]{4}/g, function (b) { return parseInt(b, 2).toString(16); });
        try { name = dn ? decodeURIComponent(dn[1].replace(/\+/g, " ")) : ""; } catch (e) {}
        return { hash: hex, magnet: m ? m[0].slice(0, 6000) : "magnet:?xt=urn:btih:" + hex, name: name };
    }
    function waiting() { var l = TV.load("dbWait", []); return Array.isArray(l) ? l : []; }
    function addMagnet(text, d) {
        var m = magnetOf(text);
        d = d || active()[0];
        if (!m) return Promise.reject(clear(T("This is not a magnet link.")));
        if (!d) return Promise.reject(clear(T("Add a debrid service first: Settings › Add a Playlist › Debrid Service.")));
        var fd;
        if (d.svc === "torbox") { fd = new FormData(); fd.append("magnet", m.magnet); fd.append("allow_zip", "false"); }
        return (d.svc === "torbox" ? req(d, "POST", "/torrents/createtorrent", { data: fd }).then(function (j) { return j.data && (j.data.torrent_id || j.data.id); })
            : d.svc === "realdebrid" ? req(d, "POST", "/torrents/addMagnet", { form: { magnet: m.magnet } }).then(function (j) { return j.id; })
            : d.svc === "alldebrid" ? req(d, "POST", "/v4/magnet/upload", { form: { "magnets[]": m.magnet } }).then(function (j) { var g = magnetsOf(j)[0]; if (g && g.error) throw clear("AllDebrid: " + (g.error.message || g.error.code || "error")); if (g && g.name) m.name = m.name || g.name; return g && g.id; })
            : req(d, "POST", "/transfer/create", { form: { src: m.magnet } }).then(function (j) { if (j.name) m.name = m.name || j.name; return j.id; })).then(function (id) {
            if (!id) throw clear(T("{name} did not take this magnet link.", { name: nameOf(d) }));
            var w = { s: d.id, id: String(id), h: m.hash, n: String(m.name || "").slice(0, 160), at: Date.now(), p: 0 };
            TV.save("dbWait", waiting().filter(function (x) { return x.h !== m.hash; }).concat([w]).slice(-20));
            TV.log("debrid: a magnet link given to " + nameOf(d));
            watch(4000);
            return w;
        });
    }
    // how far one is: { done, p (%), n (its name), gone }
    function progress(d, w) {
        if (d.svc === "torbox") return req(d, "GET", "/torrents/mylist?id=" + encodeURIComponent(w.id) + "&bypass_cache=true").then(function (j) { var t = j.data || {}; return { done: !!(t.download_finished || t.download_present), p: (+t.progress || 0) * 100, n: t.name }; });
        if (d.svc === "alldebrid") return req(d, "POST", "/v4.1/magnet/status", { form: { id: w.id } }).then(function (j) { var x = magnetsOf(j)[0]; return !x || x.statusCode > 4 ? { gone: true } : { done: x.statusCode === 4, p: x.size ? (x.downloaded || 0) / x.size * 100 : 0, n: x.filename }; });
        if (d.svc === "premiumize") return req(d, "GET", "/transfer/list").then(function (j) { var x = (j.transfers || []).filter(function (t) { return String(t.id) === w.id; })[0]; return !x || /error|banned|deleted|timeout/.test(x.status) ? { gone: true } : { done: /finished|seeding/.test(x.status), p: (+x.progress || 0) * 100, n: x.name }; });
        return req(d, "GET", "/torrents/info/" + encodeURIComponent(w.id)).then(function (t) {
            if (/error|dead|virus/.test(t.status || "")) return { gone: true };
            var out = { done: t.status === "downloaded", p: +t.progress || 0, n: t.status === "magnet_conversion" ? "" : t.filename };
            if (t.status !== "waiting_files_selection") return out;
            // Real-Debrid waits for the files to take: its videos (all of it when it finds none)
            var v = videos((t.files || []).map(function (f) { return [f.id, String(f.path || "").replace(/^\/+/, ""), +f.bytes || 0]; })).map(function (f) { return f[0]; });
            return req(d, "POST", "/torrents/selectFiles/" + encodeURIComponent(w.id), { form: { files: v.length ? v.join(",") : "all" } }).then(function () { return out; });
        });
    }
    /* The magnets on their way, looked at until they are there: often at first (most are ready at once), then each minute */
    var watchTimer = null, looks = 0;
    function watch(soon) {
        if (watchTimer) { if (!soon) return; clearTimeout(watchTimer); looks = 0; }
        if (!waiting().length) { watchTimer = null; return; }
        watchTimer = setTimeout(function () {
            var l = waiting(), done = {}, any = false;
            Promise.all(l.map(function (w) {
                var d = byId(w.s);
                if (!d || Date.now() - w.at > 3 * DAY) { w.out = true; return null; }
                return progress(d, w).then(function (r) {
                    if (r.n) w.n = String(r.n).slice(0, 160);
                    if (r.gone) { w.out = true; TV.toast(T("{name} could not get “{title}”.", { name: nameOf(d), title: shortName(w.n) }), true); }
                    else if (r.done) { w.out = true; done[w.s] = (done[w.s] || []).concat([w]); }
                    else w.p = Math.max(0, Math.min(99, Math.round(r.p || 0)));
                    any = true;
                }, function (e) { if (e.status === 404) w.out = true; });
            })).then(function () {
                var added = waiting().filter(function (w) { return !l.some(function (x) { return x.h === w.h; }); });
                TV.save("dbWait", l.filter(function (w) { return !w.out; }).concat(added));
                Object.keys(done).forEach(function (id) {
                    var s = byId(id), t = shortName(done[id][0].n);
                    again(id).then(function () { TV.toast(s && s.noCloud ? T("“{name}” is ready", { name: t }) : T("“{name}” is ready in My Cloud", { name: t }), true); if (kit) kit.redraw(); });
                });
                if (any && kit) kit.redraw();
                watchTimer = null; looks++;
                watch();
            });
        }, soon || (looks < 10 ? 6000 : 60000));
    }
    function shortName(n) { var r = n ? read(n, "", true) : null; return !r ? T("Your torrent") : r.show ? r.show + " S" + ("0" + r.season).slice(-2) + "E" + ("0" + r.episode).slice(-2) : r.title; }
    setTimeout(function () { if (waiting().length && all().length) watch(); }, 25000);

    /* ---------- its pages in Settings (js/settings.js) ----------
       kit: { push, pop, replaceTop, edit(row, o), redraw (when one of these pages is shown), code(o), phone(o), load(source,
       done), show(id), open(address), openable } */
    var kit = null;
    function mark(p) { p._db = true; return p; }
    function services() {
        return ORDER.map(function (k) {
            var s = all().filter(function (x) { return x.svc === k; })[0];
            return { label: SVC[k].name, icon: "cloud", acc: "chevron", value: s ? T("Added") : "", desc: hasCode(k) ? T("With a code: nothing to type.") : T("With your key, from {site}.", { site: SVC[k].site }), run: function () { if (s) kit.push(page(s.id)); else kit.push(signIn(k)); } };
        });
    }
    function addPage() { return mark({ title: T("Debrid Service"), icon: "cloud", desc: T("Your addons' torrents play as direct links, and what your account holds becomes your library."), rows: services(), rebuild: addPage }); }
    // your services, from your addons' page: the ones there, and another one
    function listPage() {
        var l = active().concat(all().filter(function (s) { return active().indexOf(s) < 0; }));
        return mark({ title: T("Debrid Service"), icon: "cloud", desc: T("Your addons' torrents play as direct links, and what your account holds becomes your library."), rebuild: listPage, rows: l.map(function (s) {
            return { label: s.name, icon: "cloud", acc: "chevron", value: s.error ? T("Error") : s.off ? T("Off") : leftText(s.account), desc: s.error || "", run: function () { kit.push(page(s.id)); } };
        }).concat(l.length < ORDER.length ? [{ label: T("Add a Service"), icon: "plus", acc: "chevron", run: function () { kit.push(addPage()); } }] : []) });
    }
    function here() { return TV.PHONE || TV.DESKTOP || TV.WEB; }
    function signIn(svc) {
        if (!hasCode(svc)) return keyPage(svc);
        var n = { name: SVC[svc].name }, site = svc === "alldebrid" ? "alldebrid.com/pin" : svc === "torbox" ? "torbox.app" : SVC[svc].host.replace(/^https?:\/\/(www\.)?/, "");
        return kit.code({ title: SVC[svc].name, log: "debrid", start: function () { return code(svc); },
            one: here() ? T("Open {name}'s page (the button below) and sign in.", n) : T("Scan the code with your phone and sign in to {name}.", n), scan: T("On your phone or computer, go to {site}.", { site: site }),
            two: T("If the page asks for a code, type this one, then allow APL TV."), three: T("This screen signs in by itself."), open: T("Open the Page"),
            other: { label: T("Use a Key Instead"), run: function () { kit.replaceTop(keyPage(svc)); } },
            linked: function () { return ""; }, taken: function (cred) { return take(svc, cred); }, failed: function (e) { return T("{name} does not answer right now ({e}).", { name: n.name, e: e.message }); } });
    }
    function take(svc, cred) { return connect(svc, cred).then(function (s) { kit.load(s, function () { TV.toast(T("“{name}” is ready", { name: s.name })); kit.show(s.id); }); return true; }); }
    function typed(svc, v) {
        v = String(v || "").replace(/\s+/g, "");
        if (!v) return Promise.resolve(false);
        TV.toast(T("Checking your key…"));
        return take(svc, { key: v }).then(null, function (e) { TV.toast(e.auth ? T("{name} did not accept this key.", { name: SVC[svc].name }) : e.message, true); return false; });
    }
    function keyPage(svc) {
        var S = SVC[svc], rows = [];
        if (!here()) rows.push({ label: T("From Your Phone"), icon: "phone", acc: "chevron", desc: T("Paste it, no typing"), run: function () {
            kit.push(kit.phone({ title: T("Your {name} Key", { name: S.name }), step: T("Choose M3U, paste your {name} key in the address field, then tap Send to the screen.", { name: S.name }), take: function (v) { return typed(svc, v); } })); } });
        else if (kit.openable()) rows.push({ label: T("Open the Page"), icon: "link", acc: "chevron", desc: S.site, run: function () { kit.open("https://" + S.site); } });
        rows.push({ label: here() ? T("Paste Your Key") : T("With the Remote"), icon: "keyboard", acc: "chevron", desc: here() ? "" : T("A key is long: your phone is easier."), run: function (row) { kit.edit(row, { value: "", secret: true, onDone: function (v) { typed(svc, v); } }); } });
        return mark({ title: S.name, icon: "cloud", desc: T("Your key is on {site}, once you are signed in there. It goes only to {name}.", { site: S.site, name: S.name }), rows: rows });
    }
    function page(id) {
        var s = byId(id), l = active(), rows = [], D = TV.data;
        if (!s) return listPage();
        var ends = s.account && s.account.exp ? new Date(s.account.exp).toLocaleDateString(TV.locale, { day: "numeric", month: "long", year: "numeric" }) : "";
        rows.push({ label: T("Subscription"), value: s.error ? T("Error") : leftText(s.account), icon: "calendar", desc: s.error || (!ends ? T("{name} gives direct links to its subscribers only.", { name: s.name }) : daysLeft(s.account.exp) < 1 ? T("Ended {d}", { d: ends }) : T("Until {d}", { d: ends })), run: function () { recheck(s); } });
        rows.push({ label: T("My Cloud"), value: s.off || s.noCloud ? T("Off") : cloudCount(s), icon: "film", acc: "chevron", desc: T("The movies and series in your account, as a library of APL TV."), run: function () {
            TV.menu(T("My Cloud"), [{ label: T("Open"), icon: "film", off: s.off || s.noCloud || !hasCloud(s), run: function () { TV.shell.go("m-cloud"); } },
                { label: s.noCloud ? T("Show It in APL TV") : T("Hide It From APL TV"), icon: s.noCloud ? "eye" : "eyeOff", run: function () { D.updateSource(id, { noCloud: !s.noCloud }); kit.load(byId(id), function () { kit.show(id); }); } }]);
        } });
        rows.push({ label: T("Add a Magnet Link"), icon: "plus", acc: "chevron", desc: T("It goes to {name}, then to My Cloud once it is ready.", { name: s.name }), run: function (row) { magnetMenu(row, s); } });
        waiting().filter(function (w) { return w.s === id; }).forEach(function (w) {
            rows.push({ label: shortName(w.n), value: w.p + " %", icon: "download", desc: T("On its way to {name}.", { name: s.name }), run: function () {
                TV.menu(shortName(w.n), [{ label: T("Stop Waiting for It"), icon: "close", run: function () { TV.save("dbWait", waiting().filter(function (x) { return x.h !== w.h; })); kit.redraw(); } }]); } });
        });
        if (l.length > 1) rows.push({ label: T("Tried First"), value: l[0].name, icon: "sort", acc: "chevron", desc: T("One that has the video plays it at once. The others take over in turn."), run: function () {
            TV.menu(T("Tried First"), l.map(function (x) { return { label: x.name, check: x === l[0], focus: x === l[0], run: function () { [x].concat(l.filter(function (y) { return y !== x; })).forEach(function (y, i) { D.updateSource(y.id, { pri: i }); }); changed(); kit.redraw(); } }; }));
        } });
        rows.push({ label: T("Use This Service"), value: s.off ? T("Off") : T("On"), icon: "check", run: function () { D.updateSource(id, { off: !s.off }); changed(); if (s.off) kit.load(byId(id), function () { kit.show(id); }); else { D.rebuild(); kit.redraw(); } } });
        rows.push({ label: T("Check Again"), icon: "refresh", run: function () { recheck(s); } });
        rows.push({ label: T("Sign In Again"), icon: "lock", acc: "chevron", run: function () { kit.push(signIn(s.svc)); } });
        rows.push({ label: T("Remove"), icon: "trash", danger: true, run: function () {
            TV.alert({ title: T("Remove {name}?", { name: s.name }), message: T("Your account and what it holds stay as they are."), buttons: [{ label: T("Cancel") }, { label: T("Remove"), danger: true, run: function () { remove(id); kit.pop(); } }] });
        } });
        return mark({ title: s.name, icon: "cloud", desc: T("Debrid Service"), rows: rows, rebuild: function () { return page(id); } });
    }
    function hasCloud(s) { return !!(s.counts && (s.counts.movies || s.counts.series)); }
    function cloudCount(s) {
        var c = s.counts || {}, m = c.movies || 0, n = c.series || 0;
        return !m && !n ? T("Empty") : [m ? (m === 1 ? T("1 movie") : T("{n} movies", { n: m.toLocaleString(TV.locale) })) : "", n ? (n === 1 ? T("1 series") : T("{n} series", { n: n.toLocaleString(TV.locale) })) : ""].filter(Boolean).join(" · ");
    }
    function recheck(s) { TV.toast(T("Checking…")); lastLoad[s.id] = Date.now(); has = {}; links = {}; TV.data.refresh([s]).then(function () { var n = byId(s.id); TV.toast(n && n.error || T("Up to date")); kit.redraw(); }); }
    function magnetMenu(row, s) {
        function go(v) { if (!String(v || "").trim()) return Promise.resolve(false); return addMagnet(v, s).then(function () { TV.toast(T("Sent to {name}", { name: s.name })); kit.redraw(); return true; }, function (e) { TV.toast(e.message, true); return false; }); }
        function type() { kit.edit(row, { value: "", onDone: go, onCancel: function () { kit.redraw(); } }); }
        if (here()) { type(); return; }
        TV.menu(T("Add a Magnet Link"), [{ label: T("From Your Phone"), icon: "phone", sub: T("Paste it, no typing"), run: function () {
            kit.push(kit.phone({ title: T("Add a Magnet Link"), step: T("Choose M3U, paste the magnet link in the address field, then tap Send to the screen."), take: go })); } }, { label: T("With the Remote"), icon: "keyboard", run: type }]);
    }
    // a magnet link sent from the phone as if it was a playlist: for the first service (js/settings.js drawPhone)
    function fromPhone(text) {
        if (TV.NO_TORRENTS || !magnetOf(text) || !/^\s*magnet:/i.test(text)) return null;
        return addMagnet(text).then(function (w) { TV.toast(T("Sent to {name}", { name: byId(w.s).name })); return w.s; }, function (e) { TV.toast(e.message, true); return ""; });
    }
    function names() { var l = active(); return l.length ? l.map(function (s) { return s.name; }).join(", ") : T("None"); }

    migrate();
    TV.debrid = {
        services: SVC, on: function () { return active().length > 0; }, list: active, names: names, check: check, ready: ready, tag: tag, link: link,
        load: load, seriesInfo: seriesInfo, resolve: resolve, info: function () { return null; }, fresh: fresh, hasCloud: hasCloud,
        add: addMagnet, fromPhone: fromPhone,
        // (3.1) js/folders.js: what the names of the files say
        names: { words: words, titleOf: titleOf, trimTitle: trimTitle, tags: tags, showKey: showKey, EPS: EPS, ONLY_EP: ONLY_EP, SEASON: SEASON, SEVERAL: SEVERAL, HARD: HARD, EXTRA: EXTRA, EXTRA_DIR: EXTRA_DIR },
        kit: function (k) { kit = k; }, addPage: addPage, listPage: listPage, page: page,
        x: { migrate: migrate, read: read, videos: videos, packOf: packOf, titleOf: titleOf, build: build, episodes: episodes, linkOrder: linkOrder, daysLeft: daysLeft, leftText: leftText, magnetOf: magnetOf, connect: connect, remove: remove, who: who, code: code, waiting: waiting, open: OPEN, changed: changed, showKey: showKey }       // tools/debrid-check.js
    };
})(window);

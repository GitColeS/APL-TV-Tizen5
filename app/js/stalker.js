/* ============================================================
   stalker.js: Stalker portals (Ministra, the middleware of MAG boxes).
   Some providers give a portal address and a MAC address instead of an
   M3U link or an Xtream login. APL TV then talks to the portal the way a
   MAG box does:
   - handshake (a token), then the box's profile;
   - live channels and their genres, movies and their categories, series
     with their seasons and episodes;
   - at play time, a link asked for each channel or movie (create_link):
     the portal's links last a short time only.
   A portal wants a Cookie with the MAC and a MAG User-Agent, which a TV's
   browser refuses to send: every request goes through APL TV's helper
   (/sget). The helper installed before 1.0.7 does not know it: APL TV then
   says to install the new version once.
   Channels, movies and episodes carry a "stalker:" address that the player
   turns into the real link (js/player.js).
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, S = TV.smart;
    var UA = "Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3";
    /* (2.0, #82) The MAG box the portal is told it talks to: a MAG250 unless another is chosen (Settings > the playlist >
       Box Model), as some portals only let in the model the provider registered. The boxes after the MAG250 give their
       newer browser's name, as OTT Navigator does. */
    var MODELS = ["MAG250", "MAG254", "MAG256", "MAG270", "MAG322", "MAG324", "MAG349", "MAG351", "MAG420", "MAG424", "MAG520", "MAG524"];
    var UA_NEW = "Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 4 rev: 2721 Mobile Safari/533.3";
    function modelOf(src) { var m = String(src && src.stb || "").toUpperCase(); return MODELS.indexOf(m) >= 0 ? m : "MAG250"; }
    function uaOf(src) { return modelOf(src) === "MAG250" ? UA : UA_NEW; }
    var sessions = {};            // source id -> { api, token, at }
    var logins = {};              // source id -> the connection being made (one at a time: a new token can end the others)
    // 200,000 movies and as many series (#30, #84: a portal of 200,000 titles); 40,000 on a device with little memory.
    // (2.0, #84) A category was cut at 60 pages (840 titles: "English Movies" showed 840 of its 36,000): 3,000 now, the
    // pages left asked across the categories in turn (every category's 2nd page, then every 3rd...), not one after another
    var MAX_PAGES = 3000, JOBS = 8, MAX_ITEMS = 200000;
    /* (2.4.8, #84) With little memory it stopped at 40,000 movies and 40,000 series, from when a title weighed five times
       more (js/titles.js) and a catalog had to be in memory whole (js/data.js capItems): a portal of 200,000 titles showed
       a part of them. It stops now only when the page's memory is really full. */
    function memoryFull() { var m = window.performance && performance.memory; return !!(TV.SMALL && m && m.usedJSHeapSize > 220 * 1048576); }

    /* "00:1a:79:12:34:56", "001A79123456" -> "00:1A:79:12:34:56" */
    function normMac(m) {
        var h = String(m || "").replace(/[^0-9a-f]/gi, "").toUpperCase();
        if (h.length !== 12) return "";
        return h.match(/../g).join(":");
    }
    /* What people paste: http://host:port/c/, http://host/stalker_portal/c/, http://host:port/portal.php… */
    function normPortal(p) {
        p = String(p || "").trim();
        if (p && !/^https?:\/\//i.test(p)) p = "http://" + p;
        return p.replace(/[?#].*$/, "").replace(/\/+$/, "");
    }
    function apiCandidates(portal) {
        var base = normPortal(portal), out = [];
        if (/\.php$/i.test(base)) out.push(base);
        base = base.replace(/\/(c|portal\.php|server\/load\.php)$/i, "").replace(/\/c$/i, "");
        var root = base.replace(/\/stalker_portal(\/.*)?$/i, "");
        if (/stalker_portal/i.test(base)) out.push(root + "/stalker_portal/server/load.php");
        out.push(root + "/portal.php", root + "/server/load.php", root + "/stalker_portal/server/load.php");
        // a portal pasted with a folder of its own (http://host/mag/c/): the host's own paths after (issue #19)
        var host = (/^(https?:\/\/[^\/]+)/i.exec(base) || [])[1];
        if (host && host !== root) out.push(host + "/portal.php", host + "/server/load.php", host + "/stalker_portal/server/load.php");
        return out.filter(function (u, i) { return out.indexOf(u) === i; });
    }
    function headers(src, token) {
        var tz = "Europe/Paris";
        try { tz = (TV.clock && TV.clock.zone()) || Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) {}
        var root = normPortal(src.portal).replace(/\/(c|portal\.php|server\/load\.php|stalker_portal.*)$/i, "");
        var h = { "User-Agent": uaOf(src), "X-User-Agent": "Model: " + modelOf(src) + "; Link: WiFi", "Referer": root + "/c/",
                  "Cookie": "mac=" + encodeURIComponent(normMac(src.mac)) + "; stb_lang=en; timezone=" + encodeURIComponent(tz) };
        if (token) h.Authorization = "Bearer " + token;
        return h;
    }
    /* A portal that says it gets too many requests (HTTP 429, or 503): its requests wait and go again (3, 6, then
       12 s later), two at a time from then on, the handshake included (#30: a portal answered 429 even to it). Every
       request to a portal goes through its gate: JOBS at a time, fewer once it said so. */
    var gates = {}, BUSY_WAIT = [3000, 6000, 12000];
    function gateOf(src) { return gates[src.id] || (gates[src.id] = { max: JOBS, on: 0, q: [], until: 0 }); }
    function pump(g) { while (g.on < g.max && g.q.length) g.q.shift()(); }
    function gate(src, fn) {
        var g = gateOf(src);
        return new Promise(function (resolve, reject) {
            g.q.push(function () {
                g.on++;
                var wait = g.until - Date.now();
                (wait > 0 ? new Promise(function (r) { setTimeout(r, wait); }) : Promise.resolve()).then(fn).then(
                    function (v) { g.on--; pump(g); resolve(v); }, function (e) { g.on--; pump(g); reject(e); });
            });
            pump(g);
        });
    }
    function busy(e) { return !!e && (e.status === 429 || e.status === 503); }
    /* An error and what it is (refused, notStalker, old, noLink): what to do next is read from that, never from its
       words, which are in the screen's language (2.0: a token the portal forgot was never asked again in French) */
    function err(msg, kind) { var e = new Error(msg); e[kind] = true; return e; }
    function req(src, api, params, token, timeout, tries) {
        tries = tries || 0;
        var url = api + "?" + params + (params.indexOf("JsHttpRequest") < 0 ? "&JsHttpRequest=1-xml" : "");
        return gate(src, function () { return TV.helper.sget(url, headers(src, token), timeout); }).then(function (text) {
            var j = null;
            try { j = JSON.parse(text); } catch (e) { var no = /authoriz|forbidden|access denied/i.test(text); throw no ? err(T("The portal refused this MAC address."), "refused") : err(T("The portal did not answer as a Stalker portal."), "notStalker"); }
            return j && j.js !== undefined ? j.js : j;
        }, function (e) {
            if (e && e.old) throw err(T("Stalker portals need the new install of APL TV: run APL Launcher Setup again (Samsung) or install the latest .ipk (LG) or .apk (Android) once."), "old");
            if (busy(e)) {
                var g = gateOf(src);
                if (tries < BUSY_WAIT.length) {
                    if (g.max > 2) TV.log("stalker: the portal says too many requests (HTTP " + e.status + "): two at a time, and asked again in a few seconds");
                    g.max = Math.min(g.max, 2);
                    g.until = Math.max(g.until, Date.now() + BUSY_WAIT[tries]);
                    return req(src, api, params, token, timeout, tries + 1);
                }
                var b = new Error(T("The portal says it is getting too many requests. Wait a few minutes, then try again.") + " (HTTP " + e.status + ")");
                b.status = e.status; b.busy = true;
                throw b;
            }
            throw e;
        });
    }

    /* ---------- the session ---------- */
    // Of the addresses tried, the error that tells the most: a MAC refused, then a portal that answered, then a 404
    function worth(e) { return !e ? 0 : e.refused ? 3 : e.status === 404 || /\b404\b/.test(e.message || "") ? 1 : 2; }
    /* The session of this portal and MAC address: one changed in Settings needs a new handshake */
    function sameKey(s, src) { return !!s && s.key === normPortal(src.portal) + "|" + normMac(src.mac); }
    function login(src, fresh) {
        var s = sessions[src.id];
        if (s && !fresh && sameKey(s, src) && Date.now() - s.at < 20 * 60000) return Promise.resolve(s);
        /* Eight requests at a time: when the token runs out they all ask again. One handshake for all of them,
           or each new token could end the one just given to the others. */
        if (logins[src.id]) return logins[src.id];
        var p = connect(src, s).then(function (ses) { delete logins[src.id]; return ses; }, function (e) { delete logins[src.id]; throw e; });
        logins[src.id] = p;
        return p;
    }
    function connect(src, s) {
        if (!normMac(src.mac)) return Promise.reject(new Error(T("The MAC address must look like 00:1A:79:12:34:56.")));
        /* (2.0) the address found before, only for the same portal: one typed again in Settings was still asked at its
           old address until APL TV restarted (M8 07/12: 8815 changed to 8816, the catalog came from 8815) */
        var apis = s && s.api && s.portal === normPortal(src.portal) ? [s.api] : apiCandidates(src.portal), lastErr = null;
        return apis.reduce(function (p, api) {
            return p.then(function (done) {
                if (done) return done;
                return req(src, api, "type=stb&action=handshake&token=&prehash=0", null, 20000).then(function (j) {
                    var token = j && j.token;
                    if (!token) throw err(T("The portal did not answer as a Stalker portal."), "notStalker");
                    var prof = "type=stb&action=get_profile&hd=1&ver=" + encodeURIComponent("ImageDescription: 0.2.18-r23-250; PORTAL version: 5.6.1; API Version: JS API version: 343;") +
                               "&num_banks=2&sn=" + encodeURIComponent(src.sn || "") + "&stb_type=" + modelOf(src) + "&client_type=STB&image_version=218&video_out=hdmi&device_id=" + encodeURIComponent(src.id1 || "") +
                               "&device_id2=" + encodeURIComponent(src.id2 || "") + "&signature=&auth_second_step=1&hw_version=1.7-BD-00&not_valid_token=0&timestamp=" + Math.floor(Date.now() / 1000) + "&api_signature=262&prehash=0";
                    return req(src, api, prof, token, 20000).then(function (p) {
                        if (p && (p.status === 1 || p.blocked === "1") && !p.id) throw err(T("The portal refused this MAC address."), "refused");
                        var ses = { api: api, token: token, at: Date.now(), profile: p || {}, key: normPortal(src.portal) + "|" + normMac(src.mac), portal: normPortal(src.portal) };
                        sessions[src.id] = ses;
                        TV.log("stalker: connected (" + api.replace(/^https?:\/\/[^\/]+/, "") + ")");
                        return ses;
                    });
                }).catch(function (e) { if (worth(e) > worth(lastErr)) lastErr = e; if (e && (e.busy || e.old)) throw e; return null; });
            });
        }, Promise.resolve(null)).then(function (ses) {
            if (!ses) throw lastErr || err(T("The portal did not answer as a Stalker portal."), "notStalker");
            return ses;
        });
    }
    /* One request with the session, asked once more when it fails:
       - a token the portal no longer knows: connected again (one handshake for all the requests under way,
         or the token another request just got, see login());
       - the portal's own error or no answer: the same token again. A new handshake there ended the token of
         the other requests under way: 28 errors from a busy portal made 29 handshakes and 182 refused requests. */
    function tokenOk(j) { return !(j === null || j === undefined || j === false || (typeof j === "string" && /auth/i.test(j))); }
    function tokenTrouble(e) { return !e || e.message === "token" || e.refused || e.notStalker || e.status === 401 || e.status === 403; }
    function call(src, params, timeout) {
        return login(src).then(function (s) {
            return req(src, s.api, params, s.token, timeout).then(function (j) {
                if (!tokenOk(j)) throw new Error("token");
                return j;
            }).catch(function (e) {
                if (e && (e.busy || e.old)) throw e;       // a busy portal was already asked again (req)
                var cur = sessions[src.id];
                var next = !tokenTrouble(e) ? s : cur && cur.token !== s.token ? cur : null;
                return (next ? Promise.resolve(next) : login(src, true)).then(function (s2) {
                    return req(src, s2.api, params, s2.token, timeout).then(function (j) { if (!tokenOk(j)) throw new Error("token"); return j; });
                });
            });
        });
    }

    /* ---------- the catalog, in the same shape as an Xtream account's (js/data.js) ---------- */
    function cats(list, srcId, kind, pre) {
        return (Array.isArray(list) ? list : []).filter(function (c) { return c && c.id !== "*" && String(c.id) !== "*"; }).map(function (c) {
            var info = S.category(c.title || c.name || "");
            return { id: srcId + ":" + pre + c.id, name: info.name, raw: info.raw, tag: info.tag, lang: info.lang, adult: info.adult || c.censored == 1, kind: kind, count: 0 };
        });
    }
    function addr(src, kind, cmd, extra) { return "stalker:" + src.id + ":" + kind + ":" + encodeURIComponent(cmd || "") + (extra ? ":" + extra : ""); }
    /* (2.0, #88) A channel's logo given as a file name only ("1234.png"): it is in the portal's logos folder
       (misc/logos/320/, where Ministra keeps them and OTT Navigator looks), not at the portal's root */
    /* (2.1.1, #84) A portal that leaves "logo" empty (none of 10,906 channels had one on an LG, while other players showed
       them): the first other field that holds a picture's address or file name */
    var IMG_RE = /\.(png|jpe?g|webp|gif|svg)(\?|$)/i;
    function imgField(c) {
        for (var k in c) if (c.hasOwnProperty(k) && k !== "logo" && typeof c[k] === "string" && IMG_RE.test(c[k])) return c[k];
        return "";
    }
    function chanLogo(src, u) {
        u = String(u || "").trim();
        if (!u || /^https?:\/\//i.test(u) || u.indexOf("/") >= 0) return img(src, u);
        var portal = normPortal(src.portal), root = portal.replace(/\/(c|portal\.php|server\/load\.php)$/i, "").replace(/\/stalker_portal.*$/i, "");
        return root + (/\/stalker_portal/i.test(portal) || /stalker_portal/i.test(sessions[src.id] && sessions[src.id].api || "") ? "/stalker_portal" : "") + "/misc/logos/320/" + u;
    }
    /* (2.1, #84) The other sizes of a logo in the portal's logos folder, to try when the 320 one does not load (some
       portals keep 240, 160 or 120 only): [] for any other address. For the screens that draw the logos (js/ui.js) */
    var LOGO_DIR = /(\/misc\/logos\/)320(\/[^\/?#]+)$/i;
    function logoAlternatives(u) {
        u = String(u || "");
        if (!LOGO_DIR.test(u)) return [];
        return ["240", "160", "120"].map(function (s) { return u.replace(LOGO_DIR, "$1" + s + "$2"); });
    }
    /* (2.1, #84) what the channels' logos look like, for a report (as the Xtream ones, js/data.js): how many channels
       have one, how many in the portal's logos folder (a file name only), and the first one's kind of address, its
       server left out */
    /* (2.1.2, #84) A portal whose list of all channels has no logo at all (two portals of one user, while OTT Navigator
       showed every logo with them): the channels page by page (get_ordered_list, as OTT Navigator reads a category)
       often have theirs. One page asked first; with logos in it, every page, 3 at a time, while the movies load. The
       logos of the catalog from before are taken first, without asking anything, when they cover nearly all channels */
    /* (2.3.3, #84) also when the list has the logos of only a few channels (20 % on an LG, the others empty): the
       pages asked only when it had none at all, so 80 % of the channels stayed without one. Now: under 90 % */
    function portalLogos(src, chans, old) {
        var own = chans.filter(function (c) { return c.logo; }).length;
        if (!chans.length || own >= chans.length * 0.9) return Promise.resolve();
        var bySid = {}, had = 0;
        ((old && old.live && old.live.chans) || []).forEach(function (c) { if (c.logo && c.sid != null) bySid[c.sid] = c.logo; });
        chans.forEach(function (c) { if (c.logo || bySid[c.sid]) had++; });
        if (had >= chans.length * 0.9) {
            chans.forEach(function (c) { if (!c.logo && bySid[c.sid]) c.logo = bySid[c.sid]; });
            TV.log("stalker logos: " + had + " of " + chans.length + " kept from before");
            return Promise.resolve();
        }
        var params = "type=itv&action=get_ordered_list&genre=*&force_ch_link_check=&fav=0&sortby=number&hd=0", t0 = Date.now(), got = 0;
        function take(j) {
            ((j && j.data) || []).forEach(function (c) { var u = c && c.id != null && (c.logo || imgField(c)); if (u && !bySid[c.id]) { bySid[c.id] = chanLogo(src, u); got++; } });
        }
        bySid = {};
        return page(src, params, 1).then(function (j) {
            take(j);
            if (!got) {
                var d0 = j && j.data && j.data[0];
                TV.log("stalker logos: none page by page either" + (d0 ? " (a channel's fields: " + Object.keys(d0).slice(0, 60).join(",") + ")" : ""));
                return byNumber(src, chans);
            }
            var total = parseInt(j && j.total_items, 10) || chans.length, per = parseInt(j && j.max_page_items, 10) || ((j && j.data) || []).length || 14;
            var list = [];
            for (var n = 2, last = Math.min(1500, Math.ceil(total / Math.max(1, per))); n <= last; n++) list.push(n);
            return eachLimit(list, 3, function (n) { return page(src, params, n).then(take, function () {}); }).then(function () {
                var set = 0;
                chans.forEach(function (c) { if (!c.logo && bySid[c.sid]) { c.logo = bySid[c.sid]; set++; } });
                TV.log("stalker logos: " + set + " of " + chans.length + " channels found page by page (" + (list.length + 1) + " pages, " + Math.round((Date.now() - t0) / 1000) + " s)");
            });
        }, function (e) { TV.log("stalker logos: page by page: " + e.message); });
    }
    /* (2.4.8, #84) The portal says no logo for any channel, and other players show them with it: Ministra names a logo's file
       after the channel's number ("1032.png" in misc/logos/320). Eight channels tried; when most of them have a picture,
       every channel gets its own that way. The report says what came. */
    function byNumber(src, chans) {
        var some = [], step = Math.max(1, Math.floor(chans.length / 8)), i, exts = ["png", "jpg"];
        for (i = 0; i < chans.length && some.length < 8; i += step) if (/^\d+$/.test(String(chans[i].sid))) some.push(chans[i]);
        if (some.length < 4) return;
        function there(u) {
            return new Promise(function (r) {
                var im = new Image(), t = setTimeout(function () { im.src = ""; r(false); }, 8000);
                im.onload = function () { clearTimeout(t); r(im.naturalWidth > 1); };
                im.onerror = function () { clearTimeout(t); r(false); };
                im.src = u;
            });
        }
        return exts.reduce(function (p, ext) {
            return p.then(function (found) {
                if (found) return found;
                return Promise.all(some.map(function (c) { return there(chanLogo(src, c.sid + "." + ext)); })).then(function (l) {
                    var n = l.filter(Boolean).length;
                    TV.log("stalker logos: by the channel's number (." + ext + "): " + n + " of " + some.length);
                    return n * 2 > some.length ? ext : "";
                });
            });
        }, Promise.resolve("")).then(function (ext) { if (ext) chans.forEach(function (c) { if (!c.logo && c.sid != null) c.logo = chanLogo(src, c.sid + "." + ext); }); });
    }
    function logoLine(chans, sample) {
        var withLogo = chans.filter(function (c) { return c.logo; }), inDir = withLogo.filter(function (c) { return LOGO_DIR.test(c.logo); }).length, l0 = withLogo[0] && withLogo[0].logo;
        TV.log("stalker logos: " + withLogo.length + " of " + chans.length + " channels have a logo" + (inDir ? " (" + inDir + " given as a file name, read in the portal's logos folder)" : "") +
               (l0 ? ", like " + String(l0).replace(/^(https?:\/\/)[^\/]+/i, "$1…").replace(/[?#].*$/, "").slice(0, 70) : ""));
        // none: the names of the fields a channel has (no values), to see where such a portal keeps them
        if (!withLogo.length && sample) TV.log("stalker logos: a channel's fields: " + Object.keys(sample).slice(0, 60).join(","));
    }
    function img(src, u) {
        if (!u) return "";
        if (/^https?:\/\//i.test(u)) return u;
        var root = normPortal(src.portal).replace(/\/(c|portal\.php|server\/load\.php)$/i, "").replace(/\/stalker_portal.*$/i, "");
        return root + (u.charAt(0) === "/" ? "" : "/") + u;
    }
    /* A portal gives its lists 14 titles or so per page: a big one is hundreds of requests, JOBS at a time
       over every category (no category waiting for another's last pages; the screen's browser lets 6 go to
       the helper at once). A page that fails is asked once more by call(): a page lost was 14 titles missing
       until the next refresh. */
    function page(src, params, p) { return call(src, params + "&p=" + p, 60000); }
    /* While a video plays, the pages left come one at a time, 1.5 s apart: thousands of requests at once made the portal
       answer 429 to everything, and the video being watched stopped with them (#36) */
    var calm = Promise.resolve();
    function playing() { var c = TV.player && TV.player.current && TV.player.current(); return !!c && !(TV.player.state && /paus/i.test(String(TV.player.state()))); }
    function eachLimit(list, n, fn) {
        var i = 0;
        function next() {
            if (i >= list.length) return Promise.resolve();
            var it = list[i++];
            var go = function () { return Promise.resolve(fn(it)); };
            var turn = playing() ? (calm = calm.then(function () { return new Promise(function (r) { setTimeout(r, 1500); }); }).then(go)) : go();
            return turn.then(next, next);
        }
        var jobs = [];
        for (var k = 0; k < Math.min(n, list.length); k++) jobs.push(next());
        return Promise.all(jobs);
    }
    /* The first page of every category (its newest titles); the pages left come back as a list */
    function firstPages(src, list, paramsOf, add) {
        var rest = [];
        return eachLimit(list, JOBS, function (ct) {
            var params = paramsOf(ct);
            return page(src, params, 1).then(function (j) {
                var d = (j && j.data) || [], total = parseInt(j && j.total_items, 10) || d.length, per = parseInt(j && j.max_page_items, 10) || d.length || 14;
                add(d, ct);
                var count = Math.min(MAX_PAGES, Math.ceil(total / Math.max(1, per)));
                for (var n = 2; n <= count; n++) rest.push({ ct: ct, params: params, p: n });
            }, function (e) { TV.log("stalker: " + ct.name + ": " + e.message); });
        }).then(function () {
            var i = 0; rest.forEach(function (r) { r.i = i++; });
            return rest.sort(function (a, b) { return a.p - b.p || a.i - b.i; });
        });
    }
    /* done(): one page more, for the share loaded so far (Settings shows it, #36) */
    /* (2.1, #84) A big portal refused some pages deep in its lists (57 of them on an LG, 800 titles missing until the next
       full refresh): those are asked again at the end, one at a time, 1.2 s apart; ten refused in a row and it stops */
    function restPages(src, rest, add, full, done) {
        var missed = [];
        return eachLimit(rest, JOBS, function (r) {
            if (full(r)) { if (done) done(); return; }
            return page(src, r.params, r.p).then(function (j) { add((j && j.data) || [], r.ct); }, function (e) {
                if (e && e.refused && missed.length < 500) { missed.push(r); return; }
                TV.log("stalker: " + r.ct.name + " page " + r.p + ": " + e.message);
            }).then(function () { if (done) done(); });
        }).then(function () {
            if (!missed.length) return;
            TV.log("stalker: " + missed.length + " pages refused by the portal, asked again one at a time");
            var came = 0, inRow = 0;
            return missed.reduce(function (p, r) {
                return p.then(function () {
                    if (inRow >= 10 || full(r)) return;
                    return new Promise(function (ok) { setTimeout(ok, 1200); }).then(function () { return page(src, r.params, r.p); })
                        .then(function (j) { inRow = 0; came++; add((j && j.data) || [], r.ct); }, function () { inRow++; });
                });
            }, Promise.resolve()).then(function () { TV.log("stalker: refused pages asked again: " + came + " came" + (came < missed.length ? ", " + (missed.length - came) + " still missing" : "")); });
        });
    }
    /* (2.1.1, #84) The refresh of a big portal: its new titles only. Each category is read from its newest page on
       (sortby=added) until a page brings a title already there, or 25 pages, instead of its thousands of pages again
       (an LG closed 2 minutes into Refresh Now, with the 196,000 titles from before still in memory). known(ct): the ids
       of that category's titles from before; key(m): a title's id as the catalog writes it. */
    function newPages(src, list, paramsOf, add, known, key) {
        var asked = 0, found = 0;
        var seenCats = [];
        return eachLimit(list, JOBS, function (ct) {
            var had = known(ct), params = paramsOf(ct), n = 1, at = null;
            return (function next() {
                return page(src, params, n).then(function (j) {
                    asked++;
                    var d = (j && j.data) || [], fresh = d.filter(function (m) { return m && !had[key(m)]; });
                    var total = parseInt(j && j.total_items, 10) || d.length, per = parseInt(j && j.max_page_items, 10) || d.length || 14;
                    found += fresh.length;
                    // (2.4.8) how many the portal says this category has, for the pages never read (tailPages)
                    if (!at) seenCats.push(at = { ct: ct, params: params, total: total, per: per, fresh: 0 });
                    at.fresh += fresh.length;
                    add(fresh, ct);
                    if (fresh.length < d.length || !d.length || n >= 25 || n >= Math.ceil(total / Math.max(1, per))) return;
                    n++;
                    return next();
                }, function (e) { TV.log("stalker: " + ct.name + " page " + n + ": " + e.message); });
            })();
        }).then(function () { return { pages: asked, found: found, cats: seenCats }; });
    }
    /* (2.4.8, #84) What a catalog from before never got: a loading cut in the middle (APL TV closed, pages refused), or
       stopped at a limit. The categories were read page by page, all together, so each one has its newest titles and lacks
       the rest: its pages go on from there. nIn(ct): how many of its titles are here; whole(ct): how many of them, from
       the newest, without a hole (the old limit went on with the series once the movies were full, and left those out);
       done: the total of a category already read to its end (some titles of a portal never come: not asked again at each
       refresh). */
    function tailPages(seenCats, nIn, whole, done) {
        var rest = [], i = 0;
        seenCats.forEach(function (c) {
            var have = nIn(c.ct) + c.fresh, miss = c.total - have, last = Math.min(MAX_PAGES, Math.ceil(c.total / Math.max(1, c.per)));
            if (miss <= Math.max(c.per, c.total * 0.01) || (done[c.ct.id] && c.total - done[c.ct.id] <= c.fresh + c.per)) return;
            for (var p = Math.max(2, Math.floor((whole(c.ct) + c.fresh) / Math.max(1, c.per)) - JOBS); p <= last; p++) rest.push({ ct: c.ct, params: c.params, p: p, i: i++ });
        });
        return rest.sort(function (a, b) { return a.p - b.p || a.i - b.i; });
    }
    /* The catalog. onFirst(out), when given, is called once the channels and the first page of every category
       are in: the screen can be used while the other pages come (#19: a big portal took minutes).
       liveOnly (2.1, #84): its channels only (out.keptVod: js/data.js keeps the movies and series from before). A big
       portal's movies and series are thousands of pages: read again at each refresh, they took 30 to 60 minutes on an
       LG TV, and APL TV closed in the middle */
    function load(src, progress, base, onFirst, liveOnly, prev, old, searchRequest) {
        // (#179) what this playlist is not asked for: a portal's movies and series are its long part
        var skip = src.skip || {};
        var out = base, vodCats = {}, nM = prev ? count1(prev.movies) : 0, nS = prev ? count1(prev.series) : 0;
        function count1(p) { return p.capped ? p.capped.n : p.items.length; }
        function countIn(p, id) { return p.capped && p.capped.total ? p.capped.total[id] || 0 : p.items.reduce(function (n, x) { return n + (x.cat === id ? 1 : 0); }, 0); }
        // (2.4.8) small as they come (js/titles.js), not once all are there
        var mk = TV.titles ? { m: TV.titles.maker(src.id, "movies").any, s: TV.titles.maker(src.id, "series").any } : { m: function (x) { return x; }, s: function (x) { return x; } };
        var stopped = false, looked = 0;
        function fullM() { return stopped || nM >= MAX_ITEMS || tooMuch(); }
        function fullS() { return stopped || nS >= MAX_ITEMS || tooMuch(); }
        function tooMuch() {
            if (++looked % 64 || !memoryFull()) return false;
            stopped = true;
            TV.log("stalker: this screen's memory is full: stopped at " + nM + " movies and " + nS + " series");
            return true;
        }
        /* prev (2.1.1, #84): the catalog from before, for a refresh of the new titles only (newPages): the ids of its
           titles by category, made once */
        var byCat = null;
        function knownIn() {
            var cs = Array.prototype.slice.call(arguments), had = {};
            if (!byCat) {
                byCat = {};
                [prev.movies.items, prev.series.items].forEach(function (list) {
                    for (var i = 0; i < list.length; i++) { var it = list[i]; (byCat[it.cat] = byCat[it.cat] || []).push(it.id); }
                });
            }
            cs.forEach(function (c) { (byCat[c] || []).forEach(function (id) { had[id] = 1; }); });
            return had;
        }
        out.type = "stalker";
        /* A series filed among the movies (is_series): many portals keep their shows in the video club (#30). It goes to
           Series, in a category of the same name. Its episodes come with it when the portal lists them there, or are
           asked when its page opens (seriesInfo). */
        function addVodSeries(s, ct) {
            if (skip.series || fullS()) return;
            nS++;
            var cid = src.id + ":v" + ct.id.split(":").pop();
            ct.hasSeries = true;                                                 // its pages are still wanted when the movies are full
            if (!vodCats[cid]) { vodCats[cid] = 1; out.series.cats.push({ id: cid, name: ct.name, raw: ct.raw, tag: ct.tag, lang: ct.lang, adult: ct.adult, kind: "series", count: 0 }); }
            var name = s.name || s.o_name || "", t = S.title(name), list = Array.isArray(s.series) ? s.series : [], sn = seasonOf(name);
            out.series.items.push(mk.s({
                id: src.id + "|v" + s.id, src: src.id, seriesId: s.id, kind: "series", name: name, title: t.title !== name ? t.title : undefined,
                year: t.year || parseInt(s.year, 10) || 0, _yp: !t.year || undefined, poster: img(src, s.screenshot_uri || s.cover_big), cat: cid, rating: parseFloat(s.rating_imdb || s.rating_kinopoisk) || 0,
                added: Date.parse(String(s.added || "").replace(" ", "T")) / 1000 || 0,
                eps: list.length ? list.map(function (n) { var e = parseInt(n, 10) || 0; return { id: s.id + "_" + sn + "_" + e, season: sn, episode: e, url: addr(src, "vod", s.cmd, e) }; }) : undefined
            }));
        }
        function addMovies(d, ct) {
            d.forEach(function (m) {
                if (!m || !m.cmd) return;
                if (m.is_series == 1) { addVodSeries(m, ct); return; }
                if (fullM()) return;
                nM++;
                var name = m.name || m.o_name || "", t = S.title(name);
                out.movies.items.push(mk.m({
                    id: src.id + "|m" + m.id, src: src.id, sid: m.id, url: addr(src, "vod", m.cmd) + "::m" + encodeURIComponent(m.id), kind: "movie", name: name, title: t.title !== name ? t.title : undefined,
                    year: t.year || parseInt(m.year, 10) || 0, _yp: !t.year || undefined, poster: img(src, m.screenshot_uri || m.cover_big), cat: ct.id, rating: parseFloat(m.rating_imdb || m.rating_kinopoisk) || 0,
                    added: Date.parse(String(m.added || "").replace(" ", "T")) / 1000 || 0, ext: "mp4"
                }));
            });
            progress(T("Loading movies…") + " " + nM);
        }
        function addSeries(d, ct) {
            d.forEach(function (s) {
                if (!s || fullS()) return;
                nS++;
                var name = s.name || s.o_name || "", t = S.title(name);
                out.series.items.push(mk.s({
                    id: src.id + "|s" + s.id, src: src.id, seriesId: s.id, kind: "series", name: name, title: t.title !== name ? t.title : undefined,
                    year: t.year || parseInt(s.year, 10) || 0, _yp: !t.year || undefined, poster: img(src, s.screenshot_uri || s.cover_big), cat: ct.id, rating: parseFloat(s.rating_imdb) || 0,
                    added: Date.parse(String(s.added || "").replace(" ", "T")) / 1000 || 0
                }));
            });
            progress(T("Loading series…") + " " + nS);
        }
        function movieParams(ct) { return "type=vod&action=get_ordered_list&category=" + encodeURIComponent(ct.id.split(":").pop()) + "&genre=*&sortby=added&fav=0"; }
        function seriesParams(ct) { return "type=series&action=get_ordered_list&category=" + encodeURIComponent(ct.id.split(":").pop().replace(/^s/, "")) + "&genre=*&sortby=added&fav=0"; }
        if (searchRequest) {
            var typ = searchRequest.kind === "movies" ? "vod" : "series";
            var params = "type=" + typ + "&action=get_ordered_list&category=*&genre=*&fav=0&search=" + encodeURIComponent(searchRequest.query) + "&p=" + searchRequest.page;
            // Some portals answer a search with null even while the current session works.
            // Do not invalidate playback sessions by repeatedly handshaking for searches.
            return login(src).then(function (session) {
                return req(src, session.api, params, session.token, 12000);
            }).then(function (j) {
                var rows = Array.isArray(j) ? j : j && j.data;
                if (!Array.isArray(rows)) throw new Error("Portal returned no search list (" + typ + ")");
                var categories = TV.data.catalogOf(src.id)[searchRequest.kind].cats, byId = {}, restricted = false, hiddenIds = {}, hidden = 0;
                var words = S.fold(searchRequest.query).split(/\s+/).filter(Boolean), matched = 0;
                categories.forEach(function (c) {
                    if (c.fromVod) return;
                    var blockedAdult = c.adult && !TV.pref("showAdult");
                    var hiddenCategory = !!c.off || TV.data.catNameHidden(c.name);
                    if (hiddenCategory || blockedAdult) restricted = true;
                    if (c.off && !blockedAdult) hiddenIds[c.id] = true;
                    if (!blockedAdult && (searchRequest.hiddenOnly ? !!c.off : !hiddenCategory)) byId[c.id] = c;
                });
                rows.forEach(function (r) {
                    if (!r) return;
                    var title = S.fold(r.name || r.o_name || "");
                    if (!words.every(function (word) { return title.indexOf(word) >= 0; })) return;
                    matched++;
                    if (r.censored == 1 && !TV.pref("showAdult")) return;
                    var id = r.category_id != null ? r.category_id : r.genre_id;
                    var ct = byId[src.id + ":" + (typ === "series" ? "s" : "") + id];
                    if (!ct && (restricted || searchRequest.hiddenOnly)) { if (hiddenIds[src.id + ":" + (typ === "series" ? "s" : "") + id]) hidden++; return; }
                    if (!ct) {
                        ct = { id: src.id + ":search:" + searchRequest.kind, name: T("Other"), kind: typ === "vod" ? "movie" : "series" };
                        if (!out[searchRequest.kind].cats.some(function (c) { return c.id === ct.id; })) out[searchRequest.kind].cats.push(ct);
                    }
                    if (typ === "vod") addMovies([r], ct); else addSeries([r], ct);
                });
                TV.log("portal search " + typ + " page " + searchRequest.page + ": " + rows.length + " rows, " + matched + " matching, " + hidden + " in hidden categories, " + (out.movies.items.length + out.series.items.length) + " usable");
                out.hidden = hidden;
                var per = parseInt(j.max_page_items, 10) || rows.length || 1;
                var total = parseInt(j.total_items, 10);
                out.more = rows.length > 0 && (isFinite(total) ? searchRequest.page * per < total : rows.length >= per);
                return out;
            });
        }
        var restM = [], restS = [], newM = null, newS = null, sampleChan = null, logoJob = Promise.resolve();
        progress(T("Connecting to {name}…", { name: src.name }));
        /* The session of a few minutes ago when there is one (same portal, same MAC): a new handshake at each refresh
           ended the token a channel or a movie was using, whose requests then made one more, ending this one's (#30:
           three handshakes in 12 s, then "refused this MAC" on 48 pages and 0 movies) */
        return login(src).then(function (ses) {
            return call(src, "type=account_info&action=get_main_info").then(function (a) {
                /* The subscription's end, where portals write it (#36: none shown for a portal): the account's end_date,
                   expire_billing_date or phone, or the profile's; "2026-12-31 23:59:59", "December 31, 2026, 12:00 am",
                   "31.12.2026" or a Unix time */
                var p = (ses && ses.profile) || {}, raw = "";
                [a && a.end_date, a && a.expire_billing_date, a && a.exp_date, a && a.phone, p.expire_billing_date, p.end_date, p.tariff_expired_date, p.exp_date]
                    .forEach(function (v) { if (!raw && v && v !== "0" && v !== "0000-00-00 00:00:00") raw = String(v); });
                var t = endDate(raw);
                if (!t) TV.log("stalker: no end date (" + (raw ? "\"" + raw.slice(0, 40) + "\"" : "account fields " + Object.keys(a || {}).slice(0, 15).join(",")) + ")");
                out.account = { exp: t, max: 1, formats: [] };
            }, function () {});
        }).then(function () {
            progress(T("Loading channels…"));
            return skip.live ? [[], []] : Promise.all([call(src, "type=itv&action=get_genres"), call(src, "type=itv&action=get_all_channels", 120000)]);
        }).then(function (r) {
            out.live.cats = cats(r[0], src.id, "live", "");
            var list = (r[1] && r[1].data) || (Array.isArray(r[1]) ? r[1] : []), num = 0, seen = {}, guessed = 0;
            sampleChan = list[0] || null;
            /* A channel: its link is its cmd, or the first of its cmds (newer portals leave cmd empty and give a list), or
               the portal's usual form for its id ("ffrt http://localhost/ch/<id>_", which create_link turns into a link).
               Channels without a cmd were left out, and with them whole categories (#58: English USA, Canada, UK empty
               while OTT Navigator showed them). gid: the category it was asked for, when asked one category at a time. */
            function addChan(c, gid) {
                if (!c || !c.id || S.isSeparator(c.name)) return false;
                var key = gid && seen[c.id] ? c.id + "|" + gid : c.id;
                if (seen[key] === 2) return false;
                var cmd = c.cmd || (c.cmds && c.cmds[0] && (c.cmds[0].url || c.cmds[0].cmd)) || "";
                if (!cmd) { cmd = "ffrt http://localhost/ch/" + c.id + "_"; guessed++; }
                seen[c.id] = seen[c.id] || 1; seen[key] = 2;
                var info = S.channel(c.name);
                num++;
                out.live.chans.push({
                    id: src.id + "|" + key, src: src.id, sid: c.id, url: addr(src, "itv", cmd), num: parseInt(c.number, 10) || num, name: info.name, raw: c.name !== info.name ? c.name : undefined,
                    q: info.quality, key: info.key, logo: chanLogo(src, c.logo || imgField(c)), cat: src.id + ":" + (gid || c.tv_genre_id), epg: c.xmltv_id || "", arch: 0
                });
                return true;
            }
            list.forEach(function (c) { addChan(c); });
            /* Categories the list of all channels left empty: asked one at a time, as other players do (some portals leave
               channels out of that list, or file them under another category). 3 at a time, 40 pages a category, 240 in all. */
            var have = {};
            out.live.chans.forEach(function (ch) { have[ch.cat] = 1; });
            var empty = out.live.cats.filter(function (ct) { return !have[ct.id]; }), pages = 240, filled = 0, t0 = Date.now(), n0 = out.live.chans.length;
            TV.log("stalker: " + list.length + " channels in the portal's list" + (guessed ? ", " + guessed + " without a link of their own" : "") + "; " + empty.length + " of " + out.live.cats.length + " categories empty");
            var fill = !empty.length ? Promise.resolve() : eachLimit(empty.slice(0, 60), 3, function (ct) {
                var gid = ct.id.split(":").pop(), params = "type=itv&action=get_ordered_list&genre=" + encodeURIComponent(gid) + "&force_ch_link_check=&fav=0&sortby=number&hd=0", added = 0;
                function take(j) { ((j && j.data) || []).forEach(function (c) { if (addChan(c, gid)) added++; }); }
                if (pages <= 0) return;
                pages--;
                return page(src, params, 1).then(function (j) {
                    take(j);
                    var total = parseInt(j && j.total_items, 10) || 0, per = parseInt(j && j.max_page_items, 10) || ((j && j.data) || []).length || 14;
                    var count = Math.min(40, Math.ceil(total / Math.max(1, per))), n = 2;
                    return (function next() {
                        if (n > count || pages <= 0) return;
                        pages--;
                        return page(src, params, n++).then(take, function () {}).then(next);
                    })();
                }, function (e) { TV.log("stalker: " + ct.name + ": " + e.message); }).then(function () { if (added) filled++; });
            }).then(function () {
                TV.log("stalker: " + filled + " of " + empty.length + " empty categories filled one by one (" + (out.live.chans.length - n0) + " channels, " + Math.round((Date.now() - t0) / 1000) + " s)");
            });
            return fill;
        }).then(function () {
            // (2.1.2) the logos asked page by page go on while the movies load; the catalog waits for them at its end
            logoJob = portalLogos(src, out.live.chans, old || prev).then(function () { logoLine(out.live.chans, sampleChan); });
            if (liveOnly) { out.keptVod = true; return; }
            if (skip.movies) return;
            progress(T("Loading movies…"));
            return call(src, "type=vod&action=get_categories").then(function (vc) {
                out.movies.cats = cats(vc, src.id, "movie", "");
                if (prev) return newPages(src, out.movies.cats, movieParams, addMovies, function (ct) { var g = ct.id.split(":").pop(); return knownIn(ct.id, src.id + ":v" + g); },
                    function (m) { return src.id + (m.is_series == 1 ? "|v" : "|m") + m.id; }).then(function (r) { newM = r; });
                return firstPages(src, out.movies.cats, movieParams, addMovies).then(function (r) { restM = r; });
            }).catch(function (e) { TV.log("stalker movies: " + e.message); out.failed.movies = e.message; });
        }).then(function () {
            if (liveOnly || skip.series) return;
            progress(T("Loading series…"));
            return call(src, "type=series&action=get_categories").then(function (sc) {
                /* Only the series module's own categories are asked to it. The ones found among the movies were asked
                   too, under an id it doesn't know: a portal that answers that with all its series made hundreds of
                   pages more, and then said 429 to everything (1.4.1, #30). */
                var own = cats(sc, src.id, "series", "s");
                out.series.cats = own.concat(out.series.cats);                       // before the ones found among the movies
                if (prev) return newPages(src, own, seriesParams, addSeries, function (ct) { return knownIn(ct.id); }, function (m) { return src.id + "|s" + m.id; })
                    .then(function (r) { newS = r; });
                return firstPages(src, own, seriesParams, addSeries).then(function (r) { restS = r; });
            }).catch(function (e) {
                /* Nothing at all for the series section, even with a new token: a portal without one (its shows are among
                   its movies). Not a failure: as one, it was asked again with the whole portal every 10 minutes (#30) */
                if (e && e.message === "token") { TV.log("stalker: no series section on this portal (its series come from its movies)"); return; }
                TV.log("stalker series: " + e.message); out.failed.series = e.message;
            });
        }).then(function () {
            if (liveOnly || !prev) return;
            /* the new titles first, then the ones from before; the categories as the portal gives them now, and the ones
               made for its series filed among the movies */
            var nm = (newM ? newM.found : 0), ns = (newS ? newS.found : 0), seen = {};
            // (2.4.8) only what is new here: js/data.js puts it with the ones from before (loadStalker grown)
            out.series.cats.forEach(function (c) { seen[c.id] = 1; });
            prev.series.cats.forEach(function (c) { if (!seen[c.id] && c.id.indexOf(":v") > 0) out.series.cats.push(c); });
            if (!out.movies.cats.length && prev.movies.cats.length) out.movies.cats = prev.movies.cats;
            if (!out.series.cats.length && prev.series.cats.length) out.series.cats = prev.series.cats;
            TV.log("stalker: new titles only, " + (nm + ns) + " new in " + ((newM ? newM.pages : 0) + (newS ? newS.pages : 0)) + " pages (" +
                   count1(prev.movies) + " movies and " + count1(prev.series) + " series from before)");
            out.newOnly = true;
            // (2.4.8, #84) the pages never read before
            var tail = {}, was = prev.tail || {}, g = function (ct) { return src.id + ":v" + ct.id.split(":").pop(); };
            Object.keys(was).forEach(function (k) { tail[k] = was[k]; });
            // the dates of the titles in memory, by category (the pages come the newest first)
            var dates = null;
            function datesIn(id) {
                if (!dates) { dates = {}; [prev.movies.items, prev.series.items].forEach(function (l) { l.forEach(function (x) { (dates[x.cat] = dates[x.cat] || []).push(+x.added || 0); }); }); }
                return dates[id] || [];
            }
            function least(l) { return l.reduce(function (a, b) { return b < a ? b : a; }, Infinity); }
            function wholeIn(ct) {
                var a = datesIn(ct.id), b = datesIn(g(ct)), lim;
                if (!a.length || !b.length) return a.length + b.length;
                lim = Math.max(least(a), least(b));                      // both kinds are all there down to that day
                return lim ? a.concat(b).filter(function (d) { return d > lim; }).length : 0;
            }
            var restA = tailPages((newM && newM.cats) || [], function (ct) { return countIn(prev.movies, ct.id) + countIn(prev.series, g(ct)); }, wholeIn, was);
            var restB = tailPages((newS && newS.cats) || [], function (ct) { return countIn(prev.series, ct.id); }, function (ct) { return datesIn(ct.id).length; }, was);
            dates = null;
            out.tail = tail;
            if (!restA.length && !restB.length) return;
            TV.log("stalker: " + (restA.length + restB.length) + " pages never read before, read now");
            var all = restA.length + restB.length, got = 0, tick = function () { got++; if (progress.share) progress.share(got / all); };
            function only(add, idOf, cats2) { var had = {}; return function (d, ct) { var h = had[ct.id] || (had[ct.id] = knownIn.apply(null, cats2(ct))); add(d.filter(function (m) { if (!m || h[idOf(m)]) return false; h[idOf(m)] = 1; return true; }), ct); }; }
            byCat = null;
            return restPages(src, restA, only(addMovies, function (m) { return src.id + (m.is_series == 1 ? "|v" : "|m") + m.id; }, function (ct) { return [ct.id, g(ct)]; }), function () { return fullM() && fullS(); }, tick)
                .then(function () { return restPages(src, restB, only(addSeries, function (m) { return src.id + "|s" + m.id; }, function (ct) { return [ct.id]; }), fullS, tick); })
                .then(function () {
                    if (stopped) return;                      // (not marked read: the next refresh goes on)
                    ((newM && newM.cats) || []).concat((newS && newS.cats) || []).forEach(function (c) { tail[c.ct.id] = c.total; });
                });
        }).then(function () {
            if (liveOnly || prev) return;
            TV.log("stalker: " + out.live.chans.length + " channels, first pages: " + out.movies.items.length + " movies, " + out.series.items.length + " series; " + (restM.length + restS.length) + " pages left");
            if (onFirst && restM.length + restS.length) onFirst(out);
            var all = restM.length + restS.length, got = 0;
            var tick = function () { got++; if (progress.share && all) progress.share(got / all); };
            /* A movie category stops once the movies are full; one that holds series goes on while the series aren't (#30:
               40,000 movies reached early, and every series category, filed among the movies, kept its first 14 shows) */
            return restPages(src, restM, addMovies, function (r) { return r.ct.hasSeries ? fullS() : fullM(); }, tick)
                .then(function () { return restPages(src, restS, addSeries, fullS, tick); });
        }).then(function () {
        }).then(function () {
            return logoJob;
        }).then(function () {
            TV.log("stalker: " + out.live.chans.length + " channels" + (liveOnly ? " (its channels only: its movies and series stay)" : ", " + nM + " movies, " + nS + " series"));
            // (2.1.2) the portal's year said for nearly every title (the day it was added): left out (js/data.js dropAddedYear)
            if (TV.dropAddedYear) [["movies", "stalker movies"], ["series", "stalker series"]].forEach(function (k) {
                var it = out[k[0]].items, idx = [];
                for (var i = 0; i < it.length; i++) if (it[i].year && it[i]._yp) idx.push(i);
                TV.dropAddedYear(it, idx, k[1]);
                for (var j = 0; j < it.length; j++) if (it[j]._yp) it[j]._yp = undefined;
            });
            return out;
        });
    }

    function endDate(s) {
        s = String(s || "").trim();
        if (!s) return 0;
        if (/^\d{9,11}$/.test(s)) return parseInt(s, 10) * 1000;
        var m = /^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})/.exec(s);
        if (m) return new Date(+m[3], +m[2] - 1, +m[1], 23, 59).getTime();
        var t = Date.parse(s.replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T"));
        if (isNaN(t)) t = Date.parse(s.replace(/,(?=\s*\d{1,2}:)/, "").replace(/\s*(am|pm)$/i, " $1"));
        return isNaN(t) || t < 946684800000 ? 0 : t;
    }
    /* "Show S02", "Season 2": its season; 1 otherwise */
    function seasonOf(name) {
        var m = /\bS(\d{1,2})(?:\b|E\d)|\b(?:season|saison|temporada|staffel|stagione|sezon)\s*(\d{1,2})\b/i.exec(String(name || ""));
        return m ? parseInt(m[1] || m[2], 10) || 1 : 1;
    }
    /* A series' seasons and episodes (asked when its page opens): from the series module, or from the video club for a
       series filed among the movies (its id has "|v") */
    function seriesInfo(src, item) {
        var type = /\|v[^|]*$/.test(item.id) ? "vod" : "series";
        var mid = item.seriesId;
        function listOf(params) { return call(src, "type=" + type + "&action=get_ordered_list&movie_id=" + encodeURIComponent(mid) + params, 60000); }
        function num(x, keys, i) {
            for (var k = 0; k < keys.length; k++) { var v = parseInt(x[keys[k]], 10); if (v > 0) return v; }
            return parseInt(String(x.name || "").replace(/\D+/g, " ").trim().split(" ")[0], 10) || (i + 1);
        }
        /* The episodes of a season given without them (is_season, a newer portal: #30, "no episodes" on every series):
           asked one season at a time, every page; each plays through its own file (resolve, "vodep") */
        function episodesOf(se, sn) {
            var sid = se.id, out = [];
            function pageOf(p) {
                return listOf("&season_id=" + encodeURIComponent(sid) + "&episode_id=0&p=" + p).then(function (j) {
                    var d = (j && j.data) || [];
                    d.forEach(function (ep, i) {
                        if (!ep || ep.is_season) return;
                        var tag = S.episode(ep.name), label = /\b(?:episode|ep|e)\s*[.:-]?\s*(\d+)\b/i.exec(ep.name || "");
                        var e = parseInt(ep.episode_number, 10) || parseInt(ep.episode, 10) ||
                            (tag && tag.episode) || (label && +label[1]) || num(ep, ["series_number", "number"], out.length);
                        out.push({ id: mid + "_" + sn + "_" + e, season: sn, episode: e, title: String(ep.name && !/^\s*(episode|épisode|серия)?\s*\d+\s*$/i.test(ep.name) ? ep.name : ""),
                                   url: "stalker:" + src.id + ":vodep:" + [mid, sid, ep.episode_id || ep.id || e, ep.cmd || "", type].map(encodeURIComponent).join(":"), image: img(src, ep.screenshot_uri || ""), plot: "" });
                    });
                    var total = parseInt(j && j.total_items, 10) || 0, per = parseInt(j && j.max_page_items, 10) || d.length || 14;
                    if (d.length && p < 10 && p * per < total) return pageOf(p + 1);
                });
            }
            return pageOf(1).then(function () { return out; }, function (e) { TV.log("stalker: episodes of season " + sn + " of " + mid + ": " + e.message); return out; });
        }
        /* Every page of the seasons (#30: a series of 17 seasons showed 4 to 17, its first three on page 2) */
        function allSeasons(p, acc) {
            return listOf("&season_id=0&episode_id=0&p=" + p).then(function (j) {
                var d = (j && j.data) || [], total = parseInt(j && j.total_items, 10) || 0, per = parseInt(j && j.max_page_items, 10) || d.length || 14;
                acc = acc.concat(d);
                return d.length && p < 10 && p * per < total ? allSeasons(p + 1, acc) : { data: acc };
            });
        }
        return allSeasons(1, []).then(function (j) {
            var seasons = {}, bare = [];
            ((j && j.data) || []).forEach(function (se, si) {
                var sn = num(se, ["season_number"], si);
                var eps = Array.isArray(se.series) ? se.series : [];
                if (!eps.length) { if (se.is_season || se.season_number !== undefined) bare.push({ se: se, sn: sn }); return; }
                seasons[sn] = eps.map(function (n) {
                    var e = parseInt(n, 10) || 0;
                    return { id: mid + "_" + sn + "_" + e, season: sn, episode: e, title: "", url: addr(src, "vod", se.cmd, e), image: "", plot: "" };
                });
            });
            return Promise.all(bare.map(function (b) { return episodesOf(b.se, b.sn).then(function (eps) { if (eps.length) seasons[b.sn] = eps; }); })).then(function () {
                Object.keys(seasons).forEach(function (k) { seasons[k].sort(function (a, b) { return a.episode - b.episode; }); });
                if (!Object.keys(seasons).length) {
                    var first = ((j && j.data) || [])[0];
                    TV.log("stalker: no episodes in the " + type + " answer for " + mid + " (" + ((j && j.data) || []).length + " items" + (first ? ", fields " + Object.keys(first).slice(0, 20).join(",") : "") + ")");
                } else if (bare.length) TV.log("stalker: " + mid + ": episodes asked season by season (" + Object.keys(seasons).length + " seasons)");
                return { seasons: seasons, info: {} };
            });
        });
    }

    /* The real link of a "stalker:" address, asked just before playing (a portal's links expire quickly) */
    /* A movie's or an episode's link played through the helper, asked with the portal's headers as a MAG box asks for it
       (#30: the portal's server refused the TV's own player with HTTP 403, even under other players' names, while its
       channels play directly). Samsung and LG; a helper too old for it (before 1.4.6) leaves the link as it is, and the
       log says the new install is needed. */
    var relayOld = false;
    /* The ways to ask a video's link, tried until its server lets one in (#30: 1.4.6 played through the helper with every
       MAG header and the server still answered 403). makers: [{ name, make() -> a link or "", once }]. Each link is
       tried through the helper with three sets of headers (all the portal's, a MAG box's name and the portal's cookie,
       the name alone): only the answer's status, the connection cut at once. The first that is let in is asked again for
       a fresh link (a portal's link may be good once, unless "once") and played with those headers. Every way refused:
       the first link through the helper, so the error and the report say what happened. */
    function status(u) {
        return new Promise(function (resolve) {
            var x = null, over = false;
            function end(st) { if (over) return; over = true; clearTimeout(t); try { if (x) x.abort(); } catch (e) {} resolve(st); }
            var t = setTimeout(function () { end(-1); }, 10000);
            try {
                x = new XMLHttpRequest();
                x.open("GET", u, true);
                x.onreadystatechange = function () { if (x.readyState >= 2) end(x.status); };
                x.onerror = function () { end(0); };
                x.send();
            } catch (e) { end(0); }
        });
    }
    function playable(src, makers, fail) {
        var i = 0, first = "", s = sessions[src.id], full = headers(src, s && s.token);
        var sets = [["all the portal's", full], ["a MAG box's name and the portal's cookie", { "User-Agent": full["User-Agent"], "Cookie": full.Cookie }], ["a MAG box's name", { "User-Agent": full["User-Agent"] }]];
        var relay = !TV.ANDROID && !relayOld && TV.helper && TV.helper.relay;
        function nextMaker() {
            if (i >= makers.length) {
                if (!first) throw fail;
                if (relay) TV.log("stalker: every way to this video was refused by its server");
                return relay ? viaRelay(src, first) : first;
            }
            var mk = makers[i++];
            return Promise.resolve().then(mk.make).then(function (link) {
                if (!link) return nextMaker();
                if (!first) first = link;
                if (!relay || relayOld) return link;                       // no relay (Android, an old helper): the first link, as before
                var k = 0, was = tookLink;
                tookLink = false;
                function nextSet() {
                    if (k >= sets.length) return nextMaker();
                    var set = sets[k++], id = src.id + "-" + k;
                    return TV.helper.relay(link, id, set[1]).then(function (u) {
                        return status(u).then(function (st) {
                            TV.log("stalker: " + mk.name + ", with " + set[0] + " headers: " + (st > 0 ? "HTTP " + st : st === 0 ? "no answer" : "too slow"));
                            // (3.0) refused, but it was asked before OK: it may only have run out, the same way with a new link
                            if (st !== 200 && st !== 206 && was) { was = false; i--; if (first === link) first = ""; return nextMaker(); }
                            if (st !== 200 && st !== 206) return nextSet();
                            if (mk.once) return u;
                            return Promise.resolve().then(mk.make).then(function (fresh) {
                                return fresh && fresh !== link ? TV.helper.relay(fresh, id, set[1]) : u;
                            }, function () { return u; });
                        });
                    }, function (e) {
                        if (e && e.old) { relayOld = true; TV.log("stalker: the installed helper can't relay a portal's videos: install the latest APL TV once (APL Launcher Setup, the .ipk)"); return link; }
                        TV.log("stalker: relay: " + (e && e.message));
                        return nextSet();
                    });
                }
                return nextSet();
            }, function (e) { TV.log("stalker: " + mk.name + ": " + (e && e.message)); return nextMaker(); });
        }
        return nextMaker();
    }
    /* A video's files (a movie's, an episode's): the ways they give, the file's id first ("/media/file_<id>.mpg", how a MAG
       box asks for a file), then its own cmd, then its own address as it is */
    function fileWays(file, ask, linkFrom2) {
        var out = [];
        if (!file) return out;
        if (file.id !== undefined && file.id !== "") out.push({ name: "the file's id", make: function () { var c = "/media/file_" + file.id + ".mpg"; return ask(c).then(function (j) { return linkFrom2(j, ""); }); } });
        if (file.cmd) out.push({ name: "the file's cmd", make: function () { return ask(file.cmd).then(function (j) { return linkFrom2(j, ""); }); } });
        if (/^https?:\/\//i.test(String(file.cmd || ""))) out.push({ name: "the file's own address", once: true, make: function () { return String(file.cmd).replace(/^(ffmpeg|ffrt\d*|auto)\s+/i, "").trim(); } });
        return out;
    }
    function fileLog(what, list, file) {
        TV.log("stalker: " + what + ": " + list.length + " files" + (file ? ", id " + file.id + ", fields " + Object.keys(file).slice(0, 16).join(",") + ", cmd " + TV.redact(String(file.cmd || "")).slice(0, 100) : ""));
    }
    function viaRelay(src, link) {
        if (TV.ANDROID || relayOld || !TV.helper || !TV.helper.relay || !/^https?:\/\//i.test(link)) return Promise.resolve(link);
        var s = sessions[src.id];
        return TV.helper.relay(link, src.id, headers(src, s && s.token)).then(function (u) {
            TV.log("stalker: the video plays through the helper, with the portal's headers");
            return u;
        }, function (e) {
            if (e && e.old) { relayOld = true; TV.log("stalker: the installed helper can't relay a portal's videos: install the latest APL TV once (APL Launcher Setup, the .ipk)"); }
            else TV.log("stalker: relay: " + (e && e.message));
            return link;
        });
    }
    /* An episode asked season by season (seriesInfo): its own list of files first, the first file's link; else its own cmd */
    function linkFrom(j, c) {
        var link = String((j && j.cmd) || "").replace(/^(ffmpeg|ffrt\d*|auto|rtsp)\s+/i, "").trim();
        if (/^(https?|rtsp|rtmp):\/\//i.test(link)) return link;
        link = String(c || "").replace(/^(ffmpeg|ffrt\d*|auto)\s+/i, "").trim();
        return /^https?:\/\//i.test(link) && !/localhost/i.test(link) ? link : "";
    }
    /* (3.0) js/instant.js: a video's first question to the portal, asked a moment before OK. Everything below runs as always:
       the same question's answer is there already. Taken once (a link can be good for one play only), a link within 8 s of
       its answer (many portals' run out in seconds), a list of files within 4 minutes. how: "session" (signed in, an
       episode's files, no link), "list" (those files with the sign-in there is), "link". Answers with what was made ready, "" for nothing. */
    var early = {}, LINK_LIFE = 8000, LIST_LIFE = 240000, tookLink = false;
    function linkAsk(kind, c, series) { return "type=" + kind + "&action=create_link&cmd=" + encodeURIComponent(c) + "&series=" + (series || "") + "&forced_storage=0&disable_ad=0&download=0&force_ch_link_check=0"; }
    function filesAsk(type, mid, sid, eid) { return "type=" + type + "&action=get_ordered_list&movie_id=" + encodeURIComponent(mid) + "&season_id=" + encodeURIComponent(sid) + "&episode_id=" + encodeURIComponent(eid) + "&p=1"; }
    function put(src, params, life, p) {
        var e = early[src.id + "?" + params] = { at: 0, life: life, p: p || call(src, params, 30000) };
        return e.p.then(function (j) { e.at = Date.now(); return j; }, function (x) { e.bad = true; throw x; });
    }
    function once(src, params) {
        var k = src.id + "?" + params, e = early[k];
        delete early[k];
        if (!e || e.bad || (e.at && Date.now() - e.at > e.life)) return call(src, params, 30000);
        if (e.life === LINK_LIFE) tookLink = true;
        return e.p.then(null, function () { return call(src, params, 30000); });
    }
    function ahead(url, how) {
        var m = /^stalker:([^:]+):(itv|vod|vodep):/.exec(String(url)), v = String(url).split(":").map(function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } });
        var src = m && TV.data.sources().filter(function (s) { return s.id === m[1]; })[0], was = src && sessions[src.id];
        var mine = early = {};
        // (a portal that said once it gets too many requests is asked nothing before OK)
        if (!src || gateOf(src).max < JOBS || (how === "list" && (m[2] !== "vodep" || !was))) return Promise.resolve("");
        var files = m[2] === "vodep" ? filesAsk(v[7] || "vod", v[3], v[4], v[5]) : "";
        // while its episode before plays: with the sign-in there is, never a new one (it could end what you watch)
        if (how === "list") return put(src, files, LIST_LIFE, req(src, was.api, files, was.token, 15000).then(function (j) { if (!tokenOk(j)) throw new Error("token"); return j; }))
            .then(function () { return "the portal's files"; });
        return login(src).then(function (s) {
            // (mine: the focus moved on meanwhile, nothing more is asked)
            if ((how === "session" && !files) || mine !== early) return s === was ? "" : "signed in to the portal";
            if (!files) return put(src, linkAsk(m[2], v[3], v[4]), LINK_LIFE).then(function () { return "the portal's link"; });
            return put(src, files, LIST_LIFE).then(function (j) {
                var f = ((j && j.data) || []).filter(function (x) { return x && x.cmd; })[0];
                if (mine !== early) return "";
                if (how === "session") return "the portal's files";
                var c = f && f.id !== undefined && f.id !== "" ? "/media/file_" + f.id + ".mpg" : f ? f.cmd : v[6];
                return c ? put(src, linkAsk("vod", c, ""), LINK_LIFE).then(function () { return "the portal's link"; }) : "the portal's files";
            });
        });
    }
    function episodeLink(v) {
        var src = TV.data.sources().filter(function (s) { return s.id === v[1]; })[0];
        if (!src) return Promise.reject(new Error(T("This playlist is no longer there.")));
        var mid = decodeURIComponent(v[2]), sid = decodeURIComponent(v[3]), eid = decodeURIComponent(v[4]), own = decodeURIComponent(v[5]), type = decodeURIComponent(v[6]) || "vod";
        function ask(c) { return once(src, linkAsk("vod", c, "")); }
        function noLink(j) { var s = j && (j.error || j.msg) ? " (" + String(j.error || j.msg).slice(0, 80) + ")" : ""; return new Error(T("The portal gave no link for this video.") + s); }
        return once(src, filesAsk(type, mid, sid, eid))
            .then(function (j) { return (j && j.data) || []; }, function () { return []; }).then(function (files) {
                var file = files.filter(function (x) { return x && x.cmd; })[0];
                fileLog("episode " + eid, files, file);
                var ways = fileWays(file, ask, function (j) { return linkFrom(j, ""); });
                if (own) ways.push({ name: "the episode's cmd", make: function () { return ask(own).then(function (j) { return linkFrom(j, own); }); } });
                if (!ways.length) throw noLink(null);
                return playable(src, ways, noLink(null));
            });
    }
    function resolve(url) {
        tookLink = false;
        var ve = String(url).match(/^stalker:([^:]+):vodep:([^:]*):([^:]*):([^:]*):([^:]*):([^:]*)$/);
        if (ve) return episodeLink(ve);
        var m = String(url).match(/^stalker:([^:]+):(itv|vod):([^:]*)(?::(\d*))?(?::m([^:]+))?$/);     // a movie: its id after "::m"
        if (!m) return Promise.reject(new Error("bad stalker address"));
        var src = TV.data.sources().filter(function (s) { return s.id === m[1]; })[0];
        if (!src) return Promise.reject(new Error(T("This playlist is no longer there.")));
        var cmd = decodeURIComponent(m[3]), movieId = m[5] ? decodeURIComponent(m[5]) : "";
        function ask(c, series) {
            return once(src, linkAsk(m[2], c, series));
        }
        function linkOf(j, c) {
            var link = String((j && j.cmd) || "").replace(/^(ffmpeg|ffrt\d*|auto|rtsp)\s+/i, "").trim();
            /* (2.0, #83) Some portals give a channel's link with its stream left empty ("live.php?mac=…&stream=&extension=ts"):
               the channel never started. Its number, from the cmd that was asked ("…/ch/1234_" or "stream=1234"), goes in. */
            if (m[2] === "itv" && /[?&]stream=(&|$)/i.test(link)) {
                var sid = /\/ch\/(\d+)/i.exec(String(c || "")) || /[?&](?:stream|ch_id|channel_id)=(\d+)/i.exec(String(c || ""));
                if (sid) { link = link.replace(/([?&]stream=)(&|$)/i, "$1" + sid[1] + "$2"); TV.log("stalker: the portal's link had no stream: channel " + sid[1] + " put in"); }
            }
            if (/^(https?|rtsp|rtmp):\/\//i.test(link)) return link;
            // some portals give the link directly in the channel's own cmd
            link = String(c || "").replace(/^(ffmpeg|ffrt\d*|auto)\s+/i, "").trim();
            return /^https?:\/\//i.test(link) && !/localhost/i.test(link) ? link : "";
        }
        function said(j) { try { return j && (j.error || j.msg) ? String(j.error || j.msg).slice(0, 80) : ""; } catch (e) { return ""; } }
        function fail(j) {
            var s = said(j);
            return err((m[2] === "itv" ? T("The portal gave no link for this channel.") : T("The portal gave no link for this video.")) + (s ? " (" + s + ")" : ""), "noLink");
        }
        function shown(x) { try { return JSON.stringify(x).slice(0, 400); } catch (e) { return String(x); } }
        if (m[2] === "vod") {
            var lastAnswer = null, filesP = null;
            var ways = [{ name: "the video's cmd", make: function () { return ask(cmd, m[4]).then(function (j) {
                var l = linkOf(j, cmd);
                if (!l) { lastAnswer = j; TV.log("stalker: no link in the portal's answer: " + shown(j) + " (cmd " + TV.redact(cmd).slice(0, 120) + ")"); }
                return l;
            }); } }];
            /* A movie the portal keeps as files (#30: "nothing_to_play", id 0, for every movie it listed): its own list is
               asked once, and its first file's ways come next */
            if (movieId && !m[4]) ways.push({ name: "the movie's files", make: function () {
                filesP = filesP || call(src, "type=vod&action=get_ordered_list&movie_id=" + encodeURIComponent(movieId) + "&season_id=0&episode_id=0&p=1", 30000).then(function (f) {
                    var list = (f && f.data) || [], file = list.filter(function (x) { return x && x.cmd && x.cmd !== cmd; })[0];
                    fileLog("the movie's own list", list, file);
                    fileWays(file, function (c) { return ask(c, ""); }, function (j) { return linkOf(j, ""); }).forEach(function (w) { ways.push(w); });
                }, function () {});
                return filesP.then(function () { return ""; });
            } });
            return playable(src, ways, fail(null)).catch(function (e) { throw lastAnswer && e && e.noLink ? fail(lastAnswer) : e; });
        }
        var found = ask(cmd, m[4]).then(function (j) {
            var link = linkOf(j, cmd);
            if (link) return link;
            // what the portal said and what was asked, for the log and the report (#30: movies a portal gave no link for)
            TV.log("stalker: no link in the portal's answer: " + shown(j) + " (cmd " + TV.redact(cmd).slice(0, 120) + ")");
            /* A movie the portal keeps as files (#30: "nothing_to_play", id 0, for every movie it listed): its own list
               is asked, and the link of its first file */
            if (m[2] !== "vod" || !movieId || m[4]) throw fail(j);
            return call(src, "type=vod&action=get_ordered_list&movie_id=" + encodeURIComponent(movieId) + "&season_id=0&episode_id=0&p=1", 30000).then(function (f) {
                var list = (f && f.data) || [], file = list.filter(function (x) { return x && x.cmd && x.cmd !== cmd; })[0];
                TV.log("stalker: the movie's own list: " + list.length + " items" + (file ? ", cmd " + TV.redact(file.cmd).slice(0, 120) : ""));
                if (!file) throw fail(j);
                return ask(file.cmd, "").then(function (j2) {
                    var l2 = linkOf(j2, file.cmd);
                    if (l2) { TV.log("stalker: link found through the movie's file"); return l2; }
                    TV.log("stalker: no link for the movie's file either: " + shown(j2));
                    throw fail(j2);
                });
            }, function () { throw fail(j); });
        });
        return found;
    }

    /* The short guide of a channel (the channels on screen, like Xtream's get_short_epg) */
    function shortEpg(src, chId) {
        return call(src, "type=itv&action=get_short_epg&ch_id=" + encodeURIComponent(chId) + "&size=10").then(function (j) {
            return (Array.isArray(j) ? j : (j && j.data) || []).map(function (p) {
                return [(parseInt(p.start_timestamp, 10) || 0) * 1000, (parseInt(p.stop_timestamp, 10) || 0) * 1000, String(p.name || ""), String(p.descr || "")];
            }).filter(function (p) { return p[0] && p[1] > p[0]; }).sort(function (a, b) { return a[0] - b[0]; });
        });
    }

    TV.stalker = { ahead: ahead, forget: function () { early = {}; }, early: function () { return tookLink; },          // (3.0) js/instant.js
                   MODELS: MODELS, modelOf: modelOf, load: load,
                   searchPage: function (src, kind, query, page, hiddenOnly) {
                       return load(src, function () {}, { movies: { cats: [], items: [] }, series: { cats: [], items: [] } }, null, false, null, null, { kind: kind, query: query, page: page, hiddenOnly: !!hiddenOnly });
                   }, seriesInfo: seriesInfo, resolve: resolve, shortEpg: shortEpg, normMac: normMac, normPortal: normPortal, apiCandidates: apiCandidates,
                   logoAlternatives: logoAlternatives };
})(window);

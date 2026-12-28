/* ============================================================
   APL TV: your logo packs (2.4.7, asked on Reddit).
   Settings > TV Guide > Your Logo Packs: the address of a list of channel logos. Change Logo (OK held on a channel) then
   searches them by name, instead of typing one address per channel.
   What an address may give:
     - a folder of pictures on GitHub (https://github.com/<owner>/<project>/tree/<branch>/<folder>): each file's name;
     - a JSON list: [{ "name": "BBC One", "logo": "https://…" }], or { "BBC One": "https://…" }, alone or inside an object;
     - an M3U playlist (its tvg-logo), or an XMLTV guide (its channels' <icon>);
     - a plain list, one picture's address per line.
   (2.5.2) A channel without a logo takes the one of its name by itself (ready, below).
   The packs' addresses are a setting (synced); what they hold is kept on each screen, and read again after a week.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, S = TV.smart;
    var IMG = /\.(png|jpe?g|webp|svg|gif)([?#].*)?$/i, WEEK = 7 * 86400000, MOST = 40000, held = {};

    function packs() { var l = TV.pref("logoPacks"); return Array.isArray(l) ? l.filter(function (p) { return p && p.url; }) : []; }
    function save(l) { TV.setPref("logoPacks", l.length ? l : null); }
    function idOf(url) { var h = 0; for (var i = 0; i < url.length; i++) h = (h * 31 + url.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
    // "bbc-one-uk.png", "BBC%20One.png": BBC One UK, BBC One
    function fileName(u) {
        var f = String(u).replace(/[?#].*$/, "").split("/").pop().replace(/\.[a-z0-9]{2,5}$/i, "");
        try { f = decodeURIComponent(f); } catch (e) {}
        return f.replace(/[-_.]+/g, " ").trim();
    }
    function full(u, base) {
        u = String(u || "").trim();
        if (/^https?:\/\//i.test(u)) return u;
        if (/^\/\//.test(u)) return "https:" + u;
        if (!u || /^[a-z]+:/i.test(u)) return "";
        try { return new URL(u, base).href; } catch (e) { return ""; }
    }

    /* A folder on GitHub: its list of files, asked to GitHub's own API in one request */
    function github(url) {
        var m = /^https?:\/\/(?:www\.)?github\.com\/([^\/\s]+)\/([^\/\s?#]+?)(?:\.git)?(?:\/tree\/([^\/\s?#]+)(\/[^?#]*)?)?\/?(?:[?#].*)?$/i.exec(url);
        if (!m) return null;
        var br = m[3] || "HEAD", dir = decodeURIComponent(m[4] || "").replace(/^\/+|\/+$/g, "");
        return { api: "https://api.github.com/repos/" + m[1] + "/" + m[2] + "/git/trees/" + br + "?recursive=1", raw: "https://raw.githubusercontent.com/" + m[1] + "/" + m[2] + "/" + br + "/", dir: dir ? dir + "/" : "" };
    }
    function fromTree(text, g) {
        var j = JSON.parse(text), out = [];
        (j.tree || []).forEach(function (f) {
            if (f.type !== "blob" || !IMG.test(f.path) || (g.dir && f.path.indexOf(g.dir) !== 0)) return;
            out.push([fileName(f.path), g.raw + f.path.split("/").map(encodeURIComponent).join("/")]);
        });
        return out;
    }
    function fromJson(j, base) {
        var out = [], NAMES = ["name", "title", "channel", "channel_name", "display_name", "tvg-name", "id"], PICS = ["logo", "url", "icon", "image", "src", "logo_url", "tvg-logo", "stream_icon"];
        function pick(o, keys) { for (var i = 0; i < keys.length; i++) if (typeof o[keys[i]] === "string" && o[keys[i]]) return o[keys[i]]; return ""; }
        (function walk(v, depth) {
            if (!v || typeof v !== "object" || depth > 4 || out.length >= MOST) return;
            if (Array.isArray(v)) {
                v.forEach(function (x) {
                    if (typeof x === "string") { var a = IMG.test(x) ? full(x, base) : ""; if (a) out.push([fileName(a), a]); return; }
                    if (!x || typeof x !== "object") return;
                    var u = full(pick(x, PICS), base), n = pick(x, NAMES);
                    if (u) out.push([n || fileName(u), u]); else walk(x, depth + 1);
                });
                return;
            }
            Object.keys(v).forEach(function (k) {
                var x = v[k];
                if (typeof x === "string") { if (IMG.test(x) || (/^https?:\/\//i.test(x) && !/^(url|home(page)?|site|source|update|updated|author|license|description|version|name|logo|icon|image)$/i.test(k))) { var u = full(x, base); if (u) out.push([k, u]); } }
                else if (x && typeof x === "object" && !Array.isArray(x)) { var p = full(pick(x, PICS), base); if (p) out.push([pick(x, NAMES) || k, p]); else walk(x, depth + 1); }
                else walk(x, depth + 1);
            });
        })(j, 0);
        return out;
    }
    function fromText(text, base) {
        var out = [], m, re, t = String(text || "").replace(/^\uFEFF/, "").trim();
        if (/^[\[{]/.test(t)) return fromJson(JSON.parse(t), base);
        if (/^#EXTM3U|#EXTINF/i.test(t.slice(0, 4000))) {
            re = /^#EXTINF[^\n]*?tvg-logo="([^"]+)"[^\n]*,([^\n]*)$/gim;
            while ((m = re.exec(t)) && out.length < MOST) { var u = full(m[1], base); if (u) out.push([m[2].trim() || fileName(u), u]); }
            return out;
        }
        if (/^<\?xml|<tv[\s>]/i.test(t.slice(0, 4000))) {
            re = /<channel\b[^>]*>([\s\S]*?)<\/channel>/gi;
            while ((m = re.exec(t)) && out.length < MOST) {
                var ic = /<icon\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(m[1]), dn = /<display-name\b[^>]*>([\s\S]*?)<\/display-name>/i.exec(m[1]), a = ic && full(ic[1].replace(/&amp;/g, "&"), base);
                if (a) out.push([(dn ? dn[1].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim() : "") || fileName(a), a]);
            }
            return out;
        }
        t.split(/\r?\n/).forEach(function (l) {
            var p = /^(?:(.*?)[\s,;|=\t]+)?(https?:\/\/\S+)$/i.exec(l.trim());
            if (p && out.length < MOST && (p[1] || IMG.test(p[2]))) out.push([(p[1] || "").replace(/^["']|["']$/g, "").trim() || fileName(p[2]), p[2]]);
        });
        return out;
    }
    /* What a pack holds: [[name, address]], each address once */
    function read(url) {
        var g = github(url);
        return TV.fetchText(g ? g.api : url, { timeout: 60000 }).then(function (t) {
            var l = g ? fromTree(t, g) : fromText(t, url), seen = {};
            return l.filter(function (x) { if (!x[1] || seen[x[1]]) return false; seen[x[1]] = 1; return true; }).slice(0, MOST);
        });
    }
    function key(url) { return "logopack:" + idOf(url); }
    function keep(url, list) { held[url] = { at: Date.now(), list: list }; if (TV.idb) TV.idb.set(key(url), held[url]); }
    // a pack's list: in memory, else kept on this screen, else read now; read again after a week, the old one meanwhile
    function listOf(url) {
        var p = held[url] ? Promise.resolve(held[url]) : TV.idb ? TV.idb.get(key(url)).then(function (x) { return x && x.list ? (held[url] = x) : null; }, function () { return null; }) : Promise.resolve(null);
        return p.then(function (x) {
            if (x && Date.now() - x.at < WEEK) return x.list;
            var again = read(url).then(function (l) { if (l.length) keep(url, l); return l; });
            if (!x) return again;
            again.then(null, function () {});
            return x.list;
        });
    }
    /* (2.5.2, #84) The packs used by themselves, for the channels whose playlist gives no logo: the logo of the very same
       name (a country at its end counts: "bbc-one-uk.png" is for a channel of the United Kingdom), or an American
       station's by its call sign ("cbs-12-wdef-us.png" for "CBS 12 WDEF CHATTANOOGA"). A promise of
       function (names, call sign, countries) -> address, or null without a pack */
    var CC = { uk: "gb", gb: "gb", usa: "us", us: "us", ca: "ca", au: "au", "in": "in", ie: "ie", nz: "nz", ae: "ae", fr: "fr", de: "de", es: "es", it: "it", pt: "pt", br: "br", mx: "mx", nl: "nl", be: "be", ch: "ch", at: "at", pl: "pl", tr: "tr", ro: "ro", gr: "gr", se: "se", no: "no", dk: "dk", fi: "fi", hu: "hu", cz: "cz", za: "za", ar: "ar", cl: "cl", co: "co", pe: "pe", al: "al", rs: "rs", hr: "hr", bg: "bg" };
    var index = null;
    function indexOf(lists) {
        var names = {}, calls = {};
        lists.forEach(function (l) {
            l.forEach(function (x) {
                var m = /^(.*\S)\s+([a-z]{2,3})$/i.exec(x[0]), cc = m && CC[m[2].toLowerCase()] || "", k = TV.epg.nameKey(cc ? m[1] : x[0]), st, c;
                if (k) (names[k] = names[k] || []).push([cc, x[1]]);
                if (cc) { c = TV.epg.nameKey(x[0]); if (c && !names[c]) names[c] = [["", x[1]]]; }
                if (cc && cc !== "us") return;
                st = TV.epg.station(x[0]);
                c = st && st.call || (/local/i.test(x[1]) && (/(?:^|\s)([kw][a-z]{3})(?=\s|$)/i.exec(x[0]) || [])[1]) || "";
                c = c.toUpperCase();
                // the plainest of a station's pictures: the shortest name
                if (c && (!calls[c] || x[0].length < calls[c][0].length)) calls[c] = x;
            });
        });
        return function (keys, call, codes) {
            var i, j, l;
            for (i = 0; i < keys.length; i++) {
                l = names[keys[i]];
                if (!l) continue;
                for (j = 0; j < l.length; j++) if (l[j][0] && codes.indexOf(l[j][0]) >= 0) return l[j][1];
                for (j = 0; j < l.length; j++) if (!l[j][0]) return l[j][1];
            }
            return call && calls[call] ? calls[call][1] : "";
        };
    }
    function ready() {
        var p = packs(), id = p.map(function (x) { return x.url + (held[x.url] ? held[x.url].at : 0); }).join("\n");
        if (!p.length) { index = null; return Promise.resolve(null); }
        if (index && index.id === id) return Promise.resolve(index.f);
        return Promise.all(p.map(function (x) { return listOf(x.url).then(null, function (e) { TV.log("logo pack " + nameOf(x.url) + ": " + (e && e.message)); return []; }); })).then(function (all) {
            index = { id: packs().map(function (x) { return x.url + (held[x.url] ? held[x.url].at : 0); }).join("\n"), f: indexOf(all) };
            return index.f;
        });
    }
    function changed() { index = null; if (TV.epg && TV.epg.logosAgain) TV.epg.logosAgain(); }
    function add(url) {
        return read(url).then(function (l) {
            if (!l.length) return 0;
            keep(url, l);
            save(packs().filter(function (p) { return p.url !== url; }).concat([{ url: url, n: l.length }]));
            TV.log("logo pack: " + l.length + " logos from " + nameOf(url));
            changed();
            return l.length;
        });
    }
    function remove(url) { save(packs().filter(function (p) { return p.url !== url; })); delete held[url]; if (TV.idb && TV.idb.del) TV.idb.del(key(url)); changed(); }
    function nameOf(url) { var g = /^https?:\/\/(?:www\.)?github\.com\/([^\/]+\/[^\/?#]+)/i.exec(url); return g ? g[1] : (/^https?:\/\/([^\/?#]+)/i.exec(url) || ["", url])[1].replace(/^www\./, ""); }

    /* The logos whose name has every word typed, the closest names first: [{ url, label, sub }] */
    function find(q, max) {
        var words = S.fold(q).split(/[^a-z0-9+\u00c0-\uffff]+/).filter(Boolean), want = words.join(" "), tight = words.join("");
        return Promise.all(packs().map(function (p) { return listOf(p.url).then(function (l) { return { p: p, l: l }; }, function (e) { TV.log("logo pack " + nameOf(p.url) + ": " + (e && e.message)); return { p: p, l: [] }; }); })).then(function (all) {
            var out = [];
            all.forEach(function (a) {
                a.l.forEach(function (x) {
                    var n = S.fold(x[0]).replace(/[^a-z0-9+\u00c0-\uffff]+/g, " ").trim(), t = n.replace(/ /g, ""), i, s = 0;
                    for (i = 0; i < words.length; i++) if (n.indexOf(words[i]) < 0 && t.indexOf(words[i]) < 0) break;
                    // "TF 1" and "tf1", "BBCOne" and "bbc one": the same letters without the spaces
                    if (i < words.length && !(tight.length > 2 && t.indexOf(tight) >= 0)) return;
                    if (t === tight) s = 1000; else if (t.indexOf(tight) === 0) s = 500; else if ((" " + n + " ").indexOf(" " + want + " ") >= 0) s = 300;
                    out.push({ url: x[1], label: x[0], sub: nameOf(a.p.url), s: s - n.length });
                });
            });
            return out.sort(function (a, b) { return b.s - a.s; }).slice(0, max || 48);
        });
    }

    TV.logoPacks = { list: packs, add: add, remove: remove, find: find, nameOf: nameOf, parse: fromText, tree: fromTree, github: github, refresh: function (url) { return read(url).then(function (l) { if (l.length) { keep(url, l); changed(); } return l.length; }); }, ready: ready };
})(window);

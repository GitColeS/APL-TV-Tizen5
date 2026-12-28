/* ============================================================
   sendlink.js: Send It to the TV.
   On the phone, in the Remote (js/remote.js): paste the link of a movie or a series (IMDb, TMDB, Trakt, Letterboxd,
   Simkl, JustWatch, Netflix, Prime Video, Disney+, Apple TV, a YouTube trailer, a match page) or type a name. The
   TV opens that title's page; a title that is not in the playlists shows what Search offers for it. On Android the
   Share menu of the phone sends a link here too (MainActivity.java: "share").
   The address is read ON THE PHONE and only what it says (an IMDb or TMDB number, a name, a year) goes to the TV,
   through the account's sealed channel (js/remote.js), which only the screens of the same account can use. No page of
   those services is downloaded by APL TV's server: the name is the one written in the address. A YouTube address
   holds only a number: the TV itself asks YouTube for the video's name.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t, D = TV.data, el = TV.el, esc = TV.esc;

    /* ---------- the address, read on the phone ---------- */
    function slugName(s) {
        try { s = decodeURIComponent(String(s)); } catch (e) { s = String(s); }
        s = s.replace(/[\-_+.]+/g, " ").replace(/\s+/g, " ").trim();
        return s;
    }
    // "dune 2021" or "Dune (2021)": the name and the year
    function nameYear(s) {
        s = String(s || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
        var m = /^(.+?)\s*\(\s*((?:19\d\d|20[0-2]\d))\s*\)$/.exec(s) || /^(.+?)\s+((?:19\d\d|20[0-2]\d))$/.exec(s);
        if (m && m[1].length > 1) return { n: m[1].slice(0, 120), y: +m[2] };
        return { n: s.slice(0, 120), y: 0 };
    }
    function fromSlug(slug, kind, src) {
        var m = /^(.+?)[\s]+((?:19\d\d|20[0-2]\d))$/.exec(slugName(slug)), n = m ? m[1] : slugName(slug);
        n = n.replace(/\s+season\s+\d+.*$/i, "").replace(/\s+(watch|prime video|amazon original)\b.*$/i, "").trim();
        if (!n) return { ok: false, why: "noname" };
        return { ok: true, n: n.slice(0, 120), y: m ? +m[2] : 0, kind: kind || "", src: src };
    }
    function parse(text) {
        var t = String(text == null ? "" : text).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 2000), u, m, host, path, segs, i;
        if (!t) return { ok: false, why: "empty" };
        m = /https?:\/\/[^\s<>"']+/i.exec(t);
        if (!m) {
            if (/^\s*(javascript|data|vbscript|file|intent|blob|about|chrome|content|ms-[a-z]+):/i.test(t)) return { ok: false, why: "bad" };
            if (/^tt\d{6,10}$/i.test(t)) return { ok: true, imdb: t.toLowerCase(), src: "imdb" };
            var ny = nameYear(t);
            return ny.n.length < 2 ? { ok: false, why: "empty" } : { ok: true, n: ny.n, y: ny.y, kind: "", src: "name" };
        }
        try { u = new URL(m[0]); } catch (e) { return { ok: false, why: "bad" }; }
        if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, why: "bad" };
        host = u.hostname.toLowerCase().replace(/^(www|m|mobile|app|play)\./, "");
        path = u.pathname || "/";
        segs = path.split("/").filter(function (x) { return x; });
        function after(words) { for (var j = 0; j < segs.length; j++) if (words.indexOf(segs[j].toLowerCase()) >= 0) return j; return -1; }
        if (/(^|\.)imdb\.com$/.test(host)) {
            m = /\/title\/(tt\d{6,10})/i.exec(path);
            if (m) return { ok: true, imdb: m[1].toLowerCase(), src: "imdb" };
            return { ok: false, why: /\/name\//.test(path) ? "person" : "unknown" };
        }
        if (/(^|\.)themoviedb\.org$/.test(host)) {
            m = /\/(movie|tv)\/(\d{1,9})(?:-([^\/?#]+))?/.exec(path);
            if (!m) return { ok: false, why: "unknown" };
            return { ok: true, tmdb: m[2], kind: m[1] === "tv" ? "tv" : "movie", n: m[3] ? slugName(m[3]).slice(0, 120) : "", src: "tmdb" };
        }
        if (/(^|\.)trakt\.tv$/.test(host)) {
            i = after(["movies", "shows"]);
            if (i < 0 || !segs[i + 1]) return { ok: false, why: "unknown" };
            return fromSlug(segs[i + 1], segs[i] === "shows" ? "tv" : "movie", "trakt");
        }
        if (/(^|\.)letterboxd\.com$/.test(host)) {
            i = after(["film"]);
            if (i < 0 || !segs[i + 1]) return { ok: false, why: "unknown" };
            return fromSlug(segs[i + 1], "movie", "letterboxd");
        }
        if (/(^|\.)boxd\.it$/.test(host)) return { ok: false, why: "noname" };
        if (/(^|\.)simkl\.com$/.test(host)) {
            i = after(["movies", "tv", "anime"]);
            if (i < 0 || !segs[i + 2]) return { ok: false, why: "unknown" };
            return fromSlug(segs[i + 2], segs[i] === "movies" ? "movie" : segs[i] === "tv" ? "tv" : "", "simkl");
        }
        if (/(^|\.)justwatch\.com$/.test(host)) {
            i = after(["movie", "tv-show"]);
            if (i < 0 || !segs[i + 1]) return { ok: false, why: "unknown" };
            return fromSlug(segs[i + 1], segs[i] === "movie" ? "movie" : "tv", "justwatch");
        }
        if (/(^|\.)netflix\.com$/.test(host)) return { ok: false, why: "noname" };
        if (/(^|\.)primevideo\.com$/.test(host) || /(^|\.)amazon\.[a-z.]+$/.test(host)) {
            i = after(["detail"]);
            if (i >= 0 && segs[i + 1] && !/^(0[A-Z0-9]{8,}|B[0-9A-Z]{9})$/.test(segs[i + 1])) return fromSlug(segs[i + 1], "", "prime");
            i = after(["dp"]);
            if (i > 0 && !/^(gp|video)$/i.test(segs[i - 1])) return fromSlug(segs[i - 1], "", "prime");
            return { ok: false, why: "noname" };
        }
        if (/(^|\.)disneyplus\.com$/.test(host) || /(^|\.)hotstar\.com$/.test(host)) {
            i = after(["movies", "series", "movie", "series"]);
            if (i < 0 || !segs[i + 1] || /^entity-/.test(segs[i + 1])) return { ok: false, why: "noname" };
            return fromSlug(segs[i + 1], /^movie/.test(segs[i]) ? "movie" : "tv", "disney");
        }
        if (/(^|\.)tv\.apple\.com$/.test(host)) {
            i = after(["movie", "show"]);
            if (i < 0 || !segs[i + 1]) return { ok: false, why: "unknown" };
            return fromSlug(segs[i + 1], segs[i] === "movie" ? "movie" : "tv", "apple");
        }
        if (/(^|\.)youtube\.com$/.test(host) || host === "youtu.be") {
            var id = host === "youtu.be" ? segs[0] : (u.searchParams.get("v") || (segs[0] === "shorts" || segs[0] === "embed" ? segs[1] : ""));
            if (id && /^[A-Za-z0-9_\-]{11}$/.test(id)) return { ok: true, yt: id, src: "youtube" };
            return { ok: false, why: "unknown" };
        }
        // a match page of any sports site: "psg-vs-real-madrid" in its address
        m = /([a-z0-9][a-z0-9\-]{1,30}?)[\-_](?:vs|v|contre|x)[\-_]([a-z0-9][a-z0-9\-]{1,30})/i.exec(path);
        if (m) return { ok: true, match: [slugName(m[1]).slice(0, 40), slugName(m[2]).slice(0, 40)], src: "match" };
        return { ok: false, why: "unknown" };
    }
    function whyText(w) {
        if (w === "noname") return T("This address holds only a number, not the title's name. Type the name instead.");
        if (w === "person") return T("This is a person's page. Send a movie or a series.");
        if (w === "bad") return T("This is not a link that can be used.");
        if (w === "empty") return T("Paste a link or type a name.");
        return T("This link is not one of the services APL TV knows. Type the title's name instead.");
    }

    /* ---------- what the phone sends: a few short fields, nothing else ---------- */
    function message(r) {
        var x = { k: "open" };
        if (r.n) x.n = String(r.n).slice(0, 120);
        if (r.y) x.y = +r.y;
        if (r.imdb) x.imdb = r.imdb;
        if (r.tmdb) x.tmdb = String(r.tmdb);
        if (r.kind) x.kind = r.kind;
        if (r.yt) x.yt = r.yt;
        if (r.match) x.m = r.match;
        return x;
    }
    // the phone: text in, the TV opens it
    function send(text) {
        var r = parse(text);
        if (!r.ok) { TV.toast(whyText(r.why), true); return false; }
        if (!TV.remote || !TV.remote.can()) { TV.toast(T("Sign in to your APL TV account to send to your TV."), true); return false; }
        TV.remote.sendOpen(message(r), r.n || (r.imdb || r.tmdb || r.yt || (r.match && r.match.join(" vs ")) || ""));
        return true;
    }

    /* ---------- the TV: what comes from the phone is never trusted ---------- */
    function str(v, n) { return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, n) : ""; }
    function clean(x) {
        var o = { n: str(x.n, 120), y: +x.y > 1870 && +x.y < 2100 ? Math.floor(+x.y) : 0, imdb: /^tt\d{6,10}$/.test(x.imdb) ? x.imdb : "", tmdb: /^\d{1,9}$/.test(String(x.tmdb || "")) ? String(x.tmdb) : "",
                  kind: x.kind === "tv" || x.kind === "movie" ? x.kind : "", yt: /^[A-Za-z0-9_\-]{11}$/.test(x.yt || "") ? x.yt : "", m: null };
        if (Array.isArray(x.m) && x.m.length === 2 && str(x.m[0], 40) && str(x.m[1], 40)) o.m = [str(x.m[0], 40), str(x.m[1], 40)];
        return o;
    }
    function busyWhy() {
        var a = TV.$("alert");
        if (a && a.classList.contains("is-open") && a.querySelector(".who")) return "who";
        if (TV.osd && TV.osd.isOpen()) return "playing";
        if (!D.catalog()) return "loading";
        return "";
    }
    // a video's name from YouTube (the TV asks, with the video's number only), without "Official Trailer" and the rest
    function ytName(id) {
        return TV.fetchJSON("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id), { timeout: 8000, noProxy: true }).then(function (j) {
            var t = str(j && j.title, 200).replace(/\s*[\(\[][^\)\]]*(trailer|teaser|official|bande|tr\u00e1iler)[^\)\]]*[\)\]]/ig, "");
            t = t.split(/\s+[\-|\u2010-\u2015:]\s+/)[0].replace(/\b(official|trailer|teaser|bande[\s\-]annonce|new|final|hd|4k)\b/ig, " ").replace(/\s+/g, " ").trim();
            return t;
        }, function () { return ""; });
    }
    function fold(s) { return TV.imports && TV.imports.parser ? TV.imports.parser.fold(s) : String(s).toLowerCase().replace(/[^a-z0-9]+/g, ""); }
    // the title TMDB means: by its IMDb or TMDB number, else by its name (the exact name and year first)
    function resolve(o) {
        var lang = TV.askLocale, M = TV.meta, on = M && M.enabled && M.enabled();
        function fromFind(j) {
            var a = (j && j.movie_results && j.movie_results[0]) ? { r: j.movie_results[0], k: "movies" } : (j && j.tv_results && j.tv_results[0] ? { r: j.tv_results[0], k: "series" } : null);
            return a ? { kind: a.k, r: { id: a.r.id, t: a.r.title || a.r.name || "", o: a.r.original_title || a.r.original_name || "", y: parseInt(String(a.r.release_date || a.r.first_air_date || "").slice(0, 4), 10) || 0 } } : null;
        }
        function byName(name) {
            var want = fold(name);
            if (!on) return Promise.resolve(name ? { kind: o.kind === "tv" ? "series" : "movies", r: { id: 0, t: name, o: name, y: o.y }, loose: true } : null);
            return M.searchTitles(name).then(function (list) {
                list = (list || []).filter(function (r) { return !o.kind || r.kind === (o.kind === "tv" ? "series" : "movies"); });
                var exact = list.filter(function (r) { return fold(r.t) === want || fold(r.o) === want; });
                var pool = exact.length ? exact : list, yr = pool.filter(function (r) { return !o.y || !r.y || Math.abs(r.y - o.y) <= 1; });
                var hit = (yr.length ? yr : pool)[0];
                return hit ? { kind: hit.kind, r: { id: hit.id, t: hit.t, o: hit.o, y: hit.y } } : { kind: o.kind === "tv" ? "series" : "movies", r: { id: 0, t: name, o: name, y: o.y }, loose: true };
            }, function () { return null; });
        }
        if (o.imdb && on) return M.ask("/find/" + o.imdb, "external_source=imdb_id&language=" + lang).then(fromFind, function () { return null; });
        if (o.tmdb && on && o.kind) {
            return M.ask("/" + o.kind + "/" + o.tmdb, "language=" + lang).then(function (j) {
                return j && j.id ? { kind: o.kind === "tv" ? "series" : "movies", r: { id: j.id, t: j.title || j.name || o.n, o: j.original_title || j.original_name || "", y: parseInt(String(j.release_date || j.first_air_date || "").slice(0, 4), 10) || 0 } } : null;
            }, function () { return o.n ? byName(o.n) : null; });
        }
        if (o.yt) return ytName(o.yt).then(function (n) { if (!n) return null; o.n = n; return byName(n); });
        return o.n ? byName(o.n) : Promise.resolve(null);
    }
    function notIn(r, name) {
        TV.alert({ title: T("Not in Your Playlists"), message: T("{title} is not in your playlists.", { title: name }),
            buttons: [{ label: T("Search"), run: function () { searchFor(name); } }, { label: T("Close") }] });
    }
    function searchFor(q) {
        if (TV.shell && TV.search) { if (TV.shell.current() !== "search") TV.shell.go("search", true); TV.search.ask(q); }
    }
    // what the TV does with it: { ok, why, name }; why: playing, who, loading, missing, notin, search
    function openHere(x) {
        var o = clean(x || {}), why = busyWhy();
        if (why) return Promise.resolve({ ok: false, why: why });
        if (o.m) { searchFor(o.m[0] + " " + o.m[1]); return Promise.resolve({ ok: true, why: "search", name: o.m[0] + " " + o.m[1] }); }
        if (!o.n && !o.imdb && !o.tmdb && !o.yt) return Promise.resolve({ ok: false, why: "missing" });
        return resolve(o).then(function (res) {
            var kid = TV.profiles.isKid();
            if (!res) return o.n && !kid ? (notIn(null, o.n), { ok: true, why: "notin", name: o.n }) : { ok: false, why: "missing" };
            var name = res.r.t || res.r.o || o.n;
            return D.findTitles(res.kind, [res.r], !res.loose ? false : true).then(function (found) {
                var it = null;
                (found || []).forEach(function (f) { if (!it && !D.isHidden(f)) it = f; });
                if (!it && res.loose && found && found.length === 0 && !o.kind) {
                    // a name only, kind unknown: the other kind too
                    return D.findTitles(res.kind === "movies" ? "series" : "movies", [res.r], true).then(function (f2) {
                        (f2 || []).forEach(function (f) { if (!it && !D.isHidden(f)) it = f; });
                        return it ? it : null;
                    });
                }
                return it;
            }).then(function (it) {
                if (it) { TV.detail.open(it); return { ok: true, name: it.title || it.name }; }
                if (kid) return { ok: false, why: "missing" };
                notIn(res, name);
                return { ok: true, why: "notin", name: name };
            });
        }, function () { return { ok: false, why: "missing" }; });
    }

    /* ---------- the phone: the field of the Remote, the Share menu ---------- */
    function field(slot) {
        var tf = TV.textField({ kind: "url", icon: "link", placeholder: T("Paste a link or type a name"), enter: "send", max: 600,
            onDone: function (v) { if (send(v)) tf.set(""); } });
        slot.appendChild(tf.el);
        return tf;
    }
    // Android's Share menu: the text of the link; the Remote does the rest
    function shared(text) {
        if (!TV.PHONE) return;
        var tries = 0;
        (function go() {
            if (TV.remote && TV.remote.can()) { send(text); return; }
            if (++tries < 8) { setTimeout(go, 1000); return; }
            TV.toast(T("Sign in to your APL TV account to send to your TV."), true);
        })();
    }

    TV.sendlink = { parse: parse, message: message, clean: clean, openHere: openHere, send: send, field: field, shared: shared, why: whyText, ytName: ytName };
})(window);

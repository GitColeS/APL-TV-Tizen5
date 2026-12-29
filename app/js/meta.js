/* ============================================================
   meta.js: real information on movies and series.
   - TMDB (your key, from APL Launcher): plot in your language, tagline,
     genres, runtime, cast, director, backdrop, the title's logo, episode
     names and pictures.
   - The real IMDb rating, from Stremio's public Cinemeta service (as in
     APL Launcher's Top Shelf).
   A provider title is cleaned first (smart.js: "FR - Avatar (2009) 4K" ->
   "Avatar", 2009). Results are kept in IndexedDB for 30 days.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, S = TV.smart;
    /* The TMDB key: the one APL Launcher Setup writes in js/keys.local.js, or the one typed in Settings */
    var KEY = (global.TV_KEYS && global.TV_KEYS.tmdb) || (TV.load && TV.load("tmdbKey", "")) || "";
    var API = "https://api.themoviedb.org/3", IMG = "https://image.tmdb.org/t/p/";
    var CINEMETA = "https://v3-cinemeta.strem.io/meta/";
    var MAX_AGE = 30 * 86400 * 1000;
    var memo = {}, inflight = {};

    /* TMDB not answering from this TV (#58: a network that blocks it; each request waited 15 s, the screen saver's 48
       titles four at a time for minutes): after four in a row, not asked for 2 minutes, said once in the log */
    var tmdbFails = 0, tmdbDownUntil = 0;
    /* (2.0) No key of its own: TMDB through APL TV's data server, with the server's key (tools/data/worker.js /v1/tmdb),
       so nobody needs one. A screen with its own key (APL Launcher Setup, Settings) asks TMDB itself, as before. The
       server without a key (503): off for this run. */
    var viaServer = !KEY;
    function on() { return !!KEY || viaServer; }
    // (2.4.2) asked with a key of its own too (what the server has: /v1/match, /v1/more), kept 6 hours (core.js)
    if (TV.cloud) setTimeout(function () {
        TV.cloud.info().then(function (j) { if (!KEY && j && j.tmdb === false) { viaServer = false; TV.log("TMDB: no key here nor on APL TV's server"); } }, function () {});
    }, 1500);
    function serverHas(what) { var k = TV.cloud && TV.cloud.known ? TV.cloud.known() : null; return k ? !!k[what] : null; }
    var keyRefused = false;
    function slowDown(e, who) {
        if (!e || (e.status !== 429 && !/HTTP 429/.test(e.message || ""))) return;
        if (Date.now() >= tmdbDownUntil) TV.log("TMDB: " + who + " asks to slow down (429): paused 30 s");
        tmdbDownUntil = Math.max(tmdbDownUntil, Date.now() + 30000);
        e.down = true;
    }
    function tmdb(path, params) {
        if (Date.now() < tmdbDownUntil) { var d = new Error("TMDB not answering"); d.down = true; return Promise.reject(d); }
        if (!KEY) {
            if (!viaServer || !TV.cloud) return Promise.reject(new Error("no TMDB key"));
            return TV.cloud.get("/v1/tmdb" + path + (params ? (path.indexOf("?") < 0 ? "?" : "&") + params : ""), { timeout: 15000, noProxy: true }).then(null, function (e) {
                if (e.status === 503) { viaServer = false; TV.log("TMDB: APL TV's server has no key"); }
                /* (2.0.2) too many at once for the server (240 a minute per address): a big catalog's Home asked hundreds
                   at once and wrote 150 failures a second in the log, on a Samsung that then stopped (crash report #93).
                   Now a 30 s pause, the covers waiting in line asked after it. */
                slowDown(e, "APL TV's server");
                throw e;
            });
        }
        var u = API + path + (path.indexOf("?") < 0 ? "?" : "&") + "api_key=" + KEY + (params ? "&" + params : "");
        return TV.fetchJSON(u, { timeout: 15000, noProxy: true }).then(function (j) { tmdbFails = 0; return j; }, function (e) {
            /* (2.2.1) the screen's own key refused (401: wrong, or cancelled at TMDB): every cover asked again and wrote dozens
               of failures a second in the log (crash reports #154, #168, #173). APL TV's server instead, for this session,
               said once; the key stays in Settings (a mistyped one can be fixed there). */
            if (e && e.status === 401 && KEY) {
                if (!keyRefused) TV.log("TMDB refused this screen's key (401): APL TV's server instead until the next start");
                keyRefused = true; KEY = ""; viaServer = true;
                if (TV.cloud) return tmdb(path, params);
            }
            slowDown(e, "TMDB");
            if (/timeout|HTTP 0/.test(e.message) && ++tmdbFails >= 4 && Date.now() >= tmdbDownUntil) {
                tmdbDownUntil = Date.now() + 120000; tmdbFails = 0;
                TV.log("TMDB does not answer from this TV (" + e.message + "): not asked for 2 minutes");
            }
            throw e;
        });
    }
    function img(p, size) { return p ? IMG + (size || "w780") + p : ""; }
    /* (2.5.9, #84) A title cut in the middle of an emoji (half a character left): encodeURIComponent refuses it whole */
    function enc(t) { return encodeURIComponent(String(t).replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, function (c) { return c.length > 1 ? c : ""; })); }
    /* TMDB's search, in your language: movies and series (t: title, o: original title, y: year), the best known first */
    function searchTitles(q) {
        if (!on() || !q) return Promise.resolve([]);
        return tmdb("/search/multi", "language=" + TV.askLocale + "&include_adult=false&query=" + enc(q)).then(function (j) {
            return ((j && j.results) || []).filter(function (r) { return r.media_type === "movie" || r.media_type === "tv"; }).slice(0, 30).map(function (r) {
                return { id: r.id, t: r.title || r.name || "", o: r.original_title || r.original_name || "", y: parseInt(String(r.release_date || r.first_air_date || "").slice(0, 4), 10) || 0,
                         kind: r.media_type === "tv" ? "series" : "movies" };
            });
        }, function () { return []; });
    }
    /* (2.0) A programme on now ("Friends - S03E12", "Film : Titanic (1997)"): its TMDB backdrop when the title is that of a
       known movie or series, "" otherwise; kept (also the misses) so the same shows are not asked again */
    var progMem = null, progQ = [], progBusy = 0;
    function progName(raw) {
        return String(raw || "").replace(/^\s*(film|movie|s[ée]rie|series|t[ée]l[ée]film|cin[ée]ma|pel[ií]cula)\s*[:\-]\s*/i, "")
            .replace(/\s*[\-–:|(]?\s*(s\d{1,2}\s*[ex]\s*\d{1,3}|saison\s*\d+.*|season\s*\d+.*|[ée]p(isode)?\.?\s*\d+.*|\d+x\d+.*)\)?\s*$/i, "")
            .replace(/\s*\((\d{4})\)\s*$/, "").replace(/\s*\[[^\]]*\]\s*/g, " ").trim();
    }
    /* Which of TMDB's answers is the program. Its exact title, and known enough (a few votes), as before. (3.6.1, #239) Or a
       show made in the channel's own country, however few voted for it: the magazines, games and talk shows of a country
       have one vote or none there ("66 Minutes", "Un jour, un doc"), and stayed without a picture. That show also comes
       before another country's of the same name (M6's Capital, not the British drama), and before a movie when the
       program is too short to be one (France 3's Slam). how: { lands: ["fr"], min: its length } */
    function theOne(results, fold, how, kind) {
        var lands = (how && how.lands || []).map(function (c) { return String(c).toUpperCase(); }), min = how && how.min || 0;
        var same = (results || []).filter(function (r) {
            if (r.media_type !== "tv" && (kind || r.media_type !== "movie")) return false;
            return [r.title, r.name, r.original_title, r.original_name].filter(Boolean).map(S.fold).indexOf(fold) >= 0;
        });
        function ofHere(r) { return r.media_type === "tv" && (r.origin_country || []).some(function (c) { return lands.indexOf(c) >= 0; }); }
        var known = same.filter(function (r) { return (r.vote_count || 0) >= 5 || (r.popularity || 0) >= 8; })[0], here = same.filter(ofHere)[0];
        if (known && here && !ofHere(known) && (known.media_type === "tv" || (min && min < 75))) return here;
        return known || here;
    }
    // "Un jour, un doc : the title of the day": the show's own name, before it ("" when there is none)
    function showName(t) { var m = /^(.{5,}?)\s*(?::| [\-–|] )\s*\S/.exec(t); return m ? m[1].trim() : ""; }
    function progArt(raw, how) {
        if (!on()) return Promise.resolve("");
        var t = progName(raw), fold = S.fold(t), lands = how && how.lands || [], key = fold + (lands.length ? "|" + lands.join() + (how.min && how.min < 75 ? "<" : "") : "");
        if (fold.length < 3) return Promise.resolve("");
        if (!progMem) progMem = TV.load("progArt", {}) || {};
        if (key in progMem) return Promise.resolve(progMem[key]);
        return new Promise(function (resolve) { progQ.push({ t: t, key: key, fold: fold, how: how, done: resolve }); progNext(); });
    }
    function progNext() {
        if (progBusy >= 2 || !progQ.length) return;
        var job = progQ.shift();
        if (job.key in progMem) { job.done(progMem[job.key]); progNext(); return; }
        progBusy++;
        var look = function (t, fold, kind, how) {
            return tmdb("/search/multi", "language=" + TV.askLocale + "&include_adult=false&query=" + enc(t)).then(function (j) {
                return theOne(((j && j.results) || []).filter(function (r) { return r.backdrop_path; }), fold, how, kind);
            });
        };
        look(job.t, job.fold, "", job.how).then(function (hit) {
            var head = hit || !job.how || !(job.how.lands || []).length ? "" : showName(job.t), f = S.fold(head);
            if (f.length < 5) return hit;
            // the name before the colon says less: a show of the channel's country only
            return look(head, f, "tv", job.how).then(function (r) { return r && (r.origin_country || []).some(function (c) { return job.how.lands.indexOf(c.toLowerCase()) >= 0; }) ? r : null; });
        }).then(function (hit) { return hit ? img(hit.backdrop_path, "w780") : ""; }, function () { return null; }).then(function (url) {
            progBusy--;
            if (url !== null) {
                var ks = Object.keys(progMem);
                if (ks.length > 600) ks.slice(0, 100).forEach(function (k) { delete progMem[k]; });
                progMem[job.key] = url;
                clearTimeout(progNext.save); progNext.save = setTimeout(function () { TV.save("progArt", progMem); }, 3000);
            }
            job.done(url || "");
            progNext();
        });
    }
    /* The plot, year and score of a programme (the Guide's header, js/epg.js aboutOf): of the TMDB id the guide gives
       ("movie/603"), else of the movie or series with exactly its title. kind "tv": a series only. null: not found */
    var aboutMem = {}, aboutN = 0;
    function progAbout(raw, kind, id, how) {
        var t = progName(raw), fold = S.fold(t), key = id || kind + ":" + fold + (how ? "|" + (how.lands || []).join() + (how.min && how.min < 75 ? "<" : "") : "");
        if (!on() || (!id && fold.length < 3)) return Promise.resolve(null);
        if (aboutMem[key]) return aboutMem[key];
        if (++aboutN > 300) { aboutMem = {}; aboutN = 1; }
        function search(locale) {
            return tmdb("/search/multi", "language=" + locale + "&include_adult=false&query=" + enc(t)).then(function (j) {
                return theOne(j && j.results, fold, how, kind);
            });
        }
        var ask = id ? tmdb("/" + id, "language=" + TV.askLocale).then(function (r) { r.media_type = id.split("/")[0]; return r; })
            // Portugal's titles are often not Brazil's (the app's own Portuguese): asked too when the first way finds nothing
            : search(TV.askLocale).then(function (r) { return r || TV.lang !== "pt" ? r : search(TV.askLocale === "pt-PT" ? "pt-BR" : "pt-PT"); });
        return (aboutMem[key] = ask.then(function (r) {
            if (!r) return null;
            var out = { plot: r.overview || "", year: String(r.release_date || r.first_air_date || "").slice(0, 4), vote: (r.vote_count || 0) > 20 ? Math.round(r.vote_average * 10) / 10 : 0 };
            if (out.plot || TV.lang === "en") return out;
            var inWords = function (l) { return tmdb("/" + r.media_type + "/" + r.id, "language=" + l).then(function (x) { out.plot = x.overview || ""; return out; }, function () { return out; }); };
            return inWords("en-US");
        }).then(null, function () { delete aboutMem[key]; return null; }));
    }
    /* (2.2, #105) The backdrop of the very title a guide names by its TMDB id (movie/603, tv/1399): that one or nothing */
    function backdropOf(kind, id) {
        if (!on() || !/^\d+$/.test(String(id))) return Promise.resolve("");
        if (!progMem) progMem = TV.load("progArt", {}) || {};
        var key = "id:" + kind + "/" + id;
        if (key in progMem) return Promise.resolve(progMem[key]);
        return tmdb("/" + (kind === "tv" ? "tv" : "movie") + "/" + id, "language=" + TV.askLocale).then(function (j) {
            var url = j && j.backdrop_path ? img(j.backdrop_path, "w780") : "";
            progMem[key] = url;
            clearTimeout(progNext.save); progNext.save = setTimeout(function () { TV.save("progArt", progMem); }, 3000);
            return url;
        }, function () { return ""; });
    }
    /* A title's IMDb id alone (a small request: Stremio's addons want it, js/stremio.js keeps it) */
    function imdbIdOf(kind, id) {
        if (!on() || !id) return Promise.resolve("");
        return tmdb("/" + (kind === "series" || kind === "tv" ? "tv" : "movie") + "/" + id + "/external_ids").then(function (j) { return (j && j.imdb_id) || ""; }, function () { return ""; });
    }

    // Match by the actual title even when the provider appends a category; the
    // display preference only controls what the user sees, not lookup quality.
    function providerSearchTitle(item) {
        var t = S.title(item.name || item.title);
        if (TV.data && TV.data.tidyPortalTitle) t.title = TV.data.tidyPortalTitle(item.src, t.title, true);
        return t;
    }
    function cacheKey(item) {
        var t = providerSearchTitle(item);
        return "v5:" + (item.kind === "series" ? "tv" : "movie") + ":" + S.fold(t.title) + ":" + (t.year || item.year || "");
    }

    /* (2.5.3, #188) Titles, logos and posters: those of your country, not Quebec's for France ("Le corps" for The Body: TMDB
       marks each picture with its language and its country), or the original ones (Settings > Titles and Posters, each
       profile its own). The same choice as APL TV's server (tools/data/worker.js artOf, artRank: kept alike). */
    var ART_IN = { fr: ["FR", "CA"], es: ["ES", "MX"], pt: ["BR", "PT"] }, LATIN_AMERICA = " MX AR CO CL PE VE EC GT CU BO DO HN PY SV NI CR PA UY PR US ";
    var ALL_ART = "en,null,fr,es,pt,it,de,ja,ko,zh,cn,hi,ta,te,ml,ru,uk,tr,ar,fa,he,da,sv,no,nb,fi,is,nl,pl,cs,hu,ro,el,th,id,vi";
    function artHere() {
        var c = (TV.epg && TV.epg.homeCountry ? TV.epg.homeCountry() : "").toUpperCase();
        // Spanish on a clock of the Americas is Latin America's (Bogota, Lima, Buenos Aires, Miami)
        if (TV.lang === "es" && c !== "ES") try { if (/^America\//.test(global.Intl.DateTimeFormat().resolvedOptions().timeZone || "")) return "MX"; } catch (e) {}
        return TV.lang === "fr" ? (c === "CA" ? "CA" : "FR") : TV.lang === "es" ? (c && LATIN_AMERICA.indexOf(" " + c + " ") >= 0 ? "MX" : "ES") : TV.lang === "pt" ? (TV.langKey === "pt-pt" || /^(PT|AO|MZ|CV)$/.test(c) ? "PT" : "BR") : TV.lang === "zh" ? String(TV.locale).split("-")[1] || "CN" : "";       // (2.5.8) Chinese: the mainland's, Hong Kong's or Taiwan's, from its writing and the screen
    }
    function artNow() {
        var p = TV.pref("titleArt");
        return p === "orig" ? "orig" : ART_IN[TV.lang] ? (ART_IN[TV.lang].indexOf(p) >= 0 ? p : artHere()) : TV.lang === "zh" ? artHere() : "";
    }
    // what a title's page kept here was asked in: "fr:FR"
    function askedIn() { var a = artNow(); return TV.langKey + (a ? ":" + a : ""); }
    // the lower, the better (0 to 2: a picture you can be shown); ol: the original language; sus: a French picture that is Quebec's
    function artRank(p, ol, sus) {
        var l = p && p.iso_639_1 && p.iso_639_1 !== "xx" ? p.iso_639_1 : null, c = (p && p.iso_3166_1) || "", a = artNow();
        if (a === "orig") return l === ol ? 0 : l === "en" ? 1 : l === null ? 2 : 3;
        if (l === TV.lang) return l === "fr" && a !== "CA" && c === "CA" ? (ol === "fr" ? 0.5 : 2.5) : sus ? 1.5 : !a || !c || c === a ? 0 : 0.5;
        return l === "en" ? 1 : l === null ? 2 : 3;
    }
    function artOk(r) { return r <= 1 || r === 2; }
    function pickLogo(images, ol, sus) {
        var best = null, r = 2.4;
        (images && images.logos || []).forEach(function (l) { var n = l && l.file_path && !/\.svg$/i.test(l.file_path) ? artRank(l, ol, sus) : 9; if (n < r) { best = l; r = n; } });
        return best ? img(best.file_path, "w500") : "";
    }
    /* (2.1.3, #111) A title's poster in your language, else in English, else one without words, else its original
       language's: TMDB's own choice (poster_path) goes from your language straight to the original one (a Korean film
       without a French poster had its Korean one). Its choice stays when no poster of the list comes before it. */
    function rankPosters(list, ol, sus) {
        return (list || []).filter(function (p) { return p && p.file_path && !/\.svg$/i.test(p.file_path); })
            .sort(function (a, b) { return artRank(a, ol, sus) - artRank(b, ol, sus) || (b.vote_average || 0) - (a.vote_average || 0); });
    }
    function pickPoster(images, path, ol, sus) {
        var ps = rankPosters(images && images.posters, ol, sus), own = 3, best = ps[0];
        ps.forEach(function (p) { if (p.file_path === path) own = artRank(p, ol, sus); });
        return img(best && artRank(best, ol, sus) < own ? best.file_path : path || (best && best.file_path), "w500");
    }
    /* The playlist's own cover, when it is one of TMDB's: the name of its file. "" with Playlist Information First */
    function fileOf(u) { var m = /([A-Za-z0-9]+)\.(?:jpe?g|png|webp)$/i.exec(String(u || "")); return m ? m[1] : ""; }
    function coverFile(item) {
        if (!item || !/\/\/image\.tmdb\.org\/t\/p\//i.test(item.poster || "") || (TV.data && TV.data.ownInfo && TV.data.ownInfo(item))) return "";
        return fileOf(item.poster);
    }
    // this title's cover in the playlist is Quebec's, or in another language, and TMDB has a right one: ours is shown (js/ui.js)
    // (3.0, #209) also the cover of a copy of another language's category (Arabic in My List on a French profile), when the
    // title is surely this one: by its number, or the same name and year
    function wrongCover(item, m) { return !!(m && m.poster && (m.bad && coverFile(item) === m.bad || otherCover(item, m))); }
    function otherCover(item, m) {
        var d = TV.data;
        if (!item || !item.poster || item.virtual || !d || !d.foreign || (item.kind !== "movie" && item.kind !== "series") || (d.ownInfo && d.ownInfo(item)) || !d.foreign(item)) return false;
        var id = +(item._ref && item._ref.id) || +item.tmdb || 0;
        if (id) return id === +m.tmdbId;
        var t = S.fold(providerSearchTitle(item).title), y = +item.year || 0;
        return !!t && (t === S.fold(m.title || "") || t === S.fold(m.original || "")) && !!y && Math.abs(y - (parseInt(m.year, 10) || 0)) <= 1;
    }
    // the cover to show at once
    function cover(item) { var m = item && known(item); return m && wrongCover(item, m) ? m.poster : item && item.poster || ""; }
    // what is known of it at once, without asking
    function known(item) { var m = memo[cacheKey(item)]; return m && m.tl === askedIn() ? m : null; }
    // letters everyone who reads a Latin alphabet can read
    function latin(t) { return /[a-z]/i.test(t) && !/[^\u0000-\u024f\u1e00-\u1eff\u2000-\u206f\u2122]/.test(t); }

    // (3.1) a name you can read: in Latin letters, or in your own language's
    var LETTERS = { zh: "[\\u4e00-\\u9fff]", ja: "[\\u3040-\\u30ff\\u4e00-\\u9fff]", ko: "[\\uac00-\\ud7af]", ar: "[\\u0600-\\u06ff]", ru: "[\\u0400-\\u04ff]" };
    function readable(t) { var own = LETTERS[String(TV.lang).slice(0, 2)]; return latin(t) || !!(own && new RegExp(own).test(t)); }

    function imdbRating(kind, imdbId) {
        if (!imdbId) return Promise.resolve(0);
        return TV.fetchJSON(CINEMETA + (kind === "tv" ? "series" : "movie") + "/" + imdbId + ".json", { timeout: 12000, noProxy: true }).then(function (j) {
            var n = parseFloat(j && j.meta && j.meta.imdbRating);
            return n > 0 ? n : 0;
        }).catch(function () { return 0; });
    }

    /* The best TMDB result for a provider's title. Each result is scored: the same title (or original title)
       wins; otherwise the share of words in common, both ways ("Steel Ball Run JoJo" is not "JoJo's Bizarre
       Adventure"); the year must agree when it is known. A doubtful match is refused: no information is
       better than the wrong poster, plot and logo. */
    function words(s) { return S.fold(s).split(" ").filter(function (w) { return w.length > 1 || /\d/.test(w); }); }
    function closeness(title, r, extra) {
        var ft = S.fold(title), q = words(title), best = 0;
        [r.title || r.name || "", r.original_title || r.original_name || ""].concat(extra || []).forEach(function (c) {
            if (!c) return;
            if (S.fold(c) === ft) { best = 1; return; }
            var cw = words(c);
            if (!cw.length || !q.length) return;
            var a = 0, b = 0;
            q.forEach(function (w) { if (cw.indexOf(w) >= 0) a++; });
            cw.forEach(function (w) { if (q.indexOf(w) >= 0) b++; });
            best = Math.max(best, Math.min(a / q.length, b / cw.length) * 0.95);
        });
        return best;
    }
    /* (2.5) alt: the same search asked in English. A series' name in your language ("L'Attaque des Titans") or its original
       one ("進撃の巨人") may not be the playlist's ("Attack on Titan"), while a longer name with no vote at all ("Attack on
       Titan - Specials") is: the names of the English answer count too, so an exact name in either language, with the
       votes it has, wins over a longer name. alt is asked only when the answer in your language has no exact name. */
    function exactIn(results, title) {
        var ft = S.fold(title), i, r;
        for (i = 0; i < results.length && i < 8; i++) {
            r = results[i];
            if (S.fold(r.title || r.name || "") === ft || S.fold(r.original_title || r.original_name || "") === ft) return true;
        }
        return false;
    }
    function pick(results, title, year, alt) {
        var best = null, bestScore = -1, list = results.slice(0, 8), ex = {}, have = {};
        list.forEach(function (r) { have[r.id] = 1; });
        (alt || []).slice(0, 8).forEach(function (a) {
            ex[a.id] = [a.title || a.name || "", a.original_title || a.original_name || ""];
            if (!have[a.id] && list.length < 10) { have[a.id] = 1; list.push(a); }
        });
        list.forEach(function (r, i) {
            var c = closeness(title, r, ex[r.id]), y = parseInt(String(r.release_date || r.first_air_date || "").slice(0, 4), 10) || 0;
            var ok = c >= 0.6 || (year && y === year && ((i <= 1 && c >= 0.3) || (i === 0 && c > 0)));   // TMDB's first answer with the same year and a word in common
            if (!ok) return;
            var s = c * 100 + Math.max(0, 8 - i * 2) + Math.min(6, Math.log(1 + (r.vote_count || 0)));
            if (year && y) s += y === year ? 25 : (Math.abs(y - year) === 1 ? 8 : -40);
            if (s > bestScore) { bestScore = s; best = r; }
        });
        return best;
    }
    function search(kind, title, year) {
        var q = "query=" + enc(title) + "&include_adult=false";
        var y = year ? (kind === "tv" ? "&first_air_date_year=" : "&year=") + year : "";
        function find(withYear) {
            var base = q + (withYear ? y : "");
            return tmdb("/search/" + kind, base + "&language=" + TV.askLocale).then(function (j) {
                var res = j && j.results || [];
                if (/^en/i.test(TV.locale) || !res.length || exactIn(res, title)) return pick(res, title, year);
                return tmdb("/search/" + kind, base + "&language=en-US").then(function (j2) { return pick(res, title, year, j2 && j2.results || []); }, function () { return pick(res, title, year); });
            });
        }
        return find(true).then(function (found) { return found || !y ? found : find(false); });
    }

    /* (2.0) A title's page made by APL TV's data server (core.js TV.cloud): TMDB's details with their cast, crew, logos,
       videos and keywords, and the IMDb rating, read there and given back as the object below (2 to 4 KB, where this
       screen downloaded and read 100 to 400 KB, and Cinemeta's page of a series on top). The key goes with the request
       and is kept nowhere. The server down: asked here, as before. */
    function fromServer(path, here) {
        if (!TV.cloud || !TV.cloud.ok()) return here();
        // a key of this screen's own goes in a header, never in the address (addresses end in logs)
        return TV.cloud.get(path + "&locale=" + TV.askLocale, { timeout: 20000, noProxy: true, headers: KEY ? { "X-TMDB-Key": KEY } : undefined }).then(null, function (e) {
            // (2.2.1) this screen's key refused: the server's own key instead, once (as tmdb() does)
            if (e.status === 401 && KEY) { if (!keyRefused) TV.log("TMDB refused this screen's key (401): APL TV's server instead until the next start"); keyRefused = true; KEY = ""; viaServer = true; return fromServer(path, here); }
            if (e.status === 401 || e.status === 404) throw e;      // TMDB's own answer (a wrong key, an unknown title): the same here
            TV.cloud.down(e);
            return here();
        });
    }
    /* (2.4) a title's name in your language (js/universes.js: a universe's titles your provider names in its language) */
    function lookupTitle(kind, id) {
        if (!on() || !id) return Promise.resolve(null);
        var key = "uname:" + kind + ":" + id + ":" + askedIn();
        return TV.idb.get(key).then(function (saved) {
            if (saved && saved.t) return saved;
            return details(kind, id).then(function (d) { var r = { t: d.title || "", o: d.original || "" }; if (r.t) TV.idb.set(key, r); return r; });
        }).catch(function () { return null; });
    }
    // (2.5.8) TMDB writes its genres in Simplified Chinese for Hong Kong and Taiwan too
    function hantGenres(m) { if (TV.hant && m && m.genres && m.genres.map) m.genres = m.genres.map(function (g) { return TV.toHant(g); }); return m; }
    function details(kind, id, cover) {
        return fromServer("/v1/title?kind=" + kind + "&id=" + id + "&lang=" + TV.lang + "&art=" + artNow() + (cover ? "&p=" + cover + ".jpg" : ""), function () { return detailsHere(kind, id, cover); }).then(function (d) { keepCerts(kind, d); d.at = Date.now(); return hantGenres(d); });
    }
    /* (2.4.2) the age ratings the server read with the title's page (tools/data/worker.js certsOf): kept as certs() keeps
       its own, so Home's banner and the title's page don't ask them again (a server from before 2.4.2 sends none) */
    function keepCerts(kind, m) {
        var c = m && m.certs;
        if (!c || typeof c !== "object") return;
        delete m.certs;
        if (!m.tmdbId) return;
        var k = "cert:" + kind + ":" + m.tmdbId;
        certMemo[k] = c;
        TV.idb.set(k, { at: Date.now(), c: c });
    }
    /* (2.4.2) The covers' titles in one request: APL TV's server finds each one (TMDB's search, the same choice as pick()
       above) and makes its page (the same as details()), up to 20 titles a request (/v1/match, tools/data/worker.js).
       Each cover asked two or three requests one after the other (the search, then the page, then its ratings): a hundred
       and more when Home or Movies opened the first time, the covers filling in four at a time. A server from before
       2.4.2 (no /v1/match): one title at a time, as before, and not asked again for 12 hours. A title the server could
       not do (null): asked by itself, as before. */
    var MATCH_N = 20, matchQ = [], matchT = null, matchFly = 0, matchOff = (TV.load("matchOff", 0) || 0) > Date.now();
    // a server known to be from before 2.4.2 (/v1/info without match): not asked; not known yet: asked (405: off)
    function matchOk() { return !matchOff && !!TV.cloud && TV.cloud.ok() && on() && Date.now() >= tmdbDownUntil && serverHas("match") !== false; }
    function matchOne(kind, t, y, id, own, cover) {
        return new Promise(function (done) {
            matchQ.push({ x: { k: kind, t: t, y: y || 0, id: id || 0, own: own || 0, p: cover ? cover + ".jpg" : undefined }, done: done });
            if (matchQ.length >= MATCH_N) sendMatch();
            else if (!matchT) matchT = setTimeout(sendMatch, 30);
        });
    }
    function sendMatch() {
        clearTimeout(matchT); matchT = null;
        if (!matchQ.length || matchFly >= 2) return;              // two at a time: the next one when one comes back
        var q = matchQ.splice(0, MATCH_N), body = { items: q.map(function (j) { return j.x; }), locale: TV.askLocale, lang: TV.lang, art: artNow() };
        if (KEY) body.key = KEY;                                   // this screen's own key: in the body, never in an address
        matchFly++;
        TV.cloud.post("/v1/match", body, 30000).then(function (j) {
            if (!j || !Array.isArray(j.r)) throw { status: 404 };
            q.forEach(function (job, i) { var m = j.r[i]; job.done(m && (m.none || m.tmdbId) ? hantGenres(m) : undefined); });
        }).then(null, function (e) {
            if (e && (e.status === 404 || e.status === 405)) {
                if (!matchOff) TV.log("TMDB: APL TV's server has no /v1/match yet: the covers one at a time");
                matchOff = true; TV.save("matchOff", Date.now() + 12 * 3600000);
            } else if (e && e.status === 401 && KEY) {
                if (!keyRefused) TV.log("TMDB refused this screen's key (401): APL TV's server instead until the next start");
                keyRefused = true; KEY = ""; viaServer = true;
            } else if (e && e.status === 429) slowDown(e, "APL TV's server");
            else if (e && e.status >= 500) { if (!matchOff) TV.log("TMDB: /v1/match failed (" + e.status + "): the covers one at a time for this run"); matchOff = true; }
            else if (TV.cloud.down) TV.cloud.down(e);               // no answer: as fromServer does
            q.forEach(function (job) { job.done(undefined); });
        }).then(function () { matchFly--; if (matchQ.length && !matchT) matchT = setTimeout(sendMatch, 0); });
    }
    /* (2.5) TMDB leaves some of its genres in English ("Kids", "Reality") or calls them oddly in French ("Familial") */
    var GENRE_WORDS = { fr: { 10751: "Famille", 10762: "Enfants", 10764: "T\u00e9l\u00e9r\u00e9alit\u00e9", 10763: "Actualit\u00e9s", 10767: "Talk-show", 10766: "Feuilleton", 10759: "Action et aventure", 10768: "Guerre et politique" },
                        es: { 10762: "Infantil" }, it: { 10762: "Bambini", 10764: "Reality" }, de: { 10762: "Kinder", 10763: "Nachrichten" }, pl: { 10762: "Dla dzieci" }, pt: { 10762: "Infantil" }, tr: { 10762: "\u00c7ocuk" } };
    function genreName(g) { var l = GENRE_WORDS[TV.lang]; return l && l[g.id] || (TV.hant ? TV.toHant(g.name) : g.name); }
    /* The trailer in your language first, then its teaser, then the English trailer (#39) */
    function pickTrailer(list) {
        var vids = (list || []).filter(function (v) { return v.site === "YouTube"; });
        function pick(lang, type) { return vids.filter(function (v) { return v.type === type && (!lang || v.iso_639_1 === lang); }).sort(function (a, b) { return (b.official ? 1 : 0) - (a.official ? 1 : 0); })[0]; }
        var t = pick(TV.lang, "Trailer") || pick(TV.lang, "Teaser") || pick("en", "Trailer") || pick("", "Trailer") || pick("", "Teaser");
        return t ? t.key : "";
    }
    function detailsHere(kind, id, cover) {
        var lang = TV.askLocale, art = artNow();
        return tmdb("/" + kind + "/" + id, "language=" + lang + "&append_to_response=credits,external_ids,images,videos,keywords" + (art === "orig" || ART_IN[TV.lang] ? ",translations" : "") + "&include_image_language=" + (art === "orig" ? ALL_ART : TV.lang + ",en,null") + "&include_video_language=" + TV.lang + ",en,null").then(function (d) {
            var needEn = !d.overview && TV.lang !== "en";
            // (Portugal: TMDB has far fewer of its texts than Brazil's, asked before the English one)
            if (needEn && TV.langKey === "pt-pt") return tmdb("/" + kind + "/" + id, "language=pt-BR").then(function (br) { d.overview = br.overview; d.tagline = d.tagline || br.tagline; return d.overview ? d : english(); }, english);
            return needEn ? english() : d;
            function english() { return tmdb("/" + kind + "/" + id, "language=en-US").then(function (en) { d.overview = en.overview; d.tagline = d.tagline || en.tagline; return d; }, function () { return d; }); }
        }).then(function (d) {
            // (2.5.3, #188) its title in each country of the language (the same as title() of tools/data/worker.js)
            var ol = d.original_language || "", first = d.original_title || d.original_name || "", trs = d.translations && d.translations.translations || [], shown = d.title || d.name || "";
            function said(l, c) { for (var i = 0; i < trs.length; i++) if (trs[i].iso_639_1 === l && trs[i].iso_3166_1 === c) return trs[i].data || {}; return {}; }
            function named(x) { return x.title || x.name || ""; }
            var quebec = TV.lang === "fr" && art === "FR" ? named(said("fr", "CA")) : "", english = named(said("en", "US")) || (ol === "en" ? first : "");
            // a title with pictures of Quebec's own was sorted by TMDB's people: those under France are France's (Inception)
            var sorted = ["logos", "posters"].some(function (k) { return (d.images && d.images[k] || []).some(function (p) { return p && p.iso_639_1 === "fr" && p.iso_3166_1 === "CA"; }); });
            var sus = !sorted && !!quebec && S.fold(quebec) !== S.fold(shown) && !!english && S.fold(shown) === S.fold(english);
            if (art === "orig") { if (first && (ol === TV.lang || latin(first))) shown = first; else if (english) shown = english; }
            else if (art && art !== lang.split("-")[1]) {
                var tr = said(TV.lang, art);
                shown = named(tr) || shown; d.overview = tr.overview || d.overview; d.tagline = tr.tagline || d.tagline;
            }
            var poster = pickPoster(d.images, d.poster_path, ol, sus), ok = {};
            (d.images && d.images.posters || []).forEach(function (p) { if (p && p.file_path && (artOk(artRank(p, ol, sus)) || (p.iso_639_1 === ol && ol !== "fr"))) ok[fileOf(p.file_path)] = 1; });
            var imdbId = d.imdb_id || (d.external_ids && d.external_ids.imdb_id) || "";
            return imdbRating(kind, imdbId).then(function (rating) {
                var crew = d.credits && d.credits.crew || [];
                var directors = crew.filter(function (c) { return c.job === "Director"; }).slice(0, 2);
                if (!directors.length && d.created_by) directors = d.created_by.slice(0, 2);
                var director = directors.map(function (c) { return c.name; });
                return {
                    tmdbId: d.id, kind: kind, title: shown, original: first, sus: sus ? 1 : undefined, bad: cover && ok[fileOf(poster)] && !ok[cover] ? cover : undefined,
                    overview: d.overview || "", tagline: d.tagline || "",
                    year: parseInt(String(d.release_date || d.first_air_date || "").slice(0, 4), 10) || 0,
                    runtime: d.runtime || (d.episode_run_time && d.episode_run_time[0]) || 0,
                    genres: (d.genres || []).map(genreName).slice(0, 3),
                    backdrop: img(d.backdrop_path, "w1280"), poster: poster, logo: pickLogo(d.images, ol, sus),
                    imdbId: imdbId, imdb: rating, tmdb: d.vote_count > 20 ? Math.round(d.vote_average * 10) / 10 : 0,
                    cast: (d.credits && d.credits.cast || []).slice(0, 20).map(function (c) { return { id: c.id, name: c.name, role: c.character || "", photo: img(c.profile_path, "w185") }; }),
                    director: director, seasons: d.number_of_seasons || 0, trailer: pickTrailer(d.videos && d.videos.results),
                    collection: d.belongs_to_collection ? { id: d.belongs_to_collection.id, name: d.belongs_to_collection.name || "" } : null,
                    genreIds: (d.genres || []).map(function (g) { return g.id; }), lang: d.original_language || "", countries: TV.watchlog ? TV.watchlog.countries(d) : undefined,
                    kw: (d.keywords && (d.keywords.keywords || d.keywords.results) || []).map(function (k) { return k.id; }),
                    companies: (d.production_companies || []).slice(0, 3).map(function (c) { return c.id; }),
                    directors: directors.map(function (c) { return { id: c.id, name: c.name }; }),
                    cert: "", at: Date.now()
                };
            });
        });
    }

    /* (iPhone 08/12) A title's tall picture for a phone's Home (js/home.js): its poster without words (TMDB's posters in
       no language), the best liked; "" when it has none. Asked once, kept with the title's details.
       Only one people voted for: with no vote at all, "no language" is often only a poster nobody sorted, its own title
       drawn on it (The General, Metropolis), and the film's logo came over it */
    function tallArt(item) {
        return lookup(item).then(function (m) {
            if (!m || !m.tmdbId) return "";
            if (typeof m.bare === "string") return m.bare;
            return tmdb("/" + (m.kind === "tv" ? "tv" : "movie") + "/" + m.tmdbId + "/images", "include_image_language=null").then(function (j) {
                var p = (j && j.posters || []).filter(function (x) { return (!x.iso_639_1 || x.iso_639_1 === "xx") && x.vote_count > 0; })
                    .sort(function (a, b) { return (b.vote_average || 0) - (a.vote_average || 0) || (b.width || 0) - (a.width || 0); })[0];
                m.bare = p ? img(p.file_path, "w780") : "";
                TV.idb.set("meta:" + cacheKey(item), m);
                return m.bare;
            }, function () { return ""; });
        }, function () { return ""; });
    }

    /* (2.1.3, #111) A title's other posters, for a cover whose poster is missing or does not load (one kept 30 days can
       be gone from TMDB since): in your language, then English, then without words, the best liked first, four at most.
       Asked once, kept with the title's details; two at a time */
    var altFly = {}, altQ = [], altBusy = 0;
    function posters(item, m) {
        if (!on() || !m || !m.tmdbId) return Promise.resolve([]);
        if (m.posters) return Promise.resolve(m.posters);
        var k = m.kind + ":" + m.tmdbId;
        if (!altFly[k]) altFly[k] = new Promise(function (done) { altQ.push({ item: item, m: m, k: k, done: done }); altNext(); });
        return altFly[k];
    }
    function altNext() {
        if (altBusy >= 2 || !altQ.length) return;
        var job = altQ.pop(), m = job.m;            // the most recent first, as the covers' line
        altBusy++;
        tmdb("/" + (m.kind === "tv" ? "tv" : "movie") + "/" + m.tmdbId + "/images", "include_image_language=" + (artNow() === "orig" && m.lang && m.lang !== "en" ? m.lang : TV.lang) + ",en,null").then(function (j) {
            m.posters = rankPosters(j && j.posters, m.lang, m.sus).filter(function (p) { return artOk(artRank(p, m.lang, m.sus)); }).slice(0, 4).map(function (p) { return img(p.file_path, "w500"); });
            TV.idb.set("meta:" + cacheKey(job.item), m);
            return m.posters;
        }, function () { return []; }).then(function (list) {
            altBusy--;
            delete altFly[job.k];
            job.done(list);
            altNext();
        });
    }

    /* Everything about a movie or a series (item from data.js; tmdbId when the provider gives it; (2.4.2) own: the
       playlist's TMDB id, used when the name finds nothing, by APL TV's server in the same request) */
    /* (2.5.4) A public domain movie (js/freefilms.js) comes with its own TMDB id, from Wikidata: asked by that id first.
       By its name, The Haunted Castle of 1896 had the plot of a musical of 1960. The name is used when TMDB doesn't know
       the id, or when its year is another one (a film released again years later) */
    var badId = {};
    function lookup(item, tmdbId, own) {
        var free = item && /^free:/.test(item.url || "") && !(parseInt(tmdbId, 10) > 0) ? parseInt(item.tmdb, 10) || 0 : 0;
        if (!free || badId[free]) return ask(item, tmdbId, own);
        return ask(item, free).then(function (m) {
            var y = m && parseInt(m.year, 10) || 0;
            if (m && !(y && item.year && Math.abs(y - item.year) > 2)) return m;
            if (!m && Date.now() < tmdbDownUntil) return m;       // no answer for now: the id may be right
            badId[free] = 1;
            delete memo[cacheKey(item)];
            return ask(item, 0, own, true).then(function (byName) { return byName || m; });
        });
    }
    function ask(item, tmdbId, own, again) {
        if (!on() || !item) return Promise.resolve(null);
        tmdbId = parseInt(tmdbId, 10) || 0;          // a playlist's id written as text ("603") is the same title
        var key = cacheKey(item), fly = key + (tmdbId ? "#" + tmdbId : ""), tl = askedIn(), cover = coverFile(item);
        if (memo[key] && (!tmdbId || memo[key].tmdbId === tmdbId) && memo[key].tl === tl) return Promise.resolve(memo[key]);
        if (inflight[fly]) return inflight[fly];
        var kind = item.kind === "series" ? "tv" : "movie";
        var p = TV.idb.get("meta:" + key).then(function (saved) {
            /* Kept in the language it was asked in: an app in Italian showed the French descriptions it kept from before
               (Reddit); one in another language is asked again. (2.5.3) tl: that language, with the country; it was in lang,
               over the title's original language, which More Like This, Top Picks and Original Version read there. One kept
               before 2.5.3 stays good where the country changes nothing and the playlist's cover is not TMDB's */
            if (saved && !again && Date.now() - saved.at < MAX_AGE && (!tmdbId || saved.tmdbId === tmdbId) && (saved.none || saved.tl === tl || (!saved.tl && saved.lang === tl && !cover))) return saved;
            var t = providerSearchTitle(item);
            function byHand() {
                var id = tmdbId ? Promise.resolve({ id: tmdbId }) : search(kind, t.title || item.title, t.year || item.year);
                return id.then(function (r) {
                    if (!r) { var none = { none: true, at: Date.now() }; TV.idb.set("meta:" + key, none); return none; }
                    return details(kind, r.id, cover).then(function (m) { if (m) m.tl = tl; TV.idb.set("meta:" + key, m); return m; });
                });
            }
            if (!matchOk()) return byHand();
            // (2.4.2) with the other covers asked at the same time, in one request to APL TV's server (matchOne)
            return matchOne(kind, t.title || item.title, t.year || item.year, tmdbId, own, cover).then(function (m) {
                if (m === undefined) return byHand();
                if (own) ownTried[key + "#" + own] = 1;
                if (m.none) { var none = { none: true, at: Date.now() }; TV.idb.set("meta:" + key, none); return none; }
                keepCerts(kind, m);
                m.at = Date.now(); m.tl = tl;
                TV.idb.set("meta:" + key, m);
                return m;
            });
        }).then(function (m) {
            delete inflight[fly];
            m = m && !m.none ? m : null;
            memo[key] = m;
            imdbNote(key, m);
            if (m && TV.data && TV.data.checkTheme) TV.data.checkTheme(item, m);
            return m;
        }, function (e) { delete inflight[fly]; if (!e.down) TV.log("meta " + TV.folders.inLog(item) + ": " + e.message); return null; });
        inflight[fly] = p;
        return p;
    }

    /* (3.1, #198) Movies and Series sorted by IMDb's rating: the rating of every title met, kept by the title's own key (the
       rating x 10; 0: IMDb has none), since the details above are in memory only once their cover was shown. imdbFill asks for
       the ones of a list not known yet, through the same requests as the covers (20 titles each), 800 at most each time a
       list is opened (200 with Light Mode); it waits while a video plays. Gives how many it asks for. */
    var IMDB_MAX = 15000, imdbs = {}, imdbN = 0, imdbT = null, fillGen = 0, imdbTicks = 0;
    var imdbsReady = TV.idb.get("imdbs").then(function (o) { if (o && typeof o === "object") { imdbs = Object.assign(o, imdbs); imdbN = Object.keys(imdbs).length; imdbTicks++; } }, function () {});
    function imdbNote(key, m) {
        var v = m && m.imdb ? Math.round(parseFloat(m.imdb) * 10) || 0 : 0;
        if (imdbs[key] === v) return;
        imdbTicks++;
        if (imdbs[key] === undefined && ++imdbN > IMDB_MAX) { Object.keys(imdbs).slice(0, IMDB_MAX / 5).forEach(function (k) { delete imdbs[k]; }); imdbN = Object.keys(imdbs).length + 1; }
        imdbs[key] = v;
        clearTimeout(imdbT);
        imdbT = setTimeout(function () { TV.idb.set("imdbs", imdbs); }, 5000);
    }
    function imdbOf(item) {
        var key = cacheKey(item), m = memo[key];
        return m && m.imdb ? parseFloat(m.imdb) || 0 : (imdbs[key] || 0) / 10;
    }
    function imdbFill(items, alive, some) {
        if (!on()) return 0;
        var my = ++fillGen, i = 0, fly = 0, got = 0, told = 0, max = TV.SMALL ? 200 : 800;
        var q = items.filter(function (x) { var k = cacheKey(x), m = memo[k]; return !(m && m.imdb) && imdbs[k] === undefined; }).slice(0, max);
        function done() { fly--; got++; if (got - told >= 60 || (i >= q.length && !fly)) { told = got; if (my === fillGen && alive()) some(); } go(); }
        function go() {
            if (my !== fillGen || i >= q.length || !alive()) return;
            if (document.body.classList.contains("has-video")) { if (!fly) setTimeout(go, 3000); return; }
            if (fly > 20) return;               // the next twenty once these are nearly all there
            for (var n = 0; n < 20 && i < q.length; n++) { fly++; lookup(q[i++]).then(done, done); }
        }
        // (the ones kept from before are read first: at the very start they may not be there yet)
        if (q.length) imdbsReady.then(function () { q = q.filter(function (x) { return imdbs[cacheKey(x)] === undefined; }); if (!q.length) { if (alive()) some(); return; } go(); });
        return q.length;
    }

    /* An episode's intro, recap and end credits (IntroDB, community timestamps, by the series' IMDb id): the player offers
       to skip them. Kept for the session; nothing known is kept too, so it is asked once. */
    var segMemo = {};
    function segments(imdb, season, episode) {
        if (!/^tt\d+$/.test(imdb || "") || !(season >= 0) || !(episode >= 0)) return Promise.resolve(null);
        var k = imdb + ":" + season + ":" + episode;
        if (segMemo[k] !== undefined) return Promise.resolve(segMemo[k]);
        return TV.fetchJSON("https://api.introdb.app/segments?imdb_id=" + imdb + "&season=" + (+season) + "&episode=" + (+episode), { timeout: 8000 }).then(function (j) {
            function seg(x) { return x && x.end_sec > x.start_sec && x.end_sec - x.start_sec < 900 ? { start: +x.start_sec, end: +x.end_sec } : null; }
            var r = j ? { intro: seg(j.intro), recap: seg(j.recap), outro: seg(j.outro) } : null;
            if (r && !r.intro && !r.recap && !r.outro) r = null;
            segMemo[k] = r;
            return r;
        }, function (e) { if (!/HTTP 404/.test(e.message)) TV.log("introdb: " + e.message); segMemo[k] = null; return null; });
    }

    /* A rating Cinemeta did not have yet (often a new title): Cinemeta asked again 12 hours later. IMDb's own daily
       file through the helper is no longer used (2.0): it weighed on the TV, failed where the helper doesn't run (Tizen
       10, LG with an old Node: "imdb ratings: HTTP 502" in the reports), and Cinemeta gets IMDb's ratings anyway. */
    function fillImdb(key, m) {
        if (!m || !m.imdbId || m.imdb || (m.imdbTry && Date.now() - m.imdbTry < 12 * 3600 * 1000)) return null;
        m.imdbTry = Date.now();
        return imdbRating(m.kind, m.imdbId).then(function (r) {
            if (r) m.imdb = r;
            TV.idb.set("meta:" + key, m);
            return r ? m : null;
        });
    }

    /* Ratings for the covers on screen, a few at a time */
    var queue = [], running = 0, pumpLater = null, ownTried = {};
    /* (2.1.3, #111) The TMDB id the playlist gives with a title (Xtream's tmdb field, a media server's): the title's page
       finds it by that id (js/detail.js), so a cover its name did not find is looked up by it too (its cover stayed empty,
       its page had pictures) */
    function ownId(item) { var n = parseInt(item && item.tmdb, 10) || 0; return n > 0 && !(item._ref && item._ref.id) ? n : 0; }
    function want(item, cb) {
        var key = cacheKey(item), own = ownId(item);
        function done(m) {
            cb(m);
            var late = fillImdb(key, m);
            if (late) late.then(function (m2) { if (m2) { try { cb(m2); } catch (e) {} } });
        }
        if (key in memo && (memo[key] || !own || ownTried[key + "#" + own])) { done(memo[key]); return; }
        queue.push({ item: item, cb: done });
        pump();
    }
    function pump() {
        // (2.0.2) TMDB paused (429, or not answering): the line waits instead of failing through every cover
        var wait = tmdbDownUntil - Date.now();
        if (wait > 0) { if (!pumpLater) pumpLater = setTimeout(function () { pumpLater = null; pump(); }, wait + 200); return; }
        // (2.4.2) many at a time when APL TV's server takes them together (matchOne): one request for the covers on screen
        while (running < (matchOk() ? 40 : 4) && queue.length) {
            var job = queue.pop();                    // the most recent first: what was just put on screen
            running++;
            find(job).then(function (j) { return function (m) {
                running--;
                // (2.1.3, #111) not found while TMDB was paused (429): asked again after the pause, twice at most, where the
                // cover stayed empty until it was made again
                if (!m && Date.now() < tmdbDownUntil && (j.tries = (j.tries || 0) + 1) <= 2) { queue.push(j); pump(); return; }
                try { j.cb(m); } catch (e) {}
                pump();
            }; }(job));
        }
    }
    function find(job) {
        var item = job.item, own = ownId(item), key = cacheKey(item);
        return lookup(item, item._ref && item._ref.id, own).then(function (m) {
            if (m || !own || ownTried[key + "#" + own] || Date.now() < tmdbDownUntil) return m;
            ownTried[key + "#" + own] = 1;
            return lookup(item, own);
        });
    }
    function clearQueue() { queue = []; }

    /* A season's episodes from TMDB: names, plots and pictures in your language */
    function season(tvId, n) {
        if (!on() || !tvId) return Promise.resolve(null);
        var key = "season2:" + tvId + ":" + n + ":" + TV.langKey;
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < MAX_AGE) return saved;
            // (2.0) through the data server: TMDB's season without its crews and guest stars (a tenth of it)
            return fromServer("/v1/season?id=" + tvId + "&n=" + n, function () {
                return tmdb("/tv/" + tvId + "/season/" + n, "language=" + TV.askLocale).then(function (s) {
                    var eps = {};
                    (s.episodes || []).forEach(function (e) { eps[e.episode_number] = { name: e.name, overview: e.overview, still: img(e.still_path, "w500"), runtime: e.runtime || 0,
                        vote: e.vote_count ? Math.round(e.vote_average * 10) / 10 : 0, votes: e.vote_count || 0, air: e.air_date || "" }; });
                    return { eps: eps };
                });
            }).then(function (s) {
                var out = { at: Date.now(), eps: s.eps || {} };
                TV.idb.set(key, out);
                return out;
            });
        }).catch(function () { return null; });
    }

    /* (2.6) Who plays in an episode, its guests after the regulars (js/whois.js): [{ id, name, role, photo, guest }], kept 30
       days. Through the data server when it knows how (/v1/cast, 3 KB); else TMDB's own answer with this screen's key; else
       the season's (100 to 300 KB, the only one the server's older versions let through) */
    function episodeCast(tvId, s, e) {
        s = +s; e = +e;
        if (!on() || !tvId || !(s >= 0) || !(e >= 0)) return Promise.resolve(null);
        var key = "epcast:" + tvId + ":" + s + ":" + e + ":" + TV.langKey;
        function slim(l, guest) { return (l || []).filter(function (c) { return c && c.id && c.name; }).map(function (c) { return { id: c.id, name: c.name, role: c.character || "", photo: img(c.profile_path, "w185"), guest: guest }; }); }
        function made(cast, guests) { var seen = {}; return slim(cast, 0).slice(0, 14).concat(slim(guests, 1).slice(0, 16)).filter(function (c) { if (seen[c.id]) return false; seen[c.id] = 1; return true; }); }
        function here() {
            if (KEY) return tmdb("/tv/" + tvId + "/season/" + s + "/episode/" + e + "/credits", "language=" + TV.askLocale).then(function (j) { return made(j.cast, j.guest_stars); });
            return tmdb("/tv/" + tvId + "/season/" + s, "language=" + TV.askLocale + "&append_to_response=credits").then(function (j) {
                var ep = (j.episodes || []).filter(function (x) { return +x.episode_number === e; })[0];
                return made(j.credits && j.credits.cast, ep && ep.guest_stars);
            });
        }
        return TV.idb.get(key).then(function (saved) {
            if (saved && saved.l && Date.now() - saved.at < MAX_AGE) return saved.l;
            var has = TV.cloud && TV.cloud.ok() ? TV.cloud.info().then(function (i) { return !!(i && i.cast); }, function () { return false; }) : Promise.resolve(false);
            return has.then(function (yes) { return yes ? fromServer("/v1/cast?id=" + tvId + "&s=" + s + "&e=" + e, here).then(function (j) { return j.cast || j; }) : here(); }).then(function (l) {
                if (l.length) TV.idb.set(key, { at: Date.now(), l: l });
                return l;
            });
        }).catch(function (x) { TV.log("episode's cast: " + (x && x.message)); return null; });
    }

    /* (2.0) A series' last and next episode (TMDB), for Home's "New Episodes": kept 12 hours */
    function airing(tvId) {
        if (!on() || !tvId) return Promise.resolve(null);
        var key = "airing:" + tvId;
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 12 * 3600 * 1000) return saved;
            return tmdb("/tv/" + tvId, "language=" + TV.askLocale).then(function (d) {
                function ep(e) { return e ? { date: e.air_date || "", s: e.season_number, e: e.episode_number, name: e.name || "" } : null; }
                var out = { at: Date.now(), last: ep(d.last_episode_to_air), next: ep(d.next_episode_to_air), status: d.status || "", cc: (d.origin_country || [])[0] || "" };
                TV.idb.set(key, out);
                return out;
            });
        }).catch(function () { return null; });
    }

    /* (2.5, #181) The trailer of one season (TMDB keeps them apart from the series'): Season 2 of a series you go on with
       showed Season 1's. Your language first, then English; "" when TMDB has none. Kept a week */
    function seasonTrailer(tvId, n) {
        if (!on() || !tvId || !(n > 0)) return Promise.resolve("");
        var key = "strailer:" + tvId + ":" + n + ":" + TV.langKey;
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 7 * 86400000) return saved.k;
            return tmdb("/tv/" + tvId + "/season/" + n, "language=" + TV.askLocale + "&append_to_response=videos&include_video_language=" + TV.lang + ",en,null").then(function (s) {
                var v = pickTrailer(s.videos && s.videos.results);
                TV.idb.set(key, { at: Date.now(), k: v });
                return v;
            });
        }).catch(function () { return ""; });
    }

    /* (2.0.3) A TMDB list (trending, best rated, a genre) as titles { id, t, o, y, v, n }, each once. Through APL TV's
       server, all the lists asked within 40 ms go in one request (POST /v1/lists): each screen asked every page itself,
       about a hundred requests a day, which the server's free plan could not give many screens. With a key of its own,
       or a list the server leaves out (null), the pages are asked here one by one, as before. */
    function pageBrief(r) { return { id: r.id, t: r.title || r.name || "", o: r.original_title || r.original_name || "", y: parseInt(String(r.release_date || r.first_air_date || "").slice(0, 4), 10) || 0, v: r.vote_average || 0, n: r.vote_count || 0 }; }
    function pagesHere(path, qs, pages, noAdult) {
        // (3.2) failed: a page did not come (TMDB resting, no connection). The list is not kept for a week, and data.js asks again
        var ps = [], failed = false; for (var p = 1; p <= pages; p++) ps.push(p);
        return Promise.all(ps.map(function (p) {
            return tmdb(path, qs + "&page=" + p).then(function (j) { return j && j.results || []; }, function () { failed = true; return []; });
        })).then(function (all) {
            var list = [], seen = {};
            all.forEach(function (rs) { rs.forEach(function (r) { if (seen[r.id] || (noAdult && r.adult)) return; seen[r.id] = 1; list.push(pageBrief(r)); }); });
            if (failed) list.failed = true;
            return list;
        });
    }
    var listQ = [], listTimer = null;
    function listOf(path, qs, pages, noAdult) {
        if (KEY || !viaServer || !TV.cloud || !TV.cloud.ok() || Date.now() < tmdbDownUntil) return pagesHere(path, qs, pages, noAdult);
        return new Promise(function (done) {
            listQ.push({ path: path, qs: qs, pages: pages, noAdult: noAdult, done: done });
            if (!listTimer) listTimer = setTimeout(function () { sendLists(); }, 40);
        });
    }
    // the server reads a share of TMDB's pages per request: the lists it left out are asked again (up to 4 times in all)
    function sendLists(again, round) {
        var q = again || listQ; if (!again) { listQ = []; listTimer = null; }
        round = round || 1;
        function here(x) { pagesHere(x.path, x.qs, x.pages, x.noAdult).then(x.done); }
        TV.cloud.post("/v1/lists", { lists: q.map(function (x) { return { path: x.path, qs: x.qs, pages: x.pages, adult: !x.noAdult }; }) }, 30000).then(function (j) {
            var got = j && Array.isArray(j.lists) ? j.lists : [], n = 0, left = [];
            q.forEach(function (x, i) {
                var rows = got[i];
                if (!Array.isArray(rows)) { left.push(x); return; }
                n++;
                x.done(rows.map(function (r) { return { id: r[0], t: r[1] || "", o: r[2] === null || r[2] === undefined ? (r[1] || "") : r[2], y: r[3] || 0, v: r[4] || 0, n: r[5] || 0 }; }));
            });
            TV.log("TMDB lists from APL TV's server: " + n + " of " + q.length + (round > 1 ? " (request " + round + ")" : ""));
            if (!left.length) return;
            if (n && round < 4) setTimeout(function () { sendLists(left, round + 1); }, 300);
            else left.forEach(here);
        }, function (e) {
            slowDown(e, "APL TV's server");
            q.forEach(here);
        });
    }

    /* ---------- the best rated, with many votes ----------
       TMDB's titles rated by at least 1,500 people (series: 400), 300 of each. data.js finds them in your
       catalog and orders them by weighted rating, the formula of IMDb's Top 250:
         WR = (v x R + m x C) / (v + m)   R its rating, v its votes, C = 7.0, m = 3,000 (series: 1,000)
       A title rated 10 by three people stays far behind Breaking Bad's 8.9 from 15,000 people. */
    function topRated(kind) {
        if (!on()) return Promise.resolve([]);
        var key = "top:" + kind + ":" + TV.langKey, minVotes = kind === "movie" ? 1500 : 400;
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 7 * 86400 * 1000) return saved.list;
            return listOf("/discover/" + kind, "language=" + TV.askLocale + "&sort_by=vote_average.desc&vote_count.gte=" + minVotes + "&include_adult=false", 15, false).then(function (list) {
                if (list.length && !list.failed) TV.idb.set(key, { at: Date.now(), list: list });
                return list;
            });
        }).catch(function () { return []; });
    }

    /* What everyone is watching this week (TMDB's trending list, 100 titles), most popular first; data.js
       finds them in your catalog. Kept 12 hours. */
    function trending(kind) {
        if (!on()) return Promise.resolve([]);
        var key = "trend:" + kind + ":" + TV.langKey;
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 12 * 3600 * 1000) return saved.list;
            return listOf("/trending/" + kind + "/week", "language=" + TV.askLocale, 5, true).then(function (list) {
                if (list.length && !list.failed) TV.idb.set(key, { at: Date.now(), list: list });
                return list;
            });
        }).catch(function () { return []; });
    }

    /* (2.0) A title's extras from TMDB (making-of, behind the scenes, bloopers, clips, teasers), on YouTube: in your
       language and in English, the official ones first; kept a week */
    function extrasOf(kind, id, m) {
        if (!on() || !id) return Promise.resolve([]);
        var key = "extras:" + kind + ":" + id + ":" + TV.langKey;
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 7 * 86400 * 1000) return saved.list;
            // (2.4.2) with "More Like This" in one request to APL TV's server (moreOf); a server from before: TMDB's videos
            return moreOf(kind, id, m).then(function (b) {
                return b ? { results: b.videos || [] } : tmdb("/" + kind + "/" + id + "/videos", "include_video_language=" + TV.lang + ",en,null");
            }).then(function (j) {
                var order = { "Behind the Scenes": 0, "Featurette": 1, "Bloopers": 2, "Clip": 3, "Teaser": 4, "Trailer": 5 };
                var list = ((j && j.results) || []).filter(function (v) { return v.site === "YouTube" && v.key && order[v.type] !== undefined; })
                    .sort(function (a, b) { return (order[a.type] - order[b.type]) || ((b.official ? 1 : 0) - (a.official ? 1 : 0)); })
                    .slice(0, 16).map(function (v) { return { id: v.key, title: v.name || "", type: v.type }; });
                TV.idb.set(key, { at: Date.now(), list: list });
                return list;
            }, function () { return []; });
        });
    }
    /* TMDB's trending of the day (2.0, Home's Top 10 Today): kept 3 hours */
    function trendingToday(kind) {
        if (!on()) return Promise.resolve([]);
        var key = "trendday:" + kind + ":" + TV.langKey;
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 3 * 3600 * 1000) return saved.list;
            return listOf("/trending/" + kind + "/day", "language=" + TV.askLocale, 2, true).then(function (list) {
                if (list.length && !list.failed) TV.idb.set(key, { at: Date.now(), list: list });
                return list;
            });
        }).catch(function () { return []; });
    }

    /* ---------- genres (TMDB, the same database as the ratings) ----------
       The genres' names in your language, and for each genre its most popular titles (with enough votes to
       be real), 160 of them; data.js finds them in your catalog. Kept 7 days. */
    /* Smart categories TMDB has no genre for: anime (Japanese animation), K-drama, horror series (a keyword),
       studios (Ghibli, Pixar…), the platforms (Netflix, Apple TV…), languages (Bollywood…), the classics and the decades.
       A series' platform is the one that made it (its network). A movie's is the service that has it in your
       country now (wp: its TMDB "watch provider" ids, watchRegion() below): Netflix's own movies alone were too
       few to fill a row. A platform your country doesn't have stays out of the movies' list.
       sort: the classics and the decades by number of votes, the films everybody knows first.
       Classic Movies is every movie of your catalog from 1975 or before (data.js): this list only puts the
       best-known ones first. */
    function docs(words) { var q = "with_genres=99&with_keywords=" + words; return { name: "Documentary", q: { movie: q, tv: q }, votes: 5 }; }
    var SPECIAL = {
        anime: { name: "Anime", q: { movie: "with_genres=16&with_original_language=ja", tv: "with_genres=16&with_original_language=ja" } },
        kdrama: { name: "K-drama", q: { tv: "with_original_language=ko&with_genres=18" } },
        kmovie: { name: "Korean Cinema", q: { movie: "with_original_language=ko" } },
        horror: { name: "Horror", q: { tv: "with_keywords=315058" } },
        bolly: { name: "Bollywood", q: { movie: "with_original_language=hi" } },
        turkish: { name: "Turkish Series", q: { tv: "with_original_language=tr" } },
        xmas: { name: "Christmas", q: { movie: "with_keywords=207317", tv: "with_keywords=207317" } },
        truestory: { name: "True Stories", q: { movie: "with_keywords=9672" } },
        hero: { name: "Superheroes", q: { movie: "with_keywords=9715", tv: "with_keywords=9715" } },
        ghibli: { name: "Studio Ghibli", q: { movie: "with_companies=10342" } },
        pixar: { name: "Pixar", q: { movie: "with_companies=3" } },
        disney: { name: "Disney", q: { movie: "with_companies=2" } },
        marvel: { name: "Marvel", q: { movie: "with_companies=420" } },
        dreamworks: { name: "DreamWorks", q: { movie: "with_companies=521" } },
        a24: { name: "A24", q: { movie: "with_companies=41077" } },
        netflix: { name: "Netflix", q: { tv: "with_networks=213" }, wp: "8" },
        hbo: { name: "HBO Max", q: { tv: "with_networks=49|3186" }, wp: "1899" },
        appletv: { name: "Apple TV", q: { tv: "with_networks=2552" }, wp: "350" },
        disneyplus: { name: "Disney+", q: { tv: "with_networks=2739" }, wp: "337" },
        prime: { name: "Prime Video", q: { tv: "with_networks=1024" }, wp: "9|119" },
        paramount: { name: "Paramount+", q: { tv: "with_networks=4330" }, wp: "531|2303|2616" },
        canal: { name: "Canal+", q: { tv: "with_networks=285" }, wp: "381|2101" },
        classic: { name: "Classic Movies", q: { movie: "primary_release_date.lte=1975-12-31" }, sort: "vote_count.desc" },
        y70: { name: "The 70s", q: { movie: "primary_release_date.gte=1970-01-01&primary_release_date.lte=1979-12-31" }, sort: "vote_count.desc" },
        y80: { name: "The 80s", q: { movie: "primary_release_date.gte=1980-01-01&primary_release_date.lte=1989-12-31" }, sort: "vote_count.desc" },
        y90: { name: "The 90s", q: { movie: "primary_release_date.gte=1990-01-01&primary_release_date.lte=1999-12-31" }, sort: "vote_count.desc" },
        // (2.0) kids profiles: TMDB's family and animation films rated for the age (US ratings, the ones TMDB fills best),
        // and its series for children and families. The ratings named one by one: "certification.lte=G" also took the
        // films "NR" (not rated, below G for TMDB): Perfect Blue, a thriller for grown-ups, in a 7-year-old's Top 100
        kids7: { name: "Kids", kids: true, q: { movie: "certification_country=US&certification=G&with_genres=10751|16", tv: "with_genres=10762&without_genres=80|27|10768" }, sort: "popularity.desc" },
        kids12: { name: "Kids", kids: true, q: { movie: "certification_country=US&certification=G|PG&with_genres=10751|16|12", tv: "with_genres=10762|10751&without_genres=80|27|10768" }, sort: "popularity.desc" },
        kids15: { name: "Kids", kids: true, q: { movie: "certification_country=US&certification=G|PG|PG-13&without_genres=27|53", tv: "certification_country=US&certification=TV-Y|TV-Y7|TV-G|TV-PG|TV-14&with_genres=10762|10751|16|10759&without_genres=80|27" }, sort: "popularity.desc" },     // (2.1.3, #115) rated: Action & Adventure brought Game of Thrones and The Boys
        // (2.1.3, #115) a kids profile: every title rated up to its age in your country (Settings > Age Rating), not only
        // TMDB's children's and family genres: The Mandalorian (-12) and Lost (-10) were not in a 12-year-old's profile,
        // and its films could all miss. No horror under 15, whatever the rating says. 15 pages: what APL TV's server reads
        age7: { name: "Kids", kids: true, age: 7, pages: 15, sort: "vote_count.desc" },
        age12: { name: "Kids", kids: true, age: 12, pages: 15, sort: "vote_count.desc" },
        age15: { name: "Kids", kids: true, age: 15, pages: 15, sort: "vote_count.desc" },
        classictv: { name: "Classic Series", q: { tv: "first_air_date.lte=1999-12-31&without_genres=10763|10764|10767" }, sort: "vote_count.desc" },    // no news, reality or talk shows
        // (3.1, #200) Your Channels' themes and seasons (js/ownfind.js), never in the lists of genres; votes: fewer than for the others (a stand-up special has 30)
        standup: { name: "Stand-Up", q: { movie: "with_keywords=9716" }, votes: 5, pages: 12 },
        reality: { name: "Reality and Game Shows", q: { tv: "with_genres=10764&without_genres=10767|10763|99&without_keywords=1918|331674|6165" }, votes: 15, pages: 12 },      // no cooking, no wrestling
        cooking: { name: "Cooking", q: { tv: "with_genres=10764|99&with_keywords=1918|222083|182282|18293" }, votes: 3 },
        sportdoc: { name: "Sports Documentaries", q: { movie: "with_genres=99&with_keywords=159290|6075", tv: "with_genres=99&with_keywords=159290|6075&without_keywords=331674" }, votes: 8 },
        soccerdoc: { name: "Soccer Documentaries", q: { movie: "with_genres=99&with_keywords=13042", tv: "with_genres=99&with_keywords=13042" }, votes: 3, pages: 5 },
        xmasfeel: { name: "Christmas", q: { movie: "with_keywords=207317&with_genres=10751|16|35|10749|14&without_genres=27|53" }, votes: 40, pages: 15 },
        halloween: { name: "Halloween", q: { movie: "with_keywords=3335" }, votes: 60 },
        naturedoc: { name: "Nature", q: { movie: "with_genres=99&with_keywords=221355|18330", tv: "with_genres=99&with_keywords=221355|18330" }, votes: 5, pages: 5 },
        // (3.2, #200) the topics of a channel of documentaries (js/ownfind.js TOPICS)
        docwild: docs("221355|18330|9902|324404|18165|240494"),
        docsociety: docs("6078|181659|191509|238508|272851|290903|417"),
        doccrime: docs("33722|10714|161982|180668|9826"),
        dochistory: { name: "Documentary", q: { movie: "with_genres=99,36", tv: "with_genres=99&with_keywords=321490|1956|184134|280768|240139|325142" }, votes: 5 },
        docscience: docs("287067|325892|1576|310|10160|3664|6016|6012"),
        docspace: docs("9882|1432|191132|15325|4270|160330|41608|204390|191092"),
        docpeople: docs("5565|345747|345513|6562")
    };
    var GENRES = {
        movie: [28, 35, 18, 27, "x:anime", 53, 878, 16, 12, 80, 10751, 14, 10749, 9648, "x:netflix", "x:appletv", "x:prime", "x:disneyplus", "x:hbo", "x:paramount", "x:canal",
                "x:classic", "x:y70", "x:y80", "x:y90", "x:hero", "x:truestory", "x:kmovie", "x:bolly", 99, 10752, 36, 37, 10402,
                "x:xmas", "x:ghibli", "x:pixar", "x:disney", "x:marvel", "x:dreamworks", "x:a24"],
        tv: [18, 35, "x:anime", "x:kdrama", "x:horror", 80, 10759, 10765, 9648, "x:netflix", "x:hbo", "x:appletv", "x:disneyplus", "x:prime", "x:paramount", "x:canal",
             "x:classictv", 16, 10751, 10762, 99, 10764, "x:turkish", "x:xmas", "x:hero", 10768, 37, 10766]
    };
    function special(id) { return String(id).indexOf("x:") === 0 && SPECIAL[String(id).slice(2)] || String(id).indexOf("u:") === 0 && userCollection(String(id).slice(2)) || null; }
    /* (2.0, #65) Your own collections (Settings > Home > New Collection): "u:<id>", TMDB's titles that fit your choices
       (original language, genre, rating, years), then the ones your catalog has, like a genre */
    function userCollection(id) {
        var l = TV.pref("collections"), c = Array.isArray(l) ? l.filter(function (x) { return x && x.id === id; })[0] : null;
        if (!c) return null;
        var both = [], mv = [], tv = [];
        if (c.lang) both.push("with_original_language=" + c.lang);
        if (c.genre) both.push("with_genres=" + c.genre);
        if (c.rating) both.push("vote_average.gte=" + c.rating);
        if (c.from) { mv.push("primary_release_date.gte=" + c.from + "-01-01"); tv.push("first_air_date.gte=" + c.from + "-01-01"); }
        if (c.to) { mv.push("primary_release_date.lte=" + c.to + "-12-31"); tv.push("first_air_date.lte=" + c.to + "-12-31"); }
        var sortOf = c.sort === "rating" ? { movie: "vote_average.desc", tv: "vote_average.desc" } : c.sort === "new" ? { movie: "primary_release_date.desc", tv: "first_air_date.desc" } : null;
        return { name: c.name, q: { movie: both.concat(mv).join("&") || "sort_by=popularity.desc", tv: both.concat(tv).join("&") || "sort_by=popularity.desc" }, sortOf: sortOf, user: true };
    }
    /* The country for "what's on Netflix": the one chosen in Settings for the age ratings, or the screen's.
       Any country here, not only the twelve with age rules (Poland too). */
    function watchRegion() {
        var p = TV.pref("ageRegion");
        if (p && p !== "auto") return p;
        var nl = String(global.navigator && (global.navigator.language || global.navigator.userLanguage) || ""), m = nl.match(/[-_]([A-Za-z]{2})$/);
        if (m && nl.slice(0, 2).toLowerCase() === TV.lang) return m[1].toUpperCase();
        return { fr: "FR", pl: "PL", de: "DE", es: "ES", it: "IT", nl: "NL", pt: "PT" }[TV.lang] || "US";
    }
    function filterOf(kind, id) {
        var sp = special(id);
        if (!sp) return "with_genres=" + id;
        if (kind === "movie" && sp.wp) return "with_watch_providers=" + sp.wp + "&watch_region=" + watchRegion() + "&with_watch_monetization_types=flatrate";
        return sp.q && sp.q[kind] || "";
    }
    function genres(kind) {
        if (!on()) return Promise.resolve([]);
        var cc = watchRegion(), key = "genres4:" + kind + ":" + TV.langKey + (kind === "movie" ? ":" + cc : "");
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < MAX_AGE) return saved.list;
            // the movies' platforms: only the services sold in your country (if TMDB can't say, all of them)
            var services = kind === "movie" ? tmdb("/watch/providers/movie", "watch_region=" + cc).then(null, function () { return null; }) : null;
            return Promise.all([tmdb("/genre/" + kind + "/list", "language=" + TV.askLocale), services]).then(function (r) {
                var j = r[0], names = {}, here = null;
                if (r[1] && r[1].results) { here = {}; r[1].results.forEach(function (s) { here[s.provider_id] = 1; }); }
                (j.genres || []).forEach(function (g) { names[g.id] = genreName(g); });
                GENRES[kind].forEach(function (id) {
                    var sp = special(id);
                    if (!sp || !filterOf(kind, id)) return;
                    if (kind === "movie" && sp.wp && here && !sp.wp.split("|").some(function (w) { return here[w]; })) return;
                    names[id] = TV.t(sp.name);
                });
                var list = GENRES[kind].filter(function (id) { return names[id]; }).map(function (id) { return { id: id, name: names[id] }; });
                if (list.length && !list.failed) TV.idb.set(key, { at: Date.now(), list: list });
                return list;
            });
        }).catch(function () { return []; });
    }
    /* (2.1.3, #115) each country's ratings, from TMDB (kept a month): a kids profile's titles are the ones rated up to its
       age there, named one by one (never TMDB's "NR", not rated, nor an exempt or adult one) */
    var certLists = {};
    /* (2.2.1, #118) APL TV's server doesn't pass TMDB's lists of ratings on ("not_found"): without them every kids
       profile's "rated up to its age" list was empty, and only the cartoons and family films of x:kids stayed (no
       Lost, no The 100, few "Tous publics" films). Each country's ratings, here: a rating TMDB doesn't use only finds
       nothing. Canada's A (adults) and E (exempt) are left out of a kids list below. */
    var CERTS = {
        movie: { US: "G PG PG-13 R NC-17", FR: "TP U 10 12 16 18", DE: "0 6 12 16 18", CH: "0 6 12 16 18", GB: "U PG 12A 12 15 18 R18",
                 ES: "APTA A 7 12 16 18", IT: "T 6+ 14+ 18+ VM14 VM18", NL: "AL 6 9 12 14 16 18", BE: "AL KT 6 9 12 14 16 18",
                 PT: "M/3 M/4 M/6 M/12 M/14 M/16 M/18", BR: "L 10 12 14 16 18", CA: "G PG 14A 18A R" },
        tv: { US: "TV-Y TV-Y7 TV-G TV-PG TV-14 TV-MA", FR: "TP 10 12 16 18", DE: "0 6 12 16 18", CH: "0 6 12 16 18", GB: "U PG 12 15 18",
              ES: "TP APTA 7 10 12 13 16 18", IT: "T 6+ 12 14+ 18+ VM12 VM14 VM18", NL: "AL 6 9 12 14 16 18", BE: "AL KT 6 9 12 14 16 18",
              PT: "T 10 12 14 16 18 M/3 M/6 M/12 M/14 M/16 M/18", BR: "L 10 12 14 16 18", CA: "C C8 G PG 14+ 18+" }
    };
    function certsHere(kind) {
        var out = {}, l = CERTS[kind] || {};
        Object.keys(l).forEach(function (cc) { out[cc] = l[cc].split(" ").map(function (v) { return { certification: v }; }); });
        return out;
    }
    function certList(kind) {
        if (certLists[kind]) return certLists[kind];
        var key = "certlist:" + kind;
        certLists[kind] = TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 30 * 86400 * 1000) return saved.c;
            return tmdb("/certification/" + kind + "/list").then(function (j) {
                var c = j && j.certifications || {};
                if (Object.keys(c).length) TV.idb.set(key, { at: Date.now(), c: c });
                return Object.keys(c).length ? c : certsHere(kind);
            });
        }).catch(function () { return certsHere(kind); });
        return certLists[kind];
    }
    /* The ratings up to an age in a country, as a TMDB filter; above: the ones over it (the titles to leave out) */
    function ageFilter(kind, age, cc, above) {
        return certList(kind).then(function (all) { return certPick(all[cc] || certsHere(kind)[cc] || [], cc, age, above); });
    }
    function certPick(list, cc, age, above) {
        var seen = {}, ok = list.map(function (x) { return x.certification; }).filter(function (v) {
            if (seen[v]) return false;
            seen[v] = 1;
            if (cc === "CA" && /^(E|EXEMPT|NR|A)$/i.test(v)) return false;
            var n = minAge(cc, v); return n >= 0 && (above ? n > age : n <= age);
        });
        return ok.length ? "certification_country=" + cc + "&certification=" + ok.map(encodeURIComponent).join("|") + (!above && age < 15 ? "&without_genres=27" : "") : "";
    }
    /* (2.4, #137) A streaming service's page (js/person.js): all it offers, not only Home's row. Its own series (its network)
       and what it streams in your country (TMDB's watch providers, movies and series), 15 pages of each, the most popular first */
    function platformAll(kind, pid) {
        var sp = SPECIAL[pid], big = { pages: 15 }, lists = [];
        if (kind === "tv" && sp.q && sp.q.tv) lists.push(titlesFor(kind, "x:" + pid + ":own", big, sp.q.tv));
        lists.push(titlesFor(kind, "x:" + pid + ":wp", big, "with_watch_providers=" + sp.wp + "&watch_region=" + watchRegion() + "&with_watch_monetization_types=flatrate"));
        return Promise.all(lists).then(function (r) {
            var seen = {}, out = [];
            r.forEach(function (l) { l.forEach(function (x) { if (!seen[x.id]) { seen[x.id] = 1; out.push(x); } }); });
            return out;
        });
    }
    function genreTitles(kind, id) {
        if (!on()) return Promise.resolve([]);
        var all = /^x:([a-z]+):all$/.exec(String(id));
        if (all && SPECIAL[all[1]] && SPECIAL[all[1]].wp) return platformAll(kind, all[1]);
        var sp = special(id);
        if (sp && sp.age) return ageTitles(kind, id, sp);
        if (sp && sp.kids) {
            // (2.4, #135) the cartoons and family series too lose the titles over the age (their list asks no rating)
            var age = parseInt(String(id).replace(/\D/g, ""), 10) || 12;
            return Promise.all([titlesFor(kind, id, sp, filterOf(kind, id)), kidDeny(kind, age)]).then(function (r) { return kidMerge([r[0]], r[1]); });
        }
        return titlesFor(kind, id, sp, filterOf(kind, id));
    }
    /* (2.4, #135) A kids profile's lists, read period by period: APL TV's server gives 300 titles a list (15 pages), and
       France alone rates more than 6,000 films up to 12. Maleficent: Mistress of Evil (Tous publics) was in neither the
       300 most voted nor the 300 most popular, so it was missing. Each period now brings its own 300. */
    var KID_YEARS = {
        movie: [[0, 1979], [1980, 1994], [1995, 2004], [2005, 2011], [2012, 2016], [2017, 2020], [2021, 2023], [2024, 0]],
        tv: [[0, 1999], [2000, 2009], [2010, 2014], [2015, 2017], [2018, 2019], [2020, 2021], [2022, 2023], [2024, 0]],
        // the US's TV-MA series: 300 to 560 a period from 2015, one year each so that none is left out
        tvDeny: [[0, 1999], [2000, 2009], [2010, 2014], [2015, 2016], [2017, 2018], [2019, 2019], [2020, 2020], [2021, 2021], [2022, 2022], [2023, 2023], [2024, 2024], [2025, 0]]
    };
    function yearsQs(kind, y) {
        var f = kind === "tv" ? "first_air_date" : "primary_release_date", out = [];
        if (y[0]) out.push(f + ".gte=" + y[0] + "-01-01");
        if (y[1]) out.push(f + ".lte=" + y[1] + "-12-31");
        return out.join("&");
    }
    /* The lists a kids profile reads (f: TMDB filters, "" when the country has none). Allowed: rated up to the age in your
       country, each period, and the most popular now; then the titles your country doesn't rate, by the US's ratings
       (the UK's for the US: Chaplin's The Kid is only "NR" there, U in the UK). Left out ("deny"): the titles over the
       age in your country (a series rated both -10 and -16 in France, New Amsterdam, was in the -12 list), and the ones
       for grown-ups in the US. tools/kids-ages-check.js tries it on TMDB's own ratings. */
    function kidPlan(kind, f) {
        var out = [], mine = f.mine || f.second;
        function sliced(filter, deny, tag) {
            if (!filter) return;
            (deny && KID_YEARS[kind + "Deny"] || KID_YEARS[kind]).forEach(function (y, i) { out.push({ key: tag + i, filter: filter + "&" + yearsQs(kind, y), sort: "vote_count.desc", deny: deny }); });
            out.push({ key: tag + "p", filter: filter, sort: "popularity.desc", deny: deny });
        }
        sliced(f.over, true, "o");
        sliced(f.usOver, true, "u");
        sliced(mine, false, "m");
        if (f.mine && f.second) {
            out.push({ key: "s0", filter: f.second + "&" + yearsQs(kind, KID_YEARS[kind][0]), sort: "vote_count.desc", deny: false });     // the old films most of all
            out.push({ key: "s", filter: f.second, sort: "vote_count.desc", deny: false });
            out.push({ key: "sp", filter: f.second, sort: "popularity.desc", deny: false });
        }
        return out;
    }
    /* The titles allowed, after the ones left out: these come first, marked "bad", so that data.js gives them the copies
       of the catalog with their name (Gossip Girl of 2021, -18, before the one of 2007) and keeps them out */
    function kidMerge(allow, deny) {
        var bad = {}, seen = {}, out = [];
        deny.forEach(function (x) { if (bad[x.id]) return; bad[x.id] = 1; out.push({ id: x.id, t: x.t, o: x.o, y: x.y, v: x.v, n: x.n, bad: 1 }); });
        allow.forEach(function (l) { l.forEach(function (x) { if (bad[x.id] || seen[x.id]) return; seen[x.id] = 1; out.push(x); }); });
        return out;
    }
    /* Two lists at a time, one after the other: the server reads 40 pages a request, and lists it leaves out are asked
       again page by page, which its limit of requests a minute stops */
    function inTurn(kind, id, plan) {
        var got = [], i = 0;
        function next() {
            if (i >= plan.length) return Promise.resolve(got);
            var two = plan.slice(i, i + 2); i += 2;
            return Promise.all(two.map(function (p) {
                var s = { kids: true, pages: 15, sort: p.sort };
                return titlesFor(kind, id + ":" + p.key, s, p.filter).then(function (l) { got.push({ p: p, list: l }); });
            })).then(next);
        }
        return next();
    }
    var denyMemo = {};
    function kidDeny(kind, age) {
        var cc = ageCountry(), k = kind + ":" + age + ":" + cc;
        if (!denyMemo[k]) denyMemo[k] = Promise.all([ageFilter(kind, age, cc, true), cc === "US" ? "" : ageFilter(kind, age <= 7 ? 8 : 14, "US", true)]).then(function (f) {
            return inTurn(kind, "x:deny" + age, kidPlan(kind, { over: f[0], usOver: f[1] })).then(function (r) {
                var out = [];
                r.forEach(function (x) { out = out.concat(x.list); });
                return out;
            });
        });
        return denyMemo[k];
    }
    /* Rated up to the age in your country, and not for grown-ups in the US (TMDB's ratings there are the fullest): France
       gives -12 to Pulp Fiction, Game of Thrones and Dexter, the US R and TV-MA. The Mandalorian (-12, TV-14) and Lost
       (-10, TV-14) stay. A country with no ratings at TMDB: the US alone.
       (2.2.1, #118) Each list read twice (the most voted, then the most popular now: 15 pages each is what APL TV's
       server reads), and the US's grown-up titles taken out rather than kept only when also in the US's own top list:
       two top lists crossed lost most titles on the way. */
    function ageTitles(kind, id, sp) {
        var cc = ageCountry();
        // (2.4, #135) every period, the titles your country doesn't rate, and the ones over the age left out (kidPlan)
        return Promise.all([ageFilter(kind, sp.age, cc), ageFilter(kind, sp.age, cc === "US" ? "GB" : "US"), kidDeny(kind, sp.age)]).then(function (f) {
            return inTurn(kind, id, kidPlan(kind, { mine: f[0], second: f[1] })).then(function (r) {
                return kidMerge(r.map(function (x) { return x.list; }), f[2]);
            });
        });
    }
    function titlesFor(kind, id, sp, filter) {
        var key = "genre:" + kind + ":" + id + ":" + TV.langKey + (filter.indexOf("watch_region=") >= 0 ? ":" + watchRegion() : "") + (sp && (sp.user || sp.kids) ? ":" + filter + ":" + (sp.sortOf ? sp.sortOf[kind] : "") : "");    // a kids list kept by its query: one kept before this fix is not used
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 7 * 86400 * 1000) return saved.list;
            if (!filter) return [];
            return listOf("/discover/" + kind, "language=" + TV.askLocale + "&" + filter + "&sort_by=" + (sp && (sp.sortOf ? sp.sortOf[kind] : sp.sort) || "popularity.desc") +
                          "&vote_count.gte=" + (sp && sp.votes || (kind === "movie" ? (sp ? 80 : 150) : (sp ? 30 : 60))) + "&include_adult=false", sp && sp.pages || 8, false).then(function (list) {
                if (list.length && !list.failed) TV.idb.set(key, { at: Date.now(), list: list });
                return list;
            });
        }).catch(function () { return []; });
    }

    /* ---------- "More Like This": TMDB's recommendations, then similar titles; and a movie's saga ---------- */
    /* (2.4.2) A title page's four lists and its extras in one request to APL TV's server (/v1/more, tools/data/worker.js):
       a title page made five requests for them. Asked once for both (similar, extrasOf); null when
       the server is from before 2.4.2 (/v1/info without more), down or failing: the lists are asked one by one there. */
    var moreP = {};
    function moreOf(kind, id, m) {
        if (!TV.cloud || !TV.cloud.ok() || serverHas("more") !== true || Date.now() < tmdbDownUntil) return Promise.resolve(null);
        var k = kind + ":" + id + ":" + TV.langKey;
        if (moreP[k]) return moreP[k];
        var studio = m && m.companies && m.companies[0] || "";
        moreP[k] = TV.cloud.get("/v1/more?kind=" + kind + "&id=" + id + "&studio=" + studio + "&lang=" + TV.lang + "&locale=" + TV.askLocale,
            { timeout: 20000, noProxy: true, headers: KEY ? { "X-TMDB-Key": KEY } : undefined }).then(function (j) {
            return j && typeof j === "object" && Array.isArray(j.rec) ? j : null;
        }, function (e) { slowDown(e, "APL TV's server"); delete moreP[k]; return null; });
        return moreP[k];
    }
    function brief(r) {
        return { id: r.id, t: r.title || r.name || "", o: r.original_title || r.original_name || "", y: parseInt(String(r.release_date || r.first_air_date || "").slice(0, 4), 10) || 0,
                 v: r.vote_average || 0, n: r.vote_count || 0, g: r.genre_ids || [], l: r.original_language || "" };
    }
    /* TMDB's recommendations alone are weak (for Spirited Away, Totoro comes 13th). So the candidates are
       ranked again: the same studio first when it shares a genre (the other Ghibli films for Spirited Away),
       then genres in common, the same original language (anime with anime, K-drama with K-drama), how
       well known each one is, and TMDB's own order. */
    function similar(kind, m) {
        var id = m && m.tmdbId;
        if (!on() || !id) return Promise.resolve([]);
        var key = "similar2:" + kind + ":" + id + ":" + TV.langKey;
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 7 * 86400 * 1000) return saved.list;
            var p = "language=" + TV.askLocale, studio = (m.companies || [])[0];
            return moreOf(kind, id, m).then(function (b) {
                // (2.4.2) the four lists in the server's one answer (moreOf); a server from before: asked one by one
                if (b) return [b.rec || [], b.rec2 || [], b.sim || [], b.studio || []];
                var asks = [tmdb("/" + kind + "/" + id + "/recommendations", p + "&page=1"), tmdb("/" + kind + "/" + id + "/recommendations", p + "&page=2"), tmdb("/" + kind + "/" + id + "/similar", p + "&page=1"),
                            studio ? tmdb("/discover/" + kind, p + "&with_companies=" + studio + "&sort_by=vote_count.desc&page=1") : Promise.resolve(null)];
                return Promise.all(asks.map(function (q) { return q.then(function (j) { return j && j.results || []; }, function () { return []; }); }));
            }).then(function (all) {
                var genres = m.genreIds || [], score = {}, byId = {};
                function add(r, s) {
                    if (r.id === id) return;
                    var b = byId[r.id] || (byId[r.id] = brief(r)), common = 0;
                    b.g.forEach(function (g) { if (genres.indexOf(g) >= 0) common++; });
                    if (s.studio && !common) return;                  // the same studio but nothing alike: left out
                    var x = s.base + common * 6 + (m.lang && b.l === m.lang ? 5 : 0) + Math.min(8, Math.log(1 + b.n));
                    score[r.id] = Math.max(score[r.id] || 0, x) + (score[r.id] ? 6 : 0);   // found by two ways: a bonus
                }
                all[0].forEach(function (r, i) { add(r, { base: 30 - i * 0.6 }); });
                all[1].forEach(function (r, i) { add(r, { base: 18 - i * 0.6 }); });
                all[2].forEach(function (r, i) { add(r, { base: 14 - i * 0.4 }); });
                all[3].forEach(function (r, i) { add(r, { base: 40 - i * 0.8, studio: true }); });
                var list = Object.keys(score).sort(function (a, b) { return score[b] - score[a]; }).map(function (k) { return byId[k]; });
                TV.idb.set(key, { at: Date.now(), list: list });
                return list;
            });
        }).catch(function () { return []; });
    }
    /* (2.0) Suggestions worth giving: well rated by enough people (TMDB's marks run higher than IMDb's: 6.5 there is
       about 6 on IMDb, the badge you see), one title per saga ("twilight" for Twilight and The Twilight Saga: New
       Moon), none of the saga of the title you are on (its own row shows them). When that leaves fewer than min,
       one per saga only. */
    var SAGA_STOP = { the: 1, and: 1, les: 1, des: 1, from: 1, with: 1, this: 1, that: 1, what: 1, when: 1, your: 1, story: 1, movie: 1, part: 1, saga: 1 };
    function sagaWord(t) { var w = TV.smart.fold(t || "").split(/[^a-z0-9]+/); for (var i = 0; i < w.length; i++) if (w[i].length >= 4 && !SAGA_STOP[w[i]]) return w[i]; return w.join(" "); }
    function goodOnes(list, min, not) {
        function pass(strict) {
            var sagas = {}, out = [];
            if (not) sagas[sagaWord(not)] = 1;
            list.forEach(function (b) {
                if (strict && (b.n >= 300 ? b.v < 6.5 : (b.n >= 60 && b.v < 6.3))) return;
                var sg = sagaWord(b.t || b.o);
                if (sagas[sg]) return;
                sagas[sg] = 1; out.push(b);
            });
            return out;
        }
        var out = pass(true);
        return out.length >= (min || 8) ? out : pass(false);
    }
    /* A director's other movies (or a creator's other series), the best known first */
    function byPerson(pid, kind) {
        return person(pid).then(function (p) {
            if (!p) return [];
            var seen = {}, out = [];
            p.credits.filter(function (c) { return (c.role === "Director" || c.role === "Creator") && c.kind === kind; })
                .sort(function (a, b) { return b.pop - a.pop; }).forEach(function (c) { var k = c.t + c.y; if (!seen[k]) { seen[k] = 1; out.push(c); } });
            return out;
        });
    }
    function collection(id) {
        if (!on() || !id) return Promise.resolve([]);
        var key = "saga:" + id + ":" + TV.langKey;
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 7 * 86400 * 1000) return saved.list;
            return tmdb("/collection/" + id, "language=" + TV.askLocale).then(function (c) {
                var list = (c.parts || []).slice().sort(function (a, b) { return String(a.release_date || "9").localeCompare(String(b.release_date || "9")); }).map(brief);
                TV.idb.set(key, { at: Date.now(), list: list });
                return list;
            });
        }).catch(function () { return []; });
    }

    /* (2.6) js/releases.js: the movies to come, with their dates. id: a saga's (its movies not out yet); "": the ones your
       country waits for most, in theaters in the coming three months. Kept 12 hours */
    function coming(id) {
        if (!on()) return Promise.resolve([]);
        var cc = watchRegion(), key = "coming:" + (id || cc) + ":" + TV.langKey, day = function (n) { return new Date(Date.now() + n * 86400000).toISOString().slice(0, 10); };
        function film(r) { var b = brief(r); return { id: b.id, t: b.t, o: b.o, y: b.y, d: r.release_date || "", p: img(r.poster_path, "w342"), v: String(r.overview || "").slice(0, 700), n: r.popularity || 0 }; }
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 12 * 3600000) return saved.list;
            var q = "language=" + TV.askLocale + "&region=" + cc + "&include_adult=false&with_release_type=2%7C3&release_date.gte=" + day(-2) + "&release_date.lte=" + day(92) + "&sort_by=popularity.desc&page=";
            return (id ? tmdb("/collection/" + id, "language=" + TV.askLocale).then(function (c) { return c.parts || []; })
                       : Promise.all([tmdb("/discover/movie", q + 1), tmdb("/discover/movie", q + 2)]).then(function (l) { return (l[0].results || []).concat(l[1].results || []); })).then(function (l) {
                // an old film back in theaters is not one to come
                var list = l.map(film).filter(function (r) { return r.t && r.d >= day(-3) && (id || r.p); });
                if (id || list.length) TV.idb.set(key, { at: Date.now(), list: list });
                return list;
            });
        }).catch(function () { var none = []; none.failed = true; return none; });           // js/releases.js asks again
    }
    /* (3.1, #209) the new series of the coming three months, the most awaited first (Series > Calendar, js/releases.js): no
       news, no talk nor reality shows, with a poster, and a name your letters can write. Kept 12 hours */
    function comingSeries() {
        if (!on()) return Promise.resolve([]);
        var key = "comingtv2:" + TV.langKey, day = function (n) { return new Date(Date.now() + n * 86400000).toISOString().slice(0, 10); };
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 12 * 3600000) return saved.list;
            var q = "language=" + TV.askLocale + "&include_adult=false&include_null_first_air_dates=false&without_genres=10763%2C10764%2C10767&first_air_date.gte=" + day(-2) + "&first_air_date.lte=" + day(92) + "&sort_by=popularity.desc&page=";
            return Promise.all([1, 2, 3].map(function (n) { return tmdb("/discover/tv", q + n); })).then(function (l) {
                // TMDB's popularity alone put the daily and short series of a few countries first: yours and the ones in
                // English count in full, the languages of the series shown everywhere for more than half, the others less
                var mine = String(TV.lang).slice(0, 2), wide = { ko: 1, ja: 1, es: 1, fr: 1, de: 1, it: 1, da: 1, sv: 1, no: 1 };
                function weight(r) { var c = r.original_language || ""; return (r.popularity || 0) * (c === "en" || c === mine ? 1 : wide[c] ? 0.6 : 0.2); }
                var list = [].concat.apply([], l.map(function (x) { return x.results || []; })).filter(function (r) { return r.poster_path && r.first_air_date && readable(r.name || ""); })
                    .sort(function (a, b) { return weight(b) - weight(a); }).slice(0, 28)
                    .map(function (r) { var b = brief(r); return { id: b.id, k: "tv", t: b.t, o: b.o, y: b.y, d: r.first_air_date, c: (r.origin_country || [])[0] || "", p: img(r.poster_path, "w342"), v: String(r.overview || "").slice(0, 700), n: r.popularity || 0 }; });
                if (list.length && !list.failed) TV.idb.set(key, { at: Date.now(), list: list });
                return list;
            });
        }).catch(function () { var none = []; none.failed = true; return none; });
    }
    // the day it comes to theaters and home (digital, else disc) in your country, else the first of the big ones: { theater, home }
    function releaseDays(id) {
        return tmdb("/movie/" + id + "/release_dates").then(function (j) {
            var by = {}, cc = watchRegion();
            (j && j.results || []).forEach(function (r) { by[r.iso_3166_1] = r.release_dates || []; });
            function first(l, types) { var d = ""; (l || []).forEach(function (x) { var k = String(x.release_date || "").slice(0, 10); if (types.indexOf(x.type) >= 0 && k && (!d || k < d)) d = k; }); return d; }
            return { theater: first(by[cc], [3, 2]) || first(by.US, [3, 2]), home: first(by[cc], [4]) || first(by[cc], [5]) || first(by.US, [4]) };
        });
    }

    /* ---------- themes you can hide (Settings > Hidden Themes) ----------
       Each theme is a set of TMDB keywords (horror for movies: its genre). Titles tagged with one of them are
       found two ways: TMDB's best known titles of the theme, matched in your catalog at start-up; and any
       other title whose information arrives with one of the keywords. */
    var THEMES = {
        lgbt: { name: "LGBTQ+", kw: [158718, 363345, 264386, 290527, 250606, 329968, 824, 258533, 337701, 367506, 376382, 239239, 355881, 275157, 10180, 15136, 265777, 9833, 1862, 382157, 240305, 163037, 346769, 253337, 387912, 362383] },
        sex: { name: "Sex and Nudity", kw: [281741, 256466, 267122, 302868, 298666, 10031, 155301] },
        adultanim: { name: "Adult Animation", kw: [161919] },
        gore: { name: "Gore", kw: [10292, 344603, 367142, 381001] },
        violence: { name: "Violence and Torture", kw: [312898, 262404, 13006, 157714] },
        abuse: { name: "Sexual Violence and Abuse", kw: [570, 171662, 15241, 739, 264551, 184988, 516, 11925] },
        suicide: { name: "Suicide and Self-Harm", kw: [236, 233130] },
        drugs: { name: "Drugs", kw: [14964, 1803, 156117] },
        alcohol: { name: "Alcohol", kw: [567, 7464, 15237, 33457] },
        smoking: { name: "Smoking", kw: [919] },
        horror: { name: "Horror", kw: [315058], genre: 27 },
        occult: { name: "Occult and Paranormal", kw: [156174, 3099, 5545, 40931, 15001, 9853, 11627] },
        zombies: { name: "Zombies", kw: [12377, 186565] },
        killers: { name: "Serial Killers", kw: [10714, 227428] },
        war: { name: "War", kw: [273967], genre: 10752, tvGenre: 10768 },
        religion: { name: "Religion", kw: [11001, 186, 187] },
        politics: { name: "Politics", kw: [6078] },
        animals: { name: "Animal Cruelty", kw: [205685, 344244] }
    };
    /* The provider's own categories with a hidden theme in their name go too ("FR| LGBT", "Horreur"…) */
    var THEME_WORDS = {
        lgbt: /(^|[^a-z])(lgbt\w*|queer|gays?|lesbi\w*|pride|transgen\w*|homosex\w*)([^a-z]|$)/i,
        sex: /(^|[^a-z])(erotic\w*|[ée]rotique\w*|sexy|nudit\w*|xxx)([^a-z]|$)/i,
        adultanim: /(^|[^a-z])(adult animation|animation adulte)([^a-z]|$)/i,
        horror: /(^|[^a-z])(horreur|horror|[ée]pouvante)([^a-z]|$)/i,
        war: /(^|[^a-z])(guerre|war|militaire|military)([^a-z]|$)/i,
        religion: /(^|[^a-z])(religi\w*|chr[ée]tien\w*|islam\w*|biblique|bible|spirituel\w*)([^a-z]|$)/i,
        occult: /(^|[^a-z])(paranormal|occult\w*|surnaturel\w*)([^a-z]|$)/i,
        zombies: /zombie/i, gore: /(^|[^a-z])gore([^a-z]|$)/i, drugs: /(^|[^a-z])(drogues?|drugs?)([^a-z]|$)/i
    };
    function themeWords(theme) { return THEME_WORDS[theme] || null; }
    function themes() { return Object.keys(THEMES).map(function (id) { return { id: id, name: TV.t(THEMES[id].name) }; }); }
    function themeMatch(theme, m) {
        var t = THEMES[theme];
        if (!t || !m) return false;
        if (t.genre && m.kind === "movie" && (m.genreIds || []).indexOf(t.genre) >= 0) return true;
        if (t.tvGenre && m.kind === "tv" && (m.genreIds || []).indexOf(t.tvGenre) >= 0) return true;
        for (var i = 0; i < (m.kw || []).length; i++) if (t.kw.indexOf(m.kw[i]) >= 0) return true;
        return false;
    }
    function themeTitles(theme, kind) {
        var t = THEMES[theme];
        if (!on() || !t) return Promise.resolve([]);
        var key = "theme2:" + theme + ":" + kind + ":" + TV.langKey;
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < 7 * 86400 * 1000) return saved.list;
            // the best known titles of the theme, and the recent ones (what "New" rows show)
            var filter = t.genre && kind === "movie" ? "with_genres=" + t.genre : (t.tvGenre && kind === "tv" ? "with_genres=" + t.tvGenre : "with_keywords=" + t.kw.join("|")), asks = [];
            var since = new Date(Date.now() - 2 * 365 * 86400000).toISOString().slice(0, 10), dateKey = kind === "movie" ? "primary_release_date.gte=" : "first_air_date.gte=";
            for (var p = 1; p <= 12; p++) asks.push("&page=" + p);
            for (var q = 1; q <= 6; q++) asks.push("&" + dateKey + since + "&page=" + q);
            return Promise.all(asks.map(function (a) {
                return tmdb("/discover/" + kind, "language=" + TV.askLocale + "&" + filter + "&sort_by=popularity.desc" + a).then(function (j) { return j && j.results || []; }, function () { return []; });
            })).then(function (all) {
                var list = [], seen = {};
                all.forEach(function (rs) { rs.forEach(function (r) { if (!seen[r.id]) { seen[r.id] = 1; list.push(brief(r)); } }); });
                if (list.length && !list.failed) TV.idb.set(key, { at: Date.now(), list: list });
                return list;
            });
        }).catch(function () { return []; });
    }

    /* ---------- a person: photo, biography, and everything they played in or directed ---------- */
    function person(id) {
        if (!on() || !id) return Promise.resolve(null);
        var key = "person2:" + id + ":" + TV.langKey;
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < MAX_AGE) return saved;
            return tmdb("/person/" + id, "language=" + TV.askLocale + "&append_to_response=combined_credits").then(function (p) {
                var bio = p.biography ? Promise.resolve(p.biography) : (TV.lang !== "en" ? tmdb("/person/" + id, "language=en-US").then(function (e) { return e.biography || ""; }, function () { return ""; }) : Promise.resolve(""));
                return bio.then(function (b) {
                    var cc = p.combined_credits || {}, credits = [];
                    (cc.cast || []).forEach(function (c) { credits.push(credit(c, c.character || "")); });
                    (cc.crew || []).forEach(function (c) { if (c.job === "Director" || c.job === "Creator") credits.push(credit(c, c.job)); });
                    var out = { at: Date.now(), id: p.id, name: p.name, photo: img(p.profile_path, "h632"), bio: b, dept: p.known_for_department || "", gender: p.gender || 0,
                                birthday: p.birthday || "", deathday: p.deathday || "", place: p.place_of_birth || "", credits: credits };
                    TV.idb.set(key, out);
                    return out;
                });
            });
        }).catch(function (e) { TV.log("person " + id + ": " + e.message); return null; });
    }
    function credit(c, role) {
        return { id: c.id, kind: c.media_type === "tv" ? "tv" : "movie", t: c.title || c.name || "", o: c.original_title || c.original_name || "",
                 y: parseInt(String(c.release_date || c.first_air_date || "").slice(0, 4), 10) || 0, pop: c.popularity || 0, role: role, eps: c.episode_count || 0 };
    }

    /* ---------- age ratings: each country its own rules ----------
       TMDB gives a movie's rating per country and per release (cinema, DVD, TV…): the cinema one first.
       A series has one rating per country. Kept 30 days. Shown for the country of the screen (or the one
       chosen in Settings); if that country has none, the US one with "US" in front. */
    var COUNTRIES = ["FR", "BE", "CH", "CA", "US", "GB", "DE", "ES", "IT", "NL", "PT", "BR"];
    var certMemo = {}, RELEASE_ORDER = [3, 2, 4, 5, 1, 6];
    function certs(kind, id) {
        if (!on() || !id) return Promise.resolve(null);
        var key = "cert:" + kind + ":" + id;
        if (certMemo[key]) return Promise.resolve(certMemo[key]);
        return TV.idb.get(key).then(function (saved) {
            if (saved && Date.now() - saved.at < MAX_AGE) return saved.c;
            return tmdb("/" + kind + "/" + id + (kind === "tv" ? "/content_ratings" : "/release_dates")).then(function (j) {
                var out = {};
                (j && j.results || []).forEach(function (r) {
                    var cc = r.iso_3166_1;
                    if (kind === "tv") { if (r.rating) out[cc] = r.rating; return; }
                    var best = "", rank = 99;
                    (r.release_dates || []).forEach(function (d) {
                        if (!d.certification) return;
                        var k = RELEASE_ORDER.indexOf(d.type); if (k < 0) k = 9;
                        if (k < rank) { rank = k; best = d.certification; }
                    });
                    if (best) out[cc] = best;
                });
                out._k = kind;
                TV.idb.set(key, { at: Date.now(), c: out });
                return out;
            });
        }).then(function (c) { certMemo[key] = c || {}; return certMemo[key]; }).catch(function () { return null; });
    }
    /* Automatic: the region of the screen's language ("fr-BE" -> BE); French alone -> France, English alone ->
       United States. (Tizen's own "country" answers en_US on a French screen: not used.) */
    function ageCountry() {
        var p = TV.pref("ageRegion");
        if (p && p !== "auto") return p;
        var nl = String(global.navigator && (global.navigator.language || global.navigator.userLanguage) || ""), m = nl.match(/[-_]([A-Za-z]{2})$/);
        if (m && COUNTRIES.indexOf(m[1].toUpperCase()) >= 0 && nl.slice(0, 2).toLowerCase() === TV.lang) return m[1].toUpperCase();
        return { fr: "FR", de: "DE", es: "ES", it: "IT", nl: "NL", pt: "PT" }[TV.lang] || "US";
    }
    /* The rating as people know it in that country, and how strict it is (0 all, 1 some, 2 teens, 3 adults) */
    function ageLabel(cc, v) {
        var s = String(v).trim(), up = s.toUpperCase(), n = parseInt(s.replace(/\D/g, ""), 10) || 0, label = s, lvl = 0;
        if (/^(TP|U|AL|T|0|G|APTA|A|L|TV-Y|TV-G|E|ALL)$/.test(up)) { lvl = 0; label = cc === "FR" ? TV.t("All Ages") : (cc === "DE" ? "FSK 0" : s); }
        else if (cc === "FR") { label = "-" + n; }
        else if (cc === "DE") { label = "FSK " + n; }
        else if (cc === "IT" && up === "VM14") { label = "14+"; n = 14; }
        else if (cc === "IT" && up === "VM18") { label = "18+"; n = 18; }
        if (/^(R|NC-17|TV-MA|X|R18|18A|18\+)$/.test(up)) n = Math.max(n, 17);
        if (/^(PG-13|TV-14|14A|14\+|12A)$/.test(up)) n = Math.max(n, 13);
        if (/^(PG|TV-PG|KT|TV-Y7)$/.test(up)) n = Math.max(n, 7);
        if (lvl === 0 && n) lvl = n >= 17 ? 3 : n >= 15 ? 2 : n >= 12 ? 1 : 0;
        if (n >= 16 && n < 17) lvl = 2;
        if (n >= 18) lvl = 3;
        return { label: label, lvl: lvl };
    }
    /* No official rating in your country: the age another country gives (its neighbours first), written the
       way your country writes it (PG-13 in the US -> -12 in France, R -> -16, TV-MA -> -16). */
    var NEAR = { FR: ["BE", "CH", "CA", "DE", "NL", "ES", "IT", "GB"], BE: ["FR", "NL", "DE"], CH: ["DE", "FR", "IT"], CA: ["US", "FR"], US: ["CA", "GB"],
                 GB: ["IE", "US", "NL"], DE: ["CH", "NL", "FR"], ES: ["PT", "FR", "IT"], IT: ["FR", "ES", "DE"], NL: ["BE", "DE", "GB"], PT: ["ES", "BR", "FR"], BR: ["PT", "US"] };
    var ANY = ["DE", "GB", "NL", "FR", "ES", "IT", "CA", "BR", "US"];
    function minAge(cc, v) {
        var up = String(v).toUpperCase().trim(), n = parseInt(up.replace(/^M\//, "").replace(/\D/g, ""), 10);
        var named = { G: 0, U: 0, TP: 0, AL: 0, KT: 0, T: 0, L: 0, APTA: 0, A: 0, "TV-Y": 0, "TV-G": 0, C: 0, E: 0,
                      PG: 8, "TV-Y7": 7, C8: 8, "TV-PG": 10, "PG-13": 13, "TV-14": 14, "14A": 14, "12A": 12, R: 17, "TV-MA": 17, "NC-17": 18, "18A": 18, R18: 18, X: 18,
                      VM14: 14, VM18: 18 };
        if (named[up] !== undefined) return cc === "CA" && up === "R" ? 18 : named[up];
        return isNaN(n) ? -1 : n;
    }
    /* The big banner of Home shows only titles without an adult rating (PG-13 at most in the US, under 18 in
       the UK and Germany): an "all audiences" film can still have a racy backdrop (Charlie Wilson's War: all
       audiences in France, R in the US). Rows and search keep everything. On LG, and in the screen saver
       everywhere: all audiences only (allAges, below). */
    var bannerMemo = {};
    function bannerSafe(item) {
        if (!item) return Promise.resolve(false);
        if (bannerMemo[item.id] !== undefined) return Promise.resolve(bannerMemo[item.id]);
        return lookup(item).then(function (m) {
            if (!m || !m.tmdbId) return true;                 // nothing known about it: kept
            return certs(item.kind === "series" ? "tv" : "movie", m.tmdbId).then(function (c) {
                var worst = 0;
                ["US", "GB", "DE", "FR", ageCountry()].forEach(function (cc) { if (c && c[cc]) worst = Math.max(worst, minAge(cc, c[cc])); });
                return worst < 17;
            });
        }).then(function (ok) { bannerMemo[item.id] = ok; return ok; }, function () { return true; });
    }
    /* All audiences only: the screen saver everywhere, and on LG the big banner of Home (the titles it
       recommends). Every rating known for the title, in the screen's country and in the big ones (US, UK,
       Germany, France), is for all ages: Tous publics, U, G, PG, FSK 0 or 6. Not -10, -12, PG-13, 12A, FSK 12
       and above. A title with no known rating stays out. */
    var allMemo = {};
    function forAll(c) {
        var worst = -1;
        ["US", "GB", "DE", "FR", ageCountry()].forEach(function (cc) {
            if (c && rated(c[cc])) worst = Math.max(worst, minAge(cc, c[cc]));
        });
        return worst >= 0 && worst < 10;
    }
    /* A store's package (TV.STORE) says it is for all ages: it plays the trailers and the extras of the titles rated for all
       audiences, and of no other. m: what lookup() found. Everywhere else: every title */
    function trailerOk(m) {
        if (!TV.STORE) return Promise.resolve(true);
        if (!m || !m.tmdbId) return Promise.resolve(false);
        return certs(m.kind === "tv" ? "tv" : "movie", m.tmdbId).then(forAll, function () { return false; });
    }
    function allAges(item) {
        if (!item) return Promise.resolve(false);
        if (allMemo[item.id] !== undefined) return Promise.resolve(allMemo[item.id]);
        return lookup(item).then(function (m) {
            if (!m || !m.tmdbId) return false;
            return certs(item.kind === "series" ? "tv" : "movie", m.tmdbId).then(forAll);
        }).then(function (ok) { allMemo[item.id] = ok; return ok; }, function () { return null; });          // (2.5) no answer (the network): neither yes nor no
    }
    var underAdult = bannerSafe, underMemo = bannerMemo, bannerStrict = !!TV.WEBOS;
    if (bannerStrict) { bannerSafe = allAges; bannerMemo = allMemo; }
    /* (2.5) not even three titles for all audiences in this catalog: the other screens' rule, rather than no banner at all */
    function bannerLoose() { bannerSafe = underAdult; bannerMemo = underMemo; bannerStrict = false; }
    function bannerKnown(item) { return item ? bannerMemo[item.id] : undefined; }
    function inScale(cc, n, kind) {
        if (cc === "FR") return n < 10 ? "TP" : n < 12 ? "10" : n < 16 ? "12" : n < 18 ? "16" : "18";
        if (cc === "US") return kind === "tv" ? (n <= 6 ? "TV-G" : n <= 10 ? "TV-PG" : n <= 14 ? "TV-14" : "TV-MA") : (n === 0 ? "G" : n < 13 ? "PG" : n < 17 ? "PG-13" : n < 18 ? "R" : "NC-17");
        if (cc === "GB") return n === 0 ? "U" : n < 12 ? "PG" : n < 15 ? "12A" : n < 18 ? "15" : "18";
        if (cc === "DE" || cc === "CH") return n < 6 ? "0" : n < 12 ? "6" : n < 16 ? "12" : n < 18 ? "16" : "18";
        if (cc === "CA") return n === 0 ? "G" : n < 14 ? "PG" : n < 18 ? "14A" : "18A";
        if (cc === "IT") return n < 6 ? "T" : n < 14 ? "6+" : n < 18 ? "14+" : "18+";
        if (cc === "ES") return n === 0 ? "APTA" : n < 12 ? "7" : n < 16 ? "12" : n < 18 ? "16" : "18";
        if (cc === "BE" || cc === "NL") return n === 0 ? "AL" : n < 9 ? "6" : n < 12 ? "9" : n < 14 ? "12" : n < 16 ? "14" : n < 18 ? "16" : "18";
        if (cc === "PT") return n < 6 ? "M/3" : n < 12 ? "M/6" : n < 14 ? "M/12" : n < 16 ? "M/14" : n < 18 ? "M/16" : "M/18";
        if (cc === "BR") return n === 0 ? "L" : n < 12 ? "10" : n < 14 ? "12" : n < 16 ? "14" : n < 18 ? "16" : "18";
        return n ? n + "+" : "0";
    }
    /* "NR" (not rated), "N/A", "Unrated", "-": no rating */
    function rated(v) { return !!v && !/^(NR|N\/A|NA|UNRATED|NOT RATED|-|EXEMPT|E)$/i.test(String(v).trim()); }
    function certBadge(c) {
        if (!c) return "";
        var cc = ageCountry(), v = rated(c[cc]) ? c[cc] : null;
        if (!v) {
            /* (2.2.1) the middle age of the other countries, not the first one found: Chaplin's The Kid (1921), not rated
               in the US, took Canada's odd "R" at TMDB and showed NC-17 (all ages everywhere else) */
            var order = (NEAR[cc] || []).concat(ANY), seen = {}, ages = [];
            order.forEach(function (o) {
                if (seen[o] || !rated(c[o])) return;
                seen[o] = 1;
                var n = minAge(o, c[o]); if (n >= 0) ages.push(n);
            });
            if (!ages.length) return "";
            ages.sort(function (a, b) { return a - b; });
            v = inScale(cc, ages[Math.floor((ages.length - 1) / 2)], c._k);
        }
        var a = ageLabel(cc, v);
        return "<span class='age age--" + a.lvl + "'>" + esc0(a.label) + "</span>";
    }
    function esc0(s) { return String(s).replace(/[&<>"]/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]; }); }

    /* "7.8" with a decimal comma in French and Polish */
    function fmt(n) { return n ? n.toFixed(1).replace(".", TV.lang === "fr" || TV.lang === "es" || TV.lang === "pl" || TV.lang === "it" || TV.lang === "pt" || TV.lang === "de" || TV.lang === "tr" ? "," : ".") : ""; }
    function known(item) { return memo[cacheKey(item)] || null; }      // what is already known, without asking TMDB
    function imdbBadge(n) { return n ? '<span class="imdb"><b>IMDb</b><span>' + fmt(n) + "</span></span>" : ""; }

    /* (2.0.1) memory short (js/core.js TV.memoryLow): the details of the titles seen go (asked again when you open one) */
    if (TV.onMemoryLow) TV.onMemoryLow(function () {
        var n = Object.keys(memo).length;
        if (n < 200) return "";
        memo = {}; certMemo = {};
        return n + " titles' details";
    });
    function setKey(k) {
        KEY = String(k || "").trim() || (global.TV_KEYS && global.TV_KEYS.tmdb) || "";
        viaServer = !KEY;
        memo = {}; inflight = {}; certMemo = {};
    }
    function testKey(k) {
        return TV.fetchJSON(API + "/configuration?api_key=" + encodeURIComponent(String(k || "").trim()), { timeout: 12000, noProxy: true }).then(function (j) { return !!(j && j.images); }, function () { return false; });
    }
    TV.meta = { progAbout: progAbout, comingSeries: comingSeries, imdbOf: imdbOf, imdbFill: imdbFill, imdbTick: function () { return imdbTicks; }, imdbKnown: function (x) { return imdbs[cacheKey(x)] !== undefined; }, episodeCast: episodeCast, goodOnes: goodOnes, sagaWord: sagaWord, coming: coming, releaseDays: releaseDays, pause: function () { return Math.max(0, tmdbDownUntil - Date.now()); }, airing: airing, extrasOf: extrasOf, trendingToday: trendingToday, segments: segments, setKey: setKey, testKey: testKey, keySource: function () { return global.TV_KEYS && global.TV_KEYS.tmdb ? "setup" : (TV.load("tmdbKey", "") ? "settings" : (viaServer ? "server" : "")); }, certs: certs, certBadge: certBadge, ageCountries: COUNTRIES, ageCountry: ageCountry, themeWords: themeWords, themes: themes, themeMatch: themeMatch, themeTitles: themeTitles, bannerSafe: function (item) { return bannerSafe(item); }, bannerStrict: function () { return bannerStrict; }, bannerLoose: bannerLoose, bannerKnown: bannerKnown, allAges: allAges, forAll: forAll, trailerOk: trailerOk, similar: similar, byPerson: byPerson, collection: collection, genres: genres, genreTitles: genreTitles, topRated: topRated, trending: trending, person: person, lookup: lookup, tallArt: tallArt, posters: posters, imdbIdOf: imdbIdOf, searchTitles: searchTitles, progArt: progArt, backdropOf: backdropOf, want: want, clearQueue: clearQueue, season: season, img: img, fmt: fmt, imdbBadge: imdbBadge, known: known, enabled: on, lookupTitle: lookupTitle };
    // (2.4) js/nuvio.js: a provider's TMDB request answered here (the key, this screen's or APL TV's server's, never given to it)
    TV.meta.ask = tmdb;
    TV.meta.known = known; TV.meta.cover = cover; TV.meta.wrongCover = wrongCover; TV.meta.artIn = ART_IN; TV.meta.artHere = artHere;          // (2.5.3, #188) js/ui.js, js/settings.js
    TV.meta.seasonTrailer = seasonTrailer; TV.meta.watchRegion = watchRegion;
    TV.meta.listOf = listOf;          // (2.6) js/ask.js: a wish's titles, all its pages in one request
})(window);

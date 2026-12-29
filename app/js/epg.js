/* ============================================================
   epg.js: the TV guide.
   - Main way: the XMLTV guide of each source (Xtream's xmltv.php, or the
     M3U's url-tvg), read by the helper service and cut to your channels
     and to the next 24 hours. Channels without a guide id are matched by
     name. Kept in IndexedDB, refreshed every 3 hours.
   - Fallback for Xtream (no helper, or no XMLTV): the server's short
     guide, channel by channel, only for the channels on screen.
   Programme = [start ms, stop ms, title, description].
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, S = TV.smart;
    // (2.3) "+1 h", "-2 h", "No Shift": a guide's time shift (Settings > the playlist, a channel's TV Guide menu)
    TV.shiftLabel = function (h) { return !h ? TV.t("No Shift") : TV.t("{n} h", { n: (h > 0 ? "+" : "") + h }); };
    var progs = {};               // "srcId|epgId" -> programmes, sorted
    var byName = {};              // "srcId|folded name" -> "srcId|epgId"
    var shortDone = {};           // channel id -> time of the last short-guide request
    var extra = {};               // channel id -> programmes from a public guide (channels the provider has none for)
    var mine = {};                // channel id -> programmes from your own guides (Settings > TV Guide > Your Guides, #26)
    var listeners = [], loading = null, loadedAt = 0;
    // (#179) how often the guide is read again: every 3 hours, or as chosen (Settings > TV Guide)
    function maxAge() { var h = +TV.pref("guideEvery"); return (h > 0 ? h : 3) * 3600 * 1000; }
    /* How far the guide goes, in hours (Settings > TV Guide > Past Programs, Upcoming Programs). 0: not chosen, as before
       (2 hours back, a day on) */
    function backH() { var h = +TV.pref("guideBack"); return h > 2 ? h : 0; }
    function aheadH() { var h = +TV.pref("guideAhead"); return h > 24 ? h : 0; }
    function backMs() { return (backH() || 2) * 3600000; }
    function aheadMs() { return (aheadH() || 24) * 3600000; }
    function span() { return backH() + "/" + aheadH(); }
    // days chosen: the helper reads the guide again when its copy does not hold them (never for anyone else, a match far away for one)
    function wide() { return !!(backH() || aheadH()); }

    function onUpdate(fn) { listeners.push(fn); }
    function fireNow() { if (TV.mark) TV.mark("guide"); listeners.forEach(function (fn) { try { fn(); } catch (e) {} }); }
    var fire = TV.debounce(fireNow, 1500);

    /* A channel's guide chosen by hand (hold OK on a channel > TV Guide): { src, id } a channel of the
       provider's guide, or { ch } the programmes of another channel of your lists. Kept in the settings. */
    var guideNames = {};          // srcId -> { epgId: name }: every channel of the provider's guide, to choose from
    function epgMap() { return TV.pref("epgMap") || {}; }
    function chosen(ch) { return (ch && epgMap()[ch.id]) || null; }
    function setChannelGuide(ch, v) {
        var o = epgMap(), m = {}, k;
        for (k in o) m[k] = o[k];
        if (v) m[ch.id] = v; else delete m[ch.id];
        TV.setPref("epgMap", m);
        fire();
    }
    function viaOther(ch) {
        var c = chosen(ch);
        if (c && c.ch && c.ch !== ch.id) { var other = TV.data.channel(c.ch); if (other) return other; }
        return ch;
    }
    function guideSearch(text) {
        var words = S.fold(text).split(/\s+/).filter(Boolean), out = [];
        Object.keys(guideNames).forEach(function (src) {
            var names = guideNames[src];
            Object.keys(names).forEach(function (id) {
                if (out.length >= 60) return;
                var f = S.fold(names[id] + " " + id);
                for (var i = 0; i < words.length; i++) if (f.indexOf(words[i]) < 0) return;
                out.push({ src: src, id: id, name: names[id] });
            });
        });
        return out.sort(function (a, b) { return a.name.length - b.name.length; });
    }
    function keyOf(ch) {
        var c = chosen(ch);
        if (c && c.id) return (c.src || ch.src) + "|" + c.id;
        if (ch.epg) { var k = ch.src + "|" + ch.epg; if (progs[k]) return k; }
        // the folded name kept on the channel (never saved): S.fold for every channel at every look was the most of the
        // time the guide, the channel lists and Sports spent finding programmes
        var nm = ch.cname || ch.name;
        if (ch._gn !== nm) { ch._gf = S.fold(nm); ch._gn = nm; }
        var n = byName[ch.src + "|" + ch._gf];
        return n || (ch.epg ? ch.src + "|" + ch.epg : null);
    }
    /* Whether a channel has programmes, without unpacking them */
    /* A channel's programmes: your guides first when you chose so, then the provider's, the public guides, yours */
    /* (S7 08/12) a provider's guide with nothing left for today (its file is old, or the download failed and the copy kept
       is from days ago) gives an empty list: it no longer hides the public guide, which had TF1's programmes all along */
    function filled(c) { return c && (c.n !== undefined ? c.n > 0 : c.length > 0) ? c : null; }
    var fromProv = false, fromMerged = false, merged = {}, mergedN = 0;
    /* Supplemental listings are already in UTC. Apply any provider shift before combining, so the
       source's shift never moves the supplemental schedule. A channel's own shift applies to both. */
    function withPpv(v, own, base, prov) {
        var pp = TV.ppvGuide && TV.ppvGuide.get(v);
        if (!pp || !pp.length || chosen(own || v)) return null;
        var a = shiftOf(own || v, v, prov), b = shiftOf(own || v, v, false);
        var key = (own || v).id, m = merged[key];
        if (m && m.base === base && m.pp === pp && m.a === a && m.b === b) return m.list;
        function listAt(c, shift) {
            if (!c) return [];
            var l = c.n === undefined ? c : expand(c);
            return shift ? shifted(l, shift) : l;
        }
        var result = TV.ppvGuide.merge(listAt(base, a), listAt(pp, b));
        if (++mergedN > 256) { merged = {}; mergedN = 1; }
        merged[key] = { base: base, pp: pp, a: a, b: b, list: result };
        return result;
    }
    function pick(v, own) {
        if (!v) return null;
        var k = keyOf(v), first = TV.pref("myGuidesFirst") && mine[v.id], prov;
        fromProv = false; fromMerged = false;
        if (first) return first;
        prov = filled(k && progs[k]) || filled(progs["id|" + v.id]);
        fromProv = !!prov;
        var base = prov || extra[v.id] || mine[v.id] || null;
        var pp = withPpv(v, own, base, !!prov);
        if (pp) { fromProv = false; fromMerged = true; return pp; }
        return base;
    }
    /* (2.3) A guide an hour or more off (the programme it says at 20:00 is on at 21:00): moved by the hours set on the
       channel (hold OK on it > Guide Time Shift), or else by its playlist's (Settings > the playlist > Guide Time Shift)
       and the M3U's own tvg-shift, those two for the provider's guide only (the public guides are right). In ms. */
    function shiftOf(own, ch, prov) {
        var m = TV.pref("guideShiftCh"), h = m && own && m[own.id], src;
        if (typeof h === "number") return h * 3600000;
        if (!prov || !ch) return 0;
        src = TV.data.sourceOf(ch);
        return ((src && +src.guideShift || 0) + (+ch.tsh || 0)) * 3600000;
    }
    // the programmes moved (kept with the list: drawn again and again)
    function shifted(c, ms) {
        var l = !c ? null : c.n !== undefined ? (c.n ? expand(c) : null) : c;
        if (!ms || !l) return l;
        if (l._sh === ms && l._sa) return l._sa;
        var out = l.map(function (p) { var q = p.slice(); q[0] += ms; q[1] += ms; return q; });
        l._sh = ms; l._sa = out;
        return out;
    }
    function guideShift(ch) { var m = TV.pref("guideShiftCh"), h = m && ch && m[ch.id]; return typeof h === "number" ? h : null; }
    function setGuideShift(ch, h) {
        var o = TV.pref("guideShiftCh") || {}, m = {}, k;
        for (k in o) m[k] = o[k];
        if (typeof h === "number") m[ch.id] = h; else delete m[ch.id];
        TV.setPref("guideShiftCh", m);
        fire();
    }
    function has(ch) {
        if (ch && ch.own) return true;           // (Supporter) Your Channels: worked out (js/ownchannels.js)
        if (ch) ch = viaOther(ch);
        var c = pick(ch);
        return !!c && (c.n !== undefined ? c.n > 0 : c.length > 0);
    }
    function list(ch) {
        if (ch && ch.own) return TV.own.list(ch);
        var own = ch;
        if (ch) ch = viaOther(ch);
        var c = pick(ch, own), base = shifted(c, fromMerged ? 0 : shiftOf(own, ch, fromProv));
        // a channel with replay: its days before, asked when the guide goes back (wantPast), ahead of the rest
        var p = own && past[own.id];
        if (!p || !p.length) return base;
        var first = base && base.length ? base[0][0] : Infinity;
        return p.filter(function (x) { return x[0] < first; }).concat(base || []);
    }
    /* Replay (Reddit: the guide went back two hours, the same provider in another app several days): an Xtream
       channel's past programmes, asked once when the guide goes back past what it has (get_simple_data_table gives
       the days the provider keeps). Again after half an hour if asked again. */
    var past = {}, pastAsked = {}, pastWait = {};
    // (2.0.1) memory short (js/core.js TV.memoryLow): the past programmes go (asked again if the guide goes back)
    if (TV.onMemoryLow) TV.onMemoryLow(function () { var n = Object.keys(past).length; past = {}; pastAsked = {}; pastWait = {}; return n ? "past programmes" : ""; });
    function wantPast(row) {
        // the row's version with the replay asks (TV.catchup.archOf); its programmes go to the row
        var ch = row && TV.catchup && TV.catchup.archOf ? TV.catchup.archOf(row) : row;
        if (!ch || !ch.sid || !ch.arch || off()) return Promise.resolve();
        if (pastAsked[ch.id] && Date.now() - pastAsked[ch.id] < 30 * 60000) {
            /* (3.3, #218) asked a moment ago for another version of this channel (its HD before its FHD): the same days for this
               one, whose guide stopped a few programmes back until then */
            return (pastWait[ch.id] || Promise.resolve()).then(function () { if (past[ch.id] && past[row.id] !== past[ch.id]) { past[row.id] = past[ch.id]; fire(); } });
        }
        var src = TV.data.sourceOf(ch);
        if (!src || src.type !== "xtream") return Promise.resolve();
        pastAsked[ch.id] = Date.now();
        var g = gen, days = Math.min(30, ch.arch);
        return (pastWait[ch.id] = TV.data.xApi(src, "get_simple_data_table", "stream_id=" + ch.sid).then(function (j) {
            var now = Date.now(), lim = now - days * 86400000;
            var kept = 0, l = (j && j.epg_listings || []).map(function (p) {
                var x = [(parseInt(p.start_timestamp, 10) || 0) * 1000, (parseInt(p.stop_timestamp, 10) || 0) * 1000, b64(p.title), b64(p.description)];
                // (#75) the provider says this one is not kept (has_archive 0): shown, but no replay; no has_archive: the channel's window decides
                if (p.has_archive !== undefined && p.has_archive !== null && String(p.has_archive) === "0") x[6] = true; else kept++;
                return x;
            }).filter(function (p) { return p[0] && p[1] > p[0] && p[0] >= lim && p[0] < now; }).sort(function (a, b) { return a[0] - b[0]; });
            if (g !== gen) return;
            /* (3.2, #218) none of them kept, on a channel the provider says it keeps: that mark is not filled in there (its replay
               was never offered). The channel's days decide, as for a provider that doesn't send the mark */
            var none = l.length && !kept;
            if (none) l.forEach(function (x) { x[6] = undefined; });
            TV.log("replay guide: " + l.length + " programmes back to " + (l.length ? new Date(l[0][0]).toISOString().slice(0, 16) : "-") + " for " + ch.name + (none ? ", none marked as kept: the channel's " + days + " days are used" : l.some(function (x) { return x[6]; }) ? ", " + l.filter(function (x) { return !x[6]; }).length + " kept" : ""));
            if (l.length) { past[row.id] = past[ch.id] = l; fire(); }
        }).catch(function (e) { TV.log("replay guide " + ch.name + ": " + e.message); if (g === gen) pastAsked[ch.id] = Date.now() - 28 * 60000; }));          // (asked again in 2 minutes)
    }

    function at(ch, t) {
        var l = list(ch);
        if (!l) return null;
        for (var i = 0; i < l.length; i++) if (l[i][0] <= t && l[i][1] > t) return { cur: l[i], next: l[i + 1] || null, i: i };
        for (i = 0; i < l.length; i++) if (l[i][0] > t) return { cur: null, next: l[i], i: i };
        return null;
    }
    function now(ch) { return at(ch, Date.now()); }
    function range(ch, from, to) {
        if (to > Date.now() + 10 * 3600 * 1000 && !(ch && ch.own)) wantLater(ch, to);
        var l = list(ch);
        if (!l) return [];
        return l.filter(function (p) { return p[1] > from && p[0] < to; });
    }
    function progress(p) { return p ? TV.clamp((Date.now() - p[0]) / (p[1] - p[0]), 0, 1) : 0; }
    /* (2.0) A picture of what is on now, for a channel's card (Samsung's player gives no picture of the channel itself):
       the guide's own for this programme, else TMDB's for a movie or a series by its title. Never for the news, sports or
       a programme without a real title ("Journal", "Météo", "Programmes de nuit"…): the logo stays. */
    var NO_ART = /^(le |la |les )?(journal|jt|info|infos|flash|news|m[ée]t[ée]o|weather|direct|live|en direct|programmes? de nuit|fin des programmes|t[ée]l[ée]achat|teleshopping|no information|pas d'information|[àa] suivre|coming up|off air|hors antenne|pause|interlude)\b/i;
    var NOT_ART_CAT = /\b(sports?|news|info|actualit[ée]s?|xxx|adult[eos]*|18\+|ppv|radio)\b/i;
    /* (2.2, #105) In this order: the guide's own picture when it loads and is landscape (a poster of 961 x 1439 cropped to
       a 16:9 card loses most of it; a broken address is as good as none); then TMDB's backdrop of the title the guide
       names by its TMDB id (that very title, or nothing: never a remake's); then TMDB's by the programme's title. The
       card shows the last picture of the channel, or its logo, when none of them is there. */
    var picOk = {};
    function picTest(url) {
        if (url in picOk) return Promise.resolve(picOk[url]);
        return new Promise(function (res) {
            var im = new Image(), done = false, slow = setTimeout(function () { fin(false, true); }, 8000);
            function fin(ok, timedOut) { if (done) return; done = true; clearTimeout(slow); if (!timedOut) picOk[url] = ok; res(ok); }
            im.onload = function () { fin(im.naturalWidth >= 1.2 * im.naturalHeight); };
            im.onerror = function () { fin(false); };
            im.src = url;
        });
    }
    function tmdbId(p) { return /\ntmdb:(movie|tv)\/(\d+)/.exec(p[5] || ""); }
    // the guide's <new/>: never shown before. The last line of p[5], alone for the later hours (service.js progPic, guideProgs)
    var NEW = "\nnew";
    function isNew(p) { return /\nnew$/.test(p[5] || ""); }
    /* What the guide says of a programme besides its title (the Guide's header, js/guide.js): genre, age rating, its episode
       ("S07E10 · Name", or a short line of its own) and its plot. p[3] has the episode first, then the plot (service.js withEp) */
    function factsOf(p) {
        var x = p[5] || "", s = String(p[3] || ""), nl = s.indexOf("\n"), one = nl < 0 ? s : s.slice(0, nl), rest = nl < 0 ? "" : s.slice(nl + 1).trim();
        var num = /^(?:S(\d+))?(?:E(\d+))?(?= · |$)/i.exec(one), isEp = !!(num && num[0]) || (one.length <= 80 && !/[.!?…]$/.test(one));
        var age = (/\nage:([^\n]+)/.exec(x) || [])[1] || "";
        return { genre: (/\ncat:([^\n]+)/.exec(x) || [])[1] || "", age: /^(nc|nr|n\/a|unrated|not rated|none|0)$/i.test(age) ? "" : age,
            isNew: isNew(p), season: num && num[1] ? +num[1] : 0, episode: num && num[2] ? +num[2] : 0,
            name: isEp ? one.slice(num ? num[0].length : 0).replace(/^ · /, "") : "", plot: isEp ? rest : s };
    }
    /* TMDB's words on it: { plot, year, vote }, or null. By the guide's TMDB id, else by its exact title; never for the news, a
       match or a programme without a real title, as for the pictures (artOf) */
    var NO_ABOUT = /futebol|f[uú]tbol|foot|soccer|sport|desport|deport|not[ií]ci|news|informa|actualit|atualidade|m[uú]sic|musique|relig|tauro|hipismo|meteo|weather|econom/i,
        SHOW = /reality|concurso|talk|novela|magazine|entreten|variedade|s[eé]rie|show/i;
    function aboutOf(ch, p) {
        if (!TV.meta || !TV.meta.progAbout) return Promise.resolve(null);
        var tm = tmdbId(p), t = String(p[2] || "").trim(), f = factsOf(p), cat = TV.data.catOf ? TV.data.catOf(ch) : null;
        if (!tm && (t.length < 3 || NO_ART.test(t) || NO_ABOUT.test(f.genre) || (cat && NOT_ART_CAT.test(cat.name || "")))) return Promise.resolve(null);
        return TV.meta.progAbout(t, f.season || f.episode || SHOW.test(f.genre) ? "tv" : "", tm ? tm[1] + "/" + tm[2] : "", howOf(ch, p, cat));
    }
    // (3.6.1, #239) what tells one show from another of the same name: the channel's countries, and how long the program is
    function howOf(ch, p, cat) {
        var l = []; try { l = ch && cat ? logoCountries(ch, cat) : []; } catch (e) {}
        return { lands: l, min: p[1] > p[0] ? Math.round((p[1] - p[0]) / 60000) : 0 };
    }
    function artOf(ch, p) {
        if (!p) return Promise.resolve("");
        var bits = String(p[5] || "").split("\n"), url = /^https?:\/\//i.test(bits[0]) ? bits[0] : "", tm = tmdbId(p);
        var t = String(p[2] || "").trim(), cat = TV.data.catOf ? TV.data.catOf(ch) : null;
        var byTitle = !(t.length < 3 || NO_ART.test(t) || (cat && NOT_ART_CAT.test(cat.name || "")));
        return (url ? picTest(url) : Promise.resolve(false)).then(function (ok) {
            if (ok) return url;
            if (!TV.meta) return "";
            if (tm && TV.meta.backdropOf) return TV.meta.backdropOf(tm[1], tm[2]);
            return byTitle && TV.meta.progArt ? TV.meta.progArt(t, howOf(ch, p, cat)) : "";
        });
    }

    /* ---------- XMLTV through the helper ---------- */
    /* The guide switched off in Settings: nothing is downloaded and nothing is shown. On a slow TV a provider's
       guide of hundreds of megabytes keeps a processor core busy for minutes. */
    function off() { return TV.pref("tvGuide") === false; }
    /* Answers still on their way when the guide is switched off must not come back later: each load keeps
       the number of the guide it was started for, and clear() moves on to the next number. */
    var gen = 0, loadingGen = 0, loadingSpan = "";
    function clear() { gen++; past = {}; pastAsked = {}; pastWait = {}; progs = {}; extra = {}; mine = {}; byName = {}; guideNames = {}; shortDone = {}; queue = []; loadedAt = 0; warmed = {}; fire(); }
    function loadAll(force) {
        if (TV.ppvGuide) TV.ppvGuide.refresh();
        // (2.5, #84) the guide off: the logos kept for channels without one still come (they are not the guide's)
        if (off()) { if (TV.data.catalog()) glogoLoad().then(giveKept); return Promise.resolve(); }
        // Off then On while a load was running: its answers are dropped, so a new one starts right after it
        if (loading) return loadingGen === gen && loadingSpan === span() ? loading : loading.then(function () { return loadAll(force); });
        var g = loadingGen = gen;
        loadingSpan = span();
        var cat = TV.data.catalog();
        if (!cat) return Promise.resolve();
        glogoLoad().then(giveKept);              // (2.1.3) the guides' logos kept from before, at once
        if (!force && Date.now() - loadedAt < maxAge()) return Promise.resolve();
        if (!cat.epg.length) {                     // no guide from the provider: the ones you added
            // (2.0) and the public ones APL TV's server has made ready (light for the screen; never the files here)
            var cloud = !!(TV.cloud && TV.cloud.ok());
            if (!(TV.pref("myGuides") || []).length && !cloud) {
                if (Object.keys(mine).length) { mine = {}; fire(); }          // (3.6) your last guide taken out: its programs go too, not at the next start
                return Promise.resolve();
            }
            loadedAt = Date.now();
            return (loading = loadMine(g).then(function () { if (cloud) return loadExtra(true); }).then(function () { loading = null; again(); }, function () { loading = null; }));
        }
        staleAt = 0;
        loading = TV.data.sources().filter(function (s) { return !TV.data.forProfile || TV.data.forProfile(s); }).reduce(function (p, src) {      // (2.4) this profile's playlists
            return p.then(function () { if (g === gen) return loadSource(src, cat, force, g); });
        }, Promise.resolve()).then(function () {
            loading = null;
            if (g !== gen) return;
            loadedAt = Date.now(); fire();
            // (2.4, #138) the helper gave its copy of before while it reads the new file: asked again in 10 minutes
            if (staleAt) loadedAt -= maxAge() - 10 * 60000;
            again();
            TV.heap("provider guide loaded");
            loadMine(g).then(loadExtra).then(function () { TV.heap("public guides loaded"); });
        }, function (e) { loading = null; TV.log("guide: " + e.message); });
        return loading;
    }
    /* (2.0.3) A big guide (more than 1,500 channels, a big playlist, or a screen with little memory) is asked in parts of
       400 channels, for 14 hours (2 before, 12 after), plots for the next 3 hours only, and shown as each part comes.
       Before, all of it came at once: 4,875 channels for 30 hours with their plots, tens of MB for the page to read in
       one go (the Samsung and Fire TV crash reports of 09/12 closed right then). Later hours come when the guide is
       scrolled to them (wantLater). A helper from before sends every plot: the same, only bigger. */
    var BATCH = 400, win = {}, laterTo = {};
    // between two parts: the screen answers keys first (4 s while a video plays)
    function breathe() {
        var c = TV.player && TV.player.current && TV.player.current();
        return new Promise(function (r) { setTimeout(r, c ? 4000 : 80); });
    }
    // a compact list back to the helper's own shape [start, end, title, plot(, picture)], to add hours to it
    function raw(c) {
        if (!c) return [];
        if (c.n === undefined) return c.map(function (p) { var q = [p[0], p[1], p[2], plotCut(p[3] || "")]; if (p[5]) q[4] = p[5]; return q; });
        var out = [];
        for (var i = 0; i < c.n; i++) { var q = [(c.s[i] + BASE) * 1000, (c.e[i] + BASE) * 1000, c.t[i], c.d && c.d[i] || ""]; if (c.im && c.im[i]) q[4] = c.im[i]; out.push(q); }
        return out;
    }
    function bigGuide(n) { return n > 1500 || !!TV.SMALL || !!TV.LOW_RAM || !!(TV.data.big && TV.data.big()); }
    function loadSource(src, cat, force, g) {
        var e = cat.epg.filter(function (x) { return x.src === src.id; })[0];
        // (2.3) a browser has no helper to read a provider's guide file: its channels' short guides and the public ones
        if (!e || !TV.helper || !TV.helper.epg || (src.skip && src.skip.live)) return Promise.resolve();
        return TV.idb.get("epg:" + src.id).then(function (saved) {
            if (g !== gen) return;
            if (saved && saved.chans) {
                var n = 0; Object.keys(saved.chans).forEach(function (id) { n += saved.chans[id].length; });
                if (n > 20000) { TV.idb.del("epg:" + src.id); saved = null; }
            }
            /* (2.4, #138) the copy kept (big guides too, up to a day old), already on screen since the start (warm):
               fresh, it is the guide; older than 3 hours, it stays until the new one replaces it, channel by channel */
            var kept = saved && saved.url === e.url && Date.now() - saved.at < KEEP_MAX;
            if (kept && saved.v === KEEP_V && (saved.sp || "0/0") === span() && Date.now() - saved.at < maxAge() && !force) {
                win[src.id] = saved.win || null;
                if (warmed[src.id] !== saved.at) apply(src.id, saved);
                if (saved.noAll) namesLater(src.id, e.url);
                return fillLeft(src, e, saved, g);
            }
            if (kept && warmed[src.id] !== saved.at) { apply(src.id, saved); if (saved.win) win[src.id] = saved.win; }   // the old one meanwhile
            var ids = {}, chans = cat.live.chans.filter(function (c) { return c.src === src.id; });
            chans.forEach(function (c) { if (c.epg) ids[c.epg] = 1; });
            var map = epgMap();
            Object.keys(map).forEach(function (k) { if (map[k].id && (map[k].src || src.id) === src.id) ids[map[k].id] = 1; });   // the guides chosen by hand
            var all = Object.keys(ids), big = bigGuide(all.length), now0 = Date.now();
            /* (2.1.5) a device of 1.5 GB or less (TV.LOW_RAM): 7 hours (1 before, 6 after), plots for the next 2. A Fire TV
               Stick of 0.9 GB with two playlists (360,000 movies and series, 9,000 channels) lost its page as the second
               guide or the public ones came on top (crash reports #128 and #135); the later hours still come when the
               guide is scrolled to them (wantLater) */
            var tight = big && TV.LOW_RAM, before = tight ? 1 : big ? 2 : 4, after = tight ? 6 : big ? 12 : 26;
            // the days chosen, fewer for a very large playlist (6,000 days of a channel in all, 1,000 with little memory)
            var fit = Math.min(1, (TV.LOW_RAM ? 1000 : 6000) * 24 / Math.max(1, all.length * (backH() + aheadH())));
            if (backH()) before = Math.max(before, Math.round(backH() * fit));
            if (aheadH()) after = Math.max(after, Math.round(aheadH() * fit));
            var from = now0 - before * 3600 * 1000, to = now0 + after * 3600 * 1000, descUntil = now0 + (tight ? 2 : big ? 3 : 6) * 3600 * 1000;
            win[src.id] = big ? { url: e.url, from: from, to: to } : null;
            laterTo = {};
            TV.log("guide: asking the helper for " + all.length + " channels" + (big ? ", " + BATCH + " at a time" : "") + ", " + before + " hours back, " + after + " on");
            var parts = [], keep = {}, have = {}, guideAll = null, total = 0, helperAt = 0;
            for (var i = 0; i < all.length || i === 0; i += big ? BATCH : Math.max(all.length, 1)) parts.push(all.slice(i, i + (big ? BATCH : all.length)));
            function ask(list, first) {
                return TV.helper.epg(e.url, list, from, to, first, descUntil, first && !!force, !kept && !force, wide()).then(function (j) {
                    if (first) { guideAll = j.names || {}; total = j.total || 0; }
                    // (2.4, #138) the helper's copy of before (its new file still on its way): kept with that time
                    if (j.stale && j.at) { helperAt = helperAt ? Math.min(helperAt, j.at) : j.at; staleAt = helperAt; }
                    Object.keys(j.chans || {}).forEach(function (id) { if (j.chans[id].length) have[id] = 1; if (!big) keep[id] = j.chans[id]; });
                    // a big guide: shown part by part, nothing kept here twice
                    if (big && g === gen) apply(src.id, { chans: j.chans || {} });
                });
            }
            return parts.reduce(function (p, part, k) {
                return p.then(function () { if (g !== gen) return; return (k ? breathe() : Promise.resolve()).then(function () { if (g === gen) return ask(part, k === 0); }); });
            }, Promise.resolve()).then(function () {
                if (g !== gen) return;
                // Channels with no guide id, or an id the guide does not know: matched by name
                var names = {}, nameMap = {}, extraIds = {};
                Object.keys(guideAll || {}).forEach(function (id) { names[S.fold(guideAll[id])] = id; });
                chans.forEach(function (c) {
                    if (c.epg && have[c.epg]) return;
                    var id = names[S.fold(c.cname || c.name)];
                    if (id) { nameMap[S.fold(c.cname || c.name)] = id; extraIds[id] = 1; }
                });
                var more = Object.keys(extraIds).filter(function (id) { return !have[id]; }), moreParts = [];
                for (var m = 0; m < more.length; m += big ? BATCH : more.length) moreParts.push(more.slice(m, m + (big ? BATCH : more.length)));
                return moreParts.reduce(function (p, part) {
                    return p.then(function () { if (g !== gen) return; return breathe().then(function () { if (g === gen) return ask(part, false); }); });
                }, Promise.resolve()).then(function () { return nameMap; });
            }).then(function (nameMap) {
                if (g !== gen || !nameMap) return;
                var data = { url: e.url, at: helperAt || Date.now(), chans: big ? {} : keep, names: nameMap, all: guideAll || {}, win: win[src.id] };
                apply(src.id, data);
                keep = null; data.chans = null;
                warmed[src.id] = data.at;
                TV.log("guide: " + Object.keys(have).length + " channels with programmes (" + total + " in the file)" + (helperAt ? ", the helper's copy of " + Math.round((Date.now() - helperAt) / 60000) + " min ago" : ""));
                /* (2.4, #138) kept for the next start, big guides too (a big one, or one of more than 20,000 programmes,
                   was dropped here and asked again at every start), within a size for the screen's storage */
                return TV.idb.set("epg:" + src.id, keepGuide(src.id, data));
            }).catch(function (err) { TV.log("guide via helper failed: " + err.message); });
        });
    }
    /* (2.0.3) The guide scrolled past the hours a big guide has here: those channels' next hours asked (the rows on screen,
       a few at a time), added to what they have */
    var laterQ = {}, laterTimer = null;
    function wantLater(ch, to) {
        if (!ch || off()) return;
        var k = keyOf(viaOther(ch)), srcId = k ? k.slice(0, k.indexOf("|")) : "", w = win[srcId];
        if (!w || to <= w.to || (laterTo[k] || w.to) >= to) return;
        laterTo[k] = Math.min(to + 6 * 3600 * 1000, Date.now() + Math.max(3 * 86400000, aheadMs()));
        (laterQ[srcId] = laterQ[srcId] || { w: w, ids: {}, to: 0 }).ids[k.slice(srcId.length + 1)] = 1;
        laterQ[srcId].to = Math.max(laterQ[srcId].to, laterTo[k]);
        clearTimeout(laterTimer);
        laterTimer = setTimeout(askLater, 300);
    }
    function askLater() {
        var q = laterQ, g = gen; laterQ = {};
        Object.keys(q).forEach(function (srcId) {
            var x = q[srcId], ids = Object.keys(x.ids);
            TV.helper.epg(x.w.url, ids, x.w.to - 60000, x.to, false, 0, false, false, wide()).then(function (j) {
                if (g !== gen) return;
                Object.keys(j.chans || {}).forEach(function (id) {
                    var key = srcId + "|" + id, add = j.chans[id];
                    if (!add || !add.length) return;
                    var base = raw(progs[key]), last = base.length ? base[base.length - 1][0] : 0;
                    add.forEach(function (p) { if (p[0] > last) base.push(p); });
                    progs[key] = slim(base);
                });
                fire();
            }, function (e) { TV.log("guide, later hours: " + e.message); });
        });
    }
    /* (2.0.3) A big guide keeps plots for the next 3 hours only: a later programme's plot is asked when it is chosen in
       the guide, and kept with it */
    var plotAsked = {}, plotN = 0;
    /* a program's summary, 240 letters at most, cut between two words; one the guide itself cut inside a word ("les
       téléspectateurs p") ends the same way */
    function plotCut(d) {
        if (d.length > 240) d = d.slice(0, 241);
        else if (d.length < 150 || !/[0-9A-Za-zÀ-ɏ]$/.test(d)) return d;
        return d.replace(/\s+\S*$/, "").replace(/[\s,;:.!?«(-]+$/, "") + "…";
    }
    /* The same for pictures (Home's Tomorrow Evening, js/tonight.js): kept for the next 6 hours only (slim), a later
       programme's is asked here and put on it (p[5], for artOf). The cards of a row ask together: one request a guide */
    var picGot = {}, picWait = [], picTimer = null;
    function picOf(ch, p) {
        if (!p || (p[5] && p[5] !== NEW)) return Promise.resolve(p && p[5] || "");
        var k = ch && keyOf(viaOther(ch)), srcId = k ? k.slice(0, k.indexOf("|")) : "", cat = TV.data.catalog(),
            e = k && cat && (cat.epg || []).filter(function (x) { return x.src === srcId; })[0], url = win[srcId] ? win[srcId].url : e && e.url;      // (only a big guide has its win)
        if (!url || !TV.helper || !TV.helper.epg) return Promise.resolve("");
        var ask = k + "@" + p[0];
        if (picGot[ask] !== undefined) { if (picGot[ask]) p[5] = picGot[ask]; return Promise.resolve(picGot[ask]); }
        return new Promise(function (res) {
            picWait.push({ url: url, id: k.slice(srcId.length + 1), ask: ask, p: p, res: res });
            clearTimeout(picTimer); picTimer = setTimeout(picAsk, 80);
        });
    }
    // (stale: the copy the helper has will do, whatever its age. A picture never makes a guide be read again while you wait)
    function picAsk() {
        var by = {};
        picWait.forEach(function (x) { (by[x.url] = by[x.url] || []).push(x); });
        picWait = [];
        if (Object.keys(picGot).length > 400) picGot = {};
        Object.keys(by).forEach(function (url) {
            var l = by[url], ids = {}, from = Infinity, to = 0, last = 0;
            l.forEach(function (x) { ids[x.id] = 1; from = Math.min(from, x.p[0]); last = Math.max(last, x.p[0]); to = Math.max(to, x.p[1]); });
            TV.helper.epg(url, Object.keys(ids), from - 1000, to, false, last + 1000, false, true).then(function (j) {
                l.forEach(function (x) {
                    var hit = (j.chans && j.chans[x.id] || []).filter(function (y) { return y[0] === x.p[0]; })[0], u = hit && hit[4] || "";
                    picGot[x.ask] = u;
                    if (u) x.p[5] = u;
                    x.res(u);
                });
            }, function () { l.forEach(function (x) { x.res(""); }); });
        });
    }
    function plotOf(ch, p) {
        if (!p || p[3]) return Promise.resolve(p && p[3] || "");
        var k = ch && keyOf(viaOther(ch)), srcId = k ? k.slice(0, k.indexOf("|")) : "", w = win[srcId];
        if (!w || !TV.helper || !TV.helper.epg) return Promise.resolve("");
        var id = k.slice(srcId.length + 1), ask = k + "@" + p[0];
        if (plotAsked[ask]) return plotAsked[ask];
        if (++plotN > 200) { plotAsked = {}; plotN = 0; }
        return (plotAsked[ask] = TV.helper.epg(w.url, [id], p[0] - 1000, p[1], false, p[0] + 1000).then(function (j) {
            var hit = (j.chans && j.chans[id] || []).filter(function (x) { return x[0] === p[0]; })[0], d = hit && hit[3] ? unq(hit[3]) : "";
            if (!d) return "";
            d = plotCut(d);
            p[3] = d;
            var c = progs[k];
            if (c && c.n !== undefined) for (var i = 0; i < c.n; i++) if ((c.s[i] + BASE) * 1000 === p[0]) { c.d = c.d || new Array(c.n); c.d[i] = d; break; }
            return d;
        }, function () { delete plotAsked[ask]; return ""; }));
    }
    /* Memory: the guide of thousands of channels is large; plots are kept for the next 6 hours only */
    /* A channel's programmes kept compact: start and end times in two number arrays (no object per
       programme), titles and plots in two lists. 170,000 programmes were 700,000 small objects for the
       screen's memory cleaner to walk through; now about a third. The channels on screen get their usual
       list back (the last 300 used are kept ready). */
    var BASE = 1700000000;
    function slim(list) {
        var from = Date.now() - backMs(), plotUntil = Date.now() + 6 * 3600000, keep = [];
        for (var i = 0; i < list.length; i++) {
            var q = list[i], last = keep[keep.length - 1];
            if (q[1] < from) continue;
            // the same programme twice (a provider's merged guides, or one guide id given to two channels): shown once, the one with a plot
            if (last && last[0] === q[0]) { if (!last[3] && q[3]) keep[keep.length - 1] = q; continue; }
            keep.push(q);
        }
        var n = keep.length, s = new Int32Array(n), e = new Int32Array(n), t = new Array(n), d = null, im = null;
        for (i = 0; i < n; i++) {
            var p = keep[i];
            s[i] = Math.round(p[0] / 1000) - BASE; e[i] = Math.round(p[1] / 1000) - BASE; t[i] = unq(p[2]);
            if (p[3] && p[0] < plotUntil) { d = d || new Array(n); d[i] = plotCut(unq(p[3])); }
            // (2.2, #105) an address, and/or after line breaks the guide's TMDB id, genre and age rating ("\ntmdb:movie/603", service.js progPic)
            if (p[4] && p[0] < plotUntil && /^(https?:\/\/|\n(tmdb|cat|age):)/i.test(p[4])) { im = im || new Array(n); im[i] = p[4]; }
            else if (/\nnew$/.test(p[4] || "")) { im = im || new Array(n); im[i] = NEW; }
        }
        return { s: s, e: e, t: t, d: d, im: im, n: n };
    }
    var ready = [];
    function expand(c) {
        if (c.arr) return c.arr;
        var out = new Array(c.n);
        // [start, end, title, plot]; [5]: the programme's picture (never [4]: the guide's mark for an empty cell)
        for (var i = 0; i < c.n; i++) { out[i] = [(c.s[i] + BASE) * 1000, (c.e[i] + BASE) * 1000, c.t[i], c.d && c.d[i] || ""]; if (c.im && c.im[i]) out[i][5] = c.im[i]; }
        c.arr = out;
        ready.push(c);
        if (ready.length > 300) { var old = ready.shift(); old.arr = null; }
        return out;
    }
    function apply(srcId, data) {
        if (off()) return;
        if (data.all) guideNames[srcId] = data.all;
        Object.keys(data.chans || {}).forEach(function (id) { progs[srcId + "|" + id] = slim(data.chans[id]); });
        // (2.4, #138) a copy kept compact (keepGuide): as it is, without what is over
        Object.keys(data.pk || {}).forEach(function (id) { var c = recent(data.pk[id]); if (c.n) progs[srcId + "|" + id] = c; });
        Object.keys(data.names || {}).forEach(function (n) { byName[srcId + "|" + n] = srcId + "|" + data.names[n]; });
        fire();
    }

    /* (3.6) The channels a kept guide had no room for (keepGuide): asked of the helper, which has the file already, before
       the public guides are. Until then they had no programmes after a restart, for up to 3 hours, and the public guides
       were read for them (5,900 of 9,000 channels on a TV with 2 GB). saved.left: how many; not said by an older copy */
    function fillLeft(src, e, saved, g) {
        if (saved.left === 0 || !saved.pk) return;
        var pre = src.id + "|", ids = {}, now0 = Date.now(), w = saved.win || { from: now0 - 4 * 3600000, to: now0 + 26 * 3600000 }, n = 0,
            until = now0 + (TV.LOW_RAM ? 2 : saved.win ? 3 : 6) * 3600000, all, parts = [], i;
        TV.data.catalog().live.chans.forEach(function (c) { if (c.src === src.id && c.epg && !progs[pre + c.epg]) ids[c.epg] = 1; });
        Object.keys(saved.names || {}).forEach(function (k) { var id = saved.names[k]; if (!progs[pre + id]) ids[id] = 1; });
        all = Object.keys(ids);
        if (!all.length) return;
        for (i = 0; i < all.length; i += BATCH) parts.push(all.slice(i, i + BATCH));
        return parts.reduce(function (p, part) {
            return p.then(breathe).then(function () {
                if (g !== gen) return;
                return TV.helper.epg(e.url, part, w.from, w.to, false, until, false, true, wide()).then(function (j) {
                    if (g !== gen) return;
                    n += Object.keys(j.chans || {}).filter(function (id) { return j.chans[id].length; }).length;
                    apply(src.id, { chans: j.chans || {} });
                });
            });
        }, Promise.resolve()).then(function () { if (n) TV.log("guide: " + n + " more channels, the ones the kept copy had no room for"); },
            function (err) { TV.log("guide, the channels left out: " + err.message); });
    }

    /* ---------- (2.4, #138) the guide kept for the next start ----------
       What was loaded is kept in the screen's storage (IndexedDB), big guides and the public guides too, and put on
       screen at the start before the Home page (warm), up to a day old; a copy older than 3 hours is refreshed behind
       it. Kept compact, as in memory (times as numbers, plots of the near hours only), up to 8 MB a playlist (2 MB on a
       screen with little memory): past that, your favorites, recent channels and last channel first. Refreshed every
       3 hours while APL TV stays open too, when no video plays. */
    // KEEP_V: 4, with the new programmes (isNew). A copy of before is shown meanwhile and read again at once
    var KEEP_V = 4, KEEP_MAX = 24 * 3600 * 1000, warmed = {}, staleAt = 0, againT = null;
    function keepBudget() { return TV.SMALL || TV.LOW_RAM ? 2000000 : backH() || aheadH() ? 16000000 : 8000000; }
    function packed(c) { return { s: c.s, e: c.e, t: c.t, d: c.d || null, im: c.im || null, n: c.n }; }
    function weight(c) {
        var w = 16 + c.n * 8, i;
        for (i = 0; i < c.n; i++) {
            if (c.t[i]) w += c.t[i].length * 2;
            if (c.d && c.d[i]) w += c.d[i].length * 2;
            if (c.im && c.im[i]) w += c.im[i].length * 2;
        }
        return w;
    }
    // a kept list without the programmes over for 2 hours, or the days chosen (a copy of yesterday evening)
    function recent(c) {
        var cut = Math.round((Date.now() - backMs()) / 1000) - BASE, i = 0;
        while (i < c.n && c.e[i] < cut) i++;
        if (!i) return c;
        return { s: c.s.subarray(i), e: c.e.subarray(i), t: c.t.slice(i), d: c.d ? c.d.slice(i) : null, im: c.im ? c.im.slice(i) : null, n: c.n - i };
    }
    // the guide keys of your favorites, recent channels and last channel in this playlist: kept first
    function firstKeys(srcId) {
        var D = TV.data, out = [], seen = {};
        [].concat(D.favChannels ? D.favChannels() : [], D.recentChannels ? D.recentChannels() : [], [D.channel(TV.pref("lastChannel"))]).forEach(function (c) {
            var k = c && keyOf(viaOther(c));
            if (k && !seen[k] && k.indexOf(srcId + "|") === 0) { seen[k] = 1; out.push(k); }
        });
        return out;
    }
    function keepGuide(srcId, data) {
        var budget = keepBudget(), used = 0, pk = {}, n = 0, cut = 0, pre = srcId + "|", seen = {}, all = data.all, aw = 0;
        // every name in the guide (to choose a channel's guide by hand): kept when it is not a quarter of the room
        if (all) { Object.keys(all).forEach(function (k) { aw += (k.length + String(all[k]).length) * 2 + 8; }); if (aw > budget / 4) all = null; else used += aw; }
        function add(k) {
            if (seen[k]) return;
            seen[k] = 1;
            var c = progs[k];
            if (!c || c.n === undefined || !c.n) return;
            var w = weight(c);
            if (used + w > budget) { cut++; return; }
            used += w; pk[k.slice(pre.length)] = packed(c); n++;
        }
        firstKeys(srcId).forEach(add);
        Object.keys(progs).forEach(function (k) { if (k.indexOf(pre) === 0) add(k); });
        TV.log("guide kept for the next start: " + n + " channels, " + Math.round(used / 104857.6) / 10 + " MB" + (cut ? ", " + cut + " left out (no room)" : "") + (all || !data.all ? "" : ", without the guide's list of names"));
        return { v: KEEP_V, sp: span(), left: cut, url: data.url, at: data.at, pk: pk, names: data.names || {}, all: all || null, noAll: !all && !!data.all, win: data.win || null };
    }
    // a copy kept without the guide's names (a very big guide): asked of the helper alone, after the start
    function namesLater(srcId, url) {
        if (guideNames[srcId] || !TV.helper || !TV.helper.epg) return;
        var g = gen;
        setTimeout(function () {
            if (g !== gen || guideNames[srcId]) return;
            TV.helper.epg(url, [], Date.now(), Date.now(), true, 0).then(function (j) { if (g === gen && j && j.names) guideNames[srcId] = j.names; }, function () {});
        }, 60000);
    }
    function extraKey() { return "epg:extra:" + (TV.profiles && TV.profiles.current ? TV.profiles.current().id : ""); }
    function keepExtra() {
        var lists = [], ids = {}, used = 0, budget = keepBudget() / 2, tok = {};
        Object.keys(extra).forEach(function (id) {
            var l = extra[id];
            if (!l || l.n === undefined || !l.n || l._warm) return;       // a copy of before not asked again: let go
            if (l._kt !== tok) {
                var w = weight(l);
                if (used + w > budget) return;
                used += w; l._kt = tok; l._ki = lists.length; lists.push(packed(l));
            }
            ids[id] = l._ki;
        });
        TV.log("public guides kept for the next start: " + Object.keys(ids).length + " channels, " + Math.round(used / 104857.6) / 10 + " MB");
        return TV.idb.set(extraKey(), { at: Date.now(), lists: lists, ids: ids });
    }
    // a channel still to ask the public guides for: none, or the copy kept from before (_warm)
    function needsExtra(c) {
        if (!has(c)) return true;
        var x = extra[c.id];
        return !!(x && x._warm && pick(viaOther(c)) === x);
    }
    function warm() {
        var cat = TV.data.catalog(), t0 = Date.now(), n = 0, nx = 0;
        if (off() || !cat || !TV.idb) return Promise.resolve();
        var reads = TV.data.sources().map(function (src) {
            var e = cat.epg.filter(function (x) { return x.src === src.id; })[0];
            if (!e || !TV.helper || !TV.helper.epg) return null;
            return TV.idb.get("epg:" + src.id).then(function (saved) {
                if (!saved || saved.url !== e.url || !(Date.now() - saved.at < KEEP_MAX) || off()) return;
                apply(src.id, saved);
                warmed[src.id] = saved.at;
                if (saved.win) win[src.id] = saved.win;
                n++;
            });
        });
        reads.push(TV.idb.get(extraKey()).then(function (k) {
            if (!k || !k.lists || !(Date.now() - k.at < KEEP_MAX) || off()) return;
            var lists = k.lists.map(function (c) { c = recent(c); c._warm = 1; return c; });
            Object.keys(k.ids).forEach(function (id) {
                var l = lists[k.ids[id]];
                if (l && l.n && !extra[id] && TV.data.channel(id)) { extra[id] = l; nx++; }
            });
        }));
        return Promise.all(reads).then(function () {
            if (!n && !nx) return;
            TV.log("guide from the copy kept: " + n + " playlists, " + nx + " channels of the public guides (" + (Date.now() - t0) + " ms)");
            fireNow();
        }, function (e) { TV.log("guide kept: " + e.message); });
    }
    // the next refresh while APL TV stays open, 3 hours after the last one, never on top of a video
    function again() {
        clearTimeout(againT);
        if (off()) return;
        againT = setTimeout(function () {
            againT = null;
            if (off()) return;
            if (TV.player && TV.player.current && TV.player.current()) { loadedAt = Math.min(loadedAt, Date.now() - maxAge() + 5 * 60000); again(); return; }
            loadAll();
        }, Math.max(60000, maxAge() - (Date.now() - loadedAt)) + 5000);
    }

    /* ---------- public guides for the channels your provider gives no programmes for ----------
       Every country of your playlist counts, not only your language: the channels still without
       programmes are grouped by the country of their category (FR, ES, UK, IT, PT, AR…, or the country
       named in an Africa category), and each country's free guide is read: iptv-epg.org (about forty
       countries), then epg.pw (France, UK, USA, Germany, Spain, Canada…). Matched by name, kept in memory. */
    var TAG_COUNTRY = {
        FR: ["fr"], FRA: ["fr"], FRANCE: ["fr"], BE: ["be"], BEL: ["be"], CH: ["ch"], SUI: ["ch"], CA: ["ca"], QC: ["ca"], QUEBEC: ["ca"],
        UK: ["gb"], GB: ["gb"], EN: ["gb"], ENG: ["gb"], US: ["us"], USA: ["us"], IE: ["ie"], AU: ["au"], NZ: ["nz"],
        DE: ["de"], GER: ["de"], AT: ["at"], ES: ["es"], SP: ["es"], ESP: ["es"], LAT: ["mx"], MX: ["mx"], IT: ["it"], ITA: ["it"],
        PT: ["pt"], POR: ["pt"], BR: ["br"], NL: ["nl"], PL: ["pl"], TR: ["tr"], AR: ["sa", "ae", "eg"], ARAB: ["sa", "ae", "eg"], ARABIC: ["sa", "ae", "eg"],
        IN: ["in"], IND: ["in"], PK: ["pk"], RU: ["ru"], RO: ["ro"], GR: ["gr"], AL: ["al"], EXYU: ["rs", "hr", "ba"], YU: ["rs", "hr", "ba"],
        SE: ["se"], NO: ["no"], DK: ["dk"], FI: ["fi"], CN: ["cn"], JP: ["jp"], KR: ["kr"], IR: ["ir"]
    };
    var NAME_COUNTRY = { senegal: "sn", cameroon: "cm", cameroun: "cm", cotedivoire: "ci", ivorycoast: "ci", nigeria: "ng", southafrica: "za", ghana: "gh",
        kenya: "ke", uganda: "ug", somalia: "so", congo: "cd", mali: "ml", benin: "bj", togo: "tg", gabon: "ga", morocco: "ma", maroc: "ma", algeria: "dz", algerie: "dz",
        tunisia: "tn", tunisie: "tn", egypt: "eg", ethiopia: "et", tanzania: "tz", rwanda: "rw", angola: "ao", mozambique: "mz", zambia: "zm", zimbabwe: "zw",
        // (2.4, #84) a portal's Indian and Pakistani categories by their language ("Punjabi Premium", "Hindi Movies")
        punjabi: "in", hindi: "in", tamil: "in", telugu: "in", malayalam: "in", marathi: "in", kannada: "in", gujarati: "in", bengali: "in", bollywood: "in", india: "in",
        urdu: "pk", pakistan: "pk" };
    var EPGPW = { fr: 1, gb: 1, us: 1, de: 1, es: 1, br: 1, ca: 1, ru: 1, au: 1, "in": 1, jp: 1, kr: 1, cn: 1 };
    var LANG_COUNTRY = { fr: "fr", en: "gb", es: "es", pl: "pl", it: "it", pt: TV.langKey === "pt-pt" ? "pt" : "br", de: "de", tr: "tr", ar: "ae", zh: TV.hant ? String(TV.locale).slice(-2).toLowerCase() : "cn" };
    function compact(s) {
        s = String(s || "").toLowerCase();
        try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
        s = s.replace(/^\s*[a-z]{2,3}\s*[-|:]\s+/, "");      // "IT - Rai 1": the country written before the name
        return s.replace(/\b(uhd|fhd|hd|sd|4k|hevc|h265|raw|backup|\d{3,4}p)\b/g, " ").replace(/\+/g, "plus").replace(/[^a-z0-9]+/g, "");
    }
    /* (2.5, #84) The country the screen is in: the one chosen for the age ratings, else its time zone's, else its
       language's region ("en-IN"). An English screen in India asked only the United Kingdom's guides and logos */
    var TZ_COUNTRY = { Kolkata: "in", Calcutta: "in", Karachi: "pk", Dhaka: "bd", Colombo: "lk", Kathmandu: "np",
        New_York: "us", Chicago: "us", Denver: "us", Los_Angeles: "us", Phoenix: "us", Anchorage: "us", Detroit: "us", Boise: "us", Honolulu: "us", Puerto_Rico: "us",
        Toronto: "ca", Vancouver: "ca", Edmonton: "ca", Winnipeg: "ca", Halifax: "ca", St_Johns: "ca", Regina: "ca", Montreal: "ca", Moncton: "ca",
        Mexico_City: "mx", Monterrey: "mx", Cancun: "mx", Tijuana: "mx", Merida: "mx", Sao_Paulo: "br", Bahia: "br", Fortaleza: "br", Recife: "br", Manaus: "br", Belem: "br",
        London: "gb", Dublin: "ie", Paris: "fr", Berlin: "de", Madrid: "es", Rome: "it", Lisbon: "pt", Amsterdam: "nl", Brussels: "be", Zurich: "ch", Vienna: "at",
        Warsaw: "pl", Istanbul: "tr", Moscow: "ru", Bucharest: "ro", Athens: "gr", Stockholm: "se", Oslo: "no", Copenhagen: "dk", Helsinki: "fi", Belgrade: "rs",
        Zagreb: "hr", Sarajevo: "ba", Tirane: "al", Auckland: "nz", Dubai: "ae", Riyadh: "sa", Cairo: "eg", Tokyo: "jp", Seoul: "kr", Shanghai: "cn",
        Johannesburg: "za", Lagos: "ng", Accra: "gh", Kampala: "ug", Harare: "zw", Casablanca: "ma", Algiers: "dz", Tunis: "tn", Nairobi: "ke", Dakar: "sn", Abidjan: "ci", Douala: "cm" };
    var home = null;
    function homeCountry() {
        if (home !== null) return home;
        var p = TV.pref("ageRegion"), tz = "", m;
        try { tz = global.Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
        if (p && p !== "auto") home = String(p).toLowerCase();
        else if (/^America\/(Indiana|Kentucky|North_Dakota)\//.test(tz)) home = "us";
        else if (/^Australia\//.test(tz)) home = "au";
        else if (TZ_COUNTRY[tz.split("/").pop()]) home = TZ_COUNTRY[tz.split("/").pop()];
        else if ((m = String((global.navigator && global.navigator.language) || "").match(/[-_]([A-Za-z]{2})$/))) home = m[1].toLowerCase();
        else home = "";
        return home;
    }
    var ccMemo = {};
    function countriesOf(ct) {
        var tg = ct.ctag || ct.tag, key = (ct.id || "") + "|" + tg + "|" + (ct.raw || ct.name || "");
        if (ccMemo[key]) return ccMemo[key];
        var out = [];
        function add(l) { (l || []).forEach(function (c) { if (c && out.indexOf(c) < 0) out.push(c); }); }
        // (2.5, #84) the country its name writes out first: "EN| USA" was a British category (its language's tag)
        var w = S.country ? S.country(ct.raw || ct.name || "") : "";
        if (w && TAG_COUNTRY[w]) add(TAG_COUNTRY[w]);
        if (TAG_COUNTRY[tg]) add(TAG_COUNTRY[tg]);
        else {
            var n = compact(ct.name), k;
            for (k in NAME_COUNTRY) if (n.indexOf(k) !== -1) { add([NAME_COUNTRY[k]]); break; }
            // no country: the screen's language's, then (2.4.2) the country the screen is in
            if (!out.length && !tg) add([LANG_COUNTRY[TV.lang], homeCountry()]);
        }
        return (ccMemo[key] = out);
    }
    if (TV.onPref) TV.onPref(function (k) { if (k === "ageRegion") { home = null; ccMemo = {}; } });
    /* What the helper looks for in a guide, for a channel: its name made compact, and its guide id (its tvg-id, as
       "#id:" + the id in small letters). A guide whose names differ from the playlist's ("U and GOLD HD" for
       "UK: U&GOLD HD") still has the channel under the same id (#32). Helpers from before only know the names. */
    function asked(c, names, byName) {
        var k = compact(c.cname || c.name);
        if (k) { names[k] = 1; (byName[k] = byName[k] || []).push(c); }
        if (c.epg) { var ik = "#id:" + String(c.epg).toLowerCase(); names[ik] = 1; (byName[ik] = byName[ik] || []).push(c); }
    }
    /* A guide's channel logos (<icon src>, from the helper's /epg/match): given to the channels that have none of their own
       (the provider's logo always wins). A helper from before answers no icons. (2.1.3) A channel with its own logo keeps
       the guide's too, in case the screen can't show its own (guideLogo below) */
    function giveLogos(j, byName) {
        var n = 0, icons = (j && j.icons) || {};
        Object.keys(icons).forEach(function (k) {
            (byName[k] || []).forEach(function (c) {
                if (!icons[k]) return;
                if (!c.logo) { c.logo = icons[k]; c.glogo = 1; n++; }
                if (glogo[c.id] === undefined && /^https:\/\//i.test(icons[k])) glogo[c.id] = icons[k];
            });
        });
        return n;
    }
    var extraBusy = false;
    /* While a video plays, 10 s between two public guides: each one is a big list to read for the TV, and back to back
       on top of the video they were in most of the Samsung crash reports */
    function pace() {
        var c = TV.player && TV.player.current && TV.player.current();
        return c ? new Promise(function (r) { setTimeout(r, 10000); }) : Promise.resolve();
    }
    /* Before a refresh that weighs (data.js refresh): the public guides let go, then asked again (reExtra) */
    var lightened = false;
    function lighten() {
        var n = Object.keys(extra).length;
        if (!n) return;
        extra = {}; lightened = true;
        TV.log("public guides let go for the refresh (" + n + " channels), back after it");
        fire();
    }
    function reExtra() { if (lightened && !off()) { lightened = false; loadExtra(extraServerOnly); } }
    // serverOnly: a playlist without a guide of its own (only APL TV's server, never the heavy files here)
    var extraServerOnly = false;
    function loadExtra(serverOnly) {
        extraBusy = true;
        extraServerOnly = !!serverOnly;
        return loadExtraNow().then(function () { extraBusy = false; }, function () { extraBusy = false; });
    }
    function loadExtraNow() {
        var cat = TV.data.catalog(), g = gen;
        if (!cat || off()) return Promise.resolve();
        var by = {}, total = 0;
        /* every channel looked at in slices of 12 ms: all at once (53,000 channels) held the screen 150 ms on a PC,
           over a second on a Samsung M8, while the grid scrolled */
        return eachSliced(cat.live.chans, function (c) {
            if (!needsExtra(c)) return;                       // (2.4, #138) a copy kept from before is asked again
            var ct = TV.data.catOf(c);
            if (ct.adult) return;
            countriesOf(ct).forEach(function (code) { (by[code] = by[code] || []).push(c); });
            total++;
        }).then(function () { return extraFor(by, total, g); });
    }
    /* Search the guide (2.0): programmes still to come or on now whose title has every word, on these channels. The
       compact lists are read as they are (nothing unpacked), 12 ms at a time; the soonest first, 120 at most. */
    var searchTok = 0, titleFold = new Map();
    function foldTitle(t) { var f = titleFold.get(t); if (f === undefined) { if (titleFold.size > 50000) titleFold.clear(); f = " " + S.fold(t) + " "; titleFold.set(t, f); } return f; }
    function searchProgrammes(q, chans, done) {
        var words = S.fold(q).split(" ").filter(Boolean), out = [], now = Date.now(), tok = ++searchTok, seen = {};
        if (!words.length) { done([]); return; }
        function ok(t) { if (!t) return false; var f = foldTitle(t); for (var w = 0; w < words.length; w++) if (f.indexOf(words[w]) < 0) return false; return true; }
        function add(ch, s, e, t, d) { var k = ch.cname + "|" + s; if (seen[k]) return; seen[k] = 1; out.push({ ch: ch, p: [s, e, t, d || ""] }); }
        eachSliced(chans, function (ch) {
            var v = viaOther(ch), c = pick(v, ch), ms = c && !fromMerged && shiftOf(ch, v, fromProv);
            if (ms) c = shifted(c, ms);         // (2.3)
            if (!c) return;
            if (c.n !== undefined) {
                for (var n = 0; n < c.n; n++) { var e = (c.e[n] + BASE) * 1000; if (e > now && ok(c.t[n])) add(ch, (c.s[n] + BASE) * 1000, e, c.t[n], c.d && c.d[n]); }
            } else c.forEach(function (p) { if (p[1] > now && ok(p[2])) add(ch, p[0], p[1], p[2], p[3]); });
        }).then(function () {
            if (tok !== searchTok) return;
            done(out.sort(function (a, b) { return a.p[0] - b.p[0]; }).slice(0, 120));
        });
    }
    /* (2.0, #79) Search's Replay row: the past programmes with a replay, on the channels you watch (recent ones and
       favorites, 20 at most): their past asked to the provider once per half hour each, never hundreds at once. The
       ones the provider marks as not kept (has_archive 0) are left out. The newest first. */
    var replayTok = 0;
    function searchReplay(q, chans, done) {
        var words = S.fold(q).split(" ").filter(Boolean), tok = ++replayTok;
        if (!words.length || !TV.catchup || off()) { done([]); return; }
        var rows = chans.filter(function (c) { var a = TV.catchup.archOf(c); return a && a.arch; }).slice(0, 20);
        Promise.all(rows.map(function (c) { return wantPast(c) || null; })).then(function () {
            if (tok !== replayTok) return;
            var out = [], now = Date.now();
            rows.forEach(function (c) {
                var a = TV.catchup.archOf(c), lim = now - Math.min(30, a.arch) * 86400000;
                (list(c) || []).forEach(function (p) {
                    if (p[6] || p[1] > now || p[0] < lim) return;
                    var f = foldTitle(p[2]);
                    for (var w = 0; w < words.length; w++) if (f.indexOf(words[w]) < 0) return;
                    out.push({ ch: c, p: p });
                });
            });
            done(out.sort(function (a, b) { return b.p[0] - a.p[0]; }).slice(0, 60));
        }, function () { if (tok === replayTok) done([]); });
    }
    function eachSliced(list, fn) {
        return new Promise(function (resolve) {
            var i = 0;
            (function run() {
                var end = Date.now() + 12;
                while (i < list.length && Date.now() < end) for (var k = 0; k < 200 && i < list.length; k++) fn(list[i++]);
                if (i < list.length) setTimeout(run, 0); else resolve();
            })();
        });
    }
    function extraFor(by, total, g) {
        if (g !== gen || off()) return Promise.resolve();
        // read here (the files): little memory (Light Mode off too) the 2 main countries; a big account 12
        var heavy = extraServerOnly ? 0 : TV.SMALL || TV.LOW_RAM ? 2 : TV.data.big && TV.data.big() ? 12 : 30;
        /* (2.0) APL TV's server has them made ready (tools/guides, every 6 hours): 30 countries. (2.0.3) A big account 12, a
           screen with little memory 6: each country's answer is one more list for the page to read and keep, and the
           crash reports of 09/12 were big accounts and small screens closing while the guides came. */
        // (2.1.5) 1.5 GB or less: 2 there too (crash report #128: a Fire TV Stick of 0.9 GB closed as 6 countries came in)
        var viaCloud = TV.LOW_RAM ? 2 : TV.SMALL ? 6 : TV.data.big && TV.data.big() ? 12 : 30;
        var codes = Object.keys(by).filter(function (k) { return by[k].length >= 3; }).sort(function (a, b) { return by[b].length - by[a].length; }).slice(0, TV.cloud && TV.cloud.ok() ? viaCloud : heavy);
        if (!codes.length) return Promise.resolve();
        TV.log("extra guides: " + total + " channels without programmes, countries " + codes.join(" "));
        // (2.1.5) 1.5 GB or less: the hours the provider's guide keeps there (1 before, 6 after), not 30
        var from = Date.now() - (TV.LOW_RAM ? 1 : 4) * 3600 * 1000, to = Date.now() + (TV.LOW_RAM ? 6 : 26) * 3600 * 1000, found = 0;
        /* (2.0) A country's public guide from APL TV's data server (tools/data/worker.js): the server has read
           iptv-epg.org's and epg.pw's files (the United States': 60 MB compressed) and gives back only the channels
           asked for, as the helper gave them. The S7 read 12 countries' files in 96 s for 1,421 channels. Not there
           (or the server down): the files, here, as before. */
        /* (2.4.2) A country and the next ones in one request (/v1/guide's many, a server of 2.4.2 or later), up to 800
           channels: one request a country at each start, up to 30. A big country stays alone (its answer is read and
           made small before the next one comes, as before) */
        var pre = {}, k0 = TV.cloud && TV.cloud.known ? TV.cloud.known() : null, together = !!(k0 && k0.guides);
        function namesOf(code) {
            var still = by[code].filter(needsExtra);
            if (!still.length) return null;
            var names = {}, byName = {};
            still.forEach(function (c) { asked(c, names, byName); });
            return { code: code, names: Object.keys(names), byName: byName, n: still.length };
        }
        function group(rank, first) {
            var list = [first], n = first.names.length;
            for (var i = rank + 1; i < codes.length && list.length < 12 && n < 800; i++) {
                if (pre[codes[i]]) continue;
                var x = namesOf(codes[i]);
                if (!x) continue;
                if (n + x.names.length > 800) break;
                list.push(x); n += x.names.length;
            }
            if (list.length < 2) return null;
            var all = TV.cloud.post("/v1/guide", { many: list.map(function (x) { return { cc: x.code, names: x.names }; }) }).then(function (j) {
                if (!j || !Array.isArray(j.many)) { var e = new Error("no many"); e.status = 404; throw e; }
                return j.many;
            });
            list.forEach(function (x, k) { pre[x.code] = all.then(function (m) { return m[k] || null; }); });
            TV.log("extra guides: " + list.map(function (x) { return x.code.toUpperCase(); }).join(" ") + " in one request");
            return pre[first.code];
        }
        function viaServer(code, rank) {
            if (g !== gen || !TV.cloud || !TV.cloud.ok()) return Promise.resolve(false);
            var a = namesOf(code);
            if (!a) return Promise.resolve(true);
            var byName = a.byName;
            var p = pre[code] || (together && group(rank, a)) || TV.cloud.post("/v1/guide", { cc: code, names: a.names });
            return p.then(function (j) {
                if (!j) return false;
                if (g !== gen) return true;
                var n = 0;
                Object.keys(j.chans || {}).forEach(function (k) {
                    var got = j.chans[k];
                    // (2.1.5) 1.5 GB or less: only the hours kept here (the server sends its whole window)
                    if (TV.LOW_RAM && Array.isArray(got)) got = got.filter(function (p) { return p[1] > from && p[0] < to; });
                    var l = slim(got); (byName[k] || []).forEach(function (c) { extra[c.id] = l; n++; });
                });
                found += n;
                TV.log("extra guide " + code.toUpperCase() + " (APL TV's server): " + n + " of " + a.n + " channels");
                if (n) fire();
                return true;
            }, function (e) { TV.cloud.down(e); return false; });
        }
        return codes.reduce(function (p, code, rank) {
            return p.then(function () { return viaServer(code, rank); }).then(function (done) {
                if (done || rank >= heavy) return;
                return files(code);
            });
        }, Promise.resolve()).then(function () {
            if (g !== gen) return;
            TV.log("extra guides: " + found + " more channels with programmes");
            if (found && !off()) keepExtra();                 // (2.4, #138)
        });
        function files(code) {
            var urls = ["https://iptv-epg.org/files/epg-" + code + ".xml.gz"];
            if (EPGPW[code]) urls.push("https://epg.pw/xmltv/epg_" + code.toUpperCase() + ".xml.gz");
            return urls.reduce(function (p2, url) {
                return p2.then(pace).then(function () {
                    if (g !== gen) return;
                    var still = by[code].filter(needsExtra);
                    if (!still.length) return;
                    var names = {}, byName = {};
                    still.forEach(function (c) { asked(c, names, byName); });
                    return TV.helper.epgMatch(url, Object.keys(names), from, to).then(function (j) {
                        var n = 0;
                        if (g !== gen) return;
                        Object.keys(j.chans || {}).forEach(function (k) { var l = slim(j.chans[k]); (byName[k] || []).forEach(function (c) { extra[c.id] = l; n++; }); });
                        found += n;
                        var lg = giveLogos(j, byName);
                        if (lg) TV.log("extra guide " + code.toUpperCase() + ": " + lg + " logos");
                        TV.log("extra guide " + code.toUpperCase() + " (" + url.split("/")[2] + "): " + n + " of " + still.length + " channels");
                        if (n) fire();
                    }, function (e) { TV.log("extra guide " + code + " " + url.split("/")[2] + ": " + e.message); });
                });
            }, Promise.resolve());
        }
    }

    /* Your own XMLTV guides (Settings > TV Guide > Your Guides, #26): matched by channel name, like the public ones.
       They fill the channels without programmes, or come first for every channel they have (Your Guides First). */
    function loadMine(g) {
        var urls = TV.WEB ? [] : (TV.pref("myGuides") || []).filter(Boolean), cat = TV.data.catalog();
        if (!urls.length || !cat || off()) { mine = {}; return Promise.resolve(); }
        var first = !!TV.pref("myGuidesFirst"), next = {}, from = Date.now() - 4 * 3600 * 1000, to = Date.now() + 26 * 3600 * 1000;
        mine = {};                                 // has() below: the provider's and the public guides only
        return urls.reduce(function (p, url) {
            return p.then(function () {
                if (g !== gen) return;
                var still = cat.live.chans.filter(function (c) { return (!next[c.id] || !c.logo) && (first || !has(c) || !c.logo) && !TV.data.catOf(c).adult; });   // a channel without a logo is asked too, for its logo
                if (!still.length) return;
                var names = {}, byName = {};
                still.forEach(function (c) { asked(c, names, byName); });
                return TV.helper.epgMatch(url, Object.keys(names), from, to).then(function (j) {
                    if (g !== gen) return;
                    var n = 0;
                    Object.keys(j.chans || {}).forEach(function (k) { var l = slim(j.chans[k]); (byName[k] || []).forEach(function (c) { if (!next[c.id]) { next[c.id] = l; n++; } }); });
                    var lg = giveLogos(j, byName);
                    TV.log("your guide " + url.split("/")[2] + ": " + n + " of " + still.length + " channels" + (lg ? ", " + lg + " logos" : ""));
                }, function (e) { TV.log("your guide " + url.split("/")[2] + ": " + e.message); });
            });
        }, Promise.resolve()).then(function () { if (g === gen) { mine = next; fire(); } });
    }

    // your guides changed on another screen (js/account.js): these alone are read; a load under way reads them at its end
    function mineAgain() { if (!loading && !off()) { TV.log("your guides came from another screen"); loadMine(gen); } }

    /* ---------- (2.1.3, #66 #84) a channel's logo from the public guides ----------
       A channel whose playlist gives no logo (a Stalker portal's empty fields, #84), or whose own logo the screen can't
       show (a provider's logos on a plain http server, refused by a Samsung on Tizen 10, #66): the logo of the same
       channel in the public guides (their <icon>), found by its name and its guide id as its programmes are, by APL TV's
       server (tools/guides keeps them next to the programmes). Asked for the channels the screen draws (js/ui.js), those
       of a moment together, 300 at most a request; the answer kept for each channel here and in the screen's storage for
       a week, the channels without one too, so a channel is asked once, never at each drawing. */
    /* (2.5, #84) With the guide off too (Logos for Channels Without One is its own setting: an LG with the guide off had no
       logo at all), and in the countries of 2.5 (the one a category writes out, the channel's own tag, the screen's): a
       channel the server had none for is asked again when its countries change, or after 2 days, never kept a week as
       before (an Indian portal's channels asked in the United Kingdom stayed without one for a week). */
    var oldGlogo = {};
    var glogo = {};               // channel id -> the guide's logo ("" none)
    var gDay = {};                // channel id -> the day its logo was found (those kept in the screen's storage)
    var gNeg = {};                // (2.4.2) channel id -> the countries the server had no logo for it in ("gb,us")
    var gName = {};               // (2.5.7, #84) channel id -> the name you had given it then: another one since, looked for again
    var gMiss = {};               // channel id -> when it could not be asked (no server, no country): not again for 10 minutes
    var gWait = {}, gQueue = [], gTimer = null, gBusy = false, gLoad = null, gSave = null, gNoServer = false, gFound = 0, gAsked = 0, gSaid = 0;
    var GLOGO_DAYS = 7, GLOGO_MISS_DAYS = 1, GLOGO_BATCH = 300, GLOGO_KEEP = 20000;
    function today() { return Math.floor(Date.now() / 86400000); }
    // (2.4, #84) Settings > TV Guide > Logos for Channels Without One
    function libOff() { return TV.pref("logoLibrary") === false; }
    function guideLogo(ch, cb) {
        var id = ch && ch.id;
        forgetOldTeamLogo(ch);
        if (!id || libOff()) { cb(""); return; }
        if (glogo[id] !== undefined) { cb(glogo[id]); return; }
        if (gMiss[id] && Date.now() - gMiss[id] < 10 * 60000) { cb(""); return; }
        if (gWait[id]) { gWait[id].push(cb); return; }
        gWait[id] = [cb];
        gQueue.push(ch);
        if (!gTimer && !gBusy) gTimer = setTimeout(askLogos, 250);
    }
    /* what the screen's storage has (once); the channels without a logo of their own get theirs at once. (2.4.2) Its
       version 2 keeps the countries of the channels without one; those of version 1 (2.4) are asked again */
    function glogoLoad() {
        if (!gLoad) gLoad = (TV.idb ? TV.idb.get("glogos") : Promise.resolve(null)).then(function (s) {
            var day = today();
            if (!s || (s.v !== 1 && s.v !== 2) || !s.m || !s.d) return;
            // (2.5.2, #84) those found before it (American channels had a British one), or with other logo packs (added on another
            // screen): found again as the cards are drawn
            if ((s.nv < 5 || s.nv > 11) || (s.p || "") !== packIds()) return;
            var names = TV.pref("chanNames") || {}, was = s.n || {};
            Object.keys(s.m).forEach(function (id) {
                var e = s.m[id];
                if (!e || glogo[id] !== undefined) return;
                // Version 5 may contain a generic sports fallback. Recheck only those
                // channels; manually selected logos live separately in chanLogos.
                if (s.nv !== 11) {
                    var ch = TV.data && TV.data.channel && TV.data.channel(id);
                    if (ch && (teamFeed(ch) || teamGuideId(ch) || (s.nv < 9 && sportsLogoKeys(ch)))) return;
                    if (!ch) oldGlogo[id] = 1;
                }
                if ((was[id] || "") !== (names[id] || "")) return;           // (2.5.7) renamed since
                if (was[id]) gName[id] = was[id];
                if (e.length === 3 && s.d[e[1]] !== undefined && day - e[0] < GLOGO_DAYS) { glogo[id] = s.d[e[1]] + e[2]; gDay[id] = e[0]; }
                // (2.4.8, #84) the misses of before are asked again once: the server knows more channels now, and the names are read better.
                // (2.5.8) And after each update of APL TV: a miss of the version before hid for a day the logos the new one finds
                else if (e.length === 2 && typeof e[1] === "string" && day - e[0] < GLOGO_MISS_DAYS && s.av === (TV.VERSION || "")) { gNeg[id] = e[1]; gDay[id] = e[0]; }
            });
        }, function () {});
        return gLoad;
    }
    // (a new catalog's channels: their kept logos again, js/data.js makes new ones at each refresh)
    function saidName(c) { var n = (TV.pref("chanNames") || {})[c.id]; if (n) gName[c.id] = n; else delete gName[c.id]; }
    /* (2.5.7, #84) Channels renamed (their menu, Edit on Your Phone, another screen) or given their name back: the logo
       found with the name before is forgotten, and looked for again as the card is drawn */
    function namesChanged() {
        var names = TV.pref("chanNames") || {}, n = 0;
        function look(id) {
            if ((gName[id] || "") === (names[id] || "")) return;
            delete gName[id];
            if (glogo[id] === undefined && gNeg[id] === undefined && !gMiss[id] && !oDone[id]) return;
            var c = TV.data && TV.data.channel ? TV.data.channel(id) : null;
            if (c && c.glogo) { c.logo = ""; delete c.glogo; }
            delete glogo[id]; delete gDay[id]; delete gNeg[id]; delete gMiss[id]; delete oDone[id];
            n++;
        }
        Object.keys(gName).forEach(look);
        Object.keys(names).forEach(look);
        if (n && !gSave) gSave = setTimeout(glogoSave, 5000);
        return n;
    }
    function forgetOldTeamLogo(ch) {
        if (!ch || !oldGlogo[ch.id]) return;
        delete oldGlogo[ch.id];
        if (!teamFeed(ch) && !teamGuideId(ch) && !sportsLogoKeys(ch)) return;
        delete glogo[ch.id]; delete gDay[ch.id]; delete gNeg[ch.id];
        if (ch.glogo) { ch.logo = ""; delete ch.glogo; }
    }
    function giveKept() {
        if (!TV.data || !TV.data.channel || libOff()) return;
        namesChanged();
        Object.keys(glogo).forEach(function (id) {
            var c = TV.data.channel(id); forgetOldTeamLogo(c);
            if (c && glogo[id] && !c.logo) { c.logo = glogo[id]; c.glogo = 1; }
        });
    }
    // keep: the server had logos for its countries (codes), so the answer counts (none too)
    function settle(c, url, keep, codes) {
        delete oldGlogo[c.id];
        // Bundled images need no disk cache and are already available offline.
        if (/^data:image\/png;base64,/.test(url || "")) keep = false;
        if (url || keep) glogo[c.id] = url; else gMiss[c.id] = Date.now();
        saidName(c);
        if (keep) {
            if (url) delete gNeg[c.id]; else gNeg[c.id] = codes || "";
            gDay[c.id] = today(); if (!gSave) gSave = setTimeout(glogoSave, 5000);
        }
        if (url && !c.logo) { c.logo = url; c.glogo = 1; }
        var w = gWait[c.id];
        delete gWait[c.id];
        (w || []).forEach(function (f) { try { f(url); } catch (e) {} });
    }
    // kept as data.js keeps its pictures: each folder once; the newest GLOGO_KEEP channels
    function glogoSave() {
        gSave = null;
        var ids = Object.keys(gDay), dirs = [], at = {}, m = {};
        if (ids.length > GLOGO_KEEP) ids = ids.sort(function (a, b) { return gDay[b] - gDay[a]; }).slice(0, GLOGO_KEEP);
        ids.forEach(function (id) {
            var u = glogo[id] || "", k = u.lastIndexOf("/") + 1, d = u.slice(0, k);
            if (!u) { if (gNeg[id] !== undefined) m[id] = [gDay[id], gNeg[id]]; return; }
            if (at[d] === undefined) { at[d] = dirs.length; dirs.push(d); }
            m[id] = [gDay[id], at[d], u.slice(k)];
        });
        var names = {};
        Object.keys(gName).forEach(function (id) { if (m[id]) names[id] = gName[id]; });
        if (TV.idb) TV.idb.set("glogos", { v: 2, nv: 11, av: TV.VERSION || "", p: packIds(), d: dirs, m: m, n: names });
    }
    function packIds() { return TV.logoPacks ? TV.logoPacks.list().map(function (p) { return p.url; }).join(" ") : ""; }
    // (2.5.2) a logo pack added, read again or taken out: every logo found for a channel without one is looked for again
    function logosAgain() {
        Object.keys(glogo).forEach(function (id) { var c = TV.data && TV.data.channel ? TV.data.channel(id) : null; if (c && c.glogo) { c.logo = ""; delete c.glogo; } });
        glogo = {}; gDay = {}; gNeg = {}; gMiss = {}; gName = {}; oDone = {};
        glogoSave();
        if (TV.live && TV.live.logosAgain) TV.live.logosAgain();
        fire();
    }
    /* (2.5.7, #84) A channel you renamed: its logo is looked for with your name first, then with the provider's. Only the
       provider's was, so a name put right never gave its logo, though Search by Name found it */
    function yourName(c) { return c.orig !== undefined && c.name && c.name !== c.orig ? c.name : ""; }
    function nameHere(c) { return yourName(c) || c.cname || c.name; }
    /* A league-wide guide id can be shared by team feeds. Prefer the specific
       channel name when the id only names the league. */
    function teamFeed(c) {
        if (!c) return false;
        var name = String(c.cname || c.name || "");
        return /\b(?:mlb|nba|nhl|nfl)\b/i.test(name) &&
            /[a-z]{3,}/i.test(name.replace(/\b(?:mlb|nba|nhl|nfl|tv|hd|fhd|uhd|live|feed|backup|network|sports|extra|channel)\b/gi, ""));
    }
    function teamAuto(c) { return teamFeed(c) && !(TV.pref("chanLogos") || {})[c.id]; }
    function teamGuideId(c) {
        return /^(?:mlb|nba|nhl|nfl)(?:[ ._-]*(?:tv|network))?(?:\.[a-z]{2})?$/i.test(String(c.epg || "")) &&
            /\b(?:mlb|nba|nhl|nfl)\b/i.test(String(c.cname || c.name || "")) &&
            /[a-z]{3,}/i.test(String(c.cname || c.name || "").replace(/\b(?:mlb|nba|nhl|nfl|tv|hd|fhd|uhd|live|feed|backup)\b/gi, ""));
    }
    function logoKeys(c) {
        var out = [], yours = yourName(c), id = c.epg ? "#id:" + String(c.epg).toLowerCase() : "", own = compact(c.cname);
        if (id && !yours && !teamFeed(c) && !teamGuideId(c)) out.push(id);
        var k = compact(nameHere(c)), e = endCountry(c);
        if (k) out.push(k);
        if (teamFeed(c)) {
            var team = compact(String(nameHere(c) || "").replace(/\b(?:mlb|nba|nhl|nfl)\b/ig, ""));
            if (team && team !== k) out.push(team);
        }
        if (id && !yours && !teamFeed(c) && teamGuideId(c)) out.push(id);
        // (2.4.8, #84) "UTSAV PLUS UK": its name without the country
        if (e && e.key) out.push(e.key);
        plainNames(c).forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
        if (yours) { if (id) out.push(id); if (own && out.indexOf(own) < 0) out.push(own); }
        return out;
    }
    // from the plainest name to the one written ("US (S) FUSE TV EAST": FUSE TV first), the provider's last for a renamed one
    function plainFirst(c) {
        var own = yourName(c) ? compact(c.cname) : "", l = logoKeys(c).filter(function (k) { return k.indexOf("#id:") !== 0 && k !== own; }).reverse();
        return own && own !== compact(nameHere(c)) ? l.concat(own) : l;
    }
    /* (#84, 22/12) What providers write around a name: a country in front ("US BET JAMS", when it is the category's or the
       screen's), a mark in brackets ("US (S) GRIT"), an American channel's coast ("METV EAST", "ION (WEST)"). Its name
       without them, asked after the name as it is written. None of these had a logo, on 16 channels tried */
    /* (2.5.7, #84) The names providers write that no rule finds: another spelling, an old name, a network's initials. To the
       name the public lists have */
    var LOGO_NAMES = { cbsnlosangeles: "cbsnewslosangeles", ctvn: "cornerstonetv", texas21: "txa21", "69newsphiladelphia": "wfmz69", "69news": "wfmz69", beksportsnews: "beksports",
        aasthaprime: "aasthaprime1", jinvanitv: "jinvanichannel", jinvani: "jinvanichannel", bollywoodpremiere: "tataplaybollywoodpremiere", bollywoodpremiereus: "tataplaybollywoodpremiere",
        dhamakamovies: "dhamakamoviesb4u", dhinchakmovies: "dhinchaak", dhinchak: "dhinchaak", dhinchaakmovies: "dhinchaak", enter10: "enterr10", "9xmusic": "9xm", indiatvnews: "indiatv",
        cnbcaawaz: "cnbcawaaz", cnbcaawazchannel: "cnbcawaaz", cnbcawaz: "cnbcawaaz", bharat24news: "bharat24", bharatsamachaar: "bharatsamachar", storytv: "storytelevision",
        kabel1: "kabeleins", kabel1doku: "kabeleinsdoku" };
    var LEAD_CC = { us: "us", usa: "us", uk: "gb", gb: "gb", ca: "ca", can: "ca", au: "au", aus: "au", nz: "nz", ie: "ie", "in": "in", ind: "in", ae: "ae", pk: "pk" };
    function plainNames(c) {
        var s = String(nameHere(c) || ""), out = [], ct = TV.data && TV.data.catOf ? TV.data.catOf(c) : {}, codes = countriesOf(ct), m, k;
        function add() {
            s = s.replace(/[\s\-|:(]+$/, "");              // ("STAR GOLD US PACIFIC -": its coast was not seen)
            k = compact(s);
            if ((k.length >= 2 || /^\s*e!\s*$/i.test(s)) && !COMMON_NAME.test(k) && out.indexOf(k) < 0) out.push(k);
            // (2.6, #84) the lists' own name for it once its marks are off too ("(IN) AASTHA PRIME", "CNBC AAWAZ - HINDI")
            if (LOGO_NAMES[k] && out.indexOf(LOGO_NAMES[k]) < 0) out.push(LOGO_NAMES[k]);
        }
        var known = LOGO_NAMES[compact(s)];
        // RTL II is Germany's RTLZWEI only there: Hungary's, Croatia's and France's are other channels
        if (!known && /^rtl(ii|2)$/.test(compact(s)) && (codes.indexOf("de") >= 0 || codes.indexOf("at") >= 0 || codes.indexOf("ch") >= 0)) known = "rtlzwei";
        if (known) out.push(known);
        m = s.replace(/\s*[(\[][^)\]]{0,12}[)\]]\s*/g, " ").trim();
        if (m && m !== s) { s = m; add(); }
        m = /^([a-z]{2,3})[\s|:\-]+(\S.*)$/i.exec(s);
        if (m && codes.indexOf(LEAD_CC[m[1].toLowerCase()] || "-") >= 0) { s = m[2]; add(); }
        /* (2.5.5, #84) and another country's mark ("CA STINGRAY HIP HOP" in an English category), the season's ("XMAS VEVO HIP
           HOP"), the language of its sound ("STAR SPORTS 1 HINDI"), "MH 1" for MH ONE */
        m = /^(?:usa?|uk|gb|can?|aus?|nz|ie|pk)[\s|:\-]+(\S.{6,})$/i.exec(s);
        if (m) { s = m[1]; add(); }
        m = /^(?:xmas|christmas)[\s|:\-]+(\S.{4,})$/i.exec(s);
        if (m) { s = m[1]; add(); }
        m = /^(.*\S)[\s|\-]+([a-z]{2,9})$/i.exec(s);
        if (m && codes.indexOf(END_CC[m[2].toLowerCase()] || "-") >= 0) { s = m[1]; add(); }
        // (2.5.8) before its coast and its sport: "STAR GOLD US PACIFIC - HINDI"
        m = /^(.*\S)[\s\-(]+(?:english|hindi|punjabi|tamil|telugu|kannada|malayalam|marathi|gujarati|bengali|bangla|bhojpuri|urdu)\)?$/i.exec(s);
        if (m && (compact(m[1]).length >= 5 || LOGO_NAMES[compact(m[1])])) { s = m[1]; add(); }
        // (2.5.7, #84) another country's version and its coast, whatever the category ("STAR GOLD US PACIFIC", "PTC PUNJABI USA EAST")
        m = /^(.*\S)[\s\-|(]+(?:usa?|canada|uk)[\s\-]+(?:east|west|pacific)\)?$/i.exec(s);
        if (m && compact(m[1]).length >= 4) { s = m[1]; add(); }
        // the sport it is in this category for ("HUB SPORTS 4 CRICKET")
        m = /^(.*\S\s*\d)[\s\-(]+cricket\)?$/i.exec(s);
        if (m && compact(m[1]).length >= 6) { s = m[1]; add(); }
        // "AND XPLOR" for &XPLOR
        m = /^(?:and|&)\s*(\S.{4,})$/i.exec(s);
        if (m) { var s1 = s; s = m[1]; add(); s = s1; }
        // its number in the provider's own list ("FOX CRICKET 501")
        m = /^(.*\S)\s+\d{3}$/.exec(s);
        if (m && compact(m[1]).length >= 6) { s = m[1]; add(); }
        m = s.replace(/(^|\D)1(?=\D|$)/, "$1one");
        if (m !== s) { var s0 = s; s = m; add(); s = s0; }
        m = /^(.*\S)[\s\-]+(?:east|west|eastern|western|pacific)(?:\s+coast)?$/i.exec(s);
        if (m && (codes.indexOf("us") >= 0 || codes.indexOf("ca") >= 0)) { s = m[1]; add(); }
        return out;
    }
    /* (2.5.2, #84) An American local station: "CBS 12 WDEF CHATTANOOGA", "US: ABC 7 NEW YORK", "WABC ABC 7", its network and
       its call sign. The station's own logo when one of your logo packs or the public list has it (APL TV's server, under
       "#us:wdef.cbs"), else its network's, from Wikimedia (the guides' ones say 4K). A network followed by neither a number nor a call sign is another channel (FOX SPORTS,
       CBS NEWS, PBS KIDS, whose second word looks like a call sign) */
    var WIKI = "https://upload.wikimedia.org/wikipedia/commons/thumb/", US_NET = {
        abc: "2/2f/ABC-2021-LOGO.svg", cbs: "e/ee/CBS_logo_%282020%29.svg", nbc: "9/9f/NBC_Peacock_1986.svg", fox: "9/95/FOX_wordmark-red.svg", cw: "b/b1/The_CW_2024.svg", pbs: "8/89/PBS_logo_2019.svg",
        ion: "2/28/Ion_logo.svg", telemundo: "6/68/Telemundo_logo_2018.svg", univision: "a/af/Logo_Univision_2019.svg", unimas: "3/34/Logo_UniM%C3%A1s_2021.svg", mynetworktv: "3/38/MyNetworkTV_2D_Logo.svg" };
    function netLogo(net) { var f = US_NET[net]; return f ? WIKI + f + "/960px-" + f.split("/").pop() + ".png" : ""; }
    var NO_CALL = /^(kids?|kids|kidz|kick|king|kino|know|west|wild|wwe|war|wars|wave|way|web|week|west|wine|wins?|with|wolf|wood|word|work|wrap|womens?|kill|kung|kite)$/i;
    /* (2.5.5, #84) Most of them are written with the city and nothing else: "ABC COLUMBUS", "PBSCOLUMBUS", "CW33 LAS VEGAS",
       "MY 48 GREENSBORO". The cities of the American television markets; in a category of local channels (local), what
       follows the network is a city even when it is misspelt, unless it is one of the network's other channels */
    var US_CITY = null, US_CITIES = "abilene akron albany albanyga albuquerque alexandria alpena altoona amarillo anchorage asheville atlanta augusta austin bakersfield baltimore bangor batonrouge bayarea beaumont bend billings " +
        "biloxi binghamton birmingham bloomington bluefield boise boston bowlinggreen bozeman bristol brownsville buffalo burlington butte casper cedarrapids charleston charlotte charlottesville " +
        "chattanooga cheyenne chicago chico cincinnati clarksburg cleveland colombus coloradosprings columbia columbus columbusga corpuschristi dallas davenport dayton denver desmoines detroit dothan " +
        "duluth durham eauclaire elkhart elmira elpaso erie eugene evansville fairbanks fargo fayetteville flint florence fortlauderdale fortmyers fortsmith fortwayne fortworth fresno ftlauderdale " +
        "ftmyers ftwayne ftworth gainesville glendive grandjunction grandrapids greatfalls greenbay greensboro greenville gulfport hannibal harlingen harrisburg hartford hattiesburg helena honolulu " +
        "houston huntington huntsville idahofalls indianapolis jackson jacksonmi jacksonms jacksonville johnsoncity johnstown jonesboro joplin juneau kalamazoo kansascity klamath knoxville lacrosse " +
        "lafayette lafayettein lancaster lansing laredo lasvegas laurel lexington lima lincoln littlerock longview losangeles louisville lubbock lynchburg macon madison mankato marquette mcallen " +
        "medford memphis meridian miami milwaukee minneapolis missoula mobile moline monroe monterey montgomery myrtlebeach naples nashville newengland newhaven neworleans newyork norfolk northplatte " +
        "oakland oklahomacity omaha orlando ottumwa paducah palmsprings panamacity pensacola peoria philadelphia phoenix pittsburgh plattsburgh pocatello portland portlandauburn presque providence " +
        "pueblo puertorico quincy raleigh rapidcity redding reno rhinelander richmond roanoke rochester rockford sacramento saginaw saintlouis salinas saltlake sanantonio sandiego sanfrancisco sanjose " +
        "santabarbara santafe savannah schenectady scottsbluff scranton seattle sioux siouxfalls southbend southflorida spartanburg spokane springfield springfieldmo stlouis stockton stpaul stpete " +
        "syracuse tacoma tallahassee tampa tampabay temple terrehaute thomasville toledo topeka traversecity tricities tucson tulsa twinfalls tyler utica waco washington waterloo watertown wausau " +
        "westpalm wichita wichitafalls wilkesbarre wilmington winstonsalem yakima youngstown yuma zanesville";
    var NOT_LOCAL = /^(news|sports?|deportes|business|kids|golf|plus|myster|reality|weather|nature|movies?|soul|famil|entertain|network|create|world|encore|live|univers|now|gold|classic|comed|drama|crime|life|spark|cinema|music|hits)/;
    function usCity(text) {
        var c = String(text || "").toLowerCase().replace(/[^a-z]/g, ""), n;
        if (!US_CITY) { US_CITY = {}; US_CITIES.split(" ").forEach(function (x) { US_CITY[x] = 1; }); }
        for (n = Math.min(c.length, 16); n >= 4; n--) if (US_CITY[c.slice(0, n)] === 1) return true;
        return false;
    }
    function isLocal(ct) { return /\blocals?\b/i.test((ct && (ct.raw || ct.name)) || ""); }
    function station(name, local) {
        var s = String(name || "").replace(/^[\s|\-:]*(?:usa?|en|english)[\s|:\-]+/i, ""), m, call = "", net = "";
        function sign(x) { return x && !NO_CALL.test(x) ? x.toUpperCase() : ""; }
        m = /^\W*(?:the\s+)?(abc|cbs|nbc|fox|cw|pbs|ion|telemundo|univision|unimas|metv|my\s?network\s?tv|mytv)[\s\-|:(]+(?:(\d{1,3}(?:[\/.]\d{1,3})?)(?![a-z0-9]))?[\s\-|:()]*(?:([kw][a-z]{2,3})(?![a-z]))?/i.exec(s);
        if (m && (m[2] || sign(m[3]))) { net = m[1]; call = sign(m[3]); }
        else if ((m = /^\W*([kw][a-z]{2,3})(?:-?(?:tv|dt|ld|cd|cw)\d?)?(?![a-z])[\s\-|:()]+(?:\d{1,3}[\s\-|:()]+)?(abc|cbs|nbc|fox|cw|pbs|ion|telemundo|univision|unimas|metv)(?![a-z])/i.exec(s)) && sign(m[1])) { net = m[2]; call = sign(m[1]); }
        // (2.5.5) its network and its city, its number stuck to it or not
        var city = false, rest, num;
        if (!net && (m = /^\W*(?:the\s+)?(abc|cbs|nbc|fox|cw|pbs|ion|telemundo|univision|unimas|metv|my\s?network\s?tv|my\s?net|mytv|my)(.+)$/i.exec(s))) {
            num = /^[\s\-|:(]*\d{1,3}(?!\d)/.exec(m[2]);
            rest = (num ? m[2].slice(num[0].length) : m[2]).replace(/^[^a-z]+/i, "");
            city = usCity(rest);
            if (city || (local && rest && !NOT_LOCAL.test(rest.toLowerCase()) && (num || (/^[^a-z]/i.test(m[2]) && !/^my$/i.test(m[1]))))) net = m[1]; else city = false;
        }
        // its call sign and its number, without its network ("WJXT 4 JACKSONVILLE"; the network of the best known ones)
        if (!net && (m = /^\W*([kw][a-z]{2,3})(?:-?(?:tv|dt|ld|cd))?[\s\-|:(]+\d{1,3}(?!\d)(.*)$/i.exec(s)) && sign(m[1]) && (local || usCity(m[2]))) return { net: /^(ktla|wpix|wgn)$/i.test(m[1]) ? "cw" : "", call: sign(m[1]), key: "#us:" + m[1].toLowerCase(), city: true };
        net = net.toLowerCase().replace(/\s/g, "");
        if (/^my(net)?$/.test(net)) net = "mytv";
        return net ? { net: net === "mytv" ? "mynetworktv" : net, call: call, key: call ? "#us:" + call.toLowerCase() + "." + net : "", city: city || !!local } : null;
    }
    /* (2.4.8, #84) A name that ends with a country ("STAR BHARAT USA", "UTSAV PLUS UK" in a Hindi category): that country,
       and the name before it. Never for a name that is only that, or a single word before it of 2 letters */
    var END_CC = { uk: "gb", gb: "gb", usa: "us", us: "us", canada: "ca", ca: "ca", australia: "au", aus: "au", india: "in", uae: "ae", pakistan: "pk", ireland: "ie", nz: "nz", mena: "ae" };
    function endCountry(c) {
        var m = /^(.*\S)[\s\-|(\[]+([a-z]{2,9})[)\]]?\s*$/i.exec(String(nameHere(c) || "")), cc = m && END_CC[m[2].toLowerCase()], k = cc ? compact(m[1]) : "";
        return k.length > 2 ? { cc: cc, key: k } : null;
    }
    /* (2.4.2, #151) Change Logo > Search by Name: the logos the public guides give (APL TV's server: their <icon>s and
       iptv-org's) for a name typed, in the channel's countries, the screen's, then the countries with the most channels
       (12 at most, the server's limit). The server knows a name only by its whole print: the name as the guides write
       it ("BBC One", "TF1", with or without "TV"), and their guide ids ("TF1.fr", "BBCOne.uk"). Promise of
       [{ url, ccs: [countries] }], each picture once, the channel's countries first */
    var FIND_CC = ["us", "gb", "in", "fr", "de", "es", "it", "ca", "br", "tr", "pl", "pt", "nl", "mx", "au", "be", "ch"];
    function findLogos(ch, text) {
        if (!TV.cloud || !TV.cloud.ok()) return Promise.resolve([]);
        var ct = ch && TV.data && TV.data.catOf ? TV.data.catOf(ch) : {}, ccs = [], base = [], q = {};
        function cc(c) { if (c && ccs.indexOf(c) < 0 && ccs.length < 11) ccs.push(c); }
        function key(l, k) { if (k && k.length >= 2 && l.indexOf(k) < 0) l.push(k); }
        (ch ? logoCountries(ch, ct) : []).forEach(cc);
        cc(homeCountry()); cc(LANG_COUNTRY[TV.lang]);
        FIND_CC.forEach(cc);
        ccs.push("zz");                            // (2.5.7, #84) and the public list of every country, as for the cards
        var c0 = compact(text), slug = String(text || "").toLowerCase();
        try { slug = slug.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
        slug = slug.replace(/\+/g, "plus").replace(/[^a-z0-9.]+/g, "");
        key(base, c0);
        key(base, /tv$/.test(c0) ? c0.slice(0, -2) : c0 + "tv");
        key(base, /channel$/.test(c0) ? c0.slice(0, -7) : c0 + "channel");
        if (/^[a-z0-9]+\.[a-z]{2,3}$/.test(slug)) key(base, "#id:" + slug);           // a guide id typed as it is
        if (ch && c0 === compact(nameHere(ch))) logoKeys(ch).forEach(function (k) { key(base, k); });
        else plainNames({ name: text, cat: ch && ch.cat, src: ch && ch.src }).forEach(function (k) { key(base, k); });
        var st = station(text);
        if (!base.length) return Promise.resolve([]);
        var bare = slug.replace(/\./g, "");
        ccs.forEach(function (c) { var l = base.slice(); if (c === "us" && st && st.key) l.push(st.key); if (bare) key(l, "#id:" + bare + "." + (c === "gb" ? "uk" : c)); q[c] = l; });
        return TV.cloud.post("/v1/logos", { q: q }, 20000).then(function (j) {
            var logos = (j && j.logos) || {}, out = [], at = {};
            ccs.forEach(function (c) {
                var l = logos[c] || {};
                q[c].forEach(function (k) {
                    var u = l[k];
                    if (!u || !/^https?:\/\//i.test(u)) return;
                    if (at[u] !== undefined) { if (out[at[u]].ccs.indexOf(c) < 0) out[at[u]].ccs.push(c); return; }
                    at[u] = out.length;
                    out.push({ url: u, ccs: [c] });
                });
            });
            if (st && netLogo(st.net)) out.push({ url: netLogo(st.net), ccs: ["us"] });
            return out;
        }, function (e) { TV.log("logo search: " + (e && e.message)); return []; });
    }
    /* (#84, 22/12) The logo found is a dead link (BET JAMS: a file gone from Wikipedia): the next ones its name has, each
       tried on this screen (load: js/ui.js loadLogo), and the one that shows is kept. Once a session for a channel, two
       channels at a time; a short name only in its own countries */
    var oDone = {}, oQueue = [], oBusy = 0;
    function otherLogo(ch, bad, load, cb) {
        if (!ch || libOff() || oDone[ch.id]) { cb(null); return; }
        oDone[ch.id] = 1;
        oQueue.push([ch, bad, load, cb]);
        otherNext();
    }
    function otherNext() {
        if (oBusy >= 2 || !oQueue.length) return;
        oBusy++;
        var z = oQueue.shift(), ch = z[0], codes = logoCountries(ch, TV.data && TV.data.catOf ? TV.data.catOf(ch) : {}), names = plainFirst(ch), sure = names.length && sureKey(names[0]);
        function end(a, u) {
            oBusy--;
            if (glogo[ch.id] !== undefined || a) {
                glogo[ch.id] = u || ""; saidName(ch);
                if (u) { delete gNeg[ch.id]; ch.logo = u; ch.glogo = 1; } else { gNeg[ch.id] = codes.join(","); if (ch.glogo) { ch.logo = ""; delete ch.glogo; } }
                gDay[ch.id] = today(); if (!gSave) gSave = setTimeout(glogoSave, 5000);
            }
            try { z[3](a); } catch (e) {}
            otherNext();
        }
        // (by its plainest name: "BET JAMS (EAST)" is looked for as BET JAMS)
        findLogos(ch, names[0] || nameHere(ch)).then(function (l) {
            l = l.filter(function (x) { return x.url !== z[1] && (sure || x.ccs.some(function (c) { return codes.indexOf(c) >= 0; })); }).slice(0, 5);
            (function next(i) { if (i >= l.length) { end(null, ""); return; } z[2](l[i].url, function (a) { if (a) end(a, l[i].url); else next(i + 1); }); })(0);
        });
    }
    // (2.4.2, #151) a country's name in the screen's language ("gb": United Kingdom), else its code
    var ccNames = null, ccLang = "";
    function countryName(c) {
        var up = String(c || "").toUpperCase();
        if (up === "ZZ") return TV.t("International");
        try {
            if (ccLang !== TV.lang && global.Intl && global.Intl.DisplayNames) { ccNames = new global.Intl.DisplayNames([TV.hant || TV.langKey === "pt-pt" || TV.langKey === "ca" ? TV.locale : TV.lang || "en"], { type: "region" }); ccLang = TV.lang; }
            var n = ccNames && ccNames.of(up);
            if (n && n !== up) return n;
        } catch (e) {}
        var g = S.groupName ? S.groupName(up === "GB" ? "UK" : up) : up;
        return g || up;
    }
    /* (2.4.2, #151) Where a provider's guide comes from (Find It in the Guide): its playlist's name and the guide's site */
    function guideFrom(srcId) {
        var s = TV.data.sourceOf ? TV.data.sourceOf({ src: srcId }) : null, cat = TV.data.catalog(), url = "", m;
        (cat && cat.epg || []).forEach(function (e) { if (!url && e.src === srcId) url = e.url || ""; });
        var host = (m = /^https?:\/\/([^\/?#:]+)/i.exec(url)) ? m[1].replace(/^www\./, "") : "";
        return [s && s.name || "", host].filter(Boolean).join("  ·  ");
    }
    /* (2.5, #84) where to look for a channel's logo: the country of its own tag ("IN: Star Plus"), then its category's */
    function logoCountries(c, ct) {
        var t = S.channel ? S.channel(c.raw || c.name || "").tag : "", out = (TAG_COUNTRY[t] || []).slice();
        var e = endCountry(c);
        if (e && out.indexOf(e.cc) < 0) out.unshift(e.cc);
        countriesOf(ct).forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
        return out.slice(0, 3);
    }
    /* (2.4.9, #84) The channels its own countries had no logo for ("UK HINDI: ZEE TV", asked in the United Kingdom): asked
       once more as Change Logo > Search by Name does, which found them: with and without "TV" or "Channel", in the
       screen's country and those with the most channels. Never a name so common that another country's channel would
       answer ("Sport 1", "Canal 5", "News").
       A short name (GRIT, TBS, FYI: 2 to 4 letters; he named them again on 22/12) or one found only without its "TV"
       (FUSE TV) is taken in its own countries, else where one country alone has it, else in the country the other
       channels of its category come from; never in one picked at random (TNT is in four countries). */
    var COMMON_NAME = /^(sports?|deportes?|movies?|films?|cinema|cine|kino|news|noticias|music|musica|musik|kids|junior|baby|family|comedy|action|drama|horror|documentary|docu|nature|general|info|infos|local|premium|vip|test|events?|live|direct|channel|chaine|kanal|canal|canale|tele|television|antena|antenna|radio|ppv|national|regional|world|international|entertainment|classic|classics|retro|gold|plus|prime|extra|first|one|two|three|four|five|star|life|style|lifestyle|travel|food|fashion|gospel|religion|islam|quran|cartoons?|anime|series|novelas?)?\d*(tv|hd|fhd|uhd|4k|sd|channel)?\d*$/;
    // (the server answers 12 countries and 5,000 names at a time: 45 channels, 8 names each and its guide id)
    var WIDE_BATCH = 45, WIDE_CC = ["us", "gb", "in", "fr", "de", "es", "it", "ca", "br", "tr", "pl", "pt", "nl", "mx", "au"];
    function wideKeys(c) {
        var out = [];
        function add(k) { if (k && k.length >= 2 && !COMMON_NAME.test(k) && out.indexOf(k) < 0) out.push(k); }
        // the plainest name first ("US (S) FUSE TV EAST": FUSE TV, then the others)
        plainFirst(c).forEach(function (k) {
            add(k);
            if (COMMON_NAME.test(k)) return;
            add(/tv$/.test(k) ? k.slice(0, -2) : k + "tv");
            add(/channel$/.test(k) ? k.slice(0, -7) : k + "channel");
            if (/channel$/.test(k)) add(k.slice(0, -7) + "tv");           // (2.5.7) "SHARDA CHANNEL": SHARDA TV
            if (/television$/.test(k)) { add(k.slice(0, -10)); add(k.slice(0, -10) + "tv"); }
        });
        return out.slice(0, 8);
    }
    // long enough to be that channel wherever it is found
    function sureKey(k) { return k.length >= 5; }
    /* (2.5.5, #84) A channel of a family none of the lists has (TBN SMILE, STINGRAY 80S): the family's logo, as an American
       station takes its network's */
    var FAMILY = [[/^tbn(?![a-z0-9])/, "https://i.imgur.com/9A0AYyq.png"], [/(^|[^a-z])stingray(?![a-z])/, WIKI + "5/5b/Stingray_Music_logo.svg/960px-Stingray_Music_logo.svg.png"]];
    function familyLogo(c) {
        var s = String(nameHere(c) || "").toLowerCase().trim(), i;
        for (i = 0; i < FAMILY.length; i++) if (FAMILY[i][0].test(s)) return FAMILY[i][1];
        return "";
    }
    function askWider(list, codesOf) {
        var found = {}, i = 0;
        function part() {
            var some = list.slice(i, i + WIDE_BATCH), q = {}, of = {}, n = 0;
            i += WIDE_BATCH;
            if (!some.length) return Promise.resolve(found);
            var wide = [];
            function cc(l, c) { if (c && l.indexOf(c) < 0 && l.length < 11) l.push(c); }
            some.forEach(function (c) { (codesOf[c.id] || []).forEach(function (x) { cc(wide, x); }); });
            cc(wide, homeCountry()); cc(wide, LANG_COUNTRY[TV.lang]);
            WIDE_CC.forEach(function (x) { cc(wide, x); });
            wide.push("zz");                       // (2.5.5) the public list of every country, last
            some.forEach(function (c) {
                var ks = wideKeys(c);
                if (!ks.length) return;
                of[c.id] = ks;
                wide.forEach(function (x) { var l = q[x] = q[x] || {}; ks.concat("#id:" + ks[0] + "." + (x === "gb" ? "uk" : x)).forEach(function (k) { if (!l[k]) { l[k] = 1; n++; } }); });
            });
            if (!n) return part();
            var body = {};
            Object.keys(q).forEach(function (x) { body[x] = Object.keys(q[x]); });
            return TV.cloud.post("/v1/logos", { q: body }, 20000).then(function (j) {
                var logos = (j && j.logos) || {};
                var unsure = [], from = {};
                // the first of these names this country has a logo for
                function at(x, ks) { var l = logos[x], u = ""; if (l) ks.concat("#id:" + ks[0] + "." + (x === "gb" ? "uk" : x)).some(function (k) { u = l[k] || ""; return !!u; }); return u; }
                function catOf(c) { return String(c.cat || ""); }
                function vote(c, x) { var v = from[catOf(c)] = from[catOf(c)] || {}; v[x] = (v[x] || 0) + 1; }
                some.forEach(function (c) {
                    var ks = of[c.id], own = codesOf[c.id] || [], far = wide.filter(function (x) { return own.indexOf(x) < 0; }), sure;
                    if (!ks) return;
                    // its own countries first, then the others in the search's order
                    if (own.some(function (x) { return !!(found[c.id] = at(x, ks)); })) return;
                    delete found[c.id];
                    sure = ks.filter(sureKey);
                    if (sure.length && far.some(function (x) { var u = at(x, sure); if (u) { found[c.id] = u; vote(c, x); } return !!u; })) return;
                    var has = far.filter(function (x) { return x !== "zz" && !!at(x, ks); });
                    if (!has.length && at("zz", ks)) has = ["zz"];
                    if (has.length === 1) { found[c.id] = at(has[0], ks); vote(c, has[0]); } else if (has.length) unsure.push([c, has, ks]);
                });
                // in several countries: the one its category's other channels were found in
                unsure.forEach(function (z) {
                    var v = from[catOf(z[0])] || {}, best = z[1].slice().sort(function (a, b) { return (v[b] || 0) - (v[a] || 0); })[0];
                    if (v[best]) found[z[0].id] = at(best, z[2]);
                });
                return part();
            });
        }
        // not answered: nothing kept about those channels, asked again later
        return part().then(function (f) { return { found: f, ok: true }; }, function (e) { if (gSaid++ < 3) TV.log("guide logos, further: " + (e && e.message)); return { found: found, ok: false }; });
    }
    /* Unnumbered PNG fallbacks. TSN+ is cropped from the public TSN+ logo
       in iptv-epg.org. Sportsnet+ is the unnumbered SaskTel artwork, with the
       background removed and dark lettering made white for TV tiles. */
    var SPORTS_MARK = {
        tsn: "data:image/png;base64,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",
        sn: "data:image/png;base64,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"
    };
    function sportsLogoKeys(c) {
        var m = c && /\b(tsn|sportsnet|sn)\s*(?:\+|plus)\s*0*(\d{1,3})\b/i.exec(String(c.cname || c.raw || c.name || ""));
        if (!m || +m[2] < 1 || +m[2] > 100) return null;
        var tsn = m[1].toLowerCase() === "tsn", n = String(+m[2]), pad = n.length < 2 ? "0" + n : n;
        var keys = tsn ? ["tsnplus" + pad, "tsnplus" + n] : ["snplus" + n, "snplus" + pad, "sportsnetplus" + n];
        return { keys: keys, fallback: tsn ? "tsn" : "sn" };
    }
    function sportsAuto(ch) {
        return !!sportsLogoKeys(ch) && !(TV.pref("chanLogos") || {})[ch.id];
    }
    function sportsLogoUrl(sports, logos, codes) {
        var order = ["ca"].concat(codes.filter(function (x) { return x !== "ca"; })), i, j, l;
        for (i = 0; i < order.length; i++) {
            l = logos[order[i]];
            if (!l) continue;
            for (j = 0; j < sports.keys.length; j++) if (l[sports.keys[j]]) return l[sports.keys[j]];
        }
        return SPORTS_MARK[sports.fallback] || "";
    }
    function askLogos() {
        gTimer = null;
        if (gBusy) return;
        gBusy = true;
        var batch = [];
        glogoLoad().then(function () { return TV.logoPacks && TV.logoPacks.ready ? TV.logoPacks.ready() : null; }).then(function (pack) {
            var q = {}, codesOf = {}, n = 0;
            while (gQueue.length && batch.length < 60) {
                var c = gQueue.shift();
                if (!gWait[c.id]) continue;
                if (glogo[c.id] !== undefined) { settle(c, glogo[c.id], false); continue; }
                var ct = TV.data && TV.data.catOf ? TV.data.catOf(c) : {}, codes = ct.adult ? [] : logoCountries(c, ct), st = station(nameHere(c), isLocal(ct));
                if (st && (st.call || st.city) && !ct.adult && codes.indexOf("us") < 0) codes = codes.concat("us");
                // (2.5.2, #84) your logo packs first: the channel's name, or the station's call sign
                var own = pack ? pack(logoKeys(c).filter(function (k) { return k.indexOf("#id:") !== 0; }), st && st.call, codes) : "";
                if (own) { settle(c, own, true, codes.join(",")); continue; }
                // nothing to ask (an adult channel, the server not there): its name, this time only. (2.5.5, #84) A category that
                // names no country ("SPORTS| CRICKET") was never looked for: it goes straight to the search further (askWider)
                if (ct.adult || gNoServer || !TV.cloud || !TV.cloud.ok()) { settle(c, st && codes.indexOf("us") >= 0 ? netLogo(st.net) : "", false); continue; }
                // (2.4.2) the server had none in these same countries lately: its name, without asking
                if (gNeg[c.id] === codes.join(",")) { glogo[c.id] = ""; settle(c, "", false); continue; }
                var sports = sportsLogoKeys(c);
                if (sports && codes.indexOf("ca") < 0) codes = codes.concat("ca");
                codesOf[c.id] = codes;
                var searchKeys = sports ? sports.keys : logoKeys(c);
                searchKeys.forEach(function (k) { codes.forEach(function (code) { var l = q[code] = q[code] || {}; if (!l[k]) { l[k] = 1; n++; } }); });
                // (2.5.5) the United States' list is full: the worldwide one ("zz") has the stations too
                if (st && st.key) ["us", "zz"].forEach(function (x) { q[x] = q[x] || {}; if (!q[x][st.key]) { q[x][st.key] = 1; n++; } });
                batch.push(c);
            }
            if (!batch.length) return;
            // (2.4.3) none has a name to look for (only signs, an empty name): the server answered 400
            var bare = !n && batch.some(function (c) { return wideKeys(c).length; });
            if (!n && !bare) { batch.forEach(function (c) { settle(c, "", false); }); return; }
            var body = {};
            Object.keys(q).forEach(function (code) { body[code] = Object.keys(q[code]); });
            return (bare ? Promise.resolve(null) : TV.cloud.post("/v1/logos", { q: body }, 20000)).then(function (j) {
                var logos = (j && j.logos) || {}, got = 0, left = [], more = 0, exactSports = 0, genericSports = 0;
                batch.forEach(function (c) {
                    var codes = codesOf[c.id], keys = logoKeys(c), sports = sportsLogoKeys(c), url = "", known = false;
                    for (var i = 0; i < codes.length; i++) if (logos[codes[i]]) known = true;
                    if (sports) {
                        url = sportsLogoUrl(sports, logos, codes);
                        if (url) {
                            var exact = false;
                            ["ca"].concat(codes).some(function (cc) {
                                return sports.keys.some(function (k) { if (logos[cc] && logos[cc][k] === url) { exact = true; return true; } return false; });
                            });
                            if (exact) exactSports++; else genericSports++;
                        }
                    }
                    else {
                        for (i = 0; i < codes.length && !url; i++) {
                            var l = logos[codes[i]];
                            if (!l) continue;
                            for (var k = 0; k < keys.length && !url; k++) url = l[keys[k]] || "";
                        }
                    }
                    var st = !url && !sports && codes.indexOf("us") >= 0 ? station(nameHere(c), isLocal(TV.data && TV.data.catOf ? TV.data.catOf(c) : null)) : null;
                    if (st) url = st.key && (logos.us && logos.us[st.key] || logos.zz && logos.zz[st.key]) || netLogo(st.net);
                    if (url) got++; else if (!sports && wideKeys(c).length) { left.push(c); return; }
                    // kept only when the server has logos for its country (a country it has none for yet: asked another day)
                    settle(c, url, known, codes.join(","));
                });
                return (left.length ? askWider(left, codesOf) : Promise.resolve({ found: {}, ok: true })).then(function (far) {
                    left.forEach(function (c) { var u = far.found[c.id] || familyLogo(c); if (u) more++; settle(c, u, !!u || far.ok, codesOf[c.id].join(",")); });
                    if (exactSports || genericSports) TV.log("sports logos: " + exactSports + " exact, " + genericSports + " generic");
                    got += more; gAsked += batch.length; gFound += got;
                    if (gSaid++ < 3) TV.log("guide logos (APL TV's server): " + got + " of " + batch.length + " channels, " + n + " names asked in " + Object.keys(body).join(" ") + (more ? ", " + more + " found further" : "") + (gAsked > batch.length ? " (" + gFound + " of " + gAsked + " in all)" : ""));
                });
            }, function (e) {
                // a server from before 2.1.3 (no /v1/logos): not asked again this session; its name meanwhile
                if (e && (e.status === 404 || e.status === 405)) gNoServer = true;
                if (gSaid++ < 3) TV.log("guide logos: " + (e && e.message));
                batch.forEach(function (c) { settle(c, "", false); });
            });
        }).then(function () {
            gBusy = false;
            if (gQueue.length && !gTimer) gTimer = setTimeout(askLogos, 250);
        }, function () {
            gBusy = false;
            batch.forEach(function (c) { if (gWait[c.id]) settle(c, "", false); });     // never a card left waiting
        });
    }

    /* ---------- Xtream short guide, for the channels on screen ---------- */
    /* Some providers' guides keep the backslashes of their JSON ("\"Terminator\""): taken off */
    function unq(s) { return s && s.indexOf("\\") >= 0 ? s.replace(/\\(["'\\\/])/g, "$1") : s; }
    function b64(s) {
        try { return unq(decodeURIComponent(escape(global.atob(s || "")))); } catch (e) { try { return unq(global.atob(s || "")); } catch (e2) { return s || ""; } }
    }
    var queue = [], running = 0;
    function ensure(chans) {
        if (off()) return;
        chans.forEach(function (ch) {
            if (!ch || (ch.url && !/^stalker:/.test(ch.url)) || has(ch) || !ch.sid) return;   // M3U channels: XMLTV only
            if (shortDone[ch.id] && Date.now() - shortDone[ch.id] < 20 * 60 * 1000) return;
            shortDone[ch.id] = Date.now();
            queue.push(ch);
        });
        pump();
    }
    function pump() {
        while (running < 3 && queue.length) {
            var ch = queue.shift(), src = TV.data.sourceOf(ch), g = gen;
            if (!src || (src.type !== "xtream" && src.type !== "stalker")) continue;
            running++;
            if (src.type === "stalker") {
                (function (ch, g) {
                    TV.stalker.shortEpg(src, ch.sid).then(function (l) { if (l.length && g === gen) { progs["id|" + ch.id] = l; fire(); } }).catch(function () {}).then(function () { running--; pump(); });
                })(ch, g);
                continue;
            }
            (function (ch, g) {
                TV.data.xApi(src, "get_short_epg", "stream_id=" + ch.sid + "&limit=12").then(function (j) {
                    var l = (j && j.epg_listings || []).map(function (p) {
                        return [(parseInt(p.start_timestamp, 10) || 0) * 1000, (parseInt(p.stop_timestamp, 10) || 0) * 1000, b64(p.title), b64(p.description)];
                    }).filter(function (p) { return p[0] && p[1] > p[0]; }).sort(function (a, b) { return a[0] - b[0]; });
                    if (l.length && g === gen) { progs["id|" + ch.id] = l; fire(); }
                }).catch(function () {}).then(function () { running--; pump(); });
            })(ch, g);
        }
    }

    /* Guides stored by an earlier version and too big for the screen's storage: removed before anything is saved */
    function prune() {
        return TV.data.sources().reduce(function (p, src) {
            return p.then(function () {
                return TV.idb.get("epg:" + src.id).then(function (saved) {
                    if (!saved || !saved.chans) return;
                    var n = 0; Object.keys(saved.chans).forEach(function (id) { n += saved.chans[id].length; });
                    if (n > 20000) { TV.log("guide cache too big (" + n + "), removed"); return TV.idb.del("epg:" + src.id); }
                });
            });
        }, Promise.resolve());
    }

    /* Sports (sports.js): the programmes that pass test(start, stop), read once per guide (channels sharing a
       guide come together) straight from the compact lists, nothing unpacked. [{ chans, progs }] */
    var scanTok = 0;
    function scan(chans, test) {
        var tok = ++scanTok, groups = [], out = [], i, n, g, c, found, s, e;
        for (i = 0; i < chans.length; i++) {
            var ch = chans[i], v = viaOther(ch), k = keyOf(v), ms;
            c = pick(v, ch);
            if (c && !fromMerged && (ms = shiftOf(ch, v, fromProv))) c = shifted(c, ms);         // (2.3) a channel of its own then
            if (!c) continue;
            if (c._scan !== tok) { c._scan = tok; c._g = groups.length; groups.push({ c: c, chans: [ch] }); }
            else groups[c._g].chans.push(ch);
        }
        for (g = 0; g < groups.length; g++) {
            c = groups[g].c; found = null;
            if (c.n !== undefined) {
                for (n = 0; n < c.n; n++) {
                    s = (c.s[n] + BASE) * 1000; e = (c.e[n] + BASE) * 1000;
                    if (test(s, e)) (found = found || []).push([s, e, c.t[n], c.d && c.d[n] || ""]);
                }
            } else for (n = 0; n < c.length; n++) if (test(c[n][0], c[n][1])) (found = found || []).push(c[n]);
            if (found) out.push({ chans: groups[g].chans, progs: found });
        }
        return out;
    }

    /* The same, in slices of 10 ms (a big playlist and its guides: up to 2 s at once on a TV); done(groups) */
    function scanSlices(chans, test, done) {
        var tok = ++scanTok, groups = [], out = [], i = 0, g = 0;
        (function part1() {
            var t0 = Date.now();
            for (; i < chans.length && Date.now() - t0 < 10; i++) {
                var ch = chans[i], v = viaOther(ch), c = pick(v, ch), ms = c && !fromMerged && shiftOf(ch, v, fromProv);
                if (ms) c = shifted(c, ms);
                if (!c) continue;
                if (c._scan !== tok) { c._scan = tok; c._g = groups.length; groups.push({ c: c, chans: [ch] }); }
                else groups[c._g].chans.push(ch);
            }
            if (i < chans.length) { setTimeout(part1, 0); return; }
            part2();
        })();
        function part2() {
            var t0 = Date.now(), n, s, e, c, found;
            for (; g < groups.length && Date.now() - t0 < 10; g++) {
                c = groups[g].c; found = null;
                if (c.n !== undefined) {
                    for (n = 0; n < c.n; n++) { s = (c.s[n] + BASE) * 1000; e = (c.e[n] + BASE) * 1000; if (test(s, e)) (found = found || []).push([s, e, c.t[n], c.d && c.d[n] || ""]); }
                } else for (n = 0; n < c.length; n++) if (test(c[n][0], c[n][1])) (found = found || []).push(c[n]);
                if (found) out.push({ chans: groups[g].chans, progs: found });
            }
            if (g < groups.length) { setTimeout(part2, 0); return; }
            done(out);
        }
    }

    /* (2.1, #92) Sports' match page, for a kickoff the guide here does not reach: a big guide keeps 12 hours on the screen,
       the others about a day, while the helper keeps the provider's whole guide 3 days ahead. The programmes of these
       channels between from and to, asked to the helper: titles only (no plots), 1,500 guide ids a request, the channels
       looked at in slices of 12 ms. keep(ch): the channels to look at. Resolves [{ chans, progs }] as scan gives them;
       [] when the guide here already has those hours, or with no provider's guide or no helper */
    function reach(srcId) { var w = win[srcId]; return w ? w.to : (loadedAt || Date.now()) + 23 * 3600 * 1000; }
    function ahead(chans, from, to, keep) {
        var cat = TV.data.catalog(), g = gen, urls = {}, n = 0;
        if (off() || !cat || !cat.epg || !cat.epg.length || !TV.helper || !TV.helper.epg || (TV.helper.down && TV.helper.down())) return Promise.resolve([]);
        cat.epg.forEach(function (e) { if (e.url && reach(e.src) < to) { urls[e.src] = e.url; n++; } });
        if (!n) return Promise.resolve([]);
        var ids = {};                            // source -> guide id -> its channels
        return eachSliced(chans, function (ch) {
            if (keep && !keep(ch)) return;
            var k = keyOf(viaOther(ch)), i = k ? k.indexOf("|") : -1;
            if (i < 0 || !urls[k.slice(0, i)]) return;
            var m = ids[k.slice(0, i)] = ids[k.slice(0, i)] || {}, id = k.slice(i + 1);
            (m[id] = m[id] || []).push(ch);
        }).then(function () {
            var out = [], failed = false;
            return Object.keys(ids).reduce(function (p, src) {
                var all = Object.keys(ids[src]), parts = [];
                for (var i = 0; i < all.length; i += 1500) parts.push(all.slice(i, i + 1500));
                return parts.reduce(function (p2, part, k) {
                    return p2.then(function () {
                        if (g !== gen || failed) return;
                        return (k ? breathe() : Promise.resolve()).then(function () {
                            return TV.helper.epg(urls[src], part, from, to, false, 0).then(function (j) {
                                Object.keys((j && j.chans) || {}).forEach(function (id) {
                                    var l = (j.chans[id] || []).filter(function (x) { return x[1] > from && x[0] < to; }).map(function (x) { return [x[0], x[1], unq(x[2]), ""]; });
                                    if (l.length && ids[src][id]) out.push({ chans: ids[src][id], progs: l });
                                });
                            }, function (e) { failed = true; TV.log("guide ahead: " + e.message); });
                        });
                    });
                }, p);
            }, Promise.resolve()).then(function () { return g === gen ? out : []; });
        });
    }

    TV.epg = { backMs: backMs, aheadMs: aheadMs, touch: fire, warm: warm, guideLogo: guideLogo, otherLogo: otherLogo, plotOf: plotOf, aboutOf: aboutOf, factsOf: factsOf, isNew: isNew, picOf: picOf, searchProgrammes: searchProgrammes, searchReplay: searchReplay, busy: function () { return extraBusy || !!loading; }, prune: prune, now: now, at: at, range: range, artOf: artOf, list: list, has: has, wantPast: wantPast, lighten: lighten, reExtra: reExtra, mineAgain: mineAgain, progress: progress, loadAll: loadAll, ensure: ensure, clear: clear, onUpdate: onUpdate, b64: b64, scan: scan, scanSlices: scanSlices, ahead: ahead,
               sportsAuto: sportsAuto, teamAuto: teamAuto, chosen: chosen, setChannelGuide: setChannelGuide, guideShift: guideShift, setGuideShift: setGuideShift, guideSearch: guideSearch, hasGuideList: function () { return Object.keys(guideNames).length > 0; },
               findLogos: findLogos, countryName: countryName, guideFrom: guideFrom };          // (2.4.2, #151)
    // (2.4.2) a channel's countries (its tag, its category's name), for Sports' likely channels
    // (3.4, #223) when the programs were last downloaded (your playlists' guides), 0 when none came yet
    TV.epg.updatedAt = function () { return Object.keys(warmed).reduce(function (a, k) { return Math.max(a, +warmed[k] || 0); }, 0); };
    TV.epg.homeCountry = homeCountry;          // (2.5.3, #188) js/meta.js
    TV.epg.chanCountries = logoCountries;
    TV.epg.station = station; TV.epg.nameKey = compact; TV.epg.logosAgain = logosAgain; TV.epg.namesChanged = namesChanged;          // (2.5.2, #84) js/logopack.js
})(window);

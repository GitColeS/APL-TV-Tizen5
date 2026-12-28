/* ============================================================
   APL TV's data server (Cloudflare Worker "apl-tv-data"): the public data every screen used to download and read on
   its own, done once here and given back trimmed to what the app keeps. Nothing about the person: no account, no
   playlist, no log of who asked.

   GET /                         -> "APL TV data: ready"
   GET /v1/espn?q=a,b,...        Sports: up to 16 ESPN scoreboards at once, each "sport/league/dates" (dates: a day
                                 20261202, or a month 202612). Each one cut to the fields js/sports.js reads (an
                                 eighth to a twentieth of ESPN's answer), in the same shape. -> { r: { key: board|null } }
   GET /v1/espn-get?u=<ESPN address>
                                 (2.0.1) The Sports tab's other ESPN asks, for a screen ESPN refuses ("Access Denied",
                                 its address blocked, #92): a league's days, its teams, a team's matches, a match's
                                 page, the team search. Only those addresses; ESPN's answer as it is, kept 5 minutes.
   GET /v1/events?q=a,b,...      (2.3) Sports of people and fields, up to 16 at once: "racing|tennis|golf|mma/league/
                                 dates" (a day or a month: a race weekend's sessions and their first ten, a tennis
                                 tournament's singles, a golf leaderboard's first ten, a fight card), "cricket/all/day"
                                 (every match of a day, in /v1/espn's shape), "sport/league/players" (who can be
                                 followed). -> { r: { key: { events } | { players } | null } }
   GET /v1/boards?d=<day|month>&l=sport/league,...
                                 (2.4.2) The scoreboards of a whole set of competitions for one day (or month), up to
                                 120 in one request (the screens send 60 at most), in /v1/espn's shape -> { r: { "sport/league": board|null } }. The
                                 screens sort their set, so screens following the same competitions ask the same
                                 address: one answer kept at Cloudflare's edge (a custom domain only) and in each
                                 browser, as long as the day allows (a day gone 6 h, a match about to start 15 s).
   GET /v1/rights                (2.4.2) Who shows each competition on TV, country by country (rights.json): Sports
                                 looks for those channels in the screen's own lists, on the screen.
   GET /v1/info                  -> { tmdb: true, events: 1, match: 1, more: 1, guides: 1, boards: 1, rights: 1, cast: 1 } (tmdb: this server has its own
                                 TMDB key, the secret TMDB_KEY, set in Cloudflare: the Worker › Settings › Variables and
                                 Secrets: then no screen needs one; events: it has /v1/events, the screens show those
                                 sports then; (2.4.2) match, more: those requests; guides: /v1/guide's many)
   GET /v1/title?kind=movie|tv&id=<tmdb id>&locale=fr-FR&lang=fr&art=FR&p=<file of the playlist's cover>  (header X-TMDB-Key: the screen's own key, if it has one)
                                 A title's page: TMDB's details with cast, crew, logos, videos, keywords, and its IMDb
                                 rating (Cinemeta), made into the small object js/meta.js keeps (2 to 4 KB, where the
                                 screen downloaded 100 to 400 KB). With the server's key, or the screen's (used for that
                                 request and kept nowhere).
   POST /v1/match {items: [{k, t, y, id, own, p}], locale, lang, art, key}   ((2.5.3, #188) art: artOf, p: withBad)
                                 (2.4.2) Up to 24 covers in one request: each title found by its name and year (TMDB's
                                 search, the choice js/meta.js made) and its /v1/title object, with its age ratings
                                 (certs) -> { r: [object | { none: 1 } | null] } (null: asked by the screen itself).
   GET /v1/more?kind=&id=&studio=&locale=&lang=  (header X-TMDB-Key, as above)
                                 (2.4.2) A title page's "More Like This" and extras in one request: TMDB's
                                 recommendations (2 pages), similar titles, the studio's best known, the videos ->
                                 { rec, rec2, sim, studio: [TMDB's results, trimmed], videos }
   GET /v1/season?id=&n=&locale=  (header X-TMDB-Key, as above)
                                 A season's episodes: names, plots, pictures, ratings (TMDB's answer without its crews
                                 and guest stars).
   GET /v1/cast?id=&s=&e=&locale=  (header X-TMDB-Key, as above)
                                 (2.6) Who plays in one episode, its guests after its regulars, 30 names at most: id,
                                 name, character, photo -> { cast: [...] } (2 to 5 KB, 1 KB sent once compressed; TMDB's
                                 answer with the crew is 10 to 60 KB). Asked only when a Supporter pauses an episode.
   GET /v1/tmdb/<path>?<query>   TMDB itself, with the server's key, for the screens without one: only the paths
                                 js/meta.js asks (search, discover, trending, genres, a title's videos, ratings and
                                 similar titles, people, collections, providers), given back as TMDB wrote them.
   POST /v1/lists {lists: [{path, qs, pages, adult}]}
                                 (2.0.3) Home's TMDB lists (trending, best rated, genres) in one request, as rows of
                                 [id, title, original title, year, rating, votes]; a list that does not fit this
                                 request's share of TMDB pages comes back null (the screen reads it itself).
   POST /v1/guide {cc, names}    The public TV guide of a country (iptv-epg.org, then epg.pw), for the channels a
                                 screen lacks: -> { at, chans: { name: programmes } }, exactly what the screens' helper
                                 gave after reading the whole file itself (tens of MB). 404 when the country is not here
                                 or its guide is more than 14 hours old: the screen reads the file itself, as before.
                                 (2.4.2) {many: [{cc, names}]}: up to 12 countries at once -> {many: [answer | null]}
   POST /v1/logos {q: {cc: [names]}}
                                 (2.1.3, #66 #84) The channels' logos in the same public guides (each channel's <icon>,
                                 https only), for the channels a screen shows without one (none in its playlist, or one
                                 the screen can't show): the names asked as /v1/guide asks them, up to 12 countries and
                                 5,000 names a request -> { at, logos: { cc: { name: address } } }, only the names
                                 found. A country without logos here is left out (the screen asks again another day).
   PUT /v1/guides/<cc>/<v>/<n|index|logos>
                                 Only from tools/guides/compile.mjs in GitHub Actions (repository Knikt/apl-tv-guides,
                                 every 6 hours): GitHub's signature of the run is checked (OpenID Connect), no password
                                 nor key anywhere. The shards of text first, the index last; the old ones are let go.
                                 (2.1.3) Then the logos: a country's in one row, replaced each time.
                                 Kept in the D1 database bound as GUIDES.

   HTTPS only (a request in clear is refused before it is read; HSTS). A screen's own key travels in a header, never
   in an address (addresses end in logs). TMDB through the server: 240 requests a minute at most from one address
   (counted in memory only, nothing written), so the server's key cannot be drained.

   Kept here, in the memory of the server's copy that answered (it lives a while between requests): a scoreboard 20 s
   when a match is on or near, 5 minutes with matches, 20 without; a title or a season a day. Cloudflare's free plan:
   100,000 requests a day, 10 ms of computing per request: a scoreboard is read in a fraction of a millisecond.
   ============================================================ */

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-TMDB-Key", "Access-Control-Max-Age": "86400", "Strict-Transport-Security": "max-age=31536000; includeSubDomains" };
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/";
const TMDB = "https://api.themoviedb.org/3", IMG = "https://image.tmdb.org/t/p/";
const CINEMETA = "https://v3-cinemeta.strem.io/meta/";
const MAX_KEYS = 16;
// (2.4.2) who shows each competition where (tools/data/rights.json, bundled by wrangler; local.mjs puts it in place)
import RIGHTS from "./rights.json";
// (2.0.1) /v1/espn-get: the addresses js/sports.js asks ESPN itself, and nothing else
const ESPN_GET_RE = /^https:\/\/site\.api\.espn\.com\/apis\/site\/v2\/sports\/[a-z-]{2,24}\/[a-z0-9._-]{1,40}\/(scoreboard|teams|teams\/[0-9]{1,10}\/schedule|summary|statistics)(\?(dates=\d{6,8}(&limit=\d{1,3})?|event=\d{1,12}|fixture=true))?$/;
const ESPN_TABLE_RE = /^https:\/\/site\.api\.espn\.com\/apis\/v2\/sports\/[a-z-]{2,24}\/[a-z0-9._-]{1,40}\/standings$/;          // (2.5.2) js/sportstable.js
const ESPN_FIND_RE = /^https:\/\/site\.web\.api\.espn\.com\/apis\/common\/v3\/search\?limit=\d{1,2}&type=team&query=[^&#\s]{1,80}$/;

function json(o, status, maxAge) {
    return new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": maxAge ? "public, max-age=" + maxAge : "no-store" }, CORS) });
}
function err(code, status) { return json({ error: code }, status || 400); }

/* ---------- a small memory, shared by the requests this copy of the server answers ---------- */
const memo = new Map(), MEMO_MAX = 3000;
function remember(k, v, ms) {
    if (memo.size >= MEMO_MAX) { const old = memo.keys().next().value; memo.delete(old); }
    memo.set(k, { v, until: Date.now() + ms });
}
function recall(k) {
    const e = memo.get(k);
    if (!e) return undefined;
    if (Date.now() > e.until) { memo.delete(k); return undefined; }
    memo.delete(k); memo.set(k, e);                       // the most recent last: the oldest go first
    return e.v;
}
const flying = new Map();
function once(k, make) {
    if (flying.has(k)) return flying.get(k);
    const p = make().finally(() => flying.delete(k));
    flying.set(k, p);
    return p;
}
async function getJSON(url, ms) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 12000);
    try {
        const r = await fetch(url, { signal: ctl.signal, headers: { "Accept": "application/json", "User-Agent": "APL-TV-data/1.0" } });
        if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status });
        return await r.json();
    } finally { clearTimeout(t); }
}

/* ---------- Sports: ESPN's scoreboards, trimmed (the same fields js/sports.js readEvent, team, leagueOf read) ---------- */
function slimTeam(t) {
    if (!t) return t;
    const o = { id: t.id, displayName: t.displayName, name: t.name, shortDisplayName: t.shortDisplayName, location: t.location, color: t.color, alternateColor: t.alternateColor };
    if (t.logo) o.logo = t.logo; else if (t.logos && t.logos[0]) o.logos = [{ href: t.logos[0].href }];
    return o;
}
function slimStatus(s) { return s && { displayClock: s.displayClock, period: s.period, type: s.type && { state: s.type.state, name: s.type.name } }; }
function slimBoard(j) {
    const out = { events: [] };
    const l0 = j && j.leagues && j.leagues[0];
    if (l0 && l0.logos) out.leagues = [{ logos: l0.logos.map((x) => ({ href: x.href, rel: x.rel })) }];
    out.events = ((j && j.events) || []).map((e) => {
        const c = (e.competitions && e.competitions[0]) || {};
        const ev = { id: e.id, date: e.date, status: slimStatus(e.status) };
        const href = e.links && e.links[0] && e.links[0].href;
        if (href && /\/league\/\d+/.test(href)) ev.links = [{ href }];
        if (e.season && e.season.slug) ev.season = { slug: e.season.slug };
        const comp = {
            competitors: (c.competitors || []).map((x) => ({ homeAway: x.homeAway, score: x.score, winner: x.winner, team: slimTeam(x.team) })),
            broadcasts: (c.broadcasts || []).map((b) => ({ names: b.names }))
        };
        // (2.4.2) ESPN's broadcasters with their country (the United States' for now): matched to the screen's own channels there
        const geo = (c.geoBroadcasts || []).map((g) => ({ media: { shortName: (g.media && g.media.shortName) || "" }, region: g.region || "", lang: g.lang || "" })).filter((g) => g.media.shortName);
        if (geo.length) comp.geoBroadcasts = geo.slice(0, 8);
        if (c.venue) comp.venue = { fullName: c.venue.fullName, address: c.venue.address && { city: c.venue.address.city } };
        if (c.notes && c.notes[0]) comp.notes = [{ headline: c.notes[0].headline }];
        if (!e.status && c.status) comp.status = slimStatus(c.status);
        ev.competitions = [comp];
        return ev;
    });
    return out;
}
// how long a board is kept: 20 s around a match in play, 5 minutes with matches, 20 without
function boardMs(b, month) {
    const now = Date.now();
    for (const e of b.events) {
        const st = (e.status && e.status.type && e.status.type.state) || "", t = Date.parse(e.date) || 0;
        if (st === "in" || (st === "pre" && t - now < 20 * 60000 && now - t < 3 * 3600000)) return 20000;
    }
    return month ? 10 * 60000 : b.events.length ? 5 * 60000 : 20 * 60000;
}
const KEY_RE = /^(soccer|rugby|basketball|football|hockey|baseball|tennis|golf|mma|racing|cricket|volleyball|lacrosse|australian-football)\/([a-z0-9._-]{1,40})\/(\d{8}|\d{6})$/;
function board(key) {
    const m = KEY_RE.exec(key);
    if (!m) return Promise.resolve(null);
    const hit = recall("espn:" + key);
    if (hit !== undefined) return Promise.resolve(hit);
    return once("espn:" + key, async () => {
        const month = m[3].length === 6;
        let j;
        try { j = await getJSON(ESPN + m[1] + "/" + m[2] + "/scoreboard?dates=" + m[3] + (month ? "&limit=500" : ""), month ? 9000 : 6000); }   // a slow one: the screen asks ESPN itself
        catch (e) { if (e.status >= 400 && e.status < 500) remember("espn:" + key, null, 10 * 60000); throw e; }   // a league ESPN doesn't know: not asked again for 10 minutes
        const b = slimBoard(j);
        remember("espn:" + key, b, boardMs(b, month));
        return b;
    });
}

/* ---------- (2.4.2) Sports: a whole set of competitions for one day, one answer for every screen that follows them ----------
   /v1/espn took 16 boards a request: a screen following 70 competitions asked 9 requests for a day, again at every
   start. Here up to BOARDS_MAX at once, the list sorted (the same set, the same address: one answer kept at the edge,
   caches.default, on a custom domain; workers.dev keeps none) and kept in the browser as long as the day allows. */
const BOARDS_MAX = 120, BOARD_L_RE = /^(soccer|rugby|basketball|football|hockey|baseball|volleyball|lacrosse|australian-football)\/[a-z0-9._-]{1,40}$/;
function espnDayNow() { const d = new Date(Date.now() - 5 * 3600000); return d.toISOString().slice(0, 10).replace(/-/g, ""); }
// how long a set's answer can be kept: a match in play or about to start 15 s, never past the next kickoff's last 20 min
function boardsAge(list, d) {
    const now = Date.now(), today = espnDayNow(), month = d.length === 6;
    const days = month ? 0 : (Date.UTC(+today.slice(0, 4), +today.slice(4, 6) - 1, +today.slice(6)) - Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6))) / 86400000;
    let age = month ? (d < today.slice(0, 6) ? 6 * 3600 : 600) : days > 1 ? 6 * 3600 : days === 1 ? 900 : days < 0 ? 1800 : 300;
    for (const b of list) {
        if (!b) continue;
        for (const e of b.events) {
            const st = (e.status && e.status.type && e.status.type.state) || "", t = Date.parse(e.date) || 0;
            if (st === "in" || (st === "pre" && t - now < 20 * 60000 && now - t < 3 * 3600000)) return 15;
            if (st === "pre" && t > now) age = Math.min(age, Math.max(15, Math.floor((t - now - 20 * 60000) / 1000)));
        }
    }
    return age;
}
async function getBoards(url, ctx) {
    const q = url.searchParams, d = String(q.get("d") || "");
    const ls = [...new Set(String(q.get("l") || "").split(",").filter((x) => BOARD_L_RE.test(x)))].sort().slice(0, BOARDS_MAX);
    if (!/^\d{8}$|^\d{6}$/.test(d) || !ls.length) return err("fields");
    const edge = typeof caches !== "undefined" && caches.default ? caches.default : null, key = "https://apl-tv-data.cache/v1/boards?d=" + d + "&l=" + ls.join(",");
    if (edge) { try { const hit = await edge.match(key); if (hit) return hit; } catch (e) {} }
    /* 8 boards asked of ESPN at a time: 120 at once made it answer late (aborted after 6 s), and a Worker opens 6
       connections at a time anyway (the others wait, their 6 s already running) */
    const r = {}, fail = {}, got = [], todo = ls.slice();
    async function lane() {
        for (let l = todo.shift(); l; l = todo.shift()) {
            try { const b = await board(l + "/" + d); r[l] = b; got.push(b); }
            catch (e) { r[l] = null; fail[l] = String(e && (e.message || e.name) || e).slice(0, 60); }
        }
    }
    await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(lane));
    // a board ESPN did not give in time: not kept anywhere (the screen asks that one by itself)
    const age = Object.keys(fail).length ? 0 : boardsAge(got, d), res = json({ r, fail, at: Date.now() }, 200, age);
    if (edge && age >= 30) { try { const put = edge.put(key, res.clone()); if (ctx && ctx.waitUntil) ctx.waitUntil(put.catch(() => {})); } catch (e) {} }
    return res;
}

/* ---------- (2.3) Sports: the sports of a person or of a field (motor racing, tennis, golf, MMA), and cricket ----------
   ESPN's boards of these have people where football has teams, a tournament's every match (tennis), a race weekend's
   sessions, a golf leaderboard (up to 2.8 MB a month): each event made into the small shape js/sports.js reads. Cricket:
   ESPN's panel of the day's matches everywhere, in /v1/espn's shape. "players": the people a screen can follow (a tour's
   ranking, a championship's standings, the names of the current events). */
const EV_RE = /^(racing|tennis|golf|mma)\/([a-z0-9-]{2,30})\/(\d{8}|\d{6}|players)$/, CRICKET_RE = /^cricket\/all\/(\d{8})$/;
const EV_KIND = { racing: "race", tennis: "tour", golf: "golf", mma: "card" };
const ESPN_WEB = "https://site.web.api.espn.com/apis/";
/* (2.5, #84) site.web.api.espn.com answers this server 403 (no cricket, no motor racing standings since 2.3), while
   site.api.espn.com gives the same pages: that one first, the other when it fails */
const ESPN_API = "https://site.api.espn.com/apis/";
async function espnWeb(path, ms) {
    try { return await getJSON(ESPN_API + path, ms); } catch (e) { return getJSON(ESPN_WEB + path, ms); }
}
function flagOf(a) { const f = a && a.flag; return (typeof f === "string" ? f : f && f.href) || ""; }
// a person: [id, name, short name, flag]
function person(x) { const a = x.athlete || {}; return [String(a.id || x.id || ""), a.displayName || a.fullName || "", a.shortName || a.shortname || "", flagOf(a)]; }
function stOf(s) { const t = (s && s.type) || {}; return { st: t.state || "pre", sn: t.name || "", sd: t.shortDetail || t.detail || "" }; }
function slimEvent(sport, e) {
    const kind = EV_KIND[sport], st = stOf(e.status || (e.competitions && e.competitions[0] && e.competitions[0].status));
    const out = { id: String(e.id), name: e.name || "", short: e.shortName || e.name || "", date: e.date, end: e.endDate || "", kind, st: st.st, sn: st.sn, sd: st.sd };
    const v = e.circuit || (e.venues && e.venues[0]) || null;
    if (v) { const ad = v.address || {}; out.loc = v.fullName || ""; out.city = ad.city || ""; out.ctry = ad.country || ""; }
    else if (e.venue && e.venue.displayName) out.loc = e.venue.displayName;
    const comps = e.groupings ? e.groupings.flatMap((g) => (g.competitions || []).map((c) => Object.assign({ _g: (g.grouping && g.grouping.slug) || "" }, c))) : (e.competitions || []);
    const bc = new Set();
    comps.forEach((c) => (c.broadcasts || []).forEach((b) => (b.names || []).forEach((n) => bc.add(n))));
    out.bc = [...bc].slice(0, 4);
    const byOrder = (l) => (l || []).slice().sort((a, b) => (a.order || 999) - (b.order || 999));
    if (kind === "race") {
        // each session (practice, qualifying, sprint, race) and its first ten
        out.ses = comps.map((c) => { const s = stOf(c.status); return { n: (c.type && (c.type.abbreviation || c.type.text)) || "", t: c.date || c.startDate, st: s.st, sn: s.sn, lap: (c.status && c.status.period) || 0, top: byOrder(c.competitors).slice(0, 10).map(person) }; });
    } else if (kind === "golf") {
        const c = comps[0] || {};
        out.rd = (c.status && c.status.period) || 0;
        // the first ten: [id, name, short, flag, score, holes played, place]
        out.lead = byOrder(c.competitors).slice(0, 10).map((x) => person(x).concat([String(x.score == null ? "" : typeof x.score === "object" ? x.score.displayValue : x.score),
            (x.status && x.status.thru) || 0, (x.status && x.status.position && x.status.position.displayName) || String(x.order || "")]));
    } else {
        // tennis: the singles (the doubles left out, a third of the answer); MMA: the fights in the card's order, the main event last
        out.m = comps.filter((c) => kind !== "tour" || /singles/.test(c._g || (c.type && c.type.slug) || "")).map((c) => {
            const s = stOf(c.status), cs = c.competitors || [], h = cs.find((x) => x.homeAway === "home") || cs[0], a = cs.find((x) => x !== h);
            // a side: [id, name, short, flag, games of each set, won]
            const side = (x) => x ? person(x).concat([(x.linescores || []).map((l) => Math.round(l.value || 0)), x.winner === true || x.winner === "true" ? 1 : 0]) : null;
            return { id: String(c.id), t: c.date || c.startDate, st: s.st, sn: s.sn, sd: s.sd, r: (c.round && c.round.displayName) || (c.type && (c.type.text || c.type.abbreviation)) || "",
                     p: (c.status && c.status.period) || 0, clk: (c.status && c.status.displayClock) || "", a: side(h), b: side(a) };
        }).filter((x) => x.a && x.b);
    }
    return out;
}
// golf: a month is the season's calendar (a month's boards with every leaderboard weigh 2.8 MB), the event being played in full
async function golfMonth(lg, ym) {
    const now = await evBoard("golf", lg, "");
    const cur = new Map(now.events.map((e) => [e.id, e]));
    return { events: now.cal.filter((c) => String(c.startDate || "").replace(/-/g, "").slice(0, 6) === ym || String(c.endDate || "").replace(/-/g, "").slice(0, 6) === ym).map((c) => cur.get(String(c.id)) ||
        { id: String(c.id || ""), name: c.label || "", short: c.label || "", date: c.startDate, end: c.endDate, kind: "golf", st: Date.parse(c.endDate) < Date.now() ? "post" : Date.parse(c.startDate) < Date.now() ? "in" : "pre", sn: "", sd: "", bc: [] })
        .filter((e) => e.id) };
}
function evBoard(sport, lg, dates) {
    const k = "ev:" + sport + "/" + lg + "/" + dates, hit = recall(k);
    if (hit !== undefined) return Promise.resolve(hit);
    return once(k, async () => {
        const month = dates.length === 6;
        let j;
        try { j = await getJSON(ESPN + sport + "/" + lg + "/scoreboard" + (dates ? "?dates=" + dates : ""), month ? 9000 : 6000); }
        catch (e) { if (e.status >= 400 && e.status < 500) remember(k, null, 10 * 60000); throw e; }
        const l0 = (j.leagues && j.leagues[0]) || {};
        const b = { events: (j.events || []).map((e) => slimEvent(sport, e)), cal: (l0.calendar || []).filter((c) => c && typeof c === "object").map((c) => ({ id: c.id || (/events\/(\d+)/.exec((c.event && c.event.$ref) || "") || [])[1], label: c.label, startDate: c.startDate, endDate: c.endDate })) };
        if (l0.logos) b.leagues = [{ logos: l0.logos.map((x) => ({ href: x.href, rel: x.rel })) }];
        const live = b.events.some((e) => e.st === "in" || (e.st === "pre" && Date.parse(e.date) - Date.now() < 20 * 60000 && Date.parse(e.date) > Date.now() - 3 * 3600000));
        remember(k, b, live ? 20000 : month ? 10 * 60000 : 5 * 60000);
        return b;
    });
}
function slimCricket(j) {
    const events = [];
    ((j && j.scores) || []).forEach((s) => {
        const l = (s.leagues && s.leagues[0]) || {};
        (s.events || []).forEach((e) => {
            const c = (e.competitions && e.competitions[0]) || {}, cl = c.class || {}, st = e.status || c.status || {};
            // the national teams' matches in two competitions of their own (each tour is a league at ESPN)
            const intl = !!cl.internationalClassId && cl.internationalClassId !== "0", women = (c.competitors || []).some((x) => /\bwomen\b/i.test((x.team && x.team.displayName) || ""));
            const ev = { id: e.id, date: e.date, status: slimStatus(st), sd: (st.type && st.type.shortDetail) || "",
                league: intl ? { id: women ? "intlw" : "intl", name: women ? "Women's International Cricket" : "International Cricket" } : { id: String(l.id || ""), name: l.name || l.abbreviation || "" },
                note: [intl ? l.name : "", c.description].filter(Boolean).join(" · "),
                competitions: [{ competitors: (c.competitors || []).map((x) => ({ homeAway: x.homeAway, score: String(x.score || "").replace(/\s*\([^)]*\)\s*$/, ""), winner: x.winner === true || x.winner === "true", team: slimTeam(x.team) })), broadcasts: [] }] };
            if (c.venue) ev.competitions[0].venue = { fullName: c.venue.fullName, address: c.venue.address && { city: c.venue.address.city } };
            events.push(ev);
        });
    });
    return { events };
}
async function players(sport, lg) {
    if (sport === "tennis") {
        const j = await getJSON(ESPN + "tennis/" + lg + "/rankings", 9000), r = (j.rankings && j.rankings[0] && j.rankings[0].ranks) || [];
        return r.slice(0, 100).map((x) => { const a = x.athlete || {}; return [String(a.id || ""), a.displayName || "", a.shortName || a.shortname || "", flagOf(a), x.current || 0]; });
    }
    if (sport === "racing") {
        const j = await espnWeb("v2/sports/racing/" + lg + "/standings", 9000), ch = (j.children || [])[0];
        return ((ch && ch.standings && ch.standings.entries) || []).slice(0, 60).map((x, i) => { const a = x.athlete || {}; return [String(a.id || ""), a.displayName || a.name || "", a.shortName || "", flagOf(a), i + 1]; });
    }
    if (sport === "golf") {
        const j = await getJSON(ESPN + "golf/" + lg + "/scoreboard", 9000), c = j.events && j.events[0] && j.events[0].competitions && j.events[0].competitions[0];
        return ((c && c.competitors) || []).slice().sort((a, b) => (a.order || 999) - (b.order || 999)).slice(0, 80).map((x) => person(x).concat([0]));
    }
    // MMA: every fighter of the cards on now and of this month's
    const b = await evBoard(sport, lg, ""), seen = new Map();
    const j = sport === "mma" ? await evBoard(sport, lg, new Date().toISOString().slice(0, 7).replace("-", "")).catch(() => null) : null;
    [b].concat(j || []).forEach((x) => x.events.forEach((e) => {
        (e.lead || []).forEach((p) => { if (p[0] && !seen.has(p[0])) seen.set(p[0], p.slice(0, 4).concat([0])); });
        (e.m || []).forEach((f) => [f.a, f.b].forEach((p) => { if (p && p[0] && !seen.has(p[0])) seen.set(p[0], p.slice(0, 4).concat([0])); }));
    }));
    return [...seen.values()].slice(0, 200);
}
function events(key) {
    const c = CRICKET_RE.exec(key);
    if (c) {
        const hit = recall("ev:" + key);
        if (hit !== undefined) return Promise.resolve(hit);
        return once("ev:" + key, async () => {
            const b = slimCricket(await espnWeb("site/v2/sports/cricket/scorepanel?dates=" + c[1], 9000));
            remember("ev:" + key, b, boardMs(b, false));
            return b;
        });
    }
    const m = EV_RE.exec(key);
    if (!m) return Promise.resolve(null);
    if (m[3] === "players") {
        const hit = recall("pl:" + key);
        if (hit !== undefined) return Promise.resolve(hit);
        return once("pl:" + key, async () => { const p = { players: await players(m[1], m[2]) }; remember("pl:" + key, p, 6 * 3600000); return p; });
    }
    if (m[1] === "golf" && m[3].length === 6) return golfMonth(m[2], m[3]);
    return evBoard(m[1], m[2], m[3]).then((b) => (b ? { events: b.events, leagues: b.leagues } : null));
}

/* ---------- a title's page: TMDB's details, its logo, trailer, people, and IMDb's rating, as js/meta.js keeps them ---------- */
function img(p, size) { return p ? IMG + (size || "w780") + p : ""; }
/* (2.5.3, #188) TMDB marks each picture with its language and its country: France's and Quebec's were both "fr", and
   "Le corps" came over The Body, "Les menteuses" over Pretty Little Liars. art: a country (FR, CA, ES, MX, BR, PT: the
   one of the screen's language), "orig" (the original title and pictures), nothing from a screen before 2.5.3 (the
   country of its locale, for French and Portuguese; its Spanish is Spain's wherever it is) */
function artOf(lang, locale, art) {
    if (art === "orig") return { orig: true, cc: "" };
    return { orig: false, cc: /^[A-Z]{2}$/.test(art || "") ? art : lang === "fr" || lang === "pt" ? locale.split("-")[1] || "" : "" };
}
/* The lower, the better: the screen's language and country, that language elsewhere, English, no words, Quebec's for the
   others who read French (but for a film made in French: a Quebec film), another language. sus: a French picture that is most likely Quebec's, put under France
   (The Turning, whose title is the same in France, and "Le Tour d'ecrou" in Quebec): after the English one.
   (2.1.3, #111) English before the original language's, which TMDB's own choice takes at once */
function artRank(p, lang, A, ol, sus) {
    const l = p && p.iso_639_1 && p.iso_639_1 !== "xx" ? p.iso_639_1 : null, c = (p && p.iso_3166_1) || "";
    if (A.orig) return l === ol ? 0 : l === "en" ? 1 : l === null ? 2 : 3;
    if (l === lang) return lang === "fr" && A.cc !== "CA" && c === "CA" ? (ol === "fr" ? 0.5 : 2.5) : sus ? 1.5 : !A.cc || !c || c === A.cc ? 0 : 0.5;
    return l === "en" ? 1 : l === null ? 2 : 3;
}
function pickLogo(images, rank) {
    let best = null, r = 2.4;
    for (const l of (images && images.logos) || []) if (l && l.file_path && !/\.svg$/i.test(l.file_path) && rank(l) < r) { best = l; r = rank(l); }
    return best ? img(best.file_path, "w500") : "";
}
// TMDB's own poster stays when no poster of the list comes before it
function pickPoster(images, path, rank) {
    const ps = ((images && images.posters) || []).filter((p) => p && p.file_path && !/\.svg$/i.test(p.file_path))
        .sort((a, b) => rank(a) - rank(b) || (b.vote_average || 0) - (a.vote_average || 0));
    let own = 3;
    for (const p of ps) if (p.file_path === path) own = rank(p);
    const best = ps[0];
    return img(best && rank(best) < own ? best.file_path : path || (best && best.file_path), "w500");
}
/* The posters a screen may show for a title, by the name of their file (kept with the title, never sent): the playlist's
   own cover, when it is one of TMDB's in another language (neither yours nor the title's own) or Quebec's, is said wrong (bad), and the screen shows ours */
const ART_OK = Symbol("posters");
function fileOf(u) { const m = /([A-Za-z0-9]+)\.(?:jpe?g|png|webp)$/i.exec(String(u || "")); return m ? m[1] : ""; }
function withBad(out, p) {
    const ok = out && out[ART_OK];
    return p && ok && ok.size && ok.has(fileOf(out.poster)) && !ok.has(p) ? Object.assign({}, out, { bad: p }) : out;
}
const ALL_ART = "en,null,fr,es,pt,it,de,ja,ko,zh,cn,hi,ta,te,ml,ru,uk,tr,ar,fa,he,da,sv,no,nb,fi,is,nl,pl,cs,hu,ro,el,th,id,vi";
// letters everyone who reads a Latin alphabet can read
function latin(t) { return /[a-z]/i.test(t) && !/[^\u0000-\u024f\u1e00-\u1eff\u2000-\u206f\u2122]/.test(t); }
async function imdbRating(kind, imdbId) {
    if (!imdbId) return 0;
    const hit = recall("imdb:" + imdbId);
    if (hit !== undefined) return hit;
    try {
        const j = await getJSON(CINEMETA + (kind === "tv" ? "series" : "movie") + "/" + imdbId + ".json", 10000);
        const n = parseFloat(j && j.meta && j.meta.imdbRating), v = n > 0 ? n : 0;
        remember("imdb:" + imdbId, v, 24 * 3600000);
        return v;
    } catch (e) { return 0; }
}
/* (2.4.2) the title's age ratings, read with its page (js/meta.js certs asked them in one more request a cover, for
   Home's banner, and one a title's page): the countries js/meta.js reads, a movie's cinema release first */
const CERT_CC = ["FR", "BE", "CH", "CA", "US", "GB", "DE", "ES", "IT", "NL", "PT", "BR", "IE"], RELEASE_ORDER = [3, 2, 4, 5, 1, 6];
function certsOf(kind, d) {
    const out = { _k: kind }, list = kind === "tv" ? d.content_ratings && d.content_ratings.results : d.release_dates && d.release_dates.results;
    (list || []).forEach((r) => {
        const cc = r.iso_3166_1;
        if (CERT_CC.indexOf(cc) < 0) return;
        if (kind === "tv") { if (r.rating) out[cc] = r.rating; return; }
        let best = "", rank = 99;
        (r.release_dates || []).forEach((x) => {
            if (!x.certification) return;
            let k = RELEASE_ORDER.indexOf(x.type); if (k < 0) k = 9;
            if (k < rank) { rank = k; best = x.certification; }
        });
        if (best) out[cc] = best;
    });
    return out;
}
function titleKey(kind, id, locale, lang, art) { const A = artOf(lang, locale, art); return "title:" + kind + ":" + id + ":" + locale + ":" + lang + ":" + (A.orig ? "orig" : A.cc); }
async function title(kind, id, locale, lang, key, art) {
    const mk = titleKey(kind, id, locale, lang, art), A = artOf(lang, locale, art), hit = recall(mk);
    if (hit !== undefined) return hit;
    return once(mk, async () => {
        const q = "api_key=" + encodeURIComponent(key) + "&language=" + locale + "&append_to_response=credits,external_ids,images,videos,keywords," + (kind === "tv" ? "content_ratings" : "release_dates") + (A.orig || lang === "fr" || lang === "es" || lang === "pt" ? ",translations" : "") + "&include_image_language=" + (A.orig ? ALL_ART : lang + ",en,null") + "&include_video_language=" + lang + ",en,null";
        const d = await getJSON(TMDB + "/" + kind + "/" + id + "?" + q, 12000);
        if (!d.overview && lang !== "en") {
            try { const en = await getJSON(TMDB + "/" + kind + "/" + id + "?api_key=" + encodeURIComponent(key) + "&language=en-US", 10000); d.overview = en.overview; d.tagline = d.tagline || en.tagline; } catch (e) {}
        }
        // (2.5.3, #188) its title in each country of the language
        const ol = d.original_language || "", first = d.original_title || d.original_name || "", trs = (d.translations && d.translations.translations) || [];
        const said = (l, c) => { const x = trs.find((y) => y.iso_639_1 === l && (!c || y.iso_3166_1 === c)); return (x && x.data) || {}; }, named = (x) => x.title || x.name || "";
        let shown = d.title || d.name || "";
        const quebec = lang === "fr" && !A.orig && A.cc !== "CA" ? named(said("fr", "CA")) : "", english = named(said("en", "US")) || (ol === "en" ? first : "");
        // a title with pictures of Quebec's own was sorted by TMDB's people: those under France are France's (Inception)
        const sorted = ["logos", "posters"].some((k) => ((d.images && d.images[k]) || []).some((p) => p && p.iso_639_1 === "fr" && p.iso_3166_1 === "CA"));
        const sus = !sorted && !!quebec && fold(quebec) !== fold(shown) && !!english && fold(shown) === fold(english);
        if (A.orig) { if (first && (ol === lang || latin(first))) shown = first; else if (english) shown = english; }
        else if (A.cc && A.cc !== locale.split("-")[1]) {              // French in Canada, Spanish in Latin America, Portuguese in Portugal: theirs when TMDB has it
            const t = said(lang, A.cc);
            shown = named(t) || shown; d.overview = t.overview || d.overview; d.tagline = t.tagline || d.tagline;
        }
        const rank = (p) => artRank(p, lang, A, ol, sus);
        const imdbId = d.imdb_id || (d.external_ids && d.external_ids.imdb_id) || "";
        const crew = (d.credits && d.credits.crew) || [];
        let directors = crew.filter((c) => c.job === "Director").slice(0, 2);
        if (!directors.length && d.created_by) directors = d.created_by.slice(0, 2);
        const vids = ((d.videos && d.videos.results) || []).filter((v) => v.site === "YouTube");
        const pick = (l, type) => vids.filter((v) => v.type === type && (!l || v.iso_639_1 === l)).sort((a, b) => (b.official ? 1 : 0) - (a.official ? 1 : 0))[0];
        const trailer = pick(lang, "Trailer") || pick(lang, "Teaser") || pick("en", "Trailer") || pick("", "Trailer") || pick("", "Teaser");
        const out = {
            tmdbId: d.id, kind, title: shown, original: first,
            overview: d.overview || "", tagline: d.tagline || "",
            year: parseInt(String(d.release_date || d.first_air_date || "").slice(0, 4), 10) || 0,
            runtime: d.runtime || (d.episode_run_time && d.episode_run_time[0]) || 0,
            genres: (d.genres || []).map((g) => g.name).slice(0, 3),
            backdrop: img(d.backdrop_path, "w1280"), poster: pickPoster(d.images, d.poster_path, rank), logo: pickLogo(d.images, rank),
            imdbId, imdb: await imdbRating(kind, imdbId), tmdb: d.vote_count > 20 ? Math.round(d.vote_average * 10) / 10 : 0,
            cast: ((d.credits && d.credits.cast) || []).slice(0, 20).map((c) => ({ id: c.id, name: c.name, role: c.character || "", photo: img(c.profile_path, "w185") })),
            director: directors.map((c) => c.name), seasons: d.number_of_seasons || 0, trailer: trailer ? trailer.key : "",
            collection: d.belongs_to_collection ? { id: d.belongs_to_collection.id, name: d.belongs_to_collection.name || "" } : null,
            genreIds: (d.genres || []).map((g) => g.id), lang: d.original_language || "", countries: countriesOf(d),
            kw: ((d.keywords && (d.keywords.keywords || d.keywords.results)) || []).map((k) => k.id),
            companies: (d.production_companies || []).slice(0, 3).map((c) => c.id),
            directors: directors.map((c) => ({ id: c.id, name: c.name })),
            cert: "", certs: certsOf(kind, d)
        };
        if (sus) out.sus = 1;
        out[ART_OK] = new Set(((d.images && d.images.posters) || []).filter((p) => p && p.file_path && ([0, 0.5, 1, 2].includes(rank(p)) || (p.iso_639_1 === ol && ol !== "fr"))).map((p) => fileOf(p.file_path)));
        remember(mk, out, 24 * 3600000);
        return out;
    });
}

// (2.5) where it was made, for the Cinema Passport (the same choice as countries() in app/js/watchlog.js)
function countriesOf(d) {
    const l = d.origin_country && d.origin_country.length ? d.origin_country : (d.production_countries || []).map((c) => c.iso_3166_1), old = { SU: "RU", YU: "RS", CS: "CZ", XC: "CZ", XG: "DE", DD: "DE", AN: "NL", ZR: "CD", BU: "MM", TP: "TL", UK: "GB" };
    return [...new Set(l.map((c) => old[String(c || "").toUpperCase()] || String(c || "").toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)))].slice(0, 3);
}

/* ---------- (2.4.2) a title page's "More Like This" and extras ----------
   js/meta.js similar() asked TMDB four pages one by one (recommendations twice, similar, the studio's best known) and
   extrasOf() a fifth (the videos), each a request to this server: now one, each list trimmed to what brief() reads.
   A list TMDB fails is empty (the page shows the others). Kept a day here, a day in the screen's browser. */
function slimResult(r) {
    return { id: r.id, title: r.title, name: r.name, original_title: r.original_title, original_name: r.original_name, release_date: r.release_date,
             first_air_date: r.first_air_date, vote_average: r.vote_average, vote_count: r.vote_count, genre_ids: r.genre_ids, original_language: r.original_language };
}
async function more(kind, id, studio, locale, lang, key) {
    const mk = "more:" + kind + ":" + id + ":" + studio + ":" + locale + ":" + lang, hit = recall(mk);
    if (hit !== undefined) return hit;
    return once(mk, async () => {
        const k = "api_key=" + encodeURIComponent(key), l = "&language=" + locale;
        const page = (path) => getJSON(TMDB + path, 10000).then((j) => ((j && j.results) || []).map(slimResult), (e) => { if (e.status === 401) throw e; return []; });
        const r = await Promise.all([
            page("/" + kind + "/" + id + "/recommendations?" + k + l + "&page=1"),
            page("/" + kind + "/" + id + "/recommendations?" + k + l + "&page=2"),
            page("/" + kind + "/" + id + "/similar?" + k + l + "&page=1"),
            studio ? page("/discover/" + kind + "?" + k + l + "&with_companies=" + studio + "&sort_by=vote_count.desc&page=1") : [],
            getJSON(TMDB + "/" + kind + "/" + id + "/videos?" + k + "&include_video_language=" + lang + ",en,null", 10000).then((j) => (j && j.results) || [], (e) => { if (e.status === 401) throw e; return []; })
        ]);
        const out = { rec: r[0], rec2: r[1], sim: r[2], studio: r[3],
                      videos: r[4].filter((v) => v.site === "YouTube" && v.key).slice(0, 40).map((v) => ({ site: v.site, key: v.key, name: v.name, type: v.type, official: !!v.official })) };
        remember(mk, out, 24 * 3600000);
        return out;
    });
}

/* ---------- (2.4.2) many titles at once ----------
   POST /v1/match { items: [{ k: "movie"|"tv", t: title, y: year, id: TMDB id when known, own: the playlist's TMDB id,
   tried when the name finds nothing }], locale, lang, key: the screen's own TMDB key (optional, in the body: no address
   and no extra header) } -> { r: [ /v1/title's object | { none: 1 } | null ] }, in the order asked; null: not done
   here (this request's share of TMDB used up, TMDB failing), the screen asks that one by itself as before.
   A screen's covers each asked TMDB's search, then /v1/title, one after the other: two or three requests a cover, a
   hundred and more when Home or Movies opened the first time. Each title is found as js/meta.js finds it (search, pick
   below: the same title or most of its words, the year), its page made by title() above and kept as it keeps it. */
const MATCH_MAX = 24, MATCH_SUB = 150;
// js/smart.js fold: the same letters for the same title
const FOLD = { "ł": "l", "œ": "oe", "æ": "ae", "ø": "o", "ß": "ss", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
function fold(s) {
    s = String(s || "").toLowerCase().replace(/[łœæøßđðþı]/g, (c) => FOLD[c]);
    try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
    s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[\u0622\u0623\u0625\u0671]/g, "\u0627").replace(/\u0629/g, "\u0647").replace(/\u0649/g, "\u064A")
         .replace(/[\u060C\u061B\u061F\u066A-\u066D\u06D4]/g, " ");
    return s.replace(/[^a-z0-9+\u0370-\u03FF\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0750-\u077F]+/g, " ").trim();
}
// js/meta.js words, closeness, pick: a doubtful match is refused (no information is better than the wrong poster)
function words(s) { return fold(s).split(" ").filter((w) => w.length > 1 || /\d/.test(w)); }
function closeness(t, r, extra) {
    const ft = fold(t), q = words(t);
    let best = 0;
    [r.title || r.name || "", r.original_title || r.original_name || ""].concat(extra || []).forEach((c) => {
        if (!c) return;
        if (fold(c) === ft) { best = 1; return; }
        const cw = words(c);
        if (!cw.length || !q.length) return;
        let a = 0, b = 0;
        q.forEach((w) => { if (cw.indexOf(w) >= 0) a++; });
        cw.forEach((w) => { if (q.indexOf(w) >= 0) b++; });
        best = Math.max(best, Math.min(a / q.length, b / cw.length) * 0.95);
    });
    return best;
}
// (2.5) the same as js/meta.js: alt is the same search in English, asked only when the answer in the screen's language has no
// exact name ("Attack on Titan" in French is "L'Attaque des Titans", and a longer name with no vote must not win)
function exactIn(results, t) {
    const ft = fold(t);
    return results.slice(0, 8).some((r) => fold(r.title || r.name || "") === ft || fold(r.original_title || r.original_name || "") === ft);
}
function pick(results, t, year, alt) {
    let best = null, bestScore = -1;
    const list = results.slice(0, 8), ex = {}, have = {};
    list.forEach((r) => { have[r.id] = 1; });
    (alt || []).slice(0, 8).forEach((a) => {
        ex[a.id] = [a.title || a.name || "", a.original_title || a.original_name || ""];
        if (!have[a.id] && list.length < 10) { have[a.id] = 1; list.push(a); }
    });
    list.forEach((r, i) => {
        const c = closeness(t, r, ex[r.id]), y = parseInt(String(r.release_date || r.first_air_date || "").slice(0, 4), 10) || 0;
        const ok = c >= 0.6 || (year && y === year && ((i <= 1 && c >= 0.3) || (i === 0 && c > 0)));
        if (!ok) return;
        let s = c * 100 + Math.max(0, 8 - i * 2) + Math.min(6, Math.log(1 + (r.vote_count || 0)));
        if (year && y) s += y === year ? 25 : (Math.abs(y - year) === 1 ? 8 : -40);
        if (s > bestScore) { bestScore = s; best = r; }
    });
    return best;
}
async function searchPick(ask, kind, t, year, locale) {
    const q = "query=" + encodeURIComponent(t) + "&include_adult=false";
    const y = year ? (kind === "tv" ? "&first_air_date_year=" : "&year=") + year : "";
    const find = async (withYear) => {
        const base = q + (withYear ? y : "");
        const res = await ask(base + "&language=" + locale);
        if (/^en/i.test(locale) || !res.length || exactIn(res, t)) return pick(res, t, year);
        let alt = [];
        try { alt = await ask(base + "&language=en-US"); } catch (e) {}
        return pick(res, t, year, alt);
    };
    let found = await find(true);
    if (!found && y) found = await find(false);
    return found;
}
// a title's TMDB id from its name and year (0: none), kept a day, in a list of its own (20,000 small lines: they would
// push the titles' pages out of memo's 3,000)
const finds = new Map(), FINDS_MAX = 20000;
function findId(kind, t, year, locale, key, budget) {
    const mk = "find:" + kind + ":" + fold(t) + ":" + (year || "") + ":" + locale, e = finds.get(mk);
    if (e && Date.now() < e.until) return Promise.resolve(e.v);
    return once(mk, async () => {
        const ask = async (qs) => { budget.n--; const j = await getJSON(TMDB + "/search/" + kind + "?api_key=" + encodeURIComponent(key) + "&" + qs, 10000); return (j && j.results) || []; };
        const found = await searchPick(ask, kind, t, year, locale);
        const id = found ? found.id : 0;
        if (finds.size >= FINDS_MAX) finds.delete(finds.keys().next().value);
        finds.delete(mk); finds.set(mk, { v: id, until: Date.now() + 24 * 3600000 });
        return id;
    });
}
async function getMatch(req, env) {
    const t = await req.text();
    if (t.length > 20000) return err("too_big", 413);
    let b;
    try { b = JSON.parse(t); } catch (e) { return err("bad_json"); }
    const key = String((b && b.key) || env.TMDB_KEY || ""), locale = cleanLocale((b && b.locale) || "en-US"), lang = String((b && b.lang) || "en"), art = ART_RE.test(String((b && b.art) || "")) ? String((b && b.art) || "") : "";
    if (!key) return err("no_tmdb_key", 503);
    const items = Array.isArray(b && b.items) ? b.items.slice(0, MATCH_MAX) : [];
    if (!items.length || !LOCALE_RE.test(locale) || !/^[a-z]{2}$/.test(lang) || !KEY_TMDB_RE.test(key)) return err("fields");
    const budget = { n: MATCH_SUB }, r = items.map(() => null), num = (v) => (/^\d{1,9}$/.test(String(v || "")) ? +v : 0);
    let next = 0, refused = false;
    async function one(i) {
        const x = items[i] || {}, kind = x.k === "tv" || x.k === "movie" ? x.k : "", id = num(x.id), own = num(x.own);
        const name = String(x.t || "").slice(0, 200), year = parseInt(x.y, 10) || 0;
        if (!kind || (!id && !name.trim()) || budget.n < 6) return;
        try {
            let tid = id || await findId(kind, name, year, locale, key, budget);
            if (!tid && own) tid = own;
            if (!tid) { r[i] = { none: 1 }; return; }
            if (!memo.has(titleKey(kind, tid, locale, lang, art))) budget.n -= 3;
            r[i] = withBad(await title(kind, tid, locale, lang, key, art), fileOf(String(x.p || "").slice(0, 60)));
        } catch (e) {
            if (e.status === 401) refused = true;
            else if (e.status === 404) r[i] = { none: 1 };           // TMDB knows no such title: nothing, as the screen keeps it
        }
    }
    // six at a time: TMDB answers each in a fraction of a second, and asks an address to stay under about 50 a second
    await Promise.all([0, 1, 2, 3, 4, 5].map(async () => { while (next < items.length && !refused) await one(next++); }));
    // the screen's own key refused: said to it (it asks with the server's key then); the server's: the server's problem
    if (refused) return b.key ? err("tmdb_key", 401) : err("tmdb", 502);
    return json({ r });
}
async function season(id, n, locale, key) {
    const mk = "season:" + id + ":" + n + ":" + locale, hit = recall(mk);
    if (hit !== undefined) return hit;
    return once(mk, async () => {
        const s = await getJSON(TMDB + "/tv/" + id + "/season/" + n + "?api_key=" + encodeURIComponent(key) + "&language=" + locale, 12000);
        const eps = {};
        (s.episodes || []).forEach((e) => { eps[e.episode_number] = { name: e.name, overview: e.overview, still: img(e.still_path, "w500"), runtime: e.runtime || 0,
            vote: e.vote_count ? Math.round(e.vote_average * 10) / 10 : 0, votes: e.vote_count || 0, air: e.air_date || "" }; });
        const out = { eps };
        remember(mk, out, 24 * 3600000);
        return out;
    });
}

/* (2.6) An episode's people (js/whois.js): TMDB's credits of that episode, the regulars then the guests, without the crew */
async function episodeCast(id, s, e, locale, key) {
    const mk = "cast:" + id + ":" + s + ":" + e + ":" + locale, hit = recall(mk);
    if (hit !== undefined) return hit;
    return once(mk, async () => {
        const c = await getJSON(TMDB + "/tv/" + id + "/season/" + s + "/episode/" + e + "/credits?api_key=" + encodeURIComponent(key) + "&language=" + locale, 12000);
        const seen = new Set(), cast = [];
        const add = (l, guest, max) => (l || []).slice(0, max).forEach((p) => { if (p && p.id && p.name && !seen.has(p.id)) { seen.add(p.id); cast.push({ id: p.id, name: p.name, role: p.character || "", photo: img(p.profile_path, "w185"), guest }); } });
        add(c.cast, 0, 14); add(c.guest_stars, 1, 16);
        const out = { cast };
        remember(mk, out, 24 * 3600000);
        return out;
    });
}

/* ---------- the public TV guides (tools/guides/compile.mjs, GitHub Actions) ----------
   D1 (bound as GUIDES): guide_index (a country: its version, when, and its index of 21-sign records sorted by the hash
   of a name) and guide_shard (the programmes as text, cut by D1 itself: only what a screen asked for comes out). */
const GH_ISS = "https://token.actions.githubusercontent.com", GH_REPO = "Knikt/apl-tv-guides", GH_AUD = "apl-tv-data";
const STALE_MS = 14 * 3600000, CC_RE = /^[a-z]{2}$/;
let ghKeys = null, ghKeysAt = 0;
const ghImported = new Map();
function b64uBytes(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
async function githubKey(kid) {
    if (ghImported.has(kid)) return ghImported.get(kid);
    for (let tries = 0; tries < 2; tries++) {
        if (!ghKeys || tries || Date.now() - ghKeysAt > 3600000) { ghKeys = (await getJSON(GH_ISS + "/.well-known/jwks", 10000)).keys || []; ghKeysAt = Date.now(); }
        const k = ghKeys.find((x) => x.kid === kid && x.kty === "RSA");
        if (k) {
            const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: k.n, e: k.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
            ghImported.set(kid, key);
            return key;
        }
    }
    return null;
}
/* A request from the guides' workflow: GitHub's own signature (OpenID Connect) of a run of Knikt/apl-tv-guides on main */
async function fromGuidesWorkflow(req) {
    const m = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(req.headers.get("Authorization") || "");
    if (!m) return false;
    const td = new TextDecoder(), head = JSON.parse(td.decode(b64uBytes(m[1]))), c = JSON.parse(td.decode(b64uBytes(m[2])));
    if (head.alg !== "RS256" || !head.kid) return false;
    const key = await githubKey(head.kid);
    if (!key || !(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64uBytes(m[3]), new TextEncoder().encode(m[1] + "." + m[2])))) return false;
    const now = Date.now() / 1000;
    return c.iss === GH_ISS && c.aud === GH_AUD && c.repository === GH_REPO && c.ref === "refs/heads/main" && c.exp > now && (!c.nbf || c.nbf <= now + 60);
}
let guidesReady = null;
function guidesTables(db) {
    return guidesReady || (guidesReady = db.batch([
        db.prepare("CREATE TABLE IF NOT EXISTS guide_index (cc TEXT PRIMARY KEY, v INTEGER NOT NULL, at INTEGER NOT NULL, head TEXT NOT NULL, idx TEXT NOT NULL)"),
        db.prepare("CREATE TABLE IF NOT EXISTS guide_shard (cc TEXT NOT NULL, v INTEGER NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (cc, v, n))"),
        db.prepare("CREATE TABLE IF NOT EXISTS guide_logos (cc TEXT PRIMARY KEY, v INTEGER NOT NULL, at INTEGER NOT NULL, head TEXT NOT NULL, idx TEXT NOT NULL, urls TEXT NOT NULL)")
    ]).catch((e) => { guidesReady = null; throw e; }));
}
async function putGuide(req, env, cc, v, part, url) {
    if (!env.GUIDES) return err("no_database", 503);
    if (!(await fromGuidesWorkflow(req))) return err("not_allowed", 403);
    if (!CC_RE.test(cc) || !/^\d{13}$/.test(v)) return err("fields");
    const db = env.GUIDES, text = await req.text();
    await guidesTables(db);
    if (part === "logos") return putLogos(db, cc, v, text);
    if (part !== "index") {
        const n = parseInt(part, 10);
        if (!(n >= 0 && n < 1296) || text.length > 1000000) return err("fields");
        if (n === 0 && url.searchParams.get("drop") === "1")           // a big country: its old guide let go first
            await db.batch([db.prepare("DELETE FROM guide_index WHERE cc = ?").bind(cc), db.prepare("DELETE FROM guide_shard WHERE cc = ? AND v != ?").bind(cc, +v)]);
        await db.prepare("INSERT OR REPLACE INTO guide_shard (cc, v, n, data) VALUES (?, ?, ?, ?)").bind(cc, +v, n, text).run();
        return json({ ok: true, cc, v: +v, n });
    }
    const nl = text.indexOf("\n"), head = JSON.parse(text.slice(0, nl)), idx = text.slice(nl + 1);
    if (!(head.shards > 0) || idx.length % 21 || idx.length > 1900000) return err("fields");
    const have = await db.prepare("SELECT COUNT(*) AS n FROM guide_shard WHERE cc = ? AND v = ?").bind(cc, +v).first();
    if (!have || have.n !== head.shards) return err("shards_missing", 409);
    await db.batch([
        db.prepare("INSERT OR REPLACE INTO guide_index (cc, v, at, head, idx) VALUES (?, ?, ?, ?, ?)").bind(cc, +v, +head.at || Date.now(), JSON.stringify(head), idx),
        db.prepare("DELETE FROM guide_shard WHERE cc = ? AND v != ?").bind(cc, +v)
    ]);
    memo.delete("gidx:" + cc);
    return json({ ok: true, cc, v: +v, shards: head.shards, names: idx.length / 21 });
}
// a name's hash: the same as tools/guides/compile.mjs (cyrb53, public domain, by bryc)
function cyrb53(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507); h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507); h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
async function guideIndex(db, cc) {
    const hit = recall("gidx:" + cc);
    if (hit !== undefined) return hit;
    const row = await db.prepare("SELECT v, at, head, idx FROM guide_index WHERE cc = ?").bind(cc).first();
    const g = row ? { v: row.v, at: row.at, head: JSON.parse(row.head), idx: row.idx } : null;
    remember("gidx:" + cc, g, 10 * 60000);
    return g;
}
const GUIDE_HEAD = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
async function getGuide(req, env) {
    if (!env.GUIDES) return err("no_database", 503);
    const t = await req.text();
    if (t.length > 1500000) return err("too_big", 413);
    let b;
    try { b = JSON.parse(t); } catch (e) { return err("bad_json"); }
    /* (2.4.2) {many: [{cc, names}]}: up to 12 countries in one request (20,000 names in all) -> {many: [answer | null]}
       (null: none here, or too old). A screen asked one request a country at each start, up to 30 */
    if (b && Array.isArray(b.many)) {
        let left = 20000;
        const asks = b.many.slice(0, 12).map((x) => {
            const names = Array.isArray(x && x.names) ? x.names.slice(0, left) : [];
            left -= names.length;
            return { cc: String(x && x.cc || "").toLowerCase(), names };
        });
        await guidesTables(env.GUIDES);
        const out = await Promise.all(asks.map((x) => (CC_RE.test(x.cc) && x.names.length ? guideOne(env, x.cc, x.names) : Promise.resolve(null)).catch(() => null)));
        return new Response('{"many":[' + out.map((x) => x || "null").join(",") + "]}", { headers: Object.assign({}, GUIDE_HEAD, CORS) });
    }
    const cc = String(b.cc || "").toLowerCase(), names = Array.isArray(b.names) ? b.names.slice(0, 20000) : [];
    if (!CC_RE.test(cc) || !names.length) return err("fields");
    await guidesTables(env.GUIDES);
    const one = await guideOne(env, cc, names);
    if (!one) return err("no_guide", 404);
    return new Response(one, { headers: Object.assign({}, GUIDE_HEAD, CORS) });
}
// a country's answer to the names asked, as text (its programmes are kept as text in the database); null: no guide
async function guideOne(env, cc, names) {
    const g = await guideIndex(env.GUIDES, cc);
    if (!g || Date.now() - g.at > STALE_MS) return null;
    // each name found by halves in the index; the same programmes asked once for all their names
    const idx = g.idx, n = idx.length / 21, want = new Map();
    for (const name of names) {
        if (typeof name !== "string" || !name || name.length > 120) continue;
        const h = cyrb53(name).toString(36).padStart(11, "0");
        let lo = 0, hi = n - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1, k = idx.substr(mid * 21, 11);
            if (k === h) { const r = idx.substr(mid * 21 + 11, 10); if (!want.has(r)) want.set(r, []); want.get(r).push(name); break; }
            if (k < h) lo = mid + 1; else hi = mid - 1;
        }
    }
    const parts = [];
    if (want.size) {
        // D1 cuts the pieces itself: one query, the places as a JSON list
        const places = [...want.keys()].map((r) => [parseInt(r.slice(0, 2), 36), parseInt(r.slice(2, 6), 36) + 1, parseInt(r.slice(6), 36), r]);
        const rows = await env.GUIDES.prepare(
            "SELECT json_extract(j.value, '$[3]') AS r, substr(s.data, json_extract(j.value, '$[1]'), json_extract(j.value, '$[2]')) AS d " +
            "FROM json_each(?1) AS j JOIN guide_shard AS s ON s.cc = ?2 AND s.v = ?3 AND s.n = json_extract(j.value, '$[0]')").bind(JSON.stringify(places), cc, g.v).all();
        for (const row of rows.results || []) for (const name of want.get(row.r) || []) parts.push(JSON.stringify(name) + ":" + row.d);
    }
    return '{"at":' + g.at + ',"asked":' + names.length + ',"found":' + parts.length + ',"chans":{' + parts.join(",") + "}}";
}
/* ---------- (2.1.3, #66 #84) the channels' logos of the same guides ----------
   guide_logos: a country's line of facts (its folders: dirs), its records of 14 signs sorted by the hash of a name (the
   hash (11), the logo's line (3), in base 36) and its logos, one a line, "<its folder> <file>". Read whole once, kept
   10 minutes; each address made and checked only when a screen asks for it. Kept 30 days: a logo changes seldom. */
const LOGO_REC = 14, LOGO_STALE_MS = 30 * 86400000, LOGO_RE = /^https:\/\/[a-z0-9.-]+(:\d+)?\/[^\s"'<>\\]*$/i;
async function putLogos(db, cc, v, text) {
    const a = text.indexOf("\n"), b = a < 0 ? -1 : text.indexOf("\n", a + 1);
    if (b < 0 || text.length > 1900000) return err("fields");
    let head;
    try { head = JSON.parse(text.slice(0, a)); } catch (e) { return err("bad_json"); }
    const idx = text.slice(a + 1, b), urls = text.slice(b + 1);
    if (!idx.length || idx.length % LOGO_REC || !Array.isArray(head.dirs) || !head.dirs.length || head.dirs.length > 1296 || !head.dirs.every((d) => typeof d === "string" && LOGO_RE.test(d))) return err("fields");
    await db.prepare("INSERT OR REPLACE INTO guide_logos (cc, v, at, head, idx, urls) VALUES (?, ?, ?, ?, ?, ?)").bind(cc, +v, +head.at || Date.now(), JSON.stringify({ at: head.at, names: idx.length / LOGO_REC, dirs: head.dirs }), idx, urls).run();
    memo.delete("glogo:" + cc);
    return json({ ok: true, cc, v: +v, logos: idx.length / LOGO_REC + " names" });
}
async function guideLogos(db, cc) {
    const hit = recall("glogo:" + cc);
    if (hit !== undefined) return hit;
    const row = await db.prepare("SELECT at, head, idx, urls FROM guide_logos WHERE cc = ?").bind(cc).first();
    const g = row ? { at: row.at, dirs: JSON.parse(row.head).dirs || [], idx: row.idx, lines: row.urls.split("\n") } : null;
    remember("glogo:" + cc, g, 10 * 60000);
    return g;
}
function logoOf(g, name) {
    const h = cyrb53(name).toString(36).padStart(11, "0"), idx = g.idx;
    let lo = 0, hi = idx.length / LOGO_REC - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1, k = idx.substr(mid * LOGO_REC, 11);
        if (k === h) {
            const line = g.lines[parseInt(idx.substr(mid * LOGO_REC + 11, 3), 36)] || "", sp = line.indexOf(" ");
            const u = sp > 0 ? (g.dirs[parseInt(line.slice(0, sp), 36)] || "") + line.slice(sp + 1) : "";
            return u.length <= 300 && LOGO_RE.test(u) ? u : "";
        }
        if (k < h) lo = mid + 1; else hi = mid - 1;
    }
    return "";
}
async function getLogos(req, env) {
    if (!env.GUIDES) return err("no_database", 503);
    const t = await req.text();
    if (t.length > 400000) return err("too_big", 413);
    let b;
    try { b = JSON.parse(t); } catch (e) { return err("bad_json"); }
    const q = b && b.q && typeof b.q === "object" && !Array.isArray(b.q) ? b.q : null;
    const ccs = q ? Object.keys(q).filter((cc) => CC_RE.test(cc) && Array.isArray(q[cc])).slice(0, 12) : [];
    if (!ccs.length) return err("fields");
    await guidesTables(env.GUIDES);
    const gs = await Promise.all(ccs.map((cc) => guideLogos(env.GUIDES, cc)));
    const logos = {};
    let budget = 5000, asked = 0, found = 0;
    ccs.forEach((cc, i) => {
        const g = gs[i];
        if (!g || Date.now() - g.at > LOGO_STALE_MS) return;
        const o = logos[cc] = {};
        for (const name of q[cc]) {
            if (budget <= 0) break;
            if (typeof name !== "string" || !name || name.length > 120 || name in o) continue;
            budget--; asked++;
            const u = logoOf(g, name);
            if (u) { o[name] = u; found++; }
        }
    });
    return new Response(JSON.stringify({ at: Date.now(), asked, found, logos }), { headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, CORS) });
}
async function listGuides(env) {
    if (!env.GUIDES) return err("no_database", 503);
    await guidesTables(env.GUIDES);
    const rows = await env.GUIDES.prepare("SELECT cc, at, head FROM guide_index ORDER BY cc").all();
    // (2.1.3) and how many names have a logo, for each country
    const lr = await env.GUIDES.prepare("SELECT cc, head FROM guide_logos").all(), logos = {};
    for (const r of lr.results || []) logos[r.cc] = JSON.parse(r.head).names || 0;
    return json({ now: Date.now(), guides: (rows.results || []).map((r) => Object.assign({ cc: r.cc, at: r.at, hoursAgo: Math.round((Date.now() - r.at) / 360000) / 10 }, JSON.parse(r.head), { logos: logos[r.cc] || 0 })) }, 200, 60);
}

/* ---------- TMDB for the screens without a key: the server's own (the secret TMDB_KEY) ----------
   Only what js/meta.js asks; the screen's query without any key of its own, sorted (the same question, one answer for
   all); TMDB's text given back as it is (nothing read here). Kept in a memory of its own, 24 MB at most: a list a
   day (trending an hour, the genres a week). */
// (3.0) reviews: js/opinions.js
// (2.4) certification/<kind>/list: a kids profile's ratings by country (js/meta.js certList), a 404 before
const TMDB_PATH = /^\/(search\/(multi|movie|tv|person|collection)|discover\/(movie|tv)|trending\/(all|movie|tv|person)\/(day|week)|genre\/(movie|tv)\/list|(movie|tv)\/\d{1,9}(\/(videos|release_dates|content_ratings|recommendations|similar|external_ids|images|credits|keywords|reviews))?|tv\/\d{1,9}\/season\/\d{1,3}|person\/\d{1,9}|collection\/\d{1,9}|watch\/providers\/(movie|tv)|certification\/(movie|tv)\/list|configuration)$/;
const tcache = new Map();
let tcacheSize = 0;
const TCACHE_MAX = 24 * 1048576;
function tRemember(k, v, ms) {
    if (v.text.length > 2 * 1048576) return;
    const old = tcache.get(k); if (old) { tcacheSize -= old.v.text.length; tcache.delete(k); }
    while (tcacheSize + v.text.length > TCACHE_MAX && tcache.size) { const [ok, ov] = tcache.entries().next().value; tcacheSize -= ov.v.text.length; tcache.delete(ok); }
    tcache.set(k, { v, until: Date.now() + ms }); tcacheSize += v.text.length;
}
function tRecall(k) {
    const e = tcache.get(k);
    if (!e) return undefined;
    if (Date.now() > e.until) { tcache.delete(k); tcacheSize -= e.v.text.length; return undefined; }
    tcache.delete(k); tcache.set(k, e);
    return e.v;
}
function tmdbMs(path) { return /^\/trending\//.test(path) ? 3600000 : /^\/(genre|configuration|watch|certification)\//.test(path) ? 7 * 86400000 : 86400000; }
async function tmdbProxy(path, search, env) {
    if (!env.TMDB_KEY) return err("no_tmdb_key", 503);
    if (!TMDB_PATH.test(path)) return err("not_found", 404);
    const params = new URLSearchParams(search);
    params.delete("api_key");
    const qs = [...params.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&");
    if (qs.length > 1500) return err("fields");
    const mk = path + "?" + qs;
    let got = tRecall(mk);
    if (!got) {
        got = await once("tmdb:" + mk, async () => {
            const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
            try {
                const r = await fetch(TMDB + path + "?api_key=" + encodeURIComponent(env.TMDB_KEY) + (qs ? "&" + qs : ""), { signal: ctl.signal, headers: { "Accept": "application/json" } });
                const v = { status: r.status, text: await r.text() };
                if (r.ok) tRemember(mk, v, tmdbMs(path));
                return v;
            } finally { clearTimeout(t); }
        }).catch(() => ({ status: 504, text: JSON.stringify({ error: "tmdb" }) }));
    }
    // TMDB refusing the server's key is the server's problem, never the screen's key: 502
    const status = got.status === 401 ? 502 : got.status;
    return new Response(got.text, { status, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": status === 200 ? "public, max-age=3600" : "no-store" }, CORS) });
}

/* ---------- (2.0.3) Home's lists of titles, all in one request ----------
   POST /v1/lists { lists: [{ path, qs, pages, adult }] }: TMDB's trending, best rated and genre lists, the pages read
   here and made into rows [id, title, original title or null when the same, year, rating, votes], each title once per
   list. A screen asked each page itself (about a hundred requests a screen and a day); now one. Each page made into rows
   is kept here (an hour for trending, a day for the others) and shared by every screen. At most LIST_BUDGET pages
   read from TMDB per request (the free plan's limits): a list that does not fit comes back null, and the screen
   reads that one itself, page by page, as before. */
const LIST_PATH = /^\/(trending\/(movie|tv)\/(day|week)|discover\/(movie|tv))$/, LIST_BUDGET = 40;
const lcache = new Map(), LCACHE_MAX = 6000;
function lRemember(k, v, ms) {
    if (lcache.size >= LCACHE_MAX) lcache.delete(lcache.keys().next().value);
    lcache.set(k, { v, until: Date.now() + ms });
}
function lRecall(k) {
    const e = lcache.get(k);
    if (!e) return undefined;
    if (Date.now() > e.until) { lcache.delete(k); return undefined; }
    return e.v;
}
function sortedQs(qs) {
    const params = new URLSearchParams(qs || "");
    params.delete("api_key"); params.delete("page");
    return [...params.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&");
}
async function listPage(path, qs, page, env) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
    try {
        const r = await fetch(TMDB + path + "?api_key=" + encodeURIComponent(env.TMDB_KEY) + (qs ? "&" + qs : "") + "&page=" + page, { signal: ctl.signal, headers: { "Accept": "application/json" } });
        if (!r.ok) return null;
        const j = await r.json();
        return (j && j.results || []).map((x) => {
            const t1 = x.title || x.name || "", o = x.original_title || x.original_name || "";
            return [x.id, t1, o && o !== t1 ? o : null, parseInt(String(x.release_date || x.first_air_date || "").slice(0, 4), 10) || 0, x.vote_average || 0, x.vote_count || 0, x.adult ? 1 : 0];
        });
    } catch (e) { return null; }
    finally { clearTimeout(t); }
}
async function getLists(req, env) {
    if (!env.TMDB_KEY) return err("no_tmdb_key", 503);
    const t = await req.text();
    if (t.length > 40000) return err("too_big", 413);
    let b;
    try { b = JSON.parse(t); } catch (e) { return err("bad_json"); }
    const asks = Array.isArray(b && b.lists) ? b.lists.slice(0, 40) : [];
    if (!asks.length) return err("fields");
    // which pages each list lacks here; the lists that fit in the budget, in the order asked
    let budget = LIST_BUDGET;
    const plan = asks.map((a) => {
        const path = String(a && a.path || ""), pages = Math.max(1, Math.min(15, parseInt(a && a.pages, 10) || 1)), qs = sortedQs(String(a && a.qs || "").slice(0, 1500));
        if (!LIST_PATH.test(path)) return null;
        const keys = [], miss = [];
        for (let p = 1; p <= pages; p++) { const k = path + "?" + qs + "&page=" + p; keys.push(k); if (lRecall(k) === undefined) miss.push(p); }
        if (miss.length > budget) return null;
        budget -= miss.length;
        return { path, qs, keys, miss, adult: !!(a && a.adult) };
    });
    await Promise.all(plan.filter(Boolean).flatMap((x) => x.miss.map((p) => once("list:" + x.keys[p - 1], () => listPage(x.path, x.qs, p, env)).then((rows) => {
        if (rows) lRemember(x.keys[p - 1], rows, /^\/trending\//.test(x.path) ? 3600000 : 86400000);
    }))));
    const lists = plan.map((x) => {
        if (!x) return null;
        const out = [], seen = new Set();
        for (const k of x.keys) {
            const rows = lRecall(k);
            if (rows === undefined) return null;                // TMDB did not give that page: the screen reads the list itself
            for (const r of rows) { if (seen.has(r[0]) || (r[6] && !x.adult)) continue; seen.add(r[0]); out.push(r.slice(0, 6)); }
        }
        return out;
    });
    return new Response(JSON.stringify({ at: Date.now(), lists }), { headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, CORS) });
}

/* 240 requests a minute from one address at most, for TMDB (a screen asks a few dozen when a page opens); counted in
   the memory of this copy of the server only, the address never written anywhere */
const rate = new Map();
function tooFast(req) {
    const ip = req.headers.get("CF-Connecting-IP") || "local", now = Date.now();
    let e = rate.get(ip);
    if (!e || now - e.t > 60000) { e = { t: now, n: 0 }; rate.set(ip, e); }
    if (rate.size > 5000) rate.clear();
    return ++e.n > 240;
}

/* ---------- the requests ---------- */
// (crash report 413) APL TV up to 3.0.1 asks in Arabic with "ar-EG-u-nu-latn" (Latin digits): refused here, every Arabic screen did without this server
function cleanLocale(l) { return String(l).replace(/-u-.*$/i, ""); }
const ART_RE = /^(orig|[A-Z]{2})?$/, LOCALE_RE = /^[a-z]{2}(-[A-Z]{2})?$/, KEY_TMDB_RE = /^[A-Za-z0-9._-]{16,400}$/;
async function route(req, env, ctx) {
    const url = new URL(req.url), p = url.pathname.replace(/\/+$/, "") || "/", q = url.searchParams;
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (p === "/v1/guide" && req.method === "POST") return getGuide(req, env);
    if (p === "/v1/logos" && req.method === "POST") return getLogos(req, env);
    if (p === "/v1/lists" && req.method === "POST") { if (tooFast(req)) return err("too_many", 429); return getLists(req, env); }
    if (p === "/v1/match" && req.method === "POST") { if (tooFast(req)) return err("too_many", 429); return getMatch(req, env); }
    const gm = /^\/v1\/guides\/([a-z]{2})\/(\d{13})\/(index|logos|\d{1,4})$/.exec(p);
    if (gm && req.method === "PUT") return putGuide(req, env, gm[1], gm[2], gm[3], url);
    if (req.method !== "GET") return err("method", 405);
    if (p === "/") return new Response("APL TV data: ready", { headers: Object.assign({ "Content-Type": "text/plain" }, CORS) });
    if (p === "/v1/guides") return listGuides(env);

    if (p === "/v1/espn") {
        const keys = String(q.get("q") || "").split(",").filter(Boolean).slice(0, MAX_KEYS);
        if (!keys.length) return err("q");
        const r = {}, fail = {};
        await Promise.all(keys.map((k) => board(k).then((b) => { r[k] = b; }, (e) => { r[k] = null; fail[k] = String(e && (e.message || e.name) || e).slice(0, 60); })));
        let hot = false;
        keys.forEach((k) => { const e = memo.get("espn:" + k); if (e && e.until - Date.now() <= 20000) hot = true; });
        // (2.4.2) a board ESPN did not give in time is not kept by the screen's browser either (its 60 s made it ask
        // ESPN itself for each one, again and again: 150 requests through the web version's relay)
        return json({ r, fail, at: Date.now() }, 200, Object.keys(fail).length ? 0 : hot ? 10 : 60);
    }
    if (p === "/v1/boards") return getBoards(url, ctx);
    // (2.4.2) the rights table, the same for everyone: a day in the browser and at the edge
    if (p === "/v1/rights") return json({ v: 1, season: RIGHTS.season, updated: RIGHTS.updated, rights: RIGHTS.rights }, 200, 86400);
    if (p === "/v1/events") {
        const keys = String(q.get("q") || "").split(",").filter(Boolean).slice(0, MAX_KEYS);
        if (!keys.length) return err("q");
        const r = {}, fail = {};
        await Promise.all(keys.map((k) => events(k).then((b) => { r[k] = b; }, (e) => { r[k] = null; fail[k] = String(e && (e.message || e.name) || e).slice(0, 60); })));
        let hot = false;
        keys.forEach((k) => { const e = memo.get("ev:" + k); if (e && e.until - Date.now() <= 20000) hot = true; });
        return json({ r, fail, at: Date.now() }, 200, Object.keys(fail).length ? 0 : hot ? 10 : 60);
    }
    if (p === "/v1/espn-get") {
        const u = String(q.get("u") || "");
        if (!ESPN_GET_RE.test(u) && !ESPN_FIND_RE.test(u) && !ESPN_TABLE_RE.test(u)) return err("u");
        const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
        try {
            // (2.4.2) team search: site.web.api.espn.com answers this server 403 (see ESPN_API), the same search on site.api
            const at = ESPN_FIND_RE.test(u) ? ESPN_API + u.slice(ESPN_WEB.length) : u;
            const r = await fetch(at, { signal: ctl.signal, headers: { "Accept": "application/json", "User-Agent": "APL-TV-data/1.0" }, cf: { cacheTtl: 300, cacheEverything: true } });
            if (!r.ok) return err("espn", r.status === 404 ? 404 : 502);
            return new Response(r.body, { status: 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60" }, CORS) });
        } catch (e) { return err("espn", 504); }
        finally { clearTimeout(t); }
    }
    // (2.3) events: this server has /v1/events (the screens show its sports only then); (2.4.2) match, more: /v1/match,
    // /v1/more; guides: /v1/guide takes several countries at once (many)
    // (2.4.2) boards, rights: /v1/boards and /v1/rights; (2.6) cast: /v1/cast
    if (p === "/v1/info") return json({ tmdb: !!env.TMDB_KEY, events: 1, match: 1, more: 1, guides: 1, boards: 1, rights: 1, cast: 1 }, 200, 300);
    if ((p === "/v1/title" || p === "/v1/season" || p === "/v1/cast" || p === "/v1/more" || p.indexOf("/v1/tmdb/") === 0) && tooFast(req)) return err("too_many", 429);
    if (p === "/v1/more") {
        const kind = q.get("kind"), id = q.get("id") || "", studio = q.get("studio") || "", locale = cleanLocale(q.get("locale") || "en-US"), lang = q.get("lang") || "en", key = req.headers.get("X-TMDB-Key") || env.TMDB_KEY || "";
        if (!key) return err("no_tmdb_key", 503);
        if ((kind !== "movie" && kind !== "tv") || !/^\d{1,9}$/.test(id) || !/^\d{0,9}$/.test(studio) || !LOCALE_RE.test(locale) || !/^[a-z]{2}$/.test(lang) || !KEY_TMDB_RE.test(key)) return err("fields");
        try { return json(await more(kind, id, studio, locale, lang, key), 200, 86400); }
        catch (e) { return err(e.status === 401 ? "tmdb_key" : "tmdb", e.status === 401 ? 401 : 502); }
    }
    if (p === "/v1/title") {
        const kind = q.get("kind"), id = q.get("id") || "", locale = cleanLocale(q.get("locale") || "en-US"), lang = q.get("lang") || "en", key = req.headers.get("X-TMDB-Key") || env.TMDB_KEY || "";
        if (!key) return err("no_tmdb_key", 503);
        if ((kind !== "movie" && kind !== "tv") || !/^\d{1,9}$/.test(id) || !LOCALE_RE.test(locale) || !/^[a-z]{2}$/.test(lang) || !KEY_TMDB_RE.test(key)) return err("fields");
        const art = q.get("art") || "";
        try { return json(withBad(await title(kind, id, locale, lang, key, ART_RE.test(art) ? art : ""), fileOf((q.get("p") || "").slice(0, 60))), 200, 3600); }
        catch (e) { return err(e.status === 401 ? "tmdb_key" : e.status === 404 ? "not_found" : "tmdb", e.status === 401 || e.status === 404 ? e.status : 502); }
    }
    if (p === "/v1/season") {
        const id = q.get("id") || "", n = q.get("n") || "", locale = cleanLocale(q.get("locale") || "en-US"), key = req.headers.get("X-TMDB-Key") || env.TMDB_KEY || "";
        if (!key) return err("no_tmdb_key", 503);
        if (!/^\d{1,9}$/.test(id) || !/^\d{1,3}$/.test(n) || !LOCALE_RE.test(locale) || !KEY_TMDB_RE.test(key)) return err("fields");
        try { return json(await season(id, n, locale, key), 200, 3600); }
        catch (e) { return err(e.status === 401 ? "tmdb_key" : e.status === 404 ? "not_found" : "tmdb", e.status === 401 || e.status === 404 ? e.status : 502); }
    }
    if (p === "/v1/cast") {
        const id = q.get("id") || "", s = q.get("s") || "", e = q.get("e") || "", locale = cleanLocale(q.get("locale") || "en-US"), key = req.headers.get("X-TMDB-Key") || env.TMDB_KEY || "";
        if (!key) return err("no_tmdb_key", 503);
        if (!/^\d{1,9}$/.test(id) || !/^\d{1,3}$/.test(s) || !/^\d{1,4}$/.test(e) || !LOCALE_RE.test(locale) || !KEY_TMDB_RE.test(key)) return err("fields");
        try { return json(await episodeCast(id, s, e, locale, key), 200, 86400); }
        catch (x) { return err(x.status === 401 ? "tmdb_key" : x.status === 404 ? "not_found" : "tmdb", x.status === 401 || x.status === 404 ? x.status : 502); }
    }
    if (p.indexOf("/v1/tmdb/") === 0) return tmdbProxy(p.slice(8), url.search, env);
    return err("not_found", 404);
}

export default {
    async fetch(req, env, ctx) {
        // HTTPS only: in clear, nothing is read
        const u0 = new URL(req.url);
        if (u0.protocol === "http:" && !/^(localhost|127\.0\.0\.1|\d+\.\d+\.\d+\.\d+)(:\d+)?$/.test(u0.host)) {
            if (req.method === "GET" && u0.pathname === "/") return Response.redirect("https://" + u0.host + "/", 301);
            return err("https_only", 400);
        }
        try { return await route(req, env || {}, ctx); }
        catch (e) { return err("server", 500); }
    }
};

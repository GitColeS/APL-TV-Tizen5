// APL TV's public TV guides, made ready once instead of on every screen.
//   node compile.mjs [fr gb ...]                 reads the guides of these countries (all of them without a list) into out/
//   node compile.mjs --upload <data server URL>  then sends them to it (GitHub Actions only: the server checks GitHub's
//                                                signature of this workflow, no password nor key anywhere)
//
// Each country: iptv-epg.org's guide, then epg.pw's for the channels it lacks (as js/epg.js asked them), read as
// they arrive (the United States' is 60 MB compressed), cut to the programmes from 3 hours ago to 31 hours ahead.
// Kept for each channel: its programmes exactly as the screens' helper gives them ([start, stop, title, plot with its
// episode, picture]), under each of its names made compact and its guide id, as the screens ask for them.
// Written as an index (name -> where) and shards of text that the server gives back piece by piece without reading.
// (2.1.3, #66 #84) Kept too: each channel's logo (its <icon>, https only), under the same names, for the screens'
// channels that have none or whose own the screen can't show: an index of 14 signs a name and the list of addresses.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

const COUNTRIES = "ae al ao at au ba be bj br ca cd ch ci cm cn de dk dz eg es et fi fr ga gb gh gr hr ie in ir it jp ke kr ma ml mx mz ng nl no nz pk pl pt ro rs ru rw sa se sn so tg tn tr tz ug us za zm zw".split(" ");
const EPGPW = { fr: 1, gb: 1, us: 1, de: 1, es: 1, br: 1, ca: 1, ru: 1, au: 1, "in": 1, jp: 1, kr: 1, cn: 1 };   // js/epg.js
const SHARD_CHARS = 600000;                       // a shard stays well under D1's 2 MB a row
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "out");

/* ---------- the same reading as the screens' helper (app/service/service.js matchXmltv) ---------- */
function compact(s) {
    s = String(s || "").toLowerCase();
    try { s = s.normalize("NFD").replace(/[̀-ͯ]/g, ""); } catch (e) {}
    s = s.replace(/^\s*[a-z]{2,3}\s*[-|:]\s+/, "");
    return s.replace(/\b(uhd|fhd|hd|sd|4k|hevc|h265|raw|backup|\d{3,4}p)\b/g, " ").replace(/\+/g, "plus").replace(/[^a-z0-9]+/g, "");
}
function decodeXml(s) {
    return String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(amp|lt|gt|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, (m, n, d, h) => {
        if (d) return String.fromCharCode(parseInt(d, 10));
        if (h) return String.fromCharCode(parseInt(h, 16));
        return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[n.toLowerCase()];
    }).trim();
}
function xmltvTime(s) {
    const m = String(s || "").match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/);
    if (!m) return 0;
    let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    if (m[7]) { const sign = m[7][0] === "-" ? -1 : 1; t -= sign * ((+m[7].slice(1, 3)) * 60 + (+m[7].slice(3, 5))) * 60000; }
    return t;
}
function pad2(n) { return n < 10 ? "0" + n : String(n); }
function epLine(inner, title) {
    if (inner.indexOf("<episode-num") < 0 && inner.indexOf("<sub-title") < 0) return "";
    let sub = decodeXml((inner.match(/<sub-title[^>]*>([\s\S]*?)<\/sub-title>/) || [])[1]).trim(), num = "";
    const on = decodeXml((inner.match(/<episode-num[^>]*system="onscreen"[^>]*>([\s\S]*?)<\/episode-num>/) || [])[1]).trim();
    if (on && on.length <= 24) num = on;
    else {
        const ns = (inner.match(/<episode-num[^>]*system="xmltv_ns"[^>]*>([\s\S]*?)<\/episode-num>/) || [])[1];
        const p = ns ? String(ns).replace(/\s/g, "").split(".") : [];
        const s = parseInt((p[0] || "").split("/")[0], 10), e = parseInt((p[1] || "").split("/")[0], 10);
        if (e >= 0) num = (s >= 0 ? "S" + pad2(s + 1) : "") + "E" + pad2(e + 1);
        else if (s >= 0) num = "S" + pad2(s + 1);
    }
    if (sub && sub === title) sub = "";
    return [num, sub].filter(Boolean).join(" · ");
}
// 320 signs on the screens' helper: 240 here keeps the guides of 41 countries far under D1's 500 MB (a plot is
// shown in a few lines anyway)
function withEp(inner, title, desc) { const ep = epLine(inner, title); return (ep ? ep + (desc ? "\n" + desc : "") : desc).slice(0, 240); }

/* (2.1.3) A channel's logo as the screens may show it: https only (a plain http one is refused by some screens, #66), no
   picture written in the file itself (data:), nothing absurdly long; else "" */
export function logoUrl(u) {
    u = String(u || "").trim();
    return u.length <= 300 && /^https:\/\/[a-z0-9.-]+(:\d+)?\/[^\s"'<>\\]*$/i.test(u) ? u : "";
}

/* One guide: every channel's names, its logo and its programmes in the window */
async function readGuide(url, from, to) {
    const r = await fetch(url, { headers: { "User-Agent": "APL-TV-guides/1.0" }, redirect: "follow" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    let body = Readable.fromWeb(r.body);
    if (/\.gz($|\?)/.test(url)) body = body.pipe(zlib.createGunzip());
    body.setEncoding("utf8");
    const chans = new Map(), progs = new Map(), icons = new Map(), said = new Map();       // id -> [names], id -> programmes, id -> logo, id -> its name as written
    let buf = "", n = 0;
    for await (const chunk of body) {
        buf += chunk;
        const re = /<(programme|channel)\b([^>]*)>([\s\S]*?)<\/\1>/g;
        let m, last = 0;
        while ((m = re.exec(buf))) {
            last = re.lastIndex;
            if (m[1] === "channel") {
                const id = decodeXml((m[2].match(/id="([^"]*)"/) || [])[1]);
                if (!id) continue;
                const names = ["#id:" + id.toLowerCase()], dre = /<display-name[^>]*>([\s\S]*?)<\/display-name>/g;
                let dn;
                while ((dn = dre.exec(m[3]))) { const c = compact(decodeXml(dn[1])); if (c && names.indexOf(c) < 0) names.push(c); }
                chans.set(id, names);
                said.set(id, chanName(decodeXml((/<display-name[^>]*>([\s\S]*?)<\/display-name>/.exec(m[3]) || [])[1])));
                const ic = logoUrl(decodeXml((m[3].match(/<icon[^>]*\ssrc="([^"]*)"/) || [])[1]));
                if (ic) icons.set(id, ic);
                continue;
            }
            const ch = decodeXml((m[2].match(/channel="([^"]*)"/) || [])[1]);
            const st = xmltvTime((m[2].match(/start="([^"]*)"/) || [])[1]), sp = xmltvTime((m[2].match(/stop="([^"]*)"/) || [])[1]);
            if (!ch || !st || sp < from || st > to) continue;
            const pt = decodeXml((m[3].match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1]);
            const pd = decodeXml((m[3].match(/<desc[^>]*>([\s\S]*?)<\/desc>/) || [])[1]);
            // (2.4) a guide's filler hours ("No Data", "No program data available for this channel..."): no programme,
            // the screen says "No information" in its own language
            if (/^\s*no data\s*$/i.test(pt) && /^\s*no program(me)? data/i.test(pd)) continue;
            const pp = (m[3].match(/<icon[^>]*src="([^"]*)"/) || [])[1];
            const p = [st, sp, pt, withEp(m[3], pt, pd)].concat(pp ? [decodeXml(pp)] : []);
            if (!progs.has(ch)) progs.set(ch, []);
            progs.get(ch).push(p);
            n++;
        }
        buf = buf.slice(last);
        if (buf.length > 4000000) buf = buf.slice(-200000);
    }
    for (const l of progs.values()) l.sort((a, b) => a[0] - b[0]);
    return { chans, progs, icons, said, n };
}

/* ---------- (3.2) the matches: who shows each one, for the screens whose playlist has no guide ----------
   Asked on Reddit (Turkey): "on which channel is each match, without depending on the EPG". Two lists a country, kept as
   two more names of its guide, so that the data server gives them as it is (POST /v1/guide, names "#matches", "#tv"):
   #matches  the programmes of the sports channels that name two teams: [start, end, words, channel]
   #tv       365scores' channels of each match, days ahead, for the countries it knows: [kickoff, kickoff, "A - B", "chan|chan"] */
export function chanName(s) { return String(s || "").replace(/^\s*[A-Z]{2,3}\s*[-|:]\s+/, "").replace(/\s*\([^)]*\)/g, "").replace(/\s+-\s+[A-Z]{2,3}$/, "").replace(/[\s|]+/g, " ").trim().slice(0, 48); }
const NOT_SPORT = /cin[e\u00e9]|kino|movie|film|fiction|atlantic|krimi|serie?s\b|serien|kids|junior|nature|docu|crime|comedy|\bnews|\bhits|family|drama|history|discovery|paramount (?:network|channel)|rmc (?:story|d[e\u00e9]couverte|alerte|life)|rtl uhd|e-?sports?\s?1\b/i;
const PAIR = /[^\s\d-]\S*\s+(?:-|\u2013|\u2014|\/|v|vs\.?|x|@|gegen|contra)\s+\S*[^\s\d-]|\b(?:FC|CF|AFC|SC)-\S/i;
const SPORT_CHAN = /spor|be ?in\b|canal ?\+|dazn|espn|\bsky\b|foot|f[u\u00fa]t|\bnba|\bnfl|\bnhl|\bmlb|\bliga|ligue|league|eleven|viaplay|\bv sport|equipe|movistar|\bm\+|\bgol|\btsn|\bsn\d|setanta|ssc\b|exxen|tivibu|tabii|teledeporte|ziggo|willow|arena|premier|\btnt|\bfs[12]\b|peacock|paramount|cosmote|nova ?sport|match ?tv|okko|stan sport|optus|kayo|rmc|\btudn/i;
const SPORT_TEXT = /football|soccer|fu\u00dfball|calcio|f\u00fatbol|futebol|futbol|pi\u0142ka|voetbal|basket|baloncesto|hockey|handball|rugby|volley|\bnba\b|\bnfl\b|\bnhl\b|premier league|la ?liga|bundesliga|serie a\b|ligue 1|champions league|europa league|s[u\u00fc]per lig|spieltag|journ\u00e9e|giornata|jornada|kolejka|matchday/i;
function more0(p) { return String(p[3] || "").slice(0, 60); }
/* The same programme at the same time on several channels: one line, four channels at most; the whole list under 150,000
   signs (the nearest ones first), for the screens with little memory */
export function matchPack(lines) {
    const by = new Map(), out = [];
    let size = 0;
    for (const l of lines.sort((a, b) => a[0] - b[0])) {
        const k = l[0] + "|" + l[2].toLowerCase(), o = by.get(k);
        if (!o) { by.set(k, l.slice(0, 3).concat([[l[3]]])); continue; }
        if (o[3].length < 4 && !o[3].some((n) => compact(n) === compact(l[3]))) o[3].push(l[3]);
    }
    for (const l of by.values()) {
        const x = [l[0], l[1], l[2], l[3].join("|")];
        size += JSON.stringify(x).length + 1;
        if (size > 150000) break;
        out.push(x);
    }
    return out;
}
export function matchLines(g, cc) {
    const out = [], own = new RegExp("^" + cc + "\\s+(?=\\S{2,})", "i");      // "Tr TIVIBUSPOR 1"
    for (const [id, list] of g.progs) {
        const ch = (g.said.get(id) || "").replace(own, "");
        if (!ch || NOT_SPORT.test(ch)) continue;
        const sporty = SPORT_CHAN.test(ch);
        for (const p of list) {
            const len = p[1] - p[0];
            if (len < 70 * 60000 || len > 8 * 3600000 || /^\s*(?:next|no) (?:game|event|match)\b/i.test(p[2]) || /\b(?:next|no) event\b/i.test(more0(p))) continue;
            const more = String(p[3] || "").replace(/\s+/g, " ").slice(0, 170), words = PAIR.test(p[2]) ? p[2] : PAIR.test(more) ? p[2] + " \u00b7 " + more : "";
            // (the United States have 35,000 channels, most of them local copies of a network: the sports channels alone)
            if (!words || (!sporty && (cc === "us" || !SPORT_TEXT.test(p[2] + " " + more)))) continue;
            out.push([p[0], p[1], words.slice(0, 220), ch]);
        }
    }
    return out;
}
// 365scores' own numbers of the countries whose channels it names (measured on 26/12/2026: none for the others)
const S365_CC = { fr: 5, gb: 166, us: 18, de: 4, at: 20, es: 2, it: 3, pt: 11, br: 21, mx: 31, no: 27, se: 24, fi: 25, "in": 80, ca: 66, ae: 115, sa: 115, eg: 115, ma: 115, dz: 115, tn: 115 };
const S365 = "https://webws.365scores.com/web/", S365_Q = "?appTypeId=5&langId=1&timezoneName=UTC&userCountryId=", S365_SPORTS = [1, 2, 4, 6, 7, 9];
const nets365 = new Map();
async function get365(p) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
    try { const r = await fetch(S365 + p, { signal: ctl.signal, headers: { "User-Agent": "APL-TV-guides/1.0", Accept: "application/json" } }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
    finally { clearTimeout(t); }
}
export function tvLines(cc) {
    const n = S365_CC[cc];
    if (!n) return Promise.resolve([]);
    if (!nets365.has(n)) nets365.set(n, (async () => {
        const day = (d) => { const x = new Date(Date.now() + d * 86400000); return [x.getUTCDate(), x.getUTCMonth() + 1, x.getUTCFullYear()].map((v) => String(v).padStart(2, "0")).join("/"); };
        const games = [], out = [];
        for (const sp of S365_SPORTS) {
            try { const j = await get365("games/allscores/" + S365_Q + n + "&sports=" + sp + "&startDate=" + day(0) + "&endDate=" + day(6) + "&showOdds=false&onlyMajorGames=false&withTop=true"); games.push(...(j.games || []).filter((x) => x.hasTVNetworks && x.statusGroup !== 4)); }
            catch (e) { console.log("  365scores, sport " + sp + ": " + e.message); }
        }
        let i = 0, bad = 0;
        await Promise.all([0, 1, 2, 3].map(async () => {
            while (i < Math.min(games.length, 260) && bad < 8) {
                const x = games[i++];
                try {
                    const g = (await get365("game/" + S365_Q + n + "&gameId=" + x.id)).game || {}, t = Date.parse(x.startTime);
                    const tv = [...new Set((g.tvNetworks || []).map((v) => chanName(v.name)).filter(Boolean))].slice(0, 6);
                    if (t && tv.length) out.push([t, t, (x.homeCompetitor || {}).name + " - " + (x.awayCompetitor || {}).name, tv.join("|")]);
                } catch (e) { bad++; }
            }
        }));
        return out.sort((a, b) => a[0] - b[0]);
    })());
    return nets365.get(n);
}

/* (2.4, #84) The logos of iptv-org's database (github.com/iptv-org/database and its api, public domain: "Unlicense"),
   by country and by every name of a channel (its name and its other names, made compact as the screens make theirs),
   for the channels the guides give no logo: a portal's channels without logos found theirs only in a guide before.
   Read once a run (14 MB); a channel closed or for adults is left out; its own logo (not one of a feed), in use, not
   an SVG (some screens draw none), the widest. */
let iptvOrg = null;
export async function iptvOrgLogos() {
    if (iptvOrg) return iptvOrg;
    iptvOrg = new Map();
    try {
        const get = async (n) => { const r = await fetch("https://iptv-org.github.io/api/" + n + ".json"); if (!r.ok) throw new Error(n + ".json: HTTP " + r.status); return r.json(); };
        const [chans, logos] = [await get("channels"), await get("logos")];
        iptvOrg = iptvOrgIndex(chans, logos);
        console.log("iptv-org: " + [...iptvOrg.values()].reduce((a, m) => a + m.size, 0) + " names with a logo in " + iptvOrg.size + " countries");
    } catch (e) { console.log("iptv-org: " + e.message + " (the guides' logos only)"); }
    return iptvOrg;
}
export function iptvOrgIndex(chans, logos) {
    const best = new Map(), out = new Map();
    const rank = (l) => (l.in_use ? 4 : 0) + (String(l.format).toUpperCase() === "SVG" ? 0 : 2) + Math.min(1, (+l.width || 0) / 2000);
    for (const l of logos || []) {
        if (!l || !l.channel || l.feed) continue;
        const u = logoUrl(l.url);
        if (!u || /\.svg([?#]|$)/i.test(u) && String(l.format).toUpperCase() !== "SVG") continue;
        const o = best.get(l.channel);
        if (!o || rank(l) > o.r) best.set(l.channel, { u, r: rank(l) });
    }
    /* (2.5.2, #84) The American local stations: feeds of their network there (ABC.us, feed KABCTV), each with its logo. Under
       "#us:kabc.abc", asked by js/epg.js for "ABC 7 KABC LOS ANGELES": 400 stations or so */
    const NETS = { "ABC.us": "abc", "CBS.us": "cbs", "NBC.us": "nbc", "Fox.us": "fox", "TheCW.us": "cw", "TheCWPlus.us": "cw", "PBS.us": "pbs", "IONTV.us": "ion", "Telemundo.us": "telemundo", "Univision.us": "univision", "UniMas.us": "unimas", "MNT.us": "mynetworktv" };
    const st = new Map();
    for (const l of logos || []) {
        const net = l && l.feed && NETS[l.channel], call = net && /^([KW][A-Z]{2,3})(?:TV|DT|CD|LD|LP|CA|D|T)?\d*$/.exec(l.feed), u = call && logoUrl(String(l.url).replace(/[?&]utm_[^#]*$/, ""));
        if (!u || /\.svg([?#]|$)/i.test(u) || /encrypted-tbn/.test(u)) continue;
        const k = "#us:" + call[1].toLowerCase() + "." + net, o = st.get(k);
        if (!o || rank(l) > o.r) st.set(k, { u, r: rank(l) });
    }
    // (2.5.5, #84) and by the call sign alone ("#us:ktla", for "KTLA 5 LOS ANGELES", written without its network)
    if (st.size) { const m = new Map(); out.set("us", m); for (const [k, o] of st) { m.set(k, o.u); const c1 = k.split(".")[0]; if (!m.has(c1)) m.set(c1, o.u); } }
    for (const c of chans || []) {
        const b = best.get(c && c.id);
        if (!b || c.is_nsfw || c.closed || !c.country) continue;
        // (2.4.2) iptv-org writes the United Kingdom "UK", the guides "gb" (ISO 3166): its 700 channels found no logo
        const cc = { uk: "gb" }[String(c.country).toLowerCase()] || String(c.country).toLowerCase(), m = out.get(cc) || new Map();
        out.set(cc, m);
        for (const n of [c.name].concat(c.alt_names || [])) { const k = compact(n); if (k && !m.has(k)) m.set(k, b.u); }
    }
    // (2.5.5) the channels closed since, which the lists still carry (ZEE ANMOL, KERRANG!): for the worldwide list alone
    out.closed = new Map();
    for (const c of chans || []) {
        const b = c && c.closed && !c.is_nsfw ? best.get(c.id) : null;
        if (b) for (const n of [c.name].concat(c.alt_names || [])) { const k = compact(n); if (k) { if (!out.closed.has(k)) out.closed.set(k, b.u); else if (out.closed.get(k) !== b.u) out.closed.set(k, ""); } }
    }
    return out;
}

/* (2.5.5, #84) iptv-org's logos of every country in one list of their own, "zz". The United States' list was full (1.8 MB:
   D1's limit), and iptv-org's names come last in it: Vevo's channels, TBN Inspire and 5,000 others were cut without a
   word; and Bangladesh (T Sports) has no guide, so no list at all. The screens ask it after a channel's own countries. A
   name that is another channel elsewhere is left out: nobody can say which one it is. Stingray's channels under their
   short name too ("HOLIDAYSCAPES"). The folders are the sites alone here (Wikimedia has one folder a picture). */
export function worldLogos(io) {
    const names = new Map(), twice = new Set();
    for (const [, l] of io) for (const [k, u] of l) {
        const had = names.get(k);
        if (had === undefined) names.set(k, u); else if (had !== u) twice.add(k);
    }
    for (const k of twice) names.delete(k);
    for (const [k, u] of io.closed || []) if (u && !names.has(k) && !twice.has(k)) names.set(k, u);
    for (const [k, u] of [...names]) { const s = /^stingray(.{8,})$/.exec(k); if (s && !names.has(s[1]) && !twice.has(s[1])) names.set(s[1], u); }
    return Object.assign({ cc: "zz", at: Date.now() }, packLogos(Object.fromEntries(names), true));
}

/* A country: its guides merged (the first one's names first, as the screens asked them one after the other) */
export async function country(cc, from, to, io) {
    const urls = ["https://iptv-epg.org/files/epg-" + cc + ".xml.gz"].concat(EPGPW[cc] ? ["https://epg.pw/xmltv/epg_" + cc.toUpperCase() + ".xml.gz"] : []);
    const names = {}, frags = [], logos = {}, matches = [], had = new Set();
    let programmes = 0;
    for (const url of urls) {
        let g;
        try { g = await readGuide(url, from, to); } catch (e) { console.log("  " + url + ": " + e.message); continue; }
        let added = 0;
        // (3.2) a channel in both guides: said once
        for (const l of matchLines(g, cc)) { const k = compact(l[3]) + "|" + Math.round(l[0] / 1800000); if (!had.has(k)) { had.add(k); matches.push(l); } }
        // the logos: every channel with one, even without programmes in the window (the first guide's first, as its names)
        for (const [id, ic] of g.icons) for (const k of g.chans.get(id) || []) if (!(k in logos)) logos[k] = ic;
        for (const [id, ns] of g.chans) {
            const list = g.progs.get(id);
            if (!list || !list.length) continue;                           // nothing in the window: another guide may have it
            const free = ns.filter((k) => !(k in names));
            if (!free.length) continue;
            const f = frags.length;
            frags.push(fragment(list));
            free.forEach((k) => { names[k] = f; });
            programmes += list.length; added++;
        }
        console.log("  " + url.split("/")[2] + ": " + g.chans.size + " channels, " + added + " kept, " + g.n + " programmes in the window");
    }
    // (2.4, #84) and iptv-org's logos for the names the guides gave none (io: iptvOrgLogos()'s for this country)
    let more = 0;
    if (io) for (const [k, u] of io) if (!(k in logos)) { logos[k] = u; more++; }
    if (io) console.log("  iptv-org: " + more + " more names with a logo");
    // (3.2) who shows each match, as two more names (a country without any channel has no guide to put them in)
    if (frags.length) {
        const tv = await tvLines(cc).catch(() => []);
        for (const [k, l] of [["#matches", matchPack(matches)], ["#tv", tv]]) if (l.length) { names[k] = frags.length; frags.push(fragment(l)); }
        console.log("  matches: " + matches.length + " in the guides, " + tv.length + " with their channels at 365scores");
    }
    // the shards: fragments one after the other; the index says where each name's programmes are
    const shards = [""], where = frags.map((f) => {
        if (shards[shards.length - 1].length + f.length > SHARD_CHARS && shards[shards.length - 1].length) shards.push("");
        const s = shards.length - 1, off = shards[s].length;
        shards[s] += f;
        return [s, off, f.length];
    });
    /* The index: one record of 21 signs a name, sorted, found by halves without reading the rest (the United States'
       names are 35,000; read as JSON it took the server 10 ms, its whole budget): the name's hash (11), its shard (2),
       where its programmes start (4) and how long they are (4), in base 36 */
    const recs = Object.keys(names).map((k) => { const w = where[names[k]]; return hashName(k) + b36(w[0], 2) + b36(w[1], 4) + b36(w[2], 4); }).sort();
    const records = recs.filter((r, i) => i === 0 || r.slice(0, 11) !== recs[i - 1].slice(0, 11)).join("");
    return Object.assign({ cc, at: Date.now(), from, to, channels: frags.length, names: Object.keys(names).length, programmes, records, shards }, packLogos(logos));
}
/* (2.1.3) The logos: one record of 14 signs a name, sorted as the programmes' index (the name's hash (11) and its
   address in the list (3), in base 36), and the list of addresses, each once, its folders written once (iptv-epg.org's
   are all in one: the United States' 10,800 logos are 1.5 MB instead of 1.8). Kept under D1's 2 MB a row: a country
   with more keeps the names that come first in its guides. */
const LOGO_TEXT_MAX = 1800000;
export function packLogos(logos, bySite) {
    const urls = [], at = new Map(), dirs = [], dirAt = new Map(), lines = [], recs = [];
    let size = 0;
    for (const k of Object.keys(logos)) {
        const u = logos[k];
        if (!at.has(u)) {
            const cut = bySite ? u.indexOf("/", 8) + 1 : u.lastIndexOf("/") + 1, d = u.slice(0, cut);
            if (!dirAt.has(d) && dirs.length >= 1296) continue;          // (2.4) the server takes 1296 folders at most (iptv-org's logos are on many sites)
            if (!dirAt.has(d)) { dirAt.set(d, dirs.length); dirs.push(d); size += d.length + 3; }
            const line = dirAt.get(d).toString(36) + " " + u.slice(cut);
            if (urls.length >= 46656 || size + line.length + 15 > LOGO_TEXT_MAX) continue;
            at.set(u, urls.length); urls.push(u); lines.push(line); size += line.length + 1;
        }
        recs.push(hashName(k) + b36(at.get(u), 3)); size += 14;
    }
    recs.sort();
    const logoRecords = recs.filter((r, i) => i === 0 || r.slice(0, 11) !== recs[i - 1].slice(0, 11)).join("");
    return { logoNames: logoRecords.length / 14, logoRecords, logoUrls: urls, logoDirs: dirs, logoLines: lines };
}
// what the server answers for a name's logo (here, to check the files)
export function logoLookup(c, name) {
    const h = hashName(name), n = c.logoRecords.length / 14;
    let lo = 0, hi = n - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1, k = c.logoRecords.substr(mid * 14, 11);
        if (k === h) return c.logoUrls[parseInt(c.logoRecords.substr(mid * 14 + 11, 3), 36)] || null;
        if (k < h) lo = mid + 1; else hi = mid - 1;
    }
    return null;
}
function b36(n, w) { const s = n.toString(36); if (s.length > w) throw new Error("too big for the index: " + n); return s.padStart(w, "0"); }
/* A name's hash: cyrb53 (public domain, by bryc), 53 bits; the same in tools/data/worker.js */
function cyrb53(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0, ch; i < str.length; i++) { ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507); h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507); h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
export function hashName(k) { return cyrb53(k).toString(36).padStart(11, "0"); }
/* A fragment as the server cuts it: SQLite counts characters where JavaScript counts UTF-16 units; a sign outside
   the first plane (an emoji) is written as its two \u escapes, so both count the same */
function fragment(list) { return JSON.stringify(list).replace(/[\uD800-\uDFFF]/g, (c) => "\\u" + c.charCodeAt(0).toString(16)); }
// what the server answers for a name (here, to check the files)
export function lookup(c, name) {
    const h = hashName(name), n = c.records.length / 21;
    let lo = 0, hi = n - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1, k = c.records.substr(mid * 21, 11);
        if (k === h) { const r = c.records.substr(mid * 21 + 11, 10); return c.shards[parseInt(r.slice(0, 2), 36)].substr(parseInt(r.slice(2, 6), 36), parseInt(r.slice(6), 36)); }
        if (k < h) lo = mid + 1; else hi = mid - 1;
    }
    return null;
}

/* ---------- the data server: GitHub's signature of this run (OpenID Connect), checked there ---------- */
async function githubToken() {
    const u = process.env.ACTIONS_ID_TOKEN_REQUEST_URL, t = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
    if (!u || !t) throw new Error("no GitHub token here: --upload runs in GitHub Actions (permissions: id-token: write)");
    const r = await fetch(u + "&audience=apl-tv-data", { headers: { Authorization: "bearer " + t } });
    if (!r.ok) throw new Error("GitHub token: HTTP " + r.status);
    return (await r.json()).value;
}
async function send(base, token, p, body, type) {
    for (let i = 0; i < 3; i++) {
        const r = await fetch(base + p, { method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": type }, body });
        if (r.ok) return r.json();
        const t = await r.text();
        if (r.status < 500 || i === 2) throw new Error(p + ": HTTP " + r.status + " " + t.slice(0, 200));
        await new Promise((ok) => setTimeout(ok, 3000 * (i + 1)));
    }
}
async function upload(base, c) {
    const token = await githubToken(), v = c.at, size = c.shards.reduce((a, s) => a + s.length, 0);
    // a big country (the United States: 88 MB) lets its old guide go first, so the database never holds both (D1: 500 MB);
    // for that minute the screens read the file themselves
    for (let s = 0; s < c.shards.length; s++) await send(base, token, "/v1/guides/" + c.cc + "/" + v + "/" + s + (s === 0 && size > 40e6 ? "?drop=1" : ""), c.shards[s], "text/plain; charset=utf-8");
    // the index last: it points to the new shards, the old ones are let go there
    const head = JSON.stringify({ at: c.at, from: c.from, to: c.to, shards: c.shards.length, channels: c.channels, names: c.names });
    const r = await send(base, token, "/v1/guides/" + c.cc + "/" + v + "/index", head + "\n" + c.records, "text/plain; charset=utf-8");
    // (2.1.3) the logos, after the programmes: a server from before (no /logos yet) refuses them, the programmes stay sent
    if (c.logoRecords) {
        try { r.logos = (await send(base, token, "/v1/guides/" + c.cc + "/" + v + "/logos", logosText(c), "text/plain; charset=utf-8")).logos; }
        catch (e) { r.logos = "not sent: " + e.message.slice(0, 120); }
    }
    return r;
}
/* What the server keeps: a line of facts (with the folders), the records, then one logo a line ("<its folder> <file>") */
export function logosText(c) { return JSON.stringify({ at: c.at, names: c.logoNames, logos: c.logoUrls.length, dirs: c.logoDirs }) + "\n" + c.logoRecords + "\n" + c.logoLines.join("\n"); }

/* Run, not imported (tools/logos-check.mjs imports it to check the logos) */
const self = fileURLToPath(import.meta.url), run = !!process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === self.toLowerCase();
if (run) {
    const args = process.argv.slice(2), up = args.indexOf("--upload"), base = up >= 0 ? args.splice(up, 2)[1] : "";
    const list = args.length ? args : COUNTRIES, from = Date.now() - 3 * 3600000, to = Date.now() + 31 * 3600000;   // the screens ask 4 h back to 26 h ahead, every 6 hours
    fs.mkdirSync(OUT, { recursive: true });
    let failed = 0;
    for (const cc of list) {
        if (cc === "zz") continue;
        const t0 = Date.now();
        console.log(cc + ":");
        try {
            const c = await country(cc, from, to, (await iptvOrgLogos()).get(cc));
            if (!c.channels) { console.log("  nothing"); continue; }
            const size = c.shards.reduce((a, s) => a + s.length, 0);
            console.log("  " + c.channels + " channels, " + c.names + " names, " + c.programmes + " programmes, " + (size / 1048576).toFixed(1) + " MB in " + c.shards.length + " shard(s), index " + (c.records.length / 1024).toFixed(0) + " KB, " + ((Date.now() - t0) / 1000).toFixed(0) + " s");
            // every name of the index found again, its programmes whole
            for (let i = 0; i < c.records.length; i += 21) {
                const r = c.records.substr(i + 11, 10), f = c.shards[parseInt(r.slice(0, 2), 36)].substr(parseInt(r.slice(2, 6), 36), parseInt(r.slice(6), 36));
                if (!/^\[\[\d+,\d+,/.test(f) || !/\]\]$/.test(f)) throw new Error("a broken record at " + i / 21);
            }
            // (2.1.3) the logos: every record points to an address of the list
            for (let i = 0; i < c.logoRecords.length; i += 14) if (!c.logoUrls[parseInt(c.logoRecords.substr(i + 11, 3), 36)]) throw new Error("a broken logo record at " + i / 14);
            console.log("  logos: " + c.logoUrls.length + " for " + c.logoNames + " names, " + (logosText(c).length / 1024).toFixed(0) + " KB");
            if (base) { const r = await upload(base, c); console.log("  sent: " + JSON.stringify(r)); }
            else fs.writeFileSync(path.join(OUT, cc + ".json"), JSON.stringify(c));
        } catch (e) { failed++; console.log("  failed: " + e.message); }
    }
    // (2.5.5) every country's logos in one list, after the countries (its own line in the server's table)
    if (!args.length || args.indexOf("zz") >= 0) {
        try {
            const w = worldLogos(await iptvOrgLogos());
            if (!w.logoNames) throw new Error("no logos");
            console.log("zz: " + w.logoUrls.length + " logos for " + w.logoNames + " names, " + (logosText(w).length / 1024).toFixed(0) + " KB");
            if (base) console.log("  sent: " + JSON.stringify(await send(base, await githubToken(), "/v1/guides/zz/" + w.at + "/logos", logosText(w), "text/plain; charset=utf-8")));
            else fs.writeFileSync(path.join(OUT, "zz.json"), JSON.stringify(w));
        } catch (e) { failed++; console.log("zz: failed: " + e.message); }
    }
    if (failed) { console.log(failed + " countries failed"); process.exitCode = failed === list.length ? 1 : 0; }
}

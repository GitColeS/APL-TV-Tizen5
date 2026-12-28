"use strict";
/* (3.0) node tools/opinions-check.js : the opinions after an episode (app/js/opinions.rules.js and opinions.js), without a screen.

   tools/opinions-posts.json: real public posts of Bluesky and Mastodon and Trakt's comments, recorded on 2026-12-25 with a
   plain GET, with what the rules must do of each (read one by one). No avatar; the authors' names are replaced, except where
   the name is the reason (a robot called "...QuoteBot"). */
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");
const A = path.join(__dirname, "..", "app", "js") + "/", DATA = JSON.parse(fs.readFileSync(path.join(__dirname, "opinions-posts.json"), "utf8"));
let bad = 0, n = 0;
function ok(what, good, more) { n++; if (!good) { bad++; console.log("WRONG  " + what + (more === undefined ? "" : "  " + JSON.stringify(more))); } }

/* ---------- a pretend app: only what the two files use ---------- */
const saved = {}, asked = [];
const box = { console, setTimeout, clearTimeout, Promise, btoa: (s) => Buffer.from(s, "latin1").toString("base64"), crypto: { getRandomValues: (a) => crypto.randomFillSync(a) } };
box.window = box;
box.TV = {
    t: (s, v) => String(s).replace(/\{(\w+)\}/g, (m, k) => v && v[k] !== undefined ? v[k] : m), esc: (s) => String(s), el: () => ({}), icon: () => "", KEY: {}, lang: "en", locale: "en-US", askLocale: "en-US", log: () => 0,
    kid: false, simple: false, prefs: { opinions: "on" }, pref: (k) => box.TV.prefs[k], load: (k, d) => saved[k] === undefined ? d : JSON.parse(saved[k]), save: (k, v) => { saved[k] = JSON.stringify(v); },
    profiles: { isKid: () => box.TV.kid, isSimple: () => box.TV.simple }, data: { catOf: (i) => ({ adult: !!i.adult }), watched: () => false, finished: (p, d) => p > d * 0.94 },
    tracker: { ls: () => "", server: () => "http://server", tmdbNow: (i) => i.tmdb || 0, tmdbOf: (i) => Promise.resolve(i.tmdb || 0), appId: () => Promise.resolve("x") },
    http: (url, o) => { asked.push([o.method || "GET", url, o.body]); return Promise.resolve(box.answer(url, o)); }, osd: { isOpen: () => false }, player: { duration: () => 3000, position: () => 2950 }
};
box.answer = () => ({ status: 401, text: '{"error":"signed_out"}' });
vm.createContext(box);
["opinions.rules.js", "opinions.js"].forEach((f) => vm.runInContext(fs.readFileSync(A + f, "utf8"), box, { filename: f }));
const R = box.TV.opinionRules, O = box.TV.opinions;

const SHOW = (titles, year, s, e, epName, air, people, more) => Object.assign({ kind: "tv", titles, year, s, e, epName, air, people: people || [] }, more);
const W = {
    sev: SHOW(["Severance"], 2022, 2, 3, "Who Is Alive?", "2025-01-31", ["Adam Scott", "Britt Lower", "Ben Stiller"]), dark: SHOW(["Dark"], 2017, 1, 1, "Secrets", "2017-12-01"), you: SHOW(["You"], 2018, 1, 1, "Pilot", "2018-09-09", ["Penn Badgley"]),
    tlou: SHOW(["The Last of Us"], 2023, 1, 3, "Long, Long Time", "2023-01-29", ["Pedro Pascal"]), andor: SHOW(["Andor", "Star Wars: Andor"], 2022, 2, 8, "Who Are You?", "2025-05-06", ["Diego Luna"]),
    pluribus: SHOW(["Pluribus"], 2025, 1, 9, "La Chica o El Mundo", "2025-12-24", ["Rhea Seehorn"], { last: true }), casa: SHOW(["La casa de papel", "Money Heist"], 2017, 1, 1, ""),
    inception: { kind: "movie", titles: ["Inception"], year: 2010, people: ["Christopher Nolan", "Leonardo DiCaprio", "Dom Cobb"] }
};
const of = (set) => W[Object.keys(W).filter((k) => set.indexOf(k) > 0 || (k === "pluribus" && /plur/.test(set)))[0]];

/* ---------- 1. what is kept, what is not, and why ---------- */
let kept = 0;
DATA.social.forEach((x) => {
    const w = of(x.set), masto = x.set[0] === "m", p = (masto ? R.readMasto : R.readBsky)(x.post), why = R.why(p, w), l = masto ? R.fromMasto([x.post], w) : R.fromBsky({ posts: [x.post] }, w);
    ok(x.set + ": " + p.text.slice(0, 60).replace(/\s+/g, " "), why === x.why, { is: why, should: x.why });
    ok(x.set + ": shown", l.length === (x.why ? 0 : 1));
    if (l[0]) { kept++; ok(x.set + ": hidden", !!l[0].spoil === !!x.spoil, l[0].text); ok("no address, no @ in what is shown", !/https?:|www\./.test(l[0].text), l[0].text); }
});
ok("enough real posts", DATA.social.length >= 40 && kept >= 10, [DATA.social.length, kept]);
// titles that are everyday words, a film's own sense
const said = (text, w, more) => R.why(R.readBsky({ uri: "at://x/y/z", author: { handle: "a.b" }, indexedAt: w.air ? w.air + "T22:00:00Z" : "2020-01-01T00:00:00Z", record: Object.assign({ text }, more) }), w);
["It was so dark last night, I loved every minute of it", "You are the best thing that happened to me this season", "I love you, episode 1 of our life together", "#dark clouds over the sea tonight, what an episode"].forEach((t) => { ok("common word: " + t, said(t, W.dark) !== "" && said(t, W.you) !== "", [said(t, W.dark), said(t, W.you)]); });
ok("a common word with its episode", said("Dark S01E01 already has me completely hooked, what a start", W.dark) === "", said("Dark S01E01 already has me completely hooked, what a start", W.dark));
ok("marked by Bluesky as adult", R.why({ src: "bsky", text: "Severance S02E03 was really something special", labels: ["porn"], at: Date.parse("2025-02-01") }, W.sev) === "marked sensitive");
ok("marked by Mastodon", R.fromMasto([{ id: 1, content: "<p>Severance S02E03 was really something special</p>", sensitive: true, created_at: "2025-02-01T00:00:00Z", account: { acct: "a", display_name: "A" } }], W.sev).length === 0);
ok("the same one, not marked, without its HTML", (R.fromMasto([{ id: 1, content: "<p>Severance S02E03 was <b>really</b> something special</p><script>x</script>", created_at: "2025-02-01T00:00:00Z", account: { acct: "a", display_name: "A" } }], W.sev)[0] || {}).text.indexOf("<") < 0);
["en fait c'est de la merde cet \u00e9pisode, bande d'encul\u00e9s", "que puta mierda de cap\u00edtulo", "Was f\u00fcr eine Schei\u00dfe, ihr Arschl\u00f6cher", "kurwa co za odcinek", "what a fucking retarded episode"].forEach((t) => ok("rude: " + t.slice(0, 24), R.rude(t)));
["Quel \u00e9pisode, j'en ai pleur\u00e9", "Der beste Schluss seit Jahren", "The hard truth about grief, wonderfully shot", "Una puntata bellissima"].forEach((t) => ok("not rude: " + t.slice(0, 24), !R.rude(t)));

/* ---------- 2. Trakt, and the spoilers ---------- */
const trakt = R.fromTrakt(DATA.trakt, W.sev);
ok("Trakt's comments", trakt.length >= 12, trakt.length);
DATA.trakt.filter((c) => c.spoiler).forEach((c) => { const o = trakt.filter((x) => x.id === "t" + c.id)[0]; if (o) ok("marked spoiler by its author", o.spoil === true, o.text); });
ok("their rating comes with them", trakt.some((o) => o.rate > 0));
[["Wait until you see the season finale!", 1], ["In episode 7 we learn why she did it", 1], ["Season 3 makes this scene even better", 1], ["Great episode, the end of season 1 was already like that", 0], ["Loved this episode 3, what a slow burn", 0]].forEach((x) => ok("later episodes: " + x[0], !!R.givesAway(x[0], W.sev) === !!x[1]));

/* ---------- 3. the order: your language, then English; the sources mixed; nobody twice ---------- */
const bs = [].concat.apply([], DATA.social.filter((x) => /sev/.test(x.set) && x.set[0] === "b").map((x) => R.fromBsky({ posts: [x.post] }, W.sev))), all = trakt.concat(bs), now = Date.parse("2025-02-03T00:00:00Z");
["en", "fr", "it", "pt"].forEach((lang) => {
    const l = R.order(all.map((o) => Object.assign({}, o)), lang, now), other = l.findIndex((o) => o.lang !== lang), after = l.slice(other < 0 ? l.length : other);
    ok(lang + ": yours first", l.length > 8 && (lang === "en" || !all.some((o) => o.lang === lang) || l.slice(0, 3).some((o) => o.lang === lang)) && !after.some((o) => o.lang === lang), l.map((o) => o.lang).join(" "));
    ok(lang + ": the first two can be read", !l[0].spoil && !l[1].spoil);
    ok(lang + ": nobody twice", new Set(l.map((o) => o.key)).size === l.length);
});
const en = R.order(all.map((o) => Object.assign({}, o)), "en", now), lastB = en.map((o) => o.src).lastIndexOf("bsky"), three = en.slice(0, lastB).some((o, i) => i > 1 && en[i - 1].src === o.src && en[i - 2].src === o.src && !en.slice(i, lastB).some((x) => x.spoil));
ok("never three in a row from one source while there is another", !three, en.map((o) => o.src + (o.spoil ? "!" : "")).join(" "));
ok("what is asked: two questions at most to Bluesky", [W.sev, W.dark, W.inception, W.casa].every((w) => R.asks(w, "en", now).bsky.length <= 2));
ok("nothing about the person in them", [W.sev, W.inception].every((w) => R.asks(w, "fr", now).bsky.every((q) => /severance|inception/i.test(q))));

/* ---------- 4. the votes ---------- */
(async () => {
    const show = { id: "x", kind: "series", tmdb: 95396 }, ep = { id: "e", season: 2, episode: 3 }, key = "s95396.2.3", me = O._;
    ok("SHA-256", ["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(64), "id|s95396.2.3".repeat(9)].every((s) => me.sha(s) === crypto.createHash("sha256").update(s).digest("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")));
    // everyone's votes, with yours as it is now
    me.tally[key] = { at: Date.now(), n: 3, e: null, b: null, mine: null };
    ok("three votes: no percentage", me.counts(key).ok === false);
    me.tally[key] = { at: Date.now(), n: 10, e: { love: 6, sad: 4 }, b: null, mine: null };
    ok("ten: yes", me.counts(key).ok === true && me.counts(key).e.love === 6);
    box.TV.save("feels", { me: "r", "s95396.2.3": "sad,7,1,1" });
    me.tally[key].mine = { e: "love", b: 0 };
    ok("yours changed: counted once", me.counts(key).n === 10 && me.counts(key).e.love === 5 && me.counts(key).e.sad === 5, me.counts(key));
    // kids, Simple TV, off
    ok("on", O.mode() === "on");
    const vod = () => ({ item: show, ep, ended: true });
    box.TV.save("feels", {});
    ok("asked after the end", typeof O.leaving(vod()) === "function");
    box.TV.kid = true; ok("a kids profile: nothing", O.mode() === "off" && O.leaving(vod()) === null && O.item(show, ep) === null); box.TV.kid = false;
    box.TV.simple = true; ok("Simple TV: nothing", O.mode() === "off" && O.leaving(vod()) === null); box.TV.simple = false;
    box.TV.prefs.opinions = "off"; ok("Off: nothing", O.leaving(vod()) === null && O.item(show, ep) === null);
    box.TV.prefs.opinions = "react"; ok("Only Reactions", O.mode() === "react" && O.item(show, ep).label === "Reactions"); box.TV.prefs.opinions = "on";
    ok("something for adults: nothing", O.about(Object.assign({ adult: true }, show), ep) === null);
    ok("a channel: nothing", O.about({ kind: "live" }) === null);
    box.TV.save("feels", { "s95396.2.3": "love,0,1,0" }); ok("voted: not asked again", O.leaving(vod()) === null);
    box.TV.save("feels", { skip: "3" }); ok("three times without an answer: not shown any more", O.leaving(vod()) === null);
    ok("nothing was sent by all this", asked.length === 0, asked);
    console.log((bad ? bad + " WRONG of " : "all right: ") + n + " checks, " + DATA.social.length + " real posts (" + kept + " kept), " + DATA.trakt.length + " of Trakt (" + trakt.length + " kept)");
    process.exit(bad ? 1 : 0);
})();

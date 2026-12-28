/* source-check.js (3.1, asked on Reddit): the same source when you come back to a title, and for its next episode
   (app/js/stremio.js). The real file on a made-up screen with a clock of its own and made-up addons:
   node tools/source-check.js */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "..", "app", "js", "stremio.js"), "utf8");
let fails = 0, checks = 0;
function is(what, got, want) { checks++; if (got !== want) { fails++; console.log("FAIL  " + what + "\n      " + got + "\n      should be " + want); } }

/* addons: { name: { ms: how long it takes, list: (season, episode) => streams, dead } }; disk: what the screen kept */
function screen(addons, disk, prefs) {
    let now = 1e12, n = 0; const timers = new Map(), logs = [];
    disk = disk || {}; prefs = Object.assign({ audioLang: "auto", audioLang2: "none", subLang: "auto", subLang2: "off" }, prefs);
    const setT = (f, ms) => { timers.set(++n, { at: now + (ms || 0), f }); return n; };
    const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
    class D8 extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
    const source = { id: "s1", type: "stremio", local: true, addons: Object.keys(addons).map((k) => ({ url: "http://a/" + k, m: { id: k, name: k, resources: ["stream"], types: ["movie", "series"] } })) };
    const TV = { lang: "en", smart: {}, t: (s) => s, log: (l) => logs.push(l), pref: (k) => prefs[k], load: (k, d) => k in disk ? JSON.parse(disk[k]) : d, save: (k, v) => { disk[k] = JSON.stringify(v); },
        codecBonus: () => 0, formatBonus: () => 0, formatsOf: () => [], codecOf: () => "", esc: (s) => s, on() {}, privateSession: false, debounce: (f) => f,
        data: { BEGUN: 10, sources: () => [source], forProfile: () => true, updateSource() {}, onChange() {} },
        http: (url) => new Promise((res) => {
            const m = /^http:\/\/a\/([^/]+)\/stream\/(\w+)\/(.+)\.json$/.exec(url);
            if (!m) { setT(() => res({ status: 404, text: "" }), 5); return; }
            const a = addons[m[1]], p = decodeURIComponent(m[3]).split(":");
            setT(() => res(a.dead ? { status: 500, text: "" } : { status: 200, text: JSON.stringify({ streams: a.list(+p[1] || 0, +p[2] || 0) }) }), typeof a.ms === "function" ? a.ms(+p[2]) : a.ms || 100);
        }) };
    const w = { TV, setTimeout: setT, clearTimeout: (id) => timers.delete(id), setInterval: () => 0, clearInterval() {}, Date: D8, console, localStorage: {}, document: { addEventListener() {} }, addEventListener() {} };
    w.window = w; vm.runInNewContext(src, w);
    const S = TV.stremio;
    return { S, disk, logs, addons, get now() { return now; },
        async pass(ms) {
            const end = now + ms;
            for (;;) {
                await settle();
                let k = 0, t = null;
                timers.forEach((x, id) => { if (x.at <= end && (!t || x.at < t.at)) { t = x; k = id; } });
                if (!t) break;
                timers.delete(k); now = Math.max(now, t.at); t.f();
            }
            now = end; await settle();
        },
        // Play: the link taken, and after how many seconds
        async play(url) {
            let got = null, at = 0; const t0 = now;
            S.resolve(url).then((l) => { got = l; at = now; }, (e) => { got = "error: " + e.message; at = now; });
            for (let i = 0; i < 200 && got === null; i++) await this.pass(100);
            this.took = Math.round((at - t0) / 1000);
            return got;
        },
        // watched for that long, then closed (js/osd.js tell)
        watch(url, pos, item) { S.libWatch({ url, item: item || { id: "t" } }, "progress", pos, 3000); S.libWatch({ url, item: item || { id: "t" } }, "stop", pos, 3000); },
        async list(url) { let r = null; S.versions(url).then((x) => { r = x; }); await this.pass(20000); return r; } };
}
const ep = (e, s) => "stremio:s1:series:" + encodeURIComponent("tt7000001:" + (s || 1) + ":" + e), film = "stremio:s1:movie:tt7000002";
const st = (name, title, url, extra) => ({ name, title, url: "http://cdn/" + url, behaviorHints: extra || {} });
const pad = (n) => ("0" + n).slice(-2);

(async () => {
    /* 1. The usual addon answers in 6 s this time, another one at once */
    let ad = { Fast: { ms: 200, list: (s, e) => [st("Fast 1080p", "Show S01E" + pad(e) + " 1080p WEB", "fast" + e)] },
               Usual: { ms: (e) => e === 1 ? 300 : 6000, list: (s, e) => [st("Usual 720p", "Show S01E" + pad(e) + " 720p", "usual" + e)] } };
    let a = screen(ad); let r = await a.list(ep(1)); a.S.choose(ep(1), r.playable.filter((x) => x.addon === "Usual")[0]);
    is("the source chosen for episode 1", await a.play(ep(1)), "http://cdn/usual1"); a.watch(ep(1), 1500);
    is("episode 2: the usual source, its addon slow to answer", await a.play(ep(2)), "http://cdn/usual2");
    is("  waited for it, not for ever", a.took >= 6 && a.took <= 9, true);
    ad.Usual.ms = 14000; is("episode 3: that addon takes 14 s: another source rather than waiting", await a.play(ep(3)), "http://cdn/fast3"); is("  after 9 s", a.took, 9);
    ad.Usual.ms = 2000; ad.Usual.dead = true; is("episode 4: that addon is down: not waited for", await a.play(ep(4)), "http://cdn/fast4"); is("  after 4 s at most", a.took <= 4, true);
    ad.Usual.dead = false; ad.Usual.ms = 300; await a.pass(700000); is("episode 5: back to the usual one", await a.play(ep(5)), "http://cdn/usual5");
    ad.Usual.list = () => []; ad.Usual.ms = 2000; is("episode 6: that addon has nothing: not waited for longer", await a.play(ep(6)), "http://cdn/fast6"); is("  after 4 s at most", a.took <= 4, true);

    /* 2. Coming back to an episode begun: the very same copy, though a better one has come since */
    let better = false;
    ad = { One: { list: (s, e) => (better ? [st("One 1080p", "Show S01E" + pad(e) + " 1080p WEB NEW 👤 90", "new" + e)] : []).concat([st("One 1080p", "Show S01E" + pad(e) + " 1080p BluRay GRP 👤 12", "grp" + e), st("One 1080p", "Show S01E" + pad(e) + " 1080p HDTV OTH", "oth" + e)]) } };
    a = screen(ad); r = await a.list(ep(1)); await a.play(ep(1)); a.watch(ep(1), 700); better = true;
    let b = screen(ad, a.disk); is("the same episode again, APL TV started again: the same copy", await b.play(ep(1)), "http://cdn/grp1");
    is("the next episode: the same release", await b.play(ep(2)), "http://cdn/grp2");
    is("the menu's tick is on the copy that plays", b.S.chosen(ep(2)), "http://cdn/grp2");
    // a movie too
    ad = { One: { list: () => (better ? [st("One 1080p", "Film 1080p WEB", "f-new")] : []).concat([st("One 1080p", "Film 1080p BluRay GRP 👤 " + (better ? 3 : 12), "f-grp")]) } };
    better = false; a = screen(ad); await a.play(film); a.watch(film, 900); better = true;
    b = screen(ad, a.disk); is("a movie begun: the same copy", await b.play(film), "http://cdn/f-grp");
    better = false; a = screen(ad); await a.play(film); a.watch(film, 4); better = true;
    b = screen(ad, a.disk); is("a movie left after 4 s (it did not suit): the best one again", await b.play(film), "http://cdn/f-new");
    // the files' own names (a debrid addon): the link changes each time
    let turn = 0; ad = { D: { list: (s, e) => { turn++; return [st("[RD+] D\n1080p", "x", "a" + e + "?k=" + turn, { filename: "Show.S01E" + pad(e) + ".1080p.AAA.mkv" }), st("[RD+] D\n1080p", "x", "b" + e + "?k=" + turn, { filename: "Show.S01E" + pad(e) + ".1080p.BBB.mkv" })]; } } };
    a = screen(ad); r = await a.list(ep(1)); a.S.choose(ep(1), r.playable[1]); await a.play(ep(1)); a.watch(ep(1), 700);
    b = screen(ad, a.disk); is("an addon whose links change: the same file", (await b.play(ep(1))).split("?")[0], "http://cdn/b1"); is("  and its next episode", (await b.play(ep(2))).split("?")[0], "http://cdn/b2");

    // a copy that never starts any more is let go; one resumed and left at once is not kept
    ad = { One: { list: () => (better ? [st("One 1080p", "Film 1080p WEB", "f-new")] : []).concat([st("One 1080p", "Film 1080p BluRay GRP", "f-grp")]) } };
    better = false; a = screen(ad); await a.play(film); a.watch(film, 900); better = true; b = screen(ad, a.disk); r = await b.list(film);
    is("the menu's tick, before Play: the copy Play will take", b.S.chosen(film), "http://cdn/f-grp");
    await b.play(film); b.S.failed(film); is("that copy did not start: the best one next time", await b.play(film), "http://cdn/f-new");
    a = screen(ad); await a.play(film); a.S.libWatch({ url: film, item: { id: "t" }, start: 700 }, "stop", 703, 3000);
    is("resumed at 11:40 and left 3 s later: nothing kept", a.disk.stremioCopies === undefined, true);
    a.S.libWatch({ url: film, item: { id: "t" }, start: 700 }, "progress", 711, 3000); is("  watched for 11 s: kept", /tt7000002/.test(a.disk.stremioCopies), true);
    a.S.forget(film); is("back to the playlist's version: forgotten", a.disk.stremioCopies, "{}");
    // 400 versions, all with the same name: quick enough for a TV
    ad = { Big: { list: (s, e) => Array.from({ length: 400 }, (x, i) => st("Big 1080p", "Show S01E" + pad(e) + " 1080p WEB x264 GROUP" + (i * 7 % 400) + " 👤 " + i, "big" + e + "-" + (i * 7 % 400))) } };
    a = screen(ad); r = await a.list(ep(1)); a.S.choose(ep(1), r.playable.filter((x) => /-123$/.test(x.link))[0]); await a.list(ep(2)); const t0 = process.hrtime.bigint();
    is("400 versions of the same name: the same group", await a.play(ep(2)), "http://cdn/big2-123"); const ms = Number(process.hrtime.bigint() - t0) / 1e6; is("  chosen in " + Math.round(ms) + " ms here", ms < 60, true);

    /* 3. A source chosen by hand in another language: kept for the next episode */
    ad = { L: { list: (s, e) => [st("L", "Show S01E" + pad(e) + " 1080p English 🇬🇧", "en" + e), st("L", "Show S01E" + pad(e) + " 1080p Dublado 🇧🇷", "pt" + e)] } };
    a = screen(ad, {}, { audioLang: "en" }); r = await a.list(ep(1)); a.S.choose(ep(1), r.playable.filter((x) => /pt1/.test(x.link))[0]);
    is("chosen by hand in Portuguese, the screen in English", await a.play(ep(1)), "http://cdn/pt1"); is("  the next episode in Portuguese too", await a.play(ep(2)), "http://cdn/pt2");
    // taken by itself: your languages first, as before
    ad = { L: { list: (s, e) => e === 1 ? [st("L 1080p", "Show 1080p Dublado 🇧🇷", "pt1")] : [st("L 1080p", "Show 1080p Dublado 🇧🇷", "pt" + e), st("M 1080p", "Show 1080p English 🇬🇧", "en" + e)] } };
    a = screen(ad, {}, { audioLang: "en" }); await a.play(ep(1)); is("taken by itself for want of better: your language as soon as there is one", await a.play(ep(2)), "http://cdn/en2");

    /* 4. Chosen while the other addons are still searching */
    ad = { Q: { ms: 200, list: (s, e) => [st("Q 720p", "Show S01E" + pad(e) + " 720p", "q" + e), st("Q 1080p", "Show S01E" + pad(e) + " 1080p", "qq" + e)] }, Slow: { ms: 5000, list: () => [] } };
    a = screen(ad); let part = null; a.S.versions(ep(1), (x) => { part = x; }); await a.pass(1000); a.S.choose(ep(1), part.playable.filter((x) => /\/q1/.test(x.link))[0]); await a.pass(9000);
    is("chosen before the last addon answered: kept for the next episode", await a.play(ep(2)), "http://cdn/q2");

    /* 5. Another version chosen for the series later: it counts for the episodes begun before too */
    ad = { One: { list: (s, e) => [st("One 1080p", "Show S01E" + pad(e) + " 1080p", "one" + e)] }, Two: { list: (s, e) => [st("Two 720p", "Show S01E" + pad(e) + " 720p", "two" + e)] } };
    a = screen(ad); await a.play(ep(1)); a.watch(ep(1), 700); r = await a.list(ep(2)); a.S.choose(ep(2), r.playable.filter((x) => x.addon === "Two")[0]); await a.play(ep(2)); a.watch(ep(2), 60);
    b = screen(ad, a.disk); is("episode 1 again, after another source was chosen on episode 2", await b.play(ep(1)), "http://cdn/two1");

    /* 6. What older versions kept still works */
    b = screen(ad, { stremioPicks: JSON.stringify({ tt7000001: { g: "", a: "Two", n: "Two 720p" } }) }); is("a source kept by 3.0.1", await b.play(ep(3)), "http://cdn/two3");
    const size = Object.keys(a.disk).reduce((t, k) => t + (/Picks|Copies/.test(k) ? a.disk[k].length : 0), 0); is("what is kept stays small (" + size + " characters for this series)", size < 700, true);
    console.log(fails ? "FAIL  " + fails + " of " + checks : "source: " + checks + " checks right"); process.exit(fails ? 1 : 0);
})();

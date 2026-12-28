// (3.0) Opinions (/v1/feel): votes, changes, what is said under 5 votes, limits, and what is kept. Run by local.mjs --test
// (the store in memory), and with the real SQL on any store that speaks D1.
export async function feelTest(worker, env, expect) {
    const id = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    const call = async (key, body, ip) => {
        const r = await worker.fetch(new Request("https://accounts/v1/feel/" + key, body ? { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, ip ? { "CF-Connecting-IP": ip } : {}), body: JSON.stringify(body) } : {}), env);
        return { status: r.status, j: await r.json().catch(() => null), h: r.headers };
    };
    const real = Date.now;
    let shift = 0, r;
    Date.now = () => real() + shift;
    try {
        const K = "s95396.2.3", me = id();
        r = await call(K);
        expect(r.status === 200 && JSON.stringify(r.j) === "{\"n\":0}" && /public, max-age=300/.test(r.h.get("cache-control")), "feel: no vote yet, an answer the screens may keep");
        r = await call(K, { v: me, e: "love", b: 1 });
        expect(r.status === 200 && r.j.n === 1 && !r.j.e && !r.j.b && r.h.get("cache-control") === "no-store", "feel: under 5 votes, their number and nothing else");
        for (const [e, b] of [["love", 1], ["wow", 2], ["sad", 1]]) await call(K, { v: id(), e, b });
        r = await call(K);
        expect(r.j.n === 4 && !r.j.e, "feel: 4 votes, still nothing else (and read again after a vote)");
        r = await call(K, { v: id(), e: "wow" });
        expect(r.j.n === 5 && r.j.e.love === 2 && r.j.e.wow === 2 && r.j.e.sad === 1 && !r.j.b, "feel: 5 votes, the feelings; 4 for somebody, not said yet");
        r = await call(K, { v: me, e: "sad", b: 2 });
        expect(r.j.n === 5 && r.j.e.love === 1 && r.j.e.sad === 2, "feel: a vote changed counts once");
        r = await call(K, { v: me, e: "sad", b: 2 });
        expect(r.j.n === 5 && r.j.e.sad === 2, "feel: the same one sent twice too");
        r = await call(K, { v: id(), e: "laugh", b: 2 });
        expect(r.j.n === 6 && JSON.stringify(r.j.b) === "[[2,3],[1,2]]", "feel: the best ones, the first first");
        r = await call(K, { v: me, e: "sad" });
        expect(r.j.b === undefined && r.j.e.sad === 2, "feel: the best one taken away");
        expect((await call("s95396.2.4")).j.n === 0 && (await call("m95396")).j.n === 0, "feel: another episode, or a film with the same number, has its own");
        const bad = [[K, { v: me, e: "hate" }], [K, { v: "short", e: "love" }], [K, { v: me, e: "love", b: "<b>" }], [K, { v: me, e: "love", b: -1 }], [K, { v: me, e: "love", b: 1.5 }], [K, { e: "love" }], [K, { v: "é".repeat(43), e: "love" }]];
        let refused = 0;
        for (const [k, b] of bad) if ((await call(k, b)).status === 400) refused++;
        for (const k of ["s95396", "s95396.2", "x12", "m0", "m12.1.1", "m1234567890", "s1.2.3.4", "m1%27"]) if ((await call(k)).status === 404) refused++;
        expect(refused === bad.length + 8, "feel: what is not a vote or a title is refused");
        expect((await worker.fetch(new Request("https://accounts/v1/feel/" + K, { method: "DELETE" }), env)).status === 405, "feel: nothing else than reading and voting");
        // the limits: a connection's votes an hour, its new voters a day for one title
        let ok = 0, slow = 0;
        for (let i = 0; i < 24; i++) { const x = await call("m603", { v: id(), e: "love" }, "203.0.113.77"); if (x.status === 200) ok++; else if (x.status === 429 && x.j.error === "slow") slow++; }
        expect(ok === 20 && slow === 4, "feel: 20 new voters a day a connection for one title");
        expect((await call("m603", { v: id(), e: "love" }, "203.0.113.78")).status === 200, "feel: another connection is not held back");
        for (let i = 0; i < 40; i++) await call("m" + (700 + i), { v: me, e: "wow" }, "203.0.113.77");
        expect((await call("m900", { v: me, e: "wow" }, "203.0.113.77")).status === 429, "feel: 60 votes an hour a connection");
        shift = 3601 * 1000;
        expect((await call("m900", { v: me, e: "wow" }, "203.0.113.77")).status === 200, "feel: an hour later it votes again");
        if (env.__store && env.__store._feels) {
            const kept = JSON.stringify([...env.__store._feels.values()]), mine = [...env.__store._feels.values()].filter((x) => x.e === "wow" && /^m7\d\d$/.test(x.k));
            expect(kept.indexOf(me) < 0 && mine.length > 30 && new Set(mine.map((x) => x.v)).size === mine.length, "feel: kept under a fingerprint of its own for each title, never the screen's number");
            expect([...env.__store._tries.keys()].every((k) => k.indexOf("203.0.113") < 0), "feel: no address kept");
            shift = 26 * 3600 * 1000;
            await env.__store.oldFeelTries(Date.now() - 86400000);
            expect(![...env.__store._tries.keys()].some((k) => k.indexOf("feel:") === 0), "feel: a day later the connections' fingerprints are gone");
        }
    } finally { Date.now = real; }
}

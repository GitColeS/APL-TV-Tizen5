// (2.5) Couch Cup, tried with accounts of its own: a league of three, predictions before and after the kickoff, the final
// scores from a stand-in for APL TV's data server, then without it. Run by local.mjs --test (the store in memory), and
// with the real SQL on any store that speaks D1.
//   env: the worker's (env.DATA_URL is asked through env.__fetch: put here); the clock is moved, not waited for.
export async function leagueTest(worker, env, expect) {
    const call = async (path, body, token, extra) => {
        const h = Object.assign({ "Content-Type": "application/json" }, token ? { Authorization: "Bearer " + token } : {}, extra || {});
        const r = await worker.fetch(new Request("https://accounts" + path, { method: "POST", headers: h, body: JSON.stringify(body || {}) }), env);
        return { status: r.status, j: await r.json() };
    };
    const real = Date.now, adminWas = env.ADMIN_KEY, fetchWas = env.__fetch;
    // from noon UTC, whatever the hour: late in the evening, a start said 5 h too late fell on the next day's board
    const NOON = 12 * 3600000 - real() % 86400000;
    let shift = NOON, up = true, asked = 0;
    Date.now = () => real() + shift;
    env.ADMIN_KEY = "league-admin";
    const board = {};                       // the scores source: "sport/league": [events]
    const ev = (id, start, state, a, b, name) => ({ id, date: new Date(start).toISOString(), status: { type: { state, name: name || (state === "post" ? "STATUS_FULL_TIME" : "") } },
        competitions: [{ competitors: [{ homeAway: "home", score: String(a), team: { displayName: "Paris Saint-Germain", shortDisplayName: "PSG" } }, { homeAway: "away", score: String(b), team: { displayName: "Marseille" } }] }] });
    env.__fetch = async (u) => {
        asked++;
        if (!up) throw new Error("down");
        const r = {};
        new URL(u).searchParams.get("q").split(",").forEach((k) => {
            const day = k.slice(k.lastIndexOf("/") + 1), l = board[k.slice(0, k.lastIndexOf("/"))];
            r[k] = l ? { events: l.filter((e) => new Date(Date.parse(e.date) - 5 * 3600000).toISOString().slice(0, 10).replace(/-/g, "") === day) } : null;
        });
        return new Response(JSON.stringify({ r }), { status: 200 });
    };
    try {
        const who = {};
        for (const n of ["ana", "ben", "cleo"]) {
            const r = await call("/v1/signup", { email: n + "@league.example", auth: "A".repeat(43), salt: "s".repeat(22), iter: 300000, wkey: "iv.key", rsalt: "r".repeat(22), rauth: "B".repeat(43), rwkey: "iv.key2", device: "Test" });
            const tok = r.j.token, f = (await call("/v1/friends/poll", { pid: "main", name: n[0].toUpperCase() + n.slice(1), color: "#30d158" }, tok)).j.me;
            who[n] = { tok, id: f.id, code: f.code };
        }
        const { ana, ben, cleo } = who, L = (w, what, b) => call("/v1/league/" + what, Object.assign({ pid: "main" }, b), w.tok);
        expect((await call("/v1/league/look", { pid: "main" })).status === 401, "league: signed out, 401");
        let r = await L(ana, "make", { title: "Sunday Sofa" });
        expect(r.status === 402 && r.j.error === "supporter", "league: made by a Supporter only");
        await call("/v1/admin/plan", { email: "ana@league.example", plan: "supporter", days: 30 }, null, { "X-Admin-Key": "league-admin" });
        r = await L(ana, "make", { title: "Sunday <b>Sofa</b>" });
        expect(r.status === 200 && /^[A-HJ-NP-Z2-9]{6}$/.test(r.j.league.code) && !/[<>]/.test(r.j.league.name) && r.j.league.owner, "league: made, a code of 6 signs, its name cleaned");
        const lid = r.j.league.id, code = r.j.league.code;
        expect((await L(ben, "join", { code: "ZZZZZZ" })).j.error === "no_league", "league: an unknown code");
        expect((await L(ben, "join", { code: code.slice(0, 3).toLowerCase() + " " + code.slice(3) })).status === 200, "league: Ben joins free with the code");
        expect((await L(cleo, "join", { id: lid })).status === 404, "league: not in by its id without an invitation");
        expect((await L(ana, "invite", { id: lid, to: [cleo.id] })).j.sent === 0, "league: Cleo is not a friend: no invitation");
        await call("/v1/friends/add", { pid: "main", code: cleo.code }, ana.tok);
        await call("/v1/friends/add", { pid: "main", code: ana.code }, cleo.tok);
        expect((await L(ana, "invite", { id: lid, to: [cleo.id] })).j.sent === 1, "league: a friend invited");
        r = await L(cleo, "look");
        expect(r.j.asked.length === 1 && r.j.asked[0].from === "Ana" && !r.j.leagues.length, "league: Cleo sees Ana's invitation");
        expect((await L(cleo, "join", { id: lid })).status === 200 && (await L(cleo, "look")).j.leagues[0].table.length === 3, "league: Cleo joins, three in the table");

        // the match: the kickoff is the source's, a screen's own is not believed
        const H = 3600000, kick = Date.now() + 2 * H, g1 = { id: "soccer:7001", b: "soccer/fra.1", start: kick, n: "A - B" };
        board["soccer/fra.1"] = [ev("7001", kick, "pre", 0, 0)];
        r = await L(ana, "pick", { game: Object.assign({}, g1, { start: kick + 5 * H }), a: 2, b: 1 });
        expect(r.status === 200 && Math.abs(r.j.start - kick) < 1000, "pick: taken, with the source's kickoff (not the later one the screen said)");
        expect((await L(ben, "pick", { game: g1, a: 3, b: 2 })).status === 200 && (await L(cleo, "pick", { game: g1, a: 1, b: 0 })).status === 200, "pick: Ben and Cleo too");
        expect((await L(cleo, "pick", { game: g1, a: 3, b: 0 })).status === 200, "pick: changed before the kickoff");
        expect((await L(ben, "pick", { game: g1, a: -1, b: 2 })).status === 400 && (await L(ben, "pick", { game: { id: "poker:1", b: "poker/x", start: kick }, a: 1, b: 2 })).status === 400, "pick: a wrong score, a wrong match, 400");
        r = await L(ben, "look", { ids: ["soccer:7001"] });
        let g = r.j.games["soccer:7001"];
        expect(g.me.a === 3 && g.n.length === 3 && g.picks.length === 0 && JSON.stringify(r.j.games).indexOf('"a":2,"b":1') < 0, "look: before the kickoff, who has predicted, never what");
        shift = NOON + 2 * H + 1000;
        r = await L(ben, "pick", { game: Object.assign({}, g1, { start: Date.now() + H }), a: 9, b: 9 });
        expect(r.status === 409 && r.j.error === "closed", "pick: after the kickoff, refused (409), whatever start the screen says");
        g = (await L(ben, "look", { ids: ["soccer:7001"] })).j.games["soccer:7001"];
        expect(g.picks.length === 3 && g.state === "open", "look: from the kickoff on, everyone's score");
        // one member says a wrong final score: nothing moves
        shift = NOON + 2 * H + 100 * 60000;
        board["soccer/fra.1"] = [ev("7001", kick, "in", 2, 1)];
        r = await L(ben, "look", { ids: ["soccer:7001"], saw: [{ id: "soccer:7001", a: 3, b: 2 }] });
        expect(r.j.games["soccer:7001"].state === "open" && r.j.leagues[0].table.every((x) => x.s === 0), "result: Ben alone says 3-2, not taken");
        shift += 10 * 60000;
        board["soccer/fra.1"] = [ev("7001", kick, "post", 2, 1)];
        r = await L(cleo, "look", { ids: ["soccer:7001"], all: true });
        const pt = (j, w, k) => j.leagues[0].table.filter((x) => x.id === w.id)[0][k || "s"];
        expect(r.j.games["soccer:7001"].state === "done" && r.j.games["soccer:7001"].a === 2, "result: the source's final score, 2-1");
        expect(pt(r.j, ana) === 3 && pt(r.j, ben) === 2 && pt(r.j, cleo) === 1 && pt(r.j, ana, "x") === 1, "points: exact 3, the winner and the difference 2, the winner 1");
        expect(r.j.mine.length === 1 && r.j.mine[0].name === "PSG - Marseille" && r.j.mine[0].pts === 1 && r.j.mine[0].ra === 2, "look: Cleo's last predictions, the match named by the source");
        const n0 = asked; await L(cleo, "look"); await L(ana, "look");
        expect(asked === n0, "result: a match settled is not asked again");

        // a match the source has not (365Scores'): one account is not enough, two profiles of one account neither, two accounts are
        const k2 = Date.now() + H, g2 = { id: "soccer:365-99", b: "soccer/s365:11", start: k2, n: "Lech - Legia" };
        for (const [w, a, b] of [[ana, 0, 0], [ben, 1, 1], [cleo, 2, 0]]) await L(w, "pick", { game: g2, a, b });
        shift += H + 100 * 60000;
        r = await L(ben, "look", { ids: ["soccer:365-99"], saw: [{ id: "soccer:365-99", a: 1, b: 1 }] });
        expect(r.j.games["soccer:365-99"].state === "open" && pt(r.j, ben) === 2, "result without the source: one member alone, not taken");
        await call("/v1/friends/poll", { pid: "p2", name: "Ben 2" }, ben.tok);
        await call("/v1/league/join", { pid: "p2", code }, ben.tok);
        r = await call("/v1/league/look", { pid: "p2", ids: ["soccer:365-99"], saw: [{ id: "soccer:365-99", a: 1, b: 1 }] }, ben.tok);
        expect(r.j.games["soccer:365-99"].state === "open", "result without the source: a second profile of the same account, not taken");
        r = await L(cleo, "look", { ids: ["soccer:365-99"], saw: [{ id: "soccer:365-99", a: 2, b: 2 }] });
        expect(r.j.games["soccer:365-99"].state === "open", "result without the source: two members who disagree, not taken");
        r = await L(ana, "look", { ids: ["soccer:365-99"], saw: [{ id: "soccer:365-99", a: 1, b: 1 }] });
        expect(r.j.games["soccer:365-99"].state === "done" && r.j.games["soccer:365-99"].b === 1 && pt(r.j, ben) === 5 && pt(r.j, ana) === 4 && pt(r.j, cleo) === 1, "result without the source: two accounts agree on 1-1: exact 3, a draw 1, wrong 0");

        // a match already played, said to be tomorrow's: the source has not that match that day
        board["soccer/fra.1"].push(ev("7002", Date.now() - 30 * H, "post", 4, 0));
        expect((await L(ben, "pick", { game: { id: "soccer:7002", b: "soccer/fra.1", start: Date.now() + 5 * H, n: "" }, a: 4, b: 0 })).status === 409, "pick: a match already played said to come later, refused");

        // the source down when the predictions come: the earliest kickoff said is kept, and the true one decides later
        up = false;
        const k3 = Date.now() + H, g3 = { id: "soccer:7003", b: "soccer/fra.1", start: k3 + 3 * H, n: "X - Y" };
        await L(ben, "pick", { game: g3, a: 1, b: 0 });
        await L(ana, "pick", { game: Object.assign({}, g3, { start: k3 }), a: 0, b: 1 });
        shift += H + 60000;
        expect((await L(ben, "pick", { game: g3, a: 2, b: 0 })).status === 409, "source down: closed at the earliest kickoff a screen said");
        up = true;
        board["soccer/fra.1"].push(ev("7003", k3, "post", 1, 0));
        shift += 2 * H;
        r = await L(ana, "look", { ids: ["soccer:7003"] });
        expect(r.j.games["soccer:7003"].state === "done" && pt(r.j, ben) === 8 && pt(r.j, ana) === 4, "source back: settled with its score");
        // a match put back by an hour at its kickoff: open again
        const k5 = Date.now() + H;
        board["soccer/fra.1"].push(ev("7005", k5, "pre", 0, 0));
        const g5 = { id: "soccer:7005", b: "soccer/fra.1", start: k5, n: "" };
        await L(ana, "pick", { game: g5, a: 1, b: 0 });
        shift += H + 90000;
        expect((await L(ben, "pick", { game: g5, a: 1, b: 0 })).status === 409, "a match at its kickoff: closed");
        board["soccer/fra.1"][board["soccer/fra.1"].length - 1] = ev("7005", k5 + H, "pre", 0, 0);
        shift += 90000;
        expect((await L(ben, "pick", { game: g5, a: 1, b: 0 })).status === 200, "a match put back by an hour: open again until its new kickoff");
        // a match called off: no points for anyone
        const k4 = Date.now() + H;
        board["soccer/fra.1"].push(ev("7004", k4, "pre", 0, 0));
        await L(ana, "pick", { game: { id: "soccer:7004", b: "soccer/fra.1", start: k4, n: "" }, a: 1, b: 0 });
        board["soccer/fra.1"][4] = ev("7004", k4, "post", 0, 0, "STATUS_POSTPONED");
        shift += 3 * H;
        r = await L(ana, "look", { ids: ["soccer:7004"] });
        expect(r.j.games["soccer:7004"].state === "void" && pt(r.j, ana) === 4, "a match called off: no points");
        // a new week: its table starts again, the season's goes on
        shift += 7 * 86400000;
        r = await L(ana, "look");
        expect(pt(r.j, ben, "w") === 0 && pt(r.j, ben) === 8, "a week later: the week's table at 0, the season's kept");

        expect((await L(ben, "leave", { id: lid, who: cleo.id })).status === 404, "league: only the one who made it takes someone out");
        expect((await L(ana, "leave", { id: lid, who: cleo.id })).status === 200 && (await L(ana, "look")).j.leagues[0].table.length === 3, "league: Ana takes Cleo out");
        await L(ana, "leave", { id: lid });
        r = await L(ben, "look");
        expect(r.j.leagues.length === 1 && r.j.leagues[0].owner && r.j.leagues[0].table.length === 2, "league: Ana leaves, the oldest member keeps it");
        await call("/v1/friends/forget", { pid: "main" }, ben.tok); await call("/v1/friends/forget", { pid: "p2" }, ben.tok);
        expect((await L(cleo, "join", { code })).status === 200 && (await L(cleo, "look")).j.leagues[0].table.length === 1, "league: a profile deleted leaves the league and its points");
        expect(JSON.stringify((await L(cleo, "look", { all: true })).j).indexOf("@") < 0, "league: never an address");
    } finally { Date.now = real; env.ADMIN_KEY = adminWas; env.__fetch = fetchWas; }
}

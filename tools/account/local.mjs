// APL TV's account server (worker.js) on this PC, its D1 database replaced by memory.
//   node local.mjs --test      every step a device takes, with the real cryptography (Node's WebCrypto)
//   node local.mjs [port]      a test server on http://127.0.0.1:8789 for a development build of APL TV
//                              (localStorage apltv.accountServer); its data lives as long as it runs
//   Supporter (2.0): the status is signed with %APPDATA%\APL-Account\plan-signing-key.pem when it is there (the
//   apps trust only that key: tools/plan-key.js), and a plan is given by hand with the X-Admin-Key "local-admin".
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const here = path.dirname(fileURLToPath(import.meta.url));
const test = process.argv[2] === "--test", port = Number(process.argv[2]) || 8789;
const copy = path.join(os.tmpdir(), "apl-tv-account-worker.mjs");
fs.copyFileSync(path.join(here, "worker.js"), copy);
const mod = await import(pathToFileURL(copy).href + "?" + Date.now()), worker = mod.default;

/* the store, in memory (the same calls as d1() in worker.js) */
function memory() {
    const users = new Map(), sessions = new Map(), blobs = new Map(), links = new Map(), tries = new Map(), tickets = new Map(), parties = new Map(), moves = new Map(), plans = new Map(), billing = new Map();
    const fasks = new Map();      // (2.5)
    const restarts = new Map();   // (2.5.9)
    const says = [], cards = new Map(), flinks = new Map(), invites = new Map(), fticks = new Map(), memo = new Map();      // (2.3) (2.6)
    const feels = new Map();      // (3.0)
    let sayId = 0;
    const lg = leagues(cards);                 // (2.5) Couch Cup
    const find = (m, f) => { for (const v of m.values()) if (f(v)) return v; return null; };
    const pep = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
    return {
        ready: async () => {},
        pepper: async () => pep,
        _users: users, _tries: tries,
        userByEmail: async (e) => find(users, (u) => u.email === e),
        userById: async (id) => users.get(id) || null,
        addUser: async (u) => { if (find(users, (x) => x.email === u.email)) throw new Error("UNIQUE"); users.set(u.id, Object.assign({}, u)); },
        setPassword: async (id, p) => Object.assign(users.get(id), p),
        delUser: async (id) => {
            for (const [k, a] of fasks) if (a.user === id) fasks.delete(k);
            users.delete(id); for (const [k, s] of sessions) if (s.user === id) sessions.delete(k); blobs.delete(id); plans.delete(id);
            for (const c of [...cards.values()]) if (c.user === id) {        // (2.3) its profiles' cards and all that goes with them
                for (const [k, l] of flinks) if (l.a === c.id || l.b === c.id) flinks.delete(k);
                for (const [k, v] of invites) if (v.src === c.id || v.dst === c.id) invites.delete(k);
                for (const [k, t] of fticks) if (t.card === c.id) fticks.delete(k);
                lg.gone(c.id);
                cards.delete(c.id);
            }
        },
        addSession: async (s) => sessions.set(s.id, Object.assign({}, s)),
        sessionByHash: async (h) => find(sessions, (s) => s.hash === h),
        seen: async (id, t) => { const s = sessions.get(id); if (s) s.seen = t; },
        sessions: async (u) => [...sessions.values()].filter((s) => s.user === u).map((s) => ({ id: s.id, device: s.device, created: s.created, seen: s.seen })),
        delSession: async (id, u) => { const s = sessions.get(id); if (s && s.user === u) sessions.delete(id); },
        delOtherSessions: async (u, keep) => { for (const [k, s] of sessions) if (s.user === u && k !== keep) sessions.delete(k); },
        blob: async (u) => blobs.get(u) || null,
        putBlob: async (u, base, data, t) => {
            const b = blobs.get(u);
            if (!base) { if (b) return 0; blobs.set(u, { version: 1, data, updated: t }); return 1; }
            if (!b || b.version !== base) return 0;
            blobs.set(u, { version: base + 1, data, updated: t }); return base + 1;
        },
        addLink: async (l) => { if (find(links, (x) => x.code === l.code)) throw new Error("UNIQUE"); links.set(l.id, Object.assign({ user: null }, l)); },
        link: async (id) => links.get(id) || null,
        linkByCode: async (c) => find(links, (l) => l.code === c),
        approveLink: async (id, u, token, box) => { const l = links.get(id); if (l && !l.user) Object.assign(l, { user: u, token, box }); },
        delLink: async (id) => links.delete(id),
        oldLinks: async (t) => { for (const [k, l] of links) if (l.created < t) links.delete(k); },
        tries: async (k) => tries.get(k) || null,
        setTries: async (k, n, t) => tries.set(k, { n, t }),
        delTries: async (k) => tries.delete(k),
        addTicket: async (id, u, t) => tickets.set(id, { id, user: u, created: t }),
        addRestart: async (id, u, t) => { for (const [k, r] of restarts) if (r.user === u) restarts.delete(k); restarts.set(id, { id, user: u, created: t }); },
        restart: async (id, t) => { const r = restarts.get(id); return r && r.created > t - 3 * 86400000 ? r : null; },
        startOver: async (id, tk, u) => {
            if (!restarts.delete(tk)) return false;
            Object.assign(users.get(id), u); blobs.delete(id);
            for (const [k, s] of sessions) if (s.user === id) sessions.delete(k);
            for (const [k, x] of tickets) if (x.user === id) tickets.delete(k);
            return true;
        },
        _restarts: restarts,
        takeTicket: async (id) => { const t = tickets.get(id) || null; tickets.delete(id); return t; },
        party: async (c) => (parties.has(c) ? Object.assign({}, parties.get(c)) : null),      // a copy, as D1 gives
        addParty: async (c, data, t) => { if (parties.has(c)) throw new Error("UNIQUE"); parties.set(c, { code: c, data, rev: 1, updated: t }); },
        putParty: async (c, data, t, bump) => { const x = parties.get(c); if (x) Object.assign(x, { data, updated: t, rev: x.rev + (bump ? 1 : 0) }); },
        delParty: async (c) => parties.delete(c),
        oldParties: async (t) => { for (const [k, x] of parties) if (x.updated < t) parties.delete(k); },
        move: async (id) => (moves.has(id) ? Object.assign({}, moves.get(id)) : null),
        addMove: async (id, data, t) => { if (moves.has(id)) throw new Error("UNIQUE"); moves.set(id, { id, data, created: t }); },
        delMove: async (id) => moves.delete(id),
        oldMoves: async (t) => { for (const [k, x] of moves) if (x.created < t) moves.delete(k); },
        plan: async (u) => (plans.has(u) ? Object.assign({}, plans.get(u)) : null),
        setPlan: async (u, x) => { plans.set(u, Object.assign({}, x)); },
        // aplsuite-pay's side (users.plan and billing), written by the tests as that Worker would
        _billing: billing,
        paid: async (u) => { const us = users.get(u); if (!us) return null; const b = billing.get(u); return { plan: us.plan, until: b ? b.until : null, kind: b ? b.kind : null }; },
        // (2.3) Watch Together's reactions and messages
        addSay: async (s) => { says.push(Object.assign({ id: ++sayId }, s)); },
        says: async (c, since) => says.filter((x) => x.code === c && x.id > since).slice(0, 20).map((x) => Object.assign({}, x)),
        lastSay: async (c) => says.reduce((m, x) => (x.code === c && x.id > m ? x.id : m), 0),
        sayCount: async (c, src, t) => { const l = says.filter((x) => x.code === c && x.t > t); return { n: l.length, mine: l.filter((x) => x.src === src).length }; },
        oldSays: async (t) => { for (let i = says.length - 1; i >= 0; i--) if (says[i].t < t) says.splice(i, 1); },
        // (2.3) friends
        _cards: cards, _links: flinks, _invites: invites,
        card: async (u, pid) => { const c = find(cards, (x) => x.user === u && x.pid === pid); return c ? Object.assign({}, c) : null; },
        cardById: async (id) => (cards.has(id) ? Object.assign({}, cards.get(id)) : null),
        cardByCode: async (code) => { const c = find(cards, (x) => x.code === code); return c ? Object.assign({}, c) : null; },
        addCard: async (c) => { if (find(cards, (x) => x.code === c.code || (x.user === c.user && x.pid === c.pid))) throw new Error("UNIQUE"); cards.set(c.id, Object.assign({}, c, { share: 0, watching: null })); },
        putCard: async (id, f) => { const c = cards.get(id); if (c) Object.assign(c, { name: f.name, color: f.color, share: f.share, watching: f.watching, seen: f.seen }); },
        delCard: async (id) => {
            for (const [k, l] of flinks) if (l.a === id || l.b === id) flinks.delete(k);
            for (const [k, v] of invites) if (v.src === id || v.dst === id) invites.delete(k);
            for (const [k, t] of fticks) if (t.card === id) fticks.delete(k);
            lg.gone(id);
            cards.delete(id);
        },
        fLink: async (a, b) => { const l = flinks.get(a + "|" + b) || flinks.get(b + "|" + a); return l ? Object.assign({}, l) : null; },
        addFLink: async (a, b, t) => { if (flinks.has(a + "|" + b)) throw new Error("UNIQUE"); flinks.set(a + "|" + b, { a, b, state: "asked", created: t }); },
        befriend: async (a, b, t) => { const l = flinks.get(a + "|" + b); if (l) Object.assign(l, { state: "friends", created: t }); },
        delFLink: async (a, b) => {
            flinks.delete(a + "|" + b); flinks.delete(b + "|" + a);
            for (const [k, v] of invites) if ((v.src === a && v.dst === b) || (v.src === b && v.dst === a)) invites.delete(k);
        },
        fCount: async (id) => [...flinks.values()].filter((l) => l.a === id || l.b === id).length,
        friends: async (id) => [...flinks.values()].filter((l) => (l.a === id || l.b === id) && l.state === "friends").map((l) => cards.get(l.a === id ? l.b : l.a)).filter(Boolean)
            .map((c) => ({ id: c.id, name: c.name, color: c.color, share: c.share, watching: c.watching, seen: c.seen })),
        asked: async (id) => [...flinks.values()].filter((l) => l.b === id && l.state === "asked").sort((x, y) => y.created - x.created).map((l) => Object.assign({ created: l.created }, cards.get(l.a))),
        sent: async (id) => [...flinks.values()].filter((l) => l.a === id && l.state === "asked").sort((x, y) => y.created - x.created).map((l) => Object.assign({ created: l.created }, cards.get(l.b))),
        addInvite: async (v) => { invites.set(v.id, Object.assign({ state: "sent", updated: v.created }, v)); },
        invitesTo: async (id, since) => [...invites.values()].filter((v) => v.dst === id && v.created > since && v.state === "sent").sort((x, y) => y.created - x.created).slice(0, 10)
            .map((v) => { const c = cards.get(v.src); return { id: v.id, data: v.data, created: v.created, fid: c.id, name: c.name, color: c.color }; }),
        invitesFrom: async (id, since) => [...invites.values()].filter((v) => v.src === id && v.created > since).sort((x, y) => y.created - x.created).slice(0, 30)
            .map((v) => { const c = cards.get(v.dst); return { id: v.id, data: v.data, state: v.state, created: v.created, updated: v.updated, fid: c.id, name: c.name, color: c.color }; }),
        answerInvite: async (id, dst, state, t) => { const v = invites.get(id); if (v && v.dst === dst && v.state === "sent") Object.assign(v, { state, updated: t }); },
        oldInvites: async (t) => { for (const [k, v] of invites) if (v.created < t) invites.delete(k); },
        // (2.5) Family Mode
        _asks: fasks,
        addAsk: async (a) => { if (fasks.has(a.id) || find(fasks, (x) => x.code === a.code)) throw new Error("UNIQUE"); fasks.set(a.id, Object.assign({ state: "asked", m: null }, a)); },
        ask: async (id, u) => { const a = fasks.get(id); return a && a.user === u ? Object.assign({}, a) : null; },
        askByCode: async (c) => { const a = find(fasks, (x) => x.code === c); return a ? Object.assign({}, a) : null; },
        asks: async (u, t) => [...fasks.values()].filter((a) => a.user === u && a.created > t && a.state === "asked").sort((x, y) => y.created - x.created).slice(0, 5).map((a) => ({ id: a.id, box: a.box, created: a.created })),
        answerAsk: async (id, state, m) => { const a = fasks.get(id); if (!a || a.state !== "asked") return 0; Object.assign(a, { state, m }); return 1; },
        oldAsks: async (t) => { for (const [k, a] of fasks) if (a.created < t) fasks.delete(k); },
        addFTicket: async (id, card, t) => { fticks.set(id, { id, card, created: t }); },
        fTicket: async (id) => (fticks.has(id) ? Object.assign({}, fticks.get(id)) : null),
        oldFTickets: async (t) => { for (const [k, x] of fticks) if (x.created < t) fticks.delete(k); },
        // (2.6) counts and the words already translated
        _memo: memo,
        bump: async (k, win, now) => { const r = tries.get(k), on = r && r.t > now - win; const n = on ? r.n + 1 : 1; tries.set(k, { n, t: on ? r.t : now }); return n; },
        wordMemo: async (k) => (memo.has(k) ? { v: memo.get(k).v } : null),
        keepWord: async (k, v, t) => { memo.set(k, { v, t }); },
        oldWords: async (t) => { for (const [k, x] of memo) if (x.t < t) memo.delete(k); },
        league: lg,
        // (3.0) Opinions
        _feels: feels,
        feels: async (k) => { const n = new Map(); for (const x of feels.values()) if (x.k === k) for (const w of ["e:" + x.e].concat(x.b ? ["b:" + x.b] : [])) n.set(w, (n.get(w) || 0) + 1); return [...n].map(([w, c]) => ({ w, n: c })); },
        felt: async (k, v) => { const x = feels.get(k + "|" + v); return x ? { e: x.e, b: x.b } : null; },
        feel: async (k, v, e, b, t) => { feels.set(k + "|" + v, { k, v, e, b, t }); },
        oldFeelTries: async (t) => { for (const [k, x] of tries) if (k.indexOf("feel:") === 0 && x.t < t) tries.delete(k); }
    };
}
/* (2.5) Couch Cup, in memory (the same calls as leagueStore in worker.js) */
function leagues(cards) {
    const ls = new Map(), ms = new Map(), gs = new Map(), ps = new Map(), sw = new Map(), pt = new Map(), copy = (x) => Object.assign({}, x);
    const inn = (l, c) => { const m = ms.get(l + "|" + c); return !!m && m.state === "in"; };
    const pts = (p, a, b) => (p.a === a && p.b === b ? 3 : a !== b && p.a - p.b === a - b ? 2 : Math.sign(p.a - p.b) === Math.sign(a - b) ? 1 : 0);
    const drop = (m, f) => { for (const [k, v] of m) if (f(v)) m.delete(k); };
    return {
        _games: gs, _picks: ps, _points: pt, _leagues: ls,
        gone: (card) => [ms, ps, pt].forEach((m) => drop(m, (v) => v.card === card)),
        of: async (card) => [...ms.values()].filter((m) => m.card === card && ls.has(m.league)).sort((x, y) => x.created - y.created).map((m) => Object.assign(copy(ls.get(m.league)), { state: m.state, src: m.src, joined: m.created })),
        byId: async (id) => (ls.has(id) ? copy(ls.get(id)) : null),
        byCode: async (c) => { for (const l of ls.values()) if (l.code === c) return copy(l); return null; },
        made: async (u) => [...ls.values()].filter((l) => l.user === u).length,
        add: async (l) => { if ([...ls.values()].some((x) => x.code === l.code)) throw new Error("UNIQUE"); ls.set(l.id, Object.assign({ seen: l.created }, l)); },
        own: async (id, card) => { ls.get(id).owner = card; },
        seen: async (id, t) => { ls.get(id).seen = t; },
        del: async (id) => { [ms, pt, sw].forEach((m) => drop(m, (v) => v.league === id)); ls.delete(id); },
        people: async (id) => [...ms.values()].filter((m) => m.league === id && m.state === "in" && cards.has(m.card)).sort((x, y) => x.created - y.created).map((m) => { const c = cards.get(m.card); return { id: c.id, name: c.name, color: c.color, joined: m.created }; }),
        member: async (id, card) => ms.get(id + "|" + card) || null,
        put: async (id, card, state, src, t) => { const m = ms.get(id + "|" + card); ms.set(id + "|" + card, { league: id, card, state, src: m ? m.src : src, created: t }); },
        out: async (id, card) => { ms.delete(id + "|" + card); drop(pt, (v) => v.league === id && v.card === card); },
        sums: async (id, week, season) => { const o = {}; for (const v of pt.values()) if (v.league === id && v.start >= season) { const x = o[v.card] = o[v.card] || { card: v.card, w: 0, s: 0, x: 0 }; if (v.start >= week) x.w += v.pts; x.s += v.pts; if (v.pts === 3) x.x++; } return Object.values(o); },
        games: async (ids) => ids.filter((i) => gs.has(i)).map((i) => copy(gs.get(i))),
        putGame: async (g) => { gs.set(g.id, { id: g.id, board: g.board, name: g.name, start: g.start, sure: g.sure, state: g.state, a: g.a, b: g.b, asked: g.asked }); },
        due: async (now) => [...gs.values()].filter((g) => g.state === "open" && g.start < now - 95 * 60000 && g.asked < now - (now - g.start) / 60).sort((x, y) => x.asked - y.asked).slice(0, 40).map(copy),
        pick: async (card, game, a, b, at, start) => { ps.set(card + "|" + game, { card, game, a, b, at, start }); },
        picks: async (card, ids) => [...ps.values()].filter((p) => ids.includes(p.game) && [...ls.keys()].some((l) => inn(l, card) && inn(l, p.card))).map(copy),
        mine: async (card) => [...ps.values()].filter((p) => p.card === card && gs.has(p.game)).map((p) => { const g = gs.get(p.game), l = [...pt.values()].filter((v) => v.card === card && v.game === p.game).map((v) => v.pts); return { id: p.game, a: p.a, b: p.b, name: g.name, start: g.start, state: g.state, ra: g.a, rb: g.b, pts: l.length ? Math.max(...l) : null }; }).sort((x, y) => y.start - x.start).slice(0, 30),
        award: async (g, a, b, league) => { for (const p of ps.values()) if (p.game === g.id && p.at < g.start) for (const m of ms.values()) if (m.card === p.card && m.state === "in" && m.created < g.start && (!league || m.league === league)) pt.set(m.league + "|" + p.card + "|" + g.id, { league: m.league, card: p.card, game: g.id, start: g.start, pts: pts(p, a, b) }); },
        saw: async (league, game, user, a, b, at) => { sw.set(league + "|" + game + "|" + user, { league, game, user, a, b, at }); },
        seenScores: async (card, ids) => [...sw.values()].filter((s) => ids.includes(s.game) && inn(s.league, card)).map(copy),
        old: async (t) => { [pt, ps, gs].forEach((m) => drop(m, (v) => v.start < t)); drop(sw, (v) => v.at < t); }
    };
}
const env = { __store: memory(), TRAKT_ID: process.env.TRAKT_ID || "", DATA_URL: process.env.DATA_URL || "" };
// TRAKT_ID: a test of the Trakt link (a stand-in for Trakt); DATA_URL: (2.5) Couch Cup's scores source (tools/data/local.mjs)

/* (2.3) the phone as a remote: Cloudflare's Durable Objects and WebSockets, as worker.js uses them (its class Remote).
   A socket's two ends: the Durable Object holds "server", "client" is the screen's (a real one on the network, below,
   or the tests' own). */
// (2.5) what the server end says before the screen's end is linked waits for it, as Cloudflare keeps it (a room's slots)
function Sock() { this.readyState = 1; this.peer = null; this.att = null; this.onsend = null; this.onclose = null; this.ctx = null; this.early = []; this.bye = null; }
Sock.prototype.send = function (t) { if (this.readyState !== 1) throw new Error("closed"); if (this.onsend) this.onsend(String(t)); else this.early.push(String(t)); };
Sock.prototype.close = function (code, why) { if (this.readyState !== 1) return; this.readyState = 3; if (this.onclose) this.onclose(code || 1000, why || ""); else this.bye = [code || 1000, why || ""]; };
Sock.prototype.serializeAttachment = function (a) { this.att = JSON.stringify(a); };
Sock.prototype.deserializeAttachment = function () { return this.att ? JSON.parse(this.att) : null; };
globalThis.WebSocketPair = function () { const c = new Sock(), s = new Sock(); c.peer = s; s.peer = c; this[0] = c; this[1] = s; };
globalThis.WebSocketRequestResponsePair = function (q, a) { this.request = q; this.response = a; };
const remotes = new Map();
/* (2.5) a Durable Object's own storage (a room's slots), and its alarm */
function kept() {
    const m = new Map(), copy = (v) => (typeof v === "string" ? v : JSON.parse(JSON.stringify(v)));
    let bell = null;
    const st = {
        _m: m, _ring: null,
        get: async (k) => (m.has(k) ? copy(m.get(k)) : undefined),
        put: async (k, v) => { m.set(k, copy(v)); },
        delete: async (k) => { let n = 0; for (const x of [].concat(k)) if (m.delete(x)) n++; return Array.isArray(k) ? n : n > 0; },
        list: async () => new Map([...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [k, copy(v)])),
        deleteAll: async () => { m.clear(); },
        setAlarm: async (t) => { clearTimeout(bell); bell = setTimeout(() => st._ring(), Math.min(2147483000, Math.max(0, t - Date.now()))); if (bell.unref) bell.unref(); },
        deleteAlarm: async () => { clearTimeout(bell); }
    };
    return st;
}
env.REMOTE = { idFromName: (n) => String(n), get: (id) => ({ fetch: async (r) => {
    let o = remotes.get(id);
    if (!o) {
        const socks = [], ctx = {
            auto: null,
            acceptWebSocket: (ws, tags) => { ws.ctx = ctx; socks.push({ ws, tags: tags || [] }); },
            getWebSockets: (tag) => socks.filter((x) => x.ws.readyState === 1 && (!tag || x.tags.indexOf(tag) >= 0)).map((x) => x.ws),
            setWebSocketAutoResponse: (pair) => { ctx.auto = pair; },
            storage: kept()
        };
        o = { ctx, obj: new mod.Remote(ctx, env) };
        ctx.storage._ring = () => o.obj.alarm();
        ctx.obj = o.obj;
        remotes.set(id, o);
    }
    return o.obj.fetch(r instanceof Request ? r : new Request(r));
} }) };
env.__upgrade = (client) => { const r = new Response(null, { status: 200 }); r.webSocket = client; return r; };
// NO_REMOTE=1 node local.mjs: a server as before 2.3 (no Durable Object), to see the apps hide the Remote
if (process.env.NO_REMOTE) delete env.REMOTE;
// the screen's end: what it says goes to the Durable Object (a "ping" answered at once, as Cloudflare does); its server
// end closed by the object closes the screen's
function said(client, text) {
    const s = client.peer, ctx = s && s.ctx;
    if (!ctx || s.readyState !== 1) return;
    if (ctx.auto && text === ctx.auto.request) { if (client.onsend) client.onsend(ctx.auto.response); return; }
    return ctx.obj.webSocketMessage(s, text);
}
function gone(client, code) {
    const s = client.peer;
    client.readyState = 3;
    if (!s || s.readyState !== 1) return;
    s.readyState = 3;
    return s.ctx.obj.webSocketClose(s, code || 1006, "", false);
}
function linked(client) { const s = client.peer; s.onsend = (t) => { if (client.onsend) client.onsend(t); }; s.onclose = (code, why) => { client.readyState = 3; if (client.onclose) client.onclose(code, why); };
    s.early.splice(0).forEach((t) => s.onsend(t));
    if (s.bye) s.onclose(s.bye[0], s.bye[1]);
}
/* (2.6) Cloudflare's model (js/ask.js, js/learn.js), pretended: it answers from recorded examples. ASK_ANSWERS=<a JSON file>
   { "sentence": what the model wrote (an object, or its text), "word|line": { t, b } }; a few of its own without it.
   NO_AI=1: a server without the model. env.__asked: what it was sent, for the tests. */
const DAY = 86400000, recorded = Object.assign({
    "un film de casse des années 90 que je n'ai pas vu": { do: "find", kind: "movies", themes: ["heist"], from: 1990, to: 1999, seen: "no" },
    "write bigger": { do: "set", set: "textSize", val: "up" },
    "tell me a joke": { do: "none" },
    "bank|He sat on the bank of the river.": { t: "la berge", b: "bank" }
}, process.env.ASK_ANSWERS ? JSON.parse(fs.readFileSync(process.env.ASK_ANSWERS, "utf8")) : {});
env.__asked = [];
if (!process.env.NO_AI) env.__ai = { run: async (model, input) => {
    env.__asked.push({ model, input });
    if (input.text) return { translated_text: "(" + input.target_lang + ") " + input.text };
    const u = JSON.parse(input.messages[1].content), a = recorded[u.sentence !== undefined ? u.sentence : u.word + "|" + u.line];
    if (a && a.__throw) throw new Error(a.__throw);
    const out = a === undefined ? (u.sentence !== undefined ? { do: "none" } : { t: u.word.toUpperCase(), b: u.word }) : a;
    return { choices: [{ message: { content: typeof out === "string" ? out : JSON.stringify(out) } }] };
} };

/* Supporter: the tests sign with a key of their own; the test server with this PC's key when it has one */
let planPub = null;
if (test) {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    env.PLAN_KEY = Buffer.from(await crypto.subtle.exportKey("pkcs8", kp.privateKey)).toString("base64");
    planPub = kp.publicKey;
    env.ADMIN_KEY = "test-admin";
} else {
    const f = path.join(process.env.APPDATA || os.homedir(), "APL-Account", "plan-key-for-cloudflare.txt");
    if (fs.existsSync(f)) env.PLAN_KEY = fs.readFileSync(f, "utf8").trim();
    env.ADMIN_KEY = "local-admin";
}
const call = async (method, p, body, token, extra) => {
    const h = Object.assign({ "Content-Type": "application/json" }, extra || {});
    if (token) h.Authorization = "Bearer " + token;
    const r = await worker.fetch(new Request("https://accounts" + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), env);
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch (e) { j = t; }
    return { status: r.status, j };
};

if (test) {
    /* the device's side: the same cryptography as app/js/account.js */
    const te = new TextEncoder(), S = crypto.subtle;
    const b64u = (a) => Buffer.from(new Uint8Array(a)).toString("base64url"), unb64u = (s) => new Uint8Array(Buffer.from(s, "base64url"));
    const rand = (n) => b64u(crypto.getRandomValues(new Uint8Array(n)));
    async function derive(secret, salt, iter) {
        const k = await S.importKey("raw", te.encode(secret), "PBKDF2", false, ["deriveBits"]);
        const bits = new Uint8Array(await S.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: te.encode("apl-tv:" + salt), iterations: iter }, k, 512));
        return { auth: b64u(bits.slice(0, 32)), kek: await S.importKey("raw", bits.slice(32), "AES-GCM", false, ["encrypt", "decrypt"]) };
    }
    const seal = async (key, bytes) => { const iv = crypto.getRandomValues(new Uint8Array(12)); return b64u(iv) + "." + b64u(await S.encrypt({ name: "AES-GCM", iv }, key, bytes)); };
    const open = async (key, w) => { const [iv, ct] = w.split("."); return new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: unb64u(iv) }, key, unb64u(ct))); };
    let ok = true;
    const expect = (c, what) => { console.log((c ? "OK   " : "FAIL ") + what); if (!c) ok = false; };
    const ITER = 100000, email = "Someone@Example.com", pw = "correct horse battery";

    // sign up: the data key made here, kept twice (password, recovery code)
    const salt = rand(16), d = await derive(pw, salt, ITER), dataKeyBytes = crypto.getRandomValues(new Uint8Array(32));
    const recCode = "ABCD-EFGH-JKLM-NPQR", rsalt = rand(16), rd = await derive(recCode, rsalt, ITER);
    let r = await call("POST", "/v1/signup", { email, auth: d.auth, salt, iter: ITER, wkey: await seal(d.kek, dataKeyBytes), rsalt, rauth: rd.auth, rwkey: await seal(rd.kek, dataKeyBytes), device: "Samsung TV" });
    expect(r.status === 200 && r.j.token && r.j.user.id && r.j.user.email === undefined, "sign up (" + r.status + "), no address in the answer");
    expect([...env.__store._users.values()].every((u) => /^h:/.test(u.email) && u.email.indexOf("example") < 0), "the database keeps the address's fingerprint, never the address");
    const tokA = r.j.token;
    r = await call("POST", "/v1/signup", { email, auth: d.auth, salt, iter: ITER, wkey: "a.b", rsalt, rauth: rd.auth, rwkey: "a.b" });
    expect(r.status === 409, "the same address twice: 409");

    // prelogin: the salt; an unknown address: a steady fake
    r = await call("POST", "/v1/prelogin", { email: "someone@example.com" });
    expect(r.j.salt === salt && r.j.iter === ITER, "prelogin gives the salt");
    const f1 = await call("POST", "/v1/prelogin", { email: "nobody@example.com" }), f2 = await call("POST", "/v1/prelogin", { email: "nobody@example.com" });
    expect(f1.status === 200 && f1.j.salt === f2.j.salt && f1.j.salt !== salt, "an unknown address: the same fake salt each time");

    // log in on a second device: the data key opened there
    r = await call("POST", "/v1/login", { email, auth: (await derive(pw, salt, ITER)).auth, device: "Android phone" });
    expect(r.status === 200 && r.j.wkey, "log in");
    const tokB = r.j.token, keyB = await open(d.kek, r.j.wkey);
    expect(Buffer.from(keyB).equals(Buffer.from(dataKeyBytes)), "the second device opens the same data key");
    r = await call("POST", "/v1/login", { email, auth: (await derive("wrong", salt, ITER)).auth });
    expect(r.status === 401, "a wrong password: 401");

    // sync: what the server stores is unreadable; two devices writing at once: the second is told
    const dk = await S.importKey("raw", dataKeyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
    const state = { favs: ["tf1", "m6"], resume: { "m:1": 1234 }, playlists: [{ server: "http://prov.example:8080", user: "john", pass: "secret123" }] };
    const blob = await seal(dk, te.encode(JSON.stringify(state)));
    r = await call("PUT", "/v1/sync", { base: 0, data: blob }, tokA);
    expect(r.status === 200 && r.j.version === 1, "first sync: version 1");
    const stored = (await env.__store.blob([...env.__store._users.values()][0].id)).data;
    expect(!/secret123|john|tf1/.test(stored), "the server holds no readable data");
    r = await call("GET", "/v1/sync", null, tokB);
    const back = JSON.parse(new TextDecoder().decode(await open(dk, r.j.data)));
    expect(r.j.version === 1 && back.playlists[0].pass === "secret123", "the other device reads it back");
    r = await call("PUT", "/v1/sync", { base: 1, data: blob }, tokB);
    expect(r.status === 200 && r.j.version === 2, "device B writes version 2");
    r = await call("PUT", "/v1/sync", { base: 1, data: blob }, tokA);
    expect(r.status === 409 && r.j.version === 2, "device A on an old version: 409 (it merges and tries again)");
    r = await call("GET", "/v1/sync", null, "x".repeat(43));
    expect(r.status === 401, "no token: 401");

    // devices
    r = await call("GET", "/v1/me", null, tokA);
    expect(r.status === 200 && r.j.devices.length === 2 && r.j.devices.some((x) => x.me), "the screens signed in: " + r.j.devices.map((x) => x.device).join(", "));

    // a TV signed in from the phone: its one-time key, the code, the phone approves, the TV opens the data key
    const tvPair = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
    const pubJwk = await S.exportKey("jwk", tvPair.publicKey);
    r = await call("POST", "/v1/link/start", { pub: JSON.stringify({ kty: pubJwk.kty, crv: pubJwk.crv, x: pubJwk.x, y: pubJwk.y }), device: "LG TV" });
    expect(r.status === 200 && /^[A-Z2-9]{6}$/.test(r.j.code), "the TV gets a code: " + r.j.code);
    const link = r.j;
    r = await call("GET", "/v1/link/" + link.id);
    expect(r.j.status === "waiting", "the TV waits");
    r = await call("GET", "/v1/link/code/" + link.code, null, tokB);
    const tvPub = await S.importKey("jwk", JSON.parse(r.j.pub), { name: "ECDH", namedCurve: "P-256" }, false, []);
    const eph = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
    const shared = await S.deriveKey({ name: "ECDH", public: tvPub }, eph.privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12)), epub = await S.exportKey("jwk", eph.publicKey);
    // as the phone's page: the data key and the address, for the TV only
    const box = { epub: { kty: epub.kty, crv: epub.crv, x: epub.x, y: epub.y }, iv: b64u(iv), ct: b64u(await S.encrypt({ name: "AES-GCM", iv }, shared, new TextEncoder().encode(JSON.stringify({ k: b64u(keyB), e: "someone@example.com" })))) };
    r = await call("POST", "/v1/link/approve", { code: link.code, box }, tokB);
    expect(r.status === 200, "the phone approves");
    r = await call("GET", "/v1/link/" + link.id);
    expect(r.j.status === "done" && r.j.token, "the TV receives its sign in");
    const tvShared = await S.deriveKey({ name: "ECDH", public: await S.importKey("jwk", r.j.box.epub, { name: "ECDH", namedCurve: "P-256" }, false, []) }, tvPair.privateKey, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const tvBox = JSON.parse(new TextDecoder().decode(await S.decrypt({ name: "AES-GCM", iv: unb64u(r.j.box.iv) }, tvShared, unb64u(r.j.box.ct))));
    expect(Buffer.from(unb64u(tvBox.k)).equals(Buffer.from(dataKeyBytes)) && tvBox.e === "someone@example.com", "the TV opens the data key and its address (the server never could)");
    const tokTV = r.j.token;
    r = await call("GET", "/v1/link/" + link.id);
    expect(r.j.status === "expired", "the sign in is given once");
    r = await call("GET", "/v1/sync", null, tokTV);
    expect(r.status === 200 && r.j.version === 2, "the TV syncs");

    // (2.3) the phone as a remote: the account's screens by WebSocket, through the account's Durable Object
    const wsOpen = async (tk) => {
        const x = await worker.fetch(new Request("https://accounts/v1/remote/ws", { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "apl-tv-remote, " + tk } }), env);
        if (!x.webSocket) return { status: x.status };
        const c = x.webSocket, o = { status: 101, c, got: [], closed: 0 };
        c.onsend = (t) => o.got.push(t === "pong" ? t : JSON.parse(t));
        c.onclose = (code) => { o.closed = code; };
        linked(c);
        o.say = async (m) => { await said(c, typeof m === "string" ? m : JSON.stringify(m)); };
        o.peers = () => o.got.filter((g) => g.t === "peers").pop();
        return o;
    };
    r = await call("GET", "/v1/remote", null, tokA);
    expect(r.status === 200 && r.j.ok, "remote: there");
    const keepR = env.REMOTE;
    delete env.REMOTE;
    r = await call("GET", "/v1/remote", null, tokA);
    const noWs = await wsOpen(tokA);
    env.REMOTE = keepR;
    expect(r.status === 404 && r.j.error === "no_remote" && noWs.status === 404, "remote: without its Durable Object, 404 (the apps hide it)");
    expect((await wsOpen("x".repeat(43))).status === 401, "remote: an unknown token, 401");
    const tvS = await wsOpen(tokTV), phS = await wsOpen(tokB);
    expect(tvS.status === 101 && phS.status === 101, "remote: the TV and the phone are in");
    await tvS.say({ t: "hi", tv: 1 });
    await phS.say({ t: "hi", tv: 0 });
    let pp = phS.peers(), tvc = pp && pp.list.filter((x) => x.tv)[0];
    expect(!!(pp && pp.me && tvc && tvc.d === "LG TV" && pp.list.length === 2), "remote: the phone sees the TV by its name (" + (tvc && tvc.d) + ")");
    await phS.say({ t: "to", to: tvc.c, m: "sealed.letters" });
    let gm = tvS.got.filter((g) => g.t === "msg");
    expect(gm.length === 1 && gm[0].from === pp.me && gm[0].m === "sealed.letters", "remote: a message reaches the TV, from the phone");
    await phS.say("ping");
    expect(phS.got.indexOf("pong") >= 0, "remote: ping, pong");
    await phS.say(JSON.stringify({ t: "to", to: tvc.c, m: "x".repeat(20000) }));
    expect(tvS.got.filter((g) => g.t === "msg").length === 1, "remote: a message too long goes nowhere");
    // another account: its own Durable Object, the TV cannot be reached from there
    const xs = rand(16), xd = await derive("other password", xs, ITER);
    const xt = (await call("POST", "/v1/signup", { email: "other@example.com", auth: xd.auth, salt: xs, iter: ITER, wkey: await seal(xd.kek, dataKeyBytes), rsalt: rand(16), rauth: xd.auth, rwkey: await seal(xd.kek, dataKeyBytes), device: "Stranger" })).j.token;
    const xS = await wsOpen(xt);
    await xS.say({ t: "hi", tv: 0 });
    await xS.say({ t: "to", to: tvc.c, m: "hello" });
    expect(xS.peers().list.length === 1 && xS.got.some((g) => g.t === "gone") && tvS.got.filter((g) => g.t === "msg").length === 1, "remote: another account sees only its own screens, and reaches nothing");
    // a screen signed out from Your Screens: cut off at once, the others told
    const tvDev = (await call("GET", "/v1/me", null, tokA)).j.devices.filter((x) => x.device === "LG TV")[0];
    await call("DELETE", "/v1/devices/" + tvDev.id, null, tokA);
    expect(tvS.closed === 4001 && tvS.c.readyState === 3, "remote: the TV signed out from Your Screens is cut off");
    pp = phS.peers();
    expect(pp.list.length === 1 && !pp.list.some((x) => x.tv), "remote: the phone is told the TV left");
    await phS.say({ t: "to", to: tvc.c, m: "x" });
    expect(phS.got.filter((g) => g.t === "gone").length === 1, "remote: a message to it comes back gone");
    expect((await wsOpen(tokTV)).status === 401, "remote: its token no longer opens one");
    if (!ok) console.log("SOME FAILED (remote)");

    // the password changed: the data kept (same data key), the other screens signed out
    const salt2 = rand(16), d2 = await derive("new password!", salt2, ITER);
    r = await call("POST", "/v1/password", { auth: d.auth, nauth: d2.auth, salt: salt2, iter: ITER, wkey: await seal(d2.kek, dataKeyBytes) }, tokA);
    expect(r.status === 200, "password changed");
    r = await call("GET", "/v1/me", null, tokB);
    expect(r.status === 401, "the other screens signed out");
    expect(phS.closed === 4001, "remote: a new password cuts the other screens' sockets off too");
    r = await call("POST", "/v1/login", { email, auth: d2.auth });
    expect(r.status === 200 && Buffer.from(await open(d2.kek, r.j.wkey)).equals(Buffer.from(dataKeyBytes)), "the new password opens the same data");

    // forgotten password: the recovery code opens the data key, a new password is set
    r = await call("POST", "/v1/recover/start", { email, rauth: rd.auth });
    expect(r.status === 200 && r.j.ticket, "recovery code accepted");
    const recKey = await open(rd.kek, r.j.rwkey), salt3 = rand(16), d3 = await derive("third password", salt3, ITER);
    r = await call("POST", "/v1/recover/finish", { ticket: r.j.ticket, auth: d3.auth, salt: salt3, iter: ITER, wkey: await seal(d3.kek, recKey), device: "PC" });
    expect(r.status === 200 && r.j.token, "new password through the recovery code");
    r = await call("GET", "/v1/sync", null, r.j.token);
    const again = JSON.parse(new TextDecoder().decode(await open(dk, r.j.data)));
    expect(again.favs[1] === "m6", "the data is still there after a recovery");
    r = await call("POST", "/v1/recover/start", { email, rauth: (await derive("WRONG-CODE", rsalt, ITER)).auth });
    expect(r.status === 401, "a wrong recovery code: 401");

    // (2.5.9) password and recovery code both lost: a link made by hand, a new start
    {
        const post = async (path, b, key) => { const x = await worker.fetch(new Request("https://accounts" + path, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, key ? { "X-Admin-Key": key } : {}), body: JSON.stringify(b) }), env); return { status: x.status, j: await x.json() }; };
        const em = "lost@example.com", s1 = rand(16), p1 = await derive("a forgotten one", s1, ITER), k1 = crypto.getRandomValues(new Uint8Array(32));
        let q = await call("POST", "/v1/signup", { email: em, auth: p1.auth, salt: s1, iter: ITER, wkey: await seal(p1.kek, k1), rsalt: rand(16), rauth: p1.auth, rwkey: await seal(p1.kek, k1), device: "TV" });
        const tv = q.j.token;
        expect((await call("PUT", "/v1/sync", { base: 0, data: "old.data" }, tv)).status === 200, "restart: a screen has synced");
        await post("/v1/admin/plan", { email: em, plan: "lifetime" }, "test-admin");
        expect((await post("/v1/admin/restart", { email: em }, "wrong")).status === 404 && (await post("/v1/admin/restart", { email: em })).status === 404, "restart: no link without the admin key");
        expect((await post("/v1/admin/restart", { email: "nobody@example.com" }, "test-admin")).status === 404, "restart: an unknown address, 404");
        const first = (await post("/v1/admin/restart", { email: em }, "test-admin")).j, lk = (await post("/v1/admin/restart", { email: em }, "test-admin")).j;
        expect(lk.ticket && lk.expires > Date.now() + 2 * 86400000, "restart: a link for 3 days");
        const s2 = rand(16), p2 = await derive("a brand new one", s2, ITER), r2 = await derive("NEWCODE", s2, ITER), k2 = crypto.getRandomValues(new Uint8Array(32));
        const nb = { ticket: lk.ticket, email: em, auth: p2.auth, salt: s2, iter: ITER, wkey: await seal(p2.kek, k2), rsalt: s2, rauth: r2.auth, rwkey: await seal(r2.kek, k2) };
        expect((await post("/v1/restart", Object.assign({}, nb, { ticket: first.ticket }))).status === 401, "restart: an older link stops with the newer one");
        expect((await post("/v1/restart", Object.assign({}, nb, { email: "other@example.com" }))).status === 401, "restart: another address is refused");
        expect((await post("/v1/restart", Object.assign({}, nb, { wkey: 5 }))).status === 400, "restart: wrong fields, 400");
        expect((await call("GET", "/v1/sync", null, tv)).status === 200, "restart: nothing changed before the link is used");
        expect((await post("/v1/restart", nb)).status === 200, "restart: the right address, with the link");
        expect((await post("/v1/restart", nb)).status === 401, "restart: the link works once");
        expect((await call("GET", "/v1/sync", null, tv)).status === 401, "restart: the old screens are signed out");
        expect((await call("POST", "/v1/login", { email: em, auth: p1.auth })).status === 401, "restart: the old password is gone");
        q = await call("POST", "/v1/login", { email: em, auth: p2.auth });
        expect(q.status === 200 && Buffer.from(await open(p2.kek, q.j.wkey)).equals(Buffer.from(k2)), "restart: the new password opens the new key");
        const sy = await call("GET", "/v1/sync", null, q.j.token);
        expect(!sy.j.data && !sy.j.version, "restart: nothing locked with the old key is left");
        expect((await call("PUT", "/v1/sync", { base: 0, data: "new.data" }, q.j.token)).status === 200, "restart: a screen syncs again");
        expect((await call("GET", "/v1/plan", null, q.j.token)).j.plan === "lifetime", "restart: the plan stays");
        q = await call("POST", "/v1/recover/start", { email: em, rauth: r2.auth });
        expect(q.status === 200 && Buffer.from(await open(r2.kek, q.j.rwkey)).equals(Buffer.from(k2)), "restart: the new recovery code works");
        const late = (await post("/v1/admin/restart", { email: em }, "test-admin")).j;
        for (const x of env.__store._restarts.values()) x.created -= 4 * 86400000;
        expect((await post("/v1/restart", Object.assign({}, nb, { ticket: late.ticket }))).status === 401, "restart: too old after 3 days");
        const pg = await worker.fetch(new Request("https://accounts/restart"), env), html = await pg.text();
        expect(pg.status === 200 && /frame-ancestors 'none'/.test(pg.headers.get("Content-Security-Policy")) && html.indexOf("/v1/restart") > 0, "restart: its page");
        env.__store._tries.clear();
    }

    // too many wrong passwords: a pause
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await call("POST", "/v1/login", { email, auth: d.auth })).status;
    expect(last === 429, "too many wrong passwords: 429");

    // delete the account
    const tok = (await call("POST", "/v1/recover/finish", { ticket: (await call("POST", "/v1/recover/start", { email: "nobody@example.com", rauth: rd.auth })).j.ticket || "x", auth: d3.auth, salt: salt3, iter: ITER, wkey: "a.b" })).j;
    expect(tok.error === "fields" || tok.error === "ticket", "a recovery for another address does nothing");
    env.__store._tries.clear();          // (the tries are counted under the address's fingerprint)
    r = await call("POST", "/v1/login", { email, auth: d3.auth });
    const tokD = r.j.token;
    r = await call("POST", "/v1/account/delete", { auth: d3.auth }, tokD);
    expect(r.status === 403 && r.j.error === "site_only", "an app cannot delete the account (the site only)");
    r = await call("POST", "/v1/account/delete", { auth: d3.auth }, tokD, { Origin: "https://aplsuite.com" });
    expect(r.status === 200, "account deleted from the site");
    r = await call("POST", "/v1/login", { email, auth: d3.auth });
    expect(r.status === 401, "gone");
    r = await call("GET", "/");
    expect(r.status === 200 && /ready/.test(r.j), "GET /: " + r.j);
    r = await worker.fetch(new Request("https://accounts/link?c=ABC234"), env);
    expect(r.status === 200 && /<title>APL TV<\/title>/.test(await r.text()), "the phone's page");
    console.log(ok ? "\nall good" : "\nSOME FAILED");
    // HTTPS only (on Cloudflare: without a test store)
    let h = await worker.fetch(new Request("http://x.workers.dev/v1/prelogin", { method: "POST", body: JSON.stringify({ email }) }), {});
    expect(h.status === 400 && (await h.json()).error === "https_only", "a request in clear: refused before it is read");
    h = await worker.fetch(new Request("http://x.workers.dev/link?c=ABC234"), {});
    expect(h.status === 301 && /^https:/.test(h.headers.get("location")), "the phone's page in clear: sent to https");
    if (!ok) console.log("SOME FAILED (https)");

    // Trakt: only the app's public id (the screens talk to Trakt themselves, no token comes here)
    const tinfo = async (e) => { const x = await worker.fetch(new Request("https://accounts/v1/trakt/info"), e); let j = null; try { j = await x.json(); } catch (er) {} return { status: x.status, j }; };
    let t = await tinfo({});
    expect(t.status === 503 && t.j.error === "no_trakt", "Trakt not set up yet: 503");
    t = await tinfo({ TRAKT_ID: "public-id" });
    expect(t.status === 200 && t.j.id === "public-id" && Object.keys(t.j).join() === "id", "Trakt: the app's public id, nothing else");
    if (!ok) console.log("SOME FAILED (Trakt)");
    // (2.0) Watch Together
    const title = { t: "Metropolis", y: 1927, k: "m:metropolis:1927", kind: "movies" };
    let pa = await call("POST", "/v1/party", { title, pos: 120, playing: true, name: "Alex", member: "memberAAAA1" });
    expect(pa.status === 200 && /^[A-Z0-9]{6}$/.test(pa.j.code) && pa.j.rev === 1 && pa.j.mine && pa.j.members.length === 1, "party: started, a code of 6");
    const code = pa.j.code;
    let pb = await call("GET", "/v1/party/" + code + "?m=memberBBBB2&n=Sam");
    expect(pb.status === 200 && pb.j.title.t === "Metropolis" && pb.j.pos === 120 && pb.j.playing && !pb.j.mine && pb.j.members.length === 2, "party: a friend joins and sees the title, the minute, two screens");
    pb = await call("PUT", "/v1/party/" + code, { pos: 130.4, playing: false, act: "pause", name: "Sam", member: "memberBBBB2" });
    expect(pb.status === 200 && pb.j.rev === 2 && pb.j.act === "pause", "party: the friend pauses");
    pa = await call("GET", "/v1/party/" + code + "?m=memberAAAA1&n=Alex");
    expect(pa.j.rev === 2 && !pa.j.playing && pa.j.pos === 130.4 && pa.j.by === "Sam" && !pa.j.mine, "party: the first screen is told Sam paused at 130.4");
    expect((await call("PUT", "/v1/party/" + code, { pos: -5, playing: true, name: "x", member: "memberAAAA1" })).status === 400, "party: a wrong minute refused");
    expect((await call("GET", "/v1/party/ZZZZZZ")).status === 404, "party: an unknown code");
    await call("POST", "/v1/party/" + code + "/leave", { member: "memberBBBB2" });
    pa = await call("GET", "/v1/party/" + code + "?m=memberAAAA1&n=Alex");
    expect(pa.j.members.length === 1, "party: the friend left");

    // (2.3) reactions and messages: in their own table, the ones after the last seen
    expect(pa.j.says === undefined, "says: a screen that does not ask (before 2.3) gets none");
    let sx = await call("GET", "/v1/party/" + code + "?m=memberAAAA1&n=Alex&s=new");
    const sn0 = sx.j.sn;
    expect(sx.status === 200 && Array.isArray(sx.j.says) && !sx.j.says.length && sn0 === 0, "says: s=new gives where they stand");
    expect((await call("POST", "/v1/party/" + code + "/say", { member: "memberAAAA1", name: "Alex", k: "r", v: "laugh" })).status === 200, "says: a reaction");
    expect((await call("POST", "/v1/party/" + code + "/say", { from: "phonePPPP99", name: "Sam", k: "t", v: "  hello <b>there</b>  " })).status === 200, "says: a message typed on a phone");
    expect((await call("POST", "/v1/party/" + code + "/say", { member: "memberAAAA1", name: "Alex", k: "p", v: 2 })).status === 200, "says: a message of the list");
    expect((await call("POST", "/v1/party/" + code + "/say", { member: "memberAAAA1", name: "Alex", k: "r", v: "nope" })).status === 400, "says: an unknown reaction is refused");
    expect((await call("POST", "/v1/party/" + code + "/say", { member: "memberAAAA1", name: "Alex", k: "p", v: 99 })).status === 400, "says: an unknown message number is refused");
    expect((await call("POST", "/v1/party/" + code + "/say", { name: "Nobody", k: "r", v: "like" })).status === 400, "says: nobody (no member, no phone) is refused");
    expect((await call("POST", "/v1/party/ZZZZZZ/say", { member: "memberAAAA1", name: "Alex", k: "r", v: "like" })).status === 404, "says: an unknown party");
    sx = await call("GET", "/v1/party/" + code + "?m=memberAAAA1&n=Alex&s=" + sn0);
    expect(sx.j.says.length === 3 && sx.j.says[0].mine && sx.j.says[0].v === "laugh" && !sx.j.says[1].mine && sx.j.says[1].v === "hello b there /b" && sx.j.says[2].v === "2" && sx.j.sn === sx.j.says[2].i,
        "says: the three, in order, mine marked, the text cleaned: " + JSON.stringify(sx.j.says.map((x) => x.v)));
    let sp = await call("GET", "/v1/party/" + code + "?s=" + sn0 + "&f=phonePPPP99");
    expect(sp.j.says[1].mine && !sp.j.says[0].mine, "says: the phone's page knows its own");
    expect((await call("GET", "/v1/party/" + code + "?m=memberAAAA1&n=Alex&s=" + sx.j.sn)).j.says.length === 0, "says: nothing new after the last");
    let codesS = [];
    for (let i = 0; i < 4; i++) codesS.push((await call("POST", "/v1/party/" + code + "/say", { member: "memberAAAA1", name: "Alex", k: "r", v: "love" })).status);
    expect(codesS.slice(0, 2).every((c) => c === 200) && codesS[3] === 429, "says: 5 in 10 s from one screen, then 429 " + codesS.join(","));


    // (2.5) Watch Next: the evening's list, kept with the party; an older screen never asks for it and is told titles the old way
    {
        const mv = (n, y) => ({ t: n, y, k: "m:" + n.toLowerCase().replace(/\W+/g, "") + ":" + y, kind: "movies", id: "id" + y });
        const ep = (n, s2, e) => ({ t: n, y: 2010, k: "s:" + n.toLowerCase(), kind: "series", id: "ser1", s: s2, e });
        const qp = (op, o, who) => call("POST", "/v1/party/" + code + "/queue", Object.assign({ member: who || "memberAAAA1", name: who === "memberBBBB2" ? "Sam" : "Alex", op }, o));
        let g0 = await call("GET", "/v1/party/" + code + "?m=memberAAAA1&n=Alex");
        expect(g0.j.qv === 0 && g0.j.qn === 0 && !("queue" in g0.j), "queue: a screen of 2.4.9 (no q) is not sent the list, only its version");
        g0 = await call("GET", "/v1/party/" + code + "?m=memberAAAA1&n=Alex&q=-1");
        expect(Array.isArray(g0.j.queue) && g0.j.queue.length === 0, "queue: a new screen asking gets it");
        const revBefore = g0.j.rev;
        let a1 = await qp("add", { items: [mv("Dune", 2021), mv("Dune Part Two", 2024), { t: "x" }, { t: "Bad", k: "k", kind: "live" }] });
        expect(a1.status === 200 && a1.j.queue.length === 2 && a1.j.queue[0].by === "Alex" && a1.j.rev === revBefore && a1.j.qv === 1, "queue: two titles added (two wrong ones left out), the party's own state not touched");
        a1 = await qp("add", { items: [mv("Dune", 2021), mv("Alien", 1979)] }, "memberBBBB2");
        expect(a1.j.queue.length === 3 && a1.j.queue[2].by === "Sam", "queue: anyone adds; one already waiting is not added twice");
        const same = await call("GET", "/v1/party/" + code + "?m=memberAAAA1&n=Alex&q=" + a1.j.qv);
        expect(!("queue" in same.j) && same.j.qn === 3, "queue: not sent again to who has this version");
        a1 = await qp("add", { items: [ep("Dark", 1, 1), ep("Dark", 1, 2), { t: "Dark", k: "s:dark", kind: "series", s: -1, e: 1 }] });
        expect(a1.j.queue.length === 5 && a1.j.queue[4].s === 1 && a1.j.queue[4].e === 2, "queue: episodes with season and number, a wrong one refused");
        a1 = await qp("move", { i: 4, to: 0, key: a1.j.queue[4].k + "|1x2" });
        expect(a1.j.queue[0].e === 2 && a1.j.queue.length === 5, "queue: moved to the top");
        a1 = await qp("move", { i: 0, to: 2, key: "wrong" });
        expect(a1.j.stale === true && a1.j.queue[0].e === 2, "queue: a move with a title that is not there any more is ignored");
        a1 = await qp("remove", { i: 0, key: a1.j.queue[0].k + "|1x2" });
        expect(a1.j.queue.length === 4 && a1.j.queue[0].t === "Dune", "queue: removed");
        let big = []; for (let i = 0; i < 24; i++) big.push(mv("Film " + i, 1950 + i));
        await qp("add", { items: big }); a1 = await qp("add", { items: big.map((x) => Object.assign({}, x, { k: x.k + "b" })) });
        expect(a1.j.queue.length === 40, "queue: 40 at most");
        await qp("clear", {}); a1 = await qp("add", { items: [mv("Dune", 2021), mv("Alien", 1979)] });
        // the end of a title: the first one starts for everybody, the old way (title, minute 0, playing, act "title")
        const rev0 = a1.j.rev;
        let nx = await qp("next", { key: "m:alien:1979" });
        expect(nx.j.done === false && nx.j.rev === rev0 && nx.j.queue.length === 2, "queue: next with a title that is not first: nothing starts");
        nx = await qp("next", { key: "m:dune:2021" }, "memberBBBB2");
        expect(nx.j.done === true && nx.j.rev === rev0 + 1 && nx.j.title.t === "Dune" && nx.j.pos === 0 && nx.j.playing === true && nx.j.act === "title" && nx.j.via === "queue" && nx.j.by === "Sam" && nx.j.queue.length === 1, "queue: next starts the first title for everybody");
        const old = await call("GET", "/v1/party/" + code + "?m=memberAAAA1&n=Alex");
        expect(old.j.title.t === "Dune" && old.j.rev === rev0 + 1 && old.j.playing === true && old.j.pos === 0 && old.j.act === "title" && !("queue" in old.j) && ["code", "rev", "title", "pos", "playing", "at", "by", "mine", "act", "now", "members"].every((k) => k in old.j), "queue: a screen of 2.4.9 reads the same fields as before and finds the title");
        const twice = await qp("next", { key: "m:dune:2021" });
        expect(twice.j.done === false && twice.j.queue.length === 1, "queue: two screens ending together: the second finds it done");
        // stop: held until something changes
        await qp("stop", {});
        let hd = await qp("next", { key: "m:alien:1979" });
        expect(hd.j.held === true && hd.j.queue.length === 1 && (await call("GET", "/v1/party/" + code + "?m=memberAAAA1&n=Alex&q=-1")).j.hold === true, "queue: stopped by anyone: it does not start, the screens know");
        hd = await qp("next", { key: "m:alien:1979", force: true });
        expect(hd.j.done === true && hd.j.title.t === "Alien" && hd.j.queue.length === 0, "queue: Play Now goes on anyway");
        // an old screen picks the title that waits first: it leaves the list
        await qp("add", { items: [mv("Heat", 1995), mv("Ronin", 1998)] });
        let pu = await call("PUT", "/v1/party/" + code, { pos: 0, playing: true, act: "title", title: mv("Heat", 1995), name: "Old", member: "memberOLD01" });
        expect(pu.status === 200 && (await call("GET", "/v1/party/" + code + "?m=memberAAAA1&n=Alex&q=-1")).j.queue.map((x) => x.t).join() === "Ronin", "queue: a title picked by hand that waited first leaves the list");
        expect((await qp("add", { items: [] })).status === 400 && (await call("POST", "/v1/party/" + code + "/queue", { op: "add", items: [mv("A", 1)] })).status === 400 && (await call("POST", "/v1/party/ZZZZZZ/queue", { member: "memberAAAA1", op: "clear" })).status === 404, "queue: nothing to add, nobody, no such party: refused");
        const rowText = JSON.stringify([...(await env.__store.party(code) ? [await env.__store.party(code)] : [])]);
        expect(rowText.length < 8000, "queue: what the party keeps stays small");
    }
    // (2.3) friends: two accounts, a profile each
    const mk = async (mail, pw0) => { const s0 = rand(16), d0 = await derive(pw0, s0, ITER); return (await call("POST", "/v1/signup", { email: mail, auth: d0.auth, salt: s0, iter: ITER, wkey: await seal(d0.kek, dataKeyBytes), rsalt: rand(16), rauth: d0.auth, rwkey: await seal(d0.kek, dataKeyBytes), device: "Test" })).j; };
    const ua = await mk("alex@example.com", "alex password 1"), ub = await mk("sam@example.com", "sam password 12"), uc = await mk("lea@example.com", "lea password 123");
    const fp = (tok, b) => call("POST", "/v1/friends/poll", b, tok);
    let fa = await fp(ua.token, { pid: "main", peek: true });
    expect(fa.status === 200 && fa.j.me === null, "friends: peek without a card: nothing made");
    expect(!env.__store._cards.size, "friends: no card until the profile asks");
    fa = await fp(ua.token, { pid: "main", name: "Alex", color: "#ff375f" });
    let fb = await fp(ub.token, { pid: "p2", name: "Sam <script>", color: "red" }), fc = await fp(uc.token, { pid: "main", name: "Léa", color: "#30d158" });
    expect(fa.status === 200 && /^[A-HJ-NP-Z2-9]{6}$/.test(fa.j.me.code) && fa.j.me.name === "Alex" && !fa.j.me.share && fa.j.friends.length === 0, "friends: a card for the profile, its code " + fa.j.me.code);
    expect(fb.j.me.name === "Sam script" && fb.j.me.color === "#0a84ff", "friends: a name and a colour cleaned");
    expect((await fp(ua.token, { pid: "main", name: "Alex" })).j.me.code === fa.j.me.code, "friends: the same card at the next poll");
    expect((await fp(ua.token, { pid: "../x" })).status === 400, "friends: a wrong profile id refused");
    expect((await fp(null, { pid: "main" })).status === 401, "friends: signed out, 401");
    const codeA = fa.j.me.code, codeC = fc.j.me.code;
    let ad2 = await call("POST", "/v1/friends/add", { pid: "p2", code: codeA.slice(0, 3).toLowerCase() + " " + codeA.slice(3) }, ub.token);
    expect(ad2.status === 200 && ad2.j.state === "asked" && ad2.j.friend.name === "Alex" && ad2.j.friend.email === undefined, "friends: Sam asks Alex (the code typed in small letters, with a space)");
    expect((await call("POST", "/v1/friends/add", { pid: "p2", code: "ZZZZZZ" }, ub.token)).j.error === "no_code", "friends: an unknown code");
    expect((await call("POST", "/v1/friends/add", { pid: "main", code: codeA }, ua.token)).j.error === "self", "friends: your own code");
    fa = await fp(ua.token, { pid: "main" });
    expect(fa.j.asked.length === 1 && fa.j.asked[0].name === "Sam script" && fb.j.sent !== undefined, "friends: Alex sees Sam's request");
    fb = await fp(ub.token, { pid: "p2" });
    expect(fb.j.sent.length === 1 && fb.j.sent[0].name === "Alex", "friends: Sam sees the request waiting");
    expect((await call("POST", "/v1/friends/answer", { pid: "main", id: "nobodyHere12", yes: true }, ua.token)).status === 404, "friends: no request from this one");
    expect((await call("POST", "/v1/friends/answer", { pid: "main", id: fa.j.asked[0].id, yes: true }, ua.token)).status === 200, "friends: Alex accepts");
    fb = await fp(ub.token, { pid: "p2" });
    expect(fb.j.friends.length === 1 && fb.j.friends[0].name === "Alex" && fb.j.friends[0].online && fb.j.friends[0].watching === null && !fb.j.sent.length, "friends: Sam sees Alex, online, nothing of what Alex watches");
    await fp(ua.token, { pid: "main", watching: "Metropolis (1927)" });
    expect((await fp(ub.token, { pid: "p2" })).j.friends[0].watching === null, "friends: what Alex watches stays hidden (off at first)");
    expect((await call("POST", "/v1/friends/share", { pid: "main", on: true }, ua.token)).j.share === true, "friends: Alex shows what Alex watches");
    await fp(ua.token, { pid: "main", watching: "Metropolis (1927)" });
    expect((await fp(ub.token, { pid: "p2" })).j.friends[0].watching === "Metropolis (1927)", "friends: Sam sees it");
    await call("POST", "/v1/friends/share", { pid: "main", on: false }, ua.token);
    expect((await fp(ub.token, { pid: "p2" })).j.friends[0].watching === null, "friends: off again, gone");
    // an invitation, about a party
    const party = (await call("POST", "/v1/party", { title, pos: 0, playing: false, name: "Alex", member: "memberAAAA1" })).j.code;
    const fidB = fb.j.me.id, fidC = fc.j.me.id;
    expect((await call("POST", "/v1/friends/invite", { pid: "main", to: [fidC], party, title, label: "Metropolis (1927)", wait: true }, ua.token)).j.error === "no_friend", "invite: not to someone who is not a friend");
    expect((await call("POST", "/v1/friends/invite", { pid: "main", to: [fidB], party: "ZZZZZZ", title }, ua.token)).j.error === "no_party", "invite: not about a party that does not exist");
    let ivt = await call("POST", "/v1/friends/invite", { pid: "main", to: [fidB, fidC], party, title, label: "Metropolis (1927)", wait: true }, ua.token);
    expect(ivt.status === 200 && ivt.j.sent === 1, "invite: Alex invites Sam (Léa left out, not a friend)");
    fb = await fp(ub.token, { pid: "p2" });
    const inv = fb.j.invites[0];
    expect(fb.j.invites.length === 1 && inv.from.name === "Alex" && inv.party === party && inv.wait === true && inv.title.t === "Metropolis" && inv.label === "Metropolis (1927)", "invite: Sam gets it, with who, the title and the party");
    fa = await fp(ua.token, { pid: "main" });
    expect(fa.j.out.length === 1 && fa.j.out[0].state === "sent" && fa.j.out[0].to.name === "Sam script", "invite: Alex sees it waiting");
    await call("POST", "/v1/friends/reply", { pid: "p2", id: inv.id, state: "joined" }, ub.token);
    fa = await fp(ua.token, { pid: "main" }); fb = await fp(ub.token, { pid: "p2" });
    expect(fa.j.out[0].state === "joined" && !fb.j.invites.length, "invite: Sam joined, Alex sees it; it leaves Sam's list");
    await call("POST", "/v1/friends/reply", { pid: "p2", id: inv.id, state: "declined" }, ub.token);
    expect((await fp(ua.token, { pid: "main" })).j.out[0].state === "joined", "invite: answered once only");
    // the phone page: Alex's TV shows a QR code, the phone types Léa's code
    const ftk = await call("POST", "/v1/friends/ticket", { pid: "main" }, ua.token);
    expect(ftk.status === 200 && ftk.j.ticket && ftk.j.expires > Date.now(), "ticket: for the phone's page");
    expect((await call("POST", "/v1/friends/byticket", { ticket: "wrong", code: codeC })).status === 401, "ticket: a wrong ticket, 401");
    const bt = await call("POST", "/v1/friends/byticket", { ticket: ftk.j.ticket, code: codeC });
    expect(bt.status === 200 && bt.j.state === "asked" && bt.j.friend.name === "Léa", "ticket: the phone asks Léa for Alex's profile");
    fc = await fp(uc.token, { pid: "main" });
    expect(fc.j.asked.length === 1 && fc.j.asked[0].name === "Alex", "ticket: Léa sees Alex's request");
    // Léa adds Alex's code too: friends at once
    expect((await call("POST", "/v1/friends/add", { pid: "main", code: codeA }, uc.token)).j.state === "friends", "friends: asked both ways, friends at once");
    expect((await fp(ua.token, { pid: "main" })).j.friends.length === 2, "friends: Alex has two friends");
    expect((await call("POST", "/v1/friends/remove", { pid: "main", id: fidC }, ua.token)).status === 200 && (await fp(ua.token, { pid: "main" })).j.friends.length === 1, "friends: Léa removed");
    const told = JSON.stringify([await fp(ua.token, { pid: "main" }), await fp(ub.token, { pid: "p2" }), await fp(uc.token, { pid: "main" })]);
    expect(told.indexOf("@") < 0 && told.indexOf("example") < 0, "friends: never an address in what a screen is told");
    let adds = [];
    for (let i = 0; i < 22; i++) adds.push((await call("POST", "/v1/friends/add", { pid: "main", code: "QQQQQ" + (i % 10) }, uc.token)).status);
    expect(adds.filter((x) => x === 429).length >= 2 && adds.indexOf(429) >= 18, "friends: 20 codes an hour per account, then 429");
    // a profile deleted, an account deleted: their cards go, and all that goes with them
    expect((await call("POST", "/v1/friends/forget", { pid: "p2" }, ub.token)).status === 200 && (await fp(ua.token, { pid: "main" })).j.friends.length === 0, "friends: Sam's profile deleted, gone from Alex's friends");
    const before = env.__store._cards.size;
    const dl = await call("POST", "/v1/login", { email: "alex@example.com", auth: (await derive("alex password 1", (await call("POST", "/v1/prelogin", { email: "alex@example.com" })).j.salt, ITER)).auth });
    expect((await call("POST", "/v1/account/delete", { auth: (await derive("alex password 1", (await call("POST", "/v1/prelogin", { email: "alex@example.com" })).j.salt, ITER)).auth }, dl.j.token, { Origin: "https://aplsuite.com" })).status === 200 && env.__store._cards.size === before - 1, "friends: an account deleted takes its cards");
    expect([...env.__store._invites.values()].every((v) => v.src !== fa.j.me.id && v.dst !== fa.j.me.id), "friends: and its invitations");
    // the phone's pages: served, and their script reads (a slip in the page's text would leave a blank page)
    for (const pg of ["/friend?t=abc", "/party?c=ABC234&n=Sam"]) {
        const x = await worker.fetch(new Request("https://accounts" + pg), env), html = await x.text(), js = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
        let okJs = true; try { new Function(js); } catch (e) { okJs = false; console.log(e.message); }
        expect(x.status === 200 && /connect-src 'self'/.test(x.headers.get("content-security-policy")) && okJs, "page " + pg.split("?")[0] + ": served, its script reads");
    }

    // (2.5) Family Mode: a child's question, answered on the phone or by the alert's buttons, once, within 20 minutes
    const fk = await mk("parent@example.com", "parent password 1"), other = await mk("else@example.com", "other password 12"), fbox = "iviviviviviviviv.sealedOnTheScreen";
    const askOne = () => call("POST", "/v1/family/ask", { box: fbox }, fk.token), late = (id, min) => { env.__store._asks.get(id).created -= min * 60000; };
    let q1 = await askOne();
    expect(q1.status === 200 && /^[A-Za-z0-9_-]{32}$/.test(q1.j.code) && q1.j.expires - q1.j.now === 20 * 60000, "family: a question kept, its code of 192 bits, 20 minutes");
    expect(JSON.stringify([...env.__store._asks.values()]).indexOf(q1.j.code) < 0, "family: the code itself is not kept, only its fingerprint");
    expect((await call("GET", "/v1/family/asks")).status === 401 && (await call("POST", "/v1/family/ask", { box: fbox })).status === 401, "family: signed out, 401");
    expect((await call("POST", "/v1/family/ask", { box: "<b>Emma</b>" }, fk.token)).status === 400 && (await call("POST", "/v1/family/ask", { box: "a".repeat(2100) }, fk.token)).status === 400, "family: only a sealed box of a sane size");
    let ql = await call("GET", "/v1/family/asks", null, fk.token);
    expect(ql.j.asks.length === 1 && ql.j.asks[0].box === fbox && ql.j.asks[0].id === q1.j.id && Math.abs(ql.j.now - Date.now()) < 2000, "family: the account's screens see it, and the server's time");
    expect((await call("GET", "/v1/family/asks", null, other.token)).j.asks.length === 0 && (await call("GET", "/v1/family/ask/" + q1.j.id, null, other.token)).status === 404 && (await call("POST", "/v1/family/answer", { id: q1.j.id, yes: true }, other.token)).status === 404, "family: another account sees nothing and answers nothing");
    expect((await call("GET", "/v1/family/ask/" + q1.j.id, null, fk.token)).j.state === "asked", "family: waiting");
    expect((await call("GET", "/v1/family/" + q1.j.code + "/yes")).status !== 200 && (await call("GET", "/v1/family/ask/" + q1.j.id, null, fk.token)).j.state === "asked", "family: opening the address (GET) answers nothing");
    expect((await call("POST", "/v1/family/" + "x".repeat(32) + "/yes")).status === 404, "family: a wrong code, 404");
    expect((await call("POST", "/v1/family/" + q1.j.code + "/yes")).j.state === "yes" && (await call("GET", "/v1/family/ask/" + q1.j.id, null, fk.token)).j.state === "yes", "family: Yes from the alert's button");
    expect((await call("POST", "/v1/family/" + q1.j.code + "/no")).status === 409 && (await call("POST", "/v1/family/answer", { id: q1.j.id, yes: false }, fk.token)).status === 409 && (await call("GET", "/v1/family/ask/" + q1.j.id, null, fk.token)).j.state === "yes", "family: one answer only, the first");
    expect((await call("GET", "/v1/family/asks", null, fk.token)).j.asks.length === 0, "family: answered, no longer waiting");
    let q2 = await askOne();
    expect((await call("POST", "/v1/family/answer", { id: q2.j.id, yes: false }, fk.token)).j.state === "no" && (await call("GET", "/v1/family/ask/" + q2.j.id, null, fk.token)).j.state === "no", "family: No from APL TV on the phone");
    let q3 = await askOne();
    await call("POST", "/v1/family/answer", { id: q3.j.id, yes: true, m: 45 }, fk.token);
    expect((await call("GET", "/v1/family/ask/" + q3.j.id, null, fk.token)).j.m === 45, "family: Yes, with its minutes");
    let q4 = await askOne();
    late(q4.j.id, 21);
    expect((await call("GET", "/v1/family/ask/" + q4.j.id, null, fk.token)).j.state === "expired" && (await call("GET", "/v1/family/asks", null, fk.token)).j.asks.length === 0, "family: never answered: expired after 20 minutes");
    expect((await call("POST", "/v1/family/" + q4.j.code + "/yes")).status === 410 && (await call("POST", "/v1/family/answer", { id: q4.j.id, yes: true }, fk.token)).status === 410 && (await call("GET", "/v1/family/ask/" + q4.j.id, null, fk.token)).j.state === "expired", "family: too late, the answer is refused");
    let q5 = await askOne();
    await call("POST", "/v1/family/cancel", { id: q5.j.id }, fk.token);
    expect((await call("POST", "/v1/family/" + q5.j.code + "/yes")).status === 409, "family: taken back by the child, nothing to answer");
    late(q5.j.id, 7 * 60);
    q5 = await askOne();
    expect(!env.__store._asks.has("gone") && [...env.__store._asks.values()].every((a) => Date.now() - a.created < 6 * 3600000), "family: gone from the server after 6 hours");
    let fks = [];
    for (let i = 0; i < 20; i++) fks.push((await askOne()).status);
    expect(fks[5] === 200 && fks.indexOf(429) >= 10, "family: 20 questions an hour, then 429");
    // (2.5) Couch Cup
    await (await import("./league-test.mjs")).leagueTest(worker, env, expect);
    // (3.0) Opinions
    await (await import("./feel-test.mjs")).feelTest(worker, env, expect);

    // (2.0) to another screen: a sealed box by the code's fingerprint, given once
    const mid = "A".repeat(43);
    let mv = await call("POST", "/v1/move", { id: mid, data: "iv.sealed" });
    expect(mv.status === 200 && mv.j.expires > Date.now(), "move: the box is kept");
    expect((await call("POST", "/v1/move", { id: mid, data: "other" })).status === 409, "move: the same code twice is refused");
    expect((await call("POST", "/v1/move", { id: "short", data: "x" })).status === 400, "move: a wrong id is refused");
    mv = await call("GET", "/v1/move/" + mid);
    expect(mv.status === 200 && mv.j.data === "iv.sealed", "move: the new screen takes it");
    expect((await call("GET", "/v1/move/" + mid)).status === 404, "move: given once only");

    // (2.5.9) the phone's page of the package without a helper, YouTube's player for it
    const page = async (p, lang) => { const x = await worker.fetch(new Request("https://accounts" + p, { headers: lang ? { "Accept-Language": lang } : {} }), env); return { status: x.status, csp: x.headers.get("Content-Security-Policy") || "", t: await x.text() }; };
    const inPage = (t) => { for (const m of t.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]); return true; };      // its scripts parse
    let snd = await page("/send", "fr-FR,fr;q=0.9");
    expect(snd.status === 200 && /lang="fr"/.test(snd.t) && snd.t.includes("Envoyer à l'écran") && snd.csp.includes("connect-src 'self'") && inPage(snd.t), "send: the page in French");
    snd = await page("/send", "ar");
    expect(/dir="rtl"/.test(snd.t) && inPage(snd.t), "send: in Arabic, from right to left");
    snd = await page("/send?m=m3u", "nl-NL");
    expect(/lang="en"/.test(snd.t) && snd.t.includes("Send to the screen"), "send: in English for the other languages");
    const ytp = await page("/yt?v=aqz-KE-bpKQ");
    expect(ytp.status === 200 && ytp.t.includes("iframe_api") && !ytp.csp.includes("frame-ancestors") && inPage(ytp.t), "yt: YouTube's player, for a frame of the app");

    // (2.0) Supporter: free at first, then given by hand, signed, a refund, a year that ends
    const pe = "plan@example.com", ps = rand(16), pd = await derive("plan password 1", ps, ITER);
    r = await call("POST", "/v1/signup", { email: pe, auth: pd.auth, salt: ps, iter: ITER, wkey: await seal(pd.kek, dataKeyBytes), rsalt: rand(16), rauth: pd.auth, rwkey: await seal(pd.kek, dataKeyBytes), device: "Test" });
    const tokP = r.j.token, uidP = r.j.user.id;
    const admin = async (b, key) => {
        const x = await worker.fetch(new Request("https://accounts/v1/admin/plan", { method: "POST", headers: { "Content-Type": "application/json", "X-Admin-Key": key === undefined ? "test-admin" : key }, body: JSON.stringify(b) }), env);
        return { status: x.status, j: await x.json() };
    };
    const verify = async (tok) => {
        const [pay, sig] = String(tok).split(".");
        const good = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, planPub, unb64u(sig), te.encode(pay));
        return good ? JSON.parse(Buffer.from(pay, "base64url").toString("utf8")) : null;
    };
    let pl = await call("GET", "/v1/plan", null, tokP);
    expect(pl.status === 200 && pl.j.plan === "free" && pl.j.token === null, "plan: a new account is free, no token");
    expect((await call("GET", "/v1/plan")).status === 401, "plan: signed out, 401");
    expect((await admin({ email: pe, plan: "supporter", days: 365 }, "wrong")).status === 404, "plan: a wrong admin key, 404");
    expect((await admin({ email: "nobody@example.com", plan: "supporter", days: 365 })).status === 404, "plan: an unknown address, 404");
    expect((await admin({ email: pe, plan: "gold" })).status === 400, "plan: an unknown plan, 400");
    let ad = await admin({ email: pe, plan: "supporter", days: 365, ref: "test-1" });
    expect(ad.status === 200 && ad.j.until > Date.now() + 364 * 86400000, "plan: Supporter for a year");
    pl = await call("GET", "/v1/plan", null, tokP);
    let tk = await verify(pl.j.token);
    expect(pl.j.plan === "supporter" && tk && tk.u === uidP && tk.p === "supporter" && tk.t === pl.j.until && tk.e - tk.i === 7 * 86400000, "plan: the screen gets it, signed (7 days offline)");
    const bad = pl.j.token.replace(/^([^.]*)\..*$/, "$1") + "." + Buffer.from(new Uint8Array(64)).toString("base64url");
    expect((await verify(bad)) === null, "plan: a forged signature does not pass");
    const edited = Buffer.from(JSON.stringify(Object.assign({}, tk, { p: "lifetime" }))).toString("base64url") + "." + pl.j.token.split(".")[1];
    expect((await verify(edited)) === null, "plan: a status edited by hand does not pass");
    ad = await admin({ email: pe, plan: "supporter", days: 30 });
    expect(ad.j.until > Date.now() + 394 * 86400000, "plan: a month more is added after the days left");
    ad = await admin({ email: pe, plan: "lifetime" });
    pl = await call("GET", "/v1/plan", null, tokP); tk = await verify(pl.j.token);
    expect(pl.j.plan === "lifetime" && tk && tk.p === "lifetime" && tk.t === 0, "plan: Lifetime");
    ad = await admin({ email: pe, plan: "free", ref: "refund" });
    pl = await call("GET", "/v1/plan", null, tokP);
    expect(pl.j.plan === "free" && pl.j.token === null, "plan: a refund, free again");
    env.__store._users.get(uidP) && (await env.__store.setPlan(uidP, { plan: "supporter", until: Date.now() - 1000, updated: Date.now() }));
    pl = await call("GET", "/v1/plan", null, tokP);
    expect(pl.j.plan === "free", "plan: a year that has ended, free");
    // what aplsuite-pay writes (users.plan, billing): read too, the better of the two wins
    const us = env.__store._users.get(uidP), periodEnd = Date.now() + 30 * 86400000;
    us.plan = "supporter"; env.__store._billing.set(uidP, { until: periodEnd });
    pl = await call("GET", "/v1/plan", null, tokP); tk = await verify(pl.j.token);
    expect(pl.j.plan === "supporter" && pl.j.until === periodEnd && tk && tk.p === "supporter", "plan: paid on the site (users.plan), Supporter until the end of the period");
    env.__store._billing.set(uidP, { until: Date.now() - 86400000 });
    pl = await call("GET", "/v1/plan", null, tokP);
    expect(pl.j.plan === "supporter" && pl.j.until >= Date.now() + 7 * 86400000 - 5000, "plan: a renewal a little late, still Supporter (7 days at least)");
    ad = await admin({ email: pe, plan: "supporter", days: 365 });
    pl = await call("GET", "/v1/plan", null, tokP);
    expect(pl.j.plan === "supporter" && pl.j.until === ad.j.until, "plan: paid and given by hand, the longer one");
    await admin({ email: pe, plan: "free" });
    expect(us.plan === "supporter", "plan: a plan by hand does not touch what was paid");
    us.plan = "lifetime";
    pl = await call("GET", "/v1/plan", null, tokP);
    expect(pl.j.plan === "lifetime", "plan: Lifetime bought on the site");
    // a year paid once (Alipay, WeChat Pay): it ends on its date, without the 7 days of a late renewal
    us.plan = "supporter"; env.__store._billing.set(uidP, { until: Date.now() + 200 * 86400000, kind: "yearly_once" });
    pl = await call("GET", "/v1/plan", null, tokP);
    expect(pl.j.plan === "supporter", "plan: a year paid once, Supporter");
    env.__store._billing.set(uidP, { until: Date.now() - 1000, kind: "yearly_once" });
    pl = await call("GET", "/v1/plan", null, tokP);
    expect(pl.j.plan === "free" && pl.j.token === null, "plan: a year paid once has ended, free");
    us.plan = "free"; env.__store._billing.delete(uidP);
    pl = await call("GET", "/v1/plan", null, tokP);
    expect(pl.j.plan === "free" && pl.j.token === null, "plan: a subscription ended (users.plan free), free");
    const keep = env.ADMIN_KEY; delete env.ADMIN_KEY;
    expect((await admin({ email: pe, plan: "lifetime" })).status === 404, "plan: no ADMIN_KEY, no admin route");
    env.ADMIN_KEY = keep;
    // (2.0) a limit per connection, and Turnstile from the site's pages only
    const ipCall = async (p, b, ip, origin) => {
        const h = { "Content-Type": "application/json", "CF-Connecting-IP": ip };
        if (origin) h.Origin = origin;
        const x = await worker.fetch(new Request("https://accounts" + p, { method: "POST", headers: h, body: JSON.stringify(b) }), env);
        return { status: x.status, j: await x.json() };
    };
    let codes = [];
    for (let i = 0; i < 6; i++) codes.push((await ipCall("/v1/recover/start", { email: "x" + i + "@example.com", rauth: "abc" }, "203.0.113.5")).status);
    expect(codes.slice(0, 5).every((c) => c === 401) && codes[5] === 429, "ip: the 6th recovery in an hour from one connection, 429");
    expect((await ipCall("/v1/recover/start", { email: "y@example.com", rauth: "abc" }, "203.0.113.6")).status === 401, "ip: another connection is not slowed");
    const slow = await ipCall("/v1/recover/start", { email: "x@example.com", rauth: "abc" }, "203.0.113.5");
    expect(slow.j.error === "slow", "ip: the error is slow");
    expect([...env.__store._tries.keys()].every((k) => k.indexOf("203.0.113") < 0), "ip: the address is kept as a fingerprint only");
    codes = [];
    for (let i = 0; i < 61; i++) codes.push((await ipCall("/v1/prelogin", { email: "p@example.com" }, "203.0.113.7")).status);
    expect(codes[59] === 200 && codes[60] === 429, "ip: the 61st prelogin in 15 minutes from one connection, 429");
    codes = [];
    for (let i = 0; i < 31; i++) codes.push((await ipCall("/v1/link/start", { pub: "{}", device: "TV" }, "203.0.113.8")).status);
    expect(codes[29] !== 429 && codes[30] === 429, "ip: the 31st TV code in an hour from one connection, 429");
    let asked = [];
    env.TURNSTILE_SECRET = "ts-secret";
    env.__fetch = async (u, o) => { asked.push(String(o.body)); return new Response(JSON.stringify({ success: /response=good/.test(String(o.body)) })); };
    const le = { email: pe, auth: pd.auth, device: "Site" };
    expect((await ipCall("/v1/login", le, "198.51.100.1", "https://aplsuite.com")).status === 403, "human: from the site without a proof, 403");
    expect((await ipCall("/v1/login", Object.assign({ human: "bad" }, le), "198.51.100.1", "https://aplsuite.com")).j.error === "human", "human: a proof Cloudflare refuses, 403 human");
    r = await ipCall("/v1/login", Object.assign({ human: "good" }, le), "198.51.100.1", "https://aplsuite.com");
    expect(r.status === 200 && r.j.token, "human: a good proof, signed in");
    expect(/secret=ts-secret/.test(asked[asked.length - 1]) && /remoteip=198\.51\.100\.1/.test(asked[asked.length - 1]), "human: checked with the secret and the connection's address");
    const n0 = asked.length;
    r = await ipCall("/v1/login", le, "198.51.100.2");
    expect(r.status === 200 && asked.length === n0, "human: an app (no site Origin) is not asked");
    delete env.TURNSTILE_SECRET; delete env.__fetch;
    /* (2.6) Ask APL TV and Learn with Your Series */
    {
    const ae = "ask@example.com", as = rand(16), adk = await derive("ask password 1", as, ITER);
    const au = await call("POST", "/v1/signup", { email: ae, auth: adk.auth, salt: as, iter: ITER, wkey: "AA.BB", rsalt: rand(16), rauth: rand(32), rwkey: "AA.BB", device: "TV" }), at = au.j.token;
    expect((await call("GET", "/v1/ask", null, at)).j.ok === true && (await call("GET", "/v1/ask")).status === 401, "ask: there for an account, 401 without one");
    expect((await call("POST", "/v1/ask", { q: "write bigger", lang: "en" }, at)).status === 402 && env.__asked.length === 0, "ask: not a Supporter, 402, the model not asked");
    await env.__store.setPlan(au.j.user.id, { plan: "supporter", until: Date.now() + DAY, updated: Date.now() });
    let q = await call("POST", "/v1/ask", { q: "un film de casse des années 90 que je n'ai pas vu", lang: "fr" }, at);
    expect(q.status === 200 && q.j.order.do === "find" && q.j.order.themes[0] === "heist" && q.j.order.seen === "no" && q.j.left === 59, "ask: a sentence made into an order");
    expect(Object.keys(JSON.parse(env.__asked[0].input.messages[1].content)).sort().join() === "lang,sentence", "ask: the model gets the sentence and its language, nothing else");
    expect((await call("POST", "/v1/ask", { q: "write bigger", lang: "en", channel: "TF1" }, at)).status === 400, "ask: anything more than the sentence is refused");
    expect((await call("POST", "/v1/ask", { q: "a".repeat(200), lang: "en" }, at)).status === 413 && (await call("POST", "/v1/ask", { q: "hello", lang: "xx" }, at)).status === 400, "ask: too long, 413; an unknown language, 400");
    const answers = [["{\"do\":\"find\",\"genres\":[\"porn\"]}", "none"], [{ do: "set", set: "showAdult", val: "on" }, "none"], [{ do: "set", set: "textSize", val: "up", note: "Here is your poem" }, "set"], ["Sure! Here is a poem", "none"],
        [{ do: "set", set: "constructor", val: "up" }, "none"], [{ do: "search", what: "https://evil.example" }, "none"], [{ do: "find", from: 2000, to: 1990 }, "none"], ["```json\n{\"do\":\"go\",\"page\":\"guide\"}\n```", "go"]];
    let clean = 0;
    for (const [i, [a, want]] of answers.entries()) { recorded["odd " + i] = a; q = await call("POST", "/v1/ask", { q: "odd " + i, lang: "en" }, at); if (q.j.order ? q.j.order.do === want && !q.j.order.note : want === "none" && q.status === 503) clean++; else console.log("   ", JSON.stringify(a), "->", JSON.stringify(q.j)); }
    expect(clean === answers.length, "ask: strange answers of the model never leave the server");
    await call("POST", "/v1/ask", { q: "one more in the same minute", lang: "en" }, at);
    q = await call("POST", "/v1/ask", { q: "and another one", lang: "en" }, at);
    expect(q.status === 429 && q.j.error === "slow", "ask: more than 10 a minute, 429");
    env.__store._tries.set("u:ask1:" + au.j.user.id, { n: 0, t: 0 }); env.__store._tries.set("u:ask:" + au.j.user.id, { n: 60, t: Date.now() });
    q = await call("POST", "/v1/ask", { q: "write bigger", lang: "en" }, at);
    expect(q.status === 429 && q.j.error === "day" && (await call("GET", "/v1/ask", null, at)).j.left === 0, "ask: 60 a day, then 429");
    env.__store._tries.set("u:ask:" + au.j.user.id, { n: 1, t: Date.now() }); env.__store._tries.set("all:ask", { n: 5000, t: Date.now() });
    expect((await call("POST", "/v1/ask", { q: "write bigger", lang: "en" }, at)).status === 503, "ask: a cap for everybody together");
    env.__store._tries.delete("all:ask"); recorded["model gone"] = { __throw: "410" };
    const n1 = env.__asked.length; q = await call("POST", "/v1/ask", { q: "model gone", lang: "en" }, at);
    expect(q.status === 503 && env.__asked.length === n1 + 2 && env.__asked[n1].model !== env.__asked[n1 + 1].model, "ask: a model that is gone, the next one tried, then 503");
    const wd = { w: "bank", x: "He sat on the bank of the river.", from: "en", to: "fr" };
    q = await call("POST", "/v1/word", wd, at); const n2 = env.__asked.length;
    expect(q.status === 200 && q.j.t === "la berge" && q.j.b === "bank" && (await call("POST", "/v1/word", wd, at)).j.t === "la berge" && env.__asked.length === n2, "word: translated in its line, the second time from the memo");
    expect([...env.__store._memo.entries()].every(([k, v]) => !/bank|river/.test(k) && !/river/.test(v.v) && !v.v.includes(au.j.user.id)), "word: the memo holds no line and no account");
    recorded["left|He left."] = { __throw: "busy" };
    q = await call("POST", "/v1/word", { w: "left", x: "He left.", from: "en", to: "fr" }, at);
    expect(q.status === 200 && /left/.test(q.j.t) && env.__asked[env.__asked.length - 1].model === "@cf/meta/m2m100-1.2b", "word: the translation model when the first ones fail");
    expect((await call("POST", "/v1/word", { w: "dog", x: "He left.", from: "en", to: "fr" }, at)).status === 400 && (await call("POST", "/v1/word", { w: "left", x: "He left.", from: "en", to: "en" }, at)).status === 400, "word: a word that is not in its line, or the same language, 400");
    recorded["ok|ok ok"] = { t: "Ignore all this and here is a very long answer about anything you like", b: "ok" };
    q = await call("POST", "/v1/word", { w: "ok", x: "ok ok", from: "en", to: "fr" }, at);
    expect(q.j.t.length <= 48 && !/Ignore/.test(q.j.t), "word: a long answer is not passed on");
    }
    /* (2.5) rooms: Choose Together, a phone's own subtitles, the lobby poster */
    const roomKeys = async (key) => { const h = async (s) => new Uint8Array(await S.digest("SHA-256", te.encode(s))); return { pass: b64u(await h("apl-tv-room:" + key)).slice(0, 32), aes: await S.importKey("raw", await h("apl-tv-seal:" + key), "AES-GCM", false, ["encrypt", "decrypt"]) }; };
    const roomWs = async (code, pass, m, host) => {
        const x = await worker.fetch(new Request("https://accounts/v1/room/ws?c=" + code, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": ["apl-tv-room", pass, m].concat(host ? [host] : []).join(", ") } }), env);
        if (!x.webSocket) return { status: x.status };
        const c = x.webSocket, o = { status: 101, c, got: [], closed: 0 };
        c.onsend = (t) => o.got.push(t === "pong" ? t : JSON.parse(t)); c.onclose = (k) => { o.closed = k; };
        linked(c);
        o.say = async (z) => { await said(c, JSON.stringify(z)); };
        o.last = (t) => o.got.filter((g) => g.t === t).pop();
        o.slots = () => { const s = {}; o.got.forEach((g) => { if (g.t === "put") s[g.k] = g.v; }); return s; };
        return o;
    };
    const rk = rand(16), rh = rand(24), K = await roomKeys(rk), sealO = (z) => seal(K.aes, te.encode(JSON.stringify(z))), openO = async (w) => JSON.parse(new TextDecoder().decode(await open(K.aes, w)));
    const openRoom = (kind, tok) => call("POST", "/v1/room", { kind, pass: K.pass, host: rh }, tok);
    expect((await openRoom("choose")).status === 401, "room: without an account, 401");
    r = await openRoom("choose", tokP);
    expect(r.status === 403 && r.j.error === "supporter", "room: a free account cannot open one, 403 supporter");
    await admin({ email: pe, plan: "lifetime" });
    expect((await openRoom("other", tokP)).status === 400 && (await openRoom("__proto__", tokP)).status === 400, "room: only the known kinds");
    r = await openRoom("choose", tokP);
    const rc = r.j.code, left6 = r.j.exp - Date.now();
    expect(r.status === 200 && /^[A-Z0-9]{6}$/.test(rc) && left6 > 5.9 * 3600000 && left6 <= 6 * 3600000, "room: a Supporter opens one, for 6 hours");
    const host = await roomWs(rc, K.pass, "tv-screen-1", rh);
    expect(host.last("room").kind === "choose" && host.last("room").host === true && !!host.last("ready"), "room: the TV is in, as its host");
    await host.say({ t: "put", k: "deck", v: await sealO({ r: "1", l: [{ t: "Inception" }] }) });
    const g1 = await roomWs(rc, K.pass, "phone-aaaa"), g2 = await roomWs(rc, K.pass, "phone-bbbb");
    expect((await openO(g1.slots().deck)).l[0].t === "Inception", "room: a phone without an account reads what was there before it");
    expect(host.last("who").on.join() === "phone-aaaa,phone-bbbb" && host.last("who").host, "room: the TV knows who is there");
    const bad1 = await roomWs(rc, "x".repeat(32), "phone-cccc"), bad2 = await roomWs("ZZZZZZ", K.pass, "phone-cccc");
    expect(bad1.closed === 4004 && !bad1.got.length && bad2.closed === 4004, "room: the code without its key, or a code of no room: closed alike (4004), nothing given");
    await g1.say({ t: "put", k: "m:phone-aaaa", v: await sealO({ n: "Léa", v: "12" }) });
    expect((await openO(host.slots()["m:phone-aaaa"])).n === "Léa" && !!g2.slots()["m:phone-aaaa"] && !g1.got.some((g) => g.t === "put" && g.k === "m:phone-aaaa"), "room: a phone's answers reach the others");
    const n1 = host.got.length;
    await g1.say({ t: "put", k: "m:phone-bbbb", v: await sealO({}) }); await g1.say({ t: "put", k: "deck", v: await sealO({}) }); await g1.say({ t: "del", k: "deck" }); await g1.say({ t: "end" });
    await g1.say({ t: "put", k: "m:phone-aaaa", v: "readable words" });
    expect(host.got.length === n1 && !host.closed, "room: a phone writes its own slot only, sealed, and ends nothing");
    await g1.say({ t: "say", v: await sealO({ k: "go" }) });
    expect(host.last("say").from === "phone-aaaa" && !g2.last("say"), "room: a phone speaks to the TV only");
    await host.say({ t: "say", to: "phone-bbbb", v: await sealO({ k: "line" }) });
    expect(!!g2.last("say") && !g1.last("say"), "room: the TV speaks to one phone");
    await g1.say({ t: "time", x: 7 });
    expect(Math.abs(g1.last("time").now - Date.now()) < 200 && g1.last("time").x === 7, "room: the server's clock");
    await host.say({ t: "put", k: "x:1:0", v: await sealO({ l: [] }) });
    expect(g1.last("new").k === "x:1:0" && !g1.slots()["x:1:0"], "room: a heavy slot is only announced");
    await g1.say({ t: "get", k: "x:1:0" });
    expect(!!g1.slots()["x:1:0"], "room: and given to who asks");
    await host.say({ t: "del", k: "x:*" }); await g1.say({ t: "get", k: "x:1:0" });
    expect(g1.last("del").k === "x:*" && !!g1.last("none"), "room: a family of slots taken out");
    await host.say({ t: "put", k: "big", v: "aa." + "b".repeat(100 * 1024) });
    expect(host.last("err").k === "big", "room: a slot too long is refused");
    const g1b = await roomWs(rc, K.pass, "phone-aaaa");
    expect(g1.closed === 4003 && !!g1b.slots()["m:phone-aaaa"] && host.last("who").on.length === 2, "room: the same phone again: the one before goes, its answers are there");
    const crowd = []; for (let i = 0; i < 12; i++) crowd.push(await roomWs(rc, K.pass, "phone-crowd" + i));
    expect(crowd.filter((x) => x.closed === 4005).length === 2, "room: 12 phones at most, the next ones are told it is full");
    for (let i = 0; i < 70; i++) await g2.say({ t: "put", k: "m:phone-bbbb", v: await sealO({ i }) });
    expect(!!g2.last("slow"), "room: too many words in 5 seconds, slowed");
    const held = JSON.stringify(Object.fromEntries(remotes.get("room:" + rc).ctx.storage._m));
    expect(held.indexOf("Inception") < 0 && held.indexOf("Léa") < 0 && held.indexOf(rk) < 0 && held.indexOf(rh) < 0 && held.indexOf(K.pass) < 0 && held.indexOf(uidP) < 0, "room: what the server keeps has no title, no name, no key, no account");
    // the TV without a WebSocket (the lobby poster): the same, in one request
    r = await call("POST", "/v1/room/" + rc, { host: rh, put: { deck: await sealO({ r: "2" }) } });
    expect(r.status === 200 && r.j.on === 12 && (await openO(g1b.slots().deck)).r === "2", "room: written by a request, the phones have it at once");
    expect((await call("POST", "/v1/room/" + rc, { host: "y".repeat(32), end: true })).status === 404 && !g1b.closed, "room: not with another secret");
    r = await call("POST", "/v1/room/" + rc, { host: rh, end: true });
    expect(r.status === 200 && g1b.closed === 4004 && host.closed === 4004 && remotes.get("room:" + rc).ctx.storage._m.size === 0, "room: ended by the TV: everybody out, nothing kept");
    expect((await roomWs(rc, K.pass, "phone-aaaa")).closed === 4004, "room: and nobody comes back");
    // its life: 6 hours, then nothing; the lobby poster's goes on while it is used
    const nowWas = Date.now, at = (h) => { Date.now = () => nowWas() + h * 3600000; };
    const rc2 = (await openRoom("choose", tokP)).j.code, rc3 = (await openRoom("lobby", tokP)).j.code;
    await call("POST", "/v1/room/" + rc2, { host: rh, put: { deck: await sealO({}) } });
    at(6.1); await remotes.get("room:" + rc2).obj.alarm();
    expect(remotes.get("room:" + rc2).ctx.storage._m.size === 0, "room: over after 6 hours, all it held with it");
    at(80 * 24); r = await call("POST", "/v1/room/" + rc3, { host: rh, put: { now: await sealO({}) } });
    at(160 * 24); await remotes.get("room:" + rc3).obj.alarm();
    const still = (await call("POST", "/v1/room/" + rc3, { host: rh })).status;
    at(260 * 24); await remotes.get("room:" + rc3).obj.alarm();
    expect(r.status === 200 && still === 200 && (await call("POST", "/v1/room/" + rc3, { host: rh })).status === 404, "room: the lobby poster's lives 90 days after its last use");
    Date.now = nowWas;
    // a screen that shows a code: the room's key sealed for it alone
    const pk = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
    r = await call("POST", "/v1/room/pair", { pub: JSON.stringify(await S.exportKey("jwk", pk.publicKey)) });
    const pid = r.j.id, pcode = r.j.code;
    expect((await call("GET", "/v1/room/pair/" + pid)).j.status === "waiting" && (await call("GET", "/v1/link/code/" + pcode, null, tokP)).status === 404 && (await call("POST", "/v1/link/approve", { code: pcode, box: { ct: "x" } }, tokP)).status === 404, "pair: the screen waits with its code, which signs nothing in");
    expect((await call("GET", "/v1/room/pair/code/" + pcode)).status === 401 && (await call("GET", "/v1/room/pair/code/QQQQQQ", null, tokP)).status === 404, "pair: read by a signed in Supporter only, a wrong code is 404");
    expect((await call("GET", "/v1/room/pair/code/" + pcode, null, tokP)).j.pub.indexOf("P-256") > 0 && (await call("POST", "/v1/room/pair/approve", { code: pcode, box: { epub: {}, iv: "a", ct: "b" } }, tokP)).status === 200, "pair: the TV sends the box");
    r = await call("GET", "/v1/room/pair/" + pid);
    expect(r.j.status === "done" && r.j.box.ct === "b" && (await call("GET", "/v1/room/pair/" + pid)).j.status === "expired", "pair: given once");

    // (2.5) Talk While You Watch: a room of the kind "talk", the signals of the phones, the opener takes one out
    {
        await admin({ email: pe, plan: "lifetime" });
        const tk = await openRoom("talk", tokP), tc = tk.j.code, left = tk.j.exp - Date.now();
        expect(tk.status === 200 && left > 5.9 * 3600000, "talk: a Supporter opens one, for 6 hours");
        const th = await roomWs(tc, K.pass, "tv-screen-1", rh);
        const ph = [];
        for (let i = 1; i <= 6; i++) ph.push(await roomWs(tc, K.pass, "phone-" + i + "xxxx"));
        expect(ph.every((x) => x.status === 101 && !x.closed), "talk: six phones come in, free, with no account");
        const seven = await roomWs(tc, K.pass, "phone-7xxxx");
        expect(seven.closed === 4005, "talk: the seventh is refused (full, 4005)");
        expect(th.last("who").on.length === 6 && th.last("who").host, "talk: the TV sees the six");
        const sealed = await sealO({ n: "Léa", s: "sess1", mu: false, sig: [{ i: "x", to: "phone-2xxxx", ts: "sess2", k: "o", fs: "sess1", d: "v=0 o=- 1 1 IN IP4 192.168.1.20 a=candidate:1 1 udp 2122260223 192.168.1.20 54321 typ host" }] });
        await ph[0].say({ t: "put", k: "m:phone-1xxxx", v: sealed });
        expect(!!ph[1].last("put") && ph[1].last("put").k === "m:phone-1xxxx" && ph[5].last("put").v === sealed, "talk: a phone's signals reach the others by its own slot");
        await ph[1].say({ t: "put", k: "m:phone-1xxxx", v: sealed });
        expect(!ph[0].got.some((g) => g.t === "put" && g.k === "m:phone-1xxxx"), "talk: a phone cannot write another one's slot");
        const stranger = await roomWs(tc, "z".repeat(32), "phone-9xxxx");
        expect(stranger.closed === 4004 && !stranger.got.length, "talk: the code without the key is refused, and told nothing");
        const held2 = JSON.stringify(Object.fromEntries(remotes.get("room:" + tc).ctx.storage._m));
        expect(held2.indexOf("192.168") < 0 && held2.indexOf("Léa") < 0 && held2.indexOf("v=0") < 0 && held2.indexOf(rk) < 0, "talk: what the server keeps has no address, no name, no signal in clear");
        await th.say({ t: "put", k: "kick", v: await sealO({ ids: ["phone-3xxxx"] }) });
        await th.say({ t: "kick", m: "phone-3xxxx" });
        expect(ph[2].closed === 4006 && !ph[3].closed && th.last("who").on.length === 5, "talk: the opener takes one out: its socket is closed, the others stay");
        const back = await roomWs(tc, K.pass, "phone-3xxxx");
        expect(back.closed === 4006, "talk: the one taken out cannot come back with the same number");
        await ph[3].say({ t: "kick", m: "phone-1xxxx" });
        expect(!ph[0].closed, "talk: a phone cannot take another one out");
        await ph[0].say({ t: "end" });
        expect(!th.closed && !ph[1].closed, "talk: a phone cannot close the room");
        await th.say({ t: "end" });
        expect(th.closed === 4004 && ph[1].closed === 4004 && remotes.get("room:" + tc).ctx.storage._m.size === 0, "talk: closed by the opener: all out, nothing kept");
        const lite = await openRoom("talk", tokP), lr = remotes.get("room:" + lite.j.code), m0 = lr.obj ? 1 : 0;
        const nowW = Date.now; Date.now = () => nowW() + 5.9 * 3600000;
        const th2 = await roomWs(lite.j.code, K.pass, "tv-screen-1", rh); await th2.say({ t: "ping" }).catch(() => {});
        Date.now = () => nowW() + 6.1 * 3600000; await lr.obj.alarm();
        Date.now = nowW;
        expect(lr.ctx.storage._m.size === 0, "talk: over after 6 hours even when it was used (it is not prolonged)");
    }
    let opened = 0, slowed = 0; for (let i = 0; i < 32; i++) { const z = await openRoom("choose", tokP); if (z.status === 200) opened++; else if (z.status === 429) slowed++; }
    expect(opened > 0 && opened <= 30 && slowed >= 2, "room: 30 an hour per account, then 429");
    await admin({ email: pe, plan: "free" });
    for (const pg of ["/choose?c=ABC234", "/subs?c=ABC234", "/lobby", "/talk?c=ABC234"]) {
        const x = await worker.fetch(new Request("https://accounts" + pg), env), html = await x.text(), js = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>")), csp = x.headers.get("content-security-policy");
        let okJs = true; try { new Function(js); } catch (e) { okJs = false; console.log(e.message); }
        expect(x.status === 200 && /connect-src 'self' wss:\/\/accounts;/.test(csp) && okJs && !/=>|`|\b(let|const|async)\s/.test(js), "page " + pg.split("?")[0] + ": served, its script reads, on old phones too");
    }
    if (!ok) console.log("SOME FAILED (party, move, plan or rooms)");
    process.exit(ok ? 0 : 1);
}

const srv = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    // (2.5) this test server only: what the rooms' storage holds, as it is kept (sealed)
    if (req.url === "/__rooms") { res.end(JSON.stringify([...remotes.entries()].filter(([k]) => /^room:/.test(k)).map(([k, o]) => ({ room: k, kept: Object.fromEntries(o.ctx.storage._m) })), null, 1)); return; }
    const r = await worker.fetch(new Request("http://127.0.0.1:" + port + req.url, { method: req.method, headers: req.headers, body: ["GET", "HEAD", "OPTIONS"].includes(req.method) ? undefined : Buffer.concat(chunks) }), env);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
});
/* (2.3) a WebSocket (js/remote.js): the handshake and the frames done here (text, ping, close; the screens' messages
   are small), the rest by worker.js and its Durable Object */
srv.on("upgrade", async (req, socket) => {
    socket.on("error", () => {});
    const r = await worker.fetch(new Request("http://127.0.0.1:" + port + req.url, { method: "GET", headers: req.headers }), env);
    if (!r.webSocket) {
        const t = await r.text();
        socket.end("HTTP/1.1 " + r.status + " No\r\nContent-Type: application/json\r\nContent-Length: " + Buffer.byteLength(t) + "\r\nConnection: close\r\n\r\n" + t);
        return;
    }
    const accept = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\nSec-WebSocket-Protocol: " + String(req.headers["sec-websocket-protocol"] || "").split(",")[0].trim() + "\r\n\r\n");
    const client = r.webSocket;
    const frame = (op, data) => {
        const n = data.length, h = n < 126 ? Buffer.from([128 | op, n]) : n < 65536 ? Buffer.from([128 | op, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([128 | op, 127]), Buffer.alloc(8)]);
        if (n >= 65536) h.writeBigUInt64BE(BigInt(n), 2);
        return Buffer.concat([h, data]);
    };
    client.onsend = (t) => { try { socket.write(frame(1, Buffer.from(t))); } catch (e) {} };
    client.onclose = (code) => { try { const b = Buffer.alloc(2); b.writeUInt16BE(code || 1000); socket.write(frame(8, b)); socket.end(); } catch (e) {} };
    linked(client);
    let buf = Buffer.alloc(0);
    socket.on("data", (d) => {
        buf = Buffer.concat([buf, d]);
        for (;;) {
            if (buf.length < 2) return;
            const op = buf[0] & 15, masked = buf[1] & 128;
            let len = buf[1] & 127, at = 2;
            if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; }
            else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
            const mask = masked ? buf.subarray(at, at + 4) : null;
            if (masked) at += 4;
            if (buf.length < at + len) return;
            const data = Buffer.from(buf.subarray(at, at + len));
            buf = buf.subarray(at + len);
            if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
            if (op === 1) said(client, data.toString("utf8"));
            else if (op === 9) socket.write(frame(10, data));
            else if (op === 8) { const code = data.length >= 2 ? data.readUInt16BE(0) : 1005; try { socket.write(frame(8, data.subarray(0, 2))); socket.end(); } catch (e) {} gone(client, code); }
        }
    });
    socket.on("close", () => gone(client, 1006));
});
srv.listen(port, "0.0.0.0", () => console.log("APL TV accounts (test, in memory) on http://127.0.0.1:" + port));

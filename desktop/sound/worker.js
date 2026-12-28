/* (3.0, #96, #122) The Dolby sound of a movie, decoded beside the page (a Worker): takes the frames from relay.js as they come
   (a channel's: from page.js itself, "fed"), decodes them (ac3.js) and hands the sound to the player (player.js, an AudioWorklet), a few seconds ahead of the picture and
   no more. page.js says from where, and starts again from another place at each seek. */
"use strict";
importScripts("ac3tables.js", "ac3.js");
const AHEAD = 3;                                                      // seconds decoded in advance
let port = null, run = 0, at = 0, wake = null, stop = null, fed = [], more = null;

onmessage = (e) => {
    const m = e.data;
    if (m.port) { port = m.port; port.onmessage = (x) => { if (x.data.n === run) { at = x.data.at; if (wake) { const w = wake; wake = null; w(); } } }; }
    if (m.f && m.n === run) { for (const x of m.f) fed.push(x); if (more) { const w = more; more = null; w(); } return; }
    if (m.stop || m.start) { fed = []; if (more) { const w = more; more = null; w(); } run = m.start ? m.start.n : run + 1; if (stop) stop.abort(); stop = null; if (wake) { const w = wake; wake = null; w(); } }
    if (m.start) go(m.start);
};

async function go(o) {
    const n = o.n, ctl = stop = new AbortController(), dec = APLAc3.create(o.out);
    let next = -1, told = false, have = new Uint8Array(0);
    at = o.t;
    // one block of the file: a frame, or several short ones (E-AC-3), or a frame and its extra channels
    const block = (t, b) => {
        let off = 0;
        if (next < 0 || Math.abs(t - next) > 0.02) next = t;          // (a container rounds its times to the millisecond)
        while (off + 6 <= b.length) {
            const len = APLAc3.frameLength(b, off, b.length - off);
            if (len < 0 || off + len > b.length) { off++; continue; }
            const k = dec.decode(b, off, b.length - off);
            off += len;
            if (k <= 0) continue;
            if (!told && dec.decoded) { told = true; postMessage({ n, first: true, rate: dec.rate, channels: dec.channels, eac3: dec.eac3, t: next }); }
            const ch = dec.out.map((c) => c.slice(0, k));
            port.postMessage({ n, t: next, rate: dec.rate, ch }, ch.map((c) => c.buffer));
            next += k / dec.rate;
        }
        if (!told && dec.bad > 60) { told = true; postMessage({ n, bad: true }); }
    };
    const ahead = async () => { while (next > at + AHEAD && n === run) await new Promise((ok) => { wake = ok; }); return n === run; };
    if (!o.url) {
        for (;;) {
            while (!fed.length && n === run) await new Promise((ok) => { more = ok; });
            if (n !== run) return;
            const x = fed.shift();
            block(x.t, x.d);
            if (!(await ahead())) return;
        }
    }
    try {
        const r = await fetch(o.url, { signal: ctl.signal, cache: "no-store" });
        if (!r.ok) throw new Error("HTTP " + r.status);
        const rd = r.body.getReader();
        for (;;) {
            const x = await rd.read();
            if (n !== run) return;
            if (x.done) break;
            if (have.length) { const j = new Uint8Array(have.length + x.value.length); j.set(have); j.set(x.value, have.length); have = j; } else have = x.value;
            let i = 0;
            while (have.length - i >= 12) {
                const v = new DataView(have.buffer, have.byteOffset + i), size = v.getUint32(0, true), t = v.getFloat64(4, true);
                if (!size) { port.postMessage({ n, end: true }); postMessage({ n, end: true }); return; }
                if (have.length - i < 12 + size) break;
                block(t, have.subarray(i + 12, i + 12 + size));
                i += 12 + size;
                if (!(await ahead())) return;
            }
            have = have.subarray(i);
        }
        if (n === run) postMessage({ n, cut: true });
    } catch (e) { if (n === run) postMessage({ n, cut: true, why: String(e && e.message || e) }); }
}

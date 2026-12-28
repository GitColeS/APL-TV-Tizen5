/* (3.0, #96, #122) Plays the decoded Dolby sound in time with the picture (an AudioWorklet, page.js drives it).
   It is told where the picture is ("anchor": the media time heard at a time of this audio clock, and the speed) and keeps its
   own place in the sound:
   - a small difference (two clocks never run exactly alike) is caught up by reading very slightly faster or slower, 0.8 % at
     most and only for a moment, which is not heard; at rest the samples go out untouched;
   - a larger one (12 to 60 ms) by one splice where the two places of the sound look alike, as at other speeds;
   - a big one (a seek, a stop) by a jump with a fade out and in of 5 ms: never a click;
   - another speed than normal (1.25x, 1.5x...) keeps the voices' pitch: short pieces of sound, each taken where it carries on
     best from the one before (waveform similarity overlap-add), so it follows the picture by itself. */
"use strict";
const N = 128, CAP = 1 << 19, MASK = CAP - 1;                         // 10.9 s at 48 kHz

registerProcessor("apl-sound", class extends AudioWorkletProcessor {
    constructor(o) {
        super();
        const p = o.processorOptions || {};
        this.ch = p.channels || 2;
        this.ring = Array.from({ length: this.ch }, () => new Float32Array(CAP));
        this.n = 0; this.want = 0; this.held = [];                    // the run that plays, the one asked for and its sound waiting
        this.clear();
        this.a = null;                                                // the anchor: { off, r, play }: media time = off + clock * r
        this.pos = 0; this.g = 0; this.on = false; this.leaving = false; this.fixing = false;
        this.fade = 1 / (0.005 * sampleRate);
        this.H = Math.round(0.012 * sampleRate); this.S = Math.round(0.010 * sampleRate);
        this.out = Array.from({ length: this.ch }, () => new Float32Array(this.H)); this.left = 0; this.nat = -1;
        this.win = Float32Array.from({ length: this.H }, (x, i) => 0.5 - 0.5 * Math.cos(Math.PI * (i + 0.5) / this.H));
        this.mix = new Float32Array(2 * this.S + 2 * this.H + 8);
        this.cut = 0; this.tick = 0; this.jumps = 0; this.starved = 0;
        this.port.onmessage = (e) => {
            const m = e.data;
            if (m.port) { this.src = m.port; this.src.onmessage = (x) => this.take(x.data); }
            if (m.anchor) this.a = m.anchor;
            if (m.run) { this.want = m.run; this.held = []; this.leaving = true; }
            if (m.close) this.over = true;
        };
    }
    clear() { this.t0 = -1; this.end = 0; this.start = 0; this.last = false; }
    take(m) {
        if (m.n === this.want && m.n !== this.n) { this.held.push(m); return; }
        if (m.n !== this.n) return;
        if (m.end) { this.last = true; return; }
        const k = m.ch[0].length;
        if (this.t0 < 0) { this.t0 = m.t; this.end = this.start = 0; }
        let i = Math.round((m.t - this.t0) * sampleRate), from = 0;
        if (Math.abs(i - this.end) <= 3) i = this.end;
        if (i > this.end) {                                           // a hole in the sound: silence
            if (i - this.end > CAP / 2) { this.t0 = m.t; this.end = this.start = i = 0; }
            else for (const r of this.ring) for (let j = this.end; j < i; j++) r[j & MASK] = 0;
        } else if (i < this.end) { from = this.end - i; i = this.end; if (from >= k) return; }
        for (let c = 0; c < this.ch; c++) {
            const r = this.ring[c], s = m.ch[c] || m.ch[0], at = i & MASK, l = k - from, a = Math.min(l, CAP - at);
            r.set(s.subarray(from, from + a), at);
            if (a < l) r.set(s.subarray(from + a), 0);
        }
        this.end = i + k - from;
        this.start = Math.max(this.start, this.end - CAP + 4096);
    }
    process(ins, outs) {
        if (this.over) return false;
        const o = outs[0], a = this.a;
        if (this.want !== this.n && this.g === 0) {                   // the new place asked for, once the old sound has faded
            this.n = this.want; this.clear(); this.on = false; this.leaving = false; this.left = 0; this.nat = -1;
            const h = this.held; this.held = [];
            for (const m of h) this.take(m);
        }
        const play = !!a && a.play && this.t0 >= 0;
        const tgt = play || (a && this.t0 >= 0) ? (a.off + currentTime * a.r - this.t0) * sampleRate : 0;
        if (this.on && !(a && a.play)) this.leaving = true;
        if (!this.on && play && this.g === 0) {
            const p = Math.round(tgt), room = this.H * 4;
            if (p >= this.start && p + room < this.end) { this.on = true; this.leaving = false; this.pos = p; this.fixing = false; this.left = 0; this.nat = -1; }
            else if (p >= this.end && !this.last) this.starved++;
        }
        if (this.on) {
            const same = Math.abs(a.r - 1) < 0.001, e = Math.abs(tgt - (this.nat >= 0 ? this.nat : this.pos)) / sampleRate;
            const splice = same && this.left === 0 && !this.leaving && this.g === 1 && e > 0.012 && e < 0.06 && currentTime - this.cut > 0.4 && Math.max(tgt, this.pos) + this.S + 4 * this.H < this.end;
            if (splice) { this.cut = currentTime; this.nat = Math.round(this.nat >= 0 ? this.nat : this.pos); this.piece(tgt); }
            if (same && this.left === 0) this.steady(o, tgt); else this.stretched(o, a);
        } else for (const c of o) c.fill(0);
        if (this.on && this.leaving && this.g === 0) { this.on = false; this.leaving = false; }
        if (++this.tick % 32 === 0) {                                 // about 12 times a second
            const at = this.on ? this.t0 + this.pos / sampleRate : a ? a.off + currentTime * a.r : 0;
            if (this.src) this.src.postMessage({ n: this.n, at });
            this.port.postMessage({ n: this.n, at, on: this.on, ahead: this.t0 < 0 ? 0 : (this.end - (this.on ? this.pos : tgt)) / sampleRate, err: this.on ? (this.pos - tgtNow(tgt)) / sampleRate : 0, jumps: this.jumps, starved: this.starved, ctx: currentTime });
        }
        return true;
        function tgtNow(t) { return t + N * (a ? a.r : 1); }
    }
    /* the normal speed: the samples as they are, or read a hair faster or slower */
    steady(o, tgt) {
        if (this.nat >= 0) { this.pos = this.nat; this.nat = -1; }    // back from another speed: carries on where it was
        const e = tgt - this.pos, ms = sampleRate / 1000;
        let step = 1;
        if (Math.abs(e) > 60 * ms) { if (!this.leaving) this.jumps++; this.leaving = true; }
        else if (this.fixing ? Math.abs(e) > 1.5 * ms : Math.abs(e) > 6 * ms) { this.fixing = true; step = 1 + Math.max(-0.008, Math.min(0.008, e / (150 * ms))); }
        else this.fixing = false;
        const whole = this.pos === Math.floor(this.pos);
        if (!this.fixing && !whole) step = (Math.round(this.pos + N) - this.pos) / N;      // back onto the samples themselves
        if (this.end - this.pos < N + 8 + 1 / this.fade) this.leaving = true;              // nothing left: fades before it stops
        const p0 = this.pos;
        let g = this.g;
        for (let c = 0; c < o.length; c++) {
            const r = this.ring[Math.min(c, this.ch - 1)], d = o[c];
            g = this.g;
            for (let i = 0; i < N; i++) {
                g = this.leaving ? Math.max(0, g - this.fade) : Math.min(1, g + this.fade);
                let v;
                if (step === 1 && whole) v = r[(p0 + i) & MASK];
                else {
                    const p = p0 + i * step, k = Math.floor(p), f = p - k, x0 = r[(k - 1) & MASK], x1 = r[k & MASK], x2 = r[(k + 1) & MASK], x3 = r[(k + 2) & MASK];
                    const c1 = 0.5 * (x2 - x0), c2 = x0 - 2.5 * x1 + 2 * x2 - 0.5 * x3, c3 = 0.5 * (x3 - x0) + 1.5 * (x1 - x2);
                    v = ((c3 * f + c2) * f + c1) * f + x1;
                }
                d[i] = v * g;
            }
        }
        this.g = g;
        this.pos = step === 1 && whole ? p0 + N : !this.fixing && !whole ? Math.round(p0 + N * step) : p0 + N * step;
    }
    /* another speed, the pitch kept */
    stretched(o, a) {
        let i = 0;
        while (i < N) {
            if (this.left === 0) {
                if (i === 0 && Math.abs(a.r - 1) < 0.001) { this.steady(o, (a.off + currentTime * a.r - this.t0) * sampleRate); return; }
                this.piece((a.off + (currentTime + i / sampleRate) * a.r - this.t0) * sampleRate);
            }
            const k = Math.min(N - i, this.left), from = this.H - this.left;
            let g = this.g;
            for (let c = 0; c < o.length; c++) {
                const s = this.out[Math.min(c, this.ch - 1)], d = o[c];
                g = this.g;
                for (let j = 0; j < k; j++) { g = this.leaving ? Math.max(0, g - this.fade) : Math.min(1, g + this.fade); d[i + j] = s[from + j] * g; }
            }
            this.g = g; this.left -= k; i += k;
        }
        this.pos = this.nat - this.left * a.r;
    }
    piece(tgt) {
        const H = this.H, S = this.S, ring = this.ring;
        if (this.nat < 0) this.nat = Math.round(this.pos);
        let want = Math.round(tgt), pick = want;
        if (Math.abs(want - this.nat) > 0.25 * sampleRate) this.jumps++;
        if (Math.max(want + S, this.nat) + 2 * H >= this.end || want - S < this.start) { this.leaving = true; want = Math.max(this.start + S, Math.min(want, this.end - S - 2 * H)); pick = want; }
        if (Math.abs(want - this.nat) <= S / 2 && Math.abs(want - this.nat) < 48) pick = this.nat;
        else {
            // where the sound looks most like what would have come next
            const L = ring[0], R = ring[Math.min(1, this.ch - 1)], C = this.ch > 2 ? ring[2] : null, from = want - S, m = this.mix, len = 2 * S + H;
            for (let j = 0; j < len; j++) { const q = (from + j) & MASK; m[j] = L[q] + R[q] + (C ? C[q] : 0); }
            const ref = new Float32Array(H);
            for (let j = 0; j < H; j++) { const q = (this.nat + j) & MASK; ref[j] = L[q] + R[q] + (C ? C[q] : 0); }
            const score = (d, st) => { let x = 0, y = 1e-9; for (let j = 0; j < H; j += st) { const v = m[d + j]; x += v * ref[j]; y += v * v; } return x / Math.sqrt(y); };
            let best = -Infinity, at = S;
            for (let d = 0; d <= 2 * S; d += 6) { const s = score(d, 4); if (s > best) { best = s; at = d; } }
            const c0 = at; best = -Infinity;
            for (let d = Math.max(0, c0 - 6); d <= Math.min(2 * S, c0 + 6); d++) { const s = score(d, 2); if (s > best) { best = s; at = d; } }
            pick = from + at;
        }
        for (let c = 0; c < this.ch; c++) {
            const r = ring[c], d = this.out[c], w = this.win;
            for (let j = 0; j < H; j++) d[j] = r[(this.nat + j) & MASK] * (1 - w[j]) + r[(pick + j) & MASK] * w[j];
        }
        this.nat = pick + H; this.left = H;
    }
});

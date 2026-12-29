/* The relay observes video timestamps without changing the stream. */
const fs = require('fs'), vm = require('vm'), assert = require('assert'), EventEmitter = require('events');
const code = fs.readFileSync('app/service/service.js', 'utf8');
let now = 100000, pending = [], logs = [];
const DateMock = { now: () => now };
const context = { Buffer, Date: DateMock, log: s => logs.push(s),
    setTimeout: fn => { const t = { fn }; pending.push(t); return t; },
    clearTimeout: t => { pending = pending.filter(x => x !== t); } };
const x = vm.runInNewContext(code.slice(code.indexOf('function relayFrameRate('), code.indexOf('var pxHeaders =')) +
    '({ relayFrameRate: relayFrameRate, relayFrameSample: relayFrameSample, watchRelayFrames: watchRelayFrames, relayFps: relayFps })', context);
function ptsBytes(pts) {
    return [0x21 | (Math.floor(pts / 1073741824) << 1), Math.floor(pts / 4194304) & 255,
        ((Math.floor(pts / 32768) & 127) << 1) | 1, Math.floor(pts / 128) & 255, ((pts & 127) << 1) | 1];
}
function transport(count, step) {
    const packets = [];
    for (let i = 0; i < count; i++) {
        const b = Buffer.alloc(188, 0xff);
        Buffer.from([0x47, 0x41, 0x00, 0x10, 0, 0, 1, 0xe0, 0, 0, 0x80, 0x80, 5].concat(ptsBytes(i * step))).copy(b);
        packets.push(b);
    }
    return Buffer.concat(packets);
}
function sample(b) { let fps = -1; const s = x.relayFrameSample(n => { fps = n; });
    for (let i = 0; i < b.length; i += 719) s.push(b.slice(i, i + 719)); s.finish(); return fps; }
assert.strictEqual(sample(transport(64, 3600)), 25);
assert.strictEqual(sample(transport(64, 1500)), 60);
assert.strictEqual(sample(Buffer.from('FRAME-RATE=60')), 0);
const gaps = []; let pts = 0;
for (let i = 0; i < 50; i++) { gaps.push(pts); pts += i % 7 === 0 ? 7200 : 3600; }
assert.strictEqual(x.relayFrameRate(gaps), 25);
// Actual observed gap counts from a feed that rounds each timestamp to milliseconds.
const rounded = [0]; let clock = 0;
for (const d of [].concat(Array(42).fill(1530), Array(19).fill(1440), Array(2).fill(2970))) { clock += d; rounded.push(clock); }
assert.ok(Math.abs(x.relayFrameRate(rounded) - 59.94) < 0.1);
assert.strictEqual(x.relayFrameRate([0,1800,3900,4720,6040,9800,11400,16600,19100,23041,27230,28768,32000]), 0);
const up = new EventEmitter(); x.watchRelayFrames(up, 'test0001');
up.emit('data', Buffer.alloc(65536));
assert.strictEqual(x.relayFps.test0001.fps, 0);
assert.strictEqual(pending.length, 1);
now += 8000; pending.shift().fn();
up.emit('data', transport(64, 3600));
assert.strictEqual(x.relayFps.test0001.fps, 25);
up.emit('end'); assert.strictEqual(pending.length, 0); assert.strictEqual(up.listenerCount('data'), 0);
console.log('FPS sampling: timing gaps, retry, stream cleanup and unreliable inputs passed.');

/* Holding OK on Search's Delete key repeats, without changing other OK actions. */
const fs = require('fs'), vm = require('vm'), assert = require('assert');
let time = 10000, jobs = [], id = 0;
function later(fn, ms) { const job = { id: ++id, at: time + ms, fn }; jobs.push(job); return job.id; }
function cancel(n) { jobs = jobs.filter(j => j.id !== n); }
function advance(ms) { const end = time + ms; for (;;) { jobs.sort((a,b)=>a.at-b.at); if (!jobs.length || jobs[0].at > end) break; const j = jobs.shift(); time = j.at; j.fn(); } time = end; }
const events = {}, TV = { sound: { select(){}, back(){} }, DEV:false };
const window = { TV, addEventListener:(name,fn)=>{events[name]=fn;} };
const ctx = { window, document:{ activeElement:null, querySelectorAll:()=>[] }, Date:{now:()=>time}, setTimeout:later, clearTimeout:cancel };
vm.runInNewContext(fs.readFileSync('app/js/nav.js','utf8'),ctx);
function fire(type, keyCode, repeat) { events[type]({ keyCode, repeat:!!repeat, timeStamp:time, preventDefault(){} }); }
let deleted=0, keyActions=0;
const scr={ canRepeatOk:()=>true, repeatOk:()=>deleted++, canRepeatKey:c=>c===8, key:()=>keyActions++ };
// Exercise the real shell wrapper: the navigation stack holds it, not Search directly.
const app = fs.readFileSync('app/js/app.js','utf8'), a = app.indexOf('    var screen = {'), b = app.indexOf('    function askQuit()',a);
const shellCtx = { TV, focusOn:'view', current:'search', viewOf:()=>scr, clearTimeout:cancel, setTimeout:later };
const shell = vm.runInNewContext(app.slice(a,b) + '\nscreen', shellCtx);
TV.pushNav(shell);
fire('keydown',13); advance(100); fire('keyup',13); advance(60); assert.strictEqual(deleted,1);
fire('keydown',13); advance(500); advance(260); fire('keyup',13); advance(60);
assert.strictEqual(deleted,5); advance(1000); assert.strictEqual(deleted,5);
fire('keydown',13); advance(150); fire('keyup',13); advance(20); fire('keydown',13,true); advance(350);
assert.strictEqual(deleted,7); fire('keyup',13); advance(60); advance(1000); assert.strictEqual(deleted,7);
fire('keydown',8); advance(500); fire('keydown',8,true); assert.strictEqual(keyActions,2); fire('keyup',8);
TV.popNav(shell);
let normal=0; const other={ok:()=>normal++}; TV.pushNav(other);
fire('keydown',13); fire('keydown',13,true); fire('keyup',13); advance(60); assert.strictEqual(normal,1);
console.log('Search delete: short press, hold, repeated key pairs, keyup and normal OK passed.');

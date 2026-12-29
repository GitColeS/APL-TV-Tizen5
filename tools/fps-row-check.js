/* The frame-rate row starts and stops relay measurement. */
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const s = fs.readFileSync('app/js/osd.js','utf8'), a=s.indexOf('    function infoItems()'), b=s.indexOf('    /* Picture Size:',a);
let current={opts:{}}, stats={}, started=0, stopped=0, clock=100000;
const player={stats:()=>stats,current:()=>current,canMeasureFps:()=>!current.opts._fpsDirect,measureFps:()=>{started++;return Promise.resolve(true);},stopFpsRelay:()=>{stopped++;}};
const ctx={TV:{player,quality:{why:()=>''},toast:()=>{}},T:(x,p)=>p?x.replace('{n}',p.n):x,Date:{now:()=>clock},codecName:()=>'',chName:()=>'',mbps:()=>'',streamQ:null,qctx:()=>null};
const items=vm.runInNewContext(s.slice(a,b)+'\ninfoItems',ctx);
let list=items(), row=list.find(x=>x.label==='Frame Rate');
assert.strictEqual(row.value,'Unavailable'); assert.ok(row.sub.includes('Measure FPS')); row.run(); assert.strictEqual(started,1);
current={opts:{_fpsDirect:'original',_fpsMeasureAt:clock}};
list=items(); row=list.find(x=>x.label==='Frame Rate'); assert.strictEqual(row.value,'Measuring…'); row.run(); assert.strictEqual(stopped,1);
stats={estimatedFps:59.94}; list=items(); row=list.find(x=>x.label==='Estimated Stream FPS'); assert.strictEqual(row.value,'59.94 fps'); row.run(); assert.strictEqual(stopped,2);
assert.ok(!list.some(x=>x.label==='Return to Direct Playback')); assert.ok(!list.some(x=>x.label==='Measure FPS Through the Helper'));
stats={}; clock+=13000; assert.strictEqual(items().find(x=>x.label==='Frame Rate').value,'Unavailable');
console.log('FPS row: start, measuring, estimated value, return to direct playback and unavailable passed.');

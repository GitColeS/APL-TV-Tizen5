/* Search additions stay in the live catalog without rebuilding the full library. */
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const code = fs.readFileSync('app/js/data.js', 'utf8');
const start = code.indexOf('    function mergePortalItems('), end = code.indexOf('    function keepPortalFound(', start);
const old = { id: 'p|m1', cat: 'p:1', title: 'Catching Fire' }, found = { id: 'p|m2', cat: 'p:1', title: 'Catching Fire' };
const cat = { id: 'p:1', kind: 'movie', name: 'Hidden', count: 0, off: true };
const part = { cats: [{ id: 'p:1', kind: 'movie', name: 'Hidden' }], items: [old] };
const m = { cats: [cat], items: [], byCat: {}, byId: { parts: { p: part } } };
const ctx = { merged: { movies: m }, sourceOf: () => ({ id: 'p', type: 'stalker' }), forProfile: () => true,
    sources: () => [{ id: 'p' }], notDebrid: () => true, TV: { pref: () => true }, S: { sortCategories: a => a },
    inOrder: a => a, applyOff: () => {}, prefolding: {}, forms: { movies: { blocks: [] } }, BLK: 4096,
    idxCache: {}, topLists: {}, genreLists: {}, trendLists: {}, oldMovies: null, refIndex: null,
    moreCats: {}, moreOrder: [], moreFound: {}, groupCache: {}, verIndex: null, vodGen: 0,
    idxWaiting: {}, topLoading: {}, trendLoading: {}, genreLoading: {}, portalSuffixCats: {} };
const merge = vm.runInNewContext(code.slice(start, end) + '\nmergePortalItems', ctx);
assert.strictEqual(merge('p', 'movies', part, [old, found]), 2);
assert.strictEqual(part.items.length, 2); assert.strictEqual(m.items.length, 2);
assert.strictEqual(m.byCat['p:1'].length, 2); assert.strictEqual(cat.count, 2);
assert.strictEqual(part.cats[0], cat); assert.strictEqual(cat.off, true);
assert.strictEqual(merge('p', 'movies', part, [old, found]), 0);
assert.strictEqual(part.items.length, 2); assert.strictEqual(m.items.length, 2);
const meta = fs.readFileSync('app/js/meta.js', 'utf8');
const a = meta.indexOf('    function providerSearchTitle('), b = meta.indexOf('    function cacheKey(', a);
let forced = false;
const lookup = vm.runInNewContext(meta.slice(a,b) + '\nproviderSearchTitle', {
    S: { title: n => ({ title: n, year: 2025 }) },
    TV: { data: { tidyPortalTitle: (src, title, force) => { forced = force; return title.replace(' - ENGLISH MOVIES', ''); } } }
});
const title = lookup({ src:'p', name:'Mr. Irrelevant - ENGLISH MOVIES' });
assert.strictEqual(title.title, 'Mr. Irrelevant'); assert.strictEqual(title.year, 2025); assert.strictEqual(forced, true);
console.log('Portal results: already-saved and new titles indexed once, hidden category preserved, clean metadata lookup.');
// The search-only reveal includes hidden categories while retaining other filters.
const sa = code.indexOf('    function searchRun(q, limit, hiddenOnly)'), sb = code.indexOf('    /* (beta)', sa);
const visibleItem = { id: 'v', title: 'Catching Fire', cat: 'visible' };
const hiddenItem = { id: 'h', title: 'Catching Fire', cat: 'hidden' };
const adultItem = { id: 'a', title: 'Catching Fire', cat: 'adult' };
const hiddenBlocked = { id: 'w', title: 'Catching Fire', cat: 'hidden', blocked: true };
const catById = { visible: { off:false }, hidden: { off:true }, adult: { off:true, adult:true } };
let kid = false;
const searchCtx = { S:{fold:s=>String(s).toLowerCase()}, TV:{pref:()=>false, profiles:{isKid:()=>kid}},
 merged:{live:{chans:[]},movies:{items:[visibleItem, hiddenItem, adultItem, hiddenBlocked]},series:{items:[]}},
 anyHidden:()=>true, catOf:x=>catById[x.cat], isHidden:(x,ignore)=>x.blocked || (!ignore && catById[x.cat].off),
 folded:x=>x.title.toLowerCase(), formScan:(kind,words,max,more,fit)=>searchCtx.merged[kind].items.filter(fit),
 moreFound:{q:null}, groupVersions:a=>a };
const search = vm.runInNewContext(code.slice(sa,sb) + '\nsearchRun',searchCtx);
assert.deepStrictEqual(Array.from(search('Catching Fire',40).movies,x=>x.id),['v']);
assert.deepStrictEqual(Array.from(search('Catching Fire',40,true).movies,x=>x.id),['h']);
kid = true; assert.strictEqual(search('Catching Fire',40,true).movies.length,0);
console.log('Hidden-category search: isolated to the request and respects adult, profile and individual hiding.');
const stalker = fs.readFileSync('app/js/stalker.js','utf8');
const pa = stalker.indexOf('                var categories = TV.data.catalogOf(src.id)[searchRequest.kind].cats'), pb = stalker.indexOf('                TV.log("portal search "',pa);
const filterCode = stalker.slice(pa,pb);
function portalFilter(hiddenOnly) {
    const categories = [{ id:'p:1', name:'Visible' }, { id:'p:2', name:'Hidden', off:true }, { id:'p:3', name:'Adult', off:true, adult:true }];
    const rows = [1,2,3].map(category_id=>({ name:'Catching Fire', category_id }));
    const ctx = { TV:{ data:{catalogOf:()=>({movies:{cats:categories}}),catNameHidden:()=>false}, pref:()=>false },
        searchRequest:{kind:'movies',query:'Catching Fire',hiddenOnly}, src:{id:'p'}, rows, typ:'vod', S:{fold:s=>s.toLowerCase()},
        out:{movies:{cats:[],items:[]},series:{cats:[],items:[]}}, addMovies:function(r,ct){ctx.out.movies.items.push(ct.id);}, addSeries:()=>{}, T:s=>s };
    vm.runInNewContext(filterCode,ctx); return ctx;
}
const ordinary = portalFilter(false), revealed = portalFilter(true);
assert.deepStrictEqual(Array.from(ordinary.out.movies.items),['p:1']); assert.strictEqual(ordinary.hidden,1);
assert.deepStrictEqual(Array.from(revealed.out.movies.items),['p:2']);
console.log('Portal filtering: only the requested category visibility is returned; adult restrictions remain.');

// An empty search is the trending screen, never the hidden-results view.
const searchCode = fs.readFileSync('app/js/search.js','utf8');
const ha = searchCode.indexOf('    function hiddenResultsActive()'), hb = searchCode.indexOf('    function portalSpin(',ha);
const hiddenCtx = { hiddenTerm:'', query:'' };
const active = vm.runInNewContext(searchCode.slice(ha,hb) + '\nhiddenResultsActive',hiddenCtx);
assert.strictEqual(active(), false); hiddenCtx.hiddenTerm='Catching Fire'; hiddenCtx.query='Catching Fire'; assert.strictEqual(active(),true);
hiddenCtx.query='Other'; assert.strictEqual(active(),false);
console.log('Trending cards: hidden-category labels only apply to an explicit hidden-results search.');

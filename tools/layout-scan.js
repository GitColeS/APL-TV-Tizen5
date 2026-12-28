/* layout-scan.js: the strict look at one page, run INSIDE the page (Playwright: page.evaluate(require("./layout-scan.js"), {}), or
   pasted in the console: scan({})). It gives back what touches, is glued, is cut, runs out of its box or of the screen, and what
   each button or card covers once it has the focus (it is focused in its turn, with the real TV.grow). Asked by the owner on
   2026-12-22: nothing of APL TV may overlap, in any language nor on any screen. How it was used then: every page and window of the
   app opened one by one (Settings by its rows' own functions), on TV 1920, phone 393 and 360, sideways, tablet, Chromium 56 and 76,
   in 9 languages. Always look at the pictures too: a page can pass and still be ugly.
   Known noise: what scrolls under a list's own buttons, a crest inside the passport's photo. */
// the strict look at a page: what touches, is glued, is cut, or is covered once its neighbour is focused. Runs in the page; returns [{k, a, b, t, r:[l,t,r,b]}]
module.exports = function scan(opt) {
    opt = opt || {};
    const W = innerWidth, H = innerHeight, out = [], U = opt.unit || 1;            // U: page points for one screen point of the layout
    if (!document.getElementById("__still")) { const s = document.createElement("style"); s.id = "__still"; s.textContent = "*,*::before,*::after{transition:none!important;animation-duration:0.001s!important;animation-delay:0s!important}"; document.head.appendChild(s); }
    const cs = new Map(), st = e => { let s = cs.get(e); if (!s) { s = getComputedStyle(e); cs.set(e, s); } return s; };
    const name = e => { const c = String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className || "").split(/\s+/).filter(x => x && !/^is-|^has-/.test(x)).slice(0, 2).join("."); return (c ? "." + c : e.tagName.toLowerCase()); };
    // the page on top: the highest full-screen child of <body> that says something (a window, the player, a title's page), else the view
    const kids = [...document.body.children].filter(e => { const s = st(e), r = e.getBoundingClientRect(); return s.position !== "static" && s.display !== "none" && s.visibility !== "hidden" && +s.opacity > 0.2 && r.width > W * 0.9 && r.height > H * 0.85 && r.left < W * 0.5 && r.right > W * 0.5 && !e.querySelector(".view.is-on") && !/toast|saver|bg/.test(e.id + e.className) && e.innerText && e.innerText.trim(); });
    kids.sort((a, b) => (parseInt(st(a).zIndex, 10) || 0) - (parseInt(st(b).zIndex, 10) || 0));
    const root = opt.root ? document.querySelector(opt.root) : kids.length ? kids[kids.length - 1] : document.body;
    if (!root) return out;
    const vis = new Map(), shown = e => { if (!e || e === document.documentElement) return true; if (vis.has(e)) return vis.get(e); const s = st(e); const v = s.display !== "none" && s.visibility !== "hidden" && +s.opacity >= 0.15 && shown(e.parentElement); vis.set(e, v); return v; };
    // the box that moves with e (a list that scrolls, a row that slides): two things in the same one keep their places from each other
    const movers = new Map(), mover = e => { if (!e || e === document.body) return document.body; if (movers.has(e)) return movers.get(e); const s = st(e); const m = /auto|scroll/.test(s.overflowY + s.overflowX) || s.position === "fixed" || (s.transform !== "none" && e.children.length > 3 && !/is-focused/.test(e.className)) ? e : mover(e.parentElement); movers.set(e, m); return m; };
    const clip = (e, r) => { let a = { l: r.l, t: r.t, r: r.r, b: r.b }; for (let x = e; x && x !== document.body; x = x.parentElement) { const s = st(x); if (s.overflowX !== "visible" || s.overflowY !== "visible") { const q = x.getBoundingClientRect(); a = { l: Math.max(a.l, q.left), t: Math.max(a.t, q.top), r: Math.min(a.r, q.right), b: Math.min(a.b, q.bottom) }; } } a.l = Math.max(a.l, 0); a.t = Math.max(a.t, 0); a.r = Math.min(a.r, W); a.b = Math.min(a.b, H); return a.r - a.l > 2 && a.b - a.t > 2 ? a : null; };
    // cut by what is around it, up to the box that moves with it: a name shortened by "..." ends where it is seen to end
    const near = (e, r) => { const m = mover(e); let a = { l: r.l, t: r.t, r: r.r, b: r.b }; for (let x = e; x && x !== m && x !== document.body; x = x.parentElement) { const s = st(x); if (s.overflowX !== "visible" || s.overflowY !== "visible") { const q = x.getBoundingClientRect(); a = { l: Math.max(a.l, q.left), t: Math.max(a.t, q.top), r: Math.min(a.r, q.right), b: Math.min(a.b, q.bottom) }; } } return a.r - a.l > 2 && a.b - a.t > 2 ? a : null; };
    const topmost = (e, a) => { const h = document.elementsFromPoint((a.l + a.r) / 2, (a.t + a.b) / 2); for (const k of h) { if (k === e || e.contains(k) || k.contains(e)) return true; const s = st(k); const al = /rgba?\(([^)]+)\)/.exec(s.backgroundColor), v = al ? (al[1].split(",").length > 3 ? +al[1].split(",")[3] : 1) : 0; if (v > 0.8 || (s.backgroundImage !== "none" && k.getBoundingClientRect().width > W * 0.8 && k.getBoundingClientRect().height > H * 0.8)) return false; } return true; };
    const bar = e => e.closest("#tabs,.top,.tabs__glass,.ppt__bar,.tback,.osd__tc");
    const add = (k, x, y, t, a) => { if (y && bar(x) !== bar(y)) return; if (/rmap__c/.test(x.className) || x.closest && x.closest(".pbadge") || y && y.closest && y.closest(".pbadge")) return; if (/gcell/.test(x.className) && y && /gcell/.test(y.className) && /CLOSE/.test(k)) return; out.push({ k, a: name(x), b: y ? name(y) : "", t: String(t).slice(0, 90), r: [a.l, a.t, a.r, a.b].map(Math.round) }); };
    const rc = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
    const inX = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l), inY = (a, b) => Math.min(a.b, b.b) - Math.max(a.t, b.t);

    // 1. the texts, line by line, by their letters
    const T = [], tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
    while (n = tw.nextNode()) {
        if (!n.data.trim()) continue; const p = n.parentElement; if (!p || /^(SCRIPT|STYLE|OPTION)$/.test(p.tagName) || !shown(p) || p.closest('.toast,#toast,.pbadge')) continue;
        const g = document.createRange(); g.selectNodeContents(n); const f = parseFloat(st(p).fontSize) * (parseFloat(document.documentElement.style.zoom) || 1);
        const lines = []; for (const r of g.getClientRects()) { if (r.width < 2 || r.height < 4) continue; const h = Math.max(0, (r.height - f * 0.78) / 2); lines.push({ l: r.left, r: r.right, t: r.top + h, b: r.bottom - h }); }
        lines.forEach(o => { const a = near(p, o); if (a) T.push({ e: p, n, s: n.data.trim().slice(0, 34), a, o, f, m: mover(p), c: clip(p, a) }); });
    }
    // 2. the logos and icons as drawn
    const P = []; for (const e of root.querySelectorAll("[class*=logo],svg,img,i[style*=url],span[style*=url],[class*=crest]")) { if (!shown(e)) continue; const s = st(e), im = e.tagName === "IMG" ? e : null; let r = rc(e); if (r.r - r.l < 8 || r.b - r.t < 8) continue; if (e.tagName !== "svg") { const iw = im ? im.naturalWidth : e._nat && e._nat[0], ih = im ? im.naturalHeight : e._nat && e._nat[1]; if (!iw) continue; if (/cover/.test(im ? s.objectFit : s.backgroundSize) || (r.r - r.l) > W * 0.6) continue; const w = r.r - r.l, h = r.b - r.t, k = Math.min(w / iw, h / ih); r = { l: (r.l + r.r - iw * k) / 2, r: (r.l + r.r + iw * k) / 2, t: (r.t + r.b - ih * k) / 2, b: (r.t + r.b + ih * k) / 2 }; } P.push({ e, s: name(e), a: r, m: mover(e), c: clip(e, r) }); }
    // 3. the boxes: what has a background of its own and holds a text or an icon
    const B = [], solid = e => { const s = st(e), c = /rgba?\(([^)]+)\)/.exec(s.backgroundColor), al = c ? (c[1].split(",").length > 3 ? +c[1].split(",")[3] : 1) : 0; return al > 0.05 || s.backgroundImage !== "none" || (parseFloat(s.borderTopWidth) > 0 && !/transparent|rgba\([^)]*, 0\)/.test(s.borderTopColor)); };
    for (const e of root.querySelectorAll("div,span,b,i,a,button,p,input")) { if (!shown(e) || !e.firstChild && e.tagName !== "INPUT") continue; const r = rc(e), w = r.r - r.l, h = r.b - r.t; if (w < 14 || h < 14 || w > W * 0.97 || h > H * 0.8) continue; const s = st(e); if (!(parseFloat(s.borderTopLeftRadius) > 0) || !solid(e)) continue; B.push({ e, a: r, m: mover(e), c: clip(e, r) }); }

    const same = (x, y) => x.m === y.m, rel = (x, y) => same(x, y) ? [x.a, y.a] : x.c && y.c ? [x.c, y.c] : null;
    const kin = (x, y) => x === y || x.contains(y) || y.contains(x);
    // a text on another text, or on a logo or an icon
    for (let i = 0; i < T.length; i++) {
        const x = T[i]; if (!x.c && x.a.b < -H * 3) continue;
        for (let j = i + 1; j < T.length; j++) { const y = T[j]; if (x.e === y.e) continue; const q = rel(x, y); if (!q) continue; const w = inX(q[0], q[1]), h = inY(q[0], q[1]); if (w > 1.5 && h > 1.5) { if (!same(x, y) && (!topmost(x.e, x.c) || !topmost(y.e, y.c))) continue; if (x.c && y.c && (!topmost(x.e, x.c) || !topmost(y.e, y.c))) continue; add("TEXT ON TEXT", x.e, y.e, x.s + " / " + y.s + " " + Math.round(w) + "x" + Math.round(h), q[0]); }
            else if (h > Math.min(x.f, y.f) * 0.4 && w > -3 * U && w <= 1.5 && same(x, y) && !/\s$/.test(x.n.data) && !/^\s/.test(y.n.data) && !/\s$/.test(y.n.data) && !/^\s/.test(x.n.data) && Math.min(x.s.length, y.s.length) > 1) add("TEXTS GLUED", x.e, y.e, x.s + " | " + y.s, { l: Math.min(x.a.l, y.a.l), r: Math.max(x.a.r, y.a.r), t: x.a.t, b: x.a.b }); }
        for (const y of P) { if (kin(x.e, y.e)) continue; const q = rel(x, y); if (!q) continue; const w = inX(q[0], q[1]), h = inY(q[0], q[1]); if (h > 2 && w > 1.5) { if (x.c && y.c && (!topmost(x.e, x.c) || !topmost(y.e, y.c))) continue; add("TEXT ON PICTURE", x.e, y.e, x.s + " / " + y.s + " " + Math.round(w) + "x" + Math.round(h), q[0]); } else if (h > x.f * 0.4 && w > -4 * U && w <= 1.5 && same(x, y)) add("TEXT GLUED TO ICON", x.e, y.e, x.s, x.a); }
    }
    // a text too close to the edge of its own box, out of it, or cut
    for (const x of T) {
        let b = null; for (let e = x.e, k = 0; e && k < 7 && e !== root; e = e.parentElement, k++) { const o = B.find(z => z.e === e); if (o) { b = o; break; } }
        if (b) { const d = { l: x.o.l - b.a.l, r: b.a.r - x.o.r, t: x.o.t - b.a.t, b: b.a.b - x.o.b }, m = Math.min(d.l, d.r); const need = Math.min(9 * U, x.f * 0.28); const el = st(x.e); const cutEll = el.textOverflow === "ellipsis" && el.overflow !== "visible";
            const marquee = /marq|scrollname|is-run/.test(x.e.className + " " + (x.e.parentElement || x.e).className);
            if (m < need && !cutEll && !marquee && x.s.length > 1 && !(x.c === null && x.o.l > b.a.r)) { let sc = false; for (let e = x.e; e && e !== b.e.parentElement; e = e.parentElement) if (/auto|scroll/.test(st(e).overflowX) && e.scrollWidth > e.clientWidth + 2) sc = true; if (!sc) add(m < 0 ? "TEXT OUT OF ITS BOX" : "TEXT TOO CLOSE TO EDGE", x.e, b.e, x.s + " (" + Math.round(m) + ")", x.a); }
            else if (Math.min(d.t, d.b) < 1 && Math.min(d.t, d.b) > -b.a.b + b.a.t && x.c) add("TEXT OUT OF ITS BOX (HEIGHT)", x.e, b.e, x.s + " (" + Math.round(Math.min(d.t, d.b)) + ")", x.a); }
        if (x.c) { const v = (x.c.b - x.c.t) / (x.o.b - x.o.t); let by = null; for (let e = x.e; e && e !== document.body; e = e.parentElement) { const s = st(e); if (s.overflowY !== "visible") { const q = rc(e); if (q.b < x.o.b - 2 || q.t > x.o.t + 2) { by = e; break; } } } if (by && v < 0.86 && v > 0.12 && !/auto|scroll/.test(st(by).overflowY) && mover(x.e) !== by && by.getBoundingClientRect().height < H * 0.6) add("LINE CUT IN ITS HEIGHT", x.e, by, x.s + " " + Math.round(v * 100) + "%", x.a);
            for (let e = x.e; e && e !== document.body; e = e.parentElement) { const s = st(e); if (s.overflowX === "visible") continue; const q = rc(e); if (x.o.r > q.r + 2 || x.o.l < q.l - 2) { if (s.textOverflow !== "ellipsis" && !/auto|scroll/.test(s.overflowX) && e.getBoundingClientRect().width < W * 0.7 && !/marq/.test(e.className)) add("TEXT CUT", x.e, e, x.s, x.c); break; } } }
    }
    // a label shortened with "..." where a whole word is needed
    for (const e of root.querySelectorAll(".btn,.btn *,.chip,.chip *,.tab,.tab *,.menu__item *,.alert__btn,.srow__label,.osd__btn *,.seg *,.alert__title")) { if (!shown(e)) continue; const s = st(e); if (s.overflowX !== "visible" && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 4 && !/auto|scroll/.test(s.overflowX)) add("LABEL SHORTENED", e, null, e.textContent.trim().slice(0, 60), rc(e)); }
    // two boxes that touch or are too close (not the two halves of one switch, not a badge on a picture)
    const segm = e => /(^| )(seg|catalog__seg|kb|kb1|sfav__keys)/.test((e.parentElement || e).className);
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) { const x = B[i], y = B[j]; if (kin(x.e, y.e) || !same(x, y) || segm(x.e)) continue; const w = inX(x.a, y.a), h = inY(x.a, y.a); if (w > 1 && h > 1) { if (x.c && y.c && topmost(x.e, x.c) && topmost(y.e, y.c) && (x.e.parentElement === y.e.parentElement || !/art|photo|thumb|poster/.test(x.e.className + y.e.className))) add("BOX ON BOX", x.e, y.e, x.e.textContent.trim().slice(0, 30) + " / " + y.e.textContent.trim().slice(0, 30) + " " + Math.round(w) + "x" + Math.round(h), x.a); } else if (x.e.parentElement === y.e.parentElement && ((h > 8 && w > -5 * U) || (w > 20 && h > -4 * U))) add("BOXES TOO CLOSE", x.e, y.e, x.e.textContent.trim().slice(0, 30) + " / " + y.e.textContent.trim().slice(0, 30) + " (" + Math.round(Math.max(-w, -h)) + ")", x.a); }
    // a text of another block against a box
    for (const x of T) for (const y of B) { if (kin(x.e, y.e) || !same(x, y)) continue; const w = inX(x.a, y.a), h = inY(x.a, y.a); if (w > 1.5 && h > 2) { if (!x.c || !y.c || !topmost(x.e, x.c) || !topmost(y.e, y.c)) continue; add("TEXT ON BOX", x.e, y.e, x.s + " / " + y.e.textContent.trim().slice(0, 30) + " " + Math.round(w) + "x" + Math.round(h), x.a); } else if ((h > x.f * 0.4 && w > -4 * U && w <= 1.5) || (w > 10 && h > -2 * U && h <= 2)) add("TEXT GLUED TO BOX", x.e, y.e, x.s + " / " + y.e.textContent.trim().slice(0, 24) + " (" + Math.round(Math.max(-w, -h)) + ")", x.a); }
    // out of the screen
    for (const x of B) { if (!/btn|chip|alert__box|menu__box/.test(x.e.className)) continue; let sl = false; for (let e = x.e.parentElement; e && e !== document.body; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 4 && st(e).overflowX !== "visible" || mover(e) === e && e.scrollWidth > W) { sl = true; break; } if (!sl && x.a.r > 0 && x.a.l < W && (x.a.r > W + 1 || x.a.l < -1) && x.a.b > 0 && x.a.t < H) add("OUT OF THE SCREEN", x.e, null, x.e.textContent.trim().slice(0, 40), x.a); }
    // 4. each thing that can be focused, focused in its turn: does it cover its neighbours ?
    if (!window.__foc) { const l = new Set(); for (const s of document.styleSheets) { let r; try { r = s.cssRules; } catch (e) { continue; } for (const c of r) { if (!c.selectorText) continue; for (const m of c.selectorText.matchAll(/\.([A-Za-z0-9_-]+)\.is-focused/g)) l.add(m[1]); } } window.__foc = [...l].filter(c => !/^(is|has)-/.test(c)); }
    const F = window.__foc.length ? [...root.querySelectorAll(window.__foc.map(c => "." + c).join(","))].filter(e => shown(e) && clip(e, rc(e))) : [];
    const FB = F.map(e => ({ e, a: rc(e), m: mover(e) })), was = F.filter(e => e.classList.contains("is-focused"));
    was.forEach(e => e.classList.remove("is-focused")); const rest = F.map(rc);
    F.forEach((e, i) => {
        if (/kb__key|kb1__key|sfav__key|gcell|prog/.test(e.className)) return;
        const t0 = e.style.getPropertyValue("--grow"); e.classList.add("is-focused"); if (window.TV && TV.grow && e._growN !== undefined || /(^| )(btn|alert__btn|menu__item|chip|tab)( |$)/.test(e.className)) TV.grow(e);
        let r = rc(e); const art = e.querySelector("[class*=art],[class*=photo]"); const parts = [r].concat(art ? [rc(art)] : []); const u = { l: Math.min(...parts.map(q => q.l)), r: Math.max(...parts.map(q => q.r)), t: Math.min(...parts.map(q => q.t)), b: Math.max(...parts.map(q => q.b)) };
        const grew = u.r - u.l > rest[i].r - rest[i].l + 0.5;
        for (let j = 0; j < F.length; j++) { if (j === i || kin(e, F[j]) || FB[j].m !== FB[i].m) continue; const o = rest[j], w = inX(u, o), h = inY(u, o), w0 = inX(rest[i], o), h0 = inY(rest[i], o); if (w0 > 0.5 && h0 > 0.5) continue; if (w > 0.5 && h > 0.5) add("FOCUS COVERS ITS NEIGHBOUR", e, F[j], e.textContent.trim().slice(0, 30) + " / " + F[j].textContent.trim().slice(0, 30) + " " + Math.round(w) + "x" + Math.round(h), rest[i]); else if (grew && !segm(e) && ((h > 6 && w > -2.5) || (w > 14 && h > -2))) add("FOCUS TOUCHES ITS NEIGHBOUR", e, F[j], e.textContent.trim().slice(0, 30) + " / " + F[j].textContent.trim().slice(0, 30) + " (" + Math.max(-w, -h).toFixed(1) + ")", rest[i]); }
        for (const x of T) { if (kin(e, x.e) || x.m !== FB[i].m) continue; const w = inX(u, x.a), h = inY(u, x.a); if (w > 1 && h > 1 && !(inX(rest[i], x.a) > 1 && inY(rest[i], x.a) > 1)) add("FOCUS COVERS A TEXT", e, x.e, e.textContent.trim().slice(0, 26) + " / " + x.s + " " + Math.round(w) + "x" + Math.round(h), rest[i]); }
        if (r.r > W + 0.5 && rest[i].r <= W || r.l < -0.5 && rest[i].l >= 0) add("FOCUS OUT OF THE SCREEN", e, null, e.textContent.trim().slice(0, 40), rest[i]);
        e.classList.remove("is-focused"); if (t0) e.style.setProperty("--grow", t0);
    });
    was.forEach(e => e.classList.add("is-focused"));
    return out;
};

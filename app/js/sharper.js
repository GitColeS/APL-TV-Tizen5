/* ============================================================
   sharper.js (Supporter): Sharper Picture. On a computer and in the web
   version, the picture of an SD or soft HD channel made sharper by the
   graphics chip, up to what the screen can show.

   The page's own <video> plays as before (its sound, its time, its
   subtitles, js/player.js): a canvas with the same place, the same size
   and the same way to fill it (Picture Size, forced shapes, the corner)
   lies on it and shows each of its pictures, worked on in four passes
   (WebGL 2):
     1. the grain of a compressed picture calmed, its edges kept;
     2. those edges made firmer, at the size of the video;
     3. the picture made as big as it is shown: AMD's FSR 1 EASU, which
        follows the lines instead of blurring them;
     4. a last touch at the size of the screen: AMD's FSR 1 RCAS, which
        never goes past the lights and darks around a point (no halo).
   2, 3 and 4 are written again here for WebGL from AMD's FidelityFX
   FSR 1 (MIT licence: its notice is in the shaders below, and stays in
   every copy of this file).

   Off until you turn it on, for everything, a playlist or one channel
   (kept on this computer). Never on a picture of 1080 lines or more, nor
   HDR, nor protected, nor one shown smaller than it is. It stops by
   itself on battery and when pictures come late (first with fewer
   points). Not on Samsung, LG, the phones nor Android's own player: the
   picture is not the page's there, and TV.sharper does not exist.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, el = TV.el, esc = TV.esc, T = TV.t, D = TV.data;
    if (!(TV.DESKTOP || (TV.WEB && !TV.PHONE)) || !global.HTMLVideoElement) return;

    var KEY = "sharper", LINES = 1080;

    /* ---------- where it is on ----------
       { all: 1, src: { playlist: 1 or 0 }, ch: { "live:…" or "vod:…": 1 or 0 } }: the nearest answer counts */
    function cfg() { var c = TV.load(KEY, null) || {}; c.src = c.src || {}; c.ch = c.ch || {}; return c; }
    function keep(c) { var k = Object.keys(c.ch); if (k.length > 400) delete c.ch[k[0]]; TV.save(KEY, c); }
    // what plays: its key (js/live.js and js/osd.js give it to the player for the forced shapes too), its playlist
    function now() {
        var c = TV.player.current && TV.player.current(), k = c && c.opts && String(c.opts.shapeKey || "");
        if (!k) return null;
        var id = k.replace(/^(live|vod):/, ""), live = /^live:/.test(k), x = live ? D.channel(id) : D.titleById ? D.titleById(id) : null, src = x && x.src || id.split("|")[0];
        return { key: k, live: live, src: src, srcName: (D.sources().filter(function (s) { return s.id === src; })[0] || {}).name || "", name: x && (x.raw || x.name || x.title) || "" };
    }
    function wanted(n) {
        if (!TV.supporter() || !n) return false;
        var c = cfg();
        return !!(c.ch[n.key] !== undefined ? c.ch[n.key] : c.src[n.src] !== undefined ? c.src[n.src] : c.all);
    }

    /* ---------- the passes ---------- */
    // (in the shaders' own text, so that it stays in the copies made without comments)
    var AMD = "/* EASU and RCAS: AMD FidelityFX Super Resolution 1.0 (ffx_fsr1.h), written again for WebGL.\n" +
        "Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved.\n" +
        "Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the \"Software\"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n" +
        "The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n" +
        "THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE. */\n";
    var HEAD = "#version 300 es\nprecision highp float;uniform sampler2D u_t;uniform vec2 u_s;uniform float u_k;out vec4 o;\n" +
        "vec3 px(ivec2 p){return texelFetch(u_t,clamp(p,ivec2(0),ivec2(u_s)-1),0).rgb;}float lu(vec3 c){return c.b*.5+(c.r*.5+c.g);}\n";
    var VS = "#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;gl_Position=vec4(p,0.,1.);}";
    /* 1. Our own: the 8 points around count as much as they look like this one, so the blocks and the grain of a low bitrate
       go and the edges stay. u_k: how much */
    // (read by its place, not by its point: right even where the browser gives the picture at another size, see coded)
    var CALM = HEAD + "vec3 at(vec2 p){return texture(u_t,p/u_s).rgb;}void main(){vec2 p=gl_FragCoord.xy;vec3 c=at(p),s=c;float l=lu(c),w=1.;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){if(x==0&&y==0)continue;vec3 n=at(p+vec2(x,y));" +
        "float d=(lu(n)-l)*13.,g=(x==0||y==0?.7:.45)*exp(-d*d);s+=n*g;w+=g;}o=vec4(mix(c,s/w,u_k),1.);}";
    // 2 and 4. RCAS; u_k: 1 is the most
    var RCAS = HEAD + AMD + "void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec3 b=px(p+ivec2(0,-1)),d=px(p+ivec2(-1,0)),e=px(p),f=px(p+ivec2(1,0)),h=px(p+ivec2(0,1));" +
        "float bL=lu(b),dL=lu(d),eL=lu(e),fL=lu(f),hL=lu(h),nz=.25*(bL+dL+fL+hL)-eL;nz=clamp(abs(nz)/max(max(max(max(bL,dL),eL),max(fL,hL))-min(min(min(bL,dL),eL),min(fL,hL)),1e-4),0.,1.);nz=-.5*nz+1.;" +
        "vec3 mn=min(min(b,d),min(f,h)),mx=max(max(b,d),max(f,h)),lo=min(mn,e)/max(4.*mx,vec3(1e-4)),hi=(1.-max(mx,e))/min(4.*mn-4.,vec3(-1e-4)),q=max(-lo,hi);" +
        "float k=max(-.1875,min(max(q.r,max(q.g,q.b)),0.))*u_k*nz;o=vec4((k*(b+d+f+h)+e)/(4.*k+1.),1.);}";
    // 3. EASU
    var EASU = HEAD + AMD + "uniform vec2 u_o;" +
        "void tap(inout vec3 c,inout float w,vec2 f,vec2 d,vec2 l,float lob,float clp,vec3 x){vec2 v=vec2(f.x*d.x+f.y*d.y,-f.x*d.y+f.y*d.x)*l;float s=min(dot(v,v),clp),B=.4*s-1.,A=lob*s-1.;B*=B;A*=A;B=1.5625*B-.5625;float k=B*A;c+=x*k;w+=k;}" +
        "void edge(inout vec2 d,inout float n,float w,float a,float b,float c,float e,float f){float x=e-b,m=max(abs(e-c),abs(c-b));m=clamp(abs(x)/max(m,1e-5),0.,1.);d.x+=x*w;n+=m*m*w;float y=f-a;m=max(abs(f-c),abs(c-a));m=clamp(abs(y)/max(m,1e-5),0.,1.);d.y+=y*w;n+=m*m*w;}" +
        "void main(){vec2 pp=gl_FragCoord.xy*u_s/u_o-.5,fp=floor(pp);pp-=fp;ivec2 i=ivec2(fp);" +
        "vec3 b=px(i+ivec2(0,-1)),c=px(i+ivec2(1,-1)),e=px(i+ivec2(-1,0)),f=px(i),g=px(i+ivec2(1,0)),h=px(i+ivec2(2,0)),j0=px(i+ivec2(-1,1)),j=px(i+ivec2(0,1)),k=px(i+ivec2(1,1)),l=px(i+ivec2(2,1)),n=px(i+ivec2(0,2)),r=px(i+ivec2(1,2));" +
        "float bL=lu(b),cL=lu(c),eL=lu(e),fL=lu(f),gL=lu(g),hL=lu(h),iL=lu(j0),jL=lu(j),kL=lu(k),lL=lu(l),nL=lu(n),rL=lu(r);vec2 d=vec2(0.);float len=0.;" +
        "edge(d,len,(1.-pp.x)*(1.-pp.y),bL,eL,fL,gL,jL);edge(d,len,pp.x*(1.-pp.y),cL,fL,gL,hL,kL);edge(d,len,(1.-pp.x)*pp.y,fL,iL,jL,kL,nL);edge(d,len,pp.x*pp.y,gL,jL,kL,lL,rL);" +
        "float q=dot(d,d);if(q<3.05e-5)d=vec2(1.,0.);else d*=inversesqrt(q);len*=.5;len*=len;float st=dot(d,d)/max(abs(d.x),abs(d.y));vec2 l2=vec2(1.+(st-1.)*len,1.-.5*len);float lob=.5-.29*len,clp=1./lob;" +
        "vec3 mn=min(min(f,g),min(j,k)),mx=max(max(f,g),max(j,k)),C=vec3(0.);float W=0.;" +
        "tap(C,W,vec2(0.,-1.)-pp,d,l2,lob,clp,b);tap(C,W,vec2(1.,-1.)-pp,d,l2,lob,clp,c);tap(C,W,vec2(-1.,1.)-pp,d,l2,lob,clp,j0);tap(C,W,vec2(0.,1.)-pp,d,l2,lob,clp,j);tap(C,W,-pp,d,l2,lob,clp,f);tap(C,W,vec2(-1.,0.)-pp,d,l2,lob,clp,e);" +
        "tap(C,W,vec2(1.,1.)-pp,d,l2,lob,clp,k);tap(C,W,vec2(2.,1.)-pp,d,l2,lob,clp,l);tap(C,W,vec2(2.,0.)-pp,d,l2,lob,clp,h);tap(C,W,vec2(1.,0.)-pp,d,l2,lob,clp,g);tap(C,W,vec2(1.,2.)-pp,d,l2,lob,clp,r);tap(C,W,vec2(0.,2.)-pp,d,l2,lob,clp,n);" +
        "o=vec4(min(mx,max(mn,C/W)),1.);}";
    // the last pass, turned over: a video's first line is a canvas' last one
    function flipped(fs) { return fs.replace("ivec2 p=ivec2(gl_FragCoord.xy);", "ivec2 p=ivec2(gl_FragCoord.x,u_s.y-gl_FragCoord.y);"); }
    // how firm: at the size of the video, then at the size of the screen
    var TUNE = { first: 0.62, last: 0.75 };

    /* ---------- the canvas ---------- */
    var E = null, noGl = false, freeT = null, fence = null;
    function make() {
        if (E || noGl) return E;
        var cv = document.createElement("canvas"), gl = null;
        try { gl = cv.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true }); } catch (e) {}
        var x = gl && gl.getExtension("WEBGL_debug_renderer_info"), chip = x ? String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) : "";
        // no graphics chip, or one played by the processor
        if (!gl || /swiftshader|llvmpipe|basic render/i.test(chip)) { noGl = true; return null; }
        cv.className = "shp"; cv.style.visibility = "hidden";
        cv.addEventListener("webglcontextlost", function (e) { e.preventDefault(); if (E && E.cv === cv) { E = null; fence = null; if (cv.parentNode) cv.parentNode.removeChild(cv); soon(); } });
        function prog(fs) {
            var p = gl.createProgram();
            [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]].forEach(function (s) { var o = gl.createShader(s[0]); gl.shaderSource(o, s[1]); gl.compileShader(o); gl.attachShader(p, o); gl.deleteShader(o); });
            gl.linkProgram(p);
            if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("shader: " + gl.getProgramInfoLog(p));
            return { p: p, t: gl.getUniformLocation(p, "u_t"), s: gl.getUniformLocation(p, "u_s"), k: gl.getUniformLocation(p, "u_k"), o: gl.getUniformLocation(p, "u_o") };
        }
        try { E = { cv: cv, gl: gl, calm: prog(CALM), rcas: prog(RCAS), easu: prog(EASU), last: prog(flipped(RCAS)), vao: gl.createVertexArray(), vid: gl.createTexture(), a: null, b: null, c: null, w: 0, h: 0, vw: 0, vh: 0, ow: 0, oh: 0, chip: chip }; }
        catch (e) { TV.log("sharper picture: " + e.message); noGl = true; return null; }
        gl.bindVertexArray(E.vao);
        clampTo(gl, E.vid); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        TV.log("sharper picture: " + chip.replace(/^ANGLE \(|\)$/g, "").slice(0, 80));
        return E;
    }
    function clampTo(gl, t) { gl.bindTexture(gl.TEXTURE_2D, t); [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(function (f) { gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST); }); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
    function target(gl, old, w, h) {
        if (old) { gl.deleteTexture(old.t); gl.deleteFramebuffer(old.f); }
        var t = gl.createTexture(), f = gl.createFramebuffer();
        clampTo(gl, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        return { t: t, f: f };
    }
    /* Everything given back. (Windows keeps the pictures of the last drawing until another takes their place: a last one
       with a picture of one point, as in js/store3d.room.js) */
    function free() {
        var e = E;
        clearTimeout(freeT);
        if (!e) return;
        E = null; fence = null;
        try {
            var gl = e.gl, t = gl.createTexture();
            clampTo(gl, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
            e.cv.width = e.cv.height = 1; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, 1, 1); gl.useProgram(e.last.p); gl.drawArrays(gl.TRIANGLES, 0, 3);
            [t, e.vid].forEach(function (x) { gl.deleteTexture(x); });
            [e.a, e.b, e.c].forEach(function (x) { if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } });
            gl.finish();
            var x = gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext();
        } catch (er) {}
        if (e.cv.parentNode) e.cv.parentNode.removeChild(e.cv);
        TV.log("sharper picture: the graphics chip's memory given back");
    }

    /* ---------- the video of the player ---------- */
    var V = null, watch = null, force = false, why = "none", lateKey = "", fewer = 1, battery = false, hdrOf = "", barred = "";
    // the player's own (the multiview's tiles have no token: js/player.js)
    function mine() { var l = document.querySelectorAll("video.pvideo"), i; for (i = 0; i < l.length; i++) if (l[i]._token) return l[i]; return null; }
    function zoom() { return parseFloat(document.documentElement.style.zoom) || 1; }
    /* How big the picture is shown, in points of the screen: its box, the way it fills it, the window's zoom */
    function shown(v) {
        var bw = parseFloat(v.style.width) || 0, bh = parseFloat(v.style.height) || 0, z = zoom() * (global.devicePixelRatio || 1), w = v.videoWidth, h = v.videoHeight, fit = v.style.objectFit || "contain";
        if (!bw || !bh || !w || !h) return null;
        bw *= z; bh *= z;
        if (fit === "fill") return { w: Math.round(bw), h: Math.round(bh), k: Math.min(bw / w, bh / h) };
        var k = fit === "cover" ? Math.max(bw / w, bh / h) : Math.min(bw / w, bh / h);
        return { w: Math.round(w * k), h: Math.round(h * k), k: k };
    }
    // HDR: said by the version's name, the player, or the picture itself (once per video)
    function isHdr(v, n) {
        var c = TV.player.current(), id = c ? c.token + "|" + v.videoWidth : "";
        if (hdrOf.split("#")[0] === id) return hdrOf.split("#")[1] === "1";
        var hdr = /\b(HDR(10)?|HLG|DOLBY ?VISION|DV)\b/i.test(n.name), s = TV.player.stats && TV.player.stats();
        if (s && s.hdr) hdr = true;
        try { if (global.VideoFrame) { var f = new global.VideoFrame(v, { timestamp: 0 }), t = f.colorSpace && f.colorSpace.transfer; f.close(); if (/^(pq|hlg|smpte2084|arib)/.test(String(t))) hdr = true; } } catch (e) {}
        hdrOf = id + "#" + (hdr ? 1 : 0);
        return hdr;
    }
    /* Why it does not work on this picture now, "" when it does */
    function reason(v) {
        var n = now();
        if (!v || !n || !v.videoWidth) return "none";
        if (!force && !wanted(n)) return "off";
        if (noGl) return "gl";
        if (v.videoHeight >= LINES || v.videoWidth >= 1900) return "hd";
        if (v.mediaKeys) return "locked";
        if (barred === n.key) return "origin";
        if (battery && !force) return "battery";
        if (lateKey === n.key) return "late";
        var s = shown(v);
        if (!s || s.k < 0.95) return "small";
        if (isHdr(v, n)) return "hdr";
        return "";
    }
    function say() {
        var h = V ? V.videoHeight : 0;
        return why === "" ? T("On now: {a} lines shown as {b}", { a: h, b: E ? E.oh : h }) : why === "hd" ? T("This picture already has {n} lines: it stays as it is.", { n: h }) : why === "hdr" ? T("An HDR picture stays as it is.")
             : why === "locked" ? T("A protected picture stays as it is.") : why === "origin" ? T("This video's server does not let a web page work on its picture.") : why === "battery" ? T("Off on battery: it comes back once the computer is plugged in.")
             : why === "late" ? T("Off for this one: the computer could not keep up.") : why === "small" ? T("Shown smaller than it is: nothing to make sharper.") : why === "gl" ? T("This computer's graphics chip can't do it.") : "";
    }

    /* ---------- each picture ---------- */
    var asked = 0, lastShown = 0, seen = 0, missed = 0, dropped0 = -1, slow = 0, tired = 0, layoutNew = true, waiting = true, check = 3, stats = { n: 0, ms: 0 };
    function run() {
        var v = V;
        if (!v || asked) return;
        if (v.requestVideoFrameCallback) asked = v.requestVideoFrameCallback(function (t, m) { asked = 0; if (V !== v || why) return; waiting = false; step(v, m); run(); });
        // (an older browser: at each picture of the screen, when the video moved)
        else asked = global.requestAnimationFrame(function () { asked = 0; if (V !== v || why) return; if (!v.paused && v.currentTime !== lastShown) { lastShown = v.currentTime; waiting = false; step(v, null); } run(); });
    }
    function halt() { if (!asked) return; if (V && V.cancelVideoFrameCallback) V.cancelVideoFrameCallback(asked); else global.cancelAnimationFrame(asked); asked = 0; }
    function step(v, m) {
        if (!draw(v) || !E) return;
        if (E.cv.style.visibility !== "visible") E.cv.style.visibility = "visible";
        pace(v, m);
    }
    function pass(gl, p, from, to, sw, sh, dw, dh, k) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, dw, dh); gl.useProgram(p.p);
        gl.uniform1i(p.t, 0); gl.uniform2f(p.s, sw, sh); if (p.k) gl.uniform1f(p.k, k); if (p.o) gl.uniform2f(p.o, dw, dh);
        gl.bindTexture(gl.TEXTURE_2D, from); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function draw(v) {
        var e = make(), gl, w = v.videoWidth, h = v.videoHeight, t0 = performance.now();
        if (!e || !w || !h) { if (!e) soon(); return false; }
        if (w >= 1900 || h >= LINES) { soon(); return false; }                   // the stream went up to 1080 lines
        gl = e.gl;
        if (e.vw !== w || e.vh !== h) { e.vw = w; e.vh = h; layoutNew = true; check = 3; }
        if (layoutNew) lay(v);
        if (!e.c) return false;
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, e.vid);
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v); }
        catch (x) { var n = now(); barred = n ? n.key : ""; TV.log("sharper picture: " + (x.name || x.message) + ", this video can't be read from the page"); soon(); return false; }
        if (check > 0 || !e.a) {
            var real = coded(gl, e.vid, w, h);
            check--;
            if (!e.a || e.w !== real[0] || e.h !== real[1]) { e.w = real[0]; e.h = real[1]; e.a = target(gl, e.a, e.w, e.h); e.b = target(gl, e.b, e.w, e.h); gl.bindTexture(gl.TEXTURE_2D, e.vid); }
        }
        w = e.w; h = e.h;
        pass(gl, e.calm, e.vid, e.a.f, w, h, w, h, w * h < 500000 ? 0.75 : 0.5);         // (a small video has more grain to calm)
        pass(gl, e.rcas, e.a.t, e.b.f, w, h, w, h, TUNE.first);
        pass(gl, e.easu, e.b.t, e.c.f, w, h, e.ow, e.oh, 0);
        pass(gl, e.last, e.c.t, null, e.ow, e.oh, e.ow, e.oh, e.oh > h * 1.05 ? TUNE.last : TUNE.last * 0.7);
        stats.n++; stats.ms += performance.now() - t0;
        return true;
    }
    /* The points the picture was sent with: a squeezed SD picture (720 x 576 shown as 1024 x 576) is given to the chip as it
       came, not at videoWidth. Read from what the chip got: past its edge there is nothing. At the first three pictures of
       a video (the very first one can still be the last of the video before) */
    function coded(gl, tex, w, h) {
        var f = gl.createFramebuffer(), n = 2048, row = new Uint8Array(n * 4), out = [0, 0], i;
        gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        [[n, 1], [1, n]].forEach(function (d, k) {
            for (i = 0; i < n; i++) row[i * 4 + 3] = 0;
            gl.readPixels(0, 0, d[0], d[1], gl.RGBA, gl.UNSIGNED_BYTE, row);
            while (out[k] < n && row[out[k] * 4 + 3]) out[k]++;
        });
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.getError();
        return out[0] > 15 && out[1] > 15 ? out : [w, h];
    }
    /* The canvas as the video is: its place, its size, the way it fills it. Never more points than the screen shows */
    function lay(v) {
        var e = E, s = shown(v), a = v.style, b = e && e.cv.style, k, w, h;
        if (!e || !s) return;
        layoutNew = false;
        if (e.cv.parentNode !== v.parentNode || e.cv.previousSibling !== v) v.parentNode.insertBefore(e.cv, v.nextSibling);
        ["left", "top", "width", "height", "objectFit"].forEach(function (p) { if (b[p] !== a[p]) b[p] = a[p]; });
        k = Math.min(1, Math.sqrt(3840 * 2160 / (s.w * s.h))) * fewer;
        w = Math.max(2, Math.round(s.w * k)); h = Math.max(2, Math.round(s.h * k));
        if (h < v.videoHeight) { h = v.videoHeight; w = Math.max(2, Math.round(h * s.w / s.h)); }
        if (w !== e.ow || h !== e.oh || !e.c) { e.ow = e.cv.width = w; e.oh = e.cv.height = h; e.c = target(e.gl, e.c, w, h); }
        line();
    }
    /* Late pictures: the ones the video showed without the canvas (missed), the ones it lost (dropped), and a chip that had
       not finished the picture before when the next one came. Each 90 pictures: more than one in ten, twice, and the
       canvas gets fewer points; at the fewest, it is off for this channel */
    function pace(v, m) {
        var gl = E.gl, q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality().droppedVideoFrames : 0;
        if (fence) { if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) slow++; gl.deleteSync(fence); }
        fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
        if (m && m.presentedFrames) { if (lastShown && m.presentedFrames > lastShown) missed += Math.min(30, m.presentedFrames - lastShown - 1); lastShown = m.presentedFrames; }
        if (dropped0 < 0) dropped0 = q;
        if (++seen < 90) return;
        var bad = (missed + Math.max(0, q - dropped0)) / (seen + missed), chip = slow / seen, over = !document.hidden && (bad > 0.1 || chip > 0.35), n = now();
        stats.late = bad; stats.chip = chip;
        seen = missed = slow = 0; dropped0 = q;
        tired = over ? tired + 1 : 0;
        if (tired < 2) return;
        tired = 0;
        TV.log("sharper picture: " + Math.round(bad * 100) + " % of the pictures late, the chip behind on " + Math.round(chip * 100) + " %, at " + E.ow + " x " + E.oh);
        if (fewer > 0.55 && E.oh > v.videoHeight) { fewer -= 0.25; layoutNew = true; return; }
        lateKey = n ? n.key : "";
        TV.toast(T("Sharper Picture is off for this one: the computer could not keep up."), true);
        soon();
    }
    function fresh() { seen = missed = slow = tired = 0; dropped0 = -1; lastShown = 0; }

    /* ---------- on, off ----------
       Asked again when a video starts, stops, changes size or place, and when a choice is made */
    function look() {
        var v = mine(), was = why;
        if (v !== V) {
            halt(); if (watch) watch.disconnect(); V = v; watch = null;
            if (v) { watch = new global.MutationObserver(function () { layoutNew = true; soon(); }); watch.observe(v, { attributes: true, attributeFilter: ["style"] }); }
        }
        why = reason(v);
        if (why) {
            halt();
            // a channel change: kept a few seconds for the next one; turned off: given back at once
            if (E) { E.cv.style.visibility = "hidden"; if (was !== why) { clearTimeout(freeT); freeT = setTimeout(free, why === "small" || why === "none" ? 6000 : 300); } }
        } else {
            clearTimeout(freeT);
            layoutNew = true;
            if (was) fresh();
            // (a video that has just come: its first picture draws itself, the player still holds the one before)
            if (!waiting && draw(v)) E.cv.style.visibility = "visible";
            run();
        }
        if (was !== why && (!why || !was)) TV.log("sharper picture: " + (why ? "off (" + why + ")" : "on, " + v.videoWidth + " x " + v.videoHeight + " shown as " + (E ? E.ow + " x " + E.oh : "?")));
        if (comparing) line();
    }
    var soonT = 0;
    function soon() { if (!soonT) soonT = setTimeout(function () { soonT = 0; look(); }, 0); }
    // (a video's events don't rise through the page, but they can be caught on the way down)
    ["loadeddata", "playing", "resize", "seeked", "pause"].forEach(function (n) { document.addEventListener(n, function (e) { if (e.target && e.target._token) { if (n === "loadeddata") { hdrOf = ""; fewer = 1; } soon(); } }, true); });
    // the video stops or another comes: the last picture of the one before is not left on it
    ["emptied", "loadstart", "error"].forEach(function (n) { document.addEventListener(n, function (e) { if (e.target !== V && !(e.target && e.target._token)) return; waiting = true; check = 3; if (E) E.cv.style.visibility = "hidden"; soon(); }, true); });
    global.addEventListener("resize", function () { layoutNew = true; soon(); });
    document.addEventListener("visibilitychange", fresh);
    try { if (navigator.getBattery) navigator.getBattery().then(function (b) { function f() { battery = !b.charging; soon(); } b.addEventListener("chargingchange", f); f(); }, function () {}); } catch (e) {}

    /* ---------- before and after: a line to move ---------- */
    var comparing = null, at = 0.5;
    function line() {
        if (!E) return;
        if (!comparing || why || !V) { E.cv.style.clipPath = ""; if (comparing) comparing.root.classList.toggle("is-none", !!why); return; }
        // the line crosses the picture, not the black beside it
        var x = parseFloat(V.style.left) || 0, y = parseFloat(V.style.top) || 0, bw = parseFloat(V.style.width) || 0, bh = parseFloat(V.style.height) || 0, fit = V.style.objectFit, pw = bw, ph = bh, r = V.videoWidth / V.videoHeight, b = comparing.bar;
        if (fit !== "fill" && fit !== "cover") { if (bw / bh > r) pw = bh * r; else ph = bw / r; }
        comparing.box = { x: x + (bw - pw) / 2, w: pw };
        E.cv.style.clipPath = "inset(0 0 0 " + ((bw - pw) / 2 + pw * at).toFixed(1) + "px)";
        b.style.left = Math.round(comparing.box.x + pw * at) + "px"; b.style.top = Math.round(y + (bh - ph) / 2) + "px"; b.style.height = Math.round(ph) + "px";
        comparing.root.classList.remove("is-none");
        b.classList.toggle("is-left", at < 0.13); b.classList.toggle("is-right", at > 0.87);
    }
    function compare() {
        if (comparing) return;
        force = true; look();
        if (why) { var s = say(); force = false; look(); TV.toast(s || T("Waiting for the picture…"), true); return; }
        at = 0.5;
        var arrow = TV.icon("right", 24), root = el("div", "shpc", "<div class='shpc__bar'><i></i><span class='shpc__a'>" + esc(T("Before")) + "</span><span class='shpc__b'>" + esc(T("After")) + "</span><u><em>" + arrow + "</em>" + arrow + "</u></div>" +
            "<div class='shpc__foot'><div class='btn is-focused shpc__ok'>" + esc(T("Choose Where It Is On")) + "</div></div>");
        root.setAttribute("data-own-touch", "");
        document.body.appendChild(root); document.body.classList.add("is-comparing");
        comparing = { root: root, bar: root.querySelector(".shpc__bar"), nav: null, box: null };
        var drag = false;
        function move(e) { var b = comparing && comparing.box; if (b) { at = TV.clamp((e.clientX / zoom() - b.x) / b.w, 0.02, 0.98); line(); } }
        root.addEventListener("pointerdown", function (e) { if (e.button || (e.target.closest && e.target.closest(".shpc__ok"))) return; drag = true; try { root.setPointerCapture(e.pointerId); } catch (x) {} move(e); });
        root.addEventListener("pointermove", function (e) { if (drag) move(e); });
        root.addEventListener("pointerup", function () { drag = false; });
        root.addEventListener("contextmenu", function (e) { e.preventDefault(); TV.sound.back(); done(); });
        root.addEventListener("click", function (e) { if (e.target.closest && e.target.closest(".shpc__ok")) comparing.nav.ok(); });
        comparing.nav = {
            key: function (code, e) {
                var K = TV.KEY;
                // the arrows as they are on the remote: the line has a left and a right in every language
                if (e && (e.keyCode === K.LEFT || e.keyCode === K.RIGHT)) code = e.keyCode;
                if (code === K.LEFT || code === K.RIGHT) { at = TV.clamp(at + (code === K.LEFT ? -1 : 1) * (TV.isHeld() ? 0.04 : 0.02), 0.02, 0.98); line(); }
                else if (TV.isBack(code)) done();
                else if (code === K.PLAYPAUSE || code === K.PLAY || code === K.PAUSE) TV.player.toggle();
            },
            ok: function () { done(); menu(); }
        };
        TV.pushNav(comparing.nav);
        line();
    }
    function done() {
        var c = comparing;
        if (!c) return;
        comparing = null; force = false;
        TV.popNav(c.nav);
        document.body.classList.remove("is-comparing");
        if (c.root.parentNode) c.root.parentNode.removeChild(c.root);
        if (E) E.cv.style.clipPath = "";
        look();
    }

    /* ---------- the choices ---------- */
    function set(fn) { var c = cfg(); fn(c); keep(c); lateKey = ""; fewer = 1; look(); }
    function lines() {
        var n = now(), c = cfg(), out = [], on = wanted(n), s = say();
        function put(o, k, v, base) { if (v === base) delete o[k]; else o[k] = v; }
        if (s && why !== "off" && why !== "none") out.push({ header: s });
        out.push({ label: T("Compare Before and After"), icon: "aspect", run: compare });
        if (n) {
            var ps = c.src[n.src] !== undefined ? !!c.src[n.src] : !!c.all;
            out.push({ label: n.live ? T("This Channel") : T("This Title"), sub: on ? T("On") : T("Off"), check: on, keep: true, run: function () { set(function (c) { put(c.ch, n.key, on ? 0 : 1, ps ? 1 : 0); }); } });
            if (n.srcName) out.push({ label: T("All of {name}", { name: n.srcName }), sub: ps ? T("On") : T("Off"), check: ps, keep: true, run: function () { set(function (c) { put(c.src, n.src, ps ? 0 : 1, c.all ? 1 : 0); delete c.ch[n.key]; }); } });
        }
        out.push({ label: T("Everything Under 1080p"), sub: c.all ? T("On") : T("Off"), check: !!c.all, keep: true, run: function () { set(function (c) { c.all = c.all ? 0 : 1; if (n) { delete c.src[n.src]; delete c.ch[n.key]; } }); } });
        return out;
    }
    function menu() {
        if (!TV.supporter()) { TV.becomeSupporter(T("Sharper Picture")); return; }
        TV.menu(T("Sharper Picture"), lines);
    }
    // a line of the player's Picture Size (js/osd.js)
    function item(close) {
        var n = now(), sup = TV.supporter(), on = wanted(n);
        return { label: T("Sharper Picture"), sub: !sup ? T("Comes with Supporter") : on ? say() || T("On") : T("For SD and soft HD, with a line to compare before and after"), check: sup && on, run: function () { if (close) close(); menu(); } };
    }
    // Settings > Playback (js/settings.js)
    function row(redraw) {
        var sup = TV.supporter(), c = cfg();
        function any(o) { return Object.keys(o).some(function (k) { return o[k]; }); }
        return { label: T("Sharper Picture"), icon: sup ? "quality" : "lock", value: !sup ? T("Supporter") : c.all ? T("On") : any(c.src) || any(c.ch) ? T("On for Some") : T("Off"),
            desc: T("SD and soft HD pictures made sharper by this computer's graphics chip, as big as your screen shows them. Pictures of 1080 lines or more, HDR and protected ones stay as they are. It stops by itself on battery and when the computer can't keep up. In the player: Picture Size, with a line to compare before and after."),
            run: function () { if (!sup) { TV.becomeSupporter(T("Sharper Picture"), redraw); return; } set(function (c) { c.all = c.all ? 0 : 1; if (!c.all) { c.src = {}; c.ch = {}; } }); redraw(); } };
    }

    TV.sharper = { item: item, row: row, menu: menu, compare: compare, look: look, canvas: function () { return E && E.cv; }, tune: TUNE,
                   state: function () { return { why: why, size: E ? [E.vw, E.vh, E.w, E.h, E.ow, E.oh] : null, chip: E && E.chip, n: stats.n, ms: stats.n ? stats.ms / stats.n : 0, late: stats.late, slow: stats.chip }; },
                   test: { battery: function (b) { battery = b; look(); }, line: function (x) { at = x; line(); } } };
})(window);

/* ============================================================
   store3d.room.js (Supporter): the Video Store in 3D, the heavy part of
   js/store3d.js, read only when the store opens (never one of the app's
   scripts: js/store3d.js part() says from where).

   Plain WebGL 2, no library. The store itself (shelves, counter, ceiling,
   neon…) and its light are made in Blender by the scripts of
   tools/store3d/, and read from one small file, 3d/store.bin (js/store3d.js
   scene()). It comes in three pieces: the front, a middle put as many
   times as your titles ask, the back. Every point of them has its light
   already worked out, bounced from wall to wall, in a picture; the neon's
   own light apart, because it blinks. Here: your titles on the shelves,
   the walk, the shine (what is around, a mirror under the waxed tiles),
   and the last touch of a camera: a bloom, a film's curve.

   Thousands of boxes, few pictures: every box is one small instance. A
   cover is read when its box is near: 32 x 64 pixels in one shared picture
   (kept while the store is open: 2 KB each), and a sharp one for the boxes
   right around you, let go when you walk away. Leaving frees everything.
   ============================================================ */
(function (global) {
    "use strict";

    var TV = global.TV, T = TV.t;
    // metres (the same as tools/store3d/scene.py)
    var BW = 0.132, BH = 0.2, BD = 0.03, HW = 6.3, CEIL = 3.0, LONG = { F: 4.8, M: 2.4, B: 2.4 }, TILT = 9 * Math.PI / 180, BAY = 8;
    var TOP = 1.333, HEAD = 0.13, FASCIA = [1.93, 2.21], NEW_TOP = 1.112;
    // (LOOK: the point of the screen you look at, a little under its middle: the eyes are higher than the low shelves)
    var LOOK = 0.62, STAND = 1.02, BODY = 0.3, EYE = 1.66;
    var ROW_ORDER = { 7: [5, 4, 3, 2, 6, 1, 0], 5: [4, 3, 2, 1, 0], 4: [3, 2, 1, 0] };          // the best known ones at the height of the eyes
    var INK = [[255, 93, 143], [25, 195, 178], [255, 197, 61], [139, 123, 255], [255, 138, 61], [77, 181, 255]];

    /* ---------- little maths ---------- */
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function mix(a, b, k) { return a + (b - a) * k; }
    function smooth(k) { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); }
    function near(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
    function persp(fovy, asp, n, f) { var t = 1 / Math.tan(fovy / 2), d = 1 / (n - f); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * d, -1, 0, 0, 2 * f * n * d, 0]; }
    function mul(a, b) { var o = new Array(16), i, j; for (i = 0; i < 4; i++) for (j = 0; j < 4; j++) o[i * 4 + j] = a[j] * b[i * 4] + a[4 + j] * b[i * 4 + 1] + a[8 + j] * b[i * 4 + 2] + a[12 + j] * b[i * 4 + 3]; return o; }
    // looking along yaw (0: to the back of the store, -z; positive: to the right) and pitch
    function view(x, y, z, yaw, pitch) {
        var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
        var r = [cy, 0, sy], f = [sy * cp, sp, -cy * cp], u = [-sy * sp, cp, cy * sp];
        return [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0,
                -(r[0] * x + r[1] * y + r[2] * z), -(u[0] * x + u[1] * y + u[2] * z), f[0] * x + f[1] * y + f[2] * z, 1];
    }
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    // (kept by the processor, not the graphics chip: thousands of covers drawn on them stayed in the chip's memory after leaving)
    function canvas(w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return { c: c, x: c.getContext("2d", { willReadFrequently: true }) }; }

    /* ---------- the scene's file: "APLS", the length of its header, the header (JSON), then what it says ---------- */
    function open(buf) {
        var d = new DataView(buf);
        if (d.getUint32(0, false) !== 0x41504c53) throw new Error("not a scene");
        var n = d.getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), at = 8 + n;
        h.bytes = function (b) { return new Uint8Array(buf, at + b[0], b[1]); };
        h.data = buf; h.at = at;
        return h;
    }

    /* ---------- the plan of the store ----------
       Pieces one after the other: the front, k middles, the back. A unit: one side of a shelf, seen from in front. o: its
       bottom left corner as you look at it, r: to its right, n: toward you (x, z); xs: the middle of each column, zs: the
       foot of each row; cells: which box is there; light: where the light of each place is kept (piece, number). */
    function planOf(h, k) {
        var p = { k: k, pieces: [{ k: "F", z: 0 }], units: [], rects: [], anchors: [] }, z = -LONG.F, i;
        for (i = 0; i < k; i++) { p.pieces.push({ k: "M", z: z, first: i === 0, back: k - i }); z -= LONG.M; }
        p.pieces.push({ k: "B", z: z });
        p.D = -z + LONG.B;
        function unit(piece, name) {
            var m = h.mesh[piece.k], n = 0, f = null;
            m.faces.forEach(function (g) { if (g.name === name) { f = g; g.at = n; } n += g.x.length * g.z.length; });
            var u = { name: name, o: [f.o[0], -f.o[1] + piece.z], r: [f.r[0], -f.r[1]], n: [f.n[0], -f.n[1]], len: f.len, xs: f.x.slice(), zs: f.z, rows: f.z.length, wall: name.charAt(0) === "W" || name.charAt(0) === "K", low: name === "NEW", light: [], cells: [], runs: [] };
            u.yaw = Math.atan2(u.n[0], u.n[1]);
            f.x.forEach(function (x, c) { u.light.push({ p: piece, at: f.at + c * f.z.length }); });
            u.cols = u.xs.length;
            return u;
        }
        function join(a, b) { b.xs.forEach(function (x) { a.xs.push(x + a.len); }); a.light = a.light.concat(b.light); a.len += b.len; a.cols = a.xs.length; return a; }
        var mid = p.pieces.slice(1, -1), F = p.pieces[0], B = p.pieces[p.pieces.length - 1];
        mid.forEach(function (m) {
            ["La", "Ra", "Lb", "Rb"].forEach(function (n) { p.units.push(unit(m, n)); });
            var g = h.mesh.M.faces, y = m.z - 1.2;
            p.rects.push([-4.84, y - 0.335, -1.16, y + 0.335], [1.16, y - 0.335, 4.84, y + 0.335]);
        });
        p.fresh = unit(B, "NEW");
        p.units.push(unit(B, "KL"), unit(B, "KR"));
        var left = unit(F, "WL"), right = null;
        mid.forEach(function (m) { left = join(left, unit(m, "WL")); });
        mid.slice().reverse().forEach(function (m) { var u = unit(m, "WR"); right = right ? join(right, u) : u; });
        p.units.push(left, right, unit(B, "WL"), unit(B, "WR"));
        // what one does not walk through: the counter and the one who sells, the sweets machine, the plant, the yellow sign
        p.rects.push([3.69, -4.62, HW, -1.59], [-2.12, -0.8, -1.78, -0.45], [-HW, -0.95, -5.3, -0.2], [2.18, -0.98, 2.52, -0.56]);
        p.counter = { x0: 3.69, x1: 4.39, z0: -4.13, z1: -1.59, y: 0.965 };
        p.lanes = [0, -5.42, 5.42];
        // the frames on the walls and at the ends of the shelves, the sign over the door…
        p.pieces.forEach(function (q) {
            h.mesh[q.k].anchors.forEach(function (a, i) { p.anchors.push({ kind: a.kind, p: q, no: i, o: [a.o[0], a.o[2], -a.o[1] + q.z], x: [a.u[0], a.u[2], -a.u[1]], y: [a.v[0], a.v[2], -a.v[1]] }); });
        });
        return p;
    }
    /* Each shelf of titles gets its bays (8 boxes wide), one after the other. A store had several boxes of a movie: copies
       fill the last bay of each, and the whole store when your playlist is small. False: the store is too short. */
    function place(p, secs) {
        var bays = [], fresh = -1, i, b, need = [], total = 0;
        secs.forEach(function (s, i) { if (s.id === "new") fresh = i; });
        p.units.forEach(function (u) { for (i = 0; i < u.cols; i += BAY) bays.push({ u: u, c: i, n: BAY * u.rows }); });
        if (fresh < 0) for (i = 0; i < p.fresh.cols; i += BAY) bays.push({ u: p.fresh, c: i, n: BAY * p.fresh.rows });
        // how many bays each one takes when every title has f boxes
        function walk(f, keep) {
            var at = 0, out = [];
            for (var s = 0; s < secs.length; s++) {
                if (s === fresh) continue;
                var want = secs[s].items.length * f, got = 0;
                while (got < want) { if (at >= bays.length) return null; got += bays[at].n; if (keep) out.push({ s: s, b: bays[at] }); at++; }
            }
            return keep ? out : at;
        }
        if (walk(1) === null) return false;
        var lo = 1, hi = 5, best = 1;
        for (i = 0; i < 12; i++) { b = (lo + hi) / 2; if (walk(b) === null) hi = b; else { best = b; lo = b; } }
        var got = walk(best, true);
        function fill(list, items) {
            // list: bays of one shelf of titles; the best known ones have a box more
            var n = 0, seq = [], q, c, r;
            list.forEach(function (b) { n += b.n; });
            var each = Math.min(8, Math.floor(n / items.length)), more = each >= 8 ? 0 : n - each * items.length;
            items.forEach(function (it, i) { for (q = 0; q < each + (i < more ? 1 : 0); q++) seq.push(i); });
            n = 0;
            list.forEach(function (b) { ROW_ORDER[b.u.rows].forEach(function (r) { for (c = 0; c < BAY; c++) { b.u.fill = b.u.fill || []; b.u.fill[(b.c + c) * b.u.rows + r] = n < seq.length ? seq[n] : -1; n++; } }); });
        }
        secs.forEach(function (s, si) {
            var list = si === fresh ? [0, 1, 2].map(function (q) { return { u: p.fresh, c: q * BAY, n: BAY * p.fresh.rows }; }) : got.filter(function (g) { return g.s === si; }).map(function (g) { return g.b; });
            if (!list.length) return;
            fill(list, s.items);
            list.forEach(function (b) { var l = b.u.runs[b.u.runs.length - 1]; if (l && l.sec === si && l.c0 + l.n === b.c) l.n += BAY; else b.u.runs.push({ sec: si, f: b.u, c0: b.c, n: BAY }); });
        });
        p.units.push(p.fresh);
        return true;
    }

    /* ---------- the shaders ---------- */
    var HEAD3 = "#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2DArray;\nprecision highp samplerCube;\n";
    // what is written: light as it is, or in 8 bits where the chip cannot keep more
    var OUT = "\n#ifdef LDR\nvec3 enc(vec3 c){return sqrt(min(c,8.)/8.);}\nvec3 dec(vec3 c){return c*c*8.;}\n#else\nvec3 enc(vec3 c){return min(c,60.);}\nvec3 dec(vec3 c){return c;}\n#endif\n";
    /* What is around, as seen from a point p along r: a small picture of the store, corrected for where one stands (a room is a
       box: where does the line meet it?) */
    var ENV = "uniform samplerCube u_env;uniform vec3 u_at;uniform vec3 u_half;" +
        "vec3 around(vec3 p,vec3 r,float lod){vec3 c=vec3(0.," + (CEIL / 2) + ",u_at.z),q=p-c,s=1./(abs(r)+1e-4)*sign(r+1e-6);vec3 a=(u_half-q)*s,b=(-u_half-q)*s,m=max(a,b);float t=max(min(min(m.x,m.y),m.z),0.);return textureLod(u_env,p+r*t-u_at,lod).rgb;}";
    var VS_WORLD = HEAD3 + "layout(location=0) in vec3 a_p;layout(location=1) in float a_m;layout(location=2) in vec3 a_n;layout(location=3) in float a_f;layout(location=4) in vec2 a_u;layout(location=5) in vec2 a_l;" +
        "uniform mat4 u_vp;uniform vec3 u_lo,u_size;uniform float u_z;uniform sampler2D u_mats;out vec3 v_w;out vec3 v_n;out vec2 v_u;out vec2 v_l;flat out vec4 v_a;flat out vec4 v_b;flat out vec4 v_c;" +
        "void main(){vec3 p=u_lo+a_p*u_size+vec3(0.,0.,u_z);int m=int(a_m+.5);v_a=texelFetch(u_mats,ivec2(0,m),0);v_b=texelFetch(u_mats,ivec2(1,m),0);v_c=texelFetch(u_mats,ivec2(2,m),0);" +
        "v_w=p;v_n=a_n;v_u=a_f>.5?a_u/65535.*3.-1.:a_u/1024.-32.;v_l=a_l/65535.;gl_Position=u_vp*vec4(p,1.);}";
    var FS_WORLD = HEAD3 + "in vec3 v_w;in vec3 v_n;in vec2 v_u;in vec2 v_l;flat in vec4 v_a;flat in vec4 v_b;flat in vec4 v_c;" +
        "uniform sampler2DArray u_base,u_nr;uniform sampler2D u_lm,u_ln,u_mir;uniform vec2 u_lmax;uniform vec3 u_eye;uniform float u_neon,u_dim;uniform vec4 u_view;out vec4 o;" + OUT + ENV +
        "void main(){vec3 N=normalize(v_n),e=u_eye-v_w,V=normalize(e);vec3 uv=vec3(v_u,v_c.x);vec3 base=texture(u_base,uv).rgb*v_a.rgb;vec3 t=texture(u_nr,uv,.5).xyz;float ro=clamp(t.z*v_a.w,.03,1.);" +
        // the small relief: the picture's own directions, found from how it is stretched here
        "vec2 k=(t.xy*2.-1.)*v_c.z;vec3 d1=dFdx(v_w),d2=dFdy(v_w);vec2 u1=dFdx(v_u),u2=dFdy(v_u);vec3 q2=cross(d2,N),q1=cross(N,d1),tx=q2*u1.x+q1*u2.x,ty=q2*u1.y+q1*u2.y;float im=inversesqrt(max(max(dot(tx,tx),dot(ty,ty)),1e-20));" +
        "vec3 n=normalize(N+(tx*k.x-ty*k.y)*im);" +
        "vec3 L=pow(texture(u_lm,v_l).rgb,vec3(2.2))*u_lmax.x+pow(texture(u_ln,v_l).rgb,vec3(2.2))*u_lmax.y*u_neon;" +
        "L*=clamp(1.+(n.y-N.y)*.7+dot(n-N,V)*.55,.35,1.7);float lit=dot(L,vec3(.3,.55,.15)),nv=clamp(dot(n,V),0.,1.),metal=v_b.w;vec3 f0=mix(vec3(.04),base,metal);" +
        "vec3 F=f0+(max(vec3(1.-ro),f0)-f0)*pow(1.-nv,5.);vec3 r=reflect(-V,n);float occ=clamp(lit*2.4+.04,0.,1.);" +
        "vec3 s=around(v_w,r,sqrt(ro)*6.2)*F*occ;" +
        // the waxed tiles: the store upside down, blurred
        "if(v_c.y>1.5&&u_view.z>.5){vec2 g=gl_FragCoord.xy/u_view.xy+n.xz*.05;float l=1.1+ro*6.;vec2 w=exp2(l)*.6/vec2(textureSize(u_mir,0));vec3 m=dec(textureLod(u_mir,g+w*vec2(.5,1.),l).rgb)+dec(textureLod(u_mir,g+w*vec2(-1.,.5),l).rgb)+dec(textureLod(u_mir,g+w*vec2(-.5,-1.),l).rgb)+dec(textureLod(u_mir,g+w*vec2(1.,-.5),l).rgb);s=m*.25*F;}" +
        "vec3 c=base*(1.-metal)*L+s+v_b.rgb*(v_c.y>.5&&v_c.y<1.5?.02+.98*u_neon:1.);o=vec4(enc(c*u_dim),1.);}";
    // the panes, the globe of sweets: only their shine
    var FS_GLASS = HEAD3 + "in vec3 v_w;in vec3 v_n;in vec2 v_u;in vec2 v_l;flat in vec4 v_a;flat in vec4 v_b;flat in vec4 v_c;uniform vec3 u_eye;uniform float u_dim;out vec4 o;" + OUT + ENV +
        "void main(){vec3 N=normalize(v_n),V=normalize(u_eye-v_w);if(dot(N,V)<0.)N=-N;float f=.045+.95*pow(1.-dot(N,V),5.);vec3 s=around(v_w,reflect(-V,N),1.4)*f;o=vec4(enc(s*u_dim),f*.6+.02);}";
    // the street, the television: a picture that gives its own light
    var FS_SELF = HEAD3 + "in vec3 v_w;in vec3 v_n;in vec2 v_u;in vec2 v_l;flat in vec4 v_a;flat in vec4 v_b;flat in vec4 v_c;uniform sampler2D u_pic;uniform float u_kind,u_time,u_dim,u_max;uniform vec3 u_eye;out vec4 o;" + OUT + ENV +
        "void main(){vec3 c;if(u_kind<.5)c=pow(texture(u_pic,v_u).rgb,vec3(2.2))*u_max;else{vec2 q=v_u;vec3 t=pow(texture(u_pic,q).rgb,vec3(2.2));float l=.86+.14*sin(q.y*640.),r=1.+.10*smoothstep(0.,.12,abs(fract(q.y+u_time*.11)-.5)-.38);" +
        "vec2 e=smoothstep(vec2(0.),vec2(.035),q)*smoothstep(vec2(0.),vec2(.035),1.-q);vec3 N=normalize(v_n),V=normalize(u_eye-v_w);c=(t*2.1*l*r+vec3(.008,.011,.016))*e.x*e.y+around(v_w,reflect(-V,N),2.2)*(.05+.6*pow(1.-max(dot(N,V),0.),5.));}o=vec4(enc(c*u_dim),1.);}";
    /* The boxes. a_v, a_f: a corner of a box with soft edges, the side it belongs to; a_i: its foot and its turn; a_j: its title, how far
       it leans back; a_t, a_b: the light at its top and its foot (.a: its own number); a_x, a_y: the neon's there; a_d: the sharp cover's
       layer (-1: none), small cover there, out of the shelf (0 to 1; under 0: taken) */
    var VS_BOX = HEAD3 + "layout(location=0) in vec3 a_v;layout(location=1) in vec3 a_f;layout(location=2) in vec4 a_i;layout(location=3) in vec2 a_j;layout(location=4) in vec4 a_t;layout(location=5) in vec4 a_b;layout(location=6) in vec4 a_x;layout(location=7) in vec4 a_y;layout(location=8) in vec3 a_d;" +
        "uniform mat4 u_vp;uniform vec4 u_lmax;uniform float u_neon,u_foc;out vec3 v_q;out vec3 v_f;out vec3 v_w;out vec3 v_n;out vec3 v_l;flat out vec4 v_d;flat out vec2 v_s;" +
        "void main(){vec3 h=vec3(" + (BW / 2) + "," + (BH / 2) + "," + (BD / 2) + "),b=vec3(.0022);float k=max(a_d.z,0.);vec3 p=a_v*(h-b*(1.-abs(a_f)));v_q=p/h*.5+.5;p*=(1.+k*.08)*step(-.5,a_d.z);" +
        "float c=cos(a_i.w),s=sin(a_i.w),ct=cos(a_j.y),st=sin(a_j.y);vec3 R=vec3(c,0.,-s),n=vec3(s,0.,c),U=vec3(0.,ct,0.)-n*st,Z=n*ct+vec3(0.,st,0.);" +
        "vec3 w=a_i.xyz+R*p.x+U*(p.y+h.y+k*.012)+Z*(p.z-h.z+k*.075);gl_Position=u_vp*vec4(w,1.);v_w=w;v_f=a_f;v_n=R*a_f.x+U*a_f.y+Z*a_f.z;" +
        "vec3 g=pow(mix(a_b.rgb,a_t.rgb,v_q.y),vec3(2.2))*u_lmax.x+pow(mix(a_y.rgb,a_x.rgb,v_q.y),vec3(2.2))*a_x.a*u_lmax.y*u_neon;" +
        "v_l=g*mix(u_foc,1.6,k)*(a_f.z>.5?1.:a_f.y>.5?1.15:a_f.z<-.5?.1:abs(a_f.x)>.5?.42:.2);v_d=vec4(a_d,a_t.a);v_s=vec2(mod(a_j.x,64.),floor(a_j.x/64.));}";
    var FS_BOX = HEAD3 + "in vec3 v_q;in vec3 v_f;in vec3 v_w;in vec3 v_n;in vec3 v_l;flat in vec4 v_d;flat in vec2 v_s;uniform sampler2DArray u_near;uniform sampler2D u_far;uniform float u_rows,u_dim;uniform vec3 u_eye;out vec4 o;" + OUT + ENV +
        "vec3 hue(float h){return .5+.5*cos(6.2832*(h+vec3(0.,.33,.67)));}" +
        "void main(){vec2 q=(v_q.xy-.5)*vec2(1.05,1.036)+.5;q.y=1.-q.y;vec2 x=dFdx(q),y=dFdy(q),c=vec2(1./64.,1./u_rows);vec3 N=normalize(v_n),V=normalize(u_eye-v_w),t;float own=fract(v_d.w*7.31),front=step(.72,v_f.z);" +
        "vec3 shell=own<.72?vec3(.012,.011,.014):own<.88?vec3(.62,.6,.57):vec3(.03,.035,.075);" +
        "if(front>.5){vec2 w=fwidth(q)+1e-5,i=smoothstep(-w,w,q)*smoothstep(-w,w,1.-q);" +
        "if(v_d.x>=0.)t=textureGrad(u_near,vec3(q,v_d.x),x,y).rgb;" +
        "else if(v_d.y>.5){float m=exp2(clamp(.5*log2(max(dot(x*vec2(32.,64.),x*vec2(32.,64.)),dot(y*vec2(32.,64.),y*vec2(32.,64.)))),0.,4.));vec2 h=min(vec2(.5)*m/vec2(32.,64.),vec2(.45));t=pow(textureGrad(u_far,(v_s+clamp(q,h,1.-h))*c,x*c,y*c).rgb,vec3(2.2));}" +
        "else{vec3 a=hue(v_d.w)*.10+.012;t=a*(1.15-q.y*.8);}" +
        "t=mix(shell,t,i.x*i.y);}" +
        // its sides: the sleeve goes round the back's side, the other one shows the plastic and its seam
        "else if(v_f.x<-.72&&v_d.y>.5){t=pow(textureLod(u_far,(v_s+vec2(.06,.5))*c,3.).rgb,vec3(2.2))*.7+.006;t=mix(shell,t,step(.03,v_q.y)*step(v_q.y,.97));}" +
        "else t=shell*(1.-.6*step(abs(v_q.z-.5),.03));" +
        // a sheet of plastic is never quite flat
        "vec3 n=normalize(N+front*(dFdx(v_w)*0.+vec3(sin(v_q.y*3.+v_d.w*40.),sin(v_q.x*2.+v_d.w*23.),0.)*.006));vec3 r=reflect(-V,n);float nv=max(dot(n,V),0.),lit=dot(v_l,vec3(.3,.55,.15)),F=.04+.8*pow(1.-nv,5.);" +
        "o=vec4(enc((t*v_l+around(v_w,r,1.7)*F*clamp(lit*2.6+.05,0.,1.))*u_dim),1.);}";
    // words on the shelves, posters, the sign over the door: one picture on one plane
    var VS_PIC = HEAD3 + "layout(location=0) in vec2 a_q;uniform mat4 u_vp;uniform vec3 u_o,u_x,u_y;out vec2 v_q;out vec3 v_w;void main(){v_q=vec2(a_q.x,1.-a_q.y);v_w=u_o+u_x*a_q.x+u_y*a_q.y;gl_Position=u_vp*vec4(v_w,1.);}";
    var FS_PIC = HEAD3 + "in vec2 v_q;in vec3 v_w;uniform sampler2D u_pic;uniform vec3 u_c,u_d,u_n,u_eye;uniform float u_kind,u_alpha;uniform vec4 u_cut;out vec4 o;" + OUT + ENV +
        "void main(){vec2 q=u_cut.xy+v_q*u_cut.zw;vec4 t=texture(u_pic,q);if(u_kind>.5){vec3 V=normalize(u_eye-v_w);float f=.04+.9*pow(1.-max(dot(u_n,V),0.),5.);vec3 L=mix(u_c,u_d,v_q.y);o=vec4(enc(pow(t.rgb,vec3(2.2))*L+around(v_w,reflect(-V,u_n),1.2)*f*clamp(dot(L,vec3(.6)),0.,.8)),1.);return;}" +
        "float a=t.a*u_alpha;if(a<.004)discard;vec3 c=pow(t.rgb/max(t.a,.001),vec3(2.2))*u_c;\n#ifdef LDR\no=vec4(enc(c)*a,a);\n#else\no=vec4(c*a,a);\n#endif\n}";
    // the pictures made from pictures: what is around, the bloom, the last touch
    var VS_ALL = HEAD3 + "out vec2 v_q;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));v_q=p;gl_Position=vec4(p*2.-1.,0.,1.);}";
    var FS_CUBE = HEAD3 + "in vec2 v_q;uniform sampler2D u_pic;uniform vec3 u_r,u_u,u_f;uniform float u_max;out vec4 o;" + OUT + "void main(){vec2 q=v_q*2.-1.;vec3 d=normalize(u_f+u_r*q.x+u_u*q.y);vec2 e=vec2(atan(d.x,-d.z)/6.28318+.5,.5-asin(clamp(d.y,-1.,1.))/3.14159);o=vec4(enc(pow(textureLod(u_pic,e,0.).rgb,vec3(2.2))*u_max),1.);}";
    var FS_DOWN = HEAD3 + "in vec2 v_q;uniform sampler2D u_pic;uniform float u_first;out vec4 o;" + OUT +
        "vec3 g(vec2 d){vec3 c=dec(texture(u_pic,v_q+d/vec2(textureSize(u_pic,0))).rgb);return u_first>.5?c/(1.+max(c.r,max(c.g,c.b))*.12):c;}" +
        "void main(){o=vec4(enc(g(vec2(0.))*.25+(g(vec2(-1.,-1.))+g(vec2(1.,-1.))+g(vec2(-1.,1.))+g(vec2(1.,1.)))*.125+(g(vec2(-2.,0.))+g(vec2(2.,0.))+g(vec2(0.,-2.))+g(vec2(0.,2.)))*.0625),1.);}";
    var FS_UP = HEAD3 + "in vec2 v_q;uniform sampler2D u_pic,u_big;uniform float u_mix;out vec4 o;" + OUT +
        "void main(){vec2 w=1./vec2(textureSize(u_pic,0));vec3 c=dec(texture(u_pic,v_q+w*vec2(-1.,-1.)).rgb)+dec(texture(u_pic,v_q+w*vec2(1.,-1.)).rgb)+dec(texture(u_pic,v_q+w*vec2(-1.,1.)).rgb)+dec(texture(u_pic,v_q+w).rgb);" +
        "c=c*.125+dec(texture(u_pic,v_q).rgb)*.5;o=vec4(enc(mix(dec(texture(u_big,v_q).rgb),c,u_mix)),1.);}";
    /* The last touch: the bloom, a film's curve (fitted on Blender's, which the store was lit with: shadows that hold, lights that turn
       white slowly), darker corners, a grain that hides the steps of 8 bits. u_soft: what is behind the box in your hand is out of focus */
    var FS_LAST = HEAD3 + "in vec2 v_q;uniform sampler2D u_pic,u_glow,u_blur;uniform float u_bloom,u_soft,u_expo,u_time;out vec4 o;" + OUT +
        "void main(){vec3 c=dec(texture(u_pic,v_q).rgb),g=dec(texture(u_glow,v_q).rgb);c=mix(c,dec(texture(u_blur,v_q).rgb),u_soft);c=mix(c,g,u_bloom)*u_expo;vec2 p=v_q-.5;c*=1.-dot(p,p)*.42;c=mix(c,vec3(dot(c,vec3(.25,.6,.15))),.05);" +
        "c=pow(max(c,0.),vec3(.95));c=1.03*c/(c+.238)-.006;float n=fract(sin(dot(gl_FragCoord.xy+u_time,vec2(12.9898,78.233)))*43758.5453)-.5;o=vec4(c+n*.012,1.);}";

    function Room(api) {
        var cv = document.createElement("canvas"), gl = null, shut = false, h = null;
        try { h = open(api.scene); } catch (e) { TV.log("video store: " + e.message); return null; }
        api.scene = null;
        try { gl = cv.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: false }); } catch (e) {}
        if (!gl) return null;
        cv.className = "vs__gl";
        api.stage.appendChild(cv);
        var bytes = 0, gone = [], phone = api.phone;                       // gone: what is let go when leaving
        function on(t, n, f, o) { t.addEventListener(n, f, o); gone.push(function () { t.removeEventListener(n, f, o); }); }
        var LDR = !gl.getExtension("EXT_color_buffer_float"), aniso = gl.getExtension("EXT_texture_filter_anisotropic");
        var FMT = LDR ? [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE] : [gl.R11F_G11F_B10F, gl.RGB, gl.HALF_FLOAT];

        function program(vs, fs, names) {
            var p = gl.createProgram();
            [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (s) {
                var o = gl.createShader(s[0]);
                gl.shaderSource(o, LDR ? s[1].replace("#version 300 es\n", "#version 300 es\n#define LDR\n") : s[1]); gl.compileShader(o); gl.attachShader(p, o); gl.deleteShader(o);
                if (TV.DEV && !gl.getShaderParameter(o, gl.COMPILE_STATUS)) TV.log("video store shader: " + gl.getShaderInfoLog(o));
            });
            gl.linkProgram(p);
            var out = { p: p };
            names.split(" ").forEach(function (n) { out[n] = gl.getUniformLocation(p, "u_" + n); });
            return out;
        }
        var P = {
            world: program(VS_WORLD, FS_WORLD, "vp lo size z mats base nr lm ln mir lmax eye neon dim view env at half"),
            glass: program(VS_WORLD, FS_GLASS, "vp lo size z mats eye dim env at half"),
            self: program(VS_WORLD, FS_SELF, "vp lo size z mats pic kind time dim max eye env at half"),
            box: program(VS_BOX, FS_BOX, "vp lmax foc neon near far rows dim eye env at half"),
            pic: program(VS_PIC, FS_PIC, "vp o x y pic c d n eye kind alpha cut env at half"),
            cube: program(VS_ALL, FS_CUBE, "pic r u f max"), down: program(VS_ALL, FS_DOWN, "pic first"), up: program(VS_ALL, FS_UP, "pic big mix"), last: program(VS_ALL, FS_LAST, "pic glow blur bloom soft expo time")
        };
        function drop() { try { var x = gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); } catch (e) {} if (cv.parentNode) cv.parentNode.removeChild(cv); cv.width = cv.height = 1; }
        for (var nm in P) if (!gl.getProgramParameter(P[nm].p, gl.LINK_STATUS)) { TV.log("video store: the shaders do not run here (" + nm + "): " + gl.getProgramInfoLog(P[nm].p)); drop(); return null; }

        /* ---------- the shelves filled ---------- */
        var secs = api.plan.sections, plan = null, k;
        for (k = 1; k < 12; k++) { plan = planOf(h, k); if (place(plan, secs)) break; }
        var titles = [], boxes = [], spots = [], many = 0;           // titles: { it, sec }; boxes: { t (-1: the store's own), x, y, z, yaw, u, c, r }; spots: where each shelf of titles begins
        (function () {
            var byId = {}, seen = {};
            seed = 7;
            plan.units.forEach(function (u) {
                var c, r, i, run, order = ROW_ORDER[u.rows];
                u.runs.forEach(function (run) { if (!spots[run.sec]) spots[run.sec] = { u: u, c: run.c0 + 3, r: order[1] }; });
                for (c = 0; c < u.cols; c++) for (r = 0; r < u.rows; r++) {
                    run = runAt(u, c);
                    i = u.fill && u.fill[c * u.rows + r] !== undefined ? u.fill[c * u.rows + r] : -1;
                    var it = run && i >= 0 ? secs[run.sec].items[i] : null, t = -1;
                    if (it) {
                        t = byId[it.id];
                        if (t === undefined) { t = byId[it.id] = titles.length; titles.push({ it: it, sec: run.sec, st: 0, near: -1, far: false, d: 1e9 }); }
                        // a place left empty here and there: somebody has it at home (never the only box of a title)
                        if (seen[it.id] && rnd() < 0.05) continue;
                        seen[it.id] = 1; many++;
                    }
                    // as hands leave them: a little to the side, turned, pulled out
                    var a = u.xs[c] + (rnd() - 0.5) * 0.007, out = -0.005 - rnd() * 0.004 + (rnd() < 0.07 ? 0.012 : 0);
                    if (it) u.cells[c * u.rows + r] = boxes.length;
                    boxes.push({ t: t, x: u.o[0] + u.r[0] * a + u.n[0] * out, y: u.zs[r], z: u.o[1] + u.r[1] * a + u.n[1] * out, yaw: u.yaw + (rnd() - 0.5) * (rnd() < 0.12 ? 0.10 : 0.028), u: u, c: c, r: r, l: u.light[c] });
                }
            });
        })();
        function runAt(u, c) { for (var i = 0; i < u.runs.length; i++) if (c >= u.runs[i].c0 && c < u.runs[i].c0 + u.runs[i].n) return u.runs[i]; return null; }

        /* ---------- to the graphics chip ---------- */
        var bufs = [], texs = [];
        function buffer(data, target, usage) { var b = gl.createBuffer(); gl.bindBuffer(target || gl.ARRAY_BUFFER, b); gl.bufferData(target || gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW); bytes += data.byteLength; bufs.push(b); return b; }
        function attr(i, n, type, norm, stride, off, div) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, norm, stride, off); if (div) gl.vertexAttribDivisor(i, div); }
        function texture(target, unit) { var t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, t); texs.push(t); return t; }
        function bind(target, unit, t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, t); }
        function filter(target, min, wrap) { gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap); }
        var A2 = gl.TEXTURE_2D_ARRAY, T2 = gl.TEXTURE_2D, piece = {};
        ["F", "M", "B"].forEach(function (n) {
            var m = h.mesh[n], v = gl.createVertexArray();
            gl.bindVertexArray(v);
            buffer(h.bytes(m.v));
            attr(0, 3, gl.UNSIGNED_SHORT, true, 20, 0); attr(1, 1, gl.UNSIGNED_SHORT, false, 20, 6); attr(2, 3, gl.BYTE, true, 20, 8); attr(3, 1, gl.UNSIGNED_BYTE, false, 20, 11); attr(4, 2, gl.UNSIGNED_SHORT, false, 20, 12); attr(5, 2, gl.UNSIGNED_SHORT, false, 20, 16);
            buffer(h.bytes(m.i), gl.ELEMENT_ARRAY_BUFFER);
            piece[n] = { vao: v, m: m, type: m.wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, wide: m.wide ? 4 : 2 };
        });
        gl.bindVertexArray(null);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        var mats = texture(T2, 9);
        gl.texImage2D(T2, 0, gl.RGBA32F, 3, h.matn, 0, gl.RGBA, gl.FLOAT, new Float32Array(h.data.slice(h.at + h.mats[0], h.at + h.mats[0] + h.mats[1])));
        gl.texParameteri(T2, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(T2, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

        /* ---------- the pictures of the scene: read (away from the page's own work), then put on the chip a few at a time ---------- */
        var S1 = h.tex.base, S2 = h.tex.nr, LN = h.tex.layers, levels = function (n) { return Math.floor(Math.log(n) / Math.LN2 + 1e-6) + 1; };
        var base = texture(A2, 0);
        gl.texStorage3D(A2, levels(S1), gl.SRGB8_ALPHA8, S1, S1, LN); filter(A2, gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT);
        if (aniso) gl.texParameterf(A2, aniso.TEXTURE_MAX_ANISOTROPY_EXT, phone ? 2 : 8);
        var nrs = texture(A2, 4);
        gl.texStorage3D(A2, levels(S2), gl.RGBA8, S2, S2, LN); filter(A2, gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT);
        if (aniso) gl.texParameterf(A2, aniso.TEXTURE_MAX_ANISOTROPY_EXT, phone ? 1 : 4);
        bytes += LN * (S1 * S1 + S2 * S2) * 4 * 1.33;
        var lights = {}, street = null, envs = {}, todo = [], loaded = 0, wantN = 0, failed = false, RGBA = gl.RGBA, U8 = gl.UNSIGNED_BYTE;
        function decode(at, put) {
            wantN++;
            var b = new Blob([h.bytes(at)], { type: "image/webp" });
            function done(p) { if (shut) { if (p.close) p.close(); return; } todo.push(function () { put(p); if (p.close) p.close(); loaded++; }); }
            function plain() { var im = new Image(), u = URL.createObjectURL(b); im.onload = function () { URL.revokeObjectURL(u); done(im); }; im.onerror = function () { failed = true; }; im.src = u; }
            if (!global.createImageBitmap) { plain(); return; }
            global.createImageBitmap(b, { premultiplyAlpha: "none", colorSpaceConversion: "none" }).then(done, plain);
        }
        function flat2(p, unit, mips, wrap) {
            var t = texture(T2, unit), w = p.width, hh = p.height;
            gl.texStorage2D(T2, mips, gl.RGBA8, w, hh); gl.texSubImage2D(T2, 0, 0, 0, RGBA, U8, p);
            if (mips > 1) gl.generateMipmap(T2);
            filter(T2, mips > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR, wrap || gl.CLAMP_TO_EDGE);
            bytes += w * hh * 4 * (mips > 1 ? 1.33 : 1);
            return t;
        }
        (function () {
            for (var i = 0; i < LN; i++) (function (l) {
                decode(h.img["b" + l], function (p) { bind(A2, 0, base); gl.texSubImage3D(A2, 0, 0, 0, l, S1, S1, 1, RGBA, U8, p); });
                decode(h.img["n" + l], function (p) { bind(A2, 4, nrs); gl.texSubImage3D(A2, 0, 0, 0, l, S2, S2, 1, RGBA, U8, p); });
            })(i);
            Object.keys(h.lm).forEach(function (n) { decode(h.lm[n].at, function (p) { lights[n] = { t: flat2(p, 5, 2), max: h.lm[n].max }; }); });
            decode(h.street.at, function (p) { street = flat2(p, 3, levels(p.width), gl.MIRRORED_REPEAT); gl.texParameteri(T2, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); });
            ["F", "M"].forEach(function (n) { decode(h["env" + n].at, function (p) { envs[n] = cube(p, h["env" + n].max); }); });
        })();
        var vaoNone = gl.createVertexArray(), fbo = gl.createFramebuffer();
        // what is around, from a panorama to a cube with softer and softer pictures: the shine of what is rough
        function cube(p, max) {
            var pan = flat2(p, 3, 1), t = texture(gl.TEXTURE_CUBE_MAP, 8), n = phone ? 64 : 128, i;
            gl.texStorage2D(gl.TEXTURE_CUBE_MAP, levels(n), FMT[0], n, n);
            filter(gl.TEXTURE_CUBE_MAP, gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);
            gl.useProgram(P.cube.p); gl.uniform1i(P.cube.pic, 3); gl.uniform1f(P.cube.max, max);
            gl.bindVertexArray(vaoNone); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, n, n); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
            [[[1, 0, 0], [0, 0, -1], [0, -1, 0]], [[-1, 0, 0], [0, 0, 1], [0, -1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, -1]], [[0, 0, 1], [1, 0, 0], [0, -1, 0]], [[0, 0, -1], [-1, 0, 0], [0, -1, 0]]].forEach(function (f, i) {
                gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, t, 0);
                gl.uniform3fv(P.cube.f, f[0]); gl.uniform3fv(P.cube.r, f[1]); gl.uniform3fv(P.cube.u, f[2]); gl.drawArrays(gl.TRIANGLES, 0, 3);
            });
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            bind(gl.TEXTURE_CUBE_MAP, 8, t); gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
            bind(T2, 3, null); gl.deleteTexture(pan); texs.splice(texs.indexOf(pan), 1);
            bytes += n * n * 6 * 4 * 1.33;
            return t;
        }

        // (a 4K screen shows a box of the shelf 380 points high; the last two layers: the store's own cases)
        var fine = !phone && (global.innerHeight || 1080) * (global.devicePixelRatio || 1) > 1500, NW = fine ? 240 : 176, NH = fine ? 360 : 264, LAYERS = phone ? 96 : fine ? 168 : 208;
        // the boxes: a box with soft edges, and one line of numbers per box (the last one is the box put on the counter)
        var N = boxes.length + 1, fix = new Float32Array(N * 6), lit = new Uint8Array(N * 16), dyn = new Float32Array(N * 3), dynB, dynNew = true;
        var SL = h.slots, slotOf = {};
        ["F", "M1", "M2", "B", "M4_neon", "M3_neon", "B_neon"].forEach(function (n) { slotOf[n] = h.bytes(SL[n]); });
        // where a piece has its light: its own, and the neon's (far from it, less and less)
        plan.pieces.forEach(function (p) {
            p.lm = p.k === "M" ? (p.first ? "M1" : "M2") : p.k;
            p.ln = p.k === "B" ? "B_neon" : p.k === "M" ? (p.back === 1 ? "M4_neon" : "M3_neon") : "";
            p.ls = p.k === "M" && p.back > 2 ? Math.pow(0.42, p.back - 2) : 1;
        });
        function litBox(i, p, at, bottomToo, own) {
            var a = slotOf[p.lm], n = p.ln ? slotOf[p.ln] : null, j = i * 16, q = at * 6, e;
            for (e = 0; e < 3; e++) { lit[j + e] = a[q + 3 + e]; lit[j + 4 + e] = a[q + (bottomToo ? 0 : 3) + e]; lit[j + 8 + e] = n ? n[q + 3 + e] : 0; lit[j + 12 + e] = n ? n[q + e] : 0; }
            lit[j + 3] = own; lit[j + 11] = Math.round(255 * p.ls);
        }
        (function () {
            for (var b = 0; b < boxes.length; b++) {
                var o = boxes[b], j = b * 6;
                fix[j] = o.x; fix[j + 1] = o.y; fix[j + 2] = o.z; fix[j + 3] = o.yaw; fix[j + 4] = Math.max(0, o.t); fix[j + 5] = TILT;
                litBox(b, o.l.p, o.l.at + o.r, true, o.t < 0 ? b * 53 % 256 : o.t * 97 % 256);
                dyn[b * 3] = o.t < 0 ? LAYERS - 1 - (b * 7 + (b >> 3)) % 2 : -1; dyn[b * 3 + 1] = 0;
            }
        })();
        dyn[(N - 1) * 3 + 2] = -1;
        // the boxes of a shelf follow each other: a shelf out of sight, or seen from behind, is not drawn at all
        plan.units.forEach(function (u) { u.from = boxes.length; u.to = 0; });
        boxes.forEach(function (o, i) { o.u.from = Math.min(o.u.from, i); o.u.to = Math.max(o.u.to, i + 1); });
        plan.units.forEach(function (u) { var a = u.o, b = [a[0] + u.r[0] * u.len, a[1] + u.r[1] * u.len]; u.box = [Math.min(a[0], b[0]) - 0.1, 0, Math.min(a[1], b[1]) - 0.1, Math.max(a[0], b[0]) + 0.1, 2, Math.max(a[1], b[1]) + 0.1]; });
        var vaoBox = gl.createVertexArray(), cubeN = 0;
        gl.bindVertexArray(vaoBox);
        (function () {
            // a corner is there three times, once for each side it touches: the edges and the corners are cut between them
            var v = [], idx = [], id = {}, S = [-1, 1];
            function corner(x, y, z, a) { var key = [x, y, z, a].join(); if (id[key] === undefined) { id[key] = v.length / 6; v.push(x, y, z, a === 0 ? x : 0, a === 1 ? y : 0, a === 2 ? z : 0); } return id[key]; }
            function P3(a, u, b, w, c) { var p = [0, 0, 0]; p[a] = u; p[b] = w; p[3 - a - b] = c; return p; }
            function face(l) {      // l: corners in a ring; turned so that they are seen from outside
                var q = l.map(function (i) { return [v[i * 6] - 0.2 * (v[i * 6 + 3] ? 0 : v[i * 6]), v[i * 6 + 1] - 0.2 * (v[i * 6 + 4] ? 0 : v[i * 6 + 1]), v[i * 6 + 2] - 0.2 * (v[i * 6 + 5] ? 0 : v[i * 6 + 2])]; });
                var a = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], b = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]], n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
                if (n[0] * q[0][0] + n[1] * q[0][1] + n[2] * q[0][2] < 0) l = l.slice().reverse();
                for (var i = 2; i < l.length; i++) idx.push(l[0], l[i - 1], l[i]);
            }
            [0, 1, 2].forEach(function (a) {
                var b = (a + 1) % 3, c = (a + 2) % 3;
                S.forEach(function (s) {
                    face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (q) { var p = [0, 0, 0]; p[a] = s; p[b] = q[0]; p[c] = q[1]; return corner(p[0], p[1], p[2], a); }));
                    S.forEach(function (t) { var e = [[-1, a], [1, a], [1, b], [-1, b]].map(function (q) { var p = [0, 0, 0]; p[a] = s; p[b] = t; p[c] = q[0]; return corner(p[0], p[1], p[2], q[1]); }); face(e); });
                });
            });
            S.forEach(function (x) { S.forEach(function (y) { S.forEach(function (z) { face([corner(x, y, z, 0), corner(x, y, z, 1), corner(x, y, z, 2)]); }); }); });
            cubeN = idx.length;
            buffer(new Float32Array(v)); attr(0, 3, gl.FLOAT, false, 24, 0); attr(1, 3, gl.FLOAT, false, 24, 12);
            buffer(new Uint16Array(idx), gl.ELEMENT_ARRAY_BUFFER);
        })();
        var fixB = buffer(fix), litB = buffer(lit);
        dynB = buffer(dyn, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
        function boxesFrom(n) {
            gl.bindBuffer(gl.ARRAY_BUFFER, fixB); attr(2, 4, gl.FLOAT, false, 24, n * 24, 1); attr(3, 2, gl.FLOAT, false, 24, n * 24 + 16, 1);
            gl.bindBuffer(gl.ARRAY_BUFFER, litB); for (var a = 0; a < 4; a++) attr(4 + a, 4, gl.UNSIGNED_BYTE, true, 16, n * 16 + a * 4, 1);
            gl.bindBuffer(gl.ARRAY_BUFFER, dynB); attr(8, 3, gl.FLOAT, false, 12, n * 12, 1);
        }
        boxesFrom(0);
        // one plane for the pictures
        var vaoPic = gl.createVertexArray();
        gl.bindVertexArray(vaoPic); buffer(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1])); attr(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);

        /* ---------- words and posters: pictures on planes ---------- */
        var pics = [];
        function picTexture(src, mips) {
            var t = texture(T2, 3);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!src.getContext);
            gl.texImage2D(T2, 0, gl.RGBA8, RGBA, U8, src);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            if (mips) gl.generateMipmap(T2);
            filter(T2, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR, gl.CLAMP_TO_EDGE);
            if (aniso && mips) gl.texParameterf(T2, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
            return t;
        }
        function dropTexture(t) { gl.deleteTexture(t); var i = texs.indexOf(t); if (i >= 0) texs.splice(i, 1); }
        // kind 0: words (what is around them stays), 1: a poster under its glass
        function pic(o, x, y, tex, kind, c, more) {
            var n = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1, p = { o: o, x: x, y: y, tex: tex, kind: kind, c: c, d: c, n: [n[0] / l, n[1] / l, n[2] / l], a: 1, cut: [0, 0, 1, 1] };
            if (more) Object.keys(more).forEach(function (k) { p[k] = more[k]; });
            pics.push(p);
            return p;
        }
        // a long name in two lines, cut at the word that makes them the most alike
        function cut2(name) {
            var l = name.split(" "), best = null, d = 1e9, i;
            for (i = 1; i < l.length; i++) { var a = l.slice(0, i).join(" "), b = l.slice(i).join(" "); if (a === "&" || /(^| )&$/.test(a) && i > 1) continue; if (Math.max(a.length, b.length) < d) { d = Math.max(a.length, b.length); best = [a, b]; } }
            return best && d < name.length * 0.8 ? best : null;
        }
        /* The name of a shelf: large letters, all the names the same height, narrower only when a long name needs it.
           { tex, w: how wide it is for a height of 1 } */
        function words(name, small, two) {
            if (two) {
                var c2 = canvas(8, 8), f2 = "700 72px 'Inter Display', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif", w2;
                c2.x.font = f2; w2 = Math.ceil(Math.max(c2.x.measureText(two[0]).width, c2.x.measureText(two[1]).width)) + 12; c2 = canvas(w2, 176);
                c2.x.font = f2; c2.x.textAlign = "center"; c2.x.fillStyle = "#fff"; c2.x.fillText(two[0], w2 / 2, 72); c2.x.fillText(two[1], w2 / 2, 154);
                bytes += w2 * 176 * 4 * 1.33;
                return { tex: picTexture(c2.c, true), w: w2 / 176 };
            }
            var k = canvas(8, 8), H = small ? 64 : 128, font = "700 " + Math.round(H * 0.74) + "px 'Inter Display', 'SF Pro Display', 'Segoe UI', system-ui, sans-serif", w, g;
            k.x.font = font; w = Math.ceil(k.x.measureText(name).width) + 12;
            k = canvas(Math.max(8, w), H); g = k.x;
            g.font = font; g.textBaseline = "alphabetic"; g.fillStyle = "#fff"; g.fillText(name, 6, H * 0.70);
            bytes += w * H * 4 * 1.33;
            return { tex: picTexture(k.c, true), w: w / H, k: k.c };
        }
        // a name on its plane: as high as `tall` lets it be, its width never over `wide`
        function write(tex, at, r, n, up, wide, tall, c, more) {
            var m = Math.min(tall, wide / tex.w), w = m * tex.w, x = [r[0] * w, 0, r[1] * w], y = [up[0] * m, up[1] * m, up[2] * m];
            return pic([at[0] - x[0] / 2 - y[0] / 2, at[1] - y[1] / 2, at[2] - x[2] / 2 - y[2] / 2], x, y, tex.tex, 0, c, more);
        }
        secs.forEach(function (s) { s.pic = s.pic2 = null; });
        plan.units.forEach(function (u) {
            u.runs.forEach(function (run) {
                var s = secs[run.sec], c, a = u.xs[run.c0] + (u.xs[run.c0 + run.n - 1] - u.xs[run.c0]) / 2;
                if (!s.pic) s.pic = words(s.name);
                function at(d, y) { return [u.o[0] + u.r[0] * a + u.n[0] * d, y, u.o[1] + u.r[1] * a + u.n[1] * d]; }
                var wide = run.n * 0.1457 - 0.12;
                if (u.wall) {
                    // (over the wall shelves there is the height for two lines)
                    var two = s.pic.w * 0.17 > wide ? cut2(s.name) : null;
                    if (two && !s.pic2) s.pic2 = words(s.name, false, two);
                    write(two ? s.pic2 : s.pic, at(0.0535, (FASCIA[0] + FASCIA[1]) / 2), u.r, u.n, [0, 1, 0], Math.min(wide, 3.2), two ? 0.225 : 0.20, [1.9, 1.75, 1.55], { run: run });
                }
                else {
                    var y0 = u.low ? NEW_TOP : TOP, d = u.low ? -0.0475 : -0.1125;
                    write(s.pic, at(d, y0 + HEAD / 2), u.r, u.n, [0, 1, 0], Math.min(wide, 2.4), 0.115, [0.95, 0.9, 0.82], { run: run });
                }
            });
        });
        // the end of each low shelf, toward the hall: what is on its two sides
        plan.pieces.forEach(function (p) {
            if (p.k !== "M") return;
            [["La", "Lb", -1.156, 1], ["Ra", "Rb", 1.156, -1]].forEach(function (g) {
                var l = [], z = p.z - 1.2;
                plan.units.forEach(function (u) { if ((u.name === g[0] || u.name === g[1]) && u.light[0].p === p) u.runs.forEach(function (r) { if (l.indexOf(r.sec) < 0) l.push(r.sec); }); });
                l.slice(0, 2).forEach(function (s, i, a) { write(secs[s].pic, [g[2] + 0.0015 * g[3], a.length > 1 ? 1.335 - i * 0.075 : 1.297, z], [0, -g[3]], [g[3], 0], [0, 1, 0], 0.54, 0.085, [0.010, 0.006, 0.022], {}); });
            });
        });
        // small words of the counter and the door
        function small(kind, text, c, wide, tall) {
            plan.anchors.forEach(function (a) {
                if (a.kind !== kind) return;
                var W3 = Math.sqrt(a.x[0] * a.x[0] + a.x[2] * a.x[2]), H3 = Math.sqrt(a.y[0] * a.y[0] + a.y[1] * a.y[1] + a.y[2] * a.y[2]), w = words(text, true);
                write(w, [a.o[0] + (a.x[0] + a.y[0]) / 2, a.o[1] + a.y[1] / 2, a.o[2] + (a.x[2] + a.y[2]) / 2], [a.x[0] / W3, a.x[2] / W3], [0, 0], [a.y[0] / H3, a.y[1] / H3, a.y[2] / H3], W3 * wide, H3 * tall, c);
            });
        }
        small("exit", T("Exit"), [1.5, 1.6, 1.4], 0.84, 0.98);
        small("return", T("Returns"), [0.02, 0.02, 0.025], 1, 1.25);
        small("vfd", "APL VIDEO", [0.25, 2.2, 1.6], 0.96, 1.3); small("vfdBack", "0.00", [0.25, 2.2, 1.6], 0.9, 1.1);

        /* The frames: the posters are the best known titles, the wide pictures over the shelves their scenes. Read when you come
           near, let go when you leave */
        var frames = [];
        (function () {
            var best = [], n = 0, m = 0, i;
            // one of each shelf, then the next one of each
            for (i = 0; i < 6; i++) secs.forEach(function (s) { if (s.kind && s.items[i]) best.push(s.items[i]); });
            if (!best.length) best = secs[0].items;
            var shown = {};
            function fresh(l, from) { for (var q = 0; q < l.length; q++) { var it = l[(from + q) % l.length]; if (!shown[it.id]) { shown[it.id] = 1; return it; } } return l[from % l.length]; }
            plan.anchors.forEach(function (a) {
                if (a.kind !== "end" && a.kind !== "poster" && a.kind !== "still") return;
                var it = null, lk = a.p.lm, ln = a.p.ln, cnt = 0;
                if (a.kind === "still") it = fresh(best, m++ * 7 + 3);
                else if (a.kind === "end") { var u = plan.units.filter(function (u) { return u.name === (a.o[0] < 0 ? "La" : "Ra") && u.light[0].p === a.p; })[0], r = u && u.runs[0]; it = fresh(r ? secs[r.sec].items : best, 0); }
                else it = fresh(best, n++ * 5 + 1);
                // its light: kept after the boxes' own
                h.mesh[a.p.k].faces.forEach(function (f) { cnt += f.x.length * f.z.length; });
                h.mesh[a.p.k].anchors.forEach(function (b, j) { if (j < a.no && (b.kind === "end" || b.kind === "poster" || b.kind === "still")) cnt++; });
                function L(set, at, max) { var o = slotOf[set], q = at * 6; if (!o || o.length < q + 6) return [[0.3, 0.3, 0.3], [0.3, 0.3, 0.3]]; return [3, 0].map(function (z) { return [0, 1, 2].map(function (e) { return Math.pow(o[q + z + e] / 255, 2.2) * max; }); }); }
                frames.push({ it: it, a: a, x: a.o[0], z: a.o[2], st: 0, p: null, wide: a.kind === "still", l: L(lk, cnt, SL.max), g: ln ? L(ln, cnt, SL.max * a.p.ls) : null });
            });
        })();
        function frameUp(f, src, w, hh) {
            var a = f.a, X = Math.sqrt(a.x[0] * a.x[0] + a.x[2] * a.x[2]), want = X / a.y[1], has = w / hh, cut = has > want ? [(1 - want / has) / 2, 0, want / has, 1] : [0, (1 - has / want) * (f.wide ? 0.3 : 0.5), 1, has / want];
            f.tex = picTexture(src, true); f.mb = w * hh * 4 * 1.33; bytes += f.mb;
            f.p = pic(a.o, a.x, a.y, f.tex, 1, f.l[0], { d: f.l[1], cut: cut, f: f });
        }
        function sceneOf(it, cb) {
            var m = TV.meta && TV.meta.known && TV.meta.known(it), u = it.backdrop || m && m.backdrop;
            if (u) { cb(u); return; }
            if (!TV.meta || !TV.meta.enabled()) { cb(""); return; }
            TV.meta.want(it, function (m) { cb(m && m.backdrop || ""); });
        }
        // the televisions: the scenes of the new ones, one after the other
        var tele = { k: canvas(320, 240), list: [], i: 0, at: 0, tex: null };
        (function () {
            var g = tele.k.x, s = secs.filter(function (s) { return s.id === "new"; })[0] || secs[0];
            g.fillStyle = "#150f34"; g.fillRect(0, 0, 320, 240); g.fillStyle = "#ff4f8f"; g.font = "800 58px 'Inter Display', system-ui, sans-serif"; g.textAlign = "center"; g.fillText("APL", 160, 112); g.fillStyle = "#27d6e8"; g.fillText("VIDEO", 160, 172);
            tele.tex = picTexture(tele.k.c, true);
            s.items.slice(0, 40).forEach(function (it) { var m = TV.meta && TV.meta.known && TV.meta.known(it), u = it.backdrop || m && m.backdrop; if (u) tele.list.push(u); });
        })();

        /* ---------- the covers ----------
           small: 32 x 64 in one picture of 64 columns, one place per title, kept; sharp: a stack of pictures, one per title
           around you. Read by the nearest ones first, a few at a time, and put on the chip two per picture shown. */
        var rows = Math.max(8, Math.ceil(titles.length / 64)); rows += rows % 4 ? 4 - rows % 4 : 0;
        var far = texture(T2, 1), farNew = false, farAt = 0;
        gl.texStorage2D(T2, 5, gl.RGB565, 2048, rows * 64); filter(T2, gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);
        bytes += 2048 * rows * 64 * 2 * 1.33;
        var sharp = texture(A2, 2), layerOf = [], i;
        gl.texStorage3D(A2, 4, gl.SRGB8, NW, NH, LAYERS); filter(A2, gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);
        if (aniso) gl.texParameterf(A2, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
        bytes += NW * NH * 4 * LAYERS * 1.33;
        for (i = 0; i < LAYERS - 2; i++) layerOf.push(-1);
        var steps = [canvas(NW, NH), canvas(NW / 2, NH / 2), canvas(NW / 4, NH / 4), canvas(NW / 8, NH / 8)], tiny = canvas(32, 64), jobs = [], busy = 0, MOST = phone ? 6 : 14, wanted = [];
        steps.concat([tiny]).forEach(function (s) { s.x.imageSmoothingQuality = "medium"; });
        function layer(n, src) { bind(A2, 2, sharp); for (var i = 0; i < 4; i++) { steps[i].x.drawImage(i ? steps[i - 1].c : src, 0, 0, NW >> i, NH >> i); gl.texSubImage3D(A2, i, 0, 0, n, NW >> i, NH >> i, 1, gl.RGB, U8, steps[i].c); } }
        // the store's own cases, where your titles do not fill the shelves
        [["#241140", "#0e0719"], ["#0b2a33", "#050f14"]].forEach(function (c, n) {
            var k = canvas(NW, NH), g = k.x, z = NW / 176, gr = g.createLinearGradient(0, 0, 0, NH), i;
            gr.addColorStop(0, c[0]); gr.addColorStop(1, c[1]); g.fillStyle = gr; g.fillRect(0, 0, NW, NH);
            g.strokeStyle = "#e8a540"; g.lineWidth = 2.4 * z; g.lineJoin = "round"; g.strokeRect(24 * z, 88 * z, 128 * z, 88 * z);
            g.textAlign = "center"; g.font = "800 " + Math.round(35 * z) + "px 'Inter Display', 'SF Pro Display', system-ui, sans-serif"; g.fillStyle = "#ff5f9e"; g.fillText("APL", NW / 2, 126 * z); g.fillStyle = "#48d5f2"; g.fillText("VIDEO", NW / 2, 162 * z);
            for (i = 0; i < 3; i++) { g.fillStyle = ["#ff5f9e", "#e8a540", "#48d5f2"][i]; g.fillRect(24 * z, (226 + i * 7) * z, 128 * z, 2.6 * z); }
            layer(LAYERS - 1 - n, k.c);
        });
        /* A picture read from its address, small, away from the page's own work where the browser can. null: it cannot be read
           (no answer, or a server that does not let a page read its pictures) */
        function read(url, cb, w, hh) {
            var done = false, t = setTimeout(function () { end(null); }, 12000);
            function end(p) { if (done) { if (p && p.close) p.close(); return; } done = true; clearTimeout(t); cb(p); }
            function plain() { var im = new Image(); im.crossOrigin = "anonymous"; im.onload = function () { end(im); }; im.onerror = function () { end(null); }; im.src = url; }
            if (!global.createImageBitmap || !global.fetch || /^data:|^blob:/.test(url)) { plain(); return; }
            global.fetch(url, { mode: "cors", credentials: "omit" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.blob(); })
                .then(function (b) { return w === 0 ? global.createImageBitmap(b) : global.createImageBitmap(b, { resizeWidth: w || NW, resizeHeight: hh || NH, resizeQuality: "medium" }); }).then(end, function () { if (TV.WEB) end(null); else plain(); });
        }
        function ask(t, sharpToo) {
            var o = titles[t], my = o.job = { t: t, sharp: sharpToo };
            busy++;
            // (a title far away: TMDB's smallest cover is enough, 3 KB)
            api.cover(o.it, sharpToo ? (fine ? "w342" : "w185") : "w92", function (url, not) {
                if (shut || o.job !== my) return;
                if (!url) { over(null); return; }
                read(url, function (p) { if (shut) { if (p && p.close) p.close(); return; } if (o.job !== my) { if (p && p.close) p.close(); return; } if (p) over(p); else if (not) not(); else over(null); });
            });
            function over(p) { busy--; o.job = jobs; o.st = p ? 2 : 3; jobs[sharpToo ? "unshift" : "push"]({ t: t, p: p, sharp: sharpToo }); }
        }
        // a title without a cover: its name on a coloured sleeve
        function label(o) {
            var k = canvas(NW, NH), g = k.x, name = o.it.title || o.it.name || "", c = INK[o.sec % INK.length], words = name.split(/\s+/), lines = [""], z = NW / 160, size = Math.round(23 * z), gr = g.createLinearGradient(0, 0, 0, NH);
            gr.addColorStop(0, "rgb(" + c.map(function (v) { return Math.round(v * 0.42); }).join() + ")"); gr.addColorStop(1, "rgb(" + c.map(function (v) { return Math.round(v * 0.16); }).join() + ")");
            g.fillStyle = gr; g.fillRect(0, 0, NW, NH);
            g.fillStyle = "rgb(" + c.join() + ")"; g.fillRect(14 * z, 22 * z, NW - 28 * z, 3 * z); g.fillRect(14 * z, NH - 25 * z, NW - 28 * z, 3 * z);
            g.font = "700 " + size + "px 'Inter Display', 'SF Pro Display', system-ui, sans-serif"; g.textAlign = "center"; g.fillStyle = "#fff";
            words.forEach(function (w) { var l = lines[lines.length - 1], n = l ? l + " " + w : w; if (g.measureText(n).width > NW - 28 * z && l) lines.push(w); else lines[lines.length - 1] = n; });
            lines.slice(0, 6).forEach(function (l, i, a) { g.fillText(l, NW / 2, NH / 2 + size / 3 + (i - (a.length - 1) / 2) * size * 1.2, NW - 24 * z); });
            return k.c;
        }
        function put(job) {
            var o = titles[job.t], src = job.p || label(o);
            if (!o.far) {
                tiny.x.drawImage(src, 0, 0, 32, 64);
                bind(T2, 1, far);
                gl.texSubImage2D(T2, 0, job.t % 64 * 32, Math.floor(job.t / 64) * 64, 32, 64, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, tiny.c);
                o.far = true; farNew = true;
            }
            if (job.sharp && o.near >= 0 && !o.drawn) {
                layer(o.near, src);
                o.drawn = true;
            }
            if (job.p && job.p.close) job.p.close();
            o.job = null; dynNew = true;
        }
        /* Five times a second: how far each title is, which ones get a sharp cover, what is read next. Only the boxes within
           VIEW metres have a cover at all; behind you, half that */
        var VIEW = 21, lookAt = 0;
        function look(now) {
            if (now - lookAt < 200) return;
            lookAt = now;
            var fx = Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), i, o, t, l = [];
            for (i = 0; i < titles.length; i++) titles[i].d = 1e9;
            for (i = 0; i < boxes.length; i++) {
                o = boxes[i];
                if (o.t < 0) continue;
                var dx = o.x - cam.x, dz = o.z - cam.z, d = Math.sqrt(dx * dx + dz * dz), ahead = d < 0.01 ? 1 : (dx * fx + dz * fz) / d, turned = dx * o.u.n[0] + dz * o.u.n[1] < 0;
                d *= ahead > 0.55 ? 1 : ahead > 0 ? 1.5 : 2.6;
                if (!turned) d *= 2.2;                                   // its back is to you
                t = titles[o.t];
                if (d < t.d) t.d = d;
            }
            if (payT >= 0) titles[payT].d = 0;
            for (i = 0; i < titles.length; i++) if (titles[i].d < VIEW) l.push(i);
            l.sort(function (a, b) { return titles[a].d - titles[b].d; });
            // the sharp ones: the nearest; a layer goes to a new one only when its title is no longer among them
            var keep = {}, n = Math.min(LAYERS - 10, l.length), free = [], k;
            for (i = 0; i < n && titles[l[i]].d < 6.5; i++) keep[l[i]] = 1;
            for (i = 0; i < LAYERS - 2; i++) if (layerOf[i] < 0 || !keep[layerOf[i]]) free.push(i);
            for (i = 0; i < n; i++) {
                t = l[i];
                if (!keep[t]) break;
                if (titles[t].near >= 0) continue;
                k = free.pop();
                if (k === undefined) break;
                if (layerOf[k] >= 0) { titles[layerOf[k]].near = -1; titles[layerOf[k]].drawn = false; }
                layerOf[k] = t; titles[t].near = k; titles[t].drawn = false;
            }
            wanted = l; dynNew = true;
            // the frames, the same way
            frames.forEach(function (f) {
                var d = Math.abs(f.x - cam.x) + Math.abs(f.z - cam.z);
                if (d < 19 && !f.st) {
                    f.st = 1;
                    var show = function (p, not) { if (shut) return; if (!p) { if (not) not(); else f.st = 3; return; } if (f.st !== 1) { if (p.close) p.close(); return; } f.st = 2; frameUp(f, p, p.width, p.height); if (p.close) p.close(); };
                    if (f.wide) sceneOf(f.it, function (u) { if (shut) return; if (u) { read(TV.sized(u, "w780"), function (p) { show(p, null); }, 0); return; } api.cover(f.it, "w500", function (url, not) { if (!shut && url) read(url, function (p) { show(p, not); }, 0); }); });
                    else api.cover(f.it, "w500", function (url, not) { if (shut || !url) return; read(url, function (p) { show(p, not); }, 0); });
                } else if (d > 24 && f.st === 2) { dropTexture(f.tex); pics.splice(pics.indexOf(f.p), 1); f.st = 0; f.p = null; bytes -= f.mb; }
            });
        }
        function feed(now) {
            for (var i = 0; i < wanted.length && busy < MOST && jobs.length < 40; i++) {
                var o = titles[wanted[i]];
                if (o.job) continue;
                if (o.near >= 0 && !o.drawn) { if (o.st === 3) { o.job = jobs; jobs.push({ t: wanted[i], p: null, sharp: true }); } else ask(wanted[i], true); }
                else if (!o.far && o.st === 0) ask(wanted[i], false);
            }
            var n = 0, t0 = now;
            while (jobs.length && n < 6 && performance.now() - t0 < 3) { put(jobs.shift()); n++; }
            if (farNew && now - farAt > 300) { farAt = now; farNew = false; bind(T2, 1, far); gl.generateMipmap(T2); }
        }

        /* ---------- where you are, how you move ----------
           walk: free, the arrows walk and turn; shelf: in front of one, from box to box; path: walking there by itself */
        var cam = { x: 0, y: EYE, z: -0.45, yaw: 0, pitch: -0.05, lens: 0, vx: 0, vr: 0, bob: 0 }, mode = "path", path = null, foc = null, lift = {}, held = false, dim = 1, t0 = 0, held4 = {}, focusSec = -1, stick = { x: 0, y: 0, lx: 0, ly: 0 }, slide = 0, dark = 1, soft = 0;
        var asp = 1, fov = 1, vp = null, W2 = HW - 0.3, D = plan.D;
        function free4(x, z) {
            if (x < -W2 + BODY || x > W2 - BODY || z > -BODY || z < -D + 0.3 + BODY) return false;
            for (var i = 0; i < plan.rects.length; i++) { var r = plan.rects[i]; if (x > r[0] - BODY && x < r[2] + BODY && z > r[1] - BODY && z < r[3] + BODY) return false; }
            return true;
        }
        function clear(a, b) { var n = Math.ceil(Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])) / 0.12), i; for (i = 0; i <= n; i++) if (!free4(mix(a[0], b[0], i / n), mix(a[1], b[1], i / n))) return false; return true; }
        // the way there: straight, else along the hall or a side lane
        function wayTo(x, z) {
            var a = [cam.x, cam.z], b = [x, z], best = null, bl = 1e9;
            if (clear(a, b)) return [a, b];
            plan.lanes.concat([cam.x, x]).forEach(function (l) {
                var w = [a, [l, a[1]], [l, z], b], len = 0, i;
                for (i = 1; i < 4; i++) { if (!clear(w[i - 1], w[i])) return; len += Math.abs(w[i][0] - w[i - 1][0]) + Math.abs(w[i][1] - w[i - 1][1]); }
                if (len < bl) { bl = len; best = w; }
            });
            // round a corner first: into the row between two shelves, then the hall
            if (!best) plan.lanes.forEach(function (l) {
                for (var q = 0; q <= plan.k + 1; q++) {
                    var y = q ? -(LONG.F + LONG.M * (q - 1)) : -3.2, w = [a, [a[0], y], [l, y], [l, z], b], len = 0, i;
                    for (i = 1; i < 5; i++) { if (!clear(w[i - 1], w[i])) { len = 1e9; break; } len += Math.abs(w[i][0] - w[i - 1][0]) + Math.abs(w[i][1] - w[i - 1][1]); }
                    if (len < bl) { bl = len; best = w; }
                }
            });
            return best;
        }
        function walkTo(x, z, yaw, then, quick) {
            var w = wayTo(x, z), len = 0, i;
            if (!w || api.calm) { dark = 0; cam.x = x; cam.z = z; cam.yaw = yaw; path = null; then(); return; }        // no way (or Reduce Motion): there at once, out of the dark
            w = w.filter(function (p, i) { return !i || Math.abs(p[0] - w[i - 1][0]) + Math.abs(p[1] - w[i - 1][1]) > 0.02; });
            for (i = 1; i < w.length; i++) len += Math.sqrt(Math.pow(w[i][0] - w[i - 1][0], 2) + Math.pow(w[i][1] - w[i - 1][1], 2));
            path = { w: w, len: len, t: 0, dur: clamp(len / (quick ? 5.2 : 3.6), 0.35, quick ? 1.6 : 2.4), yaw0: cam.yaw, pitch0: cam.pitch, y0: cam.y, yaw: yaw, then: then };
            mode = "path"; setFocus(null);
        }
        function along(p, s) { for (var i = 1; i < p.w.length; i++) { var a = p.w[i - 1], b = p.w[i], l = Math.sqrt(Math.pow(b[0] - a[0], 2) + Math.pow(b[1] - a[1], 2)); if (s <= l || i === p.w.length - 1) { var k = l ? clamp(s / l, 0, 1) : 1; return [mix(a[0], b[0], k), mix(a[1], b[1], k), Math.atan2(b[0] - a[0], -(b[1] - a[1]))]; } s -= l; } return [p.w[0][0], p.w[0][1], p.yaw]; }
        // the middle of a column, along the shelf (c may be between two)
        function colAt(u, c) { var i = clamp(Math.floor(c), 0, u.cols - 1), j = Math.min(u.cols - 1, i + 1); return mix(u.xs[i], u.xs[j], clamp(c - i, 0, 1)); }
        function colOf(u, a) { var b = 0, d = 9, i; for (i = 0; i < u.cols; i++) if (Math.abs(u.xs[i] - a) < d) { d = Math.abs(u.xs[i] - a); b = i; } return b; }
        // in front of a box: where you stand
        function standAt(u, c) { var a = clamp(colAt(u, c), 0.35, Math.max(0.35, u.len - 0.35)); return [u.o[0] + u.r[0] * a + u.n[0] * STAND, u.o[1] + u.r[1] * a + u.n[1] * STAND]; }
        function yawOf(u) { return Math.atan2(-u.n[0], u.n[1]); }
        function boxAt(u, c, r) { var b = c < 0 || c >= u.cols || r < 0 || r >= u.rows ? undefined : u.cells[c * u.rows + r]; return b === undefined ? -1 : b; }
        // the box of a column nearest to a row
        function inCol(u, c, r) { for (var d = 0; d < u.rows; d++) { if (r - d >= 0 && boxAt(u, c, r - d) >= 0) return r - d; if (r + d < u.rows && boxAt(u, c, r + d) >= 0) return r + d; } return -1; }
        function setFocus(b) {
            var old = foc;
            foc = b;
            if (old === b) return;
            if (b === null) { api.focus(null, null); return; }
            api.focus(titles[boxes[b].t].it, secs[titles[boxes[b].t].sec]);
        }
        var camC = 0, camR = 3;                               // the column and the row you stand in front of (the mouse can light another box)
        function toShelf(u, c, r, take, quick) {
            var q = 0, r2 = inCol(u, c, r);
            while (r2 < 0 && q++ < u.cols) { if ((r2 = inCol(u, c - q, r)) >= 0) c -= q; else if ((r2 = inCol(u, c + q, r)) >= 0) c += q; }
            if (r2 < 0) return;
            var b = boxAt(u, c, r2), at = standAt(u, c);
            walkTo(at[0], at[1], yawOf(u), function () { mode = "shelf"; camC = c; camR = r2; setFocus(b); api.hint("shelf"); if (take) pick(); }, quick);
        }
        function goTo(si) { var s = spots[si]; if (s) toShelf(s.u, s.c, s.r, false, true); }
        function step(dc, dr) {
            if (foc === null) return;
            var o = boxes[foc], c = o.c + dc, r = o.r + dr;
            if (dr) { while (r >= 0 && r < o.u.rows && boxAt(o.u, c, r) < 0) r += dr; if (boxAt(o.u, c, r) < 0) { TV.sound.edge(); return; } }
            else {
                while (c >= 0 && c < o.u.cols && inCol(o.u, c, r) < 0) c += dc;
                if (c < 0 || c >= o.u.cols) { TV.sound.edge(); return; }
                r = inCol(o.u, c, r);
            }
            camC = c; camR = r; TV.sound.tick(); setFocus(boxAt(o.u, c, r));
        }
        function stepBack() {
            var o = boxes[foc], u = o.u, x = cam.x + u.n[0] * 0.45, z = cam.z + u.n[1] * 0.45;
            setFocus(null); mode = "walk"; api.hint("walk");
            if (free4(x, z)) { back4 = { x: x, z: z }; }
        }
        var back4 = null;

        /* ---------- what is under a point of the screen ---------- */
        function ray(sx, sy) {
            var tip = cam.pitch * (1 - cam.lens), ty = Math.tan(fov / 2), x = (sx * 2 - 1) * ty * asp, y = (1 - sy * 2) * ty + Math.tan(cam.pitch - tip), cy = Math.cos(cam.yaw), s = Math.sin(cam.yaw), cp = Math.cos(tip), sp = Math.sin(tip);
            return [cy * x + s * cp - s * sp * y, sp + cp * y, s * x - cy * cp + cy * sp * y];
        }
        function hit(sx, sy) {
            var d = ray(sx, sy), best = { t: 1e9, what: "none" }, c = plan.counter;
            plan.units.forEach(function (u) {
                var dn = d[0] * u.n[0] + d[2] * u.n[1];
                if (dn > -0.02) return;
                var t = ((u.o[0] - cam.x) * u.n[0] + (u.o[1] - cam.z) * u.n[1]) / dn;
                if (t < 0.05 || t >= best.t) return;
                var x = cam.x + d[0] * t - u.o[0], z = cam.z + d[2] * t - u.o[1], a = x * u.r[0] + z * u.r[1], y = cam.y + d[1] * t, rh = u.zs[1] - u.zs[0];
                if (a < 0 || a > u.len || y < 0 || y > u.zs[u.rows - 1] + rh + 0.12) return;
                var col = colOf(u, a), row = Math.floor((y - u.zs[0] + 0.02) / rh);
                best = { t: t, what: "shelf", u: u, c: col, r: clamp(row, 0, u.rows - 1), b: row < 0 || row >= u.rows ? -1 : boxAt(u, col, row) };
            });
            if (d[0] > 0.02) { var tc = (c.x0 - cam.x) / d[0], zc = cam.z + d[2] * tc, y2 = cam.y + d[1] * tc; if (tc > 0 && tc < best.t && zc > c.z0 && zc < c.z1 && y2 < 1.4 && y2 > 0) best = { t: tc, what: "counter" }; }
            if (d[1] < -0.02) { var tf = -cam.y / d[1]; if (tf < best.t) best = { t: tf, what: "floor", x: cam.x + d[0] * tf, z: cam.z + d[2] * tf }; }
            if (d[2] > 0.02) { var td = -cam.z / d[2]; if (td < best.t && Math.abs(cam.x + d[0] * td) < 0.62 && cam.y + d[1] * td < 2.2) best = { t: td, what: "door" }; }
            return best;
        }
        // a box's place on the screen, in page pixels (the box in the hand starts there)
        function rectOf(b) {
            var o = boxes[b], w = global.innerWidth, hh = global.innerHeight, z = TV.PORTRAIT ? TV.PW / w : (document.documentElement.clientWidth ? cv.offsetWidth / w : 1) || 1, c = Math.cos(o.yaw), s = Math.sin(o.yaw), ct = Math.cos(TILT), st = Math.sin(TILT), xs = [], ys = [];
            [[-1, 0], [1, 0], [1, 1], [-1, 1]].forEach(function (q) {
                var a = q[0] * BW / 2, u = q[1] * BH, x = o.x + a * c + s * (0.075 - u * st), y = o.y + u * ct, zz = o.z - a * s + c * (0.075 - u * st), W = vp[3] * x + vp[7] * y + vp[11] * zz + vp[15];
                xs.push(((vp[0] * x + vp[4] * y + vp[8] * zz + vp[12]) / W * 0.5 + 0.5) * w * z); ys.push((0.5 - (vp[1] * x + vp[5] * y + vp[9] * zz + vp[13]) / W * 0.5) * hh * z);
            });
            var x0 = Math.min.apply(null, xs), y0 = Math.min.apply(null, ys);
            return { x: x0, y: y0, w: Math.max.apply(null, xs) - x0, h: Math.max.apply(null, ys) - y0 };
        }
        function pick() {
            if (foc === null || held) return;
            var o = titles[boxes[foc].t];
            held = true;
            api.take(o.it, rectOf(foc), "");
            lift[foc] = -1; dynNew = true;
        }

        /* ---------- keys, mouse, finger, gamepad ---------- */
        var K = TV.KEY;
        function arrows(e, on4) {
            if (!api.top() || held) { held4 = {}; return; }
            var c = e.keyCode, w = { 87: 38, 83: 40, 65: 1, 68: 2, 90: 38, 81: 1 }[c];
            // W A S D (and Z Q S D) on a computer's keyboard, before a letter opens Search (desktop/keys.js)
            if (w && !e._aplPad && !e._aplKey && !e.ctrlKey && !e.altKey && !e.metaKey && !TV.PHONE) { held4[w] = on4 ? 1 : 0; e.preventDefault(); e.stopImmediatePropagation(); TV.keyAt = Date.now(); if (on4 && mode === "shelf" && w === 40) stepBack(); return; }
            if (c >= 37 && c <= 40 && !e._aplTouch) held4[c] = on4 ? (stick.on && e._aplPad ? 0 : 1) : 0;
        }
        on(global, "keydown", function (e) { arrows(e, true); }, true);
        on(global, "keyup", function (e) { arrows(e, false); }, true);
        on(global, "blur", function () { held4 = {}; });
        var drag = null;
        function part4(e) { return [clamp(e.clientX / (global.innerWidth || 1), 0, 1), clamp(e.clientY / (global.innerHeight || 1), 0, 1)]; }
        on(cv, "pointerdown", function (e) {
            if (e.button) return;
            var p = part4(e);
            try { cv.setPointerCapture(e.pointerId); } catch (x) {}
            drag = { id: e.pointerId, x: p[0], y: p[1], x0: p[0], y0: p[1], yaw: cam.yaw, pitch: cam.pitch, far: 0, at: Date.now(), c: camC, v: 0 };
            slide = 0;
        });
        on(cv, "pointermove", function (e) {
            var p = part4(e);
            if (!drag) {
                // the mouse over the shelf you are at: the box under it lights up
                if (e.pointerType === "mouse" && !held) { var h = hit(p[0], p[1]); cv.style.cursor = h.what === "none" ? "" : "pointer"; if (mode === "shelf" && foc !== null && h.what === "shelf" && h.u === boxes[foc].u && h.b >= 0 && h.b !== foc) setFocus(h.b); }
                return;
            }
            if (e.pointerId !== drag.id) return;
            var dx = p[0] - drag.x0, dy = p[1] - drag.y0;
            drag.far = Math.max(drag.far, Math.abs(dx) * asp + Math.abs(dy)); drag.v = (p[0] - drag.x) / Math.max(1, Date.now() - drag.t || 16); drag.t = Date.now(); drag.x = p[0];
            if (drag.far < 0.012) return;
            if (mode === "shelf") { var u = boxes[foc].u, wide = 2 * STAND * Math.tan(fov / 2) * asp / 0.146; camC = clamp(drag.c - dx * wide, 0, u.cols - 1); under(); }
            else if (mode === "walk") { cam.yaw = drag.yaw - dx * fov * asp * 0.95; cam.pitch = clamp(drag.pitch + dy * fov * 0.9, -0.95, 0.7); back4 = null; }
        });
        // the box nearest to where you stand takes the light, as the shelf slides
        function under() { var o = boxes[foc], c = Math.round(camC), d, r; for (d = 0; d < 6; d++) { if ((r = inCol(o.u, c + d, o.r)) >= 0) { setFocus(boxAt(o.u, c + d, r)); return; } if ((r = inCol(o.u, c - d, o.r)) >= 0) { setFocus(boxAt(o.u, c - d, r)); return; } } }
        on(cv, "pointerup", function (e) {
            var d = drag; drag = null;
            if (!d) return;
            if (d.far >= 0.012) { if (mode === "shelf") slide = -d.v * 2 * STAND * Math.tan(fov / 2) * asp / 0.146 * 1000; return; }
            touch(hit(d.x0, d.y0));
        });
        on(cv, "pointercancel", function () { drag = null; });
        on(cv, "wheel", function (e) {
            e.preventDefault();
            var v = clamp((e.deltaY || e.deltaX) * (e.deltaMode ? 30 : 1), -240, 240);
            if (mode === "shelf" && foc !== null) { camC = clamp(camC + v / 90, 0, boxes[foc].u.cols - 1); under(); }
            else if (mode === "walk") cam.vx = clamp(cam.vx - v / 45, -3.4, 3.4);
        }, { passive: false });
        function touch(h) {
            if (held || mode === "path" && path && !path.free) return;
            if (h.what === "shelf") {
                if (mode === "shelf" && foc !== null && h.u === boxes[foc].u && h.b >= 0) { setFocus(h.b); taken = foc; pick(); return; }
                toShelf(h.u, h.c, h.r, false, h.t > 7);
            } else if (h.what === "floor") { var x = h.x, z = h.z, n = 0; while (!free4(x, z) && n++ < 30) { x = mix(x, cam.x, 0.08); z = mix(z, cam.z, 0.08); } if (free4(x, z)) walkTo(x, z, Math.atan2(h.x - cam.x, -(h.z - cam.z)), function () { mode = "walk"; api.hint(""); }); }
            else if (h.what === "counter") api.snd.bell();
            else if (h.what === "door" && h.t < 6) api.leave();
        }
        function pads() {
            var l = navigator.getGamepads ? navigator.getGamepads() : [], i, p, x = 0, y = 0, lx = 0, ly = 0;
            for (i = 0; i < l.length; i++) { p = l[i]; if (p && p.connected && p.axes.length >= 4 && p.mapping === "standard") { if (Math.abs(p.axes[0]) > 0.18) x = p.axes[0]; if (Math.abs(p.axes[1]) > 0.18) y = p.axes[1]; if (Math.abs(p.axes[2]) > 0.16) lx = p.axes[2]; if (Math.abs(p.axes[3]) > 0.16) ly = p.axes[3]; } }
            stick.on = !!(x || y); stick.x = x; stick.y = y; stick.lx = lx; stick.ly = ly;
            if (stick.on || lx || ly) TV.keyAt = Date.now();
        }

        /* ---------- each picture ---------- */
        function move(dt, now) {
            var c4 = held ? {} : held4, i;
            if (mode === "path" && path) {
                path.t += dt / path.dur;
                var k = smooth(path.t), at = along(path, path.len * k), turn = smooth(path.t * 2.6), end = smooth((path.t - 0.52) / 0.48), y = at[2];
                if (path.len < 1.4) { y = path.yaw; turn = smooth(path.t); }
                cam.x = at[0]; cam.z = at[1];
                if (path.go === undefined) path.go = near(y); else path.go += near(y - path.go) * Math.min(1, dt * 7);
                cam.yaw = path.yaw0 + near(path.go - path.yaw0) * turn; cam.yaw += near(path.yaw - cam.yaw) * end;
                cam.pitch = mix(path.pitch0, path.tip || -0.05, k); cam.y = mix(path.y0, EYE, k); cam.bob += dt * path.len / path.dur * (1 - Math.abs(2 * k - 1) * 0.5);
                if (path.t >= 1) { var p = path; path = null; cam.x = p.w[p.w.length - 1][0]; cam.z = p.w[p.w.length - 1][1]; cam.yaw = near(p.yaw); cam.vx = 0; p.then(); }
            } else if (mode === "shelf" && foc !== null) {
                var o = boxes[foc], u = o.u;
                if (slide && !drag) { camC += slide * dt; slide *= Math.pow(0.02, dt); if (Math.abs(slide) < 1.2 || camC < 0 || camC > u.cols - 1) { slide = 0; camC = clamp(Math.round(camC), 0, u.cols - 1); } under(); }
                var s = standAt(u, camC), hh = u.zs[camR] + BH / 2, ty = clamp(hh + 0.2, u.wall || u.low ? 0.92 : 1.17, 1.6), q = 1 - Math.pow(0.0009, dt);
                cam.x += (s[0] - cam.x) * q; cam.z += (s[1] - cam.z) * q; cam.y += (ty - cam.y) * q; cam.yaw += near(yawOf(u) - cam.yaw) * q; cam.pitch += (Math.atan((hh - ty) / STAND + (asp < 1 ? -0.06 : 0.17) * Math.tan(fov / 2)) - cam.pitch) * q;          // (the box you are on: a little under the middle, over the words. Never lower than 1.17 m at a low shelf: its edge would hide the foot of its name)
            } else if (mode === "walk") {
                var go = (c4[38] ? 1 : 0) - (c4[40] ? 1 : 0) - stick.y, rot = (c4[39] ? 1 : 0) - (c4[37] ? 1 : 0) + stick.lx * 1.2, side = (c4[2] ? 1 : 0) - (c4[1] ? 1 : 0) + stick.x;
                if (go || side || rot) back4 = null;
                cam.vx += (go * 2.5 - cam.vx) * Math.min(1, dt * (go ? 6 : 5)); cam.vr += (rot * 1.75 - cam.vr) * Math.min(1, dt * 9);
                cam.vs = (cam.vs || 0) + (side * 2.1 - (cam.vs || 0)) * Math.min(1, dt * 7);
                cam.yaw += cam.vr * dt; if (stick.ly) cam.pitch = clamp(cam.pitch - stick.ly * dt * 1.3, -0.95, 0.7); else if (go && !drag) cam.pitch += (-0.05 - cam.pitch) * Math.min(1, dt * 1.6);
                cam.y += (EYE - cam.y) * Math.min(1, dt * 6);
                var sx = Math.sin(cam.yaw), cz = -Math.cos(cam.yaw), nx = cam.x + (sx * cam.vx - cz * cam.vs) * dt, nz = cam.z + (cz * cam.vx + sx * cam.vs) * dt;
                if (back4) { nx = cam.x + (back4.x - cam.x) * Math.min(1, dt * 7); nz = cam.z + (back4.z - cam.z) * Math.min(1, dt * 7); }
                var free = free4(nx, nz);
                if (free) { cam.x = nx; cam.z = nz; } else if (free4(nx, cam.z)) cam.x = nx; else if (free4(cam.x, nz)) cam.z = nz; else if (!free4(cam.x, cam.z)) { cam.x = 0; cam.z = -2; }
                cam.bob += Math.abs(cam.vx) * dt;
                // walking on into a shelf: you are at it
                if (!free && go > 0.3 && !drag) { bump += dt; if (bump > 0.2) { bump = 0; var h2 = hit(0.5, LOOK); if (h2.what === "shelf" && h2.t < 1.5) toShelf(h2.u, h2.c, h2.r); } } else bump = 0;
                var sec = -1, h3 = now - secAt > 250 ? hit(0.5, LOOK) : null;
                if (h3) { secAt = now; if (h3.what === "shelf" && h3.t < 5) { var r3 = runAt(h3.u, h3.c); sec = r3 ? r3.sec : -1; } if (sec !== focusSec) { focusSec = sec; api.focus(null, sec < 0 ? null : secs[sec]); } }
            }
            if (mode !== "walk") focusSec = -1;
            // the feet on the floor
            var foot = Math.floor(cam.bob / 0.72);
            if (foot !== feet) { feet = foot; if (mode !== "shelf") api.snd.step(mode === "path" ? 0.8 : 1); }
            // the box you are on comes out of the shelf
            var q2 = 1 - Math.pow(0.0004, dt), any = false;
            if (foc !== null && lift[foc] === undefined) lift[foc] = 0;
            for (i in lift) {
                var to = +i === foc && !held ? 1 : 0, v = lift[i];
                if (v < 0) { if (held && +i === taken) continue; v = 0.6; }
                v += (to - v) * q2; any = true;
                if (!to && v < 0.004) { dyn[i * 3 + 2] = 0; delete lift[i]; } else lift[i] = v;
            }
            if (any) dynNew = true;
            cam.lens += ((mode === "shelf" ? 1 : 0) - cam.lens) * Math.min(1, dt * 6);
            // eyes get used to the light: the low rows are darker, one sees them as well after a moment
            var want = 1;
            if (mode === "shelf" && foc !== null) { var j0 = foc * 16, lum = 0, e0; for (e0 = 0; e0 < 8; e0++) if (e0 !== 3 && e0 !== 7) lum += Math.pow(lit[j0 + e0] / 255, 2.2) * SL.max / 6; want = clamp(Math.pow(0.3 / Math.max(0.02, lum), 0.75), 1, 1.9); }
            wide4 += (want - wide4) * Math.min(1, dt * 3);
            var away = held && !paying;
            dim += ((away ? 0.42 : 1) - dim) * Math.min(1, dt * 7); soft += ((away ? 1 : 0) - soft) * Math.min(1, dt * 8); dark += (1 - dark) * Math.min(1, dt * 5);
        }
        var wide4 = 1, bump = 0, feet = 0, secAt = 0, taken = -1, paying = false, payT = -1;
        /* The neon comes on when you walk in, with its few blinks, and blinks again now and then */
        function neonAt(now) {
            if (api.calm || test.neon !== undefined) return test.neon === undefined ? 1 : test.neon;
            var t = (now - t0) / 1000, v = 1;
            if (t < 0.5) return 0;
            if (t < 1.7) return [1, 0, 0.8, 0, 0, 1, 0.35, 1, 0, 1, 0.7, 1][Math.floor((t - 0.5) * 10)] || 0;
            var s = Math.floor(t / 7.3), a = (t / 7.3 - s) * 7.3, h = Math.sin(s * 91.7) * 0.5 + 0.5;
            if (h > 0.62 && a < 0.42) v = [0.35, 1, 0.55, 1][Math.floor(a * 10)] || 1;
            return v * (0.97 + 0.03 * Math.sin(now / 21));
        }
        function dynamic() {
            for (var i = 0; i < boxes.length; i++) { var j = boxes[i].t, k = i * 3; if (j < 0) continue; var t = titles[j]; dyn[k] = t.near >= 0 && t.drawn ? t.near : -1; dyn[k + 1] = t.far ? 1 : 0; }
            for (var l in lift) dyn[l * 3 + 2] = lift[l];
            var q = boxes.length * 3;
            if (given) { var g = titles[given.t]; dyn[q] = g.near >= 0 && g.drawn ? g.near : -1; dyn[q + 1] = g.far ? 1 : 0; dyn[q + 2] = given.on ? 0 : -1; }
            gl.bindBuffer(gl.ARRAY_BUFFER, dynB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, dyn);
            dynNew = false;
        }

        /* ---------- how fine it is drawn: [its size, the mirror under the tiles, soft edges, how sharp a slanting picture stays, the
           first step of the bloom]. Late, it goes to the next one, and starts there for a week ---------- */
        var LV = [[1, 1, 4, 8, 1], [1, 0, 4, 4, 1], [0.85, 0, 4, 4, 2], [0.75, 0, 2, 2, 2], [0.62, 0, 2, 2, 2], [0.5, 0, 0, 1, 2]], lvOf = TV.load("store3dLevel", null), lv = lvOf && Date.now() - lvOf.at < 6048e5 ? clamp(lvOf.l | 0, 0, 5) : phone ? 2 : 0, W = 0, H = 0, step4 = 0.016, RT = null, most4 = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
        function size() {
            var w = global.innerWidth || 1920, hh = global.innerHeight || 1080, d = TV.PHONE ? Math.min(2, global.devicePixelRatio || 1) : global.devicePixelRatio || 1, most = phone ? 1.3e6 : 3.7e6, px = w * d * hh * d, k = Math.min(1, Math.sqrt(most / px)) * LV[lv][0];
            W = Math.max(320, Math.round(w * d * k)); H = Math.max(240, Math.round(hh * d * k));
            if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
            asp = w / hh; fov = asp >= 1.2 ? 0.98 : Math.min(1.5, 2 * Math.atan(Math.tan(0.42) / asp));
            targets();
        }
        function dropTargets() { if (!RT) return; RT.t.forEach(dropTexture); RT.r.forEach(function (r) { gl.deleteRenderbuffer(r); }); RT.f.forEach(function (f) { gl.deleteFramebuffer(f); }); bytes -= RT.mb; RT = null; }
        function targets() {
            dropTargets();
            var R = RT = { t: [], r: [], f: [], mb: 0, down: [], up: [] }, many4 = Math.min(LV[lv][2], most4), i, w, hh;
            function tex(w, hh, mips) { var t = texture(T2, 3); gl.texStorage2D(T2, mips || 1, FMT[0], w, hh); filter(T2, mips > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR, gl.CLAMP_TO_EDGE); R.t.push(t); R.mb += w * hh * 4 * (mips > 1 ? 1.33 : 1); return t; }
            function ren(f, w, hh, s) { var r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); if (s) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, s, f, w, hh); else gl.renderbufferStorage(gl.RENDERBUFFER, f, w, hh); R.r.push(r); R.mb += w * hh * 4 * (s || 1); return r; }
            function frame4() { var f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); R.f.push(f); return f; }
            function on4(t) { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, T2, t, 0); }
            R.scene = tex(W, H); R.fScene = frame4(); on4(R.scene);
            if (many4) { var c = ren(FMT[0], W, H, many4), z = ren(gl.DEPTH_COMPONENT24, W, H, many4); R.fDraw = frame4(); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z); }
            else { var z2 = ren(gl.DEPTH_COMPONENT24, W, H, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, R.fScene); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z2); R.fDraw = R.fScene; }
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) TV.log("video store: no drawing surface " + gl.checkFramebufferStatus(gl.FRAMEBUFFER));
            if (LV[lv][1]) { R.mw = Math.round(W / 3); R.mh = Math.round(H / 3); R.mirror = tex(R.mw, R.mh, 5); R.fMirror = frame4(); on4(R.mirror); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, ren(gl.DEPTH_COMPONENT16, R.mw, R.mh, 0)); }
            if (aniso) { bind(A2, 0, base); gl.texParameterf(A2, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(LV[lv][3], phone ? 2 : 8)); bind(A2, 4, nrs); gl.texParameterf(A2, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(LV[lv][3], phone ? 1 : 4)); }
            w = W >> (LV[lv][4] - 1); hh = H >> (LV[lv][4] - 1);
            for (i = 0; i < 6; i++) { w = Math.max(2, w >> 1); hh = Math.max(2, hh >> 1); var t = tex(w, hh), f = frame4(); on4(t); R.down.push({ t: t, f: f, w: w, h: hh }); if (i < 5) { t = tex(w, hh); f = frame4(); on4(t); R.up.push({ t: t, f: f, w: w, h: hh }); } }
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            bytes += R.mb;
        }

        /* ---------- the store on the screen ---------- */
        var eye = [0, 0, 0], br = 1, dk = 1, tm = 0, black = null, HALF = [HW, CEIL / 2, 9];
        function around(p, k, z) { gl.uniform1i(p.env, 8); bind(gl.TEXTURE_CUBE_MAP, 8, envs[k]); if (k === "F") gl.uniform3f(p.at, 1.2, 1.35, -2.3); else gl.uniform3f(p.at, 0, 1.35, z); gl.uniform3f(p.half, HALF[0], HALF[1], k === "F" ? 4.8 : HALF[2]); }
        function dress(p, m, z) { gl.uniform3fv(p.lo, m.lo); gl.uniform3fv(p.size, m.size); gl.uniform1f(p.z, z); }
        // is a block (two corners) in the picture? Out when all its corners are beyond the same side
        function inside(b, m) {
            var out = [0, 0, 0, 0, 0], i;
            for (i = 0; i < 8; i++) {
                var x = b[i & 1 ? 3 : 0], y = b[i & 2 ? 4 : 1], z = b[i & 4 ? 5 : 2], w = m[3] * x + m[7] * y + m[11] * z + m[15], X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13];
                if (w < 0.03) out[4]++;
                if (X < -w) out[0]++; if (X > w) out[1]++; if (Y < -w) out[2]++; if (Y > w) out[3]++;
            }
            return out[0] < 8 && out[1] < 8 && out[2] < 8 && out[3] < 8 && out[4] < 8;
        }
        function run4(q, what) { var r = q.m.runs[what]; if (r[1]) gl.drawElements(gl.TRIANGLES, r[1], q.type, r[0] * q.wide); }
        function store(v4, mirror, w, hh) {
            var i, p, q, list = plan.pieces.filter(function (p) { return inside([-HW, 0, p.z - LONG[p.k], HW, CEIL + 0.1, p.k === "F" ? 0.1 : p.z], v4); }).sort(function (a, b) { return Math.abs(a.z - LONG[a.k] / 2 - cam.z) - Math.abs(b.z - LONG[b.k] / 2 - cam.z); });
            gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE); gl.frontFace(mirror ? gl.CW : gl.CCW);
            gl.viewport(0, 0, w, hh);
            gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            p = P.box; gl.useProgram(p.p); gl.uniformMatrix4fv(p.vp, false, v4); gl.uniform4f(p.lmax, SL.max, SL.max, 0, 0); gl.uniform1f(p.neon, br); gl.uniform1f(p.foc, 1 - 0.2 * cam.lens); gl.uniform1i(p.near, 2); gl.uniform1i(p.far, 1); gl.uniform1f(p.rows, rows); gl.uniform1f(p.dim, dk); gl.uniform3fv(p.eye, eye); around(p, "M", cam.z);
            bind(T2, 1, far); bind(A2, 2, sharp);
            gl.bindVertexArray(vaoBox);
            var runs = [];
            plan.units.forEach(function (u) { if (u.to > u.from && (cam.x - u.o[0]) * u.n[0] + (cam.z - u.o[1]) * u.n[1] > -0.05 && inside(u.box, v4)) { u.d = Math.abs((cam.x - u.o[0]) * u.n[0] + (cam.z - u.o[1]) * u.n[1]); runs.push(u); } });
            // the nearest shelf first: what it hides costs nothing
            runs.sort(function (a, b) { return a.d - b.d; });
            runs.forEach(function (u) { boxesFrom(u.from); gl.drawElementsInstanced(gl.TRIANGLES, cubeN, gl.UNSIGNED_SHORT, 0, u.to - u.from); });
            if (given && given.on) { boxesFrom(boxes.length); gl.drawElementsInstanced(gl.TRIANGLES, cubeN, gl.UNSIGNED_SHORT, 0, 1); }
            p = P.world; gl.useProgram(p.p); gl.uniformMatrix4fv(p.vp, false, v4); gl.uniform1i(p.mats, 9); gl.uniform1i(p.base, 0); gl.uniform1i(p.nr, 4); gl.uniform1i(p.lm, 5); gl.uniform1i(p.ln, 6); gl.uniform1i(p.mir, 7); gl.uniform3fv(p.eye, eye); gl.uniform1f(p.neon, br); gl.uniform1f(p.dim, dk);
            gl.uniform4f(p.view, w, hh, !mirror && RT.mirror ? 1 : 0, 0);
            bind(A2, 0, base); bind(A2, 4, nrs); bind(T2, 9, mats); bind(T2, 7, !mirror && RT.mirror ? RT.mirror : black);
            list.forEach(function (o) {
                q = piece[o.k];
                var ln = o.ln && lights[o.ln];
                dress(p, q.m, o.z); bind(T2, 5, lights[o.lm].t); bind(T2, 6, ln ? ln.t : black); gl.uniform2f(p.lmax, lights[o.lm].max, ln ? ln.max * o.ls : 0);
                around(p, o.k === "F" ? "F" : "M", o.k === "F" ? 0 : o.z - 1.2);
                gl.bindVertexArray(q.vao); run4(q, "solid");
            });
            // the televisions, the street
            p = P.self; gl.useProgram(p.p); gl.uniformMatrix4fv(p.vp, false, v4); gl.uniform1i(p.mats, 9); gl.uniform1i(p.pic, 3); gl.uniform1f(p.time, tm); gl.uniform1f(p.dim, dk); gl.uniform3fv(p.eye, eye);
            if (list[0] && list.some(function (o) { return o.k === "F"; })) {
                q = piece.F; dress(p, q.m, 0); around(p, "F", 0); gl.bindVertexArray(q.vao);
                gl.uniform1f(p.kind, 0); gl.uniform1f(p.max, h.street.max * 1.5); bind(T2, 3, street); run4(q, "street");
                gl.uniform1f(p.kind, 1); bind(T2, 3, tele.tex); run4(q, "screen");
            }
            // posters, then the words
            p = P.pic; gl.useProgram(p.p); gl.uniformMatrix4fv(p.vp, false, v4); gl.uniform1i(p.pic, 3); gl.uniform3fv(p.eye, eye); around(p, "M", cam.z); gl.bindVertexArray(vaoPic);
            [1, 0].forEach(function (kind) {
                if (!kind) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); if (mirror) return; }
                for (i = 0; i < pics.length; i++) {
                    q = pics[i];
                    if (q.kind !== kind || q.when && !(given && given.on) || (q.o[0] - eye[0]) * q.n[0] + (q.o[1] - cam.y) * q.n[1] + (q.o[2] - eye[2]) * q.n[2] > 0) continue;
                    var a = 1, b;
                    var c = q.c, d = q.d, g = q.f && q.f.g, m = kind ? dk : dk;
                    if (g) { c = c.map(function (v, j) { return v + g[0][j] * br; }); d = d.map(function (v, j) { return v + g[1][j] * br; }); }
                    var oo = q.o;
                    if (q.run) {
                        var on5 = mode === "shelf" && foc !== null && boxes[foc].u === q.run.f && q.run.c0 <= camC + 0.5 && q.run.c0 + q.run.n > camC, u5 = q.run.f, half = Math.sqrt(q.x[0] * q.x[0] + q.x[2] * q.x[2]) / 2 + 0.06, mid = (u5.xs[q.run.c0] + u5.xs[q.run.c0 + q.run.n - 1]) / 2, to = on5 ? clamp(colAt(u5, camC), Math.min(mid, u5.xs[q.run.c0] - 0.07 + half), Math.max(mid, u5.xs[q.run.c0 + q.run.n - 1] + 0.07 - half)) - mid : 0;
                        if (!mirror) q.by = (q.by || 0) + (to - (q.by || 0)) * Math.min(1, step4 * (api.calm ? 60 : 5));
                        if (q.by) oo = [q.o[0] + u5.r[0] * q.by, q.o[1], q.o[2] + u5.r[1] * q.by];
                    }
                    if (q.run) { b = seen4(q, oo); a = q.seen = q.seen === undefined || api.calm ? b : q.seen + (b - q.seen) * Math.min(1, step4 * 10); if (a < 0.02) continue; }
                    gl.uniform1f(p.kind, kind); gl.uniform1f(p.alpha, a); gl.uniform3f(p.c, c[0] * m, c[1] * m, c[2] * m); gl.uniform3f(p.d, d[0] * m, d[1] * m, d[2] * m); gl.uniform3fv(p.n, q.n); gl.uniform4fv(p.cut, q.cut);
                    gl.uniform3fv(p.o, oo); gl.uniform3fv(p.x, q.x); gl.uniform3fv(p.y, q.y);
                    bind(T2, 3, q.tex); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                }
            });
            // what is behind glass, then the glass
            if (!mirror && list.some(function (o) { return o.k === "F"; })) {
                p = P.glass; q = piece.F; gl.useProgram(p.p); gl.uniformMatrix4fv(p.vp, false, v4); gl.uniform1i(p.mats, 9); gl.uniform3fv(p.eye, eye); gl.uniform1f(p.dim, dk); dress(p, q.m, 0); around(p, "F", 0);
                gl.disable(gl.CULL_FACE); gl.bindVertexArray(q.vao); run4(q, "glass");
            }
            gl.disable(gl.BLEND); gl.depthMask(true); gl.frontFace(gl.CCW);
        }
        /* A name behind a low shelf: whole, or not at all (half hidden, two names read as one). Its four corners are looked at
           from where your eyes are: does a shelf stand between? */
        function seen4(q, o) {
            // at a shelf, a name cut by the edge of the screen is not shown either
            if (mode === "shelf" && cam.lens > 0.4) for (var e = 0; e < 4; e++) {
                var X = o[0] + (e & 1 ? q.x[0] : 0), Y = o[1] + (e & 2 ? q.y[1] : 0), G = o[2] + (e & 1 ? q.x[2] : 0), w4 = vp[3] * X + vp[7] * Y + vp[11] * G + vp[15];
                if (w4 < 0.05 || Math.abs(vp[0] * X + vp[4] * Y + vp[8] * G + vp[12]) > w4 * 0.985 || Math.abs(vp[1] * X + vp[5] * Y + vp[9] * G + vp[13]) > w4 * 0.97) return 0;
            }
            for (var i = 0; i < plan.k; i++) for (var s = 0; s < 2; s++) {
                var r = plan.rects[i * 2 + s], top = TOP + HEAD + 0.045;
                if (o[0] > r[0] && o[0] < r[2] && o[2] > r[1] && o[2] < r[3]) continue;                 // its own shelf
                for (var c = 0; c < 4; c++) {
                    var x = o[0] + (c & 1 ? q.x[0] : 0) - cam.x, y = o[1] + (c & 2 ? q.y[1] : 0) - cam.y, z = o[2] + (c & 1 ? q.x[2] : 0) - cam.z, t0 = 0, t1 = 1, a, b;
                    a = (r[0] - cam.x) / (x || 1e-6); b = (r[2] - cam.x) / (x || 1e-6); t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
                    a = (r[1] - cam.z) / (z || 1e-6); b = (r[3] - cam.z) / (z || 1e-6); t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
                    a = -cam.y / (y || 1e-6); b = (top - cam.y) / (y || 1e-6); t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
                    if (t0 < t1) return 0;
                }
            }
            return 1;
        }
        function pass(p, to, w, hh) { gl.useProgram(p.p); gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, w, hh); }
        function draw(now) {
            var bob = api.calm || mode === "shelf" ? 0 : Math.sin(cam.bob / 0.72 * Math.PI * 2) * 0.009, i, R = RT, pr = persp(fov, asp, 0.06, 60), vw;
            br = neonAt(now); dk = dark; tm = now / 1000 % 1000;
            // (at a shelf the camera does not tip: its picture slides, so that upright lines stay upright)
            vw = view(cam.x, cam.y + bob, cam.z, cam.yaw, cam.pitch * (1 - cam.lens));
            pr[9] = pr[5] * Math.tan(cam.pitch * cam.lens);
            vp = mul(pr, vw);
            if (dynNew) dynamic();
            gl.bindVertexArray(null);
            if (R.mirror && cam.pitch < 0.35) {
                // the store under the floor: the same, its heights turned over
                eye = [cam.x, -(cam.y + bob), cam.z];
                gl.bindFramebuffer(gl.FRAMEBUFFER, R.fMirror);
                store(mul(vp, [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), true, R.mw, R.mh);
                bind(T2, 7, R.mirror); gl.generateMipmap(T2);
            }
            eye = [cam.x, cam.y + bob, cam.z];
            gl.bindFramebuffer(gl.FRAMEBUFFER, R.fDraw);
            store(vp, false, W, H);
            if (R.fDraw !== R.fScene) {
                gl.bindFramebuffer(gl.READ_FRAMEBUFFER, R.fDraw); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, R.fScene);
                gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
                gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
            }
            gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.bindVertexArray(vaoNone);
            for (i = 0; i < 6; i++) { var d = R.down[i]; pass(P.down, d.f, d.w, d.h); bind(T2, 3, i ? R.down[i - 1].t : R.scene); gl.uniform1i(P.down.pic, 3); gl.uniform1f(P.down.first, i ? 0 : 1); gl.drawArrays(gl.TRIANGLES, 0, 3); }
            for (i = 4; i >= 0; i--) { var u = R.up[i]; pass(P.up, u.f, u.w, u.h); bind(T2, 3, i === 4 ? R.down[5].t : R.up[i + 1].t); bind(T2, 5, R.down[i].t); gl.uniform1i(P.up.pic, 3); gl.uniform1i(P.up.big, 5); gl.uniform1f(P.up.mix, 0.6); gl.drawArrays(gl.TRIANGLES, 0, 3); }
            pass(P.last, null, W, H);
            bind(T2, 3, R.scene); bind(T2, 5, R.up[0].t); bind(T2, 6, R.up[1].t);
            gl.uniform1i(P.last.pic, 3); gl.uniform1i(P.last.glow, 5); gl.uniform1i(P.last.blur, 6); gl.uniform1f(P.last.bloom, test.bloom); gl.uniform1f(P.last.soft, soft); gl.uniform1f(P.last.expo, test.expo * dim * wide4); gl.uniform1f(P.last.time, api.calm ? 0 : tm * 60 % 97);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            gl.bindVertexArray(null);
        }
        // the televisions: another picture every 6 s
        function telly(now) {
            if (!tele.list.length || now - tele.at < 6000) return;
            tele.at = now;
            read(TV.sized(tele.list[tele.i++ % tele.list.length], "w300"), function (p) {
                if (shut || !p) { if (p && p.close) p.close(); return; }
                var w = p.width, hh = p.height, k = Math.max(320 / w, 240 / hh); tele.k.x.drawImage(p, 160 - w * k / 2, 120 - hh * k / 2, w * k, hh * k); if (p.close) p.close();
                bind(T2, 3, tele.tex); gl.texSubImage2D(T2, 0, 0, 0, RGBA, U8, tele.k.c); gl.generateMipmap(T2);
            }, 0);
        }

        /* ---------- smooth, or lighter ----------
           Every 45 pictures: under 48 a second (against the best this screen gave), the store is drawn with less; at the
           lowest and still under 20, it says so and closes */
        var times = [], win = 0, wn = 0, late = 0, best = 1e9, bads = 0, some = 0, lastT = 0, raf = 0;
        function pace(d) {
            times.push(d); if (times.length > 3600) times.shift();
            if (d > 400) { win = wn = late = 0; return; }        // the window was elsewhere
            win += d; if (d > 20.8) late++;
            if (++wn < 45) return;
            var a = win / wn, most = late > 22, part8 = late > 7; win = wn = late = 0; best = Math.min(best, a);
            // (most of them late, or a good part of them twice running; not one long stop)
            some = part8 ? some + 1 : 0;
            if (most && (a > best * 1.15 || a > 28) || some > 1) {
                if (lv < LV.length - 1) { some = 0; lv = Math.min(LV.length - 1, lv + (a > 45 ? 2 : 1)); TV.save("store3dLevel", { l: lv, at: Date.now() }); size(); TV.log("video store: " + Math.round(1000 / a) + " pictures a second, drawn at " + W + " x " + H + ", level " + lv); }
                else if (a > 50 && ++bads >= 2) api.bad("under 20 pictures a second at the lowest size", "3d");
            } else bads = 0;
        }
        var open4 = false;
        function frame(ts) {
            if (shut) return;
            raf = global.requestAnimationFrame(frame);
            if (!open4) {                                            // the scene's pictures first
                if (failed) { api.instead("a picture of its scene cannot be read"); return; }
                for (var i = 0, a = performance.now(); todo.length && (i < 1 || performance.now() - a < 9); i++) todo.shift()();
                if (loaded < wantN) return;
                bind(A2, 0, base); gl.generateMipmap(A2); bind(A2, 4, nrs); gl.generateMipmap(A2);
                bind(A2, 0, base);
                black = texture(T2, 3); gl.texImage2D(T2, 0, RGBA, 1, 1, 0, RGBA, U8, new Uint8Array(4)); filter(T2, gl.NEAREST, gl.CLAMP_TO_EDGE);
                h.data = null; open4 = true; lastT = 0;
                return;
            }
            if (document.hidden) { lastT = 0; return; }
            if (!lastT) { lastT = ts; return; }
            var d = ts - lastT, dt = clamp(d / 1000, 0.001, 0.05);
            lastT = ts;
            if (!t0) { t0 = ts; draw(ts); api.ready(); return; }
            pace(d);
            if (shut) return;                                        // too slow: closed just now
            step4 = dt; pads(); move(dt, ts); look(ts); feed(performance.now()); telly(ts); draw(ts);
        }
        on(cv, "webglcontextlost", function (e) { e.preventDefault(); if (!shut) api.bad("the graphics chip let the picture go"); });

        /* ---------- the box put on the counter ---------- */
        var given = null;
        function give(it, done) {
            var c = plan.counter, a = plan.anchors.filter(function (a) { return a.kind === "give"; })[0], t = foc === null ? 0 : boxes[foc].t, i = boxes.length, keep = taken, j = i * 6, x = a.o[0], z = a.o[2] + a.x[2] / 2;
            for (var n = 0; n < titles.length; n++) if (titles[n].it === it) t = n;
            payT = t;
            // lying on its back, its head away from you (you look to +x)
            fix[j] = x; fix[j + 1] = c.y + BD; fix[j + 2] = z; fix[j + 3] = -Math.PI / 2 + 0.07; fix[j + 4] = t; fix[j + 5] = Math.PI / 2;
            litBox(i, a.p, giveAt, false, 10);
            gl.bindBuffer(gl.ARRAY_BUFFER, fixB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, fix); gl.bindBuffer(gl.ARRAY_BUFFER, litB); gl.bufferSubData(gl.ARRAY_BUFFER, 0, lit);
            walkTo(c.x0 - 0.55, z, Math.PI / 2, function () { mode = "counter"; cam.pitch = -0.62; given = { t: t, on: true }; dynNew = true; done(); }, true);
            if (path) { path.dur = Math.min(path.dur, 1.25); path.tip = -0.62; }             // (the eyes on the counter as you come to it)
            lift = {}; lift[keep] = -1; held = paying = true;
        }
        var giveAt = 0;
        h.mesh.F.faces.forEach(function (f) { giveAt += f.x.length * f.z.length; });
        h.mesh.F.anchors.some(function (a) { if (a.kind === "give") return true; if (a.kind === "end" || a.kind === "poster" || a.kind === "still") giveAt++; return false; });

        // its shadow there: everything else has its own in the light pictures, this box was not there when they were made
        (function () {
            var a = plan.anchors.filter(function (a) { return a.kind === "give"; })[0], k = canvas(64, 64), g = k.x, i, x = a.o[0], z = a.o[2] + a.x[2] / 2;
            g.fillStyle = "#fff"; g.globalAlpha = 0.085;
            for (i = 0; i < 12; i++) g.fillRect(i * 1.15, i * 1.15, 64 - i * 2.3, 64 - i * 2.3);
            pic([x - 0.022, plan.counter.y + 0.0012, z - 0.088], [0, 0, 0.176], [0.244, 0, 0], picTexture(k.c, true), 0, [0, 0, 0], { when: 1 });
        })();

        /* ---------- walking in ---------- */
        var test = { cam: cam, goTo: goTo, hit: hit, rect: rectOf, box: function (dc, dr) { var o = boxes[foc]; return boxAt(o.u, o.c + dc, o.r + dr); }, bloom: 0.10, expo: 1.85, neon: undefined, set: function (x, z, yaw, pitch) { mode = "walk"; path = null; setFocus(null); cam.x = x; cam.z = z; cam.yaw = yaw; cam.pitch = pitch === undefined ? -0.05 : pitch; cam.vx = cam.vr = 0; dark = 1; }, eye: function (y) { EYE = y; cam.y = y; }, level: function (n) { lv = n; size(); } };
        on(global, "resize", size);
        size();
        (function () {
            var a = api.last && api.last.at;
            dark = 0;
            if (a && free4(a.x, a.z)) { cam.x = a.x; cam.z = a.z; cam.yaw = a.yaw; mode = "walk"; api.hint("walk"); return; }
            path = { w: [[0, -0.45], [0, -2.5]], len: 2.05, t: 0, dur: api.calm ? 0.01 : 1.9, yaw0: 0, pitch0: 0.02, y0: EYE, yaw: 0, free: true, then: function () { mode = "walk"; api.hint("walk"); } };
        })();
        raf = global.requestAnimationFrame(frame);

        return {
            simple: false,
            key: function (code, e) {
                if (held) return;
                if (code === K.CH_UP || code === K.CH_DOWN || code === K.PAGE_UP || code === K.PAGE_DOWN) {
                    var cur = foc !== null ? titles[boxes[foc].t].sec : focusSec, d = code === K.CH_UP || code === K.PAGE_UP ? 1 : -1;
                    goTo(((cur < 0 ? (d > 0 ? -1 : 0) : cur) + d + secs.length) % secs.length); return;
                }
                var ok = code === K.ENTER || code === K.PLAY || code === K.PLAYPAUSE;
                if (mode === "shelf") {
                    if (code === K.LEFT) step(-1, 0); else if (code === K.RIGHT) step(1, 0); else if (code === K.UP) step(0, 1); else if (code === K.DOWN) step(0, -1); else if (ok) { taken = foc; pick(); }
                } else if (mode === "walk" && ok) { var h = hit(0.5, LOOK); if (h.what === "floor") h = hit(0.5, 0.5); if (h.what === "floor") h = hit(0.5, 0.42); touch(h); }
            },
            back: function () { if (mode === "shelf" && foc !== null) { stepBack(); return true; } return false; },
            go: goTo,
            hold: function (v) { if (v) { held = true; taken = foc; } else { held = false; dynNew = true; } held4 = {}; },
            give: give,
            place: function () { return { x: cam.x, z: cam.z, yaw: cam.yaw }; },
            stats: function () { var n = 0, s = 0; titles.forEach(function (t) { if (t.far) n++; if (t.near >= 0 && t.drawn) s++; }); return { boxes: boxes.length, mine: many, titles: titles.length, small: n, sharp: s, reading: busy, waiting: jobs.length, frames4: frames.filter(function (f) { return f.st === 2; }).length + "/" + frames.length, mb: Math.round(bytes / 1048576), size: W + "x" + H, level: lv, scale: LV[lv][0], times: times.slice(), mode: mode, cam: [cam.x, cam.z, cam.yaw, cam.y, cam.pitch], room: [HW * 2, plan.D, plan.k], signs: secs.length, foc: foc === null ? "" : titles[boxes[foc].t].it.title || titles[boxes[foc].t].it.name, frames: times.length, ldr: LDR }; },
            test: test,
            close: function () {
                shut = true;
                global.cancelAnimationFrame(raf);
                gone.forEach(function (f) { f(); }); gone = [];
                jobs.forEach(function (j) { if (j.p && j.p.close) j.p.close(); });
                secs.forEach(function (s) { delete s.pic; delete s.pic2; });
                /* Everything let go before the context: Windows (Direct3D) keeps the pictures of the last drawing as long as the
                   next one does not take their place, whoever draws it (130 MB stayed after leaving): one last drawing with
                   pictures of one point, then the rest goes */
                try {
                    dropTargets();
                    var one = new Uint8Array(4), dot = [], C3 = gl.TEXTURE_CUBE_MAP, i, f;
                    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
                    for (i = 0; i < 10; i++) {
                        var kind = i === 0 || i === 2 || i === 4 ? A2 : i === 8 ? C3 : T2, t = gl.createTexture();
                        gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(A2, null); gl.bindTexture(T2, null); gl.bindTexture(C3, null); gl.bindTexture(kind, t);
                        if (kind === A2) gl.texImage3D(A2, 0, gl.RGBA8, 1, 1, 1, 0, RGBA, U8, one); else if (kind === T2) gl.texImage2D(T2, 0, gl.RGBA8, 1, 1, 0, RGBA, U8, one); else for (f = 0; f < 6; f++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, gl.RGBA8, 1, 1, 0, RGBA, U8, one);
                        gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.NEAREST); dot.push(t);
                    }
                    cv.width = cv.height = 1; gl.viewport(0, 0, 1, 1);
                    gl.useProgram(P.box.p); gl.bindVertexArray(vaoBox); gl.drawElementsInstanced(gl.TRIANGLES, 3, gl.UNSIGNED_SHORT, 0, 1);
                    gl.useProgram(P.pic.p); gl.bindVertexArray(vaoPic); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                    ["world", "self", "glass"].forEach(function (n) { gl.useProgram(P[n].p); gl.bindVertexArray(piece.M.vao); gl.drawElements(gl.TRIANGLES, 3, piece.M.type, 0); });
                    gl.bindVertexArray(vaoNone); ["cube", "down", "up", "last"].forEach(function (n) { gl.useProgram(P[n].p); gl.drawArrays(gl.TRIANGLES, 0, 3); });
                    gl.bindVertexArray(null); dot.forEach(function (t) { gl.deleteTexture(t); });
                } catch (e) {}
                texs.forEach(function (t) { gl.deleteTexture(t); });
                bufs.forEach(function (b) { gl.deleteBuffer(b); }); [piece.F.vao, piece.M.vao, piece.B.vao, vaoBox, vaoPic, vaoNone].forEach(function (v) { gl.deleteVertexArray(v); });
                gl.deleteFramebuffer(fbo);
                Object.keys(P).forEach(function (k) { gl.deleteProgram(P[k].p); });
                gl.finish();
                drop();
                titles = boxes = spots = wanted = jobs = pics = frames = layerOf = texs = todo = []; fix = lit = dyn = slotOf = h = lights = envs = null; steps = tiny = tele = null; plan.units = plan.pieces = [];
            }
        };
    }

    TV.store3dRoom = Room;
})(window);

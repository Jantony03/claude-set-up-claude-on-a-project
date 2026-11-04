/* THE RAPTURE — IN THE TWINKLING OF AN EYE
 * One continuous 120 s composition. Every frame is a pure function of time,
 * so any frame can be rendered independently (and in parallel) and the film
 * is fully deterministic.
 *
 * Layers (back to front):
 *   1. WebGL sky/cloud/light field (half resolution, soft content only)
 *   2. Canvas2D world: city, highway, churchyard hill, figures, particles
 *   3. Light overlays: sound rings, lens streaks, star glints
 *   4. Scripture typography, vignette, film grain
 *
 * Logical canvas is 1920x1080; it is scaled by ?scale= (2 = 3840x2160 UHD).
 */
'use strict';
(function () {
  const TL = window.TIMELINE, NR = window.NARRATION;
  if (!TL || !NR) { document.body.innerHTML = '<p style="color:#fff;font:16px sans-serif;padding:20px">Missing build/data.js — run scripts/tts.py then scripts/render.js --data-only</p>'; return; }
  const Q = new URLSearchParams(location.search);
  const S = parseFloat(Q.get('scale') || '2');
  const GLS = parseFloat(Q.get('glscale') || '0.5');
  const LW = 1920, LH = 1080, W = Math.round(LW * S), H = Math.round(LH * S);
  const FPS = TL.fps, DUR = TL.duration, NFRAMES = FPS * DUR;

  // ---------------------------------------------------------------- helpers
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const eio = (a, b, x) => ease(clamp((x - a) / (b - a)));
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const rgb = (c, a = 1) => `rgba(${Math.round(clamp(c[0]) * 255)},${Math.round(clamp(c[1]) * 255)},${Math.round(clamp(c[2]) * 255)},${a})`;
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  // keyframe track, smooth (ease in/out) between keys
  function track(keys) {
    return function (t) {
      if (t <= keys[0][0]) return keys[0][1];
      for (let i = 1; i < keys.length; i++) {
        if (t <= keys[i][0]) {
          const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
          return lerp(v0, v1, eio(t0, t1, t));
        }
      }
      return keys[keys.length - 1][1];
    };
  }
  // cumulative integral of a rate function, tabulated (deterministic)
  function integral(rate, t0, t1, dt = 0.005) {
    const n = Math.ceil((t1 - t0) / dt) + 1, lut = new Float64Array(n);
    let acc = 0; for (let i = 1; i < n; i++) { const t = t0 + (i - 0.5) * dt; acc += rate(t) * dt; lut[i] = acc; }
    return t => { const f = clamp((t - t0) / dt, 0, n - 1), i = Math.floor(f), j = Math.min(n - 1, i + 1); return lerp(lut[i], lut[j], f - i); };
  }

  // ---------------------------------------------------- events from timing
  const line = id => NR.lines.find(l => l.id === id);
  const E = Object.assign({}, TL.events);
  E.shout = line('n2').end + 0.25;
  E.twinkle = line('n7').phrases[1].end - 0.32;
  E.lastTrump = line('n7').phrases[2].end + 0.08;
  E.change = E.lastTrump + 0.12;
  window.EVENTS = E;

  // ------------------------------------------------------------ canvases
  const cv = document.getElementById('frame');
  cv.width = W; cv.height = H; cv.style.width = W / devicePixelRatio + 'px'; cv.style.height = H / devicePixelRatio + 'px';
  const ctx = cv.getContext('2d');
  const glc = document.createElement('canvas');
  glc.width = Math.round(W * GLS); glc.height = Math.round(H * GLS);
  const gl = glc.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });

  // ================================================================ SHADER
  const VS = `#version 300 es
  in vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;
  const FS = `#version 300 es
  precision highp float;
  out vec4 o;
  uniform vec2 uRes; uniform float uT;
  uniform float uPitch, uCamX, uZoom; uniform vec2 uZC;
  uniform vec2 uO; uniform float uOpen, uSwirl, uRays, uStar, uHeaven, uNight;
  uniform vec4 uRingR, uRingA; uniform vec2 uRingC;
  uniform float uWBelow, uWInside, uWAbove, uWVoid;
  uniform float uAscent, uWall, uInBright;
  uniform vec2 uG; uniform float uGlory, uGRays, uGlint, uHz, uSea, uZoomA;
  uniform float uReveal, uRevealY; uniform vec2 uVoidC; uniform float uVoidGlow;
  uniform float uFlash, uExposure;
  const float HZ = 690.;

  float h12(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
  float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h12(i),h12(i+vec2(1,0)),f.x), mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x), f.y); }
  float fbm(vec2 p){ float s=0., a=.5; mat2 r=mat2(.8,.6,-.6,.8); for(int i=0;i<5;i++){ s+=a*noise(p); p=r*p*2.03+1.7; a*=.5; } return s; }
  float fbm3(vec2 p){ float s=0., a=.5; mat2 r=mat2(.8,.6,-.6,.8); for(int i=0;i<3;i++){ s+=a*noise(p); p=r*p*2.03+1.7; a*=.5; } return s/.875; }
  vec3 spikes(vec2 q, float k){
    float d = length(q);
    float s = exp(-d/5.)*2.2 + exp(-d/38.)*.55 + exp(-d/160.)*.18;
    s += (exp(-abs(q.y)/1.8)*exp(-abs(q.x)/(140.*k+1.)) + exp(-abs(q.x)/1.8)*exp(-abs(q.y)/(140.*k+1.)))*1.1;
    vec2 r = mat2(.7071,.7071,-.7071,.7071)*q;
    s += (exp(-abs(r.y)/1.4)*exp(-abs(r.x)/(50.*k+1.)) + exp(-abs(r.x)/1.4)*exp(-abs(r.y)/(50.*k+1.)))*.35;
    return vec3(1.,.93,.8)*s*k;
  }

  // ---------- below the clouds: dusk sky, overcast ceiling, the opening
  vec3 below(vec2 P){
    vec2 q = P-uO; float d0 = length(q);
    float sw = uSwirl*exp(-d0/560.);
    float cs=cos(sw), sn=sin(sw); vec2 Ps = uO + mat2(cs,-sn,sn,cs)*q;
    float zk = 1.+(uZoom-1.)*.5;
    vec2 wp = (Ps-uZC)/zk + uZC;
    float wx = wp.x + uCamX*.5, wy = wp.y - uPitch*.5;
    float a = HZ - wy;
    float h = clamp(a/900., 0., 1.6);
    vec3 horizon = mix(vec3(1.0,.50,.28), vec3(.30,.28,.46), uNight);
    vec3 mid = mix(vec3(.17,.20,.36), vec3(.05,.08,.19), uNight);
    vec3 top = vec3(.018,.03,.085);
    vec3 sky = mix(horizon, mid, smoothstep(0.,.33,h)); sky = mix(sky, top, smoothstep(.3,1.25,h));
    // stars
    vec2 sg = floor(vec2(wx,wy)/6.); float sh = h12(sg);
    float star = step(.9968,sh)*smoothstep(.15,.6,h)*(.55+.45*sin(uT*2.7+sh*91.));
    sky += star*vec3(.8,.86,1.)*.9*(1.-uHeaven);
    // overcast ceiling (perspective plane above the camera)
    float ap = max(a,0.)+38.;
    vec2 cuv = vec2((wx-960.)/ap*1.05, 300./ap) + vec2(uT*.010, uT*.0035);
    float n = fbm(cuv*1.55 + .55*vec2(fbm3(cuv*2.2+3.1), fbm3(cuv*2.2-1.7)));
    float dens = smoothstep(.40,.80,n)*smoothstep(0.,70.,a);
    dens *= .3+.7*smoothstep(0.,260.,a);
    // the opening of heaven
    vec2 qo = P-uO; float d = length(qo); float ang = atan(qo.y,qo.x);
    float R = uOpen*470.;
    float en = fbm3(vec2(ang*2.2+5., uT*.08))-.5;
    float hole = uOpen>.001 ? smoothstep(R*.55, R*1.05, d + en*R*.65) : 1.;
    dens *= hole;
    vec3 cdark = mix(vec3(.10,.095,.15), vec3(.035,.045,.08), uNight);
    vec3 clit  = mix(vec3(.98,.52,.33), vec3(.28,.24,.36), uNight);
    float under = smoothstep(480.,0.,a);
    vec3 ccol = mix(cdark, clit, under*.85*(.45+.55*n));
    vec3 gold = vec3(1.,.76,.42);
    float rim = exp(-pow((d-R*.93)/(R*.42+70.),2.));
    ccol += gold*(rim*1.25 + exp(-d/520.)*.35)*uHeaven*(.5+.9*n);
    ccol += vec3(1.,.95,.85)*exp(-d/260.)*uStar*.35*n;
    vec3 col = mix(sky, ccol, dens);
    // inside the opening: depth of light
    float inside = uOpen>.001 ? 1.-hole : 0.;
    float fil = fbm3(vec2(ang*3.,d*.004-uT*.15));
    vec3 hcol = mix(vec3(.95,.66,.36), vec3(1.05,.9,.7), fil)*(.75+1.9*exp(-d/(R*.28+1.)));
    hcol *= .95+.05*sin(d*.045 - uT*1.6);
    col = mix(col, hcol*uHeaven + col*(1.-uHeaven), inside);
    // volumetric god rays
    float rn = noise(vec2(ang*19.+.3, uT*.05)) * noise(vec2(ang*6.+4., -uT*.03));
    float rays = rn*rn*exp(-max(d-R*.6,0.)/1150.)*uRays;
    col += gold*rays*1.25*(1.-.45*dens);
    // the star
    col += spikes(qo, uStar);
    // trumpet rings light the clouds
    vec2 rq = P-uRingC; float rd = length(rq);
    for(int i=0;i<4;i++){ float A = uRingA[i]; if(A>0.){ float g = exp(-pow((rd-uRingR[i])/110.,2.)); col += gold*g*A*(.25+dens*1.4); } }
    return col;
  }

  // ---------- inside the clouds (ascent)
  vec3 insideM(vec2 P){
    float yn = P.y/1080.;
    vec3 col = mix(vec3(1.05,.92,.76), vec3(.30,.32,.41), smoothstep(0.,1.,yn));
    col *= .45+.55*uInBright;
    for(int i=0;i<4;i++){
      float fi = float(i);
      float sc = 1./(560.-fi*95.);
      float spd = uAscent*(.45+fi*.42);
      vec2 uv = vec2(P.x*sc + fi*7.31, (P.y-spd)*sc*.78 + fi*3.7);
      float n = fbm(uv);
      float dd = smoothstep(.36,.84,n);
      float lit = clamp(1.15 - yn*.95 + (n-.5)*.9, 0., 1.4);
      vec3 lc = mix(vec3(.24,.26,.34), vec3(1.12,.96,.78), lit)*(.55+.6*uInBright);
      col = mix(col, lc, dd*(.32+.13*fi));
    }
    float sh = noise(vec2(P.x*.0042 + P.y*.0018, .5 + uT*.03));
    col += vec3(1.,.86,.62)*sh*sh*sh*.45*(1.-yn)*uInBright;
    return col;
  }

  // ---------- above the clouds: glory sky and a sea of cloud
  vec3 above(vec2 P){
    vec2 p = (P-uG)/uZoomA + uG;
    vec2 qg = p-uG; float d = length(qg); float ang = atan(qg.y,qg.x);
    vec3 col;
    if(p.y < uHz){
      float h = (uHz-p.y)/uHz;
      col = mix(vec3(1.02,.76,.50), vec3(.56,.36,.33), smoothstep(0.,.42,h));
      col = mix(col, vec3(.13,.09,.15), smoothstep(.38,1.0,h));
      float ci = fbm(vec2(p.x*.0019 + uT*.004, p.y*.0075));
      ci = smoothstep(.52,.86,ci)*smoothstep(.04,.3,h);
      col = mix(col, col*1.25+vec3(.22,.13,.05), ci*.55);
    } else {
      float dy = p.y-uHz+7.;
      vec2 uv = vec2((p.x-960.)/dy*.95, 240./dy + uT*uSea);
      float n = fbm(uv*1.25 + .45*fbm3(uv*2.6));
      float tp = smoothstep(.34,.82,n);
      float side = exp(-abs(p.x-uG.x)/760.);
      col = mix(vec3(.24,.20,.32), vec3(.98,.76,.55), tp*(.45+.55*side));
      col = mix(col, vec3(1.08,.84,.62), exp(-dy/80.)*.8);
    }
    float gl = exp(-d/60.)*3.2 + exp(-d/240.)*.6 + exp(-d/760.)*.2;
    col += vec3(1.,.86,.62)*gl*uGlory;
    float rn = noise(vec2(ang*16.,1.+uT*.04))*noise(vec2(ang*5.,7.-uT*.02));
    col += vec3(1.,.82,.55)*rn*rn*exp(-d/900.)*.6*uGRays;
    col += spikes(P-uG, uGlint);
    return col;
  }

  // ---------- the frozen instant: a dark warm void with suspended light
  vec3 voidM(vec2 P){
    vec2 q = P-uVoidC; float d = length(q);
    vec3 col = mix(vec3(.30,.19,.09), vec3(.028,.022,.03), smoothstep(0.,950.,d));
    col += vec3(1.,.8,.5)*exp(-d/380.)*.35*uVoidGlow;
    for(int i=0;i<2;i++){
      float cs = 150.+float(i)*120.;
      vec2 gp = (P + vec2(float(i)*61., float(i)*37.))/cs;
      vec2 c = floor(gp), f = fract(gp)-.5;
      float r = h12(c+float(i)*7.);
      vec2 off = vec2(h12(c+3.), h12(c+9.))-.5;
      float rad = .12+.22*h12(c+5.);
      float disc = smoothstep(rad, rad-.05, length(f-off*.5));
      col += vec3(1.,.78,.45)*disc*step(.55,r)*(.05+.07*r)*(1.-float(i)*.3);
    }
    return col;
  }

  vec3 shoulder(vec3 x){ vec3 k = vec3(.82); return mix(x, k + (1.-k)*(1.-exp(-(x-k)/(1.-k))), step(k,x)); }

  void main(){
    vec2 P = vec2(gl_FragCoord.x, uRes.y-gl_FragCoord.y)/uRes*vec2(1920.,1080.);
    float wB=uWBelow, wI=uWInside, wA=uWAbove, wV=uWVoid, band=0.;
    if(uWall>0. && uWall<1.){
      float yw = mix(-320.,1420.,uWall);
      float nn = fbm3(vec2(P.x*.0035, uT*.25));
      float e = P.y-yw+(nn-.5)*300.;
      float m = smoothstep(-90.,90.,e);
      wI = m; wA = 1.-m; wB = 0.; wV = 0.;
      band = exp(-pow(e/150.,2.));
    }
    if(uReveal>0. && uReveal<1.){
      float rr = mix(0.,1250.,uReveal);
      float nn = fbm3(vec2(P.x*.004, 3.+uT*.2));
      float e = abs(P.y-uRevealY) - rr + (nn-.5)*220.;
      float m = smoothstep(80.,-80.,e);
      wA = m; wV = 1.-m; wB = 0.; wI = 0.;
      band += exp(-pow(e/90.,2.))*.6;
    }
    vec3 col = vec3(0.);
    if(wB>.001) col += wB*below(P);
    if(wI>.001) col += wI*insideM(P);
    if(wA>.001) col += wA*above(P);
    if(wV>.001) col += wV*voidM(P);
    col += vec3(1.15,1.,.82)*band;
    col *= uExposure;
    col = shoulder(max(col,0.));
    float l = dot(col, vec3(.299,.587,.114));
    col += vec3(-.006,.003,.012)*(1.-l);
    col = mix(col, vec3(1.,.96,.88), clamp(uFlash,0.,1.));
    col += (h12(P+fract(uT)*91.)-.5)/255.;
    o = vec4(clamp(col,0.,1.),1.);
  }`;

  function compile(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
  gl.bindAttribLocation(prog, 0, 'p'); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  const nUniforms = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nUniforms; i++) { const info = gl.getActiveUniform(prog, i); U[info.name] = gl.getUniformLocation(prog, info.name); }
  function u1(n, v) { if (U[n]) gl.uniform1f(U[n], v); }
  function u2(n, a, b) { if (U[n]) gl.uniform2f(U[n], a, b); }
  function u4(n, v) { if (U[n]) gl.uniform4f(U[n], v[0], v[1], v[2], v[3]); }

  // ================================================================ TRACKS
  const T = {
    pitch: track([[0, 0], [10, 20], [12.5, 70], [16.8, 560], [29.2, 600], [30.6, 560], [34.6, 0], [40, -40], [46, -150], [53, -110], [56, 90], [60, 740], [62, 780]]),
    camX: track([[0, 0], [30.5, 0], [34.6, -200], [44, -520], [48, -560]]),
    zoom: track([[0, 1], [14, 1.05], [16.8, 1.0], [34.6, 1.0], [43, 1.12], [50, 1.38], [60, 1.5]]),
    star: track([[0, 0.32], [8.5, 0.38], [11, 1.0], [14, 1.55], [16.5, 1.1], [19, 0.0]]),
    swirl: track([[11.5, 0], [17, 1.1], [24, 1.75], [30, 2.1], [45, 2.6]]),
    open: track([[15.6, 0], [17.2, 0.06], [22.5, 0.74], [28.0, 0.84], [29.6, 0.6], [30.3, 0.92], [45, 0.96]]),
    heaven: track([[14, 0], [17, 0.45], [22, 1], [45, 1], [50, 0.62]]),
    rays: track([[16, 0], [19, 0.4], [23, 1.0], [28, 1.1], [29.6, 0.35], [30.3, 1.25], [45, 0.8], [55, 0.45]]),
    night: track([[0, 0], [15, 0.12], [30, 0.32], [45, 0.78]]),
    inBright: track([[60, 0.2], [70, 0.85], [73, 1.25]]),
    glory: track([[73, 0.9], [86, 1.05], [89.8, 2.6], [90.2, 0.6], [104, 0.5], [106, 0.72], [120, 0.82]]),
    gRays: track([[73, 0.6], [86, 1.0], [89.8, 1.4], [104, 1.0], [110, 1.15]]),
    glint: track([[86.4, 0], [89.7, 3.2], [90.3, 0]]),
    zoomA: track([[73, 1], [89.8, 1.28], [103, 1.0], [105, 1.0], [120, 1.09]]),
  };
  const ascent = integral(t => 120 + 230 * ss(60, 64, t) + 520 * ss(70.5, 73.5, t), 56, 76);
  const carTau = integral(t => 1 - ss(30.0, 33.0, t), 0, 120, 0.01);
  const freezeTau = integral(t => t < 90 ? 1 : lerp(1, 0.025, ss(90, 91.4, t)), 85, 106, 0.005);
  function flash(t) {
    let f = 0;
    f = Math.max(f, ss(29.85, 30.02, t) * (1 - ss(30.05, 31.3, t)) * 0.6);
    f = Math.max(f, ss(87.6, 89.8, t) * (1 - ss(90.1, 91.4, t)));
    f = Math.max(f, ss(E.twinkle - 0.06, E.twinkle + 0.04, t) * (1 - ss(E.twinkle + 0.06, E.twinkle + 0.9, t)) * 0.38);
    f = Math.max(f, ss(E.lastTrump - 0.04, E.lastTrump + 0.04, t) * (1 - ss(E.lastTrump + 0.08, E.lastTrump + 0.8, t)) * 0.22);
    return f;
  }
  const RINGS = [
    { t0: E.trumpet1, speed: 820, amp: 1.0 },
    { t0: E.trumpet2, speed: 900, amp: 0.85 },
    { t0: E.trumpet3, speed: 760, amp: 1.15 },
  ];
  const ZC = [960, 700];
  function cam(t) { return { pitch: T.pitch(t), camX: T.camX(t), zoom: T.zoom(t) }; }
  function toS(c, wx, wy, k) { const zk = 1 + (c.zoom - 1) * k; return [(wx - c.camX * k - ZC[0]) * zk + ZC[0], (wy + c.pitch * k - ZC[1]) * zk + ZC[1], zk]; }
  const O_WORLD = [960, 150];
  function weights(t) {
    const wInside = ss(58.4, 61.6, t);
    const wAbove = t >= 74.4 ? 1 : 0;
    let wV = 0; if (t >= 90.0) wV = 1;
    let wA = wAbove; if (t >= 90.0) wA = 0;
    if (t >= 105.6) { wV = 0; wA = 1; }
    return { below: t < 74.4 ? 1 - wInside : 0, inside: t < 74.4 ? wInside : 0, above: wA, void: wV };
  }

  // ================================================================ WORLD
  const R0 = rng(7);
  function groundY(x) { return 880 - 235 * Math.exp(-Math.pow((x + 300) / 700, 2)) - 26 * Math.exp(-Math.pow((x - 1500) / 210, 2)); }
  function makeCity(seed, x0, x1, base, hmin, hmax, wmin, wmax, spire) {
    const r = rng(seed), b = []; let x = x0;
    while (x < x1) {
      const w = lerp(wmin, wmax, r()); let h = lerp(hmin, hmax, Math.pow(r(), 1.8));
      if (r() < 0.06) h *= 1.45;
      b.push({ x, w, h, base, roof: r(), spire: spire && r() < 0.18, ant: r() < 0.12 });
      x += w + (r() < 0.2 ? r() * 14 : 0);
    }
    return b;
  }
  const farCity = makeCity(11, -900, 2900, 690, 24, 150, 18, 60, false);
  const midCity = makeCity(23, -900, 2900, 716, 34, 190, 36, 110, true);
  // windows pre-rendered (device resolution) in three flicker groups
  const CITY_X0 = -900, CITY_W = 3800, CITY_TOP = 200, CITY_H = 540;
  function windowLayers(bs, seed, cell, sz, prob) {
    const r = rng(seed), groups = [0, 1, 2].map(() => { const c = document.createElement('canvas'); c.width = Math.round(CITY_W * S); c.height = Math.round(CITY_H * S); return c; });
    const g = groups.map(c => { const x = c.getContext('2d'); x.scale(S, S); x.translate(-CITY_X0, -CITY_TOP); return x; });
    for (const b of bs) {
      for (let y = b.base - b.h + 6; y < b.base - 4; y += cell[1]) for (let x = b.x + 3; x < b.x + b.w - 3; x += cell[0]) {
        if (r() > prob) continue;
        const warm = r() < 0.72, k = 0.55 + 0.45 * r();
        const c = warm ? [1, 0.78 * k + 0.1, 0.45 * k] : [0.72 * k, 0.86 * k, 1];
        const gi = Math.floor(r() * 3); g[gi].fillStyle = rgb(c, 0.55 + 0.45 * r()); g[gi].fillRect(x, y, sz[0], sz[1]);
      }
    }
    return groups;
  }
  const farWin = windowLayers(farCity, 5, [4.2, 5], [1.6, 2.2], 0.32);
  const midWin = windowLayers(midCity, 6, [6.5, 8], [3, 4], 0.36);
  // highway cars
  const cars = []; { const r = rng(31); for (let i = 0; i < 70; i++) cars.push({ x: r() * 3600 - 900, v: lerp(90, 170, r()), dir: r() < 0.5 ? 1 : -1, lane: r() }); }
  // churchyard
  const graves = []; {
    const r = rng(41);
    for (let row = 0; row < 2; row++) {
      const n = row === 0 ? 13 : 10;
      for (let i = 0; i < n; i++) {
        const x = lerp(-230, 720, (i + 0.5 + (r() - 0.5) * 0.5) / n);
        graves.push({ x, row, k: row === 0 ? 1 : 0.9, s: row === 0 ? 1 : 0.74, w: lerp(34, 50, r()), h: lerp(58, 92, r()), type: Math.floor(r() * 3), tilt: (r() - 0.5) * 0.08, rd: r(), pose: r() });
      }
    }
    graves.sort((a, b) => b.row - a.row);
    for (const g of graves) {
      g.ignite = E.groundSweep + clamp((g.x + 450) / 1300) * 3.0 + (g.row ? 0.25 : 0);
      g.rise = Math.max(E.riseStart, g.ignite + 0.9) + g.rd * 1.6;
    }
  }
  const tree = []; {
    const r = rng(53);
    (function br(x, y, ang, len, w, d) {
      const x2 = x + Math.sin(ang) * len, y2 = y - Math.cos(ang) * len;
      tree.push([x, y, x2, y2, w]);
      if (d > 6 || len < 6) return;
      const n = d < 2 ? 2 : (r() < 0.4 ? 3 : 2);
      for (let i = 0; i < n; i++) br(x2, y2, ang + (r() - 0.5) * 1.3 + (i - (n - 1) / 2) * 0.5, len * lerp(0.62, 0.8, r()), w * 0.66, d + 1);
    })(60, groundY(60) + 2, -0.08, 92, 11, 0);
  }

  // ================================================================ FIGURES
  // unit figure: feet at y=0, top of head at y=-1. a = arm raise 0..1
  function figPath(c, a, robe) {
    // head, neck and torso as one smooth outline
    c.beginPath();
    c.ellipse(0, -0.912, 0.056, 0.07, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.moveTo(-0.024, -0.86);
    c.quadraticCurveTo(-0.026, -0.83, -0.05, -0.818);
    c.bezierCurveTo(-0.11, -0.808, -0.14, -0.79, -0.138, -0.735);
    c.quadraticCurveTo(-0.12, -0.62, -0.104, -0.52);
    if (robe) {
      c.bezierCurveTo(-0.12, -0.34, -0.17, -0.16, -0.205, 0); c.quadraticCurveTo(0, 0.018, 0.205, 0);
      c.bezierCurveTo(0.17, -0.16, 0.12, -0.34, 0.104, -0.52);
    } else {
      c.bezierCurveTo(-0.11, -0.42, -0.135, -0.3, -0.14, -0.215);
      c.lineTo(-0.094, -0.21); c.quadraticCurveTo(-0.09, -0.1, -0.084, -0.012);
      c.quadraticCurveTo(-0.085, 0.002, -0.06, 0.002); c.lineTo(-0.034, 0.0);
      c.quadraticCurveTo(-0.024, -0.1, -0.012, -0.205); c.lineTo(0.012, -0.205);
      c.quadraticCurveTo(0.024, -0.1, 0.034, 0.0); c.lineTo(0.06, 0.002);
      c.quadraticCurveTo(0.085, 0.002, 0.084, -0.012); c.quadraticCurveTo(0.09, -0.1, 0.094, -0.21);
      c.lineTo(0.14, -0.215); c.bezierCurveTo(0.135, -0.3, 0.11, -0.42, 0.104, -0.52);
    }
    c.quadraticCurveTo(0.12, -0.62, 0.138, -0.735);
    c.bezierCurveTo(0.14, -0.79, 0.11, -0.808, 0.05, -0.818);
    c.quadraticCurveTo(0.026, -0.83, 0.024, -0.86); c.closePath();
    c.fill();
    // tapered arms (upper arm, forearm, hand)
    const th = lerp(0.12, 2.05, a), wu = robe ? 0.05 : 0.036, wf = robe ? 0.044 : 0.028;
    for (const sd of [-1, 1]) {
      const sx = sd * 0.112, sy = -0.772;
      const d1 = [sd * Math.sin(th * 0.92), Math.cos(th * 0.92)], d2 = [sd * Math.sin(th * 1.08), Math.cos(th * 1.08)];
      const ex = sx + 0.19 * d1[0], ey = sy + 0.19 * d1[1];
      const hx = ex + 0.165 * d2[0], hy = ey + 0.165 * d2[1];
      const n1 = [-d1[1], d1[0]], n2 = [-d2[1], d2[0]];
      c.beginPath();
      c.moveTo(sx + n1[0] * wu, sy + n1[1] * wu);
      c.lineTo(ex + n1[0] * wf * 1.05, ey + n1[1] * wf * 1.05);
      c.lineTo(hx + n2[0] * wf * 0.72, hy + n2[1] * wf * 0.72);
      c.lineTo(hx - n2[0] * wf * 0.72, hy - n2[1] * wf * 0.72);
      c.lineTo(ex - n1[0] * wf * 1.05, ey - n1[1] * wf * 1.05);
      c.lineTo(sx - n1[0] * wu, sy - n1[1] * wu);
      c.closePath(); c.fill();
      c.beginPath(); c.arc(sx, sy, wu, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(ex, ey, wf * 1.05, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(hx + d2[0] * 0.03, hy + d2[1] * 0.03, 0.022, 0.034, -Math.atan2(d2[0], -d2[1]), 0, Math.PI * 2); c.fill();
    }
  }
  function drawFig(c, x, feetY, h, a, robe, color) {
    c.save(); c.translate(x, feetY); c.scale(h, h); c.fillStyle = color; c.strokeStyle = color; figPath(c, a, robe); c.restore();
  }
  let scratch = null;
  function drawFigA(x, feetY, h, a, color, alpha) {
    if (alpha >= 0.999) { drawFig(ctx, x, feetY, h, a, false, color); return; }
    if (alpha <= 0.002) return;
    if (!scratch) { scratch = document.createElement('canvas'); scratch.width = W; scratch.height = H; }
    const sc = scratch.getContext('2d');
    sc.setTransform(1, 0, 0, 1, 0, 0); sc.clearRect(0, 0, W, H); sc.setTransform(S, 0, 0, S, 0, 0);
    drawFig(sc, x, feetY, h, a, false, color);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha; ctx.drawImage(scratch, 0, 0); ctx.restore();
  }
  const SPR_W = 512, SPR_H = 768, SPR_FIG = 540, SPR_FX = 256, SPR_FY = 690;
  function glowSprite(a, robe, core, halo) {
    const tmp = document.createElement('canvas'); tmp.width = SPR_W; tmp.height = SPR_H;
    const tc = tmp.getContext('2d'); drawFig(tc, SPR_FX, SPR_FY, SPR_FIG, a, robe, '#fff');
    const c = document.createElement('canvas'); c.width = SPR_W; c.height = SPR_H; const x = c.getContext('2d');
    const tint = (col) => { const t2 = document.createElement('canvas'); t2.width = SPR_W; t2.height = SPR_H; const y = t2.getContext('2d'); y.drawImage(tmp, 0, 0); y.globalCompositeOperation = 'source-in'; y.fillStyle = col; y.fillRect(0, 0, SPR_W, SPR_H); return t2; };
    const hc = tint(halo), cc = tint(core);
    x.globalCompositeOperation = 'lighter';
    x.filter = 'blur(46px)'; x.globalAlpha = 0.9; x.drawImage(hc, 0, 0);
    x.filter = 'blur(16px)'; x.globalAlpha = 0.8; x.drawImage(hc, 0, 0);
    x.filter = 'blur(5px)'; x.globalAlpha = 0.7; x.drawImage(cc, 0, 0);
    x.filter = 'blur(1.5px)'; x.globalAlpha = 0.62; x.drawImage(cc, 0, 0);
    return c;
  }
  function rimSprite(a) {
    const tmp = document.createElement('canvas'); tmp.width = SPR_W; tmp.height = SPR_H;
    const tc = tmp.getContext('2d'); drawFig(tc, SPR_FX, SPR_FY, SPR_FIG, a, false, 'rgb(255,190,110)');
    const c = document.createElement('canvas'); c.width = SPR_W; c.height = SPR_H; const x = c.getContext('2d');
    x.filter = 'blur(22px)'; x.drawImage(tmp, 0, 0); x.filter = 'blur(7px)'; x.drawImage(tmp, 0, 0); return c;
  }
  const POSES = [0.08, 0.35, 0.6, 0.85];
  const sprGlory = POSES.map(a => glowSprite(a, false, 'rgb(255,248,232)', 'rgb(255,196,110)'));
  const sprLord = glowSprite(0.72, true, 'rgb(255,252,240)', 'rgb(255,214,140)');
  const sprRim = POSES.map(a => rimSprite(a));
  function drawSprite(spr, x, feetY, h, alpha) {
    if (alpha <= 0.003 || h < 0.5) return;
    const k = h / SPR_FIG; ctx.globalAlpha = clamp(alpha);
    ctx.drawImage(spr, x - SPR_FX * k, feetY - SPR_FY * k, SPR_W * k, SPR_H * k); ctx.globalAlpha = 1;
  }
  const poseIdx = a => Math.max(0, Math.min(3, Math.round(a * 3)));
  // particle dot sprite
  const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,252,240,1)'); g.addColorStop(0.25, 'rgba(255,220,150,0.8)'); g.addColorStop(1, 'rgba(255,170,80,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return c; })();
  function drawDot(x, y, r, a) { if (a <= 0.004) return; ctx.globalAlpha = clamp(a); ctx.drawImage(dot, x - r, y - r, 2 * r, 2 * r); }

  // believer silhouette samples for the transformation
  const BEL_POSE = 0.35;
  const belPts = (() => {
    const c = document.createElement('canvas'); c.width = 500; c.height = 1000; const x = c.getContext('2d', { willReadFrequently: true });
    drawFig(x, 250, 960, 900, BEL_POSE, false, '#fff');
    const d = x.getImageData(0, 0, 500, 1000).data, r = rng(77), pts = [];
    while (pts.length < 7200) {
      const px = Math.floor(r() * 500), py = Math.floor(r() * 1000);
      if (d[(py * 500 + px) * 4 + 3] > 128) {
        const ux = (px - 250) / 900, uy = (py - 960) / 900;
        const ang = r() * Math.PI * 2, stream = r() < 0.62;
        pts.push({ ux, uy, ang, amp: 6 + 22 * r(), sz: 1.2 + 2.4 * Math.pow(r(), 2), ph: r() * 6.28, stream, ts: E.particlesStream + r() * 1.7, dur: 2.0 + r() * 0.9, tx: -80 + r() * 2080, ty: (r() - 0.5) * 10, cx: (r() - 0.5) * 700, cy: -200 - r() * 320 });
      }
    }
    return pts;
  })();

  // crowds
  const crowd = []; {
    const r = rng(91);
    for (let i = 0; i < 46; i++) {
      const z = lerp(0.9, 4.2, Math.pow(r(), 0.8));
      crowd.push({ z, x: r() * 2100 - 90, y: 120 + r() * 1100, v: 8 + r() * 26, a: r(), sway: r() * 6.28,
        th0: r() * Math.PI * 2, r0: lerp(260, 980, r()), h0: lerp(60, 120, r()) });
    }
  }
  const living = []; { const r = rng(97); for (let i = 0; i < 70; i++) living.push({ x: r() * 2600 - 400, y: 640 + r() * 70, t0: E.livingRise + r() * 3.2, v: 60 + r() * 90 }); }
  const multitude = []; { const r = rng(101); for (let i = 0; i < 90; i++) { const yy = 708 + Math.pow(r(), 1.6) * 190; const side = r() < 0.5 ? -1 : 1; multitude.push({ x: 960 + side * (140 + r() * 1300) * (0.4 + (yy - 690) / 200), y: yy, a: r(), ph: r() * 6.28, t0: 105.3 + r() * 3.2 }); } }
  const motes = []; { const r = rng(111); for (let i = 0; i < 260; i++) motes.push({ x: r() * 1920, y: r() * 1080, vx: (r() - 0.5) * 60, vy: -20 - r() * 70, s: 0.8 + 3.2 * Math.pow(r(), 3), a: 0.25 + 0.6 * r() }); }

  // grain tiles and vignette
  const grain = [0, 1, 2].map(i => { const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); const im = x.createImageData(512, 512); const r = rng(200 + i); for (let j = 0; j < im.data.length; j += 4) { const v = 128 + (r() + r() + r() - 1.5) * 90; im.data[j] = im.data[j + 1] = im.data[j + 2] = v; im.data[j + 3] = 255; } x.putImageData(im, 0, 0); return c; });
  const vignette = (() => { const c = document.createElement('canvas'); c.width = 960; c.height = 540; const x = c.getContext('2d'); const g = x.createRadialGradient(480, 270, 120, 480, 270, 600); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(235,232,228,1)'); g.addColorStop(1, 'rgba(70,64,62,1)'); x.fillStyle = g; x.fillRect(0, 0, 960, 540); return c; })();

  // ================================================================ DRAW
  function drawRings(t, c) {
    // trumpet sound-rings centred on the opening
    const O = toS(c, O_WORLD[0], O_WORLD[1], 0.5);
    ctx.globalCompositeOperation = 'lighter';
    for (const r of RINGS) {
      const dt = t - r.t0; if (dt < 0 || dt > 9) continue;
      const R = dt * r.speed * (1 + dt * 0.08);
      const A = r.amp * ss(0, 0.08, dt) * Math.exp(-dt / 3.2);
      for (const [w, a] of [[3, 0.9], [12, 0.38], [40, 0.16], [120, 0.06]]) {
        ctx.beginPath(); ctx.arc(O[0], O[1], R, 0, Math.PI * 2);
        ctx.lineWidth = w * (1 + dt * 0.25); ctx.strokeStyle = `rgba(255,214,150,${a * A})`; ctx.stroke();
      }
      if (dt < 0.9) { const g = ctx.createRadialGradient(O[0], O[1], 0, O[0], O[1], 420); g.addColorStop(0, `rgba(255,245,220,${0.9 * (1 - dt / 0.9)})`); g.addColorStop(1, 'rgba(255,200,120,0)'); ctx.fillStyle = g; ctx.fillRect(O[0] - 420, O[1] - 420, 840, 840); }
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  function ringGlowAt(t, c, sx, sy) {
    const O = toS(c, O_WORLD[0], O_WORLD[1], 0.5); let g = 0;
    for (const r of RINGS) { const dt = t - r.t0; if (dt < 0 || dt > 9) continue; const R = dt * r.speed * (1 + dt * 0.08); const d = Math.hypot(sx - O[0], sy - O[1]); g += Math.exp(-Math.pow((d - R) / 140, 2)) * r.amp * Math.exp(-dt / 3.2); }
    return g;
  }

  function drawLand(t, c) {
    const night = T.night(t), heaven = T.heaven(t);
    const HL = heaven * (0.6 + 0.4 * T.rays(t));
    const ringG = ringGlowAt(t, c, 960, 760);
    // city light-pollution haze
    {
      const p = toS(c, 960, 690, 0.5);
      const g = ctx.createLinearGradient(0, p[1] - 260, 0, p[1] + 20);
      g.addColorStop(0, 'rgba(255,150,90,0)'); g.addColorStop(1, rgb(mix3([1, 0.55, 0.32], [0.45, 0.35, 0.5], night), 0.22 * (1 - night * 0.5)));
      ctx.fillStyle = g; ctx.fillRect(0, p[1] - 260, LW, 280);
    }
    const layer = (bs, k, col, win, winA, top) => {
      const zk = 1 + (c.zoom - 1) * k;
      ctx.save();
      ctx.translate(ZC[0], ZC[1]); ctx.scale(zk, zk); ctx.translate(-ZC[0] - c.camX * k, -ZC[1] + c.pitch * k);
      ctx.fillStyle = rgb(col);
      ctx.beginPath();
      for (const b of bs) {
        ctx.rect(b.x, b.base - b.h, b.w + 0.6, b.h + 400);
        if (b.spire) { ctx.moveTo(b.x + b.w * 0.3, b.base - b.h); ctx.lineTo(b.x + b.w * 0.5, b.base - b.h - b.h * 0.22); ctx.lineTo(b.x + b.w * 0.7, b.base - b.h); }
        if (b.ant) ctx.rect(b.x + b.w * 0.5 - 0.6, b.base - b.h - 24, 1.2, 24);
      }
      ctx.fill();
      // heaven light catching the roof lines
      if (HL > 0.01 && top) { ctx.fillStyle = `rgba(255,200,130,${0.35 * HL})`; for (const b of bs) ctx.fillRect(b.x, b.base - b.h, b.w, 1.6); }
      for (let i = 0; i < 3; i++) {
        const fl = 0.75 + 0.25 * Math.sin(t * (0.7 + i * 0.37) + i * 2);
        const a = winA * fl;
        if (a > 0.01) { ctx.globalAlpha = clamp(a); ctx.drawImage(win[i], CITY_X0, CITY_TOP, CITY_W, CITY_H); }
      }
      ctx.globalAlpha = 1;
      // aircraft warning lights on antennas
      for (const b of bs) if (b.ant) { const on = (Math.floor(t * 1.1 + b.x) % 2) === 0; if (on) { ctx.fillStyle = 'rgba(255,60,40,0.9)'; ctx.fillRect(b.x + b.w * 0.5 - 1.5, b.base - b.h - 26, 3, 3); } }
      ctx.restore();
    };
    // windows dim when the trumpet sounds and the world stops
    const winA = (1 - 0.75 * ss(30, 31.5, t) + 0.35 * ss(33, 38, t)) * (1 - 0.55 * night) * (1 - 0.7 * clamp(ringG));
    const farCol = mix3(mix3([0.17, 0.14, 0.23], [0.06, 0.07, 0.12], night), [0.42, 0.3, 0.2], HL * 0.45);
    const midCol = mix3(mix3([0.075, 0.07, 0.11], [0.03, 0.035, 0.06], night), [0.24, 0.16, 0.1], HL * 0.4);
    layer(farCity, 0.5, farCol, farWin, 0.8 * winA, false);
    // highway
    {
      const k = 0.66, p = toS(c, 0, 742, k), zk = p[2];
      const tau = carTau(t);
      ctx.globalCompositeOperation = 'lighter';
      for (const car of cars) {
        let wx = ((car.x + car.dir * car.v * tau) % 3600 + 3600) % 3600 - 900;
        const sx = (wx - c.camX * k - ZC[0]) * zk + ZC[0], sy = p[1] + (car.dir > 0 ? 0 : 3.5) * zk + car.lane * 1.5;
        if (sx < -50 || sx > LW + 50) continue;
        const moving = 1 - ss(30, 33, t);
        const len = (6 + 30 * moving) * zk;
        const col = car.dir > 0 ? '255,240,215' : '255,60,40';
        const g = ctx.createLinearGradient(sx - car.dir * len, 0, sx, 0);
        g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(1, `rgba(${col},${0.85 * (1 - night * 0.3)})`);
        ctx.fillStyle = g; ctx.fillRect(Math.min(sx, sx - car.dir * len), sy - 0.9 * zk, Math.abs(len) + 2, 1.8 * zk);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    layer(midCity, 0.62, midCol, midWin, winA, true);
    // living rise from the city
    if (t > E.livingRise - 0.5 && t < 63) {
      ctx.globalCompositeOperation = 'lighter';
      for (const L of living) {
        const dt = t - L.t0; if (dt < 0) continue;
        const wy = L.y - L.v * dt * dt * 0.6;
        const p = toS(c, L.x, wy, 0.62);
        drawDot(p[0], p[1], 6 * p[2], ss(0, 0.8, dt) * (1 - ss(60, 62.5, t)));
        drawDot(p[0], p[1] + 8, 3, 0.4 * ss(0, 0.8, dt));
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    // near hill (k = 1)
    const zk = 1 + (c.zoom - 1);
    ctx.save();
    ctx.translate(ZC[0], ZC[1]); ctx.scale(zk, zk); ctx.translate(-ZC[0] - c.camX, -ZC[1] + c.pitch);
    const hillCol = mix3(mix3([0.03, 0.028, 0.04], [0.02, 0.022, 0.035], night), [0.12, 0.08, 0.05], HL * 0.25 + ringG * 0.2);
    // back-row headstones sit behind the crest line
    const drawGrave = (g) => {
      const gy = groundY(g.x) + (g.row ? -6 : 4);
      ctx.save(); ctx.translate(g.x, gy); ctx.rotate(g.tilt); ctx.scale(g.s, g.s);
      ctx.beginPath();
      if (g.type === 0) { ctx.moveTo(-g.w / 2, 0); ctx.lineTo(-g.w / 2, -g.h + g.w / 2); ctx.arc(0, -g.h + g.w / 2, g.w / 2, Math.PI, 0); ctx.lineTo(g.w / 2, 0); }
      else if (g.type === 1) { const a = g.w * 0.16; ctx.rect(-a, -g.h * 1.15, 2 * a, g.h * 1.15); ctx.rect(-g.w * 0.42, -g.h * 0.85, g.w * 0.84, 2 * a); }
      else { ctx.moveTo(-g.w / 2, 0); ctx.lineTo(-g.w / 2, -g.h * 0.8); ctx.lineTo(0, -g.h); ctx.lineTo(g.w / 2, -g.h * 0.8); ctx.lineTo(g.w / 2, 0); }
      ctx.fill(); ctx.restore();
    };
    ctx.fillStyle = rgb(hillCol);
    // chapel
    {
      const x = -560, y = groundY(-560) + 6;
      ctx.beginPath(); ctx.rect(x - 70, y - 70, 140, 80); ctx.moveTo(x - 82, y - 68); ctx.lineTo(x, y - 128); ctx.lineTo(x + 82, y - 68);
      ctx.rect(x + 40, y - 160, 30, 100); ctx.moveTo(x + 36, y - 158); ctx.lineTo(x + 55, y - 196); ctx.lineTo(x + 74, y - 158);
      ctx.rect(x + 54, y - 222, 2.4, 28); ctx.rect(x + 47, y - 214, 16, 2.4); ctx.fill();
      ctx.fillStyle = `rgba(255,190,110,${0.55 + 0.1 * Math.sin(t * 1.3)})`;
      ctx.fillRect(x - 40, y - 52, 9, 18); ctx.fillRect(x - 10, y - 52, 9, 18); ctx.fillRect(x + 20, y - 52, 9, 18);
      ctx.fillStyle = rgb(hillCol);
    }
    for (const g of graves) if (g.row === 1) drawGrave(g);
    // hill body
    ctx.beginPath(); ctx.moveTo(-1400, 1600);
    for (let x = -1400; x <= 3000; x += 20) ctx.lineTo(x, groundY(x));
    ctx.lineTo(3000, 1600); ctx.closePath(); ctx.fill();
    // tree
    ctx.strokeStyle = rgb(hillCol); ctx.lineCap = 'round';
    for (const s of tree) { ctx.lineWidth = s[4]; ctx.beginPath(); ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); ctx.stroke(); }
    for (const g of graves) if (g.row === 0) drawGrave(g);
    // the believer on the crest (scenes 1-3)
    if (t < 46) {
      const bx = 1500, by = groundY(1500) + 2, bh = 165;
      const glowA = 0.25 + 0.5 * ss(9, 14, t) + 0.4 * HL;
      ctx.globalCompositeOperation = 'lighter';
      drawSprite(sprRim[0], bx, by, bh * 1.02, glowA * 0.55);
      ctx.globalCompositeOperation = 'source-over';
      drawFig(ctx, bx, by, bh, lerp(0.08, 0.22, ss(20, 26, t)), false, 'rgb(6,6,9)');
    }
    // ground sweep of light (end of scene 3 into scene 4)
    if (t > E.groundSweep - 0.2 && t < 62) {
      const xs = lerp(-470, 880, eio(E.groundSweep, E.groundSweep + 3.1, t));
      const fade = 1 - ss(48, 54, t);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (const [w, a] of [[2.2, 0.9], [8, 0.35], [26, 0.12]]) {
        ctx.beginPath(); for (let x = -470; x <= xs; x += 10) { const y = groundY(x) + 3; x === -470 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
        ctx.lineWidth = w; ctx.strokeStyle = `rgba(255,215,150,${a * fade})`; ctx.stroke();
      }
      if (t < E.groundSweep + 3.3) { const y = groundY(xs); const g = ctx.createRadialGradient(xs, y, 0, xs, y, 160); g.addColorStop(0, 'rgba(255,240,210,0.9)'); g.addColorStop(1, 'rgba(255,190,110,0)'); ctx.fillStyle = g; ctx.fillRect(xs - 160, y - 160, 320, 320); }
      // grave seams of light
      for (const g of graves) {
        const a = ss(g.ignite, g.ignite + 0.5, t) * (1 - 0.6 * ss(g.rise + 3, g.rise + 6, t));
        if (a <= 0) continue;
        const y = groundY(g.x) + (g.row ? -6 : 4), r = 70 * g.s;
        const gr = ctx.createRadialGradient(g.x, y, 0, g.x, y, r); gr.addColorStop(0, `rgba(255,236,190,${0.9 * a})`); gr.addColorStop(1, 'rgba(255,180,90,0)');
        ctx.fillStyle = gr; ctx.save(); ctx.translate(g.x, y); ctx.scale(1, 0.35); ctx.translate(-g.x, -y); ctx.fillRect(g.x - r, y - r, 2 * r, 2 * r); ctx.restore();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
    // ring flashes across the land
    if (ringG > 0.01) { ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = `rgba(255,200,130,${0.08 * clamp(ringG)})`; ctx.fillRect(0, 0, LW, LH); ctx.globalCompositeOperation = 'source-over'; }
  }

  function drawRisen(t, c) {
    if (t < E.riseStart - 0.5 || t > 64) return;
    ctx.globalCompositeOperation = 'lighter';
    const fog = 1 - ss(59.5, 62.5, t);
    for (const g of graves) {
      const dt = t - g.rise; if (dt < -0.2) continue;
      const k = g.k, h0 = 118 * g.s;
      const base = groundY(g.x) + (g.row ? -6 : 4);
      const riseY = dt > 2.1 ? 26 * Math.pow(dt - 2.1, 1.65) : 0;
      const wy = base - riseY, wx = g.x + Math.sin(dt * 0.6 + g.rd * 6) * 6 * ss(2, 4, dt);
      const p = toS(c, wx, wy, k), h = h0 * p[2];
      // particles gather from the grave into the risen form
      const N = 60;
      for (let i = 0; i < N; i++) {
        const pt = belPts[(i * 97 + Math.floor(g.rd * 5000)) % belPts.length];
        const st = (i / N) * 0.9, u = eio(st, st + 1.3, dt);
        const sx = p[0] + (hash(i + g.x) - 0.5) * 40 * p[2], sy = toS(c, wx, base, k)[1];
        const fx = p[0] + pt.ux * h * 1.1, fy = p[1] + pt.uy * h * 1.1;
        const x = lerp(sx, fx, u), y = lerp(sy, fy, u) - Math.sin(u * Math.PI) * 30 * p[2];
        drawDot(x, y, (2.2 + 1.5 * hash(i)) * p[2], (1 - ss(1.2, 2.4, dt)) * ss(st, st + 0.2, dt) * 0.9 * fog);
      }
      const a = ss(0.7, 2.0, dt) * fog;
      drawSprite(sprGlory[poseIdx(lerp(0.2, 0.62, ss(2, 4, dt) * (0.6 + 0.4 * g.pose)))], p[0], p[1], h, a);
      // light column beneath while lifting
      if (false) { const gr = ctx.createLinearGradient(0, p[1] - h * 0.3, 0, p[1] + 220 * p[2]); gr.addColorStop(0, `rgba(255,220,160,${0.22 * a})`); gr.addColorStop(1, 'rgba(255,200,120,0)'); ctx.fillStyle = gr; ctx.fillRect(p[0] - 10 * p[2], p[1] - h * 0.3, 20 * p[2], 220 * p[2] + h * 0.3); }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  function s5pos(f, t) {
    const sc = 300 / f.z;
    return [f.x + Math.sin(t * 0.35 + f.sway) * 12 / f.z, f.y + 160 - f.v * (t - 60), sc];
  }
  function s6pos(f, t) {
    const G = [960, 400];
    const th = f.th0 + 0.24 * (t - 74);
    const r = f.r0 * (1 - 0.58 * eio(74, 89.6, t));
    const depth = Math.sin(th);
    const sc = f.h0 * (0.5 + 0.5 * r / f.r0) * (0.78 + 0.22 * depth);
    return [G[0] + Math.cos(th) * r, G[1] + 120 + depth * r * 0.33 + (1 - r / f.r0) * -60, sc, depth];
  }
  function believerS56(t) {
    // believer during the ascent and the meeting in the air
    const a5 = [1250 + Math.sin(t * 0.4) * 10, lerp(1520, 900, eio(60.3, 66, t)) - 40 * ss(66, 74, t), 300];
    const b6 = [lerp(1250, 1110, eio(74, 89.6, t)), lerp(860, 650, eio(74, 89.6, t)), lerp(300, 150, eio(74, 89.6, t))];
    const w = eio(73.6, 76.8, t);
    return [lerp(a5[0], b6[0], w), lerp(a5[1], b6[1], w), lerp(a5[2], b6[2], w)];
  }
  function drawAscent(t) {
    if (t < 60 || t > 90.2) return;
    const w6 = eio(73.6, 76.8, t);
    const fogIn = ss(60.4, 63.2, t);
    const fade = 1 - ss(88.6, 89.8, t);
    // the Lord in the glory (scene 6)
    if (t > 74) {
      const a = ss(74.6, 77.4, t) * fade;
      ctx.globalCompositeOperation = 'lighter';
      drawSprite(sprLord, 960, 400 + 80, 175, a * 0.95);
      ctx.globalCompositeOperation = 'source-over';
    }
    const order = crowd.map((f, i) => i).sort((i, j) => crowd[j].z - crowd[i].z);
    ctx.globalCompositeOperation = 'lighter';
    for (const i of order) {
      const f = crowd[i];
      const p5 = s5pos(f, t), p6 = s6pos(f, t);
      const x = lerp(p5[0], p6[0], w6), y = lerp(p5[1], p6[1], w6), h = lerp(p5[2], p6[2], w6);
      const fogA = lerp(1, 0.32, (f.z - 0.9) / 3.3);
      const behind = p6[3] < 0 ? lerp(1, 0.55, -p6[3]) : 1;
      const a = fogIn * lerp(fogA, behind, w6) * fade;
      drawSprite(sprGlory[poseIdx(0.4 + 0.4 * f.a)], x, y, h, a);
    }
    ctx.globalCompositeOperation = 'source-over';
    // believer: still a dark silhouette rimmed with light (scene 5-6)
    const b = believerS56(t);
    const a = ss(60.3, 61.5, t) * (1 - ss(89.2, 89.9, t));
    if (a > 0) {
      ctx.globalCompositeOperation = 'lighter';
      drawSprite(sprRim[1], b[0], b[1], b[2] * 1.03, 0.9 * a);
      drawSprite(sprGlory[1], b[0], b[1], b[2], 0.25 * a * ss(74, 88, t));
      ctx.globalCompositeOperation = 'source-over';
      drawFigA(b[0], b[1], b[2], BEL_POSE, 'rgb(14,11,12)', a);
    }
  }

  // body transform for scene 7/8
  function bodyXform(t) {
    const push = eio(90, 102, t);
    const close = [960, 1330, lerp(1130, 1190, push)];
    const far = [700, 960, 170];
    const u = eio(102.6, 106.6, t);
    let bx = lerp(close[0], far[0], u), by = lerp(close[1], far[1], u), bh = lerp(close[2], far[2], u);
    if (t > 105) { const z = T.zoomA(t), G = [960, 690]; bx = (bx - G[0]) * z + G[0]; by = (by - G[1]) * z + G[1]; bh *= z; }
    return [bx, by, bh];
  }

  function drawTransformation(t) {
    if (t < 89.9 || t > 112) return;
    const [bx, by, bh] = bodyXform(t);
    const tau = freezeTau(Math.min(t, 105.9));
    // suspended motes: time slows to a stop
    if (t < 106) {
      ctx.globalCompositeOperation = 'lighter';
      const ma = (1 - ss(103, 105.5, t));
      for (const m of motes) {
        const x = ((m.x + m.vx * (tau - freezeTau(90)) * 6) % 1960 + 1960) % 1960 - 20;
        const y = ((m.y + m.vy * (tau - freezeTau(90)) * 6) % 1120 + 1120) % 1120 - 20;
        drawDot(x, y, m.s * 2.2, m.a * ma * 0.8);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    const silA = (1 - ss(E.change + 0.2, E.change + 2.0, t));
    // warm back-light / halo
    ctx.globalCompositeOperation = 'lighter';
    const haloA = lerp(0.35, 1, ss(E.change, E.glorified, t)) * (t < 106 ? 1 : 1);
    drawSprite(sprRim[1], bx, by, bh * 1.025, 0.7 * silA);
    drawSprite(sprGlory[1], bx, by, bh, haloA * ss(E.change + 0.3, E.glorified + 0.4, t));
    ctx.globalCompositeOperation = 'source-over';
    drawFigA(bx, by, bh, BEL_POSE, 'rgb(12,9,9)', silA);
    // glint at the eye: the inherited star
    const eye = [bx + 0.022 * bh, by - 0.925 * bh];
    const gA = Math.max((1 - ss(90.2, 91.6, t)) * ss(89.9, 90.1, t), ss(E.twinkle - 0.12, E.twinkle, t) * (1 - ss(E.twinkle + 0.15, E.twinkle + 1.4, t)));
    if (gA > 0.01) drawGlint(eye[0], eye[1], 1.0 * gA, 1.2);
    // radiant rays from the changed body
    const rayA = ss(E.glorified - 0.6, E.glorified + 0.4, t) * (1 - ss(102.4, 104.5, t));
    if (rayA > 0.01) {
      const cx = bx, cy = by - 0.6 * bh;
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 28; i++) {
        const ang = i / 28 * Math.PI * 2 + t * 0.05 + hash(i) * 0.2, len = 900 + hash(i + 3) * 700, wdt = 0.02 + 0.03 * hash(i + 7);
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, len); g.addColorStop(0, `rgba(255,236,190,${0.14 * rayA})`); g.addColorStop(1, 'rgba(255,200,120,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang - wdt) * len, cy + Math.sin(ang - wdt) * len); ctx.lineTo(cx + Math.cos(ang + wdt) * len, cy + Math.sin(ang + wdt) * len); ctx.closePath(); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    // the change: a wave of light rising through the body, particle by particle
    if (t > E.change - 0.1) {
      ctx.globalCompositeOperation = 'lighter';
      const endFade = 1 - ss(106, 108.5, t);
      for (const p of belPts) {
        const ti = E.change + (-p.uy) * 1.35;
        const on = ss(ti, ti + 0.45, t);
        if (on <= 0) continue;
        const sc = Math.sin(Math.PI * clamp((t - ti) / 1.3)) * p.amp * (bh / 1000);
        const shimmer = 0.75 + 0.25 * Math.sin(t * 3 + p.ph);
        let x = bx + p.ux * bh + Math.cos(p.ang) * sc, y = by + p.uy * bh + Math.sin(p.ang) * sc;
        let a = on * shimmer, r = p.sz * Math.max(0.6, bh / 1000) * 2.2;
        if (p.stream) {
          const u = eio(p.ts, p.ts + p.dur, t);
          if (u > 0) {
            const tx = p.tx, ty = 700 + p.ty, cx = x + p.cx, cy = y + p.cy;
            const iu = 1 - u;
            x = iu * iu * x + 2 * iu * u * cx + u * u * tx; y = iu * iu * y + 2 * iu * u * cy + u * u * ty;
            r = lerp(r, 2.4, u);
            a *= (1 - ss(105.4, 108.6, t)) * (1 + 0.6 * Math.sin(u * Math.PI));
          }
        } else a *= endFade;
        drawDot(x, y, r, a * (p.stream ? 0.9 : 0.85));
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    // glorified believer persists into scene 8
    if (t > 104) {
      ctx.globalCompositeOperation = 'lighter';
      drawSprite(sprGlory[1], bx, by, bh, ss(104, 106.5, t));
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function drawEternal(t) {
    if (t < 104.5) return;
    const z = T.zoomA(t), G = [960, 690];
    const zp = (x, y) => [(x - G[0]) * z + G[0], (y - G[1]) * z + G[1]];
    ctx.globalCompositeOperation = 'lighter';
    // the Lord in the light of the dawn
    { const p = zp(960, 702); drawSprite(sprLord, p[0], p[1], 150 * z, ss(105.2, 108.5, t) * 0.9); }
    for (const m of multitude) {
      const a = ss(m.t0, m.t0 + 2.2, t);
      const p = zp(m.x, m.y + Math.sin(t * 0.5 + m.ph) * 1.5);
      const h = (m.y - 690) * 0.55 * z + 4;
      drawSprite(sprGlory[poseIdx(0.3 + 0.5 * m.a)], p[0], p[1], h, a * 0.6);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawGlint(x, y, a, s) {
    ctx.globalCompositeOperation = 'lighter';
    const L = 520 * s;
    for (const [ang, len, w] of [[0, L, 2.4], [Math.PI / 2, L * 0.7, 2.4], [Math.PI / 4, L * 0.28, 1.4], [-Math.PI / 4, L * 0.28, 1.4]]) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
      const g = ctx.createLinearGradient(-len, 0, len, 0);
      g.addColorStop(0, 'rgba(255,220,170,0)'); g.addColorStop(0.5, `rgba(255,250,235,${a})`); g.addColorStop(1, 'rgba(255,220,170,0)');
      ctx.fillStyle = g; ctx.fillRect(-len, -w * s, 2 * len, 2 * w * s); ctx.restore();
    }
    const g = ctx.createRadialGradient(x, y, 0, x, y, 120 * s); g.addColorStop(0, `rgba(255,255,245,${a})`); g.addColorStop(0.2, `rgba(255,230,180,${0.45 * a})`); g.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = g; ctx.fillRect(x - 120 * s, y - 120 * s, 240 * s, 240 * s);
    ctx.globalCompositeOperation = 'source-over';
  }
  function anamorphic(x, y, a, len, col = '255,190,120') {
    if (a <= 0.005) return;
    ctx.globalCompositeOperation = 'lighter';
    ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.012);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, len); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g; ctx.fillRect(-len, -len, 2 * len, 2 * len); ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---------------------------------------------------------- typography
  const FONT_Q = 'italic 500 50px "Cormorant Garamond"';
  const FONT_R = '600 21px "Cinzel"';
  const FONT_T = '600 58px "Cinzel"';
  const layouts = new Map();
  function layoutLine(L) {
    if (layouts.has(L.id)) return layouts.get(L.id);
    const final = L.final;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = final ? FONT_T : FONT_Q; ctx.letterSpacing = final ? '6px' : '0px';
    const words = [];
    L.phrases.forEach((ph, pi) => ph.text.split(' ').forEach((w, wi, arr) => words.push({ w, pi, wi, n: arr.length })));
    const space = ctx.measureText(' ').width, maxW = final ? 1800 : 1480;
    const rows = [[]]; let rw = 0;
    for (const wd of words) { wd.width = ctx.measureText(wd.w).width; if (rw + wd.width > maxW && rows[rows.length - 1].length) { rows.push([]); rw = 0; } rows[rows.length - 1].push(wd); rw += wd.width + space; }
    ctx.restore();
    const lh = final ? 92 : 62;
    rows.forEach((row, ri) => { const tw = row.reduce((s, w) => s + w.width, 0) + space * (row.length - 1); let x = 960 - tw / 2; for (const wd of row) { wd.x = x; wd.row = ri; x += wd.width + space; } });
    const res = { words, rows: rows.length, lh };
    layouts.set(L.id, res); return res;
  }
  function drawScripture(t) {
    const lines = NR.lines;
    for (let li = 0; li < lines.length; li++) {
      const L = lines[li], next = lines[li + 1];
      const scene = TL.scenes[L.scene - 1];
      const tIn = L.start - 0.35;
      let tOut = L.final ? 1e9 : Math.min(L.end + 1.7, next ? next.start - 0.9 : 1e9, scene.end - 1.1);
      if (t < tIn - 0.1 || t > tOut + 0.9) continue;
      const out = L.final ? 1 : 1 - ss(tOut, tOut + 0.8, t);
      const lay = layoutLine(L);
      if (L.final) { drawFinal(t, L, lay); continue; }
      const baseY = 902 - (lay.rows - 1) * lay.lh;
      // soft shade for legibility
      const sh = ss(tIn, tIn + 0.6, t) * out;
      const g = ctx.createLinearGradient(0, baseY - 140, 0, 1080);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.55, `rgba(8,5,4,${0.38 * sh})`); g.addColorStop(1, `rgba(8,5,4,${0.55 * sh})`);
      ctx.fillStyle = g; ctx.fillRect(0, baseY - 140, LW, 1080 - baseY + 140);
      ctx.font = FONT_Q; ctx.letterSpacing = '0px'; ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 14 * S; ctx.shadowOffsetY = 2 * S;
      for (const wd of lay.words) {
        const ph = L.phrases[wd.pi];
        const wt = ph.start + (ph.end - ph.start) * (wd.wi / wd.n) * 0.85 - 0.12;
        const a = ss(wt, wt + 0.55, t) * out;
        if (a <= 0) continue;
        const rise = (1 - ss(wt, wt + 0.7, t)) * 10;
        ctx.fillStyle = `rgba(250,240,222,${a})`;
        ctx.fillText(wd.w, wd.x, baseY + wd.row * lay.lh + rise);
      }
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      // reference
      const ra = ss(L.start + 0.2, L.start + 1.1, t) * out;
      ctx.font = FONT_R; ctx.letterSpacing = '7px'; ctx.textAlign = 'center';
      ctx.fillStyle = `rgba(226,188,120,${ra})`;
      ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 10 * S;
      ctx.fillText(L.ref, 960 + 3.5, baseY + (lay.rows - 1) * lay.lh + 56);
      ctx.shadowBlur = 0; ctx.textAlign = 'left';
      // hairline ornament
      ctx.fillStyle = `rgba(226,188,120,${0.6 * ra})`;
      const ow = 90 * ss(L.start + 0.2, L.start + 1.4, t);
      ctx.fillRect(960 - 200 - ow, baseY + (lay.rows - 1) * lay.lh + 49, ow, 1); ctx.fillRect(960 + 200, baseY + (lay.rows - 1) * lay.lh + 49, ow, 1);
    }
  }
  function drawFinal(t, L, lay) {
    const ph = L.phrases[0];
    const baseY = 300;
    { const sh = ss(ph.start - 0.6, ph.start + 1.2, t); const g = ctx.createLinearGradient(0, 0, 0, 560); g.addColorStop(0, `rgba(20,10,8,${0.6 * sh})`); g.addColorStop(0.7, `rgba(20,10,8,${0.42 * sh})`); g.addColorStop(1, 'rgba(20,10,8,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, LW, 560); }
    ctx.font = FONT_T; ctx.letterSpacing = '6px'; ctx.textBaseline = 'alphabetic';
    const chars = ph.text.length; let ci = 0;
    for (const wd of lay.words) {
      const wt = ph.start + (ph.end - ph.start) * (ci / chars) - 0.15; ci += wd.w.length + 1;
      const a = ss(wt, wt + 0.9, t);
      if (a <= 0) continue;
      const y = baseY + wd.row * lay.lh;
      ctx.shadowColor = `rgba(255,190,100,${0.75 * a})`; ctx.shadowBlur = 34 * S;
      ctx.fillStyle = `rgba(255,246,228,${a})`; ctx.fillText(wd.w, wd.x, y + (1 - ss(wt, wt + 1.1, t)) * 12);
      ctx.shadowColor = 'rgba(40,20,10,0.55)'; ctx.shadowBlur = 8 * S;
      ctx.fillText(wd.w, wd.x, y + (1 - ss(wt, wt + 1.1, t)) * 12);
    }
    ctx.shadowBlur = 0;
    const ra = ss(ph.end - 0.2, ph.end + 1.0, t);
    const y = baseY + (lay.rows - 1) * lay.lh + 72;
    ctx.font = '600 28px "Cinzel"'; ctx.letterSpacing = '10px'; ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(40,20,10,0.6)'; ctx.shadowBlur = 10 * S;
    ctx.shadowColor = 'rgba(30,14,6,0.9)'; ctx.shadowBlur = 16 * S; ctx.fillStyle = `rgba(255,226,170,${ra})`; ctx.fillText(L.ref, 960 + 5, y); ctx.fillText(L.ref, 960 + 5, y);
    ctx.shadowBlur = 0; ctx.textAlign = 'left';
    const ow = 160 * ss(ph.end, ph.end + 1.6, t);
    ctx.fillStyle = `rgba(236,198,128,${0.7 * ra})`;
    ctx.fillRect(960 - 230 - ow, y - 9, ow, 1.2); ctx.fillRect(960 + 230, y - 9, ow, 1.2);
  }

  // ============================================================== FRAME
  function setUniforms(t, c, w) {
    gl.viewport(0, 0, glc.width, glc.height);
    u2('uRes', glc.width, glc.height); u1('uT', t);
    u1('uPitch', c.pitch); u1('uCamX', c.camX); u1('uZoom', c.zoom); u2('uZC', ZC[0], ZC[1]);
    const O = toS(c, O_WORLD[0], O_WORLD[1], 0.5);
    u2('uO', O[0], O[1]);
    const twk = 0.82 + 0.18 * Math.sin(t * 5.3) * Math.sin(t * 2.1 + 1);
    u1('uOpen', T.open(t)); u1('uSwirl', T.swirl(t)); u1('uRays', T.rays(t)); u1('uStar', T.star(t) * twk);
    u1('uHeaven', T.heaven(t)); u1('uNight', T.night(t));
    const rr = [-1, -1, -1, -1], ra = [0, 0, 0, 0];
    RINGS.forEach((r, i) => { const dt = t - r.t0; if (dt > 0 && dt < 9) { rr[i] = dt * r.speed * (1 + dt * 0.08); ra[i] = r.amp * ss(0, 0.08, dt) * Math.exp(-dt / 3.2); } });
    u4('uRingR', rr); u4('uRingA', ra); u2('uRingC', O[0], O[1]);
    u1('uWBelow', w.below); u1('uWInside', w.inside); u1('uWAbove', w.above); u1('uWVoid', w.void);
    u1('uAscent', ascent(t)); u1('uInBright', T.inBright(t));
    u1('uWall', t < E.cloudBreak ? 0 : t > 74.4 ? 1 : clamp((t - E.cloudBreak) / (74.4 - E.cloudBreak)));
    const s8 = t > 100;
    u2('uG', 960, s8 ? 690 : 400); u1('uHz', s8 ? 700 : 720); u1('uSea', s8 ? 0.02 : 0.22);
    u1('uGlory', T.glory(t)); u1('uGRays', T.gRays(t)); u1('uGlint', t < 100 ? T.glint(t) : 0); u1('uZoomA', T.zoomA(t));
    u1('uReveal', t < 103.0 ? 0 : t > 105.6 ? 1 : eio(103.0, 105.6, t)); u1('uRevealY', 700);
    u2('uVoidC', 960, 330); u1('uVoidGlow', ss(E.change, E.glorified, t));
    u1('uFlash', flash(t)); u1('uExposure', 1.0);
  }

  function renderTime(t) {
    const c = cam(t), w = weights(t);
    setUniforms(t, c, w);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(glc, 0, 0, W, H);
    ctx.setTransform(S, 0, 0, S, 0, 0);
    if (t < 62.5) drawLand(t, c);
    if (t > 29 && t < 48) drawRings(t, c);
    // the Lord descending in the opening (scene 2)
    if (t > E.lordAppears - 0.5 && t < 30) {
      const O = toS(c, O_WORLD[0], O_WORLD[1], 0.5);
      const d = eio(E.lordAppears, 28.2, t);
      const a = ss(E.lordAppears, E.lordAppears + 2.4, t) * (1 - ss(28.2, 29.5, t));
      ctx.globalCompositeOperation = 'lighter';
      drawSprite(sprLord, O[0], O[1] + lerp(10, 120, d), lerp(70, 150, d), a);
      ctx.globalCompositeOperation = 'source-over';
    }
    drawRisen(t, c);
    drawAscent(t);
    if (t > 89.9) drawTransformation(t);
    drawEternal(t);
    // lens streaks for the brightest sources
    { const O = toS(c, O_WORLD[0], O_WORLD[1], 0.5); anamorphic(O[0], O[1], 0.5 * T.star(t) + 0.25 * T.heaven(t) * (t < 45 ? 1 : 0) * ss(16, 22, t), 1400); }
    if (t > 74 && t < 90.2) anamorphic(960, 400, 0.3 + 0.6 * ss(86, 89.8, t), 1700);
    if (t > 104) anamorphic(960, 690, 0.35 * ss(104, 108, t), 1900);
    if (Math.abs(t - E.twinkle) < 1.5) { const [bx, by, bh] = bodyXform(t); anamorphic(bx + 0.022 * bh, by - 0.925 * bh, 0.7 * ss(E.twinkle - 0.1, E.twinkle, t) * (1 - ss(E.twinkle + 0.1, E.twinkle + 1.4, t)), 1800, '255,225,180'); }
    drawScripture(t);
    // finishing: vignette, grain, fade from black
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(vignette, 0, 0, W, H);
    const fr = Math.round(t * FPS), gr = rng(fr * 13 + 1);
    ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.085;
    const pat = ctx.createPattern(grain[fr % 3], 'repeat');
    ctx.save(); ctx.translate(-Math.floor(gr() * 512), -Math.floor(gr() * 512)); ctx.fillStyle = pat; ctx.fillRect(0, 0, W + 512, H + 512); ctx.restore();
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    const fb = 1 - ss(0.0, 2.4, t);
    if (fb > 0) { ctx.fillStyle = `rgba(0,0,0,${fb})`; ctx.fillRect(0, 0, W, H); }
  }

  const ready = Promise.all([
    document.fonts.load(FONT_Q), document.fonts.load(FONT_R), document.fonts.load(FONT_T), document.fonts.load('600 28px "Cinzel"'),
  ]);
  window.compositionReady = ready;
  window.renderFrame = async function (frame) { await ready; renderTime(frame / FPS); return true; };
  window.renderTime = async function (t) { await ready; renderTime(t); return true; };
  window.COMPOSITION = { W, H, FPS, DUR, NFRAMES, EVENTS: E };
  window.AUDIO_CUES = { events: E, graveRises: graves.map(g => g.rise).sort((x, y) => x - y), graveIgnites: graves.map(g => g.ignite).sort((x, y) => x - y), livingRise: living.map(l => l.t0).sort((x, y) => x - y), rings: RINGS };

  // interactive preview: ?t=12.3 for a still, ?play=1 to play
  ready.then(() => {
    if (Q.has('t')) renderTime(parseFloat(Q.get('t')));
    else if (Q.has('play')) { const t0 = performance.now() - parseFloat(Q.get('from') || '0') * 1000; const loop = () => { const t = ((performance.now() - t0) / 1000) % DUR; renderTime(t); document.getElementById('hud').textContent = t.toFixed(2); requestAnimationFrame(loop); }; loop(); }
  });
})();

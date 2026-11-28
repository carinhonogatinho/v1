(() => {
'use strict';
/* ====================== Constantes ====================== */
const IW = 864, IH = 1152;                 // tamanho das fotos
const CAT_C = [0.515, 0.52];               // centro do gato (uv)
const CAT_W = 0.46, CAT_H = 0.92;          // caixa do gato (uv)
const COATS = ['preto', 'rajado', 'branco', 'siames'];
const $ = (s) => document.querySelector(s);
const stage = $('#stage'), cv = $('#gl'), maoEl = $('#mao'), panel = $('#panel');
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;

/* ====================== WebGL ====================== */
const gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false })
        || cv.getContext('experimental-webgl');
if (!gl) { $('#nogl').style.display = 'grid'; return; }

const VS = `attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;
const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uA, uB, uFlow;
uniform vec2  uRes, uOff, uImg;     // px do dispositivo
uniform float uMix, uBelly, uTime, uPurr, uEyes, uBreath;
uniform vec2  uLean;
uniform float uSharp;

float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);
}
vec2 mirrorUV(vec2 u){ return 1. - abs(1. - mod(u, 2.)); }
float bodyMask(vec2 p){
  vec2 d = (p - vec2(.52,.56)) / vec2(.27,.40);
  float b = 1. - smoothstep(.55, 1., dot(d,d));
  vec2 h = (p - vec2(.45,.22)) / vec2(.17,.12);
  float hd = 1. - smoothstep(.55, 1., dot(h,h));
  return max(b, hd);
}

vec2 warp(vec2 p){
  float bm = bodyMask(p);
  // inclinação do corpo em direção à mão
  p -= uLean * bm;
  // respiração + tremidinha do ronronar
  float vib = sin(uTime*150.)*0.0006*uPurr*bm;
  p.y += vib;
  // ----- barriguinha: alarga o corpo na altura da barriga -----
  float v = uBelly;                                   // -1 .. 1
  float a = (v > 0. ? v*.30 : v*.20) + uBreath;
  float gy = exp(-pow((p.y-.58)/.17, 2.));
  float dx = p.x - .52;
  float fall = 1. - smoothstep(.22, .50, abs(dx));
  p.x = .52 + dx / (1. + a*gy*fall);
  // arredonda um pouco também na vertical
  vec2 c = vec2(.52,.58); vec2 d = (p-c)/vec2(.34,.27); float r2 = dot(d,d);
  float w = r2 < 1. ? (1.-r2)*(1.-r2) : 0.;
  float k = (v > 0. ? v*.20 : v*.12) + uBreath*.6;
  p = c + (p-c) * (1. - k*w);
  // ----- olhos fechando -----
  vec2 e1 = vec2(.417,.222), e2 = vec2(.499,.200);
  vec2 q1 = p-e1, q2 = p-e2;
  float w1 = exp(-(q1.x*q1.x/.0011 + q1.y*q1.y/.00018));
  float w2 = exp(-(q2.x*q2.x/.0011 + q2.y*q2.y/.00018));
  p.y += q1.y * w1 * uEyes * 1.1 + q2.y * w2 * uEyes * 1.1;
  return p;
}

void main(){
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = (fc - uOff) / uImg;
  vec2 p = warp(uv);

  // ----- pelo se mexendo sob a mão -----
  vec2 pc = clamp(p, 0., 1.);
  vec3 fl3 = texture2D(uFlow, pc).rgb;
  vec2 fl = (fl3.rg*2. - 1.);
  float m = length(fl);
  vec2 dir = fl / (m + 1e-4);
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 q = p * vec2(864., 1152.);
  float along = dot(q, dir), across = dot(q, perp);
  float s1 = vnoise(vec2(along*.045, across*.62));
  float s2 = vnoise(vec2(along*.11 + 17., across*1.7));
  float strand = s1*.65 + s2*.35;
  p -= dir * m * .03 + perp * (strand - .5) * m * .012;
  // "montinho" de pelo nas bordas do caminho da mão
  float e = .006;
  float gxm = length(texture2D(uFlow, clamp(p+vec2(e,0.),0.,1.)).rg*2.-1.) - length(texture2D(uFlow, clamp(p-vec2(e,0.),0.,1.)).rg*2.-1.);
  float gym = length(texture2D(uFlow, clamp(p+vec2(0.,e),0.,1.)).rg*2.-1.) - length(texture2D(uFlow, clamp(p-vec2(0.,e),0.,1.)).rg*2.-1.);
  float ridge = (-gxm*.6 - gym*.8);

  vec2 su = mirrorUV(p);
  vec3 col = texture2D(uA, su).rgb;
  if (uMix > .001) col = mix(col, texture2D(uB, su).rgb, uMix);
  if (uSharp > 0.) {
    vec2 px = vec2(1./864., 1./1152.) * 1.1;
    vec3 bl = (texture2D(uA, su+vec2(px.x,0.)).rgb + texture2D(uA, su-vec2(px.x,0.)).rgb
             + texture2D(uA, su+vec2(0.,px.y)).rgb + texture2D(uA, su-vec2(0.,px.y)).rgb) * .25;
    if (uMix > .001) {
      vec3 blB = (texture2D(uB, su+vec2(px.x,0.)).rgb + texture2D(uB, su-vec2(px.x,0.)).rgb
               + texture2D(uB, su+vec2(0.,px.y)).rgb + texture2D(uB, su-vec2(0.,px.y)).rgb) * .25;
      bl = mix(bl, blB, uMix);
    }
    col += (col - bl) * uSharp;
  }

  // brilho do pelo muda quando é penteado (como num gato de verdade)
  float lum = dot(col, vec3(.3,.59,.11));
  float sheen = (strand - .5) * .55 + dot(dir, vec2(.35,-.75)) * .16;
  col *= 1. + m * sheen * (.55 + .9*(1.-lum*.6));
  col *= 1. + ridge * .55;
  col += m * (strand - .5) * .03;

  // volume da barriga (luz suave)
  float bd = clamp(uBelly, -1., 1.);
  vec2 dd = (p - vec2(.52,.55)) / vec2(.30,.26);
  col *= 1. + .05 * max(bd,0.) * (1. - clamp(dot(dd,dd),0.,1.));

  // vinheta + grão
  vec2 vq = fc/uRes - .5;
  col *= 1. - .30 * pow(clamp(length(vq*vec2(1.,1.15))*1.25, 0., 1.5), 2.6);
  col += (hash(fc + uTime*61.) - .5) * .022;
  gl_FragColor = vec4(col, 1.);
}`;

function sh(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); }
  return s;
}
const prog = gl.createProgram();
gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); $('#nogl').style.display = 'grid'; return; }
gl.useProgram(prog);
const buf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, buf);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
const loc = gl.getAttribLocation(prog, 'p');
gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
const U = {};
['uA','uB','uFlow','uRes','uOff','uImg','uMix','uBelly','uTime','uPurr','uEyes','uBreath','uLean','uSharp'].forEach(n => U[n] = gl.getUniformLocation(prog, n));

function mkTex() {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
const coatTex = {};
let loaded = 0;
COATS.forEach((c) => {
  const t = mkTex(); coatTex[c] = t;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([200,190,175]));
  const im = new Image();
  im.onload = () => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im); loaded++; need = true; };
  im.src = 'img/' + c + '.jpg';
});

/* campo de movimento do pelo (CPU -> textura pequena) */
const GW = 108, GH = 144;
const fx = new Float32Array(GW * GH), fy = new Float32Array(GW * GH);
const fbytes = new Uint8Array(GW * GH * 3);
const flowTex = mkTex();
gl.bindTexture(gl.TEXTURE_2D, flowTex);
gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
for (let i = 0; i < GW*GH; i++) { fbytes[i*3] = 128; fbytes[i*3+1] = 128; fbytes[i*3+2] = 128; }
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, GW, GH, 0, gl.RGB, gl.UNSIGNED_BYTE, fbytes);
let flowEnergy = 0;

/* ====================== Estado ====================== */
const S = {
  coatA: 'rajado', coatB: 'rajado', mix: 0, trans: false,
  belly: 0, bellyTarget: 0,
  purr: 0, petting: 0, eyes: 0,
  lean: [0, 0],
  hand: { x: -999, y: -999, vis: false, over: false, tilt: 0, lastMove: 0 },
  speed: 0, dirx: 0, diry: 1, lastEv: 0,
  petted: false,
};
let need = true;

/* ====================== Layout ====================== */
let slow = 0, nF = 0, qLevel = 1;
const L = { W: 0, H: 0, s: 1, ox: 0, oy: 0, dpr: 1, handW: 120 };
function layout() {
  const vw = innerWidth, vh = innerHeight;
  const phone = vw / vh < 0.72;
  if (phone) {
    Object.assign(stage.style, { left: '0px', top: '0px', width: vw + 'px', height: vh + 'px' });
    stage.classList.remove('card');
    $('#bgblur').style.display = 'none';
  } else {
    const h = Math.max(380, vh - 28), w = Math.min(vw - 20, Math.round(h * 0.75));
    Object.assign(stage.style, { left: Math.round((vw - w) / 2) + 'px', top: Math.round((vh - h) / 2) + 'px', width: w + 'px', height: h + 'px' });
    stage.classList.add('card');
    $('#bgblur').style.display = 'block';
  }
  L.W = stage.clientWidth; L.H = stage.clientHeight;
  const ph = panel.offsetHeight;
  const topPad = 58, botPad = ph * 0.52 + 6;
  const availH = L.H - topPad - botPad;
  L.s = Math.max(Math.min(availH / (CAT_H * IH), (L.W * 0.96) / (CAT_W * IW)), L.W / IW);
  L.iw = L.s * IW; L.ih = L.s * IH;
  L.ox = L.W / 2 - CAT_C[0] * L.iw;
  L.oy = Math.min(0, topPad + availH / 2 - CAT_C[1] * L.ih);
  if (L.oy + L.ih < L.H - ph - 4) L.oy = L.H - ph - 4 - L.ih;
  let dpr = Math.min(devicePixelRatio || 1, 2);
  const maxPx = 2.6e6;
  if (L.W * L.H * dpr * dpr > maxPx) dpr = Math.sqrt(maxPx / (L.W * L.H));
  dpr = Math.max(0.9, dpr * qLevel); L.dpr = dpr;
  cv.width = Math.round(L.W * dpr); cv.height = Math.round(L.H * dpr);
  gl.viewport(0, 0, cv.width, cv.height);
  $('#hint').style.top = 'auto'; $('#hint').style.bottom = (ph + 22) + 'px';
  L.handW = clamp(CAT_W * L.iw * 0.40, 84, 170);
  maoEl.style.width = L.handW + 'px';
  need = true;
}
addEventListener('resize', layout);
addEventListener('orientationchange', () => setTimeout(layout, 120));

/* ====================== Coordenadas ====================== */
function toUV(x, y) { return [(x - L.ox) / L.iw, (y - L.oy) / L.ih]; }
function onCat(u, v) {
  const a = (u - .52) / .23, b = (v - .56) / .33;
  const c = (u - .45) / .15, d = (v - .22) / .105;
  return a*a + b*b < 1 || c*c + d*d < 1;
}

/* ====================== Carinho ====================== */
function stamp(u, v, dx, dy, mag) {
  const Rpx = L.handW * 0.55 / L.s;            // raio em px da foto
  const gx = u * GW, gy = v * GH;
  const rc = Math.ceil(Rpx / (IW / GW) * 1.7) + 1;
  const rr = Math.ceil(Rpx / (IH / GH) * 1.7) + 1;
  const i0 = Math.max(0, Math.floor(gx - rc)), i1 = Math.min(GW - 1, Math.ceil(gx + rc));
  const j0 = Math.max(0, Math.floor(gy - rr)), j1 = Math.min(GH - 1, Math.ceil(gy + rr));
  const tx = dx * mag, ty = dy * mag;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const ex = ((i + .5) / GW - u) * IW, ey = ((j + .5) / GH - v) * IH;
    const w = Math.exp(-(ex*ex + ey*ey) / (Rpx * Rpx) * 1.6) * 0.5;
    const k = j * GW + i;
    fx[k] += (tx - fx[k]) * w; fy[k] += (ty - fy[k]) * w;
  }
  flowEnergy = 1;
}

function onMove(x, y, now) {
  const H = S.hand;
  const [u, v] = toUV(x, y);
  const cat = onCat(u, v);
  const dt = Math.max(8, now - (H.t || now - 16));
  const px = H.x, py = H.y;
  const moved = H.vis && px > -900;
  let vx = 0, vy = 0, d = 0;
  if (moved) { vx = x - px; vy = y - py; d = Math.hypot(vx, vy); }
  H.x = x; H.y = y; H.vis = true; H.t = now; H.over = cat;
  if (moved && d > 0.2) {
    const inst = d / dt * 1000;
    S.speed = S.speed * 0.6 + inst * 0.4;
    const nx = vx / d, ny = vy / d;
    S.dirx = S.dirx * 0.6 + nx * 0.4; S.diry = S.diry * 0.6 + ny * 0.4;
    H.tilt = lerp(H.tilt, clamp(vx / dt * 18, -22, 22), 0.4);
    if (cat) {
      const mag = clamp(S.speed / 650, 0.18, 1);
      const dl = Math.hypot(S.dirx, S.diry) || 1;
      const steps = Math.max(1, Math.ceil(d / (L.handW * 0.18)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const [uu, vv] = toUV(px + vx * t, py + vy * t);
        if (onCat(uu, vv)) stamp(uu, vv, S.dirx / dl, S.diry / dl, mag);
      }
      S.lastPet = now;
      if (!S.petted) { S.petted = true; $('#hint').classList.add('hide'); }
    }
  }
  S.lastEv = now;
  need = true;
}

/* ====================== Entrada ====================== */
stage.addEventListener('pointermove', (e) => {
  if (e.target.closest && e.target.closest('.panel,.tbtns,#start')) { S.hand.vis = false; S.hand.over = false; S.hand.t = 0; S.hand.x = -999; Hap.stop(); return; }
  const now = performance.now();
  onMove(e.clientX - stage.getBoundingClientRect().left, e.clientY - stage.getBoundingClientRect().top, now);
  Hap.pulse(now);
}, { passive: false });
stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.panel,.tbtns,#start')) return;
  S.hand.x = -999; S.hand.t = 0;
  const r = stage.getBoundingClientRect();
  const now = performance.now();
  onMove(e.clientX - r.left, e.clientY - r.top, now);
  try { stage.setPointerCapture(e.pointerId); } catch (_) {}
  Snd.start();
  Hap.pulse(now);
});
function release(e) {
  if (e.pointerType === 'touch') { S.hand.t = 0; S.hand.x = -999; S.hand.vis = false; S.hand.over = false; }
  Hap.stop();
}
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', release);
stage.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { S.hand.vis = false; S.hand.x = -999; S.hand.over = false; Hap.stop(); } });
stage.addEventListener('contextmenu', (e) => e.preventDefault());
stage.addEventListener('touchmove', (e) => {
  if (e.target.closest && e.target.closest('.panel')) return;
  e.preventDefault();
  Hap.pulse(performance.now());   // mesmo gesto do toque; o estado já veio do pointermove
}, { passive: false });


/* vibração no carinho: só dispara de dentro de pointer/touch (ativação do usuário) */
const Hap = (() => {
  const has = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  let on = true, last = 0, buzzing = false;
  const go = (pat) => {
    if (!has) return false;
    try { return navigator.vibrate(pat) !== false; } catch (_) { return false; }
  };
  const stop = () => { if (!buzzing) return; buzzing = false; go(0); };
  return {
    ok: () => has,
    on: () => on,
    set(v) { on = !!v; if (!on) stop(); },
    stop,
    test() {                  // gesto do usuário: pulso único e nítido
      if (!on) return false;
      buzzing = true; last = performance.now();
      return go(200);
    },
    pulse(now) {              // chamar só de pointermove/touchmove/pointerdown
      if (!has || !on) return;
      const H = S.hand;
      const stroking = H.vis && H.over && S.speed > 25 && (now - S.lastEv < 350);
      if (!stroking) { stop(); return; }
      if (now - last < 180) return;                  // no máximo a cada ~180 ms (não cancela o pulso anterior)
      const I = Math.min(1, S.speed / 650);
      const pulse = Math.round(30 + 30 * I);         // 30–60 ms (motores Samsung ignoram pulsos curtos)
      const gap = Math.round(80 - 20 * I);
      last = now; buzzing = true;
      go([pulse, gap, pulse]);                       // ex. [40, 60, 40]
    },
  };
})();
if (!Hap.ok()) { const b = $('#btnVib'); if (b) b.style.display = 'none'; }

/* controles */
document.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => setCoat(b.dataset.coat)));
function setCoat(c) {
  if (!COATS.includes(c)) return;
  document.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.coat === c)));
  const shown = S.trans ? (S.mix > 0.5 ? S.coatB : S.coatA) : S.coatA;
  if (c === shown && !S.trans) return;
  S.coatA = shown; S.coatB = c; S.mix = 0; S.trans = c !== shown; need = true;
  Snd.blip();
}
const bellyEl = $('#belly');
function bellyFromSlider(sv) { sv = +sv; return sv >= 40 ? (sv - 40) / 60 : (sv - 40) / 40; }
bellyEl.addEventListener('input', () => { S.bellyTarget = bellyFromSlider(bellyEl.value); need = true; });
bellyEl.addEventListener('pointerdown', () => Snd.start());
$('#btnMusic').addEventListener('click', (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); Snd.start(); Snd.setMusic(on); });
$('#btnSfx').addEventListener('click', (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); Snd.start(); Snd.setSfx(on); });
$('#btnVib').addEventListener('click', (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); Hap.set(on); if (on) Hap.test(); });
$('#startBtn').addEventListener('click', () => { Snd.start(); $('#start').classList.add('gone'); });
$('#start').addEventListener('pointerdown', () => Snd.start());
function testVib(e) { e.preventDefault(); e.stopPropagation(); Snd.start(); Hap.set(true); const b = $('#btnVib'); if (b) b.setAttribute('aria-pressed', 'true'); Hap.test(); }
$('#testVib').addEventListener('click', testVib);
$('#testVib2').addEventListener('click', testVib);


/* ====================== Corações ====================== */
const heartsEl = $('#hearts'); let lastHeart = 0;
function heart(x, y) {
  const el = document.createElement('div'); el.className = 'heart';
  el.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.2 3 4.8 6.3 4.8c2 0 3.6 1.1 4.4 2.6.1.2.4.2.5 0 .8-1.5 2.4-2.6 4.4-2.6 3.3 0 5.4 3.4 3.9 6.9C19.5 16.4 12 21 12 21z"/></svg>';
  el.style.left = (x - 9) + 'px'; el.style.top = (y - 30) + 'px'; el.style.setProperty('--dx', ((Math.random() - .5) * 60) + 'px');
  el.style.transform = 'scale(' + (0.7 + Math.random() * .6) + ')';
  heartsEl.appendChild(el); setTimeout(() => el.remove(), 1700);
}

/* ====================== Loop ====================== */

let tPrev = performance.now(), T0 = tPrev;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - tPrev) / 1000); tPrev = now;
  const f = dt * 60;
  const H = S.hand;
  if (++nF > 30 && !document.hidden && !/noadapt/.test(location.search)) { slow += dt > 0.026 ? 1 : -0.2; if (slow < 0) slow = 0;
    if (slow > 45 && L.dpr > 1.0) { slow = 0; qLevel *= 0.8; layout(); } }

  // velocidade decai quando a mão para
  if (now - S.lastEv > 70) S.speed *= Math.pow(0.88, f);
  const catPetting = H.vis && H.over && now - S.lastEv < 350;
  const moving = catPetting && S.speed > 25;

  // presença da mão no gato (corpo/olhos)
  const presT = (H.vis && H.over) ? 1 : 0;
  S.petting += (presT - S.petting) * (1 - Math.pow(presT ? 0.93 : 0.97, f));
  // ronronar: segue a velocidade do carinho, mantém um pouco depois
  const I = clamp(S.speed / 650, 0, 1);
  const recent = (now - (S.lastPet || -1e9)) < 1100;
  let purrT = 0;
  if (H.vis && H.over && (moving || recent)) purrT = 0.22 + 0.78 * Math.pow(I, 0.75);
  else if (recent) purrT = 0.2;
  const up = purrT > S.purr;
  S.purr += (purrT - S.purr) * (1 - Math.pow(up ? 0.86 : 0.975, f));
  if (S.purr < 0.002) S.purr = 0;
  S.eyes += ((clamp(S.petting * 0.85 + S.purr * 0.3, 0, 1)) - S.eyes) * (1 - Math.pow(0.95, f));

  // lean
  const [hu, hv] = toUV(H.x, H.y);
  const tl = (H.vis && H.over) ? [(hu - CAT_C[0]) * 0.055, (hv - 0.55) * 0.035] : [0, 0];
  S.lean[0] += (tl[0] - S.lean[0]) * (1 - Math.pow(0.94, f));
  S.lean[1] += (tl[1] - S.lean[1]) * (1 - Math.pow(0.94, f));

  // barriga + troca de pelagem
  S.belly += (S.bellyTarget - S.belly) * (1 - Math.pow(0.85, f));
  if (S.trans) { S.mix += dt / 0.55; if (S.mix >= 1) { S.coatA = S.coatB; S.mix = 0; S.trans = false; } }
  const mixShown = S.mix;

  // decaimento do campo do pelo
  if (flowEnergy > 0) {
    const dec = S.hold ? 1 : Math.pow(0.955, f); let mx = 0;
    for (let i = 0; i < fx.length; i++) {
      let a = fx[i] * dec, b = fy[i] * dec;
      if (Math.abs(a) < 0.004) a = 0; if (Math.abs(b) < 0.004) b = 0;
      fx[i] = a; fy[i] = b;
      const m = Math.abs(a) + Math.abs(b); if (m > mx) mx = m;
      fbytes[i*3] = 128 + Math.round(a * 127); fbytes[i*3+1] = 128 + Math.round(b * 127); fbytes[i*3+2] = 128;
    }
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, flowTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GW, GH, gl.RGB, gl.UNSIGNED_BYTE, fbytes);
    if (mx === 0) flowEnergy = 0;
  }

  // áudio
  Snd.update(S.purr, I, moving, dt);

  // corações
  if (S.purr > 0.35 && now - lastHeart > 520 - S.purr * 260) { lastHeart = now; heart(H.x + (Math.random() - .5) * L.handW * .6, H.y - L.handW * .2); }

  // mão
  if (H.vis && H.x > -900) {
    const pressed = H.over ? 1 : 0;
    const sc = H.over ? 0.94 : 1.08;
    H.tilt *= Math.pow(0.9, f);
    const bob = H.over ? Math.sin(now / 90) * 1.2 * Math.min(1, S.speed / 300) : 0;
    maoEl.style.transform = `translate(${(H.x - L.handW * 0.5).toFixed(1)}px,${(H.y - L.handW * 1.24 + bob).toFixed(1)}px) rotate(${(H.tilt + (H.over ? 0 : -6)).toFixed(1)}deg) scale(${sc})`;
    maoEl.style.filter = H.over ? 'drop-shadow(0 4px 4px rgba(30,18,10,.45))' : 'drop-shadow(0 14px 10px rgba(30,18,10,.3))';
    maoEl.classList.add('show');
  } else maoEl.classList.remove('show');

  // desenha
  const t = (now - T0) / 1000;
  const breath = Math.sin(t * 1.9) * 0.010 * (1 + S.purr * 0.8);
  gl.useProgram(prog);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, coatTex[S.coatA]); gl.uniform1i(U.uA, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, coatTex[S.coatB]); gl.uniform1i(U.uB, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, flowTex); gl.uniform1i(U.uFlow, 2);
  gl.uniform2f(U.uRes, cv.width, cv.height);
  gl.uniform2f(U.uOff, L.ox * L.dpr, L.oy * L.dpr);
  gl.uniform2f(U.uImg, L.iw * L.dpr, L.ih * L.dpr);
  gl.uniform1f(U.uMix, mixShown);
  gl.uniform1f(U.uBelly, S.belly);
  gl.uniform1f(U.uTime, t % 100);
  gl.uniform1f(U.uPurr, S.purr);
  gl.uniform1f(U.uEyes, S.eyes);
  gl.uniform1f(U.uBreath, breath);
  gl.uniform2f(U.uLean, S.lean[0], S.lean[1]);
  gl.uniform1f(U.uSharp, 0.35);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/* ====================== Áudio (WebAudio, tudo sintetizado) ====================== */
const Snd = (() => {
  let ctx = null, master, musicG, sfxG, purrG, rubG, rubF, purrSrc, rubSrc;
  let musicOn = true, sfxOn = true, started = false, timer = null;
  let nextT = 0, step = 0, rev, delay;
  const BPM = 56, BEAT = 60 / BPM;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  function makePurr(sr) {
    const secs = 4, N = Math.floor(sr * secs), buf = ctx.createBuffer(1, N, sr), d = buf.getChannelData(0);
    const f0 = 25;                                    // batidas por segundo (≈ ronronar real)
    let l1 = 0, l2 = 0, s1 = 0, s2 = 0, pk = 0;
    const a1 = 1 - Math.exp(-2 * Math.PI * 800 / sr), a2 = 1 - Math.exp(-2 * Math.PI * 110 / sr);
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      const ph = (t * f0) % 1;
      const env = (1 - Math.exp(-ph * 70)) * Math.exp(-ph * 5.2);
      const breath = 0.62 + 0.38 * Math.sin(2 * Math.PI * t / 2 - 1.2);   // inspira/expira a cada ~2s
      const n = Math.random() * 2 - 1;
      l1 += (n - l1) * a1; l2 += (l1 - l2) * a1;          // passa-baixa
      s1 += (l2 - s1) * a2;                               // tira graves < 85Hz
      const noise = (l2 - s1) * 4.5;
      const tone = Math.sin(2 * Math.PI * 50 * t) * .06 + Math.sin(2 * Math.PI * 100 * t) * .22 + Math.sin(2 * Math.PI * 150 * t) * .2 + Math.sin(2 * Math.PI * 200 * t) * .14 + Math.sin(2 * Math.PI * 300 * t) * .06;
      d[i] = Math.tanh(1.7 * (noise * 1.1 + tone) * env * breath); pk = Math.max(pk, Math.abs(d[i]));
    }
    // costura do loop (fade curto)
    const F = Math.floor(sr * .01);
    for (let i = 0; i < F; i++) { const g = i / F; d[i] *= g; d[N - 1 - i] *= g; }
    for (let i = 0; i < N; i++) d[i] = d[i] / (pk || 1) * .9;
    return buf;
  }
  function makeRub(sr) {
    const N = sr * 2, buf = ctx.createBuffer(1, N, sr), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, pk = 0;                    // ruído rosa (Paul Kellet)
    for (let i = 0; i < N; i++) {
      const w = Math.random() * 2 - 1;
      b0 = .99765 * b0 + w * .0990460; b1 = .96300 * b1 + w * .2965164; b2 = .57000 * b2 + w * 1.0526913;
      d[i] = b0 + b1 + b2 + w * .1848; pk = Math.max(pk, Math.abs(d[i]));
    }
    const F = Math.floor(sr * .05);
    for (let i = 0; i < F; i++) { const g = i / F; d[i] = d[i] * g + d[N - F + i] * (1 - g) * 0; }
    for (let i = 0; i < N; i++) d[i] /= (pk || 1);
    return buf;
  }
  function makeIR(sr, secs, decay) {
    const N = Math.floor(sr * secs), buf = ctx.createBuffer(2, N, sr);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < N; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / N, decay); }
    return buf;
  }

  function init() {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC(); const sr = ctx.sampleRate;
    master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    master.connect(comp); comp.connect(ctx.destination);
    musicG = ctx.createGain(); musicG.gain.value = 0; musicG.connect(master);
    sfxG = ctx.createGain(); sfxG.gain.value = sfxOn ? 1 : 0; sfxG.connect(master);

    // ronronar
    purrSrc = ctx.createBufferSource(); purrSrc.buffer = makePurr(sr); purrSrc.loop = true;
    const pf = ctx.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 900; pf.Q.value = .5;
    const pf2 = ctx.createBiquadFilter(); pf2.type = 'peaking'; pf2.frequency.value = 180; pf2.gain.value = 4; pf2.Q.value = .8;
    purrG = ctx.createGain(); purrG.gain.value = 0;
    purrSrc.connect(pf); pf.connect(pf2); pf2.connect(purrG); purrG.connect(sfxG); purrSrc.start();

    // barulhinho da mão no pelo (suave)
    rubSrc = ctx.createBufferSource(); rubSrc.buffer = makeRub(sr); rubSrc.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 260;
    rubF = ctx.createBiquadFilter(); rubF.type = 'bandpass'; rubF.frequency.value = 1100; rubF.Q.value = .45;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; lp.Q.value = .3;
    rubG = ctx.createGain(); rubG.gain.value = 0;
    rubSrc.connect(hp); hp.connect(rubF); rubF.connect(lp); lp.connect(rubG); rubG.connect(sfxG); rubSrc.start();

    // música: reverb + eco
    rev = ctx.createConvolver(); rev.buffer = makeIR(sr, 3.2, 2.6);
    const revG = ctx.createGain(); revG.gain.value = .55; rev.connect(revG); revG.connect(musicG);
    delay = ctx.createDelay(2); delay.delayTime.value = BEAT * .75;
    const fb = ctx.createGain(); fb.gain.value = .33; const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 1800;
    delay.connect(dlp); dlp.connect(fb); fb.connect(delay); dlp.connect(rev); dlp.connect(musicG);
    return true;
  }

  const CH = [ [48,55,59,64,71], [45,55,60,64,67], [41,55,60,64,69], [43,55,59,62,64] ];   // Cmaj7, Am7, Fmaj7, G6/9
  const PENT = [72, 74, 76, 79, 81, 84, 88];
  let lastNote = 76;

  function pad(t, notes, dur) {
    notes.forEach((n, i) => {
      [-5, 5].forEach((det) => {
        const o = ctx.createOscillator(); o.type = i === 0 ? 'sine' : 'triangle'; o.frequency.value = mtof(n); o.detune.value = det;
        const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
        const peak = i === 0 ? .10 : .05; g.gain.linearRampToValueAtTime(peak, t + dur * .35); g.gain.linearRampToValueAtTime(peak * .8, t + dur * .7); g.gain.linearRampToValueAtTime(0, t + dur + 1.8);
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 780; f.Q.value = .4;
        o.connect(f); f.connect(g); g.connect(musicG); g.connect(rev);
        o.start(t); o.stop(t + dur + 2);
      });
    });
  }
  function pluck(t, midi, vel) {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(midi);
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = mtof(midi) * 2.003;
    const g = ctx.createGain(), g2 = ctx.createGain(); g2.gain.value = .18;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + .012); g.gain.exponentialRampToValueAtTime(.0008, t + 2.6);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(musicG); g.connect(delay); g.connect(rev);
    o.start(t); o2.start(t); o.stop(t + 2.8); o2.stop(t + 2.8);
  }
  function schedule() {
    if (!ctx) return;
    while (nextT < ctx.currentTime + 1.3) {
      const bar = Math.floor(step / 8), eighth = step % 8;       // 8 colcheias por compasso de 2 tempos... (4/4 em semínimas = 4 tempos)
      const chord = CH[Math.floor(bar / 2) % CH.length];
      if (step % 16 === 0) pad(nextT, chord.slice(1), BEAT * 8);
      if (step % 16 === 0) { // baixo
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(chord[0] - 12);
        const g = ctx.createGain(); g.gain.setValueAtTime(0, nextT); g.gain.linearRampToValueAtTime(.2, nextT + .8); g.gain.linearRampToValueAtTime(0, nextT + BEAT * 8);
        o.connect(g); g.connect(musicG); o.start(nextT); o.stop(nextT + BEAT * 8 + .1);
      }
      if (eighth % 2 === 0 || Math.random() < .25) {
        if (Math.random() < .46) {
          const tones = PENT.filter((n) => Math.abs(n - lastNote) <= 5 && n !== lastNote);
          const n = tones[Math.floor(Math.random() * tones.length)] || 76; lastNote = n;
          pluck(nextT + (Math.random() * .02), n, .075 + Math.random() * .04);
        }
      }
      nextT += BEAT / 2; step++;
    }
  }
  function start() {
    if (started) { if (ctx && ctx.state === 'suspended') ctx.resume(); return; }
    started = true;
    if (!init()) return;
    if (ctx.state === 'suspended') ctx.resume();
    nextT = ctx.currentTime + .15;
    schedule(); timer = setInterval(schedule, 250);
    musicG.gain.cancelScheduledValues(ctx.currentTime);
    musicG.gain.setValueAtTime(0, ctx.currentTime);
    musicG.gain.linearRampToValueAtTime(musicOn ? .8 : 0, ctx.currentTime + 3);
  }
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else ctx.resume(); });
  return {
    start,
    setMusic(on) { musicOn = on; if (ctx) { musicG.gain.cancelScheduledValues(ctx.currentTime); musicG.gain.setTargetAtTime(on ? .8 : 0, ctx.currentTime, .15); } },
    setSfx(on) { sfxOn = on; if (ctx) sfxG.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, .08); },
    debug() { if (!ctx) return null; const an = ctx.createAnalyser(); an.fftSize = 2048; master.connect(an); return { an, ctx, purr: purrSrc.buffer.getChannelData(0), rub: rubSrc.buffer.getChannelData(0), sr: ctx.sampleRate }; },
    blip() { if (!ctx || !sfxOn) return; const t = ctx.currentTime; const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(660, t); o.frequency.exponentialRampToValueAtTime(880, t + .08); const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.05, t + .01); g.gain.exponentialRampToValueAtTime(.0005, t + .22); o.connect(g); g.connect(sfxG); o.start(t); o.stop(t + .25); },
    update(purr, I, moving, dt) {
      if (!ctx) return; const t = ctx.currentTime;
      purrG.gain.setTargetAtTime(Math.pow(purr, 1.15) * 0.62, t, .06);
      const rub = moving ? Math.pow(I, 0.8) * 0.13 + 0.015 : 0;
      rubG.gain.setTargetAtTime(rub, t, .05);
      rubF.frequency.setTargetAtTime(750 + 1300 * I, t, .08);
    },
  };
})();

/* ====================== Início ====================== */
layout();
requestAnimationFrame(frame);
window.__gato = { S, setCoat, setBelly(v) { bellyEl.value = v; S.bellyTarget = bellyFromSlider(v); S.belly = S.bellyTarget; }, Snd, L };
})();

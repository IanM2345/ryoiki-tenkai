// The "Today" sky on the mood page, drawn with WebGL: each feeling she logs is a glossy liquid orb (its colour,
// sized by how strongly she felt it) floating in a slow nebula tinted by the day's moods. Orbs melt into each
// other when they touch. The mouse is the light: it lights the orbs as it moves, stirs them as it passes, can grab
// and throw one, and a click on empty sky sends out a ripple. No libraries; if WebGL isn't there, create() returns
// null and the page uses the plain canvas bubbles instead.

export interface SkyLog { id: string; name: string; color: string; intensity: number; note: string }
export interface SkyHit<T extends SkyLog> { log: T; x: number; y: number; r: number }

const MAX = 32;   // orbs drawn (the shader's arrays); more than this in a day is shown as the 32 latest

const VERT = `#version 300 es
in vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;        // drawing buffer, device px
uniform float uScale;     // device px per css px
uniform float uT;
uniform int uN;
uniform vec4 uB[${MAX}];  // orb: x, y, radius (css px), hover 0..1
uniform vec3 uC[${MAX}];  // orb colour
uniform vec3 uM;          // cursor blob: x, y, radius (0 when away)
uniform vec2 uMv;         // cursor speed (smoothed, css px per frame)
uniform vec2 uL;          // light position (follows the cursor)
uniform vec4 uR[4];       // ripples: x, y, age (s), strength
uniform vec3 uA1, uA2;    // nebula colours
uniform float uDark;      // 1 on dark themes, 0 on light ones

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0., a = .5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = m * p; a *= .5; }
  return v;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uScale;   // css px, y down
  vec2 size = uRes / uScale; float mn = min(size.x, size.y);

  // ripples bend space a little and leave a bright ring
  vec2 pf = p; float ring = 0.;
  for (int i = 0; i < 4; i++) {
    vec4 r = uR[i]; if (r.w <= 0.) continue;
    vec2 d = p - r.xy; float l = length(d) + .001;
    float k = exp(-pow((l - r.z * 380.) / 22., 2.)) * r.w * max(0., 1. - r.z / 1.6);
    pf += d / l * k * 9.; ring += k;
  }

  // ── nebula: warped noise tinted by the day's moods; the cursor swirls it ──
  vec2 q = pf / mn * 2.2;
  vec2 dm = p - uM.xy; float near = exp(-dot(dm, dm) / (mn * mn * .06));
  q -= uMv / mn * 6. * near;
  vec2 w = vec2(fbm(q + uT * .025), fbm(q + vec2(5.2, 1.3) - uT * .02));
  float n = fbm(q + 2.1 * w);
  vec3 neb = mix(uA1, uA2, smoothstep(.25, .75, w.x));
  float na = (.05 + .5 * n * n) * mix(.45, 1., uDark);
  vec3 bg = neb * na; float ba = na;
  // stars on dark themes, drifting a touch against the cursor
  if (uDark > .5) {
    vec2 sp = p + (uL - size * .5) * .015; vec2 cell = floor(sp / 34.), f = fract(sp / 34.) - .5;
    float h = hash(cell); vec2 off = vec2(hash(cell + 7.), hash(cell + 3.)) - .5;
    float st = smoothstep(.06, 0., length(f - off * .7)) * step(.72, h) * (.45 + .55 * sin(uT * (1. + h * 2.) + h * 40.));
    bg += vec3(st) * .8; ba += st * .8;
  }
  bg += vec3(ring) * .5 * mix(neb + .3, vec3(1.), .5); ba += ring * .35;

  // ── orbs: a metaball field, so touching orbs merge like liquid ──
  float F = 0., W = 0., R = 0., H = 0.; vec2 G = vec2(0.); vec3 C = vec3(0.);
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uN) break;
    vec4 b = uB[i]; vec2 d = pf - b.xy; float dd = dot(d, d) + 1., r2 = b.z * b.z;
    float f = r2 / dd; F += f; G += -2. * r2 * d / (dd * dd);
    float wt = f * f * f; C += uC[i] * wt; W += wt; R += b.z * wt; H += b.w * wt;
  }
  if (uM.z > .5) {   // the cursor is a small pearl that melts into orbs it touches
    vec2 d = pf - uM.xy; float dd = dot(d, d) + 1., r2 = uM.z * uM.z;
    float f = r2 / dd; F += f; G += -2. * r2 * d / (dd * dd);
    float wt = f * f * f; C += mix(vec3(1.), uA1, .25) * wt; W += wt; R += uM.z * wt;
  }
  vec3 col = bg; float a = ba;
  if (W > 0.) {
    C /= W; R /= W; H /= W;
    // soft coloured halo outside the surface
    float halo = smoothstep(.2, 1., F) * (.22 + .25 * H);
    col += C * halo; a += halo * .8;
    float edge = clamp((F - 1.) / (fwidth(F) + 1e-4) + .5, 0., 1.);
    if (edge > 0.) {
      // a sphere for a single orb (h = sqrt(1 - d²/r²)); blends smoothly where they merge
      float h = sqrt(clamp(1. - 1. / F, 0., 1.));
      vec2 gi = -G / (F * F);
      vec3 nrm = normalize(vec3(R * .5 * gi, max(h, .04)));
      vec3 L = normalize(vec3(uL - pf, 240.));
      float diff = clamp(dot(nrm, L), 0., 1.);
      float spec = pow(clamp(dot(reflect(-L, nrm), vec3(0., 0., 1.)), 0., 1.), 60.);
      float fres = pow(1. - nrm.z, 2.2);
      // marbled liquid inside, flowing slowly
      float sw = fbm(pf / max(R, 34.) * 1.4 + nrm.xy * 1.6 + vec2(uT * .12, -uT * .09));
      vec3 deep = C * C * .55, lit = mix(C, vec3(1.), .12);
      vec3 body = mix(deep, lit, clamp(.25 + .75 * diff, 0., 1.)) * (.75 + .5 * sw);
      vec3 irid = .5 + .5 * cos(6.2832 * (fres * 1.1 + sw * .6 + vec3(0., .33, .67)));
      vec3 c = body + irid * fres * .45 + C * fres * .35 + vec3(spec) * .85;
      c += C * H * .18;   // hovered orb glows
      col = mix(col, c, edge); a = mix(a, 1., edge);
    }
  }
  col += (hash(gl_FragCoord.xy + uT) - .5) / 255.;   // dither so gradients don't band
  a = clamp(a, 0., 1.);
  o = vec4(clamp(col, 0., 1.) * (a > 0. ? 1. : 0.), a);   // premultiplied
}`;

/** The shader program, or null if this GPU can't build it. */
function compile(gl: WebGL2RenderingContext): WebGLProgram | null {
  const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const p = gl.createProgram()!;
  gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p);
  return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
}

type RGB = [number, number, number];
function rgb(input: string | null | undefined, fallback: RGB): RGB {
  const c = (input ?? '').trim();
  const hex = c.match(/^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (hex) {
    let h = hex[1]; if (h.length <= 4) h = h.split('').map(ch => ch + ch).join('');
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
  }
  const fn = c.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  return fn ? [Number(fn[1]) / 255, Number(fn[2]) / 255, Number(fn[3]) / 255] : fallback;
}

interface Orb<T extends SkyLog> {
  log: T; x: number; y: number; vx: number; vy: number;
  base: number; r: number; grow: number; hov: number; phase: number; col: RGB;
}

export class MoodSky<T extends SkyLog> {
  private gl: WebGL2RenderingContext;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private labels: HTMLCanvasElement;
  private lc: CanvasRenderingContext2D | null;
  private orbs: Orb<T>[] = [];
  private w = 0; private h = 0; private scale = 1; private dpr = 1; private quality = 1;
  private raf: number | null = null; private last = 0; private t = Math.random() * 100; private slow = 0;
  private hoverId: string | null = null;
  // pointer
  private px = 0; private py = 0; private pvx = 0; private pvy = 0; private inside = false; private mouse = false;
  private blobX = 0; private blobY = 0; private blobR = 0; private mvx = 0; private mvy = 0;
  private lx = 0; private ly = 0;
  private down: { x: number; y: number; orb: Orb<T> | null; moved: boolean } | null = null;
  private ripples: { x: number; y: number; age: number; s: number }[] = [];
  // look
  private dark = 1; private fallback: RGB = [0.66, 0.33, 0.97]; private font = 'sans-serif'; private seen = true;
  private reduced: boolean;
  private ro: ResizeObserver; private io: IntersectionObserver; private mo: MutationObserver; private mq: MediaQueryList;

  /** Null when WebGL 2 isn't available (the page then falls back to the 2D bubbles). */
  static create<T extends SkyLog>(canvas: HTMLCanvasElement, host: HTMLElement): MoodSky<T> | null {
    const opts: WebGLContextAttributes = { premultipliedAlpha: true, alpha: true, antialias: false, powerPreference: 'low-power' };
    // try the shader on a spare canvas first: once a canvas has a WebGL context it can't give a 2D one to the fallback
    try {
      const probe = document.createElement('canvas').getContext('webgl2', opts);
      if (!probe || !compile(probe)) return null;
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      const gl = canvas.getContext('webgl2', opts);
      return gl ? new MoodSky<T>(gl, canvas, host) : null;
    } catch { return null; }
  }

  private constructor(gl: WebGL2RenderingContext, private canvas: HTMLCanvasElement, private host: HTMLElement) {
    this.gl = gl;
    this.build();
    // names are drawn on a 2D layer above (crisp text)
    this.labels = document.createElement('canvas');
    this.labels.setAttribute('aria-hidden', 'true');
    Object.assign(this.labels.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' });
    canvas.after(this.labels);
    this.lc = this.labels.getContext('2d');
    this.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = this.mq.matches;
    this.readLook();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
    this.io = new IntersectionObserver(es => { this.seen = es.some(e => e.isIntersecting); this.sync(); }); this.io.observe(host);
    this.mo = new MutationObserver(() => { this.readLook(); this.kick(); });
    this.mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-scheme', 'class'] });
    this.mq.addEventListener('change', this.onMotion);
    document.addEventListener('visibilitychange', this.sync);
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.lx = 0; this.ly = 0;
    this.resize();
  }

  destroy() {
    this.stop();
    this.ro.disconnect(); this.io.disconnect(); this.mo.disconnect();
    this.mq.removeEventListener('change', this.onMotion);
    document.removeEventListener('visibilitychange', this.sync);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.labels.remove();
    // (the context is left alive: React may start the sky again on this same canvas straight away)
    if (!this.gl.isContextLost()) { this.gl.clearColor(0, 0, 0, 0); this.gl.clear(this.gl.COLOR_BUFFER_BIT); }
  }

  setLogs(logs: T[]) {
    const prev = new Map(this.orbs.map(o => [o.log.id, o]));
    const list = logs.slice(0, MAX);
    this.orbs = list.map((log, i) => {
      // a just-saved entry replaces its temporary one: keep the same orb
      const old = prev.get(log.id) ?? this.orbs.find(o => o.log.id.startsWith('temp-') && o.log.name === log.name && o.log.note === log.note && !list.some(l => l.id === o.log.id));
      const col = rgb(log.color, this.fallback);
      if (old) { old.log = log; old.base = 24 + log.intensity * 9; old.col = col; return old; }
      const a = (i / Math.max(list.length, 1)) * Math.PI * 2 + Math.random() * 0.6;
      const fresh = prev.size > 0 || this.orbs.length > 0;   // logged just now: rise up from the bottom
      return {
        log, col,
        x: this.w / 2 + Math.cos(a) * (30 + Math.random() * Math.min(this.w, this.h) * 0.25),
        y: fresh ? this.h + 40 : this.h / 2 + Math.sin(a) * (20 + Math.random() * this.h * 0.2),
        vx: (Math.random() - 0.5) * 0.6, vy: fresh ? -6 : (Math.random() - 0.5) * 0.6,
        base: 24 + log.intensity * 9, r: 0, grow: this.reduced ? 1 : 0, hov: 0, phase: Math.random() * 6.28,
      };
    });
    this.fit();
    if (this.reduced) this.settle();
    this.kick();
  }

  setHover(id: string | null) { if (id !== this.hoverId) { this.hoverId = id; this.kick(); } }

  hitTest(x: number, y: number): SkyHit<T> | null {
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i], r = o.r * o.grow, dx = x - o.x, dy = y - o.y;
      if (dx * dx + dy * dy < r * r * 1.1) return { log: o.log, x: o.x, y: o.y, r };
    }
    return null;
  }

  // ── pointer (the page forwards its events, in css px relative to the sky) ──
  pointerMove(x: number, y: number, mouse: boolean) {
    if (!this.inside) { this.blobX = x; this.blobY = y; this.px = x; this.py = y; }
    this.pvx = x - this.px; this.pvy = y - this.py; this.px = x; this.py = y; this.inside = true; this.mouse = mouse;
    if (this.down && Math.hypot(x - this.down.x, y - this.down.y) > 6) this.down.moved = true;
    this.kick();
  }
  /** True when this grabbed an orb (the page hides its tooltip while dragging). */
  pointerDown(x: number, y: number, mouse: boolean): boolean {
    this.pointerMove(x, y, mouse); this.pvx = this.pvy = 0;
    const hit = this.hitTest(x, y);
    this.down = { x, y, orb: hit ? this.orbs.find(o => o.log.id === hit.log.id) ?? null : null, moved: false };
    return !!this.down.orb;
  }
  /** True if this was a drag (not a tap or click). */
  pointerUp(x: number, y: number): boolean {
    const d = this.down; this.down = null;
    if (!d) return false;
    if (d.orb && d.moved) {   // throw it
      const sp = Math.hypot(this.mvx, this.mvy), k = sp > 30 ? 30 / sp : 1;
      d.orb.vx = this.mvx * k * 0.9; d.orb.vy = this.mvy * k * 0.9;
    } else if (!d.orb && !d.moved) this.ripple(x, y);
    this.kick();
    return d.moved;
  }
  pointerLeave() { this.inside = false; if (this.down && !this.down.orb) this.down = null; this.kick(); }

  // ── internals ──
  private onMotion = () => { this.reduced = this.mq.matches; if (this.reduced) { this.orbs.forEach(o => { o.grow = 1; }); this.settle(); } this.kick(); };
  private onLost = (e: Event) => { e.preventDefault(); this.stop(); };
  private onRestored = () => { this.build(); this.resize(); this.kick(); };

  private build() {
    const gl = this.gl, p = compile(gl);
    if (!p) return;
    gl.useProgram(p);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['uRes', 'uScale', 'uT', 'uN', 'uB', 'uC', 'uM', 'uMv', 'uL', 'uR', 'uA1', 'uA2', 'uDark']) this.u[n] = gl.getUniformLocation(p, n);
  }

  private readLook() {
    const cs = getComputedStyle(this.host);
    this.font = cs.fontFamily || this.font;
    this.fallback = rgb(cs.getPropertyValue('--bubble-fallback'), this.fallback);
    // dark or light theme, from the page background
    const bg = rgb(getComputedStyle(document.body).backgroundColor, [0.08, 0.06, 0.12]);
    this.dark = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2] < 0.45 ? 1 : 0;
  }

  private resize() {
    const r = this.host.getBoundingClientRect();
    const w = Math.max(0, Math.round(r.width)), h = Math.max(0, Math.round(r.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const sx = this.w ? w / this.w : 1, sy = this.h ? h / this.h : 1;
    if (!this.w) { this.lx = w * 0.3; this.ly = h * 0.15; }
    this.w = w; this.h = h; this.dpr = dpr;
    this.orbs.forEach(o => { o.x *= sx; o.y *= sy; });
    this.applyScale();
    this.labels.width = Math.round(w * dpr); this.labels.height = Math.round(h * dpr);
    this.fit();
    if (this.reduced) this.settle();
    this.kick();
  }
  /** Shader resolution: a little under the screen's on big or slow displays (the look is soft anyway). */
  private applyScale() {
    const big = this.w * this.h > 500_000 ? 0.85 : 1;
    this.scale = Math.max(0.6, Math.min(this.dpr, 1.5) * big * this.quality);
    this.canvas.width = Math.max(1, Math.round(this.w * this.scale)); this.canvas.height = Math.max(1, Math.round(this.h * this.scale));
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Smaller orbs when there are many, or the sky is small. */
  private fit() {
    if (!this.w || !this.h) return;
    const area = this.orbs.reduce((s, o) => s + Math.PI * o.base * o.base, 0);
    const k = area ? Math.min(1.15, Math.sqrt((this.w * this.h * 0.24) / area)) : 1;
    const small = Math.min(1, Math.min(this.w, this.h) / 300);
    this.orbs.forEach(o => { o.r = Math.max(14, o.base * k * small); this.clamp(o); });
  }

  private clamp(o: Orb<T>) {
    const r = o.r * 0.9;
    if (o.x < r) { o.x = r; o.vx = Math.abs(o.vx) * 0.7; }
    if (o.x > this.w - r) { o.x = this.w - r; o.vx = -Math.abs(o.vx) * 0.7; }
    if (o.y < r) { o.y = r; o.vy = Math.abs(o.vy) * 0.7; }
    if (o.y > this.h - r && o.grow >= 1) { o.y = this.h - r; o.vy = -Math.abs(o.vy) * 0.7; }
  }

  private separate(k: number) {
    const b = this.orbs;
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
      const a = b[i], c = b[j], dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy) || 0.001;
      const min = (a.r + c.r) * 1.04;   // they just touch, so they melt together at the edges (and fully when thrown together)
      if (d < min) { const p = (min - d) * k, nx = dx / d, ny = dy / d; a.vx -= nx * p; a.vy -= ny * p; c.vx += nx * p; c.vy += ny * p; }
    }
  }

  private settle() {
    for (let s = 0; s < 240; s++) {
      this.separate(0.08);
      this.orbs.forEach(o => { o.x += o.vx; o.y += o.vy; o.vx *= 0.6; o.vy *= 0.6; this.clamp(o); });
    }
    this.orbs.forEach(o => { o.vx = 0; o.vy = 0; if (o.y > this.h) o.y = this.h / 2; });
  }

  private ripple(x: number, y: number) {
    this.ripples.push({ x, y, age: 0, s: 1 }); if (this.ripples.length > 4) this.ripples.shift();
    for (const o of this.orbs) {   // push the orbs away from it
      const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy) || 1, k = 7 * Math.exp(-d / 180);
      o.vx += dx / d * k; o.vy += dy / d * k;
    }
  }

  private step(dt: number) {
    const f = Math.min(dt * 60, 3);   // in 60fps frames
    // the cursor: its speed (smoothed), the light that follows it, the little pearl
    this.mvx += (this.pvx - this.mvx) * 0.3; this.mvy += (this.pvy - this.mvy) * 0.3; this.pvx *= 0.5; this.pvy *= 0.5;
    const showBlob = this.inside && this.mouse && !(this.down?.orb);
    this.blobR += ((showBlob ? 13 : 0) - this.blobR) * 0.15 * f;
    this.blobX += (this.px - this.blobX) * 0.3 * f; this.blobY += (this.py - this.blobY) * 0.3 * f;
    const tx = this.inside ? this.px : this.w * 0.3, ty = this.inside ? this.py : this.h * 0.15;
    this.lx += (tx - this.lx) * 0.12 * f; this.ly += (ty - this.ly) * 0.12 * f;
    this.ripples.forEach(r => { r.age += dt; }); this.ripples = this.ripples.filter(r => r.age < 1.6);

    if (!this.reduced) this.separate(0.02 * f);
    const grab = this.down?.moved ? this.down.orb : null;
    for (const o of this.orbs) {
      if (o.grow < 1) o.grow = Math.min(1, o.grow + 0.025 * f);
      o.hov += ((this.hoverId === o.log.id || grab === o ? 1 : 0) - o.hov) * 0.15 * f;
      if (o === grab) {   // follows the pointer on a spring
        o.vx = (this.px - o.x) * 0.35; o.vy = (this.py - o.y) * 0.35;
      } else if (!this.reduced) {
        o.phase += 0.006 * f;
        o.vy += Math.sin(o.phase * 0.5) * 0.004 * f; o.vx += Math.cos(o.phase * 0.4) * 0.003 * f;
        o.vx += (this.w / 2 - o.x) * 0.00003 * f; o.vy += (this.h / 2 - o.y) * 0.00003 * f;   // drift back toward the middle
        if (this.inside && !this.down) {   // stirred by the cursor passing through
          const d = Math.hypot(o.x - this.px, o.y - this.py), near = Math.max(0, 1 - d / (o.r + 70));
          o.vx += this.mvx * 0.05 * near * f; o.vy += this.mvy * 0.05 * near * f;
        }
        const damp = Math.pow(0.975, f); o.vx *= damp; o.vy *= damp;
      } else { o.vx *= 0.5; o.vy *= 0.5; }
      o.x += o.vx * f; o.y += o.vy * f;
      this.clamp(o);
    }
  }

  private tick = (now: number) => {
    this.raf = null;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60; this.last = now;
    if (!this.reduced) this.t += dt;
    this.step(dt);
    this.draw(); this.watchSpeed(dt);
    this.sync();
  };
  /** If frames are slow, draw the shader at a lower resolution. */
  private watchSpeed(dt: number) {
    this.slow = dt > 1 / 40 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 45 && this.quality > 0.6) { this.quality -= 0.15; this.slow = 0; this.applyScale(); }
  }

  private busy() {
    return !!this.down || this.ripples.length > 0 || Math.abs(this.blobR - (this.inside && this.mouse ? 13 : 0)) > 0.3
      || this.orbs.some(o => o.grow < 1 || Math.abs(o.hov - (this.hoverId === o.log.id ? 1 : 0)) > 0.01 || Math.abs(o.vx) + Math.abs(o.vy) > 0.05);
  }
  private sync = () => {
    const on = this.w > 0 && this.seen && !document.hidden && (!this.reduced || this.busy());
    if (on) { if (this.raf === null) { this.last = 0; this.raf = requestAnimationFrame(this.tick); } }
    else this.stop();
  };
  private stop() { if (this.raf !== null) cancelAnimationFrame(this.raf); this.raf = null; }
  /** Something changed: animate, or (reduced motion, nothing moving) just redraw once. */
  private kick() { this.sync(); if (this.raf === null) this.draw(); }

  private draw() {
    const gl = this.gl; if (!this.w || !this.h || gl.isContextLost()) return;
    const n = this.orbs.length, B = new Float32Array(MAX * 4), C = new Float32Array(MAX * 3);
    // the nebula takes the two strongest moods of the day (or the theme's accent)
    const ranked = [...this.orbs].sort((a, b) => b.log.intensity - a.log.intensity);
    const a1 = ranked[0]?.col ?? this.fallback, a2 = ranked[1]?.col ?? ranked[0]?.col ?? [0.98, 0.6, 0.25];
    this.orbs.forEach((o, i) => {
      const ease = 1 - Math.pow(1 - o.grow, 3), wob = this.reduced ? 1 : 1 + 0.035 * Math.sin(o.phase * 3);
      B.set([o.x, o.y, o.r * ease * wob * (1 + o.hov * 0.08), o.hov], i * 4); C.set(o.col, i * 3);
    });
    const R = new Float32Array(16); this.ripples.forEach((r, i) => R.set([r.x, r.y, r.age, r.s], i * 4));
    const u = this.u;
    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height); gl.uniform1f(u.uScale, this.scale);
    gl.uniform1f(u.uT, this.t); gl.uniform1i(u.uN, n);
    gl.uniform4fv(u.uB, B); gl.uniform3fv(u.uC, C);
    gl.uniform3f(u.uM, this.blobX, this.blobY, this.blobR); gl.uniform2f(u.uMv, this.mvx, this.mvy);
    gl.uniform2f(u.uL, this.lx, this.ly); gl.uniform4fv(u.uR, R);
    gl.uniform3f(u.uA1, a1[0], a1[1], a1[2]); gl.uniform3f(u.uA2, a2[0], a2[1], a2[2]); gl.uniform1f(u.uDark, this.dark);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.drawLabels();
  }

  private drawLabels() {
    const c = this.lc; if (!c) return;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.clearRect(0, 0, this.w, this.h);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const o of this.orbs) {
      const r = o.r * (1 - Math.pow(1 - o.grow, 3)) * (1 + o.hov * 0.08); if (r < 16) continue;
      const fs = Math.max(11, Math.min(20, r * 0.3)), note = !!o.log.note && r > 34;
      c.globalAlpha = Math.min(1, o.grow * 1.5);
      c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 6;
      c.font = `700 ${fs}px ${this.font}`; c.fillStyle = 'rgba(255,255,255,0.96)';
      c.fillText(o.log.name, o.x, o.y + (note ? -fs * 0.35 : 0), r * 1.7);
      if (note) {
        c.font = `${Math.max(9, fs * 0.62)}px ${this.font}`; c.fillStyle = 'rgba(255,255,255,0.7)';
        c.fillText(o.log.note.length > 16 ? `${o.log.note.slice(0, 14)}…` : o.log.note, o.x, o.y + fs * 0.72, r * 1.6);
      }
    }
    c.globalAlpha = 1; c.shadowBlur = 0;
  }
}

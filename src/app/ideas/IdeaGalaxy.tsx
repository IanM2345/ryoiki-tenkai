'use client';
// The Idea Galaxy above the Ideas board: a 3D galaxy of glowing particles (WebGL 2). Each stage has a spiral arm
// and each idea is a star cluster on its stage's arm; finished ideas sit in the bright core. Priority makes a
// cluster bigger and brighter, and its colours come from its tags. Drag to orbit, scroll to zoom, the cursor
// pulls stars into a swirl, and pressing and holding still makes a black hole (let go for a shockwave).
// Clicking a cluster flies the camera to it and opens its card; moving the idea on sends the cluster across to
// the next arm, and a newly saved idea forms as a new star out of streaming dust.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Pencil, X, RotateCcw } from 'lucide-react';
import type { DbIdea } from '@/lib/db';
import { BLOOM_COL } from './IdeaBloom';
import s from './ideas.module.css';

type Stage = DbIdea['status'];
const ORDER: Stage[] = ['thinking', 'planning', 'doing', 'done'];
const LABEL: Record<Stage, string> = { thinking: 'Thinking', planning: 'Planning', doing: 'Doing', done: 'Done' };
const C3 = Object.fromEntries(ORDER.map(st => { const n = parseInt(BLOOM_COL[st].slice(1), 16); return [st, [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]]; })) as Record<Stage, number[]>;
const PRIO: Record<DbIdea['priority'], number> = { high: 1, medium: 0.75, low: 0.55 };
const ARM0: Record<Stage, number> = { thinking: 0, planning: Math.PI / 2, doing: Math.PI, done: Math.PI * 1.5 };
const SPAN: Record<Stage, [number, number]> = { thinking: [0.62, 1], planning: [0.45, 0.85], doing: [0.3, 0.7], done: [0.05, 0.22] };
const WIND = 2.4, G = 100;
const tagHue = (t: string) => { let h = 2166136261; for (const c of t.toLowerCase()) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) % 360; };
const hue2rgb = (h: number) => { const f = (n: number) => { const k = (n + h / 30) % 12; return 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)]; };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function mul(a: ArrayLike<number>, b: ArrayLike<number>) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let x = 0; for (let k = 0; k < 4; k++) x += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = x; } return o; }

const VS = `#version 300 es
in vec3 aPos; in vec4 aCol; in float aSize;
uniform mat4 uVP; uniform float uPx;
out vec4 vCol;
void main() {
  vec4 p = uVP * vec4(aPos, 1.);
  gl_Position = p;
  float sz = aSize * uPx / max(p.w, .1);
  gl_PointSize = clamp(sz, 1., 90.);
  vCol = aCol * clamp(sz, .25, 1.);
}`;
const FS = `#version 300 es
precision mediump float; in vec4 vCol; out vec4 o;
void main() {
  vec2 d = gl_PointCoord - .5; float r = dot(d, d) * 4.;
  float a = (exp(-r * 5.) + .25 * exp(-r * 1.2)) * max(0., 1. - r);
  o = vec4(vCol.rgb * vCol.a * a, 1.);
}`;

interface Cluster { idea: DbIdea; slot: number; r: number; a: number; tr: number; ta: number; hov: number; sel: number; born: number; x: number; y: number; z: number; sx: number; sy: number; sw: number; vis: boolean }

/** Seeded random numbers, so the galaxy has the same shape every visit. */
function rng(seed: number) { let x = seed; return () => { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; }; }

class Galaxy {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram; private bufs: WebGLBuffer[] = []; private vao: WebGLVertexArrayObject | null;
  private u: { vp: WebGLUniformLocation | null; px: WebGLUniformLocation | null };
  private oc: CanvasRenderingContext2D | null;
  private N: number; private NSKY: number; private galStart: number; private clStart: number; private coreStart: number; private PER: number; private MAXC: number;
  private pos: Float32Array; private col: Float32Array; private size: Float32Array; private disp: Float32Array; private vel: Float32Array; private par: Float32Array; private base: Float32Array;
  private kind: Uint8Array; private owner: Int16Array;
  private clusters = new Map<string, Cluster>(); private bySlot: (Cluster | null)[]; private known = new Set<string>(); private first = true;
  private match: Set<string> | null = null;
  private rand = rng(7);
  private cam = { yaw: 0.6, pitch: 0.75, dist: 260, tx: 0, ty: 0, tz: 0, gyaw: 0.6, gpitch: 0.75, gdist: 260, gtx: 0, gty: 0, gtz: 0 };
  private follow: Cluster | null = null;
  private VP: Float32Array = new Float32Array(16); private eye: V3 = [0, 0, 0]; private basis = { f: [0, 0, 1] as V3, r: [1, 0, 0] as V3, u: [0, 1, 0] as V3, t: 0.48, asp: 1 };
  private M = { x: 0, y: 0, in: false, down: false, sx: 0, sy: 0, moved: false, t0: 0, wx: 0, wz: 0, has: false, hole: 0 };
  private hover: Cluster | null = null; private selected: Cluster | null = null; private shock: { x: number; z: number; t: number } | null = null;
  private w = 0; private h = 0; private dpr = 1; private T = 0; private spin = 0; private last = 0;
  private raf: number | null = null; private seen = true; private reduced: boolean; private font = 'sans-serif';
  private ro: ResizeObserver; private io: IntersectionObserver;

  static create(...a: ConstructorParameters<typeof Galaxy>) {
    try { return new Galaxy(...a); } catch { return null; }
  }

  constructor(private host: HTMLElement, private canvas: HTMLCanvasElement, private ov: HTMLCanvasElement, private tip: HTMLElement, private onSelect: (id: string | null) => void) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    const sh = (t: number, src: string) => { const x = gl.createShader(t)!; gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error('shader'); return x; };
    const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link');
    this.prog = p; gl.useProgram(p);
    this.u = { vp: gl.getUniformLocation(p, 'uVP'), px: gl.getUniformLocation(p, 'uPx') };
    this.oc = ov.getContext('2d');
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.font = getComputedStyle(host).fontFamily || this.font;

    // particle budget: smaller screens get fewer
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    const NNEB = 260, NBG = small ? 9000 : 20000; this.NSKY = 1400; this.PER = small ? 60 : 120; this.MAXC = 150;
    this.galStart = this.NSKY; this.clStart = this.galStart + NBG; this.coreStart = this.clStart + this.MAXC * this.PER; this.N = this.coreStart + this.MAXC;
    const N = this.N;
    this.pos = new Float32Array(N * 3); this.col = new Float32Array(N * 4); this.size = new Float32Array(N);
    this.disp = new Float32Array(N * 3); this.vel = new Float32Array(N * 3); this.par = new Float32Array(N * 6); this.base = new Float32Array(N * 3);
    this.kind = new Uint8Array(N); this.owner = new Int16Array(N).fill(-1); this.bySlot = new Array(this.MAXC).fill(null);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    const mk = (name: string, bytes: number, n: number) => { const b = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW); const l = gl.getAttribLocation(p, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); this.bufs.push(b); };
    mk('aPos', this.pos.byteLength, 3); mk('aCol', this.col.byteLength, 4); mk('aSize', this.size.byteLength, 1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
    this.seed(NNEB);

    canvas.addEventListener('pointerdown', this.onDown); canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp); canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('pointerleave', this.onLeave); canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
    this.io = new IntersectionObserver(es => { this.seen = es.some(e => e.isIntersecting); this.sync(); }); this.io.observe(host);
    document.addEventListener('visibilitychange', this.sync);
    this.resize();
  }

  destroy() {
    if (this.raf !== null) cancelAnimationFrame(this.raf); this.raf = null;
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown); c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp); c.removeEventListener('pointercancel', this.onUp);
    c.removeEventListener('pointerleave', this.onLeave); c.removeEventListener('wheel', this.onWheel);
    this.ro.disconnect(); this.io.disconnect(); document.removeEventListener('visibilitychange', this.sync);
    // free the GPU objects but leave the context alive (React may start again on this same canvas)
    const gl = this.gl; if (!gl.isContextLost()) { this.bufs.forEach(b => gl.deleteBuffer(b)); gl.deleteVertexArray(this.vao); gl.deleteProgram(this.prog); }
  }

  setIdeas(ideas: DbIdea[], match: Set<string> | null) {
    this.match = match;
    const ids = new Set(ideas.map(i => i.id));
    for (const [id, c] of this.clusters) if (!ids.has(id)) { this.bySlot[c.slot] = null; this.clusters.delete(id); if (this.selected === c) this.select(null); if (this.hover === c) this.hover = null; }
    // the newest ideas get a place first if there are more than the galaxy can hold
    const list = [...ideas].sort((a, b) => b.created_at.localeCompare(a.created_at));
    for (const idea of list) {
      const c = this.clusters.get(idea.id);
      if (c) { c.idea = idea; continue; }
      const slot = this.bySlot.indexOf(null); if (slot < 0) break;
      this.addCluster(idea, slot, !this.first && !this.known.has(idea.id));
    }
    ideas.forEach(i => this.known.add(i.id)); this.first = false;
    this.reslot();
    if (this.selected) this.onSelect(this.selected.idea.id);
  }

  select(id: string | null) {
    const c = id ? this.clusters.get(id) ?? null : null;
    this.selected = c; this.follow = c;
    if (c) { this.cam.gdist = 70 + 30 * PRIO[c.idea.priority]; this.cam.gpitch = Math.max(0.35, Math.min(0.9, this.cam.gpitch)); }
    else { this.cam.gtx = this.cam.gty = this.cam.gtz = 0; this.cam.gdist = 260; }
    this.onSelect(c ? c.idea.id : null);
  }

  // ── building ──
  private seed(NNEB: number) {
    const R = this.rand, gauss = () => (R() + R() + R() + R() - 2) / 2, { pos, base, size, par, kind } = this;
    let i = 0;
    for (; i < this.NSKY; i++) {   // far starfield
      kind[i] = 3; const u = R() * 2 - 1, a = R() * 6.283, rr = 700 + R() * 200, sq = Math.sqrt(1 - u * u);
      pos.set([Math.cos(a) * sq * rr, u * rr, Math.sin(a) * sq * rr], i * 3);
      const w = 0.4 + R() * 0.6, tint = R(); base.set([w * (0.8 + tint * 0.2), w * 0.9, w], i * 3); size[i] = 1.2 + R() * 2.2; par[i * 6 + 4] = R() * 6.28;
    }
    for (; i < this.clStart; i++) {   // the galaxy: bulge, four arms, faint disc, nebula puffs
      kind[i] = 0; const roll = R(), k = i - this.galStart; let r, a, y, c: number[];
      if (k < NNEB) {
        const core = k < 6, arm = ORDER[k % 4]; r = core ? 0 : 0.15 + R() * 0.85; a = ARM0[arm] + r * WIND + gauss() * 0.2; y = gauss() * 1.5;
        par.set([r, a, y, 0, R() * 6.28, core ? 0.22 : 0.05 + R() * 0.06], i * 6); base.set(core ? [1, 0.8, 0.6] : C3[arm], i * 3); size[i] = core ? 70 + R() * 30 : 30 + R() * 40; continue;
      }
      if (roll < 0.16) { r = Math.pow(R(), 1.8) * 0.2; a = R() * 6.283; y = gauss() * 6 * (1 - r * 3); c = [1, 0.85 + R() * 0.1, 0.65 + R() * 0.2]; }
      else if (roll < 0.86) { const arm = ORDER[Math.floor(R() * 4)]; r = 0.08 + Math.pow(R(), 0.75) * 0.95; a = ARM0[arm] + r * WIND + gauss() * 0.32 * (1.1 - r * 0.5); y = gauss() * (2.2 - r); const sc = C3[arm], m = 0.35 + R() * 0.4; c = [lerp(sc[0], 0.75, m), lerp(sc[1], 0.82, m), lerp(sc[2], 1, m)]; }
      else { r = 0.1 + R() * 1.1; a = R() * 6.283; y = gauss() * 3; c = [0.55, 0.65, 1]; }
      par.set([r, a, y, R() * 1.5, R() * 6.28, 0.25 + R() * 0.55], i * 6); base.set(c, i * 3); size[i] = 1.4 + R() * 2.4;
    }
  }
  private addCluster(idea: DbIdea, slot: number, born: boolean) {
    const R = this.rand, gauss = () => (R() + R() + R() + R() - 2) / 2;
    const c: Cluster = { idea, slot, r: 1.25, a: 0, tr: 0, ta: 0, hov: 0, sel: 0, born: born ? 0 : 1, x: 0, y: 0, z: 0, sx: 0, sy: 0, sw: 0, vis: false };
    this.clusters.set(idea.id, c); this.bySlot[slot] = c;
    const hues = (idea.tags ?? []).map(tagHue);
    for (let q = 0; q < this.PER; q++) {
      const p = this.clStart + slot * this.PER + q; this.kind[p] = 1; this.owner[p] = slot;
      const lr = Math.pow(R(), 0.8) * 5 * (0.6 + 0.4 * PRIO[idea.priority]);
      this.par.set([lr, R() * 6.283, gauss() * 1.2, 0.3 + R() * 0.7, R() * 6.28, 0.5 + R() * 0.5], p * 6);
      const hc = hues.length ? hue2rgb(hues[q % hues.length]) : C3[idea.status], m = R() * 0.5;
      this.base.set([lerp(hc[0], 1, m), lerp(hc[1], 1, m), lerp(hc[2], 1, m)], p * 3); this.size[p] = 1.3 + R() * 2.2;
      this.vel.fill(0, p * 3, p * 3 + 3);
      if (born) { const a = R() * 6.28; this.disp.set([Math.cos(a) * 160, gauss() * 30, Math.sin(a) * 160], p * 3); } else this.disp.fill(0, p * 3, p * 3 + 3);
    }
    const core = this.coreStart + slot; this.kind[core] = 2; this.owner[core] = slot;
    if (!born) c.r = -1;   // placed straight into its spot by reslot
  }
  private reslot() {
    const groups = new Map<Stage, Cluster[]>();
    for (const c of this.clusters.values()) { const g = groups.get(c.idea.status) ?? []; g.push(c); groups.set(c.idea.status, g); }
    for (const [st, g] of groups) {
      g.sort((a, b) => a.idea.created_at.localeCompare(b.idea.created_at));
      const [lo, hi] = SPAN[st];
      g.forEach((c, j) => { c.tr = lo + (hi - lo) * (j + 0.5) / g.length; c.ta = ARM0[st]; if (c.r < 0) { c.r = c.tr; c.a = c.ta; } });
    }
  }

  // ── camera and picking ──
  private camera() {
    const cam = this.cam, k = 0.08;
    if (this.follow) { cam.gtx = this.follow.x; cam.gty = this.follow.y; cam.gtz = this.follow.z; }
    cam.yaw += (cam.gyaw - cam.yaw) * k; cam.pitch += (cam.gpitch - cam.pitch) * k; cam.dist += (cam.gdist - cam.dist) * k;
    cam.tx += (cam.gtx - cam.tx) * k; cam.ty += (cam.gty - cam.ty) * k; cam.tz += (cam.gtz - cam.tz) * k;
    const cp = Math.cos(cam.pitch);
    const eye: V3 = [cam.tx + cam.dist * cp * Math.sin(cam.yaw), cam.ty + cam.dist * Math.sin(cam.pitch), cam.tz + cam.dist * cp * Math.cos(cam.yaw)];
    const f = norm([cam.tx - eye[0], cam.ty - eye[1], cam.tz - eye[2]]), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
    const V = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, eye), -dot(u, eye), dot(f, eye), 1];
    const fov = 0.9, t = 1 / Math.tan(fov / 2), asp = this.w / Math.max(1, this.h), n = 1, fa = 3000;
    const P = [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0];
    this.VP = mul(P, V); this.eye = eye; this.basis = { f, r, u, t: Math.tan(fov / 2), asp };
  }
  private project(x: number, y: number, z: number): V3 | null {
    const m = this.VP, w = m[3] * x + m[7] * y + m[11] * z + m[15]; if (w <= 0.1) return null;
    return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * this.w, (1 - ((m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5 + 0.5)) * this.h, w];
  }
  /** Where the cursor's ray meets the galaxy's plane. */
  private onPlane(sx: number, sy: number): V3 | null {
    const nx = (sx / this.w) * 2 - 1, ny = 1 - (sy / this.h) * 2, { f, r, u, t, asp } = this.basis, e = this.eye;
    const d = norm([f[0] + r[0] * nx * t * asp + u[0] * ny * t, f[1] + r[1] * nx * t * asp + u[1] * ny * t, f[2] + r[2] * nx * t * asp + u[2] * ny * t]);
    if (Math.abs(d[1]) < 1e-3) return null; const k = -e[1] / d[1]; if (k < 0) return null;
    return [e[0] + d[0] * k, 0, e[2] + d[2] * k];
  }

  // ── pointer ──
  private local(e: PointerEvent | WheelEvent) { const b = this.host.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
  private onDown = (e: PointerEvent) => { const M = this.M; [M.x, M.y] = this.local(e); M.sx = M.x; M.sy = M.y; M.down = true; M.moved = false; M.t0 = performance.now(); M.in = true; this.canvas.setPointerCapture(e.pointerId); this.kick(); };
  private onMove = (e: PointerEvent) => {
    const M = this.M, [x, y] = this.local(e), dx = x - M.x, dy = y - M.y; M.x = x; M.y = y; M.in = true;
    if (M.down && !M.hole && Math.hypot(x - M.sx, y - M.sy) > 5) M.moved = true;
    if (M.down && M.moved && !M.hole) { this.cam.gyaw -= dx * 0.006; this.cam.gpitch = Math.max(0.12, Math.min(1.45, this.cam.gpitch + dy * 0.005)); this.host.dataset.dragging = '1'; }
    this.kick();
  };
  private onUp = () => {
    const M = this.M; delete this.host.dataset.dragging;
    if (!M.down) return;
    if (M.hole) { this.shock = { x: M.wx, z: M.wz, t: 0 }; this.burst(M.wx, M.wz); }
    else if (!M.moved) { if (this.hover) this.select(this.hover.idea.id); else if (this.selected) this.select(null); }
    M.down = false; M.hole = 0;
  };
  private onLeave = () => { this.M.in = false; this.hover = null; this.tip.hidden = true; };
  // zooming needs Ctrl (or a trackpad pinch), so an ordinary scroll still scrolls the page
  private onWheel = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); this.cam.gdist = Math.max(30, Math.min(520, this.cam.gdist * Math.exp(e.deltaY * 0.0012))); this.kick(); };
  private burst(x: number, z: number) {
    const { pos, vel } = this;
    for (let p = this.galStart; p < this.coreStart; p++) { const px = pos[p * 3] - x, pz = pos[p * 3 + 2] - z, d = Math.hypot(px, pz) || 1; if (d < 90) { const k = (90 - d) * 0.05; vel[p * 3] += px / d * k; vel[p * 3 + 2] += pz / d * k; vel[p * 3 + 1] += (Math.random() - 0.5) * k * 0.4; } }
  }

  // ── loop ──
  private resize() {
    const b = this.host.getBoundingClientRect(); this.w = b.width; this.h = b.height; this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [this.canvas, this.ov]) { c.width = Math.max(1, Math.round(this.w * this.dpr)); c.height = Math.max(1, Math.round(this.h * this.dpr)); }
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height); this.kick();
  }
  private sync = () => {
    const on = this.w > 0 && this.seen && !document.hidden;
    if (on) { if (this.raf === null) { this.last = 0; this.raf = requestAnimationFrame(this.frame); } }
    else if (this.raf !== null) { cancelAnimationFrame(this.raf); this.raf = null; }
  };
  private kick() { this.sync(); }

  private frame = (now: number) => {
    this.raf = null;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60; this.last = now;
    this.step(now, dt); this.draw(); this.overlay();
    this.sync();
  };

  private step(now: number, dt: number) {
    const f = dt * 60, M = this.M, cam = this.cam;
    if (!this.reduced) { this.T += dt; this.spin += dt * 0.035; if (!M.down && !this.selected) cam.gyaw += dt * 0.03; }
    this.camera();
    const hit = M.in ? this.onPlane(M.x, M.y) : null; M.has = !!hit; if (hit) { M.wx = hit[0]; M.wz = hit[2]; }
    if (M.down && !M.moved && now - M.t0 > 260 && M.has) M.hole = Math.min(1, M.hole + dt * 2.5);
    if (this.shock) { this.shock.t += dt; if (this.shock.t > 1.4) this.shock = null; }
    const T = this.T, spin = this.spin;
    for (const c of this.clusters.values()) {
      c.r += (c.tr - c.r) * 0.02 * f; let da = c.ta - c.a; da = Math.atan2(Math.sin(da), Math.cos(da)); c.a += da * 0.02 * f;
      c.born = Math.min(1, c.born + dt * 0.4);
      const a = c.a + c.r * WIND + spin; c.x = Math.cos(a) * c.r * G; c.z = Math.sin(a) * c.r * G; c.y = Math.sin(T * 0.4 + c.slot) * 1.2;
      c.hov += ((this.hover === c ? 1 : 0) - c.hov) * 0.15; c.sel += ((this.selected === c ? 1 : 0) - c.sel) * 0.1;
    }
    const focus = this.hover ?? this.selected, shared = new Set<Cluster>();
    if (focus) for (const c of this.clusters.values()) if (c !== focus && (c.idea.tags ?? []).some(t => (focus.idea.tags ?? []).includes(t))) shared.add(c);
    this.shared = shared; this.focus = focus;

    const { pos, col, size, disp, vel, par, base, kind, owner, bySlot, match } = this, sh = this.shock;
    const pull = M.has && (M.hole > 0 || !M.down), wellR = M.hole ? 14 + 22 * M.hole : 20, wellK = M.hole ? 1.1 * M.hole : 0.3;
    for (let p = 0; p < this.N; p++) {
      const k = kind[p], o6 = p * 6, o3 = p * 3;
      if (k === 3) { const tw = 0.7 + 0.3 * Math.sin(T * 1.5 + par[o6 + 4]); col[p * 4] = base[o3] * tw; col[p * 4 + 1] = base[o3 + 1] * tw; col[p * 4 + 2] = base[o3 + 2] * tw; col[p * 4 + 3] = 0.8; continue; }
      let hx: number, hy: number, hz: number, bright: number;
      if (k === 0) {
        const r = par[o6], a = par[o6 + 1] + spin * (1 + 0.6 * (0.3 - Math.min(0.3, r))), ep = par[o6 + 3], ph = par[o6 + 4] + T * (0.6 + 1.2 / (r + 0.2));
        hx = Math.cos(a) * r * G + Math.cos(ph) * ep; hz = Math.sin(a) * r * G + Math.sin(ph) * ep; hy = par[o6 + 2]; bright = par[o6 + 5];
      } else {
        const c = owner[p] >= 0 ? bySlot[owner[p]] : null; if (!c) { col[p * 4 + 3] = 0; continue; }
        const dim = (match && !match.has(c.idea.id) ? 0.15 : 1) * (focus && focus !== c && !shared.has(c) ? 0.45 : 1);
        if (k === 1) { const lr = par[o6], la = par[o6 + 1] + T * par[o6 + 3] * 0.8; hx = c.x + Math.cos(la) * lr; hz = c.z + Math.sin(la) * lr; hy = c.y + par[o6 + 2]; bright = par[o6 + 5] * 0.6 * (0.7 + 0.3 * PRIO[c.idea.priority]) * (1 + c.hov * 0.9 + c.sel * 0.5 + (shared.has(c) ? 0.6 : 0)) * dim; }
        else { hx = c.x; hy = c.y; hz = c.z; const sc = C3[c.idea.status]; base[o3] = sc[0]; base[o3 + 1] = sc[1]; base[o3 + 2] = sc[2]; size[p] = (10 + 14 * PRIO[c.idea.priority]) * (1 + c.hov * 0.5 + c.sel * 0.3) * c.born; bright = (c.idea.status === 'done' ? 1.1 : 0.8) * c.born * dim; }
      }
      let dx = disp[o3], dy = disp[o3 + 1], dz = disp[o3 + 2], vx = vel[o3], vy = vel[o3 + 1], vz = vel[o3 + 2];
      const spring = k === 2 ? 0.2 : (M.hole ? 0.006 : 0.03);
      vx -= dx * spring; vy -= dy * spring; vz -= dz * spring;
      if (pull && k !== 2) {
        const px = hx + dx - M.wx, pz = hz + dz - M.wz, d2 = px * px + pz * pz;
        if (d2 < wellR * wellR * 4) { const d = Math.sqrt(d2) + 0.5, sw = wellK * Math.exp(-d2 / (wellR * wellR)); vx += (-px / d * 0.6 - pz / d * 1.2) * sw; vz += (-pz / d * 0.6 + px / d * 1.2) * sw; vy -= (hy + dy) * 0.02 * sw; }
      }
      if (sh && k !== 2) { const px = hx + dx - sh.x, pz = hz + dz - sh.z, d = Math.hypot(px, pz) + 0.1, front = sh.t * 140, wv = Math.exp(-((d - front) ** 2) / 120); vx += px / d * wv * 0.8; vz += pz / d * wv * 0.8; }
      const damp = M.hole ? 0.94 : 0.9; vx *= damp; vy *= damp; vz *= damp; dx += vx * f; dy += vy * f; dz += vz * f;
      disp[o3] = dx; disp[o3 + 1] = dy; disp[o3 + 2] = dz; vel[o3] = vx; vel[o3 + 1] = vy; vel[o3 + 2] = vz;
      pos[o3] = hx + dx; pos[o3 + 1] = hy + dy; pos[o3 + 2] = hz + dz;
      const sp = Math.min(1.5, Math.hypot(vx, vz) * 0.4);
      col[p * 4] = base[o3]; col[p * 4 + 1] = base[o3 + 1]; col[p * 4 + 2] = base[o3 + 2]; col[p * 4 + 3] = bright * (1 + sp);
    }
  }
  private shared = new Set<Cluster>(); private focus: Cluster | null = null;

  private draw() {
    const gl = this.gl; if (gl.isContextLost() || !this.w) return;
    gl.useProgram(this.prog); gl.bindVertexArray(this.vao);
    const [bp, bc, bs] = this.bufs;
    gl.bindBuffer(gl.ARRAY_BUFFER, bp); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.pos);
    gl.bindBuffer(gl.ARRAY_BUFFER, bc); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.col);
    gl.bindBuffer(gl.ARRAY_BUFFER, bs); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.size);
    gl.clearColor(0, 0, 0.004, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniformMatrix4fv(this.u.vp, false, this.VP); gl.uniform1f(this.u.px, this.h * this.dpr * 0.55);
    gl.drawArrays(gl.POINTS, 0, this.N);
  }

  /** Hover picking, labels, lines to ideas that share a tag, the black hole. */
  private overlay() {
    const oc = this.oc; if (!oc) return;
    const { w, h, M, focus, shared } = this;
    oc.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); oc.clearRect(0, 0, w, h);
    for (const c of this.clusters.values()) { const sp = this.project(c.x, c.y, c.z); c.vis = !!sp; if (sp) { c.sx = sp[0]; c.sy = sp[1]; c.sw = sp[2]; } }
    if (M.in && !M.down) {
      let best: Cluster | null = null, bd = 26;
      for (const c of this.clusters.values()) if (c.vis && c.born > 0.6) { const d = Math.hypot(c.sx - M.x, c.sy - M.y); if (d < bd) { bd = d; best = c; } }
      this.hover = best;
      this.canvas.style.cursor = best ? 'pointer' : '';
      if (best && best !== this.selected) {
        this.tip.hidden = false; this.tip.textContent = best.idea.title;
        this.tip.style.setProperty('--x', `${Math.max(110, Math.min(w - 110, best.sx))}px`); this.tip.style.setProperty('--y', `${best.sy}px`); this.tip.style.setProperty('--c', BLOOM_COL[best.idea.status]);
      } else this.tip.hidden = true;
    }
    oc.textAlign = 'center';
    if (focus && focus.vis) {
      oc.lineWidth = 1; oc.font = `700 11px ${this.font}`;
      for (const c of shared) if (c.vis) {
        const tag = (c.idea.tags ?? []).find(t => (focus.idea.tags ?? []).includes(t)) ?? '', hu = tagHue(tag);
        const g = oc.createLinearGradient(focus.sx, focus.sy, c.sx, c.sy); g.addColorStop(0, `hsla(${hu},90%,70%,.7)`); g.addColorStop(1, `hsla(${hu},90%,70%,.15)`);
        oc.strokeStyle = g; oc.setLineDash([3, 5]); oc.beginPath(); oc.moveTo(focus.sx, focus.sy); oc.lineTo(c.sx, c.sy); oc.stroke(); oc.setLineDash([]);
        oc.fillStyle = `hsla(${hu},90%,78%,.9)`; oc.fillText(`#${tag}`, (focus.sx + c.sx) / 2, (focus.sy + c.sy) / 2 - 4);
        oc.fillStyle = 'rgba(238,244,248,.75)'; oc.fillText(c.idea.title, c.sx, c.sy + 22);
      }
    }
    if (this.cam.dist < 150) {
      oc.font = `700 12px ${this.font}`;
      for (const c of this.clusters.values()) if (c.vis && c !== this.hover && !shared.has(c) && (!this.match || this.match.has(c.idea.id))) { oc.fillStyle = 'rgba(238,244,248,.55)'; oc.fillText(c.idea.title, c.sx, c.sy + 24); }
    }
    if (M.hole && M.has) {
      const sp = this.project(M.wx, 0, M.wz);
      if (sp) {
        const r = (8 + 10 * M.hole) * 520 / sp[2];
        const g = oc.createRadialGradient(sp[0], sp[1], r * 0.4, sp[0], sp[1], r * 2.2);
        g.addColorStop(0, 'rgba(0,0,0,.95)'); g.addColorStop(0.35, 'rgba(255,180,90,.55)'); g.addColorStop(0.5, 'rgba(255,95,208,.25)'); g.addColorStop(1, 'rgba(43,240,255,0)');
        oc.fillStyle = g; oc.beginPath(); oc.ellipse(sp[0], sp[1], r * 2.2, r * 2.2 * Math.max(0.25, Math.sin(this.cam.pitch)), 0, 0, 7); oc.fill();
        oc.fillStyle = '#000'; oc.beginPath(); oc.ellipse(sp[0], sp[1], r * 0.55, r * 0.55, 0, 0, 7); oc.fill();
      }
    }
  }
}

export function galaxySupported() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

export default function IdeaGalaxy({ ideas, match, onOpen, onMove, onUnsupported }: {
  ideas: DbIdea[]; match: Set<string> | null; onOpen: (idea: DbIdea) => void; onMove: (idea: DbIdea, status: Stage) => void; onUnsupported: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null), glRef = useRef<HTMLCanvasElement | null>(null), ovRef = useRef<HTMLCanvasElement | null>(null), tipRef = useRef<HTMLDivElement | null>(null);
  const gRef = useRef<Galaxy | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const unsupported = useRef(onUnsupported);
  useEffect(() => { unsupported.current = onUnsupported; }, [onUnsupported]);

  useEffect(() => {
    const host = hostRef.current, cv = glRef.current, ov = ovRef.current, tip = tipRef.current; if (!host || !cv || !ov || !tip) return;
    const g = Galaxy.create(host, cv, ov, tip, setSelId);
    if (!g) { unsupported.current(); return; }
    gRef.current = g;
    return () => { g.destroy(); gRef.current = null; };
  }, []);
  useEffect(() => { gRef.current?.setIdeas(ideas, match); }, [ideas, match]);

  const sel = selId ? ideas.find(i => i.id === selId) ?? null : null;
  const next = sel ? ORDER[ORDER.indexOf(sel.status) + 1] : undefined;
  const counts = ORDER.map(st => [st, ideas.filter(i => i.status === st).length] as const);

  return (
    <div ref={hostRef} className={`${s.bloom} ${s.galaxy}`}>
      <canvas ref={glRef} className={s.bloomCanvas} role="img"
        aria-label={`Your ideas as a galaxy: ${counts.map(([st, n]) => `${n} ${LABEL[st].toLowerCase()}`).join(', ')}. The board below lists them all.`} />
      <canvas ref={ovRef} className={s.bloomCanvas} aria-hidden style={{ pointerEvents: 'none' }} />
      <div ref={tipRef} className={s.galaxyTip} hidden aria-hidden />
      <ul className={s.bloomKey} aria-hidden>
        {counts.map(([st, n]) => <li key={st} style={{ ['--c' as string]: BLOOM_COL[st] }}>{LABEL[st]} <span>{n}</span></li>)}
      </ul>
      {sel && (
        <div className={s.galaxyCard} style={{ ['--c' as string]: BLOOM_COL[sel.status] }} role="dialog" aria-label={sel.title}>
          <button type="button" className={s.galaxyClose} onClick={() => gRef.current?.select(null)} aria-label="Close"><X size={16} strokeWidth={2.25} /></button>
          <h3 className={s.galaxyTitle}>{sel.title}</h3>
          <span className={s.bloomTipMeta}>{LABEL[sel.status]} · {sel.priority} priority</span>
          {(sel.tags?.length ?? 0) > 0 && <span className={s.bloomTipTags}>{sel.tags.map(t => `#${t}`).join('  ')}</span>}
          <div className={s.galaxyActions}>
            {next
              ? <button type="button" className={s.galaxyBtn} onClick={() => onMove(sel, next)}>{LABEL[next]} <ArrowRight size={14} strokeWidth={2.25} /></button>
              : <button type="button" className={s.galaxyBtn} onClick={() => onMove(sel, 'doing')}><RotateCcw size={13} strokeWidth={2.25} /> Reopen</button>}
            <button type="button" className={`${s.galaxyBtn} ${s.galaxyBtnGhost}`} onClick={() => onOpen(sel)}><Pencil size={13} strokeWidth={2.25} /> Open</button>
          </div>
        </div>
      )}
      <span className={s.bloomHint} aria-hidden>{sel ? 'Click empty space to zoom back out' : 'Drag to orbit · Ctrl + scroll to zoom · click a cluster · hold still for a black hole'}</span>
    </div>
  );
}

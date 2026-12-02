'use client';
// The Light Bloom above the Ideas board: her ideas drawn as one glowing flower. Each idea is a ribbon petal of
// light; a thought is a tight bud near the heart and it unfurls outward as it moves through planning and doing,
// fully open once it's done. Sparks run along each petal, one per tag. The flower turns to follow the mouse and
// breathes open as it gets near; hovering a petal lights it and names the idea, clicking it opens the idea.
// Plain canvas 2D (no libraries); a blurred copy of each frame added on top gives the glow.
import React, { useEffect, useRef } from 'react';
import type { DbIdea } from '@/lib/db';
import s from './ideas.module.css';

type Stage = DbIdea['status'];
const ORDER: Stage[] = ['thinking', 'planning', 'doing', 'done'];
const LABEL: Record<Stage, string> = { thinking: 'Thinking', planning: 'Planning', doing: 'Doing', done: 'Done' };
/** Neon versions of the stage colours (the flower always sits on its own dark ground). */
export const BLOOM_COL: Record<Stage, string> = { thinking: '#b07cff', planning: '#ffb229', doing: '#2bffc3', done: '#ff5fd0' };
const PRIO: Record<DbIdea['priority'], number> = { high: 1, medium: 0.75, low: 0.55 };
const open01 = (st: Stage) => (ORDER.indexOf(st) + 1) / 4;

const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
/** A tag's colour: the same hue every time for the same word. */
const tagHue = (t: string) => { let h = 2166136261; for (const c of t.toLowerCase()) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) % 360; };
const phaseOf = (id: string) => { let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 1000) / 1000 * Math.PI * 2; };

interface Petal { idea: DbIdea; k: number; ph: number; lit: number }

class Bloom {
  private ctx: CanvasRenderingContext2D | null;
  private glow = document.createElement('canvas');
  private gctx = this.glow.getContext('2d');
  private blur: boolean;
  private petals: Petal[] = [];
  private match: Set<string> | null = null;
  private w = 0; private h = 0; private dpr = 1;
  private rot = -Math.PI / 2; private openness = 0.6; private t = 0; private last = 0;
  private mx = 0; private my = 0; private inside = false;
  hover: Petal | null = null;
  private raf: number | null = null; private seen = true; private reduced: boolean;
  private font = 'sans-serif';
  private ro: ResizeObserver; private io: IntersectionObserver; private mq: MediaQueryList;

  constructor(private canvas: HTMLCanvasElement, private host: HTMLElement, private onHover: (p: Petal | null, x: number, y: number) => void) {
    this.ctx = canvas.getContext('2d');
    if (this.gctx) { this.gctx.filter = 'blur(2px)'; this.blur = this.gctx.filter === 'blur(2px)'; this.gctx.filter = 'none'; } else this.blur = false;
    this.mq = window.matchMedia('(prefers-reduced-motion: reduce)'); this.reduced = this.mq.matches;
    this.font = getComputedStyle(host).fontFamily || this.font;
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
    this.io = new IntersectionObserver(es => { this.seen = es.some(e => e.isIntersecting); this.sync(); }); this.io.observe(host);
    this.mq.addEventListener('change', this.onMotion);
    document.addEventListener('visibilitychange', this.sync);
    this.resize();
  }
  destroy() {
    this.stop(); this.ro.disconnect(); this.io.disconnect();
    this.mq.removeEventListener('change', this.onMotion); document.removeEventListener('visibilitychange', this.sync);
  }

  setIdeas(ideas: DbIdea[], match: Set<string> | null) {
    const prev = new Map(this.petals.map(p => [p.idea.id, p]));
    // oldest first round the flower; a new idea takes the next place, and petals keep their places as they grow
    const list = [...ideas].sort((a, b) => a.created_at.localeCompare(b.created_at));
    this.petals = list.map(idea => { const old = prev.get(idea.id); if (old) { old.idea = idea; return old; } return { idea, k: this.reduced ? open01(idea.status) : 0.1, ph: phaseOf(idea.id), lit: 0 }; });
    this.match = match;
    if (this.hover && !this.petals.includes(this.hover)) this.hover = null;
    this.kick();
  }

  pointer(x: number, y: number) { this.mx = x; this.my = y; this.inside = true; this.pick(); this.kick(); }
  leave() { this.inside = false; this.hover = null; this.onHover(null, 0, 0); this.kick(); }
  /** The idea under the pointer, if any. */
  at(x: number, y: number) { this.mx = x; this.my = y; return (this.hover ?? this.hit(x, y))?.idea ?? null; }

  // ── internals ──
  private onMotion = () => { this.reduced = this.mq.matches; this.kick(); };
  private resize() {
    const r = this.host.getBoundingClientRect();
    this.w = Math.round(r.width); this.h = Math.round(r.height); this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(this.w * this.dpr)); this.canvas.height = Math.max(1, Math.round(this.h * this.dpr));
    this.glow.width = Math.max(1, Math.round(this.w / 2)); this.glow.height = Math.max(1, Math.round(this.h / 2));
    this.kick();
  }
  private geom() { return { cx: this.w / 2, cy: this.h / 2, R: Math.min(this.w, this.h) * 0.46 }; }
  private angle(i: number) { return i / Math.max(1, this.petals.length) * Math.PI * 2 + this.rot; }
  private len(p: Petal) { return this.geom().R * (0.25 + 0.75 * p.k) * this.openness; }
  private width(p: Petal) { const n = this.petals.length; return this.len(p) * 0.22 * PRIO[p.idea.priority] * Math.min(1, Math.sqrt(16 / Math.max(n, 1))); }
  private hit(x: number, y: number): Petal | null {
    const { cx, cy } = this.geom(), a = Math.atan2(y - cy, x - cx), d = Math.hypot(x - cx, y - cy);
    const reach = Math.min(0.6, Math.PI / Math.max(1, this.petals.length) * 1.1);
    let best: Petal | null = null, bd = reach;
    for (let i = 0; i < this.petals.length; i++) {
      const p = this.petals[i], da = Math.abs(Math.atan2(Math.sin(a - this.angle(i)), Math.cos(a - this.angle(i))));
      if (d > 18 && d < this.len(p) + 12 && da < bd) { bd = da; best = p; }
    }
    return best;
  }
  private pick() {
    this.hover = this.inside ? this.hit(this.mx, this.my) : null;
    this.onHover(this.hover, this.mx, this.my);
  }

  private sync = () => {
    const on = this.w > 0 && this.seen && !document.hidden && this.petals.length > 0 && (!this.reduced || this.settling());
    if (on) { if (this.raf === null) { this.last = 0; this.raf = requestAnimationFrame(this.tick); } } else this.stop();
  };
  private settling() { return this.petals.some(p => Math.abs(p.k - open01(p.idea.status)) > 0.005 || Math.abs(p.lit - (p === this.hover ? 1 : 0)) > 0.01); }
  private stop() { if (this.raf !== null) cancelAnimationFrame(this.raf); this.raf = null; }
  private kick() { this.sync(); if (this.raf === null) this.draw(); }
  private tick = (now: number) => {
    this.raf = null;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60; this.last = now;
    if (!this.reduced) this.t += dt;
    this.step(dt); this.draw(); this.sync();
  };

  private step(dt: number) {
    const f = Math.min(3, dt * 60), { cx, cy, R } = this.geom();
    if (this.reduced) { this.petals.forEach(p => { p.k = open01(p.idea.status); p.lit = p === this.hover ? 1 : 0; }); this.openness = 0.92; return; }
    // turns towards the mouse, but holds still while she's on a petal so it doesn't slide away
    if (this.hover) { /* hold */ }
    else if (this.inside) { const ta = Math.atan2(this.my - cy, this.mx - cx); this.rot += Math.atan2(Math.sin(ta - this.rot), Math.cos(ta - this.rot)) * 0.01 * f; }
    else this.rot += 0.0015 * f;
    const near = this.inside ? Math.max(0, 1 - Math.hypot(this.mx - cx, this.my - cy) / R) : 0;
    this.openness += ((0.9 + near * 0.18 + Math.sin(this.t * 0.8) * 0.03) - this.openness) * 0.05 * f;
    for (const p of this.petals) { p.k += (open01(p.idea.status) - p.k) * 0.04 * f; p.lit += ((p === this.hover ? 1 : 0) - p.lit) * 0.15 * f; }
    if (this.inside) this.pick();   // the flower turns under a still mouse
  }

  /** A leaf-shaped loop of light from the heart outward, as nested lines; returns a point-on-edge helper. */
  private petal(c: CanvasRenderingContext2D, a: number, L: number, w: number, col: string, alpha: number, ph: number, twist: number) {
    const { cx, cy } = this.geom(), ca = Math.cos(a), sa = Math.sin(a), N = 40, t = this.t;
    const at = (u: number, side: number, ww: number): [number, number] => {
      const along = 14 + (L - 14) * u, across = side * ww * Math.sin(Math.PI * Math.pow(u, 0.8)) + twist * Math.sin(Math.PI * u) * u * w + Math.sin(u * 5 + t * 1.4 + ph) * w * 0.12;
      return [cx + along * ca - across * sa, cy + along * sa + across * ca];
    };
    for (let layer = 0; layer < 4; layer++) {
      const ww = w * (1 - layer * 0.24);
      c.beginPath();
      for (let i = 0; i <= N * 2; i++) { const up = i <= N, u = up ? i / N : 2 - i / N, [x, y] = at(u, up ? 1 : -1, ww); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
      c.strokeStyle = rgba(col, alpha * (layer ? 0.5 : 0.95)); c.lineWidth = layer ? 1 : 1.8; c.stroke();
      if (!layer) { c.fillStyle = rgba(col, alpha * 0.08); c.fill(); }
    }
    return (u: number, side: number) => at(u, side, w);
  }

  private draw() {
    const c = this.ctx; if (!c || !this.w || !this.h) return;
    const { cx, cy, R } = this.geom(), n = this.petals.length, t = this.t;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#04060a'; c.fillRect(0, 0, this.w, this.h);
    if (!n) return;
    c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    for (let k = 1; k <= 3; k++) { c.strokeStyle = `rgba(43,240,255,${0.06 / k})`; c.lineWidth = 1; c.beginPath(); c.arc(cx, cy, R * (0.3 + k * 0.25) * this.openness, 0, 7); c.stroke(); }
    const dim = (p: Petal) => (this.match && !this.match.has(p.idea.id) ? 0.18 : 1);
    // woven back layers: offset echoes of every petal
    this.petals.forEach((p, i) => { const L = this.len(p); this.petal(c, this.angle(i) + Math.PI / n, L * 0.82, this.width(p) * 0.8, BLOOM_COL[p.idea.status], 0.28 * dim(p), p.ph + 2, -0.6); });
    this.petals.forEach((p, i) => { const L = this.len(p) * 0.6; this.petal(c, this.angle(i) + Math.PI / n * 0.5 - this.rot * 0.6, L, L * 0.3 * Math.min(1, Math.sqrt(16 / n)), BLOOM_COL[p.idea.status], 0.18 * dim(p), p.ph + 4, 0.9); });
    // the petals themselves, with sparks (one per tag, in the tag's colour)
    this.petals.forEach((p, i) => {
      const lit = p.lit, w = this.width(p) * (1 + lit * 0.15), d = dim(p);
      const edge = this.petal(c, this.angle(i), this.len(p), w, BLOOM_COL[p.idea.status], (0.75 + lit * 0.25) * d, p.ph, 0.5);
      (p.idea.tags ?? []).slice(0, 4).forEach((tg, k) => {
        const u = (t * 0.25 + p.ph + k * 0.37) % 1, [x, y] = edge(u, k % 2 ? 1 : -1), hue = tagHue(tg);
        const g = c.createRadialGradient(x, y, 0, x, y, 7); g.addColorStop(0, `hsla(${hue},100%,82%,${d})`); g.addColorStop(1, `hsla(${hue},100%,62%,0)`);
        c.fillStyle = g; c.beginPath(); c.arc(x, y, 7, 0, 7); c.fill();
      });
    });
    // the heart
    const hr = R * 0.16 * (1 + Math.sin(t * 2) * 0.05);
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, hr * 2.4);
    g.addColorStop(0, 'rgba(255,250,230,1)'); g.addColorStop(0.2, 'rgba(255,200,120,.8)'); g.addColorStop(0.55, 'rgba(255,95,208,.25)'); g.addColorStop(1, 'rgba(176,124,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, hr * 2.4, 0, 7); c.fill();
    c.lineWidth = 1;
    for (let k = 0; k < 24; k++) { const a = k / 24 * 6.28 - this.rot * 2, r2 = hr * (1.1 + 0.25 * Math.sin(t * 3 + k)); c.strokeStyle = 'rgba(255,220,160,.35)'; c.beginPath(); c.moveTo(cx + Math.cos(a) * hr * 0.5, cy + Math.sin(a) * hr * 0.5); c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); c.stroke(); }
    c.globalCompositeOperation = 'source-over';
    // glow: a blurred half-size copy of the frame, added back on top
    const gc = this.gctx;
    if (this.blur && gc) {
      gc.globalCompositeOperation = 'copy'; gc.filter = 'blur(6px)'; gc.drawImage(this.canvas, 0, 0, this.glow.width, this.glow.height); gc.filter = 'none';
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.85;
      c.drawImage(this.glow, 0, 0, this.canvas.width, this.canvas.height); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    }
  }
}

export default function IdeaBloom({ ideas, match, onOpen }: { ideas: DbIdea[]; match: Set<string> | null; onOpen: (idea: DbIdea) => void }) {
  const hostRef = useRef<HTMLDivElement | null>(null), canvasRef = useRef<HTMLCanvasElement | null>(null), tipRef = useRef<HTMLDivElement | null>(null);
  const bloomRef = useRef<Bloom | null>(null);

  useEffect(() => {
    const host = hostRef.current, canvas = canvasRef.current; if (!host || !canvas) return;
    // the tooltip is moved directly (it follows every frame), not through React state
    const onHover = (p: Petal | null, x: number, y: number) => {
      const tip = tipRef.current; if (!tip) return;
      host.style.cursor = p ? 'pointer' : '';
      if (!p) { tip.hidden = true; return; }
      tip.hidden = false;
      tip.style.setProperty('--x', `${Math.max(110, Math.min(host.clientWidth - 110, x))}px`);
      tip.style.setProperty('--y', `${Math.max(70, y - 8)}px`);
      tip.style.setProperty('--c', BLOOM_COL[p.idea.status]);
      const [title, meta, tags] = Array.from(tip.children) as HTMLElement[];
      title.textContent = p.idea.title;
      meta.textContent = `${LABEL[p.idea.status]} · ${p.idea.priority} priority`;
      tags.textContent = (p.idea.tags ?? []).map(t => `#${t}`).join('  ');
    };
    const b = new Bloom(canvas, host, onHover);
    bloomRef.current = b;
    return () => { b.destroy(); bloomRef.current = null; };
  }, []);

  useEffect(() => { bloomRef.current?.setIdeas(ideas, match); }, [ideas, match]);

  const locate = (e: React.PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const counts = ORDER.map(st => [st, ideas.filter(i => i.status === st).length] as const);

  return (
    <div
      ref={hostRef}
      className={s.bloom}
      onPointerMove={e => { const [x, y] = locate(e); bloomRef.current?.pointer(x, y); }}
      onPointerLeave={() => bloomRef.current?.leave()}
      onClick={e => { const r = e.currentTarget.getBoundingClientRect(), idea = bloomRef.current?.at(e.clientX - r.left, e.clientY - r.top); if (idea) onOpen(idea); }}
    >
      <canvas ref={canvasRef} className={s.bloomCanvas} role="img"
        aria-label={`Your ideas as a flower: ${counts.map(([st, n]) => `${n} ${LABEL[st].toLowerCase()}`).join(', ')}. The board below lists them all.`} />
      <div ref={tipRef} className={s.bloomTip} hidden role="status">
        <b /><span className={s.bloomTipMeta} /><span className={s.bloomTipTags} />
      </div>
      <ul className={s.bloomKey} aria-hidden>
        {counts.map(([st, n]) => <li key={st} style={{ ['--c' as string]: BLOOM_COL[st] }}>{LABEL[st]} <span>{n}</span></li>)}
      </ul>
      <span className={s.bloomHint} aria-hidden>Hover a petal · click to open it</span>
    </div>
  );
}

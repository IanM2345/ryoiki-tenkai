'use client';
// Her people as a constellation. Each person is a star in their own colour around her at the centre; the
// things they're linked to (journal entries that mention them, ideas, places, finds, ratings, queue items)
// are small lights joined to them, and a thing shared by two people links them together. The more someone
// comes up, the brighter they shine and the closer they sit. Hover someone to light up everything of theirs,
// drag anyone around, click to open their page.
import React, { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import type { DbSoul, SoulTie } from '@/lib/db';
import s from './souls.module.css';

type Kind = SoulTie['kind'];
export const TIE_COL: Record<Kind, string> = { journal: '#fde68a', ideas: '#c4b5fd', places: '#f9a8d4', library: '#a5f3fc', ratings: '#fdba74', queue: '#86efac' };
const KIND_LABEL: Record<Kind, [string, string]> = { journal: ['journal entry', 'journal entries'], ideas: ['idea', 'ideas'], places: ['place', 'places'], library: ['find', 'finds'], ratings: ['rating', 'ratings'], queue: ['queue item', 'queue items'] };
const MAX_ITEMS = 240;
const rgba = (col: string, a: number) => {
  const m = col.trim().match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i);
  if (!m) return `rgba(167,139,250,${a})`;
  let h = m[1]; if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

interface Node { x: number; y: number; vx: number; vy: number; r: number; soul?: DbSoul; me?: boolean; kind?: Kind; n: number }

class Sky {
  private ctx: CanvasRenderingContext2D | null;
  nodes: Node[] = []; private edges: [number, number][] = [];
  hover: Node | null = null; drag: Node | null = null;
  private w = 0; private h = 0; private dpr = 1; private t = 0; private last = 0; private heat = 1; private font = 'sans-serif';
  private mx = 0; private my = 0; private mvx = 0; private mvy = 0;
  private raf: number | null = null; private seen = true; private reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private ro: ResizeObserver; private io: IntersectionObserver;
  constructor(private canvas: HTMLCanvasElement, private host: HTMLElement) {
    this.ctx = canvas.getContext('2d');
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
    this.io = new IntersectionObserver(es => { this.seen = es.some(e => e.isIntersecting); this.sync(); }); this.io.observe(host);
    document.addEventListener('visibilitychange', this.sync);
    this.resize();
  }
  destroy() { if (this.raf !== null) cancelAnimationFrame(this.raf); this.raf = null; this.ro.disconnect(); this.io.disconnect(); document.removeEventListener('visibilitychange', this.sync); }

  setData(souls: DbSoul[], ties: SoulTie[]) {
    const old = new Map(this.nodes.filter(n => n.soul).map(n => [n.soul!.id, n]));
    const cx = this.w / 2 || 300, cy = this.h / 2 || 200;
    const me: Node = this.nodes[0]?.me ? this.nodes[0] : { me: true, x: cx, y: cy, vx: 0, vy: 0, r: 12, n: 0 };
    const count = new Map<string, number>(); ties.forEach(t => count.set(t.soul_id, (count.get(t.soul_id) ?? 0) + 1));
    const max = Math.max(1, ...count.values());
    const people: Node[] = souls.map((soul, i) => {
      const o = old.get(soul.id), n = count.get(soul.id) ?? 0, a = i / Math.max(1, souls.length) * 6.28;
      return { soul, n, r: 6 + 8 * Math.sqrt(n / max), x: o?.x ?? cx + Math.cos(a) * 140, y: o?.y ?? cy + Math.sin(a) * 110, vx: 0, vy: 0 };
    });
    const idx = new Map(souls.map((x, i) => [x.id, i + 1]));
    // things: shared ones first, then the rest, up to a cap
    const groups = new Map<string, SoulTie[]>(); ties.forEach(t => { if (!idx.has(t.soul_id)) return; const k = `${t.kind}:${t.item_id}`; const g = groups.get(k) ?? []; g.push(t); groups.set(k, g); });
    const items = [...groups.values()].sort((a, b) => b.length - a.length).slice(0, MAX_ITEMS);
    this.nodes = [me, ...people]; this.edges = [];
    items.forEach(g => {
      const ii = this.nodes.length, owner = this.nodes[idx.get(g[0].soul_id)!];
      this.nodes.push({ kind: g[0].kind, n: g.length, r: 2.2, x: owner.x + (Math.random() - 0.5) * 40, y: owner.y + (Math.random() - 0.5) * 40, vx: 0, vy: 0 });
      g.forEach(t => this.edges.push([ii, idx.get(t.soul_id)!]));
    });
    this.maxN = max; this.heat = 1; this.kick();
  }
  private maxN = 1;

  pointer(x: number, y: number) {
    this.mvx = x - this.mx; this.mvy = y - this.my; this.mx = x; this.my = y;
    if (this.drag) { this.heat = Math.max(this.heat, 0.4); this.kick(); return; }
    const h = this.hit(x, y); if (h !== this.hover) { this.hover = h; this.kick(); }
  }
  grab(x: number, y: number) { this.mx = x; this.my = y; this.drag = this.hit(x, y); if (this.drag) this.heat = Math.max(this.heat, 0.5); this.kick(); return this.drag; }
  release() { if (this.drag) { this.drag.vx = this.mvx * 0.5; this.drag.vy = this.mvy * 0.5; } this.drag = null; this.kick(); }
  leave() { this.hover = null; this.kick(); }
  /** Counts of each kind of thing linked to someone. */
  tally(n: Node) {
    const i = this.nodes.indexOf(n), out = new Map<Kind, number>();
    for (const [a, b] of this.edges) if (b === i) { const k = this.nodes[a].kind!; out.set(k, (out.get(k) ?? 0) + 1); }
    return [...out.entries()].sort((a, b) => b[1] - a[1]).map(([k, c]) => `${c} ${KIND_LABEL[k][c === 1 ? 0 : 1]}`).join(' · ');
  }

  private hit(x: number, y: number) { let b: Node | null = null, bd = 16; for (const p of this.nodes) if (p.soul) { const d = Math.hypot(p.x - x, p.y - y) - p.r; if (d < bd) { bd = d; b = p; } } return b; }
  private resize() {
    this.font = getComputedStyle(this.host).fontFamily || this.font;
    const r = this.host.getBoundingClientRect(), ow = this.w, oh = this.h; this.w = r.width; this.h = r.height; this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (ow && oh) this.nodes.forEach(n => { n.x *= this.w / ow; n.y *= this.h / oh; });
    this.canvas.width = Math.max(1, Math.round(this.w * this.dpr)); this.canvas.height = Math.max(1, Math.round(this.h * this.dpr)); this.heat = Math.max(this.heat, 0.3); this.kick();
  }
  private sync = () => {
    const on = this.w > 0 && this.seen && !document.hidden && (this.heat > 0.02 || !!this.drag || (!this.reduced && !!this.hover) || !this.reduced);
    if (on) { if (this.raf === null) { this.last = 0; this.raf = requestAnimationFrame(this.tick); } }
    else if (this.raf !== null) { cancelAnimationFrame(this.raf); this.raf = null; }
  };
  private kick() { this.sync(); if (this.raf === null) this.draw(); }
  private tick = (now: number) => {
    this.raf = null; const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60; this.last = now;
    if (!this.reduced) this.t += dt;
    if (this.heat > 0.02 || this.drag) this.physics(); this.heat *= 0.995;
    this.draw(); this.sync();
  };

  private physics() {
    const n = this.nodes, k = Math.max(0.15, this.heat), W = this.w, H = this.h, me = n[0];
    for (let i = 0; i < n.length; i++) for (let j = i + 1; j < n.length; j++) {
      const a = n[i], b = n[j], small = !a.soul && !a.me && !b.soul && !b.me;
      const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy + 40; if (small && d2 > 3600) continue;
      const f = (small ? 120 : 800) / d2 * k, d = Math.sqrt(d2);
      a.vx -= dx / d * f; a.vy -= dy / d * f; b.vx += dx / d * f; b.vy += dy / d * f;
    }
    for (const [i, j] of this.edges) { const a = n[i], b = n[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - 38) * 0.006 * k; a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f; }
    // people who come up more sit closer to her
    for (const p of n) if (p.soul) { const dx = p.x - me.x, dy = p.y - me.y, d = Math.hypot(dx, dy) || 1, want = Math.min(W, H) * (0.44 - 0.26 * Math.sqrt(p.n / this.maxN)), f = (d - want) * 0.004 * k; p.vx -= dx / d * f; p.vy -= dy / d * f; }
    for (const p of n) {
      if (p === this.drag) { p.vx = (this.mx - p.x) * 0.3; p.vy = (this.my - p.y) * 0.3; }
      if (p.me && p !== this.drag) { p.vx += (W / 2 - p.x) * 0.02; p.vy += (H / 2 - p.y) * 0.02; }
      p.vx *= 0.85; p.vy *= 0.85; p.x = Math.max(12, Math.min(W - 12, p.x + p.vx)); p.y = Math.max(12, Math.min(H - 12, p.y + p.vy));
    }
  }

  private draw() {
    const c = this.ctx; if (!c || !this.w) return;
    const { w, h, t } = this, n = this.nodes;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.fillStyle = '#030f15'; c.fillRect(0, 0, w, h);
    const dot = (x: number, y: number, r: number, col: string) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, Math.max(0.1, r), 0, 7); c.fill(); };
    for (let k = 0; k < 110; k++) dot((k * 131.7) % w, (k * 71.3) % h, 0.7, `rgba(220,240,255,${0.12 + 0.12 * Math.sin(t * 0.7 + k)})`);
    if (n.length < 2) return;
    const hi = this.hover ?? this.drag, hiI = hi ? n.indexOf(hi) : -1, lit = new Set<number>();
    if (hiI >= 0) for (const [i, j] of this.edges) if (j === hiI) { lit.add(i); for (const [i2, j2] of this.edges) if (i2 === i) lit.add(j2); }
    c.globalCompositeOperation = 'lighter'; c.lineWidth = 1;
    for (const [i, j] of this.edges) {
      const a = n[i], b = n[j], on = hiI >= 0 && lit.has(i) && (j === hiI || lit.has(j));
      c.strokeStyle = on ? rgba(b.soul!.color, 0.7) : 'rgba(167,194,202,.07)'; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    }
    c.setLineDash([2, 6]);
    for (const p of n) if (p.soul) { c.strokeStyle = `rgba(255,255,255,${p === hi ? 0.4 : 0.06})`; c.beginPath(); c.moveTo(n[0].x, n[0].y); c.lineTo(p.x, p.y); c.stroke(); }
    c.setLineDash([]);
    n.forEach((p, i) => {
      const dim = hiI >= 0 && i !== hiI && !lit.has(i) && !p.me ? 0.3 : 1;
      if (p.kind) { dot(p.x, p.y, lit.has(i) ? 3.5 : p.n > 1 ? 2.8 : 2, rgba(TIE_COL[p.kind], 0.85 * dim)); return; }
      const col = p.me ? '#ffffff' : p.soul!.color, tw = 0.8 + 0.2 * Math.sin(t * 2 + i), R = p.r * 3.2 * tw;
      const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, R); g.addColorStop(0, rgba(col, 0.5 * dim)); g.addColorStop(1, rgba(col, 0));
      c.fillStyle = g; c.beginPath(); c.arc(p.x, p.y, R, 0, 7); c.fill();
      dot(p.x, p.y, p.r * 0.55, `rgba(255,255,255,${dim})`);
    });
    c.globalCompositeOperation = 'source-over'; c.font = `700 12px ${this.font}`; c.textAlign = 'center';
    n.forEach((p, i) => {
      if (p.kind) return;
      c.fillStyle = `rgba(230,244,247,${hiI >= 0 && i !== hiI && !lit.has(i) && !p.me ? 0.3 : 0.92})`;
      c.fillText(p.me ? 'You' : p.soul!.name, p.x, p.y + p.r * 1.6 + 13);
    });
  }
}

export default function SoulsConstellation({ souls, ties }: { souls: DbSoul[]; ties: SoulTie[] }) {
  const router = useRouter();
  const hostRef = useRef<HTMLDivElement | null>(null), canvasRef = useRef<HTMLCanvasElement | null>(null), tipRef = useRef<HTMLDivElement | null>(null);
  const skyRef = useRef<Sky | null>(null), downAt = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const host = hostRef.current, cv = canvasRef.current; if (!host || !cv) return;
    const sk = new Sky(cv, host); skyRef.current = sk;
    return () => { sk.destroy(); skyRef.current = null; };
  }, []);
  useEffect(() => { skyRef.current?.setData(souls, ties); }, [souls, ties]);

  const at = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const tip = () => {
    const sk = skyRef.current, el = tipRef.current, host = hostRef.current; if (!sk || !el || !host) return;
    const p = sk.drag ? null : sk.hover; host.style.cursor = sk.drag ? 'grabbing' : p ? 'pointer' : '';
    if (!p?.soul) { el.hidden = true; return; }
    el.hidden = false; el.style.setProperty('--x', `${Math.max(120, Math.min(host.clientWidth - 120, p.x))}px`); el.style.setProperty('--y', `${p.y - p.r - 6}px`);
    (el.children[0] as HTMLElement).textContent = p.soul.name;
    (el.children[1] as HTMLElement).textContent = sk.tally(p) || 'Nothing linked yet';
  };
  const kinds = [...new Set(ties.map(t => t.kind))];

  return (
    <div
      ref={hostRef}
      className={s.sky}
      onPointerDown={e => { const [x, y] = at(e); downAt.current = { x, y }; if (skyRef.current?.grab(x, y)) e.currentTarget.setPointerCapture(e.pointerId); tip(); }}
      onPointerMove={e => { const [x, y] = at(e); skyRef.current?.pointer(x, y); tip(); }}
      onPointerUp={e => {
        const sk = skyRef.current, d = downAt.current; downAt.current = null; if (!sk) return;
        const [x, y] = at(e), p = sk.drag; sk.release();
        if (p?.soul && d && Math.hypot(x - d.x, y - d.y) < 6) router.push(`/souls/${p.soul.id}`);
        tip();
      }}
      onPointerLeave={() => { skyRef.current?.leave(); tip(); }}
    >
      <canvas ref={canvasRef} className={s.skyCanvas} role="img"
        aria-label={`Your people as a constellation: ${souls.map(x => x.name).join(', ')}. The cards below link to each of them.`} />
      <div ref={tipRef} className={s.skyTip} hidden><b /><span /></div>
      {kinds.length > 0 && (
        <ul className={s.skyKey} aria-hidden>
          {kinds.map(k => <li key={k} style={{ ['--c' as string]: TIE_COL[k] }}>{KIND_LABEL[k][1]}</li>)}
        </ul>
      )}
      <span className={s.skyHint} aria-hidden>Hover someone · drag them around · click to open</span>
    </div>
  );
}

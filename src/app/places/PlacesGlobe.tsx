'use client';
// The Places globe: a world she can spin. Places she's been are bright pins (bigger the more she's been),
// places she wants to go are softer pulsing rings, and gold arcs join the places she's been in the order she
// visited them, with a light travelling along each. Drag to spin (flick it and it keeps going), hover a pin
// to see it, click to fly there and open its details. Plain canvas 2D; the land is a small built-in map.
import React, { useEffect, useRef, useState } from 'react';
import type { DbPlace } from '@/lib/db';
import { LAND_B64, LAND_W, LAND_H } from './landMask';
import s from './places.module.css';

type Pinned = DbPlace & { lat: number; lng: number };
type Show = 'all' | 'been' | 'wish';
const PINK = '#f472b6', CYAN = '#22d3ee', GOLD = '#fbbf24';
const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const D = Math.PI / 180;

let landCache: [number, number][] | null = null;
/** Land cells as [lat, lng], every other one (enough for a dotted look). */
function land() {
  if (landCache) return landCache;
  const raw = atob(LAND_B64), out: [number, number][] = [];
  for (let y = 0; y < LAND_H; y++) for (let x = 0; x < LAND_W; x++) {
    const i = y * LAND_W + x;
    if ((x + y) % 2 === 0 && (raw.charCodeAt(i >> 3) >> (7 - (i & 7))) & 1) out.push([89.25 - y * 1.5, -179.25 + x * 1.5]);
  }
  return (landCache = out);
}

class Globe {
  private ctx: CanvasRenderingContext2D | null;
  private pins: Pinned[] = []; private trips: [Pinned, Pinned][] = [];
  show: Show = 'all';
  hover: Pinned | null = null; target: Pinned | null = null;
  private yaw = 0; private pitch = 0.3; private spin = 0.002;
  private w = 0; private h = 0; private dpr = 1; private t = 0; private last = 0; private font = 'sans-serif';
  private drag = false; private px = 0; private py = 0; private vx = 0;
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

  setPlaces(places: DbPlace[]) {
    const first = this.pins.length === 0;
    this.pins = places.filter((p): p is Pinned => p.lat != null && p.lng != null);
    const visited = this.pins.filter(p => !p.wishlist && p.visit_date).sort((a, b) => (a.visit_date ?? '').localeCompare(b.visit_date ?? ''));
    this.trips = visited.slice(1).map((p, i) => [visited[i], p]);
    if (first && this.pins.length) {   // start facing the place she's been most
      const home = [...this.pins].sort((a, b) => (b.wishlist ? 0 : b.visits ?? 1) - (a.wishlist ? 0 : a.visits ?? 1))[0];
      this.yaw = -home.lng * D; this.pitch = Math.max(-1, Math.min(1, home.lat * D * 0.8));
    }
    if (this.hover && !this.pins.includes(this.hover)) this.hover = null;
    this.kick();
  }
  flyTo(p: Pinned | null) { this.target = p; this.kick(); }

  down(x: number, y: number) { this.drag = true; this.px = x; this.py = y; this.vx = 0; this.target = null; }
  move(x: number, y: number) {
    if (this.drag) { const dx = x - this.px, dy = y - this.py; this.px = x; this.py = y; this.vx = dx; this.yaw += dx * 0.006; this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch + dy * 0.004)); this.hover = null; this.kick(); return; }
    let best: Pinned | null = null, bd = 16;
    for (const p of this.pins) { if (!this.shows(p)) continue; const [px, py, z] = this.proj(p.lat, p.lng); if (z > 0) { const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = p; } } }
    this.hover = best; this.kick();
  }
  up() { if (this.drag) { this.drag = false; this.spin = Math.max(-0.08, Math.min(0.08, this.vx * 0.006)); } }
  leave() { this.drag = false; this.hover = null; }
  pinAt(p: Pinned) { const [x, y] = this.proj(p.lat, p.lng); return { x, y }; }

  private shows(p: Pinned) { return this.show === 'all' || (this.show === 'been') === !p.wishlist; }
  private proj(la: number, lo: number): [number, number, number] {
    const R0 = Math.min(this.w, this.h) * 0.42, phi = la * D, lam = lo * D + this.yaw;
    const x = Math.cos(phi) * Math.sin(lam), y = Math.sin(phi), z = Math.cos(phi) * Math.cos(lam);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), y2 = y * cp - z * sp, z2 = y * sp + z * cp;
    return [this.w / 2 + x * R0, this.h / 2 - y2 * R0, z2];
  }
  private resize() {
    this.font = getComputedStyle(this.host).fontFamily || this.font;
    const r = this.host.getBoundingClientRect(); this.w = r.width; this.h = r.height; this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(this.w * this.dpr)); this.canvas.height = Math.max(1, Math.round(this.h * this.dpr)); this.kick();
  }
  private sync = () => {
    const moving = !this.reduced || this.drag || !!this.target;
    const on = this.w > 0 && this.seen && !document.hidden && moving;
    if (on) { if (this.raf === null) { this.last = 0; this.raf = requestAnimationFrame(this.tick); } }
    else if (this.raf !== null) { cancelAnimationFrame(this.raf); this.raf = null; }
  };
  private kick() { this.sync(); if (this.raf === null) this.draw(); }
  private tick = (now: number) => {
    this.raf = null; const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60; this.last = now; const f = dt * 60;
    if (!this.reduced) this.t += dt;
    if (this.target) {
      let d = -this.target.lng * D - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * 0.07 * f; this.pitch += (this.target.lat * D * 0.8 - this.pitch) * 0.07 * f; this.spin = 0;
      if (Math.abs(d) < 0.002 && this.reduced) this.target = null;
    } else if (!this.drag && !this.reduced) {
      if (!this.hover) this.yaw += this.spin * f;
      this.spin += ((this.spin < 0 ? -0.002 : 0.002) - this.spin) * 0.02 * f;
    }
    this.draw(); this.sync();
  };

  private draw() {
    const c = this.ctx; if (!c || !this.w) return;
    const { w, h, t } = this, R0 = Math.min(w, h) * 0.42;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = '#020c12'; c.fillRect(0, 0, w, h);
    const glow = (x: number, y: number, r: number, col: string, a: number) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
    const dot = (x: number, y: number, r: number, col: string) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, Math.max(0.1, r), 0, 7); c.fill(); };
    for (let k = 0; k < 90; k++) dot((k * 97.3) % w, (k * 53.7) % h, 0.8, `rgba(200,230,255,${0.2 + 0.2 * Math.sin(t + k)})`);
    glow(w / 2, h / 2, R0 * 1.25, CYAN, 0.18);
    const og = c.createRadialGradient(w / 2 - R0 * 0.3, h / 2 - R0 * 0.3, R0 * 0.1, w / 2, h / 2, R0); og.addColorStop(0, '#0d3a4c'); og.addColorStop(1, '#041820');
    c.fillStyle = og; c.beginPath(); c.arc(w / 2, h / 2, R0, 0, 7); c.fill(); c.strokeStyle = 'rgba(34,211,238,.35)'; c.lineWidth = 1.5; c.stroke();
    for (const [la, lo] of land()) { const [x, y, z] = this.proj(la, lo); if (z > 0) dot(x, y, 1.1 + z * 0.5, `rgba(110,231,183,${0.25 + z * 0.55})`); }
    c.globalCompositeOperation = 'lighter';
    const lifted = (la: number, lo: number, u: number): [number, number, number] => { const [x, y, z] = this.proj(la, lo), k = 1 + Math.sin(u * Math.PI) * 0.12; return [w / 2 + (x - w / 2) * k, h / 2 + (y - h / 2) * k, z]; };
    if (this.show !== 'wish') this.trips.forEach(([A, B], i) => {
      c.beginPath(); let on = false;
      for (let s2 = 0; s2 <= 40; s2++) {
        const u = s2 / 40, [x, y, z] = lifted(A.lat + (B.lat - A.lat) * u, A.lng + (B.lng - A.lng) * u, u);
        if (z > -0.1) { if (on) c.lineTo(x, y); else c.moveTo(x, y); on = true; } else on = false;
      }
      c.strokeStyle = rgba(GOLD, 0.5); c.lineWidth = 1.5; c.stroke();
      const u = (((t * 0.3 + i * 0.37) % 1) + 1) % 1, [x, y, z] = lifted(A.lat + (B.lat - A.lat) * u, A.lng + (B.lng - A.lng) * u, u);
      if (z > 0) glow(x, y, 6, GOLD, 0.9);
    });
    for (const p of this.pins) {
      if (!this.shows(p)) continue; const [x, y, z] = this.proj(p.lat, p.lng); if (z <= 0) continue;
      const hv = this.hover === p || this.target === p, n = p.visits ?? 1;
      if (!p.wishlist) { glow(x, y, 10 + Math.min(10, n * 1.5) + (hv ? 6 : 0), PINK, 0.7); dot(x, y, 2.5 + Math.min(4, n * 0.5), '#fff'); }
      else { const pr = (((t * 0.8 + p.lat * 0.1) % 1) + 1) % 1; c.strokeStyle = rgba(CYAN, 1 - pr); c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 4 + pr * 14, 0, 7); c.stroke(); dot(x, y, hv ? 4 : 2.5, CYAN); }
      if (hv) { c.globalCompositeOperation = 'source-over'; c.fillStyle = '#e6f4f7'; c.font = `700 12px ${this.font}`; c.textAlign = 'center'; c.fillText(p.name, x, y + 22); c.globalCompositeOperation = 'lighter'; }
    }
    c.globalCompositeOperation = 'source-over';
  }
}

export default function PlacesGlobe({ places, selected, onSelect }: { places: DbPlace[]; selected: DbPlace | null; onSelect: (p: DbPlace | null) => void }) {
  const hostRef = useRef<HTMLDivElement | null>(null), canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gRef = useRef<Globe | null>(null);
  const [show, setShow] = useState<Show>('all');
  const [tip, setTip] = useState<{ p: DbPlace; x: number; y: number } | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const host = hostRef.current, cv = canvasRef.current; if (!host || !cv) return;
    const g = new Globe(cv, host); gRef.current = g;
    return () => { g.destroy(); gRef.current = null; };
  }, []);
  useEffect(() => { gRef.current?.setPlaces(places); }, [places]);
  useEffect(() => { const g = gRef.current; if (g) { g.show = show; g.hover = null; } }, [show]);
  useEffect(() => { const g = gRef.current; if (!g) return; g.flyTo(selected && selected.lat != null && selected.lng != null ? selected as Pinned : null); }, [selected]);

  const at = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const been = places.filter(p => !p.wishlist).length, pinned = places.filter(p => p.lat != null && p.lng != null).length;

  return (
    <div
      ref={hostRef}
      className={s.globe}
      onPointerDown={e => { if ((e.target as HTMLElement).closest('button')) return; const [x, y] = at(e); down.current = { x, y }; gRef.current?.down(x, y); e.currentTarget.setPointerCapture(e.pointerId); setTip(null); }}
      onPointerMove={e => {
        const g = gRef.current; if (!g) return; const [x, y] = at(e); g.move(x, y);
        const hv = down.current ? null : g.hover; setTip(hv ? { p: hv, ...g.pinAt(hv) } : null);
        e.currentTarget.style.cursor = down.current ? 'grabbing' : hv ? 'pointer' : 'grab';
      }}
      onPointerUp={e => {
        const g = gRef.current, d = down.current; down.current = null; if (!g || !d) return;
        const [x, y] = at(e); g.up();
        if (Math.hypot(x - d.x, y - d.y) < 6) { g.move(x, y); if (g.hover) onSelect(g.hover); }
      }}
      onPointerLeave={() => { gRef.current?.leave(); setTip(null); }}
    >
      <canvas ref={canvasRef} className={s.globeCanvas} role="img"
        aria-label={`A globe of your places: ${been} visited and ${places.length - been} on your list. The list view shows them all.`} />
      <div className={s.globeShow} role="radiogroup" aria-label="Which places">
        {([['all', 'Everything'], ['been', 'Been'], ['wish', 'Want to go']] as const).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={show === k} className={show === k ? s.globeOn : ''} onClick={() => setShow(k)}>{l}</button>
        ))}
      </div>
      <span className={s.globeCount}>{been} been · {places.length - been} to go{pinned < places.length ? ` · ${places.length - pinned} without an address` : ''}</span>
      {tip && (
        <div className={s.globeTip} style={{ ['--x' as string]: `${tip.x}px`, ['--y' as string]: `${tip.y}px` }}>
          <b>{tip.p.name}</b>
          <span>{tip.p.wishlist ? 'On your want-to-go list' : `Been ${tip.p.visits ?? 1} time${(tip.p.visits ?? 1) > 1 ? 's' : ''}`}</span>
        </div>
      )}
      <span className={s.globeHint} aria-hidden>Drag to spin · click a pin</span>
    </div>
  );
}

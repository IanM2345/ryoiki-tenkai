'use client';
// The shelf above the letters: each unopened letter is a glass capsule that slowly fills with light as its
// opening day gets closer (little motes circle it, fewer as the day nears, and cracks show in the last week).
// A letter that's ready glows gold; clicking it bursts the capsule open and then opens the letter.
import React, { useEffect, useRef } from 'react';
import type { DbCapsule } from '@/lib/db';
import { parseLocalDate, fmtDate } from '@/lib/dates';
import s from './capsules.module.css';

const DAY = 86_400_000;
const GOLD = '#fbbf24', PINK = '#f472b6', VIOLET = '#a78bfa', CYAN = '#22d3ee';
const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

interface Cap { l: DbCapsule; p: number; left: number; ready: boolean; open: number; burst: { x: number; y: number; vx: number; vy: number; l: number; c: string }[] }

class Shelf {
  private ctx: CanvasRenderingContext2D | null;
  caps: Cap[] = [];
  hover: Cap | null = null;
  private w = 0; private h = 0; private dpr = 1; private font = 'sans-serif'; private t = 0; private last = 0; private mx = -1; private inside = false;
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

  setLetters(list: DbCapsule[], today: string) {
    const prev = new Map(this.caps.map(c => [c.l.id, c])), now = parseLocalDate(today).getTime();
    this.caps = list.map(l => {
      const to = parseLocalDate(l.open_on).getTime(), from = parseLocalDate(l.created_at.slice(0, 10)).getTime();
      const left = Math.max(0, Math.round((to - now) / DAY)), p = Math.min(1, Math.max(0.03, (now - from) / Math.max(DAY, to - from)));
      const old = prev.get(l.id);
      return { l, p: left <= 0 ? 1 : p, left, ready: left <= 0, open: old?.open ?? 0, burst: old?.burst ?? [] };
    });
    this.sync(); this.draw();
  }
  pointer(x: number, y: number) { this.mx = x; this.inside = true; this.hover = this.hit(x, y); this.sync(); }
  leave() { this.inside = false; this.hover = null; }
  /** Bursts a ready capsule open; returns its letter. */
  crack(x: number, y: number): DbCapsule | null {
    const c = this.hit(x, y); if (!c || !c.ready || c.open) return null;
    c.open = 0.01; const g = this.geo(this.caps.indexOf(c));
    for (let k = 0; k < (this.reduced ? 0 : 140); k++) { const a = Math.random() * 6.28, sp = 2 + Math.random() * 7; c.burst.push({ x: g.x, y: g.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2, l: 1, c: k % 2 ? GOLD : PINK }); }
    this.sync(); return c.l;
  }
  /** Where a capsule sits, for the tooltip. */
  anchor(c: Cap) { const g = this.geo(this.caps.indexOf(c)); return { x: g.x, y: g.y - g.h / 2 }; }

  private geo(i: number) {
    const n = Math.max(this.caps.length, 3), w = Math.min(96, this.w / (n + 1)), gap = (this.w - this.caps.length * w) / (this.caps.length + 1);
    return { x: gap + i * (w + gap) + w / 2, y: this.h * 0.47, w, h: Math.min(this.h * 0.62, w * 2.4) };
  }
  private hit(x: number, y: number) {
    for (let i = 0; i < this.caps.length; i++) { const g = this.geo(i); if (Math.abs(x - g.x) < g.w / 2 && Math.abs(y - g.y) < g.h / 2 + 10) return this.caps[i]; }
    return null;
  }
  private resize() {
    this.font = getComputedStyle(this.host).fontFamily || this.font; const r = this.host.getBoundingClientRect(); this.w = r.width; this.h = r.height; this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(this.w * this.dpr)); this.canvas.height = Math.max(1, Math.round(this.h * this.dpr)); this.draw();
  }
  private busy() { return !this.reduced || this.caps.some(c => c.burst.length || (c.open > 0 && c.open < 1)); }
  private sync = () => {
    const on = this.w > 0 && this.seen && !document.hidden && this.caps.length > 0 && this.busy();
    if (on) { if (this.raf === null) { this.last = 0; this.raf = requestAnimationFrame(this.tick); } }
    else if (this.raf !== null) { cancelAnimationFrame(this.raf); this.raf = null; }
  };
  private tick = (now: number) => {
    this.raf = null; const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60; this.last = now;
    if (!this.reduced) this.t += dt;
    this.draw(); this.sync();
  };

  private draw() {
    const c = this.ctx; if (!c || !this.w) return;
    const t = this.t;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.clearRect(0, 0, this.w, this.h);
    const shelfY = this.h * 0.47 + Math.min(this.h * 0.62, 230) / 2 + 8;
    c.fillStyle = 'rgba(255,255,255,.06)'; c.fillRect(0, shelfY, this.w, 6);
    const glow = (x: number, y: number, r: number, col: string, a: number) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
    this.caps.forEach((cp, i) => {
      const g = this.geo(i), hv = this.hover === cp, col = cp.ready ? GOLD : cp.p > 0.75 ? PINK : cp.p > 0.4 ? VIOLET : CYAN;
      const lean = this.inside ? Math.max(-0.3, Math.min(0.3, (this.mx - g.x) / this.w)) : 0;
      if (cp.open > 0 && cp.open < 1) cp.open = Math.min(1, cp.open + 0.03);
      const w = g.w * 0.62, h = g.h, r = w / 2, lift = cp.open * 22;
      const body = () => { c.beginPath(); c.moveTo(-r, -h / 2 + r); c.arc(0, -h / 2 + r, r, Math.PI, 0); c.lineTo(r, h / 2 - r); c.arc(0, h / 2 - r, r, 0, Math.PI); c.closePath(); };
      c.save(); c.translate(g.x, g.y);
      // light inside, filled from the bottom, with a wave that leans towards the mouse
      c.save(); body(); c.clip();
      const top = h / 2 - h * cp.p, wave = Math.sin(t * 2 + i) * 3;
      const lg = c.createLinearGradient(0, top, 0, h / 2); lg.addColorStop(0, rgba(col, cp.ready ? 0.95 : 0.75)); lg.addColorStop(1, rgba(col, 0.25));
      c.fillStyle = lg; c.beginPath(); c.moveTo(-r, h / 2); c.lineTo(-r, top + wave + lean * 40); c.quadraticCurveTo(0, top - wave, r, top - wave - lean * 40); c.lineTo(r, h / 2); c.fill();
      glow(lean * r * 2, top + 6, r * 1.4, col, 0.35 * (0.6 + 0.4 * Math.sin(t * 3 + i)));
      c.restore();
      c.globalCompositeOperation = 'lighter';
      if (cp.ready || hv) glow(0, 0, h * 0.7, col, cp.ready ? 0.25 + 0.1 * Math.sin(t * 4) : 0.12);
      c.globalCompositeOperation = 'source-over';
      // the glass (its lid lifts off when it bursts)
      c.save(); c.translate(0, -lift); body(); c.restore();
      c.strokeStyle = `rgba(230,244,247,${hv ? 0.85 : 0.45})`; c.lineWidth = 2; c.stroke();
      c.fillStyle = 'rgba(255,255,255,.07)'; c.fill();
      c.strokeStyle = 'rgba(255,255,255,.3)'; c.lineWidth = 3; c.beginPath(); c.moveTo(-r * 0.55, -h / 2 + r); c.lineTo(-r * 0.55, h * 0.1); c.stroke();
      c.fillStyle = '#c9a77a'; c.fillRect(-r - 3, -3, w + 6, 6);
      const motes = Math.min(14, Math.ceil(cp.left / 30));
      for (let k = 0; k < motes; k++) { const a = t * (0.6 + k * 0.05) + k * 2.1; c.fillStyle = rgba(col, 0.8); c.beginPath(); c.arc(Math.cos(a) * (r + 12), Math.sin(a) * h * 0.45, 1.6, 0, 7); c.fill(); }
      if (cp.left > 0 && cp.left < 8) { c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-r * 0.2, -h * 0.1); c.lineTo(r * 0.1, 0); c.lineTo(-r * 0.1, h * 0.12); c.lineTo(r * 0.3, h * 0.2); c.stroke(); }
      c.restore();
      c.fillStyle = hv ? 'rgba(238,244,248,.95)' : 'rgba(200,214,222,.8)'; c.font = `700 12px ${this.font}`; c.textAlign = 'center';
      c.fillText(cp.ready ? 'Ready!' : cp.left === 1 ? 'Tomorrow' : `${cp.left} days`, g.x, g.y + h / 2 + 30);
      c.globalCompositeOperation = 'lighter';
      cp.burst = cp.burst.filter(b => b.l > 0);
      for (const b of cp.burst) { b.x += b.vx; b.y += b.vy; b.vy += 0.12; b.vx *= 0.98; b.l -= 0.012; glow(b.x, b.y, 6, b.c, b.l); }
      c.globalCompositeOperation = 'source-over';
    });
  }
}

/** Unopened letters, soonest first: ready ones, then the sealed ones (up to eight on the shelf). */
export default function CapsuleShelf({ letters, today, onOpen, label }: { letters: DbCapsule[]; today: string; onOpen: (l: DbCapsule) => void; label: (l: DbCapsule) => string }) {
  const hostRef = useRef<HTMLDivElement | null>(null), canvasRef = useRef<HTMLCanvasElement | null>(null), tipRef = useRef<HTMLDivElement | null>(null);
  const shelfRef = useRef<Shelf | null>(null);
  useEffect(() => {
    const host = hostRef.current, cv = canvasRef.current; if (!host || !cv) return;
    const sh = new Shelf(cv, host); shelfRef.current = sh;
    return () => { sh.destroy(); shelfRef.current = null; };
  }, []);
  useEffect(() => { shelfRef.current?.setLetters(letters, today); }, [letters, today]);

  const at = (e: React.PointerEvent | React.MouseEvent) => { const r = e.currentTarget.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const showTip = () => {
    const sh = shelfRef.current, tip = tipRef.current, host = hostRef.current; if (!sh || !tip || !host) return;
    const c = sh.hover; host.style.cursor = c?.ready ? 'pointer' : '';
    if (!c) { tip.hidden = true; return; }
    const a = sh.anchor(c); tip.hidden = false;
    tip.style.setProperty('--x', `${Math.max(110, Math.min(host.clientWidth - 110, a.x))}px`); tip.style.setProperty('--y', `${Math.max(66, a.y)}px`);   // keep it inside the shelf
    (tip.children[0] as HTMLElement).textContent = label(c.l);
    (tip.children[1] as HTMLElement).textContent = c.ready ? 'Ready to open. Click it!' : `Opens ${fmtDate(c.l.open_on)} · ${c.left === 1 ? 'tomorrow' : `${c.left} days to go`}`;
  };

  return (
    <div
      ref={hostRef}
      className={s.shelf}
      onPointerMove={e => { const [x, y] = at(e); shelfRef.current?.pointer(x, y); showTip(); }}
      onPointerLeave={() => { shelfRef.current?.leave(); if (tipRef.current) tipRef.current.hidden = true; }}
      onClick={e => { const [x, y] = at(e), l = shelfRef.current?.crack(x, y); if (l) { if (tipRef.current) tipRef.current.hidden = true; onOpen(l); } }}
    >
      <canvas ref={canvasRef} className={s.shelfCanvas} role="img"
        aria-label={`Your sealed letters as capsules: ${letters.map(l => `${label(l)}, ${l.open_on <= today ? 'ready to open' : `opens ${fmtDate(l.open_on)}`}`).join('; ')}`} />
      <div ref={tipRef} className={s.shelfTip} hidden><b /><span /></div>
    </div>
  );
}

'use client';
// The live sky behind the dashboard greeting. It follows the real time of day (dawn colours, a sun crossing
// the sky, sunset, then a moon and stars), and its clouds and horizon are tinted by the moods she's logged
// today. Clouds drift away from the cursor. Plain canvas 2D, redrawn gently; still for reduced motion.
import React, { useEffect, useRef } from 'react';
import s from './dashboard.module.css';

type Key = [number, string, string];
// sky colours through the day: [hour, top, horizon]
const KEYS: Key[] = [[0, '#050b1e', '#0b1533'], [5.5, '#1a1440', '#ff9a6b'], [7.5, '#3b82c4', '#ffd6a5'], [12, '#2f8fd8', '#a8e1ff'], [17, '#3a6fb0', '#ffc38a'], [19, '#2a1d4f', '#ff7a7a'], [21, '#0b1030', '#2a2050'], [24, '#050b1e', '#0b1533']];
const hex = (h: string) => { let x = h.replace('#', ''); if (x.length === 3) x = x.split('').map(c => c + c).join(''); const n = parseInt(x.slice(0, 6), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (a: string, b: string, k: number) => { const pa = hex(a), pb = hex(b); return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
const rgba = (h: string, a: number) => { const [r, g, b] = hex(h); return `rgba(${r},${g},${b},${a})`; };
const isHex = (c: string) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim());

export default function DaySky({ moods }: { moods: string[] }) {
  const hostRef = useRef<HTMLDivElement | null>(null), cvRef = useRef<HTMLCanvasElement | null>(null);
  const moodRef = useRef(moods);
  useEffect(() => { moodRef.current = moods; }, [moods]);

  useEffect(() => {
    const host = hostRef.current, cv = cvRef.current, c = cv?.getContext('2d'); if (!host || !cv || !c) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let W = 0, H = 0, dpr = 1, raf: number | null = null, seen = true, t = 0, last = 0, mx = -999, my = -999;
    const clouds = Array.from({ length: 7 }, (_, i) => ({ x: (i * 0.173 + 0.05) % 1.2, y: 0.14 + ((i * 0.37) % 0.42), s: 0.6 + ((i * 0.29) % 0.8), ox: 0 }));
    const resize = () => { const r = host.getBoundingClientRect(); W = r.width; H = r.height; dpr = Math.min(window.devicePixelRatio || 1, 2); cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr)); draw(); };
    const dot = (x: number, y: number, r: number, col: string) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
    const glow = (x: number, y: number, r: number, col: string, a: number) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };

    function draw() {
      if (!W || !c) return;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const now = new Date(), h = now.getHours() + now.getMinutes() / 60;
      const sun = Math.sin((h - 6) / 12 * Math.PI);
      let k = 0; while (KEYS[k + 1][0] < h) k++;
      const [h0, t0, b0] = KEYS[k], [h1, t1, b1] = KEYS[k + 1], u = (h - h0) / (h1 - h0);
      const cols = moodRef.current.filter(isHex), tint = cols[0] ?? '#22d3ee', tint2 = cols[1] ?? tint;
      const top = mix(mix(t0, t1, u), tint, 0.12), bot = mix(mix(b0, b1, u), tint2, 0.35);
      const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, top); g.addColorStop(1, bot); c.fillStyle = g; c.fillRect(0, 0, W, H);
      if (sun < 0.25) for (let i = 0; i < 90; i++) dot((i * 89.3) % W, (i * 37.1) % (H * 0.8), 0.9, `rgba(255,255,255,${(0.25 - sun) * (0.5 + 0.5 * Math.sin(t * 2 + i))})`);
      // the sun and moon cross the sky over the day
      const sx = W * (h / 24), sy = H * 0.98 - Math.max(-0.2, sun) * H * 0.8;
      if (sun > -0.2) { glow(sx, sy, 90, '#ffe7a3', 0.5); dot(sx, sy, 16, '#fff4cf'); }
      const mh = (h + 12) % 24, ms = Math.sin((mh - 6) / 12 * Math.PI), mxp = W * (mh / 24), myp = H * 0.98 - Math.max(-0.2, ms) * H * 0.8;
      if (ms > -0.2) { glow(mxp, myp, 50, '#cfe3ff', 0.3); dot(mxp, myp, 11, '#e8f0ff'); c.fillStyle = top; c.beginPath(); c.arc(mxp + 5, myp - 3, 9, 0, 7); c.fill(); }
      for (const cl of clouds) {
        if (!reduced) cl.x = (cl.x + 0.00012 * cl.s) % 1.2;
        let cx = (cl.x - 0.1) * W; const cy = cl.y * H;
        const d = Math.hypot(mx - cx, my - cy); if (d < 150) cl.ox += (cx - mx) / (d || 1) * (150 - d) * 0.004;
        cl.ox *= 0.96; cx += cl.ox * 30;
        const cc = mix(sun > 0 ? '#ffffff' : '#9aa6c8', tint, 0.35), a = sun > 0 ? 0.5 : 0.22;
        for (let q = 0; q < 5; q++) { c.fillStyle = rgba(cc, a * 0.5); c.beginPath(); c.ellipse(cx + (q - 2) * 22 * cl.s, cy + Math.abs(q - 2) * 5, 30 * cl.s, 16 * cl.s, 0, 0, 7); c.fill(); }
      }
      const hz = c.createLinearGradient(0, H * 0.6, 0, H); hz.addColorStop(0, rgba(tint2, 0)); hz.addColorStop(1, rgba(tint2, 0.3)); c.fillStyle = hz; c.fillRect(0, H * 0.6, W, H * 0.4);
      // hills, and a darkening at the bottom so the greeting stays readable
      c.fillStyle = 'rgba(6,24,32,.85)'; c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W; x += 16) c.lineTo(x, H - 16 - Math.sin(x * 0.012) * 9 - Math.sin(x * 0.033) * 5); c.lineTo(W, H); c.fill();
      const sh = c.createLinearGradient(0, H * 0.35, 0, H); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.35)'); c.fillStyle = sh; c.fillRect(0, 0, W, H);
    }
    const tick = (n: number) => {
      raf = null; const dt = last ? Math.min(0.05, (n - last) / 1000) : 1 / 60; last = n; t += dt;
      draw(); if (seen && !document.hidden && !reduced) raf = requestAnimationFrame(tick);
    };
    const start = () => { if (raf === null && seen && !document.hidden && !reduced) { last = 0; raf = requestAnimationFrame(tick); } };
    const stop = () => { if (raf !== null) cancelAnimationFrame(raf); raf = null; };
    const ro = new ResizeObserver(resize); ro.observe(host);
    const io = new IntersectionObserver(es => { seen = es.some(e => e.isIntersecting); if (seen) start(); else stop(); }); io.observe(host);
    const vis = () => { if (document.hidden) stop(); else start(); }; document.addEventListener('visibilitychange', vis);
    const parent = host.parentElement;
    const onMove = (e: PointerEvent) => { const r = host.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top; };
    const onLeave = () => { mx = my = -999; };
    parent?.addEventListener('pointermove', onMove); parent?.addEventListener('pointerleave', onLeave);
    const minute = setInterval(() => { if (reduced) draw(); }, 60_000);   // keep the still sky on time
    resize(); start();
    return () => { stop(); ro.disconnect(); io.disconnect(); clearInterval(minute); document.removeEventListener('visibilitychange', vis); parent?.removeEventListener('pointermove', onMove); parent?.removeEventListener('pointerleave', onLeave); };
  }, []);

  return <div ref={hostRef} className={s.sky} aria-hidden><canvas ref={cvRef} className={s.skyCanvas} /></div>;
}

'use client';
// Today's ring on the Tasks page, and the sparks that fly into it. Ticking a task off sends a little trail of
// light (in the task's priority colour) from its checkbox into the ring, which fills up for the day; unticking
// sends it back. Finishing the whole day sets the ring off in a small burst. The sparks are drawn on one
// see-through canvas over the page that only runs while something is flying.
import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { PartyPopper } from 'lucide-react';
import s from './tasks.module.css';

export interface DayRingHandle {
  /** A spark trail between a point on screen (client coordinates) and the ring. */
  fly: (from: { x: number; y: number }, color: string, back: boolean) => void;
}

interface Spark { ax: number; ay: number; bx: number; by: number; u: number; col: string; off: number }
interface Bit { x: number; y: number; vx: number; vy: number; l: number; col: string }

/** A CSS colour (including var(--x)) as something canvas understands. */
function resolve(col: string) {
  const m = col.match(/^var\((--[\w-]+)\)$/);
  return m ? getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() || '#ff8c00' : col;
}

export default function DayRing({ done, total, ref }: { done: number; total: number; ref?: React.Ref<DayRingHandle> }) {
  const ringRef = useRef<HTMLDivElement | null>(null), cvRef = useRef<HTMLCanvasElement | null>(null);
  const sparks = useRef<Spark[]>([]), bits = useRef<Bit[]>([]), raf = useRef<number | null>(null);
  const wasAll = useRef(false), armed = useRef(false);   // armed once she ticks something, so a finished day doesn't burst on load
  const reduced = useRef(false);

  const centre = () => { const r = ringRef.current?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width * 0.42 } : null; };

  const loop = () => {
    raf.current = null;
    const cv = cvRef.current, c = cv?.getContext('2d'); if (!cv || !c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2), W = window.innerWidth, H = window.innerHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); c.globalCompositeOperation = 'lighter';
    const blob = (x: number, y: number, r: number, col: string, a: number) => { c.globalAlpha = Math.max(0, a); c.shadowColor = col; c.shadowBlur = r * 2.2; c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
    sparks.current = sparks.current.filter(sp => sp.u < 1);
    for (const sp of sparks.current) {
      sp.u += 0.028; if (sp.u < 0) continue;
      const e = sp.u * sp.u * (3 - 2 * sp.u), mx = (sp.ax + sp.bx) / 2 + sp.off, my = Math.min(sp.ay, sp.by) - 90;
      const x = (1 - e) ** 2 * sp.ax + 2 * (1 - e) * e * mx + e * e * sp.bx, y = (1 - e) ** 2 * sp.ay + 2 * (1 - e) * e * my + e * e * sp.by;
      blob(x, y, 3.2, sp.col, 1 - Math.max(0, sp.u - 0.85) * 5);
    }
    bits.current = bits.current.filter(b => b.l > 0);
    for (const b of bits.current) { b.x += b.vx; b.y += b.vy; b.vy += 0.1; b.vx *= 0.985; b.l -= 0.013; blob(b.x, b.y, 2.4, b.col, b.l); }
    c.globalAlpha = 1; c.shadowBlur = 0;
    if (sparks.current.length || bits.current.length) raf.current = requestAnimationFrame(loop);
  };
  const run = () => { if (raf.current === null) raf.current = requestAnimationFrame(loop); };

  useImperativeHandle(ref, () => ({
    fly(from, color, back) {
      armed.current = true;
      const ring = centre(); if (!ring || reduced.current) return;
      const col = resolve(color);
      // the spark lands where the ring's coloured arc ends
      const frac = back ? done / Math.max(1, total) : (done + 1) / Math.max(total, done + 1), ang = -Math.PI / 2 + Math.min(1, frac) * Math.PI * 2;
      const to = { x: ring.x + Math.cos(ang) * ring.r, y: ring.y + Math.sin(ang) * ring.r };
      const [a, b] = back ? [to, from] : [from, to];
      for (let k = 0; k < 14; k++) sparks.current.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, u: -k * 0.03, col, off: (Math.random() - 0.5) * 70 });
      run();
    },
  }));

  useEffect(() => { reduced.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches; return () => { if (raf.current !== null) cancelAnimationFrame(raf.current); }; }, []);

  // the whole day done: a burst from the ring (only when it becomes complete, not on load)
  useEffect(() => {
    const all = total > 0 && done === total;
    if (all && !wasAll.current && armed.current && !reduced.current) {
      const t = setTimeout(() => {
        const ring = centre(); if (!ring) return;
        const cols = ['--or', '--pu-l', '--gr', '--red'].map(v => resolve(`var(${v})`));
        for (let k = 0; k < 110; k++) { const a = Math.random() * 6.28, sp = 2 + Math.random() * 6; bits.current.push({ x: ring.x, y: ring.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.5, l: 1, col: cols[k % cols.length] }); }
        run();
      }, 550);
      wasAll.current = true;
      return () => clearTimeout(t);
    }
    wasAll.current = all;
  }, [done, total]); // eslint-disable-line react-hooks/exhaustive-deps

  const pct = total ? done / total : 0, R = 30, C = 2 * Math.PI * R;
  const label = total === 0 ? 'Nothing due today' : done === total ? 'All done for today!' : `${done} of ${total} done today`;
  return (
    <div className={s.day}>
      <div ref={ringRef} className={`${s.ring} ${total > 0 && done === total ? s.ringFull : ''}`} role="img" aria-label={label}>
        <svg viewBox="0 0 72 72" aria-hidden>
          <defs>
            <linearGradient id="dayRingGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="var(--or)" /><stop offset="55%" stopColor="var(--pu-l)" /><stop offset="100%" stopColor="var(--gr)" />
            </linearGradient>
          </defs>
          <circle cx="36" cy="36" r={R} className={s.ringTrack} />
          <circle cx="36" cy="36" r={R} className={s.ringArc} stroke="url(#dayRingGrad)" strokeDasharray={C} strokeDashoffset={C * (1 - pct)} transform="rotate(-90 36 36)" />
        </svg>
        <span className={s.ringNum}>{total ? `${done}/${total}` : <PartyPopper size={18} strokeWidth={1.75} />}</span>
      </div>
      <div className={s.dayText}>
        <span className={s.dayTitle}>{label}</span>
        <span className={s.daySub}>{total === 0 ? 'Add something above, or enjoy the calm.' : done === total ? 'Every task for today is ticked off.' : `${total - done} still to go. Tick one off to light up the ring.`}</span>
      </div>
      <canvas ref={cvRef} className={s.sparks} aria-hidden />
    </div>
  );
}

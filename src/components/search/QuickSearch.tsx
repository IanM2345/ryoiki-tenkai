'use client';
// Quick search: press Ctrl + K (or / when not typing), click Search in the sidebar, or tap the search button
// on a phone, and a search box opens over whatever page she's on. It searches everything (journal, people,
// ideas, tasks, places...), jumps to any page by name, and can do a few things straight away (add a task for
// today, write in the journal, log a mood). Arrow keys move, Enter opens, Esc closes.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Search, CornerDownLeft, ArrowRight, Plus, PenLine, Cloudy, History, X, type LucideIcon } from 'lucide-react';
import s from './quickSearch.module.css';
import { SPACES, TOOLS, YOU } from '@/components/layout/navItems';
import { OPEN_QUICK_SEARCH } from '@/lib/quickSearch';
import { ensureSession } from '@/lib/supabase';
import { addTask } from '@/lib/db';
import { localDateStr } from '@/lib/dates';
import { SECTION_BY_KEY, MIN_CHARS, snippet, loadSearchItems, searchItems, type SearchItem } from '@/lib/searchIndex';


const RECENT_KEY = 'yw-quick-recent';
const STALE_MS = 60_000;          // gather everything again if it's older than a minute
const PER_GROUP = 6;

interface Row {
  id: string;
  group: string;
  title: string;
  sub?: string;
  Icon: LucideIcon;
  color?: string;
  href?: string;
  run?: () => void | Promise<void>;
}
interface Recent { title: string; sub?: string; href: string; icon: string }

const PAGES = [...SPACES, ...TOOLS, ...YOU].filter(p => p.href !== '/search');
const ICONS: Record<string, LucideIcon> = Object.fromEntries([...PAGES.map(p => [p.href, p.icon]), ...Object.values(SECTION_BY_KEY).map(x => [x.key, x.Icon])]);

function readRecent(): Recent[] {
  try { const r = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(r) ? r.slice(0, 5) : []; } catch { return []; }
}
function saveRecent(r: Recent) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([r, ...readRecent().filter(x => x.href !== r.href || x.title !== r.title)].slice(0, 5))); } catch { /* storage blocked */ }
}
const isTyping = (el: EventTarget | null) => { const t = el as HTMLElement | null; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); };

function Hl({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase(), out: React.ReactNode[] = [];
  let from = 0, i = lower.indexOf(q);
  while (i >= 0) { if (i > from) out.push(text.slice(from, i)); out.push(<mark key={i} className={s.mark}>{text.slice(i, i + q.length)}</mark>); from = i + q.length; i = lower.indexOf(q, from); }
  if (from < text.length) out.push(text.slice(from));
  return <>{out}</>;
}

export default function QuickSearch() {
  const router = useRouter(), pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState('');
  const [items, setItems] = useState<SearchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const loadedAt = useRef(0), inputRef = useRef<HTMLInputElement | null>(null), listRef = useRef<HTMLDivElement | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const hidden = pathname.startsWith('/login') || pathname.startsWith('/reset-password');

  const refresh = useCallback(async () => {
    if (Date.now() - loadedAt.current < STALE_MS) return;
    setLoading(true);
    try {
      if (!(await ensureSession())) return;
      const { items: all } = await loadSearchItems();
      setItems(all); loadedAt.current = Date.now();
    } catch { /* the page's own search still works; leave what we had */ } finally { setLoading(false); }
  }, []);

  const show = useCallback(() => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setRecent(readRecent()); setRaw(''); setActive(0); setNote(null); setOpen(true);
    refresh();
  }, [refresh]);
  const hide = useCallback(() => { setOpen(false); returnFocus.current?.focus?.({ preventScroll: true }); }, []);

  // Ctrl/Cmd + K from anywhere, "/" when not typing (the Search page keeps its own "/"), and the sidebar's event
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (open) hide(); else show(); return; }
      if (!open && e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target) && pathname !== '/search') { e.preventDefault(); show(); }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_QUICK_SEARCH, show);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(OPEN_QUICK_SEARCH, show); };
  }, [hidden, open, show, hide, pathname]);

  // closes itself when she moves to another page
  const [shownOn, setShownOn] = useState(pathname);
  if (shownOn !== pathname) { setShownOn(pathname); if (open) setOpen(false); }

  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);
  // the page behind doesn't scroll while it's open
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  const q = raw.trim().toLowerCase();
  const go = useCallback((href: string) => { hide(); router.push(href); }, [hide, router]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const page = (p: typeof PAGES[number]): Row => ({ id: `page:${p.href}`, group: 'Go to', title: p.label, Icon: p.icon, href: p.href });
    if (!q) {
      recent.forEach((r, i) => out.push({ id: `recent:${i}`, group: 'Recent', title: r.title, sub: r.sub, Icon: ICONS[r.icon] ?? History, href: r.href }));
      out.push(
        { id: 'act:journal', group: 'Do something', title: 'Write in your journal', Icon: PenLine, href: '/journal/new' },
        { id: 'act:mood', group: 'Do something', title: 'Log how you feel', Icon: Cloudy, href: '/mood' },
        { id: 'act:task', group: 'Do something', title: 'Add a task for today', sub: 'Type it here first', Icon: Plus, run: () => { setNote('Type the task, then press Enter on “Add task”.'); inputRef.current?.focus(); } },
      );
      PAGES.slice(0, 8).forEach(p => out.push(page(p)));
      return out;
    }
    const text = raw.trim();
    PAGES.filter(p => p.label.toLowerCase().includes(q)).slice(0, 4).forEach(p => out.push(page(p)));
    // results come first, so Enter opens the best match; adding it as a task is a deliberate pick below them
    if (q.length >= MIN_CHARS) {
      const per = new Map<string, number>();
      for (const it of searchItems(items, q)) {
        const n = per.get(it.section) ?? 0; if (n >= PER_GROUP) continue; per.set(it.section, n + 1);
        const sec = SECTION_BY_KEY[it.section];
        out.push({ id: `item:${it.id}`, group: sec.label, title: it.title, sub: it.preview, Icon: sec.Icon, color: sec.color, href: it.href });
      }
    }
    out.push({
      id: 'act:addtask', group: 'Do something', title: `Add task: “${text}”`, sub: 'For today', Icon: Plus,
      run: async () => {
        try {
          if (!(await ensureSession())) return;
          const today = localDateStr();
          await addTask({ text, priority: 'medium', due_date: today, created_date: today });
          loadedAt.current = 0; setNote(`Added “${text}” to today’s tasks.`); setRaw(''); setActive(0);
        } catch { setNote('Could not add that task. Try again from the Tasks page.'); }
      },
    });
    if (q.length >= MIN_CHARS) out.push({ id: 'all', group: '', title: `See every result for “${text}”`, Icon: Search, href: `/search?q=${encodeURIComponent(text)}` });
    return out;
  }, [q, raw, items, recent]);

  const pick = (r: Row | undefined) => {
    if (!r) return;
    if (r.href && !r.id.startsWith('act:') && r.id !== 'all') saveRecent({ title: r.title, sub: r.group && r.group !== 'Recent' && r.group !== 'Go to' ? r.group : r.sub, href: r.href, icon: r.id.startsWith('page:') ? r.href : Object.values(SECTION_BY_KEY).find(x => x.label === r.group)?.key ?? '' });
    if (r.run) { r.run(); return; }
    if (r.href) go(r.href);
  };

  const sel = Math.min(active, Math.max(0, rows.length - 1));
  useEffect(() => { listRef.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((sel + 1) % Math.max(1, rows.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((sel - 1 + rows.length) % Math.max(1, rows.length)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(rows[sel]); }
    else if (e.key === 'Escape') { e.preventDefault(); if (raw) { setRaw(''); setActive(0); } else hide(); }
    else if (e.key === 'Tab') e.preventDefault();   // focus stays in the search box
  };

  if (hidden) return null;
  let lastGroup = '';
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <>
      <button type="button" className={s.mobileBtn} onClick={show} aria-label="Search everything">
        <Search size={19} strokeWidth={2} />
      </button>
      {open && (
        <div className={s.backdrop} onMouseDown={e => { if (e.target === e.currentTarget) hide(); }}>
          <div className={s.panel} role="dialog" aria-modal="true" aria-label="Quick search" onKeyDown={onKey}>
            <div className={s.inputRow}>
              <Search size={19} strokeWidth={2} className={s.inputIcon} aria-hidden />
              <input
                ref={inputRef}
                className={s.input}
                value={raw}
                onChange={e => { setRaw(e.target.value); setActive(0); setNote(null); }}
                placeholder="Search everything, or go anywhere"
                role="combobox"
                aria-expanded="true"
                aria-controls="qs-list"
                aria-activedescendant={rows[sel] ? `qs-${sel}` : undefined}
                aria-autocomplete="list"
                autoComplete="off"
                spellCheck={false}
              />
              {raw
                ? <button type="button" className={s.clear} onClick={() => { setRaw(''); setActive(0); inputRef.current?.focus(); }} aria-label="Clear"><X size={16} strokeWidth={2.25} /></button>
                : <kbd className={s.kbd}>Esc</kbd>}
            </div>
            {loading && !items.length && <div className={s.loadingBar} aria-hidden />}
            {note && <p className={s.note} role="status">{note}</p>}
            <div ref={listRef} id="qs-list" className={s.list} role="listbox" aria-label="Results">
              {q.length > 0 && q.length < MIN_CHARS && <p className={s.hint}>Keep typing to search your things.</p>}
              {q.length >= MIN_CHARS && !loading && rows.every(r => !r.id.startsWith('item:')) && <p className={s.hint}>Nothing of yours matches “{raw.trim()}”.</p>}
              {rows.map((r, i) => {
                const head = r.group !== lastGroup ? r.group : null; lastGroup = r.group;
                return (
                  <React.Fragment key={r.id}>
                    {head && <div className={s.group} role="presentation">{head}</div>}
                    <div
                      id={`qs-${i}`}
                      data-i={i}
                      role="option"
                      aria-selected={i === sel}
                      className={`${s.row} ${i === sel ? s.rowOn : ''} ${r.id === 'all' ? s.rowAll : ''}`}
                      style={r.color ? { ['--c' as string]: r.color } : undefined}
                      onMouseMove={() => { if (i !== sel) setActive(i); }}
                      onClick={() => pick(r)}
                    >
                      <span className={s.rowIcon}><r.Icon size={16} strokeWidth={2} /></span>
                      <span className={s.rowText}>
                        <span className={s.rowTitle}><Hl text={snippet(r.title, q, 80)} q={q} /></span>
                        {r.sub && <span className={s.rowSub}><Hl text={snippet(r.sub, q, 110)} q={q} /></span>}
                      </span>
                      {i === sel && <span className={s.enter} aria-hidden>{r.id.startsWith('page:') ? <ArrowRight size={14} /> : <CornerDownLeft size={14} />}</span>}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
            <div className={s.foot} aria-hidden>
              <span><kbd className={s.kbd}>↑</kbd><kbd className={s.kbd}>↓</kbd> move</span>
              <span><kbd className={s.kbd}>Enter</kbd> open</span>
              <span><kbd className={s.kbd}>{mac ? '⌘' : 'Ctrl'} K</kbd> open or close from any page</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

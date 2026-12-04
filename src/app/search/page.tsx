'use client';
import React, { useState, useRef, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, X, ChevronRight, SearchX } from 'lucide-react';
import s from './search.module.css';
import { Stars, Pill, Topbar, Toast, useToast } from '@/components/ui';
import SoulAvatar from '@/components/souls/SoulAvatar';
import { ensureSession } from '@/lib/supabase';
import {
  SECTIONS, SECTION_BY_KEY, MIN_CHARS, PER_SECTION, snippet, loadSearchItems, type SectionKey, type SearchItem,
} from '@/lib/searchIndex';

function Hl({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  const out: React.ReactNode[] = [];
  let from = 0;
  let i = lower.indexOf(q);
  while (i >= 0) {
    if (i > from) out.push(text.slice(from, i));
    out.push(<mark key={i} className={s.mark}>{text.slice(i, i + q.length)}</mark>);
    from = i + q.length;
    i = lower.indexOf(q, from);
  }
  if (from < text.length) out.push(text.slice(from));
  return <>{out}</>;
}

function isTyping(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

export default function SearchPage() {
  const router = useRouter();
  const [raw, setRaw]         = useState('');
  const [q, setQ]             = useState('');
  const [filter, setFilter]   = useState<'all' | SectionKey>('all');
  const [items, setItems]     = useState<SearchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const inp = useRef<HTMLInputElement>(null);
  const [toast, show] = useToast();

  // Arriving from quick search's "See every result": start with that search.
  useEffect(() => {
    const start = new URLSearchParams(window.location.search).get('q');
    if (!start) return;
    const t = setTimeout(() => setRaw(start), 0);
    return () => clearTimeout(t);
  }, []);

  // Debounce typing.
  useEffect(() => {
    const t = setTimeout(() => setQ(raw.trim().toLowerCase()), 150);
    return () => clearTimeout(t);
  }, [raw]);

  // "/" focuses the search box from anywhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      e.preventDefault();
      inp.current?.focus();
      inp.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        if (!(await ensureSession())) return;
        const { items: all, failed } = await loadSearchItems();
        setItems(all);
        if (failed) show('Some sections could not be loaded.', 'var(--red)');
      } catch {
        show('Could not load your things to search.', 'var(--red)');
      } finally {
        setLoading(false);
      }
    })();
  }, [show]);

  const counts = useMemo(() => {
    const c = Object.fromEntries(SECTIONS.map(x => [x.key, 0])) as Record<SectionKey, number>;
    items.forEach(i => { c[i.section]++; });
    return c;
  }, [items]);

  const active = q.length >= MIN_CHARS;

  const matches = useMemo(() => active
    ? items.filter(e => `${e.title}\n${e.preview}\n${e.extra}`.toLowerCase().includes(q))
    : [], [items, q, active]);

  const grouped = useMemo(() => SECTIONS
    .map(sec => {
      const list = matches.filter(m => m.section === sec.key);
      // Title hits first.
      list.sort((a, b) => Number(b.title.toLowerCase().includes(q)) - Number(a.title.toLowerCase().includes(q)));
      return { ...sec, list };
    })
    .filter(g => g.list.length > 0), [matches, q]);

  const visible = filter === 'all' ? grouped : grouped.filter(g => g.key === filter);
  const shownCount = visible.reduce((a, g) => a + g.list.length, 0);
  const firstHit = visible[0]?.list[0];

  const pickFilter = (k: 'all' | SectionKey) => { setFilter(k); inp.current?.focus({ preventScroll: true }); };

  const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && raw) { e.preventDefault(); setRaw(''); }
    if (e.key === 'Enter' && firstHit) { e.preventDefault(); router.push(firstHit.href); }
  };

  const sub = loading
    ? 'Gathering your world'
    : items.length ? `${items.length} things you can search` : 'Nothing to search yet';

  return (
    <div className={s.page}>
      <Topbar title="Search" sub={sub} maxWidth={820} />

      <div className={s.wrap}>
        <div className={s.searchBox}>
          <Search size={20} strokeWidth={2} className={s.searchIcon} aria-hidden />
          <input
            ref={inp}
            autoFocus
            type="search"
            className={s.searchInput}
            placeholder={loading ? 'Loading' : 'Search everything'}
            aria-label="Search everything"
            value={raw}
            onChange={e => setRaw(e.target.value)}
            onKeyDown={onInputKey}
          />
          {raw ? (
            <button type="button" className={s.clearBtn} onClick={() => { setRaw(''); inp.current?.focus(); }} aria-label="Clear search">
              <X size={16} strokeWidth={2.25} />
            </button>
          ) : (
            <kbd className={s.kbd} aria-hidden>/</kbd>
          )}
        </div>

        {active && !loading && (
          <div className={s.filters} role="group" aria-label="Filter by section">
            <Pill active={filter === 'all'} onClick={() => pickFilter('all')}>All {matches.length}</Pill>
            {grouped.map(g => (
              <Pill key={g.key} active={filter === g.key} onClick={() => pickFilter(g.key)}>
                <g.Icon size={14} strokeWidth={2} /> {g.label} {g.list.length}
              </Pill>
            ))}
          </div>
        )}

        <div aria-live="polite" className={s.srOnly}>
          {active && !loading ? `${shownCount} result${shownCount === 1 ? '' : 's'}` : ''}
        </div>

        {loading ? (
          <div className={s.intro}>
            <div className={s.countGrid}>
              {SECTIONS.map(x => <div key={x.key} className={`skeleton ${s.skel}`} />)}
            </div>
          </div>
        ) : !active ? (
          <div className={s.intro}>
            <p className={s.introMsg}>
              {raw.trim().length > 0
                ? 'Keep going, one more letter and the search begins.'
                : 'Looking for something? Start typing and matches show up as you go.'}
            </p>
            <p className={s.introHint}>Press <kbd className={s.kbdInline}>/</kbd> anywhere on this page to jump back here, and Enter to open the top result.</p>
            <div className={s.countGrid}>
              {SECTIONS.map(x => (
                <button key={x.key} type="button" className={s.countCard} style={{ ['--c' as string]: x.color }}
                  onClick={() => pickFilter(x.key)} aria-pressed={filter === x.key}
                  aria-label={`Search only ${x.label}, ${counts[x.key]} items`}>
                  <span className={s.countIcon}><x.Icon size={17} strokeWidth={2} /></span>
                  <span className={s.countNum}>{counts[x.key]}</span>
                  <span className={s.countLabel}>{x.label}</span>
                </button>
              ))}
            </div>
            {filter !== 'all' && (
              <p className={s.introHint}>
                Searching only {SECTION_BY_KEY[filter].label}.{' '}
                <button type="button" className={s.linkBtn} onClick={() => pickFilter('all')}>Search everything</button>
              </p>
            )}
          </div>
        ) : visible.length === 0 ? (
          <div className={s.intro}>
            <span className={s.emptyIcon}><SearchX size={26} strokeWidth={1.75} /></span>
            <p className={s.introMsg}>
              Nothing matches &ldquo;{raw.trim()}&rdquo;{filter !== 'all' ? ` in ${SECTION_BY_KEY[filter].label}` : ''}.
            </p>
            {filter !== 'all' && (
              <button type="button" className={s.linkBtn} onClick={() => pickFilter('all')}>Search everything instead</button>
            )}
          </div>
        ) : visible.map(g => {
          const limited = filter === 'all' && g.list.length > PER_SECTION;
          const list = limited ? g.list.slice(0, PER_SECTION) : g.list;
          return (
            <section key={g.key} className={s.group} style={{ ['--c' as string]: g.color }} aria-labelledby={`sec-${g.key}`}>
              <header className={s.groupHead}>
                <h2 id={`sec-${g.key}`} className={s.groupTitle}><g.Icon size={16} strokeWidth={2} /> {g.label}</h2>
                <span className={s.groupCount}>{g.list.length}</span>
              </header>
              <ul className={s.list}>
                {list.map(item => (
                  <li key={item.id}>
                    <Link href={item.href} className={s.result}>
                      {item.soul
                        ? <span className={s.avatar}><SoulAvatar soul={item.soul} size={34} /></span>
                        : <span className={s.resultIcon}><g.Icon size={16} strokeWidth={2} /></span>}
                      <span className={s.resultText}>
                        <span className={s.resultTitle}><Hl text={snippet(item.title, q, 90)} q={q} /></span>
                        {item.preview && (
                          <span className={s.resultPreview}><Hl text={snippet(item.preview, q, 140)} q={q} /></span>
                        )}
                      </span>
                      {item.rating > 0 && <span className={s.resultStars}><Stars n={item.rating} size={11} /></span>}
                      <ChevronRight size={16} strokeWidth={2} className={s.chev} aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
              {limited && (
                <button type="button" className={s.moreBtn} onClick={() => pickFilter(g.key)}>
                  Show all {g.list.length} in {g.label} <ChevronRight size={14} strokeWidth={2.25} />
                </button>
              )}
            </section>
          );
        })}
      </div>

      {toast && <Toast msg={toast.msg} color={toast.color} />}
    </div>
  );
}

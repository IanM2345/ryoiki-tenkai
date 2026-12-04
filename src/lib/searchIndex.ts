// Everything she can search for, gathered from every part of the site. Used by the Search page and by the
// quick search (Ctrl + K) that opens over any page.
import {
  Search, NotebookPen, Library, ListChecks, Lightbulb, ListVideo, MapPin, Star, Users, Route, GraduationCap, Brush,
} from 'lucide-react';
import {
  getJournalEntries, getLibrary, getTasks, getIdeas, getQueue, getPlaces, getRatings, getSouls, getRoutes, getStudyNodes, getSketches,
} from '@/lib/db';
import type { DbSoul } from '@/lib/db';
import { fmtDate } from '@/lib/dates';
import { routeTitle } from '@/lib/routing';

export type SectionKey = 'journal' | 'library' | 'tasks' | 'ideas' | 'queue' | 'places' | 'routes' | 'learn' | 'sketches' | 'ratings' | 'souls';

export const SECTIONS: { key: SectionKey; label: string; Icon: typeof Search; color: string }[] = [
  { key: 'journal', label: 'Journal', Icon: NotebookPen, color: 'var(--or)' },
  { key: 'souls',   label: 'Souls',   Icon: Users,       color: 'var(--pu-g)' },
  { key: 'library', label: 'Library', Icon: Library,     color: 'var(--pu-l)' },
  { key: 'ideas',   label: 'Ideas',   Icon: Lightbulb,   color: 'var(--yellow)' },
  { key: 'tasks',   label: 'Tasks',   Icon: ListChecks,  color: 'var(--gr)' },
  { key: 'queue',   label: 'Queue',   Icon: ListVideo,   color: 'var(--blue)' },
  { key: 'places',  label: 'Places',  Icon: MapPin,      color: 'var(--red)' },
  { key: 'routes',  label: 'Routes',  Icon: Route,       color: 'var(--or)' },
  { key: 'learn',   label: 'Learn',   Icon: GraduationCap, color: 'var(--pu-l)' },
  { key: 'sketches', label: 'Sketchbook', Icon: Brush,   color: 'var(--or)' },
  { key: 'ratings', label: 'Ratings', Icon: Star,        color: 'var(--or)' },
];
export const SECTION_BY_KEY = Object.fromEntries(SECTIONS.map(x => [x.key, x])) as Record<SectionKey, typeof SECTIONS[number]>;

export interface SearchItem {
  id:      string;
  section: SectionKey;
  title:   string;
  preview: string;
  extra:   string;   // searchable but not shown (tags etc.)
  rating:  number;
  href:    string;
  soul?:   DbSoul;
}

export const MIN_CHARS = 2;
export const PER_SECTION = 5;
const cap = (t: string) => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
const join = (...parts: (string | null | undefined)[]) => parts.map(p => (p ?? '').trim()).filter(Boolean).join(' · ');
const oneLine = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim();

/** Cut long text so the first match stays visible. */
export function snippet(text: string, q: string, max: number): string {
  if (text.length <= max) return text;
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  if (i < 0 || i + q.length < max - 10) return text.slice(0, max).trimEnd() + '…';
  const start = Math.max(0, i - 40);
  const end = Math.min(text.length, start + max);
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '');
}

/** Loads everything searchable. `failed` is true when some sections couldn't be loaded. */
export async function loadSearchItems(): Promise<{ items: SearchItem[]; failed: boolean }> {
  let failed = false;
  const safe = <T,>(p: Promise<T[]>) => p.catch(() => { failed = true; return [] as T[]; });
  const [journal, library, tasks, ideas, queue, places, ratings, souls, routes, study, sketches] = await Promise.all([
    safe(getJournalEntries()), safe(getLibrary()), safe(getTasks()), safe(getIdeas()),
    safe(getQueue()), safe(getPlaces()), safe(getRatings()), safe(getSouls()),
    getRoutes().catch(() => []), // quietly empty until the routes update is applied
    getStudyNodes().catch(() => []),
    getSketches().catch(() => []),   // quietly empty until the drawings update is applied
  ]);

  const all: SearchItem[] = [
    ...journal.map(e => ({
      id: `J-${e.id}`, section: 'journal' as const,
      title: e.title || 'Untitled entry',
      preview: join(e.entry_date ? fmtDate(e.entry_date) : '', oneLine(e.body)),
      extra: (e.tags ?? []).join(' '), rating: 0, href: `/journal/${e.id}`,
    })),
    ...souls.map(e => ({
      id: `S-${e.id}`, section: 'souls' as const,
      title: e.name,
      preview: join(e.role, oneLine(e.description)),
      extra: `${(e.tags ?? []).join(' ')} ${e.notes ?? ''}`, rating: 0, href: `/souls/${e.id}`, soul: e,
    })),
    ...library.map(e => ({
      id: `L-${e.id}`, section: 'library' as const,
      title: e.title,
      preview: join(cap(e.type), e.meta, oneLine(e.notes)),
      extra: `${(e.tags ?? []).join(' ')} ${e.url ?? ''}`, rating: e.rating ?? 0, href: '/library',
    })),
    ...ideas.map(e => ({
      id: `I-${e.id}`, section: 'ideas' as const,
      title: e.title,
      preview: join(cap(e.status), oneLine(e.body)),
      extra: (e.tags ?? []).join(' '), rating: 0, href: '/ideas',
    })),
    ...tasks.map(t => ({
      id: `T-${t.id}`, section: 'tasks' as const,
      title: t.text,
      preview: join(t.done ? 'Done' : `${cap(t.priority)} priority`, t.due_date ? `Due ${fmtDate(t.due_date)}` : ''),
      extra: '', rating: 0, href: '/tasks',
    })),
    ...queue.map(e => ({
      id: `Q-${e.id}`, section: 'queue' as const,
      title: e.title,
      preview: join(cap(e.tab), e.meta, oneLine(e.notes)),
      extra: '', rating: 0, href: '/queue',
    })),
    ...places.map(e => ({
      id: `P-${e.id}`, section: 'places' as const,
      title: e.name,
      preview: join(e.address, oneLine(e.notes)),
      extra: (e.tags ?? []).join(' '), rating: e.rating ?? 0, href: '/places',
    })),
    ...routes.map(e => ({
      id: `RT-${e.id}`, section: 'routes' as const,
      title: routeTitle(e),
      preview: join((e.stops ?? []).map(x => (x.here ? 'Your location' : x.name)).filter(Boolean).join(', '), oneLine(e.notes)),
      extra: `${(e.tags ?? []).join(' ')} ${(e.stops ?? []).map(x => `${x.address ?? ''} ${x.note ?? ''}`).join(' ')}`, rating: 0, href: `/routes/${e.id}`,
    })),
    ...study.map(e => ({
      id: `ST-${e.id}`, section: 'learn' as const,
      title: e.title,
      preview: join(e.summary, oneLine(e.notes)),
      extra: e.notes ?? '', rating: 0, href: `/learn/${e.id}`,
    })),
    ...sketches.filter(e => e.title).map(e => ({
      id: `D-${e.id}`, section: 'sketches' as const,
      title: e.title, preview: `Drawing · ${fmtDate(e.updated_at.slice(0, 10))}`,
      extra: '', rating: 0, href: '/draw',
    })),
    ...ratings.map(e => ({
      id: `R-${e.id}`, section: 'ratings' as const,
      title: e.title,
      preview: join(e.category, oneLine(e.notes)),
      extra: '', rating: e.rating ?? 0, href: '/ratings',
    })),
  ];
  return { items: all, failed };
}

/** Items matching a (lower-case) query, title matches first within each section, in section order. */
export function searchItems(items: SearchItem[], q: string): SearchItem[] {
  const hits = items.filter(e => `${e.title}\n${e.preview}\n${e.extra}`.toLowerCase().includes(q));
  const order = Object.fromEntries(SECTIONS.map((x, i) => [x.key, i])) as Record<SectionKey, number>;
  return hits.sort((a, b) => order[a.section] - order[b.section] || Number(b.title.toLowerCase().includes(q)) - Number(a.title.toLowerCase().includes(q)));
}


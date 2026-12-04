/**
 * db.ts — typed query functions for every yourworld table.
 *
 * Every function:
 *  - Returns typed data or throws an error (never silently swallows)
 *  - Uses the authenticated user's session (RLS enforces user_id)
 *  - Uses snake_case column names matching the Supabase schema
 */

import { supabase, sessionUser, SIGNED_OUT } from './supabase';

// ─── HELPER ──────────────────────────────────────────────────
// Unwrap Supabase response — throw on error, return data
function unwrap<T>(data: T | null, error: unknown): T {
  if (error) throw error;
  return data as T;
}

// ================================================================
//  AUTH
// ================================================================

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getSession() {
  const { data: { session } } = await supabase.auth.getSession();
  return session;
}

export async function getUser() {
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

// ================================================================
//  USER SETTINGS
// ================================================================

export interface DbUserSettings {
  user_id:              string;
  first_login:          boolean;
  theme_bg:             string;
  theme_accent:         string;
  theme_secondary:      string;
  theme_text:           string;
  theme_font:           string;
  theme_font_size:      number;
  
  password_reset_done:  boolean;
  first_login_done:     boolean;
  whats_new_seen?:      string | null;   // which What's new video she has watched
}

export async function getSettings(): Promise<DbUserSettings | null> {
  const { data, error } = await supabase
    .from('user_settings')
    .select('*')
    .single();
    if (error && error.code === 'PGRST116') return null;
    return unwrap(data, error);
}

export async function saveSettings(settings: Partial<Omit<DbUserSettings, 'user_id'>>) {
  const user = await sessionUser();
  if (!user) throw new Error(SIGNED_OUT);
  const { data, error } = await supabase
    .from('user_settings')
    .upsert({ user_id: user.id, ...settings })
    .select()
    .single();
  return unwrap(data, error);
}

// ================================================================
//  TASKS
// ================================================================

export interface DbTask {
  id:           string;
  user_id:      string;
  text:         string;
  done:         boolean;
  done_at:      string | null;  // date string YYYY-MM-DD
  priority:     'high' | 'medium' | 'low';
  due_date:     string | null;  // date string YYYY-MM-DD
  due_time?:    string | null;  // 'HH:MM' or 'HH:MM:SS', her local time (null = any time that day)
  remind_before?: number[];     // minutes before due to send a push; 0 = at the time
  reminders_sent?: number[];    // which reminders have gone out
  created_date: string;
  created_at:   string;
  updated_at:   string;
}

export async function getTasks(): Promise<DbTask[]> {
  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .order('created_at', { ascending: false });
  return unwrap(data, error) ?? [];
}

export async function addTask(task: {
  text: string;
  priority: 'high' | 'medium' | 'low';
  due_date?: string | null;
  due_time?: string | null;
  remind_before?: number[];
  created_date: string;
}): Promise<DbTask> {
  // Only send the time fields when used, so adding plain tasks works before the update is applied.
  if (!task.due_time) delete task.due_time;
  if (!task.remind_before?.length) delete task.remind_before;
  const { data, error } = await supabase
    .from('tasks')
    .insert(task)
    .select()
    .single();
  return unwrap(data, error);
}

export async function updateTask(id: string, updates: Partial<Pick<DbTask, 'text' | 'done' | 'done_at' | 'priority' | 'due_date' | 'due_time' | 'remind_before' | 'reminders_sent'>>): Promise<DbTask> {
  const { data, error } = await supabase
    .from('tasks')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deleteTask(id: string): Promise<void> {
  const { error } = await supabase.from('tasks').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('task', id);
}

export async function clearDoneTasks(): Promise<void> {
  const { error } = await supabase.from('tasks').delete().eq('done', true);
  if (error) throw error;
}

// ================================================================
//  JOURNAL ENTRIES
// ================================================================

export interface DbJournalEntry {
  id:         string;
  user_id:    string;
  title:      string;
  body:       string;
  mood:       string | null;
  pinned:     boolean;
  tags:       string[];
  entry_date: string;
  entry_time: string | null;
  created_at: string;
  updated_at: string;
}

export async function getJournalEntries(): Promise<DbJournalEntry[]> {
  const { data, error } = await supabase
    .from('journal_entries')
    .select('*')
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false });
  return unwrap(data, error) ?? [];
}

export async function getJournalEntry(id: string): Promise<DbJournalEntry> {
  const { data, error } = await supabase
    .from('journal_entries')
    .select('*')
    .eq('id', id)
    .single();
  return unwrap(data, error);
}

export async function addJournalEntry(entry: {
  title: string;
  body: string;
  mood?: string | null;
  pinned?: boolean;
  tags?: string[];
  entry_date: string;
  entry_time?: string | null;
}): Promise<DbJournalEntry> {
  const { data, error } = await supabase
    .from('journal_entries')
    .insert(entry)
    .select()
    .single();
  return unwrap(data, error);
}

export async function updateJournalEntry(id: string, updates: Partial<Omit<DbJournalEntry, 'id' | 'user_id' | 'created_at' | 'updated_at'>>): Promise<DbJournalEntry> {
  const { data, error } = await supabase
    .from('journal_entries')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deleteJournalEntry(id: string): Promise<void> {
  const { error } = await supabase.from('journal_entries').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('journal', id);
}

// Link/unlink souls to a journal entry
export async function setJournalEntrySouls(entryId: string, soulIds: string[]): Promise<void> {
  // Delete existing links first
  const { error: delError } = await supabase
    .from('journal_entry_souls')
    .delete()
    .eq('journal_entry_id', entryId);
  if (delError) throw delError;

  // Insert new links if any
  if (soulIds.length > 0) {
    const { error } = await supabase
      .from('journal_entry_souls')
      .insert(soulIds.map(soul_id => ({ journal_entry_id: entryId, soul_id })));
    if (error) throw error;
  }
}

export async function getJournalEntrySoulIds(entryId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('journal_entry_souls')
    .select('soul_id')
    .eq('journal_entry_id', entryId);
  const rows = unwrap(data, error) ?? [];
  return rows.map((r: { soul_id: string }) => r.soul_id);
}

// ================================================================
//  LIBRARY
// ================================================================

export interface DbLibraryEntry {
  id:         string;
  user_id:    string;
  type:       'link' | 'media' | 'place' | 'note' | 'idea';
  title:      string;
  meta:       string | null;
  url:        string | null;
  rating:     number;
  notes:      string | null;
  tags:       string[];
  created_at: string;
  updated_at: string;
  image_url?:  string | null;
}

export async function getLibrary(): Promise<DbLibraryEntry[]> {
  const { data, error } = await supabase
    .from('library')
    .select('*')
    .order('created_at', { ascending: false });
  return unwrap(data, error) ?? [];
}

export async function addLibraryEntry(entry: {
  type: DbLibraryEntry['type'];
  title: string;
  meta?: string | null;
  url?: string | null;
  rating?: number;
  notes?: string | null;
  tags?: string[];
}): Promise<DbLibraryEntry> {
  const { data, error } = await supabase
    .from('library')
    .insert(entry)
    .select()
    .single();
  return unwrap(data, error);
}

export async function updateLibraryEntry(id: string, updates: Partial<Omit<DbLibraryEntry, 'id' | 'user_id' | 'created_at' | 'updated_at'>>): Promise<DbLibraryEntry> {
  const { data, error } = await supabase
    .from('library')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deleteLibraryEntry(id: string): Promise<void> {
  const { error } = await supabase.from('library').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('library', id);
}

// ================================================================
//  IDEAS
// ================================================================

export interface DbIdea {
  id:         string;
  user_id:    string;
  title:      string;
  body:       string;
  status:     'thinking' | 'planning' | 'doing' | 'done';
  priority:   'high' | 'medium' | 'low';
  tags:       string[];
  created_at: string;
  updated_at: string;
}

export async function getIdeas(): Promise<DbIdea[]> {
  const { data, error } = await supabase
    .from('ideas')
    .select('*')
    .order('created_at', { ascending: false });
  return unwrap(data, error) ?? [];
}

export async function addIdea(idea: {
  title: string;
  body?: string;
  status?: DbIdea['status'];
  priority?: DbIdea['priority'];
  tags?: string[];
}): Promise<DbIdea> {
  const { data, error } = await supabase
    .from('ideas')
    .insert(idea)
    .select()
    .single();
  return unwrap(data, error);
}

export async function updateIdea(id: string, updates: Partial<Omit<DbIdea, 'id' | 'user_id' | 'created_at' | 'updated_at'>>): Promise<DbIdea> {
  const { data, error } = await supabase
    .from('ideas')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deleteIdea(id: string): Promise<void> {
  const { error } = await supabase.from('ideas').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('idea', id);
}

// ================================================================
//  QUEUE
// ================================================================

export interface DbQueueItem {
  notes:      string | null;
  due_date?:  string | null;
  id:         string;
  user_id:    string;
  tab:        'watch' | 'listen' | 'read' | 'explore';
  title:      string;
  meta:       string | null;
  status:     'todo' | 'progress' | 'done';
  pct:        number;
  color:      string;
  added_date: string;
  created_at: string;
  updated_at: string;
}

export async function getQueue(): Promise<DbQueueItem[]> {
  const { data, error } = await supabase
    .from('queue')
    .select('*')
    .order('created_at', { ascending: false });
  return unwrap(data, error) ?? [];
}

export async function addQueueItem(item: {
  tab: DbQueueItem['tab'];
  title: string;
  meta?: string | null;
  status?: DbQueueItem['status'];
  pct?: number;
  color?: string;
  added_date?: string;
  notes?: string | null;
}): Promise<DbQueueItem> {
  const { data, error } = await supabase
    .from('queue')
    .insert(item)
    .select()
    .single();
  return unwrap(data, error);
}

export async function updateQueueItem(id: string, updates: Partial<Omit<DbQueueItem, 'id' | 'user_id' | 'created_at' | 'updated_at'>>): Promise<DbQueueItem> {
  const { data, error } = await supabase
    .from('queue')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deleteQueueItem(id: string): Promise<void> {
  const { error } = await supabase.from('queue').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('queue', id);
}

// ================================================================
//  PLACES
// ================================================================

export interface DbPlace {
  id:         string;
  user_id:    string;
  name:       string;
  address:    string | null;
  lat:        number | null;
  lng:        number | null;
  visit_date: string | null;
  visits:     number;
  rating:     number;
  notes:      string | null;
  tags:       string[];
  wishlist:   boolean;
  created_at: string;
  updated_at: string;
  image_url?:  string | null;
}

export async function getPlaces(): Promise<DbPlace[]> {
  const { data, error } = await supabase
    .from('places')
    .select('*')
    .order('created_at', { ascending: false });
  return unwrap(data, error) ?? [];
}

export async function addPlace(place: {
  name: string;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  visit_date?: string | null;
  visits?: number;
  rating?: number;
  notes?: string | null;
  tags?: string[];
  wishlist?: boolean;
  image_url?: string | null;
}): Promise<DbPlace> {
  const { data, error } = await supabase
    .from('places')
    .insert(place)
    .select()
    .single();
  return unwrap(data, error);
}

export async function updatePlace(id: string, updates: Partial<Omit<DbPlace, 'id' | 'user_id' | 'created_at' | 'updated_at'>>): Promise<DbPlace> {
  const { data, error } = await supabase
    .from('places')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deletePlace(id: string): Promise<void> {
  const { error } = await supabase.from('places').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('place', id);
}

// ================================================================
//  RATINGS
// ================================================================

export interface DbRating {
  id:         string;
  user_id:    string;
  title:      string;
  category:   string;
  rating:     number;
  notes:      string | null;
  created_at: string;
  updated_at: string;
}

export async function getRatings(): Promise<DbRating[]> {
  const { data, error } = await supabase
    .from('ratings')
    .select('*')
    .order('rating', { ascending: false })
    .order('created_at', { ascending: false });
  return unwrap(data, error) ?? [];
}

export async function addRating(rating: {
  title: string;
  category: string;
  rating: number;
  notes?: string | null;
}): Promise<DbRating> {
  const { data, error } = await supabase
    .from('ratings')
    .insert(rating)
    .select()
    .single();
  return unwrap(data, error);
}

export async function updateRating(id: string, updates: Partial<Omit<DbRating, 'id' | 'user_id' | 'created_at' | 'updated_at'>>): Promise<DbRating> {
  const { data, error } = await supabase
    .from('ratings')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deleteRating(id: string): Promise<void> {
  const { error } = await supabase.from('ratings').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('rating', id);
}

// ================================================================
//  SOULS
// ================================================================

export interface DbSoul {
  id:          string;
  user_id:     string;
  name:        string;
  emoji:       string;
  color:       string;
  role:        string | null;
  since:       string | null;
  description: string | null;
  notes:       string | null;
  tags:        string[];
  created_at:  string;
  updated_at:  string;
  image_url?:  string | null;
  birthday?:   string | null;   // YYYY-MM-DD; year 1904 = year unknown
}

export interface DbSoulMedia {
  id:         string;
  user_id:    string;
  soul_id:    string;
  kind:       'show' | 'music' | 'book' | 'film' | 'other';
  title:      string;
  meta:       string | null;
  created_at: string;
}

export async function getSouls(): Promise<DbSoul[]> {
  const { data, error } = await supabase
    .from('souls')
    .select('*')
    .order('created_at', { ascending: true });
  return unwrap(data, error) ?? [];
}

export async function getSoul(id: string): Promise<DbSoul> {
  const { data, error } = await supabase
    .from('souls')
    .select('*')
    .eq('id', id)
    .single();
  return unwrap(data, error);
}

export async function getSoulMedia(soulId: string): Promise<DbSoulMedia[]> {
  const { data, error } = await supabase
    .from('soul_media')
    .select('*')
    .eq('soul_id', soulId)
    .order('created_at', { ascending: true });
  return unwrap(data, error) ?? [];
}

export async function addSoul(soul: {
  name: string;
  emoji: string;
  color: string;
  role?: string | null;
  since?: string | null;
  description?: string | null;
  notes?: string | null;
  tags?: string[];
  image_url?: string | null;
  birthday?: string | null;
}): Promise<DbSoul> {
  const { data, error } = await supabase
    .from('souls')
    .insert(soul)
    .select()
    .single();
  return unwrap(data, error);
}

export async function updateSoul(id: string, updates: Partial<Omit<DbSoul, 'id' | 'user_id' | 'created_at' | 'updated_at'>>): Promise<DbSoul> {
  const { data, error } = await supabase
    .from('souls')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deleteSoul(id: string): Promise<void> {
  const { error } = await supabase.from('souls').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('soul', id);
}

export async function addSoulMedia(media: {
  soul_id: string;
  kind: DbSoulMedia['kind'];
  title: string;
  meta?: string | null;
}): Promise<DbSoulMedia> {
  const { data, error } = await supabase
    .from('soul_media')
    .insert(media)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deleteSoulMedia(id: string): Promise<void> {
  const { error } = await supabase.from('soul_media').delete().eq('id', id);
  if (error) throw error;
}

// ================================================================
//  MOOD
// ================================================================

export interface DbMoodDef {
  id:         string;
  user_id:    string;
  name:       string;
  color:      string;
  sort_order: number;
  created_at: string;
}

export interface DbMoodLog {
  id:            string;
  user_id:       string;
  mood_def_id:   string | null;
  feeling_name:  string;
  feeling_color: string;
  intensity:     number;
  note:          string | null;
  log_date:      string;
  log_time:      string | null;
  created_at:    string;
}

export async function getMoodDefs(): Promise<DbMoodDef[]> {
  const { data, error } = await supabase
    .from('mood_defs')
    .select('*')
    .order('sort_order', { ascending: true });
  return unwrap(data, error) ?? [];
}

export async function addMoodDef(def: {
  name: string;
  color: string;
  sort_order?: number;
}): Promise<DbMoodDef> {
  const { data, error } = await supabase
    .from('mood_defs')
    .insert(def)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deleteMoodDef(id: string): Promise<void> {
  const { error } = await supabase.from('mood_defs').delete().eq('id', id);
  if (error) throw error;
}

export async function getMoodLogs(date?: string): Promise<DbMoodLog[]> {
  let query = supabase
    .from('mood_logs')
    .select('*')
    .order('log_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (date) query = query.eq('log_date', date);

  const { data, error } = await query;
  return unwrap(data, error) ?? [];
}

export async function addMoodLog(log: {
  mood_def_id?: string | null;
  feeling_name: string;
  feeling_color: string;
  intensity: number;
  note?: string | null;
  log_date: string;
  log_time?: string | null;
}): Promise<DbMoodLog> {
  const { data, error } = await supabase
    .from('mood_logs')
    .insert(log)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deleteMoodLog(id: string): Promise<void> {
  const { error } = await supabase.from('mood_logs').delete().eq('id', id);
  if (error) throw error;
}

export interface DbSoulLink {
  id:         string;
  user_id:    string;
  soul_id:    string;
  table_name: 'library' | 'places' | 'ratings' | 'queue' | 'ideas';
  item_id:    string;
  item_title: string;
  item_meta:  string | null;
  created_at: string;
}

/** All links for a given soul (used on soul profile page) */
export async function getSoulLinks(soulId: string): Promise<DbSoulLink[]> {
  const { data, error } = await supabase
    .from('soul_links')
    .select('*')
    .eq('soul_id', soulId)
    .order('created_at', { ascending: true });
  return unwrap(data, error) ?? [];
}

/** All soul links for a specific item (used when opening edit modal) */
export async function getSoulLinksForItem(
  tableName: DbSoulLink['table_name'],
  itemId: string
): Promise<DbSoulLink[]> {
  const { data, error } = await supabase
    .from('soul_links')
    .select('*')
    .eq('table_name', tableName)
    .eq('item_id', itemId)
    .order('created_at', { ascending: true });
  return unwrap(data, error) ?? [];
}

/**
 * Sync soul links for an item — replaces ALL existing links for that item
 * with exactly the provided soulIds. Call after saving the item itself.
 *
 * @param tableName  which table the item belongs to
 * @param itemId     the item's uuid
 * @param itemTitle  denormalised title stored on each link row
 * @param itemMeta   denormalised subtitle/details (nullable)
 * @param soulIds    the full desired set of linked soul ids (empty = unlink all)
 */
export async function setSoulLinks(
  tableName: DbSoulLink['table_name'],
  itemId: string,
  itemTitle: string,
  itemMeta: string | null,
  soulIds: string[]
): Promise<void> {
  // Change only what differs, so a failure never wipes the existing links.
  const existing = await getSoulLinksForItem(tableName, itemId);
  const want = new Set(soulIds);
  const have = new Set(existing.map(l => l.soul_id));

  const toRemove = existing.filter(l => !want.has(l.soul_id)).map(l => l.id);
  const toAdd = soulIds.filter(id => !have.has(id));

  if (toAdd.length) {
    const { error } = await supabase.from('soul_links').insert(
      toAdd.map(soul_id => ({ soul_id, table_name: tableName, item_id: itemId, item_title: itemTitle, item_meta: itemMeta })),
    );
    if (error) throw error;
  }
  if (toRemove.length) {
    const { error } = await supabase.from('soul_links').delete().in('id', toRemove);
    if (error) throw error;
  }
  // Keep the copied title/subtitle current on links that stayed.
  const stale = existing.filter(l => want.has(l.soul_id) && (l.item_title !== itemTitle || l.item_meta !== itemMeta));
  if (stale.length) {
    const { error } = await supabase.from('soul_links')
      .update({ item_title: itemTitle, item_meta: itemMeta })
      .in('id', stale.map(l => l.id));
    if (error) throw error;
  }
}

/** One tie between a person and something of hers, for the Souls constellation. */
export interface SoulTie { soul_id: string; kind: DbSoulLink['table_name'] | 'journal'; item_id: string; title: string | null }

/** Every tie between her people and her things (linked items and journal @mentions), read only. */
export async function getSoulTies(): Promise<SoulTie[]> {
  const [links, mentions] = await Promise.all([
    supabase.from('soul_links').select('soul_id, table_name, item_id, item_title'),
    supabase.from('journal_entry_souls').select('soul_id, journal_entry_id'),
  ]);
  const a = (unwrap(links.data, links.error) ?? []) as { soul_id: string; table_name: DbSoulLink['table_name']; item_id: string; item_title: string }[];
  const b = (mentions.error ? [] : mentions.data ?? []) as { soul_id: string; journal_entry_id: string }[];
  return [
    ...a.map(l => ({ soul_id: l.soul_id, kind: l.table_name, item_id: l.item_id, title: l.item_title })),
    ...b.map(m => ({ soul_id: m.soul_id, kind: 'journal' as const, item_id: m.journal_entry_id, title: null })),
  ];
}

/** Remove every soul link that points at an item (call when the item is deleted). */
export async function deleteSoulLinksForItem(tableName: DbSoulLink['table_name'], itemId: string): Promise<void> {
  const { error } = await supabase.from('soul_links').delete().eq('table_name', tableName).eq('item_id', itemId);
  if (error) throw error;
}

// ================================================================
//  GAME SESSIONS
//  Append this block to the bottom of src/lib/db.ts
// ================================================================

export type GameType = 'tic' | 'sudoku' | 'chess' | 'battleship' | 'kadi' | 'matatu' | 'connect4' | 'memory' | 'wordle' | 'g2048' | 'wordsearch' | 'bao' | 'mahjongsol' | 'mahjong';
export type GameDifficulty = 'easy' | 'medium' | 'hard';
export type GameStatus = 'in_progress' | 'finished';
export type GameResult = 'win' | 'loss' | 'draw';

export interface DbGameSession {
  id:         string;
  user_id:    string;
  game_type:  GameType;
  difficulty: GameDifficulty;
  state:      Record<string, unknown> | null;
  status:     GameStatus;
  result:     GameResult | null;
  created_at: string;
  updated_at: string;
}

/** Get all finished sessions for a game type (for stats/leaderboard) */
export async function getGameHistory(gameType: GameType): Promise<DbGameSession[]> {
  const { data, error } = await supabase
    .from('game_sessions')
    .select('*')
    .eq('game_type', gameType)
    .eq('status', 'finished')
    .order('created_at', { ascending: false });
  return unwrap(data, error) ?? [];
}

/** Win/loss/draw counts per game type */
export async function getGameStats(gameType: GameType): Promise<{
  wins: number; losses: number; draws: number;
}> {
  const sessions = await getGameHistory(gameType);
  return {
    wins:   sessions.filter(s => s.result === 'win').length,
    losses: sessions.filter(s => s.result === 'loss').length,
    draws:  sessions.filter(s => s.result === 'draw').length,
  };
}

// ============================================================
// GALLERY — append these to the bottom of src/lib/db.ts
// ============================================================

export type GallerySource = 'library' | 'souls' | 'places' | 'gallery';

export interface GalleryImage {
  id:        string;
  image_url: string;
  title:     string;
  source:    GallerySource;
  href:      string;
  emoji?:    string;
  subtitle?: string;
  // gallery_images only
  caption?:  string;
  raw_id?:   string; // original DB id for deletion
}

// ── Direct gallery uploads ────────────────────────────────────

export interface DbGalleryImage {
  id:         string;
  user_id:    string;
  image_url:  string;
  caption:    string | null;
  created_at: string;
}

export async function addGalleryImage(
  image_url: string,
  caption: string | null
): Promise<DbGalleryImage> {
  const { data, error } = await supabase
    .from('gallery_images')
    .insert({ image_url, caption })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteGalleryImage(id: string): Promise<void> {
  const { error } = await supabase.from('gallery_images').delete().eq('id', id);
  if (error) throw error;
}

export async function updateGalleryImageCaption(id: string, caption: string): Promise<void> {
  const { error } = await supabase.from('gallery_images').update({ caption }).eq('id', id);
  if (error) throw error;
}

// ── getAllImages — pulls from all 4 sources ───────────────────

export async function getAllImages(): Promise<GalleryImage[]> {
  const [lib, soulsRes, placesRes, galleryRes] = await Promise.all([
    supabase.from('library').select('id, title, image_url, type').not('image_url', 'is', null),
    supabase.from('souls').select('id, name, image_url, emoji').not('image_url', 'is', null),
    supabase.from('places').select('id, name, image_url').not('image_url', 'is', null),
    supabase.from('gallery_images').select('*').order('created_at', { ascending: false }),
  ]);

  const images: GalleryImage[] = [];

  for (const item of galleryRes.data ?? []) {
    if (!item.image_url) continue;
    images.push({
      id:        `gallery-${item.id}`,
      raw_id:    item.id,
      image_url: item.image_url,
      title:     item.caption ?? 'Photo',
      caption:   item.caption ?? undefined,
      source:    'gallery',
      href:      '/gallery',
    });
  }

  for (const item of lib.data ?? []) {
    if (!item.image_url) continue;
    images.push({
      id:        `library-${item.id}`,
      image_url: item.image_url,
      title:     item.title,
      source:    'library',
      href:      '/library',
      subtitle:  item.type,
    });
  }

  for (const item of soulsRes.data ?? []) {
    if (!item.image_url) continue;
    images.push({
      id:        `souls-${item.id}`,
      image_url: item.image_url,
      title:     item.name,
      source:    'souls',
      href:      `/souls/${item.id}`,
      emoji:     item.emoji ?? undefined,
    });
  }

  for (const item of placesRes.data ?? []) {
    if (!item.image_url) continue;
    images.push({
      id:        `places-${item.id}`,
      image_url: item.image_url,
      title:     item.name,
      source:    'places',
      href:      '/places',
    });
  }

  return images;
}

/** Journal entry ids linked to a soul through @mentions. */
export async function getJournalEntryIdsForSoul(soulId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('journal_entry_souls')
    .select('journal_entry_id')
    .eq('soul_id', soulId);
  return (unwrap(data, error) ?? []).map((r: { journal_entry_id: string }) => r.journal_entry_id);
}

/**
 * Same as getAllImages, but reports which sources failed to load
 * instead of silently skipping them. Throws only if every source failed.
 */
export async function getAllImagesWithStatus(): Promise<{ images: GalleryImage[]; failed: GallerySource[] }> {
  const [galleryRes, lib, soulsRes, placesRes] = await Promise.all([
    supabase.from('gallery_images').select('*').order('created_at', { ascending: false }),
    supabase.from('library').select('id, title, image_url, type').not('image_url', 'is', null),
    supabase.from('souls').select('id, name, image_url, emoji').not('image_url', 'is', null),
    supabase.from('places').select('id, name, image_url').not('image_url', 'is', null),
  ]);

  const failed: GallerySource[] = [];
  if (galleryRes.error) failed.push('gallery');
  if (lib.error) failed.push('library');
  if (soulsRes.error) failed.push('souls');
  if (placesRes.error) failed.push('places');
  if (failed.length === 4) throw galleryRes.error;

  const images: GalleryImage[] = [];
  for (const item of galleryRes.data ?? []) {
    if (!item.image_url) continue;
    images.push({
      id: `gallery-${item.id}`, raw_id: item.id, image_url: item.image_url,
      title: item.caption || 'Photo', caption: item.caption ?? undefined, source: 'gallery', href: '/gallery',
    });
  }
  for (const item of lib.data ?? []) {
    if (!item.image_url) continue;
    images.push({ id: `library-${item.id}`, image_url: item.image_url, title: item.title, source: 'library', href: '/library', subtitle: item.type });
  }
  for (const item of soulsRes.data ?? []) {
    if (!item.image_url) continue;
    images.push({ id: `souls-${item.id}`, image_url: item.image_url, title: item.name, source: 'souls', href: `/souls/${item.id}`, emoji: item.emoji ?? undefined });
  }
  for (const item of placesRes.data ?? []) {
    if (!item.image_url) continue;
    images.push({ id: `places-${item.id}`, image_url: item.image_url, title: item.name, source: 'places', href: '/places' });
  }
  return { images, failed };
}

// ─── TIME CAPSULES ────────────────────────────────────────────
export interface DbCapsule {
  id:         string;
  user_id:    string;
  from_name:  string | null;
  title:      string;
  body:       string;
  open_on:    string;          // YYYY-MM-DD
  opened_at:  string | null;
  created_at: string;
}

export async function getCapsules(): Promise<DbCapsule[]> {
  const { data, error } = await supabase
    .from('time_capsules')
    .select('*')
    .order('open_on', { ascending: true });
  return unwrap(data, error) ?? [];
}

export async function addCapsule(c: { id?: string; title: string; body: string; open_on: string; from_name?: string | null }): Promise<DbCapsule> {
  const { data, error } = await supabase.from('time_capsules').insert(c).select().single();
  return unwrap(data, error);
}

export async function markCapsuleOpened(id: string): Promise<DbCapsule> {
  const { data, error } = await supabase
    .from('time_capsules')
    .update({ opened_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();
  return unwrap(data, error);
}

export async function deleteCapsule(id: string): Promise<void> {
  const { error } = await supabase.from('time_capsules').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('capsule', id);
}

// ================================================================
//  ROUTES
// ================================================================

export type RouteMode = 'walk' | 'cycle' | 'drive' | 'transit';

/** One point on a route. The first is where she starts, the last is where she's going. */
export interface RouteStop {
  id:        string;
  name:      string;
  address?:  string | null;
  lat:       number | null;
  lng:       number | null;
  /** "My location": filled in from the device whenever the route is used. */
  here?:     boolean;
  place_id?: string | null;
  note?:     string | null;
  link?:     string | null;
}

export interface RouteLeg { distance_m: number; duration_s: number }

/** A journey in progress, saved so it resumes on another device. */
export interface RouteJourney {
  started_at:     string;
  /** Active time banked before the current stretch (pauses don't count). */
  elapsed_ms:     number;
  /** When the current stretch started; null while paused. */
  running_since:  string | null;
  /** stop id → when she got there */
  visited:        Record<string, string>;
  /** Fixed start for "my location" routes, captured when the journey began. */
  start?:         { lat: number; lng: number } | null;
  /** Quick notes jotted on the way. */
  notes?:         string;
  /** Which device follows her position (the one she's carrying). */
  device?:        string;
}

export interface DbRoute {
  id:            string;
  user_id:       string;
  name:          string;
  notes:         string | null;
  mode:          RouteMode;
  stops:         RouteStop[];
  geometry:      [number, number][] | null;   // [lat, lng] pairs
  legs:          RouteLeg[] | null;
  distance_m:    number | null;
  duration_s:    number | null;
  collection_id: string | null;
  tags:          string[];
  favourite:     boolean;
  archived:      boolean;
  journey:       RouteJourney | null;
  last_done_at:  string | null;
  created_at:    string;
  updated_at:    string;
}

export type RouteInput = Partial<Omit<DbRoute, 'id' | 'user_id' | 'created_at' | 'updated_at'>>;

export interface DbRouteCollection {
  id:         string;
  user_id:    string;
  name:       string;
  color:      string | null;
  sort_order: number;
  created_at: string;
}

export interface DbRouteTrip {
  id:             string;
  user_id:        string;
  route_id:       string | null;
  route_name:     string;
  mode:           string | null;
  started_at:     string;
  ended_at:       string;
  active_seconds: number;
  distance_m:     number | null;
  stops_total:    number;
  stops_visited:  number;
  notes:          string | null;
  created_at:     string;
}

export async function getRoutes(): Promise<DbRoute[]> {
  const { data, error } = await supabase.from('routes').select('*').order('updated_at', { ascending: false });
  return unwrap(data, error) ?? [];
}

export async function getRoute(id: string): Promise<DbRoute | null> {
  const { data, error } = await supabase.from('routes').select('*').eq('id', id).maybeSingle();
  return unwrap(data, error);
}

export async function addRoute(route: RouteInput): Promise<DbRoute> {
  const { data, error } = await supabase.from('routes').insert(route).select().single();
  return unwrap(data, error);
}

export async function updateRoute(id: string, updates: RouteInput): Promise<DbRoute> {
  const { data, error } = await supabase.from('routes').update(updates).eq('id', id).select().single();
  return unwrap(data, error);
}

export async function deleteRoute(id: string): Promise<void> {
  const { error } = await supabase.from('routes').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('route', id);
}

export async function getRouteCollections(): Promise<DbRouteCollection[]> {
  const { data, error } = await supabase.from('route_collections').select('*').order('sort_order').order('created_at');
  return unwrap(data, error) ?? [];
}

export async function addRouteCollection(c: { name: string; color?: string | null; sort_order?: number }): Promise<DbRouteCollection> {
  const { data, error } = await supabase.from('route_collections').insert(c).select().single();
  return unwrap(data, error);
}

export async function updateRouteCollection(id: string, updates: Partial<Pick<DbRouteCollection, 'name' | 'color' | 'sort_order'>>): Promise<DbRouteCollection> {
  const { data, error } = await supabase.from('route_collections').update(updates).eq('id', id).select().single();
  return unwrap(data, error);
}

export async function deleteRouteCollection(id: string): Promise<void> {
  const { error } = await supabase.from('route_collections').delete().eq('id', id);
  if (error) throw error;
}

export async function getRouteTrips(routeId?: string): Promise<DbRouteTrip[]> {
  let q = supabase.from('route_trips').select('*').order('ended_at', { ascending: false }).limit(50);
  if (routeId) q = q.eq('route_id', routeId);
  const { data, error } = await q;
  return unwrap(data, error) ?? [];
}

export async function addRouteTrip(trip: Omit<DbRouteTrip, 'id' | 'user_id' | 'created_at'>): Promise<DbRouteTrip> {
  const { data, error } = await supabase.from('route_trips').insert(trip).select().single();
  return unwrap(data, error);
}

// ================================================================
//  LEARN (study map)
// ================================================================

export interface DbStudyNode {
  id:               string;
  user_id:          string;
  parent_id:        string | null;
  title:            string;
  summary:          string | null;
  notes:            string | null;
  color:            string | null;
  sort_order:       number;
  pos_x:            number | null;
  pos_y:            number | null;
  mastery_override: number | null;
  created_at:       string;
  updated_at:       string;
}
export type StudyNodeInput = Partial<Omit<DbStudyNode, 'id' | 'user_id' | 'created_at' | 'updated_at'>>;

export interface DbStudyLink { id: string; user_id: string; from_id: string; to_id: string; label: string | null; created_at: string }

export interface DbStudyCard {
  id:               string;
  user_id:          string;
  node_id:          string;
  front:            string;
  back:             string;
  ease:             number;
  interval_days:    number;
  reps:             number;
  lapses:           number;
  due_at:           string;
  last_reviewed_at: string | null;
  created_at:       string;
}

export interface DbStudyResource { id: string; user_id: string; node_id: string; url: string; title: string | null; sort_order: number; created_at: string }

export interface DbStudyReview { id: string; user_id: string; card_id: string | null; node_id: string | null; grade: number; score: number | null; reviewed_at: string }

async function selectAll<T>(table: string, order = 'created_at'): Promise<T[]> {
  const { data, error } = await supabase.from(table).select('*').order(order);
  return unwrap(data, error) ?? [];
}

export const getStudyNodes = () => selectAll<DbStudyNode>('study_nodes', 'sort_order');
export const getStudyLinks = () => selectAll<DbStudyLink>('study_links');
export const getStudyCards = () => selectAll<DbStudyCard>('study_cards');
export const getStudyResources = () => selectAll<DbStudyResource>('study_resources', 'sort_order');

export async function addStudyNode(n: StudyNodeInput & { title: string }): Promise<DbStudyNode> {
  const { data, error } = await supabase.from('study_nodes').insert(n).select().single();
  return unwrap(data, error);
}
export async function updateStudyNode(id: string, u: StudyNodeInput): Promise<DbStudyNode> {
  const { data, error } = await supabase.from('study_nodes').update(u).eq('id', id).select().single();
  return unwrap(data, error);
}
export async function deleteStudyNode(id: string): Promise<void> {
  const { error } = await supabase.from('study_nodes').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('study_node', id);
}

export async function addStudyLink(from_id: string, to_id: string): Promise<DbStudyLink> {
  const { data, error } = await supabase.from('study_links').insert({ from_id, to_id }).select().single();
  return unwrap(data, error);
}
export async function deleteStudyLink(id: string): Promise<void> {
  const { error } = await supabase.from('study_links').delete().eq('id', id);
  if (error) throw error;
}

export async function addStudyCard(c: { node_id: string; front: string; back: string }): Promise<DbStudyCard> {
  const { data, error } = await supabase.from('study_cards').insert(c).select().single();
  return unwrap(data, error);
}
export async function updateStudyCard(id: string, u: Partial<Omit<DbStudyCard, 'id' | 'user_id' | 'created_at'>>): Promise<DbStudyCard> {
  const { data, error } = await supabase.from('study_cards').update(u).eq('id', id).select().single();
  return unwrap(data, error);
}
export async function deleteStudyCard(id: string): Promise<void> {
  const { error } = await supabase.from('study_cards').delete().eq('id', id);
  if (error) throw error;
  cleanupInk('card_front', id); cleanupInk('card_back', id);
}
export async function addStudyReview(r: { card_id: string; node_id: string; grade: number; score?: number | null }): Promise<void> {
  const { score, ...rest } = r;
  // Only send the score when there is one, so this still works before the score column exists.
  const { error } = await supabase.from('study_reviews').insert(score == null ? rest : { ...rest, score });
  if (error) throw error;
}
export async function getStudyReviews(sinceIso: string): Promise<DbStudyReview[]> {
  const { data, error } = await supabase.from('study_reviews').select('*').gte('reviewed_at', sinceIso).order('reviewed_at');
  return unwrap(data, error) ?? [];
}

export async function addStudyResource(r: { node_id: string; url: string; title?: string | null; sort_order?: number }): Promise<DbStudyResource> {
  const { data, error } = await supabase.from('study_resources').insert(r).select().single();
  return unwrap(data, error);
}
export async function deleteStudyResource(id: string): Promise<void> {
  const { error } = await supabase.from('study_resources').delete().eq('id', id);
  if (error) throw error;
}

// ================================================================
//  ON THE GO (study sessions)
// ================================================================

export type StudyMode = 'cards' | 'typing' | 'listen';

export interface DbStudySession {
  id:             string;
  user_id:        string;
  route_id:       string | null;
  route_name:     string | null;
  node_ids:       string[];
  topic_names:    string[];
  mode:           StudyMode;
  started_at:     string;
  ended_at:       string;
  active_seconds: number;
  cards_reviewed: number;
  cards_right:    number;
  cards_heard:    number;
  stops_total:    number;
  stops_visited:  number;
  created_at:     string;
}

export async function getStudySessions(limit = 30): Promise<DbStudySession[]> {
  const { data, error } = await supabase.from('study_sessions').select('*').order('ended_at', { ascending: false }).limit(limit);
  return unwrap(data, error) ?? [];
}

export async function addStudySession(s: Omit<DbStudySession, 'id' | 'user_id' | 'created_at'>): Promise<DbStudySession> {
  const { data, error } = await supabase.from('study_sessions').insert(s).select().single();
  return unwrap(data, error);
}

export async function deleteStudySession(id: string): Promise<void> {
  const { error } = await supabase.from('study_sessions').delete().eq('id', id);
  if (error) throw error;
}

// ================================================================
//  DRAWINGS (Apple Pencil: sketchbook + handwriting on anything)
// ================================================================

export type DrawingKind = 'sketch' | 'note' | 'animation';
/** What a handwritten page can be attached to. */
export type DrawingAttach =
  | 'journal' | 'study_node' | 'card_front' | 'card_back' | 'soul' | 'place' | 'route'
  | 'idea' | 'task' | 'library' | 'capsule' | 'queue' | 'rating' | 'mood';

export interface DbDrawing {
  id:            string;
  user_id:       string;
  kind:          DrawingKind;
  title:         string;
  doc:           unknown;          // InkDoc (see src/lib/ink.ts)
  thumb:         string | null;
  attached_type: DrawingAttach | null;
  attached_id:   string | null;
  favourite:     boolean;
  created_at:    string;
  updated_at:    string;
}
/** List rows without the strokes (they can be large). */
export type DbDrawingSummary = Omit<DbDrawing, 'doc'>;
const DRAWING_LIST = 'id,user_id,kind,title,thumb,attached_type,attached_id,favourite,created_at,updated_at';

export async function getSketches(): Promise<DbDrawingSummary[]> {
  const { data, error } = await supabase.from('drawings').select(DRAWING_LIST).is('attached_type', null).order('updated_at', { ascending: false });
  return unwrap(data, error) ?? [];
}

export async function getAllDrawingSummaries(): Promise<DbDrawingSummary[]> {
  const { data, error } = await supabase.from('drawings').select(DRAWING_LIST).order('updated_at', { ascending: false });
  return unwrap(data, error) ?? [];
}

export async function getDrawingsFor(type: DrawingAttach, ids: string | string[]): Promise<DbDrawingSummary[]> {
  const list = Array.isArray(ids) ? ids : [ids];
  if (!list.length) return [];
  const { data, error } = await supabase.from('drawings').select(DRAWING_LIST)
    .eq('attached_type', type).in('attached_id', list).order('created_at', { ascending: true });
  return unwrap(data, error) ?? [];
}

export async function getDrawing(id: string): Promise<DbDrawing | null> {
  const { data, error } = await supabase.from('drawings').select('*').eq('id', id).maybeSingle();
  return unwrap(data, error);
}

export async function addDrawing(d: { kind: DrawingKind; title?: string; doc: unknown; thumb?: string | null; attached_type?: DrawingAttach | null; attached_id?: string | null }): Promise<DbDrawing> {
  const { data, error } = await supabase.from('drawings').insert({
    kind: d.kind, title: d.title ?? '', doc: d.doc, thumb: d.thumb ?? null,
    attached_type: d.attached_type ?? null, attached_id: d.attached_id ?? null,
  }).select().single();
  return unwrap(data, error);
}

export async function updateDrawing(id: string, patch: Partial<Pick<DbDrawing, 'title' | 'doc' | 'thumb' | 'favourite' | 'attached_type' | 'attached_id'>>): Promise<DbDrawing> {
  const { data, error } = await supabase.from('drawings').update(patch).eq('id', id).select().single();
  return unwrap(data, error);
}

export async function deleteDrawing(id: string): Promise<void> {
  const { error } = await supabase.from('drawings').delete().eq('id', id);
  if (error) throw error;
}

/** When an item is deleted, its handwritten pages go with it. */
export async function deleteDrawingsFor(type: DrawingAttach, id: string): Promise<void> {
  const { error } = await supabase.from('drawings').delete().eq('attached_type', type).eq('attached_id', id);
  if (error) throw error;
}

/** Remove an item's handwriting after the item is deleted (best effort, never blocks the delete). */
function cleanupInk(type: DrawingAttach, id: string) {
  deleteDrawingsFor(type, id).catch(() => {});
}

// ================================================================
//  STICKY NOTES (side panel)
// ================================================================

export type StickyColor = 'yellow' | 'pink' | 'mint' | 'sky' | 'lilac' | 'peach';
export interface DbStickyNote {
  id:         string;
  user_id:    string;
  body:       string;
  color:      StickyColor;
  pinned:     boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export async function getStickyNotes(): Promise<DbStickyNote[]> {
  const { data, error } = await supabase.from('sticky_notes').select('*')
    .order('pinned', { ascending: false }).order('sort_order').order('created_at', { ascending: false });
  return unwrap(data, error) ?? [];
}
export async function addStickyNote(n: { body?: string; color?: StickyColor }): Promise<DbStickyNote> {
  const { data, error } = await supabase.from('sticky_notes').insert({ body: n.body ?? '', color: n.color ?? 'yellow' }).select().single();
  return unwrap(data, error);
}
export async function updateStickyNote(id: string, patch: Partial<Pick<DbStickyNote, 'body' | 'color' | 'pinned' | 'sort_order'>>): Promise<DbStickyNote> {
  const { data, error } = await supabase.from('sticky_notes').update(patch).eq('id', id).select().single();
  return unwrap(data, error);
}
export async function deleteStickyNote(id: string): Promise<void> {
  const { error } = await supabase.from('sticky_notes').delete().eq('id', id);
  if (error) throw error;
}

// ================================================================
//  HOME SCREEN WIDGET KEYS (only a hash of each key is stored)
// ================================================================

export interface DbWidgetKey { id: string; label: string; created_at: string; last_used_at: string | null }
export async function getWidgetKeys(): Promise<DbWidgetKey[]> {
  const { data, error } = await supabase.from('widget_keys').select('id, label, created_at, last_used_at').order('created_at', { ascending: false });
  return unwrap(data, error) ?? [];
}
export async function addWidgetKey(label: string, key_hash: string): Promise<DbWidgetKey> {
  const { data, error } = await supabase.from('widget_keys').insert({ label, key_hash }).select('id, label, created_at, last_used_at').single();
  return unwrap(data, error);
}
export async function deleteWidgetKey(id: string): Promise<void> {
  const { error } = await supabase.from('widget_keys').delete().eq('id', id);
  if (error) throw error;
}

// ================================================================
//  WARDROBE (avatar, closet photos, saved outfits)
// ================================================================

export type ClosetCategory = 'top' | 'bottom' | 'dress' | 'outerwear' | 'shoes' | 'bag' | 'accessory';
export interface DbClosetItem {
  id: string; user_id: string; name: string; category: ClosetCategory; image_path: string;
  color: string | null; tags: string[]; notes: string | null; created_at: string; updated_at: string;
  back_path?: string | null;   // a photo of its back (private bucket), if she's added one
  shape3d?: string | null;   // how it's worn in 3D (see wardrobe3d/shapes3d); empty = guess from the category
}
export interface DbOutfit {
  id: string; user_id: string; name: string; layers: unknown[]; tags: string[]; favourite: boolean;
  created_at: string; updated_at: string;
}

export async function getAvatarLook(): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabase.from('avatars').select('look').maybeSingle();
  return (unwrap(data, error) as { look: Record<string, unknown> } | null)?.look ?? null;
}
export async function saveAvatarLook(look: Record<string, unknown>): Promise<void> {
  const user = await sessionUser();
  if (!user) throw new Error(SIGNED_OUT);
  const { error } = await supabase.from('avatars').upsert({ user_id: user.id, look }, { onConflict: 'user_id' });
  if (error) throw error;
}

export async function getClosetItems(): Promise<DbClosetItem[]> {
  const { data, error } = await supabase.from('closet_items').select('*').order('created_at', { ascending: false });
  return unwrap(data, error) ?? [];
}
export async function addClosetItem(item: Pick<DbClosetItem, 'name' | 'category' | 'image_path'> & Partial<Pick<DbClosetItem, 'color' | 'tags' | 'notes' | 'back_path'>>): Promise<DbClosetItem> {
  const { data, error } = await supabase.from('closet_items').insert(item).select('*').single();
  return unwrap(data, error);
}
export async function updateClosetItem(id: string, patch: Partial<Pick<DbClosetItem, 'name' | 'category' | 'color' | 'tags' | 'notes' | 'shape3d' | 'back_path'>>): Promise<DbClosetItem> {
  const { data, error } = await supabase.from('closet_items').update(patch).eq('id', id).select('*').single();
  return unwrap(data, error);
}
export async function deleteClosetItem(id: string): Promise<void> {
  const { error } = await supabase.from('closet_items').delete().eq('id', id);
  if (error) throw error;
}

export async function getOutfits(): Promise<DbOutfit[]> {
  const { data, error } = await supabase.from('outfits').select('*').order('updated_at', { ascending: false });
  return unwrap(data, error) ?? [];
}
export async function addOutfit(o: Pick<DbOutfit, 'name' | 'layers'> & Partial<Pick<DbOutfit, 'tags' | 'favourite'>>): Promise<DbOutfit> {
  const { data, error } = await supabase.from('outfits').insert(o).select('*').single();
  return unwrap(data, error);
}
export async function updateOutfit(id: string, patch: Partial<Pick<DbOutfit, 'name' | 'layers' | 'tags' | 'favourite'>>): Promise<DbOutfit> {
  const { data, error } = await supabase.from('outfits').update(patch).eq('id', id).select('*').single();
  return unwrap(data, error);
}
export async function deleteOutfit(id: string): Promise<void> {
  const { error } = await supabase.from('outfits').delete().eq('id', id);
  if (error) throw error;
}

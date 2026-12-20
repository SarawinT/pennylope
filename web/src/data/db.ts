// Local replica of the finance data (IndexedDB) + sync with the hub (the PC).
// Every record: {key, table, id, updated_at, device, deleted, dirty, data}.
// Conflicts resolve last-write-wins on (updated_at, device), same as the Go hub.
import type { Change, RowData, TableName, Tables } from '../types.ts';

export const TABLES: readonly TableName[] = ['settings', 'accounts', 'cards', 'categories', 'budgets', 'goals', 'transactions', 'goal_entries'];
const isTable = (t: string): t is TableName => (TABLES as readonly string[]).includes(t);

interface StoredRecord {
  key: string;
  table: TableName;
  id: string;
  updated_at: number;
  device: string;
  deleted: boolean;
  dirty: 0 | 1;
  data: object;
}
/** A change as the hub sends and receives it. */
interface WireChange {
  table: string;
  id: string;
  updated_at: number;
  device: string;
  deleted?: boolean;
  data?: object;
}
interface Meta {
  device: string;
  cursor: number;
  hub: string;
  lastSync: number;
  clock: number;
  /** The tables this app version knew at its last sync. */
  tables: string;
}

export type SyncStatus = 'idle' | 'syncing' | 'ok' | 'offline' | 'unpaired';
/** local: this device wrote; remote: a sync brought changes; sync: the sync status changed; paired: a token was saved. */
export type ChangeKind = 'local' | 'remote' | 'sync' | 'paired';

const mem = Object.fromEntries(TABLES.map(t => [t, new Map<string, StoredRecord>()])) as Record<TableName, Map<string, StoredRecord>>;
const meta: Meta = { device: '', cursor: 0, hub: '', lastSync: 0, clock: 0, tables: '' };
let idb: IDBDatabase;
let version = 0; // bumps on every data change (for memoized views)
const listeners = new Set<(kind: ChangeKind) => void>();
export const sync = { status: 'idle' as SyncStatus, error: '', pending: 0, lastSync: 0 };

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
}

export function onChange(fn: (kind: ChangeKind) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit(kind: ChangeKind) { for (const fn of listeners) fn(kind); }
export function getVersion() { return version; }

export async function open() {
  idb = await new Promise<IDBDatabase>((res, rej) => {
    // keeps the old app name: renaming it would drop every device's offline copy and unsynced edits
    const r = indexedDB.open('finmgr', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('records', { keyPath: 'key' });
      r.result.createObjectStore('meta', { keyPath: 'k' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = idb.transaction(['records', 'meta'], 'readonly');
  const [recs, metas] = await Promise.all([
    req(tx.objectStore('records').getAll() as IDBRequest<StoredRecord[]>),
    req(tx.objectStore('meta').getAll() as IDBRequest<{ k: keyof Meta; v: never }[]>),
  ]);
  for (const m of metas) meta[m.k] = m.v;
  for (const r of recs) mem[r.table]?.set(r.id, r);
  if (!meta.device) { meta.device = 'web-' + uid().slice(0, 10); await saveMeta(); }
  // An older version skipped the rows of tables it didn't know yet (goals) while its cursor moved past them:
  // pull everything again once, so this version gets them. Last-write-wins makes the repeat harmless.
  if (meta.tables !== TABLES.join(',')) { meta.cursor = 0; meta.tables = TABLES.join(','); await saveMeta(); }
  sync.lastSync = meta.lastSync;
  sync.pending = countDirty();
  version++;
}

async function saveMeta() {
  const tx = idb.transaction('meta', 'readwrite');
  const s = tx.objectStore('meta');
  for (const [k, v] of Object.entries(meta)) s.put({ k, v });
  await txDone(tx);
}

export function uid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

function now() {
  let t = Date.now();
  if (t <= meta.clock) t = meta.clock + 1;
  meta.clock = t;
  return t;
}

const newer = (a: WireChange, b: StoredRecord) => (a.updated_at !== b.updated_at ? a.updated_at > b.updated_at : a.device > b.device);

function countDirty() {
  let n = 0;
  for (const t of TABLES) for (const r of mem[t].values()) if (r.dirty) n++;
  return n;
}

// ---- reads -------------------------------------------------------------------
const cache = new Map<TableName, { v: number; rows: unknown[] }>();
/** Live (non-deleted) rows of a table as plain objects {id, ...data}. Memoized per version. */
export function all<T extends TableName>(table: T): Tables[T][] {
  const c = cache.get(table);
  if (c && c.v === version) return c.rows as Tables[T][];
  const rows: Tables[T][] = [];
  for (const r of mem[table].values()) if (!r.deleted) rows.push({ id: r.id, ...r.data } as Tables[T]);
  cache.set(table, { v: version, rows });
  return rows;
}
export function get<T extends TableName>(table: T, id: string): Tables[T] | null {
  const r = mem[table].get(id);
  return r && !r.deleted ? ({ id: r.id, ...r.data } as Tables[T]) : null;
}
export function isEmpty() { return mem.transactions.size === 0 && mem.accounts.size === 0; }

// ---- writes ------------------------------------------------------------------
/** Write records locally (marked dirty) and schedule a sync. */
export async function putMany(items: Change[]) {
  const tx = idb.transaction(['records', 'meta'], 'readwrite');
  const s = tx.objectStore('records');
  for (const it of items) {
    const rec: StoredRecord = { key: it.table + ':' + it.id, table: it.table, id: it.id, updated_at: now(), device: meta.device, deleted: !!it.deleted, dirty: 1, data: it.data };
    mem[it.table].set(it.id, rec);
    s.put(rec);
  }
  tx.objectStore('meta').put({ k: 'clock', v: meta.clock });
  await txDone(tx);
  version++;
  sync.pending = countDirty();
  emit('local');
  scheduleSync(400);
}
export const put = <T extends TableName>(table: T, id: string, data: RowData<T>) => putMany([{ table, id, data } as Change]);
export function remove(table: TableName, id: string) {
  const r = mem[table].get(id);
  return putMany([{ table, id, data: r ? r.data : {}, deleted: true } as Change]);
}

async function applyRemote(changes: WireChange[]) {
  if (!changes.length) return 0;
  const tx = idb.transaction(['records'], 'readwrite');
  const s = tx.objectStore('records');
  let n = 0;
  for (const c of changes) {
    if (!isTable(c.table)) continue;
    if (c.updated_at > meta.clock) meta.clock = c.updated_at;
    const cur = mem[c.table].get(c.id);
    if (cur && !newer(c, cur)) continue;
    const rec: StoredRecord = { key: c.table + ':' + c.id, table: c.table, id: c.id, updated_at: c.updated_at, device: c.device, deleted: !!c.deleted, dirty: 0, data: c.data || {} };
    mem[c.table].set(c.id, rec);
    s.put(rec);
    n++;
  }
  await txDone(tx);
  if (n) version++;
  return n;
}

// ---- talking to the PC ---------------------------------------------------------
export function token() { return localStorage.getItem('token') || ''; }
export function setToken(t: string) { if (t) localStorage.setItem('token', t); else localStorage.removeItem('token'); }
function authHeaders(): Record<string, string> { const t = token(); return t ? { Authorization: 'Bearer ' + t } : {}; }

/** An HTTP error from the PC, with its status code. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export async function api(path: string, opts: RequestInit = {}): Promise<Response> {
  const r = await fetch(path, { ...opts, headers: { ...(opts.headers as Record<string, string> | undefined), ...authHeaders() } });
  if (!r.ok) {
    let msg = r.status + ' ' + r.statusText;
    try { msg = (await r.json()).error || msg; } catch { /* not JSON */ }
    throw new ApiError(msg, r.status);
  }
  return r;
}

// ---- sync ----------------------------------------------------------------------
let timer: ReturnType<typeof setTimeout> | undefined, running: Promise<void> | null = null, again = false;
export function scheduleSync(ms = 0) { clearTimeout(timer); timer = setTimeout(() => syncNow(), ms); }

function setStatus(status: SyncStatus, error = '') { sync.status = status; sync.error = error; emit('sync'); }

export function syncNow(): Promise<void> {
  if (running) { again = true; return running; }
  running = (async () => {
    do {
      again = false;
      await syncOnce();
    } while (again);
  })().finally(() => { running = null; });
  return running;
}

async function syncOnce() {
  const dirty: StoredRecord[] = [];
  for (const t of TABLES) for (const r of mem[t].values()) if (r.dirty) dirty.push(r);
  setStatus('syncing');
  let res: { hub: string; cursor: number; changes: WireChange[] };
  try {
    const r = await api('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        device: meta.device, since: meta.cursor,
        changes: dirty.map(r => ({ table: r.table, id: r.id, updated_at: r.updated_at, device: r.device, deleted: r.deleted, data: r.data })),
      }),
    });
    res = await r.json();
  } catch (e) {
    setStatus(e instanceof ApiError && e.status === 401 ? 'unpaired' : 'offline', e instanceof Error ? e.message : String(e));
    return;
  }
  if (meta.hub && res.hub !== meta.hub) {
    // Talking to a different hub database: pull everything from scratch.
    meta.hub = res.hub; meta.cursor = 0; again = true;
  } else {
    meta.hub = res.hub;
  }
  const remote = await applyRemote(res.changes);
  // Clear dirty flags for pushed records that weren't edited again meanwhile.
  const tx = idb.transaction(['records'], 'readwrite');
  const s = tx.objectStore('records');
  for (const d of dirty) {
    const cur = mem[d.table].get(d.id);
    if (cur && cur.dirty && cur.updated_at === d.updated_at && cur.device === d.device) { cur.dirty = 0; s.put(cur); }
  }
  await txDone(tx);
  if (!again) meta.cursor = res.cursor;
  meta.lastSync = Date.now();
  sync.lastSync = meta.lastSync;
  sync.pending = countDirty();
  await saveMeta();
  setStatus('ok');
  if (remote) emit('remote');
}

let es: EventSource | undefined;
/** Start background sync: on load, every 60 s, when coming online, on hub change events. */
export function startAutoSync() {
  syncNow();
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 60000);
  addEventListener('online', () => syncNow());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  const connect = () => {
    try { es?.close(); } catch { /* already closed */ }
    const t = token();
    es = new EventSource('/api/events' + (t ? '?token=' + encodeURIComponent(t) : ''));
    es.addEventListener('change', () => scheduleSync(150));
    // the tray asks the desktop window (served on this computer's loopback address) to show a page
    es.addEventListener('show', e => {
      const route = (e as MessageEvent<string>).data;
      if (['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) && route.startsWith('#/')) location.hash = route;
    });
  };
  connect();
  onChange(k => { if (k === 'paired') connect(); });
}
export function paired() { emit('paired'); syncNow(); }

/** Wipe this device's local copy and pull everything again from the hub. */
export async function resetLocal() {
  const tx = idb.transaction(['records', 'meta'], 'readwrite');
  tx.objectStore('records').clear();
  await txDone(tx);
  for (const t of TABLES) mem[t].clear();
  meta.cursor = 0; meta.hub = '';
  await saveMeta();
  version++;
  emit('remote');
  await syncNow();
}
export function deviceId() { return meta.device; }

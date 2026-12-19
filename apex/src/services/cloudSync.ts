/**
 * Browser side of the database sync. The local copy (localStorage / IndexedDB) stays the fast source the app
 * reads from; this module mirrors it to the server database through /api/sync/* and restores it on a new device.
 *
 *  - Changes are sent a few seconds after the last edit, and again if sending fails.
 *  - A newer copy in the database never gets overwritten by an older local one.
 *  - First run: whatever this browser already has is uploaded, nothing is lost.
 *  - No keys here. If the server is locked to one Google account (OWNER_EMAIL), the user signs in with Google.
 */
import { setWorkspaceSaveListener } from '../utils/storage';
import { listImageIds, getImage, setImageSyncHooks } from '../utils/imageStore';
import { listChats, loadChat, saveChat, setChatSyncHooks, type ChatRecord } from './chatHistory';
import { loadChartChats, saveChartChats, setChartChatsListener, type ChartAiChat } from './chartAi';

export type SyncState = 'off' | 'connecting' | 'signin' | 'idle' | 'syncing' | 'error';
export interface SyncInfo {
  state: SyncState;
  message: string;
  lastSaved: number;
  pending: number;
  /** Server has no OWNER_EMAIL: anyone who can open the app address can read the saved data. */
  open: boolean;
  email: string;
  canSignIn: boolean;
}

const DEBOUNCE_MS = 4000;
const RETRY_MS = 30000;
const META_KEY = 'apex.sync.meta.v1';

interface Meta { wsSyncedAt: number; wsHash: string; lastSaved: number }
const loadMeta = (): Meta => {
  try { return { wsSyncedAt: 0, wsHash: '', lastSaved: 0, ...JSON.parse(localStorage.getItem(META_KEY) || '{}') }; } catch { return { wsSyncedAt: 0, wsHash: '', lastSaved: 0 }; }
};
let meta = loadMeta();
const saveMeta = () => { try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch { /* ignore */ } };

const hashOf = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return `${s.length}:${h}`; };

let info: SyncInfo = { state: 'off', message: '', lastSaved: meta.lastSaved, pending: 0, open: false, email: '', canSignIn: false };
const listeners = new Set<() => void>();
const setInfo = (p: Partial<SyncInfo>) => { info = { ...info, ...p }; listeners.forEach((l) => l()); };
export const getSyncInfo = () => info;
export const subscribeSync = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/* ------------------------------------------------------------------ http */

let getToken: (() => Promise<string | null>) | null = null;
let enabled = false;

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  const t = await getToken?.();
  if (t) headers.set('Authorization', `Bearer ${t}`);
  return fetch(path, { ...init, headers });
}

type Kind = 'workspace' | 'image' | 'chat' | 'chartchats';
const q = (kind: Kind, k: string) => `kind=${kind}&k=${encodeURIComponent(k)}`;

async function getItem(kind: Kind, k: string): Promise<{ value: string; updatedAt: number } | null> {
  const r = await api(`/api/sync/item?${q(kind, k)}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${r.status} ${(await r.json().catch(() => ({})))?.error || ''}`.trim());
  return r.json();
}
async function listItems(kind: Kind): Promise<{ k: string; updatedAt: number }[]> {
  const r = await api(`/api/sync/list?kind=${kind}`);
  if (!r.ok) throw new Error(`${r.status} ${(await r.json().catch(() => ({})))?.error || ''}`.trim());
  return r.json();
}

/* ------------------------------------------------------------------ upload queue */

interface Job { kind: Kind; k: string; value: string | null; updatedAt: number }
const queue = new Map<string, Job>();
let timer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;

function enqueue(kind: Kind, k: string, value: string | null, updatedAt = Date.now()) {
  if (!enabled) return;
  queue.set(`${kind}:${k}`, { kind, k, value, updatedAt });
  setInfo({ pending: queue.size });
  schedule(DEBOUNCE_MS);
}
function schedule(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void flush(), ms);
}

export async function flush(): Promise<void> {
  if (!enabled || flushing || !queue.size) return;
  flushing = true;
  if (timer) { clearTimeout(timer); timer = null; }
  setInfo({ state: 'syncing', message: '' });
  try {
    for (const [id, job] of [...queue]) {
      const r = job.value === null
        ? await api(`/api/sync/item?${q(job.kind, job.k)}`, { method: 'DELETE' })
        : await api('/api/sync/item', { method: 'PUT', body: JSON.stringify(job) });
      if (r.status === 401 || r.status === 403) { setInfo({ state: 'signin', message: 'Sign in with Google to save to the database.' }); flushing = false; return; }
      if (!r.ok) throw new Error(`${r.status} ${(await r.json().catch(() => ({})))?.error || ''}`.trim());
      if (job.kind === 'workspace' && job.value !== null) {
        const res = await r.json().catch(() => ({}));
        meta.wsSyncedAt = Number(res?.updatedAt) || job.updatedAt;
        meta.wsHash = hashOf(job.value);
      }
      // keep the job if something newer replaced it while we were sending
      if (queue.get(id) === job) queue.delete(id);
      meta.lastSaved = Date.now();
      saveMeta();
      setInfo({ pending: queue.size, lastSaved: meta.lastSaved });
    }
    setInfo({ state: 'idle', message: '' });
  } catch (e: any) {
    setInfo({ state: 'error', message: e?.message || 'Could not reach the database. Will retry.' });
    schedule(RETRY_MS);
  } finally {
    flushing = false;
    if (queue.size && info.state !== 'error' && info.state !== 'signin') schedule(DEBOUNCE_MS);
  }
}

/* ------------------------------------------------------------------ Google sign-in (only when the server is locked) */

let firebaseAuth: any = null;

async function setupFirebase(): Promise<boolean> {
  const cfg = (await (await fetch('/api/sync/config')).json().catch(() => ({})))?.firebase;
  if (!cfg?.apiKey) return false;
  const { initializeApp, getApps } = await import('firebase/app');
  const { getAuth, onAuthStateChanged } = await import('firebase/auth');
  const app = getApps()[0] ?? initializeApp(cfg);
  firebaseAuth = getAuth(app);
  getToken = async () => (firebaseAuth.currentUser ? firebaseAuth.currentUser.getIdToken() : null);
  await new Promise<void>((res) => { const off = onAuthStateChanged(firebaseAuth, () => { off(); res(); }); });
  return true;
}

export async function signInWithGoogle(): Promise<void> {
  if (!firebaseAuth) return;
  const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
  try {
    await signInWithPopup(firebaseAuth, new GoogleAuthProvider());
    await startSync();
  } catch (e: any) {
    setInfo({ state: 'signin', message: e?.message || 'Sign-in was cancelled.' });
  }
}

/* ------------------------------------------------------------------ startup: compare, pull, first upload */

interface Handlers {
  /** Current workspace as JSON (what is saved locally right now). */
  getWorkspaceJson: () => string;
  /** The database copy is newer: replace the workspace in the app. */
  applyWorkspace: (json: string) => void;
}
let handlers: Handlers | null = null;
let started = false;

async function syncWorkspace() {
  const local = handlers!.getWorkspaceJson();
  const remote = await getItem('workspace', 'main');
  if (!remote) { enqueue('workspace', 'main', local); return; }
  const localHash = hashOf(local);
  const changedHere = localHash !== meta.wsHash; // edited on this device since the last sync
  if (remote.updatedAt > meta.wsSyncedAt) {
    if (changedHere && meta.wsSyncedAt > 0) {
      // Both sides changed. The newer edit wins; the older copy is kept as a backup on this device.
      try { localStorage.setItem('apex.sync.backup.workspace', remote.value); } catch { /* ignore */ }
      enqueue('workspace', 'main', local);
      return;
    }
    if (meta.wsSyncedAt === 0) { try { localStorage.setItem('apex.sync.backup.workspace', local); } catch { /* ignore */ } }
    meta.wsSyncedAt = remote.updatedAt; meta.wsHash = hashOf(remote.value); saveMeta();
    if (remote.value !== local) handlers!.applyWorkspace(remote.value);
  } else if (changedHere) {
    enqueue('workspace', 'main', local);
  }
}

async function syncImages() {
  const [remote, local] = await Promise.all([listItems('image'), listImageIds()]);
  const have = new Set(remote.map((r) => r.k));
  for (const id of local) {
    if (have.has(id)) continue;
    const data = await getImage(id);
    if (data) enqueue('image', id, data);
  }
}

async function syncChats() {
  const [remote, local] = await Promise.all([listItems('chat'), listChats()]);
  const localAt = new Map(local.map((m) => [m.id, m.updatedAt]));
  const remoteAt = new Map(remote.map((r) => [r.k, r.updatedAt]));
  for (const r of remote) {
    if ((localAt.get(r.k) ?? -1) >= r.updatedAt) continue;
    const item = await getItem('chat', r.k);
    if (item) { try { await saveChat(JSON.parse(item.value) as ChatRecord, { silent: true }); } catch { /* skip a damaged chat */ } }
  }
  for (const m of local) {
    if ((remoteAt.get(m.id) ?? -1) >= m.updatedAt) continue;
    const rec = await loadChat(m.id);
    if (rec) enqueue('chat', m.id, JSON.stringify(rec), rec.updatedAt);
  }
}

async function syncChartChats() {
  const local = await loadChartChats();
  const remote = await getItem('chartchats', 'all');
  let remoteList: ChartAiChat[] = [];
  try { remoteList = remote ? (JSON.parse(remote.value) as ChartAiChat[]) : []; } catch { remoteList = []; }
  const byId = new Map<string, ChartAiChat>();
  for (const c of [...remoteList, ...local]) {
    const prev = byId.get(c.id);
    if (!prev || c.updatedAt > prev.updatedAt) byId.set(c.id, c);
  }
  const merged = [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  const mergedJson = JSON.stringify(merged);
  if (mergedJson !== JSON.stringify(local)) await saveChartChats(merged, { silent: true });
  if (!remote || mergedJson !== remote.value) enqueue('chartchats', 'all', mergedJson);
}

async function startSync() {
  if (started || !handlers) return;
  started = true;
  enabled = true;
  setInfo({ state: 'syncing', message: 'Checking the database…' });
  try {
    await syncWorkspace();
    await syncImages();
    await syncChats();
    await syncChartChats();
    await flush();
    if (!queue.size) setInfo({ state: 'idle', message: '', lastSaved: meta.lastSaved });
  } catch (e: any) {
    started = false;
    const msg = String(e?.message || e);
    if (/^40[13]/.test(msg)) setInfo({ state: 'signin', message: 'Sign in with Google to use the database.' });
    else { setInfo({ state: 'error', message: msg }); setTimeout(() => void startSync(), RETRY_MS); }
  }
}

/** Call once when the app starts. Safe when no database is configured: the app just keeps using this device. */
export async function initCloudSync(h: Handlers): Promise<void> {
  handlers = h;
  setInfo({ state: 'connecting', message: '' });
  let status: any;
  try { status = await (await fetch('/api/sync/status')).json(); } catch { setInfo({ state: 'off' }); return; }
  if (!status?.configured) { setInfo({ state: 'off', message: 'No database connected yet.' }); return; }
  if (!status.enabled) { setInfo({ state: 'error', message: status.error || 'Database unavailable.' }); setTimeout(() => void initCloudSync(h), RETRY_MS); return; }

  setInfo({ open: !status.protected });

  // hooks: mirror every local change
  enabled = false; // becomes true in startSync, so nothing is queued before the first comparison
  setWorkspaceSaveListener((json) => {
    if (!enabled || hashOf(json) === meta.wsHash) return;
    enqueue('workspace', 'main', json);
  });
  setImageSyncHooks({
    onPut: (id, data) => enqueue('image', id, data),
    onDelete: (id) => enqueue('image', id, null),
    fetchMissing: async (id) => { try { return enabled ? (await getItem('image', id))?.value ?? null : null; } catch { return null; } },
  });
  setChatSyncHooks({
    onSave: (rec) => enqueue('chat', rec.id, JSON.stringify(rec), rec.updatedAt),
    onDelete: (id) => enqueue('chat', id, null),
  });
  setChartChatsListener((c) => enqueue('chartchats', 'all', JSON.stringify(c)));

  if (status.protected) {
    let ok = false;
    try { ok = await setupFirebase(); } catch { ok = false; }
    if (!ok) { setInfo({ state: 'error', message: 'The database is locked to one Google account, but Firebase sign-in is not set up.' }); return; }
    setInfo({ canSignIn: true, email: firebaseAuth?.currentUser?.email || '' });
    if (!firebaseAuth.currentUser) { setInfo({ state: 'signin', message: 'Sign in with Google to save to the database.' }); return; }
  }
  await startSync();
}

/** "Sync now" button. */
export async function syncNow(): Promise<void> {
  if (!handlers) return;
  if (!started) { await startSync(); return; }
  if (!enabled) return;
  const local = handlers.getWorkspaceJson();
  if (hashOf(local) !== meta.wsHash) enqueue('workspace', 'main', local);
  await flush();
}

export const _test = { hashOf };

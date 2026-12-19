/**
 * Pine AI chat history. Conversations (with attachments) live in IndexedDB, a light index lives next to them
 * so the History list opens fast. Falls back to memory if IndexedDB is blocked.
 */
import type { AiProvider } from './aiClient';
import type { Attachment } from '../utils/attachments';

export interface StoredItem {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  status?: 'ok' | 'error' | 'info';
  attachments?: Attachment[];
}

export interface ChatRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  items: StoredItem[];
  /** Name of the indicator/strategy the chat produced, if any. */
  scriptName?: string;
  /** Last Pine code that compiled during this chat. */
  code?: string;
  /** Small chart screenshot taken when that code last compiled. */
  thumb?: string;
  model?: { provider: AiProvider; model: string };
  /** Which assistant the chat belongs to. Missing means the indicator builder. */
  mode?: 'indicator' | 'backtest';
}

export type ChatMeta = Pick<ChatRecord, 'id' | 'title' | 'createdAt' | 'updatedAt' | 'scriptName' | 'thumb' | 'mode'> & {
  messages: number;
  preview: string;
  hasCode: boolean;
  attachments: number;
};

const DB = 'apexchart_ai_chats';
const FULL = 'chats';
const META = 'meta';
const memFull = new Map<string, ChatRecord>();
const memMeta = new Map<string, ChatMeta>();

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FULL)) db.createObjectStore(FULL, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function toMeta(r: ChatRecord): ChatMeta {
  const firstUser = r.items.find((i) => i.role === 'user' && !i.status);
  const lastAssistant = [...r.items].reverse().find((i) => i.role === 'assistant' && i.text.trim());
  const strip = (s: string) => s.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/\s+/g, ' ').trim();
  return {
    id: r.id,
    title: r.title,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    scriptName: r.scriptName,
    thumb: r.thumb,
    mode: r.mode,
    messages: r.items.filter((i) => !i.status).length,
    preview: strip(lastAssistant?.text || firstUser?.text || '').slice(0, 120),
    hasCode: !!r.code,
    attachments: r.items.reduce((n, i) => n + (i.attachments?.length || 0), 0),
  };
}

function tx<T>(db: IDBDatabase, stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest | void): Promise<T | undefined> {
  return new Promise((res, rej) => {
    const t = db.transaction(stores, mode);
    const r = fn(t);
    t.oncomplete = () => res((r as IDBRequest | undefined)?.result as T);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export interface ChatSyncHooks { onSave?: (rec: ChatRecord) => void; onDelete?: (id: string) => void }
let chatHooks: ChatSyncHooks = {};
export function setChatSyncHooks(h: ChatSyncHooks): void { chatHooks = h; }

export async function saveChat(rec: ChatRecord, opts?: { silent?: boolean }): Promise<void> {
  if (!opts?.silent) chatHooks.onSave?.(rec);
  const meta = toMeta(rec);
  memFull.set(rec.id, rec);
  memMeta.set(rec.id, meta);
  try {
    const db = await open();
    await tx(db, [FULL, META], 'readwrite', (t) => { t.objectStore(FULL).put(rec); t.objectStore(META).put(meta); });
  } catch { /* memory copy only */ }
}

export async function listChats(): Promise<ChatMeta[]> {
  let out: ChatMeta[] = [];
  try {
    const db = await open();
    out = (await tx<ChatMeta[]>(db, [META], 'readonly', (t) => t.objectStore(META).getAll())) || [];
  } catch { out = []; }
  const seen = new Set(out.map((m) => m.id));
  memMeta.forEach((m) => { if (!seen.has(m.id)) out.push(m); });
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadChat(id: string): Promise<ChatRecord | null> {
  if (memFull.has(id)) return memFull.get(id)!;
  try {
    const db = await open();
    const rec = await tx<ChatRecord>(db, [FULL], 'readonly', (t) => t.objectStore(FULL).get(id));
    if (rec) memFull.set(id, rec);
    return rec || null;
  } catch { return null; }
}

export async function deleteChat(id: string): Promise<void> {
  chatHooks.onDelete?.(id);
  memFull.delete(id);
  memMeta.delete(id);
  try {
    const db = await open();
    await tx(db, [FULL, META], 'readwrite', (t) => { t.objectStore(FULL).delete(id); t.objectStore(META).delete(id); });
  } catch { /* ignore */ }
}

export async function clearChats(): Promise<void> {
  (await listChats()).forEach((m) => chatHooks.onDelete?.(m.id));
  memFull.clear();
  memMeta.clear();
  try {
    const db = await open();
    await tx(db, [FULL, META], 'readwrite', (t) => { t.objectStore(FULL).clear(); t.objectStore(META).clear(); });
  } catch { /* ignore */ }
}

export async function renameChat(id: string, title: string): Promise<void> {
  const rec = await loadChat(id);
  if (!rec) return;
  await saveChat({ ...rec, title: title.trim() || rec.title });
}

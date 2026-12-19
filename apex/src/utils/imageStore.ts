/**
 * Screenshots (trade journal + indicator library) live in their own IndexedDB store,
 * so the workspace JSON in localStorage stays small.
 */
import { reportStorageFailure } from './storage';

const DB = 'apexchart_images';
const STORE = 'images';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const mem = new Map<string, string>(); // fallback when IndexedDB is blocked

/** Hooks for the database sync: a new/changed image, a deleted image, and a lookup for an image this device does not have. */
export interface ImageSyncHooks {
  onPut?: (id: string, dataUrl: string) => void;
  onDelete?: (id: string) => void;
  fetchMissing?: (id: string) => Promise<string | null>;
}
let hooks: ImageSyncHooks = {};
export function setImageSyncHooks(h: ImageSyncHooks): void { hooks = h; }

/** Every image id stored on this device. */
export async function listImageIds(): Promise<string[]> {
  const ids = new Set<string>(mem.keys());
  try {
    const db = await open();
    const keys = await new Promise<IDBValidKey[]>((res, rej) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys();
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    keys.forEach((k) => ids.add(String(k)));
  } catch { /* memory ids only */ }
  return [...ids];
}

export async function putImage(id: string, dataUrl: string, opts?: { silent?: boolean }): Promise<void> {
  mem.set(id, dataUrl);
  if (!opts?.silent) hooks.onPut?.(id, dataUrl);
  try {
    const db = await open();
    await new Promise<void>((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(dataUrl, id);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch {
    // Only the in-memory copy exists: it disappears when the page closes, so say so.
    reportStorageFailure('screenshot');
  }
}

export async function getImage(id: string): Promise<string | null> {
  if (mem.has(id)) return mem.get(id)!;
  try {
    const db = await open();
    const v = await new Promise<string | null>((res, rej) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
      r.onsuccess = () => res((r.result as string) ?? null);
      r.onerror = () => rej(r.error);
    });
    if (v) { mem.set(id, v); return v; }
  } catch { /* fall through to the database */ }
  // Not on this device (new phone, cleared browser): fetch it from the database and keep a local copy.
  try {
    const remote = await hooks.fetchMissing?.(id);
    if (remote) { await putImage(id, remote, { silent: true }); return remote; }
  } catch { /* ignore */ }
  return null;
}

export async function deleteImage(id: string): Promise<void> {
  mem.delete(id);
  hooks.onDelete?.(id);
  try {
    const db = await open();
    await new Promise<void>((res) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch { /* ignore */ }
}

/** Downscale a File or data URL to a JPEG data URL (max width px) so storage stays light. */
export async function compressImage(src: File | string, maxW = 1400, quality = 0.84): Promise<string> {
  const url = typeof src === 'string' ? src : await new Promise<string>((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(src);
  });
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('Could not read that image'));
    i.src = url;
  });
  const k = Math.min(1, maxW / img.width);
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  const ctx = c.getContext('2d');
  if (!ctx) return url;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

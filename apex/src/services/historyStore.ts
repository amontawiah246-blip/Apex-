/**
 * Long-term candle storage inside the browser (IndexedDB), so years of history are downloaded or
 * imported once and then reused by the chart, Bar Replay, the Strategy Tester and the AI.
 *
 * A "series" is one market (provider + symbol) at one timeframe. It comes from either a file the
 * person imported ("import") or a download that was saved for next time ("cache"). Every series
 * remembers which time ranges it really covers, so the app never mistakes a hole for data.
 *
 * Candles are kept as Float64Array chunks of 30 days (6 numbers per candle), which keeps millions of
 * 1-minute candles fast to read and small to store.
 */
import type { Candle } from '../types/trading';
import { ROW, aggregate } from '../utils/historyCsv';
import { bucketStart, canBuild, nextBucket, type TfSpec } from '../utils/timeframes';

const DB_NAME = 'apex-history';
const CHUNK_MS = 30 * 86_400_000;
const MAX_TF_MS = 86_400_000; // up to daily candles are built from smaller ones; weekly / monthly come from the provider

export type SeriesKind = 'import' | 'cache';

export interface SeriesMeta {
  key: string;
  provider: string;
  symbol: string;
  tfMs: number;
  kind: SeriesKind;
  label: string;
  /** Time ranges (UTC ms, inclusive) the series covers, sorted and merged. */
  coverage: [number, number][];
  bars: number;
  updated: number;
}

export interface HistoryQuery {
  bars: Candle[];
  /** True when the store alone answered the whole request (the caller need not ask the provider). */
  complete: boolean;
}

let dbPromise: Promise<IDBDatabase> | null = null;
let metaCache: Map<string, SeriesMeta[]> | null = null;
const listeners = new Set<() => void>();

const seriesKey = (provider: string, symbol: string, tfMs: number) => `${provider}|${symbol}|${tfMs}`;
const marketKey = (provider: string, symbol: string) => `${provider}|${symbol}`;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB is not available')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks', { keyPath: ['key', 'm'] });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open the history database'));
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

const wrap = <T,>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });

async function loadMeta(): Promise<Map<string, SeriesMeta[]>> {
  if (metaCache) return metaCache;
  const db = await openDb();
  const all = (await wrap(db.transaction('meta', 'readonly').objectStore('meta').getAll())) as SeriesMeta[];
  const map = new Map<string, SeriesMeta[]>();
  for (const m of all) {
    const k = marketKey(m.provider, m.symbol);
    map.set(k, [...(map.get(k) ?? []), m]);
  }
  metaCache = map;
  return map;
}

const changed = () => listeners.forEach((l) => l());
export function onHistoryStoreChange(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

/** Adds a range to a sorted list of ranges, merging any that overlap or touch. */
export function mergeCoverage(list: [number, number][], add: [number, number]): [number, number][] {
  const all = [...list, add].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const r of all) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

/** Two sorted candle arrays joined into one; on equal times the second array wins. */
function mergeRows(a: Float64Array, b: Float64Array): Float64Array {
  if (a.length === 0) return b;
  const na = a.length / ROW, nb = b.length / ROW;
  const out = new Float64Array((na + nb) * ROW);
  let i = 0, j = 0, w = 0;
  while (i < na || j < nb) {
    const ta = i < na ? a[i * ROW] : Infinity, tb = j < nb ? b[j * ROW] : Infinity;
    if (ta < tb) { out.set(a.subarray(i * ROW, i * ROW + ROW), w * ROW); i++; }
    else { out.set(b.subarray(j * ROW, j * ROW + ROW), w * ROW); j++; if (ta === tb) i++; }
    w++;
  }
  return out.subarray(0, w * ROW);
}

export interface SaveOptions {
  provider: string;
  symbol: string;
  tfMs: number;
  /** ROW numbers per candle, sorted ascending, UTC ms. */
  data: Float64Array;
  kind: SeriesKind;
  label?: string;
  onProgress?: (done: number, total: number) => void;
}

/** Stores candles (merging with what is already there) and records the range as covered. */
export async function saveSeries(o: SaveOptions): Promise<SeriesMeta | null> {
  const count = o.data.length / ROW;
  if (count === 0) return null;
  const db = await openDb();
  const key = seriesKey(o.provider, o.symbol, o.tfMs);
  const first = o.data[0], last = o.data[(count - 1) * ROW];

  // Cut the candles into 30-day chunks.
  const groups = new Map<number, [number, number]>(); // chunk -> [startRow, endRowExclusive]
  for (let i = 0; i < count; i++) {
    const m = Math.floor(o.data[i * ROW] / CHUNK_MS);
    const g = groups.get(m);
    if (g) g[1] = i + 1; else groups.set(m, [i, i + 1]);
  }
  let n = 0;
  for (const [m, [s, e]] of groups) {
    const tx = db.transaction('chunks', 'readwrite');
    const store = tx.objectStore('chunks');
    const existing = (await wrap(store.get([key, m]))) as { buf: Float64Array } | undefined;
    const fresh = o.data.slice(s * ROW, e * ROW);
    store.put({ key, m, buf: existing ? mergeRows(existing.buf, fresh) : fresh });
    await done(tx);
    o.onProgress?.(++n, groups.size);
  }

  // Count candles and update the covered ranges.
  const prev = (await loadMeta()).get(marketKey(o.provider, o.symbol))?.find((s) => s.key === key);
  const coverage = mergeCoverage(prev?.coverage ?? [], [first, last + o.tfMs - 1]);
  const meta: SeriesMeta = {
    key, provider: o.provider, symbol: o.symbol, tfMs: o.tfMs,
    kind: prev?.kind === 'import' || o.kind === 'import' ? 'import' : 'cache',
    label: o.label ?? prev?.label ?? '',
    coverage, bars: 0, updated: Date.now(),
  };
  meta.bars = await countBars(key);
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put(meta);
  await done(tx);
  const map = await loadMeta();
  const mk = marketKey(o.provider, o.symbol);
  map.set(mk, [...(map.get(mk) ?? []).filter((s) => s.key !== key), meta]);
  changed();
  return meta;
}

async function countBars(key: string): Promise<number> {
  const db = await openDb();
  const rows = (await wrap(db.transaction('chunks', 'readonly').objectStore('chunks').getAll(IDBKeyRange.bound([key, -Infinity], [key, Infinity])))) as { buf: Float64Array }[];
  return rows.reduce((a, r) => a + r.buf.length / ROW, 0);
}

/** Candles of one series with from <= time <= to, as ROW numbers each. */
async function readRows(key: string, from: number, to: number): Promise<Float64Array> {
  const db = await openDb();
  const range = IDBKeyRange.bound([key, Math.floor(from / CHUNK_MS)], [key, Math.floor(to / CHUNK_MS)]);
  const chunks = (await wrap(db.transaction('chunks', 'readonly').objectStore('chunks').getAll(range))) as { buf: Float64Array }[];
  let total = 0;
  const picked: Float64Array[] = [];
  for (const c of chunks) {
    const buf = c.buf, n = buf.length / ROW;
    let lo = 0, hi = n; // first row with time >= from
    while (lo < hi) { const mid = (lo + hi) >> 1; if (buf[mid * ROW] < from) lo = mid + 1; else hi = mid; }
    const s = lo;
    lo = s; hi = n; // first row with time > to
    while (lo < hi) { const mid = (lo + hi) >> 1; if (buf[mid * ROW] <= to) lo = mid + 1; else hi = mid; }
    if (lo > s) { picked.push(buf.subarray(s * ROW, lo * ROW)); total += lo - s; }
  }
  const out = new Float64Array(total * ROW);
  let w = 0;
  for (const p of picked) { out.set(p, w); w += p.length; }
  return out;
}

function toCandles(rows: Float64Array): Candle[] {
  const n = rows.length / ROW, out: Candle[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const r = i * ROW;
    out[i] = { time: rows[r], open: rows[r + 1], high: rows[r + 2], low: rows[r + 3], close: rows[r + 4], volume: rows[r + 5], closed: true };
  }
  return out;
}

/** The series that can answer a timeframe: the same one, or the largest smaller one that divides it evenly. */
function pickSource(list: SeriesMeta[], reqMs: number): SeriesMeta | null {
  if (reqMs > MAX_TF_MS) return null;
  let best: SeriesMeta | null = null;
  for (const s of list) {
    if (s.tfMs > reqMs || reqMs % s.tfMs !== 0) continue;
    if (!best || s.tfMs > best.tfMs) best = s;
  }
  return best;
}

/**
 * Up to `limit` candles that end at or before `end` (default: now). Only answers from ranges the
 * stored series really covers. `complete` is true when the store gave the whole page.
 */
export async function queryHistory(provider: string, symbol: string, reqMs: number, end: number | undefined, limit: number): Promise<HistoryQuery> {
  const none: HistoryQuery = { bars: [], complete: false };
  let list: SeriesMeta[] | undefined;
  try { list = (await loadMeta()).get(marketKey(provider, symbol)); } catch { return none; }
  if (!list?.length) return none;
  const src = pickSource(list, reqMs);
  if (!src) return none;
  const endT = end ?? Date.now();
  const cov = src.coverage.find(([a, b]) => endT >= a && endT <= b);
  if (!cov) return none;
  const [cf, ct] = cov;

  const readTo = Math.min(ct, Math.floor(endT / reqMs) * reqMs + reqMs - 1);
  let span = (limit * 1.6 + 2) * reqMs;
  let bars: Candle[] = [];
  for (let attempt = 0; attempt < 8; attempt++) {
    const from = Math.max(cf, Math.floor((readTo - span) / reqMs) * reqMs);
    const rows = await readRows(src.key, from, readTo);
    const agg = src.tfMs === reqMs ? rows : aggregate(rows, src.tfMs, reqMs, false);
    bars = toCandles(agg).filter((b) => b.time >= cf && b.time + reqMs - 1 <= ct && b.time <= endT);
    if (bars.length >= limit || from <= cf) break;
    span *= 2;
  }
  if (bars.length > limit) bars = bars.slice(bars.length - limit);
  return { bars, complete: bars.length >= limit };
}

export async function listSeries(): Promise<SeriesMeta[]> {
  const map = await loadMeta();
  return [...map.values()].flat().sort((a, b) => a.symbol.localeCompare(b.symbol) || a.tfMs - b.tfMs);
}

/** Removes every stored series of one market (or of everything when no market is given). */
export async function deleteMarket(provider?: string, symbol?: string): Promise<void> {
  const db = await openDb();
  const map = await loadMeta();
  for (const [mk, list] of [...map]) {
    for (const s of list) {
      if (provider && (s.provider !== provider || s.symbol !== symbol)) continue;
      const tx = db.transaction(['chunks', 'meta'], 'readwrite');
      tx.objectStore('chunks').delete(IDBKeyRange.bound([s.key, -Infinity], [s.key, Infinity]));
      tx.objectStore('meta').delete(s.key);
      await done(tx);
    }
    if (!provider || mk === marketKey(provider, symbol ?? '')) map.delete(mk);
  }
  changed();
}


/* ------------------------------------------------------------------ store-only reads for the Strategy Tester */

/** Candles of any timeframe in the spec, built from smaller ones. Buckets keep the first open, highest high, lowest low, last close and summed volume. */
function aggregateSpec(data: Float64Array, spec: TfSpec): Float64Array {
  const count = data.length / ROW;
  const out = new Float64Array(count * ROW);
  let w = -1, bucket = NaN;
  for (let i = 0; i < count; i++) {
    const r = i * ROW;
    const b = bucketStart(data[r], spec);
    if (b !== bucket) {
      w++; bucket = b;
      const o = w * ROW;
      out[o] = b; out[o + 1] = data[r + 1]; out[o + 2] = data[r + 2]; out[o + 3] = data[r + 3]; out[o + 4] = data[r + 4]; out[o + 5] = data[r + 5];
    } else {
      const o = w * ROW;
      if (data[r + 2] > out[o + 2]) out[o + 2] = data[r + 2];
      if (data[r + 3] < out[o + 3]) out[o + 3] = data[r + 3];
      out[o + 4] = data[r + 4];
      out[o + 5] += data[r + 5];
    }
  }
  return out.subarray(0, (w + 1) * ROW);
}

export interface StoredRead {
  bars: Candle[];
  /** The parts of the asked range the stored data really covers (UTC ms, inclusive). */
  covered: [number, number][];
  /** Length of the stored series the candles were built from (0 when nothing could be read). */
  sourceTfMs: number;
}

/**
 * Reads candles ONLY from what is stored on this device (imported files and downloads), never from the chart
 * or a live provider. Any timeframe the stored data can build is available: 4h from 1m, weekly from daily, and so on.
 * A candle is returned only when the stored data covers all of it.
 */
export async function readStoredBars(provider: string, symbol: string, spec: TfSpec, from: number, to: number): Promise<StoredRead> {
  const none: StoredRead = { bars: [], covered: [], sourceTfMs: 0 };
  let list: SeriesMeta[] | undefined;
  try { list = (await loadMeta()).get(marketKey(provider, symbol)); } catch { return none; }
  if (!list?.length || !(from <= to)) return none;

  // The series that covers most of the asked range; on a tie the biggest candles (fewer to read).
  const covLen = (s: SeriesMeta) => s.coverage.reduce((a, [x, y]) => a + Math.max(0, Math.min(y, to) - Math.max(x, from)), 0);
  let best: SeriesMeta | null = null, bestLen = 0;
  for (const s of list) {
    if (!canBuild(s.tfMs, spec)) continue;
    const len = covLen(s);
    if (len > bestLen || (len === bestLen && len > 0 && best && s.tfMs > best.tfMs)) { best = s; bestLen = len; }
  }
  if (!best || bestLen === 0) return none;

  const bars: Candle[] = [];
  const covered: [number, number][] = [];
  for (const [cf, ct] of best.coverage) {
    const a = Math.max(cf, from), b = Math.min(ct, to);
    if (a > b) continue;
    // Read whole candles: start at the open of the candle that contains `a`, end after the one that contains `b`.
    const readFrom = Math.max(cf, bucketStart(a, spec));
    const readTo = Math.min(ct, nextBucket(bucketStart(b, spec), spec) - 1);
    const rows = await readRows(best.key, readFrom, readTo);
    const agg = best.tfMs === spec.ms && !spec.cal ? rows : aggregateSpec(rows, spec);
    const n = agg.length / ROW;
    let first = -1, last = -1;
    for (let i = 0; i < n; i++) {
      const open = agg[i * ROW];
      // only candles fully inside the stored coverage and inside the asked range
      if (open < a || nextBucket(open, spec) - 1 > ct || open > b) continue;
      if (first < 0) first = i;
      last = i;
    }
    if (first < 0) continue;
    const slice = toCandles(agg.subarray(first * ROW, (last + 1) * ROW));
    for (const c of slice) bars.push(c);
    covered.push([slice[0].time, Math.min(b, nextBucket(slice[slice.length - 1].time, spec) - 1)]);
  }
  return { bars, covered, sourceTfMs: best.tfMs };
}

/** Everything stored for one market: which candle sizes exist and the dates they cover. */
export interface StoredMarket {
  provider: string;
  symbol: string;
  /** Finest stored candle length: every timeframe from here up that it divides can be built. */
  baseTfMs: number;
  /** Earliest and latest stored time over all series. */
  from: number;
  to: number;
  series: { tfMs: number; bars: number; from: number; to: number; kind: SeriesKind }[];
}

export async function listStoredMarkets(): Promise<StoredMarket[]> {
  const out: StoredMarket[] = [];
  for (const s of await listSeries()) {
    if (!s.coverage.length || s.bars === 0) continue;
    const f = s.coverage[0][0], t = s.coverage[s.coverage.length - 1][1];
    let m = out.find((x) => x.provider === s.provider && x.symbol === s.symbol);
    if (!m) { m = { provider: s.provider, symbol: s.symbol, baseTfMs: s.tfMs, from: f, to: t, series: [] }; out.push(m); }
    m.series.push({ tfMs: s.tfMs, bars: s.bars, from: f, to: t, kind: s.kind });
    m.baseTfMs = Math.min(m.baseTfMs, s.tfMs);
    m.from = Math.min(m.from, f); m.to = Math.max(m.to, t);
  }
  return out.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/** The part of a market's stored data (any series that can build `spec`) as one [from, to] span, or null. */
export function spanFor(m: StoredMarket, spec: TfSpec): [number, number] | null {
  const ok = m.series.filter((s) => canBuild(s.tfMs, spec));
  if (!ok.length) return null;
  return [Math.min(...ok.map((s) => s.from)), Math.max(...ok.map((s) => s.to))];
}

/** Test hook: forget in-memory state so a fresh database can be opened. */
export function __resetHistoryStoreForTests() { dbPromise = null; metaCache = null; }

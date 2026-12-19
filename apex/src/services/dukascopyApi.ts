/**
 * Downloads years of Dukascopy candles (through our own server) into the local history store.
 * Used for BACKTESTING history only; live prices and the chart's normal data stay on the provider.
 */
import { ROW } from '../utils/historyCsv';
import { saveSeries } from './historyStore';
import { toDukascopyInstrument } from '../utils/dukascopyMap';

export const DUKA_TFS = [
  { id: '1m', ms: 60_000, label: '1m' },
  { id: '5m', ms: 300_000, label: '5m' },
  { id: '15m', ms: 900_000, label: '15m' },
  { id: '30m', ms: 1_800_000, label: '30m' },
  { id: '1h', ms: 3_600_000, label: '1h' },
  { id: '2h', ms: 7_200_000, label: '2h' },
  { id: '4h', ms: 14_400_000, label: '4h' },
  { id: '1d', ms: 86_400_000, label: '1D' },
] as const;
export type DukaTfId = (typeof DUKA_TFS)[number]['id'];

const DAY = 86_400_000;
/**
 * The host (AI Studio / Cloud Run) cuts any request that takes longer than a short time with a "504 Gateway Time-out" page.
 * Small candles need many more archive files per day, so they are asked for in short pieces that finish quickly.
 */
const stepFor = (tfMs: number) => (tfMs <= 60_000 ? 3 : tfMs <= 900_000 ? 7 : tfMs <= 7_200_000 ? 14 : 90) * DAY;

/** Same rule as the server, so the sheet can say "not available" before downloading anything. */
export const dukascopySupports = (symbol: string): boolean => toDukascopyInstrument(symbol) !== null;

async function fetchChunk(symbol: string, tf: string, from: number, to: number, signal?: AbortSignal): Promise<number[][]> {
  const url = `/api/dukascopy/candles?symbol=${encodeURIComponent(symbol)}&tf=${tf}&from=${from}&to=${to}`;
  let lastErr = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await fetch(url, { signal });
      const text = await r.text();
      let j: { rows?: unknown; error?: string } = {};
      try { j = JSON.parse(text); } catch { /* not JSON: a proxy or timeout page */ }
      if (r.ok && Array.isArray(j.rows)) return j.rows as number[][];
      // Say what really came back (a gateway timeout page, an empty reply ...) instead of a vague error, and try again.
      lastErr = j.error ?? (r.ok ? `unexpected reply from the server (HTTP ${r.status}): ${text.replace(/\s+/g, ' ').slice(0, 120) || 'empty'}` : `HTTP ${r.status}`);
      if (r.status >= 400 && r.status < 500) break; // a 4xx will not get better by retrying
    } catch (e) {
      if (signal?.aborted) throw e;
      lastErr = e instanceof Error ? e.message : String(e);
    }
    await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
  }
  throw new Error(lastErr || 'download failed');
}

export interface DukaResult { candles: number; from: number; to: number }

export async function downloadDukascopy(o: {
  provider: string; symbol: string; tf: DukaTfId; years: number;
  /** Never start earlier than this (the market's first day on Dukascopy), so "as far back as possible" does not ask for years that do not exist. */
  sinceMs?: number;
  onProgress?: (text: string, pct: number) => void; signal?: AbortSignal;
}): Promise<DukaResult> {
  const tfMs = DUKA_TFS.find((t) => t.id === o.tf)!.ms;
  const end = Date.now() - 2 * 3_600_000;
  const start = Math.max(o.sinceMs ?? 0, end - o.years * 365 * DAY);
  const STEP = stepFor(tfMs);
  const chunks = Math.ceil((end - start) / STEP);
  let total = 0, first = 0, last = 0, pending: number[][] = [];

  const flush = async () => {
    if (pending.length === 0) return;
    const data = new Float64Array(pending.length * ROW);
    pending.forEach((r, i) => data.set(r.slice(0, ROW), i * ROW));
    await saveSeries({ provider: o.provider, symbol: o.symbol, tfMs, data, kind: 'import', label: 'Dukascopy (bid)' });
    pending = [];
  };

  for (let c = 0; c < chunks; c++) {
    const from = start + c * STEP, to = Math.min(end, from + STEP);
    o.onProgress?.(`Downloading ${new Date(from).toISOString().slice(0, 10)} → ${new Date(to).toISOString().slice(0, 10)} …`, c / chunks);
    const rows = await fetchChunk(o.symbol, o.tf, from, to, o.signal);
    for (const r of rows ?? []) {
      if (r[0] <= last) continue; // chunk edges can repeat a candle
      pending.push(r);
      total++; last = r[0]; if (!first) first = r[0];
    }
    if (pending.length >= 150_000 || c === chunks - 1) await flush(); // save as we go, memory stays small
  }
  await flush();
  o.onProgress?.('Done', 1);
  return { candles: total, from: first, to: last };
}

export interface DukaManyResult { tf: DukaTfId; ok: boolean; candles: number; from: number; to: number; error?: string }

/**
 * Several timeframes in one go (multi-timeframe strategies). Bigger candles first, because they are
 * quick, so the higher timeframes are ready while the long 1m / 5m downloads are still running.
 * One timeframe failing does not stop the others; Stop ends the whole run and keeps what was saved.
 */
export async function downloadDukascopyMany(o: {
  provider: string; symbol: string; tfs: DukaTfId[]; years: number;
  /** First day the market has candles of this size (see availableFrom in marketCatalog). */
  sinceFor?: (tfMs: number) => number;
  onProgress?: (text: string, pct: number, tf: DukaTfId, index: number, count: number) => void;
  onDone?: (r: DukaManyResult) => void; signal?: AbortSignal;
}): Promise<DukaManyResult[]> {
  const order = DUKA_TFS.filter((t) => o.tfs.includes(t.id)).sort((a, b) => b.ms - a.ms).map((t) => t.id as DukaTfId);
  const out: DukaManyResult[] = [];
  for (let i = 0; i < order.length; i++) {
    const tf = order[i];
    if (o.signal?.aborted) break;
    try {
      const tfMs = DUKA_TFS.find((t) => t.id === tf)!.ms;
      const r = await downloadDukascopy({ provider: o.provider, symbol: o.symbol, tf, years: o.years, sinceMs: o.sinceFor?.(tfMs), signal: o.signal,
        onProgress: (text, pct) => o.onProgress?.(text, pct, tf, i, order.length) });
      const res = { tf, ok: true, ...r };
      out.push(res); o.onDone?.(res);
    } catch (e) {
      if (o.signal?.aborted) break;
      const res = { tf, ok: false, candles: 0, from: 0, to: 0, error: e instanceof Error ? e.message : String(e) };
      out.push(res); o.onDone?.(res);
    }
  }
  return out;
}

/**
 * Reading free historical-candle files (HistData, Dukascopy, MetaTrader 4/5, TradingView, Stooq, any
 * "time,open,high,low,close,volume" file) and turning them into the candles the app uses.
 *
 * Millions of one-minute candles are held in plain Float64Arrays (6 numbers per candle: time, open,
 * high, low, close, volume), never as objects, so six years of 1-minute gold fits in memory.
 * Pure code (no React, no browser APIs) so it can be tested in Node.
 */

export const ROW = 6; // time, open, high, low, close, volume

export type CsvFormat = 'histdata' | 'mt5' | 'dukascopy' | 'iso' | 'epoch' | 'unknown';

export interface ParsedHistory {
  /** Candles sorted by time, ROW numbers each. Time is UTC milliseconds. */
  data: Float64Array;
  count: number;
  format: CsvFormat;
  skippedLines: number;
  /** Most common gap between candles, snapped to a normal timeframe, or 0 when it cannot be told. */
  baseTfMs: number;
  first: number;
  last: number;
}

const MIN = 60_000;
export const KNOWN_TF_MS = [MIN, 3 * MIN, 5 * MIN, 15 * MIN, 30 * MIN, 60 * MIN, 120 * MIN, 240 * MIN, 1440 * MIN];

const RE_YMD_DOTS = /^(\d{4})[./-](\d{2})[./-](\d{2})$/;
const RE_DMY_DOTS = /^(\d{2})[./-](\d{2})[./-](\d{4})$/;
const RE_COMPACT = /^(\d{4})(\d{2})(\d{2})(?:[ T]?(\d{2})(\d{2})(\d{2})?)?$/;
const RE_TIME = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;
const RE_ISO = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const RE_DMY_TIME = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;

const utc = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) => Date.UTC(y, mo - 1, d, h, mi, s);

/** One time cell (or a date cell plus a time cell) to UTC milliseconds, ignoring any offset; NaN when it is not a time. */
export function parseTimeCells(a: string, b?: string): { ms: number; used: number } {
  let m: RegExpExecArray | null;
  if (/^\d{10}$/.test(a)) return { ms: Number(a) * 1000, used: 1 };
  if (/^\d{13}$/.test(a)) return { ms: Number(a), used: 1 };
  if ((m = RE_ISO.exec(a))) {
    let ms = utc(+m[1], +m[2], +m[3], +m[4], +m[5], m[6] ? +m[6] : 0);
    const z = m[7];
    if (z && z !== 'Z') { // an explicit offset in the text beats the one chosen by the person
      const sign = z[0] === '-' ? -1 : 1, digits = z.slice(1).replace(':', '');
      ms -= sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4))) * MIN;
    }
    return { ms, used: 1, ...(z ? { explicit: true } : {}) } as { ms: number; used: number };
  }
  if ((m = RE_DMY_TIME.exec(a))) return { ms: utc(+m[3], +m[2], +m[1], +m[4], +m[5], m[6] ? +m[6] : 0), used: 1 };
  if ((m = RE_COMPACT.exec(a)) && (a.length === 8 || a.length >= 13 || /[ T]/.test(a))) {
    return { ms: utc(+m[1], +m[2], +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0), used: 1 };
  }
  let date: number[] | null = null;
  if ((m = RE_YMD_DOTS.exec(a))) date = [+m[1], +m[2], +m[3]];
  else if ((m = RE_DMY_DOTS.exec(a))) date = [+m[3], +m[2], +m[1]];
  if (date) {
    const t = b ? RE_TIME.exec(b) : null;
    if (t) return { ms: utc(date[0], date[1], date[2], +t[1], +t[2], t[3] ? +t[3] : 0), used: 2 };
    return { ms: utc(date[0], date[1], date[2]), used: 1 };
  }
  return { ms: NaN, used: 1 };
}

function detectFormat(firstCell: string, header: string): CsvFormat {
  const h = header.toLowerCase();
  if (h.includes('gmt time')) return 'dukascopy';
  if (h.includes('<date>') || h.includes('<time>')) return 'mt5';
  if (/^\d{8}( |T)?\d{6}$/.test(firstCell) || /^\d{8} \d{6}$/.test(firstCell)) return 'histdata';
  if (/^\d{10}(\d{3})?$/.test(firstCell)) return 'epoch';
  if (RE_ISO.test(firstCell)) return 'iso';
  if (RE_YMD_DOTS.test(firstCell)) return 'mt5';
  if (RE_DMY_TIME.test(firstCell)) return 'dukascopy';
  return 'unknown';
}

export class CsvBarParser {
  private buf: Float64Array;
  private n = 0;
  private tail = '';
  private delim = '';
  private format: CsvFormat = 'unknown';
  private header = '';
  private skipped = 0;
  private sawData = false;
  /** Minutes to subtract from the file's clock to get UTC (EST no-DST = -300, UTC+2 = 120). */
  constructor(private utcOffsetMinutes = 0, capacity = 1 << 16) {
    this.buf = new Float64Array(capacity * ROW);
  }

  private grow() {
    const next = new Float64Array(this.buf.length * 2);
    next.set(this.buf);
    this.buf = next;
  }

  push(text: string) {
    const all = this.tail + text;
    const lines = all.split(/\r?\n/);
    this.tail = lines.pop() ?? '';
    for (const line of lines) this.line(line);
  }

  private line(raw: string) {
    const line = raw.trim();
    if (!line) return;
    if (!this.delim) {
      const counts: Record<string, number> = { ';': 0, '\t': 0, ',': 0 };
      for (const ch of line) if (ch in counts) counts[ch]++;
      this.delim = counts[';'] > 0 ? ';' : counts['\t'] > 0 ? '\t' : counts[','] > 0 ? ',' : ',';
    }
    const cells = line.split(this.delim).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cells.length < 5) { this.skipped++; return; }
    const t = parseTimeCells(cells[0], cells[1]);
    if (Number.isNaN(t.ms)) {
      if (!this.sawData && !this.header) this.header = line; // a header row
      else this.skipped++;
      return;
    }
    if (!this.sawData) { this.sawData = true; this.format = detectFormat(cells[0], this.header); }
    const o = cells.slice(t.used).map(Number);
    if (o.length < 4 || o.slice(0, 4).some((v) => !Number.isFinite(v))) { this.skipped++; return; }
    const explicit = RE_ISO.exec(cells[0])?.[7];
    const ms = /^\d{10}(\d{3})?$/.test(cells[0]) || explicit ? t.ms : t.ms - this.utcOffsetMinutes * MIN;
    // Some files list the candle's close, high, low, open in another order; trust the values only when sane.
    let open = o[0], high = o[1], low = o[2], close = o[3];
    if (high < low) [high, low] = [low, high];
    high = Math.max(high, open, close);
    low = Math.min(low, open, close);
    if (this.n * ROW + ROW > this.buf.length) this.grow();
    const i = this.n * ROW;
    this.buf[i] = ms; this.buf[i + 1] = open; this.buf[i + 2] = high; this.buf[i + 3] = low; this.buf[i + 4] = close;
    this.buf[i + 5] = Number.isFinite(o[4]) ? o[4] : 0;
    this.n++;
  }

  finish(): ParsedHistory {
    if (this.tail) { this.line(this.tail); this.tail = ''; }
    let data = this.buf.subarray(0, this.n * ROW);
    data = sortAndDedupe(data, this.n);
    const count = data.length / ROW;
    return {
      data, count, format: this.format, skippedLines: this.skipped,
      baseTfMs: inferBaseTfMs(data),
      first: count ? data[0] : 0,
      last: count ? data[(count - 1) * ROW] : 0,
    };
  }
}

/** Sorts candles by time (only when needed) and keeps the last of any duplicate times. */
export function sortAndDedupe(data: Float64Array, count = data.length / ROW): Float64Array {
  let sorted = true;
  for (let i = 1; i < count; i++) if (data[i * ROW] <= data[(i - 1) * ROW]) { sorted = false; break; }
  if (sorted) return data.subarray(0, count * ROW);
  const idx = new Uint32Array(count);
  for (let i = 0; i < count; i++) idx[i] = i;
  idx.sort((a, b) => data[a * ROW] - data[b * ROW] || a - b);
  const out = new Float64Array(count * ROW);
  let w = 0;
  for (let k = 0; k < count; k++) {
    const r = idx[k] * ROW;
    if (w > 0 && out[(w - 1) * ROW] === data[r]) w--; // duplicate time: later line wins
    out.set(data.subarray(r, r + ROW), w * ROW);
    w++;
  }
  return out.subarray(0, w * ROW);
}

/** The usual gap between candles, snapped to a normal timeframe (0 if it cannot be told). */
export function inferBaseTfMs(data: Float64Array): number {
  const count = data.length / ROW;
  if (count < 3) return 0;
  const tally = new Map<number, number>();
  const stop = Math.min(count - 1, 5000);
  for (let i = 1; i <= stop; i++) {
    const d = data[i * ROW] - data[(i - 1) * ROW];
    tally.set(d, (tally.get(d) ?? 0) + 1);
  }
  let best = 0, bestN = 0;
  for (const [d, n] of tally) if (n > bestN) { best = d; bestN = n; }
  let snap = 0, err = Infinity;
  for (const tf of KNOWN_TF_MS) { const e = Math.abs(tf - best); if (e < err) { err = e; snap = tf; } }
  return err <= snap * 0.1 ? snap : 0;
}

/** Candles of a bigger timeframe built from smaller ones. Only complete buckets that are fully inside the data are kept. */
export function aggregate(data: Float64Array, fromTfMs: number, toTfMs: number, trimEdges = true): Float64Array {
  if (toTfMs === fromTfMs) return data;
  const count = data.length / ROW;
  const out = new Float64Array(count * ROW); // never more rows than the input
  let w = -1, bucket = NaN;
  for (let i = 0; i < count; i++) {
    const r = i * ROW, t = data[r];
    const b = Math.floor(t / toTfMs) * toTfMs;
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
  const n = w + 1;
  // The data may begin or end part-way through a bucket; such a bucket would be a short, misleading candle.
  let start = 0, end = n;
  if (trimEdges && n > 0) {
    const firstT = data[0], lastT = data[(count - 1) * ROW];
    if (firstT > out[0]) start = 1;
    if (lastT + fromTfMs < out[(n - 1) * ROW] + toTfMs) end = n - 1;
  }
  return out.subarray(start * ROW, Math.max(start, end) * ROW);
}

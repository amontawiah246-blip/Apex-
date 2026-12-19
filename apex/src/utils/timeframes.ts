/**
 * Every timeframe the Strategy Tester offers (the same list MetaTrader 5 has) and the maths to build
 * any of them from smaller stored candles. Minutes to 1 day are fixed lengths from the UTC epoch;
 * weeks start on Monday and months on the 1st, both in UTC.
 */
const MIN = 60_000;
export const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;

export interface TfSpec {
  /** Short id used in the UI and in saved settings: 1m, 15m, 4h, 1D, 1W, 1M. */
  id: string;
  label: string;
  /** Nominal length in ms (a month is 30 days here; use nextBucket() for real calendar months). */
  ms: number;
  cal?: 'W' | 'M';
  /** Pine timeframe string, as request.security() and timeframe.period use it. */
  pine: string;
}

const fixed = (id: string, label: string, minutes: number): TfSpec => ({ id, label, ms: minutes * MIN, pine: minutes % 1440 === 0 ? `${minutes / 1440}D` : String(minutes) });

/** M1 M2 M3 M4 M5 M6 M10 M12 M15 M20 M30 H1 H2 H3 H4 H6 H8 H12 D1 W1 MN1: MetaTrader 5's list. */
export const MT5_TFS: TfSpec[] = [
  fixed('1m', '1 minute (M1)', 1), fixed('2m', '2 minutes (M2)', 2), fixed('3m', '3 minutes (M3)', 3), fixed('4m', '4 minutes (M4)', 4),
  fixed('5m', '5 minutes (M5)', 5), fixed('6m', '6 minutes (M6)', 6), fixed('10m', '10 minutes (M10)', 10), fixed('12m', '12 minutes (M12)', 12),
  fixed('15m', '15 minutes (M15)', 15), fixed('20m', '20 minutes (M20)', 20), fixed('30m', '30 minutes (M30)', 30),
  fixed('1h', '1 hour (H1)', 60), fixed('2h', '2 hours (H2)', 120), fixed('3h', '3 hours (H3)', 180), fixed('4h', '4 hours (H4)', 240),
  fixed('6h', '6 hours (H6)', 360), fixed('8h', '8 hours (H8)', 480), fixed('12h', '12 hours (H12)', 720),
  { id: '1D', label: '1 day (D1)', ms: DAY_MS, pine: 'D' },
  { id: '1W', label: '1 week (W1)', ms: WEEK_MS, cal: 'W', pine: 'W' },
  { id: '1M', label: '1 month (MN1)', ms: 30 * DAY_MS, cal: 'M', pine: 'M' },
];

export const tfById = (id: string): TfSpec | undefined => MT5_TFS.find((t) => t.id === id);

/** The spec for a length in ms (the chart's own timeframe ids such as "1h" or "15m" included). */
export function tfFromMs(ms: number): TfSpec | undefined { return MT5_TFS.find((t) => !t.cal && t.ms === ms); }

/**
 * Reads a timeframe written any way a script or the app writes it: "15", "60", "240", "D", "1D", "W", "M",
 * "15m", "4h", "1d", "1w", "3M". Returns null when it is not a timeframe this tester can build.
 */
export function parseTf(raw: string | number | undefined | null): TfSpec | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const direct = MT5_TFS.find((t) => t.id === s || t.pine === s);
  if (direct) return direct;
  let m = /^(\d+)\s*(m|min|minute|minutes)$/i.exec(s) ?? /^(\d+)$/.exec(s);
  if (m) { const n = Number(m[1]); return n > 0 ? customMinutes(n) : null; }
  m = /^(\d+)\s*(h|hr|hour|hours)$/i.exec(s);
  if (m) { const n = Number(m[1]) * 60; return n > 0 ? customMinutes(n) : null; }
  m = /^(\d*)\s*(d|day|days)$/i.exec(s);
  if (m) { const n = Number(m[1] || 1); return n === 1 ? tfById('1D')! : n > 1 ? customMinutes(n * 1440) : null; }
  m = /^(\d*)\s*(w|week|weeks)$/i.exec(s);
  if (m) { const n = Number(m[1] || 1); return n === 1 ? tfById('1W')! : n > 1 ? { id: `${n}W`, label: `${n} weeks`, ms: n * WEEK_MS, pine: `${n}W` } : null; }
  m = /^(\d*)\s*(M|mo|mon|month|months)$/.exec(s);
  if (m && (s.endsWith('M') || /mo/i.test(s))) { const n = Number(m[1] || 1); return n === 1 ? tfById('1M')! : null; }
  return null;
}

function customMinutes(n: number): TfSpec {
  const known = MT5_TFS.find((t) => !t.cal && t.ms === n * MIN);
  if (known) return known;
  if (n % 1440 === 0) return { id: `${n / 1440}D`, label: `${n / 1440} days`, ms: n * MIN, pine: `${n / 1440}D` };
  return { id: `${n}m`, label: `${n} minutes`, ms: n * MIN, pine: String(n) };
}

/** Start of the candle that contains time t. */
export function bucketStart(t: number, spec: TfSpec): number {
  if (spec.cal === 'W') return Math.floor((t - 4 * DAY_MS) / WEEK_MS) * WEEK_MS + 4 * DAY_MS; // 1970-01-05 was a Monday
  if (spec.cal === 'M') { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); }
  return Math.floor(t / spec.ms) * spec.ms;
}

/** Start of the candle after the one that opens at `open`. */
export function nextBucket(open: number, spec: TfSpec): number {
  if (spec.cal === 'M') { const d = new Date(open); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); }
  return open + spec.ms;
}

/** True when a series of `srcMs` candles can build this timeframe exactly. */
export function canBuild(srcMs: number, spec: TfSpec): boolean {
  if (spec.cal) return srcMs <= DAY_MS && DAY_MS % srcMs === 0;
  return srcMs <= spec.ms && spec.ms % srcMs === 0;
}

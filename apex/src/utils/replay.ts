/**
 * Bar Replay maths, kept free of React so it can be tested.
 *
 * Replay time (`cutoff`) is a UTC millisecond timestamp. A candle is visible when its open time is
 * at or before the cutoff. Replay always moves from real candle to real candle, so market gaps
 * (weekends, holidays, the Deriv index session break) never stall it.
 */
import type { Bar } from '../types/trading';

const MIN = 60_000;

/** Index of the last bar with time <= t, or -1. `bars` must be sorted ascending. */
export function lastIndexAtOrBefore(bars: Bar[], t: number): number {
  let lo = 0, hi = bars.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** Open time of the first candle after `cutoff`, or null when `cutoff` is already on the newest candle. */
export function nextBarTime(bars: Bar[], cutoff: number): number | null {
  const i = lastIndexAtOrBefore(bars, cutoff);
  return i + 1 < bars.length ? bars[i + 1].time : null;
}

/** Intrabar replay is built from 1-minute candles, so it needs a chart of 5m to 4h. */
export function intrabarSupported(tfMs: number): boolean {
  return tfMs >= 5 * MIN && tfMs <= 240 * MIN;
}

/** How far one intrabar step moves the clock: about 15 steps per candle, on a clean number. */
export function intrabarStepMs(tfMs: number): number {
  if (tfMs <= 15 * MIN) return MIN;
  if (tfMs <= 60 * MIN) return 5 * MIN;
  return 15 * MIN;
}

export interface ReplayAdvance {
  /** New cutoff, or null when replay cannot move (already at the end of the data). */
  cutoff: number | null;
  /** True when the end of the data was reached by this move (caller pauses playback). */
  atEnd: boolean;
}

/**
 * One step forward. Normal mode: to the next real candle. Intrabar mode: a short step inside the
 * current candle, never past the open of the next one.
 */
export function advanceReplay(bars: Bar[], cutoff: number, tfMs: number, intrabar: boolean): ReplayAdvance {
  const i = lastIndexAtOrBefore(bars, cutoff);
  if (i < 0) return { cutoff: bars.length ? bars[0].time : null, atEnd: false };
  const next = i + 1 < bars.length ? bars[i + 1].time : null;
  if (!intrabar) return next === null ? { cutoff: null, atEnd: true } : { cutoff: next, atEnd: next === bars[bars.length - 1].time };
  const step = intrabarStepMs(tfMs);
  const candleEnd = bars[i].time + tfMs;
  const limit = next ?? candleEnd - step; // last candle: stop at its last step
  const moved = Math.min(cutoff + step, limit);
  if (moved <= cutoff) return { cutoff: null, atEnd: true };
  return { cutoff: moved, atEnd: next === null && moved >= limit };
}

/**
 * The candles a replay shows. Whole candles up to the cutoff; in intrabar mode the newest candle is
 * rebuilt from the 1-minute candles that have happened so far (so it grows like a live candle).
 * While those are still loading the candle is shown flat at its open, never with future prices.
 */
export function buildReplayBars(bars: Bar[], cutoff: number, tfMs: number, intrabar: boolean, subBars: Bar[]): Bar[] {
  const i = lastIndexAtOrBefore(bars, cutoff);
  if (i < 0) return [];
  const shown = bars.slice(0, i + 1);
  if (!intrabar) return shown;
  const last = shown[i];
  const end = last.time + tfMs;
  if (cutoff >= end) return shown; // cutoff is past this candle: it is complete
  const inside = subBars.filter((s) => s.time >= last.time && s.time <= cutoff && s.time < end);
  if (inside.length === 0) {
    shown[i] = { ...last, high: last.open, low: last.open, close: last.open, volume: 0, closed: false };
    return shown;
  }
  shown[i] = {
    ...last,
    open: inside[0].open,
    high: Math.max(...inside.map((s) => s.high)),
    low: Math.min(...inside.map((s) => s.low)),
    close: inside[inside.length - 1].close,
    volume: inside.reduce((a, s) => a + (s.volume || 0), 0),
    closed: false,
  };
  return shown;
}

/** The newest fully finished candle at this cutoff (what orders and stops are checked against). */
export function lastCompletedBar(bars: Bar[], cutoff: number, tfMs: number, intrabar: boolean): Bar | null {
  const i = lastIndexAtOrBefore(bars, cutoff);
  if (i < 0) return null;
  if (!intrabar || cutoff >= bars[i].time + tfMs) return bars[i];
  return i > 0 ? bars[i - 1] : null;
}

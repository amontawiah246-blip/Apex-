/**
 * Decides how new data reaches a Lightweight Charts series, and how the visible range must move.
 *
 * Five cases (see FeedResult.change):
 *  'tail'     same first bar; last bar replaced and/or bars appended   -> series.update()  (range untouched)
 *  'prepend'  older bars added in front (pagination)                   -> setData(), content shifts +N
 *  'evict'    oldest bars dropped because history is capped (rolling)  -> setData(), content shifts -N
 *  'rewrite'  bars merged into the middle (gap fill)                   -> setData(), shift 0
 *  'new'      nothing in common (symbol/timeframe switch, first load)  -> setData(), view must be repositioned
 * Pagination and eviction are distinct: they can never be confused because they are told apart by
 * whether the new first bar is OLDER or NEWER than the previous first bar.
 */
export interface FeedTarget<T> {
  setData(data: T[]): void;
  update(point: T): void;
}

export type FeedChange = 'noop' | 'tail' | 'prepend' | 'evict' | 'rewrite' | 'new';

export interface FeedResult {
  change: FeedChange;
  /** Index shift of previously existing bars: +prepended, -evicted, 0 otherwise. */
  shift: number;
  /** Number of points before / after this call. */
  prevLength: number;
  length: number;
  /** false when the new data shares nothing with the old data. */
  overlap: boolean;
  /** Convenience: true when the series was replaced with setData(). */
  full: boolean;
}

function indexOfTime<T extends { time: number }>(arr: T[], time: number): number {
  let lo = 0, hi = arr.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = arr[mid].time;
    if (t === time) return mid;
    if (t < time) lo = mid + 1; else hi = mid - 1;
  }
  return -1;
}
/** First index in a sorted number array with value >= x. */
function lowerBound(arr: number[], x: number): number {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < x) lo = mid + 1; else hi = mid; }
  return lo;
}

/** Median spacing of the first few points; robust to one weekend gap. */
export function typicalInterval(times: number[]): number {
  const n = Math.min(times.length - 1, 12);
  if (n < 1) return 0;
  const diffs: number[] = [];
  for (let i = 0; i < n; i++) diffs.push(times[i + 1] - times[i]);
  diffs.sort((a, b) => a - b);
  return diffs[diffs.length >> 1];
}

export class SeriesFeeder<T extends { time: number }> {
  private times: number[] = [];
  private interval = 0;

  get length(): number { return this.times.length; }
  reset() { this.times = []; this.interval = 0; }

  apply(target: FeedTarget<T>, next: T[], forceReset = false): FeedResult {
    const prevLength = this.times.length;
    const done = (change: FeedChange, shift: number, overlap: boolean, full: boolean): FeedResult => {
      this.times = next.map((p) => p.time);
      this.interval = typicalInterval(this.times);
      return { change, shift, prevLength, length: next.length, overlap, full };
    };

    if (next.length === 0) {
      if (prevLength > 0) target.setData([]);
      const r = done(prevLength > 0 ? 'new' : 'noop', 0, false, prevLength > 0);
      return r;
    }

    const prev = this.times;
    const nextTimes = next.map((p) => p.time);
    const nextInterval = typicalInterval(nextTimes);
    const sameSpacing = this.interval === 0 || nextInterval === 0 || this.interval === nextInterval;
    if (prevLength === 0 || forceReset || !sameSpacing) {
      target.setData(next);
      return done('new', 0, false, true);
    }

    const prevFirst = prev[0], prevLast = prev[prevLength - 1];
    const lastIdx = indexOfTime(next, prevLast);
    if (lastIdx < 0) { // previous newest bar is gone (replay rewind, unrelated data)
      target.setData(next);
      return done('new', 0, false, true);
    }

    const nextFirst = nextTimes[0];
    if (nextFirst === prevFirst) {
      if (lastIdx === prevLength - 1) { // same head, same length up to the old last bar: only the tail moved
        for (let i = lastIdx; i < next.length; i++) target.update(next[i]);
        return done('tail', 0, true, false);
      }
      target.setData(next); // something was inserted/removed in the middle
      return done('rewrite', 0, true, true);
    }

    if (nextFirst < prevFirst) { // pagination: older bars in front
      const firstIdx = indexOfTime(next, prevFirst);
      if (firstIdx >= 0 && lastIdx - firstIdx === prevLength - 1) {
        target.setData(next);
        return done('prepend', firstIdx, true, true);
      }
      target.setData(next);
      return done('rewrite', firstIdx > 0 ? firstIdx : 0, firstIdx >= 0, true);
    }

    // nextFirst > prevFirst: rolling window, oldest bars were evicted
    const k0 = lowerBound(prev, nextFirst); // how many old bars fell off the front
    if (prev[k0] === nextFirst && lastIdx === prevLength - 1 - k0) {
      target.setData(next);
      return done('evict', -k0, true, true);
    }
    target.setData(next);
    return done('rewrite', 0, true, true);
  }
}

/**
 * Where the visible logical range must go after a feed, so the same candles stay under the same
 * pixels. Returns null when the view should NOT be restored (new series: position it fresh).
 *  - following the latest bar: keep the offset to the newest bar  (delta = length change)
 *  - scrolled back in history:  keep the same candles in view     (delta = shift)
 * Pure 'tail' updates need no restore: the library handles them (shiftVisibleRangeOnNewBar).
 */
export interface Range { from: number; to: number }
export function restoredRange(saved: Range | null, res: FeedResult): Range | null {
  if (!saved || !res.full || !res.overlap || res.change === 'new') return null;
  const following = saved.to >= res.prevLength - 1;
  const delta = following ? res.length - res.prevLength : res.shift;
  return { from: saved.from + delta, to: saved.to + delta };
}

/** Pagination trigger, kept separate from eviction: eviction moves the first bar NEWER and never re-triggers. */
export interface OlderRequest { firstTime: number; at: number }
export function shouldRequestOlder(
  prev: OlderRequest | null, firstTime: number, now: number, retryMs: number
): boolean {
  if (!prev) return true;
  if (firstTime < prev.firstTime) return true; // previous request delivered older bars; ask again
  return now - prev.at > retryMs;              // same or newer first bar: wait (covers failed requests + eviction)
}

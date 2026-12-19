import { typicalInterval } from './seriesFeeder';

/** Fractional bar index for a ms timestamp. Extrapolates past both ends using the typical interval. */
export function timeToLogicalIndex(timesMs: number[], t: number, fallbackStepMs: number): number {
  const n = timesMs.length;
  if (n === 0) return NaN;
  const step = Math.max(1, typicalInterval(timesMs) || fallbackStepMs || 60_000);
  if (t <= timesMs[0]) return (t - timesMs[0]) / step;
  if (t >= timesMs[n - 1]) return n - 1 + (t - timesMs[n - 1]) / step;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (timesMs[mid] <= t) lo = mid; else hi = mid;
  }
  return lo + (t - timesMs[lo]) / (timesMs[lo + 1] - timesMs[lo]);
}

/** Inverse of timeToLogicalIndex: ms timestamp for a fractional bar index (extrapolates past both ends). */
export function logicalIndexToTime(timesMs: number[], idx: number, fallbackStepMs: number): number {
  const n = timesMs.length;
  if (n === 0) return NaN;
  const step = Math.max(1, typicalInterval(timesMs) || fallbackStepMs || 60_000);
  if (idx <= 0) return timesMs[0] + idx * step;
  if (idx >= n - 1) return timesMs[n - 1] + (idx - (n - 1)) * step;
  const i = Math.floor(idx);
  return timesMs[i] + (idx - i) * (timesMs[i + 1] - timesMs[i]);
}

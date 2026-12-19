/**
 * Time boundary between the app and Lightweight Charts.
 *
 * The app stores every timestamp as UTC milliseconds (Candle.time, AnchorPoint.time).
 * Lightweight Charts wants UTC seconds. The conversion happens ONLY in `msToChartTime`,
 * and that function is called ONLY by the data adapters in this folder
 * (`toChartBars`, `toLinePoints`). Nothing else converts: the drawing mapper works on
 * bar indices, and the crosshair uses `param.logical`, so no seconds ever flow back.
 */
import type { UTCTimestamp } from 'lightweight-charts';
import type { Bar } from '../../../types/trading';

export const msToChartTime = (ms: number): UTCTimestamp => Math.floor(ms / 1000) as UTCTimestamp;

export interface ChartCandle {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
  color?: string;
  borderColor?: string;
  wickColor?: string;
}
export interface ChartValuePoint {
  time: UTCTimestamp;
  value?: number; // omitted = whitespace, keeps indices aligned with the candles
  color?: string;
}

/** Sorted ascending, one entry per second-bucket (last write wins), finite OHLC only. */
export function normalizeBars(bars: Bar[]): Bar[] {
  const sorted = [...bars].sort((a, b) => a.time - b.time);
  const out: Bar[] = [];
  for (const b of sorted) {
    if (!Number.isFinite(b.time) || !Number.isFinite(b.open) || !Number.isFinite(b.high) ||
        !Number.isFinite(b.low) || !Number.isFinite(b.close)) continue;
    const prev = out[out.length - 1];
    if (prev && msToChartTime(prev.time) === msToChartTime(b.time)) out[out.length - 1] = b;
    else out.push(b);
  }
  return out;
}

export function toChartBars(bars: Bar[], styles?: { color?: string; borderColor?: string; wickColor?: string }[]): ChartCandle[] {
  return bars.map((b, i) => ({
    time: msToChartTime(b.time), open: b.open, high: b.high, low: b.low, close: b.close, ...(styles?.[i] ?? {}),
  }));
}

/** values[i] belongs to bars[i]; null becomes whitespace so every series has the same time points. */
export function toLinePoints(
  bars: Bar[], values: (number | null)[], colors?: (string | null)[]
): ChartValuePoint[] {
  return bars.map((b, i) => {
    const v = values[i];
    const p: ChartValuePoint = { time: msToChartTime(b.time) };
    if (v != null && Number.isFinite(v)) {
      p.value = v;
      const c = colors?.[i];
      if (c) p.color = c;
    }
    return p;
  });
}

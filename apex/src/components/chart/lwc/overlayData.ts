/** Pure data builders for chart overlays and candle styles (no library, unit tested). */
import type { Bar } from '../../../types/trading';

/**
 * Compare series scaled onto the main price axis, one value per main bar (null = no data).
 * Anchored at the first main bar that the compare symbol also has (stable while scrolling).
 */
export function alignCompare(main: Bar[], cmp: Bar[]): (number | null)[] {
  const byTime = new Map<number, number>();
  for (const b of cmp) byTime.set(b.time, b.close);
  let anchorMain: number | null = null, anchorCmp: number | null = null;
  for (const b of main) {
    const v = byTime.get(b.time);
    if (v !== undefined && v !== 0) { anchorMain = b.close; anchorCmp = v; break; }
  }
  if (anchorMain === null || anchorCmp === null) return main.map(() => null);
  return main.map((b) => { const v = byTime.get(b.time); return v === undefined ? null : anchorMain! * (v / anchorCmp!); });
}

export function hexToRgba(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex.trim());
  if (!m) return hex;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

export interface CandleColors { bullBody: string; bearBody: string; bullBorder: string; bearBorder: string; bullWick: string; bearWick: string }
export interface CandleStyle { color?: string; borderColor?: string; wickColor?: string }

/** Per-candle colour overrides for hollow and volume-weighted candles (null = use series colours). */
export function candleStyles(bars: Bar[], type: 'hollow' | 'volume_candles', c: CandleColors): CandleStyle[] {
  if (type === 'hollow') {
    return bars.map((b) => (b.close >= b.open
      ? { color: 'rgba(0,0,0,0)', borderColor: c.bullBorder, wickColor: c.bullWick }
      : {}));
  }
  let maxVol = 0;
  for (const b of bars) if (b.volume > maxVol) maxVol = b.volume;
  return bars.map((b) => {
    if (maxVol <= 0) return {};
    const alpha = Math.min(1, 0.35 + 0.95 * (b.volume / maxVol)); // same ratio as the removed renderer
    const up = b.close >= b.open;
    return { color: hexToRgba(up ? c.bullBody : c.bearBody, alpha) };
  });
}

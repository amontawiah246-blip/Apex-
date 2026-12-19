/** The price series: which library series draws each chart type, and with what data. */
import { AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, HistogramSeries, LineSeries, LineType } from 'lightweight-charts';
import type { Bar, ChartSettings, ChartType } from '../../../types/trading';
import { computeHeikinAshi } from '../../../engine/chartTransforms';
import { candleStyles, hexToRgba, type CandleStyle } from './overlayData';
import { toChartBars, type ChartCandle } from './timeAdapter';

export type MainFamily = 'candle' | 'bar' | 'line' | 'area' | 'baseline' | 'histogram';

const FAMILY: Partial<Record<ChartType, MainFamily>> = {
  candles: 'candle', hollow: 'candle', volume_candles: 'candle', heikin_ashi: 'candle', high_low: 'candle',
  ohlc: 'bar', line: 'line', line_markers: 'line', step: 'line',
  area: 'area', hlc_area: 'area', baseline: 'baseline', columns: 'histogram',
};

/** False for types that are drawn as ordinary candles for now. */
export const isTypeSupported = (t: ChartType) => !!FAMILY[t];
export const mainFamily = (t: ChartType): MainFamily => FAMILY[t] ?? 'candle';

export const SERIES_DEFINITION = {
  candle: CandlestickSeries, bar: BarSeries, line: LineSeries, area: AreaSeries, baseline: BaselineSeries,
  histogram: HistogramSeries,
} as const;

const CLEAR = 'rgba(0,0,0,0)';

export function mainSeriesOptions(type: ChartType, s: ChartSettings, baseValue: number) {
  switch (mainFamily(type)) {
    case 'candle': {
      const body = s.showBody !== false;
      return {
        upColor: body ? s.bullBody : CLEAR,
        downColor: body ? s.bearBody : CLEAR,
        borderVisible: s.showBorders !== false && type !== 'high_low',
        borderUpColor: s.bullBorder, borderDownColor: s.bearBorder,
        wickVisible: s.showWicks !== false && type !== 'high_low',
        wickUpColor: s.bullWick, wickDownColor: s.bearWick,
      };
    }
    case 'bar':
      return { upColor: s.bullBody, downColor: s.bearBody, thinBars: false };
    case 'line':
      return {
        color: '#2962FF', lineWidth: 2 as const,
        lineType: type === 'step' ? LineType.WithSteps : LineType.Simple,
        pointMarkersVisible: type === 'line_markers',
      };
    case 'area':
      return { lineColor: '#2962FF', lineWidth: 2 as const, topColor: 'rgba(41,98,255,0.30)', bottomColor: 'rgba(41,98,255,0)' };
    case 'baseline':
      return {
        baseValue: { type: 'price' as const, price: baseValue },
        topLineColor: s.bullBody, topFillColor1: hexToRgba(s.bullBody, 0.28), topFillColor2: hexToRgba(s.bullBody, 0.04),
        bottomLineColor: s.bearBody, bottomFillColor1: hexToRgba(s.bearBody, 0.04), bottomFillColor2: hexToRgba(s.bearBody, 0.28),
      };
    case 'histogram':
      return { color: s.bullBody, base: 0 };
  }
}

/** Display only: every candle opens at the previous close (high/low widen to include it). Data used by scripts is untouched. */
export function closeGapsOf(bars: Bar[]): Bar[] {
  if (bars.length < 2) return bars;
  const out: Bar[] = new Array(bars.length);
  out[0] = bars[0];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const open = bars[i - 1].close;
    out[i] = open === b.open ? b : { ...b, open, high: Math.max(b.high, open), low: Math.min(b.low, open) };
  }
  return out;
}

/** Candles as they are shown (Heikin Ashi and high-low change the values). */
export function shownBars(bars: Bar[], type: ChartType): Bar[] {
  if (type === 'heikin_ashi') return computeHeikinAshi(bars);
  if (type === 'high_low') {
    return bars.map((b) => (b.close >= b.open ? { ...b, open: b.low, close: b.high } : { ...b, open: b.high, close: b.low }));
  }
  return bars;
}

export type MainPoint = ChartCandle | { time: ChartCandle['time']; value: number; color?: string };

export function mainSeriesData(bars: Bar[], type: ChartType, s: ChartSettings, barColors?: (string | null)[] | null): MainPoint[] {
  const family = mainFamily(type);
  const shown = shownBars(s.closeGaps !== false ? closeGapsOf(bars) : bars, type);
  if (family === 'line' || family === 'area' || family === 'baseline') {
    return toChartBars(shown).map((c) => ({ time: c.time, value: c.close }));
  }
  if (family === 'histogram') {
    return toChartBars(shown).map((c, i) => {
      const up = i === 0 ? c.close >= c.open : c.close >= shown[i - 1].close;
      return { time: c.time, value: c.close, color: up ? s.bullBody : s.bearBody };
    });
  }
  let styles: CandleStyle[] | undefined;
  if (type === 'hollow' || type === 'volume_candles') {
    styles = candleStyles(shown, type, s);
  } else if (s.colorBarsBasedOnPrevClose) {
    styles = shown.map((b, i) => {
      const up = i === 0 ? b.close >= b.open : b.close >= shown[i - 1].close;
      return {
        color: s.showBody !== false ? (up ? s.bullBody : s.bearBody) : CLEAR,
        borderColor: up ? s.bullBorder : s.bearBorder,
        wickColor: up ? s.bullWick : s.bearWick,
      };
    });
  }
  const candles = toChartBars(shown, styles);
  if (barColors && (family === 'candle' || family === 'bar') && barColors.length === candles.length) {
    // barcolor() from a Pine script paints the whole candle
    return candles.map((c, i) => (barColors[i] ? { ...c, color: barColors[i] as string, borderColor: barColors[i] as string, wickColor: barColors[i] as string } : c));
  }
  return candles;
}

/** Changes whenever every point must be redrawn, not only the newest ones. */
export function styleSignature(type: ChartType, s: ChartSettings): string {
  return [type, s.closeGaps !== false, s.colorBarsBasedOnPrevClose, s.showBody, s.showBorders, s.showWicks,
    s.bullBody, s.bearBody, s.bullBorder, s.bearBorder, s.bullWick, s.bearWick].join('|');
}

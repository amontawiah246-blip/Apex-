import type { Bar, IndicatorId, IndicatorInstance, IndicatorSource } from '../types/trading';

export interface IndicatorSeries {
  key: string;
  label: string;
  color: string;
  lineWidth?: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  style?: 'line' | 'histogram' | 'area' | 'dots';
  values: (number | null)[];
  colorPerBar?: (string | null)[];
}

export interface IndicatorComputation {
  series: IndicatorSeries[];
  fillBetween?: {
    upperKey: string;
    lowerKey: string;
    color: string;
  };
  hlines?: { value: number; color: string; dashed?: boolean }[];
}

export interface IndicatorCatalogItem {
  id: IndicatorId;
  name: string;
  shortName: string;
  category: 'Trend' | 'Momentum' | 'Volatility' | 'Volume';
  pane: 'main' | 'sub';
  description: string;
  defaultParams: Record<string, number>;
  defaultColor: string;
  secondaryColor?: string;
}

export const INDICATOR_CATALOG: IndicatorCatalogItem[] = [
  { id: 'sma', name: 'Simple Moving Average', shortName: 'SMA', category: 'Trend', pane: 'main', description: 'Arithmetic mean of price over N bars.', defaultParams: { length: 20 }, defaultColor: '#2962FF' },
  { id: 'ema', name: 'Exponential Moving Average', shortName: 'EMA', category: 'Trend', pane: 'main', description: 'Weighted moving average prioritizing recent price.', defaultParams: { length: 20 }, defaultColor: '#F59E0B' },
  { id: 'wma', name: 'Weighted Moving Average', shortName: 'WMA', category: 'Trend', pane: 'main', description: 'Linearly weighted moving average (weights 1..N).', defaultParams: { length: 20 }, defaultColor: '#06B6D4' },
  { id: 'vwma', name: 'Volume Weighted Moving Average', shortName: 'VWMA', category: 'Trend', pane: 'main', description: 'Sum(Close × Volume) / Sum(Volume) over N bars.', defaultParams: { length: 20 }, defaultColor: '#14B8A6' },
  { id: 'hma', name: 'Hull Moving Average', shortName: 'HMA', category: 'Trend', pane: 'main', description: 'Low-lag WMA(2 × WMA(n/2) − WMA(n), √n).', defaultParams: { length: 20 }, defaultColor: '#8B5CF6' },
  { id: 'bollinger', name: 'Bollinger Bands', shortName: 'BB', category: 'Volatility', pane: 'main', description: 'SMA envelope with population StdDev upper/lower bands.', defaultParams: { length: 20, mult: 2 }, defaultColor: '#2962FF', secondaryColor: '#60A5FA' },
  { id: 'keltner', name: 'Keltner Channels', shortName: 'KC', category: 'Volatility', pane: 'main', description: 'EMA envelope scaled by Average True Range (ATR).', defaultParams: { length: 20, mult: 2, atrLength: 10 }, defaultColor: '#10B981' },
  { id: 'donchian', name: 'Donchian Channels', shortName: 'DC', category: 'Volatility', pane: 'main', description: 'Highest high, lowest low, and midpoint breakout channels.', defaultParams: { length: 20 }, defaultColor: '#3B82F6' },
  { id: 'vwap', name: 'Session VWAP', shortName: 'VWAP', category: 'Volume', pane: 'main', description: 'Volume Weighted Average Price reset daily at 00:00 UTC.', defaultParams: {}, defaultColor: '#EC4899' },
  { id: 'ichimoku', name: 'Ichimoku Cloud', shortName: 'Ichimoku', category: 'Trend', pane: 'main', description: 'Tenkan, Kijun, Senkou Span A/B cloud, and Chikou Span.', defaultParams: { conversion: 9, base: 26, spanB: 52 }, defaultColor: '#2962FF' },
  { id: 'sar', name: 'Parabolic SAR', shortName: 'PSAR', category: 'Trend', pane: 'main', description: 'Trailing stop-and-reverse trend dots.', defaultParams: { step: 0.02, max: 0.2 }, defaultColor: '#F59E0B' },
  { id: 'supertrend', name: 'Supertrend', shortName: 'Supertrend', category: 'Trend', pane: 'main', description: 'ATR-adaptive trailing trend signal.', defaultParams: { period: 10, mult: 3 }, defaultColor: '#089981' },
  { id: 'pivots', name: 'Pivot Points Standard', shortName: 'Pivots', category: 'Trend', pane: 'main', description: 'Session P, R1, R2, S1, S2 levels derived from prior period.', defaultParams: { lookback: 24 }, defaultColor: '#8B5CF6' },
  { id: 'volume', name: 'Volume + MA', shortName: 'Vol', category: 'Volume', pane: 'sub', description: 'Bar volume histogram with moving average overlay.', defaultParams: { maLength: 20 }, defaultColor: '#2962FF' },
  { id: 'rsi', name: 'Relative Strength Index', shortName: 'RSI', category: 'Momentum', pane: 'sub', description: 'Wilder momentum oscillator bounded 0–100.', defaultParams: { length: 14 }, defaultColor: '#A855F7' },
  { id: 'macd', name: 'MACD (12, 26, 9)', shortName: 'MACD', category: 'Momentum', pane: 'sub', description: 'Moving Average Convergence Divergence with signal & histogram.', defaultParams: { fast: 12, slow: 26, signal: 9 }, defaultColor: '#2962FF', secondaryColor: '#F59E0B' },
  { id: 'stochastic', name: 'Stochastic Oscillator', shortName: 'Stoch', category: 'Momentum', pane: 'sub', description: '%K and %D price range position oscillator.', defaultParams: { k: 14, smooth: 1, d: 3 }, defaultColor: '#2962FF', secondaryColor: '#F59E0B' },
  { id: 'stoch_rsi', name: 'Stochastic RSI', shortName: 'StochRSI', category: 'Momentum', pane: 'sub', description: 'Stochastic formula applied to RSI values.', defaultParams: { rsiLen: 14, stochLen: 14, k: 3, d: 3 }, defaultColor: '#3B82F6', secondaryColor: '#F97316' },
  { id: 'atr', name: 'Average True Range', shortName: 'ATR', category: 'Volatility', pane: 'sub', description: 'Wilder volatility gauge measuring true bar range.', defaultParams: { length: 14 }, defaultColor: '#F59E0B' },
  { id: 'cci', name: 'Commodity Channel Index', shortName: 'CCI', category: 'Momentum', pane: 'sub', description: 'Mean-deviation oscillator detecting cyclical extremes.', defaultParams: { length: 20 }, defaultColor: '#06B6D4' },
  { id: 'willr', name: 'Williams %R', shortName: 'Will %R', category: 'Momentum', pane: 'sub', description: 'Momentum gauge scaled from -100 to 0.', defaultParams: { length: 14 }, defaultColor: '#6366F1' },
  { id: 'roc', name: 'Rate of Change (ROC)', shortName: 'ROC', category: 'Momentum', pane: 'sub', description: 'Percentage speed of price change: 100 × (C / C[n] − 1).', defaultParams: { length: 9 }, defaultColor: '#10B981' },
  { id: 'momentum', name: 'Momentum', shortName: 'Mom', category: 'Momentum', pane: 'sub', description: 'Net price change over N periods: C − C[n].', defaultParams: { length: 10 }, defaultColor: '#3B82F6' },
  { id: 'ao', name: 'Awesome Oscillator', shortName: 'AO', category: 'Momentum', pane: 'sub', description: 'SMA(hl2, 5) − SMA(hl2, 34) momentum histogram.', defaultParams: {}, defaultColor: '#089981' },
  { id: 'adx', name: 'ADX / DMI', shortName: 'ADX', category: 'Trend', pane: 'sub', description: 'Trend strength (ADX) with +DI and -DI components.', defaultParams: { length: 14 }, defaultColor: '#EAB308' },
  { id: 'aroon', name: 'Aroon', shortName: 'Aroon', category: 'Trend', pane: 'sub', description: 'Aroon Up & Down measuring bars since N-period high/low.', defaultParams: { length: 14 }, defaultColor: '#2962FF', secondaryColor: '#F59E0B' },
  { id: 'obv', name: 'On Balance Volume', shortName: 'OBV', category: 'Volume', pane: 'sub', description: 'Cumulative signed volume flow.', defaultParams: {}, defaultColor: '#10B981' },
  { id: 'mfi', name: 'Money Flow Index', shortName: 'MFI', category: 'Volume', pane: 'sub', description: 'Volume-weighted RSI measuring buying/selling pressure.', defaultParams: { length: 14 }, defaultColor: '#EC4899' },
  { id: 'cmf', name: 'Chaikin Money Flow', shortName: 'CMF', category: 'Volume', pane: 'sub', description: 'Sum(((C−L)−(H−C))/(H−L) × V) / Sum(V) over N bars.', defaultParams: { length: 20 }, defaultColor: '#089981' },
  { id: 'ad', name: 'Accumulation / Distribution', shortName: 'A/D', category: 'Volume', pane: 'sub', description: 'Running cumulative sum of money flow volume.', defaultParams: {}, defaultColor: '#06B6D4' },
];

export function extractSourceSeries(
  bars: Bar[],
  source: IndicatorSource = 'close',
  otherSeriesMap?: Map<string, (number | null)[]>
): (number | null)[] {
  if (otherSeriesMap && otherSeriesMap.has(source)) {
    return otherSeriesMap.get(source)!;
  }
  switch (source) {
    case 'open': return bars.map((b) => b.open);
    case 'high': return bars.map((b) => b.high);
    case 'low': return bars.map((b) => b.low);
    case 'hl2': return bars.map((b) => (b.high + b.low) / 2);
    case 'hlc3': return bars.map((b) => (b.high + b.low + b.close) / 3);
    case 'ohlc4': return bars.map((b) => (b.open + b.high + b.low + b.close) / 4);
    case 'close':
    default:
      return bars.map((b) => b.close);
  }
}

export function calcSMA(values: (number | null)[], length: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (length <= 0) return out;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) {
      sum += v;
      count++;
    }
    if (i >= length) {
      const old = values[i - length];
      if (old !== null && Number.isFinite(old)) {
        sum -= old;
        count--;
      }
    }
    if (i >= length - 1 && count === length) {
      out[i] = sum / length;
    }
  }
  return out;
}

export function calcEMA(values: (number | null)[], length: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (length <= 0) return out;
  const k = 2 / (length + 1);
  let prev: number | null = null;
  let seedSum = 0;
  let seedCount = 0;

  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null || !Number.isFinite(v)) continue;
    if (prev === null) {
      seedSum += v;
      seedCount++;
      if (seedCount === length) {
        prev = seedSum / length;
        out[i] = prev;
      }
    } else {
      prev = v * k + prev * (1 - k);
      out[i] = prev;
    }
  }
  return out;
}

export function calcWMA(values: (number | null)[], length: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (length <= 0) return out;
  const denom = (length * (length + 1)) / 2;
  for (let i = length - 1; i < values.length; i++) {
    let sum = 0;
    let valid = true;
    for (let j = 0; j < length; j++) {
      const v = values[i - j];
      if (v === null || !Number.isFinite(v)) {
        valid = false;
        break;
      }
      sum += v * (length - j);
    }
    if (valid) out[i] = sum / denom;
  }
  return out;
}

export function calcATR(bars: Bar[], length: number): (number | null)[] {
  const tr: number[] = bars.map((b, i) => {
    if (i === 0) return b.high - b.low;
    const pc = bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
  });
  const out: (number | null)[] = new Array(bars.length).fill(null);
  if (bars.length < length) return out;
  let sum = 0;
  for (let i = 0; i < length; i++) sum += tr[i];
  let rma = sum / length;
  out[length - 1] = rma;
  for (let i = length; i < bars.length; i++) {
    rma = (rma * (length - 1) + tr[i]) / length;
    out[i] = rma;
  }
  return out;
}

export function calcRSI(values: (number | null)[], length: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  const firstValid = values.findIndex((v) => v !== null && Number.isFinite(v));
  if (firstValid === -1 || values.length - firstValid <= length) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = firstValid + 1; i <= firstValid + length; i++) {
    const cur = values[i] ?? 0;
    const prev = values[i - 1] ?? cur;
    const diff = cur - prev;
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= length;
  avgLoss /= length;
  out[firstValid + length] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = firstValid + length + 1; i < values.length; i++) {
    const cur = values[i];
    const prev = values[i - 1];
    if (cur === null || prev === null) continue;
    const diff = cur - prev;
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (length - 1) + g) / length;
    avgLoss = (avgLoss * (length - 1) + l) / length;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function calcMACD(values: (number | null)[], fast = 12, slow = 26, signalLen = 9) {
  const emaFast = calcEMA(values, fast);
  const emaSlow = calcEMA(values, slow);
  const macd: (number | null)[] = values.map((_, i) =>
    emaFast[i] !== null && emaSlow[i] !== null ? emaFast[i]! - emaSlow[i]! : null
  );
  const signal = calcEMA(macd, signalLen);
  const hist: (number | null)[] = macd.map((m, i) =>
    m !== null && signal[i] !== null ? m - signal[i]! : null
  );
  return { macd, signal, hist };
}

export function calcBollinger(values: (number | null)[], length = 20, mult = 2) {
  const basis = calcSMA(values, length);
  const upper: (number | null)[] = new Array(values.length).fill(null);
  const lower: (number | null)[] = new Array(values.length).fill(null);
  for (let i = length - 1; i < values.length; i++) {
    const mean = basis[i];
    if (mean === null) continue;
    let sq = 0;
    let valid = true;
    for (let j = i - length + 1; j <= i; j++) {
      const v = values[j];
      if (v === null) { valid = false; break; }
      const d = v - mean;
      sq += d * d;
    }
    if (!valid) continue;
    const sd = Math.sqrt(sq / length);
    upper[i] = mean + mult * sd;
    lower[i] = mean - mult * sd;
  }
  return { basis, upper, lower };
}

export function computeIndicator(
  instance: IndicatorInstance,
  rawBars: Bar[],
  otherSeriesMap?: Map<string, (number | null)[]>
): IndicatorComputation {
  // Respect commitOnClose option: exclude trailing unclosed bar calculation if enabled
  const bars = instance.commitOnClose && rawBars.length > 0 && !rawBars[rawBars.length - 1].closed
    ? rawBars.slice(0, -1)
    : rawBars;
  const padLiveNull = (vals: (number | null)[]) =>
    bars.length < rawBars.length ? [...vals, null] : vals;

  const srcSeries = extractSourceSeries(bars, instance.source || 'close', otherSeriesMap);
  const p = instance.params;
  const lw = instance.lineWidth || 1.6;
  const ls = instance.lineStyle || 'solid';

  const wrap = (comp: IndicatorComputation): IndicatorComputation => {
    if (bars.length === rawBars.length) return comp;
    return {
      ...comp,
      series: comp.series.map((s) => ({
        ...s,
        values: padLiveNull(s.values),
        colorPerBar: s.colorPerBar ? [...s.colorPerBar, null] : undefined,
      })),
    };
  };

  switch (instance.indicatorId) {
    case 'sma': {
      const len = Math.max(1, Math.round(p.length || 20));
      return wrap({
        series: [{ key: 'sma', label: `SMA(${len})`, color: instance.color, lineWidth: lw, lineStyle: ls, values: calcSMA(srcSeries, len) }],
      });
    }
    case 'ema': {
      const len = Math.max(1, Math.round(p.length || 20));
      return wrap({
        series: [{ key: 'ema', label: `EMA(${len})`, color: instance.color, lineWidth: lw, lineStyle: ls, values: calcEMA(srcSeries, len) }],
      });
    }
    case 'wma': {
      const len = Math.max(1, Math.round(p.length || 20));
      return wrap({
        series: [{ key: 'wma', label: `WMA(${len})`, color: instance.color, lineWidth: lw, lineStyle: ls, values: calcWMA(srcSeries, len) }],
      });
    }
    case 'vwma': {
      const len = Math.max(1, Math.round(p.length || 20));
      const out: (number | null)[] = new Array(bars.length).fill(null);
      for (let i = len - 1; i < bars.length; i++) {
        let sumPV = 0;
        let sumV = 0;
        for (let j = i - len + 1; j <= i; j++) {
          const v = Math.max(0, bars[j].volume);
          const sv = srcSeries[j] ?? bars[j].close;
          sumPV += sv * v;
          sumV += v;
        }
        out[i] = sumV > 0 ? sumPV / sumV : null;
      }
      return wrap({
        series: [{ key: 'vwma', label: `VWMA(${len})`, color: instance.color, lineWidth: lw, lineStyle: ls, values: out }],
      });
    }
    case 'hma': {
      const len = Math.max(2, Math.round(p.length || 20));
      const half = Math.max(1, Math.floor(len / 2));
      const sqrtLen = Math.max(1, Math.round(Math.sqrt(len)));
      const wmaHalf = calcWMA(srcSeries, half);
      const wmaFull = calcWMA(srcSeries, len);
      const diff = srcSeries.map((_, i) =>
        wmaHalf[i] !== null && wmaFull[i] !== null ? 2 * wmaHalf[i]! - wmaFull[i]! : null
      );
      return wrap({
        series: [{ key: 'hma', label: `HMA(${len})`, color: instance.color, lineWidth: lw, lineStyle: ls, values: calcWMA(diff, sqrtLen) }],
      });
    }
    case 'bollinger': {
      const len = Math.max(2, Math.round(p.length || 20));
      const mult = p.mult || 2;
      const bb = calcBollinger(srcSeries, len, mult);
      return wrap({
        series: [
          { key: 'upper', label: 'Upper', color: instance.secondaryColor || '#60A5FA', lineWidth: lw, lineStyle: ls, values: bb.upper },
          { key: 'basis', label: `BB(${len},${mult})`, color: instance.color, lineWidth: lw, lineStyle: ls, values: bb.basis },
          { key: 'lower', label: 'Lower', color: instance.secondaryColor || '#60A5FA', lineWidth: lw, lineStyle: ls, values: bb.lower },
        ],
        fillBetween: { upperKey: 'upper', lowerKey: 'lower', color: 'rgba(41, 98, 255, 0.08)' },
      });
    }
    case 'keltner': {
      const len = Math.max(2, Math.round(p.length || 20));
      const mult = p.mult || 2;
      const atrLen = Math.max(2, Math.round(p.atrLength || 10));
      const basis = calcEMA(srcSeries, len);
      const atr = calcATR(bars, atrLen);
      const upper = basis.map((b, i) => (b !== null && atr[i] !== null ? b + mult * atr[i]! : null));
      const lower = basis.map((b, i) => (b !== null && atr[i] !== null ? b - mult * atr[i]! : null));
      return wrap({
        series: [
          { key: 'upper', label: 'KC Upper', color: instance.color, lineWidth: lw, values: upper },
          { key: 'basis', label: `KC(${len})`, color: '#94A3B8', lineWidth: lw, values: basis },
          { key: 'lower', label: 'KC Lower', color: instance.color, lineWidth: lw, values: lower },
        ],
        fillBetween: { upperKey: 'upper', lowerKey: 'lower', color: 'rgba(16, 185, 129, 0.08)' },
      });
    }
    case 'donchian': {
      const len = Math.max(2, Math.round(p.length || 20));
      const upper: (number | null)[] = new Array(bars.length).fill(null);
      const lower: (number | null)[] = new Array(bars.length).fill(null);
      const mid: (number | null)[] = new Array(bars.length).fill(null);
      for (let i = len - 1; i < bars.length; i++) {
        let hh = -Infinity;
        let ll = Infinity;
        for (let j = i - len + 1; j <= i; j++) {
          if (bars[j].high > hh) hh = bars[j].high;
          if (bars[j].low < ll) ll = bars[j].low;
        }
        upper[i] = hh;
        lower[i] = ll;
        mid[i] = (hh + ll) / 2;
      }
      return wrap({
        series: [
          { key: 'upper', label: 'DC Upper', color: instance.color, lineWidth: lw, values: upper },
          { key: 'mid', label: `DC(${len})`, color: '#F59E0B', lineWidth: 1, lineStyle: 'dashed', values: mid },
          { key: 'lower', label: 'DC Lower', color: instance.color, lineWidth: lw, values: lower },
        ],
        fillBetween: { upperKey: 'upper', lowerKey: 'lower', color: 'rgba(59, 130, 246, 0.07)' },
      });
    }
    case 'vwap': {
      let cumPV = 0;
      let cumV = 0;
      let currentDay = -1;
      const values = bars.map((b) => {
        const day = Math.floor(b.time / 86400000);
        if (day !== currentDay) {
          currentDay = day;
          cumPV = 0;
          cumV = 0;
        }
        const typ = (b.high + b.low + b.close) / 3;
        const v = Math.max(0.0001, b.volume);
        cumPV += typ * v;
        cumV += v;
        return cumV > 0 ? cumPV / cumV : typ;
      });
      return wrap({
        series: [{ key: 'vwap', label: 'VWAP', color: instance.color, lineWidth: lw, values }],
      });
    }
    case 'ichimoku': {
      const convLen = Math.max(2, Math.round(p.conversion || 9));
      const baseLen = Math.max(2, Math.round(p.base || 26));
      const spanBLen = Math.max(2, Math.round(p.spanB || 52));
      const midHL = (idx: number, len: number) => {
        if (idx < len - 1) return null;
        let hi = -Infinity;
        let lo = Infinity;
        for (let j = idx - len + 1; j <= idx; j++) {
          if (bars[j].high > hi) hi = bars[j].high;
          if (bars[j].low < lo) lo = bars[j].low;
        }
        return (hi + lo) / 2;
      };
      const tenkan = bars.map((_, i) => midHL(i, convLen));
      const kijun = bars.map((_, i) => midHL(i, baseLen));
      const spanA: (number | null)[] = new Array(bars.length).fill(null);
      const spanB: (number | null)[] = new Array(bars.length).fill(null);
      const chikou: (number | null)[] = new Array(bars.length).fill(null);
      for (let i = 0; i < bars.length; i++) {
        const target = i + baseLen;
        if (target < bars.length) {
          if (tenkan[i] !== null && kijun[i] !== null) {
            spanA[target] = (tenkan[i]! + kijun[i]!) / 2;
          }
          spanB[target] = midHL(i, spanBLen);
        }
        const backIdx = i - baseLen;
        if (backIdx >= 0) {
          chikou[backIdx] = bars[i].close;
        }
      }
      return wrap({
        series: [
          { key: 'tenkan', label: 'Tenkan', color: '#2962FF', values: tenkan },
          { key: 'kijun', label: 'Kijun', color: '#F23645', values: kijun },
          { key: 'chikou', label: 'Chikou', color: '#10B981', values: chikou },
          { key: 'spanA', label: 'Senkou A', color: 'rgba(8, 153, 129, 0.75)', values: spanA },
          { key: 'spanB', label: 'Senkou B', color: 'rgba(242, 54, 69, 0.75)', values: spanB },
        ],
        fillBetween: { upperKey: 'spanA', lowerKey: 'spanB', color: 'rgba(8, 153, 129, 0.12)' },
      });
    }
    case 'sar': {
      const step = p.step || 0.02;
      const maxAf = p.max || 0.2;
      const out: (number | null)[] = new Array(bars.length).fill(null);
      if (bars.length < 3) return wrap({ series: [{ key: 'sar', label: 'PSAR', color: instance.color, style: 'dots', values: out }] });
      let bull = bars[1].close >= bars[0].close;
      let af = step;
      let ep = bull ? bars[0].high : bars[0].low;
      let sar = bull ? bars[0].low : bars[0].high;
      for (let i = 1; i < bars.length; i++) {
        sar = sar + af * (ep - sar);
        if (bull) {
          if (bars[i].low < sar) {
            bull = false;
            sar = ep;
            ep = bars[i].low;
            af = step;
          } else if (bars[i].high > ep) {
            ep = bars[i].high;
            af = Math.min(maxAf, af + step);
          }
        } else {
          if (bars[i].high > sar) {
            bull = true;
            sar = ep;
            ep = bars[i].high;
            af = step;
          } else if (bars[i].low < ep) {
            ep = bars[i].low;
            af = Math.min(maxAf, af + step);
          }
        }
        out[i] = sar;
      }
      return wrap({
        series: [{ key: 'sar', label: 'PSAR', color: instance.color, style: 'dots', values: out }],
      });
    }
    case 'supertrend': {
      const period = Math.max(2, Math.round(p.period || 10));
      const mult = p.mult || 3;
      const atr = calcATR(bars, period);
      const st: (number | null)[] = new Array(bars.length).fill(null);
      const colors: (string | null)[] = new Array(bars.length).fill(null);
      let finalUpper = 0;
      let finalLower = 0;
      let trend = 1;

      for (let i = 0; i < bars.length; i++) {
        const a = atr[i];
        if (a === null) continue;
        const hl2 = (bars[i].high + bars[i].low) / 2;
        const basicUpper = hl2 + mult * a;
        const basicLower = hl2 - mult * a;

        if (i === period - 1) {
          finalUpper = basicUpper;
          finalLower = basicLower;
          trend = bars[i].close >= hl2 ? 1 : -1;
        } else {
          finalUpper = basicUpper < finalUpper || bars[i - 1].close > finalUpper ? basicUpper : finalUpper;
          finalLower = basicLower > finalLower || bars[i - 1].close < finalLower ? basicLower : finalLower;
          if (trend === 1 && bars[i].close < finalLower) trend = -1;
          else if (trend === -1 && bars[i].close > finalUpper) trend = 1;
        }
        st[i] = trend === 1 ? finalLower : finalUpper;
        colors[i] = trend === 1 ? '#089981' : '#F23645';
      }
      return wrap({
        series: [{ key: 'supertrend', label: `Supertrend(${period},${mult})`, color: instance.color, lineWidth: 2, values: st, colorPerBar: colors }],
      });
    }
    case 'pivots': {
      const lb = Math.max(5, Math.round(p.lookback || 24));
      const pp: (number | null)[] = new Array(bars.length).fill(null);
      const r1: (number | null)[] = new Array(bars.length).fill(null);
      const r2: (number | null)[] = new Array(bars.length).fill(null);
      const s1: (number | null)[] = new Array(bars.length).fill(null);
      const s2: (number | null)[] = new Array(bars.length).fill(null);
      for (let i = lb; i < bars.length; i++) {
        const blockIdx = Math.floor(i / lb) * lb;
        const start = Math.max(0, blockIdx - lb);
        let hi = -Infinity;
        let lo = Infinity;
        for (let j = start; j < blockIdx; j++) {
          if (bars[j].high > hi) hi = bars[j].high;
          if (bars[j].low < lo) lo = bars[j].low;
        }
        const cl = bars[Math.max(0, blockIdx - 1)].close;
        const pivot = (hi + lo + cl) / 3;
        pp[i] = pivot;
        r1[i] = 2 * pivot - lo;
        s1[i] = 2 * pivot - hi;
        r2[i] = pivot + (hi - lo);
        s2[i] = pivot - (hi - lo);
      }
      return wrap({
        series: [
          { key: 'r2', label: 'R2', color: '#EF4444', lineStyle: 'dashed', values: r2 },
          { key: 'r1', label: 'R1', color: '#F23645', values: r1 },
          { key: 'pp', label: 'P', color: instance.color, values: pp },
          { key: 's1', label: 'S1', color: '#089981', values: s1 },
          { key: 's2', label: 'S2', color: '#10B981', lineStyle: 'dashed', values: s2 },
        ],
      });
    }
    case 'volume': {
      const maLen = Math.max(1, Math.round(p.maLength || 20));
      const vols = bars.map((b) => b.volume);
      const volColors = bars.map((b) => (b.close >= b.open ? 'rgba(8, 153, 129, 0.55)' : 'rgba(242, 54, 69, 0.55)'));
      return wrap({
        series: [
          { key: 'vol', label: 'Volume', color: instance.color, style: 'histogram', values: vols, colorPerBar: volColors },
          { key: 'vol_ma', label: `Vol MA(${maLen})`, color: '#F59E0B', values: calcSMA(vols, maLen) },
        ],
      });
    }
    case 'rsi': {
      const len = Math.max(2, Math.round(p.length || 14));
      return wrap({
        series: [{ key: 'rsi', label: `RSI(${len})`, color: instance.color, lineWidth: lw, values: calcRSI(srcSeries, len) }],
        hlines: [
          { value: 70, color: '#F23645', dashed: true },
          { value: 50, color: '#64748B', dashed: true },
          { value: 30, color: '#089981', dashed: true },
        ],
      });
    }
    case 'macd': {
      const fast = Math.max(2, Math.round(p.fast || 12));
      const slow = Math.max(fast + 1, Math.round(p.slow || 26));
      const sig = Math.max(2, Math.round(p.signal || 9));
      const m = calcMACD(srcSeries, fast, slow, sig);
      const histColors = m.hist.map((h, i) => {
        if (h === null) return null;
        const prev = i > 0 ? m.hist[i - 1] ?? 0 : 0;
        if (h >= 0) return h >= prev ? '#089981' : 'rgba(8, 153, 129, 0.45)';
        return h <= prev ? '#F23645' : 'rgba(242, 54, 69, 0.45)';
      });
      return wrap({
        series: [
          { key: 'hist', label: 'Hist', color: '#089981', style: 'histogram', values: m.hist, colorPerBar: histColors },
          { key: 'macd', label: 'MACD', color: instance.color, lineWidth: lw, values: m.macd },
          { key: 'signal', label: 'Signal', color: instance.secondaryColor || '#F59E0B', lineWidth: lw, values: m.signal },
        ],
        hlines: [{ value: 0, color: '#64748B', dashed: true }],
      });
    }
    case 'stochastic': {
      const kLen = Math.max(2, Math.round(p.k || 14));
      const smooth = Math.max(1, Math.round(p.smooth || 1));
      const dLen = Math.max(1, Math.round(p.d || 3));
      const rawK: (number | null)[] = bars.map((b, i) => {
        if (i < kLen - 1) return null;
        let hi = -Infinity;
        let lo = Infinity;
        for (let j = i - kLen + 1; j <= i; j++) {
          if (bars[j].high > hi) hi = bars[j].high;
          if (bars[j].low < lo) lo = bars[j].low;
        }
        return hi === lo ? 50 : ((b.close - lo) / (hi - lo)) * 100;
      });
      const kSeries = calcSMA(rawK, smooth);
      const dSeries = calcSMA(kSeries, dLen);
      return wrap({
        series: [
          { key: 'k', label: '%K', color: instance.color, lineWidth: lw, values: kSeries },
          { key: 'd', label: '%D', color: instance.secondaryColor || '#F59E0B', lineWidth: lw, values: dSeries },
        ],
        hlines: [
          { value: 80, color: '#F23645', dashed: true },
          { value: 20, color: '#089981', dashed: true },
        ],
      });
    }
    case 'stoch_rsi': {
      const rsiLen = Math.max(2, Math.round(p.rsiLen || 14));
      const stochLen = Math.max(2, Math.round(p.stochLen || 14));
      const kLen = Math.max(1, Math.round(p.k || 3));
      const dLen = Math.max(1, Math.round(p.d || 3));
      const rsi = calcRSI(srcSeries, rsiLen);
      const raw: (number | null)[] = rsi.map((r, i) => {
        if (r === null || i < rsiLen + stochLen - 1) return null;
        let hi = -Infinity;
        let lo = Infinity;
        for (let j = i - stochLen + 1; j <= i; j++) {
          const v = rsi[j];
          if (v === null) return null;
          if (v > hi) hi = v;
          if (v < lo) lo = v;
        }
        return hi === lo ? 50 : ((r - lo) / (hi - lo)) * 100;
      });
      const k = calcSMA(raw, kLen);
      const d = calcSMA(k, dLen);
      return wrap({
        series: [
          { key: 'k', label: 'StochRSI K', color: instance.color, lineWidth: lw, values: k },
          { key: 'd', label: 'StochRSI D', color: instance.secondaryColor || '#F97316', lineWidth: lw, values: d },
        ],
        hlines: [
          { value: 80, color: '#F23645', dashed: true },
          { value: 20, color: '#089981', dashed: true },
        ],
      });
    }
    case 'atr': {
      const len = Math.max(2, Math.round(p.length || 14));
      return wrap({
        series: [{ key: 'atr', label: `ATR(${len})`, color: instance.color, lineWidth: lw, values: calcATR(bars, len) }],
      });
    }
    case 'cci': {
      const len = Math.max(2, Math.round(p.length || 20));
      const tp = bars.map((b) => (b.high + b.low + b.close) / 3);
      const sma = calcSMA(tp, len);
      const out: (number | null)[] = tp.map((v, i) => {
        const m = sma[i];
        if (m === null) return null;
        let devSum = 0;
        for (let j = i - len + 1; j <= i; j++) devSum += Math.abs(tp[j] - m);
        const md = devSum / len;
        return md === 0 ? 0 : (v - m) / (0.015 * md);
      });
      return wrap({
        series: [{ key: 'cci', label: `CCI(${len})`, color: instance.color, lineWidth: lw, values: out }],
        hlines: [
          { value: 100, color: '#F23645', dashed: true },
          { value: 0, color: '#64748B', dashed: true },
          { value: -100, color: '#089981', dashed: true },
        ],
      });
    }
    case 'willr': {
      const len = Math.max(2, Math.round(p.length || 14));
      const out: (number | null)[] = bars.map((b, i) => {
        if (i < len - 1) return null;
        let hi = -Infinity;
        let lo = Infinity;
        for (let j = i - len + 1; j <= i; j++) {
          if (bars[j].high > hi) hi = bars[j].high;
          if (bars[j].low < lo) lo = bars[j].low;
        }
        return hi === lo ? -50 : ((hi - b.close) / (hi - lo)) * -100;
      });
      return wrap({
        series: [{ key: 'willr', label: `%R(${len})`, color: instance.color, lineWidth: lw, values: out }],
        hlines: [
          { value: -20, color: '#F23645', dashed: true },
          { value: -80, color: '#089981', dashed: true },
        ],
      });
    }
    case 'roc': {
      const len = Math.max(1, Math.round(p.length || 9));
      const out: (number | null)[] = srcSeries.map((c, i) => {
        if (i < len || c === null) return null;
        const prev = srcSeries[i - len];
        if (prev === null || prev === 0) return null;
        return 100 * (c / prev - 1);
      });
      return wrap({
        series: [{ key: 'roc', label: `ROC(${len})`, color: instance.color, lineWidth: lw, values: out }],
        hlines: [{ value: 0, color: '#64748B', dashed: true }],
      });
    }
    case 'momentum': {
      const len = Math.max(1, Math.round(p.length || 10));
      const out: (number | null)[] = srcSeries.map((c, i) => {
        if (i < len || c === null) return null;
        const prev = srcSeries[i - len];
        return prev === null ? null : c - prev;
      });
      return wrap({
        series: [{ key: 'mom', label: `Mom(${len})`, color: instance.color, lineWidth: lw, values: out }],
        hlines: [{ value: 0, color: '#64748B', dashed: true }],
      });
    }
    case 'ao': {
      const hl2 = bars.map((b) => (b.high + b.low) / 2);
      const s5 = calcSMA(hl2, 5);
      const s34 = calcSMA(hl2, 34);
      const out: (number | null)[] = hl2.map((_, i) => (s5[i] !== null && s34[i] !== null ? s5[i]! - s34[i]! : null));
      const cols = out.map((v, i) => {
        if (v === null) return null;
        const prev = i > 0 ? out[i - 1] : null;
        return prev === null || v >= prev ? '#089981' : '#F23645';
      });
      return wrap({
        series: [{ key: 'ao', label: 'AO', color: instance.color, style: 'histogram', values: out, colorPerBar: cols }],
        hlines: [{ value: 0, color: '#64748B', dashed: true }],
      });
    }
    case 'adx': {
      const len = Math.max(2, Math.round(p.length || 14));
      const n = bars.length;
      const adx: (number | null)[] = new Array(n).fill(null);
      const pdi: (number | null)[] = new Array(n).fill(null);
      const mdi: (number | null)[] = new Array(n).fill(null);
      if (n <= len * 2) return wrap({ series: [{ key: 'adx', label: `ADX(${len})`, color: instance.color, values: adx }] });

      const tr = new Array(n).fill(0);
      const dmP = new Array(n).fill(0);
      const dmM = new Array(n).fill(0);
      for (let i = 1; i < n; i++) {
        const up = bars[i].high - bars[i - 1].high;
        const down = bars[i - 1].low - bars[i].low;
        dmP[i] = up > down && up > 0 ? up : 0;
        dmM[i] = down > up && down > 0 ? down : 0;
        tr[i] = Math.max(
          bars[i].high - bars[i].low,
          Math.abs(bars[i].high - bars[i - 1].close),
          Math.abs(bars[i].low - bars[i - 1].close)
        );
      }

      let sTr = 0, sP = 0, sM = 0;
      for (let i = 1; i <= len; i++) {
        sTr += tr[i];
        sP += dmP[i];
        sM += dmM[i];
      }
      const dxArr: number[] = new Array(n).fill(0);
      for (let i = len; i < n; i++) {
        if (i > len) {
          sTr = sTr - sTr / len + tr[i];
          sP = sP - sP / len + dmP[i];
          sM = sM - sM / len + dmM[i];
        }
        const diPlus = sTr === 0 ? 0 : (100 * sP) / sTr;
        const diMinus = sTr === 0 ? 0 : (100 * sM) / sTr;
        pdi[i] = diPlus;
        mdi[i] = diMinus;
        dxArr[i] = diPlus + diMinus === 0 ? 0 : (100 * Math.abs(diPlus - diMinus)) / (diPlus + diMinus);
      }
      let adxSum = 0;
      for (let i = len; i < len * 2; i++) adxSum += dxArr[i];
      let curAdx = adxSum / len;
      adx[len * 2 - 1] = curAdx;
      for (let i = len * 2; i < n; i++) {
        curAdx = (curAdx * (len - 1) + dxArr[i]) / len;
        adx[i] = curAdx;
      }
      return wrap({
        series: [
          { key: 'adx', label: `ADX(${len})`, color: instance.color, lineWidth: lw, values: adx },
          { key: 'pdi', label: '+DI', color: '#089981', values: pdi },
          { key: 'mdi', label: '-DI', color: '#F23645', values: mdi },
        ],
        hlines: [{ value: 25, color: '#64748B', dashed: true }],
      });
    }
    case 'aroon': {
      const len = Math.max(2, Math.round(p.length || 14));
      const up: (number | null)[] = new Array(bars.length).fill(null);
      const down: (number | null)[] = new Array(bars.length).fill(null);
      for (let i = len; i < bars.length; i++) {
        let hiIdx = i;
        let loIdx = i;
        for (let j = i - len; j <= i; j++) {
          if (bars[j].high >= bars[hiIdx].high) hiIdx = j;
          if (bars[j].low <= bars[loIdx].low) loIdx = j;
        }
        up[i] = ((len - (i - hiIdx)) / len) * 100;
        down[i] = ((len - (i - loIdx)) / len) * 100;
      }
      return wrap({
        series: [
          { key: 'up', label: 'Aroon Up', color: instance.color, lineWidth: lw, values: up },
          { key: 'down', label: 'Aroon Down', color: instance.secondaryColor || '#F59E0B', lineWidth: lw, values: down },
        ],
        hlines: [
          { value: 70, color: '#089981', dashed: true },
          { value: 30, color: '#F23645', dashed: true },
        ],
      });
    }
    case 'obv': {
      let acc = 0;
      const out = bars.map((b, i) => {
        if (i > 0) {
          if (b.close > bars[i - 1].close) acc += b.volume;
          else if (b.close < bars[i - 1].close) acc -= b.volume;
        }
        return acc;
      });
      return wrap({
        series: [{ key: 'obv', label: 'OBV', color: instance.color, lineWidth: lw, values: out }],
      });
    }
    case 'mfi': {
      const len = Math.max(2, Math.round(p.length || 14));
      const out: (number | null)[] = new Array(bars.length).fill(null);
      const tp = bars.map((b) => (b.high + b.low + b.close) / 3);
      for (let i = len; i < bars.length; i++) {
        let pos = 0;
        let neg = 0;
        for (let j = i - len + 1; j <= i; j++) {
          const mf = tp[j] * bars[j].volume;
          if (tp[j] >= tp[j - 1]) pos += mf;
          else neg += mf;
        }
        out[i] = neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
      }
      return wrap({
        series: [{ key: 'mfi', label: `MFI(${len})`, color: instance.color, lineWidth: lw, values: out }],
        hlines: [
          { value: 80, color: '#F23645', dashed: true },
          { value: 20, color: '#089981', dashed: true },
        ],
      });
    }
    case 'cmf': {
      const len = Math.max(2, Math.round(p.length || 20));
      const mfv = bars.map((b) => {
        if (b.high === b.low) return 0;
        const mult = ((b.close - b.low) - (b.high - b.close)) / (b.high - b.low);
        return mult * b.volume;
      });
      const out: (number | null)[] = new Array(bars.length).fill(null);
      for (let i = len - 1; i < bars.length; i++) {
        let sumMFV = 0;
        let sumV = 0;
        for (let j = i - len + 1; j <= i; j++) {
          sumMFV += mfv[j];
          sumV += bars[j].volume;
        }
        out[i] = sumV > 0 ? sumMFV / sumV : 0;
      }
      return wrap({
        series: [{ key: 'cmf', label: `CMF(${len})`, color: instance.color, lineWidth: lw, values: out }],
        hlines: [{ value: 0, color: '#64748B', dashed: true }],
      });
    }
    case 'ad': {
      let acc = 0;
      const out = bars.map((b) => {
        if (b.high !== b.low) {
          const mult = ((b.close - b.low) - (b.high - b.close)) / (b.high - b.low);
          acc += mult * b.volume;
        }
        return acc;
      });
      return wrap({
        series: [{ key: 'ad', label: 'A/D', color: instance.color, lineWidth: lw, values: out }],
      });
    }
    default:
      return { series: [] };
  }
}

export interface VPVRBucket {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  buyVol: number;
  sellVol: number;
  totalVol: number;
}

export function computeVPVR(bars: Bar[], bucketsCount = 32): {
  buckets: VPVRBucket[];
  maxVol: number;
  pocPrice: number;
  valPrice: number;
  vahPrice: number;
} {
  if (bars.length === 0) return { buckets: [], maxVol: 0, pocPrice: 0, valPrice: 0, vahPrice: 0 };
  let minP = Infinity;
  let maxP = -Infinity;
  for (const b of bars) {
    if (b.low < minP) minP = b.low;
    if (b.high > maxP) maxP = b.high;
  }
  if (maxP <= minP) return { buckets: [], maxVol: 0, pocPrice: minP, valPrice: minP, vahPrice: minP };

  const step = (maxP - minP) / bucketsCount;
  const buckets: VPVRBucket[] = Array.from({ length: bucketsCount }, (_, i) => ({
    priceLow: minP + i * step,
    priceHigh: minP + (i + 1) * step,
    priceMid: minP + (i + 0.5) * step,
    buyVol: 0,
    sellVol: 0,
    totalVol: 0,
  }));

  let totalAll = 0;
  for (const b of bars) {
    const startIdx = Math.max(0, Math.min(bucketsCount - 1, Math.floor((b.low - minP) / step)));
    const endIdx = Math.max(0, Math.min(bucketsCount - 1, Math.floor((b.high - minP) / step)));
    const span = endIdx - startIdx + 1;
    const sliceVol = b.volume / span;
    const isBull = b.close >= b.open;
    for (let idx = startIdx; idx <= endIdx; idx++) {
      if (isBull) buckets[idx].buyVol += sliceVol;
      else buckets[idx].sellVol += sliceVol;
      buckets[idx].totalVol += sliceVol;
      totalAll += sliceVol;
    }
  }

  let maxVol = 0;
  let pocIdx = 0;
  for (let i = 0; i < buckets.length; i++) {
    if (buckets[i].totalVol > maxVol) {
      maxVol = buckets[i].totalVol;
      pocIdx = i;
    }
  }

  // 70% Value Area around POC
  let vaVol = buckets[pocIdx].totalVol;
  let loIdx = pocIdx;
  let hiIdx = pocIdx;
  const targetVa = totalAll * 0.7;
  while (vaVol < targetVa && (loIdx > 0 || hiIdx < buckets.length - 1)) {
    const prevVol = loIdx > 0 ? buckets[loIdx - 1].totalVol : -1;
    const nextVol = hiIdx < buckets.length - 1 ? buckets[hiIdx + 1].totalVol : -1;
    if (prevVol >= nextVol && loIdx > 0) {
      loIdx--;
      vaVol += buckets[loIdx].totalVol;
    } else if (hiIdx < buckets.length - 1) {
      hiIdx++;
      vaVol += buckets[hiIdx].totalVol;
    } else break;
  }

  return {
    buckets,
    maxVol,
    pocPrice: buckets[pocIdx].priceMid,
    valPrice: buckets[loIdx].priceLow,
    vahPrice: buckets[hiIdx].priceHigh,
  };
}

import type { Bar, ChartType } from '../types/trading';

export function computeHeikinAshi(bars: Bar[]): Bar[] {
  if (bars.length === 0) return [];
  const out: Bar[] = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const haClose = (b.open + b.high + b.low + b.close) / 4;
    const haOpen = i === 0 ? (b.open + b.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    const haHigh = Math.max(b.high, haOpen, haClose);
    const haLow = Math.min(b.low, haOpen, haClose);
    out.push({
      time: b.time,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
      volume: b.volume,
      closed: b.closed,
      isTickVolume: b.isTickVolume,
    });
  }
  return out;
}

function estimateBrickSize(bars: Bar[]): number {
  if (bars.length < 2) return 1;
  const period = Math.min(14, bars.length - 1);
  let trSum = 0;
  for (let i = bars.length - period; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    const tr = Math.max(
      b.high - b.low,
      Math.abs(b.high - prev.close),
      Math.abs(b.low - prev.close)
    );
    trSum += tr;
  }
  const atr = trSum / period;
  return atr > 0 ? atr * 0.85 : Math.max(0.0001, bars[bars.length - 1].close * 0.003);
}

export function computeRenko(bars: Bar[]): Bar[] {
  if (bars.length === 0) return [];
  const brick = estimateBrickSize(bars);
  const out: Bar[] = [];
  let ref = Math.round(bars[0].close / brick) * brick;
  let dir = 0;

  for (const b of bars) {
    const price = b.close;
    let safety = 0;
    while (safety < 40) {
      safety++;
      if (dir >= 0) {
        if (price >= ref + brick) {
          out.push({
            time: b.time,
            open: ref,
            high: ref + brick,
            low: ref,
            close: ref + brick,
            volume: b.volume,
            closed: b.closed,
            isTickVolume: b.isTickVolume,
          });
          ref += brick;
          dir = 1;
          continue;
        }
        if (price <= ref - 2 * brick) {
          const open = ref - brick;
          const close = ref - 2 * brick;
          out.push({
            time: b.time,
            open,
            high: open,
            low: close,
            close,
            volume: b.volume,
            closed: b.closed,
            isTickVolume: b.isTickVolume,
          });
          ref = close;
          dir = -1;
          continue;
        }
      } else {
        if (price <= ref - brick) {
          out.push({
            time: b.time,
            open: ref,
            high: ref,
            low: ref - brick,
            close: ref - brick,
            volume: b.volume,
            closed: b.closed,
            isTickVolume: b.isTickVolume,
          });
          ref -= brick;
          dir = -1;
          continue;
        }
        if (price >= ref + 2 * brick) {
          const open = ref + brick;
          const close = ref + 2 * brick;
          out.push({
            time: b.time,
            open,
            high: close,
            low: open,
            close,
            volume: b.volume,
            closed: b.closed,
            isTickVolume: b.isTickVolume,
          });
          ref = close;
          dir = 1;
          continue;
        }
      }
      break;
    }
  }
  return out.length > 0 ? out : bars.slice(-1);
}

export function computeKagi(bars: Bar[]): Bar[] {
  if (bars.length === 0) return [];
  const rev = estimateBrickSize(bars) * 1.5;
  const out: Bar[] = [];
  let start = bars[0].close;
  let extreme = start;
  let dir = 0;

  for (let i = 1; i < bars.length; i++) {
    const p = bars[i].close;
    if (dir === 0) {
      if (p - start >= rev) {
        dir = 1;
        extreme = p;
      } else if (start - p >= rev) {
        dir = -1;
        extreme = p;
      }
    } else if (dir === 1) {
      if (p > extreme) {
        extreme = p;
      } else if (extreme - p >= rev) {
        out.push({
          time: bars[i].time,
          open: start,
          high: extreme,
          low: start,
          close: extreme,
          volume: bars[i].volume,
          closed: bars[i].closed,
          isTickVolume: bars[i].isTickVolume,
        });
        start = extreme;
        extreme = p;
        dir = -1;
      }
    } else {
      if (p < extreme) {
        extreme = p;
      } else if (p - extreme >= rev) {
        out.push({
          time: bars[i].time,
          open: start,
          high: start,
          low: extreme,
          close: extreme,
          volume: bars[i].volume,
          closed: bars[i].closed,
          isTickVolume: bars[i].isTickVolume,
        });
        start = extreme;
        extreme = p;
        dir = 1;
      }
    }
  }
  const last = bars[bars.length - 1];
  out.push({
    time: last.time,
    open: start,
    high: Math.max(start, extreme),
    low: Math.min(start, extreme),
    close: extreme,
    volume: last.volume,
    closed: last.closed,
    isTickVolume: last.isTickVolume,
  });
  return out;
}

export function computeLineBreak(bars: Bar[], lines = 3): Bar[] {
  if (bars.length < 2) return bars;
  const out: Bar[] = [
    {
      time: bars[0].time,
      open: bars[0].open,
      high: Math.max(bars[0].open, bars[0].close),
      low: Math.min(bars[0].open, bars[0].close),
      close: bars[0].close,
      volume: bars[0].volume,
      closed: bars[0].closed,
      isTickVolume: bars[0].isTickVolume,
    },
  ];

  for (let i = 1; i < bars.length; i++) {
    const c = bars[i].close;
    const recent = out.slice(-lines);
    const maxH = Math.max(...recent.map((r) => Math.max(r.open, r.close)));
    const minL = Math.min(...recent.map((r) => Math.min(r.open, r.close)));
    const prev = out[out.length - 1];

    if (c > maxH) {
      const open = prev.close;
      out.push({
        time: bars[i].time,
        open,
        high: c,
        low: open,
        close: c,
        volume: bars[i].volume,
        closed: bars[i].closed,
        isTickVolume: bars[i].isTickVolume,
      });
    } else if (c < minL) {
      const open = prev.close;
      out.push({
        time: bars[i].time,
        open,
        high: open,
        low: c,
        close: c,
        volume: bars[i].volume,
        closed: bars[i].closed,
        isTickVolume: bars[i].isTickVolume,
      });
    }
  }
  return out;
}

export interface PointFigureColumn {
  time: number;
  kind: 'X' | 'O';
  lowBox: number;
  highBox: number;
  boxSize: number;
}

export function computePointAndFigure(bars: Bar[], reversal = 3): PointFigureColumn[] {
  if (bars.length === 0) return [];
  const boxSize = estimateBrickSize(bars);
  const cols: PointFigureColumn[] = [];
  let kind: 'X' | 'O' = bars[bars.length > 1 ? 1 : 0].close >= bars[0].close ? 'X' : 'O';
  let lowBox = Math.floor(bars[0].close / boxSize) * boxSize;
  let highBox = lowBox + boxSize;

  for (const b of bars) {
    if (kind === 'X') {
      if (b.high >= highBox + boxSize) {
        highBox = Math.floor(b.high / boxSize) * boxSize;
      } else if (b.low <= highBox - reversal * boxSize) {
        cols.push({ time: b.time, kind: 'X', lowBox, highBox, boxSize });
        kind = 'O';
        highBox = highBox - boxSize;
        lowBox = Math.floor(b.low / boxSize) * boxSize;
      }
    } else {
      if (b.low <= lowBox - boxSize) {
        lowBox = Math.floor(b.low / boxSize) * boxSize;
      } else if (b.high >= lowBox + reversal * boxSize) {
        cols.push({ time: b.time, kind: 'O', lowBox, highBox, boxSize });
        kind = 'X';
        lowBox = lowBox + boxSize;
        highBox = Math.floor(b.high / boxSize) * boxSize;
      }
    }
  }
  cols.push({ time: bars[bars.length - 1].time, kind, lowBox, highBox, boxSize });
  return cols;
}

export function computeRangeBars(bars: Bar[]): Bar[] {
  if (bars.length === 0) return [];
  const targetRange = estimateBrickSize(bars) * 1.4;
  const out: Bar[] = [];
  let curOpen = bars[0].open;
  let curHigh = bars[0].high;
  let curLow = bars[0].low;
  let curVol = bars[0].volume;
  let curTime = bars[0].time;

  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    curHigh = Math.max(curHigh, b.high);
    curLow = Math.min(curLow, b.low);
    curVol += b.volume;
    if (curHigh - curLow >= targetRange) {
      out.push({
        time: b.time,
        open: curOpen,
        high: curHigh,
        low: curLow,
        close: b.close,
        volume: curVol,
        closed: b.closed,
        isTickVolume: b.isTickVolume,
      });
      curOpen = b.close;
      curHigh = b.close;
      curLow = b.close;
      curVol = 0;
      curTime = b.time;
    }
  }
  const last = bars[bars.length - 1];
  out.push({
    time: curTime || last.time,
    open: curOpen,
    high: Math.max(curHigh, last.close),
    low: Math.min(curLow, last.close),
    close: last.close,
    volume: curVol || last.volume,
    closed: last.closed,
    isTickVolume: last.isTickVolume,
  });
  return out.length > 0 ? out : bars;
}

export function transformBarsForChartType(bars: Bar[], chartType: ChartType): Bar[] {
  if (chartType === 'heikin_ashi') return computeHeikinAshi(bars);
  if (chartType === 'renko') return computeRenko(bars);
  if (chartType === 'kagi') return computeKagi(bars);
  if (chartType === 'line_break') return computeLineBreak(bars, 3);
  if (chartType === 'range') return computeRangeBars(bars);
  return bars;
}

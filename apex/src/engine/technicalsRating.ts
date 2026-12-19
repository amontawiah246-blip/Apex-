import type { Bar } from '../types/trading';

export type TechnicalSignal = 'Buy' | 'Neutral' | 'Sell';

export type RatingLabel =
  | 'Strong Sell'
  | 'Sell'
  | 'Neutral'
  | 'Buy'
  | 'Strong Buy';

export interface TechnicalIndicatorRow {
  name: string;
  value: number | null;
  signal: TechnicalSignal;
}

export interface TechnicalGroupResult {
  score: number; // -1 to +1
  label: RatingLabel;
  buyCount: number;
  neutralCount: number;
  sellCount: number;
  rows: TechnicalIndicatorRow[];
}

export interface PivotLevelSet {
  method: 'Classic' | 'Fibonacci' | 'Camarilla' | 'Woodie';
  s3: number;
  s2: number;
  s1: number;
  p: number;
  r1: number;
  r2: number;
  r3: number;
}

export interface TechnicalsAnalysis {
  oscillators: TechnicalGroupResult;
  movingAverages: TechnicalGroupResult;
  summary: {
    score: number;
    label: RatingLabel;
    buyCount: number;
    neutralCount: number;
    sellCount: number;
  };
  pivots: PivotLevelSet[];
}

function scoreToLabel(score: number): RatingLabel {
  if (score >= 0.5) return 'Strong Buy';
  if (score >= 0.1) return 'Buy';
  if (score <= -0.5) return 'Strong Sell';
  if (score <= -0.1) return 'Sell';
  return 'Neutral';
}

function smaArr(vals: number[], len: number): (number | null)[] {
  const out: (number | null)[] = new Array(vals.length).fill(null);
  let sum = 0;
  for (let i = 0; i < vals.length; i++) {
    sum += vals[i];
    if (i >= len) sum -= vals[i - len];
    if (i >= len - 1) out[i] = sum / len;
  }
  return out;
}

function emaArr(vals: number[], len: number): (number | null)[] {
  const out: (number | null)[] = new Array(vals.length).fill(null);
  if (vals.length < len) return out;
  const k = 2 / (len + 1);
  let seed = 0;
  for (let i = 0; i < len; i++) seed += vals[i];
  let prev = seed / len;
  out[len - 1] = prev;
  for (let i = len; i < vals.length; i++) {
    prev = vals[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function wmaArr(vals: number[], len: number): (number | null)[] {
  const out: (number | null)[] = new Array(vals.length).fill(null);
  const weightSum = (len * (len + 1)) / 2;
  for (let i = len - 1; i < vals.length; i++) {
    let s = 0;
    for (let j = 0; j < len; j++) {
      s += vals[i - len + 1 + j] * (j + 1);
    }
    out[i] = s / weightSum;
  }
  return out;
}

function hmaArr(vals: number[], len: number): (number | null)[] {
  const half = Math.max(1, Math.floor(len / 2));
  const sq = Math.max(1, Math.round(Math.sqrt(len)));
  const wHalf = wmaArr(vals, half);
  const wFull = wmaArr(vals, len);
  const diff: number[] = [];
  const startIdx: number[] = [];
  for (let i = 0; i < vals.length; i++) {
    if (wHalf[i] !== null && wFull[i] !== null) {
      diff.push(2 * wHalf[i]! - wFull[i]!);
      startIdx.push(i);
    }
  }
  const h = wmaArr(diff, sq);
  const out: (number | null)[] = new Array(vals.length).fill(null);
  for (let i = 0; i < h.length; i++) {
    out[startIdx[i]] = h[i];
  }
  return out;
}

function vwmaArr(bars: Bar[], len: number): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null);
  for (let i = len - 1; i < bars.length; i++) {
    let pv = 0;
    let vv = 0;
    for (let j = i - len + 1; j <= i; j++) {
      const v = Math.max(1e-8, bars[j].volume);
      pv += bars[j].close * v;
      vv += v;
    }
    out[i] = vv > 0 ? pv / vv : null;
  }
  return out;
}

function rsiArr(closes: number[], len = 14): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length <= len) return out;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= len; i++) {
    const ch = closes[i] - closes[i - 1];
    if (ch > 0) avgGain += ch;
    else avgLoss -= ch;
  }
  avgGain /= len;
  avgLoss /= len;
  out[len] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = len + 1; i < closes.length; i++) {
    const ch = closes[i] - closes[i - 1];
    const g = ch > 0 ? ch : 0;
    const l = ch < 0 ? -ch : 0;
    avgGain = (avgGain * (len - 1) + g) / len;
    avgLoss = (avgLoss * (len - 1) + l) / len;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function highest(bars: Bar[], idx: number, len: number): number {
  let h = -Infinity;
  for (let i = Math.max(0, idx - len + 1); i <= idx; i++) {
    if (bars[i].high > h) h = bars[i].high;
  }
  return h;
}

function lowest(bars: Bar[], idx: number, len: number): number {
  let l = Infinity;
  for (let i = Math.max(0, idx - len + 1); i <= idx; i++) {
    if (bars[i].low < l) l = bars[i].low;
  }
  return l;
}

export function computeTechnicals(bars: Bar[]): TechnicalsAnalysis {
  if (bars.length < 30) {
    const emptyGroup: TechnicalGroupResult = {
      score: 0,
      label: 'Neutral',
      buyCount: 0,
      neutralCount: 0,
      sellCount: 0,
      rows: [],
    };
    return {
      oscillators: emptyGroup,
      movingAverages: emptyGroup,
      summary: { score: 0, label: 'Neutral', buyCount: 0, neutralCount: 0, sellCount: 0 },
      pivots: [],
    };
  }

  const closes = bars.map((b) => b.close);
  const lastIdx = bars.length - 1;
  const lastClose = closes[lastIdx];

  // --- 15 Moving Averages ---
  const maPeriods = [10, 20, 30, 50, 100, 200];
  const maRows: TechnicalIndicatorRow[] = [];

  for (const p of maPeriods) {
    const e = emaArr(closes, p)[lastIdx];
    const eSig: TechnicalSignal = e === null ? 'Neutral' : lastClose > e ? 'Buy' : lastClose < e ? 'Sell' : 'Neutral';
    maRows.push({ name: `Exponential Moving Average (${p})`, value: e, signal: eSig });

    const s = smaArr(closes, p)[lastIdx];
    const sSig: TechnicalSignal = s === null ? 'Neutral' : lastClose > s ? 'Buy' : lastClose < s ? 'Sell' : 'Neutral';
    maRows.push({ name: `Simple Moving Average (${p})`, value: s, signal: sSig });
  }

  // Ichimoku Base Line (9, 26, 52, 26)
  const kijun = (highest(bars, lastIdx, 26) + lowest(bars, lastIdx, 26)) / 2;
  const tenkan = (highest(bars, lastIdx, 9) + lowest(bars, lastIdx, 9)) / 2;
  const spanA = (tenkan + kijun) / 2;
  const spanB = (highest(bars, lastIdx, 52) + lowest(bars, lastIdx, 52)) / 2;
  let ichiSig: TechnicalSignal = 'Neutral';
  if (bars.length >= 52) {
    if (spanA > spanB && lastClose > spanA && tenkan > kijun && lastClose > kijun) ichiSig = 'Buy';
    else if (spanA < spanB && lastClose < spanA && tenkan < kijun && lastClose < kijun) ichiSig = 'Sell';
  }
  maRows.push({ name: 'Ichimoku Base Line (9, 26, 52, 26)', value: kijun, signal: ichiSig });

  // VWMA (20)
  const vwma20 = vwmaArr(bars, 20)[lastIdx];
  maRows.push({
    name: 'Volume Weighted Moving Average (20)',
    value: vwma20,
    signal: vwma20 === null ? 'Neutral' : lastClose > vwma20 ? 'Buy' : lastClose < vwma20 ? 'Sell' : 'Neutral',
  });

  // Hull MA (9)
  const hma9 = hmaArr(closes, 9)[lastIdx];
  maRows.push({
    name: 'Hull Moving Average (9)',
    value: hma9,
    signal: hma9 === null ? 'Neutral' : lastClose > hma9 ? 'Buy' : lastClose < hma9 ? 'Sell' : 'Neutral',
  });

  // --- 11 Oscillators ---
  const oscRows: TechnicalIndicatorRow[] = [];

  // 1. RSI (14)
  const rsi14 = rsiArr(closes, 14);
  const rCur = rsi14[lastIdx];
  const rPrev = rsi14[lastIdx - 1];
  let rsiSig: TechnicalSignal = 'Neutral';
  if (rCur !== null && rPrev !== null) {
    if (rCur < 30 && rCur > rPrev) rsiSig = 'Buy';
    else if (rCur > 70 && rCur < rPrev) rsiSig = 'Sell';
  }
  oscRows.push({ name: 'Relative Strength Index (14)', value: rCur, signal: rsiSig });

  // 2. Stochastic %K (14, 3, 3)
  const rawK: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const hi = highest(bars, i, 14);
    const lo = lowest(bars, i, 14);
    rawK.push(hi === lo ? 50 : ((bars[i].close - lo) / (hi - lo)) * 100);
  }
  const slowK = smaArr(rawK, 3);
  const slowD = smaArr(slowK.map((v) => v ?? 50), 3);
  const kCur = slowK[lastIdx];
  const kPrev = slowK[lastIdx - 1];
  const dCur = slowD[lastIdx];
  let stochSig: TechnicalSignal = 'Neutral';
  if (kCur !== null && kPrev !== null && dCur !== null) {
    if (kCur < 20 && kCur > dCur && kCur > kPrev) stochSig = 'Buy';
    else if (kCur > 80 && kCur < dCur && kCur < kPrev) stochSig = 'Sell';
  }
  oscRows.push({ name: 'Stochastic %K (14, 3, 3)', value: kCur, signal: stochSig });

  // 3. CCI (20)
  const tps = bars.map((b) => (b.high + b.low + b.close) / 3);
  const tpSma = smaArr(tps, 20);
  const cciArr: (number | null)[] = new Array(bars.length).fill(null);
  for (let i = 19; i < bars.length; i++) {
    const m = tpSma[i]!;
    let md = 0;
    for (let j = i - 19; j <= i; j++) md += Math.abs(tps[j] - m);
    md /= 20;
    cciArr[i] = md === 0 ? 0 : (tps[i] - m) / (0.015 * md);
  }
  const cciCur = cciArr[lastIdx];
  const cciPrev = cciArr[lastIdx - 1];
  let cciSig: TechnicalSignal = 'Neutral';
  if (cciCur !== null && cciPrev !== null) {
    if (cciCur < -100 && cciCur > cciPrev) cciSig = 'Buy';
    else if (cciCur > 100 && cciCur < cciPrev) cciSig = 'Sell';
  }
  oscRows.push({ name: 'Commodity Channel Index (20)', value: cciCur, signal: cciSig });

  // 4. ADX (14)
  const adxLen = 14;
  let adxVal: number | null = null;
  let adxSig: TechnicalSignal = 'Neutral';
  if (bars.length > adxLen * 2) {
    const trs: number[] = [0];
    const dmP: number[] = [0];
    const dmM: number[] = [0];
    for (let i = 1; i < bars.length; i++) {
      const hDiff = bars[i].high - bars[i - 1].high;
      const lDiff = bars[i - 1].low - bars[i].low;
      trs.push(
        Math.max(
          bars[i].high - bars[i].low,
          Math.abs(bars[i].high - bars[i - 1].close),
          Math.abs(bars[i].low - bars[i - 1].close)
        )
      );
      dmP.push(hDiff > lDiff && hDiff > 0 ? hDiff : 0);
      dmM.push(lDiff > hDiff && lDiff > 0 ? lDiff : 0);
    }
    let sTr = 0, sP = 0, sM = 0;
    for (let i = 1; i <= adxLen; i++) {
      sTr += trs[i];
      sP += dmP[i];
      sM += dmM[i];
    }
    const dxArr: number[] = [];
    let lastPlusDI = 0;
    let lastMinusDI = 0;
    let prevPlusDI = 0;
    let prevMinusDI = 0;
    for (let i = adxLen + 1; i < bars.length; i++) {
      sTr = sTr - sTr / adxLen + trs[i];
      sP = sP - sP / adxLen + dmP[i];
      sM = sM - sM / adxLen + dmM[i];
      prevPlusDI = lastPlusDI;
      prevMinusDI = lastMinusDI;
      lastPlusDI = sTr > 0 ? (100 * sP) / sTr : 0;
      lastMinusDI = sTr > 0 ? (100 * sM) / sTr : 0;
      const sumDI = lastPlusDI + lastMinusDI;
      dxArr.push(sumDI > 0 ? (100 * Math.abs(lastPlusDI - lastMinusDI)) / sumDI : 0);
    }
    if (dxArr.length >= adxLen) {
      let adx = dxArr.slice(0, adxLen).reduce((a, b) => a + b, 0) / adxLen;
      for (let i = adxLen; i < dxArr.length; i++) {
        adx = (adx * (adxLen - 1) + dxArr[i]) / adxLen;
      }
      adxVal = adx;
      if (adx > 20) {
        if (lastPlusDI > lastMinusDI && lastPlusDI >= prevPlusDI) adxSig = 'Buy';
        else if (lastMinusDI > lastPlusDI && lastMinusDI >= prevMinusDI) adxSig = 'Sell';
      }
    }
  }
  oscRows.push({ name: 'Average Directional Index (14)', value: adxVal, signal: adxSig });

  // 5. Awesome Oscillator
  const hl2 = bars.map((b) => (b.high + b.low) / 2);
  const aoFast = smaArr(hl2, 5);
  const aoSlow = smaArr(hl2, 34);
  const aoCur = aoFast[lastIdx] !== null && aoSlow[lastIdx] !== null ? aoFast[lastIdx]! - aoSlow[lastIdx]! : null;
  const aoPrev = aoFast[lastIdx - 1] !== null && aoSlow[lastIdx - 1] !== null ? aoFast[lastIdx - 1]! - aoSlow[lastIdx - 1]! : null;
  let aoSig: TechnicalSignal = 'Neutral';
  if (aoCur !== null && aoPrev !== null) {
    if (aoCur > 0 && aoCur > aoPrev) aoSig = 'Buy';
    else if (aoCur < 0 && aoCur < aoPrev) aoSig = 'Sell';
  }
  oscRows.push({ name: 'Awesome Oscillator', value: aoCur, signal: aoSig });

  // 6. Momentum (10)
  const momCur = bars.length > 10 ? closes[lastIdx] - closes[lastIdx - 10] : null;
  const momPrev = bars.length > 11 ? closes[lastIdx - 1] - closes[lastIdx - 11] : null;
  let momSig: TechnicalSignal = 'Neutral';
  if (momCur !== null && momPrev !== null) {
    if (momCur > momPrev) momSig = 'Buy';
    else if (momCur < momPrev) momSig = 'Sell';
  }
  oscRows.push({ name: 'Momentum (10)', value: momCur, signal: momSig });

  // 7. MACD Level (12, 26)
  const e12 = emaArr(closes, 12);
  const e26 = emaArr(closes, 26);
  const macdLine = e12.map((v, i) => (v !== null && e26[i] !== null ? v - e26[i]! : null));
  const validMacd = macdLine.filter((v): v is number => v !== null);
  const sigEma = emaArr(validMacd, 9);
  const macdCur = macdLine[lastIdx];
  const sigCur = sigEma.length > 0 ? sigEma[sigEma.length - 1] : null;
  let macdSig: TechnicalSignal = 'Neutral';
  if (macdCur !== null && sigCur !== null) {
    if (macdCur > sigCur) macdSig = 'Buy';
    else if (macdCur < sigCur) macdSig = 'Sell';
  }
  oscRows.push({ name: 'MACD Level (12, 26)', value: macdCur, signal: macdSig });

  // 8. Stochastic RSI Fast (3, 3, 14, 14)
  const validRsi = rsi14.filter((v): v is number => v !== null);
  let stochRsiVal: number | null = null;
  let stochRsiSig: TechnicalSignal = 'Neutral';
  if (validRsi.length >= 17) {
    const sRsiRaw: number[] = [];
    for (let i = 13; i < validRsi.length; i++) {
      let hi = -Infinity, lo = Infinity;
      for (let j = i - 13; j <= i; j++) {
        if (validRsi[j] > hi) hi = validRsi[j];
        if (validRsi[j] < lo) lo = validRsi[j];
      }
      sRsiRaw.push(hi === lo ? 50 : ((validRsi[i] - lo) / (hi - lo)) * 100);
    }
    const kRsi = smaArr(sRsiRaw, 3);
    const dRsi = smaArr(kRsi.map((v) => v ?? 50), 3);
    const kc = kRsi[kRsi.length - 1];
    const dc = dRsi[dRsi.length - 1];
    stochRsiVal = kc;
    if (kc !== null && dc !== null) {
      if (kc < 20 && kc > dc) stochRsiSig = 'Buy';
      else if (kc > 80 && kc < dc) stochRsiSig = 'Sell';
    }
  }
  oscRows.push({ name: 'Stochastic RSI Fast (3, 3, 14, 14)', value: stochRsiVal, signal: stochRsiSig });

  // 9. Williams Percent Range (14)
  const wrArr: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const hi = highest(bars, i, 14);
    const lo = lowest(bars, i, 14);
    wrArr.push(hi === lo ? -50 : ((hi - bars[i].close) / (hi - lo)) * -100);
  }
  const wrCur = wrArr[lastIdx];
  const wrPrev = wrArr[lastIdx - 1];
  let wrSig: TechnicalSignal = 'Neutral';
  if (wrCur < -80 && wrCur > wrPrev) wrSig = 'Buy';
  else if (wrCur > -20 && wrCur < wrPrev) wrSig = 'Sell';
  oscRows.push({ name: 'Williams Percent Range (14)', value: wrCur, signal: wrSig });

  // 10. Bull Bear Power (13)
  const e13 = emaArr(closes, 13);
  const e13Cur = e13[lastIdx];
  const e13Prev = e13[lastIdx - 1];
  const bbpCur = e13Cur !== null ? bars[lastIdx].high + bars[lastIdx].low - 2 * e13Cur : null;
  const bbpPrev = e13Prev !== null ? bars[lastIdx - 1].high + bars[lastIdx - 1].low - 2 * e13Prev : null;
  let bbpSig: TechnicalSignal = 'Neutral';
  if (e13Cur !== null && e13Prev !== null && bbpCur !== null && bbpPrev !== null) {
    if (e13Cur > e13Prev && bbpCur < 0 && bbpCur > bbpPrev) bbpSig = 'Buy';
    else if (e13Cur < e13Prev && bbpCur > 0 && bbpCur < bbpPrev) bbpSig = 'Sell';
  }
  oscRows.push({ name: 'Bull Bear Power (13)', value: bbpCur, signal: bbpSig });

  // 11. Ultimate Oscillator (7, 14, 28)
  let uoVal: number | null = null;
  let uoSig: TechnicalSignal = 'Neutral';
  if (bars.length >= 29) {
    const bp: number[] = [0];
    const tr: number[] = [0];
    for (let i = 1; i < bars.length; i++) {
      const prevC = bars[i - 1].close;
      bp.push(bars[i].close - Math.min(bars[i].low, prevC));
      tr.push(Math.max(bars[i].high, prevC) - Math.min(bars[i].low, prevC));
    }
    const avgRatio = (len: number) => {
      let sBp = 0, sTr = 0;
      for (let i = bars.length - len; i < bars.length; i++) {
        sBp += bp[i];
        sTr += tr[i];
      }
      return sTr > 0 ? sBp / sTr : 0.5;
    };
    uoVal = 100 * ((4 * avgRatio(7) + 2 * avgRatio(14) + avgRatio(28)) / 7);
    if (uoVal > 70) uoSig = 'Buy';
    else if (uoVal < 30) uoSig = 'Sell';
  }
  oscRows.push({ name: 'Ultimate Oscillator (7, 14, 28)', value: uoVal, signal: uoSig });

  const summarize = (rows: TechnicalIndicatorRow[]): TechnicalGroupResult => {
    let buyCount = 0;
    let neutralCount = 0;
    let sellCount = 0;
    for (const r of rows) {
      if (r.signal === 'Buy') buyCount++;
      else if (r.signal === 'Sell') sellCount++;
      else neutralCount++;
    }
    const denom = rows.length || 1;
    const score = (buyCount - sellCount) / denom;
    return { score, label: scoreToLabel(score), buyCount, neutralCount, sellCount, rows };
  };

  const oscillators = summarize(oscRows);
  const movingAverages = summarize(maRows);
  const totalBuy = oscillators.buyCount + movingAverages.buyCount;
  const totalNeutral = oscillators.neutralCount + movingAverages.neutralCount;
  const totalSell = oscillators.sellCount + movingAverages.sellCount;
  const totalCount = totalBuy + totalNeutral + totalSell || 1;
  const totalScore = (totalBuy - totalSell) / totalCount;

  // Pivot Points from prior completed bar (or recent lookback window)
  const refBar = bars[Math.max(0, bars.length - 2)];
  const { high: H, low: L, close: C, open: O } = refBar;
  const range = Math.max(1e-9, H - L);
  const pClassic = (H + L + C) / 3;
  const pWoodie = (H + L + 2 * C) / 4;

  const pivots: PivotLevelSet[] = [
    {
      method: 'Classic',
      p: pClassic,
      r1: 2 * pClassic - L,
      s1: 2 * pClassic - H,
      r2: pClassic + range,
      s2: pClassic - range,
      r3: H + 2 * (pClassic - L),
      s3: L - 2 * (H - pClassic),
    },
    {
      method: 'Fibonacci',
      p: pClassic,
      r1: pClassic + 0.382 * range,
      s1: pClassic - 0.382 * range,
      r2: pClassic + 0.618 * range,
      s2: pClassic - 0.618 * range,
      r3: pClassic + range,
      s3: pClassic - range,
    },
    {
      method: 'Camarilla',
      p: pClassic,
      r1: C + (range * 1.1) / 12,
      s1: C - (range * 1.1) / 12,
      r2: C + (range * 1.1) / 6,
      s2: C - (range * 1.1) / 6,
      r3: C + (range * 1.1) / 4,
      s3: C - (range * 1.1) / 4,
    },
    {
      method: 'Woodie',
      p: pWoodie,
      r1: 2 * pWoodie - L,
      s1: 2 * pWoodie - H,
      r2: pWoodie + range,
      s2: pWoodie - range,
      r3: H + 2 * (pWoodie - L),
      s3: L - 2 * (H - pWoodie),
    },
  ];
  void O;

  return {
    oscillators,
    movingAverages,
    summary: {
      score: totalScore,
      label: scoreToLabel(totalScore),
      buyCount: totalBuy,
      neutralCount: totalNeutral,
      sellCount: totalSell,
    },
    pivots,
  };
}

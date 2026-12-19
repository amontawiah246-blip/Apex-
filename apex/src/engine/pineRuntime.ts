import type {
  Bar,
  PineExecutionResult,
  PineHLineOutput,
  PinePlotOutput,
  StrategyMetrics,
  StrategyTesterSettings,
  StrategyTrade,
} from '../types/trading';
import { calcATR, calcBollinger, calcEMA, calcMACD, calcRSI, calcSMA } from './indicators';
import { DEFAULT_STRATEGY_SETTINGS } from '../utils/storage';
import { PineProgram, PineRunner, looksLikeRealPine } from './pineInterpreter';

type SeriesNum = (number | null)[];

function toArr(val: number | SeriesNum, len: number): SeriesNum {
  if (Array.isArray(val)) return val;
  return new Array(len).fill(val);
}

// Builds self-contained sandboxed Web Worker source for user strategy code
function createSandboxedWorkerSource(): string {
  return `
    "use strict";
    // Block network and storage APIs inside worker sandbox
    try {
      Object.defineProperty(self, 'fetch', { value: undefined, writable: false });
      Object.defineProperty(self, 'XMLHttpRequest', { value: undefined, writable: false });
      Object.defineProperty(self, 'WebSocket', { value: undefined, writable: false });
      Object.defineProperty(self, 'importScripts', { value: undefined, writable: false });
      Object.defineProperty(self, 'indexedDB', { value: undefined, writable: false });
    } catch (e) {}

    function toArr(val, len) {
      if (Array.isArray(val)) return val;
      return new Array(len).fill(val);
    }

    function calcSMA(values, length) {
      const out = new Array(values.length).fill(null);
      if (length <= 0) return out;
      let sum = 0, count = 0;
      for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (v !== null && Number.isFinite(v)) { sum += v; count++; }
        if (i >= length) {
          const old = values[i - length];
          if (old !== null && Number.isFinite(old)) { sum -= old; count--; }
        }
        if (i >= length - 1 && count === length) out[i] = sum / length;
      }
      return out;
    }

    function calcEMA(values, length) {
      const out = new Array(values.length).fill(null);
      if (length <= 0) return out;
      const k = 2 / (length + 1);
      let prev = null, seedSum = 0, seedCount = 0;
      for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (v === null || !Number.isFinite(v)) continue;
        if (prev === null) {
          seedSum += v; seedCount++;
          if (seedCount === length) { prev = seedSum / length; out[i] = prev; }
        } else {
          prev = v * k + prev * (1 - k);
          out[i] = prev;
        }
      }
      return out;
    }

    function calcRSI(values, length) {
      const out = new Array(values.length).fill(null);
      if (values.length <= length) return out;
      let avgGain = 0, avgLoss = 0;
      for (let i = 1; i <= length; i++) {
        const diff = (values[i] ?? 0) - (values[i - 1] ?? 0);
        if (diff >= 0) avgGain += diff; else avgLoss -= diff;
      }
      avgGain /= length; avgLoss /= length;
      out[length] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
      for (let i = length + 1; i < values.length; i++) {
        const diff = (values[i] ?? 0) - (values[i - 1] ?? 0);
        avgGain = (avgGain * (length - 1) + (diff > 0 ? diff : 0)) / length;
        avgLoss = (avgLoss * (length - 1) + (diff < 0 ? -diff : 0)) / length;
        out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
      }
      return out;
    }

    function calcATR(bars, length) {
      const tr = bars.map((b, i) => i === 0 ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - bars[i-1].close), Math.abs(b.low - bars[i-1].close)));
      const out = new Array(bars.length).fill(null);
      if (bars.length < length) return out;
      let sum = 0;
      for (let i = 0; i < length; i++) sum += tr[i];
      let rma = sum / length;
      out[length - 1] = rma;
      for (let i = length; i < bars.length; i++) { rma = (rma * (length - 1) + tr[i]) / length; out[i] = rma; }
      return out;
    }

    self.onmessage = function(evt) {
      const { scriptId, scriptName, code, bars, settings, tickSize } = evt.data;
      try {
        const res = runEngine(scriptId, scriptName, code, bars, settings, tickSize);
        self.postMessage({ ok: true, result: res });
      } catch (err) {
        self.postMessage({
          ok: true,
          result: {
            scriptId, scriptName, isStrategy: false, plots: [], hlines: [], bgColors: [], markers: [],
            error: err && err.message ? err.message : 'Worker execution failed'
          }
        });
      }
    };

    function runEngine(scriptId, scriptName, code, allBars, settings, tickSize) {
      const filteredBars = allBars.filter(b => {
        if (settings.startDate && b.time < settings.startDate) return false;
        if (settings.endDate && b.time > settings.endDate) return false;
        return true;
      });
      const bars = filteredBars.length > 0 ? filteredBars : allBars;
      const n = bars.length;
      if (n === 0) return { scriptId, scriptName, isStrategy: false, plots: [], hlines: [], bgColors: [], markers: [] };

      let overlay = true, isStrategy = false, parsedTitle = scriptName;
      const bodyLines = [];
      for (const rawLine of code.split('\\n')) {
        const trimmed = rawLine.trim();
        if (trimmed.startsWith('//@')) continue;
        const indMatch = trimmed.match(/^(indicator|strategy)\\s*\\((.*)\\)\\s*;?$/);
        if (indMatch) {
          isStrategy = indMatch[1] === 'strategy';
          const titleMatch = indMatch[2].match(/["']([^"']+)["']/);
          if (titleMatch) parsedTitle = titleMatch[1];
          if (/overlay\\s*=\\s*false/.test(indMatch[2])) overlay = false;
          if (/overlay\\s*=\\s*true/.test(indMatch[2])) overlay = true;
          continue;
        }
        bodyLines.push(rawLine);
      }

      const pane = overlay ? 'main' : 'sub';
      const jsLines = bodyLines.map(line => {
        const t = line.trim();
        if (!t || t.startsWith('//')) return line;
        if (/^[a-zA-Z_$][a-zA-Z0-9_$]*\\s*=\\s*[^=]/.test(t) && !/^(let|const|var)\\s/.test(t)) {
          return 'var ' + t;
        }
        return line;
      });

      const open = bars.map(b => b.open);
      const high = bars.map(b => b.high);
      const low = bars.map(b => b.low);
      const close = bars.map(b => b.close);
      const volume = bars.map(b => b.volume);
      const hl2 = bars.map(b => (b.high + b.low) / 2);
      const hlc3 = bars.map(b => (b.high + b.low + b.close) / 3);
      const ohlc4 = bars.map(b => (b.open + b.high + b.low + b.close) / 4);

      const memo = new Map();
      let currentBarIndex = 0;
      let callSeq = 0;
      const memoize = (tag, fn) => {
        const key = tag + '_' + (callSeq++);
        if (!memo.has(key)) memo.set(key, fn());
        return memo.get(key);
      };

      const input = {
        number: (_name, defVal) => Number(defVal) || 0,
        source: (defSrc) => {
          if (defSrc === 'open') return open;
          if (defSrc === 'high') return high;
          if (defSrc === 'low') return low;
          if (defSrc === 'hl2') return hl2;
          if (defSrc === 'hlc3') return hlc3;
          if (defSrc === 'ohlc4') return ohlc4;
          return close;
        }
      };

      const runtimeTa = {
        sma: (src, len) => memoize('sma_' + len, () => calcSMA(toArr(src, n), Math.max(1, Math.round(len)))),
        ema: (src, len) => memoize('ema_' + len, () => calcEMA(toArr(src, n), Math.max(1, Math.round(len)))),
        rsi: (src, len) => memoize('rsi_' + len, () => calcRSI(toArr(src, n), Math.max(2, Math.round(len)))),
        atr: (len) => memoize('atr_' + len, () => calcATR(bars, Math.max(2, Math.round(len)))),
        bb: (src, len, mult = 2) => memoize('bb_' + len + '_' + mult, () => {
          const arr = toArr(src, n);
          const basis = calcSMA(arr, len);
          const upper = new Array(n).fill(null), lower = new Array(n).fill(null);
          for (let i = len - 1; i < n; i++) {
            const m = basis[i]; if (m === null) continue;
            let sq = 0; for (let j = i - len + 1; j <= i; j++) { const d = (arr[j] ?? 0) - m; sq += d * d; }
            const sd = Math.sqrt(sq / len);
            upper[i] = m + mult * sd; lower[i] = m - mult * sd;
          }
          return { basis, upper, lower };
        }),
        macd: (src, f = 12, s = 26, g = 9) => memoize('macd_' + f + '_' + s + '_' + g, () => {
          const arr = toArr(src, n);
          const ef = calcEMA(arr, f), es = calcEMA(arr, s);
          const macd = arr.map((_, i) => ef[i] !== null && es[i] !== null ? ef[i] - es[i] : null);
          const signal = calcEMA(macd, g);
          const hist = macd.map((m, i) => m !== null && signal[i] !== null ? m - signal[i] : null);
          return { macd, signal, hist };
        }),
        crossover: (a, b) => {
          const arr = memoize('xo', () => {
            const aa = toArr(a, n), bb = toArr(b, n);
            return aa.map((v, i) => i > 0 && aa[i-1] !== null && bb[i-1] !== null && v !== null && bb[i] !== null && aa[i-1] <= bb[i-1] && v > bb[i]);
          });
          return Boolean(arr[currentBarIndex]);
        },
        crossunder: (a, b) => {
          const arr = memoize('xu', () => {
            const aa = toArr(a, n), bb = toArr(b, n);
            return aa.map((v, i) => i > 0 && aa[i-1] !== null && bb[i-1] !== null && v !== null && bb[i] !== null && aa[i-1] >= bb[i-1] && v < bb[i]);
          });
          return Boolean(arr[currentBarIndex]);
        }
      };

      const plots = [], hlines = [], bgColors = new Array(n).fill(null), markers = [], alertsOut = [];
      let cash = settings.initialCapital || 10000;
      let totalCommissions = 0;
      let openPos = null;
      let pendingAction = null;
      let exitRule = null;
      const trades = [];
      const equityCurve = [];

      const calcCommission = (price, qty) => {
        if (settings.commissionType === 'fixed') return settings.commissionValue;
        if (settings.commissionType === 'per_unit') return settings.commissionValue * qty;
        return (price * qty * settings.commissionValue) / 100;
      };

      const slipAmount = (settings.slippageTicks || 0) * (tickSize || 0.01);

      const closePosAt = (bar, rawExitPrice, comment) => {
        if (!openPos) return;
        const exitPrice = openPos.side === 'long' ? rawExitPrice - slipAmount : rawExitPrice + slipAmount;
        const rawPnl = openPos.side === 'long' ? (exitPrice - openPos.entryPrice) * openPos.qty : (openPos.entryPrice - exitPrice) * openPos.qty;
        const exitFee = calcCommission(exitPrice, openPos.qty);
        totalCommissions += exitFee;
        const netTradePnl = rawPnl - exitFee;
        cash += netTradePnl;
        const cost = openPos.entryPrice * openPos.qty;
        trades.push({
          id: openPos.id + '_' + (trades.length + 1),
          side: openPos.side,
          entryTime: openPos.entryTime,
          entryPrice: openPos.entryPrice,
          exitTime: bar.time,
          exitPrice,
          qty: openPos.qty,
          pnl: netTradePnl,
          pnlPercent: cost > 0 ? (netTradePnl / cost) * 100 * (settings.leverage || 1) : 0,
          commission: (openPos.entryFee || 0) + exitFee,
          entryComment: openPos.comment,
          exitComment: comment,
        });
        markers.push({ time: bar.time, price: exitPrice, side: openPos.side === 'long' ? 'sell' : 'buy', text: comment || 'Exit' });
        openPos = null;
        exitRule = null;
      };

      const openPosAt = (bar, rawPrice, act) => {
        if (openPos && openPos.side === act.direction) return;
        if (openPos && openPos.side !== act.direction) closePosAt(bar, rawPrice, 'Reverse');
        const entryPrice = act.direction === 'long' ? rawPrice + slipAmount : rawPrice - slipAmount;
        let allocCash = settings.orderSizeType === 'cash' ? settings.orderSizeValue : settings.orderSizeType === 'qty' ? settings.orderSizeValue * entryPrice : (cash * (settings.orderSizeValue / 100));
        allocCash = Math.max(10, allocCash) * (settings.leverage || 1);
        const qty = settings.orderSizeType === 'qty' ? settings.orderSizeValue : (entryPrice > 0 ? allocCash / entryPrice : 0);
        const entryFee = calcCommission(entryPrice, qty);
        cash -= entryFee;
        totalCommissions += entryFee;
        openPos = { id: act.id, side: act.direction, entryTime: bar.time, entryPrice, qty, entryFee, comment: act.comment };
        markers.push({ time: bar.time, price: entryPrice, side: act.direction === 'long' ? 'buy' : 'sell', text: act.comment || (act.direction === 'long' ? 'Long' : 'Short') });
      };

      const plot = (series, title = 'Plot', color = '#2962FF', lineWidth = 2, style = 'line') => {
        if (currentBarIndex === 0) plots.push({ name: title, color, lineWidth, pane, values: series, style });
      };
      const marker = (cond, text = 'Signal', side = 'buy') => {
        if (cond) markers.push({ time: bars[currentBarIndex].time, price: bars[currentBarIndex].close, side, text });
      };
      const alertFn = (msg) => {
        alertsOut.push({ time: bars[currentBarIndex].time, message: String(msg) });
      };
      const hline = (price, title = 'Level', color = '#64748B') => {
        if (currentBarIndex === 0) hlines.push({ price, title, color, pane });
      };
      const bgcolor = (color) => { if (color) bgColors[currentBarIndex] = color; };

      const strategy = {
        entry: (id, direction, comment) => {
          isStrategy = true;
          if (settings.decideOnBarClose) {
            pendingAction = { kind: 'entry', id, direction, comment };
          } else {
            openPosAt(bars[currentBarIndex], bars[currentBarIndex].close, { id, direction, comment });
          }
        },
        close: (id, comment) => {
          isStrategy = true;
          if (!openPos || (id && openPos.id !== id)) return;
          if (settings.decideOnBarClose) {
            pendingAction = { kind: 'close', id, comment: comment || 'Close' };
          } else {
            closePosAt(bars[currentBarIndex], bars[currentBarIndex].close, comment || 'Close');
          }
        },
        exit: (id, opts) => {
          isStrategy = true;
          if (!openPos || (id && openPos.id !== id)) return;
          exitRule = { stop: opts && opts.stop, limit: opts && opts.limit };
        }
      };

      const compiled = new Function(
        'open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4',
        'ta', 'input', 'plot', 'marker', 'alert', 'hline', 'bgcolor', 'strategy', 'bar_index',
        '"use strict";\\n' + jsLines.join('\\n')
      );

      for (let i = 0; i < n; i++) {
        const bar = bars[i];
        // Execute pending closed-bar orders at current bar open
        if (pendingAction) {
          if (pendingAction.kind === 'entry') openPosAt(bar, bar.open, pendingAction);
          else if (pendingAction.kind === 'close') closePosAt(bar, bar.open, pendingAction.comment);
          pendingAction = null;
        }
        // Check intra-bar stop and limit exits (stop checked FIRST per PDF spec)
        if (openPos && exitRule) {
          const beyondPad = settings.limitFillMode === 'beyond' ? (tickSize || 0.01) : 0;
          if (openPos.side === 'long') {
            if (exitRule.stop !== undefined && bar.low <= exitRule.stop) {
              closePosAt(bar, Math.min(bar.open, exitRule.stop), 'Stop');
            } else if (exitRule.limit !== undefined && bar.high >= exitRule.limit + beyondPad) {
              closePosAt(bar, Math.max(bar.open, exitRule.limit), 'Target');
            }
          } else {
            if (exitRule.stop !== undefined && bar.high >= exitRule.stop) {
              closePosAt(bar, Math.max(bar.open, exitRule.stop), 'Stop');
            } else if (exitRule.limit !== undefined && bar.low <= exitRule.limit - beyondPad) {
              closePosAt(bar, Math.min(bar.open, exitRule.limit), 'Target');
            }
          }
        }

        currentBarIndex = i;
        callSeq = 0;
        if (!settings.decideOnBarClose || bar.closed || i < n - 1) {
          compiled(open, high, low, close, volume, hl2, hlc3, ohlc4, runtimeTa, input, plot, marker, alertFn, hline, bgcolor, strategy, i);
        }

        const unreal = openPos ? (openPos.side === 'long' ? (bar.close - openPos.entryPrice) * openPos.qty : (openPos.entryPrice - bar.close) * openPos.qty) : 0;
        equityCurve.push({ time: bar.time, equity: cash + unreal });
      }

      if (openPos) closePosAt(bars[n - 1], bars[n - 1].close, 'End of Data');

      let strategyMetrics;
      if (isStrategy) {
        let gp = 0, gl = 0, wins = 0;
        for (const t of trades) { if (t.pnl >= 0) { gp += t.pnl; wins++; } else { gl += Math.abs(t.pnl); } }
        let peak = settings.initialCapital || 10000, maxDD = 0, maxDDPct = 0;
        const returns = [];
        for (let i = 0; i < equityCurve.length; i++) {
          const eq = equityCurve[i].equity;
          if (eq > peak) peak = eq;
          const dd = peak - eq;
          if (dd > maxDD) { maxDD = dd; maxDDPct = peak > 0 ? (dd / peak) * 100 : 0; }
          if (i > 0 && equityCurve[i - 1].equity > 0) returns.push((eq - equityCurve[i - 1].equity) / equityCurve[i - 1].equity);
        }
        const meanR = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
        const varR = returns.length > 1 ? returns.reduce((a, b) => a + (b - meanR) ** 2, 0) / (returns.length - 1) : 0;
        const sdR = Math.sqrt(varR);
        const sharpeRatio = sdR > 0 ? (meanR / sdR) * Math.sqrt(252) : 0;
        const initCap = settings.initialCapital || 10000;
        const netProfit = cash - initCap;
        const buyHoldReturnPercent = bars[0].close > 0 ? ((bars[n - 1].close - bars[0].close) / bars[0].close) * 100 : 0;
        strategyMetrics = {
          netProfit,
          netProfitPercent: (netProfit / initCap) * 100,
          grossProfit: gp,
          grossLoss: gl,
          totalTrades: trades.length,
          winningTrades: wins,
          losingTrades: trades.length - wins,
          winRate: trades.length > 0 ? (wins / trades.length) * 100 : 0,
          avgTrade: trades.length > 0 ? netProfit / trades.length : 0,
          avgTradePercent: trades.length > 0 ? trades.reduce((a, t) => a + t.pnlPercent, 0) / trades.length : 0,
          profitFactor: gl > 0 ? gp / gl : gp > 0 ? 99.9 : 0,
          maxDrawdown: maxDD,
          maxDrawdownPercent: maxDDPct,
          sharpeRatio,
          buyHoldReturnPercent,
          commissionsPaid: totalCommissions,
          equityCurve,
          trades,
        };
      }

      return { scriptId, scriptName: parsedTitle, isStrategy, plots, hlines, bgColors, markers, alerts: alertsOut, strategy: strategyMetrics };
    }
  `;
}

export async function runStrategyInWorker(
  scriptId: string,
  scriptName: string,
  code: string,
  bars: Bar[],
  settings: StrategyTesterSettings = DEFAULT_STRATEGY_SETTINGS,
  tickSize = 0.01
): Promise<PineExecutionResult> {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined') {
    return executePineScript(scriptId, scriptName, code, bars, settings, tickSize);
  }

  return new Promise<PineExecutionResult>((resolve) => {
    const blob = new Blob([createSandboxedWorkerSource()], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);

    const timer = window.setTimeout(() => {
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve({
        scriptId,
        scriptName,
        isStrategy: false,
        plots: [],
        hlines: [],
        bgColors: [],
        markers: [],
        error: 'Strategy execution timed out (1.5s sandbox limit)',
      });
    }, 1500);

    worker.onmessage = (evt) => {
      window.clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve(evt.data.result as PineExecutionResult);
    };

    worker.onerror = (err) => {
      window.clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve({
        scriptId,
        scriptName,
        isStrategy: false,
        plots: [],
        hlines: [],
        bgColors: [],
        markers: [],
        error: err.message || 'Sandboxed worker error',
      });
    };

    worker.postMessage({ scriptId, scriptName, code, bars, settings, tickSize });
  });
}

export function executePineScript(
  scriptId: string,
  scriptName: string,
  code: string,
  allBars: Bar[],
  settings: StrategyTesterSettings = DEFAULT_STRATEGY_SETTINGS,
  tickSize = 0.01
): PineExecutionResult {
  const filteredBars = allBars.filter((b) => {
    if (settings.startDate && b.time < settings.startDate) return false;
    if (settings.endDate && b.time > settings.endDate) return false;
    return true;
  });
  const bars = filteredBars.length > 0 ? filteredBars : allBars;
  const n = bars.length;
  if (n === 0) {
    return { scriptId, scriptName, isStrategy: false, plots: [], hlines: [], bgColors: [], markers: [] };
  }

  let overlay = true;
  let isStrategy = false;
  let parsedTitle = scriptName;
  const bodyLines: string[] = [];

  // Real Pine Script (v5/v6) goes through the bar-by-bar interpreter; the old JS-flavoured scripts keep the legacy path.
  let pineProg: PineProgram | null = null;
  if (looksLikeRealPine(code)) {
    try {
      pineProg = new PineProgram(code);
      overlay = pineProg.meta.overlay;
      isStrategy = pineProg.meta.isStrategy;
      parsedTitle = pineProg.meta.title === 'Script' ? scriptName : pineProg.meta.title;
    } catch (err) {
      return {
        scriptId,
        scriptName,
        isStrategy: false,
        plots: [],
        hlines: [],
        bgColors: [],
        markers: [],
        error: err instanceof Error ? err.message : 'Pine syntax error',
        logs: [{ level: 'error', text: err instanceof Error ? err.message : 'Pine syntax error' }],
      };
    }
  }

  for (const rawLine of pineProg ? [] : code.split('\n')) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('//@')) continue;
    const indMatch = trimmed.match(/^(indicator|strategy)\s*\((.*)\)\s*;?$/);
    if (indMatch) {
      isStrategy = indMatch[1] === 'strategy';
      const argsStr = indMatch[2];
      const titleMatch = argsStr.match(/["']([^"']+)["']/);
      if (titleMatch) parsedTitle = titleMatch[1];
      if (/overlay\s*=\s*false/.test(argsStr)) overlay = false;
      if (/overlay\s*=\s*true/.test(argsStr)) overlay = true;
      continue;
    }
    bodyLines.push(rawLine);
  }

  const pane: 'main' | 'sub' = overlay ? 'main' : 'sub';
  const jsLines = bodyLines.map((line) => {
    const t = line.trim();
    if (!t || t.startsWith('//')) return line;
    if (/^[a-zA-Z_$][a-zA-Z0-9_$]*\s*=\s*[^=]/.test(t) && !/^(let|const|var)\s/.test(t)) {
      return `var ${t}`;
    }
    return line;
  });

  const open = bars.map((b) => b.open);
  const high = bars.map((b) => b.high);
  const low = bars.map((b) => b.low);
  const close = bars.map((b) => b.close);
  const volume = bars.map((b) => b.volume);
  const hl2 = bars.map((b) => (b.high + b.low) / 2);
  const hlc3 = bars.map((b) => (b.high + b.low + b.close) / 3);
  const ohlc4 = bars.map((b) => (b.open + b.high + b.low + b.close) / 4);

  const plots: PinePlotOutput[] = [];
  const hlines: PineHLineOutput[] = [];
  const bgColors: (string | null)[] = new Array(n).fill(null);
  const markers: { time: number; price: number; side: 'buy' | 'sell'; text: string }[] = [];
  const alertsOut: { time: number; message: string }[] = [];

  type OpenPos = { id: string; side: 'long' | 'short'; entryTime: number; entryPrice: number; qty: number; entryFee: number; comment?: string };
  const initialCapital = settings.initialCapital || 10000;
  let cash = initialCapital;
  let totalCommissions = 0;
  const posState: { current: OpenPos | null } = { current: null };
  const pendingState: { current: { kind: 'entry' | 'close'; id: string; direction?: 'long' | 'short'; comment?: string } | null } = { current: null };
  const exitState: { current: { stop?: number; limit?: number } | null } = { current: null };
  const trades: StrategyTrade[] = [];
  const equityCurve: { time: number; equity: number }[] = [];

  let currentBarIndex = 0;
  const memo = new Map<string, any>();
  let callSeq = 0;
  const memoize = <T,>(tag: string, fn: () => T): T => {
    const key = `${tag}_${callSeq++}`;
    if (!memo.has(key)) memo.set(key, fn());
    return memo.get(key) as T;
  };

  const calcCommission = (price: number, qty: number) => {
    if (settings.commissionType === 'fixed') return settings.commissionValue;
    if (settings.commissionType === 'per_unit') return settings.commissionValue * qty;
    return (price * qty * settings.commissionValue) / 100;
  };
  const slipAmount = (settings.slippageTicks || 0) * tickSize;

  const closeOpenPos = (bar: Bar, rawExitPrice: number, exitComment?: string) => {
    const cur = posState.current;
    if (!cur) return;
    const exitPrice = cur.side === 'long' ? rawExitPrice - slipAmount : rawExitPrice + slipAmount;
    const rawPnl =
      cur.side === 'long' ? (exitPrice - cur.entryPrice) * cur.qty : (cur.entryPrice - exitPrice) * cur.qty;
    const exitFee = calcCommission(exitPrice, cur.qty);
    totalCommissions += exitFee;
    const netTradePnl = rawPnl - exitFee;
    const cost = cur.entryPrice * cur.qty;
    cash += netTradePnl;
    trades.push({
      id: `${cur.id}_${trades.length + 1}`,
      side: cur.side,
      entryTime: cur.entryTime,
      entryPrice: cur.entryPrice,
      exitTime: bar.time,
      exitPrice,
      qty: cur.qty,
      pnl: netTradePnl,
      pnlPercent: cost > 0 ? (netTradePnl / cost) * 100 * (settings.leverage || 1) : 0,
      commission: cur.entryFee + exitFee,
      entryComment: cur.comment,
      exitComment,
    });
    markers.push({
      time: bar.time,
      price: exitPrice,
      side: cur.side === 'long' ? 'sell' : 'buy',
      text: exitComment || 'Close',
    });
    posState.current = null;
    exitState.current = null;
  };

  const openPosAt = (bar: Bar, rawPrice: number, act: { id: string; direction: 'long' | 'short'; comment?: string }) => {
    if (posState.current && posState.current.side === act.direction) return;
    if (posState.current && posState.current.side !== act.direction) {
      closeOpenPos(bar, rawPrice, 'Reverse');
    }
    const entryPrice = act.direction === 'long' ? rawPrice + slipAmount : rawPrice - slipAmount;
    let allocCash =
      settings.orderSizeType === 'cash'
        ? settings.orderSizeValue
        : settings.orderSizeType === 'qty'
        ? settings.orderSizeValue * entryPrice
        : cash * (settings.orderSizeValue / 100);
    allocCash = Math.max(10, allocCash) * (settings.leverage || 1);
    const qty = settings.orderSizeType === 'qty' ? settings.orderSizeValue : entryPrice > 0 ? allocCash / entryPrice : 0;
    const entryFee = calcCommission(entryPrice, qty);
    cash -= entryFee;
    totalCommissions += entryFee;
    posState.current = {
      id: act.id,
      side: act.direction,
      entryTime: bar.time,
      entryPrice,
      qty,
      entryFee,
      comment: act.comment,
    };
    markers.push({
      time: bar.time,
      price: entryPrice,
      side: act.direction === 'long' ? 'buy' : 'sell',
      text: act.comment || (act.direction === 'long' ? 'Buy' : 'Sell'),
    });
  };

  const input = {
    number: (_name: string, defVal: number) => Number(defVal) || 0,
    source: (defSrc: string) => {
      if (defSrc === 'open') return open;
      if (defSrc === 'high') return high;
      if (defSrc === 'low') return low;
      if (defSrc === 'hl2') return hl2;
      if (defSrc === 'hlc3') return hlc3;
      if (defSrc === 'ohlc4') return ohlc4;
      return close;
    },
  };

  const runtimeTa = {
    sma: (src: SeriesNum | number, len: number) => memoize(`sma_${len}`, () => calcSMA(toArr(src, n), Math.max(1, Math.round(len)))),
    ema: (src: SeriesNum | number, len: number) => memoize(`ema_${len}`, () => calcEMA(toArr(src, n), Math.max(1, Math.round(len)))),
    rsi: (src: SeriesNum | number, len: number) => memoize(`rsi_${len}`, () => calcRSI(toArr(src, n), Math.max(2, Math.round(len)))),
    atr: (len: number) => memoize(`atr_${len}`, () => calcATR(bars, Math.max(2, Math.round(len)))),
    bb: (src: SeriesNum | number, len: number, mult = 2) => memoize(`bb_${len}_${mult}`, () => calcBollinger(toArr(src, n), len, mult)),
    macd: (src: SeriesNum | number, f = 12, s = 26, g = 9) => memoize(`macd_${f}_${s}_${g}`, () => calcMACD(toArr(src, n), f, s, g)),
    crossover: (a: SeriesNum | number, b: SeriesNum | number): boolean => {
      const arr = memoize('xo', () => {
        const aa = toArr(a, n), bb = toArr(b, n);
        return aa.map((v, i) => i > 0 && aa[i - 1] !== null && bb[i - 1] !== null && v !== null && bb[i] !== null && aa[i - 1]! <= bb[i - 1]! && v > bb[i]!);
      });
      return Boolean(arr[currentBarIndex]);
    },
    crossunder: (a: SeriesNum | number, b: SeriesNum | number): boolean => {
      const arr = memoize('xu', () => {
        const aa = toArr(a, n), bb = toArr(b, n);
        return aa.map((v, i) => i > 0 && aa[i - 1] !== null && bb[i - 1] !== null && v !== null && bb[i] !== null && aa[i - 1]! >= bb[i - 1]! && v < bb[i]!);
      });
      return Boolean(arr[currentBarIndex]);
    },
  };

  const plot = (series: SeriesNum, title = 'Plot', color = '#2962FF', lineWidth = 2, style: 'line' | 'histogram' | 'circles' = 'line') => {
    if (currentBarIndex === 0) plots.push({ name: title, color, lineWidth, pane, values: series, style });
  };
  const marker = (cond: boolean, text = 'Signal', side: 'buy' | 'sell' = 'buy') => {
    if (cond) markers.push({ time: bars[currentBarIndex].time, price: bars[currentBarIndex].close, side, text });
  };
  const alertFn = (msg: string) => {
    alertsOut.push({ time: bars[currentBarIndex].time, message: String(msg) });
  };
  const hline = (price: number, title = 'Level', color = '#64748B') => {
    if (currentBarIndex === 0) hlines.push({ price, title, color, pane });
  };
  const bgcolor = (color: string | null) => {
    if (color) bgColors[currentBarIndex] = color;
  };

  const strategy = {
    entry: (id: string, direction: 'long' | 'short', comment?: string) => {
      isStrategy = true;
      if (settings.decideOnBarClose) {
        pendingState.current = { kind: 'entry', id, direction, comment };
      } else {
        openPosAt(bars[currentBarIndex], bars[currentBarIndex].close, { id, direction, comment });
      }
    },
    close: (id: string, comment?: string) => {
      isStrategy = true;
      if (!posState.current || (id && posState.current.id !== id)) return;
      if (settings.decideOnBarClose) {
        pendingState.current = { kind: 'close', id, comment: comment || 'Exit' };
      } else {
        closeOpenPos(bars[currentBarIndex], bars[currentBarIndex].close, comment || 'Exit');
      }
    },
    exit: (id: string, opts?: { stop?: number; limit?: number }) => {
      isStrategy = true;
      if (!posState.current || (id && posState.current.id !== id)) return;
      exitState.current = { stop: opts?.stop, limit: opts?.limit };
    },
  };

  let pineRunner: PineRunner | null = null;
  try {
    let compiled: (...a: any[]) => void;
    if (pineProg) {
      pineRunner = new PineRunner(pineProg, bars, {
        strategy: {
          entry: (id, dir, comment) => strategy.entry(id, dir, comment),
          close: (id, comment) => strategy.close(id, comment),
          exit: (id, opts) => strategy.exit(id, opts),
          position: () => {
            const cur = posState.current;
            return cur ? { size: cur.side === 'long' ? cur.qty : -cur.qty, avgPrice: cur.entryPrice } : { size: 0, avgPrice: 0 };
          },
        },
        marker: (time, price, side, text) => markers.push({ time, price, side, text }),
        alert: (time, message) => alertsOut.push({ time, message }),
        bgcolor: (idx, color) => {
          bgColors[idx] = color;
        },
      });
      const runner = pineRunner;
      compiled = () => runner.runBar(currentBarIndex);
    } else {
      compiled = new Function(
      'open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4',
      'ta', 'input', 'plot', 'marker', 'alert', 'hline', 'bgcolor', 'strategy', 'bar_index',
      `"use strict";\n${jsLines.join('\n')}`
      ) as (...a: any[]) => void;
    }

    const startTime = performance.now();
    for (let i = 0; i < n; i++) {
      if (i % 200 === 0 && performance.now() - startTime > 1200) {
        throw new Error('Script execution exceeded 1.2s safety budget');
      }
      const bar = bars[i];
      const pending = pendingState.current;
      if (pending) {
        if (pending.kind === 'entry' && pending.direction) {
          openPosAt(bar, bar.open, { id: pending.id, direction: pending.direction, comment: pending.comment });
        } else if (pending.kind === 'close') {
          closeOpenPos(bar, bar.open, pending.comment);
        }
        pendingState.current = null;
      }

      const activeExit = exitState.current;
      if (posState.current && activeExit) {
        const beyondPad = settings.limitFillMode === 'beyond' ? tickSize : 0;
        if (posState.current.side === 'long') {
          if (activeExit.stop !== undefined && bar.low <= activeExit.stop) {
            closeOpenPos(bar, Math.min(bar.open, activeExit.stop), 'Stop');
          } else if (activeExit.limit !== undefined && bar.high >= activeExit.limit + beyondPad) {
            closeOpenPos(bar, Math.max(bar.open, activeExit.limit), 'Target');
          }
        } else {
          if (activeExit.stop !== undefined && bar.high >= activeExit.stop) {
            closeOpenPos(bar, Math.max(bar.open, activeExit.stop), 'Stop');
          } else if (activeExit.limit !== undefined && bar.low <= activeExit.limit - beyondPad) {
            closeOpenPos(bar, Math.min(bar.open, activeExit.limit), 'Target');
          }
        }
      }

      currentBarIndex = i;
      callSeq = 0;
      if (!settings.decideOnBarClose || bar.closed || i < n - 1) {
        compiled(open, high, low, close, volume, hl2, hlc3, ohlc4, runtimeTa, input, plot, marker, alertFn, hline, bgcolor, strategy, i);
      }

      let unrealized = 0;
      const activePos = posState.current;
      if (activePos) {
        unrealized =
          activePos.side === 'long'
            ? (bar.close - activePos.entryPrice) * activePos.qty
            : (activePos.entryPrice - bar.close) * activePos.qty;
      }
      equityCurve.push({ time: bar.time, equity: cash + unrealized });
    }

    if (pineRunner) {
      for (const p of pineRunner.plots.values()) plots.push({ name: p.name, color: p.color, lineWidth: p.lineWidth, pane, values: p.values, style: p.style });
      for (const h of pineRunner.hlines) hlines.push({ price: h.price, title: h.title, color: h.color, pane });
    }
    if (posState.current) {
      closeOpenPos(bars[n - 1], bars[n - 1].close, 'End of Data');
    }
  } catch (err) {
    return {
      scriptId,
      scriptName: parsedTitle,
      isStrategy,
      plots,
      hlines,
      bgColors,
      markers,
      error: err instanceof Error ? err.message : 'Script syntax/runtime error',
      logs: [...(pineRunner ? pineRunner.logs : []), { level: 'error', text: err instanceof Error ? err.message : 'Script syntax/runtime error' }],
    };
  }

  let strategyMetrics: StrategyMetrics | undefined;
  if (isStrategy) {
    let grossProfit = 0;
    let grossLoss = 0;
    let wins = 0;
    for (const t of trades) {
      if (t.pnl >= 0) {
        grossProfit += t.pnl;
        wins++;
      } else {
        grossLoss += Math.abs(t.pnl);
      }
    }
    let peak = initialCapital;
    let maxDD = 0;
    let maxDDPct = 0;
    const returns: number[] = [];
    for (let i = 0; i < equityCurve.length; i++) {
      const eq = equityCurve[i].equity;
      if (eq > peak) peak = eq;
      const dd = peak - eq;
      if (dd > maxDD) {
        maxDD = dd;
        maxDDPct = peak > 0 ? (dd / peak) * 100 : 0;
      }
      if (i > 0 && equityCurve[i - 1].equity > 0) {
        returns.push((eq - equityCurve[i - 1].equity) / equityCurve[i - 1].equity);
      }
    }
    const meanR = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
    const varR = returns.length > 1 ? returns.reduce((a, b) => a + (b - meanR) ** 2, 0) / (returns.length - 1) : 0;
    const sdR = Math.sqrt(varR);
    const sharpeRatio = sdR > 0 ? (meanR / sdR) * Math.sqrt(252) : 0;
    const netProfit = cash - initialCapital;
    const buyHoldReturnPercent = bars[0].close > 0 ? ((bars[n - 1].close - bars[0].close) / bars[0].close) * 100 : 0;
    strategyMetrics = {
      netProfit,
      netProfitPercent: (netProfit / initialCapital) * 100,
      grossProfit,
      grossLoss,
      totalTrades: trades.length,
      winningTrades: wins,
      losingTrades: trades.length - wins,
      winRate: trades.length > 0 ? (wins / trades.length) * 100 : 0,
      avgTrade: trades.length > 0 ? netProfit / trades.length : 0,
      avgTradePercent: trades.length > 0 ? trades.reduce((a, t) => a + t.pnlPercent, 0) / trades.length : 0,
      profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99.9 : 0,
      maxDrawdown: maxDD,
      maxDrawdownPercent: maxDDPct,
      sharpeRatio,
      buyHoldReturnPercent,
      commissionsPaid: totalCommissions,
      equityCurve,
      trades,
    };
  }

  return {
    scriptId,
    scriptName: parsedTitle,
    isStrategy,
    plots,
    hlines,
    bgColors,
    markers,
    alerts: alertsOut,
    strategy: strategyMetrics,
    logs: pineRunner ? pineRunner.logs : [],
  };
}

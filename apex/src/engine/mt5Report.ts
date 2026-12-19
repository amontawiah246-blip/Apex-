/**
 * MetaTrader 5 Strategy Tester style report, computed from a finished Pine strategy run.
 * Balance moves only when a trade closes; equity also follows the open positions bar by bar
 * (floating profit), exactly the two curves the MT5 "Graph" tab draws.
 */
import type { Bar, StrategyMetrics, StrategyTrade } from '../types/trading';

export interface Mt5Deal {
  n: number;
  side: 'buy' | 'sell';
  volume: number;
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  commission: number;
  profit: number;
  balance: number;
  comment: string;
  /** true for a position still open on the last candle. */
  open?: boolean;
}

export interface Mt5Drawdown { absolute: number; maximal: number; maximalPct: number; relativePct: number; relative: number }

export interface Mt5Report {
  deposit: number;
  bars: number;
  from: number;
  to: number;
  netProfit: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number;
  expectedPayoff: number;
  recoveryFactor: number;
  sharpe: number;
  /** Linear-regression correlation of the balance curve (1 = perfectly steady growth). */
  lrCorrelation: number;
  balanceDD: Mt5Drawdown;
  equityDD: Mt5Drawdown;
  totalTrades: number;
  shortTrades: number; shortWonPct: number;
  longTrades: number; longWonPct: number;
  profitTrades: number; profitTradesPct: number;
  lossTrades: number; lossTradesPct: number;
  largestProfit: number; largestLoss: number;
  avgProfit: number; avgLoss: number;
  maxConsecWins: number; maxConsecWinsMoney: number;
  maxConsecLosses: number; maxConsecLossesMoney: number;
  maxConsecProfit: number; maxConsecProfitCount: number;
  maxConsecLoss: number; maxConsecLossCount: number;
  avgConsecWins: number; avgConsecLosses: number;
  commissions: number;
  buyHoldPct: number;
  /** One point per candle. */
  curve: { time: number; balance: number; equity: number }[];
  deals: Mt5Deal[];
  openPositions: number;
}

const fin = (n: number, big = 0) => (Number.isFinite(n) ? n : big);

function drawdown(values: number[], start: number): Mt5Drawdown {
  // MT5: maximal = biggest drop in money (and its % of that peak); relative = biggest drop in % (and its money).
  let peak = start, minV = start, maxMoney = 0, maxMoneyPct = 0, relPct = 0, relMoney = 0;
  for (const v of values) {
    peak = Math.max(peak, v);
    minV = Math.min(minV, v);
    const dd = peak - v;
    const pct = peak > 0 ? (dd / peak) * 100 : 0;
    if (dd > maxMoney) { maxMoney = dd; maxMoneyPct = pct; }
    if (pct > relPct) { relPct = pct; relMoney = dd; }
  }
  return { absolute: Math.max(0, start - minV), maximal: maxMoney, maximalPct: maxMoneyPct, relativePct: relPct, relative: relMoney };
}

function streaks(profits: number[]) {
  let wins = 0, losses = 0, winMoney = 0, lossMoney = 0;
  let bestWinCount = 0, bestWinCountMoney = 0, bestLossCount = 0, bestLossCountMoney = 0;
  let bestWinMoney = 0, bestWinMoneyCount = 0, worstLossMoney = 0, worstLossMoneyCount = 0;
  const winRuns: number[] = [], lossRuns: number[] = [];
  const closeWin = () => {
    if (!wins) return;
    winRuns.push(wins);
    if (wins > bestWinCount) { bestWinCount = wins; bestWinCountMoney = winMoney; }
    if (winMoney > bestWinMoney) { bestWinMoney = winMoney; bestWinMoneyCount = wins; }
    wins = 0; winMoney = 0;
  };
  const closeLoss = () => {
    if (!losses) return;
    lossRuns.push(losses);
    if (losses > bestLossCount) { bestLossCount = losses; bestLossCountMoney = lossMoney; }
    if (lossMoney < worstLossMoney) { worstLossMoney = lossMoney; worstLossMoneyCount = losses; }
    losses = 0; lossMoney = 0;
  };
  for (const p of profits) {
    if (p >= 0) { closeLoss(); wins++; winMoney += p; } else { closeWin(); losses++; lossMoney += p; }
  }
  closeWin(); closeLoss();
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  return {
    bestWinCount, bestWinCountMoney, bestLossCount, bestLossCountMoney,
    bestWinMoney, bestWinMoneyCount, worstLossMoney, worstLossMoneyCount,
    avgWins: avg(winRuns), avgLosses: avg(lossRuns),
  };
}

function lrCorrelation(y: number[]): number {
  const n = y.length;
  if (n < 3) return 0;
  const mx = (n - 1) / 2;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (i - mx) * (y[i] - my); sxx += (i - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

/** Balance and equity for every candle. Open positions (closed later, or still open) float with the close price. */
export function equityPerBar(bars: Bar[], closed: StrategyTrade[], open: StrategyTrade[], deposit: number) {
  const byEntry = [...closed.map((t) => ({ t, open: false })), ...open.map((t) => ({ t, open: true }))].sort((a, b) => a.t.entryTime - b.t.entryTime);
  const exits = [...closed].sort((a, b) => a.exitTime - b.exitTime);
  const live: { t: StrategyTrade; open: boolean }[] = [];
  let ei = 0, xi = 0, balance = deposit;
  const curve: { time: number; balance: number; equity: number }[] = [];
  for (const b of bars) {
    while (ei < byEntry.length && byEntry[ei].t.entryTime <= b.time) live.push(byEntry[ei++]);
    // a trade that exited on this very candle is realised at its exit price
    while (xi < exits.length && exits[xi].exitTime <= b.time) balance += exits[xi++].pnl;
    let floating = 0;
    for (let k = live.length - 1; k >= 0; k--) {
      const { t, open: isOpen } = live[k];
      if (!isOpen && t.exitTime <= b.time) { live.splice(k, 1); continue; }
      floating += (b.close - t.entryPrice) * t.qty * (t.side === 'long' ? 1 : -1);
    }
    curve.push({ time: b.time, balance, equity: balance + floating });
  }
  return curve;
}

export function buildMt5Report(m: StrategyMetrics, bars: Bar[], deposit: number): Mt5Report {
  const trades = m.trades;
  const open = m.openTrades ?? [];
  const curve = equityPerBar(bars, trades, open, deposit);

  let bal = deposit;
  const deals: Mt5Deal[] = trades.map((t, i) => {
    bal += t.pnl;
    return {
      n: i + 1, side: t.side === 'long' ? 'buy' : 'sell', volume: t.qty, entryTime: t.entryTime, entryPrice: t.entryPrice,
      exitTime: t.exitTime, exitPrice: t.exitPrice, commission: t.commission ?? 0, profit: t.pnl, balance: bal,
      comment: [t.entryComment, t.exitComment].filter(Boolean).join(' → '),
    };
  });
  const lastBar = bars[bars.length - 1];
  open.forEach((t, i) => {
    const floating = lastBar ? (lastBar.close - t.entryPrice) * t.qty * (t.side === 'long' ? 1 : -1) : 0;
    deals.push({
      n: deals.length + 1, side: t.side === 'long' ? 'buy' : 'sell', volume: t.qty, entryTime: t.entryTime, entryPrice: t.entryPrice,
      exitTime: lastBar?.time ?? 0, exitPrice: lastBar?.close ?? 0, commission: t.commission ?? 0, profit: floating, balance: bal + floating,
      comment: `open position${t.entryComment ? ' · ' + t.entryComment : ''}`, open: true,
    });
    void i;
  });

  const profits = trades.map((t) => t.pnl);
  const wins = trades.filter((t) => t.pnl >= 0), losses = trades.filter((t) => t.pnl < 0);
  const gp = wins.reduce((a, t) => a + t.pnl, 0), gl = losses.reduce((a, t) => a + t.pnl, 0);
  const net = gp + gl;
  const longs = trades.filter((t) => t.side === 'long'), shorts = trades.filter((t) => t.side === 'short');
  const pct = (a: number, b: number) => (b ? (a / b) * 100 : 0);
  const st = streaks(profits);
  const balanceDD = drawdown(curve.map((c) => c.balance), deposit);
  const equityDD = drawdown(curve.map((c) => c.equity), deposit);
  const n = trades.length;
  const first = bars[0]?.close, last = lastBar?.close;
  return {
    deposit, bars: bars.length, from: bars[0]?.time ?? 0, to: lastBar?.time ?? 0,
    netProfit: net, grossProfit: gp, grossLoss: gl,
    profitFactor: gl < 0 ? gp / -gl : gp > 0 ? 999 : 0,
    expectedPayoff: n ? net / n : 0,
    recoveryFactor: equityDD.maximal ? net / equityDD.maximal : 0,
    sharpe: fin(m.sharpeRatio),
    lrCorrelation: lrCorrelation(curve.map((c) => c.balance)),
    balanceDD, equityDD,
    totalTrades: n,
    shortTrades: shorts.length, shortWonPct: pct(shorts.filter((t) => t.pnl >= 0).length, shorts.length),
    longTrades: longs.length, longWonPct: pct(longs.filter((t) => t.pnl >= 0).length, longs.length),
    profitTrades: wins.length, profitTradesPct: pct(wins.length, n),
    lossTrades: losses.length, lossTradesPct: pct(losses.length, n),
    largestProfit: wins.length ? Math.max(...wins.map((t) => t.pnl)) : 0,
    largestLoss: losses.length ? Math.min(...losses.map((t) => t.pnl)) : 0,
    avgProfit: wins.length ? gp / wins.length : 0,
    avgLoss: losses.length ? gl / losses.length : 0,
    maxConsecWins: st.bestWinCount, maxConsecWinsMoney: st.bestWinCountMoney,
    maxConsecLosses: st.bestLossCount, maxConsecLossesMoney: st.bestLossCountMoney,
    maxConsecProfit: st.bestWinMoney, maxConsecProfitCount: st.bestWinMoneyCount,
    maxConsecLoss: st.worstLossMoney, maxConsecLossCount: st.worstLossMoneyCount,
    avgConsecWins: st.avgWins, avgConsecLosses: st.avgLosses,
    commissions: m.commissionsPaid,
    buyHoldPct: first && last ? ((last - first) / first) * 100 : 0,
    curve, deals, openPositions: open.length,
  };
}

/* ------------------------------------------------------------------ optimisation (MT5 "Optimization") */

export type OptimizeCriterion = 'netProfit' | 'profitFactor' | 'recoveryFactor' | 'sharpe' | 'lowDrawdown';

export const CRITERIA: { id: OptimizeCriterion; label: string }[] = [
  { id: 'netProfit', label: 'Net profit' },
  { id: 'profitFactor', label: 'Profit factor' },
  { id: 'recoveryFactor', label: 'Recovery factor' },
  { id: 'sharpe', label: 'Sharpe ratio' },
  { id: 'lowDrawdown', label: 'Lowest drawdown' },
];

export function scoreOf(r: Mt5Report, c: OptimizeCriterion): number {
  switch (c) {
    case 'netProfit': return r.netProfit;
    case 'profitFactor': return r.totalTrades ? r.profitFactor : -1;
    case 'recoveryFactor': return r.recoveryFactor;
    case 'sharpe': return r.sharpe;
    case 'lowDrawdown': return r.totalTrades ? -r.equityDD.maximalPct : -1e9;
  }
}

/** Values from `from` to `to` in `step` steps (inclusive), capped so a typo cannot freeze the app. */
export function rangeValues(from: number, to: number, step: number, cap = 40): number[] {
  if (!(step > 0) || to < from) return [from];
  const out: number[] = [];
  for (let i = 0; i < cap; i++) {
    const v = from + step * i;
    if (v > to + step * 1e-9) break;
    out.push(Number(v.toFixed(10)));
  }
  return out;
}

/** Every combination of the given parameter lists (cartesian product), at most `max` of them. */
export function combinations(params: { key: string; values: number[] }[], max = 200): Record<string, number>[] {
  let acc: Record<string, number>[] = [{}];
  for (const p of params) {
    const next: Record<string, number>[] = [];
    for (const a of acc) for (const v of p.values) next.push({ ...a, [p.key]: v });
    acc = next;
  }
  return acc.slice(0, max);
}

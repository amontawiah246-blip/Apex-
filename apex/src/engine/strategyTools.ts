/**
 * Strategy backtester helpers: the AI's instructions, test-settings written into the script,
 * plain-text results for the AI, and the thinned copy saved to Explore.
 */
import type {
  PineExecutionResult, StrategyMetrics, StrategyReportEntry, StrategyReportExtra, StrategyTesterSettings, StrategyTrade,
} from '../types/trading';

export const BACKTEST_SYSTEM_PROMPT = `You are the Strategy Backtesting assistant built into ApexChart, a TradingView-style charting app.
You turn a trader's strategy idea into a Pine Script v6 strategy, the app runs it with a PineTS-based engine on the market data the trader DOWNLOADED or imported (the market, timeframe and period are picked in the app: see TEST DATA below). The chart is never used for a backtest, and you read the results back honestly.

How to work:
- The trader may describe the strategy in words, or attach screenshots, video frames, PDFs or code. First write "My reading of the rules" as 3-6 short bullets (entry, exit, stop, target, direction, filters). If something is unclear, state the assumption you made instead of asking a long list of questions.
- Then reply with ONE complete script inside a single \`\`\`pine fenced block (always the whole script), starting with //@version=6 and strategy(...).
- Always declare the test settings inside strategy(...): initial_capital, default_qty_type, default_qty_value, commission_type, commission_value, slippage, pyramiding=0 (unless asked for more). Use the TEST SETTINGS you are given.
- Put every tunable number in an input.* with a clear title so the trader can change it.
- Add a stop loss and a take profit with strategy.exit unless the trader says the strategy has none. Label entries and exits with comment= so the trade list is readable.
- No lookahead and no future data: never use barmerge.lookahead_on, never reference bars that have not closed. Signals use closed bars.
- Supported: ta.*, math.*, input.*, color.*, plot, plotshape, strategy.entry/exit/close/close_all, strategy.* position info, user functions, var/varip, loops, arrays. Avoid unsupported built-ins.
- Multi-timeframe works like MetaTrader 5. request.security(syminfo.tickerid, "D", expr), request.security(syminfo.tickerid, "240", ta.rsi(close, 14)) and request.security("EURUSD", "60", close) read REAL candles built from the downloaded data, on any timeframe the stored candles can build and for any market listed in TEST DATA. Use the default lookahead (off) so the higher timeframe only shows candles that have closed. Never ask for a market or a timeframe finer than the stored candles that TEST DATA does not list: the run would stop with an error.
- Plot the indicators the strategy uses (overlay=true when they sit on price) so the trader can see the logic on the chart.

Reading results (the app sends them after every run):
- Report what the numbers say in under 120 words: net profit, win rate, profit factor, max drawdown, trade count, and how it compares with buy and hold.
- Be honest. Fewer than 30 trades is a small sample. A very high profit factor on few trades usually means luck or overfitting. A big drawdown or fees eating the profit matters more than the headline profit.
- Never promise future performance. Do not tune parameters just to make the result look better unless the trader asks you to. Offer at most two concrete improvements.
- If the engine reports zero trades or an error, fix the script and return the full corrected version.
- Every result message states the candle count and date range that were tested; quote it. Never tell the trader to load candles on the chart or say you cannot run a backtest: the app runs it and sends you the numbers. If the tested range is shorter than the trader asked for, say that the downloaded history is shorter and point them to Menu > Historical Data (they can pick any market there and download it). If the app says no data is downloaded, do not change the script: tell the trader to download the market first.`;

/** The instruction used when a backtest is saved to Explore. The reply is parsed by parseStrategyBrief (views/StrategyReport.tsx). */
export const STRATEGY_BRIEF_SYSTEM = `You write the professional write-up of a trader's strategy report in an app called ApexChart. Plain text only: no markdown symbols, no asterisks, no code. Base every statement on the Pine source and the backtest numbers; never invent rules or results. Be honest about weaknesses. Use short, plain sentences a beginner can follow.`;

export const strategyBriefPrompt = (name: string, code: string, results: string) =>
  `Strategy "${name}".\n\nPine source:\n${code}\n\nBacktest result:\n${results}\n\nWrite EXACTLY these labelled lines, in this order, each label at the start of its line. Leave a label out only if the script truly has no such rule (for example Filters).\nType: <2-3 words, e.g. Trend following, Mean reversion, Breakout, Momentum>\nIdea: <2 sentences: what market behaviour the strategy tries to profit from and why it could work>\nEntry long: <exact rule, with the real indicator settings from the script>\nEntry short: <exact rule, or "Not used">\nExit: <exact exit rule, including any trailing or signal exit>\nStop loss: <how the stop is placed, with numbers>\nTake profit: <how the target is placed, with numbers>\nPosition size: <order size and capital the test used>\nFilters: <extra conditions such as trend, volume or time filters, or "None">\nBest for: <markets, timeframes and market conditions where it fits>\nSummary: <3 sentences with the key numbers and how it compares with buy and hold>\nStrengths:\n- <point>\n- <point>\nWatch out:\n- <sample size, drawdown, fees, overfitting, market conditions>\n- <point>`;

const fmt = (n: number | null | undefined, d = 4) => (n == null || !isFinite(n) ? 'na' : Number(n.toPrecision(d)).toString());

/* ------------------------------------------------------------------ test settings -> script */

function matchingParen(src: string, open: number): number {
  let depth = 0;
  let q: string | null = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(' ) depth++;
    else if (c === ')') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

function splitArgs(body: string): string[] {
  const out: string[] = [];
  let depth = 0, q: string | null = null, cur = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (q) { cur += c; if (c === '\\') cur += body[++i] ?? ''; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    if (c === ')' || c === ']' || c === '}') depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map((a) => a.trim()).filter(Boolean);
}

const QTY_TYPE: Record<StrategyTesterSettings['orderSizeType'], string> = {
  cash: 'strategy.cash', qty: 'strategy.fixed', percent_equity: 'strategy.percent_of_equity',
};
const COMM_TYPE: Record<StrategyTesterSettings['commissionType'], string> = {
  percent: 'strategy.commission.percent', fixed: 'strategy.commission.cash_per_order', per_unit: 'strategy.commission.cash_per_contract',
};

/** Writes the test settings into the script's strategy(...) declaration. Returns the code unchanged if there is none. */
export function applyStrategySettings(code: string, s: StrategyTesterSettings): string {
  const m = /(^|[^.\w])strategy\s*\(/.exec(code);
  if (!m) return code;
  const open = m.index + m[0].length - 1;
  const close = matchingParen(code, open);
  if (close < 0) return code;
  const body = code.slice(open + 1, close);
  const args = splitArgs(body);
  const wanted: [string, string][] = [
    ['initial_capital', String(s.initialCapital)],
    ['default_qty_type', QTY_TYPE[s.orderSizeType]],
    ['default_qty_value', String(s.orderSizeValue)],
    ['commission_type', COMM_TYPE[s.commissionType]],
    ['commission_value', String(s.commissionValue)],
    ['slippage', String(Math.max(0, Math.round(s.slippageTicks)))],
  ];
  for (const [key, value] of wanted) {
    const re = new RegExp(`^${key}\\s*=`);
    const i = args.findIndex((a) => re.test(a));
    if (i >= 0) args[i] = `${key}=${value}`; else args.push(`${key}=${value}`);
  }
  // Pine wants wrapped lines indented by a number of spaces that is NOT a multiple of 4.
  const joined = args.join(', ').length > 90 || body.includes('\n') ? args.join(',\n     ') : args.join(', ');
  return code.slice(0, open + 1) + joined + code.slice(close);
}

/** Test settings the script declares right now (only what can be read as a plain number or constant). */
export function readDeclaredSettings(code: string): Partial<StrategyTesterSettings> {
  const m = /(^|[^.\w])strategy\s*\(/.exec(code);
  if (!m) return {};
  const open = m.index + m[0].length - 1;
  const close = matchingParen(code, open);
  if (close < 0) return {};
  const args = splitArgs(code.slice(open + 1, close));
  const get = (k: string) => args.find((a) => new RegExp(`^${k}\\s*=`).test(a))?.replace(/^[^=]+=\s*/, '');
  const out: Partial<StrategyTesterSettings> = {};
  const num = (k: string) => { const v = Number(get(k)); return get(k) !== undefined && Number.isFinite(v) ? v : undefined; };
  const ic = num('initial_capital'); if (ic !== undefined) out.initialCapital = ic;
  const qv = num('default_qty_value'); if (qv !== undefined) out.orderSizeValue = qv;
  const cv = num('commission_value'); if (cv !== undefined) out.commissionValue = cv;
  const sl = num('slippage'); if (sl !== undefined) out.slippageTicks = sl;
  const qt = get('default_qty_type');
  if (qt) out.orderSizeType = /percent/.test(qt) ? 'percent_equity' : /fixed/.test(qt) ? 'qty' : 'cash';
  const ct = get('commission_type');
  if (ct) out.commissionType = /percent/.test(ct) ? 'percent' : /contract/.test(ct) ? 'per_unit' : 'fixed';
  return out;
}

/* ------------------------------------------------------------------ extra statistics */

export interface ExtraStats {
  avgWin: number; avgLoss: number; largestWin: number; largestLoss: number;
  maxWinStreak: number; maxLossStreak: number;
  longTrades: number; shortTrades: number; longNet: number; shortNet: number;
  payoff: number;
}

export function extraStats(trades: Pick<StrategyTrade, 'side' | 'pnl'>[]): ExtraStats {
  const wins = trades.filter((t) => t.pnl >= 0), losses = trades.filter((t) => t.pnl < 0);
  const sum = (a: { pnl: number }[]) => a.reduce((x, t) => x + t.pnl, 0);
  let ws = 0, ls = 0, mw = 0, ml = 0;
  for (const t of trades) {
    if (t.pnl >= 0) { ws++; ls = 0; } else { ls++; ws = 0; }
    mw = Math.max(mw, ws); ml = Math.max(ml, ls);
  }
  const longs = trades.filter((t) => t.side === 'long'), shorts = trades.filter((t) => t.side === 'short');
  const avgWin = wins.length ? sum(wins) / wins.length : 0;
  const avgLoss = losses.length ? sum(losses) / losses.length : 0;
  return {
    avgWin, avgLoss,
    largestWin: wins.length ? Math.max(...wins.map((t) => t.pnl)) : 0,
    largestLoss: losses.length ? Math.min(...losses.map((t) => t.pnl)) : 0,
    maxWinStreak: mw, maxLossStreak: ml,
    longTrades: longs.length, shortTrades: shorts.length, longNet: sum(longs), shortNet: sum(shorts),
    payoff: avgLoss ? Math.abs(avgWin / avgLoss) : 0,
  };
}

/** Statistics from the full trade list, saved with the report. */
export function reportExtra(trades: StrategyTrade[], initialCapital: number): StrategyReportExtra {
  const x = extraStats(trades);
  const wr = (a: StrategyTrade[]) => (a.length ? (a.filter((t) => t.pnl >= 0).length / a.length) * 100 : 0);
  const hold = trades.length ? trades.reduce((s, t) => s + Math.max(0, t.exitTime - t.entryTime), 0) / trades.length : 0;
  const net = trades.reduce((s, t) => s + t.pnl, 0);
  return {
    ...x,
    longWinRate: wr(trades.filter((t) => t.side === 'long')),
    shortWinRate: wr(trades.filter((t) => t.side === 'short')),
    expectancy: trades.length ? net / trades.length : 0,
    avgHoldMs: hold,
    initialCapital,
  };
}

/** Month-end returns in % from the equity curve. */
export function monthlyReturns(curve: { time: number; equity: number }[], initial: number): [number, number, number][] {
  const ends = new Map<string, { y: number; m: number; eq: number }>();
  for (const p of curve) {
    const d = new Date(p.time);
    ends.set(`${d.getUTCFullYear()}-${d.getUTCMonth()}`, { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, eq: p.equity });
  }
  let prev = initial;
  const out: [number, number, number][] = [];
  for (const e of ends.values()) {
    out.push([e.y, e.m, prev ? ((e.eq - prev) / prev) * 100 : 0]);
    prev = e.eq;
  }
  return out;
}

export function testedRange(m: StrategyMetrics | undefined, barTimes?: { first?: number; last?: number }) {
  const t = m?.trades ?? [];
  return { from: barTimes?.first ?? t[0]?.entryTime ?? 0, to: barTimes?.last ?? t[t.length - 1]?.exitTime ?? 0 };
}

/* ------------------------------------------------------------------ text for the AI */

export function describeBacktest(
  r: PineExecutionResult | null,
  ctx: { bars: number; first?: number; last?: number; symbol: string; timeframe: string },
): string {
  if (!r) return 'No result came back from the engine (the script may not be on the chart). Make sure it compiles.';
  if (r.dataMissing) return r.dataMissing;
  if (r.error) {
    const logs = (r.logs || []).filter((l) => l.level === 'error').map((l) => l.text).join('\n');
    return `COMPILE/RUNTIME ERROR: ${r.error}${logs && !r.error.includes(logs) ? `\n${logs}` : ''}`;
  }
  if (!r.isStrategy || !r.strategy) {
    return 'Compiled OK, but this is an indicator, not a strategy. Use strategy(...) with strategy.entry / strategy.exit so it can be backtested.';
  }
  const s = r.strategy;
  const x = extraStats(s.trades);
  const day = (t?: number) => (t ? new Date(t).toISOString().slice(0, 10) : '?');
  const out: string[] = [
    `BACKTEST of "${r.scriptName}" on ${ctx.symbol} ${ctx.timeframe}, ${ctx.bars} candles (${day(ctx.first)} to ${day(ctx.last)}).`,
    `- Net profit ${fmt(s.netProfit, 6)} (${fmt(s.netProfitPercent)}%) | buy and hold ${fmt(s.buyHoldReturnPercent)}%`,
    `- Trades ${s.totalTrades} (long ${x.longTrades} net ${fmt(x.longNet, 5)}, short ${x.shortTrades} net ${fmt(x.shortNet, 5)}) | win rate ${fmt(s.winRate)}%`,
    `- Profit factor ${fmt(s.profitFactor, 3)} | avg win ${fmt(x.avgWin, 5)} / avg loss ${fmt(x.avgLoss, 5)} (payoff ${fmt(x.payoff, 3)}) | avg trade ${fmt(s.avgTrade, 5)}`,
    `- Max drawdown ${fmt(s.maxDrawdown, 5)} (${fmt(s.maxDrawdownPercent)}%) | Sharpe-like ${fmt(s.sharpeRatio, 3)} | longest losing streak ${x.maxLossStreak} | commissions ${fmt(s.commissionsPaid, 5)}`,
  ];
  if (s.totalTrades === 0) out.push('- WARNING: ZERO TRADES. Check the entry conditions, the timeframe and whether strategy.entry is ever reached.');
  else if (s.totalTrades < 30) out.push(`- WARNING: only ${s.totalTrades} trades, a small sample. Do not trust these numbers much.`);
  if (s.totalTrades >= 1 && s.totalTrades < 30 && s.profitFactor > 3) out.push('- WARNING: very high profit factor on few trades, likely luck or overfitting.');
  if (s.maxDrawdownPercent > 30) out.push('- WARNING: drawdown above 30% of equity.');
  if (s.netProfit > 0 && s.netProfitPercent < s.buyHoldReturnPercent) out.push('- NOTE: it earned less than simply holding the instrument over the same candles.');
  (r.logs || []).filter((l) => l.level !== 'error').slice(0, 4).forEach((l) => out.push(`- log ${l.level}: ${l.text}`));
  return out.join('\n');
}

/* ------------------------------------------------------------------ saved copy for Explore */

const MAX_TRADES = 200;
const MAX_POINTS = 120;

export function makeReport(a: {
  id: string; scriptId: string; name: string; code: string; description: string; imageId?: string;
  symbol: string; timeframe: string; bars: number; first: number; last: number;
  result: PineExecutionResult; createdAt?: number;
}): StrategyReportEntry | null {
  const m = a.result.strategy;
  if (!m) return null;
  const { trades, equityCurve, ...head } = m;
  const safe = (n: number) => (Number.isFinite(n) ? n : n > 0 ? 999 : 0);
  const metrics = Object.fromEntries(Object.entries(head).map(([k, v]) => [k, typeof v === 'number' ? safe(v) : v])) as StrategyReportEntry['metrics'];
  const step = Math.max(1, Math.ceil(equityCurve.length / MAX_POINTS));
  const equity = equityCurve.filter((_, i) => i % step === 0 || i === equityCurve.length - 1).map((p) => [p.time, p.equity] as [number, number]);
  const tr = trades.slice(-MAX_TRADES).map((t) => [t.side === 'long' ? 1 : -1, t.entryTime, t.entryPrice, t.exitTime, t.exitPrice, t.pnl] as StrategyReportEntry['trades'][number]);
  const now = Date.now();
  const initial = readDeclaredSettings(a.code).initialCapital
    ?? ((equityCurve[0]?.equity ?? 0) - (trades[0]?.pnl ?? 0));
  return {
    id: a.id, scriptId: a.scriptId, name: a.name, code: a.code, description: a.description, imageId: a.imageId,
    symbol: a.symbol, timeframe: a.timeframe, barsTested: a.bars, from: a.first, to: a.last,
    settings: readDeclaredSettings(a.code), metrics, equity, trades: tr,
    extra: reportExtra(trades, initial), monthly: monthlyReturns(equityCurve, initial),
    createdAt: a.createdAt ?? now, updatedAt: now,
  };
}

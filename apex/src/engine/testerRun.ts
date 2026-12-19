/**
 * Strategy Tester engine (MT5 style): download history for a date range, run a strategy once,
 * or run it many times with different inputs (optimisation). No React in here.
 */
import type { Bar, PineExecutionResult, ProviderId, StrategyTesterSettings, Timeframe } from '../types/trading';
import { runPine } from './pineRun';
import { applyStrategySettings } from './strategyTools';
import { buildMt5Report, scoreOf, type Mt5Report, type OptimizeCriterion } from './mt5Report';
import type { StoredFeed } from './storedFeed';

/** 6 years of gold at 15 minutes is about 140,000 candles; the engine runs 300,000 in a few seconds. */
export const MAX_TEST_BARS = 400_000;

export interface HistoryProgress { loaded: number; oldest: number }

/** Pages backwards from `to` until `from` is covered (or the market's history ends). */
export async function downloadHistory(
  fetchPage: (end: number | undefined, limit: number) => Promise<Bar[]>,
  from: number,
  to: number,
  opts: { onProgress?: (p: HistoryProgress) => void; isCancelled?: () => boolean; maxBars?: number } = {},
): Promise<Bar[]> {
  const cap = opts.maxBars ?? MAX_TEST_BARS;
  const byTime = new Map<number, Bar>();
  let end: number | undefined = to;
  for (let guard = 0; guard < 1500; guard++) {
    if (opts.isCancelled?.()) break;
    const page = await fetchPage(end, 1000);
    if (!page.length) break;
    let added = 0;
    for (const b of page) if (!byTime.has(b.time)) { byTime.set(b.time, b); added++; }
    const oldest = Math.min(...page.map((b) => b.time));
    opts.onProgress?.({ loaded: byTime.size, oldest });
    if (!added || oldest <= from || byTime.size >= cap) break;
    end = oldest - 1;
  }
  return [...byTime.values()].filter((b) => b.time >= from && b.time <= to).sort((a, b) => a.time - b.time).slice(-cap);
}

export interface TestSetup {
  scriptId: string;
  scriptName: string;
  code: string;
  bars: Bar[];
  symbol: string;
  timeframe: Timeframe;
  settings: StrategyTesterSettings;
  inputs?: Record<string, unknown>;
  /** Stored-history provider: lets request.security() read any downloaded market and timeframe. */
  feed?: StoredFeed;
}

export interface TestOutcome {
  result: PineExecutionResult;
  report: Mt5Report | null;
  /** The script with the tester's settings written into strategy(...), as it was executed. */
  code: string;
  ms: number;
}

export async function runStrategyTest(t: TestSetup): Promise<TestOutcome> {
  const started = Date.now();
  const code = applyStrategySettings(t.code, t.settings);
  const result = await runPine(t.scriptId, t.scriptName, code, t.bars, {
    timeframe: t.timeframe, symbol: t.symbol, inputs: t.inputs, feed: t.feed,
    timeoutMs: t.feed ? 120_000 : undefined, // years of candles with several timeframes need longer than a chart refresh
  });
  const report = result.strategy && !result.error ? buildMt5Report(result.strategy, t.bars, t.settings.initialCapital) : null;
  return { result, report, code, ms: Date.now() - started };
}

export interface OptimizationPass {
  n: number;
  params: Record<string, number>;
  score: number;
  netProfit: number;
  profitFactor: number;
  trades: number;
  drawdownPct: number;
  recovery: number;
  sharpe: number;
  winRate: number;
  error?: string;
}

/** Runs every parameter combination in turn. Yields to the UI between passes and honours cancel. */
export async function runOptimization(
  base: TestSetup,
  combos: Record<string, number>[],
  criterion: OptimizeCriterion,
  hooks: { onPass?: (p: OptimizationPass, done: number, total: number) => void; isCancelled?: () => boolean } = {},
): Promise<OptimizationPass[]> {
  const passes: OptimizationPass[] = [];
  for (let i = 0; i < combos.length; i++) {
    if (hooks.isCancelled?.()) break;
    const out = await runStrategyTest({ ...base, inputs: { ...(base.inputs ?? {}), ...combos[i] } });
    const r = out.report;
    const pass: OptimizationPass = r
      ? {
          n: i + 1, params: combos[i], score: scoreOf(r, criterion), netProfit: r.netProfit, profitFactor: r.profitFactor, trades: r.totalTrades,
          drawdownPct: r.equityDD.maximalPct, recovery: r.recoveryFactor, sharpe: r.sharpe, winRate: r.profitTradesPct,
        }
      : { n: i + 1, params: combos[i], score: -Infinity, netProfit: 0, profitFactor: 0, trades: 0, drawdownPct: 0, recovery: 0, sharpe: 0, winRate: 0, error: out.result.error ?? 'No strategy result' };
    passes.push(pass);
    hooks.onPass?.(pass, i + 1, combos.length);
    await new Promise((res) => setTimeout(res, 0));
  }
  return passes.sort((a, b) => b.score - a.score);
}

export function isStrategyCode(code: string): boolean {
  return /(^|[^.\w])strategy\s*\(/.test(code);
}

/** A readable summary a person can scan, used as the Explore description for a tester run (no AI needed). */
export function describeTesterRun(name: string, r: Mt5Report, ctx: { symbol: string; timeframe: string }): string {
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const money = (n: number) => (Math.abs(n) >= 1000 ? n.toFixed(0) : n.toFixed(2));
  const lines = [
    `Type: Tested in the Strategy Tester`,
    `Idea: ${name} was tested on ${ctx.symbol} ${ctx.timeframe} from ${day(r.from)} to ${day(r.to)} (${r.bars} candles), bar by bar, like TradingView's Strategy Tester.`,
    `Position size: Started with ${money(r.deposit)}; ${r.totalTrades} trades (${r.longTrades} long, ${r.shortTrades} short).`,
    `Summary: Net profit ${money(r.netProfit)} (${((r.netProfit / r.deposit) * 100).toFixed(1)}%), profit factor ${r.profitFactor >= 999 ? 'n/a' : r.profitFactor.toFixed(2)}, ${r.profitTradesPct.toFixed(1)}% of trades won, largest equity drawdown ${r.equityDD.maximalPct.toFixed(1)}%. Holding the instrument over the same candles returned ${r.buyHoldPct.toFixed(1)}%.`,
    'Watch out:',
  ];
  if (r.totalTrades < 30) lines.push(`- Only ${r.totalTrades} trades: a small sample, do not trust these numbers much.`);
  if (r.equityDD.maximalPct > 30) lines.push(`- Equity fell ${r.equityDD.maximalPct.toFixed(0)}% from a peak at its worst.`);
  if (r.netProfit > 0 && (r.netProfit / r.deposit) * 100 < r.buyHoldPct) lines.push('- It earned less than simply holding over the same candles.');
  lines.push('- Past results do not promise future performance; the test ignores spread changes and gaps inside a candle.');
  return lines.join('\n');
}

export type { ProviderId };

/**
 * Writes tested input values into the script as the new defaults, so a saved report shows (and re-runs with)
 * the parameters that were actually tested. Returns the keys it could not find.
 */
export function bakeInputs(code: string, values: Record<string, unknown>): { code: string; missing: string[] } {
  const missing: string[] = [];
  let out = code;
  for (const [key, v] of Object.entries(values)) {
    const lit = typeof v === 'string' ? JSON.stringify(v) : String(v);
    const re = new RegExp(`^(\\s*(?:var\\s+|varip\\s+)?${key}\\s*=\\s*input(?:\\.\\w+)?\\(\\s*(?:defval\\s*=\\s*)?)("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|[^,)\\s]+)`, 'm');
    if (re.test(out)) out = out.replace(re, (_m, a) => `${a}${lit}`);
    else missing.push(key);
  }
  return { code: out, missing };
}

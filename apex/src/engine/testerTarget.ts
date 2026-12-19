/**
 * What the Strategy Tester and the AI backtester test on: one downloaded market, one timeframe, one period.
 * Both screens share it (and remember it), so the AI always tests on what the person picked, never on the chart.
 */
import { spanFor, type StoredMarket } from '../services/historyStore';
import { canBuild, tfById, tfFromMs, MT5_TFS } from '../utils/timeframes';
import type { TestTarget } from './storedFeed';

const KEY = 'apex.testerTarget.v1';
const listeners = new Set<() => void>();

function read(): TestTarget | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v.provider === 'string' && typeof v.symbol === 'string' && typeof v.tf === 'string' && v.period?.kind) return v as TestTarget;
  } catch { /* storage unavailable */ }
  return null;
}

let current: TestTarget | null = read();

export const getSavedTarget = (): TestTarget | null => current;
export function saveTarget(t: TestTarget): void {
  current = t;
  try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* storage unavailable */ }
  listeners.forEach((l) => l());
}
export function onTargetChange(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

/** The timeframe ids a market's stored candles can build. */
export const buildableTfs = (m: StoredMarket): string[] => MT5_TFS.filter((t) => spanFor(m, t)).map((t) => t.id);

/** The saved choice made valid for what is stored now: the market must exist and the timeframe must be buildable from it. */
export function resolveTarget(markets: StoredMarket[], saved: TestTarget | null): TestTarget | null {
  if (markets.length === 0) return null;
  const m = markets.find((x) => x.provider === saved?.provider && x.symbol === saved?.symbol) ?? markets[0];
  const ok = saved && m.provider === saved.provider && m.symbol === saved.symbol;
  let tf = ok ? saved!.tf : '';
  const spec = tfById(tf);
  if (!spec || !spanFor(m, spec)) {
    const base = tfFromMs(m.baseTfMs);
    tf = tfById('1h') && canBuild(m.baseTfMs, tfById('1h')!) ? '1h' : base?.id ?? buildableTfs(m)[0] ?? '1D';
  }
  return { provider: m.provider, symbol: m.symbol, tf, period: ok ? saved!.period : { kind: 'all' } };
}

/**
 * The Strategy Tester's data: ONLY the candles stored on this device (imported files and downloads).
 * The chart is never read here. Like MetaTrader 5's tester, the test picks one market, one timeframe and
 * a date range from the downloaded history, and a script can ask for any other timeframe or any other
 * downloaded market with request.security(); those candles are built from the same stored data.
 */
import type { Bar } from '../types/trading';
import { listStoredMarkets, readStoredBars, spanFor, type StoredMarket } from '../services/historyStore';
import { MT5_TFS, nextBucket, parseTf, tfById, type TfSpec } from '../utils/timeframes';
import { tvTicker } from '../utils/symbolNames';
import { MAX_TEST_BARS } from './testerRun';

const MONTH_MS = 30.44 * 86_400_000;

/* ------------------------------------------------------------------ what the person chooses */

export type PeriodChoice = { kind: 'all' } | { kind: 'last'; months: number } | { kind: 'custom'; from?: string; to?: string };

export interface TestTarget {
  provider: string;
  symbol: string;
  /** Timeframe id from MT5_TFS (1m ... 1M). */
  tf: string;
  period: PeriodChoice;
}

export class NoDataError extends Error {
  constructor(message: string) { super(message); this.name = 'NoDataError'; }
}

export const HOW_TO_GET_DATA = 'Open Menu → Historical Data, pick the market, and download it (or add a file).';

/* ------------------------------------------------------------------ symbol matching */

const norm = (s: string) => s.trim().toUpperCase().replace(/^.*:/, '').replace(/^FRX/, '').replace(/[^A-Z0-9]/g, '');

function aliases(symbol: string): string[] {
  const out = new Set<string>([norm(symbol), norm(tvTicker(symbol))]);
  for (const a of [...out]) { if (a.endsWith('USDT')) out.add(a.slice(0, -1)); }
  return [...out];
}

/** The stored market a script's ticker means ("OANDA:XAUUSD", "XAUUSD", "BINANCE:BTCUSDT", "NAS100" ...), or null. */
export function matchMarket(ticker: string, markets: StoredMarket[]): StoredMarket | null {
  const want = norm(ticker);
  if (!want) return null;
  const wants = new Set<string>([want]);
  if (want.endsWith('USD')) wants.add(`${want}T`);
  return markets.find((m) => aliases(m.symbol).some((a) => wants.has(a))) ?? null;
}

/* ------------------------------------------------------------------ the data provider PineTS reads */

interface Kline {
  openTime: number; open: number; high: number; low: number; close: number; volume: number; closeTime: number;
  quoteAssetVolume: number; numberOfTrades: number; takerBuyBaseAssetVolume: number; takerBuyQuoteAssetVolume: number; ignore: number;
}

const toKlines = (bars: Bar[], spec: TfSpec): Kline[] => bars.map((b) => ({
  openTime: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume,
  closeTime: nextBucket(b.time, spec), // the next candle's open, as PineTS's own providers do
  quoteAssetVolume: 0, numberOfTrades: 0, takerBuyBaseAssetVolume: 0, takerBuyQuoteAssetVolume: 0, ignore: 0,
}));

function decimalsOf(bars: Bar[]): number {
  let d = 0;
  const step = Math.max(1, Math.floor(bars.length / 2000));
  for (let i = 0; i < bars.length && d < 8; i += step) {
    const x = bars[i].close;
    for (let k = d; k <= 8; k++) { if (Math.abs(x * 10 ** k - Math.round(x * 10 ** k)) < 1e-6 * Math.max(1, x * 10 ** k)) { d = Math.max(d, k); break; } if (k === 8) d = 8; }
  }
  return d;
}

/**
 * Plugs into PineTS as its market-data provider. The primary candles are the ones the test was prepared with;
 * every other request.security() call is answered from the stored history.
 */
export class StoredFeed {
  /** What scripts asked for besides the primary series, for the journal ("EURUSD 1h"). */
  readonly used = new Set<string>();
  private cache = new Map<string, Promise<Kline[]>>();
  private mintick: number;

  constructor(
    private markets: StoredMarket[],
    readonly primary: { market: StoredMarket; spec: TfSpec; bars: Bar[]; ticker: string },
  ) {
    this.mintick = 10 ** -decimalsOf(primary.bars);
  }

  /** PineTS calls this for the chart series and for every request.security(). */
  async getMarketData(tickerId: string, timeframe: string, limit?: number, sDate?: number, eDate?: number): Promise<Kline[]> {
    const spec = parseTf(timeframe);
    if (!spec) throw new Error(`Timeframe "${timeframe}" is not one this tester can build (use 1m to 1M).`);
    const bare = String(tickerId ?? '').trim();
    const market = !bare || norm(bare) === norm(this.primary.ticker) ? this.primary.market : matchMarket(bare, this.markets);
    if (!market) throw new NoDataError(`The script asks for "${bare}" but no downloaded data exists for it. Download ${bare} first. ${HOW_TO_GET_DATA}`);

    const isPrimary = market === this.primary.market;
    if (isPrimary && spec.id === this.primary.spec.id) {
      return this.cached(`P|${spec.id}`, async () => toKlines(this.primary.bars, spec));
    }
    this.used.add(`${market.symbol} ${spec.id}`);

    const span = spanFor(market, spec);
    if (!span) {
      const base = tfById(String(MT5_TFS.find((t) => !t.cal && t.ms === market.baseTfMs)?.id))?.label ?? `${Math.round(market.baseTfMs / 60000)} minutes`;
      throw new NoDataError(`The script asks for ${market.symbol} on ${spec.label}, but only ${base} candles and bigger can be built from what is stored. Download smaller candles for ${market.symbol}.`);
    }
    // Indicators on a higher timeframe need history from before the test starts: read what is stored.
    const from = Math.max(span[0], sDate ?? span[0]);
    const to = Math.min(span[1], eDate ?? span[1]);
    const data = await this.cached(`${market.provider}|${market.symbol}|${spec.id}|${from}|${to}`, async () => {
      const r = await readStoredBars(market.provider, market.symbol, spec, from, to);
      return toKlines(r.bars, spec);
    });
    if (data.length === 0) throw new NoDataError(`No downloaded ${market.symbol} ${spec.label} candles cover ${new Date(from).toISOString().slice(0, 10)} → ${new Date(to).toISOString().slice(0, 10)}. ${HOW_TO_GET_DATA}`);
    return limit && !sDate ? data.slice(-limit) : data;
  }

  async getSymbolInfo(tickerId: string): Promise<Record<string, unknown>> {
    const t = tickerId || this.primary.ticker;
    const dec = Math.round(-Math.log10(this.mintick));
    return {
      current_contract: '', description: t, isin: '', main_tickerid: t, prefix: '', root: t, ticker: t, tickerid: t, type: 'forex',
      basecurrency: '', country: '', currency: 'USD', timezone: 'Etc/UTC', employees: 0, industry: '', sector: '', shareholders: 0,
      shares_outstanding_float: 0, shares_outstanding_total: 0, expiration_date: 0, session: '24x7', volumetype: 'tick',
      mincontract: 0, minmove: 1, mintick: this.mintick, pointvalue: 1, pricescale: 10 ** dec,
    };
  }

  configure(): void { /* nothing to configure */ }

  private cached(key: string, make: () => Promise<Kline[]>): Promise<Kline[]> {
    let p = this.cache.get(key);
    if (!p) { p = make(); this.cache.set(key, p); }
    return p;
  }
}

/* ------------------------------------------------------------------ preparing a test */

export interface PreparedTest {
  bars: Bar[];
  feed: StoredFeed;
  spec: TfSpec;
  market: StoredMarket;
  from: number;
  to: number;
  /** Length of the stored series the candles were built from. */
  sourceTfMs: number;
  /** Things worth telling the person (a cap was hit, the stored data has holes ...). */
  notes: string[];
}

const dayText = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Loads the candles for a test from the stored history. Throws NoDataError (with what to do) when there are none. */
export async function prepareTest(target: TestTarget): Promise<PreparedTest> {
  const markets = await listStoredMarkets();
  const market = markets.find((m) => m.provider === target.provider && m.symbol === target.symbol);
  if (!market) throw new NoDataError(`No downloaded data for ${target.symbol} yet. The tester never uses the chart. ${HOW_TO_GET_DATA}`);
  const spec = tfById(target.tf) ?? parseTf(target.tf);
  if (!spec) throw new NoDataError(`Unknown timeframe "${target.tf}".`);
  const span = spanFor(market, spec);
  if (!span) throw new NoDataError(`${spec.label} candles cannot be built from the stored ${market.symbol} data (its smallest candle is ${Math.round(market.baseTfMs / 60000)} minutes). Pick a bigger timeframe or download smaller candles.`);

  let from = span[0], to = span[1];
  const p = target.period;
  const notes: string[] = [];
  if (p.kind === 'last') from = Math.max(span[0], span[1] - p.months * MONTH_MS);
  if (p.kind === 'custom') {
    const f = p.from ? Date.parse(`${p.from}T00:00:00Z`) : span[0];
    const t = p.to ? Date.parse(`${p.to}T23:59:59Z`) : span[1];
    if (!(f < t)) throw new NoDataError('The start date must be before the end date.');
    if (t < span[0] || f > span[1]) throw new NoDataError(`The dates ${dayText(f)} → ${dayText(t)} are outside the stored ${market.symbol} data (${dayText(span[0])} → ${dayText(span[1])}). Download that period first. ${HOW_TO_GET_DATA}`);
    if (f < span[0]) notes.push(`Stored data starts ${dayText(span[0])}, so the test starts there, not on ${dayText(f)}.`);
    if (t > span[1]) notes.push(`Stored data ends ${dayText(span[1])}, so the test ends there.`);
    from = Math.max(span[0], f); to = Math.min(span[1], t);
  }

  const read = await readStoredBars(market.provider, market.symbol, spec, from, to);
  let bars = read.bars as Bar[];
  if (bars.length === 0) throw new NoDataError(`No stored ${market.symbol} ${spec.label} candles between ${dayText(from)} and ${dayText(to)}. ${HOW_TO_GET_DATA}`);
  if (bars.length > MAX_TEST_BARS) {
    bars = bars.slice(-MAX_TEST_BARS);
    notes.push(`Limit of ${MAX_TEST_BARS.toLocaleString()} candles reached: the oldest part of the range was left out. Use a bigger timeframe or a shorter period to test all of it.`);
  }
  if (read.covered.length > 1) notes.push(`The stored data has ${read.covered.length - 1} gap(s) inside this period (days that were never downloaded).`);

  const ticker = market.symbol.replace(/^frx/, '');
  const feed = new StoredFeed(markets, { market, spec, bars, ticker });
  return { bars, feed, spec, market, from: bars[0].time, to: bars[bars.length - 1].time, sourceTfMs: read.sourceTfMs, notes };
}


/**
 * Dukascopy history for BACKTESTING only. Live prices and the chart's normal history stay on Deriv/Binance.
 * The server downloads Dukascopy's free public archive (no key, no login) with dukascopy-node and hands
 * plain candles to the browser, which stores them in the local history store.
 */
import type { Request, Response } from 'express';
import { getHistoricalRates } from 'dukascopy-node';
import { toDukascopyInstrument } from '../src/utils/dukascopyMap';

type DukaTf = 'm1' | 'm5' | 'm15' | 'm30' | 'h1' | 'h4' | 'd1';
const TF_MAP: Record<string, DukaTf> = { '1m': 'm1', '5m': 'm5', '15m': 'm15', '30m': 'm30', '1h': 'h1', '2h': 'h1', '4h': 'h4', '1d': 'd1' };
const H2 = 2 * 3_600_000; // Dukascopy has no 2-hour candles: they are built here from its 1-hour candles
const MAX_SPAN_MS = 92 * 86_400_000; // one request = at most about 3 months, the browser loops over chunks

/** 1-hour rows [time, o, h, l, c, v] -> 2-hour rows; a bucket still forming at the archive's edge is left out. */
export function to2h(rows: number[][], cutoff: number): number[][] {
  const buckets = new Map<number, number[]>();
  for (const r of rows) {
    const b = Math.floor(r[0] / H2) * H2;
    const x = buckets.get(b);
    if (!x) buckets.set(b, [b, r[1], r[2], r[3], r[4], r[5]]);
    else { x[2] = Math.max(x[2], r[2]); x[3] = Math.min(x[3], r[3]); x[4] = r[4]; x[5] += r[5]; }
  }
  return [...buckets.values()].filter((x) => x[0] + H2 <= cutoff + 3_600_000).sort((a, b) => a[0] - b[0]);
}

export async function dukascopyCandles(req: Request, res: Response) {
  try {
    const instrument = toDukascopyInstrument(String(req.query.symbol ?? ''));
    const timeframe = TF_MAP[String(req.query.tf ?? '')];
    const from = Number(req.query.from), to = Number(req.query.to);
    if (!instrument) return res.status(422).json({ error: "Dukascopy has no data for this market (Deriv's own synthetic indices exist only on Deriv)." });
    if (!timeframe) return res.status(400).json({ error: 'Unsupported timeframe. Use 1m, 5m, 15m, 30m, 1h, 2h, 4h or 1d.' });
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return res.status(400).json({ error: 'Bad date range.' });
    if (to - from > MAX_SPAN_MS) return res.status(400).json({ error: 'Range too long: ask for at most 92 days per request.' });

    const wants2h = String(req.query.tf) === '2h';
    const cutoff = Date.now() - 2 * 3_600_000; // the archive lags about an hour
    // For 2h, ask for whole 2-hour buckets so a request never cuts one in half (neighbouring requests repeat the shared bucket identically).
    const reqFrom = wants2h ? Math.floor(from / H2) * H2 : from;
    const reqTo = wants2h ? Math.ceil(to / H2) * H2 : to;
    const rows = await getHistoricalRates({
      instrument: instrument as never,
      dates: { from: new Date(reqFrom), to: new Date(Math.min(reqTo, cutoff)) },
      timeframe,
      priceType: 'bid',
      volumes: true,
      ignoreFlats: true, // skip weekends / holidays with no trades
      format: 'json',
      useCache: false,
      retryCount: 3,
      pauseBetweenRetriesMs: 800,
    } as never) as unknown as { timestamp: number; open: number; high: number; low: number; close: number; volume?: number }[];

    if (!Array.isArray(rows)) return res.status(502).json({ error: `Dukascopy returned an unexpected reply (${typeof rows}) for ${instrument} ${String(req.query.tf)}. Try again.` });
    let out = rows.map((r) => [r.timestamp, r.open, r.high, r.low, r.close, r.volume ?? 0]);
    if (wants2h) {
      out = to2h(out, cutoff);
    }
    res.json({ instrument, timeframe: wants2h ? 'h2' : timeframe, count: out.length, rows: out });
  } catch (e) {
    res.status(502).json({ error: `Dukascopy download failed: ${e instanceof Error ? e.message : String(e)}` });
  }
}

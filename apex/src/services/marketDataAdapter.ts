import type { Candle, DataSource, ProviderId, Timeframe } from '../types/trading';
import { binanceDataSource, binanceTradFiDataSource } from './binanceApi';
import { bybitDataSource } from './bybitApi';
import { derivDataSource } from './derivApi';
import { brokerDataSource, isBrokerProvider } from './brokerApi';
import { queryHistory } from './historyStore';
import { timeframeToMs } from '../utils/format';

/**
 * Every data source reads long history from the local store first (files the person imported and
 * downloads saved earlier) and asks the provider only for what the store does not cover. The chart,
 * Bar Replay, the Strategy Tester and the AI all go through here, so they all see the same years of data.
 * Where the provider and the store both have a candle, the provider's copy wins.
 */
function withLocalHistory(provider: ProviderId, src: DataSource): DataSource {
  return {
    ...src,
    history: async (symbol: string, tf: Timeframe, endTime?: number, limit = 1000): Promise<Candle[]> => {
      let local: { bars: Candle[]; complete: boolean } = { bars: [], complete: false };
      try { local = await queryHistory(provider, symbol, timeframeToMs(tf), endTime, limit); } catch { /* no local store: provider only */ }
      if (local.complete) return local.bars;
      let remote: Candle[] = [];
      try {
        remote = await src.history(symbol, tf, endTime, limit);
      } catch (err) {
        if (local.bars.length === 0) throw err; // nothing local to fall back on
      }
      if (local.bars.length === 0) return remote;
      const byTime = new Map<number, Candle>();
      for (const b of local.bars) byTime.set(b.time, b);
      for (const b of remote) byTime.set(b.time, b);
      return [...byTime.values()].sort((a, b) => a.time - b.time);
    },
  };
}

const wrapped: Partial<Record<ProviderId, DataSource>> = {};

export function getDataSource(provider: ProviderId): DataSource {
  return (wrapped[provider] ??= withLocalHistory(provider, provider === 'binance' ? binanceDataSource : provider === 'binancefx' ? binanceTradFiDataSource : provider === 'bybit' || provider === 'bybittf' ? bybitDataSource : isBrokerProvider(provider) ? brokerDataSource(provider) : derivDataSource));
}

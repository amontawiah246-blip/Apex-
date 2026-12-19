import React, { useEffect, useMemo, useState } from 'react';
import { Database } from 'lucide-react';
import { listStoredMarkets, onHistoryStoreChange, spanFor, type StoredMarket } from '../../services/historyStore';
import { getSavedTarget, onTargetChange, resolveTarget, saveTarget } from '../../engine/testerTarget';
import type { PeriodChoice, TestTarget } from '../../engine/storedFeed';
import { MT5_TFS, tfById } from '../../utils/timeframes';
import { loadCatalog, marketLabel } from '../../utils/marketCatalog';

const field = 'w-full rounded-xl bg-fill px-3 py-2.5 text-[15px] text-ink outline-none focus:ring-2 focus:ring-accent/50';
const label = 'mb-1 block text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3';
const day = (t: number) => (t ? new Date(t).toISOString().slice(0, 10) : '–');

const PERIODS: { id: string; label: string; period: PeriodChoice }[] = [
  { id: 'all', label: 'All stored data', period: { kind: 'all' } },
  { id: '1', label: 'Last 1 month', period: { kind: 'last', months: 1 } },
  { id: '3', label: 'Last 3 months', period: { kind: 'last', months: 3 } },
  { id: '6', label: 'Last 6 months', period: { kind: 'last', months: 6 } },
  { id: '12', label: 'Last 1 year', period: { kind: 'last', months: 12 } },
  { id: '24', label: 'Last 2 years', period: { kind: 'last', months: 24 } },
  { id: '36', label: 'Last 3 years', period: { kind: 'last', months: 36 } },
  { id: '60', label: 'Last 5 years', period: { kind: 'last', months: 60 } },
  { id: '120', label: 'Last 10 years', period: { kind: 'last', months: 120 } },
  { id: 'custom', label: 'Custom dates', period: { kind: 'custom' } },
];
const periodId = (p: PeriodChoice) => (p.kind === 'all' ? 'all' : p.kind === 'custom' ? 'custom' : String(p.months));

/** The downloaded markets (live: refreshes when a download or import finishes). null while loading. */
export function useStoredMarkets(): StoredMarket[] | null {
  const [markets, setMarkets] = useState<StoredMarket[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => { listStoredMarkets().then((m) => alive && setMarkets(m)).catch(() => alive && setMarkets([])); };
    load();
    void loadCatalog().then(() => alive && setMarkets((m) => (m ? [...m] : m))).catch(() => { /* names fall back to tickers */ });
    const off = onHistoryStoreChange(load);
    return () => { alive = false; off(); };
  }, []);
  return markets;
}

/** The shared test target (market, timeframe, period), always valid for what is stored. */
export function useTesterTarget(markets: StoredMarket[] | null): [TestTarget | null, (t: TestTarget) => void] {
  const [saved, setSaved] = useState(getSavedTarget());
  useEffect(() => onTargetChange(() => setSaved(getSavedTarget())), []);
  const target = useMemo(() => (markets ? resolveTarget(markets, saved) : null), [markets, saved]);
  return [target, saveTarget];
}

interface Props {
  markets: StoredMarket[] | null;
  target: TestTarget | null;
  onChange: (t: TestTarget) => void;
  /** Opens the Historical Data sheet (optionally on the market being tested). */
  onDownload: (market?: StoredMarket) => void;
}

/** MT5-style "what to test on" controls. Only downloaded data is offered; the chart plays no part. */
export const TesterTargetPicker: React.FC<Props> = ({ markets, target, onChange, onDownload }) => {
  const market = markets?.find((m) => m.provider === target?.provider && m.symbol === target?.symbol) ?? null;
  const spec = target ? tfById(target.tf) : undefined;
  const span = market && spec ? spanFor(market, spec) : null;

  if (markets === null) return <p className="py-2 text-[13px] text-ink-3">Looking for downloaded data …</p>;
  if (markets.length === 0 || !target || !market) {
    return (
      <div className="rounded-xl bg-amber-500/10 p-3 text-[13px] leading-5 text-ink" data-testid="no-data">
        <b>No market data downloaded yet.</b> The tester runs only on candles you downloaded or imported, never on your chart.
        <button type="button" onClick={() => onDownload()} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-[14px] font-bold text-white">
          <Database className="h-4 w-4" /> Choose a market and download
        </button>
      </div>
    );
  }

  const set = (patch: Partial<TestTarget>) => onChange({ ...target, ...patch });
  const pid = periodId(target.period);
  const custom = target.period.kind === 'custom' ? target.period : { kind: 'custom' as const };
  const baseText = market.baseTfMs >= 3_600_000 ? `${market.baseTfMs / 3_600_000}h` : `${market.baseTfMs / 60_000}m`;

  return (
    <div className="grid grid-cols-2 gap-3" data-testid="tester-target">
      <div className="col-span-2">
        <label className={label}>Market (downloaded)</label>
        <select className={field} value={`${market.provider}|${market.symbol}`} data-testid="target-market"
          onChange={(e) => { const [provider, symbol] = e.target.value.split('|'); set({ provider, symbol }); }}>
          {markets.map((m) => <option key={`${m.provider}|${m.symbol}`} value={`${m.provider}|${m.symbol}`}>{marketLabel(m.provider, m.symbol)}</option>)}
        </select>
      </div>
      <div>
        <label className={label}>Timeframe</label>
        <select className={field} value={target.tf} onChange={(e) => set({ tf: e.target.value })} data-testid="target-tf">
          {MT5_TFS.map((t) => {
            const ok = !!spanFor(market, t);
            return <option key={t.id} value={t.id} disabled={!ok}>{t.label}{ok ? '' : ' — needs smaller candles'}</option>;
          })}
        </select>
      </div>
      <div>
        <label className={label}>Period</label>
        <select className={field} value={pid} data-testid="target-period"
          onChange={(e) => set({ period: e.target.value === 'custom' ? { kind: 'custom', from: span ? day(span[0]) : '', to: span ? day(span[1]) : '' } : PERIODS.find((p) => p.id === e.target.value)!.period })}>
          {PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </div>
      {target.period.kind === 'custom' && (
        <>
          <div><label className={label}>From</label><input type="date" className={field} value={custom.from ?? ''} min={span ? day(span[0]) : undefined} max={span ? day(span[1]) : undefined} onChange={(e) => set({ period: { ...custom, from: e.target.value } })} /></div>
          <div><label className={label}>To</label><input type="date" className={field} value={custom.to ?? ''} min={span ? day(span[0]) : undefined} max={span ? day(span[1]) : undefined} onChange={(e) => set({ period: { ...custom, to: e.target.value } })} /></div>
        </>
      )}
      <p className="col-span-2 text-[12px] leading-5 text-ink-3" data-testid="target-info">
        {span ? <>Downloaded: <b className="text-ink-2">{day(span[0])} → {day(span[1])}</b> · smallest candles stored: {baseText}. </> : null}
        Every timeframe is built from these candles, and a script can read any other timeframe or downloaded market with request.security(). Your chart is not used.
      </p>
      <button type="button" onClick={() => onDownload(market)} className="col-span-2 text-left text-[12.5px] font-semibold text-accent">
        Download another market or more history …
      </button>
    </div>
  );
};

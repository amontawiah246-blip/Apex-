import React, { useEffect, useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { CATEGORIES, loadCatalog, marketRef, type CatalogEntry, type MarketCategory, type MarketRef } from '../../utils/marketCatalog';

const field = 'w-full rounded-xl bg-fill px-3 py-2.5 text-[15px] text-ink outline-none focus:ring-2 focus:ring-accent/50';
const MAX_ROWS = 60;

interface Props {
  current: MarketRef;
  /** provider|symbol of every market that already has data on this device. */
  downloaded: Set<string>;
  onPick: (m: MarketRef, entry: CatalogEntry) => void;
}

/** Search every market Dukascopy offers (forex, metals, indices, commodities, crypto, stocks) and pick the one to download. */
export const MarketPickerPanel: React.FC<Props> = ({ current, downloaded, onPick }) => {
  const [all, setAll] = useState<CatalogEntry[] | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<MarketCategory | 'all'>('all');
  useEffect(() => { let alive = true; void loadCatalog().then((c) => alive && setAll(c)).catch(() => alive && setAll([])); return () => { alive = false; }; }, []);

  const rows = useMemo(() => {
    if (!all) return [];
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hit = all.filter((e) => (cat === 'all' || e.cat === cat) && words.every((w) => `${e.id} ${e.name} ${e.description}`.toLowerCase().includes(w)));
    // Markets already downloaded come first, then the shorter (more popular) ids.
    const have = (e: CatalogEntry) => { const r = marketRef(e); return downloaded.has(`${r.provider}|${r.symbol}`) ? 0 : 1; };
    return hit.sort((a, b) => have(a) - have(b) || a.id.length - b.id.length || a.id.localeCompare(b.id));
  }, [all, q, cat, downloaded]);

  return (
    <div className="mt-3 rounded-xl bg-fill p-3" data-testid="market-picker">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: EURUSD, gold, nasdaq, bitcoin, apple …" data-testid="market-search"
          className={`${field} !bg-page !pl-9`} autoCapitalize="none" autoCorrect="off" />
      </div>
      <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto">
        {CATEGORIES.map((c) => (
          <button key={c.id} type="button" onClick={() => setCat(c.id)} data-testid={`cat-${c.id}`}
            className={`shrink-0 rounded-full px-3 py-1.5 text-[12.5px] font-semibold ${cat === c.id ? 'bg-accent text-white' : 'bg-page text-ink-2'}`}>{c.label}</button>
        ))}
      </div>
      <div className="mt-2 max-h-[300px] overflow-y-auto overscroll-contain rounded-lg bg-page" data-testid="market-list">
        {all === null && <p className="p-3 text-[13px] text-ink-3">Loading the market list …</p>}
        {all && rows.length === 0 && <p className="p-3 text-[13px] text-ink-3">No market matches “{q}”.</p>}
        {rows.slice(0, MAX_ROWS).map((e) => {
          const r = marketRef(e);
          const key = `${r.provider}|${r.symbol}`;
          const on = current.provider === r.provider && current.symbol === r.symbol;
          return (
            <button key={e.id} type="button" onClick={() => onPick(r, e)} data-testid={`market-${e.id}`}
              className="flex w-full items-center justify-between gap-3 border-b border-line/50 px-3 py-2.5 text-left last:border-0 active:bg-fill">
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold text-ink">{e.name}</span>
                <span className="block truncate text-[12px] text-ink-3">{e.description}{e.dayFrom ? ` · data from ${new Date(e.dayFrom).getUTCFullYear()}` : ''}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-[11px] font-semibold">
                {downloaded.has(key) && <span className="rounded-full bg-[#089981]/15 px-2 py-0.5 text-[#089981]">downloaded</span>}
                {on && <Check className="h-4 w-4 text-accent" />}
              </span>
            </button>
          );
        })}
        {all && rows.length > MAX_ROWS && <p className="p-3 text-[12px] text-ink-3">Showing {MAX_ROWS} of {rows.length}. Type more of the name to narrow it down.</p>}
      </div>
    </div>
  );
};

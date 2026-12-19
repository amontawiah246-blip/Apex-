import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Unzip, UnzipInflate } from 'fflate';
import { ChevronDown, Database, Loader2, Trash2, Upload } from 'lucide-react';
import { BottomSheet } from '../../ui/BottomSheet';
import { DUKA_TFS, downloadDukascopyMany, dukascopySupports, type DukaManyResult, type DukaTfId } from '../../services/dukascopyApi';
import { deleteMarket, listSeries, onHistoryStoreChange, saveSeries, type SeriesMeta } from '../../services/historyStore';
import { MarketPickerPanel } from './MarketPickerPanel';
import { availableFrom, entryFor, loadCatalog, marketRef, type MarketRef } from '../../utils/marketCatalog';
import { CsvBarParser, aggregate, type ParsedHistory } from '../../utils/historyCsv';

const MIN = 60_000;
const TF_CHOICES: { ms: number; label: string }[] = [
  { ms: MIN, label: '1m' }, { ms: 5 * MIN, label: '5m' }, { ms: 15 * MIN, label: '15m' }, { ms: 30 * MIN, label: '30m' },
  { ms: 60 * MIN, label: '1h' }, { ms: 240 * MIN, label: '4h' }, { ms: 1440 * MIN, label: '1D' },
];
const tfLabel = (ms: number) => TF_CHOICES.find((t) => t.ms === ms)?.label ?? `${Math.round(ms / MIN)}m`;
const TIMEZONES: { id: string; label: string; minutes: number }[] = [
  { id: 'utc', label: 'UTC / GMT (Dukascopy, TradingView, Binance)', minutes: 0 },
  { id: 'est', label: 'EST, no daylight saving (HistData)', minutes: -300 },
  { id: 'p2', label: 'Broker time UTC+2 (many MT4/MT5 brokers)', minutes: 120 },
  { id: 'p3', label: 'Broker time UTC+3 (many MT4/MT5 brokers)', minutes: 180 },
];
const day = (t: number) => (t ? new Date(t).toISOString().slice(0, 10) : '–');
const field = 'w-full rounded-xl bg-fill px-3 py-2.5 text-[15px] text-ink outline-none focus:ring-2 focus:ring-accent/50';

interface Props {
  open: boolean;
  onClose: () => void;
  /** The market to start on (usually the chart's). The person can change it to any market in the sheet. */
  provider: string;
  symbol: string;
  displayName: string;
  /** True when the caller chose this market on purpose (the Strategy Tester's market); false: start on the last market picked here. */
  startWithGiven?: boolean;
}

const LAST_MARKET = 'apex.histMarket';
const savedMarket = (): MarketRef | null => {
  try { const v = JSON.parse(localStorage.getItem(LAST_MARKET) || 'null'); if (v?.provider && v?.symbol) return v as MarketRef; } catch { /* storage unavailable */ }
  return null;
};

/** Reads a CSV, TXT or ZIP file piece by piece into the parser, so very large files never sit in memory as text. */
async function feedFile(file: File, parser: CsvBarParser, onBytes: (n: number) => void) {
  const dec = new TextDecoder();
  if (/\.zip$/i.test(file.name)) {
    const decs = new Map<string, TextDecoder>();
    const un = new Unzip((entry) => {
      if (entry.name.endsWith('/')) return;
      const d = new TextDecoder(); decs.set(entry.name, d);
      entry.ondata = (err, chunk, final) => {
        if (err) throw err;
        parser.push(d.decode(chunk, { stream: !final }));
      };
      entry.start();
    });
    un.register(UnzipInflate);
    const reader = file.stream().getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) { un.push(new Uint8Array(0), true); break; }
      un.push(value);
      onBytes(value.length);
      await new Promise((r) => setTimeout(r, 0)); // let the screen breathe
    }
    return;
  }
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(dec.decode(value, { stream: true }));
    onBytes(value.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  parser.push(dec.decode());
  parser.push('\n');
}

export const HistoryDataSheet: React.FC<Props> = ({ open, onClose, provider: pProvider, symbol: pSymbol, displayName: pName, startWithGiven }) => {
  const [market, setMarket] = useState<MarketRef>({ provider: pProvider, symbol: pSymbol, displayName: pName });
  const { provider, symbol, displayName } = market;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [downloaded, setDownloaded] = useState<Set<string>>(new Set());
  const [catalogReady, setCatalogReady] = useState(false);
  const [series, setSeries] = useState<SeriesMeta[]>([]);
  const [tz, setTz] = useState('utc');
  const [busy, setBusy] = useState<'' | 'reading' | 'saving'>('');
  const [progress, setProgress] = useState('');
  const [parsed, setParsed] = useState<{ h: ParsedHistory; files: string[] } | null>(null);
  const [keep, setKeep] = useState<number[]>([]);
  const [msg, setMsg] = useState('');
  const [dukaTfs, setDukaTfs] = useState<DukaTfId[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('apex.dukaTfs') || 'null');
      if (Array.isArray(saved)) { const ok = saved.filter((x) => DUKA_TFS.some((t) => t.id === x)); if (ok.length) return ok as DukaTfId[]; }
    } catch { /* storage unavailable */ }
    return ['15m', '1h', '4h'];
  });
  const [dukaDone, setDukaDone] = useState<DukaManyResult[]>([]);
  const [dukaYears, setDukaYears] = useState(5);
  const [dukaBusy, setDukaBusy] = useState(false);
  const [dukaMsg, setDukaMsg] = useState('');
  const dukaAbort = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try { setSeries((await listSeries()).filter((s) => s.provider === provider && s.symbol === symbol)); } catch { setSeries([]); }
  }, [provider, symbol]);
  useEffect(() => { if (open) { void refresh(); return onHistoryStoreChange(() => void refresh()); } }, [open, refresh]);
  useEffect(() => { if (!open) { setParsed(null); setMsg(''); setProgress(''); setPickerOpen(false); } }, [open]);
  // On open: the market the caller asked for, else the one picked last time here, else the chart's.
  useEffect(() => {
    if (!open) return;
    const given: MarketRef = { provider: pProvider, symbol: pSymbol, displayName: pName };
    setMarket(startWithGiven ? given : savedMarket() ?? given);
    void loadCatalog().then(() => setCatalogReady(true)).catch(() => setCatalogReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const load = () => { void listSeries().then((l) => setDownloaded(new Set(l.map((x) => `${x.provider}|${x.symbol}`)))).catch(() => setDownloaded(new Set())); };
    load();
    return onHistoryStoreChange(load);
  }, [open]);
  const pick = (m: MarketRef) => {
    setMarket(m); setPickerOpen(false); setDukaDone([]); setDukaMsg(''); setMsg(''); setParsed(null);
    try { localStorage.setItem(LAST_MARKET, JSON.stringify(m)); } catch { /* storage unavailable */ }
  };
  const entry = catalogReady ? entryFor(symbol) : undefined;

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setMsg(''); setParsed(null); setBusy('reading');
    try {
      const parser = new CsvBarParser(TIMEZONES.find((t) => t.id === tz)?.minutes ?? 0);
      let total = 0; for (const f of files) total += f.size;
      let read = 0;
      for (const f of files) {
        await feedFile(f, parser, (n) => { read += n; setProgress(`Reading ${f.name} … ${Math.min(100, Math.round((read / total) * 100))}%`); });
      }
      const h = parser.finish();
      if (h.count === 0) { setMsg('No candles found. The file needs a time column followed by open, high, low, close (and optionally volume).'); return; }
      if (!h.baseTfMs) { setMsg('The candle spacing is irregular, so the timeframe could not be told. Use a file with evenly spaced candles (1m, 5m, 1h, 1D …).'); return; }
      setParsed({ h, files: [...files].map((f) => f.name) });
      // Default: every standard timeframe from the file's own up to 1D, but the raw 1-minute data only when it is not huge.
      setKeep(TF_CHOICES.filter((t) => t.ms >= h.baseTfMs && t.ms % h.baseTfMs === 0 && (t.ms !== h.baseTfMs || h.count <= 700_000)).map((t) => t.ms));
    } catch (e) {
      setMsg(`Could not read the file: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(''); setProgress('');
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const save = async () => {
    if (!parsed) return;
    setBusy('saving'); setMsg('');
    try {
      const { h } = parsed;
      const label = parsed.files.join(', ').slice(0, 120);
      for (const tfMs of keep.slice().sort((a, b) => a - b)) {
        setProgress(`Saving ${tfLabel(tfMs)} candles …`);
        const rows = tfMs === h.baseTfMs ? h.data : aggregate(h.data, h.baseTfMs, tfMs);
        await saveSeries({ provider, symbol, tfMs, data: rows, kind: 'import', label });
      }
      setMsg(`Saved ${h.count.toLocaleString()} candles (${day(h.first)} → ${day(h.last)}). The chart, Bar Replay, the Strategy Tester and the AI now use them for ${displayName}.`);
      setParsed(null);
    } catch (e) {
      setMsg(`Saving failed: ${e instanceof Error ? e.message : String(e)}. The browser may be out of storage space.`);
    } finally { setBusy(''); setProgress(''); }
  };

  const toggleDukaTf = (id: DukaTfId) => setDukaTfs((cur) => {
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    try { localStorage.setItem('apex.dukaTfs', JSON.stringify(next)); } catch { /* storage unavailable */ }
    return next;
  });
  const dukaLabel = (id: DukaTfId) => DUKA_TFS.find((t) => t.id === id)?.label ?? id;

  const runDuka = async () => {
    if (dukaTfs.length === 0) return;
    setDukaBusy(true); setDukaMsg(''); setDukaDone([]);
    dukaAbort.current = new AbortController();
    try {
      const results = await downloadDukascopyMany({
        provider, symbol, tfs: dukaTfs, years: dukaYears === 0 ? 60 : dukaYears, sinceFor: entry ? (ms) => availableFrom(entry, ms) : undefined, signal: dukaAbort.current.signal,
        onProgress: (t, p, tf, i, count) => setDukaMsg(`${dukaLabel(tf)} (${i + 1} of ${count}): ${t} ${Math.round(p * 100)}%`),
        onDone: (r) => setDukaDone((d) => [...d, r]),
      });
      const okCount = results.filter((r) => r.ok && r.candles > 0).length;
      if (dukaAbort.current.signal.aborted) setDukaMsg('Stopped. Candles already downloaded were kept.');
      else setDukaMsg(okCount === 0 ? 'Nothing was saved. See the list below.' : `Done: ${okCount} of ${results.length} timeframes saved. The Strategy Tester can now test ${displayName} on any timeframe up from the smallest one you saved.`);
    } catch (e) {
      setDukaMsg(`Download failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally { setDukaBusy(false); }
  };

  const toggle = (ms: number) => setKeep((k) => (k.includes(ms) ? k.filter((x) => x !== ms) : [...k, ms]));

  return (
    <BottomSheet open={open} onClose={onClose} title="Historical data" subtitle={displayName} size="resizable">
      <div className="space-y-4 px-4 pb-6 text-[14px] text-ink" data-testid="history-sheet">
        <section className="ui-card px-4 py-3" data-testid="market-card">
          <h3 className="mb-1 text-[11px] font-bold uppercase tracking-[0.09em] text-ink-3">Market to download (for backtesting)</h3>
          <button type="button" onClick={() => setPickerOpen((v) => !v)} data-testid="market-change" disabled={dukaBusy || busy !== ''}
            className="flex w-full items-center justify-between gap-3 rounded-xl bg-fill px-3 py-2.5 text-left disabled:opacity-60">
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold text-ink">{displayName}</span>
              <span className="block truncate text-[12px] text-ink-3">{entry && entry.dayFrom ? `Dukascopy has data from ${new Date(availableFrom(entry, 3_600_000)).getUTCFullYear()}` : 'Tap to choose any market'}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1 text-[13px] font-semibold text-accent">Change <ChevronDown className={`h-4 w-4 transition-transform ${pickerOpen ? 'rotate-180' : ''}`} /></span>
          </button>
          {pickerOpen && <MarketPickerPanel current={market} downloaded={downloaded} onPick={(r) => pick(r)} />}
          <p className="mt-2 text-[12px] leading-5 text-ink-3">This is independent of the chart: pick any market, download it, then test it in the Strategy Tester.</p>
        </section>

        <section className="ui-card px-4 py-3">
          <h3 className="mb-1 text-[11px] font-bold uppercase tracking-[0.09em] text-ink-3">Stored on this device</h3>
          {series.length === 0 && <p className="text-[13px] text-ink-3">Nothing yet. The chart only has what the data provider gives for free. Add a file below to get years of candles.</p>}
          {series.map((s) => (
            <div key={s.key} className="flex items-center justify-between gap-3 border-b border-line/60 py-2 last:border-0" data-testid="history-series">
              <div className="min-w-0">
                <div className="text-[14px] font-semibold">{tfLabel(s.tfMs)} · {s.bars.toLocaleString()} candles</div>
                <div className="truncate text-[12px] text-ink-3">{day(s.coverage[0][0])} → {day(s.coverage[s.coverage.length - 1][1])} · {s.kind === 'import' ? (s.label?.startsWith('Dukascopy') ? 'Dukascopy download' : 'from your file') : 'saved download'}</div>
              </div>
            </div>
          ))}
          {series.length > 0 && (
            <button type="button" className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#F23645]"
              onClick={async () => { await deleteMarket(provider, symbol); setMsg('Removed the stored history for this market.'); }}>
              <Trash2 className="h-4 w-4" /> Remove all stored history for {displayName}
            </button>
          )}
        </section>

        <section className="ui-card px-4 py-3">
          <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.09em] text-ink-3">Add a history file</h3>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Time zone of the file (choose first)</label>
          <select className={field} value={tz} onChange={(e) => setTz(e.target.value)} disabled={busy !== ''}>
            {TIMEZONES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <input ref={fileInput} type="file" multiple accept=".csv,.txt,.zip,text/csv,text/plain,application/zip" className="hidden" data-testid="history-file"
            onChange={(e) => void onFiles(e.target.files)} />
          <button type="button" disabled={busy !== ''} onClick={() => fileInput.current?.click()}
            className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-[15px] font-semibold text-white disabled:opacity-50">
            {busy === 'reading' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Choose CSV, TXT or ZIP files
          </button>
          <p className="mt-2 text-[12px] leading-5 text-ink-3">You can pick several files at once (for example one per year). They are merged and sorted for you.</p>
          {progress && <p className="mt-2 text-[12.5px] text-ink-2" data-testid="history-progress">{progress}</p>}

          {parsed && (
            <div className="mt-3 rounded-xl bg-fill px-3 py-3" data-testid="history-preview">
              <div className="text-[14px] font-semibold">{parsed.h.count.toLocaleString()} candles · {tfLabel(parsed.h.baseTfMs)} · {day(parsed.h.first)} → {day(parsed.h.last)}</div>
              <div className="text-[12px] text-ink-3">{parsed.h.skippedLines > 0 ? `${parsed.h.skippedLines.toLocaleString()} lines skipped. ` : ''}Format: {parsed.h.format}. First candle: {new Date(parsed.h.first).toISOString().replace('T', ' ').slice(0, 16)} UTC.</div>
              <div className="mt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Timeframes to keep</div>
              <div className="mt-1 flex flex-wrap gap-2">
                {TF_CHOICES.filter((t) => t.ms >= parsed.h.baseTfMs && t.ms % parsed.h.baseTfMs === 0).map((t) => (
                  <button key={t.ms} type="button" onClick={() => toggle(t.ms)} data-testid={`keep-${t.label}`}
                    className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${keep.includes(t.ms) ? 'bg-accent text-white' : 'bg-page text-ink-2'}`}>{t.label}</button>
                ))}
              </div>
              {parsed.h.baseTfMs === MIN && parsed.h.count > 700_000 && <p className="mt-2 text-[12px] text-ink-3">The raw 1-minute data is large, so it is off by default. Turn it on only for desktop use.</p>}
              <button type="button" disabled={busy !== '' || keep.length === 0} onClick={() => void save()} data-testid="history-save"
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#089981] px-4 py-3 text-[15px] font-semibold text-white disabled:opacity-50">
                {busy === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />} Save to this device
              </button>
            </div>
          )}
          {msg && <p className="mt-3 text-[13px] leading-5 text-ink-2" data-testid="history-msg">{msg}</p>}
        </section>

        <section className="ui-card px-4 py-3" data-testid="duka-section">
          <h3 className="mb-1 text-[11px] font-bold uppercase tracking-[0.09em] text-ink-3">Download from Dukascopy (for backtesting)</h3>
          {!dukascopySupports(symbol) ? (
            <p className="text-[13px] text-ink-3">Dukascopy has no data for {displayName}. Deriv's own synthetic indices (Volatility, Boom, Crash ...) exist only on Deriv.</p>
          ) : (
            <>
              <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">Timeframes (pick as many as you need)</div>
              <div className="mt-1.5 flex flex-wrap gap-2" data-testid="duka-tfs">
                {DUKA_TFS.map((t) => {
                  const on = dukaTfs.includes(t.id);
                  return (
                    <button key={t.id} type="button" disabled={dukaBusy} onClick={() => toggleDukaTf(t.id)} data-testid={`duka-tf-${t.id}`} aria-pressed={on}
                      className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors disabled:opacity-50 ${on ? 'bg-accent text-white' : 'bg-fill text-ink-2'}`}>{t.label}</button>
                  );
                })}
              </div>
              <div className="mt-2 flex items-center gap-3 text-[12.5px] font-semibold">
                <button type="button" disabled={dukaBusy} className="text-accent disabled:opacity-50" onClick={() => { const all = DUKA_TFS.map((t) => t.id as DukaTfId); setDukaTfs(all); try { localStorage.setItem('apex.dukaTfs', JSON.stringify(all)); } catch { /* ignore */ } }}>Select all</button>
                <button type="button" disabled={dukaBusy} className="text-ink-3 disabled:opacity-50" onClick={() => { setDukaTfs([]); try { localStorage.setItem('apex.dukaTfs', '[]'); } catch { /* ignore */ } }}>Clear</button>
              </div>
              <label className="mb-1 mt-3 block text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">How far back</label>
              <select className={field} value={dukaYears} onChange={(e) => setDukaYears(Number(e.target.value))} disabled={dukaBusy} data-testid="duka-years">
                {[1, 2, 3, 5, 10, 15, 20].map((y) => <option key={y} value={y}>{y} year{y > 1 ? 's' : ''}</option>)}
                <option value={0}>As far back as Dukascopy has{entry?.dayFrom ? ` (${new Date(availableFrom(entry, 86_400_000)).getUTCFullYear()})` : ''}</option>
              </select>
              {dukaTfs.includes('1m') && (dukaYears === 0 || dukaYears > 2) && (
                <p className="mt-2 text-[12px] leading-5 text-amber-600 dark:text-amber-400">1m for {dukaYears === 0 ? 'the whole history' : `${dukaYears} years`} is {dukaYears === 0 ? 'many' : `about ${(dukaYears * 0.37).toFixed(1)}`} million candles: slow to download and heavy on a phone. Fine on desktop.</p>
              )}
              <button type="button" disabled={dukaBusy || dukaTfs.length === 0} onClick={() => void runDuka()} data-testid="duka-download"
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-[15px] font-semibold text-white disabled:opacity-50">
                {dukaBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}
                {dukaTfs.length === 0 ? 'Pick at least one timeframe' : `Download ${dukaTfs.length} timeframe${dukaTfs.length > 1 ? 's' : ''}`}
              </button>
              {dukaBusy && <button type="button" onClick={() => dukaAbort.current?.abort()} className="mt-2 w-full text-[13px] font-semibold text-[#F23645]">Stop</button>}
              {dukaMsg && <p className="mt-2 text-[12.5px] leading-5 text-ink-2" data-testid="duka-msg">{dukaMsg}</p>}
              {dukaDone.length > 0 && (
                <ul className="mt-2 space-y-1 text-[12.5px] leading-5" data-testid="duka-results">
                  {dukaDone.map((r) => (
                    <li key={r.tf} className={r.ok && r.candles > 0 ? 'text-ink-2' : 'text-[#F23645]'}>
                      <b>{dukaLabel(r.tf)}</b>{' · '}
                      {!r.ok ? `failed: ${r.error}` : r.candles === 0 ? 'no candles for this range' : `${r.candles.toLocaleString()} candles (${day(r.from)} → ${day(r.to)})`}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-[12px] leading-5 text-ink-3">Free public archive, bid prices, GMT. Needs the app server running. Timeframes download one after another, bigger candles first. Dukascopy prices differ slightly from Deriv's, so use this to find strategies, then confirm on Deriv data.</p>
            </>
          )}
        </section>

        <section className="ui-card px-4 py-3">
          <h3 className="mb-1 text-[11px] font-bold uppercase tracking-[0.09em] text-ink-3">Where to get free years of data</h3>
          <ul className="list-disc space-y-1.5 pl-5 text-[13px] leading-5 text-ink-2">
            <li><b>HistData.com</b>: free XAUUSD 1-minute candles back to about 2009. Download “Generic ASCII, 1 Minute Bar”, yearly ZIP files, and add them here as they are. Choose the EST time zone.</li>
            <li><b>Dukascopy</b> (historical data feed in their web platform): free XAUUSD in any timeframe, exported as CSV. Time zone GMT.</li>
            <li><b>MetaTrader 4/5</b>: export bars from your broker (History Center or Symbols → Bars). Pick the broker's time zone.</li>
            <li>A TradingView export or any file with time, open, high, low, close columns also works.</li>
          </ul>
          <p className="mt-2 text-[12px] leading-5 text-ink-3">Everything stays on this device. Gold prices differ a little between brokers, so test on the same feed you trade.</p>
        </section>
      </div>
    </BottomSheet>
  );
};

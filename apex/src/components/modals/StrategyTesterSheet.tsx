import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Check, FlaskConical, Loader2, Play, Plus, Save, Sparkles, Square, X, Zap } from 'lucide-react';
import type { Bar, CustomScript, PineInputMeta, PineExecutionResult, ProviderId, StrategyTesterSettings, Timeframe } from '../../types/trading';
import type { StoredMarket } from '../../services/historyStore';
import { HistoryDataSheet } from './HistoryDataSheet';
import { TesterTargetPicker, useStoredMarkets, useTesterTarget } from './TesterTargetPicker';
import { NoDataError, prepareTest, type PreparedTest } from '../../engine/storedFeed';
import { marketLabel, marketTicker } from '../../utils/marketCatalog';
import { getPineInputs } from '../../engine/pineTsAdapter';
import { readDeclaredSettings } from '../../engine/strategyTools';
import { CRITERIA, combinations, rangeValues, type Mt5Report, type OptimizeCriterion } from '../../engine/mt5Report';
import {
  bakeInputs, describeTesterRun, isStrategyCode, runOptimization, runStrategyTest,
  type OptimizationPass, type TestOutcome,
} from '../../engine/testerRun';

const UP = '#089981', DOWN = '#F23645';

export interface TesterSymbol { provider: ProviderId; symbol: string; displayName: string }

interface Props {
  open: boolean;
  onClose: () => void;
  scripts: CustomScript[];
  initialScriptId?: string | null;
  settings: StrategyTesterSettings;
  onUpdateSettings: (s: StrategyTesterSettings) => void;
  /** The chart's market. Only used to offer "Show on chart" and to start the download sheet there; tests never read the chart. */
  chart: TesterSymbol & { timeframe: Timeframe };
  /** Strategies saved in Explore and strategies that were backtested before: all can be picked here. */
  library?: LibraryStrategy[];
  onSave?: (p: {
    scriptId: string; name: string; code: string; description: string; screenshot: string | null; result: PineExecutionResult;
    context: { symbol: string; timeframe: string; bars: number; first: number; last: number };
  }) => Promise<void>;
  onOpenAi?: () => void;
  onShowOnChart?: (scriptId: string) => void;
  isOnChart?: (scriptId: string) => boolean;
}

type Tab = 'settings' | 'report' | 'graph' | 'trades' | 'optimize' | 'journal';

const num = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
const day = (t: number) => (t ? new Date(t).toISOString().slice(0, 10) : '–');
const dt = (t: number) => (t ? new Date(t).toISOString().slice(0, 16).replace('T', ' ') : '–');
const sgn = (n: number) => (n > 0 ? UP : n < 0 ? DOWN : undefined);

const field = 'w-full rounded-xl bg-fill px-3 py-2.5 text-[15px] text-ink outline-none focus:ring-2 focus:ring-accent/50';
const label = 'mb-1 block text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3';

/* ------------------------------------------------------------------ small pieces */

const Row: React.FC<{ k: string; v: React.ReactNode; color?: string }> = ({ k, v, color }) => (
  <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-2 last:border-0">
    <span className="text-[13px] text-ink-2">{k}</span>
    <span className="text-right text-[14px] font-semibold tabular-nums text-ink" style={color ? { color } : undefined}>{v}</span>
  </div>
);

const Card: React.FC<{ title?: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="ui-card px-4 py-3">
    {title && <h3 className="mb-1 text-[11px] font-bold uppercase tracking-[0.09em] text-ink-3">{title}</h3>}
    {children}
  </section>
);

/** Balance + equity, the two lines of the MT5 Graph tab. Touch or hover to read a candle. */
const BalanceChart: React.FC<{ report: Mt5Report }> = ({ report }) => {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const pts = useMemo(() => {
    const step = Math.max(1, Math.floor(report.curve.length / 700));
    return report.curve.filter((_, i) => i % step === 0 || i === report.curve.length - 1);
  }, [report]);
  const W = 1000, H = 320, P = 6;
  const all = pts.flatMap((p) => [p.balance, p.equity]).concat(report.deposit);
  const lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1;
  const x = (i: number) => P + (i / Math.max(1, pts.length - 1)) * (W - 2 * P);
  const y = (v: number) => H - P - ((v - lo) / span) * (H - 2 * P);
  const line = (k: 'balance' | 'equity') => pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`).join(' ');
  const cur = hover != null ? pts[hover] : pts[pts.length - 1];
  const move = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setHover(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1)))));
  };
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
        <span className="font-semibold text-ink-2">{dt(cur.time)}</span>
        <span className="flex items-center gap-1.5"><i className="inline-block h-0.5 w-4" style={{ background: '#2962FF' }} />Balance <b className="tabular-nums text-ink">{num(cur.balance)}</b></span>
        <span className="flex items-center gap-1.5"><i className="inline-block h-0.5 w-4" style={{ background: UP }} />Equity <b className="tabular-nums text-ink">{num(cur.equity)}</b></span>
      </div>
      <svg
        ref={ref} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-[260px] w-full touch-pan-y rounded-xl bg-fill"
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} role="img" aria-label="Balance and equity"
      >
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="currentColor" strokeOpacity="0.08" vectorEffect="non-scaling-stroke" />)}
        <line x1="0" x2={W} y1={y(report.deposit)} y2={y(report.deposit)} stroke="currentColor" strokeOpacity="0.3" strokeDasharray="6 6" vectorEffect="non-scaling-stroke" />
        <path d={line('equity')} fill="none" stroke={UP} strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <path d={line('balance')} fill="none" stroke="#2962FF" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="currentColor" strokeOpacity="0.4" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="mt-1 flex justify-between text-[11px] text-ink-3"><span>{num(lo)}</span><span>deposit {num(report.deposit, 0)} (dashed)</span><span>{num(hi)}</span></div>
    </div>
  );
};

export interface LibraryStrategy {
  key: string;
  scriptId: string;
  name: string;
  code: string;
  source: 'explore' | 'backtested';
}

interface StrategyOption { id: string; name: string; group: string; script: CustomScript }

/* ------------------------------------------------------------------ main */

export const StrategyTesterSheet: React.FC<Props> = ({
  open, onClose, scripts, initialScriptId, settings, onUpdateSettings, chart, library = [], onSave, onOpenAi, onShowOnChart, isOnChart,
}) => {
  // Every strategy there is: the editor's scripts, then the ones saved in Explore, then the ones backtested before.
  const strategies = useMemo<StrategyOption[]>(() => {
    const list: StrategyOption[] = scripts.filter((s) => isStrategyCode(s.code)).map((s) => ({ id: s.id, name: s.name, group: 'Pine editor', script: s }));
    const seen = new Set(list.map((o) => o.script.code.trim()));
    const ids = new Set(scripts.map((s) => s.id));
    for (const source of ['explore', 'backtested'] as const) {
      for (const l of library.filter((x) => x.source === source)) {
        const code = l.code.trim();
        if (!isStrategyCode(l.code) || ids.has(l.scriptId) || seen.has(code)) continue;
        seen.add(code);
        list.push({ id: `lib:${l.key}`, name: l.name, group: source === 'explore' ? 'Saved in Explore' : 'Backtested before', script: { id: l.scriptId, name: l.name, code: l.code, enabledOnSlots: [], updatedAt: 0 } });
      }
    }
    return list;
  }, [scripts, library]);
  const [scriptId, setScriptId] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyMarket, setHistoryMarket] = useState<StoredMarket | undefined>(undefined);
  const [dataError, setDataError] = useState<string | null>(null);
  const markets = useStoredMarkets();
  const [target, setTarget] = useTesterTarget(markets);
  const [cfg, setCfg] = useState<StrategyTesterSettings>(settings);
  const [metas, setMetas] = useState<PineInputMeta[]>([]);
  const [overrides, setOverrides] = useState<Record<string, unknown>>({});
  const [opt, setOpt] = useState<Record<string, { on: boolean; from: number; to: number; step: number }>>({});
  const [criterion, setCriterion] = useState<OptimizeCriterion>('netProfit');
  const [tab, setTab] = useState<Tab>('settings');
  const [busy, setBusy] = useState<null | 'load' | 'test' | 'optimize'>(null);
  const [progress, setProgress] = useState('');
  const [outcome, setOutcome] = useState<(TestOutcome & { bars: Bar[]; symbol: string; timeframe: string; overrides: Record<string, unknown> }) | null>(null);
  const [passes, setPasses] = useState<OptimizationPass[]>([]);
  const [journal, setJournal] = useState<string[]>([]);
  const [saved, setSaved] = useState<'' | 'saving' | 'done' | string>('');
  const cancel = useRef(false);

  const log = (t: string) => setJournal((j) => [...j.slice(-300), `${new Date().toLocaleTimeString()}  ${t}`]);
  const script = strategies.find((o) => o.id === scriptId)?.script ?? null;

  // Reset when opened: pick the strategy the editor had open. The market, timeframe and period are remembered from last time.
  useEffect(() => {
    if (!open) return;
    const pick = strategies.find((o) => o.id === initialScriptId) ?? strategies[0] ?? null;
    setScriptId(pick?.id ?? initialScriptId ?? '');
    setDataError(null);
    setCfg(settings);
    setTab('settings');
    setSaved('');
    setOutcome(null);
    setPasses([]);
    setOverrides({});
    setOpt({});
    setJournal([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Read the script's inputs (and the capital / fees it declares) when another script is picked.
  useEffect(() => {
    if (!open || !script) { setMetas([]); return; }
    let stale = false;
    setOverrides({});
    setOpt({});
    setCfg((c) => ({ ...c, ...readDeclaredSettings(script.code) }));
    getPineInputs(script.code).then((m) => { if (!stale) setMetas(m); });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scriptId]);

  const valueOf = (m: PineInputMeta) => (m.key in overrides ? overrides[m.key] : script?.inputs?.[m.key] ?? m.defval);
  const numericMetas = metas.filter((m) => (m.type === 'int' || m.type === 'float') && typeof m.defval === 'number');
  const optimizeKeys = numericMetas.filter((m) => opt[m.key]?.on);
  const combos = useMemo(
    () => (optimizeKeys.length ? combinations(optimizeKeys.map((m) => ({ key: m.key, values: rangeValues(opt[m.key].from, opt[m.key].to, opt[m.key].step) }))) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [opt, metas]
  );

  const sameAsChart = !!target && target.provider === chart.provider && target.symbol === chart.symbol;

  /** Loads the candles for the test from the downloaded history (never from the chart). */
  const prepare = async (): Promise<PreparedTest> => {
    if (!target) throw new NoDataError('No downloaded market data yet. Open Menu → Historical Data, pick a market and download it.');
    setBusy('load');
    setProgress('Loading downloaded candles …');
    const prep = await prepareTest(target);
    const first = prep.bars[0].time, last = prep.bars[prep.bars.length - 1].time;
    const src = prep.sourceTfMs === prep.spec.ms ? 'stored' : `built from the stored ${prep.sourceTfMs >= 3_600_000 ? `${prep.sourceTfMs / 3_600_000}h` : `${prep.sourceTfMs / 60_000}m`}`;
    log(`Data: ${marketLabel(prep.market.provider, prep.market.symbol)} · ${prep.spec.label} · ${prep.bars.length.toLocaleString()} candles ${day(first)} → ${day(last)} (${src} candles from this device; the chart is not used).`);
    prep.notes.forEach((n) => log(n));
    return prep;
  };

  const explainDataError = (e: unknown): boolean => {
    if (e instanceof NoDataError) { setDataError(e.message); setTab('settings'); log(`ERROR  ${e.message}`); return true; }
    return false;
  };

  const settingsToRun = (): StrategyTesterSettings => ({ ...cfg });

  const start = async () => {
    if (!script || busy) return;
    cancel.current = false;
    setSaved('');
    setDataError(null);
    setBusy('test');
    setProgress('Preparing …');
    try {
      const prep = await prepare();
      const bars = prep.bars;
      if (cancel.current) { log('Stopped.'); return; }
      setBusy('test');
      setProgress(`Running ${script.name} on ${bars.length.toLocaleString()} candles …`);
      await new Promise((r) => setTimeout(r, 30));
      onUpdateSettings(cfg);
      const out = await runStrategyTest({
        scriptId: script.id, scriptName: script.name, code: script.code, bars, symbol: prep.market.symbol.replace(/^frx|^DUKA:/, ''), timeframe: prep.spec.pine,
        settings: settingsToRun(), inputs: { ...(script.inputs ?? {}), ...overrides }, feed: prep.feed,
      });
      if (prep.feed.used.size) log(`Also read from the downloaded data: ${[...prep.feed.used].join(', ')} (request.security).`);
      if (out.result.error) {
        log(`ERROR  ${out.result.error}`);
        if (/downloaded data|Historical Data|only .* candles and bigger/.test(out.result.error)) setDataError(out.result.error);
        setOutcome(null);
        setTab(/downloaded data|Historical Data|only .* candles and bigger/.test(out.result.error) ? 'settings' : 'journal');
        return;
      }
      if (!out.report) {
        log('The script compiled but is not a strategy: add strategy(...) with strategy.entry / strategy.exit.');
        setOutcome(null);
        setTab('journal');
        return;
      }
      (out.result.logs ?? []).filter((l) => l.level !== 'error').slice(0, 20).forEach((l) => log(`${l.level}: ${l.text}`));
      log(`Test finished in ${(out.ms / 1000).toFixed(1)} s: ${out.report.totalTrades} trades, net profit ${num(out.report.netProfit)}.`);
      if (out.report.totalTrades === 0) log('No trades were opened. Check the entry conditions, the period and the timeframe.');
      setOutcome({ ...out, bars, symbol: marketTicker(prep.market.symbol), timeframe: prep.spec.id, overrides: { ...overrides } });
      setTab('report');
    } catch (e) {
      if (!explainDataError(e)) { log(`ERROR  ${e instanceof Error ? e.message : String(e)}`); setTab('journal'); }
    } finally {
      setBusy(null);
      setProgress('');
    }
  };

  const optimize = async () => {
    if (!script || busy || combos.length === 0) return;
    cancel.current = false;
    setDataError(null);
    setBusy('optimize');
    setPasses([]);
    try {
      const prep = await prepare();
      const bars = prep.bars;
      if (cancel.current) { log('Stopped.'); return; }
      setBusy('optimize');
      onUpdateSettings(cfg);
      log(`Optimization: ${combos.length} passes by ${CRITERIA.find((c) => c.id === criterion)?.label.toLowerCase()} …`);
      const res = await runOptimization(
        { scriptId: script.id, scriptName: script.name, code: script.code, bars, symbol: prep.market.symbol.replace(/^frx|^DUKA:/, ''), timeframe: prep.spec.pine, settings: settingsToRun(), inputs: { ...(script.inputs ?? {}), ...overrides }, feed: prep.feed },
        combos, criterion,
        { isCancelled: () => cancel.current, onPass: (_p, done, total) => setProgress(`Optimization pass ${done} of ${total}`) },
      );
      setPasses(res);
      log(`Optimization finished: ${res.length} passes${cancel.current ? ' (stopped early)' : ''}.`);
      setTab('optimize');
    } catch (e) {
      if (!explainDataError(e)) { log(`ERROR  ${e instanceof Error ? e.message : String(e)}`); setTab('journal'); }
    } finally {
      setBusy(null);
      setProgress('');
    }
  };

  const usePass = (p: OptimizationPass) => {
    setOverrides((o) => ({ ...o, ...p.params }));
    setTab('settings');
    log(`Inputs set from pass #${p.n}. Tap Start to run them.`);
  };

  const saveToExplore = async () => {
    if (!outcome || !script || !onSave || saved === 'saving') return;
    setSaved('saving');
    try {
      const baked = bakeInputs(outcome.code, outcome.overrides);
      if (baked.missing.length) log(`Could not write ${baked.missing.join(', ')} into the saved script (not a plain input default).`);
      const r = outcome.report!;
      await onSave({
        scriptId: script.id, name: script.name, code: baked.code,
        description: describeTesterRun(script.name, r, { symbol: outcome.symbol, timeframe: outcome.timeframe }),
        screenshot: null, result: outcome.result,
        context: { symbol: outcome.symbol, timeframe: outcome.timeframe, bars: outcome.bars.length, first: outcome.bars[0]?.time ?? 0, last: outcome.bars[outcome.bars.length - 1]?.time ?? 0 },
      });
      setSaved('done');
      log('Saved to Explore → Strategies.');
    } catch (e) {
      setSaved(e instanceof Error ? e.message : 'Could not save');
    }
  };

  const r = outcome?.report ?? null;
  const tabs: [Tab, string][] = [['settings', 'Settings'], ['report', 'Report'], ['graph', 'Graph'], ['trades', 'Trades'], ...(passes.length ? [['optimize', `Optimization`] as [Tab, string]] : []), ['journal', 'Journal']];
  const [showAll, setShowAll] = useState(false);

  return (
    <>
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[70] flex flex-col bg-page"
          initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }}
          transition={{ type: 'spring', damping: 30, stiffness: 320 }}
        >
          {/* header */}
          <div className="flex items-center justify-between px-3 pb-1 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <div className="flex items-center gap-1">
              <button type="button" aria-label="Close" onClick={() => { cancel.current = true; onClose(); }} className="rounded-full p-2.5 text-ink active:scale-90 transition-transform"><X className="h-6 w-6" /></button>
              <div className="flex items-center gap-2 text-[17px] font-bold tracking-tight text-ink"><FlaskConical className="h-5 w-5" style={{ color: UP }} /> Strategy Tester</div>
            </div>
            {onOpenAi && (
              <button type="button" onClick={onOpenAi} className="flex items-center gap-1.5 rounded-xl bg-accent/10 px-3 py-2 text-[14px] font-semibold text-accent active:scale-95 transition-transform">
                <Sparkles className="h-4 w-4" /> AI
              </button>
            )}
          </div>

          {/* tabs */}
          <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line px-3 pb-2">
            {tabs.map(([id, text]) => (
              <button key={id} type="button" onClick={() => setTab(id)} className={`shrink-0 rounded-lg px-3.5 py-2 text-[13.5px] font-semibold transition-colors ${tab === id ? 'bg-surface text-ink shadow-sm' : 'text-ink-2'}`}>
                {text}
              </button>
            ))}
          </div>

          {/* body */}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-40 pt-3">
            {tab === 'settings' && (
              <>
                {strategies.length === 0 && (
                  <div className="flex gap-2 rounded-xl bg-amber-500/10 p-3 text-[13px] text-ink">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                    <span>There is no strategy yet. The tester runs scripts that start with <b>strategy(…)</b>. Paste one into the Pine editor, build one with the AI Backtester, or save one to Explore, then come back.</span>
                  </div>
                )}
                <Card title="Strategy">
                  <label className={label}>Expert (script)</label>
                  <select className={field} value={scriptId} onChange={(e) => setScriptId(e.target.value)}>
                    {strategies.length === 0 && <option value="">No strategies</option>}
                    {['Pine editor', 'Saved in Explore', 'Backtested before'].map((g) => {
                      const items = strategies.filter((o) => o.group === g);
                      return items.length ? <optgroup key={g} label={g}>{items.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</optgroup> : null;
                    })}
                  </select>
                </Card>

                {dataError && (
                  <div className="flex flex-col gap-2 rounded-xl bg-[#F23645]/10 p-3 text-[13px] leading-5 text-ink" data-testid="data-error">
                    <span className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F23645]" /><span>{dataError}</span></span>
                    <button type="button" onClick={() => { setHistoryMarket(undefined); setHistoryOpen(true); }} className="self-start rounded-lg bg-accent px-3 py-1.5 text-[13px] font-bold text-white">Open Historical Data</button>
                  </div>
                )}
                <Card title="Market and period (downloaded data only)">
                  <TesterTargetPicker
                    markets={markets} target={target} onChange={(t) => { setTarget(t); setDataError(null); }}
                    onDownload={(m) => { setHistoryMarket(m); setHistoryOpen(true); }}
                  />
                  <p className="mt-2 text-[12px] leading-5 text-ink-3">Modeling: bar by bar on the downloaded candles, orders fill on candle prices. Higher timeframes read by the script use only candles that have already closed, so there is no look-ahead.</p>
                </Card>

                <Card title="Account and costs">
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className={label}>Initial deposit</label><input inputMode="decimal" className={field} value={cfg.initialCapital} onChange={(e) => setCfg({ ...cfg, initialCapital: Number(e.target.value) || 0 })} /></div>
                    <div>
                      <label className={label}>Order size</label>
                      <div className="flex gap-1.5">
                        <input inputMode="decimal" className={field} value={cfg.orderSizeValue} onChange={(e) => setCfg({ ...cfg, orderSizeValue: Number(e.target.value) || 0 })} />
                        <select className={`${field} !w-[88px] shrink-0 !px-2`} value={cfg.orderSizeType} onChange={(e) => setCfg({ ...cfg, orderSizeType: e.target.value as StrategyTesterSettings['orderSizeType'] })}>
                          <option value="percent_equity">% eq.</option><option value="cash">cash</option><option value="qty">units</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className={label}>Commission</label>
                      <div className="flex gap-1.5">
                        <input inputMode="decimal" className={field} value={cfg.commissionValue} onChange={(e) => setCfg({ ...cfg, commissionValue: Number(e.target.value) || 0 })} />
                        <select className={`${field} !w-[88px] shrink-0 !px-2`} value={cfg.commissionType} onChange={(e) => setCfg({ ...cfg, commissionType: e.target.value as StrategyTesterSettings['commissionType'] })}>
                          <option value="percent">%</option><option value="fixed">/order</option><option value="per_unit">/unit</option>
                        </select>
                      </div>
                    </div>
                    <div><label className={label}>Slippage (ticks)</label><input inputMode="numeric" className={field} value={cfg.slippageTicks} onChange={(e) => setCfg({ ...cfg, slippageTicks: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></div>
                  </div>
                  <p className="mt-2 text-[12px] leading-5 text-ink-3">These values are written into the script’s strategy(…) line for the test, so the result matches TradingView with the same properties.</p>
                </Card>

                <Card title={`Inputs${metas.length ? ` (${metas.length})` : ''}`}>
                  {metas.length === 0 ? (
                    <p className="py-1 text-[13px] text-ink-3">This script has no input.*() settings.</p>
                  ) : (
                    <div className="space-y-3">
                      {metas.map((m) => {
                        const v = valueOf(m);
                        const o = opt[m.key];
                        const numeric = numericMetas.includes(m);
                        const set = (x: unknown) => setOverrides((p) => ({ ...p, [m.key]: x }));
                        return (
                          <div key={m.key}>
                            <div className="flex items-center justify-between gap-2">
                              <label className="min-w-0 truncate text-[13px] font-medium text-ink" title={m.tooltip}>{m.name}</label>
                              {numeric && (
                                <label className="flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-ink-2">
                                  <input type="checkbox" checked={!!o?.on} onChange={(e) => {
                                    const d = Number(m.defval);
                                    const step = m.type === 'int' ? Math.max(1, Math.round(Math.abs(d) / 5) || 1) : Number((Math.abs(d) / 5 || 0.1).toPrecision(2));
                                    setOpt((p) => ({ ...p, [m.key]: { on: e.target.checked, from: o?.from ?? Math.max(m.minval ?? -Infinity, d - step * 2), to: o?.to ?? d + step * 2, step: o?.step ?? step } }));
                                  }} /> Optimize
                                </label>
                              )}
                            </div>
                            <div className="mt-1">
                              {m.options && m.options.length ? (
                                <select className={field} value={String(v)} onChange={(e) => set(e.target.value)}>{m.options.map((x) => <option key={x}>{x}</option>)}</select>
                              ) : m.type === 'bool' ? (
                                <label className="flex items-center gap-2 text-[14px] text-ink"><input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} /> {v ? 'On' : 'Off'}</label>
                              ) : numeric ? (
                                o?.on ? (
                                  <div className="grid grid-cols-3 gap-2">
                                    {(['from', 'to', 'step'] as const).map((f) => (
                                      <div key={f}><span className="text-[10.5px] uppercase tracking-wider text-ink-3">{f === 'from' ? 'Start' : f === 'to' ? 'Stop' : 'Step'}</span>
                                        <input inputMode="decimal" className={field} value={o[f]} onChange={(e) => setOpt((p) => ({ ...p, [m.key]: { ...o, [f]: Number(e.target.value) || 0 } }))} /></div>
                                    ))}
                                  </div>
                                ) : (
                                  <input inputMode="decimal" className={field} value={String(v ?? '')} onChange={(e) => set(e.target.value === '' ? m.defval : Number(e.target.value))} />
                                )
                              ) : m.type === 'color' || m.type === 'source' ? (
                                <div className="rounded-xl bg-fill px-3 py-2.5 text-[14px] text-ink-2">{String(v)} <span className="text-[12px] text-ink-3">(change it in the script settings)</span></div>
                              ) : (
                                <input className={field} value={String(v ?? '')} onChange={(e) => set(e.target.value)} />
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {Object.keys(overrides).length > 0 && (
                        <button type="button" onClick={() => setOverrides({})} className="text-[13px] font-semibold text-accent">Reset inputs to the script’s values</button>
                      )}
                    </div>
                  )}
                </Card>

                {optimizeKeys.length > 0 && (
                  <Card title="Optimization">
                    <label className={label}>Optimize for</label>
                    <select className={field} value={criterion} onChange={(e) => setCriterion(e.target.value as OptimizeCriterion)}>
                      {CRITERIA.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                    </select>
                    <p className="mt-2 text-[12px] leading-5 text-ink-3">{combos.length} passes ({optimizeKeys.map((m) => m.name).join(' × ')}). Each pass is a full test, so keep the ranges small. The best result on past data can be pure luck: check it on a different period.</p>
                  </Card>
                )}
              </>
            )}

            {tab !== 'settings' && !r && tab !== 'journal' && tab !== 'optimize' && (
              <div className="ui-card px-6 py-10 text-center">
                <FlaskConical className="mx-auto mb-3 h-8 w-8" style={{ color: UP }} />
                <div className="text-[15px] font-bold text-ink">No test yet</div>
                <p className="mx-auto mt-1 max-w-[280px] text-[12.5px] leading-5 text-ink-3">Choose a strategy on the Settings tab and tap Start.</p>
              </div>
            )}

            {tab === 'report' && r && outcome && (
              <>
                <div className="ui-card px-4 py-4">
                  <div className="text-[12px] text-ink-3">{outcome.symbol} · {outcome.timeframe} · {day(r.from)} → {day(r.to)} · {r.bars.toLocaleString()} candles</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-[30px] font-extrabold tabular-nums tracking-tight" style={{ color: sgn(r.netProfit) }}>{r.netProfit > 0 ? '+' : ''}{num(r.netProfit)}</span>
                    <span className="text-[14px] font-semibold tabular-nums" style={{ color: sgn(r.netProfit) }}>{num((r.netProfit / r.deposit) * 100)}%</span>
                  </div>
                  <div className="text-[12px] text-ink-3">Buy and hold over the same candles: {num(r.buyHoldPct)}%</div>
                </div>
                {r.totalTrades < 30 && (
                  <div className="flex gap-2 rounded-xl bg-amber-500/10 p-3 text-[12.5px] text-ink"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" /> Only {r.totalTrades} trades: a small sample. Do not trust these numbers much.</div>
                )}
                <div className="grid gap-3 min-[700px]:grid-cols-2">
                  <Card title="Results">
                    <Row k="Initial deposit" v={num(r.deposit)} />
                    <Row k="Total net profit" v={num(r.netProfit)} color={sgn(r.netProfit)} />
                    <Row k="Gross profit" v={num(r.grossProfit)} color={UP} />
                    <Row k="Gross loss" v={num(r.grossLoss)} color={r.grossLoss < 0 ? DOWN : undefined} />
                    <Row k="Profit factor" v={r.profitFactor >= 999 ? '∞' : num(r.profitFactor)} />
                    <Row k="Expected payoff" v={num(r.expectedPayoff)} />
                    <Row k="Recovery factor" v={num(r.recoveryFactor)} />
                    <Row k="Sharpe ratio" v={num(r.sharpe)} />
                    <Row k="LR correlation" v={num(r.lrCorrelation)} />
                    <Row k="Commission paid" v={num(r.commissions)} />
                  </Card>
                  <Card title="Drawdown">
                    <Row k="Balance drawdown absolute" v={num(r.balanceDD.absolute)} />
                    <Row k="Balance drawdown maximal" v={`${num(r.balanceDD.maximal)} (${num(r.balanceDD.maximalPct)}%)`} />
                    <Row k="Balance drawdown relative" v={`${num(r.balanceDD.relativePct)}% (${num(r.balanceDD.relative)})`} />
                    <Row k="Equity drawdown absolute" v={num(r.equityDD.absolute)} />
                    <Row k="Equity drawdown maximal" v={`${num(r.equityDD.maximal)} (${num(r.equityDD.maximalPct)}%)`} />
                    <Row k="Equity drawdown relative" v={`${num(r.equityDD.relativePct)}% (${num(r.equityDD.relative)})`} />
                  </Card>
                  <Card title="Trades">
                    <Row k="Total trades" v={r.totalTrades} />
                    <Row k="Short trades (won %)" v={`${r.shortTrades} (${num(r.shortWonPct)}%)`} />
                    <Row k="Long trades (won %)" v={`${r.longTrades} (${num(r.longWonPct)}%)`} />
                    <Row k="Profit trades (% of total)" v={`${r.profitTrades} (${num(r.profitTradesPct)}%)`} />
                    <Row k="Loss trades (% of total)" v={`${r.lossTrades} (${num(r.lossTradesPct)}%)`} />
                    <Row k="Open at the end" v={r.openPositions} />
                  </Card>
                  <Card title="Best and worst">
                    <Row k="Largest profit trade" v={num(r.largestProfit)} color={UP} />
                    <Row k="Largest loss trade" v={num(r.largestLoss)} color={r.largestLoss < 0 ? DOWN : undefined} />
                    <Row k="Average profit trade" v={num(r.avgProfit)} />
                    <Row k="Average loss trade" v={num(r.avgLoss)} />
                    <Row k="Max consecutive wins ($)" v={`${r.maxConsecWins} (${num(r.maxConsecWinsMoney)})`} />
                    <Row k="Max consecutive losses ($)" v={`${r.maxConsecLosses} (${num(r.maxConsecLossesMoney)})`} />
                    <Row k="Maximal consecutive profit (count)" v={`${num(r.maxConsecProfit)} (${r.maxConsecProfitCount})`} />
                    <Row k="Maximal consecutive loss (count)" v={`${num(r.maxConsecLoss)} (${r.maxConsecLossCount})`} />
                    <Row k="Average consecutive wins" v={num(r.avgConsecWins, 1)} />
                    <Row k="Average consecutive losses" v={num(r.avgConsecLosses, 1)} />
                  </Card>
                </div>
              </>
            )}

            {tab === 'graph' && r && <Card><BalanceChart report={r} /></Card>}

            {tab === 'trades' && r && (
              <Card title={`Deals (${r.deals.length})`}>
                {r.deals.length === 0 ? <p className="py-2 text-[13px] text-ink-3">No trades.</p> : (
                  <div className="divide-y divide-line/60">
                    {(showAll ? r.deals : r.deals.slice(-150)).map((d) => (
                      <div key={d.n} className="py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                            <span className="rounded-md px-1.5 py-0.5 text-[11px] font-bold uppercase text-white" style={{ background: d.side === 'buy' ? UP : DOWN }}>{d.side}</span>
                            #{d.n} <span className="font-normal text-ink-3">× {Number(d.volume.toPrecision(4))}</span>
                          </span>
                          <span className="text-[14px] font-bold tabular-nums" style={{ color: sgn(d.profit) }}>{d.profit > 0 ? '+' : ''}{num(d.profit)}</span>
                        </div>
                        <div className="mt-0.5 flex justify-between gap-2 text-[11.5px] tabular-nums text-ink-3">
                          <span>{dt(d.entryTime)} @ {Number(d.entryPrice.toPrecision(7))}</span>
                          <span>{d.open ? 'open' : `${dt(d.exitTime)} @ ${Number(d.exitPrice.toPrecision(7))}`}</span>
                        </div>
                        <div className="flex justify-between text-[11.5px] text-ink-3"><span className="truncate">{d.comment}</span><span className="tabular-nums">balance {num(d.balance)}</span></div>
                      </div>
                    ))}
                  </div>
                )}
                {!showAll && r.deals.length > 150 && <button type="button" onClick={() => setShowAll(true)} className="mt-2 text-[13px] font-semibold text-accent">Show all {r.deals.length} deals</button>}
              </Card>
            )}

            {tab === 'optimize' && (
              <Card title={`Optimization results (${passes.length})`}>
                <div className="divide-y divide-line/60">
                  {passes.slice(0, 100).map((p) => (
                    <div key={p.n} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold text-ink">{Object.entries(p.params).map(([k, v]) => `${metas.find((m) => m.key === k)?.name ?? k} ${v}`).join(' · ')}</div>
                        <div className="text-[11.5px] tabular-nums text-ink-3">{p.error ? p.error : `${p.trades} trades · PF ${p.profitFactor >= 999 ? '∞' : num(p.profitFactor)} · DD ${num(p.drawdownPct, 1)}% · win ${num(p.winRate, 0)}%`}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-[14px] font-bold tabular-nums" style={{ color: sgn(p.netProfit) }}>{num(p.netProfit, 0)}</span>
                        {!p.error && <button type="button" onClick={() => usePass(p)} className="rounded-lg bg-accent/10 px-2.5 py-1.5 text-[12px] font-semibold text-accent">Use</button>}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {tab === 'journal' && (
              <Card title="Journal">
                {journal.length === 0 ? <p className="py-2 text-[13px] text-ink-3">Nothing yet.</p> : (
                  <div className="space-y-1 font-mono text-[12px] leading-5">
                    {journal.map((l, i) => <div key={i} className={/ERROR/.test(l) ? 'text-[#F23645]' : 'text-ink-2'}>{l}</div>)}
                  </div>
                )}
              </Card>
            )}
          </div>

          {/* action bar */}
          <div className="absolute inset-x-0 bottom-0 border-t border-line bg-surface/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
            {busy ? (
              <div className="flex items-center gap-3">
                <Loader2 className="h-5 w-5 shrink-0 animate-spin text-accent" />
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{progress || 'Working …'}</span>
                <button type="button" onClick={() => { cancel.current = true; }} className="flex items-center gap-1.5 rounded-xl bg-[#F23645]/10 px-3.5 py-2.5 text-[14px] font-semibold text-[#F23645]"><Square className="h-3.5 w-3.5" fill="currentColor" /> Stop</button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" disabled={!script || !target} onClick={start} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-[15px] font-bold text-white shadow-[0_6px_16px_-6px_rgba(41,98,255,0.8)] active:scale-[0.98] disabled:opacity-40">
                  <Play className="h-4 w-4" fill="currentColor" /> Start
                </button>
                {optimizeKeys.length > 0 && (
                  <button type="button" onClick={optimize} className="flex items-center justify-center gap-2 rounded-xl bg-fill px-4 py-3 text-[15px] font-bold text-ink active:scale-[0.98]"><Zap className="h-4 w-4" /> Optimize ({combos.length})</button>
                )}
                {r && onSave && (
                  <button type="button" onClick={saveToExplore} disabled={saved === 'saving'} className="flex items-center justify-center gap-2 rounded-xl bg-fill px-4 py-3 text-[15px] font-bold text-ink active:scale-[0.98]">
                    {saved === 'done' ? <Check className="h-4 w-4" style={{ color: UP }} /> : saved === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    {saved === 'done' ? 'Saved' : 'Save to Explore'}
                  </button>
                )}
                {r && script && onShowOnChart && sameAsChart && scripts.some((x) => x.id === script.id) && (
                  <button type="button" onClick={() => onShowOnChart(script.id)} className="flex items-center justify-center gap-2 rounded-xl bg-fill px-4 py-3 text-[15px] font-bold text-ink active:scale-[0.98]">
                    {isOnChart?.(script.id) ? <><Square className="h-3.5 w-3.5" fill="currentColor" /> Remove from chart</> : <><Plus className="h-4 w-4" /> Show on chart</>}
                  </button>
                )}
              </div>
            )}
            {saved && saved !== 'saving' && saved !== 'done' && <div className="mt-2 text-[12.5px] text-[#F23645]">{saved}</div>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
    <HistoryDataSheet
      open={historyOpen} onClose={() => setHistoryOpen(false)}
      provider={historyMarket?.provider ?? target?.provider ?? chart.provider} symbol={historyMarket?.symbol ?? target?.symbol ?? chart.symbol}
      displayName={historyMarket ? marketLabel(historyMarket.provider, historyMarket.symbol) : target ? marketLabel(target.provider, target.symbol) : chart.displayName}
      startWithGiven={!!(historyMarket ?? target)}
    />
    </>
  );
};

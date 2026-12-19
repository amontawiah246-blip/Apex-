import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  FlaskConical,
  CloudUpload,
  Copy,
  FilePlus2,
  FolderOpen,
  Info,
  MoreHorizontal,
  Pencil,
  Play,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { CustomScript, PineExecutionResult, StrategyTesterSettings } from '../../types/trading';
import { PineAiChat } from './PineAiChat';
import { listStoredMarkets, spanFor } from '../../services/historyStore';
import { runStrategyTest } from '../../engine/testerRun';
import { NoDataError, prepareTest } from '../../engine/storedFeed';
import { getSavedTarget, resolveTarget } from '../../engine/testerTarget';
import { MT5_TFS, canBuild, tfById } from '../../utils/timeframes';
import { marketLabel, marketTicker, loadCatalog } from '../../utils/marketCatalog';
import { StrategyTesterSheet, type LibraryStrategy, type TesterSymbol } from './StrategyTesterSheet';
import type { Timeframe } from '../../types/trading';
import type { LibraryScript } from '../../engine/libraryContext';

/** The title a script declares: indicator("My RSI") / strategy(title="x"). */
export function titleFromCode(code: string): string | null {
  const m = /(?:^|[^.\w])(?:indicator|strategy|study)\s*\(\s*(?:title\s*=\s*)?(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/.exec(code);
  const t = (m?.[1] ?? m?.[2] ?? '').trim();
  return t || null;
}
const PLACEHOLDER_NAME = /^(untitled script|my indicator|my strategy|custom script( \d+)?)$/i;

interface PineEditorSheetProps {
  open: boolean;
  scripts: CustomScript[];
  activeSlotId: string;
  /** Latest results of scripts running on the active chart (any script id). */
  results: PineExecutionResult[];
  initialScriptId?: string | null;
  onClose: () => void;
  onSaveScript: (script: CustomScript) => void;
  onCreateScript: (script: CustomScript) => void;
  onDeleteScript: (id: string) => void;
  onToggleOnSlot: (scriptId: string) => void;
  /** Text snapshot of the active chart (symbol, bars, indicators, script results) for the AI. */
  getChartContext?: () => string;
  /** PNG data URL of the active chart, for vision models. */
  capturePng?: () => string | null;
  /** Open the AI chat as soon as the sheet opens (used by "Edit with AI" in Explore). */
  initialAiOpen?: boolean;
  onSendToExplore?: (p: { scriptId: string; name: string; code: string; description: string; screenshot: string | null }) => Promise<void>;
  /** Open the Strategy Backtester as soon as the sheet opens (used by "Test again" in Explore). */
  initialBacktestOpen?: boolean;
  strategySettings?: StrategyTesterSettings;
  onUpdateStrategySettings?: (s: StrategyTesterSettings) => void;
  /** What the active chart holds (symbol, timeframe, candle count and range) for the backtest report. */
  getBarInfo?: () => { bars: number; first?: number; last?: number; symbol: string; timeframe: string };
  onSaveBacktest?: (p: {
    scriptId: string; name: string; code: string; description: string; screenshot: string | null; result: PineExecutionResult;
    context?: { symbol: string; timeframe: string; bars: number; first: number; last: number };
  }) => Promise<void>;
  /** Save puts the script in the Explore library (an indicator or a strategy). Resolves when it is stored. */
  onSaveToExplore?: (p: { scriptId: string; name: string; code: string }) => Promise<void>;
  /** Scripts saved in Explore: both AI chats search them and build from their code. */
  aiLibrary?: LibraryScript[];
  /** Compiles the code against the active chart's candles without putting it on the chart. */
  onCompile?: (code: string, name: string) => Promise<PineExecutionResult | null>;
  /** Everything the MT5-style Strategy Tester needs from the app. */
  tester?: {
    /** The chart's market: used only to offer "Show on chart". Backtests never read the chart's candles. */
    chart: TesterSymbol & { timeframe: Timeframe };
    /** Strategies from Explore and from earlier backtests, offered in the tester's strategy list. */
    library?: LibraryStrategy[];
  };
}

const INDICATOR_TEMPLATE = `//@version=6
indicator("My indicator", overlay=true)

length = input.int(20, "Length")
src = input.source(close, "Source")

basis = ta.sma(src, length)
plot(basis, "SMA", color=color.blue, linewidth=2)
`;

const STRATEGY_TEMPLATE = `//@version=6
strategy("My strategy", overlay=true)

fastLen = input.int(9, "Fast EMA")
slowLen = input.int(21, "Slow EMA")

fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
plot(fast, "Fast", color=color.blue)
plot(slow, "Slow", color=color.orange)

if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.close("Long")
`;

const SWING_TEMPLATE = `//@version=6
indicator("Swing highs & lows", overlay=true)

left  = input.int(5, "Left bars")
right = input.int(5, "Right bars")

ph = ta.pivothigh(high, left, right)
pl = ta.pivotlow(low, left, right)

plotshape(not na(ph), style=shape.triangledown, location=location.abovebar, color=color.red, text="H")
plotshape(not na(pl), style=shape.triangleup, location=location.belowbar, color=color.green, text="L")
`;

const BANDS_TEMPLATE = `//@version=6
indicator("Bollinger + RSI filter", overlay=true)

[mid, upper, lower] = ta.bb(close, 20, 2)
rsi = ta.rsi(close, 14)

plot(mid, "Basis", color=color.gray)
p1 = plot(upper, "Upper", color=color.new(color.blue, 30))
p2 = plot(lower, "Lower", color=color.new(color.blue, 30))

buy  = close < lower and rsi < 30
sell = close > upper and rsi > 70
plotshape(buy,  style=shape.triangleup,   location=location.belowbar, color=color.green, text="Buy")
plotshape(sell, style=shape.triangledown, location=location.abovebar, color=color.red,   text="Sell")
bgcolor(buy ? color.new(color.green, 88) : sell ? color.new(color.red, 88) : na)
`;

const TEMPLATES: { label: string; name: string; code: string }[] = [
  { label: 'Indicator', name: 'My indicator', code: INDICATOR_TEMPLATE },
  { label: 'Strategy', name: 'My strategy', code: STRATEGY_TEMPLATE },
  { label: 'Swing highs & lows', name: 'Swing highs & lows', code: SWING_TEMPLATE },
  { label: 'Bollinger + RSI signals', name: 'Bollinger + RSI filter', code: BANDS_TEMPLATE },
];

const KEYWORDS = /\b(if|else|for|to|by|while|break|continue|var|varip|and|or|not|true|false|na|int|float|bool|string|color|series|simple|const)\b/;

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function highlightLine(line: string): string {
  const commentAt = (() => {
    let q: string | null = null;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '\\') i++;
        else if (c === q) q = null;
      } else if (c === '"' || c === "'") q = c;
      else if (c === '/' && line[i + 1] === '/') return i;
    }
    return -1;
  })();
  const code = commentAt >= 0 ? line.slice(0, commentAt) : line;
  const comment = commentAt >= 0 ? line.slice(commentAt) : '';
  const re = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(#[0-9a-fA-F]{6,8}\b)|(\b\d+\.?\d*(?:[eE][+-]?\d+)?\b)|\b((?:ta|math|str|color|strategy|input|request|array|plot|shape|location|barstate|syminfo|timeframe)\.[A-Za-z_][A-Za-z0-9_]*)|([A-Za-z_][A-Za-z0-9_]*)(?=\()|([A-Za-z_][A-Za-z0-9_]*)/g;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    out += escapeHtml(code.slice(last, m.index));
    const [tok, str, hex, numTok, ns, fn, word] = m;
    if (str) out += `<span class="pn-str">${escapeHtml(str)}</span>`;
    else if (hex) out += `<span class="pn-num">${hex}</span>`;
    else if (numTok) out += `<span class="pn-num">${numTok}</span>`;
    else if (ns) out += `<span class="pn-ns">${escapeHtml(ns)}</span>`;
    else if (fn) out += `<span class="pn-fn">${escapeHtml(fn)}</span>`;
    else if (word && KEYWORDS.test(word)) out += `<span class="pn-kw">${escapeHtml(word)}</span>`;
    else out += escapeHtml(tok);
    last = m.index + tok.length;
  }
  out += escapeHtml(code.slice(last));
  if (comment) out += `<span class="pn-cm">${escapeHtml(comment)}</span>`;
  return out;
}

const LINE_H = 22;

export const PineEditorSheet: React.FC<PineEditorSheetProps> = ({
  open, scripts, activeSlotId, results, initialScriptId, onClose, onSaveScript, onCreateScript, onDeleteScript, onToggleOnSlot, getChartContext, capturePng, initialAiOpen, onSendToExplore,
  initialBacktestOpen, strategySettings, onUpdateStrategySettings, getBarInfo, onSaveBacktest, onSaveToExplore, onCompile, tester, aiLibrary,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [menu, setMenu] = useState<null | 'script' | 'more' | 'new' | 'open'>(null);
  const [renaming, setRenaming] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(true);
  const [savedFlash, setSavedFlash] = useState(false);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const saveTimer = useRef<number | null>(null);
  const lastSaved = useRef('');
  const [aiOpen, setAiOpen] = useState(false);
  const [btOpen, setBtOpen] = useState(false);
  const [testerOpen, setTesterOpen] = useState(false);
  const [compileResult, setCompileResult] = useState<PineExecutionResult | null>(null);
  const [compiling, setCompiling] = useState(false);
  const [saveNote, setSaveNote] = useState<{ ok: boolean; text: string } | null>(null);

  // Always-fresh values for the AI loop, which runs across many awaits.
  const resultsRef = useRef(results); resultsRef.current = results;
  const scriptsRef = useRef(scripts); scriptsRef.current = scripts;
  const codeRef = useRef(code); codeRef.current = code;
  const nameRef = useRef(name); nameRef.current = name;
  const selRef = useRef(selectedId); selRef.current = selectedId;
  /** Candles the last chat backtest really used (the stored history), when that is more than the chart holds. */
  const btInfoRef = useRef<{ bars: number; first?: number; last?: number; symbol: string; timeframe: string } | null>(null);
  const slotRef = useRef(activeSlotId); slotRef.current = activeSlotId;
  const ctxRef = useRef(getChartContext); ctxRef.current = getChartContext;
  const pngRef = useRef(capturePng); pngRef.current = capturePng;
  const exploreRef = useRef(onSendToExplore); exploreRef.current = onSendToExplore;
  const libRef = useRef(aiLibrary); libRef.current = aiLibrary;
  const saveBtRef = useRef(onSaveBacktest); saveBtRef.current = onSaveBacktest;

  const script = scripts.find((s) => s.id === selectedId) || null;

  // Pick a script when the sheet opens.
  useEffect(() => {
    if (!open) return;
    const pick = scripts.find((s) => s.id === initialScriptId) || scripts[0] || null;
    setMenu(null);
    setRenaming(false);
    setAiOpen(!!initialAiOpen);
    setBtOpen(false);
    setTesterOpen(!!initialBacktestOpen && !!tester);
    setBtOpen(!!initialBacktestOpen && !tester);
    setCompileResult(null);
    setSaveNote(null);
    if (pick) {
      setSelectedId(pick.id);
      setCode(pick.code);
      setName(pick.name);
      lastSaved.current = pick.code;
    } else {
      createFrom(INDICATOR_TEMPLATE, 'Untitled script');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const createFrom = (tplCode: string, tplName: string) => {
    const s: CustomScript = { id: `script_${Date.now()}`, name: tplName, code: tplCode, enabledOnSlots: [], updatedAt: Date.now() };
    onCreateScript(s);
    setSelectedId(s.id);
    setCode(s.code);
    setName(s.name);
    lastSaved.current = s.code;
    setMenu(null);
  };

  const openScript = (id: string) => {
    flushSave();
    const s = scripts.find((x) => x.id === id);
    if (!s) return;
    setSelectedId(s.id);
    setCode(s.code);
    setName(s.name);
    lastSaved.current = s.code;
    setMenu(null);
  };

  const flushSave = () => {
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (script && (code !== script.code || name !== script.name)) {
      onSaveScript({ ...script, code, name, updatedAt: Date.now() });
      lastSaved.current = code;
    }
  };

  // Autosave (and live re-run on the chart) shortly after typing stops.
  useEffect(() => {
    if (!open || !script) return;
    if (code === script.code && name === script.name) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      onSaveScript({ ...script, code, name, updatedAt: Date.now() });
      lastSaved.current = code;
      saveTimer.current = null;
    }, 700);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, name, open, selectedId]);

  /**
   * Save = keep the script, check that it compiles, and put it in Explore so it can be attached to a chart any time.
   * A script with an error is still kept (like TradingView) but is not sent to Explore until it compiles.
   */
  const saveNow = async () => {
    if (!script) return;
    // A script still called "Untitled" takes the title it declares in indicator("...") / strategy("...").
    const declared = titleFromCode(codeRef.current);
    const finalName = declared && PLACEHOLDER_NAME.test(nameRef.current.trim()) ? declared : nameRef.current;
    if (finalName !== nameRef.current) { nameRef.current = finalName; setName(finalName); }
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
    onSaveScript({ ...script, code: codeRef.current, name: finalName, updatedAt: Date.now() });
    lastSaved.current = codeRef.current;
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1400);
    setSaveNote(null);
    setConsoleOpen(true);

    let res: PineExecutionResult | null = null;
    if (onCompile) {
      setCompiling(true);
      try { res = await onCompile(codeRef.current, finalName); } catch { res = null; }
      setCompiling(false);
      setCompileResult(res);
      if (res?.error) { setSaveNote({ ok: false, text: 'Saved in the editor, but not sent to Explore: fix the error first.' }); return; }
    }
    if (onSaveToExplore) {
      try {
        await onSaveToExplore({ scriptId: script.id, name: finalName, code: codeRef.current });
        setSaveNote({ ok: true, text: 'Saved to Explore. Open Explore → Indicators and tap “Add to chart” any time.' });
      } catch (e) {
        setSaveNote({ ok: false, text: `Saved in the editor, but Explore failed: ${e instanceof Error ? e.message : 'unknown error'}` });
      }
    }
  };

  const chartResult = results.find((r) => r.scriptId === selectedId) || null;
  const result = chartResult ?? compileResult;
  const isOnChart = !!script && script.enabledOnSlots.includes(activeSlotId);
  const errorLine = useMemo(() => {
    const m = result?.error ? /^Line (\d+):/.exec(result.error) : null;
    return m ? Number(m[1]) : null;
  }, [result]);

  const lines = useMemo(() => code.split('\n'), [code]);
  const highlighted = useMemo(() => lines.map(highlightLine).join('\n') + '\n', [lines]);

  const syncScroll = () => {
    const ta = taRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) gutterRef.current.scrollTop = ta.scrollTop;
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    if (e.key === 'Tab') {
      e.preventDefault();
      const { selectionStart: s, selectionEnd: en } = ta;
      const next = code.slice(0, s) + '    ' + code.slice(en);
      setCode(next);
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = s + 4;
      });
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void saveNow();
    } else if (e.key === 'Enter') {
      // keep the indentation of the previous line (and indent after a block opener)
      const s = ta.selectionStart;
      const lineStart = code.lastIndexOf('\n', s - 1) + 1;
      const cur = code.slice(lineStart, s);
      const indent = /^\s*/.exec(cur)![0];
      const extra = /^\s*(if|for|while|else)\b.*$/.test(cur) || /=>\s*$/.test(cur) ? '    ' : '';
      e.preventDefault();
      const ins = '\n' + indent + extra;
      const next = code.slice(0, s) + ins + code.slice(ta.selectionEnd);
      setCode(next);
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = s + ins.length;
      });
    }
  };

  /** AI writes code: put it in the editor, save it, run it on the chart, and return the engine's result. */
  const applyAndRun = async (newCode: string): Promise<PineExecutionResult | null> => {
    const id = selRef.current;
    const sc = scriptsRef.current.find((x) => x.id === id);
    if (!id || !sc) return null;
    const find = () => resultsRef.current.find((r) => r.scriptId === id);
    const before = find();
    codeRef.current = newCode;
    setCode(newCode);
    lastSaved.current = newCode;
    onSaveScript({ ...sc, code: newCode, name: nameRef.current, updatedAt: Date.now() });
    if (!sc.enabledOnSlots.includes(slotRef.current)) onToggleOnSlot(id);
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 120));
      const r = find();
      if (r && r !== before) {
        await new Promise((x) => setTimeout(x, 80));
        return find() ?? r;
      }
    }
    return find() ?? null;
  };

  const makeCopy = () => {
    if (!script) return;
    flushSave();
    const s: CustomScript = { id: `script_${Date.now()}`, name: `${name} (copy)`, code, enabledOnSlots: [], updatedAt: Date.now() };
    onCreateScript(s);
    openScriptDirect(s);
  };
  const openScriptDirect = (s: CustomScript) => {
    setSelectedId(s.id);
    setCode(s.code);
    setName(s.name);
    lastSaved.current = s.code;
    setMenu(null);
  };

  /**
   * Backtester writes a strategy. An indicator that is open in the editor is left alone: the strategy
   * goes into a new script instead.
   */
  const applyBacktest = async (newCode: string): Promise<PineExecutionResult | null> => {
    const isIndicator = /(^|[^.\w])indicator\s*\(/.test(codeRef.current);
    const isStrategy = /(^|[^.\w])strategy\s*\(/.test(newCode);
    if (isIndicator && isStrategy) {
      const nm = /strategy\s*\(\s*(?:title\s*=\s*)?["']([^"']+)["']/.exec(newCode)?.[1]?.trim() || 'My strategy';
      const sc: CustomScript = { id: `script_${Date.now()}`, name: nm, code: newCode, enabledOnSlots: [], updatedAt: Date.now() };
      flushSave();
      onCreateScript(sc);
      scriptsRef.current = [sc, ...scriptsRef.current];
      selRef.current = sc.id;
      codeRef.current = sc.code;
      nameRef.current = sc.name;
      openScriptDirect(sc);
    }
    // The chart run only shows the script's lines and arrows on the chart and catches compile errors.
    // The numbers the AI reads never come from it: they come from the downloaded data below.
    const onChart = await applyAndRun(newCode);
    btInfoRef.current = null;
    if (!onChart || onChart.error || !onChart.isStrategy) return onChart;
    const noData = (message: string): PineExecutionResult => ({ ...onChart, strategy: undefined, dataMissing: message });
    try {
      const target = resolveTarget(await listStoredMarkets(), getSavedTarget());
      if (!target) return noData('The strategy compiled, but no market data is downloaded yet, so it cannot be backtested. Backtests run only on data you downloaded or imported, never on the chart. Open Menu → Historical Data, pick a market and download it, then tap “Test editor script”.');
      const id = selRef.current;
      const sc = scriptsRef.current.find((x) => x.id === id);
      if (!id || !sc) return onChart;
      const prep = await prepareTest(target);
      const base = strategySettings ?? { initialCapital: 10000, orderSizeType: 'percent_equity' as const, orderSizeValue: 100, leverage: 1, commissionType: 'percent' as const, commissionValue: 0.05, slippageTicks: 0, limitFillMode: 'touch' as const, decideOnBarClose: true };
      const out = await runStrategyTest({
        scriptId: id, scriptName: nameRef.current || sc.name, code: newCode, bars: prep.bars, symbol: prep.market.symbol.replace(/^frx|^DUKA:/, ''),
        timeframe: prep.spec.pine, settings: base, inputs: sc.inputs, feed: prep.feed,
      });
      btInfoRef.current = { bars: prep.bars.length, first: prep.bars[0].time, last: prep.bars[prep.bars.length - 1].time, symbol: marketTicker(prep.market.symbol), timeframe: prep.spec.id };
      const used = prep.feed.used.size ? ` Also read from your downloaded data: ${[...prep.feed.used].join(', ')}.` : '';
      const notes = prep.notes.length ? ` ${prep.notes.join(' ')}` : '';
      const logs = [...(out.result.logs ?? []), { level: 'info' as const, text: `Tested on downloaded ${marketLabel(prep.market.provider, prep.market.symbol)} ${prep.spec.label} candles.${used}${notes}` }];
      return { ...out.result, logs };
    } catch (e) {
      // No fallback to the chart: a missing market, a timeframe the stored data cannot build or a script asking for data that is not downloaded is reported as it is.
      if (e instanceof NoDataError) return noData(`The strategy compiled, but it cannot be tested yet: ${e.message}`);
      return { ...onChart, strategy: undefined, error: `Backtest on downloaded data failed: ${e instanceof Error ? e.message : String(e)}` };
    }
  };

  /** What the AI is told about the downloaded data: what is being tested and what request.security() can read. */
  const getTestContext = async (): Promise<string> => {
    const markets = await listStoredMarkets();
    try { await loadCatalog(); } catch { /* names fall back to tickers */ }
    const target = resolveTarget(markets, getSavedTarget());
    if (!target) return 'NO MARKET DATA IS DOWNLOADED YET. Write the strategy anyway. The app will tell the trader to download a market first (Menu → Historical Data); the chart is never used for backtests.';
    const day = (t: number) => new Date(t).toISOString().slice(0, 10);
    const spec = tfById(target.tf);
    const m = markets.find((x) => x.provider === target.provider && x.symbol === target.symbol)!;
    const span = spec ? spanFor(m, spec) : null;
    const period = target.period.kind === 'all' ? 'all downloaded data' : target.period.kind === 'last' ? `the last ${target.period.months} months of the downloaded data` : `custom dates ${target.period.from || 'start'} to ${target.period.to || 'end'}`;
    const lines = [
      `The strategy is tested on downloaded data only (the chart is never used): ${marketLabel(m.provider, m.symbol)}, timeframe ${spec?.label ?? target.tf}, ${period}${span ? ` (stored ${day(span[0])} to ${day(span[1])})` : ''}.`,
      'Downloaded markets (ticker: smallest stored candle, dates):',
      ...markets.map((x) => `- ${marketTicker(x.symbol)}: ${MT5_TFS.find((t) => !t.cal && t.ms === x.baseTfMs)?.id ?? `${x.baseTfMs / 60000}m`} candles, ${day(x.from)} to ${day(x.to)}`),
      `Multi-timeframe works like MetaTrader 5: request.security(syminfo.tickerid, "240", expr) or request.security("EURUSD", "D", expr) read REAL candles built from the downloaded data, for any downloaded market and any timeframe the stored candles can build (a timeframe smaller than a market's smallest stored candle is not available). Timeframes: ${MT5_TFS.filter((t) => canBuild(m.baseTfMs, t)).map((t) => t.pine).join(', ')} for the tested market. Use closed-bar values (default lookahead). Only reference markets listed above.`,
    ];
    return lines.join('\n');
  };

  const logs = result?.logs ?? [];
  const sm = result?.strategy;

  const menuItem = 'flex w-full items-center gap-3 px-4 py-3 text-left text-[15px] text-ink active:bg-fill';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[60] flex flex-col bg-surface"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ type: 'spring', damping: 30, stiffness: 320 }}
        >
          <style>{`
            .pn-kw{color:#2962FF}.pn-str{color:#2E7D32}.pn-num{color:#B45309}.pn-cm{color:#8A94A6;font-style:italic}
            .pn-ns{color:#7C3AED}.pn-fn{color:#0E7490}
            .dark .pn-kw{color:#6EA0FF}.dark .pn-str{color:#6EE7A0}.dark .pn-num{color:#FBBF24}.dark .pn-cm{color:#6B7689}
            .dark .pn-ns{color:#C4A8FF}.dark .pn-fn{color:#67E8F9}
          `}</style>

          {/* Top bar */}
          <div className="flex items-center justify-between px-3 pb-1 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => { flushSave(); onClose(); }} aria-label="Close" className="rounded-full p-2.5 text-ink active:scale-90 transition-transform">
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => { setMenu(null); setAiOpen(true); }}
                aria-label="Open Pine AI"
                className="flex items-center gap-1.5 rounded-xl bg-accent/10 px-3 py-2 text-[14px] font-semibold text-accent active:scale-95 transition-transform"
              >
                <Sparkles className="w-4 h-4" /> AI
              </button>
              <button
                type="button"
                onClick={() => { setMenu(null); void flushSave(); if (tester) setTesterOpen(true); else setBtOpen(true); }}
                aria-label="Open Strategy Tester"
                className="flex items-center gap-1.5 rounded-xl bg-[#089981]/10 px-3 py-2 text-[14px] font-semibold text-[#089981] active:scale-95 transition-transform"
              >
                <FlaskConical className="w-4 h-4" /> Backtest
              </button>
              {script && (
                <button
                  type="button"
                  onClick={() => onToggleOnSlot(script.id)}
                  className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[14px] font-semibold active:scale-95 transition-all ${
                    isOnChart ? 'bg-[#F23645]/10 text-[#F23645]' : 'bg-accent text-white shadow-[0_6px_16px_-6px_rgba(41,98,255,0.8)]'
                  }`}
                >
                  {isOnChart ? <Square className="w-3.5 h-3.5" fill="currentColor" /> : <Play className="w-3.5 h-3.5" fill="currentColor" />}
                  {isOnChart ? 'Remove' : 'Add to chart'}
                </button>
              )}
            </div>
          </div>

          {/* Script bar */}
          <div className="relative flex items-center justify-between gap-2 border-y border-line px-3 py-2.5">
            {renaming ? (
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => setRenaming(false)}
                onKeyDown={(e) => e.key === 'Enter' && setRenaming(false)}
                className="min-w-0 flex-1 rounded-xl bg-fill px-3 py-2 text-[17px] font-bold text-ink outline-none ring-2 ring-accent/50"
              />
            ) : (
              <button
                type="button"
                onClick={() => setMenu(menu === 'script' ? null : 'script')}
                className="flex min-w-0 items-center gap-2 rounded-xl px-2.5 py-2 active:bg-fill"
              >
                <span className="truncate text-[19px] font-bold tracking-tight text-ink">{name || 'Untitled script'}</span>
                <ChevronDown className={`w-5 h-5 shrink-0 text-slate-500 transition-transform ${menu === 'script' ? 'rotate-180' : ''}`} />
              </button>
            )}
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => void saveNow()} aria-label="Save script to Explore" className="rounded-full p-2.5 text-accent active:scale-90 transition-transform">
                {savedFlash ? <Check className="w-6 h-6 text-[#089981]" /> : <CloudUpload className="w-6 h-6" />}
              </button>
              <button type="button" onClick={() => setMenu(menu === 'more' ? null : 'more')} aria-label="More" className="rounded-xl border border-line px-3 py-2 text-ink-2 active:scale-95 transition-transform">
                <MoreHorizontal className="w-5 h-5" />
              </button>
            </div>

            <AnimatePresence>
              {menu && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.14 }}
                  className={`absolute top-[calc(100%+4px)] z-30 max-h-[70vh] w-[min(92vw,360px)] overflow-y-auto overflow-x-hidden rounded-2xl border border-line bg-surface py-1.5 shadow-2xl ${menu === 'more' ? 'right-3' : 'left-3'}`}
                >
                  {menu === 'script' && (
                    <>
                      <button type="button" className={menuItem} onClick={() => { void saveNow(); setMenu(null); }}>
                        <CloudUpload className="w-5 h-5" /> <span className="flex-1">Save to Explore</span><span className="text-[12px] text-ink-3">Ctrl + S</span>
                      </button>
                      <button type="button" className={menuItem} onClick={makeCopy}><Copy className="w-5 h-5" /> Make a copy…</button>
                      <button type="button" className={menuItem} onClick={() => { setMenu(null); setRenaming(true); }}><Pencil className="w-5 h-5" /> Rename…</button>
                      <div className="my-1 border-t border-line" />
                      <button type="button" className={menuItem} onClick={() => setMenu('new')}><FilePlus2 className="w-5 h-5" /> <span className="flex-1">Create new</span><ChevronDown className="-rotate-90 w-4 h-4 text-ink-3" /></button>
                      <div className="my-1 border-t border-line" />
                      <div className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.09em] text-ink-3">Recently used</div>
                      {[...scripts].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 4).map((s) => (
                        <button key={s.id} type="button" className={`${menuItem} truncate`} onClick={() => openScript(s.id)}>
                          <span className="truncate">{s.name}</span>
                          {s.enabledOnSlots.includes(activeSlotId) && <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-[#089981]" />}
                        </button>
                      ))}
                      <div className="my-1 border-t border-line" />
                      <button type="button" className={menuItem} onClick={() => setMenu('open')}><FolderOpen className="w-5 h-5" /> Open script…</button>
                    </>
                  )}
                  {menu === 'new' && (
                    <>
                      <div className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.09em] text-ink-3">Start from</div>
                      {TEMPLATES.map((t) => (
                        <button key={t.label} type="button" className={menuItem} onClick={() => createFrom(t.code, t.name)}>{t.label}</button>
                      ))}
                    </>
                  )}
                  {menu === 'open' && (
                    <>
                      <div className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.09em] text-ink-3">All scripts ({scripts.length})</div>
                      {scripts.map((s) => (
                        <button key={s.id} type="button" className={`${menuItem} truncate`} onClick={() => openScript(s.id)}>
                          <span className="truncate">{s.name}</span>
                        </button>
                      ))}
                    </>
                  )}
                  {menu === 'more' && (
                    <>
                      <button type="button" className={menuItem} onClick={() => { setMenu(null); setConsoleOpen(true); }}><BookOpen className="w-5 h-5" /> Supported Pine features</button>
                      {script && (
                        <button
                          type="button"
                          className={`${menuItem} !text-[#F23645]`}
                          onClick={() => {
                            const id = script.id;
                            setMenu(null);
                            const rest = scripts.filter((s) => s.id !== id);
                            onDeleteScript(id);
                            if (rest[0]) openScriptDirect(rest[0]);
                            else createFrom(INDICATOR_TEMPLATE, 'Untitled script');
                          }}
                        >
                          <Trash2 className="w-5 h-5" /> Delete script
                        </button>
                      )}
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Editor */}
          <div className="relative flex min-h-0 flex-1 bg-surface" onClick={() => menu && setMenu(null)}>
            <div ref={gutterRef} className="no-scrollbar w-12 shrink-0 select-none overflow-hidden border-r border-line bg-fill pt-3 text-right font-mono text-[13px] text-ink-2" style={{ lineHeight: `${LINE_H}px` }}>
              {lines.map((_, i) => (
                <div key={i} className={`pr-2.5 ${errorLine === i + 1 ? 'font-bold text-[#F23645]' : ''}`}>{i + 1}</div>
              ))}
              <div style={{ height: 200 }} />
            </div>
            <div className="relative min-w-0 flex-1">
              {errorLine && (
                <div className="pointer-events-none absolute left-0 right-0 bg-[#F23645]/10" style={{ top: 12 + (errorLine - 1) * LINE_H - (taRef.current?.scrollTop ?? 0), height: LINE_H }} />
              )}
              <pre
                ref={preRef}
                aria-hidden
                className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre px-3 pt-3 font-mono text-[13px] text-ink"
                style={{ lineHeight: `${LINE_H}px` }}
                dangerouslySetInnerHTML={{ __html: highlighted }}
              />
              <textarea
                ref={taRef}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onScroll={syncScroll}
                onKeyDown={onKeyDown}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                wrap="off"
                className="absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre bg-transparent px-3 pt-3 pb-48 font-mono text-[13px] text-transparent caret-accent outline-none selection:bg-accent/25"
                style={{ lineHeight: `${LINE_H}px`, WebkitTextFillColor: 'transparent' }}
              />
            </div>
          </div>

          {/* Console */}
          <div className="shrink-0 border-t border-line bg-fill">
            <button type="button" onClick={() => setConsoleOpen((v) => !v)} className="flex w-full items-center justify-between px-4 py-2.5 text-[13px] font-semibold text-ink-2">
              <span className="flex items-center gap-2">
                {result?.error ? <AlertTriangle className="w-4 h-4 text-[#F23645]" /> : result ? <Check className="w-4 h-4 text-[#089981]" /> : <Info className="w-4 h-4" />}
                {result?.error ? 'Error' : result ? (isOnChart ? 'Running on chart' : 'Console') : isOnChart ? 'Running…' : 'Console'}
              </span>
              <ChevronDown className={`w-4 h-4 transition-transform ${consoleOpen ? '' : 'rotate-180'}`} />
            </button>
            {consoleOpen && (
              <div className="max-h-[28vh] overflow-y-auto px-4 pb-3 pt-0.5 font-mono text-[12.5px] leading-5">
                {compiling && <div className="text-ink-2">Compiling…</div>}
                {saveNote && <div className={saveNote.ok ? 'text-[#089981]' : 'text-amber-600 dark:text-amber-400'}>{saveNote.ok ? '✓ ' : '⚠ '}{saveNote.text}</div>}
                {!script || (!result && !isOnChart && !compiling && !saveNote) ? (
                  <div className="text-ink-2">Tap the cloud icon to compile and save to Explore, or “Add to chart” to run it on the active chart. Errors show here with line numbers.</div>
                ) : null}
                {result?.error && <div className="text-[#F23645]">{result.error}</div>}
                {logs.filter((l) => l.level !== 'error' || !result?.error).map((l, i) => (
                  <div key={i} className={l.level === 'warn' ? 'text-amber-600 dark:text-amber-400' : l.level === 'error' ? 'text-[#F23645]' : 'text-ink-2'}>
                    {l.level === 'warn' ? '⚠ ' : ''}{l.text}
                  </div>
                ))}
                {result && !result.error && logs.length === 0 && (
                  <div className="text-[#089981]">
                    ✓ Compiled — {result.plots.length} plot{result.plots.length === 1 ? '' : 's'}, {result.markers.length} signal{result.markers.length === 1 ? '' : 's'}
                    {result.alerts && result.alerts.length ? `, ${result.alerts.length} alert${result.alerts.length === 1 ? '' : 's'}` : ''}
                  </div>
                )}
                {sm && (
                  <div className="mt-1 grid grid-cols-2 gap-x-4 text-ink-2">
                    <span>Net profit</span><span className={sm.netProfit >= 0 ? 'text-[#089981]' : 'text-[#F23645]'}>{sm.netProfit.toFixed(2)} ({sm.netProfitPercent.toFixed(2)}%)</span>
                    <span>Trades</span><span>{sm.totalTrades}</span>
                    <span>Win rate</span><span>{sm.winRate.toFixed(1)}%</span>
                    <span>Profit factor</span><span>{sm.profitFactor.toFixed(2)}</span>
                    <span>Max drawdown</span><span>{sm.maxDrawdownPercent.toFixed(2)}%</span>
                  </div>
                )}
                {!script ? null : (
                  <div className="mt-2 text-[11.5px] text-ink-2">
                    Supports Pine v5/v6 syntax: ta.*, math.*, input.*, plot / plotshape / bgcolor / hline, alerts, strategy.entry / exit / close, user functions, var, loops. Drawing objects, arrays and request.security are ignored or limited.
                  </div>
                )}
              </div>
            )}
          </div>

          {tester && (
            <StrategyTesterSheet
              open={testerOpen}
              onClose={() => setTesterOpen(false)}
              scripts={scripts}
              initialScriptId={selectedId}
              settings={strategySettings ?? { initialCapital: 10000, orderSizeType: 'percent_equity', orderSizeValue: 100, leverage: 1, commissionType: 'percent', commissionValue: 0.05, slippageTicks: 0, limitFillMode: 'touch', decideOnBarClose: true }}
              onUpdateSettings={(v) => onUpdateStrategySettings?.(v)}
              chart={tester.chart}
              library={tester.library}
              onSave={onSaveBacktest ? async (p) => { await saveBtRef.current?.(p); } : undefined}
              onOpenAi={() => setBtOpen(true)}
              onShowOnChart={onToggleOnSlot}
              isOnChart={(id) => !!scripts.find((x) => x.id === id)?.enabledOnSlots.includes(activeSlotId)}
            />
          )}

          <PineAiChat
            open={aiOpen}
            onClose={() => setAiOpen(false)}
            scriptName={name || 'Untitled script'}
            getCode={() => codeRef.current}
            getChartContext={() => ctxRef.current?.() ?? ''}
            capturePng={() => pngRef.current?.() ?? null}
            applyAndRun={applyAndRun}
            getLibrary={() => libRef.current ?? []}
            onSendToExplore={
              onSendToExplore
                ? async (p) => {
                    const id = selRef.current;
                    if (id) await exploreRef.current?.({ ...p, scriptId: id });
                  }
                : undefined
            }
          />

          <PineAiChat
            mode="backtest"
            open={btOpen}
            onClose={() => setBtOpen(false)}
            scriptName={name || 'Untitled script'}
            getCode={() => codeRef.current}
            getChartContext={() => ctxRef.current?.() ?? ''}
            capturePng={() => pngRef.current?.() ?? null}
            applyAndRun={applyBacktest}
            getLibrary={() => libRef.current ?? []}
            getTestContext={getTestContext}
            strategySettings={strategySettings}
            onUpdateStrategySettings={onUpdateStrategySettings}
            getBarInfo={() => btInfoRef.current ?? getBarInfo?.() ?? { bars: 0, symbol: '', timeframe: '' }}
            onSaveBacktest={
              onSaveBacktest
                ? async (p) => {
                    const id = selRef.current;
                    if (id) await saveBtRef.current?.({ ...p, scriptId: id });
                  }
                : undefined
            }
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
};

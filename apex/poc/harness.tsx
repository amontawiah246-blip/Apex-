// Browser test harness for LightweightChartCanvas. Not part of the app build.
// Open: http://localhost:3100/poc/lwc-harness.html?charts=2   (npm run poc:serve)
// Drives the REAL component with a fake market feed and a fake app state (drawings, tool, selection,
// sync, replay); Playwright reads/controls it through window.__poc and window.__lwcDebug.
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LightweightChartCanvas, lwcDebugRegistry } from '../src/components/chart/LightweightChartCanvas';
import { DEFAULT_CHART_SETTINGS, createDefaultSlot } from '../src/utils/storage';
import type { Bar, DrawingObject, IndicatorInstance } from '../src/types/trading';

const TF_MS: Record<string, number> = { '1m': 60_000, '5m': 300_000 };
const T0 = 1_700_000_000_000;
const q = new URLSearchParams(location.search);
const DELAY = Number(q.get('delay') ?? 80);
const CAP = Number(q.get('cap') ?? 0); // 0 = unlimited; >0 = rolling window
const startOf = (tf: string) => Math.floor(T0 / TF_MS[tf]) * TF_MS[tf];
const anchor = (tf: string, i: number) => startOf(tf) + i * TF_MS[tf]; // FIXED wall-clock anchors, never array indices
const gen = (sym: string, tf: string, from: number, to: number, mul = 1): Bar[] => {
  const base = (sym === 'B' ? 5000 : 100) * mul; const step = TF_MS[tf]; const start = startOf(tf);
  return Array.from({ length: to - from }, (_, k) => {
    const i = from + k; const c = base + Math.sin(i / 9) * base * 0.02 + i * 0.01 * base * 0.01;
    return { time: start + i * step, open: c - 0.3 * mul, high: c + 0.8 * mul, low: c - 0.8 * mul, close: c, volume: 100 + (i % 13) * 20, closed: true };
  });
};

const ema: IndicatorInstance = { id: 'ema1', indicatorId: 'ema', name: 'EMA', pane: 'main', visible: true, params: { length: 20 }, color: '#F59E0B', lineWidth: 2 } as any;
const rsi: IndicatorInstance = { id: 'rsi1', indicatorId: 'rsi', name: 'RSI', pane: 'sub', visible: true, params: { length: 14 }, color: '#A855F7' } as any;
const HLINE_STYLE: any = { color: '#FF00FF', lineWidth: 3, lineStyle: 'solid' };   // magenta
const TREND_STYLE: any = { color: '#00FFFF', lineWidth: 3, lineStyle: 'solid' };   // cyan
const mkDrawings = (tf: string, sym: string): DrawingObject[] => [
  { id: 'h', type: 'hline', paneId: 'main', visible: true, points: [{ time: anchor(tf, 250), price: sym === 'B' ? 5000 : 100 }], style: HLINE_STYLE } as any,
  { id: 't', type: 'trendline', paneId: 'main', visible: true, points: [{ time: anchor(tf, 200), price: sym === 'B' ? 4990 : 99 }, { time: anchor(tf, 430), price: sym === 'B' ? 5030 : 101 }], style: TREND_STYLE } as any,
];
const P: any = ((window as any).__poc = { olderCallbacks: {}, events: [], subPanes: {}, sync: null, win: null });
(window as any).__lwcDebug = lwcDebugRegistry;

function Chart({ id, setSync, setWin, sync, win }: any) {
  const [state, setState] = useState(() => ({ sym: 'A', tf: '1m', bars: gen('A', '1m', 0, 500), first: 0 }));
  const [inds, setInds] = useState<IndicatorInstance[]>([ema, rsi]);
  const [drawings, setDrawings] = useState<DrawingObject[]>(() => mkDrawings('1m', 'A'));
  const [tool, setTool] = useState<string>('cursor');
  const [selected, setSelected] = useState<string | null>(null);
  const [chartType, setChartType] = useState('candles');
  const [extras, setExtras] = useState({ compare: false, pine: false, trading: false, replayPick: false, locked: false, magnet: 'off' as 'off' | 'weak' | 'strong' });
  const [w, setW] = useState(900);
  const ref = useRef(state); ref.current = state;
  const loading = useRef(false);
  const log = (e: any) => P.events.push({ chart: id, ...e });

  useEffect(() => { setDrawings(mkDrawings(state.tf, state.sym)); }, [state.sym, state.tf]);
  useEffect(() => {
    P[id] = {
      lastClose: () => ref.current.bars[ref.current.bars.length - 1].close,
      count: () => ref.current.bars.length,
      firstTime: () => ref.current.bars[0].time,
      lastTime: () => ref.current.bars[ref.current.bars.length - 1].time,
      tick: (dx = 0.5) => setState((s) => { const b = s.bars.slice(); const l = b[b.length - 1]; b[b.length - 1] = { ...l, close: l.close + dx, high: Math.max(l.high, l.close + dx) }; return { ...s, bars: b }; }),
      newCandle: () => setState((s) => { const l = s.bars[s.bars.length - 1]; let b = [...s.bars, { ...l, time: l.time + TF_MS[s.tf], open: l.close, close: l.close + 0.1 }]; if (CAP > 0 && b.length > CAP) b = b.slice(b.length - CAP); return { ...s, bars: b }; }),
      dupLive: () => setState((s) => ({ ...s, bars: [...s.bars, s.bars[s.bars.length - 1]] })),
      setSymbol: (sym: string) => setState({ sym, tf: ref.current.tf, bars: gen(sym, ref.current.tf, 0, 500), first: 0 }),
      setTf: (tf: string) => setState({ sym: ref.current.sym, tf, bars: gen(ref.current.sym, tf, 0, 500), first: 0 }),
      emptyThenLoad: () => { setState((s) => ({ ...s, bars: [] })); setTimeout(() => setState((s) => ({ ...s, bars: gen(s.sym, s.tf, 0, 300) })), 50); },
      toggleIndicators: (on: boolean) => setInds(on ? [ema, rsi] : []),
      setWidth: (px: number) => setW(px),
      // app-state controls
      setTool: (t: string) => setTool(t), getTool: () => tool,
      getDrawings: () => drawings, getSelected: () => selected,
      setChartType: (t: string) => setChartType(t),
      setExtras: (e: any) => setExtras((x) => ({ ...x, ...e })),
      barsSnapshot: () => ref.current.bars.slice(-3),
    };
    return () => { delete P[id]; };
  });

  const slot: any = createDefaultSlot(id, {
    symbol: state.sym, provider: 'binance', timeframe: state.tf as any, precision: 2, indicators: inds, drawings, chartType: chartType as any,
    compares: extras.compare ? [{ id: 'cmp1', provider: 'binance', symbol: 'X', displayName: 'X', color: '#FFA500', visible: true }] : [],
  } as any);
  const noop = () => {};
  const bars = state.bars;
  const pine = extras.pine ? [{ scriptId: 'p', scriptName: 'p', isStrategy: false, hlines: [], alerts: [], bgColors: bars.map(() => null),
    plots: [{ name: 'p', color: '#FFFF00', lineWidth: 3, pane: 'main', values: bars.map((b) => b.close + 1.5) }],
    markers: [{ time: bars[bars.length - 20]?.time ?? T0, price: (bars[bars.length - 20]?.low ?? 100) - 0.5, side: 'buy', text: '' }] }] : [];
  const entry = bars.length ? bars[bars.length - 1].close + 1.0 : 100;
  const positions: any = extras.trading ? [{ id: 'pos1', provider: 'binance', symbol: state.sym, displayName: state.sym, side: 'long', qty: 1, entryPrice: entry, leverage: 1, openedAt: T0 }] : [];
  const p: any = {
    slot, bars, compareSeries: extras.compare ? { cmp1: gen('X', state.tf, 0, 700, 0.25) } : {}, pineResults: pine, positions, orders: [], alerts: [],
    chartSettings: DEFAULT_CHART_SETTINGS, isDark: true, activeTool: tool, cursorMode: 'cross', magnetStrength: extras.magnet, snapToIndicators: false,
    stayInDrawingMode: false, drawingsLocked: extras.locked, drawingsHidden: false, selectedDrawingId: selected,
    onSelectDrawing: (i: string | null) => { setSelected(i); log({ ev: 'select', id: i }); },
    onAddDrawing: (d: DrawingObject) => { setDrawings((x) => [...x, d]); log({ ev: 'add', d }); },
    onUpdateDrawing: (d: DrawingObject) => { setDrawings((x) => x.map((o) => (o.id === d.id ? d : o))); log({ ev: 'update', d }); },
    onDeleteDrawing: (i: string) => { setDrawings((x) => x.filter((o) => o.id !== i)); setSelected(null); log({ ev: 'delete', id: i }); },
    onRequestTextDrawing: (pt: any, type: string) => log({ ev: 'text', pt, type }),
    onToolUsed: () => { setTool('cursor'); log({ ev: 'toolUsed' }); },
    onHoverBarChange: noop, onSubPanesLayout: (ps: any) => { P.subPanes[id] = ps; },
    onLoadOlderBars: () => { // same shape as the real data hook: callback -> async fetch -> bars prop grows at the front
      P.olderCallbacks[id] = (P.olderCallbacks[id] ?? 0) + 1;
      if (loading.current) return;
      loading.current = true;
      setTimeout(() => { setState((s) => { const g = gen(s.sym, s.tf, s.first - 200, s.first); return { ...s, first: s.first - 200, bars: [...g, ...s.bars] }; }); loading.current = false; }, DELAY);
    },
    onQuickAlertAtPrice: noop, onUpdatePositionSLTP: noop,
    syncedCrosshair: sync, onCrosshairMove: (c: any) => { setSync(c); P.events.push({ chart: id, ev: 'cross', c }); },
    syncedTimeWindow: win, onTimeWindowChange: (bw: number, ro: number) => { setWin({ sourceSlotId: id, barWidth: bw, rightOffset: ro }); P.events.push({ chart: id, ev: 'win', bw, ro }); },
    replayPickingStart: extras.replayPick, replayCutoffTime: null, onSelectReplayStart: (t: number) => { log({ ev: 'replayStart', t }); setExtras((x) => ({ ...x, replayPick: false })); },
  };
  return <div className="cell" id={`cell-${id}`} style={{ width: w, height: 420 }}><LightweightChartCanvas {...p} /></div>;
}

function App() {
  const n = Number(q.get('charts') ?? 1);
  const [mounted, setMounted] = useState(true);
  const [sync, setSync] = useState<any>(null);
  const [win, setWin] = useState<any>(null);
  P.unmount = () => setMounted(false);
  P.mount = () => setMounted(true);
  return <>{mounted && Array.from({ length: n }, (_, i) => <Chart key={i} id={`c${i}`} sync={sync} setSync={setSync} win={win} setWin={setWin} />)}</>;
}
createRoot(document.getElementById('root')!).render(<App />);

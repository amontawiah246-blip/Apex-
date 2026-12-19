/**
 * Runs real Pine Script (v5/v6) with PineTS (LuxAlgo, AGPL-3.0 / commercial dual licence)
 * and converts its output into the app's PineExecutionResult.
 */
import type {
  Bar,
  PineDrawings,
  PineInputMeta,
  PineExecutionResult,
  PinePlotOutput,
  StrategyMetrics,
  StrategyTrade,
} from '../types/trading';
import { isLegacyPine, upgradePineToV5 } from './pineV4';

const FALLBACK_COLORS = ['#2962FF', '#FF6D00', '#E91E63', '#00BCD4', '#8BC34A', '#9C27B0'];

/** True when the source is native Pine (has a //@version tag or a Pine header call). */
export function isNativePine(code: string): boolean {
  if (isLegacyPine(code)) return true; // v1-v4 scripts are upgraded to v5 before they run
  if (/^\s*\/\/\s*@version\s*=\s*\d/m.test(code)) return true;
  return /^\s*(indicator|strategy|library)\s*\(/m.test(code);
}

type Raw = any; // PineTS output is loosely typed

function toNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function plotStyle(opts: Raw): PinePlotOutput['style'] {
  const s = String(opts?.style ?? '');
  if (s.includes('histogram') || s.includes('columns')) return 'histogram';
  if (s.includes('circles') || s.includes('cross')) return 'circles';
  return 'line';
}

function mapTrades(list: Raw[], open: boolean): StrategyTrade[] {
  return list.map((t: Raw, i: number) => {
    const qty = Math.abs(toNum(t.size) ?? 0);
    const short = (toNum(t.size) ?? 0) < 0;
    const pnl = toNum(t.profit) ?? 0;
    const entry = toNum(t.entry_price) ?? 0;
    return {
      id: String(t.id ?? `${open ? 'o' : 't'}${i}`),
      side: short ? 'short' : 'long',
      entryTime: Number(t.entry_time),
      entryPrice: entry,
      exitTime: open ? 0 : Number(t.exit_time),
      exitPrice: open ? 0 : toNum(t.exit_price) ?? 0,
      qty,
      pnl,
      pnlPercent: entry && qty ? (pnl / (entry * qty)) * 100 : 0,
      commission: toNum(t.commission) ?? 0,
      entryComment: t.entry_comment,
      exitComment: t.exit_id,
    } as StrategyTrade;
  });
}

function buildMetrics(strategy: Raw, bars: Bar[]): StrategyMetrics {
  const initial = toNum(strategy?.initial_capital) ?? 10000;
  const trades = mapTrades(strategy?.closedtrades ?? [], false);
  const openTrades = mapTrades(strategy?.opentrades ?? [], true);

  let gp = 0, gl = 0, wins = 0, losses = 0, comm = 0, eq = initial, peak = initial, maxDd = 0;
  const equityCurve: { time: number; equity: number }[] = [];
  const returns: number[] = [];
  for (const t of trades) {
    if (t.pnl >= 0) { gp += t.pnl; wins++; } else { gl += -t.pnl; losses++; }
    comm += t.commission ?? 0;
    const prev = eq;
    eq += t.pnl;
    peak = Math.max(peak, eq);
    maxDd = Math.max(maxDd, peak - eq);
    returns.push(prev ? t.pnl / prev : 0);
    equityCurve.push({ time: t.exitTime, equity: eq });
  }
  const n = trades.length;
  const mean = n ? returns.reduce((a, b) => a + b, 0) / n : 0;
  const sd = n > 1 ? Math.sqrt(returns.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const first = bars[0]?.close, last = bars[bars.length - 1]?.close;
  const net = eq - initial;
  return {
    netProfit: net,
    netProfitPercent: initial ? (net / initial) * 100 : 0,
    grossProfit: gp,
    grossLoss: gl,
    totalTrades: n,
    winningTrades: wins,
    losingTrades: losses,
    winRate: n ? (wins / n) * 100 : 0,
    avgTrade: n ? net / n : 0,
    avgTradePercent: n ? (mean * 100) : 0,
    profitFactor: gl > 0 ? gp / gl : gp > 0 ? Infinity : 0,
    maxDrawdown: maxDd,
    maxDrawdownPercent: peak ? (maxDd / peak) * 100 : 0,
    sharpeRatio: sd > 0 ? (mean / sd) * Math.sqrt(n) : 0,
    buyHoldReturnPercent: first && last ? ((last - first) / first) * 100 : 0,
    commissionsPaid: comm,
    equityCurve,
    trades,
    openTrades,
  };
}

/** Last value of each drawing array (PineTS stores the live drawing set at the first/last entry). */
function liveDrawings(raw: Raw): Raw[] {
  const data: Raw[] = raw?.data ?? [];
  const last = data[data.length - 1];
  const list: Raw[] = Array.isArray(last?.value) ? last.value : [];
  return list.filter((d) => d && !d._deleted);
}

export async function executePineScriptTs(
  scriptId: string,
  scriptName: string,
  code: string,
  bars: Bar[],
  opts: {
    timeframe?: string; symbol?: string; timeoutMs?: number; inputs?: Record<string, unknown>;
    /** A market-data provider (the Strategy Tester's StoredFeed). With it, request.security() reads real candles of any timeframe / market. */
    feed?: unknown;
  } = {},
): Promise<PineExecutionResult> {
  const empty: PineExecutionResult = {
    scriptId, scriptName, isStrategy: false, plots: [], hlines: [], bgColors: [], markers: [],
  };
  if (bars.length === 0) return empty;
  code = upgradePineToV5(code);

  const ohlcv = bars.map((b, i) => ({
    openTime: b.time,
    closeTime: (bars[i + 1]?.time ?? b.time + (b.time - (bars[i - 1]?.time ?? b.time - 60000))) - 1,
    open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume,
  }));

  const logs: NonNullable<PineExecutionResult['logs']> = [];
  try {
    const { PineTS, Indicator } = await import('pinets'); // loaded on first native script only
    const indicator = new Indicator(code);
    for (const [k, v] of Object.entries(opts.inputs ?? {})) {
      try { (indicator.input as Record<string, unknown>)[k] = v; } catch { /* unknown or locked key: ignore */ }
    }
    const pine = opts.feed
      // The feed answers the chart series and every request.security() from the stored history.
      ? new PineTS(opts.feed as never, opts.symbol ?? 'SYMBOL', opts.timeframe ?? '60', undefined, ohlcv[0].openTime, ohlcv[ohlcv.length - 1].closeTime)
      : new PineTS(ohlcv, opts.symbol ?? 'SYMBOL', opts.timeframe ?? '60');
    pine.setMaxLoops?.(2_000_000);
    if (opts.feed) pine.setFillsOnTickGrid?.(false); // fill on the real candle prices, like MT5
    const out: Raw = await Promise.race([
      pine.run(indicator),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`Script took too long (over ${Math.round((opts.timeoutMs ?? 8000) / 1000)} s) and was stopped.`)), opts.timeoutMs ?? 8000)),
    ]);

    const times = bars.map((b) => b.time);
    const index = new Map<number, number>();
    times.forEach((t, i) => index.set(t, i));
    const overlayDefault = out.indicator?.overlay ?? out.strategy?.config?.overlay ?? true;

    const plots: PinePlotOutput[] = [];
    const hlines: PineExecutionResult['hlines'] = [];
    const markers: PineExecutionResult['markers'] = [];
    let bgColors: (string | null)[] = new Array(bars.length).fill(null);
    let barColors: (string | null)[] | undefined;
    const drawings: PineDrawings = { lines: [], boxes: [], labels: [], fills: [], linefills: [], polylines: [], tables: [], candles: [] };

    let colorIdx = 0;
    for (const [key, p] of Object.entries<Raw>(out.plots ?? {})) {
      const style = String(p.options?.style ?? '');
      const pane: 'main' | 'sub' = (p.options?.overlay ?? overlayDefault) ? 'main' : 'sub';

      if (key === '__labels__') {
        for (const l of liveDrawings(p)) drawings.labels.push({
          x: l.x, y: l.y, text: l.text, color: l.color, textColor: l.textcolor, style: l.style,
          xloc: l.xloc === 'bt' ? 'time' : 'bar',
        });
        continue;
      }
      if (key === '__lines__') {
        for (const l of liveDrawings(p)) drawings.lines.push({
          x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, color: l.color, width: l.width, style: l.style,
          extend: l.extend, xloc: l.xloc === 'bt' ? 'time' : 'bar',
        });
        continue;
      }
      if (key === '__boxes__') {
        for (const b of liveDrawings(p)) drawings.boxes.push({
          left: b.left, right: b.right, top: b.top, bottom: b.bottom, borderColor: b.border_color,
          bgColor: b.bgcolor, borderWidth: b.border_width, text: b.text, textColor: b.text_color,
          extend: b.extend, xloc: b.xloc === 'bt' ? 'time' : 'bar',
        });
        continue;
      }
      const loc = (x: string) => (x === 'bt' ? 'time' : 'bar') as 'bar' | 'time';
      if (key === '__linefills__') {
        for (const f of liveDrawings(p)) drawings.linefills!.push({
          l1: { x1: f.line1.x1, y1: f.line1.y1, x2: f.line1.x2, y2: f.line1.y2, extend: f.line1.extend },
          l2: { x1: f.line2.x1, y1: f.line2.y1, x2: f.line2.x2, y2: f.line2.y2, extend: f.line2.extend },
          color: f.color, xloc: loc(f.line1.xloc),
        });
        continue;
      }
      if (key === '__polylines__') {
        for (const pl of liveDrawings(p)) drawings.polylines!.push({
          points: (pl.points ?? []).map((q: Raw) => ({ x: q.index ?? q.time, y: q.price })),
          closed: !!pl.closed, lineColor: pl.line_color, fillColor: pl.fill_color, width: pl.line_width, style: pl.line_style, xloc: loc(pl.xloc),
        });
        continue;
      }
      if (key === '__tables__') {
        for (const t of liveDrawings(p)) drawings.tables!.push({
          position: t.position, columns: t.columns, rows: t.rows, bgColor: t.bgcolor, frameColor: t.frame_color,
          frameWidth: t.frame_width, borderColor: t.border_color, borderWidth: t.border_width,
          cells: (t.cells ?? []).map((row: Raw[]) => (row ?? []).map((c: Raw) => (c ? { text: c.text, textColor: c.text_color, bgColor: c.bgcolor, halign: c.text_halign, size: c.text_size } : null))),
        });
        continue;
      }
      if (style === 'candle' || style === 'bar') {
        for (const d of p.data ?? []) {
          const i = index.get(d.time);
          const v = d.value;
          if (i === undefined || !Array.isArray(v) || v.some((x: unknown) => toNum(x) === null)) continue;
          drawings.candles!.push({ i, o: v[0], h: v[1], l: v[2], c: v[3], color: d.options?.color ?? p.options?.color,
            wick: d.options?.wickcolor ?? p.options?.wickcolor, border: d.options?.bordercolor ?? p.options?.bordercolor, bar: style === 'bar' });
        }
        continue;
      }
      if (style === 'fill') {
        const last = [...(p.data ?? [])].reverse().find((d: Raw) => d?.options?.color);
        drawings.fills!.push({ plot1: String(p.options?.plot1 ?? ''), plot2: String(p.options?.plot2 ?? ''), color: last?.options?.color ?? p.options?.color ?? '#2962FF26' });
        continue;
      }
      if (key.startsWith('__')) continue;
      if (/^barcolor(#|$)/.test(key)) {
        barColors = barColors ?? new Array(bars.length).fill(null);
        for (const d of p.data ?? []) {
          const i = index.get(d.time);
          const c = d.options?.color ?? (typeof d.value === 'string' ? d.value : null);
          if (i !== undefined && c) barColors[i] = c;
        }
        continue;
      }

      const data: Raw[] = p.data ?? [];
      if (style === 'hline') {
        const price = toNum(data[data.length - 1]?.value);
        if (price !== null) hlines.push({ price, color: p.options?.color ?? '#787B86', title: p.title ?? key, pane });
        continue;
      }
      if (style === 'background') {
        bgColors = bars.map((_, i) => data[i]?.options?.color ?? null);
        continue;
      }
      if (style === 'shape' || style === 'char' || style === 'arrow') {
        // Direction, colour and size are decided per bar: plotarrow() flips between up and down arrows inside ONE plot.
        const minH = Number(p.options?.minheight) || 5, maxH = Number(p.options?.maxheight) || 100;
        const maxAbs = data.reduce((m: number, d: Raw) => (typeof d.value === 'number' && Number.isFinite(d.value) ? Math.max(m, Math.abs(d.value)) : m), 0) || 1;
        for (const d of data) {
          if (!d.value) continue;
          const i = index.get(d.time);
          if (i === undefined) continue;
          const o = d.options ?? {};
          const shape = String(o.shape ?? p.options?.shape ?? '').toLowerCase();
          const loc = String(o.location ?? p.options?.location ?? '').toLowerCase();
          const isArrow = shape.includes('arrow') && !shape.includes('label');
          const up = isArrow ? shape.includes('up') : !loc.includes('abovebar') && !shape.includes('down');
          const mk: PineExecutionResult['markers'][number] = {
            time: d.time, price: up ? bars[i].low : bars[i].high, side: up ? 'buy' : 'sell',
            text: String(p.title ?? ''),
          };
          if (typeof o.color === 'string' && o.color) mk.color = o.color;
          if (isArrow) {
            mk.arrow = true;
            const v = typeof d.value === 'number' ? Math.abs(d.value) : maxAbs;
            mk.height = minH + (maxH - minH) * Math.min(1, v / maxAbs);
          }
          markers.push(mk);
        }
        continue;
      }

      const values: (number | null)[] = new Array(bars.length).fill(null);
      const colors: (string | null)[] = new Array(bars.length).fill(null);
      const off = Math.trunc(Number(p.options?.offset) || 0); // plot(..., offset=26) shifts the line in bars
      let color = p.options?.color as string | undefined;
      let varies = false;
      for (const d of data) {
        const i0 = index.get(d.time);
        if (i0 === undefined) continue;
        const i = i0 + off;
        if (i < 0 || i >= bars.length) continue;
        values[i] = toNum(d.value);
        const dc = d.options?.color as string | undefined;
        if (dc) { colors[i] = dc; if (color && dc !== color) varies = true; color = dc; }
      }
      plots.push({
        colors: varies ? colors : undefined,
        name: p.title ?? key,
        color: color ?? FALLBACK_COLORS[colorIdx++ % FALLBACK_COLORS.length],
        lineWidth: p.options?.linewidth ?? 2,
        pane,
        values,
        style: plotStyle(p.options),
      });
    }

    const isStrategy = !!out.strategy?.config?.title || out.strategy?.closedtrades !== undefined && !!out.strategy?.config;
    const alerts = (out.alerts ?? []).map((a: Raw) => ({ time: Number(a.time ?? 0), message: String(a.message ?? a.text ?? '') }));
    for (const w of out.warnings ?? []) logs.push({ level: 'warn', text: String(w) });

    return {
      scriptId,
      scriptName: out.indicator?.title || out.strategy?.config?.title || scriptName,
      isStrategy,
      plots, hlines, bgColors, barColors, markers, alerts, logs,
      drawings: drawings.lines.length + drawings.boxes.length + drawings.labels.length + (drawings.fills?.length ?? 0) + (drawings.linefills?.length ?? 0) + (drawings.polylines?.length ?? 0) + (drawings.tables?.length ?? 0) + (drawings.candles?.length ?? 0) ? drawings : undefined,
      strategy: isStrategy ? buildMetrics(out.strategy, bars) : undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Pine runtime error';
    return { ...empty, error: msg, logs: [{ level: 'error', text: msg }] };
  }
}


/** Settings the script declares with input.*(), for the settings panel. Empty for JS-style scripts. */
export async function getPineInputs(code: string): Promise<PineInputMeta[]> {
  if (!isNativePine(code)) return [];
  code = upgradePineToV5(code);
  try {
    const { Indicator } = await import('pinets');
    return new Indicator(code).getInputsMeta()
      .map((m: Raw) => ({
        key: String(m.varId ?? m.id), name: String(m.title || m.name || m.varId || m.id), type: m.type, defval: m.defval,
        group: m.group || undefined, tooltip: m.tooltip || undefined, options: m.options, minval: m.minval, maxval: m.maxval, step: m.step,
      }));
  } catch { return []; }
}

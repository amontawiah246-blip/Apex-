/**
 * The chart, drawn by TradingView Lightweight Charts v5. Props and the imperative handle are the
 * contract in chartTypes.ts.
 *
 * Who does what:
 *   the library      candles/line series, scales, scrolling, pinch zoom, axis dragging, long-press
 *                    crosshair, indicator panes
 *   lwc/pointerRouter     decides whether a press belongs to the library or to a drawing tool
 *   lwc/drawingController what each drawing tool does with the pointer
 *   lwc/drawingPrimitive  paints drawings and other overlays inside the library's canvas
 *
 * Time: bars stay in UTC ms everywhere in the app; conversion to seconds happens only inside
 * lwc/timeAdapter.ts and at the two places that hand a single time to the library.
 */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Logical,
  type LogicalRange,
  type MouseEventParams,
  type SeriesType,
  type Time,
} from 'lightweight-charts';
import type { Bar, DrawingObject, PaperPosition } from '../../types/trading';
import { computeIndicator, type IndicatorComputation, type IndicatorSeries } from '../../engine/indicators';
import { formatCountdown, formatCrosshairTime, formatPrice, timeframeToMs } from '../../utils/format';
import { backgroundColors } from './chartColors';
import type { ChartCanvasHandle, ChartCanvasProps, SubPaneLayoutInfo } from './chartTypes';
import { ChartHud, type ChartHudHandle } from './lwc/ChartHud';
import { lineStyleFor, priceScaleOptions, themeOptions, tickLabel, widthFor } from './lwc/chartOptions';
import { DrawingController, isCursorTool, type PlacementStatus, type Point } from './lwc/drawingController';
import { DrawingsPrimitive, type DrawingPrimitiveContext } from './lwc/drawingPrimitive';
import {
  SERIES_DEFINITION, isTypeSupported, mainFamily, mainSeriesData, mainSeriesOptions, shownBars, styleSignature,
} from './lwc/mainSeries';
import { alignCompare } from './lwc/overlayData';
import { attachPointerRouter, type PointerRouter } from './lwc/pointerRouter';
import { clearSavedView, getSavedView, saveView, usableOffset } from './lwc/savedView';
import { SeriesFeeder, restoredRange, shouldRequestOlder, type FeedTarget } from './lwc/seriesFeeder';
import { alignHandleStraighten } from './lwc/straighten';
import { msToChartTime, normalizeBars, toLinePoints, type ChartValuePoint } from './lwc/timeAdapter';
import { logicalIndexToTime, timeToLogicalIndex } from './lwc/timeMapping';
import { tvTicker } from '../../utils/symbolNames';
import { APEX_LOGO_DARK_BG_URI, APEX_LOGO_LIGHT_BG_URI } from '../../utils/apexLogo';

type AnySeries = ISeriesApi<SeriesType>;

const DEFAULT_VISIBLE_BARS = 120;
const OLDER_TRIGGER_BARS = 40;
const OLDER_RETRY_MS = 4000;

/** An indicator or script drawn with the library's own series, on the main pane or its own pane. */
interface Study {
  id: string;
  indicatorId?: string;
  title: string;
  pane: 'main' | 'sub';
  series: IndicatorSeries[];
  hlines: { value: number; color: string; dashed?: boolean }[];
}

interface StudyEntry {
  sig: string;
  series: AnySeries[];
  feeders: SeriesFeeder<ChartValuePoint>[];
  priceLines: { series: AnySeries; line: IPriceLine }[];
}

interface Engine {
  chart: IChartApi;
  primitive: DrawingsPrimitive;
  controller: DrawingController;
  router: PointerRouter;
  main: AnySeries | null;
  mainKey: string;
  mainOptions: string;
  mainStyle: string;
  mainFeeder: SeriesFeeder<{ time: never } & { time: number }>;
  studies: Map<string, StudyEntry>;
  /** One drawing layer per indicator pane, keyed by the study id that owns the pane. */
  panePrims: Map<string, { prim: DrawingsPrimitive; series: AnySeries }>;
  makePanePrimitive: () => DrawingsPrimitive;
  hlines: IPriceLine[];
  hlineSig: string;
  key: string;
  baseValue: number | null;
  paneCount: number;
  layoutSig: string;
  olderRequest: { firstTime: number; at: number } | null;
  lastHover: Bar | null;
  latestHidden: boolean | null;
  /** The price series held candles at the last sync (false after a reload that came back empty). */
  hadBars: boolean;
  positionToken: number;
  lastUserInput: number;
  disposed: boolean;
  pushDrawings: () => void;
}

/** Dev/test hook: lets the browser test harness inspect real chart state. Not used by the app. */
export interface LwcDebugApi {
  getRange: () => LogicalRange | null;
  paneCount: () => number;
  mainDataLength: () => number;
  indicatorDataLengths: () => Record<string, number[]>;
  coordOf: (timeMs: number, price: number) => { x: number | null; y: number | null };
  barSpacing: () => number;
  setRange: (from: number, to: number) => void;
  instanceId: number;
}
export const lwcDebugRegistry = new Map<string, LwcDebugApi>();
if (typeof window !== "undefined") (window as unknown as { __lwcDebug?: unknown }).__lwcDebug = lwcDebugRegistry;
let instanceCounter = 0;

const coarsePointer = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

export const LightweightChartCanvas = forwardRef<ChartCanvasHandle, ChartCanvasProps>(
  function LightweightChartCanvas(props, ref) {
    const { slot, chartSettings, isDark } = props;
    const containerRef = useRef<HTMLDivElement>(null);
    const hudRef = useRef<ChartHudHandle>(null);
    // Leaving replay-start picking (cancel, exit, or start) must also forget the remembered crosshair
    // position, otherwise the next pan / price tick draws the line again and it never goes away.
    const crosshairForgetRef = useRef<() => void>(() => {});
    useEffect(() => { if (!props.replayPickingStart) crosshairForgetRef.current(); }, [props.replayPickingStart]);
    const propsRef = useRef(props);
    propsRef.current = props;
    const engineRef = useRef<Engine | null>(null);
    const [engine, setEngine] = useState<Engine | null>(null);
    // Entering Bar Replay: the scissors start on a candle near the middle of the screen, so a single
    // tap already works and a drag only has to fine-tune the position (like TradingView).
    useEffect(() => {
      if (!props.replayPickingStart || !engine) return;
      const t = window.setTimeout(() => {
        const el = containerRef.current;
        if (!el || scissorsRef.current || !propsRef.current.replayPickingStart) return;
        // Re-picking while a replay is running: the line starts on the candle the replay is on.
        const cut = propsRef.current.replayCutoffTime;
        const list = barsRef.current;
        if (cut !== null && list.length > 0) {
          let idx = list.length - 1;
          while (idx > 0 && list[idx].time > cut) idx--;
          scissorsIndexRef.current(idx, el.clientHeight * 0.45);
        } else {
          scissorsPlaceRef.current(el.clientWidth * 0.5, el.clientHeight * 0.45);
        }
        const sc = scissorsRef.current;
        const bar = sc ? barsRef.current[(sc as { index: number }).index] : null;
        if (bar) propsRef.current.onReplayHold?.(bar.time);
      }, 60);
      return () => window.clearTimeout(t);
    }, [props.replayPickingStart, engine, props.bars.length]);
    const [placement, setPlacement] = useState<PlacementStatus | null>(null);
    const touchRef = useRef(coarsePointer());
    const crosshairRef = useRef<Point | null>(null);
    const scissorsRef = useRef<{ index: number; y: number } | null>(null);
    const wasPickingRef = useRef(false);
    const wasReplayRef = useRef(false);
    const scissorsDrawRef = useRef<() => void>(() => {});
    const scissorsPlaceRef = useRef<(x: number, y: number) => void>(() => {});
    const scissorsIndexRef = useRef<(index: number, y: number) => void>(() => {});
    const plusPriceRef = useRef<number | null>(null);
    const scaleSide = chartSettings.scales.side === 'left' ? 'left' : 'right';
    const precision = chartSettings.precisionMode === 'auto' ? slot.precision : chartSettings.precisionMode;
    const precisionRef = useRef(precision);
    precisionRef.current = precision;

    // ---- derived data (ms timestamps, app convention) -------------------------------------
    const bars: Bar[] = useMemo(() => {
      const raw =
        // While a replay runs, the cut candles stay hidden, also while Select bar is open (like
        // TradingView): a new start can only be picked at or before the candle the replay is on.
        props.replayCutoffTime !== null
          ? props.bars.filter((b) => b.time <= (props.replayCutoffTime as number))
          : props.bars;
      return normalizeBars(raw);
    }, [props.bars, props.replayPickingStart, props.replayCutoffTime]);
    const barsRef = useRef<Bar[]>(bars);
    barsRef.current = bars;

    const visibleIndicators = useMemo(
      () =>
        slot.indicators.filter((ind) => {
          if (!ind.visible) return false;
          if (!ind.visibleTimeframes || ind.visibleTimeframes === 'all') return true;
          return ind.visibleTimeframes.includes(slot.timeframe);
        }),
      [slot.indicators, slot.timeframe]
    );

    // Sequential computation (each indicator may read earlier ones) so indicators-on-indicators still work.
    const computed = useMemo(() => {
      const map = new Map<string, IndicatorComputation>();
      const primary = new Map<string, (number | null)[]>();
      for (const ind of visibleIndicators) {
        const comp = computeIndicator(ind, bars, primary);
        map.set(ind.id, comp);
        if (comp.series.length > 0) primary.set(ind.id, comp.series[0].values);
      }
      return map;
    }, [visibleIndicators, bars]);

    const studies: Study[] = useMemo(() => {
      const out: Study[] = [];
      for (const ind of visibleIndicators) {
        const comp = computed.get(ind.id);
        if (!comp) continue;
        out.push({
          id: ind.id, indicatorId: ind.id, title: ind.name, pane: ind.pane === 'sub' ? 'sub' : 'main',
          series: comp.series.map((s) => ({ ...s, lineWidth: s.lineWidth ?? ind.lineWidth, lineStyle: s.lineStyle ?? ind.lineStyle })),
          hlines: comp.hlines ?? [],
        });
      }
      for (const result of props.pineResults) {
        const plots = result.plots.filter((p) => p.pane === 'sub');
        if (plots.length === 0) continue;
        out.push({
          id: `pine:${result.scriptId}`, title: result.scriptName, pane: 'sub',
          series: plots.map((p, i) => ({
            key: `${i}:${p.name}`, label: p.name, color: p.color, lineWidth: p.lineWidth, values: p.values, colorPerBar: p.colors,
            style: p.style === 'histogram' ? 'histogram' : p.style === 'circles' ? 'dots' : 'line',
          })),
          hlines: result.hlines.filter((h) => h.pane === 'sub').map((h) => ({ value: h.price, color: h.color, dashed: true })),
        });
      }
      return out;
    }, [visibleIndicators, computed, props.pineResults]);
    const studiesRef = useRef(studies);
    studiesRef.current = studies;

    const drawings: DrawingObject[] = useMemo(
      () =>
        props.drawingsHidden
          ? []
          : slot.drawings
              .filter(
                (d) =>
                  d.visible !== false &&
                  (!d.timeframes || d.timeframes === 'all' || d.timeframes.includes(slot.timeframe))
              )
              .sort((a, b) => (a.z ?? 0) - (b.z ?? 0)),
      [slot.drawings, slot.timeframe, props.drawingsHidden]
    );
    const drawingsRef = useRef(drawings);
    drawingsRef.current = drawings;

    const tradingScene = useCallback((positions: PaperPosition[]) => {
      const p = propsRef.current;
      const last = barsRef.current[barsRef.current.length - 1];
      return {
        positions, orders: p.orders, alerts: p.alerts, lastClose: last ? last.close : null,
        options: {
          showPositions: p.chartSettings.trading?.showPositions,
          showOrders: p.chartSettings.trading?.showOrders,
          showAlertLines: p.chartSettings.alertsSettings?.showAlertLines,
          onlyActiveAlerts: p.chartSettings.alertsSettings?.onlyActiveAlerts,
          alertLineColor: p.chartSettings.alertsSettings?.alertLineColor,
        },
      };
    }, []);

    // ---- chart lifecycle: create once, dispose fully on unmount ----------------------------
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const chart = createChart(el, {
        autoSize: true, // library-owned ResizeObserver; removed by chart.remove()
        layout: { attributionLogo: false }, // replaced by the ApexChart mark below
        handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
        handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
        kineticScroll: { touch: true, mouse: false },
        timeScale: {
          minBarSpacing: 1,
          rightOffset: propsRef.current.chartSettings.canvas.rightOffsetBars ?? 8,
          tickMarkFormatter: (t: Time, type: number) =>
            tickLabel(Number(t) * 1000, type, propsRef.current.slot.timeframe, propsRef.current.chartSettings.timezone),
        },
      });
      const ts = chart.timeScale();
      const eng = {} as Engine;
      const side = () => (propsRef.current.chartSettings.scales.side === 'left' ? 'left' : 'right');
      const timeframeMs = () => timeframeToMs(propsRef.current.slot.timeframe);
      const paneHeight = () => chart.panes()[0]?.getHeight() ?? 0;
      const paneLeft = () => (side() === 'left' ? chart.priceScale('left').width() : 0);

      const primitiveEnv = (isMain: boolean): DrawingPrimitiveContext => ({
        getBars: () => barsRef.current,
        getPrecision: () => precisionRef.current,
        getIsDark: () => propsRef.current.isDark,
        getBgColor: () => backgroundColors(propsRef.current.chartSettings, propsRef.current.isDark).bgTop,
        getFallbackStepMs: timeframeMs,
        getTimeLabel: (ms) => formatCrosshairTime(ms, propsRef.current.slot.timeframe, propsRef.current.chartSettings.timezone),
        getCountdown: () => {
          if (!isMain) return null;
          const p = propsRef.current;
          const scales = p.chartSettings.scales;
          if (!scales.showCountdown || !scales.showLastPriceLabel || p.replayCutoffTime !== null) return null;
          const last = barsRef.current[barsRef.current.length - 1];
          if (!last) return null;
          const left = last.time + timeframeMs() - Date.now();
          if (left <= 0 || left > timeframeMs() * 1.5) return null; // closed market: nothing to count down
          return {
            price: last.close, text: formatCountdown(Math.ceil(left / 1000)),
            color: last.close >= last.open ? p.chartSettings.bullBody : p.chartSettings.bearBody,
          };
        },
      });
      const primitive = new DrawingsPrimitive(primitiveEnv(true));
      eng.makePanePrimitive = () => new DrawingsPrimitive(primitiveEnv(false));

      // ---- the pane the controller works in: 'main' (null) or an indicator pane --------------
      let active: { id: string; top: number } | null = null;
      const entryOf = () => (active ? eng.panePrims.get(active.id) ?? null : null);
      const activePrim = () => entryOf()?.prim ?? primitive;
      const activeSeries = (): AnySeries | null => entryOf()?.series ?? eng.main;
      const activeTop = () => active?.top ?? 0;
      const activeHeight = () => {
        const e = entryOf();
        return e ? e.series.getPane().getHeight() : paneHeight();
      };
      const isMainDrawing = (d: DrawingObject) => !d.paneId || d.paneId === 'main';
      const paneTop = (series: AnySeries): number | null => {
        const html = series.getPane().getHTMLElement();
        if (html) return html.getBoundingClientRect().top - el.getBoundingClientRect().top;
        let top = 0;
        const idx = series.getPane().paneIndex();
        chart.panes().forEach((p, i) => { if (i < idx) top += p.getHeight() + 1; });
        return top;
      };
      const paneAt = (y: number) => {
        for (const [id, e] of eng.panePrims) {
          const top = paneTop(e.series);
          if (top === null) continue;
          if (y >= top && y < top + e.series.getPane().getHeight()) return { id, top };
        }
        return null;
      };
      const pushDrawings = () => {
        const all = drawingsRef.current;
        primitive.setScene({ drawings: all.filter(isMainDrawing) });
        for (const [id, e] of eng.panePrims) e.prim.setScene({ drawings: all.filter((d) => d.paneId === id) });
      };
      eng.pushDrawings = pushDrawings;
      const setActivePane = (pane: { id: string; top: number } | null) => {
        if (controller.busy()) return active; // a half placed drawing stays in its pane
        const next = pane && eng.panePrims.has(pane.id) ? pane : null;
        if (next?.id !== active?.id) {
          const old = activePrim();
          old.setScene({ draft: null, preview: null, ruler: null, zoomBox: null });
        }
        active = next;
        return active;
      };

      const mapper = () => activePrim().buildMapper(ts.width(), activeHeight());
      const xToTime = (x: number): number | null => {
        const index = primitive.xToIndex(x);
        if (index === null || barsRef.current.length === 0) return null;
        return logicalIndexToTime(primitive.times(), index, timeframeMs());
      };
      const priceAt = (y: number): number | null => { const sr = activeSeries(); return sr ? sr.coordinateToPrice(y) : null; };

      crosshairForgetRef.current = () => {
        crosshairRef.current = null; hudRef.current?.crosshair(null);
        scissorsRef.current = null; hudRef.current?.scissors(null);
      };
      /**
       * Bar Replay scissors: a blue line snapped to the centre of a candle, with the future dimmed.
       * The candle index is remembered so the line stays on its candle when the chart is zoomed.
       */
      const drawScissors = () => {
        const sc = scissorsRef.current;
        if (!sc) { hudRef.current?.scissors(null); return; }
        const x = primitive.indexToX(sc.index);
        const bar = barsRef.current[sc.index];
        if (x === null || !bar) { hudRef.current?.scissors(null); return; }
        const left = paneLeft();
        hudRef.current?.scissors({
          x: left + x, y: sc.y, paneLeft: left, paneWidth: ts.width(),
          plotHeight: Math.max(0, el.clientHeight - ts.height()),
          label: 'Re: ' + formatCrosshairTime(bar.time, propsRef.current.slot.timeframe, propsRef.current.chartSettings.timezone),
        });
      };
      const scissorsAt = (index: number | null, y: number) => {
        const n = barsRef.current.length;
        if (index === null || n === 0) return;
        const i = Math.max(0, Math.min(n - 1, Math.round(index)));
        scissorsRef.current = { index: i, y: Math.max(0, Math.min(paneHeight(), y)) };
        drawScissors();
      };
      scissorsDrawRef.current = drawScissors;
      scissorsPlaceRef.current = (x, y) => scissorsAt(primitive.xToIndex(x), y);
      scissorsIndexRef.current = (index, y) => scissorsAt(index, y);
      /** Places (or hides) the finger crosshair used while creating drawings. */
      const showCrosshair = (p: Point | null) => {
        crosshairRef.current = p;
        if (!p) { hudRef.current?.crosshair(null); return; }
        const price = priceAt(p.y);
        const time = xToTime(p.x);
        const left = paneLeft();
        hudRef.current?.crosshair({
          x: left + p.x, y: activeTop() + p.y, paneLeft: left, paneWidth: ts.width(),
          plotHeight: Math.max(0, el.clientHeight - ts.height()),
          price: price === null ? '' : formatPrice(price, precisionRef.current),
          time: time === null ? '' : formatCrosshairTime(time, propsRef.current.slot.timeframe, propsRef.current.chartSettings.timezone),
          priceOnLeft: side() === 'left',
        });
      };

      const controller = new DrawingController({
        tool: () => propsRef.current.activeTool,
        drawings: () => (active ? drawingsRef.current.filter((d) => d.paneId === active!.id) : drawingsRef.current.filter(isMainDrawing)),
        selectedId: () => propsRef.current.selectedDrawingId,
        locked: () => propsRef.current.drawingsLocked,
        stayInDrawingMode: () => propsRef.current.stayInDrawingMode,
        magnet: () => (active ? 'off' : propsRef.current.magnetStrength),
        bars: () => barsRef.current,
        timeframeMs,
        mapper,
        pixelToRaw: (x, y) => {
          const time = xToTime(x), price = priceAt(y);
          return time === null || price === null ? null : { time, price };
        },
        xToTime,
        priceSpan: () => {
          const a = priceAt(0), b = priceAt(activeHeight());
          return a === null || b === null ? null : Math.abs(a - b);
        },
        paneWidth: () => ts.width(),
        paneHeight: activeHeight,
        barSpacing: () => ts.options().barSpacing,
        onAddDrawing: (d0) => {
          const d = { ...d0, paneId: active ? active.id : 'main' };
          drawingsRef.current = [...drawingsRef.current, d]; // usable before React re-renders
          pushDrawings();
          propsRef.current.onAddDrawing(d);
        },
        onUpdateDrawing: (d) => {
          drawingsRef.current = drawingsRef.current.map((o) => (o.id === d.id ? d : o));
          pushDrawings();
          propsRef.current.onUpdateDrawing(d);
        },
        onDeleteDrawing: (id) => {
          drawingsRef.current = drawingsRef.current.filter((o) => o.id !== id);
          pushDrawings();
          propsRef.current.onDeleteDrawing(id);
        },
        onSelectDrawing: (id) => propsRef.current.onSelectDrawing(id),
        onRequestTextDrawing: (point, type) => propsRef.current.onRequestTextDrawing(point, type, active ? active.id : 'main'),
        onToolUsed: () => propsRef.current.onToolUsed(),
        onZoomRange: (x0, x1) => {
          const from = primitive.xToIndex(x0), to = primitive.xToIndex(x1);
          if (from !== null && to !== null && to - from >= 1) ts.setVisibleLogicalRange({ from, to } as unknown as LogicalRange);
        },
        setDraft: (draft) => activePrim().setScene({ draft }),
        setPreview: (preview) => activePrim().setScene({ preview }),
        setRuler: (ruler) => activePrim().setScene({ ruler }),
        setZoomBox: (zoomBox) => activePrim().setScene({ zoomBox }),
        setCrosshair: (p) => {
          if (p) chart.clearCrosshairPosition();
          showCrosshair(p);
        },
        setPlacement,
        redraw: () => activePrim().requestRedraw(),
      });

      const barAt = (index: number): Bar | null => barsRef.current[Math.round(index)] ?? null;

      /** True when a pane position is on (or right next to) a candle. */
      const candleAt = (x: number, y: number, tolerance: number) => {
        const m = mapper();
        const index = primitive.xToIndex(x);
        if (!m || index === null) return false;
        const type = propsRef.current.slot.chartType;
        const family = mainFamily(type);
        const reach = Math.max(ts.options().barSpacing / 2, tolerance);
        const center = Math.round(index);
        const near = barsRef.current.slice(Math.max(0, center - 3), center + 4);
        const shown = shownBars(near, type);
        return shown.some((bar, i) => {
          if (Math.abs(m.timeToX(near[i].time) - x) > reach) return false;
          const flat = family === 'line' || family === 'area' || family === 'baseline';
          const a = m.priceToY(flat ? bar.close : bar.high);
          const b = m.priceToY(flat ? bar.close : bar.low);
          return y >= Math.min(a, b) - tolerance && y <= Math.max(a, b) + tolerance;
        });
      };

      const scale = () => chart.priceScale(side());

      const router = attachPointerRouter(el, {
        controller,
        tool: () => propsRef.current.activeTool,
        geometry: () => ({
          paneLeft: paneLeft(), paneWidth: ts.width(), paneHeight: paneHeight(),
          height: el.clientHeight, timeAxisHeight: ts.height(),
        }),
        paneAt,
        setActivePane,
        replayPicking: () => propsRef.current.replayPickingStart,
        replayLineX: () => { const sc = scissorsRef.current; return sc ? primitive.indexToX(sc.index) : null; },
        replayMove: (x, y) => {
          scissorsAt(primitive.xToIndex(x), y);
          const sc = scissorsRef.current;
          const bar = sc ? barsRef.current[sc.index] : null;
          propsRef.current.onReplayHold?.(bar ? bar.time : null);
        },
        replayHold: () => {
          const sc = scissorsRef.current;
          const bar = sc ? barsRef.current[sc.index] : null;
          propsRef.current.onReplayHold?.(bar ? bar.time : null);
        },
        onReplayPick: (x) => {
          // Start at the scissors line; only when none was placed yet, at the tapped candle.
          if (!scissorsRef.current) scissorsAt(primitive.xToIndex(x), 0);
          // After looking back, the line may be off screen: the first tap brings it to the tapped candle, the next one starts.
          const lineX = scissorsRef.current ? primitive.indexToX(scissorsRef.current.index) : null;
          if (lineX === null || lineX < 0 || lineX > ts.width()) {
            scissorsAt(primitive.xToIndex(x), paneHeight() * 0.45);
            const moved = scissorsRef.current;
            const mb = moved ? barsRef.current[moved.index] : null;
            propsRef.current.onReplayHold?.(mb ? mb.time : null);
            return;
          }
          const sc = scissorsRef.current;
          const bar = sc ? barsRef.current[sc.index] : null;
          if (bar) propsRef.current.onSelectReplayStart(bar.time);
        },
        sltpAt: (_x, y, touch) => {
          const p = propsRef.current;
          if (p.chartSettings.trading?.showPositions === false || !eng.main) return null;
          const reach = touch ? 14 : 6;
          for (const pos of p.positions) {
            for (const kind of ['sl', 'tp'] as const) {
              const price = kind === 'sl' ? pos.stopLoss : pos.takeProfit;
              const at = price ? eng.main.priceToCoordinate(price) : null;
              if (at !== null && Math.abs(at - y) <= reach) return { posId: pos.id, kind };
            }
          }
          return null;
        },
        sltpMove: (hit, y) => {
          const price = priceAt(y);
          if (price === null) return;
          primitive.setScene({
            trading: tradingScene(propsRef.current.positions.map((p) =>
              p.id === hit.posId ? { ...p, [hit.kind === 'sl' ? 'stopLoss' : 'takeProfit']: price } : p)),
          });
        },
        sltpEnd: (hit, y, commit) => {
          const pos = propsRef.current.positions.find((p) => p.id === hit.posId);
          const price = priceAt(y);
          if (commit && pos && price !== null) {
            propsRef.current.onUpdatePositionSLTP(pos.id, hit.kind === 'sl' ? price : pos.stopLoss, hit.kind === 'tp' ? price : pos.takeProfit);
          } else {
            primitive.setScene({ trading: tradingScene(propsRef.current.positions) });
          }
        },
        onTap: () => propsRef.current.onChartTap?.(),
        onDoubleTap: (x, y, touch) => {
          // The window opens after the tap has finished, so the tap cannot press something in it.
          const drawing = controller.drawingAt(x, y, touch);
          if (drawing) {
            propsRef.current.onSelectDrawing(drawing.id);
            window.setTimeout(() => propsRef.current.onOpenDrawingSettings?.(drawing.id), 60);
          } else if (!active && candleAt(x, y, touch ? 16 : 5)) {
            chart.clearCrosshairPosition();
            window.setTimeout(() => propsRef.current.onOpenChartSettings?.(), 60);
          }
        },
        onPriceAxisEnd: (tap) => {
          // The library changes auto scale after our pointer event, so read it a moment later.
          window.setTimeout(() => {
            if (eng.disposed) return;
            const auto = scale().options().autoScale;
            if (auto !== propsRef.current.slot.autoScale) propsRef.current.onAutoScaleChange?.(auto);
            if (tap) propsRef.current.onPriceAxisTap?.();
          }, 40);
        },
        verticalPanStart: () => {
          const s = scale();
          if (!s.options().autoScale) return false; // already free: the library moves it itself
          const range = s.getVisibleRange?.() ?? null;
          s.applyOptions({ autoScale: false });
          propsRef.current.onAutoScaleChange?.(false);
          propsRef.current.onPriceAxisTap?.(); // shows the A button that brings auto scale back
          const mode = propsRef.current.slot.priceScaleMode;
          if (!range || (mode !== 'normal' && mode !== 'log')) return false;
          s.setVisibleRange(range);
          return true;
        },
        verticalPan: (dy) => {
          const s = scale();
          const range = s.getVisibleRange?.();
          if (!range || !eng.main) return;
          const from = eng.main.priceToCoordinate(range.from), to = eng.main.priceToCoordinate(range.to);
          if (from === null || to === null) return;
          const a = eng.main.coordinateToPrice(from - dy), b = eng.main.coordinateToPrice(to - dy);
          if (a !== null && b !== null && b > a) s.setVisibleRange({ from: a, to: b });
        },
        onUserInput: () => { eng.lastUserInput = Date.now(); },
        setCursor: (cursor) => { el.style.cursor = cursor; },
      });

      Object.assign(eng, {
        chart, primitive, controller, router, main: null, mainKey: '', mainOptions: '', mainStyle: '',
        mainFeeder: new SeriesFeeder(), studies: new Map(), panePrims: new Map(), hlines: [], hlineSig: '', key: '', baseValue: null,
        paneCount: 1, layoutSig: '', olderRequest: null, lastHover: null, latestHidden: null, hadBars: false, positionToken: 0,
        lastUserInput: 0, disposed: false,
      } satisfies Partial<Record<keyof Engine, unknown>>);

      const onRange = (range: LogicalRange | null) => {
        if (eng.disposed) return;
        if (crosshairRef.current) showCrosshair(crosshairRef.current);
        if (scissorsRef.current) drawScissors();
        if (!range) return;
        const n = barsRef.current.length;
        if (n === 0) return;
        const hidden = range.to < n - 1;
        if (hidden !== eng.latestHidden) {
          eng.latestHidden = hidden;
          propsRef.current.onLatestHiddenChange?.(hidden);
        }
        // Share the window with linked charts only when the user moved it.
        if (Date.now() - eng.lastUserInput < 1500) {
          propsRef.current.onTimeWindowChange?.(ts.options().barSpacing, ts.scrollPosition());
          // what the user did by hand is what every new timeframe, symbol and replay start keeps
          saveView({ barSpacing: ts.options().barSpacing, rightOffset: ts.scrollPosition() });
        }
        if (range.from < OLDER_TRIGGER_BARS) {
          const firstTime = barsRef.current[0].time;
          const now = Date.now();
          // Pagination only. Rolling-window eviction moves the first bar NEWER and never re-triggers.
          if (shouldRequestOlder(eng.olderRequest, firstTime, now, OLDER_RETRY_MS)) {
            eng.olderRequest = { firstTime, at: now };
            propsRef.current.onLoadOlderBars();
          }
        }
      };
      ts.subscribeVisibleLogicalRangeChange(onRange);

      const onCross = (param: MouseEventParams) => {
        if (eng.disposed) return;
        const p = propsRef.current;
        const index = param.logical == null ? null : Math.round(param.logical as number);
        const bar = index != null ? barsRef.current[index] ?? null : null;
        const point = param.point ?? null;
        const inMainPane = !!point && ((param as { paneIndex?: number }).paneIndex ?? 0) === 0;

        // "+" next to the price scale, and the dot cursors.
        const price = point && inMainPane ? priceAt(point.y) : null;
        const wantsPlus = p.chartSettings.scales.showPlusButton !== false && isCursorTool(p.activeTool) && !p.replayPickingStart;
        if (point && price !== null && wantsPlus) {
          plusPriceRef.current = price;
          const x = side() === 'left' ? paneLeft() + 2 : ts.width() - 24;
          hudRef.current?.plus({ x, y: point.y - 11 });
        } else if (point || touchRef.current) {
          hudRef.current?.plus(null); // a mouse resting on the button must not make it disappear
        }
        const dotted = p.cursorMode === 'dot' || p.cursorMode === 'demonstration';
        hudRef.current?.dot(dotted && point ? { x: paneLeft() + point.x, y: point.y } : null);

        // Crosshair shared with linked charts (only movements made by the user).
        if (param.sourceEvent) {
          p.onCrosshairMove({
            sourceSlotId: p.slot.id,
            time: point && index != null ? bar?.time ?? logicalIndexToTime(primitive.times(), index, timeframeMs()) : null,
            price,
          });
        }

        if (bar === eng.lastHover) return;
        eng.lastHover = bar;
        const values: Record<string, { label: string; color: string; value: number | null }[]> = {};
        if (bar && index != null) {
          for (const study of studiesRef.current) {
            if (!study.indicatorId) continue;
            values[study.indicatorId] = study.series.map((s) => ({ label: s.label, color: s.color, value: s.values[index] ?? null }));
          }
        }
        p.onHoverBarChange(bar, values);
      };
      chart.subscribeCrosshairMove(onCross);

      const notePointer = (e: PointerEvent) => {
        touchRef.current = e.pointerType !== 'mouse';
        primitive.handleRadius = touchRef.current ? 8 : 6;
      };
      window.addEventListener('pointerdown', notePointer, true);
      primitive.handleRadius = touchRef.current ? 8 : 6;
      // Mac trackpad pinch arrives as ctrl + wheel: zoom around the pointer, not the page.
      const onPinch = (e: WheelEvent) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        e.stopPropagation();
        const t = chart.timeScale();
        const r = t.getVisibleLogicalRange();
        const at = t.coordinateToLogical(e.clientX - el.getBoundingClientRect().left);
        if (!r || at == null) return;
        const factor = Math.exp(Math.max(-25, Math.min(25, e.deltaY)) * 0.01);
        const from = at - (at - r.from) * factor;
        const to = at + (r.to - at) * factor;
        if (to - from >= 5) t.setVisibleLogicalRange({ from, to } as LogicalRange);
      };
      el.addEventListener('wheel', onPinch, { capture: true, passive: false });
      // Safari also fires its own gesture events, which would zoom the whole page.
      const noPageZoom = (e: Event) => e.preventDefault();
      el.addEventListener('gesturestart', noPageZoom);
      el.addEventListener('gesturechange', noPageZoom);

      engineRef.current = eng;
      setEngine(eng);

      const debugId = propsRef.current.slot.id;
      lwcDebugRegistry.set(debugId, {
        instanceId: ++instanceCounter,
        getRange: () => ts.getVisibleLogicalRange(),
        paneCount: () => chart.panes().length,
        mainDataLength: () => (eng.main ? eng.main.data().length : 0),
        indicatorDataLengths: () => {
          const out: Record<string, number[]> = {};
          eng.studies.forEach((e, id) => { out[id] = e.series.map((s) => s.data().length); });
          return out;
        },
        coordOf: (timeMs, price) => ({
          x: primitive.indexToX(primitive.timeToIndex(timeMs)),
          y: eng.main ? eng.main.priceToCoordinate(price) : null,
        }),
        barSpacing: () => ts.options().barSpacing,
        setRange: (from, to) => ts.setVisibleLogicalRange({ from, to } as unknown as LogicalRange),
      });

      // A pinch or a long drag keeps changing the view after the first press. Keep the "by hand" window open
      // while fingers move, and take the final zoom once they lift (the library may still be gliding).
      const touchActive = () => { eng.lastUserInput = Date.now(); };
      let settle = 0;
      const rememberAfterLift = () => {
        window.clearTimeout(settle);
        settle = window.setTimeout(() => {
          if (eng.disposed || Date.now() - eng.lastUserInput > 2500) return;
          saveView({ barSpacing: ts.options().barSpacing, rightOffset: ts.scrollPosition() });
        }, 350);
      };
      el.addEventListener('touchmove', touchActive, { passive: true });
      el.addEventListener('touchend', rememberAfterLift, { passive: true });
      el.addEventListener('wheel', rememberAfterLift, { passive: true });
      el.addEventListener('pointerup', rememberAfterLift, { passive: true });

      return () => {
        eng.disposed = true;
        window.clearTimeout(settle);
        el.removeEventListener('touchmove', touchActive);
        el.removeEventListener('touchend', rememberAfterLift);
        el.removeEventListener('wheel', rememberAfterLift);
        el.removeEventListener('pointerup', rememberAfterLift);
        el.removeEventListener('wheel', onPinch, true);
        el.removeEventListener('gesturestart', noPageZoom);
        el.removeEventListener('gesturechange', noPageZoom);
        lwcDebugRegistry.delete(debugId);
        window.removeEventListener('pointerdown', notePointer, true);
        router.detach();
        ts.unsubscribeVisibleLogicalRangeChange(onRange);
        chart.unsubscribeCrosshairMove(onCross);
        try { eng.main?.detachPrimitive(primitive); } catch { /* already detached */ }
        chart.remove(); // disposes the auto-size observer, DOM listeners and all series/panes
        engineRef.current = null;
        setEngine(null);
      };
    }, [tradingScene]);

    // ---- theme / options -------------------------------------------------------------------
    useEffect(() => {
      if (!engine || engine.disposed) return;
      const { borderColor, ...options } = themeOptions(chartSettings, isDark, isCursorTool(props.activeTool) ? props.cursorMode : 'cross', slot.timeframe);
      engine.chart.applyOptions(options);
      const scaleOptions = priceScaleOptions(chartSettings, slot.priceScaleMode, borderColor);
      engine.chart.applyOptions({
        rightPriceScale: { ...scaleOptions, visible: scaleSide === 'right' },
        leftPriceScale: { ...scaleOptions, visible: scaleSide === 'left' },
      });
      engine.primitive.requestRedraw();
    }, [engine, isDark, chartSettings, props.cursorMode, props.activeTool, slot.timeframe, slot.priceScaleMode, scaleSide]);

    useEffect(() => {
      if (!engine || engine.disposed) return;
      engine.chart.timeScale().applyOptions({ rightOffset: chartSettings.canvas.rightOffsetBars ?? 8 });
    }, [engine, chartSettings.canvas.rightOffsetBars]);

    useEffect(() => {
      if (!engine || engine.disposed) return;
      engine.chart.priceScale(scaleSide).applyOptions({ autoScale: slot.autoScale });
    }, [engine, slot.autoScale, scaleSide]);

    /** Reports where each indicator pane sits, for the headers drawn over them. */
    const reportPanes = useCallback((eng: Engine) => {
      const el = containerRef.current;
      const report = propsRef.current.onSubPanesLayout;
      if (!el || !report || eng.disposed) return;
      const origin = el.getBoundingClientRect();
      const out: SubPaneLayoutInfo[] = [];
      for (const study of studiesRef.current) {
        if (study.pane !== 'sub') continue;
        const element = eng.studies.get(study.id)?.series[0]?.getPane?.().getHTMLElement?.();
        if (!element) continue;
        const rect = element.getBoundingClientRect();
        out.push({
          id: study.id, indicatorId: study.indicatorId, title: study.title,
          top: Math.round(rect.top - origin.top), height: Math.round(rect.height),
          latestValues: study.series.map((s) => ({ label: s.label, color: s.color, value: s.values[s.values.length - 1] ?? null })),
        });
      }
      const signature = JSON.stringify(out);
      if (signature === eng.layoutSig) return;
      eng.layoutSig = signature;
      report(out);
    }, []);

    // ---- data sync: price series, indicators, visible range ---------------------------------
    useEffect(() => {
      const eng = engine;
      if (!eng || eng.disposed) return;
      const { chart } = eng;
      const ts = chart.timeScale();
      const key = `${slot.provider}:${slot.symbol}:${slot.timeframe}`;
      const keyChanged = key !== eng.key;
      eng.key = key;
      if (keyChanged) {
        eng.olderRequest = null;
        eng.latestHidden = null;
        eng.lastHover = null;
        eng.baseValue = null;
        eng.controller.seriesChanged();
        eng.router.resetTracking();
        // A hand-set price range belongs to the old symbol and would put the new candles off screen.
        chart.priceScale(scaleSide).applyOptions({ autoScale: true });
        if (!propsRef.current.slot.autoScale) propsRef.current.onAutoScaleChange?.(true);
      }

      // The same symbol coming back after an empty spell (a reload after the connection dropped) is a
      // fresh start too: the old view and a hand-set price range may not match the new candles at all.
      const fresh = keyChanged || (!eng.hadBars && bars.length > 0);
      if (fresh && !keyChanged) {
        chart.priceScale(scaleSide).applyOptions({ autoScale: true });
        if (!propsRef.current.slot.autoScale) propsRef.current.onAutoScaleChange?.(true);
      }
      eng.hadBars = bars.length > 0;

      // Remember where the user is looking before any setData can disturb it.
      const savedRange = fresh ? null : ts.getVisibleLogicalRange();

      // 1. price series (rebuilt only when the chart type family or the scale side changes)
      const type = slot.chartType;
      const family = mainFamily(type);
      const mainKey = `${family}:${scaleSide}`;
      if (eng.baseValue === null && bars.length > 0) {
        const recent = bars.slice(-100);
        eng.baseValue = recent.reduce((sum, b) => sum + b.close, 0) / recent.length;
      }
      const options = {
        priceFormat: { type: 'price' as const, precision, minMove: Math.pow(10, -precision) },
        lastValueVisible: chartSettings.scales.showLastPriceLabel,
        priceLineVisible: chartSettings.scales.showLastPriceLine,
        title: chartSettings.scales.showSymbolNameLabel ? tvTicker(slot.symbol) : '',
        priceScaleId: scaleSide,
        ...mainSeriesOptions(type, chartSettings, slot.baselineLevel ?? eng.baseValue ?? 0),
      };
      const optionsSig = JSON.stringify(options);
      let rebuilt = false;
      if (!eng.main || eng.mainKey !== mainKey) {
        if (eng.main) {
          rebuilt = true;
          try { eng.main.detachPrimitive(eng.primitive); } catch { /* ignore */ }
          chart.removeSeries(eng.main);
          eng.hlines = [];
          eng.hlineSig = '';
        }
        eng.mainKey = mainKey;
        eng.mainFeeder.reset();
        eng.main = chart.addSeries(SERIES_DEFINITION[family], options as never, 0) as unknown as AnySeries;
        eng.main.attachPrimitive(eng.primitive);
      } else if (optionsSig !== eng.mainOptions) {
        eng.main.applyOptions(options as never);
      }
      eng.mainOptions = optionsSig;

      // 2. candles. A colour or type change redraws every point; ticks only update the newest.
      const style = styleSignature(type, chartSettings);
      const restyled = !rebuilt && eng.mainStyle !== '' && eng.mainStyle !== style;
      if (restyled) eng.mainFeeder.reset();
      eng.mainStyle = style;
      const scriptBarColors = props.pineResults.map((r) => r.barColors).filter(Boolean).pop() ?? null;
      const data = mainSeriesData(bars, type, chartSettings, scriptBarColors);
      const result = eng.mainFeeder.apply(eng.main as unknown as FeedTarget<never>, data as never, fresh);

      // 3. indicators and script panes
      const wanted = new Map(studies.map((s) => [s.id, studySignature(s, scaleSide)]));
      for (const [id, entry] of eng.studies) {
        if (wanted.get(id) !== entry.sig) {
          for (const pl of entry.priceLines) { try { pl.series.removePriceLine(pl.line); } catch { /* ignore */ } }
          for (const s of entry.series) chart.removeSeries(s);
          eng.studies.delete(id);
        }
      }
      const panes = chart.panes();
      for (let i = panes.length - 1; i >= 1; i--) {
        if (panes[i].getSeries().length === 0) chart.removePane(i);
      }
      for (const study of studies) {
        if (eng.studies.has(study.id)) continue;
        const paneIndex = study.pane === 'sub' ? chart.panes().length : 0;
        eng.studies.set(study.id, createStudyEntry(chart, study, paneIndex, scaleSide, wanted.get(study.id) as string));
      }
      for (const study of studies) {
        const entry = eng.studies.get(study.id);
        if (!entry) continue;
        study.series.forEach((s, i) => {
          if (!entry.series[i]) return;
          const points = toLinePoints(bars, s.values, s.colorPerBar);
          entry.feeders[i].apply(entry.series[i] as unknown as FeedTarget<ChartValuePoint>, points, fresh);
        });
      }
      // one drawing layer per indicator pane
      for (const [id, e] of eng.panePrims) {
        if (!eng.studies.has(id) || !e.series || !eng.studies.get(id)!.series.includes(e.series)) {
          try { e.series.detachPrimitive(e.prim); } catch { /* series already gone */ }
          eng.panePrims.delete(id);
        }
      }
      for (const study of studies) {
        const entry = eng.studies.get(study.id);
        if (study.pane !== 'sub' || !entry || entry.series.length === 0 || eng.panePrims.has(study.id)) continue;
        const prim = eng.makePanePrimitive();
        entry.series[0].attachPrimitive(prim);
        eng.panePrims.set(study.id, { prim, series: entry.series[0] });
        eng.pushDrawings();
        prim.setScene({ selectedId: propsRef.current.selectedDrawingId, hideDrawings: propsRef.current.drawingsHidden });
      }
      const paneNow = chart.panes();
      if (paneNow.length !== eng.paneCount) {
        eng.paneCount = paneNow.length;
        paneNow.forEach((p, i) => p.setStretchFactor(i === 0 ? 3.5 : 1));
      }

      // 4. visible range: never touched by live ticks ('tail'). Otherwise keep the same candles under
      //    the same pixels (prepend, eviction, gap fill) or position fresh for a genuinely new series.
      const n = bars.length;
      const rightOffset = chartSettings.canvas.rightOffsetBars ?? 8;
      const defaultView = () => {
        if (n === 0) return;
        const mine = getSavedView();
        if (mine) {
          // the zoom and margin the user set by hand: never snap back to the built-in 120 candles
          ts.applyOptions({ barSpacing: mine.barSpacing });
          ts.scrollToPosition(usableOffset(mine.rightOffset, mine.barSpacing, ts.width()), false);
          return;
        }
        ts.setVisibleLogicalRange({ from: n - 1 - Math.min(n - 1, DEFAULT_VISIBLE_BARS), to: n - 1 + rightOffset } as unknown as LogicalRange);
      };
      // Select bar while a replay is running keeps the cut candles hidden, so the candles do not change and
      // the view stays where it is (the replay candle stays on screen).
      const pk = propsRef.current;
      const enteringPick = pk.replayPickingStart && !wasPickingRef.current;
      const leavingPick = !pk.replayPickingStart && wasPickingRef.current;
      wasPickingRef.current = pk.replayPickingStart;
      // The price axis must follow the candles whenever replay moves the chart to other candles: opening
      // Select bar, starting at the chosen bar, or a jump (date, first bar, random bar). A price range set
      // by hand (any vertical drag turns auto-scale off) belongs to the old view and would leave the chart
      // empty, with the candles above or below the screen.
      const inReplay = pk.replayCutoffTime !== null || pk.replayPickingStart;
      const leftReplay = !inReplay && wasReplayRef.current; // closed, or jumped to real-time
      wasReplayRef.current = inReplay;
      const replayMoved = enteringPick || leavingPick || leftReplay || (pk.replayCutoffTime !== null && result.change === 'new' && !fresh);
      if (replayMoved) {
        chart.priceScale(scaleSide).applyOptions({ autoScale: true });
        if (!pk.slot.autoScale) pk.onAutoScaleChange?.(true);
      }
      if (n > 0 && result.full) {
        const target = restoredRange(savedRange, result);
        if (target) {
          ts.setVisibleLogicalRange(target as unknown as LogicalRange);
        } else if ((rebuilt || restyled) && savedRange) {
          ts.setVisibleLogicalRange(savedRange); // same data, new look
        } else {
          defaultView();
          const token = ++eng.positionToken;
          // The container may not have been laid out yet on first paint; re-apply once.
          requestAnimationFrame(() => { if (!eng.disposed && token === eng.positionToken) defaultView(); });
        }
      }

      if (crosshairRef.current) {
        const at = crosshairRef.current;
        requestAnimationFrame(() => { if (!eng.disposed && crosshairRef.current === at) eng.controller.pointerRefresh(); });
      }
      requestAnimationFrame(() => reportPanes(eng));
    }, [engine, bars, studies, slot.provider, slot.symbol, slot.timeframe, slot.chartType, slot.baselineLevel, precision, chartSettings, scaleSide, reportPanes]);

    useEffect(() => {
      const el = containerRef.current;
      if (!engine || !el) return;
      const later = () => requestAnimationFrame(() => reportPanes(engine));
      const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
      observer?.observe(el);
      el.addEventListener('pointerup', later); // pane dividers can be dragged
      return () => { observer?.disconnect(); el.removeEventListener('pointerup', later); };
    }, [engine, reportPanes]);

    // ---- drawings and other overlays -------------------------------------------------------
    useEffect(() => {
      if (!engine || engine.disposed) return;
      const shared = {
        hideDrawings: props.drawingsHidden, selectedId: props.selectedDrawingId,
        // A finished drag or an edit has reached the saved drawings; its preview is no longer needed.
        ...(engine.controller.isDragging() ? {} : { preview: null }),
      };
      engine.primitive.setScene(shared);
      for (const e of engine.panePrims.values()) e.prim.setScene(shared);
      engine.pushDrawings();
    }, [engine, drawings, props.drawingsHidden, studies]);

    useEffect(() => {
      if (!engine || engine.disposed) return;
      engine.primitive.setScene({ selectedId: props.selectedDrawingId });
      for (const e of engine.panePrims.values()) e.prim.setScene({ selectedId: props.selectedDrawingId });
    }, [engine, props.selectedDrawingId]);

    useEffect(() => {
      if (!engine || engine.disposed) return;
      const { canvas, scales, events } = chartSettings;
      const mode = canvas.watermarkMode ?? (canvas.showWatermark ? 'always' : 'off');
      const watermarkOn = canvas.showWatermark && (mode === 'always' || (mode === 'replay' && props.replayCutoffTime !== null));
      engine.primitive.setScene({
        bull: chartSettings.bullBody, bear: chartSettings.bearBody,
        compares: slot.compares
          .filter((c) => c.visible && props.compareSeries[c.id]?.length)
          .map((c) => ({ color: c.color, values: alignCompare(bars, props.compareSeries[c.id]) })),
        pine: props.pineResults.map((r) => ({
          plots: r.plots.filter((p) => p.pane === 'main'), markers: r.markers, bgColors: r.bgColors, drawings: r.drawings,
        })),
        trading: tradingScene(props.positions),
        watermark: watermarkOn
          ? {
              text: `${slot.symbol} · ${slot.timeframe}`,
              color: canvas.watermarkColor || (isDark ? '#8A94A6' : '#64748B'),
              opacity: canvas.watermarkOpacity ?? 0.08,
            }
          : null,
        sessionBreaks: !!events?.showSessionBreaks,
        volumeProfile: slot.showVPVR,
        highLow: scales.showHighLow,
      });
    }, [engine, bars, chartSettings, isDark, slot.compares, slot.symbol, slot.timeframe, slot.showVPVR, props.compareSeries,
      props.pineResults, props.positions, props.orders, props.alerts, props.replayCutoffTime, tradingScene]);

    // Script horizontal lines on the main pane.
    useEffect(() => {
      const main = engine?.main;
      if (!engine || engine.disposed || !main) return;
      const wantedLines = props.pineResults.flatMap((r) => r.hlines.filter((h) => h.pane === 'main'));
      const signature = `${engine.mainKey}|${JSON.stringify(wantedLines)}`;
      if (signature === engine.hlineSig) return;
      for (const line of engine.hlines) { try { main.removePriceLine(line); } catch { /* ignore */ } }
      engine.hlines = wantedLines.map((h) =>
        main.createPriceLine({ price: h.price, color: h.color, title: h.title, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false }));
      engine.hlineSig = signature;
    }, [engine, props.pineResults, slot.chartType, scaleSide]);

    // The countdown to the next candle ticks even when no price arrives.
    useEffect(() => {
      if (!engine || !chartSettings.scales.showCountdown) return;
      const timer = window.setInterval(() => { if (!engine.disposed) engine.primitive.requestRedraw(); }, 1000);
      return () => window.clearInterval(timer);
    }, [engine, chartSettings.scales.showCountdown]);

    // ---- tool changes ------------------------------------------------------------------------
    useEffect(() => {
      if (!engine || engine.disposed) return;
      engine.router.resetTracking();
      hudRef.current?.plus(null);
      if (containerRef.current) containerRef.current.style.cursor = '';
      engine.controller.toolChanged(touchRef.current);
    }, [engine, props.activeTool]);

    // ---- linked charts ------------------------------------------------------------------------
    useEffect(() => {
      if (!engine || engine.disposed || !engine.main) return;
      const link = props.syncedCrosshair;
      if (!link || link.sourceSlotId === slot.id) return;
      // Several charts get this update at the same moment. One that is still starting up (no size yet, no candles
      // on its series yet) must be skipped: placing the crosshair on a series that is not ready throws.
      try {
        const list = barsRef.current;
        if (link.time === null) { engine.chart.clearCrosshairPosition(); return; }
        const box = containerRef.current;
        const seriesReady = (() => { try { return engine.main.data().length > 0; } catch { return false; } })();
        if (list.length === 0 || !seriesReady || !box || box.clientWidth === 0 || box.clientHeight === 0) return;
        const index = Math.round(timeToLogicalIndex(list.map((b) => b.time), link.time, timeframeToMs(slot.timeframe)));
        const bar = list[Math.max(0, Math.min(list.length - 1, index))];
        if (!bar || !Number.isFinite(bar.close)) return;
        engine.chart.setCrosshairPosition(bar.close, msToChartTime(bar.time), engine.main);
      } catch { /* the chart is not ready yet or was just removed: the next crosshair move syncs it */ }
    }, [engine, props.syncedCrosshair, slot.id, slot.timeframe]);

    useEffect(() => {
      if (!engine || engine.disposed) return;
      const link = props.syncedTimeWindow;
      if (!link || link.sourceSlotId === slot.id) return;
      engine.lastUserInput = 0; // do not echo it back
      const ts = engine.chart.timeScale();
      ts.applyOptions({ barSpacing: link.barWidth });
      ts.scrollToPosition(link.rightOffset, false);
    }, [engine, props.syncedTimeWindow, slot.id]);

    // ---- imperative handle (contract in chartTypes.ts) ---------------------------------
    useImperativeHandle(
      ref,
      (): ChartCanvasHandle => {
        const ts = () => engineRef.current?.chart.timeScale();
        const rightOffset = () => propsRef.current.chartSettings.canvas.rightOffsetBars ?? 8;
        const side = () => (propsRef.current.chartSettings.scales.side === 'left' ? 'left' : 'right');
        const autoScale = () => {
          engineRef.current?.chart.priceScale(side()).applyOptions({ autoScale: true });
          if (!propsRef.current.slot.autoScale) propsRef.current.onAutoScaleChange?.(true);
        };
        /** Zooms around the right edge of the view, like TradingView. */
        const zoom = (factor: number) => {
          const t = ts();
          const r = t?.getVisibleLogicalRange();
          if (!t || !r) return;
          t.setVisibleLogicalRange({ from: r.to - (r.to - r.from) * factor, to: r.to } as unknown as LogicalRange);
          saveView({ barSpacing: t.options().barSpacing, rightOffset: t.scrollPosition() });
        };
        return {
          capturePng: () => {
            try { return engineRef.current?.chart.takeScreenshot(true).toDataURL('image/png') ?? null; } catch { return null; }
          },
          resetView: () => {
            const n = barsRef.current.length;
            if (n === 0) return;
            autoScale();
            clearSavedView(); // an explicit reset: back to the standard view until the user zooms again
            ts()?.setVisibleLogicalRange({ from: n - 1 - Math.min(n - 1, DEFAULT_VISIBLE_BARS), to: n - 1 + rightOffset() } as unknown as LogicalRange);
          },
          scrollToLatest: () => ts()?.scrollToPosition(rightOffset(), true),
          resetPriceScale: autoScale,
          zoomIn: () => zoom(0.8),
          zoomOut: () => zoom(1.25),
          goToTime: (timeMs: number) => {
            const t = ts();
            const r = t?.getVisibleLogicalRange();
            if (!t || !r) return;
            const index = timeToLogicalIndex(barsRef.current.map((b) => b.time), timeMs, timeframeToMs(propsRef.current.slot.timeframe));
            const half = (r.to - r.from) / 2;
            t.setVisibleLogicalRange({ from: index - half, to: index + half } as unknown as LogicalRange);
          },
          syncTimeWindow: (barWidth: number, offset: number) => {
            ts()?.applyOptions({ barSpacing: barWidth });
            ts()?.scrollToPosition(offset, false);
          },
          previewDrawing: (drawing) => {
            const eng = engineRef.current;
            if (!eng) return;
            const mine = drawing?.paneId ?? 'main';
            eng.primitive.setScene({ preview: mine === 'main' ? drawing : null });
            for (const [id, e] of eng.panePrims) e.prim.setScene({ preview: id === mine ? drawing : null });
          },
          straighten: (drawing) => {
            const eng = engineRef.current;
            if (!eng?.main) return drawing;
            const t = eng.chart.timeScale();
            const m = eng.primitive.buildMapper(t.width(), eng.chart.panes()[0]?.getHeight() ?? 0);
            return alignHandleStraighten(drawing, m, (y) => eng.main!.coordinateToPrice(y));
          },
        };
      },
      []
    );

    return (
      <div
        style={{ position: 'absolute', inset: 0 }}
        data-renderer="lwc"
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') { hudRef.current?.plus(null); hudRef.current?.dot(null); } }}
      >
        <div
          ref={containerRef}
          data-testid="lwc-root"
          style={{
            position: 'absolute', inset: 0, width: '100%', height: '100%',
            // The chart handles every touch itself; the page must not scroll or select text.
            touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none',
          }}
        />
        {/* ApexChart mark: bottom-left, just above the time axis (where the library's own logo used to sit) */}
        <img
          src={isDark ? APEX_LOGO_DARK_BG_URI : APEX_LOGO_LIGHT_BG_URI}
          alt="ApexChart"
          data-testid="apex-logo"
          draggable={false}
          className="pointer-events-none absolute left-2 z-[5] h-[24px] w-auto select-none opacity-95"
          style={{ bottom: 32 }}
        />
        <ChartHud
          ref={hudRef}
          placement={placement}
          onFinish={() => engineRef.current?.controller.finishPlacement()}
          onCancel={() => engineRef.current?.controller.cancelPlacement()}
          onPlus={() => {
            if (plusPriceRef.current !== null) propsRef.current.onQuickAlertAtPrice(plusPriceRef.current);
            hudRef.current?.plus(null);
          }}
        />
        {!isTypeSupported(slot.chartType) && (
          <div
            data-testid="lwc-notice"
            style={{
              position: 'absolute', left: 8, bottom: 34, zIndex: 5, padding: '2px 6px', borderRadius: 4, fontSize: 10,
              background: 'rgba(120,53,15,0.85)', color: '#FDE68A', pointerEvents: 'none',
            }}
          >
            {slot.chartType.replace(/_/g, ' ')} is not available yet; showing candles
          </div>
        )}
      </div>
    );
  }
);

function studySignature(study: Study, side: string): string {
  return JSON.stringify([
    study.pane, side,
    study.series.map((s) => [s.key, s.color, s.style, s.lineWidth, s.lineStyle]),
    study.hlines,
  ]);
}

function createStudyEntry(chart: IChartApi, study: Study, paneIndex: number, side: string, sig: string): StudyEntry {
  const scale = study.pane === 'main' ? { priceScaleId: side } : {};
  const series: AnySeries[] = study.series.map((s) => {
    if (s.style === 'histogram') {
      return chart.addSeries(HistogramSeries, { ...scale, color: s.color, priceLineVisible: false, lastValueVisible: false }, paneIndex) as unknown as AnySeries;
    }
    return chart.addSeries(LineSeries, {
      ...scale,
      color: s.color,
      lineWidth: widthFor(s.lineWidth),
      lineStyle: lineStyleFor(s.lineStyle),
      lineVisible: s.style !== 'dots',
      pointMarkersVisible: s.style === 'dots',
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    }, paneIndex) as unknown as AnySeries;
  });
  const priceLines: StudyEntry['priceLines'] = [];
  if (series.length > 0) {
    for (const h of study.hlines) {
      priceLines.push({
        series: series[0],
        line: series[0].createPriceLine({
          price: h.value, color: h.color, lineWidth: 1,
          lineStyle: h.dashed ? LineStyle.Dashed : LineStyle.Solid, axisLabelVisible: false,
        }),
      });
    }
  }
  return { sig, series, feeders: series.map(() => new SeriesFeeder<ChartValuePoint>()), priceLines };
}

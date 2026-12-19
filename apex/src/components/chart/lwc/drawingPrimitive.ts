/**
 * Series primitive that paints the overlay scene (drawings, draft, compare, scripts, trading lines)
 * through Lightweight Charts' pane renderer, reusing the app's drawingRenderer code, and adds the
 * candle countdown under the last price on the price scale.
 *
 * Coordinates: time -> x goes through the bar INDEX (fractional), because timeToCoordinate returns
 * null for times between bars and in the future. The time scale is linear in the index, so two whole
 * indices give the position of any fractional one.
 */
import type {
  IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, ISeriesPrimitiveAxisView,
  Logical, SeriesAttachedParameter, SeriesType, Time,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Bar, DrawingObject } from '../../../types/trading';
import { formatPrice } from '../../../utils/format';
import type { CoordMapper } from '../drawingRenderer';
import { timeToLogicalIndex } from './timeMapping';
import { drawBackground, drawOverlay, emptyScene, type OverlayEnv, type OverlayScene } from './overlayRenderer';

export interface DrawingPrimitiveContext {
  getBars: () => Bar[];
  getPrecision: () => number;
  getIsDark: () => boolean;
  getBgColor: () => string;
  getFallbackStepMs: () => number;
  /** Text and anchor of the countdown to the next candle, or null when it is not shown. */
  getCountdown: () => { price: number; text: string; color: string } | null;
  /** Text for a time on the time axis (same format as the crosshair label). */
  getTimeLabel: (ms: number) => string;
}

const MARK_BACK = '#2962FF';
const MARK_BAND = 'rgba(41, 98, 255, 0.26)';

class LayerRenderer implements IPrimitivePaneRenderer {
  constructor(
    private readonly owner: DrawingsPrimitive,
    private readonly paint: (ctx: CanvasRenderingContext2D, scene: OverlayScene, env: OverlayEnv) => void
  ) {}
  draw(target: CanvasRenderingTarget2D): void {
    const p = this.owner;
    if (!p.param) return;
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      const mapper = p.buildMapper(mediaSize.width, mediaSize.height);
      if (!mapper || !p.param) return;
      const ts = p.param.chart.timeScale();
      const range = ts.getVisibleLogicalRange();
      const n = p.env.getBars().length;
      context.save();
      context.beginPath();
      context.rect(0, 0, mediaSize.width, mediaSize.height);
      context.clip();
      try {
        this.paint(context, p.scene, {
          mapper,
          indexToX: (i) => p.indexToX(i),
          timeToIndex: (t) => p.timeToIndex(t),
          from: range ? Math.max(0, Math.floor(range.from)) : 0,
          to: range ? Math.min(n - 1, Math.ceil(range.to)) : n - 1,
          barSpacing: ts.options().barSpacing,
        });
      } catch (err) {
        console.error('[chart] overlay paint failed', err); // a bad drawing must not blank the chart
      }
      context.restore();
    });
  }
}

export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  param: SeriesAttachedParameter<Time> | null = null;
  scene: OverlayScene = emptyScene();
  /** Larger selection handles for fingers. */
  handleRadius = 6;
  private readonly views: IPrimitivePaneView[];
  private readonly countdownView: ISeriesPrimitiveAxisView;
  private timesCache: { bars: Bar[]; times: number[] } | null = null;
  private readonly priceBand: IPrimitivePaneView;
  private readonly timeBand: IPrimitivePaneView;

  constructor(readonly env: DrawingPrimitiveContext) {
    const background = new LayerRenderer(this, drawBackground);
    const foreground = new LayerRenderer(this, drawOverlay);
    this.views = [
      { zOrder: () => 'bottom', renderer: () => background },
      { zOrder: () => 'top', renderer: () => foreground },
    ];
    // Light-blue band on the price / time axis between the lowest and highest point of the active drawing.
    this.priceBand = {
      zOrder: () => 'bottom',
      renderer: () => ({
        draw: (target: CanvasRenderingTarget2D) => {
          const ys = this.focusPrices().map((pr) => this.priceY(pr)).filter((y): y is number => y !== null);
          if (ys.length < 2) return;
          const top = Math.min(...ys), bottom = Math.max(...ys);
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            context.fillStyle = MARK_BAND;
            context.fillRect(0, top, mediaSize.width, Math.max(1, bottom - top));
          });
        },
      }),
    };
    this.timeBand = {
      zOrder: () => 'bottom',
      renderer: () => ({
        draw: (target: CanvasRenderingTarget2D) => {
          const xs = this.focusTimes().map((t) => this.timeX(t)).filter((x): x is number => x !== null);
          if (xs.length < 2) return;
          const left = Math.min(...xs), right = Math.max(...xs);
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            context.fillStyle = MARK_BAND;
            context.fillRect(left, 0, Math.max(1, right - left), mediaSize.height);
          });
        },
      }),
    };
    this.countdownView = {
      coordinate: () => {
        const c = this.env.getCountdown();
        const y = c && this.param ? (this.param.series as ISeriesApi<SeriesType>).priceToCoordinate(c.price) : null;
        return y == null ? -1000 : y + 18;
      },
      text: () => this.env.getCountdown()?.text ?? '',
      textColor: () => '#FFFFFF',
      backColor: () => this.env.getCountdown()?.color ?? '#363A45',
      visible: () => !!this.env.getCountdown(),
      tickVisible: () => false,
    };
  }
  attached(param: SeriesAttachedParameter<Time>): void { this.param = param; }
  detached(): void { this.param = null; }
  paneViews(): readonly IPrimitivePaneView[] { return this.views; }
  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    const views: ISeriesPrimitiveAxisView[] = this.env.getCountdown() ? [this.countdownView] : [];
    for (const price of this.focusPrices()) {
      views.push({
        coordinate: () => this.priceY(price) ?? -1000,
        text: () => formatPrice(price, this.env.getPrecision()),
        textColor: () => '#FFFFFF',
        backColor: () => MARK_BACK,
        visible: () => this.priceY(price) !== null,
        tickVisible: () => true,
      });
    }
    return views;
  }
  priceAxisPaneViews(): readonly IPrimitivePaneView[] { return [this.priceBand]; }
  timeAxisPaneViews(): readonly IPrimitivePaneView[] { return [this.timeBand]; }
  timeAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    return this.focusTimes().map((t) => ({
      coordinate: () => this.timeX(t) ?? -1000,
      text: () => this.env.getTimeLabel(t),
      textColor: () => '#FFFFFF',
      backColor: () => MARK_BACK,
      visible: () => this.timeX(t) !== null,
      tickVisible: () => true,
    }));
  }

  /**
   * The drawing whose levels are marked on the axes, like TradingView: the one being drawn right now,
   * otherwise the selected one. Its prices and times show on the price / time scale.
   */
  private focusDrawing(): DrawingObject | null {
    const sc = this.scene;
    const live = sc.preview ?? sc.draft;
    if (live && live.points?.length) return live;
    if (sc.hideDrawings || !sc.selectedId) return null;
    const d = sc.drawings.find((x) => x.id === sc.selectedId);
    return d && d.points?.length ? d : null;
  }
  private focusPrices(): number[] {
    const d = this.focusDrawing();
    if (!d) return [];
    const seen = new Set<string>();
    const out: number[] = [];
    for (const pt of d.points) {
      if (!Number.isFinite(pt.price)) continue;
      const key = pt.price.toFixed(8);
      if (!seen.has(key)) { seen.add(key); out.push(pt.price); }
    }
    return out.sort((a, b) => b - a);
  }
  private focusTimes(): number[] {
    const d = this.focusDrawing();
    // Horizontal lines and similar have no meaningful time: only drawings with real time anchors get labels.
    if (!d || d.type === 'hline' || d.type === 'hray') return [];
    const seen = new Set<number>();
    for (const pt of d.points) if (Number.isFinite(pt.time)) seen.add(pt.time);
    return [...seen].sort((a, b) => a - b);
  }
  private priceY(price: number): number | null {
    if (!this.param) return null;
    const y = (this.param.series as ISeriesApi<SeriesType>).priceToCoordinate(price);
    if (y == null) return null;
    const h = (this.param.series as ISeriesApi<SeriesType>).getPane().getHeight() ?? 0;
    return h > 0 && (y < -2 || y > h + 2) ? null : y;
  }
  private timeX(time: number): number | null {
    const x = this.indexToX(this.timeToIndex(time));
    const w = this.param?.chart.timeScale().width() ?? 0;
    return x == null || (w > 0 && (x < -2 || x > w + 2)) ? null : x;
  }

  setScene(patch: Partial<OverlayScene>): void {
    this.scene = { ...this.scene, ...patch };
    this.param?.requestUpdate();
  }
  requestRedraw(): void { this.param?.requestUpdate(); }

  times(): number[] {
    const bars = this.env.getBars();
    if (!this.timesCache || this.timesCache.bars !== bars) this.timesCache = { bars, times: bars.map((b) => b.time) };
    return this.timesCache.times;
  }

  /** x of bar index 0 and the width of one bar, or null before the chart has a time scale. */
  private axis(): { x0: number; step: number } | null {
    const ts = this.param?.chart.timeScale();
    if (!ts) return null;
    const x0 = ts.logicalToCoordinate(0 as Logical);
    const x1 = ts.logicalToCoordinate(1 as Logical);
    if (x0 == null || x1 == null || x1 === x0) return null;
    return { x0, step: x1 - x0 };
  }
  indexToX(index: number): number | null {
    const a = this.axis();
    return a ? a.x0 + index * a.step : null;
  }
  xToIndex(x: number): number | null {
    const a = this.axis();
    return a ? (x - a.x0) / a.step : null;
  }
  timeToIndex(time: number): number {
    return timeToLogicalIndex(this.times(), time, this.env.getFallbackStepMs());
  }

  /** Mapper for the main pane; also used by the interaction controller (hit testing, handles). */
  buildMapper(paneWidth: number, paneHeight: number): CoordMapper | null {
    if (!this.param || paneWidth <= 0 || this.env.getBars().length === 0) return null;
    const series = this.param.series as ISeriesApi<SeriesType>;
    const axis = this.axis();
    if (!axis) return null;
    return {
      timeToX: (t) => axis.x0 + this.timeToIndex(t) * axis.step,
      priceToY: (price) => series.priceToCoordinate(price) ?? NaN,
      paneWidth, paneHeight,
      precision: this.env.getPrecision(), isDark: this.env.getIsDark(),
      bars: this.env.getBars(), bgColor: this.env.getBgColor(), handleRadius: this.handleRadius,
    };
  }
}

/**
 * Shared chart types: the contract between ChartPane/App and the chart renderer
 * (LightweightChartCanvas). Extracted from the removed canvas renderer; unchanged shapes.
 */
import type {
  AnchorPoint,
  Bar,
  ChartSettings,
  ChartSlotConfig,
  CursorMode,
  DrawingObject,
  DrawingToolType,
  PaperOrder,
  PaperPosition,
  PineExecutionResult,
  PriceAlert,
} from '../../types/trading';
import type { AggTrade } from '../../services/binanceApi';

export interface SyncedCrosshairPayload {
  sourceSlotId: string;
  time: number | null;
  price: number | null;
}

export interface SubPaneLayoutInfo {
  id: string;
  indicatorId?: string;
  title: string;
  top: number;
  height: number;
  latestValues: { label: string; color: string; value: number | null }[];
}

export interface ChartCanvasHandle {
  capturePng: () => string | null;
  resetView: () => void;
  scrollToLatest: () => void;
  resetPriceScale: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  goToTime: (timeMs: number) => void;
  syncTimeWindow: (barWidth: number, rightOffset: number) => void;
  /** Shows an unsaved version of a drawing, e.g. while a slider is being dragged. */
  previewDrawing: (drawing: DrawingObject | null) => void;
  /** Returns the line turned onto the nearest 45 degree step as it appears on screen. */
  straighten: (drawing: DrawingObject) => DrawingObject;
}

export interface ChartCanvasProps {
  slot: ChartSlotConfig;
  bars: Bar[];
  aggTrades?: AggTrade[];
  compareSeries: Record<string, Bar[]>;
  pineResults: PineExecutionResult[];
  positions: PaperPosition[];
  orders: PaperOrder[];
  alerts: PriceAlert[];
  chartSettings: ChartSettings;
  isDark: boolean;
  activeTool: DrawingToolType;
  cursorMode: CursorMode;
  magnetStrength: 'off' | 'weak' | 'strong';
  snapToIndicators: boolean;
  stayInDrawingMode: boolean;
  drawingsLocked: boolean;
  drawingsHidden: boolean;
  selectedDrawingId: string | null;
  onSelectDrawing: (id: string | null) => void;
  onAddDrawing: (d: DrawingObject) => void;
  onUpdateDrawing: (d: DrawingObject) => void;
  onDeleteDrawing: (id: string) => void;
  onRequestTextDrawing: (point: AnchorPoint, type: DrawingObject['type'], paneId?: string) => void;
  onToolUsed: () => void;
  onHoverBarChange: (
    bar: Bar | null,
    indicatorValuesById: Record<string, { label: string; color: string; value: number | null }[]>
  ) => void;
  onSubPanesLayout?: (panes: SubPaneLayoutInfo[]) => void;
  onLoadOlderBars: () => void;
  onQuickAlertAtPrice: (price: number) => void;
  onUpdatePositionSLTP: (posId: string, stopLoss?: number, takeProfit?: number) => void;
  syncedCrosshair: SyncedCrosshairPayload | null;
  onCrosshairMove: (payload: SyncedCrosshairPayload) => void;
  syncedTimeWindow?: { sourceSlotId: string; barWidth: number; rightOffset: number } | null;
  onTimeWindowChange?: (barWidth: number, rightOffset: number) => void;
  replayPickingStart: boolean;
  replayCutoffTime: number | null;
  onSelectReplayStart: (time: number) => void;
  /** The replay start line was placed (touch) at this candle, waiting for "Start here"; null when cleared. */
  onReplayHold?: (time: number | null) => void;
  onChartTap?: () => void;
  onPriceAxisTap?: () => void;
  /** Tells the pane when the newest candle is off screen. */
  onLatestHiddenChange?: (hidden: boolean) => void;
  /** Double tap on a candle. */
  onOpenChartSettings?: () => void;
  /** Double tap on a drawing. */
  onOpenDrawingSettings?: (id: string) => void;
  /** Called when dragging the price axis switches auto-scaling off, or a double tap restores it. */
  onAutoScaleChange?: (auto: boolean) => void;
}

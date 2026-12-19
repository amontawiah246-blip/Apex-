/** Turns the app's chart settings into Lightweight Charts options. */
import { ColorType, CrosshairMode, LineStyle, PriceScaleMode as LwcPriceScaleMode, TickMarkType, type LineWidth } from 'lightweight-charts';
import type { ChartSettings, ChartTimezone, CursorMode, PriceScaleMode, Timeframe } from '../../../types/trading';
import { formatCrosshairTime, timeframeToSeconds, timezoneOffsetMs } from '../../../utils/format';
import { backgroundColors } from '../chartColors';

export const lineStyleFor = (s?: 'solid' | 'dashed' | 'dotted') =>
  s === 'dashed' ? LineStyle.Dashed : s === 'dotted' ? LineStyle.Dotted : LineStyle.Solid;
export const widthFor = (w?: number): LineWidth => Math.min(4, Math.max(1, Math.round(w ?? 1))) as LineWidth;

export const scaleModeFor = (m: PriceScaleMode) =>
  m === 'log' ? LwcPriceScaleMode.Logarithmic
  : m === 'percent' ? LwcPriceScaleMode.Percentage
  : m === 'indexed100' ? LwcPriceScaleMode.IndexedTo100
  : LwcPriceScaleMode.Normal;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Time axis labels in the chart's time zone (daily and longer candles use UTC dates). */
export function tickLabel(ms: number, type: number, timeframe: Timeframe, timezone: ChartTimezone): string {
  const zone: ChartTimezone = timeframeToSeconds(timeframe) >= 86400 ? 'UTC' : timezone;
  const d = new Date(ms + timezoneOffsetMs(ms, zone));
  const pad = (n: number) => String(n).padStart(2, '0');
  if (type === TickMarkType.Year) return String(d.getUTCFullYear());
  if (type === TickMarkType.Month) return MONTHS[d.getUTCMonth()];
  if (type === TickMarkType.DayOfMonth) return String(d.getUTCDate());
  const clock = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  return type === TickMarkType.TimeWithSeconds ? `${clock}:${pad(d.getUTCSeconds())}` : clock;
}

export function themeOptions(settings: ChartSettings, isDark: boolean, cursorMode: CursorMode, timeframe: Timeframe) {
  const { bgTop, bgBottom } = backgroundColors(settings, isDark);
  const { canvas, scales } = settings;
  const gridColor = (isDark ? canvas.gridColorDark : canvas.gridColorLight) || (isDark ? 'rgba(255,255,255,0.055)' : 'rgba(60,60,67,0.075)');
  const crossColor = canvas.crosshairColor || (isDark ? '#76767e' : '#8a8a93');
  const border = scales.scaleLineColor || (isDark ? 'rgba(84,84,88,0.5)' : 'rgba(60,60,67,0.12)');
  const crossLine = {
    visible: cursorMode === 'cross' || cursorMode === 'magic',
    color: crossColor,
    width: widthFor(canvas.crosshairWidth),
    style: lineStyleFor(canvas.crosshairStyle),
    labelBackgroundColor: isDark ? '#3a3a3c' : '#1c1c1e',
  };
  return {
    layout: {
      background: bgTop === bgBottom
        ? { type: ColorType.Solid as const, color: bgTop }
        : { type: ColorType.VerticalGradient as const, topColor: bgTop, bottomColor: bgBottom },
      textColor: scales.scaleTextColor || (isDark ? '#a1a1a8' : '#4a4a52'),
      fontSize: scales.textSize ?? 11,
      attributionLogo: false,
    },
    grid: {
      vertLines: {
        visible: canvas.gridStyle === 'both' || canvas.gridStyle === 'vert',
        color: canvas.vertGridColor || gridColor,
        style: lineStyleFor(canvas.vertGridStyle),
      },
      horzLines: {
        visible: canvas.gridStyle === 'both' || canvas.gridStyle === 'horiz',
        color: canvas.horzGridColor || gridColor,
        style: lineStyleFor(canvas.horzGridStyle),
      },
    },
    // Magnet snapping is for drawings; the crosshair itself follows the pointer exactly.
    crosshair: { mode: CrosshairMode.Normal, vertLine: crossLine, horzLine: crossLine },
    timeScale: { borderColor: border, timeVisible: timeframeToSeconds(timeframe) < 86400, secondsVisible: timeframeToSeconds(timeframe) < 60 },
    localization: {
      timeFormatter: (t: unknown) => formatCrosshairTime(Number(t) * 1000, timeframe, settings.timezone),
    },
    borderColor: border,
  };
}

export function priceScaleOptions(settings: ChartSettings, mode: PriceScaleMode, border: string) {
  const top = Math.max(0, Math.min(45, settings.canvas.topMarginPct ?? 10)) / 100;
  const bottom = Math.max(0, Math.min(45, settings.canvas.bottomMarginPct ?? 8)) / 100;
  return {
    borderColor: border,
    mode: scaleModeFor(mode),
    invertScale: settings.scales.invert,
    scaleMargins: { top, bottom },
  };
}

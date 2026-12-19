import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  Calendar,
  CandlestickChart,
  ChevronLeft,
  ChevronRight,
  Monitor,
  MoreHorizontal,
  Move3d,
  PenLine,
  RotateCcw,
  ScrollText,
  TrendingUp,
  X,
} from 'lucide-react';
import type { ChartSettings, ChartTimezone } from '../../types/trading';
import { DEFAULT_CHART_SETTINGS } from '../../utils/storage';
import { joinColor, splitColor } from '../chart/ColorPanel';
import { CheckBox } from '../chart/DrawingSettingsDialog';
import { DEFAULT_BACKGROUND } from '../chart/chartColors';
import { ColorSwatch } from '../ui/ColorSwatch';
import { OptionSelect } from '../ui/OptionSelect';

interface ChartSettingsModalProps {
  open: boolean;
  settings: ChartSettings;
  isDark: boolean;
  onChange: (next: ChartSettings) => void;
  onClose: () => void;
}

type Section = 'symbol' | 'status' | 'scales' | 'canvas' | 'trading' | 'alerts' | 'events';

const SECTIONS: { id: Section; label: string; hint: string; color: string; icon: React.ReactNode }[] = [
  { id: 'symbol', color: '#089981', label: 'Symbol', hint: 'Candles, borders, wicks, precision, timezone', icon: <CandlestickChart className="w-[17px] h-[17px]" strokeWidth={2} /> },
  { id: 'status', color: '#5e5ce6', label: 'Status line', hint: 'Title, market status, OHLC, volume, indicators', icon: <ScrollText className="w-[17px] h-[17px]" strokeWidth={2} /> },
  { id: 'scales', color: '#0a84ff', label: 'Scales and lines', hint: 'Scale labels, text size, colors, countdown', icon: <Move3d className="w-[17px] h-[17px]" strokeWidth={2} /> },
  { id: 'canvas', color: '#8e5cf7', label: 'Canvas', hint: 'Background, grid, crosshair, watermark, margins', icon: <PenLine className="w-[17px] h-[17px]" strokeWidth={2} /> },
  { id: 'trading', color: '#0891b2', label: 'Trading', hint: 'Buy/sell buttons, positions, orders, executions', icon: <TrendingUp className="w-[17px] h-[17px]" strokeWidth={2} /> },
  { id: 'alerts', color: '#ff9500', label: 'Alerts', hint: 'Alert lines, active filter, line color', icon: <Bell className="w-[17px] h-[17px]" strokeWidth={2} /> },
  { id: 'events', color: '#ff3b30', label: 'Events', hint: 'Session breaks & global market sessions', icon: <Calendar className="w-[17px] h-[17px]" strokeWidth={2} /> },
];

const field =
  'h-9 rounded-xl border border-transparent bg-fill px-3 text-[16px] text-ink outline-none focus:border-accent disabled:opacity-40';

const Group: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="mb-5">
    <h3 className="ui-section">{title}</h3>
    <div className="ui-card px-4 py-1.5">{children}</div>
  </section>
);

/** A setting with its name in a left column and its controls beside it. */
const Row: React.FC<{ label: React.ReactNode; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex min-h-[46px] items-center gap-3 py-1">
    <div className="w-[118px] shrink-0 text-[14px] leading-tight text-ink">{label}</div>
    <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
  </div>
);

const Toggle: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void }> = ({ label, checked, onChange }) => (
  <div className="flex min-h-[44px] items-center text-[14px] text-ink">
    <CheckBox label={label} checked={checked} onChange={onChange} />
  </div>
);

function Select<T extends string | number>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <Row label={props.label}>
      <OptionSelect
        label={props.label}
        value={props.value}
        options={props.options}
        onChange={(v) => props.onChange(String(v))}
        className="w-full max-w-[200px]"
      />
    </Row>
  );
}

const Color: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <Row label={label}>
    <ColorSwatch label={label} value={value} onChange={onChange} />
  </Row>
);

/** "Body", "Borders", "Wick": a tick box followed by the rising and falling colours. */
const CandleRow: React.FC<{
  label: string;
  checked: boolean;
  onToggle: (v: boolean) => void;
  bullColor: string;
  bearColor: string;
  onBullChange: (v: string) => void;
  onBearChange: (v: string) => void;
}> = ({ label, checked, onToggle, bullColor, bearColor, onBullChange, onBearChange }) => (
  <Row label={<CheckBox label={label} checked={checked} onChange={onToggle} />}>
    <ColorSwatch label={`${label} rising colour`} value={bullColor} onChange={onBullChange} disabled={!checked} />
    <ColorSwatch label={`${label} falling colour`} value={bearColor} onChange={onBearChange} disabled={!checked} />
  </Row>
);

const NumberField: React.FC<{ label: string; unit: string; value: number; min: number; max: number; onChange: (n: number) => void }> = ({
  label, unit, value, min, max, onChange,
}) => {
  // Holds what is being typed, so the box can be emptied before a new number.
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Row label={label}>
      <input
        type="number"
        inputMode="numeric"
        aria-label={`${label} margin`}
        value={typed ?? value}
        min={min}
        max={max}
        onChange={(e) => {
          setTyped(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
        }}
        onBlur={() => setTyped(null)}
        className={`${field} w-24`}
      />
      <span className="text-[14px] text-ink-2">{unit}</span>
    </Row>
  );
};

const TIMEZONES: { value: ChartTimezone; label: string }[] = [
  { value: 'local', label: 'Local time' },
  { value: 'UTC', label: 'UTC' },
  { value: 'Africa/Accra', label: 'Accra' },
  { value: 'Africa/Lagos', label: 'Lagos' },
  { value: 'Africa/Johannesburg', label: 'Johannesburg' },
  { value: 'America/Los_Angeles', label: 'Los Angeles' },
  { value: 'America/Chicago', label: 'Chicago' },
  { value: 'America/New_York', label: 'New York' },
  { value: 'Europe/London', label: 'London' },
  { value: 'Europe/Berlin', label: 'Berlin' },
  { value: 'Asia/Dubai', label: 'Dubai' },
  { value: 'Asia/Kolkata', label: 'Kolkata' },
  { value: 'Asia/Hong_Kong', label: 'Hong Kong' },
  { value: 'Asia/Tokyo', label: 'Tokyo' },
  { value: 'Australia/Sydney', label: 'Sydney' },
];

const BUTTON_MODES = [
  { value: 'hover', label: 'Visible on tap' },
  { value: 'always', label: 'Always visible' },
  { value: 'never', label: 'Always invisible' },
];

export const ChartSettingsModal: React.FC<ChartSettingsModalProps> = ({ open, settings, isDark, onChange, onClose }) => {
  const [draft, setDraft] = useState<ChartSettings>(settings);
  const [section, setSection] = useState<Section | null>(null);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setSection(null);
      setMenu(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (patch: Partial<ChartSettings>) => setDraft((d) => ({ ...d, ...patch }));
  const setScales = (patch: Partial<ChartSettings['scales']>) => setDraft((d) => ({ ...d, scales: { ...d.scales, ...patch } }));
  const setCanvas = (patch: Partial<ChartSettings['canvas']>) => setDraft((d) => ({ ...d, canvas: { ...d.canvas, ...patch } }));
  const setStatus = (patch: Partial<ChartSettings['statusLine']>) => setDraft((d) => ({ ...d, statusLine: { ...d.statusLine, ...patch } }));
  const setTrading = (patch: Partial<NonNullable<ChartSettings['trading']>>) =>
    setDraft((d) => ({
      ...d,
      trading: { ...(DEFAULT_CHART_SETTINGS.trading!), ...(d.trading || {}), ...patch },
    }));
  const setAlerts = (patch: Partial<NonNullable<ChartSettings['alertsSettings']>>) =>
    setDraft((d) => ({
      ...d,
      alertsSettings: { ...(DEFAULT_CHART_SETTINGS.alertsSettings!), ...(d.alertsSettings || {}), ...patch },
    }));
  const setEvents = (patch: Partial<NonNullable<ChartSettings['events']>>) =>
    setDraft((d) => ({
      ...d,
      events: { ...(DEFAULT_CHART_SETTINGS.events!), ...(d.events || {}), ...patch },
    }));

  const apply = () => {
    onChange(draft);
    onClose();
  };

  const current = SECTIONS.find((s) => s.id === section);
  const trading = draft.trading || DEFAULT_CHART_SETTINGS.trading!;
  const alertsCfg = draft.alertsSettings || DEFAULT_CHART_SETTINGS.alertsSettings!;
  const eventsCfg = draft.events || DEFAULT_CHART_SETTINGS.events!;

  const watermarkVal = draft.canvas.watermarkMode ?? (draft.canvas.showWatermark ? 'always' : 'off');

  const body = () => {
    if (section === 'symbol')
      return (
        <>
          <Group title="Candles">
            <Toggle
              label="Close gaps between candles"
              checked={draft.closeGaps !== false}
              onChange={(v) => set({ closeGaps: v })}
            />
            <Toggle
              label="Color bars based on previous close"
              checked={Boolean(draft.colorBarsBasedOnPrevClose)}
              onChange={(v) => set({ colorBarsBasedOnPrevClose: v })}
            />
            <CandleRow
              label="Body"
              checked={draft.showBody !== false}
              onToggle={(v) => set({ showBody: v })}
              bullColor={draft.bullBody}
              bearColor={draft.bearBody}
              onBullChange={(v) => set({ bullBody: v })}
              onBearChange={(v) => set({ bearBody: v })}
            />
            <CandleRow
              label="Borders"
              checked={draft.showBorders !== false}
              onToggle={(v) => set({ showBorders: v })}
              bullColor={draft.bullBorder}
              bearColor={draft.bearBorder}
              onBullChange={(v) => set({ bullBorder: v })}
              onBearChange={(v) => set({ bearBorder: v })}
            />
            <CandleRow
              label="Wick"
              checked={draft.showWicks !== false}
              onToggle={(v) => set({ showWicks: v })}
              bullColor={draft.bullWick}
              bearColor={draft.bearWick}
              onBullChange={(v) => set({ bullWick: v })}
              onBearChange={(v) => set({ bearWick: v })}
            />
          </Group>
          <Group title="Data modification">
            <Select
              label="Precision"
              value={String(draft.precisionMode)}
              options={[{ value: 'auto', label: 'Default' }, ...[0, 1, 2, 3, 4, 5, 6, 8].map((p) => ({ value: String(p), label: `${p} decimals` }))]}
              onChange={(v) => set({ precisionMode: v === 'auto' ? 'auto' : Number(v) })}
            />
            <Select
              label="Timezone"
              value={draft.timezone}
              options={TIMEZONES}
              onChange={(v) => set({ timezone: v as ChartTimezone })}
            />
          </Group>
        </>
      );
    if (section === 'status')
      return (
        <>
          <Group title="Symbol">
            <Toggle label="Title" checked={draft.statusLine.showSymbol} onChange={(v) => setStatus({ showSymbol: v })} />
            <Select
              label="Title display"
              value={draft.statusLine.showTitleMode || 'description'}
              options={[
                { value: 'description', label: 'Description' },
                { value: 'ticker', label: 'Ticker' },
              ]}
              onChange={(v) => setStatus({ showTitleMode: v as 'description' | 'ticker' })}
            />
            <Toggle
              label="Open market status"
              checked={draft.statusLine.showMarketStatus !== false}
              onChange={(v) => setStatus({ showMarketStatus: v })}
            />
          </Group>
          <Group title="Values & studies">
            <Toggle label="OHLC values" checked={draft.statusLine.showOHLC} onChange={(v) => setStatus({ showOHLC: v })} />
            <Toggle label="Bar change values" checked={draft.statusLine.showChange} onChange={(v) => setStatus({ showChange: v })} />
            <Toggle label="Volume" checked={draft.statusLine.showVolume} onChange={(v) => setStatus({ showVolume: v })} />
            <Toggle label="Indicator titles & values" checked={draft.statusLine.showIndicators} onChange={(v) => setStatus({ showIndicators: v })} />
          </Group>
        </>
      );
    if (section === 'scales')
      return (
        <>
          <Group title="Price scale">
            <Select
              label="Scales placement"
              value={draft.scales.side}
              options={[{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }]}
              onChange={(v) => setScales({ side: v as 'left' | 'right' })}
            />
            <Toggle label="Invert scale" checked={draft.scales.invert} onChange={(v) => setScales({ invert: v })} />
          </Group>
          <Group title="Price labels & lines">
            <Toggle label="Last price line" checked={draft.scales.showLastPriceLine} onChange={(v) => setScales({ showLastPriceLine: v })} />
            <Toggle label="Last price label" checked={draft.scales.showLastPriceLabel} onChange={(v) => setScales({ showLastPriceLabel: v })} />
            <Toggle label="Symbol name label" checked={Boolean(draft.scales.showSymbolNameLabel)} onChange={(v) => setScales({ showSymbolNameLabel: v })} />
            <Toggle label="High and low labels" checked={draft.scales.showHighLow} onChange={(v) => setScales({ showHighLow: v })} />
            <Toggle label="Indicator name & value labels" checked={draft.scales.showIndicatorLabels} onChange={(v) => setScales({ showIndicatorLabels: v })} />
            <Toggle label="Countdown to bar close" checked={draft.scales.showCountdown} onChange={(v) => setScales({ showCountdown: v })} />
            <Toggle label="Plus (+) quick alert button" checked={draft.scales.showPlusButton !== false} onChange={(v) => setScales({ showPlusButton: v })} />
          </Group>
        </>
      );
    if (section === 'canvas') {
      const canvas = draft.canvas;
      const defaults = isDark ? DEFAULT_BACKGROUND.dark : DEFAULT_BACKGROUND.light;
      const gradient = canvas.backgroundType === 'gradient';
      const showVert = canvas.gridStyle === 'both' || canvas.gridStyle === 'vert';
      const showHorz = canvas.gridStyle === 'both' || canvas.gridStyle === 'horiz';
      const grid = (vert: boolean, horz: boolean): ChartSettings['canvas']['gridStyle'] =>
        vert && horz ? 'both' : vert ? 'vert' : horz ? 'horiz' : 'none';
      const gridColor = isDark ? '#1E2634B8' : '#E2E8F0D9';
      const muted = isDark ? '#787B86' : '#6A6D78';
      return (
        <>
          <Group title="Chart basic styles">
            <Row label="Background">
              <OptionSelect
                label="Background type"
                value={gradient ? 'gradient' : 'solid'}
                options={[
                  { value: 'solid', label: 'Solid' },
                  { value: 'gradient', label: 'Gradient' },
                ]}
                onChange={(v) => setCanvas({ backgroundType: v as 'solid' | 'gradient' })}
                className="w-[118px]"
              />
              <ColorSwatch
                label={gradient ? 'Top background colour' : 'Background colour'}
                showOpacity={false}
                value={(isDark ? canvas.customBgDark : canvas.customBgLight) || defaults.top}
                onChange={(v) => setCanvas(isDark ? { customBgDark: v } : { customBgLight: v })}
              />
              {gradient && (
                <ColorSwatch
                  label="Bottom background colour"
                  showOpacity={false}
                  value={(isDark ? canvas.customBg2Dark : canvas.customBg2Light) || defaults.bottom}
                  onChange={(v) => setCanvas(isDark ? { customBg2Dark: v } : { customBg2Light: v })}
                />
              )}
            </Row>
            <Row
              label={
                <CheckBox
                  label="Vertical grid lines"
                  checked={showVert}
                  onChange={(v) => setCanvas({ gridStyle: grid(v, showHorz) })}
                />
              }
            >
              <ColorSwatch
                label="Vertical grid line colour"
                disabled={!showVert}
                value={canvas.vertGridColor || gridColor}
                onChange={(v) => setCanvas({ vertGridColor: v })}
                lineStyle={canvas.vertGridStyle ?? 'solid'}
                onLineStyle={(v) => setCanvas({ vertGridStyle: v })}
              />
            </Row>
            <Row
              label={
                <CheckBox
                  label="Horizontal grid lines"
                  checked={showHorz}
                  onChange={(v) => setCanvas({ gridStyle: grid(showVert, v) })}
                />
              }
            >
              <ColorSwatch
                label="Horizontal grid line colour"
                disabled={!showHorz}
                value={canvas.horzGridColor || gridColor}
                onChange={(v) => setCanvas({ horzGridColor: v })}
                lineStyle={canvas.horzGridStyle ?? 'solid'}
                onLineStyle={(v) => setCanvas({ horzGridStyle: v })}
              />
            </Row>
            <Row label="Crosshair">
              <ColorSwatch
                label="Crosshair style"
                value={canvas.crosshairColor || muted}
                onChange={(v) => setCanvas({ crosshairColor: v })}
                thickness={canvas.crosshairWidth ?? 1}
                onThickness={(v) => setCanvas({ crosshairWidth: v })}
                lineStyle={canvas.crosshairStyle}
                onLineStyle={(v) => setCanvas({ crosshairStyle: v })}
              />
            </Row>
            <Row label="Watermark">
              <OptionSelect
                label="Watermark"
                value={watermarkVal}
                options={[
                  { value: 'replay', label: 'Replay mode' },
                  { value: 'always', label: 'Always visible' },
                  { value: 'off', label: 'Hidden' },
                ]}
                onChange={(v) =>
                  setCanvas({
                    watermarkMode: v as 'replay' | 'always' | 'off',
                    showWatermark: v !== 'off',
                  })
                }
                className="w-[150px]"
              />
              <ColorSwatch
                label="Watermark colour"
                disabled={watermarkVal === 'off'}
                value={joinColor(
                  splitColor(canvas.watermarkColor || (isDark ? '#8A94A6' : '#64748B')).hex,
                  canvas.watermarkOpacity ?? 0.08
                )}
                onChange={(v) => {
                  const { hex, alpha } = splitColor(v);
                  setCanvas({ watermarkColor: hex, watermarkOpacity: alpha });
                }}
              />
            </Row>
          </Group>
          <Group title="Scales">
            <Row label="Text">
              <ColorSwatch
                label="Scale text colour"
                value={draft.scales.scaleTextColor || (isDark ? '#8A94A6' : '#64748B')}
                onChange={(v) => setScales({ scaleTextColor: v })}
              />
              <OptionSelect
                label="Scale text size"
                value={draft.scales.textSize ?? 11}
                options={[8, 10, 11, 12, 13].map((n) => ({ value: n, label: String(n) }))}
                onChange={(textSize) => setScales({ textSize })}
                className="w-[92px]"
              />
            </Row>
            <Color
              label="Lines"
              value={draft.scales.scaleLineColor || (isDark ? '#1E2634' : '#E2E8F0')}
              onChange={(v) => setScales({ scaleLineColor: v })}
            />
          </Group>
          <Group title="Buttons">
            <Select
              label="Navigation"
              value={canvas.navButtonsMode || 'hover'}
              options={BUTTON_MODES}
              onChange={(v) => setCanvas({ navButtonsMode: v as 'hover' | 'always' | 'never' })}
            />
            <Select
              label="Pane"
              value={canvas.paneButtonsMode || 'hover'}
              options={BUTTON_MODES}
              onChange={(v) => setCanvas({ paneButtonsMode: v as 'hover' | 'always' | 'never' })}
            />
          </Group>
          <Group title="Margins">
            <NumberField label="Top" unit="%" min={0} max={40} value={canvas.topMarginPct} onChange={(n) => setCanvas({ topMarginPct: n })} />
            <NumberField label="Bottom" unit="%" min={0} max={40} value={canvas.bottomMarginPct} onChange={(n) => setCanvas({ bottomMarginPct: n })} />
            <NumberField label="Right" unit="bars" min={0} max={200} value={canvas.rightOffsetBars} onChange={(n) => setCanvas({ rightOffsetBars: n })} />
          </Group>
        </>
      );
    }
    if (section === 'trading')
      return (
        <Group title="General & appearance">
          <Toggle
            label="Buy/sell quick buttons"
            checked={trading.showBuySellButtons}
            onChange={(v) => setTrading({ showBuySellButtons: v })}
          />
          <Toggle
            label="Instant orders placement"
            checked={trading.instantOrderPlacement}
            onChange={(v) => setTrading({ instantOrderPlacement: v })}
          />
          <Toggle
            label="Positions on chart"
            checked={trading.showPositions}
            onChange={(v) => setTrading({ showPositions: v })}
          />
          <Toggle
            label="Orders on chart"
            checked={trading.showOrders}
            onChange={(v) => setTrading({ showOrders: v })}
          />
          <Toggle
            label="Executions markers"
            checked={trading.showExecutions}
            onChange={(v) => setTrading({ showExecutions: v })}
          />
          <Toggle
            label="Extend order & position lines"
            checked={trading.extendOrderLines}
            onChange={(v) => setTrading({ extendOrderLines: v })}
          />
        </Group>
      );
    if (section === 'alerts')
      return (
        <Group title="Chart alerts display">
          <Toggle
            label="Alert lines"
            checked={alertsCfg.showAlertLines}
            onChange={(v) => setAlerts({ showAlertLines: v })}
          />
          <Toggle
            label="Only active alerts"
            checked={alertsCfg.onlyActiveAlerts}
            onChange={(v) => setAlerts({ onlyActiveAlerts: v })}
          />
          <Color
            label="Alert line color"
            value={alertsCfg.alertLineColor || '#D97706'}
            onChange={(v) => setAlerts({ alertLineColor: v })}
          />
        </Group>
      );
    if (section === 'events')
      return (
        <Group title="Sessions & calendar">
          <Toggle
            label="Daily session breaks"
            checked={eventsCfg.showSessionBreaks}
            onChange={(v) => setEvents({ showSessionBreaks: v })}
          />
          <Toggle
            label="Global market sessions tracker"
            checked={eventsCfg.showEconomicSessions}
            onChange={(v) => setEvents({ showEconomicSessions: v })}
          />
        </Group>
      );
    return (
      <div className="ui-group" style={{ '--row-inset': '60px' } as React.CSSProperties}>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSection(s.id)}
            className="flex w-full items-center gap-3.5 px-3.5 py-3 text-left transition-colors hover:bg-fill active:bg-fill"
          >
            <span className="ui-tile" style={{ '--tile': s.color } as React.CSSProperties}>{s.icon}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15.5px] font-medium text-ink">{s.label}</span>
              <span className="block text-[12px] text-ink-2 truncate">{s.hint}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-ink-3 shrink-0" />
          </button>
        ))}
      </div>
    );
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="ui-scrim fixed inset-0 z-50 flex items-stretch justify-center min-[600px]:items-center min-[600px]:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            className="ui-sheet ui-sheet-full relative flex w-full flex-col bg-sheet min-[600px]:h-[min(720px,88vh)] min-[600px]:max-w-lg"
          >
            <header data-sheet-handle className="flex items-center gap-2 px-5 pb-3 pt-4">
              {section && (
                <button type="button" onClick={() => setSection(null)} aria-label="Back" className="-ml-1 rounded-full p-2 text-ink active:scale-90 transition-transform">
                  <ChevronLeft className="w-6 h-6" />
                </button>
              )}
              <h2 className="flex-1 font-display text-[21px] font-bold tracking-tight text-ink">
                {current ? current.label : 'Chart Settings'}
              </h2>
              <button type="button" data-sheet-close onClick={onClose} aria-label="Close" className="ui-close">
                <X className="w-4 h-4" strokeWidth={2.6} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-1">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={section ?? 'root'}
                  initial={{ opacity: 0, x: section ? 16 : -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                >
                  {body()}
                </motion.div>
              </AnimatePresence>
            </div>

            <footer className="relative flex items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenu((v) => !v)}
                  aria-label="Templates"
                  className="rounded-lg border border-line px-3.5 py-2 text-ink active:scale-95 transition-transform"
                >
                  <MoreHorizontal className="w-5 h-5" />
                </button>
                {menu && (
                  <div className="absolute bottom-12 left-0 w-56 overflow-hidden rounded-2xl border border-line bg-elevated shadow-xl z-10">
                    <button
                      type="button"
                      onClick={() => {
                        setDraft({
                          ...DEFAULT_CHART_SETTINGS,
                          canvas: { ...DEFAULT_CHART_SETTINGS.canvas, customBgDark: '#0b0e14' },
                        });
                        setMenu(false);
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13px] text-ink hover:bg-fill"
                    >
                      <Monitor className="w-4 h-4 text-accent" /> Dark preset
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft({
                          ...DEFAULT_CHART_SETTINGS,
                          canvas: { ...DEFAULT_CHART_SETTINGS.canvas, customBgLight: '#ffffff' },
                        });
                        setMenu(false);
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13px] text-ink hover:bg-fill"
                    >
                      <Monitor className="w-4 h-4 text-amber-500" /> Light preset
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(DEFAULT_CHART_SETTINGS);
                        setMenu(false);
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13px] text-ink hover:bg-fill border-t border-line"
                    >
                      <RotateCcw className="w-4 h-4" /> Apply defaults
                    </button>
                  </div>
                )}
              </div>
              <div className="flex gap-2.5">
                <button type="button" onClick={onClose} className="rounded-xl bg-fill px-5 py-2.5 text-[14px] font-semibold text-ink">
                  Cancel
                </button>
                <button type="button" onClick={apply} className="rounded-xl bg-accent px-7 py-2.5 text-[14px] font-semibold text-white">
                  Ok
                </button>
              </div>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

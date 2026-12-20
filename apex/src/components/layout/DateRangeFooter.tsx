import React, { useEffect, useState } from 'react';
import { Calendar, Maximize2, RotateCcw } from 'lucide-react';
import type { ChartTimezone, PriceScaleMode } from '../../types/trading';

interface DateRangeFooterProps {
  timezone: ChartTimezone;
  priceScaleMode: PriceScaleMode;
  autoScale: boolean;
  invertScale: boolean;
  onSelectRange: (rangeId: RangeId) => void;
  onGoToDate: (unixMs: number) => void;
  onChangeTimezone: (tz: ChartTimezone) => void;
  onChangeScaleMode: (mode: PriceScaleMode) => void;
  onToggleAutoScale: () => void;
  onToggleInvertScale: () => void;
  onResetView: () => void;
  onToggleFullscreen: () => void;
}

export type RangeId = '1D' | '5D' | '1M' | '3M' | '6M' | 'YTD' | '1Y' | 'ALL';

const RANGES: { id: RangeId; title: string }[] = [
  { id: '1D', title: 'Jump back 1 day' },
  { id: '5D', title: 'Jump back 5 days' },
  { id: '1M', title: 'Jump back 1 month' },
  { id: '3M', title: 'Jump back 3 months' },
  { id: '6M', title: 'Jump back 6 months' },
  { id: 'YTD', title: 'Year to date' },
  { id: '1Y', title: 'Jump back 1 year' },
  { id: 'ALL', title: 'All loaded history' },
];

const TIMEZONES: { id: ChartTimezone; label: string }[] = [
  { id: 'local', label: 'Local' },
  { id: 'UTC', label: 'UTC' },
  { id: 'America/New_York', label: 'New York' },
  { id: 'Europe/London', label: 'London' },
  { id: 'Asia/Tokyo', label: 'Tokyo' },
];

function formatClock(now: Date, tz: ChartTimezone): string {
  try {
    const opts: Intl.DateTimeFormatOptions = {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      ...(tz !== 'local' ? { timeZone: tz } : {}),
    };
    return new Intl.DateTimeFormat('en-GB', opts).format(now);
  } catch {
    return now.toTimeString().slice(0, 8);
  }
}

function tzLabel(tz: ChartTimezone): string {
  if (tz === 'UTC') return 'UTC';
  if (tz === 'America/New_York') return 'EST';
  if (tz === 'Europe/London') return 'LON';
  if (tz === 'Asia/Tokyo') return 'JST';
  const offsetMin = -new Date().getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const hh = Math.floor(Math.abs(offsetMin) / 60);
  return `UTC${sign}${hh}`;
}

export const DateRangeFooter: React.FC<DateRangeFooterProps> = ({
  timezone,
  priceScaleMode,
  autoScale,
  invertScale,
  onSelectRange,
  onGoToDate,
  onChangeTimezone,
  onChangeScaleMode,
  onToggleAutoScale,
  onToggleInvertScale,
  onResetView,
  onToggleFullscreen,
}) => {
  const [clock, setClock] = useState(() => formatClock(new Date(), timezone));
  const [openPop, setOpenPop] = useState<'goto' | 'tz' | null>(null);
  const [dateInput, setDateInput] = useState('');

  useEffect(() => {
    setClock(formatClock(new Date(), timezone));
    const timer = window.setInterval(() => setClock(formatClock(new Date(), timezone)), 1000);
    return () => window.clearInterval(timer);
  }, [timezone]);

  const toggleCls = (active: boolean) =>
    `h-[22px] px-1.5 rounded text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
      active
        ? 'text-accent bg-[var(--tv-active-bg)]'
        : 'text-ink-2 hover:text-ink hover:bg-fill'
    }`;

  return (
    <div
      data-testid="date-range-footer"
      className="hidden min-[600px]:flex relative z-20 h-[30px] shrink-0 items-center justify-between gap-2 border-t border-line bg-surface px-2 text-[11px] text-ink-2 select-none"
    >
      {/* Left: Range buttons + Go to date */}
      <div className="flex items-center gap-0.5 min-w-0 overflow-x-auto no-scrollbar">
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            title={r.title}
            onClick={() => onSelectRange(r.id)}
            className="h-[22px] px-1.5 rounded text-[11px] font-medium text-ink hover:bg-fill hover:text-accent transition-colors whitespace-nowrap shrink-0"
          >
            {r.id}
          </button>
        ))}

        <div className="tv-sep !h-3.5 mx-1" />

        <button
          type="button"
          aria-label="Go to date"
          title="Go to Date & Time"
          onClick={() => setOpenPop(openPop === 'goto' ? null : 'goto')}
          className="h-[22px] w-[24px] flex items-center justify-center rounded text-ink-2 hover:text-ink hover:bg-fill shrink-0"
        >
          <Calendar className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          aria-label="Reset chart view"
          title="Reset chart view to responsive default"
          onClick={onResetView}
          className="h-[22px] px-1.5 flex items-center gap-1 rounded text-[11px] text-ink-2 hover:text-ink hover:bg-fill shrink-0"
        >
          <RotateCcw className="w-3 h-3" />
          <span className="hidden lg:inline">Reset</span>
        </button>
      </div>

      {/* Right: Live clock + Scale toggles */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          title="Change timezone"
          onClick={() => setOpenPop(openPop === 'tz' ? null : 'tz')}
          className="h-[22px] px-1.5 rounded font-mono-tabular text-[11px] text-ink-2 hover:text-ink hover:bg-fill whitespace-nowrap shrink-0"
        >
          {clock}
          <span className="hidden lg:inline"> ({tzLabel(timezone)})</span>
        </button>

        <div className="tv-sep !h-3.5 mx-0.5" />

        <button
          type="button"
          aria-pressed={priceScaleMode === 'percent'}
          title="Percent scale"
          onClick={() => onChangeScaleMode(priceScaleMode === 'percent' ? 'normal' : 'percent')}
          className={toggleCls(priceScaleMode === 'percent')}
        >
          %
        </button>
        <button
          type="button"
          aria-pressed={priceScaleMode === 'log'}
          title="Logarithmic scale"
          onClick={() => onChangeScaleMode(priceScaleMode === 'log' ? 'normal' : 'log')}
          className={toggleCls(priceScaleMode === 'log')}
        >
          log
        </button>
        <button
          type="button"
          aria-pressed={autoScale}
          title="Auto-fit price scale"
          onClick={onToggleAutoScale}
          className={toggleCls(autoScale)}
        >
          auto
        </button>
        <button
          type="button"
          aria-pressed={invertScale}
          title="Invert price scale"
          onClick={onToggleInvertScale}
          className={`hidden md:inline-flex items-center ${toggleCls(invertScale)}`}
        >
          inv
        </button>
        <button
          type="button"
          aria-label="Toggle fullscreen"
          title="Fullscreen"
          onClick={onToggleFullscreen}
          className="hidden sm:inline-flex h-[22px] w-[22px] items-center justify-center rounded text-ink-2 hover:text-ink hover:bg-fill shrink-0"
        >
          <Maximize2 className="w-3 h-3" />
        </button>
      </div>

      {/* Click-away layer + popovers */}
      {openPop && (
        <div className="fixed inset-0 z-40" onClick={() => setOpenPop(null)} />
      )}
      {openPop === 'goto' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (dateInput) {
              const ms = new Date(dateInput).getTime();
              if (Number.isFinite(ms)) onGoToDate(ms);
              setOpenPop(null);
            }
          }}
          className="absolute bottom-[34px] left-24 z-50 w-60 p-2.5 rounded-md bg-elevated border border-line shadow-float space-y-2 text-xs text-ink"
        >
          <div className="font-semibold">Go to Date & Time</div>
          <input
            type="datetime-local"
            value={dateInput}
            onChange={(e) => setDateInput(e.target.value)}
            className="w-full px-2 py-1.5 text-xs rounded border border-line bg-surface text-ink"
          />
          <button
            type="submit"
            className="w-full py-1.5 rounded bg-accent hover:bg-accent-strong text-white text-xs font-semibold"
          >
            Jump Chart
          </button>
        </form>
      )}
      {openPop === 'tz' && (
        <div className="absolute bottom-[34px] right-24 z-50 w-40 py-1 rounded-md bg-elevated border border-line shadow-float text-xs">
          {TIMEZONES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                onChangeTimezone(t.id);
                setOpenPop(null);
              }}
              className={`w-full text-left px-3 py-1.5 transition-colors ${
                timezone === t.id
                  ? 'text-accent bg-[var(--tv-active-bg)] font-semibold'
                  : 'text-ink hover:bg-fill'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

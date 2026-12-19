import React from 'react';
import { Star } from 'lucide-react';
import type { Timeframe } from '../types/trading';
import { BottomSheet, SheetButton } from './BottomSheet';

const GROUPS: { label: string; items: Timeframe[] }[] = [
  { label: 'Seconds & minutes', items: ['1s', '1m', '3m', '5m', '15m', '30m', '45m'] },
  { label: 'Hours', items: ['1h', '2h', '4h', '6h', '8h', '12h'] },
  { label: 'Days & longer', items: ['1d', '3d', '1w', '1M'] },
];

interface TimeframeSheetProps {
  open: boolean;
  current: Timeframe;
  onSelect: (tf: Timeframe) => void;
  onClose: () => void;
  /** Favourite timeframes (starred) and whether they float on the chart as a movable panel. */
  favorites?: Timeframe[];
  onToggleFavorite?: (tf: Timeframe) => void;
  panelVisible?: boolean;
  onTogglePanel?: () => void;
}

export const TimeframeSheet: React.FC<TimeframeSheetProps> = ({
  open, current, onSelect, onClose, favorites, onToggleFavorite, panelVisible, onTogglePanel,
}) => (
  <BottomSheet
    open={open}
    title="Timeframe"
    onClose={onClose}
    trailing={<SheetButton onClick={onClose}>Close</SheetButton>}
  >
    <div className="space-y-4 pb-1">
      {onToggleFavorite && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--group-fill)] px-3.5 py-3">
          <div className="min-w-0">
            <div className="text-[14px] font-semibold">Favourites on the chart</div>
            <div className="text-[12px] text-slate-500">Tap the star on a timeframe, then show them as a panel you can drag anywhere on the chart.</div>
          </div>
          {onTogglePanel && (
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(panelVisible)}
              onClick={onTogglePanel}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${panelVisible ? 'bg-[#0A84FF]' : 'bg-slate-400/50'}`}
            >
              <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${panelVisible ? 'left-[22px]' : 'left-0.5'}`} />
            </button>
          )}
        </div>
      )}
      {GROUPS.map((group) => (
        <section key={group.label}>
          <h3 className="mb-1.5 px-1 text-[13px] font-semibold text-slate-500">{group.label}</h3>
          <div className="grid grid-cols-4 gap-2">
            {group.items.map((tf) => {
              const fav = favorites?.includes(tf) ?? false;
              return (
                <div key={tf} className="relative">
                  <button
                    type="button"
                    aria-pressed={tf === current}
                    onClick={() => {
                      navigator.vibrate?.(8);
                      if (tf !== current) onSelect(tf);
                      onClose();
                    }}
                    className={`h-12 w-full rounded-2xl text-[17px] font-semibold tabular-nums transition active:scale-95 ${
                      tf === current ? 'bg-[#0A84FF] text-white' : 'bg-[var(--group-fill)]'
                    }`}
                  >
                    {tf}
                  </button>
                  {onToggleFavorite && (
                    <button
                      type="button"
                      aria-label={fav ? `Remove ${tf} from favourites` : `Add ${tf} to favourites`}
                      aria-pressed={fav}
                      onClick={() => { navigator.vibrate?.(8); onToggleFavorite(tf); }}
                      className="absolute -right-1 -top-1 flex h-7 w-7 items-center justify-center rounded-full"
                    >
                      <Star className={`h-4 w-4 ${fav ? 'text-amber-400' : tf === current ? 'text-white/70' : 'text-slate-400'}`} fill={fav ? 'currentColor' : 'none'} strokeWidth={2} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  </BottomSheet>
);

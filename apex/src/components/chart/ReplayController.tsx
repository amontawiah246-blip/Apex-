import React, { useEffect, useRef, useState } from 'react';
import { ChevronsRight, Pause, Play, Settings2, SkipForward, X } from 'lucide-react';
import type { ChartTimezone, ReplayState } from '../../types/trading';
import { formatCurrency, formatFullTimestamp } from '../../utils/format';

interface ReplayControllerProps {
  replay: ReplayState;
  timezone: ChartTimezone;
  replayEquity: number;
  /** The chart's candle size, shown on the "update interval" button (e.g. 1D). */
  chartTimeframe: string;
  /** True when the chart can build candles from 1-minute data (5m to 4h charts). */
  intrabarOk: boolean;
  onTogglePlay: () => void;
  onStepForward: () => void;
  onChangeSpeed: (speed: number) => void;
  /** "Select bar": choose a new starting point, also while a replay is running. */
  onPickStart: () => void;
  onCancelPick: () => void;
  onJumpToTime: (unixMs: number) => void;
  onJumpFirstBar: () => void;
  onJumpRandom: () => void;
  onToggleLowerTf: () => void;
  /** Leave replay and show the live chart at the newest candle. */
  onJumpRealtime: () => void;
  onExit: () => void;
}

const SPEEDS = [10, 5, 3, 1, 0.5, 0.3];
const speedLabel = (s: number) => `${s}x`;

/** TradingView's own order: select bar, play, forward, speed, update interval, jump to real-time, settings, close. */
export const ReplayController: React.FC<ReplayControllerProps> = ({
  replay, timezone, replayEquity, chartTimeframe, intrabarOk,
  onTogglePlay, onStepForward, onChangeSpeed, onPickStart, onCancelPick, onJumpToTime, onJumpFirstBar, onJumpRandom,
  onToggleLowerTf, onJumpRealtime, onExit,
}) => {
  const [menu, setMenu] = useState<null | 'speed' | 'interval' | 'settings'>(null);
  const [dateInput, setDateInput] = useState('');
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setMenu(null); };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [menu]);
  useEffect(() => { if (!replay.active) setMenu(null); }, [replay.active]);

  if (!replay.active) return null;

  const btn = 'grid h-9 w-9 shrink-0 place-items-center rounded text-ink active:bg-fill hover:bg-fill disabled:opacity-35 min-[600px]:h-8 min-[600px]:w-8';
  const pill = 'h-8 shrink-0 rounded px-2 text-[12.5px] font-semibold font-mono-tabular text-ink active:bg-fill hover:bg-fill';
  const pop = 'absolute bottom-[calc(100%+8px)] z-10 min-w-[150px] rounded-md bg-elevated border border-line p-1 shadow-float';
  const item = 'flex w-full items-center justify-between gap-3 rounded px-2.5 py-2 text-left text-[13px] text-ink active:bg-fill hover:bg-fill disabled:opacity-40';
  const picking = replay.pickingStart;
  const lower = replay.useLowerTimeframe && intrabarOk;

  return (
    <div
      ref={root}
      data-testid="replay-bar"
      className="ui-replay relative z-40 flex select-none flex-col gap-0.5 border border-line bg-elevated px-2 py-1.5 text-ink shadow-float max-[599px]:border-x-0 max-[599px]:border-b-0 max-[599px]:shrink-0 max-[599px]:pb-[max(0.5rem,env(safe-area-inset-bottom))] min-[600px]:fixed min-[600px]:bottom-[74px] min-[600px]:left-1/2 min-[600px]:-translate-x-1/2 min-[600px]:rounded-md min-[600px]:min-w-[430px]"
    >
      <div className="flex items-center gap-2 px-1">
        <span className="whitespace-nowrap rounded bg-accent px-2 py-0.5 text-[10px] font-bold tracking-wide text-white">{picking ? 'SELECT BAR' : 'REPLAY'}</span>
        {picking ? (
          <span className="truncate text-[11px] text-ink-2">Drag the chart to look back. Drag the blue line, then tap to start.</span>
        ) : replay.cutoffTime ? (
          <span className="truncate text-[11px] font-mono-tabular text-ink-2">{formatFullTimestamp(replay.cutoffTime, timezone)}</span>
        ) : null}
        <span className="ml-auto whitespace-nowrap rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold font-mono-tabular text-amber-600 dark:text-amber-400">
          {formatCurrency(replayEquity)}
        </span>
      </div>

      <div className="relative flex items-center justify-between gap-0.5">
        {/* 1. Select bar: works while a replay is running (it pauses and shows the whole chart again) */}
        <button type="button" data-testid="replay-select-bar" onClick={() => { setMenu(null); picking ? onCancelPick() : onPickStart(); }}
          title={picking ? 'Cancel and go back to the replay' : 'Select bar: choose a new starting point'}
          className={picking ? `${btn} !bg-accent !text-white` : btn}>
          <svg viewBox="0 0 24 24" className="h-[20px] w-[20px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 5v14" /><path d="M20 12H9" /><path d="m13 7-5 5 5 5" /></svg>
        </button>

        {/* 2. Play / pause */}
        <button type="button" disabled={picking} onClick={onTogglePlay} data-testid="replay-play"
          title={replay.playing ? 'Pause' : 'Play'} className={btn}>
          {replay.playing ? <Pause className="h-[20px] w-[20px]" fill="currentColor" /> : <Play className="h-[20px] w-[20px]" fill="currentColor" />}
        </button>

        {/* 3. Forward one update */}
        <button type="button" disabled={picking} onClick={onStepForward} data-testid="replay-step" title="Forward one update" className={btn}>
          <SkipForward className="h-[20px] w-[20px]" />
        </button>

        {/* 4. Speed */}
        <div className="relative">
          <button type="button" data-testid="replay-speed" onClick={() => setMenu(menu === 'speed' ? null : 'speed')} title="Replay speed" className={pill}>{speedLabel(replay.speed)}</button>
          {menu === 'speed' && (
            <div className={`${pop} left-1/2 -translate-x-1/2`}>
              {SPEEDS.map((s) => (
                <button key={s} type="button" className={`${item} ${s === replay.speed ? 'font-bold text-accent' : ''}`} onClick={() => { onChangeSpeed(s); setMenu(null); }}>{speedLabel(s)}</button>
              ))}
            </div>
          )}
        </div>

        {/* 5. Update interval */}
        <div className="relative">
          <button type="button" data-testid="replay-interval" onClick={() => setMenu(menu === 'interval' ? null : 'interval')} title="Update interval" className={pill}>
            {lower ? '1m' : chartTimeframe}
          </button>
          {menu === 'interval' && (
            <div className={`${pop} left-1/2 -translate-x-1/2`}>
              <button type="button" className={`${item} ${!lower ? 'font-bold text-accent' : ''}`} onClick={() => { if (lower) onToggleLowerTf(); setMenu(null); }}>
                {chartTimeframe} <span className="text-[11px] text-ink-3">whole candle</span>
              </button>
              <button type="button" disabled={!intrabarOk} className={`${item} ${lower ? 'font-bold text-accent' : ''}`} onClick={() => { if (!lower) onToggleLowerTf(); setMenu(null); }}>
                1m <span className="text-[11px] text-ink-3">{intrabarOk ? 'candle grows' : 'needs 5m to 4h'}</span>
              </button>
            </div>
          )}
        </div>

        {/* 6. Jump to real-time */}
        <button type="button" data-testid="replay-realtime" onClick={onJumpRealtime} title="Jump to real-time" className={btn}>
          <ChevronsRight className="h-[22px] w-[22px]" />
        </button>

        {/* 7. Settings: jump to a date, first bar, random bar */}
        <div className="relative">
          <button type="button" data-testid="replay-settings" onClick={() => setMenu(menu === 'settings' ? null : 'settings')} title="Replay settings" className={btn}>
            <Settings2 className="h-[20px] w-[20px]" />
          </button>
          {menu === 'settings' && (
            <div className={`${pop} right-0 w-60`}>
              <form className="flex flex-col gap-2 p-2" onSubmit={(e) => { e.preventDefault(); if (dateInput) { onJumpToTime(new Date(dateInput).getTime()); setMenu(null); } }}>
                <span className="text-[11px] font-semibold text-ink-2">Jump to date</span>
                <input type="datetime-local" value={dateInput} onChange={(e) => setDateInput(e.target.value)} className="rounded-lg border border-line bg-fill px-2 py-1.5 text-xs text-ink" />
                <button type="submit" className="rounded-lg bg-accent px-3 py-2 text-[13px] font-semibold text-white disabled:opacity-40" disabled={!dateInput}>Jump</button>
              </form>
              <button type="button" className={item} onClick={() => { onJumpFirstBar(); setMenu(null); }}>First bar</button>
              <button type="button" className={item} onClick={() => { onJumpRandom(); setMenu(null); }}>Random bar</button>
            </div>
          )}
        </div>

        {/* 8. Close */}
        <button type="button" onClick={onExit} title="Close replay" className={btn}><X className="h-[20px] w-[20px]" /></button>
      </div>
    </div>
  );
};

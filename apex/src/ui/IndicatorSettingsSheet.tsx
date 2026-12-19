/**
 * Indicator settings with a live preview: every valid change is drawn on the chart at once,
 * Cancel restores what you started with, Done keeps it.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { IndicatorInstance } from '../types/trading';
import { BottomSheet, SheetButton } from './BottomSheet';

const SWATCHES = ['#0A84FF', '#30D158', '#FF453A', '#FF9F0A', '#FFD60A', '#BF5AF2', '#FF375F', '#64D2FF'];
const WIDTHS = [1, 1.5, 2, 3, 4];

const label = (key: string) =>
  key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (c) => c.toUpperCase());

const Stepper: React.FC<{ name: string; value: number; onChange: (v: number) => void }> = ({ name, value, onChange }) => {
  const [text, setText] = useState(String(value));
  useEffect(() => setText((t) => (Number(t) === value ? t : String(value))), [value]);
  const step = /mult|dev|factor/i.test(name) || !Number.isInteger(value) ? 0.1 : 1;
  const mayBeZero = /offset|shift/i.test(name);
  const valid = (v: number) => Number.isFinite(v) && (mayBeZero || v > 0);
  const bump = (dir: 1 | -1) => {
    const next = Number((value + dir * step).toFixed(4));
    if (valid(next)) onChange(next);
  };
  const btn = 'flex h-9 w-11 items-center justify-center active:bg-[var(--control-fill)]';
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-3 px-4">
      <span className="text-[15px]">{label(name)}</span>
      <div className="flex items-center gap-2">
        <input
          type="number"
          inputMode="decimal"
          step="any"
          aria-label={label(name)}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const v = Number(e.target.value);
            if (e.target.value !== '' && valid(v)) onChange(v);
          }}
          onBlur={() => setText(String(value))}
          className="w-16 rounded-lg bg-transparent py-1 text-right text-[17px] tabular-nums text-[#0A84FF] outline-none focus:bg-[var(--control-fill)]"
        />
        <div className="flex overflow-hidden rounded-full bg-[var(--control-fill)]">
          <button type="button" aria-label={`Decrease ${label(name)}`} onClick={() => bump(-1)} className={btn}>
            <Minus className="h-4 w-4" />
          </button>
          <span className="my-2 w-px bg-[var(--separator)]" />
          <button type="button" aria-label={`Increase ${label(name)}`} onClick={() => bump(1)} className={btn}>
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

interface IndicatorSettingsSheetProps {
  /** The indicator as it was when the sheet opened, or null when closed. */
  indicator: IndicatorInstance | null;
  onPreview: (next: IndicatorInstance) => void;
  onClose: () => void;
}

export const IndicatorSettingsSheet: React.FC<IndicatorSettingsSheetProps> = ({ indicator, onPreview, onClose }) => {
  const originalRef = useRef<IndicatorInstance | null>(null);
  const [draft, setDraft] = useState<IndicatorInstance | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!indicator) return;
    originalRef.current = indicator;
    setDraft(indicator);
    setConfirming(false);
  }, [indicator]);

  const original = originalRef.current;
  const dirty = Boolean(draft && original && JSON.stringify(draft) !== JSON.stringify(original));

  const change = (patch: Partial<IndicatorInstance>) => {
    if (!draft) return;
    const next = { ...draft, ...patch };
    setDraft(next);
    setConfirming(false);
    onPreview(next);
  };
  const revert = () => {
    if (dirty && original) onPreview(original);
    onClose();
  };
  // Swiping or tapping away with unsaved edits asks first.
  const dismiss = () => (dirty ? setConfirming(true) : onClose());

  const card = 'divide-y divide-[var(--separator)] overflow-hidden rounded-[20px] bg-[var(--group-fill)]';

  return (
    <BottomSheet
      open={indicator !== null}
      title={draft?.name ?? 'Indicator'}
      subtitle="Settings"
      size="resizable"
      seeThrough
      onClose={dismiss}
      leading={<SheetButton onClick={revert}>Cancel</SheetButton>}
      trailing={<SheetButton prominent onClick={onClose}>Done</SheetButton>}
    >
      {draft && (
        <div className="space-y-4">
          {confirming && (
            <div role="alert" className="flex items-center gap-2 rounded-[20px] bg-[var(--group-fill)] p-3">
              <span className="flex-1 px-1 text-sm font-semibold">Keep your changes?</span>
              <button type="button" onClick={revert} className="h-9 rounded-full px-3 text-sm font-semibold text-[#FF453A]">
                Discard
              </button>
              <SheetButton prominent onClick={onClose}>Keep</SheetButton>
            </div>
          )}

          {Object.keys(draft.params).length > 0 && (
            <div className={card}>
              {Object.entries(draft.params).map(([key, value]) => (
                <Stepper
                  key={`${draft.id}:${key}`}
                  name={key}
                  value={value}
                  onChange={(v) => change({ params: { ...draft.params, [key]: v } })}
                />
              ))}
            </div>
          )}

          <div className={card}>
            <div className="px-4 py-3">
              <div className="mb-2.5 text-[15px]">Color</div>
              <div className="flex flex-wrap items-center gap-2.5">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    aria-pressed={draft.color.toUpperCase() === c}
                    onClick={() => change({ color: c })}
                    className="h-8 w-8 rounded-full transition active:scale-90"
                    style={{
                      background: c,
                      boxShadow: draft.color.toUpperCase() === c ? `0 0 0 2px var(--group-fill), 0 0 0 4px ${c}` : undefined,
                    }}
                  />
                ))}
                <label
                  title="Custom color"
                  className="relative h-8 w-8 cursor-pointer overflow-hidden rounded-full"
                  style={{ background: 'conic-gradient(#ff453a,#ffd60a,#30d158,#64d2ff,#0a84ff,#bf5af2,#ff453a)' }}
                >
                  <input
                    type="color"
                    aria-label="Custom color"
                    value={draft.color}
                    onChange={(e) => change({ color: e.target.value })}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="mb-2 text-[15px]">Line width</div>
              <div className="flex rounded-full bg-[var(--control-fill)] p-0.5">
                {WIDTHS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    aria-pressed={(draft.lineWidth ?? 1.5) === w}
                    onClick={() => change({ lineWidth: w })}
                    className={`h-8 flex-1 rounded-full text-sm font-semibold tabular-nums transition ${
                      (draft.lineWidth ?? 1.5) === w ? 'bg-white text-black shadow-sm dark:bg-[#636366] dark:text-white' : ''
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(draft.commitOnClose)}
              onClick={() => change({ commitOnClose: !draft.commitOnClose })}
              className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 text-left text-[15px]"
            >
              Update on bar close only
              <Switch on={Boolean(draft.commitOnClose)} />
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
};

export const Switch: React.FC<{ on: boolean }> = ({ on }) => (
  <span className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors ${on ? 'bg-[#30D158]' : 'bg-[var(--control-fill)]'}`}>
    <span
      className="absolute top-0.5 left-0.5 h-[27px] w-[27px] rounded-full bg-white shadow"
      style={{ translate: on ? '20px 0' : '0 0', transition: 'translate 0.25s var(--ease-apple)' }}
    />
  </span>
);

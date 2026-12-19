/**
 * Settings for a Pine script, generated from its input.*() calls.
 * Every change is drawn on the chart at once; Cancel restores what you started with, Done keeps it.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CustomScript, PineInputMeta } from '../types/trading';
import { getPineInputs } from '../engine/pineTsAdapter';
import { BottomSheet, SheetButton } from './BottomSheet';

const card = 'divide-y divide-[var(--separator)] overflow-hidden rounded-[20px] bg-[var(--group-fill)]';
const row = 'flex min-h-[52px] items-center justify-between gap-3 px-4 py-1.5';

const Toggle: React.FC<{ on: boolean }> = ({ on }) => (
  <span className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition ${on ? 'bg-[#30D158]' : 'bg-[var(--control-fill)]'}`}>
    <span className={`absolute top-[2px] h-[26px] w-[26px] rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-[2px]'}`} />
  </span>
);

/** Pine colours come as #RRGGBB or #RRGGBBAA; the colour picker only edits the first six digits. */
const splitColor = (v: unknown) => {
  const s = typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v) ? v : '#2962FF';
  return { rgb: s.slice(0, 7), alpha: s.length === 9 ? s.slice(7) : '' };
};

const NumberField: React.FC<{ m: PineInputMeta; value: number; onChange: (v: number) => void }> = ({ m, value, onChange }) => {
  const [text, setText] = useState(String(value));
  useEffect(() => setText((t) => (Number(t) === value ? t : String(value))), [value]);
  const isInt = m.type === 'int';
  return (
    <input
      type="number"
      inputMode={isInt ? 'numeric' : 'decimal'}
      step={m.step ?? (isInt ? 1 : 'any')}
      min={m.minval}
      max={m.maxval}
      aria-label={m.name}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value === '' || !Number.isFinite(v)) return;
        if (m.minval !== undefined && v < m.minval) return;
        if (m.maxval !== undefined && v > m.maxval) return;
        onChange(isInt ? Math.round(v) : v);
      }}
      onBlur={() => setText(String(value))}
      className="w-24 rounded-lg bg-[var(--control-fill)] px-2 py-1.5 text-right text-[17px] tabular-nums text-[#0A84FF] outline-none"
    />
  );
};

const Label: React.FC<{ m: PineInputMeta }> = ({ m }) => (
  <span className="min-w-0 flex-1 py-1">
    <span className="block text-[15px]">{m.name}</span>
    {m.tooltip && <span className="block text-[12px] leading-snug text-ink-3">{m.tooltip}</span>}
  </span>
);

const TIMEFRAMES = ['1', '3', '5', '15', '30', '45', '60', '120', '180', '240', '1D', '1W', '1M'];
const tfLabel = (t: string) => (/^\d+$/.test(t) ? (Number(t) % 60 === 0 ? `${Number(t) / 60}h` : `${t}m`) : t);
const toLocalInput = (ms: unknown) => {
  const n = Number(ms);
  if (!Number.isFinite(n)) return '';
  const d = new Date(n - new Date(n).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
};

const Field: React.FC<{ m: PineInputMeta; value: unknown; onChange: (v: unknown) => void }> = ({ m, value, onChange }) => {
  if (m.type === 'bool') {
    return (
      <button type="button" role="switch" aria-checked={Boolean(value)} onClick={() => onChange(!value)} className={`${row} w-full text-left text-[15px]`}>
        <Label m={m} />
        <Toggle on={Boolean(value)} />
      </button>
    );
  }
  let control: React.ReactNode;
  const numeric = m.type === 'int' || m.type === 'float';
  if (m.options && m.options.length > 0 && m.type !== 'color') {
    control = (
      <select
        aria-label={m.name}
        value={String(value)}
        onChange={(e) => onChange(numeric ? Number(e.target.value) : e.target.value)}
        className="max-w-[55%] rounded-lg bg-[var(--control-fill)] px-2 py-1.5 text-[15px] text-[#0A84FF] outline-none"
      >
        {!m.options.map(String).includes(String(value)) && <option value={String(value)}>{String(value)}</option>}
        {m.options.map((o) => <option key={String(o)} value={String(o)}>{String(o)}</option>)}
      </select>
    );
  } else if (numeric) {
    control = <NumberField m={m} value={Number(value)} onChange={onChange} />;
  } else if (m.type === 'timeframe') {
    const cur = String(value ?? '');
    const list = TIMEFRAMES.includes(cur) || cur === '' ? TIMEFRAMES : [cur, ...TIMEFRAMES];
    control = (
      <select
        aria-label={m.name}
        value={cur}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-[55%] rounded-lg bg-[var(--control-fill)] px-2 py-1.5 text-[15px] text-[#0A84FF] outline-none"
      >
        <option value="">Chart</option>
        {list.map((t) => <option key={t} value={t}>{tfLabel(t)}</option>)}
      </select>
    );
  } else if (m.type === 'time') {
    control = (
      <input
        type="datetime-local"
        aria-label={m.name}
        value={toLocalInput(value)}
        onChange={(e) => { const t = new Date(e.target.value).getTime(); if (Number.isFinite(t)) onChange(t); }}
        className="rounded-lg bg-[var(--control-fill)] px-2 py-1.5 text-[15px] text-[#0A84FF] outline-none"
      />
    );
  } else if (m.type === 'text_area') {
    return (
      <div className="space-y-1.5 px-4 py-2.5">
        <Label m={m} />
        <textarea
          aria-label={m.name}
          rows={3}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
          className="w-full resize-y rounded-lg bg-[var(--control-fill)] px-2 py-1.5 text-[15px] text-[#0A84FF] outline-none"
        />
      </div>
    );
  } else if (m.type === 'color') {
    const { rgb, alpha } = splitColor(value);
    control = (
      <label className="relative h-8 w-12 cursor-pointer overflow-hidden rounded-full" style={{ background: rgb }}>
        <input type="color" aria-label={m.name} value={rgb} onChange={(e) => onChange(e.target.value.toUpperCase() + alpha)} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
    );
  } else {
    control = (
      <input
        type="text"
        aria-label={m.name}
        value={String(value ?? '')}
        onChange={(e) => onChange(e.target.value)}
        className="w-40 rounded-lg bg-[var(--control-fill)] px-2 py-1.5 text-right text-[15px] text-[#0A84FF] outline-none"
      />
    );
  }
  return (
    <div className={row}>
      <Label m={m} />
      {control}
    </div>
  );
};

interface Props {
  /** The script as it was when the sheet opened, or null when closed. */
  script: CustomScript | null;
  onPreview: (scriptId: string, inputs: Record<string, unknown>) => void;
  onClose: () => void;
}

export const PineInputsSheet: React.FC<Props> = ({ script, onPreview, onClose }) => {
  const [metas, setMetas] = useState<PineInputMeta[] | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const originalRef = useRef<Record<string, unknown>>({});
  const idRef = useRef<string | null>(null);

  useEffect(() => {
    if (!script) return;
    let live = true;
    idRef.current = script.id;
    originalRef.current = script.inputs ?? {};
    setValues(script.inputs ?? {});
    setMetas(null);
    getPineInputs(script.code).then((m) => { if (live) setMetas(m); });
    return () => { live = false; };
    // Re-read only when a different script is opened, not on every live preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script?.id]);

  const groups = useMemo(() => {
    const g = new Map<string, PineInputMeta[]>();
    for (const m of metas ?? []) g.set(m.group ?? '', [...(g.get(m.group ?? '') ?? []), m]);
    return [...g.entries()];
  }, [metas]);

  const current = (m: PineInputMeta) => (m.key in values ? values[m.key] : m.defval);
  const change = (m: PineInputMeta, v: unknown) => {
    if (!idRef.current) return;
    const next = { ...values, [m.key]: v };
    setValues(next);
    onPreview(idRef.current, next);
  };
  const revert = () => {
    if (idRef.current) onPreview(idRef.current, originalRef.current);
    onClose();
  };
  const reset = () => {
    if (!idRef.current) return;
    setValues({});
    onPreview(idRef.current, {});
  };

  return (
    <BottomSheet
      open={script !== null}
      title={script?.name ?? 'Script'}
      subtitle="Settings"
      size="resizable"
      seeThrough
      onClose={revert}
      leading={<SheetButton onClick={revert}>Cancel</SheetButton>}
      trailing={<SheetButton prominent onClick={onClose}>Done</SheetButton>}
    >
      <div className="space-y-4">
        {metas === null && <div className="px-2 py-6 text-center text-sm text-ink-3">Reading script settings…</div>}
        {metas !== null && metas.length === 0 && (
          <div className="px-2 py-6 text-center text-sm text-ink-3">This script has no settings (no input.*() calls).</div>
        )}
        {groups.map(([name, list]) => (
          <div key={name || 'main'} className="space-y-1.5">
            {name && <div className="px-4 text-[13px] font-semibold uppercase tracking-wide text-ink-3">{name}</div>}
            <div className={card}>
              {list.map((m) => <Field key={m.key} m={m} value={current(m)} onChange={(v) => change(m, v)} />)}
            </div>
          </div>
        ))}
        {metas !== null && metas.length > 0 && (
          <button type="button" onClick={reset} className="h-11 w-full rounded-[20px] bg-[var(--group-fill)] text-[15px] font-semibold text-[#FF453A]">
            Reset to defaults
          </button>
        )}
      </div>
    </BottomSheet>
  );
};

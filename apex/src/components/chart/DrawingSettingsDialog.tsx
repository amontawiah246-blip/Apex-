import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, MoreHorizontal, Trash2, X } from 'lucide-react';
import type {
  ChartTimezone,
  DrawingObject,
  DrawingStyle,
  DrawingTemplate,
} from '../../types/trading';
import { timezoneOffsetMs } from '../../utils/format';
import { ColorSwatch } from '../ui/ColorSwatch';
import { OptionSelect } from '../ui/OptionSelect';
import { joinColor, splitColor } from './ColorPanel';
import { TemplateNameDialog } from './TemplateNameDialog';
import {
  DOWN_COLOR, POSITION_PROFIT_COLOR, POSITION_STOP_COLOR, UP_COLOR, getFactoryStyle,
} from './drawingDefaults';
import { EMOJI_CHOICES, toolSpec } from './drawingCapabilities';
import { defaultLevels, levelsFor } from './drawingLevels';
import { tableRows } from './drawingGeometry';
import { formatFullTimestamp } from '../../utils/format';

export type SettingsTab = 'style' | 'text' | 'coordinates' | 'visibility';

const FONT_SIZES = [8, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40];

const INTERVAL_GROUPS = [
  { id: 'minutes', label: 'Seconds and minutes', values: ['1s', '1m', '3m', '5m', '15m', '30m', '45m'] },
  { id: 'hours', label: 'Hours', values: ['1h', '2h', '4h', '6h', '8h', '12h'] },
  { id: 'days', label: 'Days, weeks and months', values: ['1d', '3d', '1w', '1M'] },
];
const groupOf = (timeframe: string) =>
  /[sm]$/.test(timeframe) ? 'minutes' : /h$/.test(timeframe) ? 'hours' : 'days';

/** Remembered while the app is open, so settings reopen where they were left. */
let lastTab: SettingsTab = 'style';

const field =
  'h-9 w-full rounded-xl border border-transparent bg-fill px-3 text-[16px] outline-none focus:border-accent';

const Row: React.FC<{ label: React.ReactNode; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex min-h-12 items-center gap-3 py-1">
    <div className="w-[108px] shrink-0">{label}</div>
    <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
  </div>
);

export const CheckBox: React.FC<{
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="flex items-center gap-2.5 text-left"
  >
    <span
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[7px] border-[1.5px] ${
        checked
          ? 'border-accent bg-accent text-white'
          : 'border-fill-strong bg-surface'
      }`}
    >
      {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
    </span>
    <span>{label}</span>
  </button>
);

interface DrawingSettingsDialogProps {
  drawing: DrawingObject;
  title: string;
  precision: number;
  timeframe: string;
  timezone: ChartTimezone;
  templates: DrawingTemplate[];
  /** Opens on this tab; otherwise on the tab used last time. */
  initialTab?: SettingsTab;
  onPreview: (drawing: DrawingObject | null) => void;
  onSave: (next: DrawingObject) => void;
  onSaveTemplate: (template: DrawingTemplate) => void;
  onDeleteTemplate: (id: string) => void;
  onClose: () => void;
}

export const DrawingSettingsDialog: React.FC<DrawingSettingsDialogProps> = ({
  drawing,
  title,
  precision,
  timeframe,
  timezone,
  templates,
  initialTab,
  onPreview,
  onSave,
  onSaveTemplate,
  onDeleteTemplate,
  onClose,
}) => {
  const type = drawing.type;
  const spec = toolSpec(type);
  const position = spec.zones;
  const note = spec.text === 'note';
  const shapeText = spec.text === 'shape';
  const freehand = type === 'brush' || type === 'highlighter';
  const isDark = document.documentElement.classList.contains('dark');

  /** A UTC time as the "date and time" text of the chart's own time zone. */
  const toInput = (time: number) =>
    new Date(time + timezoneOffsetMs(time, timezone)).toISOString().slice(0, 16);
  const fromInput = (value: string) => {
    const wall = Date.parse(`${value}:00Z`);
    if (!Number.isFinite(wall)) return null;
    // Second pass settles the offset around daylight saving changes.
    const guess = wall - timezoneOffsetMs(wall, timezone);
    return wall - timezoneOffsetMs(guess, timezone);
  };

  const [draft, setDraft] = useState(drawing);
  const [account, setAccount] = useState(String(drawing.riskAccountSize ?? 1000));
  const [risk, setRisk] = useState(String(drawing.riskPercent ?? 25));
  /** Typed coordinates, by point index; absent means unchanged. */
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [times, setTimes] = useState<Record<number, string>>({});
  const [menu, setMenu] = useState(false);
  const [naming, setNaming] = useState(false);
  /** Typed level values, by level index; absent means unchanged. */
  const [ratios, setRatios] = useState<Record<number, string>>({});

  const tabs = (
    [
      { id: 'style', label: 'Style' },
      (shapeText || note) && { id: 'text', label: 'Text' },
      !freehand && { id: 'coordinates', label: 'Coordinates' },
      { id: 'visibility', label: 'Visibility' },
    ] as ({ id: SettingsTab; label: string } | false)[]
  ).filter(Boolean) as { id: SettingsTab; label: string }[];
  const [tab, setTab] = useState<SettingsTab>(() => {
    const wanted = initialTab ?? lastTab;
    return tabs.some((t) => t.id === wanted) ? wanted : 'style';
  });

  const style = draft.style;
  const setStyle = (patch: Partial<DrawingStyle>) =>
    setDraft((d) => ({ ...d, style: { ...d.style, ...patch } }));

  const result = useMemo(() => {
    const points = draft.points.map((p, i) => {
      const price = prices[i]?.trim() ? Number(prices[i]) : NaN;
      const time = times[i] ? fromInput(times[i]) : null;
      return {
        time: time ?? p.time,
        price: Number.isFinite(price) ? price : p.price,
      };
    });
    if (position && points.length >= 3) {
      // Target and stop stay on their own side of the entry, and share one end time.
      const sign = type === 'long_position' ? 1 : -1;
      const entry = points[0].price;
      if ((points[1].price - entry) * sign < 0) points[1].price = entry;
      if ((points[2].price - entry) * sign > 0) points[2].price = entry;
      points[1].time = Math.max(points[1].time, points[0].time);
      points[2].time = points[1].time;
    }
    const fibLevels = draft.fibLevels?.map((level, i) => {
      const typed = ratios[i]?.trim() ? Number(ratios[i]) : NaN;
      return Number.isFinite(typed) ? { ...level, ratio: typed } : level;
    });
    return {
      ...draft,
      points,
      fibLevels:
        fibLevels ??
        (Object.keys(ratios).length
          ? levelsFor(draft).map((level, i) => {
              const typed = ratios[i]?.trim() ? Number(ratios[i]) : NaN;
              return Number.isFinite(typed) ? { ...level, ratio: typed } : level;
            })
          : undefined),
      text: draft.text?.trim() ? draft.text : undefined,
      ...(position
        ? {
            riskAccountSize: Math.max(1, Number(account) || 1000),
            riskPercent: Math.max(0.01, Math.min(100, Number(risk) || 25)),
          }
        : {}),
    };
    // fromInput only depends on the time zone, which cannot change while this is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, prices, times, ratios, account, risk, position, type]);

  // Show changes on the chart while the window is open.
  const previewRef = useRef(onPreview);
  previewRef.current = onPreview;
  const firstResult = useRef(result);
  useEffect(() => {
    if (result !== firstResult.current) previewRef.current(result);
  }, [result]);
  const cancel = () => {
    onPreview(null);
    onClose();
  };

  const myTemplates = templates
    .filter((t) => t.type === type)
    .sort((a, b) => a.name.localeCompare(b.name));

  /* ----------------------------------------------------------------- tabs */

  const lineSwatch = (label: string, disabled = false) => (
    <ColorSwatch
      label={label}
      disabled={disabled}
      value={style.color}
      onChange={(color) =>
        // A box keeps its background when only the border colour changes.
        setStyle({
          color,
          ...(spec.fill && !spec.levels && !style.fillColor
            ? { fillColor: splitColor(style.color).hex }
            : {}),
        })
      }
      thickness={spec.widths.length ? style.lineWidth : undefined}
      onThickness={spec.widths.length ? (lineWidth) => setStyle({ lineWidth }) : undefined}
      widths={spec.widths}
      lineStyle={spec.lineStyle ? style.lineStyle : undefined}
      onLineStyle={spec.lineStyle ? (lineStyle) => setStyle({ lineStyle }) : undefined}
    />
  );

  const extendValue = draft.extendLeft
    ? draft.extendRight
      ? 'both'
      : 'left'
    : draft.extendRight
    ? 'right'
    : 'none';

  const styleTab = () => {
    const nameRow = (
      <Row label="Name">
        <input
          aria-label="Drawing name"
          value={draft.name ?? ''}
          placeholder={title}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value || undefined }))}
          className={field}
        />
      </Row>
    );
    if (position) {
      return (
        <>
          {nameRow}
          <Row label="Account size">
            <input aria-label="Account size" inputMode="decimal" value={account} onChange={(e) => setAccount(e.target.value)} className={field} />
          </Row>
          <Row label="Risk %">
            <input aria-label="Risk %" inputMode="decimal" value={risk} onChange={(e) => setRisk(e.target.value)} className={field} />
          </Row>
          <Row label="Profit zone">
            <ColorSwatch
              label="Profit colour"
              value={style.profitColor || POSITION_PROFIT_COLOR}
              // Always eight digits so a fully opaque zone is still stored explicitly.
              onChange={(profitColor) =>
                setStyle({ profitColor: profitColor.length === 7 ? `${profitColor}FF` : profitColor })
              }
            />
          </Row>
          <Row label="Stop zone">
            <ColorSwatch
              label="Stop colour"
              value={style.stopColor || POSITION_STOP_COLOR}
              onChange={(stopColor) =>
                setStyle({ stopColor: stopColor.length === 7 ? `${stopColor}FF` : stopColor })
              }
            />
          </Row>
          <Row label="Label text">
            <ColorSwatch label="Label text colour" value={style.textColor || '#FFFFFF'} onChange={(textColor) => setStyle({ textColor })} />
          </Row>
        </>
      );
    }
    return (
      <>
        {nameRow}
        {spec.emoji && (
          <>
            <div className="grid grid-cols-6 gap-1.5">
              {EMOJI_CHOICES.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`Use ${emoji}`}
                  aria-pressed={(draft.emoji ?? draft.text) === emoji}
                  onClick={() => setDraft((d) => ({ ...d, emoji, text: emoji }))}
                  className={`h-11 rounded-lg border text-[22px] ${
                    (draft.emoji ?? draft.text) === emoji
                      ? 'border-[#2962FF]'
                      : 'border-line'
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>
            <Row label="Size">
              <OptionSelect
                label="Size"
                value={style.fontSize ?? 22}
                options={FONT_SIZES.map((n) => ({ value: n, label: String(n) }))}
                onChange={(fontSize) => setStyle({ fontSize })}
                className="w-[92px]"
              />
            </Row>
          </>
        )}
        {spec.line && (
          <Row
            label={
              spec.line === 'Border' ? (
                <CheckBox
                  label="Border"
                  checked={style.showBorder !== false}
                  onChange={(showBorder) => setStyle({ showBorder })}
                />
              ) : (
                spec.line
              )
            }
          >
            {lineSwatch(`${spec.line} colour`, spec.line === 'Border' && style.showBorder === false)}
          </Row>
        )}
        {!spec.line && !spec.emoji && spec.widths.length > 0 && (
          <Row label="Line width">
            <OptionSelect
              label="Line width"
              value={style.lineWidth}
              options={spec.widths.map((n) => ({ value: n, label: `${n}px` }))}
              onChange={(lineWidth) => setStyle({ lineWidth })}
              className="w-[92px]"
            />
          </Row>
        )}
        {spec.fill && (
          <Row
            label={
              <CheckBox label="Background" checked={style.showFill !== false} onChange={(showFill) => setStyle({ showFill })} />
            }
          >
            {spec.levels ? (
              // The levels bring their own colours; only the strength is chosen here.
              <OptionSelect
                label="Background strength"
                value={Math.round((style.fillOpacity ?? 0.08) * 100)}
                options={[2, 4, 5, 6, 8, 10, 12, 15, 20, 30].map((n) => ({ value: n, label: `${n}%` }))}
                onChange={(n) => setStyle({ fillOpacity: n / 100 })}
                className="w-[92px]"
              />
            ) : (
              <ColorSwatch
                label="Background colour"
                disabled={style.showFill === false}
                value={joinColor(splitColor(style.fillColor || style.color).hex, style.fillOpacity ?? 0.14)}
                onChange={(value) => {
                  const { hex, alpha } = splitColor(value);
                  setStyle({ fillColor: hex, fillOpacity: alpha });
                }}
              />
            )}
          </Row>
        )}
        {spec.text === 'label' && (
          <Row label="Label text">
            <ColorSwatch
              label="Label text colour"
              value={style.textColor || style.color}
              onChange={(textColor) => setStyle({ textColor })}
            />
          </Row>
        )}
        {spec.upDown && (
          <>
            <Row label="Rising">
              <ColorSwatch label="Rising colour" value={style.upColor || UP_COLOR} onChange={(upColor) => setStyle({ upColor })} />
            </Row>
            <Row label="Falling">
              <ColorSwatch label="Falling colour" value={style.downColor || DOWN_COLOR} onChange={(downColor) => setStyle({ downColor })} />
            </Row>
          </>
        )}
        {spec.mirror && (
          <div className="flex flex-col gap-3 py-2">
            <CheckBox
              label="Flip upside down"
              checked={!!draft.barsPatternFlip}
              onChange={(barsPatternFlip) => setDraft((d) => ({ ...d, barsPatternFlip }))}
            />
            <CheckBox
              label="Mirror left to right"
              checked={!!draft.barsPatternMirror}
              onChange={(barsPatternMirror) => setDraft((d) => ({ ...d, barsPatternMirror }))}
            />
          </div>
        )}
        {spec.extend && (
          <Row label="Extend">
            <OptionSelect
              label="Extend"
              value={extendValue}
              options={[
                { value: 'none', label: "Don't extend" },
                { value: 'left', label: 'Extend left' },
                { value: 'right', label: 'Extend right' },
                { value: 'both', label: 'Extend both' },
              ]}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  extendLeft: v === 'left' || v === 'both',
                  extendRight: v === 'right' || v === 'both',
                }))
              }
              className="min-w-[160px]"
            />
          </Row>
        )}
        {spec.levels && levelsEditor()}
        {spec.table && tableEditor()}
      </>
    );
  };

  const levelsEditor = () => {
    const levels = levelsFor(draft);
    const change = (index: number, patch: Partial<(typeof levels)[number]>) =>
      setDraft((d) => ({ ...d, fibLevels: levelsFor(d).map((l, i) => (i === index ? { ...l, ...patch } : l)) }));
    return (
      <div className="mt-3 border-t border-line pt-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-medium">Levels</span>
          <button
            type="button"
            onClick={() => {
              setRatios({});
              setDraft((d) => ({ ...d, fibLevels: defaultLevels(d.type).map((l) => ({ ...l })) }));
            }}
            className="text-[13px] text-[#2962FF]"
          >
            Reset levels
          </button>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2">
          {levels.map((level, i) => (
            <div key={i} className="flex items-center gap-2">
              <CheckBox label="" checked={level.visible} onChange={(visible) => change(i, { visible })} />
              <input
                aria-label={`Level ${i + 1}`}
                inputMode="decimal"
                value={ratios[i] ?? String(level.ratio)}
                onChange={(e) => setRatios((r) => ({ ...r, [i]: e.target.value }))}
                className={`${field} min-w-0 flex-1`}
              />
              <ColorSwatch
                label={`Level ${i + 1} colour`}
                value={level.color}
                showOpacity={false}
                onChange={(color) => change(i, { color })}
              />
            </div>
          ))}
        </div>
      </div>
    );
  };

  const tableEditor = () => {
    const first = draft.points[0];
    const rows = tableRows(draft, first.price.toFixed(precision), formatFullTimestamp(first.time));
    const columns = Math.max(...rows.map((r) => r.length));
    const full = rows.map((row) => Array.from({ length: columns }, (_, c) => row[c] ?? ''));
    const update = (tableData: string[][]) => setDraft((d) => ({ ...d, tableData }));
    const small = 'rounded-lg border border-line px-3 py-1.5 text-[13px] disabled:opacity-35';
    return (
      <div className="mt-3 border-t border-line pt-3">
        <div className="mb-2 font-medium">Cells</div>
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {full.flatMap((row, r) =>
            row.map((cell, c) => (
              <input
                key={`${r}-${c}`}
                aria-label={`Row ${r + 1} column ${c + 1}`}
                value={cell}
                onChange={(e) =>
                  update(full.map((line, y) => line.map((v, x) => (y === r && x === c ? e.target.value : v))))
                }
                className={`${field} min-w-0`}
              />
            ))
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={small} disabled={full.length >= 10} onClick={() => update([...full, Array(columns).fill('')])}>
            Add row
          </button>
          <button type="button" className={small} disabled={full.length <= 1} onClick={() => update(full.slice(0, -1))}>
            Remove row
          </button>
          <button type="button" className={small} disabled={columns >= 4} onClick={() => update(full.map((row) => [...row, '']))}>
            Add column
          </button>
          <button type="button" className={small} disabled={columns <= 1} onClick={() => update(full.map((row) => row.slice(0, -1)))}>
            Remove column
          </button>
        </div>
      </div>
    );
  };

  const toggle = (label: string, active: boolean, onClick: () => void, content: React.ReactNode) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-9 w-9 items-center justify-center rounded-lg border text-[15px] ${
        active
          ? 'border-line bg-slate-400 text-white dark:bg-[#5D606B]'
          : 'border-line'
      }`}
    >
      {content}
    </button>
  );

  const textTab = () => {
    const colorKey = spec.textKey;
    return (
      <>
        <div className="flex items-center gap-2">
          <ColorSwatch
            label="Text colour"
            value={style[colorKey] || (note ? style.color : isDark ? '#D1D4DC' : '#131722')}
            onChange={(value) => setStyle({ [colorKey]: value })}
          />
          <OptionSelect
            label="Text size"
            value={style.fontSize ?? 12}
            options={FONT_SIZES.map((n) => ({ value: n, label: String(n) }))}
            onChange={(fontSize) => setStyle({ fontSize })}
            className="w-[92px]"
          />
          {shapeText && (
            <>
              {toggle('Bold', !!style.bold, () => setStyle({ bold: !style.bold }), <span className="font-bold">B</span>)}
              {toggle(
                'Italic',
                style.italic !== false,
                () => setStyle({ italic: style.italic === false }),
                <span className="font-serif italic">I</span>
              )}
            </>
          )}
        </div>
        <textarea
          aria-label="Text"
          autoFocus={initialTab === 'text'}
          rows={3}
          value={draft.text ?? ''}
          onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
          placeholder="Add text"
          className="mt-3 w-full rounded-lg border border-line bg-transparent px-3 py-2.5 text-[16px] outline-none focus:border-accent"
        />
        {shapeText && (
          <div className="mt-3 flex items-center gap-3">
            <span className="mr-1">Text alignment</span>
            <OptionSelect
              label="Vertical alignment"
              value={style.textVAlign ?? (type === 'rect' ? 'middle' : 'top')}
              options={[
                { value: 'top', label: 'Top' },
                { value: 'middle', label: 'Middle' },
                { value: 'bottom', label: 'Bottom' },
              ]}
              onChange={(textVAlign) => setStyle({ textVAlign })}
              className="w-[108px]"
            />
            <OptionSelect
              label="Horizontal alignment"
              value={style.textHAlign ?? 'center'}
              options={[
                { value: 'left', label: 'Left' },
                { value: 'center', label: 'Center' },
                { value: 'right', label: 'Right' },
              ]}
              onChange={(textHAlign) => setStyle({ textHAlign })}
              className="w-[108px]"
            />
          </div>
        )}
      </>
    );
  };

  const coordinatesTab = () => {
    const count = position ? 3 : Math.min(draft.points.length, 8);
    const labels = position ? ['Entry', 'Target', 'Stop'] : null;
    return (
      <>
        {draft.points.slice(0, count).map((point, i) => {
          const name = labels?.[i] ?? `Point ${i + 1}`;
          // A position's target and stop share the box's right edge, edited on the target row.
          const showTime = type !== 'hline' && !(position && i === 2);
          return (
            <div key={i} className="mb-3">
              <div className="mb-1 text-[12px] text-ink-2">
                {name} ({type === 'vline' ? 'time' : showTime ? 'price, time' : 'price'})
              </div>
              <div className="flex flex-col gap-2">
                {type !== 'vline' && (
                  <input
                    aria-label={`${name} price`}
                    inputMode="decimal"
                    value={prices[i] ?? point.price.toFixed(precision)}
                    onChange={(e) => setPrices((p) => ({ ...p, [i]: e.target.value }))}
                    className={field}
                  />
                )}
                {showTime && (
                  <input
                    aria-label={`${name} time`}
                    type="datetime-local"
                    value={times[i] ?? toInput(point.time)}
                    onChange={(e) => setTimes((t) => ({ ...t, [i]: e.target.value }))}
                    className={field}
                  />
                )}
              </div>
            </div>
          );
        })}
      </>
    );
  };

  const visibleOn = (group: (typeof INTERVAL_GROUPS)[number]) =>
    !draft.timeframes ||
    draft.timeframes === 'all' ||
    group.values.some((v) => draft.timeframes!.includes(v));

  const visibilityTab = () => (
    <div className="space-y-1">
      {INTERVAL_GROUPS.map((group) => (
        <div key={group.id} className="py-2">
          <CheckBox
            label={group.label}
            checked={visibleOn(group)}
            onChange={(checked) => {
              const groups = INTERVAL_GROUPS.filter((g) =>
                g.id === group.id ? checked : visibleOn(g)
              );
              let timeframes: string[] | 'all' = 'all';
              if (groups.length < INTERVAL_GROUPS.length) {
                timeframes = groups.flatMap((g) => g.values);
                // Custom intervals follow the group they belong to.
                if (!timeframes.includes(timeframe) && groups.some((g) => g.id === groupOf(timeframe))) {
                  timeframes.push(timeframe);
                }
              }
              setDraft((d) => ({ ...d, timeframes }));
            }}
          />
        </div>
      ))}
    </div>
  );

  const applyLook = (look: Partial<DrawingObject> & { style: DrawingStyle }) => {
    setRatios({});
    setDraft((d) => ({
      ...d,
      style: { ...look.style },
      text: look.text ?? d.text,
      extendLeft: look.extendLeft,
      extendRight: look.extendRight,
      fibLevels: look.fibLevels,
    }));
    setMenu(false);
  };

  return createPortal(
    <div
      className="ui-scrim fixed inset-0 z-[90] flex items-stretch justify-center min-[600px]:items-center"
      onClick={cancel}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={`${title} Settings`}
        onSubmit={(e) => {
          e.preventDefault();
          onSave(result);
        }}
        onClick={(e) => e.stopPropagation()}
        className="ui-sheet ui-sheet-full ui-sheet-in flex w-full flex-col bg-surface text-[14px] text-ink min-[600px]:h-[min(600px,90dvh)] min-[600px]:max-w-md"
      >
        <div data-sheet-handle className="flex items-center justify-between px-5 pb-3 pt-4">
          <h2 className="text-[19px] font-semibold capitalize">{title}</h2>
          <button type="button" data-sheet-close onClick={cancel} aria-label="Close" className="ui-close">
            <X className="h-4 w-4" strokeWidth={2.6} />
          </button>
        </div>
        <div role="tablist" className="ui-seg ui-seg-tabs no-scrollbar mx-4 shrink-0 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                lastTab = t.id;
                setTab(t.id);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
          {tab === 'style' && styleTab()}
          {tab === 'text' && textTab()}
          {tab === 'coordinates' && coordinatesTab()}
          {tab === 'visibility' && visibilityTab()}
        </div>

        <div className="relative flex items-center justify-between border-t border-line px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            aria-label="Drawing templates"
            onClick={() => setMenu((v) => !v)}
            className="rounded-lg border border-line px-3.5 py-2"
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>
          {menu && (
            <div className="absolute bottom-[calc(100%-4px)] left-4 z-10 max-h-[45dvh] w-64 overflow-y-auto rounded-lg border border-line bg-elevated py-1 shadow-xl">
              <button
                type="button"
                onClick={() => {
                  setNaming(true);
                  setMenu(false);
                }}
                className="block w-full px-4 py-2.5 text-left"
              >
                Save Drawing Template As…
              </button>
              <button
                type="button"
                onClick={() => applyLook({ style: getFactoryStyle(type) })}
                className="block w-full px-4 py-2.5 text-left"
              >
                Apply Default Drawing Template
              </button>
              {myTemplates.map((t) => (
                <div key={t.id} className="flex items-center">
                  <button type="button" onClick={() => applyLook(t)} className="min-w-0 flex-1 truncate px-4 py-2.5 text-left">
                    {t.name}
                  </button>
                  <button type="button" aria-label={`Delete template ${t.name}`} onClick={() => onDeleteTemplate(t.id)} className="p-2.5 text-ink-3">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2.5">
            <button type="button" onClick={cancel} className="rounded-lg border border-line px-5 py-2 font-medium">
              Cancel
            </button>
            <button type="submit" className="rounded-lg bg-accent px-6 py-2 font-semibold text-white">
              Ok
            </button>
          </div>
        </div>
      </form>
      {naming && (
        <TemplateNameDialog
          initial={result.text?.split('\n')[0] ?? ''}
          onClose={() => setNaming(false)}
          onSave={(name) => {
            onSaveTemplate({
              id: myTemplates.find((t) => t.name === name)?.id ?? `tpl_${Date.now()}`,
              name,
              type,
              style: { ...result.style },
              text: result.text,
              extendLeft: result.extendLeft,
              extendRight: result.extendRight,
              fibLevels: result.fibLevels,
            });
            setNaming(false);
          }}
        />
      )}
    </div>,
    document.body
  );
};

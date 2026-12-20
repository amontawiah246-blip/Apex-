import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlarmClockPlus,
  ChevronLeft,
  ChevronRight,
  Copy,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  GripVertical,
  LayoutGrid,
  Layers,
  ListTree,
  Lock,
  MoreHorizontal,
  PaintBucket,
  Pencil,
  Rows3,
  Settings,
  Smile,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import type {
  Bar,
  ChartTimezone,
  DrawingObject,
  DrawingStyle,
  DrawingTemplate,
} from '../../types/trading';
import { ColorPanel, joinColor, splitColor } from './ColorPanel';
import { DrawingSettingsDialog, type SettingsTab } from './DrawingSettingsDialog';
import { TemplateNameDialog } from './TemplateNameDialog';
import {
  DOWN_COLOR, POSITION_PROFIT_COLOR, POSITION_STOP_COLOR, UP_COLOR, getFactoryStyle,
} from './drawingDefaults';
import { ANGLE_LOCK_TOOLS } from './drawingHandles';
import { EMOJI_CHOICES, toolName, toolSpec } from './drawingCapabilities';
import { AngleIcon } from '../icons/AngleIcon';
import { setStraightenOn } from '../../ui/straightenMode';

type Menu =
  | 'templates' | 'line' | 'fill' | 'text' | 'profit' | 'stop' | 'up' | 'down'
  | 'width' | 'style' | 'size' | 'emoji' | null;
type SheetPage = 'root' | 'template' | 'order' | 'visibility';

const LINE_STYLES: DrawingStyle['lineStyle'][] = ['solid', 'dashed', 'dotted'];
const MINUTES = ['1s', '1m', '3m', '5m', '15m', '30m', '45m'];
const HOURS = ['1h', '2h', '4h', '6h', '8h', '12h'];
const DAYS = ['1d', '3d', '1w', '1M'];

const TEXT_SIZES = [10, 12, 14, 18, 24, 32];

/** Remembered while the app is open, so the toolbar stays where it was dragged. */
let toolbarOffset = { x: 0, y: 0 };

interface DrawingEditorProps {
  drawing: DrawingObject;
  drawings: DrawingObject[];
  templates: DrawingTemplate[];
  timeframe: string;
  precision: number;
  timezone: ChartTimezone;
  lastBar: Bar | null;
  /** Bumped (for this drawing) when it is double-tapped or opened from context menu/Object Tree. */
  settingsRequest?: { id: string; count: number; tab?: SettingsTab } | null;
  onSettingsRequestHandled?: () => void;
  onChange: (next: DrawingObject) => void;
  onPreview: (next: DrawingObject | null) => void;
  onStraighten: (drawing: DrawingObject) => DrawingObject;
  onClone: (drawing: DrawingObject) => void;
  onRemove: (id: string) => void;
  onDeselect: () => void;
  onSaveTemplate: (template: DrawingTemplate) => void;
  onDeleteTemplate: (id: string) => void;
  onAddAlert: (price: number) => void;
  onOpenObjectTree?: () => void;
}

/** The price a drawing marks right now, used to prefill an alert. */
function alertPrice(d: DrawingObject, lastBar: Bar | null): number {
  const [a, b] = d.points;
  if (!b || !lastBar || d.type === 'hline' || d.type === 'hray') return a.price;
  if (ANGLE_LOCK_TOOLS.includes(d.type) && b.time !== a.time) {
    return a.price + ((b.price - a.price) * (lastBar.time - a.time)) / (b.time - a.time);
  }
  // Boxes: the edge closest to the market.
  return d.points.reduce((best, p) =>
    Math.abs(p.price - lastBar.close) < Math.abs(best.price - lastBar.close) ? p : best
  ).price;
}

export const DrawingEditor: React.FC<DrawingEditorProps> = ({
  drawing,
  drawings,
  templates,
  timeframe,
  precision,
  timezone,
  lastBar,
  settingsRequest,
  onSettingsRequestHandled,
  onChange,
  onPreview,
  onStraighten,
  onClone,
  onRemove,
  onDeselect,
  onSaveTemplate,
  onDeleteTemplate,
  onAddAlert,
  onOpenObjectTree,
}) => {
  const [menu, setMenu] = useState<Menu>(null);
  const [sheet, setSheet] = useState<SheetPage | null>(null);
  const [settings, setSettings] = useState<{ tab?: SettingsTab } | null>(null);
  const [templateName, setTemplateName] = useState<string | null>(null);
  const [offset, setOffset] = useState(toolbarOffset);
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenu(null);
    setSheet(null);
    setSettings(null);
    setTemplateName(null);
  }, [drawing.id]);

  // Declared after the reset above so a request made while mounting still opens.
  useEffect(() => {
    if (settingsRequest?.id !== drawing.id) return;
    setMenu(null);
    setSheet(null);
    setSettings({ tab: settingsRequest.tab });
    onSettingsRequestHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsRequest]);

  const name = toolName(drawing.type);
  const spec = toolSpec(drawing.type);
  /** The colour the words are written in right now. */
  const textColor =
    drawing.style[spec.textKey] ||
    (spec.zones ? '#FFFFFF' : spec.text === 'shape' ? '#131722' : drawing.style.color);
  const myTemplates = templates
    .filter((t) => t.type === drawing.type)
    .sort((a, b) => a.name.localeCompare(b.name));

  const setStyle = (patch: Partial<DrawingStyle>) =>
    onChange({ ...drawing, style: { ...drawing.style, ...patch } });
  const previewStyle = (patch: Partial<DrawingStyle>) =>
    onPreview({ ...drawing, style: { ...drawing.style, ...patch } });

  const applyTemplate = (t: DrawingTemplate) => {
    onChange({
      ...drawing,
      style: { ...t.style },
      text: t.text,
      extendLeft: t.extendLeft,
      extendRight: t.extendRight,
      fibLevels: t.fibLevels,
    });
    setMenu(null);
    setSheet(null);
  };
  const applyDefault = () => {
    onChange({
      ...drawing,
      style: getFactoryStyle(drawing.type),
      extendLeft: false,
      extendRight: false,
      fibLevels: undefined,
    });
    setMenu(null);
    setSheet(null);
  };
  const startSaving = () => {
    setTemplateName(drawing.text?.split('\n')[0] ?? '');
    setMenu(null);
    setSheet(null);
  };
  const confirmSave = (trimmed: string) => {
    const existing = myTemplates.find((t) => t.name === trimmed);
    onSaveTemplate({
      id: existing?.id ?? `tpl_${Date.now()}`,
      name: trimmed,
      type: drawing.type,
      style: { ...drawing.style },
      text: drawing.text,
      extendLeft: drawing.extendLeft,
      extendRight: drawing.extendRight,
      fibLevels: drawing.fibLevels,
    });
    setTemplateName(null);
  };

  const reorder = (kind: 'front' | 'back' | 'forward' | 'backward') => {
    const z = drawings.map((d) => d.z ?? 0);
    const current = drawing.z ?? 0;
    const next =
      kind === 'front'
        ? Math.max(...z) + 1
        : kind === 'back'
        ? Math.min(...z) - 1
        : current + (kind === 'forward' ? 1 : -1);
    onChange({ ...drawing, z: next });
    setSheet(null);
  };

  const setVisibility = (timeframes: string[] | 'all') => {
    onChange({ ...drawing, timeframes });
    setSheet(null);
  };

  const clone = () => {
    const shift = lastBar ? (lastBar.high - lastBar.low) * 0.8 || lastBar.close * 0.001 : 0;
    onClone({
      ...drawing,
      id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      locked: false,
      points: drawing.points.map((p) => ({ time: p.time, price: p.price - shift })),
    });
    setSheet(null);
  };

  /* ------------------------------------------------------------ colours */

  const colorPanel = () => {
    if (menu === 'line') {
      const { hex, alpha } = splitColor(drawing.style.color);
      const patch = (h: string, a: number) =>
        // A shape keeps its background when only the border colour changes.
        ({
          color: joinColor(h, a),
          ...(spec.fill && !spec.levels && !drawing.style.fillColor
            ? { fillColor: splitColor(drawing.style.color).hex }
            : {}),
        });
      return (
        <ColorPanel
          key={menu}
          hex={hex}
          alpha={alpha}
          onCommit={(h, a) => setStyle(patch(h, a))}
          onPreview={(h, a) => previewStyle(patch(h, a))}
        />
      );
    }
    if (menu === 'fill') {
      const { hex } = splitColor(drawing.style.fillColor || drawing.style.color);
      return (
        <ColorPanel
          key={menu}
          hex={hex}
          alpha={drawing.style.showFill === false ? 0 : drawing.style.fillOpacity ?? 0.14}
          onCommit={(h, a) => setStyle({ fillColor: h, fillOpacity: a, showFill: true })}
          onPreview={(h, a) => previewStyle({ fillColor: h, fillOpacity: a, showFill: true })}
        />
      );
    }
    if (menu === 'profit' || menu === 'stop' || menu === 'up' || menu === 'down') {
      const key = ({ profit: 'profitColor', stop: 'stopColor', up: 'upColor', down: 'downColor' } as const)[menu];
      const fallback = {
        profit: POSITION_PROFIT_COLOR, stop: POSITION_STOP_COLOR, up: UP_COLOR, down: DOWN_COLOR,
      }[menu];
      const { hex, alpha } = splitColor(drawing.style[key] || fallback);
      return (
        <ColorPanel
          key={menu}
          hex={hex}
          alpha={alpha}
          // Always eight digits so a fully opaque zone is still stored explicitly.
          onCommit={(h, a) => setStyle({ [key]: joinColor(h, a) })}
          onPreview={(h, a) => previewStyle({ [key]: joinColor(h, a) })}
        />
      );
    }
    const { hex, alpha } = splitColor(textColor);
    return (
      <div>
        {(spec.text === 'shape' || spec.text === 'note') && (
          <button
            type="button"
            onClick={() => {
              setSettings({ tab: 'text' });
              setMenu(null);
            }}
            className="mx-3 mt-3 w-[248px] rounded-md border border-line px-3 py-2 text-left"
          >
            {drawing.text ? `Edit text: ${drawing.text.split('\n')[0]}` : 'Add text…'}
          </button>
        )}
        <ColorPanel
          key="text"
          hex={hex}
          alpha={alpha}
          onCommit={(h, a) => setStyle({ [spec.textKey]: joinColor(h, a) })}
          onPreview={(h, a) => previewStyle({ [spec.textKey]: joinColor(h, a) })}
        />
      </div>
    );
  };

  /* ------------------------------------------------------------ toolbar */

  const button = (
    label: string,
    key: Menu | undefined,
    content: React.ReactNode,
    onClick?: () => void,
    active = false
  ) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick ?? (() => setMenu(menu === key ? null : key ?? null))}
      className={`flex h-9 min-w-9 flex-col items-center justify-center rounded-md px-1 ${
        active
          ? 'bg-accent text-white'
          : key && menu === key
          ? 'bg-fill'
          : 'active:bg-fill'
      }`}
    >
      {content}
    </button>
  );
  const swatched = (icon: React.ReactNode, color: string) => (
    <>
      {icon}
      <span className="mt-0.5 h-[3px] w-5 rounded-sm" style={{ backgroundColor: color }} />
    </>
  );
  const icon = 'h-[18px] w-[18px]';
  const lineSample = (style: DrawingStyle['lineStyle'], width: number) => (
    <span
      className="block w-5"
      style={{ borderTopStyle: style, borderTopWidth: width, borderTopColor: 'currentColor' }}
    />
  );

  const menuBody = () => {
    if (menu === 'templates') {
      return (
        <div className="max-h-[48dvh] w-60 overflow-y-auto py-1">
          <button type="button" onClick={startSaving} className="block w-full px-4 py-2.5 text-left">
            Save Drawing Template As…
          </button>
          <button type="button" onClick={applyDefault} className="block w-full px-4 py-2.5 text-left">
            Apply Default Drawing Template
          </button>
          {myTemplates.length > 0 && (
            <div className="my-1 border-t border-line" />
          )}
          {myTemplates.map((t) => (
            <div key={t.id} className="flex items-center">
              <button
                type="button"
                onClick={() => applyTemplate(t)}
                className="min-w-0 flex-1 truncate px-4 py-2.5 text-left"
              >
                {t.name}
              </button>
              <button
                type="button"
                aria-label={`Delete template ${t.name}`}
                onClick={() => onDeleteTemplate(t.id)}
                className="p-2.5 text-ink-3"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      );
    }
    if (menu === 'width' || menu === 'style' || menu === 'size') {
      const options: (number | DrawingStyle['lineStyle'])[] =
        menu === 'width' ? spec.widths : menu === 'size' ? TEXT_SIZES : LINE_STYLES;
      return (
        <div className="max-h-[48dvh] w-32 overflow-y-auto py-1">
          {options.map((option) => {
            const selected =
              menu === 'width'
                ? drawing.style.lineWidth === option
                : menu === 'size'
                ? (drawing.style.fontSize ?? 12) === option
                : drawing.style.lineStyle === option;
            return (
              <button
                key={option}
                type="button"
                onClick={() => {
                  setStyle(
                    typeof option !== 'number'
                      ? { lineStyle: option }
                      : menu === 'size'
                      ? { fontSize: option }
                      : { lineWidth: option }
                  );
                  setMenu(null);
                }}
                className={`flex w-full items-center gap-3 px-4 py-2.5 capitalize ${
                  selected ? 'bg-accent text-white' : ''
                }`}
              >
                {menu === 'width' && lineSample('solid', Math.min(option as number, 12))}
                {typeof option !== 'number' && lineSample(option, 2)}
                {typeof option === 'number' ? `${option}px` : option}
              </button>
            );
          })}
        </div>
      );
    }
    if (menu === 'emoji') {
      return (
        <div className="grid w-56 grid-cols-4 gap-1 p-2">
          {EMOJI_CHOICES.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`Use ${emoji}`}
              onClick={() => {
                onChange({ ...drawing, emoji, text: emoji });
                setMenu(null);
              }}
              className={`h-11 rounded-md text-[22px] ${
                (drawing.emoji ?? drawing.text) === emoji ? 'bg-fill' : ''
              }`}
            >
              {emoji}
            </button>
          ))}
        </div>
      );
    }
    return colorPanel();
  };

  /* ------------------------------------------------------- bottom sheet */

  const row = (
    label: string,
    onClick: () => void,
    leading?: React.ReactNode,
    submenu = false
  ) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-4 px-5 py-3 text-left active:bg-fill"
    >
      <span className="flex w-6 justify-center">{leading}</span>
      <span className="flex-1">{label}</span>
      {submenu && <ChevronRight className="h-4 w-4 text-ink-3" />}
    </button>
  );
  const divider = <div className="my-1 border-t border-line" />;
  const sheetIcon = 'h-5 w-5';

  const sheetBody = () => {
    const back = (title: string) => (
      <>
        {row(title, () => setSheet('root'), <ChevronLeft className={sheetIcon} />)}
        {divider}
      </>
    );
    if (sheet === 'template') {
      return (
        <>
          {back('Template')}
          {row('Save Drawing Template As…', startSaving)}
          {row('Apply Default Drawing Template', applyDefault)}
          {myTemplates.map((t) => row(t.name, () => applyTemplate(t)))}
        </>
      );
    }
    if (sheet === 'order') {
      return (
        <>
          {back('Visual order')}
          {row('Bring to front', () => reorder('front'))}
          {row('Send to back', () => reorder('back'))}
          {row('Bring forward', () => reorder('forward'))}
          {row('Send backward', () => reorder('backward'))}
        </>
      );
    }
    if (sheet === 'visibility') {
      return (
        <>
          {back('Visibility on intervals')}
          {row('All intervals', () => setVisibility('all'))}
          {row('Only this interval', () => setVisibility([timeframe]))}
          {row('Minutes and seconds', () => setVisibility(MINUTES))}
          {row('Hours', () => setVisibility(HOURS))}
          {row('Days and above', () => setVisibility(DAYS))}
        </>
      );
    }
    return (
      <>
        {row(
          `Add alert on ${name}…`,
          () => {
            onAddAlert(alertPrice(drawing, lastBar));
            setSheet(null);
          },
          <AlarmClockPlus className={sheetIcon} />
        )}
        {divider}
        {row('Template', () => setSheet('template'), undefined, true)}
        {row('Visual order', () => setSheet('order'), <Layers className={sheetIcon} />, true)}
        {row('Visibility on intervals', () => setSheet('visibility'), undefined, true)}
        {onOpenObjectTree &&
          row(
            'Object tree…',
            () => {
              setSheet(null);
              onOpenObjectTree();
            },
            <ListTree className={sheetIcon} />
          )}
        {divider}
        {row('Clone', clone, <Copy className={sheetIcon} />)}
        {divider}
        {row(
          drawing.locked ? 'Unlock' : 'Lock',
          () => {
            onChange({ ...drawing, locked: !drawing.locked });
            setSheet(null);
          },
          drawing.locked ? <Unlock className={sheetIcon} /> : <Lock className={sheetIcon} />
        )}
        {row(
          'Hide',
          () => {
            onChange({ ...drawing, visible: false });
            onDeselect();
          },
          <EyeOff className={sheetIcon} />
        )}
        {row('Remove', () => onRemove(drawing.id), <Trash2 className={sheetIcon} />)}
        {divider}
        {row(
          'Settings…',
          () => {
            setSettings({});
            setSheet(null);
          },
          <Settings className={sheetIcon} />
        )}
      </>
    );
  };

  return (
    <>
      {menu && <div className="absolute inset-0 z-20" onPointerDown={() => setMenu(null)} />}

      <div
        ref={barRef}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute left-1/2 top-[calc(var(--chrome-top,0px)+8px)] z-30 flex max-w-[calc(100%-12px)] flex-col items-center text-[12.5px] text-ink"
        style={{ transform: `translate(calc(-50% + ${offset.x}px), ${offset.y}px)` }}
      >
        <div className="no-scrollbar flex max-w-full items-center gap-0.5 overflow-x-auto whitespace-nowrap rounded-lg border border-line/80 bg-elevated/95 py-0.5 pr-0.5 shadow-md backdrop-blur-xs">
          <div
            aria-label="Move toolbar"
            className="flex h-9 w-5 cursor-grab touch-none items-center justify-center text-ink-3"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              dragRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
            }}
            onPointerMove={(e) => {
              const start = dragRef.current;
              const pane = barRef.current?.offsetParent as HTMLElement | null;
              if (!start || !pane || !barRef.current) return;
              const maxX = Math.max(0, (pane.clientWidth - barRef.current.offsetWidth) / 2);
              toolbarOffset = {
                x: Math.max(-maxX, Math.min(maxX, start.ox + e.clientX - start.x)),
                y: Math.max(0, Math.min(pane.clientHeight - 60, start.oy + e.clientY - start.y)),
              };
              setOffset(toolbarOffset);
            }}
            onPointerUp={() => (dragRef.current = null)}
            onPointerCancel={() => (dragRef.current = null)}
          >
            <GripVertical className="h-4 w-4" />
          </div>

          {button('Templates', 'templates', <LayoutGrid className={icon} />)}
          {spec.line &&
            button(
              `${spec.line} colour`,
              'line',
              swatched(<Pencil className="h-4 w-4" />, drawing.style.color)
            )}
          {spec.fill &&
            !spec.levels &&
            button(
              'Fill colour',
              'fill',
              swatched(
                <PaintBucket className="h-4 w-4" />,
                drawing.style.fillColor || drawing.style.color
              )
            )}
          {spec.text &&
            button('Text', 'text', swatched(<Type className="h-4 w-4" />, textColor))}
          {spec.zones &&
            button(
              'Profit colour',
              'profit',
              swatched(
                <PaintBucket className="h-4 w-4" />,
                drawing.style.profitColor || POSITION_PROFIT_COLOR
              )
            )}
          {spec.zones &&
            button(
              'Stop colour',
              'stop',
              swatched(
                <PaintBucket className="h-4 w-4" />,
                drawing.style.stopColor || POSITION_STOP_COLOR
              )
            )}
          {spec.upDown &&
            button(
              'Rising colour',
              'up',
              swatched(<PaintBucket className="h-4 w-4" />, drawing.style.upColor || UP_COLOR)
            )}
          {spec.upDown &&
            button(
              'Falling colour',
              'down',
              swatched(<PaintBucket className="h-4 w-4" />, drawing.style.downColor || DOWN_COLOR)
            )}
          {spec.emoji && button('Emoji', 'emoji', <Smile className={icon} />)}
          {(spec.emoji || spec.table || spec.text === 'note') &&
            button('Size', 'size', <span>{drawing.style.fontSize ?? 12}</span>)}
          {spec.levels &&
            button('Levels', undefined, <Rows3 className={icon} />, () => {
              setMenu(null);
              setSettings({ tab: 'style' });
            })}
          {spec.mirror &&
            button(
              'Flip upside down',
              undefined,
              <FlipVertical2 className={icon} />,
              () => onChange({ ...drawing, barsPatternFlip: !drawing.barsPatternFlip }),
              !!drawing.barsPatternFlip
            )}
          {spec.mirror &&
            button(
              'Mirror left to right',
              undefined,
              <FlipHorizontal2 className={icon} />,
              () => onChange({ ...drawing, barsPatternMirror: !drawing.barsPatternMirror }),
              !!drawing.barsPatternMirror
            )}
          {spec.widths.length > 0 &&
            button('Line width', 'width', <span>{drawing.style.lineWidth}px</span>)}
          {spec.lineStyle &&
            button('Line style', 'style', lineSample(drawing.style.lineStyle, 2))}
          {spec.straighten &&
            button(
              drawing.type === 'rect' ? 'Make square' : 'Straighten line',
              undefined,
              <AngleIcon className={icon} />,
              () => {
                setMenu(null);
                // Remember the choice for new drawings of this tool until it is tapped off.
                setStraightenOn(drawing.type, !drawing.angleLock);
                onChange(
                  drawing.angleLock
                    ? { ...drawing, angleLock: false }
                    : { ...onStraighten(drawing), angleLock: true }
                );
              },
              !!drawing.angleLock
            )}
          {button('Duplicate (Ctrl+D)', undefined, <Copy className={icon} />, clone)}
          {button(
            drawing.locked ? 'Unlock' : 'Lock',
            undefined,
            drawing.locked ? <Unlock className={icon} /> : <Lock className={icon} />,
            () => onChange({ ...drawing, locked: !drawing.locked }),
            !!drawing.locked
          )}
          {button('Settings', undefined, <Settings className={icon} />, () => {
            setMenu(null);
            setSettings({});
          })}
          {button('Remove (Del)', undefined, <Trash2 className={icon} />, () => onRemove(drawing.id))}
          {button('More', undefined, <MoreHorizontal className={icon} />, () => {
            setMenu(null);
            setSheet('root');
          })}
        </div>

        {menu && (
          <div className="mt-1 overflow-hidden rounded-lg border border-line bg-elevated shadow-xl">
            {menuBody()}
          </div>
        )}
      </div>

      {sheet &&
        createPortal(
          <div className="ui-scrim fixed inset-0 z-[80] flex items-end justify-center" onClick={() => setSheet(null)}>
            <div
              onClick={(e) => e.stopPropagation()}
              className="sheet-up max-h-[75dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-surface pb-[max(0.75rem,env(safe-area-inset-bottom))] text-[14px] text-ink shadow-float"
            >
              <div className="mx-auto my-2.5 h-[5px] w-9 rounded-full bg-fill-strong" />
              {sheetBody()}
            </div>
          </div>,
          document.body
        )}

      {settings && (
        <DrawingSettingsDialog
          key={drawing.id}
          drawing={drawing}
          title={name}
          precision={precision}
          timeframe={timeframe}
          timezone={timezone}
          templates={templates}
          initialTab={settings.tab}
          onPreview={onPreview}
          onClose={() => setSettings(null)}
          onSave={(next) => {
            onChange(next);
            setSettings(null);
          }}
          onSaveTemplate={onSaveTemplate}
          onDeleteTemplate={onDeleteTemplate}
        />
      )}

      {templateName !== null && (
        <TemplateNameDialog
          initial={templateName}
          onClose={() => setTemplateName(null)}
          onSave={confirmSave}
        />
      )}
    </>
  );
};

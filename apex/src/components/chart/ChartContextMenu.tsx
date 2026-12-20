import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlarmClockPlus,
  ArrowDownToLine,
  ArrowUpToLine,
  Clipboard,
  Copy,
  Eye,
  EyeOff,
  FolderPlus,
  FolderMinus,
  Layers,
  Lock,
  Minus,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import type { AnchorPoint, DrawingObject } from '../../types/trading';
import { formatPrice } from '../../utils/format';
import { toolName, toolSpec } from './drawingCapabilities';
import { getDrawingDisplayName } from '../../utils/drawingOps';

export interface ChartContextMenuState {
  clientX: number;
  clientY: number;
  isTouch: boolean;
  rawPoint: AnchorPoint | null;
  hitDrawingId: string | null;
}

interface MenuItem {
  id: string;
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onRun: () => void;
}

interface ChartContextMenuProps {
  menu: ChartContextMenuState;
  precision: number;
  drawings: DrawingObject[];
  selectedDrawingIds: string[];
  hasClipboard: boolean;
  clipboardCount: number;
  drawingsLocked: boolean;
  drawingsHidden: boolean;
  onClose: () => void;
  onOpenSettings: (drawingId: string, tab?: 'style' | 'text') => void;
  onCopy: (ids: string[]) => void;
  onPaste: (targetPoint?: AnchorPoint) => void;
  onDuplicate: (ids: string[]) => void;
  onGroup: (ids: string[]) => void;
  onUngroup: (ids: string[]) => void;
  onToggleLockSelected: (ids: string[], lock: boolean) => void;
  onHideSelected: (ids: string[]) => void;
  onBringToFront: (ids: string[]) => void;
  onSendToBack: (ids: string[]) => void;
  onAddAlertOnDrawing: (drawing: DrawingObject) => void;
  onRemoveSelected: (ids: string[]) => void;
  onAddAlertAtPrice: (price: number) => void;
  onAddHLineAtPrice: (price: number) => void;
  onCopyPrice: (priceText: string) => void;
  onResetView: () => void;
  onToggleLockAll: () => void;
  onToggleHideAll: () => void;
  onOpenObjectTree: () => void;
  onOpenChartSettings: () => void;
}

export const ChartContextMenu: React.FC<ChartContextMenuProps> = ({
  menu,
  precision,
  drawings,
  selectedDrawingIds,
  hasClipboard,
  clipboardCount,
  drawingsLocked,
  drawingsHidden,
  onClose,
  onOpenSettings,
  onCopy,
  onPaste,
  onDuplicate,
  onGroup,
  onUngroup,
  onToggleLockSelected,
  onHideSelected,
  onBringToFront,
  onSendToBack,
  onAddAlertOnDrawing,
  onRemoveSelected,
  onAddAlertAtPrice,
  onAddHLineAtPrice,
  onCopyPrice,
  onResetView,
  onToggleLockAll,
  onToggleHideAll,
  onOpenObjectTree,
  onOpenChartSettings,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [focusIdx, setFocusIdx] = useState(0);

  const targetIds = useMemo(() => {
    if (!menu.hitDrawingId) return [];
    if (selectedDrawingIds.includes(menu.hitDrawingId)) {
      return selectedDrawingIds.filter((id) => drawings.some((d) => d.id === id));
    }
    return [menu.hitDrawingId];
  }, [menu.hitDrawingId, selectedDrawingIds, drawings]);

  const targetDrawings = useMemo(
    () => drawings.filter((d) => targetIds.includes(d.id)),
    [drawings, targetIds]
  );

  const single = targetDrawings.length === 1 ? targetDrawings[0] : null;
  const anyUnlocked = targetDrawings.some((d) => !d.locked);
  const anyGrouped = targetDrawings.some((d) => Boolean(d.groupId));
  const unlockedCount = targetDrawings.filter((d) => !d.locked).length;
  const formattedPrice = menu.rawPoint ? formatPrice(menu.rawPoint.price, precision) : null;

  const ic = 'w-4 h-4 shrink-0';

  const sections = useMemo(() => {
    const groups: MenuItem[][] = [];

    if (targetDrawings.length > 0) {
      const drawingItems: MenuItem[] = [];
      if (single) {
        const spec = toolSpec(single.type);
        drawingItems.push({
          id: 'settings',
          label: 'Settings…',
          icon: <SlidersHorizontal className={ic} />,
          onRun: () => onOpenSettings(single.id, 'style'),
        });
        if (spec.text === 'shape' || spec.text === 'note') {
          drawingItems.push({
            id: 'edit-text',
            label: single.text ? 'Edit Text…' : 'Add Text…',
            icon: <Type className={ic} />,
            onRun: () => onOpenSettings(single.id, 'text'),
          });
        }
      }

      drawingItems.push({
        id: 'copy',
        label: targetDrawings.length > 1 ? `Copy Selected (${targetDrawings.length})` : 'Copy',
        shortcut: 'Ctrl+C',
        icon: <Copy className={ic} />,
        onRun: () => onCopy(targetIds),
      });

      drawingItems.push({
        id: 'duplicate',
        label: targetDrawings.length > 1 ? `Duplicate Selected (${targetDrawings.length})` : 'Duplicate',
        shortcut: 'Ctrl+D',
        icon: <Layers className={ic} />,
        onRun: () => onDuplicate(targetIds),
      });

      if (anyGrouped) {
        drawingItems.push({
          id: 'ungroup',
          label: targetDrawings.length > 1 ? 'Ungroup Selection' : 'Remove from Group',
          icon: <FolderMinus className={ic} />,
          onRun: () => onUngroup(targetIds),
        });
      }
      if (!anyGrouped || targetDrawings.length > 1) {
        drawingItems.push({
          id: 'group',
          label: targetDrawings.length > 1 ? 'Group Selection' : 'Group…',
          icon: <FolderPlus className={ic} />,
          onRun: () => onGroup(targetIds),
        });
      }

      drawingItems.push({
        id: 'lock',
        label: anyUnlocked
          ? targetDrawings.length > 1
            ? 'Lock Selected'
            : 'Lock'
          : targetDrawings.length > 1
          ? 'Unlock Selected'
          : 'Unlock',
        icon: anyUnlocked ? <Lock className={ic} /> : <Unlock className={ic} />,
        onRun: () => onToggleLockSelected(targetIds, anyUnlocked),
      });

      drawingItems.push({
        id: 'hide',
        label: targetDrawings.length > 1 ? 'Hide Selected' : 'Hide',
        icon: <EyeOff className={ic} />,
        onRun: () => onHideSelected(targetIds),
      });

      drawingItems.push({
        id: 'front',
        label: 'Bring to Front',
        icon: <ArrowUpToLine className={ic} />,
        onRun: () => onBringToFront(targetIds),
      });

      drawingItems.push({
        id: 'back',
        label: 'Send to Back',
        icon: <ArrowDownToLine className={ic} />,
        onRun: () => onSendToBack(targetIds),
      });

      if (single) {
        drawingItems.push({
          id: 'alert-drawing',
          label: `Add Alert on ${toolName(single.type)}…`,
          icon: <AlarmClockPlus className={ic} />,
          onRun: () => onAddAlertOnDrawing(single),
        });
      }

      drawingItems.push({
        id: 'remove',
        label:
          targetDrawings.length > 1
            ? `Remove Selected (${unlockedCount})`
            : single?.locked
            ? 'Remove (Locked)'
            : 'Remove',
        shortcut: 'Del',
        icon: <Trash2 className={ic} />,
        danger: true,
        disabled: unlockedCount === 0,
        onRun: () => onRemoveSelected(targetIds),
      });

      groups.push(drawingItems);
    }

    const chartItems: MenuItem[] = [];
    if (hasClipboard) {
      chartItems.push({
        id: 'paste',
        label: clipboardCount > 1 ? `Paste (${clipboardCount} drawings)` : 'Paste',
        shortcut: 'Ctrl+V',
        icon: <Clipboard className={ic} />,
        onRun: () => onPaste(menu.rawPoint ?? undefined),
      });
    }

    if (menu.rawPoint && formattedPrice) {
      const priceVal = menu.rawPoint.price;
      chartItems.push({
        id: 'alert-price',
        label: `Add Alert at ${formattedPrice}…`,
        icon: <AlarmClockPlus className={ic} />,
        onRun: () => onAddAlertAtPrice(priceVal),
      });
      chartItems.push({
        id: 'hline-price',
        label: `Horizontal Line at ${formattedPrice}`,
        icon: <Minus className={ic} />,
        onRun: () => onAddHLineAtPrice(priceVal),
      });
      chartItems.push({
        id: 'copy-price',
        label: `Copy Price (${formattedPrice})`,
        icon: <Copy className={ic} />,
        onRun: () => onCopyPrice(formattedPrice),
      });
    }

    chartItems.push({
      id: 'reset-view',
      label: 'Reset Chart View',
      icon: <RotateCcw className={ic} />,
      onRun: onResetView,
    });
    chartItems.push({
      id: 'toggle-hide-all',
      label: drawingsHidden ? 'Show All Drawings' : 'Hide All Drawings',
      icon: drawingsHidden ? <Eye className={ic} /> : <EyeOff className={ic} />,
      onRun: onToggleHideAll,
    });
    chartItems.push({
      id: 'toggle-lock-all',
      label: drawingsLocked ? 'Unlock All Drawings' : 'Lock All Drawings',
      icon: drawingsLocked ? <Unlock className={ic} /> : <Lock className={ic} />,
      onRun: onToggleLockAll,
    });
    chartItems.push({
      id: 'object-tree',
      label: 'Object Tree…',
      icon: <Layers className={ic} />,
      onRun: onOpenObjectTree,
    });
    chartItems.push({
      id: 'chart-settings',
      label: 'Chart Settings…',
      icon: <Settings className={ic} />,
      onRun: onOpenChartSettings,
    });

    groups.push(chartItems);
    return groups;
  }, [
    targetDrawings,
    single,
    targetIds,
    anyGrouped,
    anyUnlocked,
    unlockedCount,
    hasClipboard,
    clipboardCount,
    menu.rawPoint,
    formattedPrice,
    drawingsHidden,
    drawingsLocked,
    onOpenSettings,
    onCopy,
    onDuplicate,
    onUngroup,
    onGroup,
    onToggleLockSelected,
    onHideSelected,
    onBringToFront,
    onSendToBack,
    onAddAlertOnDrawing,
    onRemoveSelected,
    onPaste,
    onAddAlertAtPrice,
    onAddHLineAtPrice,
    onCopyPrice,
    onResetView,
    onToggleHideAll,
    onToggleLockAll,
    onOpenObjectTree,
    onOpenChartSettings,
  ]);

  const flatItems = useMemo(() => sections.flat().filter((it) => !it.disabled), [sections]);

  useEffect(() => {
    setFocusIdx(0);
    menuRef.current?.focus({ preventScroll: true });
  }, [menu.clientX, menu.clientY, menu.hitDrawingId]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setFocusIdx((i) => (flatItems.length ? (i + 1) % flatItems.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setFocusIdx((i) => (flatItems.length ? (i - 1 + flatItems.length) % flatItems.length : 0));
      } else if (e.key === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        setFocusIdx(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        setFocusIdx(Math.max(0, flatItems.length - 1));
      } else if (e.key === 'Enter' && flatItems[focusIdx]) {
        e.preventDefault();
        e.stopPropagation();
        flatItems[focusIdx].onRun();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [flatItems, focusIdx]);

  const coords = useMemo(() => {
    if (typeof window === 'undefined') return { left: menu.clientX, top: menu.clientY };
    const menuW = 264;
    const estH = Math.min(window.innerHeight - 24, sections.flat().length * 36 + 32);
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, menu.clientX));
    const top = Math.max(8, Math.min(window.innerHeight - estH - 8, menu.clientY));
    return { left, top };
  }, [menu.clientX, menu.clientY, sections]);

  const headerTitle = single
    ? getDrawingDisplayName(single)
    : targetDrawings.length > 1
    ? `${targetDrawings.length} drawings selected`
    : formattedPrice
    ? `Chart · ${formattedPrice}`
    : 'Chart Actions';

  return createPortal(
    <div
      data-chart-ui
      className="fixed inset-0 z-[95]"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {/* Mobile Bottom Sheet (<600px or touch long-press) */}
      <div
        className={`${
          menu.isTouch ? 'flex' : 'flex min-[600px]:hidden'
        } fixed inset-0 items-end justify-center bg-black/35 backdrop-blur-[2px]`}
      >
        <div
          data-testid="chart-context-menu-mobile"
          onClick={(e) => e.stopPropagation()}
          role="menu"
          aria-label={headerTitle}
          className="sheet-up max-h-[78dvh] w-full max-w-md overflow-y-auto rounded-t-[26px] border-t border-line bg-surface pb-[max(0.85rem,env(safe-area-inset-bottom))] text-ink shadow-float"
        >
          <div className="mx-auto my-2.5 h-[5px] w-10 rounded-full bg-fill-strong" />
          <div className="px-5 pb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-2">
            {headerTitle}
          </div>
          {sections.map((grp, gIdx) => (
            <React.Fragment key={gIdx}>
              {gIdx > 0 && <div className="my-1.5 border-t border-line" />}
              <div className="px-2">
                {grp.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => {
                      if (item.disabled) return;
                      item.onRun();
                      onClose();
                    }}
                    className={`flex min-h-[46px] w-full items-center gap-3.5 rounded-xl px-3.5 py-2.5 text-left text-[15px] transition-colors active:bg-fill ${
                      item.danger ? 'text-[#F23645]' : 'text-ink'
                    } ${item.disabled ? 'opacity-40 pointer-events-none' : ''}`}
                  >
                    <span className={item.danger ? 'text-[#F23645]' : 'text-ink-2'}>{item.icon}</span>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.shortcut && (
                      <span className="font-mono-tabular text-[11px] text-ink-3">{item.shortcut}</span>
                    )}
                  </button>
                ))}
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Desktop Context Menu (>=600px mouse right-click) */}
      {!menu.isTouch && (
        <div
          ref={menuRef}
          data-testid="chart-context-menu"
          tabIndex={-1}
          role="menu"
          aria-label={headerTitle}
          onClick={(e) => e.stopPropagation()}
          style={{ left: coords.left, top: coords.top }}
          className="hidden min-[600px]:flex fixed w-[264px] max-h-[calc(100vh-16px)] flex-col overflow-y-auto rounded-xl border border-line bg-elevated py-1.5 text-[12.5px] text-ink shadow-float outline-none"
        >
          <div className="px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-2 border-b border-line/70 mb-1 truncate">
            {headerTitle}
          </div>
          {sections.map((grp, gIdx) => (
            <React.Fragment key={gIdx}>
              {gIdx > 0 && <div className="my-1 border-t border-line/80" />}
              {grp.map((item) => {
                const activeIdx = flatItems.findIndex((f) => f.id === item.id);
                const isFocused = activeIdx !== -1 && activeIdx === focusIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onMouseEnter={() => {
                      if (activeIdx !== -1) setFocusIdx(activeIdx);
                    }}
                    onClick={() => {
                      if (item.disabled) return;
                      item.onRun();
                      onClose();
                    }}
                    className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition-colors ${
                      isFocused ? 'bg-fill' : ''
                    } ${item.danger ? 'text-[#F23645] hover:bg-[#F23645]/10' : 'text-ink hover:bg-fill'} ${
                      item.disabled ? 'opacity-40 cursor-not-allowed' : ''
                    }`}
                  >
                    <span className={item.danger ? 'text-[#F23645]' : 'text-ink-2'}>{item.icon}</span>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.shortcut && (
                      <span className="font-mono-tabular text-[10px] text-ink-3">{item.shortcut}</span>
                    )}
                  </button>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      )}
    </div>,
    document.body
  );
};

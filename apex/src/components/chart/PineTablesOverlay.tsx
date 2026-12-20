import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Table2 } from 'lucide-react';
import type { PineTable } from '../../types/trading';

interface PineTablesOverlayProps {
  tables: PineTable[];
  isDark: boolean;
  /** True on phone/narrow chart panes (<600px); tables start collapsed to keep candles clear. */
  isCompact: boolean;
  /** Offset from right edge so the table never covers the price axis. */
  rightOffsetPx?: number;
}

const FONT_SIZE_CLS: Record<string, string> = {
  tiny: 'text-[9px] leading-tight',
  small: 'text-[10.5px] leading-tight',
  normal: 'text-[11px] leading-snug',
  large: 'text-[12.5px] leading-snug',
  huge: 'text-[14px] leading-snug',
};

const ALIGN_CLS: Record<string, string> = {
  left: 'text-left',
  right: 'text-right',
  center: 'text-center',
};

/**
 * Renders Pine strategy/indicator HUD tables above the chart canvas and safely below
 * the floating chrome toolbar (`--chrome-top`), replacing the clipped corner render.
 * Zero impact on protected chart renderer (`LightweightChartCanvas.tsx` / `lwc/*`).
 */
export const PineTablesOverlay: React.FC<PineTablesOverlayProps> = ({
  tables,
  isDark,
  isCompact,
  rightOffsetPx = 68,
}) => {
  const [expanded, setExpanded] = useState(!isCompact);

  useEffect(() => {
    setExpanded(!isCompact);
  }, [isCompact]);

  if (!tables.length) return null;

  const surfaceCls = isDark
    ? 'bg-[#18181C]/90 border-white/12 text-slate-200 shadow-lg'
    : 'bg-white/92 border-slate-900/12 text-slate-800 shadow-sm';

  const pillCls = isDark
    ? 'bg-[#18181C]/88 border-white/15 text-slate-200 hover:bg-[#232329]'
    : 'bg-white/92 border-slate-900/15 text-slate-700 hover:bg-slate-50';

  const topTables = tables.filter((t) => !(t.position ?? '').startsWith('bottom'));
  const bottomTables = tables.filter((t) => (t.position ?? '').startsWith('bottom'));

  const renderTableCard = (t: PineTable, idx: number) => (
    <div
      key={`${t.position}-${idx}`}
      className={`pointer-events-auto overflow-hidden rounded-lg border backdrop-blur-sm ${surfaceCls}`}
    >
      <table className="border-collapse font-mono-tabular">
        <tbody>
          {t.cells.map((row, rIdx) => {
            if (!row || row.every((c) => !c || !c.text)) return null;
            return (
              <tr key={rIdx}>
                {row.map((cell, cIdx) => {
                  if (!cell) return <td key={cIdx} className="px-1.5 py-0.5" />;
                  const borderCls =
                    (t.borderWidth ?? 0) > 0
                      ? isDark
                        ? 'border border-white/10'
                        : 'border border-slate-900/8'
                      : '';
                  return (
                    <td
                      key={cIdx}
                      style={{
                        backgroundColor: cell.bgColor,
                        color: cell.textColor,
                      }}
                      className={`whitespace-nowrap px-2 py-1 ${FONT_SIZE_CLS[cell.size ?? 'small'] ?? FONT_SIZE_CLS.small} ${ALIGN_CLS[cell.halign ?? 'center'] ?? 'text-center'} ${rIdx === 0 ? 'font-semibold' : 'font-medium'} ${borderCls}`}
                    >
                      {cell.text ?? ''}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      {topTables.length > 0 && (
        <div
          style={{ right: `${rightOffsetPx}px` }}
          data-testid="pine-tables-top"
          className={`pointer-events-none absolute z-20 flex max-w-[calc(100%-84px)] flex-col items-end gap-1.5 ${
            isCompact ? 'top-[calc(var(--chrome-top,0px)+38px)]' : 'top-[calc(var(--chrome-top,0px)+8px)]'
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((v) => !v);
            }}
            data-testid="pine-table-toggle"
            className={`pointer-events-auto inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-semibold backdrop-blur-sm transition-colors ${pillCls}`}
            title={expanded ? 'Collapse indicator table' : 'Expand indicator table'}
          >
            <Table2 className="h-3 w-3 opacity-80" />
            <span>{expanded ? 'Hide table' : `Table (${topTables.length})`}</span>
            {expanded ? <ChevronUp className="h-3 w-3 opacity-70" /> : <ChevronDown className="h-3 w-3 opacity-70" />}
          </button>

          {expanded && (
            <div className="pointer-events-auto flex max-h-[42vh] max-w-full flex-col items-end gap-1.5 overflow-auto no-scrollbar">
              {topTables.map(renderTableCard)}
            </div>
          )}
        </div>
      )}

      {bottomTables.length > 0 && expanded && (
        <div
          style={{ right: `${rightOffsetPx}px` }}
          data-testid="pine-tables-bottom"
          className="pointer-events-none absolute bottom-10 z-20 flex max-w-[calc(100%-84px)] flex-col items-end gap-1.5"
        >
          {bottomTables.map(renderTableCard)}
        </div>
      )}
    </>
  );
};

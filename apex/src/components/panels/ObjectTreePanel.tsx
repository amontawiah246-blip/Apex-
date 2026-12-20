import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Folder,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  Layers,
  Lock,
  Search,
  Settings2,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { ChartSlotConfig, DrawingGroup, DrawingObject } from '../../types/trading';
import { ToolIcon } from '../icons/ToolIcon';
import {
  assignDrawingsToGroup,
  bringZOrder,
  cloneDrawingsBatch,
  createDrawingGroup,
  drawingGroupState,
  filterObjectTree,
  getDrawingDisplayName,
  removeDrawingsWithGroupCleanup,
  reorderDrawingsByZ,
  ungroupDrawings,
} from '../../utils/drawingOps';

interface ObjectTreePanelProps {
  slot: ChartSlotConfig;
  selectedDrawingIds: string[];
  onSelectDrawingIds: (ids: string[]) => void;
  onUpdateSlot: (patch: Partial<ChartSlotConfig>) => void;
  onCommitDrawings: (drawings: DrawingObject[], groups?: DrawingGroup[]) => void;
  onOpenDrawingSettings?: (drawingId: string) => void;
}

export const ObjectTreePanel: React.FC<ObjectTreePanelProps> = ({
  slot,
  selectedDrawingIds,
  onSelectDrawingIds,
  onUpdateSlot,
  onCommitDrawings,
  onOpenDrawingSettings,
}) => {
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingKind, setEditingKind] = useState<'drawing' | 'group' | null>(null);
  const [draftName, setDraftName] = useState('');
  const [dragDrawingId, setDragDrawingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ kind: 'drawing' | 'group' | 'root'; id: string; pos?: 'above' | 'below' } | null>(null);
  const lastClickedIdRef = useRef<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const groups = slot.drawingGroups ?? [];

  // Visual top-to-bottom order matches highest z to lowest z.
  const orderedDrawings = useMemo(
    () => [...slot.drawings].sort((a, b) => (b.z ?? 0) - (a.z ?? 0)),
    [slot.drawings]
  );

  const { drawings: filteredDrawings, groups: filteredGroups } = useMemo(
    () => filterObjectTree(orderedDrawings, groups, query),
    [orderedDrawings, groups, query]
  );

  const ungroupedDrawings = useMemo(() => {
    const validGroupIds = new Set(groups.map((g) => g.id));
    return filteredDrawings.filter((d) => !d.groupId || !validGroupIds.has(d.groupId));
  }, [filteredDrawings, groups]);

  const flatVisibleIds = useMemo(() => {
    const out: string[] = [];
    for (const g of filteredGroups) {
      if (!g.collapsed || query.trim()) {
        for (const d of filteredDrawings) {
          if (d.groupId === g.id) out.push(d.id);
        }
      }
    }
    for (const d of ungroupedDrawings) out.push(d.id);
    return out;
  }, [filteredGroups, filteredDrawings, ungroupedDrawings, query]);

  // Bidirectional chart -> Object Tree auto-scroll to active selected item
  useEffect(() => {
    if (selectedDrawingIds.length === 0) return;
    const primary = selectedDrawingIds[selectedDrawingIds.length - 1];
    const el = rowRefs.current[primary];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [selectedDrawingIds]);

  const handleRowClick = (e: React.MouseEvent, id: string) => {
    if (editingId === id) return;
    if (e.shiftKey && lastClickedIdRef.current) {
      const a = flatVisibleIds.indexOf(lastClickedIdRef.current);
      const b = flatVisibleIds.indexOf(id);
      if (a !== -1 && b !== -1) {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        onSelectDrawingIds(flatVisibleIds.slice(lo, hi + 1));
        return;
      }
    }
    if (e.metaKey || e.ctrlKey) {
      const exists = selectedDrawingIds.includes(id);
      onSelectDrawingIds(
        exists ? selectedDrawingIds.filter((x) => x !== id) : [...selectedDrawingIds, id]
      );
      lastClickedIdRef.current = id;
      return;
    }
    lastClickedIdRef.current = id;
    onSelectDrawingIds([id]);
  };

  const startRename = (kind: 'drawing' | 'group', id: string, initial: string) => {
    setEditingKind(kind);
    setEditingId(id);
    setDraftName(initial);
  };

  const commitRename = () => {
    if (!editingId || !editingKind) return;
    const trimmed = draftName.trim();
    if (editingKind === 'drawing') {
      onCommitDrawings(
        slot.drawings.map((d) => (d.id === editingId ? { ...d, name: trimmed || undefined } : d)),
        groups
      );
    } else {
      if (trimmed) {
        onCommitDrawings(
          slot.drawings,
          groups.map((g) => (g.id === editingId ? { ...g, name: trimmed } : g))
        );
      }
    }
    setEditingId(null);
    setEditingKind(null);
    setDraftName('');
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditingKind(null);
    setDraftName('');
  };

  const handleCreateGroupFromSelection = () => {
    const targetIds = selectedDrawingIds.filter((id) => slot.drawings.some((d) => d.id === id));
    if (targetIds.length === 0) return;
    const res = createDrawingGroup(slot.drawings, groups, targetIds);
    onCommitDrawings(res.drawings, res.groups);
  };

  const handleUngroupSelected = () => {
    if (selectedDrawingIds.length === 0) return;
    const res = ungroupDrawings(slot.drawings, groups, selectedDrawingIds);
    onCommitDrawings(res.drawings, res.groups);
  };

  const handleBatchDelete = () => {
    if (selectedDrawingIds.length === 0) return;
    const res = removeDrawingsWithGroupCleanup(slot.drawings, groups, selectedDrawingIds);
    onCommitDrawings(res.drawings, res.groups);
    const removedSet = new Set(res.removedIds);
    onSelectDrawingIds(selectedDrawingIds.filter((id) => !removedSet.has(id)));
  };

  const handleBatchDuplicate = () => {
    const sources = slot.drawings.filter((d) => selectedDrawingIds.includes(d.id));
    if (sources.length === 0) return;
    const lastPrice = sources[0].points[0]?.price ?? 0;
    const dp = -Math.max(Math.abs(lastPrice) * 0.002, 1e-4);
    const clones = cloneDrawingsBatch(sources, slot.drawings, { dt: 0, dp });
    onCommitDrawings([...slot.drawings, ...clones], groups);
    onSelectDrawingIds(clones.map((c) => c.id));
  };

  const handleBatchLockToggle = () => {
    const selected = slot.drawings.filter((d) => selectedDrawingIds.includes(d.id));
    if (selected.length === 0) return;
    const shouldLock = selected.some((d) => !d.locked);
    const idSet = new Set(selectedDrawingIds);
    onCommitDrawings(
      slot.drawings.map((d) => (idSet.has(d.id) ? { ...d, locked: shouldLock } : d)),
      groups
    );
  };

  const handleBatchHideToggle = () => {
    const selected = slot.drawings.filter((d) => selectedDrawingIds.includes(d.id));
    if (selected.length === 0) return;
    const shouldHide = selected.some((d) => d.visible !== false);
    const idSet = new Set(selectedDrawingIds);
    onCommitDrawings(
      slot.drawings.map((d) => (idSet.has(d.id) ? { ...d, visible: !shouldHide } : d)),
      groups
    );
  };

  const renderDrawingRow = (drw: DrawingObject, indented = false) => {
    const selected = selectedDrawingIds.includes(drw.id);
    const displayName = getDrawingDisplayName(drw);
    const isEditing = editingKind === 'drawing' && editingId === drw.id;
    const isDropAbove = dropTarget?.kind === 'drawing' && dropTarget.id === drw.id && dropTarget.pos === 'above';
    const isDropBelow = dropTarget?.kind === 'drawing' && dropTarget.id === drw.id && dropTarget.pos === 'below';

    return (
      <div
        key={drw.id}
        ref={(el) => {
          rowRefs.current[drw.id] = el;
        }}
        draggable={!isEditing}
        data-object-tree-drawing={drw.id}
        data-selected={selected ? 'true' : 'false'}
        onClick={(e) => handleRowClick(e, drw.id)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          startRename('drawing', drw.id, drw.name ?? '');
        }}
        onDragStart={(e) => {
          setDragDrawingId(drw.id);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', drw.id);
        }}
        onDragOver={(e) => {
          if (!dragDrawingId || dragDrawingId === drw.id) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          const pos = e.clientY - rect.top < rect.height / 2 ? 'above' : 'below';
          setDropTarget({ kind: 'drawing', id: drw.id, pos });
        }}
        onDragLeave={() => {
          if (dropTarget?.kind === 'drawing' && dropTarget.id === drw.id) setDropTarget(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const dragged = dragDrawingId || e.dataTransfer.getData('text/plain');
          const pos = dropTarget?.kind === 'drawing' && dropTarget.id === drw.id ? dropTarget.pos ?? 'above' : 'above';
          setDragDrawingId(null);
          setDropTarget(null);
          if (!dragged || dragged === drw.id) return;
          const draggedObj = slot.drawings.find((x) => x.id === dragged);
          if (!draggedObj) return;
          let updated = reorderDrawingsByZ(slot.drawings, dragged, drw.id, pos);
          let nextGroups = groups;
          if (draggedObj.groupId !== drw.groupId) {
            const assigned = assignDrawingsToGroup(updated, groups, [dragged], drw.groupId);
            updated = assigned.drawings;
            nextGroups = assigned.groups;
          }
          onCommitDrawings(updated, nextGroups);
        }}
        onDragEnd={() => {
          setDragDrawingId(null);
          setDropTarget(null);
        }}
        className={`group flex items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-xs cursor-pointer transition-colors border ${
          indented ? 'ml-4' : ''
        } ${
          selected
            ? 'border-accent/60 bg-accent/12 text-ink'
            : 'border-transparent bg-fill hover:border-line/70'
        } ${isDropAbove ? '!border-t-2 !border-t-accent' : ''} ${
          isDropBelow ? '!border-b-2 !border-b-accent' : ''
        } ${drw.visible === false ? 'opacity-50' : ''}`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-line/60 bg-surface"
            style={{ color: drw.style.color }}
          >
            <ToolIcon tool={drw.type} className="w-3.5 h-3.5" />
          </span>

          {isEditing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitRename();
              }}
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-1 min-w-0 flex-1"
            >
              <input
                autoFocus
                aria-label="Rename drawing"
                value={draftName}
                placeholder={getDrawingDisplayName({ ...drw, name: undefined })}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    cancelRename();
                  }
                }}
                onBlur={commitRename}
                className="w-full min-w-0 rounded border border-accent bg-surface px-1.5 py-0.5 text-xs text-ink outline-none"
              />
              <button type="submit" aria-label="Save name" className="text-accent p-0.5">
                <Check className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <span className="truncate font-medium text-ink">{displayName}</span>
          )}
        </div>

        {!isEditing && (
          <div
            className="flex items-center gap-px shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              title="Rename"
              aria-label={`Rename ${displayName}`}
              onClick={() => startRename('drawing', drw.id, drw.name ?? '')}
              className="w-4 h-4 flex items-center justify-center rounded text-ink-3 hover:text-ink min-[600px]:invisible min-[600px]:group-hover:visible focus:visible"
            >
              <Edit3 className="w-3 h-3" />
            </button>
            {onOpenDrawingSettings && (
              <button
                type="button"
                title="Settings"
                aria-label={`Settings for ${displayName}`}
                onClick={() => {
                  onSelectDrawingIds([drw.id]);
                  onOpenDrawingSettings(drw.id);
                }}
                className="w-4 h-4 flex items-center justify-center rounded text-ink-3 hover:text-ink min-[600px]:invisible min-[600px]:group-hover:visible focus:visible"
              >
                <Settings2 className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              title="Move up (bring forward)"
              aria-label={`Move ${displayName} forward`}
              onClick={() => onCommitDrawings(bringZOrder(slot.drawings, [drw.id], 'forward'), groups)}
              className="w-4 h-4 flex items-center justify-center rounded text-ink-3 hover:text-ink"
            >
              <ArrowUp className="w-3 h-3" />
            </button>
            <button
              type="button"
              title="Move down (send backward)"
              aria-label={`Move ${displayName} backward`}
              onClick={() => onCommitDrawings(bringZOrder(slot.drawings, [drw.id], 'backward'), groups)}
              className="w-4 h-4 flex items-center justify-center rounded text-ink-3 hover:text-ink"
            >
              <ArrowDown className="w-3 h-3" />
            </button>
            <button
              type="button"
              title={drw.locked ? 'Unlock' : 'Lock'}
              aria-label={drw.locked ? `Unlock ${displayName}` : `Lock ${displayName}`}
              onClick={() =>
                onCommitDrawings(
                  slot.drawings.map((x) => (x.id === drw.id ? { ...x, locked: !x.locked } : x)),
                  groups
                )
              }
              className={`w-4 h-4 flex items-center justify-center rounded ${drw.locked ? 'text-accent' : 'text-ink-3 hover:text-ink'}`}
            >
              {drw.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
            </button>
            <button
              type="button"
              title={drw.visible === false ? 'Show' : 'Hide'}
              aria-label={drw.visible === false ? `Show ${displayName}` : `Hide ${displayName}`}
              onClick={() =>
                onCommitDrawings(
                  slot.drawings.map((x) =>
                    x.id === drw.id ? { ...x, visible: x.visible === false } : x
                  ),
                  groups
                )
              }
              className="w-4 h-4 flex items-center justify-center rounded text-ink-3 hover:text-ink"
            >
              {drw.visible === false ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            </button>
            <button
              type="button"
              title={drw.locked ? 'Locked drawing' : 'Delete'}
              aria-label={`Delete ${displayName}`}
              onClick={() => {
                if (drw.locked) return;
                const res = removeDrawingsWithGroupCleanup(slot.drawings, groups, [drw.id]);
                onCommitDrawings(res.drawings, res.groups);
                onSelectDrawingIds(selectedDrawingIds.filter((x) => x !== drw.id));
              }}
              className={`w-4 h-4 flex items-center justify-center rounded ${
                drw.locked ? 'text-ink-3/40 cursor-not-allowed' : 'text-ink-3 hover:text-[#F23645]'
              }`}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderGroupFolder = (grp: DrawingGroup) => {
    const members = filteredDrawings.filter((d) => d.groupId === grp.id);
    const state = drawingGroupState(slot.drawings, grp.id);
    const allSelected =
      state.memberIds.length > 0 && state.memberIds.every((id) => selectedDrawingIds.includes(id));
    const isCollapsed = Boolean(grp.collapsed) && !query.trim();
    const isEditing = editingKind === 'group' && editingId === grp.id;
    const isDropOver = dropTarget?.kind === 'group' && dropTarget.id === grp.id;

    return (
      <div key={grp.id} className="space-y-1">
        <div
          data-object-tree-group={grp.id}
          onClick={() => {
            if (!isEditing && state.memberIds.length > 0) {
              onSelectDrawingIds(state.memberIds);
            }
          }}
          onDragOver={(e) => {
            if (!dragDrawingId) return;
            e.preventDefault();
            setDropTarget({ kind: 'group', id: grp.id });
          }}
          onDragLeave={() => {
            if (dropTarget?.kind === 'group' && dropTarget.id === grp.id) setDropTarget(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            const dragged = dragDrawingId || e.dataTransfer.getData('text/plain');
            setDragDrawingId(null);
            setDropTarget(null);
            if (!dragged) return;
            const res = assignDrawingsToGroup(slot.drawings, groups, [dragged], grp.id);
            onCommitDrawings(res.drawings, res.groups);
          }}
          className={`flex items-center justify-between gap-1 rounded-md px-2 py-1.5 text-xs cursor-pointer border transition-colors ${
            isDropOver
              ? 'border-accent bg-accent/15'
              : allSelected
              ? 'border-accent/50 bg-accent/10'
              : 'border-line/70 bg-surface hover:bg-fill'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              aria-label={isCollapsed ? `Expand ${grp.name}` : `Collapse ${grp.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onCommitDrawings(
                  slot.drawings,
                  groups.map((g) => (g.id === grp.id ? { ...g, collapsed: !g.collapsed } : g))
                );
              }}
              className="p-0.5 text-ink-2 hover:text-ink"
            >
              {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {isCollapsed ? (
              <Folder className="w-3.5 h-3.5 text-accent shrink-0" />
            ) : (
              <FolderOpen className="w-3.5 h-3.5 text-accent shrink-0" />
            )}

            {isEditing ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  commitRename();
                }}
                onClick={(e) => e.stopPropagation()}
                className="flex items-center gap-1 min-w-0 flex-1"
              >
                <input
                  autoFocus
                  aria-label="Rename group"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      cancelRename();
                    }
                  }}
                  onBlur={commitRename}
                  className="w-full rounded border border-accent bg-surface px-1.5 py-0.5 text-xs outline-none"
                />
              </form>
            ) : (
              <span
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  startRename('group', grp.id, grp.name);
                }}
                className="truncate font-semibold text-ink"
              >
                {grp.name} ({state.memberIds.length})
              </span>
            )}
          </div>

          {!isEditing && (
            <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                title="Rename group"
                onClick={() => startRename('group', grp.id, grp.name)}
                className="p-1 text-ink-3 hover:text-ink"
              >
                <Edit3 className="w-3 h-3" />
              </button>
              <button
                type="button"
                title={state.allLocked ? 'Unlock group' : 'Lock group'}
                onClick={() => {
                  const lockNext = !state.allLocked;
                  onCommitDrawings(
                    slot.drawings.map((d) => (d.groupId === grp.id ? { ...d, locked: lockNext } : d)),
                    groups
                  );
                }}
                className={`p-1 ${state.allLocked ? 'text-accent' : 'text-ink-3 hover:text-ink'}`}
              >
                {state.allLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                title={state.allHidden ? 'Show group' : 'Hide group'}
                onClick={() => {
                  const visNext = state.allHidden;
                  onCommitDrawings(
                    slot.drawings.map((d) => (d.groupId === grp.id ? { ...d, visible: visNext } : d)),
                    groups
                  );
                }}
                className="p-1 text-ink-3 hover:text-ink"
              >
                {state.allHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                title="Ungroup"
                onClick={() => {
                  const res = ungroupDrawings(slot.drawings, groups, grp.id);
                  onCommitDrawings(res.drawings, res.groups);
                }}
                className="p-1 text-ink-3 hover:text-ink"
              >
                <FolderMinus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Delete group drawings"
                onClick={() => {
                  const res = removeDrawingsWithGroupCleanup(slot.drawings, groups, state.memberIds);
                  onCommitDrawings(res.drawings, res.groups);
                  const removedSet = new Set(res.removedIds);
                  onSelectDrawingIds(selectedDrawingIds.filter((id) => !removedSet.has(id)));
                }}
                className="p-1 text-ink-3 hover:text-[#F23645]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {!isCollapsed && (
          <div className="space-y-1">
            {members.length === 0 ? (
              <div className="ml-4 px-2 py-1 text-[11px] text-ink-3">Empty group</div>
            ) : (
              members.map((m) => renderDrawingRow(m, true))
            )}
          </div>
        )}
      </div>
    );
  };

  const selectedCount = selectedDrawingIds.filter((id) => slot.drawings.some((d) => d.id === id)).length;

  return (
    <div data-testid="object-tree-panel" className="p-2.5 space-y-3">
      {/* Search + Quick Actions */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 rounded-lg border border-line/70 bg-fill px-2 py-1.5">
          <Search className="w-3.5 h-3.5 text-ink-3 shrink-0" />
          <input
            type="text"
            aria-label="Filter object tree"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter drawings or groups..."
            className="w-full min-w-0 bg-transparent text-xs text-ink outline-none placeholder:text-ink-3"
          />
          {query && (
            <button type="button" aria-label="Clear filter" onClick={() => setQuery('')} className="text-ink-3 hover:text-ink">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {selectedCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-1 rounded-lg border border-accent/35 bg-accent/10 px-2 py-1.5 text-[11px]">
            <span className="font-semibold text-ink">
              {selectedCount} selected
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Create Group"
                onClick={handleCreateGroupFromSelection}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 bg-surface border border-line/70 text-ink hover:border-accent"
              >
                <FolderPlus className="w-3 h-3" />
                Group
              </button>
              {slot.drawings.some((d) => selectedDrawingIds.includes(d.id) && d.groupId) && (
                <button
                  type="button"
                  title="Ungroup Selection"
                  onClick={handleUngroupSelected}
                  className="p-1 rounded bg-surface border border-line/70 text-ink hover:border-accent"
                >
                  <FolderMinus className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                title="Duplicate Selected"
                onClick={handleBatchDuplicate}
                className="p-1 rounded bg-surface border border-line/70 text-ink hover:border-accent"
              >
                <Copy className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="Lock / Unlock Selected"
                onClick={handleBatchLockToggle}
                className="p-1 rounded bg-surface border border-line/70 text-ink hover:border-accent"
              >
                <Lock className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="Show / Hide Selected"
                onClick={handleBatchHideToggle}
                className="p-1 rounded bg-surface border border-line/70 text-ink hover:border-accent"
              >
                <EyeOff className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="Delete Selected"
                onClick={handleBatchDelete}
                className="p-1 rounded bg-surface border border-line/70 text-[#F23645] hover:bg-[#F23645]/10"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Indicators Section */}
      <div>
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-2 mb-1.5">
          <span>Indicators ({slot.indicators.length})</span>
        </div>
        {slot.indicators.length === 0 ? (
          <div className="text-xs text-ink-3">No indicators active</div>
        ) : (
          <div className="space-y-1">
            {slot.indicators.map((ind) => (
              <div
                key={ind.id}
                className="flex items-center justify-between px-2 py-1.5 rounded-md bg-fill text-xs"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: ind.color }}
                  />
                  <span className={`truncate ${ind.visible ? 'text-ink' : 'text-ink-3 line-through'}`}>
                    {ind.name} ({Object.values(ind.params).join(', ')})
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    title={ind.visible ? 'Hide indicator' : 'Show indicator'}
                    onClick={() =>
                      onUpdateSlot({
                        indicators: slot.indicators.map((x) =>
                          x.id === ind.id ? { ...x, visible: !x.visible } : x
                        ),
                      })
                    }
                    className="p-1 text-ink-3 hover:text-ink"
                  >
                    {ind.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    title="Remove indicator"
                    onClick={() =>
                      onUpdateSlot({
                        indicators: slot.indicators.filter((x) => x.id !== ind.id),
                      })
                    }
                    className="p-1 text-ink-3 hover:text-[#F23645]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Hierarchical Drawing Groups & Drawings */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-2">
            Drawings ({slot.drawings.length})
          </span>
          <div className="flex items-center gap-1.5">
            {slot.drawings.length > 0 && (
              <button
                type="button"
                title="Create Group from Selected (or All)"
                onClick={() => {
                  const ids = selectedCount > 0 ? selectedDrawingIds : slot.drawings.map((d) => d.id);
                  const res = createDrawingGroup(slot.drawings, groups, ids);
                  onCommitDrawings(res.drawings, res.groups);
                }}
                className="flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
              >
                <Layers className="w-3 h-3" />
                {selectedCount > 0 ? 'Group Sel' : '+ Group'}
              </button>
            )}
          </div>
        </div>

        {slot.drawings.length === 0 ? (
          <div className="text-xs text-ink-3 py-2">No drawings placed on this chart</div>
        ) : filteredDrawings.length === 0 && filteredGroups.length === 0 ? (
          <div className="text-xs text-ink-3 py-2">No drawings match “{query}”</div>
        ) : (
          <div
            className="space-y-1.5"
            onDragOver={(e) => {
              if (!dragDrawingId) return;
              if (e.target === e.currentTarget) {
                e.preventDefault();
                setDropTarget({ kind: 'root', id: 'root' });
              }
            }}
            onDrop={(e) => {
              if (e.target !== e.currentTarget) return;
              e.preventDefault();
              const dragged = dragDrawingId || e.dataTransfer.getData('text/plain');
              setDragDrawingId(null);
              setDropTarget(null);
              if (!dragged) return;
              const res = assignDrawingsToGroup(slot.drawings, groups, [dragged], undefined);
              onCommitDrawings(res.drawings, res.groups);
            }}
          >
            {filteredGroups.map((g) => renderGroupFolder(g))}
            {ungroupedDrawings.map((d) => renderDrawingRow(d, false))}
          </div>
        )}
      </div>
    </div>
  );
};

import type { AnchorPoint, DrawingGroup, DrawingObject, DrawingToolType } from '../types/trading';
import { toolName } from '../components/chart/drawingCapabilities';

let seq = 0;
export function nextDrawingId(prefix = 'drw'): string {
  seq = (seq + 1) % 1_000_000;
  return `${prefix}_${Date.now()}_${seq}_${Math.random().toString(36).slice(2, 6)}`;
}

export function getDrawingDisplayName(d: DrawingObject): string {
  if (d.name && d.name.trim()) return d.name.trim();
  const label = toolName(d.type);
  const title = label.charAt(0).toUpperCase() + label.slice(1);
  if (d.text && d.text.trim()) {
    const clean = d.text.trim().split('\n')[0];
    if (clean.length <= 28) return `${title} · ${clean}`;
    return `${title} · ${clean.slice(0, 26)}…`;
  }
  return title;
}

export function isWholeDrawingTranslation(
  before: DrawingObject,
  after: DrawingObject,
  epsRatio = 1e-6
): { dt: number; dp: number } | null {
  if (before.points.length === 0 || before.points.length !== after.points.length) return null;
  const dt0 = after.points[0].time - before.points[0].time;
  const dp0 = after.points[0].price - before.points[0].price;
  if (dt0 === 0 && dp0 === 0) return null;
  const priceScale = Math.max(1, Math.abs(before.points[0].price));
  const timeTol = 2; // ms rounding tolerance
  const priceTol = priceScale * epsRatio;
  for (let i = 1; i < before.points.length; i++) {
    const dt = after.points[i].time - before.points[i].time;
    const dp = after.points[i].price - before.points[i].price;
    if (Math.abs(dt - dt0) > timeTol || Math.abs(dp - dp0) > priceTol) {
      return null;
    }
  }
  return { dt: dt0, dp: dp0 };
}

export function translateDrawing(d: DrawingObject, dt: number, dp: number): DrawingObject {
  return {
    ...d,
    points: d.points.map((pt) => ({
      time: pt.time + dt,
      price: pt.price + dp,
    })),
  };
}

export function cloneDrawing(
  source: DrawingObject,
  options?: {
    id?: string;
    dt?: number;
    dp?: number;
    targetPoint?: AnchorPoint;
    preserveGroup?: boolean;
    z?: number;
  }
): DrawingObject {
  let dt = options?.dt ?? 0;
  let dp = options?.dp ?? 0;
  if (options?.targetPoint && source.points.length > 0) {
    dt = options.targetPoint.time - source.points[0].time;
    dp = options.targetPoint.price - source.points[0].price;
  }
  return {
    ...source,
    id: options?.id ?? nextDrawingId('drw'),
    name: source.name ? `${source.name} copy` : undefined,
    locked: false,
    groupId: options?.preserveGroup ? source.groupId : undefined,
    z: options?.z ?? source.z,
    style: { ...source.style },
    fibLevels: source.fibLevels ? source.fibLevels.map((l) => ({ ...l })) : undefined,
    tableData: source.tableData ? source.tableData.map((r) => [...r]) : undefined,
    barsPatternData: source.barsPatternData ? source.barsPatternData.map((b) => ({ ...b })) : undefined,
    points: source.points.map((pt) => ({
      time: pt.time + dt,
      price: pt.price + dp,
    })),
  };
}

export function cloneDrawingsBatch(
  sources: DrawingObject[],
  existingDrawings: DrawingObject[],
  options?: {
    dt?: number;
    dp?: number;
    targetPoint?: AnchorPoint;
  }
): DrawingObject[] {
  if (sources.length === 0) return [];
  let dt = options?.dt ?? 0;
  let dp = options?.dp ?? 0;
  if (options?.targetPoint && sources[0].points.length > 0) {
    dt = options.targetPoint.time - sources[0].points[0].time;
    dp = options.targetPoint.price - sources[0].points[0].price;
  }
  let maxZ = existingDrawings.reduce((acc, d, idx) => Math.max(acc, d.z ?? idx + 1), 0);
  return sources.map((src) => {
    maxZ += 1;
    return cloneDrawing(src, { dt, dp, z: maxZ });
  });
}

export function createDrawingGroup(
  drawings: DrawingObject[],
  groups: DrawingGroup[],
  selectedIds: string[],
  name?: string
): { drawings: DrawingObject[]; groups: DrawingGroup[]; group: DrawingGroup } {
  const groupId = nextDrawingId('grp');
  const nextIndex = groups.length + 1;
  const group: DrawingGroup = {
    id: groupId,
    name: name?.trim() || `Group ${nextIndex}`,
    collapsed: false,
    locked: false,
    visible: true,
  };
  const idSet = new Set(selectedIds);
  const nextDrawings = drawings.map((d) =>
    idSet.has(d.id) ? { ...d, groupId } : d
  );
  const nextGroups = cleanupEmptyGroups(nextDrawings, [...groups, group], groupId);
  return { drawings: nextDrawings, groups: nextGroups, group };
}

export function ungroupDrawings(
  drawings: DrawingObject[],
  groups: DrawingGroup[],
  targetIdsOrGroupId: string[] | string
): { drawings: DrawingObject[]; groups: DrawingGroup[] } {
  if (typeof targetIdsOrGroupId === 'string') {
    const gid = targetIdsOrGroupId;
    const nextDrawings = drawings.map((d) =>
      d.groupId === gid ? { ...d, groupId: undefined } : d
    );
    const nextGroups = groups.filter((g) => g.id !== gid);
    return { drawings: nextDrawings, groups: nextGroups };
  }
  const idSet = new Set(targetIdsOrGroupId);
  const nextDrawings = drawings.map((d) =>
    idSet.has(d.id) ? { ...d, groupId: undefined } : d
  );
  const nextGroups = cleanupEmptyGroups(nextDrawings, groups);
  return { drawings: nextDrawings, groups: nextGroups };
}

export function assignDrawingsToGroup(
  drawings: DrawingObject[],
  groups: DrawingGroup[],
  drawingIds: string[],
  groupId: string | undefined
): { drawings: DrawingObject[]; groups: DrawingGroup[] } {
  const idSet = new Set(drawingIds);
  const nextDrawings = drawings.map((d) =>
    idSet.has(d.id) ? { ...d, groupId } : d
  );
  return {
    drawings: nextDrawings,
    groups: cleanupEmptyGroups(nextDrawings, groups, groupId),
  };
}

export function removeDrawingsWithGroupCleanup(
  drawings: DrawingObject[],
  groups: DrawingGroup[],
  removeIds: string[],
  options?: { allowLocked?: boolean }
): { drawings: DrawingObject[]; groups: DrawingGroup[]; removedIds: string[] } {
  const removeSet = new Set(removeIds);
  const removedIds: string[] = [];
  const nextDrawings = drawings.filter((d) => {
    if (!removeSet.has(d.id)) return true;
    if (!options?.allowLocked && d.locked) return true;
    removedIds.push(d.id);
    return false;
  });
  return {
    drawings: nextDrawings,
    groups: cleanupEmptyGroups(nextDrawings, groups),
    removedIds,
  };
}

export function cleanupEmptyGroups(
  drawings: DrawingObject[],
  groups: DrawingGroup[],
  keepGroupId?: string
): DrawingGroup[] {
  const used = new Set<string>();
  for (const d of drawings) {
    if (d.groupId) used.add(d.groupId);
  }
  if (keepGroupId) used.add(keepGroupId);
  return groups.filter((g) => used.has(g.id));
}

export function bringZOrder(
  drawings: DrawingObject[],
  targetIds: string[],
  direction: 'front' | 'back' | 'forward' | 'backward'
): DrawingObject[] {
  if (targetIds.length === 0 || drawings.length <= 1) return drawings;
  const targetSet = new Set(targetIds);
  const ordered = [...drawings].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  let reordered: DrawingObject[];

  if (direction === 'front') {
    const rest = ordered.filter((d) => !targetSet.has(d.id));
    const moved = ordered.filter((d) => targetSet.has(d.id));
    reordered = [...rest, ...moved];
  } else if (direction === 'back') {
    const moved = ordered.filter((d) => targetSet.has(d.id));
    const rest = ordered.filter((d) => !targetSet.has(d.id));
    reordered = [...moved, ...rest];
  } else if (direction === 'forward') {
    reordered = [...ordered];
    for (let i = reordered.length - 2; i >= 0; i--) {
      if (targetSet.has(reordered[i].id) && !targetSet.has(reordered[i + 1].id)) {
        const tmp = reordered[i];
        reordered[i] = reordered[i + 1];
        reordered[i + 1] = tmp;
      }
    }
  } else {
    reordered = [...ordered];
    for (let i = 1; i < reordered.length; i++) {
      if (targetSet.has(reordered[i].id) && !targetSet.has(reordered[i - 1].id)) {
        const tmp = reordered[i];
        reordered[i] = reordered[i - 1];
        reordered[i - 1] = tmp;
      }
    }
  }

  return reordered.map((d, idx) => ({ ...d, z: idx + 1 }));
}

export function reorderDrawingsByZ(
  drawings: DrawingObject[],
  draggedId: string,
  targetId: string,
  position: 'above' | 'below'
): DrawingObject[] {
  if (draggedId === targetId) return drawings;
  // Object Tree displays highest-z on top (visual top = highest z).
  const visualOrder = [...drawings].sort((a, b) => (b.z ?? 0) - (a.z ?? 0));
  const fromIdx = visualOrder.findIndex((d) => d.id === draggedId);
  const targetIdx = visualOrder.findIndex((d) => d.id === targetId);
  if (fromIdx === -1 || targetIdx === -1) return drawings;

  const [item] = visualOrder.splice(fromIdx, 1);
  const nextTargetIdx = visualOrder.findIndex((d) => d.id === targetId);
  const insertAt = position === 'above' ? nextTargetIdx : nextTargetIdx + 1;
  visualOrder.splice(insertAt, 0, item);

  const count = visualOrder.length;
  return visualOrder.map((d, i) => ({ ...d, z: count - i }));
}

export function drawingGroupState(
  drawings: DrawingObject[],
  groupId: string
): { allLocked: boolean; allHidden: boolean; memberIds: string[] } {
  const members = drawings.filter((d) => d.groupId === groupId);
  return {
    allLocked: members.length > 0 && members.every((m) => Boolean(m.locked)),
    allHidden: members.length > 0 && members.every((m) => m.visible === false),
    memberIds: members.map((m) => m.id),
  };
}

export function filterObjectTree(
  drawings: DrawingObject[],
  groups: DrawingGroup[],
  query: string
): { drawings: DrawingObject[]; groups: DrawingGroup[] } {
  const q = query.trim().toLowerCase();
  if (!q) return { drawings, groups };
  const matchingGroupIds = new Set(
    groups.filter((g) => g.name.toLowerCase().includes(q)).map((g) => g.id)
  );
  const filteredDrawings = drawings.filter((d) => {
    if (d.groupId && matchingGroupIds.has(d.groupId)) return true;
    const label = getDrawingDisplayName(d).toLowerCase();
    const rawType = d.type.replace(/_/g, ' ').toLowerCase();
    const text = (d.text ?? '').toLowerCase();
    return label.includes(q) || rawType.includes(q) || text.includes(q);
  });
  const activeGroups = new Set(
    filteredDrawings.map((d) => d.groupId).filter((id): id is string => Boolean(id))
  );
  const filteredGroups = groups.filter(
    (g) => matchingGroupIds.has(g.id) || activeGroups.has(g.id)
  );
  return { drawings: filteredDrawings, groups: filteredGroups };
}

const NON_DRAWING_TOOLS = new Set<DrawingToolType>([
  'cursor',
  'crosshair',
  'zoom_in',
  'eraser',
  'ruler',
]);

export function pushRecentTool(
  recent: DrawingToolType[] | undefined,
  tool: DrawingToolType,
  limit = 6
): DrawingToolType[] {
  if (NON_DRAWING_TOOLS.has(tool)) return recent ?? [];
  const next = [tool, ...(recent ?? []).filter((t) => t !== tool)];
  return next.slice(0, limit);
}

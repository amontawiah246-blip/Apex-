/**
 * Unit tests for Phase 1C Drawing System & Object Tree operations
 * (`src/utils/drawingOps.ts`, `src/utils/storage.ts`, `src/components/chart/drawingDefaults.ts`).
 */
import assert from 'node:assert/strict';
import {
  assignDrawingsToGroup,
  bringZOrder,
  cleanupEmptyGroups,
  cloneDrawing,
  cloneDrawingsBatch,
  createDrawingGroup,
  drawingGroupState,
  filterObjectTree,
  getDrawingDisplayName,
  isWholeDrawingTranslation,
  pushRecentTool,
  removeDrawingsWithGroupCleanup,
  reorderDrawingsByZ,
  translateDrawing,
  ungroupDrawings,
} from '../src/utils/drawingOps.ts';
import { getDefaultStyle } from '../src/components/chart/drawingDefaults.ts';
import { createDefaultWorkspace, hydrateWorkspace } from '../src/utils/storage.ts';
import type { DrawingGroup, DrawingObject } from '../src/types/trading.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

function makeDrawing(overrides: Partial<DrawingObject> & { id: string }): DrawingObject {
  const type = overrides.type ?? 'trendline';
  return {
    type,
    paneId: 'main',
    points: overrides.points ?? [
      { time: 1700000000000, price: 45000 },
      { time: 1700003600000, price: 46000 },
    ],
    style: { ...getDefaultStyle(type), ...(overrides.style ?? {}) },
    ...overrides,
  };
}

test('isWholeDrawingTranslation distinguishes full translation from single-anchor resize', () => {
  const base = makeDrawing({ id: 'd1' });
  const shifted = translateDrawing(base, 7200000, 250);
  const delta = isWholeDrawingTranslation(base, shifted);
  assert.deepEqual(delta, { dt: 7200000, dp: 250 });

  const resized: DrawingObject = {
    ...base,
    points: [
      { time: base.points[0].time + 7200000, price: base.points[0].price + 250 },
      { time: base.points[1].time, price: base.points[1].price + 500 },
    ],
  };
  assert.equal(isWholeDrawingTranslation(base, resized), null);
  assert.equal(isWholeDrawingTranslation(base, base), null);
});

test('cloneDrawing and cloneDrawingsBatch deep-clone mutable nested fields and increment Z', () => {
  const orig = makeDrawing({
    id: 'fib1',
    type: 'fib_retracement',
    name: 'Key Retrace',
    locked: true,
    groupId: 'grp_old',
    z: 2,
    fibLevels: [
      { ratio: 0.5, visible: true, color: '#2962FF' },
      { ratio: 0.618, visible: true, color: '#089981' },
    ],
    tableData: [['Entry', '45000']],
  });

  const single = cloneDrawing(orig, { dt: 3600000, dp: -100 });
  assert.notEqual(single.id, orig.id);
  assert.equal(single.name, 'Key Retrace copy');
  assert.equal(single.locked, false);
  assert.equal(single.groupId, undefined);
  assert.equal(single.points[0].price, 44900);
  single.fibLevels![0].visible = false;
  single.tableData![0][1] = '49999';
  assert.equal(orig.fibLevels![0].visible, true);
  assert.equal(orig.tableData![0][1], '45000');

  const batch = cloneDrawingsBatch([orig], [orig], { targetPoint: { time: 1700010000000, price: 47500 } });
  assert.equal(batch.length, 1);
  assert.equal(batch[0].z, 3);
  assert.equal(batch[0].points[0].time, 1700010000000);
  assert.equal(batch[0].points[0].price, 47500);
  assert.equal(batch[0].points[1].price, 48500);
});

test('group creation, assignment, ungrouping, and lock-safe deletion with empty-group cleanup', () => {
  const d1 = makeDrawing({ id: 'd1' });
  const d2 = makeDrawing({ id: 'd2', type: 'rect' });
  const d3 = makeDrawing({ id: 'd3', type: 'hline', points: [{ time: 1700000000000, price: 45500 }], locked: true });

  const grouped = createDrawingGroup([d1, d2, d3], [], ['d1', 'd2'], 'Setup Zone');
  assert.equal(grouped.groups.length, 1);
  assert.equal(grouped.group.name, 'Setup Zone');
  assert.equal(grouped.drawings.find((d) => d.id === 'd1')?.groupId, grouped.group.id);
  assert.equal(grouped.drawings.find((d) => d.id === 'd2')?.groupId, grouped.group.id);
  assert.equal(grouped.drawings.find((d) => d.id === 'd3')?.groupId, undefined);

  const st = drawingGroupState(grouped.drawings, grouped.group.id);
  assert.deepEqual(st.memberIds, ['d1', 'd2']);
  assert.equal(st.allLocked, false);

  const assigned = assignDrawingsToGroup(grouped.drawings, grouped.groups, ['d3'], grouped.group.id);
  assert.equal(assigned.drawings.find((d) => d.id === 'd3')?.groupId, grouped.group.id);

  // Removing d1, d2, d3 skips locked d3 and keeps the group alive for d3
  const del1 = removeDrawingsWithGroupCleanup(assigned.drawings, assigned.groups, ['d1', 'd2', 'd3']);
  assert.deepEqual(del1.removedIds.sort(), ['d1', 'd2']);
  assert.equal(del1.drawings.length, 1);
  assert.equal(del1.groups.length, 1);

  // Removing locked d3 with allowLocked drops d3 and cleans up empty group
  const del2 = removeDrawingsWithGroupCleanup(del1.drawings, del1.groups, ['d3'], { allowLocked: true });
  assert.equal(del2.drawings.length, 0);
  assert.equal(del2.groups.length, 0);

  // Ungroup by groupId clears groupId references
  const ung = ungroupDrawings(grouped.drawings, grouped.groups, grouped.group.id);
  assert.equal(ung.groups.length, 0);
  assert.equal(ung.drawings.every((d) => d.groupId === undefined), true);

  assert.equal(cleanupEmptyGroups([d1], [{ id: 'g1', name: 'Empty' }]).length, 0);
});

test('bringZOrder and reorderDrawingsByZ maintain deterministic layer stacking', () => {
  const d1 = makeDrawing({ id: 'd1', z: 1 });
  const d2 = makeDrawing({ id: 'd2', z: 2 });
  const d3 = makeDrawing({ id: 'd3', z: 3 });

  const toFront = bringZOrder([d1, d2, d3], ['d1'], 'front').sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  assert.deepEqual(toFront.map((d) => d.id), ['d2', 'd3', 'd1']);
  assert.deepEqual(toFront.map((d) => d.z), [1, 2, 3]);

  const toBack = bringZOrder(toFront, ['d1'], 'back').sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  assert.deepEqual(toBack.map((d) => d.id), ['d1', 'd2', 'd3']);

  const forward = bringZOrder([d1, d2, d3], ['d1'], 'forward').sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  assert.deepEqual(forward.map((d) => d.id), ['d2', 'd1', 'd3']);

  // Visual top-to-bottom order is highest z first (d3, d2, d1). Drop d1 above d3 => top (z=3).
  const dragged = reorderDrawingsByZ([d1, d2, d3], 'd1', 'd3', 'above').sort((a, b) => (b.z ?? 0) - (a.z ?? 0));
  assert.deepEqual(dragged.map((d) => d.id), ['d1', 'd3', 'd2']);
  assert.deepEqual(dragged.map((d) => d.z), [3, 2, 1]);
});

test('getDrawingDisplayName & filterObjectTree support custom labels, text notes, and group names', () => {
  const d1 = makeDrawing({ id: 'd1', name: 'Demand Zone', type: 'rect', groupId: 'g1' });
  const d2 = makeDrawing({ id: 'd2', type: 'text', text: 'Breakout Target\nSecond line' });
  const groups: DrawingGroup[] = [{ id: 'g1', name: 'Liquidity Sweep' }];

  assert.equal(getDrawingDisplayName(d1), 'Demand Zone');
  assert.equal(getDrawingDisplayName(d2), 'Text · Breakout Target');

  const byGroup = filterObjectTree([d1, d2], groups, 'liquidity');
  assert.deepEqual(byGroup.drawings.map((d) => d.id), ['d1']);
  assert.deepEqual(byGroup.groups.map((g) => g.id), ['g1']);

  const byText = filterObjectTree([d1, d2], groups, 'breakout');
  assert.deepEqual(byText.drawings.map((d) => d.id), ['d2']);
  assert.equal(byText.groups.length, 0);
});

test('pushRecentTool ignores utility tools and maintains MRU ordering with cap', () => {
  let recent: ReturnType<typeof pushRecentTool> = [];
  recent = pushRecentTool(recent, 'cursor');
  recent = pushRecentTool(recent, 'ruler');
  assert.deepEqual(recent, []);

  for (const t of ['trendline', 'hline', 'rect', 'fib_retracement', 'brush', 'circle', 'trendline'] as const) {
    recent = pushRecentTool(recent, t, 5);
  }
  assert.deepEqual(recent, ['trendline', 'circle', 'brush', 'fib_retracement', 'rect']);
});

test('hydrateWorkspace backward-compatibly populates drawingGroups, recentTools, and drawingGroupsBySymbol', () => {
  const base = createDefaultWorkspace();
  const legacySlots = base.slots.map((s, i) => {
    const copy = { ...s } as Record<string, unknown>;
    delete copy.drawingGroups;
    if (i === 0) {
      copy.drawings = [makeDrawing({ id: 'd1', style: { ...getDefaultStyle('rect'), showBorder: false } })];
    }
    return copy;
  });
  const legacy = { ...base, slots: legacySlots } as Record<string, unknown>;
  delete legacy.recentTools;
  delete legacy.drawingGroupsBySymbol;

  const hydrated = hydrateWorkspace(legacy as unknown as Parameters<typeof hydrateWorkspace>[0]);

  assert.deepEqual(hydrated.recentTools, []);
  assert.deepEqual(hydrated.drawingGroupsBySymbol, {});
  assert.deepEqual(hydrated.slots[0].drawingGroups, []);
  assert.equal(hydrated.slots[0].drawings[0].style.showBorder, false);
});

console.log(`\n${passed} Phase 1C drawing tests passed.\n`);

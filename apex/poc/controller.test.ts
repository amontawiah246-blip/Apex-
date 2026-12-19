// UNIT tests for the drawing interaction controller (pure logic, mock env, no browser/library).
import { DrawingController, snapAnchor, type ControllerEnv } from '../src/components/chart/lwc/drawingController';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, x); } };

const M = 60_000, T0 = 1_700_000_000_000;
const bars: any[] = Array.from({ length: 100 }, (_, i) => ({ time: T0 + i * M, open: 50 + i * 0.1, high: 52 + i * 0.1, low: 48 + i * 0.1, close: 51 + i * 0.1, volume: 1, closed: true }));
// linear mapping: 10px per bar, 5px per price unit (y grows downward)
const tx = (t: number) => ((t - T0) / M) * 10, ty = (p: number) => 600 - p * 5;
const mapper: any = { timeToX: tx, priceToY: ty, paneWidth: 1000, paneHeight: 600, precision: 2, isDark: true, bars };

function mk(over: Partial<{ tool: string; drawings: any[]; selected: string | null; locked: boolean; stay: boolean; magnet: 'off' | 'weak' | 'strong' }> = {}) {
  const st: any = { tool: 'cursor', drawings: [], selected: null, locked: false, stay: false, magnet: 'off', ...over };
  const log: any = { added: [], updated: [], deleted: [], selected: [] as (string | null)[], text: [], toolUsed: 0, zoom: [], draft: null, preview: null, ruler: null, box: null, cross: null, placement: null, redraws: 0 };
  const env: ControllerEnv = {
    tool: () => st.tool, drawings: () => st.drawings, selectedId: () => st.selected, locked: () => st.locked,
    stayInDrawingMode: () => st.stay, magnet: () => st.magnet, bars: () => bars, timeframeMs: () => M, mapper: () => mapper,
    pixelToRaw: (x, y) => ({ time: T0 + (x / 10) * M, price: (600 - y) / 5 }),
    xToTime: (x) => T0 + (x / 10) * M, priceSpan: () => 100, paneWidth: () => 1000, paneHeight: () => 600, barSpacing: () => 10,
    onAddDrawing: (d) => { log.added.push(d); st.drawings = [...st.drawings, d]; },
    onUpdateDrawing: (d) => { log.updated.push(d); st.drawings = st.drawings.map((o: any) => (o.id === d.id ? d : o)); },
    onDeleteDrawing: (id) => log.deleted.push(id), onSelectDrawing: (id) => { log.selected.push(id); st.selected = id; },
    onRequestTextDrawing: (p, t) => log.text.push([p, t]), onToolUsed: () => { log.toolUsed++; st.tool = 'cursor'; },
    onZoomRange: (a, b) => log.zoom.push([a, b]), setDraft: (d) => (log.draft = d), setPreview: (d) => (log.preview = d), redraw: () => log.redraws++,
    setRuler: (r) => (log.ruler = r), setZoomBox: (b) => (log.box = b), setCrosshair: (p) => (log.cross = p), setPlacement: (p) => (log.placement = p),
  };
  return { c: new DrawingController(env), st, log };
}
const line = (id: string, t0: number, p0: number, t1: number, p1: number) => ({ id, type: 'trendline', paneId: 'main', visible: true, points: [{ time: T0 + t0 * M, price: p0 }, { time: T0 + t1 * M, price: p1 }], style: { color: '#fff', lineWidth: 1, lineStyle: 'solid' } });

// --- creation
{ const { c, log } = mk({ tool: 'hline' });
  ok('hline: pointerDown consumed', c.pointerDown(200, 300) === true);
  ok('hline: one click creates a 1-point drawing, selects it, returns to cursor', log.added.length === 1 && log.added[0].type === 'hline' && log.added[0].points.length === 1 && log.selected[0] === log.added[0].id && log.toolUsed === 1);
  ok('hline: anchor = bar-snapped time and exact price under the pixel', log.added[0].points[0].time === T0 + 20 * M && Math.abs(log.added[0].points[0].price - 60) < 1e-9, JSON.stringify(log.added[0].points)); }
{ const { c, log } = mk({ tool: 'trendline' });
  c.pointerDown(100, 300); c.pointerUp(100, 300);
  ok('trendline: first click makes a draft, nothing added yet', log.added.length === 0 && log.draft && log.draft.points.length === 2);
  c.pointerMove(300, 250);
  ok('trendline: moving updates the draft end point', Math.abs(log.draft.points[1].time - (T0 + 30 * M)) < 1 && Math.abs(log.draft.points[1].price - 70) < 1e-9);
  c.pointerDown(300, 250); c.pointerUp(300, 250);
  ok('trendline: second click commits a 2-point drawing', log.added.length === 1 && log.added[0].points.length === 2 && log.draft === null);
  ok('trendline: tool returns to cursor (stay-in-drawing off)', log.toolUsed === 1); }
{ const { c, log, st } = mk({ tool: 'trendline', stay: true });
  c.pointerDown(100, 300); c.pointerUp(100, 300); c.pointerDown(300, 250); c.pointerUp(300, 250);
  ok('stayInDrawingMode keeps the tool active', log.added.length === 1 && log.toolUsed === 0 && st.tool === 'trendline'); }
{ const { c, log } = mk({ tool: 'rect' });
  c.pointerDown(100, 300); c.pointerMove(260, 250); c.pointerUp(260, 250);
  ok('press-drag-release creates a 2-point drawing in one gesture', log.added.length === 1 && log.added[0].points.length === 2, JSON.stringify(log.added)); }
{ const { c, log } = mk({ tool: 'channel' });
  c.pointerDown(100, 300); c.pointerUp(100, 300); c.pointerDown(300, 250); c.pointerUp(300, 250);
  ok('3-point tool (channel): two clicks keep a draft open, nothing added', log.added.length === 0 && log.draft && log.draft.points.length === 3);
  c.pointerMove(300, 200); c.pointerDown(300, 200); c.pointerUp(300, 200);
  ok('3-point tool (channel): third click commits 3 points', log.added.length === 1 && log.added[0].points.length === 3 && log.draft === null); }
{ const { c, log } = mk({ tool: 'long_position' });
  c.pointerDown(200, 300);
  ok('long_position: one click creates entry/target/stop (3 points), target above entry', log.added.length === 1 && log.added[0].points.length === 3 && log.added[0].points[1].price > log.added[0].points[0].price && log.added[0].points[2].price < log.added[0].points[0].price); }
{ const { c, log } = mk({ tool: 'text' });
  c.pointerDown(200, 300);
  ok('text tool asks the app for text instead of adding', log.text.length === 1 && log.added.length === 0); }
{ const { c, log } = mk({ tool: 'trendline' });
  c.pointerDown(100, 300); c.pointerUp(100, 300);
  ok('escape cancels the draft', c.escape() === true && log.draft === null && log.added.length === 0); }

// --- freehand, open paths, measuring, zoom box
for (const t of ['brush', 'highlighter']) {
  const { c, log } = mk({ tool: t });
  c.pointerDown(100, 300); c.pointerMove(104, 297); c.pointerMove(109, 290); c.brushSamples([{ x: 113, y: 288 }, { x: 117, y: 286 }]); c.pointerUp(117, 286);
  const d = log.added[0];
  ok(`${t}: one stroke keeps every point under the finger (not snapped to candles)`, d && d.type === t && d.points.length === 5 && Math.abs(d.points[1].time - (T0 + 10.4 * M)) < 1 && log.toolUsed === 1, JSON.stringify(d?.points));
}
{ const { c, log } = mk({ tool: 'brush' }); c.pointerDown(5, 5); c.pointerUp(5, 5); ok('brush: a tap without a stroke adds nothing', log.added.length === 0); }
for (const t of ['path', 'polyline', 'ghost_feed']) {
  const { c, log } = mk({ tool: t });
  for (const [x, y] of [[100, 300], [200, 250], [300, 320]]) { c.pointerDown(x, y); c.pointerUp(x, y); }
  ok(`${t}: stays open while points are added`, log.added.length === 0 && c.isOpenPath() && log.draft.points.length === 4);
  c.pointerDown(300, 320); c.pointerUp(300, 320); c.finishPlacement(); // double click
  ok(`${t}: finishing keeps the 3 placed points, without double-click duplicates`, log.added.length === 1 && log.added[0].points.length === 3 && log.draft === null, JSON.stringify(log.added[0]?.points));
}
{ const { c, log, st } = mk({ tool: 'ruler' });
  c.pointerDown(100, 300); c.pointerUp(100, 300); c.pointerMove(300, 200);
  ok('ruler: follows the pointer after the first click', log.ruler && !log.ruler.done && Math.abs(log.ruler.end.price - 80) < 1e-9);
  c.pointerDown(300, 200); c.pointerUp(300, 200);
  ok('ruler: second click ends the measurement and returns to cursor', log.ruler.done && log.toolUsed === 1 && log.added.length === 0);
  c.toolChanged(false); ok('ruler: the result stays visible after returning to cursor', log.ruler && log.ruler.done);
  c.pointerDown(600, 100); ok('ruler: the next press removes it', log.ruler === null && st.tool === 'cursor'); }
{ const { c, log } = mk({}); c.pointerDown(100, 300, { shift: true }); c.pointerMove(200, 200); c.pointerUp(200, 200); ok('shift + drag measures without switching tool', log.ruler.done && log.toolUsed === 0); }
{ const { c, log } = mk({ tool: 'zoom_in' }); c.pointerDown(400, 100); c.pointerMove(150, 400); ok('zoom: box follows the drag', log.box && log.box.x1 === 150); c.pointerUp(150, 400);
  ok('zoom: release zooms to the box and returns to cursor', log.zoom[0][0] === 150 && log.zoom[0][1] === 400 && log.box === null && log.toolUsed === 1); }

// --- touch screens: crosshair placement
{ const { c, log } = mk({ tool: 'trendline' }); c.toolChanged(true);
  ok('touch: arming a tool shows the crosshair in the middle', log.cross.x === 500 && log.cross.y === 300 && log.placement.step === 0 && log.placement.total === 2);
  c.pointerDown(50, 500, { touch: true }); c.pointerMove(90, 480); c.pointerUp(90, 480);
  ok('touch: dragging moves the crosshair by the finger movement, placing nothing', log.cross.x === 540 && log.cross.y === 280 && !log.draft && log.placement.aimed);
  c.pointerDown(50, 500, { touch: true }); c.pointerUp(50, 500);
  ok('touch: a tap places the point at the crosshair, not under the finger', log.draft && Math.abs(log.draft.points[0].price - 64) < 1e-9 && log.placement.step === 1);
  c.pointerDown(0, 0, { touch: true }); c.pointerMove(100, 50); c.pointerUp(100, 50); c.pointerDown(0, 0, { touch: true }); c.pointerUp(0, 0);
  ok('touch: second tap finishes the line and hides the crosshair', log.added.length === 1 && log.cross === null && log.placement === null); }
{ const { c, log } = mk({ tool: 'ruler' }); c.toolChanged(true); c.pointerDown(1, 1, { touch: true }); c.pointerUp(1, 1); ok('touch ruler: first tap starts the measurement', log.ruler && !log.ruler.done); }
{ const { c, log } = mk({ tool: 'trendline' }); c.toolChanged(true); c.cancelPlacement(); ok('cancel button leaves placement and returns to cursor', log.cross === null && log.placement === null && log.toolUsed === 1); }
{ const L2 = line('L2', 10, 50, 30, 60); const { c, log, st } = mk({ drawings: [L2] });
  ok('touch: a swipe starting on an unselected drawing is left to the chart', c.pointerDown(200, 325, { touch: true }) === false); c.pointerMove(260, 325); c.pointerUp(260, 325);
  ok('touch: ... and does not select or move it', st.selected === null && log.updated.length === 0);
  c.pointerDown(200, 325, { touch: true }); c.pointerUp(200, 325); ok('touch: a tap selects it', st.selected === 'L2');
  ok('touch: a selected drawing can then be dragged', c.pointerDown(200, 325, { touch: true }) === true); c.pointerMove(200, 305); c.pointerUp(200, 305); ok('touch: drag saved', log.updated.length === 1); }

// --- straightened (angle locked) lines stay exactly flat or upright while resized
{ const flat = { ...line('F', 10, 50, 30, 50), angleLock: true }; const { c, log } = mk({ drawings: [flat], selected: 'F' });
  c.pointerDown(300, 350); c.pointerMove(420, 320); c.pointerUp(420, 320); const u = log.updated[0];
  ok('angle lock: dragging an end keeps the line exactly horizontal', u && u.points[0].price === u.points[1].price, JSON.stringify(u?.points)); }
{ const up = { ...line('U', 20, 40, 20, 80), angleLock: true }; const { c, log } = mk({ drawings: [up], selected: 'U' });
  c.pointerDown(200, 200); c.pointerMove(212, 150); c.pointerUp(212, 150); const u = log.updated[0];
  ok('angle lock: dragging an end keeps the line exactly vertical', u && u.points[0].time === u.points[1].time, JSON.stringify(u?.points)); }

// --- selection, dragging, erasing
const L = line('L1', 10, 50, 30, 60);   // px (100,350) -> (300,300)
{ const { c, log, st } = mk({ drawings: [L] });
  ok('click on empty space: not consumed (chart may pan), nothing selected', c.pointerDown(600, 100) === false && log.selected.length === 0);
  ok('click on the line: consumed and selected', c.pointerDown(200, 325) === true && st.selected === 'L1');
  c.pointerMove(200, 305); ok('dragging shows a preview, store untouched yet', !!log.preview && log.updated.length === 0);
  c.pointerUp(200, 305);
  const u = log.updated[0];
  ok('drag body: both points translated by the same time/price delta', u && Math.abs(u.points[0].price - 54) < 1e-9 && Math.abs(u.points[1].price - 64) < 1e-9 && u.points[0].time === L.points[0].time && log.preview === null, JSON.stringify(u?.points)); }
{ const { c, log } = mk({ drawings: [L], selected: 'L1' });
  ok('press on the end handle starts a handle drag', c.pointerDown(300, 300) === true);
  c.pointerMove(400, 250); c.pointerUp(400, 250);
  const u = log.updated[0];
  ok('handle drag moves only that point (end -> bar 40, price 70); start untouched', u && Math.abs(u.points[1].price - 70) < 1e-9 && Math.abs(u.points[1].time - (T0 + 40 * M)) < 1 && u.points[0].price === 50, JSON.stringify(u?.points)); }
{ const { c, log } = mk({ drawings: [L], selected: 'L1', locked: true });
  c.pointerDown(300, 300); c.pointerMove(400, 250); c.pointerUp(400, 250);
  ok('drawingsLocked prevents dragging', log.updated.length === 0); }
{ const { c, log } = mk({ drawings: [{ ...L, locked: true }] });
  c.pointerDown(200, 325); c.pointerMove(200, 305); c.pointerUp(200, 305);
  ok('a locked drawing can be selected but not moved', log.selected[0] === 'L1' && log.updated.length === 0); }
{ const { c, log } = mk({ tool: 'eraser', drawings: [L] });
  ok('eraser deletes the drawing under the pointer', c.pointerDown(200, 325) === true && log.deleted[0] === 'L1'); }
{ const { c } = mk({ drawings: [L] });
  ok('hover cursor: pointer over a drawing, default elsewhere', c.hoverCursor(200, 325) === 'pointer' && c.hoverCursor(600, 100) === 'default'); }
{ const { c } = mk({ tool: 'trendline' }); ok('hover cursor is crosshair while a tool is armed', c.hoverCursor(5, 5) === 'crosshair'); }

// --- anchors / magnet
{ const py = (p: number) => ty(p);
  const raw = { time: T0 + 20.4 * M, price: 57.3 };
  ok('time snaps to the nearest bar inside the data', snapAnchor(raw, bars, 'off', py, ty(57.3)).time === T0 + 20 * M);
  ok('magnet off keeps the exact price', snapAnchor(raw, bars, 'off', py, ty(57.3)).price === 57.3);
  const hi = bars[20].high;
  ok('strong magnet snaps to the nearest OHLC value', [bars[20].open, bars[20].high, bars[20].low, bars[20].close].includes(snapAnchor(raw, bars, 'strong', py, ty(57.3)).price));
  ok('weak magnet snaps only when close (<=24px)', snapAnchor({ time: bars[20].time, price: hi + 0.5 }, bars, 'weak', py, ty(hi + 0.5)).price === hi && snapAnchor({ time: bars[20].time, price: hi + 20 }, bars, 'weak', py, ty(hi + 20)).price === hi + 20);
  const fut = { time: T0 + 130 * M, price: 60 };
  ok('future anchor keeps its exact time (no snap past the last bar)', snapAnchor(fut, bars, 'strong', py, ty(60)).time === fut.time); }

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

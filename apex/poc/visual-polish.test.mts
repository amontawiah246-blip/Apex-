/**
 * Unit tests for Phase 1B visual post-processor (`src/engine/visualPolish.ts`).
 * Verifies contrast, box-free structural SMC labels, deduplication, vertical collision
 * nudge preserving X anchors, box/line restraint, table theming/compaction, and zero
 * mutation of numeric plots/markers/hlines/signals.
 */
import assert from 'node:assert/strict';
import {
  contrastRatio,
  formatRgba,
  isStructuralLabelText,
  parseRgba,
  polishBoxes,
  polishLabels,
  polishLines,
  polishPineResults,
  polishTables,
  stripAlpha,
} from '../src/engine/visualPolish.ts';
import type { PineDrawings, PineExecutionResult, PineTable } from '../src/types/trading.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

const WHITE = { r: 255, g: 255, b: 255 };
const DARK_CANVAS = { r: 12, g: 14, b: 18 };

test('parseRgba / formatRgba / stripAlpha handle hex and rgba formats', () => {
  assert.deepEqual(parseRgba('#0f0'), { r: 0, g: 255, b: 0, a: 1 });
  assert.deepEqual(parseRgba('#1D4ED826'), { r: 29, g: 78, b: 216, a: 0x26 / 255 });
  assert.deepEqual(parseRgba('rgba(37, 99, 235, 0.45)'), { r: 37, g: 99, b: 235, a: 0.45 });
  assert.equal(formatRgba({ r: 29, g: 78, b: 216, a: 1 }), '#1d4ed8');
  assert.equal(formatRgba({ r: 29, g: 78, b: 216, a: 0.15 }), 'rgba(29, 78, 216, 0.15)');
  assert.equal(stripAlpha('#1D4ED826'), '#1d4ed8');
  assert.equal(stripAlpha('rgba(225, 29, 72, 0.14)'), '#e11d48');
  assert.equal(parseRgba('transparent')?.a, 0);
  assert.equal(parseRgba('not-a-color'), null);
});

test('isStructuralLabelText recognizes SMC annotations and ignores arbitrary notes', () => {
  for (const t of ['BOS', 'iBOS', 'CHoCH', 'iCHoCH', 'MSS', 'EQH', 'EQL', 'Weak High', 'Strong Low', 'BSL', 'SSL', 'PDH', 'OB', 'FVG', 'Sweep', 'Premium', 'Discount']) {
    assert.equal(isStructuralLabelText(t), true, `expected structural: ${t}`);
  }
  assert.equal(isStructuralLabelText('Buy Signal @ 46200'), false);
  assert.equal(isStructuralLabelText('Take Profit Hit'), false);
  assert.equal(isStructuralLabelText(''), false);
});

test('polishLabels strips opaque boxes from structural SMC labels and enforces >= 4.2 contrast', () => {
  const input: PineDrawings['labels'] = [
    { x: 100, y: 46000, xloc: 'bar', text: 'BOS', style: 'label_down', color: '#2563EB', textColor: '#1E3A8A' },
    { x: 120, y: 45800, xloc: 'bar', text: 'CHoCH', style: 'label_up', color: '#089981', textColor: '#A7F3D0' },
    { x: 140, y: 46200, xloc: 'bar', text: 'Weak High', style: 'label_down', color: '#999999', textColor: '#CCCCCC' },
    { x: 160, y: 45500, xloc: 'bar', text: 'CHoCH', style: 'label_down', color: '#F23645', textColor: '#FECACA' },
  ];

  const light = polishLabels(input, { isDark: false, priceSpan: 2000 });
  assert.equal(light.length, 4);
  for (const l of light) {
    assert.equal(l.style, 'style_none');
    assert.equal(l.color, undefined);
    const fg = parseRgba(l.textColor);
    assert.ok(fg, `missing textColor for ${l.text}`);
    assert.ok(contrastRatio(fg, WHITE) >= 4.2, `low light contrast for ${l.text}: ${l.textColor} -> ${contrastRatio(fg, WHITE)}`);
  }

  const dark = polishLabels(input, { isDark: true, priceSpan: 2000 });
  assert.equal(dark.length, 4);
  for (const l of dark) {
    assert.equal(l.style, 'style_none');
    assert.equal(l.color, undefined);
    const fg = parseRgba(l.textColor);
    assert.ok(fg);
    assert.ok(contrastRatio(fg, DARK_CANVAS) >= 4.2, `low dark contrast for ${l.text}: ${l.textColor} -> ${contrastRatio(fg, DARK_CANVAS)}`);
  }
});

test('polishLabels preserves semantic hue on non-compliant colors', () => {
  const res = polishLabels(
    [
      { x: 10, y: 100, xloc: 'bar', text: 'BOS', style: 'label_down', color: '#089981', textColor: '#00000000' },
      { x: 20, y: 90, xloc: 'bar', text: 'CHoCH', style: 'label_up', color: '#F23645', textColor: '#00000000' },
    ],
    { isDark: false }
  );
  // Bullish stays greenish, bearish stays reddish
  const bull = parseRgba(res[0].textColor)!;
  const bear = parseRgba(res[1].textColor)!;
  assert.ok(bull.g > bull.r, 'bullish label should stay green hue');
  assert.ok(bear.r > bear.g, 'bearish label should stay red hue');
});

test('polishLabels deduplicates exact matches and nudges colliding labels vertically while preserving X', () => {
  const input: PineDrawings['labels'] = [
    { x: 50, y: 46000, xloc: 'bar', text: 'BOS', style: 'label_down', color: '#2563EB', textColor: '#FFFFFF' },
    { x: 50, y: 46000, xloc: 'bar', text: 'BOS', style: 'label_down', color: '#2563EB', textColor: '#FFFFFF' }, // exact dup
    { x: 51, y: 46005, xloc: 'bar', text: 'EQH', style: 'label_down', color: '#2563EB', textColor: '#FFFFFF' }, // collides near x=50
  ];
  const out = polishLabels(input, { isDark: false, priceSpan: 2000 });
  assert.equal(out.length, 2, 'duplicate BOS should be removed');
  assert.equal(out[0].x, 50);
  assert.equal(out[1].x, 51, 'X anchor must NEVER move');
  assert.ok(Math.abs(out[1].y - out[0].y) >= 2000 * 0.024 * 0.85, 'colliding label should nudge vertically');
});

test('polishLabels softens non-structural pill labels and guarantees readable contrast', () => {
  const out = polishLabels(
    [{ x: 10, y: 100, xloc: 'bar', text: 'Entry Trigger', style: 'label_up', color: '#1D4ED8', textColor: '#1E3A8A' }],
    { isDark: false }
  );
  assert.equal(out[0].style, 'label_up');
  const bg = parseRgba(out[0].color)!;
  const fg = parseRgba(out[0].textColor)!;
  assert.ok(bg.a <= 0.88);
  assert.ok(contrastRatio(fg, bg) >= 4.2);
});

test('polishBoxes deduplicates, caps background/border opacity, and preserves borderWidth: 0', () => {
  const input: PineDrawings['boxes'] = [
    { left: 10, right: 40, top: 105, bottom: 100, xloc: 'bar', bgColor: 'rgba(0, 0, 255, 0.8)', borderColor: '#0000FF', borderWidth: 3 },
    { left: 10, right: 40, top: 105, bottom: 100, xloc: 'bar', bgColor: 'rgba(0, 0, 255, 0.8)', borderColor: '#0000FF', borderWidth: 3 }, // exact dup
    { left: 20, right: 50, top: 112, bottom: 108, xloc: 'bar', bgColor: 'rgba(242, 54, 69, 0.65)', borderWidth: 0 },
  ];

  const light = polishBoxes(input, { isDark: false });
  assert.equal(light.length, 2);
  assert.ok((parseRgba(light[0].bgColor)?.a ?? 1) <= 0.11);
  assert.ok((parseRgba(light[0].borderColor)?.a ?? 1) <= 0.32);
  assert.equal(light[0].borderWidth, 1);
  assert.equal(light[1].borderWidth, 0);
  assert.equal(light[1].borderColor, undefined);
  assert.ok((parseRgba(light[1].bgColor)?.a ?? 1) <= 0.11);

  const dark = polishBoxes(input, { isDark: true });
  assert.ok((parseRgba(dark[0].bgColor)?.a ?? 1) <= 0.14);
  assert.ok((parseRgba(dark[0].borderColor)?.a ?? 1) <= 0.36);
});

test('polishLines deduplicates, caps thickness <= 1.25, and preserves coordinates', () => {
  const input: PineDrawings['lines'] = [
    { x1: 10, y1: 100, x2: 30, y2: 100, xloc: 'bar', color: '#0000FF', width: 4, style: 'dashed' },
    { x1: 10, y1: 100, x2: 30, y2: 100, xloc: 'bar', color: '#0000FF', width: 4, style: 'dashed' },
  ];
  const out = polishLines(input, { isDark: false });
  assert.equal(out.length, 1);
  assert.equal(out[0].x1, 10);
  assert.equal(out[0].x2, 30);
  assert.equal(out[0].y1, 100);
  assert.equal(out[0].y2, 100);
  assert.equal(out[0].style, 'dashed');
  assert.ok((out[0].width ?? 99) <= 1.25);
});

test('polishTables adapts dark table for light theme and compacts text on mobile', () => {
  const tables: PineTable[] = [
    {
      position: 'top_right',
      columns: 2,
      rows: 1,
      bgColor: '#111111',
      frameColor: '#333333',
      frameWidth: 2,
      borderColor: '#444444',
      borderWidth: 2,
      cells: [[
        { text: 'Trend', textColor: '#E5E7EB', bgColor: '#1F2937', size: 'large' },
        { text: 'Bullish', textColor: '#A7F3D0', bgColor: '#065F46', size: 'normal' },
      ]],
    },
  ];
  const lightDesktop = polishTables(tables, { isDark: false, isCompact: false })!;
  assert.equal(lightDesktop[0].bgColor, 'rgba(255, 255, 255, 0.90)');
  assert.equal(lightDesktop[0].frameWidth, 1);
  assert.equal(lightDesktop[0].borderWidth, 1);
  // Light text on white table gets adjusted to dark readable ink
  assert.ok(contrastRatio(parseRgba(lightDesktop[0].cells[0][0]!.textColor)!, WHITE) >= 4.0);
  assert.ok(contrastRatio(parseRgba(lightDesktop[0].cells[0][1]!.textColor)!, WHITE) >= 4.0);

  const mobile = polishTables(tables, { isDark: true, isCompact: true })!;
  assert.equal(mobile[0].bgColor, 'rgba(24, 24, 28, 0.86)');
  assert.equal(mobile[0].cells[0][0]!.size, 'small');
  assert.equal(mobile[0].cells[0][1]!.size, 'small');
});

test('polishPineResults is pure and never mutates input or alters numeric plots/markers/hlines', () => {
  const original: PineExecutionResult[] = [
    {
      scriptId: 'smc-test',
      scriptName: 'SMC Test',
      isStrategy: false,
      bgColors: [],
      plots: [{ name: 'Basis', style: 'line', color: '#2563EB', lineWidth: 1, pane: 'main', values: [100, 105] }],
      markers: [{ time: 2, price: 105, side: 'buy', color: '#089981', text: 'BUY' }],
      hlines: [{ price: 100, color: '#999', title: 'Pivot', pane: 'main' }],
      drawings: {
        labels: [{ x: 1, y: 105, xloc: 'bar', text: 'BOS', style: 'label_down', color: '#0000FF', textColor: '#000000' }],
        boxes: [{ left: 0, right: 2, top: 104, bottom: 101, xloc: 'bar', bgColor: 'rgba(0,0,255,0.7)', borderWidth: 2 }],
        lines: [{ x1: 0, y1: 105, x2: 2, y2: 105, xloc: 'bar', color: '#0000FF', width: 3 }],
        tables: [],
      },
    },
  ];
  const snapshot = JSON.stringify(original);
  const polished = polishPineResults(original, { isDark: false, isCompact: false, priceSpan: 50 });

  assert.equal(JSON.stringify(original), snapshot, 'input must never be mutated');
  assert.deepEqual(polished[0].plots, original[0].plots);
  assert.deepEqual(polished[0].markers, original[0].markers);
  assert.deepEqual(polished[0].hlines, original[0].hlines);
  assert.equal(polished[0].drawings!.labels[0].style, 'style_none');
  assert.ok((parseRgba(polished[0].drawings!.boxes[0].bgColor)?.a ?? 1) <= 0.11);
});

console.log(`\nALL ${passed} visual-polish tests passed.`);

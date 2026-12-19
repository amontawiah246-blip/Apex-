// UNIT tests for overlay data builders and time mapping inverse (pure; no browser/library).
import { alignCompare, candleStyles, hexToRgba } from '../src/components/chart/lwc/overlayData';
import { timeToLogicalIndex, logicalIndexToTime } from '../src/components/chart/lwc/timeMapping';
import { computeHeikinAshi } from '../src/engine/chartTransforms';
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = '') => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, x); } };
const M = 60_000, T0 = 1_700_000_000_000;
const mk = (i: number, close: number, vol = 10, open = close - 1): any => ({ time: T0 + i * M, open, high: close + 1, low: open - 1, close, volume: vol, closed: true });

// compare
const main = [mk(0, 100), mk(1, 102), mk(2, 104), mk(3, 106)];
const cmp = [mk(1, 20), mk(2, 21), mk(3, 22)];
const a = alignCompare(main, cmp);
ok('compare: no value before the compare symbol starts', a[0] === null);
ok('compare: anchored at first common bar (starts on main close 102)', Math.abs(a[1]! - 102) < 1e-9);
ok('compare: later values scale by cmp ratio', Math.abs(a[2]! - 102 * (21 / 20)) < 1e-9 && Math.abs(a[3]! - 102 * (22 / 20)) < 1e-9);
ok('compare: no overlap at all -> all null', alignCompare(main, [mk(50, 5)]).every((v) => v === null));
ok('compare: empty compare -> all null', alignCompare(main, []).every((v) => v === null));

// colours
ok('hexToRgba #RRGGBB', hexToRgba('#089981', 0.5) === 'rgba(8,153,129,0.5)');
ok('hexToRgba #RGB', hexToRgba('#fff', 1) === 'rgba(255,255,255,1)');
ok('hexToRgba leaves non-hex untouched', hexToRgba('rgb(1,2,3)', 0.5) === 'rgb(1,2,3)');
const C = { bullBody: '#00ff00', bearBody: '#ff0000', bullBorder: '#00aa00', bearBorder: '#aa0000', bullWick: '#00bb00', bearWick: '#bb0000' };
const hb = candleStyles([mk(0, 101, 1, 100), mk(1, 99, 1, 100)], 'hollow', C);
ok('hollow: bullish body transparent with bull border/wick, bearish untouched', hb[0].color === 'rgba(0,0,0,0)' && hb[0].borderColor === '#00aa00' && hb[0].wickColor === '#00bb00' && Object.keys(hb[1]).length === 0);
const vb = candleStyles([mk(0, 101, 100, 100), mk(1, 99, 10, 100)], 'volume_candles', C);
ok('volume candles: loudest bar fully opaque, quiet bar more transparent', vb[0].color!.endsWith(',1)') && Number(vb[1].color!.match(/,([\d.]+)\)$/)![1]) < 1);
ok('volume candles: zero volume everywhere -> no overrides', candleStyles([mk(0, 1, 0)], 'volume_candles', C)[0].color === undefined);

// heikin-ashi keeps 1:1 bars and times (required so indicators/drawings stay aligned)
const src = Array.from({ length: 50 }, (_, i) => mk(i, 100 + Math.sin(i / 4) * 5));
const ha = computeHeikinAshi(src);
ok('heikin-ashi: same length and same timestamps as the source bars', ha.length === src.length && ha.every((b, i) => b.time === src[i].time));

// inverse time mapping
const times = Array.from({ length: 100 }, (_, i) => T0 + i * M);
for (const t of [times[0] - 5 * M, times[0], times[10] + 0.25 * M, times[77], times[99] + 9 * M]) {
  const back = logicalIndexToTime(times, timeToLogicalIndex(times, t, M), M);
  ok(`time -> index -> time round trip (${((t - T0) / M).toFixed(2)} bars)`, Math.abs(back - t) < 1e-6, String(back - t));
}
ok('index 12.5 -> halfway between bars 12 and 13', logicalIndexToTime(times, 12.5, M) === T0 + 12.5 * M);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

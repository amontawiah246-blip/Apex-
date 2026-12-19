import { advanceReplay, buildReplayBars, lastCompletedBar, nextBarTime, intrabarStepMs, intrabarSupported } from '../src/utils/replay';
let pass = 0, fail = 0;
const ok = (n: string, c: boolean) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); };
const M = 60_000, TF = 15 * M;
const mk = (t: number, o: number, h: number, l: number, c: number): any => ({ time: t, open: o, high: h, low: l, close: c, volume: 10, closed: true });
// Friday candles, then a weekend gap, then Monday candles
const fri = 1_700_000_000_000 - (1_700_000_000_000 % TF);
const bars = [mk(fri, 1, 2, 0.5, 1.5), mk(fri + TF, 1.5, 3, 1, 2), mk(fri + 3 * 24 * 3600_000, 2, 2.5, 1.8, 2.2), mk(fri + 3 * 24 * 3600_000 + TF, 2.2, 2.4, 2, 2.3)];

ok('next candle skips the weekend gap in one step', advanceReplay(bars, fri + TF, TF, false).cutoff === bars[2].time);
ok('step to the last candle reports end', advanceReplay(bars, bars[2].time, TF, false).atEnd === true);
ok('no step past the last candle', advanceReplay(bars, bars[3].time, TF, false).cutoff === null);
ok('nextBarTime null on newest', nextBarTime(bars, bars[3].time) === null);
ok('intrabar step is 1m on a 15m chart', intrabarStepMs(TF) === M);
ok('intrabar steps never cross into the next candle', advanceReplay(bars, fri + TF - M, TF, true).cutoff === fri + TF);
ok('intrabar step stays inside the candle', advanceReplay(bars, fri, TF, true).cutoff === fri + M);
ok('intrabar stops on the last candle', advanceReplay(bars, bars[3].time + TF - M, TF, true).cutoff === null);
ok('intrabar support 1m=no 15m=yes 1d=no', !intrabarSupported(M) && intrabarSupported(TF) && !intrabarSupported(24 * 60 * M));

const subs = [mk(fri + TF, 1.5, 1.7, 1.4, 1.6), mk(fri + TF + M, 1.6, 2.9, 1.5, 2.8), mk(fri + TF + 2 * M, 2.8, 3, 2.7, 2.9)];
const shownNormal = buildReplayBars(bars, fri + TF + M, TF, false, []);
ok('normal replay shows whole candle', shownNormal.length === 2 && shownNormal[1].high === 3);
const shown = buildReplayBars(bars, fri + TF + M, TF, true, subs);
ok('intrabar candle only knows the minutes so far (no future high)', shown[1].high === 2.9 && shown[1].close === 2.8 && shown[1].open === 1.5);
const flat = buildReplayBars(bars, fri + TF + M, TF, true, []);
ok('without sub candles the forming candle is flat at its open', flat[1].high === 1.5 && flat[1].low === 1.5 && flat[1].close === 1.5);
ok('older candles are untouched in intrabar mode', shown[0].high === 2);
ok('completed candle at an intrabar cutoff is the previous one', lastCompletedBar(bars, fri + TF + M, TF, true)?.time === fri);
ok('completed candle when cutoff sits on a candle open', lastCompletedBar(bars, bars[2].time, TF, true)?.time === fri + TF);
ok('normal mode: newest visible candle counts as completed', lastCompletedBar(bars, fri + TF, TF, false)?.time === fri + TF);
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

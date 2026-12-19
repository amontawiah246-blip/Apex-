// Custom timeframes (45m) are built from 15m candles: history must be paged and the live candle seeded.
(globalThis as any).window = globalThis; (globalThis as any).addEventListener = () => {}; (globalThis as any).removeEventListener = () => {};
const M15 = 900_000;
const NOW = Math.floor(Date.now() / (3 * M15)) * 3 * M15 + 2 * M15 + 1000; // inside the 3rd 15m part of a 45m candle
const bucket = (t: number) => Math.floor(t / (3 * M15)) * 3 * M15;
const base = (t: number) => 100 + ((t / M15) % 50);                // deterministic price
const row = (t: number) => [t, String(base(t)), String(base(t) + 2), String(base(t) - 2), String(base(t) + 1), '10', t + M15 - 1];
const HISTORY_START = NOW - 5000 * M15;
(globalThis as any).fetch = async (url: string) => {
  const u = new URL(url);
  const limit = Number(u.searchParams.get('limit'));
  const end = u.searchParams.get('endTime') ? Number(u.searchParams.get('endTime')) : NOW;
  let last = Math.floor(Math.min(end, NOW) / M15) * M15;
  const rows: any[] = [];
  for (let i = 0; i < limit && last >= HISTORY_START; i++, last -= M15) rows.unshift(row(last));
  return { ok: true, status: 200, json: async () => rows };
};
class FakeWS { static last: FakeWS; onopen: any; onmessage: any; onclose: any; onerror: any; readyState = 1; static OPEN = 1;
  constructor(public url: string) { FakeWS.last = this; setTimeout(() => this.onopen?.(), 5); } close() {} }
(globalThis as any).WebSocket = FakeWS;

import { fetchBinanceKlines, subscribeBinanceKline } from '../src/services/binanceApi';
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, extra = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${extra}`); };

(async () => {
  const bars = await fetchBinanceKlines('TESTUSDT', '45m', 500);
  ok('45m history returns the 500 candles asked for (old code returned ~111)', bars.length === 500, `got ${bars.length}`);
  const complete = bars.slice(0, -1).every((b) => b.volume === 30);
  ok('every older candle is built from all 3 parts', complete);
  ok('candle open is the first part open', bars[10].open === base(bars[10].time));
  const older = await fetchBinanceKlines('TESTUSDT', '45m', 200, bars[0].time - 1);
  ok('older page ends right before the loaded history', older[older.length - 1].time < bars[0].time && older.length === 200);
  ok('older page first candle complete too', older[0].volume === 30);

  // live: open the chart in the middle of the bucket
  const got: any[] = [];
  const unsub = subscribeBinanceKline('TESTUSDT', '45m', (b) => got.push(b));
  await new Promise((r) => setTimeout(r, 60));
  const partTime = Math.floor(NOW / M15) * M15; // newest 15m part
  FakeWS.last.onmessage({ data: JSON.stringify({ k: { t: partTime, o: base(partTime), h: base(partTime) + 2, l: base(partTime) - 2, c: base(partTime) + 1, v: '10', x: false } }) });
  await new Promise((r) => setTimeout(r, 30));
  const live = got[got.length - 1];
  const start = bucket(NOW);
  ok('live candle keeps the true open of the whole 45m candle', live && live.open === base(start), `open ${live?.open} expected ${base(start)}`);
  ok('live candle volume counts all parts so far', live && live.volume === 10 * ((partTime - start) / M15 + 1), `vol ${live?.volume}`);
  unsub();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

import { CsvBarParser, aggregate, ROW, parseTimeCells } from '../src/utils/historyCsv';
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, extra = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${c ? '' : extra}`); };
const parse = (txt: string, off = 0, chunk = 17) => { const p = new CsvBarParser(off, 4); for (let i = 0; i < txt.length; i += chunk) p.push(txt.slice(i, i + chunk)); return p.finish(); };

// HistData: EST (UTC-5) 1-minute, semicolon
const hd = '20200102 180000;1523.10;1523.50;1522.90;1523.30;0\n20200102 180100;1523.30;1524.00;1523.20;1523.90;0\n20200102 180200;1523.90;1524.10;1523.70;1523.80;0\n';
const a = parse(hd, -300);
ok('histdata format', a.format === 'histdata' && a.count === 3, JSON.stringify(a));
ok('histdata EST -> UTC (18:00 EST = 23:00 UTC)', a.first === Date.UTC(2020, 0, 2, 23, 0, 0));
ok('base timeframe 1m', a.baseTfMs === 60000, String(a.baseTfMs));

// MT5 export: tab separated, <DATE> <TIME>, broker UTC+2
const mt = '<DATE>\t<TIME>\t<OPEN>\t<HIGH>\t<LOW>\t<CLOSE>\t<TICKVOL>\t<VOL>\t<SPREAD>\n2020.01.02\t01:00:00\t1520.1\t1521\t1519\t1520.5\t100\t0\t20\n2020.01.02\t02:00:00\t1520.5\t1522\t1520\t1521.5\t90\t0\t20\n2020.01.02\t03:00:00\t1521.5\t1523\t1521\t1522.5\t80\t0\t20\n';
const b = parse(mt, 120);
ok('mt5 format + header skipped', b.format === 'mt5' && b.count === 3 && b.skippedLines === 0, JSON.stringify(b));
ok('mt5 broker +2h -> UTC', b.first === Date.UTC(2019, 11, 31 + 1, 23, 0, 0));
ok('base timeframe 1h', b.baseTfMs === 3600000);

// MT4 history centre: comma with date,time as separate cells
const m4 = '2020.01.02,00:00,1520.1,1521,1519,1520.5,100\n2020.01.02,00:15,1520.5,1522,1520,1521.5,90\n2020.01.02,00:30,1521.5,1523,1521,1522.5,80\n';
const c = parse(m4); ok('mt4 date,time cells', c.count === 3 && c.first === Date.UTC(2020, 0, 2) && c.baseTfMs === 900000);

// Dukascopy export
const dk = 'Gmt time,Open,High,Low,Close,Volume\n02.01.2020 00:00:00.000,1520.1,1521,1519,1520.5,10.5\n02.01.2020 00:05:00.000,1520.5,1522,1520,1521.5,9\n02.01.2020 00:10:00.000,1521.5,1523,1521,1522.5,8\n';
const d = parse(dk); ok('dukascopy', d.format === 'dukascopy' && d.count === 3 && d.first === Date.UTC(2020, 0, 2) && d.baseTfMs === 300000, JSON.stringify(d));

// TradingView-style export: epoch seconds, newest first -> sorted
const tv = 'time,open,high,low,close,Volume\n1577923200,3,4,2,3.5,1\n1577836800,1,2,0.5,1.5,1\n1577833200,0.5,1.2,0.4,1,1\n';
const e = parse(tv); ok('epoch seconds + reverse order sorted', e.count === 3 && e.first === 1577833200000 && e.last === 1577923200000 && e.format === 'epoch');

// ISO with explicit offset beats the chosen offset
const iso = 'Date,Open,High,Low,Close\n2020-01-02T10:00:00+02:00,1,2,0.5,1.5\n2020-01-02T11:00:00+02:00,1.5,2,1,1.8\n2020-01-02T12:00:00+02:00,1.8,2.5,1.7,2\n';
const f = parse(iso, -300); ok('iso with offset ignores chosen offset', f.first === Date.UTC(2020, 0, 2, 8, 0, 0));

// duplicates and a high < low line are repaired
const dup = '20200102 180000;1;2;0.5;1.5;0\n20200102 180000;1;3;0.5;2;0\n20200102 180100;2;1;3;2.5;0\n';
const g = parse(dup, 0); ok('duplicate time keeps the later line', g.count === 2 && g.data[2] === 3);
ok('swapped high/low repaired', g.data[ROW + 2] >= g.data[ROW + 3] && g.data[ROW + 2] >= 3);

// aggregate 1m -> 5m: only full buckets, correct OHLC
const mins: number[] = []; const t0 = Date.UTC(2020, 0, 6, 0, 0, 0);
for (let i = 0; i < 17; i++) mins.push(t0 + i * 60000, 100 + i, 101 + i, 99 + i, 100.5 + i, 1);
const agg = aggregate(Float64Array.from(mins.flatMap((v, i) => [v]).length ? (() => { const arr: number[] = []; for (let i = 0; i < 17; i++) arr.push(t0 + i * 60000, 100 + i, 101 + i, 99 + i, 100.5 + i, 1); return arr; })() : []), 60000, 300000);
ok('aggregate keeps 3 full 5m buckets of 17 minutes', agg.length / ROW === 3, String(agg.length / ROW));
ok('aggregate OHLC', agg[1] === 100 && agg[2] === 105 && agg[3] === 99 && agg[4] === 104.5 && agg[5] === 5, Array.from(agg.slice(0, 6)).join(','));
// starts mid-bucket: first partial bucket dropped
const mid: number[] = []; for (let i = 2; i < 12; i++) mid.push(t0 + i * 60000, 1, 2, 0.5, 1.5, 1);
ok('mid-bucket start dropped', aggregate(Float64Array.from(mid), 60000, 300000).length / ROW === 1);
ok('parseTimeCells rejects text', Number.isNaN(parseTimeCells('Open').ms));

// a big file: 6 years of 1-hour gold in chunks of 1000 chars
let big = ''; const start = Date.UTC(2020, 0, 1); let nb = 0;
for (let i = 0; i < 6 * 365 * 24; i++) { const t = new Date(start + i * 3600000); if (t.getUTCDay() === 6) continue; big += `${t.getUTCFullYear()}.${String(t.getUTCMonth() + 1).padStart(2, '0')}.${String(t.getUTCDate()).padStart(2, '0')},${String(t.getUTCHours()).padStart(2, '0')}:00,1500,1501,1499,1500.5,1\n`; nb++; }
const t1 = Date.now(); const bigR = parse(big, 0, 1000); const dt = Date.now() - t1;
ok(`6y of 1h parses (${nb} lines, ${dt}ms)`, bigR.count === nb && bigR.baseTfMs === 3600000);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);

// Builds src/utils/dukascopyCatalog.json from the dukascopy-node instrument list (run after upgrading dukascopy-node).
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { instrumentMetaData: meta } = require('dukascopy-node');

const FIAT = new Set('aed aud cad chf cnh czk dkk eur gbp hkd huf ils jpy mxn nok nzd pln ron sar sek sgd thb try usd zar rub brl'.split(' '));
const METALS = ['xau', 'xag', 'xpt', 'xpd'];
const category = (id) => {
  if (/idx[a-z]{3}$/.test(id)) return 'index';
  if (/cmd[a-z]{3}$/.test(id)) return 'commodity';
  if (METALS.some((m) => id.startsWith(m)) && id.length === 6 && (FIAT.has(id.slice(3)) || METALS.includes(id.slice(3)))) return 'metal';
  if (id.length === 6 && FIAT.has(id.slice(0, 3)) && FIAT.has(id.slice(3))) return 'forex';
  if (/ vs /i.test(meta[id].description || '') && !FIAT.has(id.slice(0, 3)) && !/\d/.test(id)) return 'crypto'; // "Bitcoin vs US Dollar"
  return 'stock';
};
const day = (s) => (s ? String(s).slice(0, 10) : '');
const rows = Object.entries(meta).map(([id, m]) => [id, m.name, m.description || '', category(id), day(m.startDayForMinuteCandles), day(m.startMonthForHourlyCandles), day(m.startYearForDailyCandles)]);
writeFileSync(new URL('../src/utils/dukascopyCatalog.json', import.meta.url), JSON.stringify(rows));
const count = {}; for (const r of rows) count[r[3]] = (count[r[3]] || 0) + 1;
console.log(rows.length, 'instruments', count);

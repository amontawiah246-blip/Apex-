import { readFileSync } from 'fs';
import { executePineScriptTs } from '../src/engine/pineTsAdapter';
const bars: any[] = []; let p = 100;
for (let i = 0; i < 600; i++) { const o = p, c = o + Math.sin(i / 9) * 2; bars.push({ time: 1700000000000 + i * 3600000, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 1, closed: true }); p = c; }
const t = Date.now(); const r = await executePineScriptTs('x', 'x', readFileSync(process.argv[2], 'utf8'), bars, { timeframe: '60', timeoutMs: 3000 });
console.log('done', Date.now() - t, 'ms', r.error ?? 'ok');

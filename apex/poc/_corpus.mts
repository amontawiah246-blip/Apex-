import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';
import { executePineScriptTs } from '../src/engine/pineTsAdapter';
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.pine') ? [p] : []; });
const files = [...walk('/home/claude/x_OpenPineScript/examples'), ...walk('/home/claude/x_pineforge-engine/tests')];
const bars: any[] = []; let p = 100;
for (let i = 0; i < 600; i++) { const o = p, c = o + Math.sin(i / 9) * 2 + Math.cos(i / 3); bars.push({ time: 1700000000000 + i * 3600000, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 100 + i, closed: true }); p = c; }
const res: any[] = []; let skipped = 0; const realLog = console.log; console.log = () => {};
for (const f of files) {
  const code = readFileSync(f, 'utf8');
  const v = /@version\s*=\s*(\d+)/.exec(code)?.[1];
  if (v !== '5' && v !== '6') { skipped++; continue; }
  if (/^\s*import\s/m.test(code) || /^\s*library\s*\(/m.test(code)) { skipped++; continue; }
  writeFileSync('/tmp/corpus.cur', f);
  const t = Date.now();
  const r = await executePineScriptTs('c', 'c', code, bars, { timeframe: '60', symbol: 'TEST', timeoutMs: 6000 });
  if (res.length % 5 === 0) writeFileSync('/tmp/corpus.json', JSON.stringify(res));
  res.push({ f: f.replace('/home/claude/', ''), ok: !r.error, err: r.error?.slice(0, 120), ms: Date.now() - t, strat: r.isStrategy });
}
writeFileSync('/tmp/corpus.json', JSON.stringify(res)); console.log = realLog; writeFileSync('/tmp/corpus.done','1');
const okN = res.filter((r) => r.ok).length;
console.log(`tried ${res.length} (skipped ${skipped} non-v5/v6 or library/import): ok ${okN} = ${(okN / res.length * 100).toFixed(1)}%`);
const reasons = new Map<string, number>();
for (const r of res.filter((r) => !r.ok)) { const k = (r.err ?? '').replace(/["'][^"']*["']/g, '"…"').replace(/\d+/g, 'N').slice(0, 70); reasons.set(k, (reasons.get(k) ?? 0) + 1); }
console.log([...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${n}  ${k}`).join('\n'));

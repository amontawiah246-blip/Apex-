import type { Bar, ChartSlotConfig, CustomScript, DrawingObject, PineExecutionResult } from '../types/trading';

export const PINE_SYSTEM_PROMPT = `You are the Pine Script assistant built into ApexChart, a TradingView-style charting app.
You write, fix and explain Pine Script v6 indicators and strategies. The app compiles them with a PineTS-based engine and shows them on the user's live chart.

Rules:
- Reply with ONE complete script inside a single \`\`\`pine fenced block (always the whole script, never a diff or fragment), starting with //@version=6 and indicator(...) or strategy(...).
- The app applies the script to the editor and runs it automatically, then sends you the compile result and chart state. If it reports an error, return the full corrected script.
- Supported: ta.*, math.*, str.*, input.*, color.*, plot, plotshape, plotchar, bgcolor, hline, alertcondition/alert, strategy.entry/exit/close, user functions, var/varip, loops, arrays/matrices (basic), line.new/box.new/label.new. request.security is limited. Avoid unsupported built-ins.
- Prefer overlay=true for price-based tools. Give every input a clear title. Use color.new() for transparency.
- Keep explanations to a few short sentences. No filler. If the request is only a question, answer it without a code block.
- Ground statements about the chart in the CHART STATE you are given; do not invent values.`;

const fmt = (n: number | null | undefined, d = 5) => (n == null || !isFinite(n) ? 'na' : Number(n.toPrecision(d)).toString());

export function extractPine(text: string): string | null {
  const re = /```[ \t]*(?:pine(?:script|-script)?|pinescript|js|javascript)?[ \t]*\r?\n([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  let found: string | null = null;
  while ((m = re.exec(text))) {
    const c = m[1].trim();
    if (/\/\/\s*@version|^\s*(indicator|strategy)\s*\(/m.test(c)) found = c + '\n';
  }
  return found;
}

export function describeRun(r: PineExecutionResult | null): string {
  if (!r) return 'No result came back from the engine (the script may not be on the chart). Make sure it compiles.';
  if (r.error) {
    const logs = (r.logs || []).filter((l) => l.level === 'error').map((l) => l.text).join('\n');
    return `COMPILE/RUNTIME ERROR: ${r.error}${logs && !r.error.includes(logs) ? `\n${logs}` : ''}`;
  }
  const out: string[] = [`Compiled OK (${r.isStrategy ? 'strategy' : 'indicator'} "${r.scriptName}").`];
  r.plots.forEach((p) => {
    const vals = p.values.filter((v): v is number => v != null && isFinite(v));
    const last = p.values.length ? p.values[p.values.length - 1] : null;
    out.push(`- plot "${p.name}" (${p.pane}): ${vals.length}/${p.values.length} bars have values, last=${fmt(last)}${vals.length ? `, min=${fmt(Math.min(...vals))}, max=${fmt(Math.max(...vals))}` : ' (ALL NA - probably a bug)'}`);
  });
  if (!r.plots.length && !r.markers.length && !r.drawings) out.push('- WARNING: nothing is drawn (no plots, markers or drawings).');
  if (r.markers.length) out.push(`- ${r.markers.length} signal markers; last: ${r.markers.slice(-3).map((m) => `${m.side}@${fmt(m.price)} "${m.text}"`).join(', ')}`);
  if (r.alerts?.length) out.push(`- ${r.alerts.length} alerts fired`);
  if (r.hlines.length) out.push(`- hlines: ${r.hlines.map((h) => `${h.title || ''}@${fmt(h.price)}`).join(', ')}`);
  if (r.strategy) {
    const s = r.strategy;
    out.push(`- strategy: net ${fmt(s.netProfit, 6)} (${fmt(s.netProfitPercent, 4)}%), ${s.totalTrades} trades, win rate ${fmt(s.winRate, 4)}%, profit factor ${fmt(s.profitFactor, 3)}, max DD ${fmt(s.maxDrawdownPercent, 4)}%${s.totalTrades === 0 ? ' (ZERO TRADES - check entry conditions)' : ''}`);
  }
  (r.logs || []).filter((l) => l.level !== 'error').slice(0, 6).forEach((l) => out.push(`- log ${l.level}: ${l.text}`));
  return out.join('\n');
}


/**
 * A short overview of everything that is loaded (years of candles can be 150,000+ bars): the span, one line per
 * year and the last 6 monthly closes. Loops only; never spreads the array into Math.max.
 */
export function summariseHistory(bars: Bar[]): string[] {
  if (bars.length < 500) return [];
  const years = new Map<number, { o: number; h: number; l: number; c: number; n: number }>();
  const months = new Map<string, number>();
  for (const b of bars) {
    const d = new Date(b.time), y = d.getUTCFullYear();
    const cur = years.get(y);
    if (!cur) years.set(y, { o: b.open, h: b.high, l: b.low, c: b.close, n: 1 });
    else { if (b.high > cur.h) cur.h = b.high; if (b.low < cur.l) cur.l = b.low; cur.c = b.close; cur.n++; }
    months.set(`${y}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`, b.close);
  }
  const out: string[] = [];
  out.push(`Loaded history: ${new Date(bars[0].time).toISOString().slice(0, 10)} to ${new Date(bars[bars.length - 1].time).toISOString().slice(0, 10)} (${bars.length} bars).`);
  out.push('Per year (open > close, change, high / low, bars):');
  for (const [y, v] of [...years].sort((a, b) => a[0] - b[0]).slice(-12)) {
    out.push(`${y}: ${fmt(v.o)} > ${fmt(v.c)} (${v.o ? fmt(((v.c - v.o) / v.o) * 100, 3) : '0'}%), ${fmt(v.h)} / ${fmt(v.l)}, ${v.n}`);
  }
  out.push(`Last month closes: ${[...months].slice(-6).map(([m, c]) => `${m} ${fmt(c)}`).join(', ')}`);
  return out;
}

export function buildChartContext(a: {
  slot: ChartSlotConfig; bars: Bar[]; scripts: CustomScript[]; results: PineExecutionResult[];
}): string {
  const { slot, bars, scripts, results } = a;
  const L: string[] = [];
  L.push(`Symbol: ${slot.displayName} (${slot.symbol}, ${slot.provider}) | timeframe ${slot.timeframe} | chart type ${slot.chartType} | ${bars.length} bars loaded`);
  if (bars.length) {
    const last = bars[bars.length - 1];
    const recent = bars.slice(-200);
    const hi = Math.max(...recent.map((b) => b.high));
    const lo = Math.min(...recent.map((b) => b.low));
    L.push(`Last bar ${new Date(last.time).toISOString()}: O ${fmt(last.open)} H ${fmt(last.high)} L ${fmt(last.low)} C ${fmt(last.close)} V ${fmt(last.volume, 4)}`);
    L.push(`Last ${recent.length} bars range: high ${fmt(hi)} / low ${fmt(lo)}`);
    summariseHistory(bars).forEach((l) => L.push(l));
    L.push('Recent bars (time,O,H,L,C):');
    bars.slice(-25).forEach((b) => L.push(`${new Date(b.time).toISOString().slice(5, 16)},${fmt(b.open)},${fmt(b.high)},${fmt(b.low)},${fmt(b.close)}`));
  }
  const inds = slot.indicators || [];
  L.push(inds.length ? `Built-in indicators: ${inds.map((i) => `${i.name}${i.visible ? '' : ' (hidden)'} ${JSON.stringify(i.params)}`).join('; ')}` : 'Built-in indicators: none');
  const drawings: DrawingObject[] = slot.drawings || [];
  if (drawings.length) {
    const c: Record<string, number> = {};
    drawings.forEach((d) => { c[d.type] = (c[d.type] || 0) + 1; });
    L.push(`Drawings: ${Object.entries(c).map(([k, v]) => `${v} ${k}`).join(', ')}`);
  }
  const onChart = scripts.filter((s) => s.enabledOnSlots.includes(slot.id));
  L.push(onChart.length ? 'Pine scripts on this chart:' : 'Pine scripts on this chart: none');
  onChart.forEach((s) => {
    const r = results.find((x) => x.scriptId === s.id);
    L.push(`- "${s.name}": ${r ? describeRun(r).split('\n').join('\n  ') : 'no result yet'}`);
  });
  return L.join('\n');
}

/** Added to the system prompt when the chat contains a YouTube video. Same rules for every provider. */
const VIDEO_COMMON = `
The trader attached a YouTube video. Treat it as the SOURCE of the strategy, not as inspiration.
- Never invent rules the presenter did not give. Before the script, list "Rules from the video" as short bullets and tag each one (stated) or (assumed). Cite the moment it comes from as [m:ss] when you can.
- Where the presenter relies on discretion ("draw support by eye", "when it looks strong"), choose the closest objective, codeable definition and say what you chose.
- If the video covers several setups, build the main one, or the one the trader names, and say which you picked.
- If something that matters (timeframe, instrument, stop placement, risk) is missing, use a sensible default, mark it (assumed) and expose it as an input.
- You may get screenshots from the video instead of the video itself. They show the chart, indicator names and settings, timeframes and entry candles: read exact numbers off them, and trust them over auto-captions. Do not describe what happens between two screenshots.
- If you were told the transcript is missing and you can neither watch the video nor see screenshots from it, say so and stop. Do not guess its content.`;

export const VIDEO_RULES_INDICATOR = `${VIDEO_COMMON}
- Build what the video uses as a Pine v6 indicator(): draw the tools (zones, levels, structure, moving averages, etc.) and mark entry/exit signals with plotshape plus alertcondition. Do not write a strategy() unless the trader asks.
- After it runs, tell the trader they can open the Backtest tab and attach the same video link to test the rules with trades and statistics.`;

export const VIDEO_RULES_BACKTEST = `${VIDEO_COMMON}
- Build the video's entry, exit, stop and target rules as a strategy(). Keep the video's own rules; do not "improve" them silently. If you think a rule is flawed, say so after the results instead.
- When you read the results, compare them with what the presenter claims. If the backtest does not reproduce the claims, say so plainly. One video, one symbol and one period prove nothing.`;

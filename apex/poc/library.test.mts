import { libraryOverview, lookupLibrary, trimToRelevant, libraryBudget, recognise, namedScripts, type LibraryScript } from '../src/engine/libraryContext';
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, extra = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + extra}`); };

const smc: LibraryScript = { id: 'a', name: 'LuxAlgo Smart Money Concepts', kind: 'indicator', description: 'Market structure with BOS, CHoCH, order blocks and fair value gaps.', code: `//@version=5
indicator("Smart Money Concepts [LuxAlgo]", overlay=true)
showBOS = input.bool(true, "Show BOS")
showCHoCH = input.bool(true, "Show CHoCH")
showOB = input.bool(true, "Order Blocks")

f_swing(len) =>
    ta.pivothigh(high, len, len)

bullBOS = close > f_swing(5)
bullCHoCH = bullBOS and close[1] < open[1]
// order block
var orderBlocks = array.new_box()
if bullCHoCH
    box.new(bar_index, high, bar_index+5, low)
` };
const sr: LibraryScript = { id: 'b', name: 'Support Resistance Pro', kind: 'indicator', description: 'Pivot based support and resistance levels.', code: `//@version=6
indicator("SR Pro", overlay=true)
len = input.int(10, "Pivot length")
supportLevel = ta.pivotlow(low, len, len)
resistanceLevel = ta.pivothigh(high, len, len)
plot(supportLevel, "Support")
plot(resistanceLevel, "Resistance")
` };
const rsiOnly: LibraryScript = { id: 'c', name: 'My RSI', code: `//@version=6\nindicator("RSI")\nplot(ta.rsi(close,14))` };

// The trader's way: file named "SMC" + TradingView description pasted under it. Code deliberately has none of the concept words.
const tv: LibraryScript = { id: 'tv', name: 'SMC', kind: 'indicator', description: 'This all-in-one indicator displays real-time market structure (internal & swing BOS / CHoCH), order blocks, premium & discount zones, equal highs & lows, and much more...allowing traders to automatically mark up their charts with widely used price action methodologies.', code: '//@version=5\nindicator("Smart Money Concepts (SMC) [LuxAlgo]", overlay=true)\nx = ta.sma(close, 3)\nplot(x)\n' };
let r = lookupLibrary('build me an indicator that draw choch and bos', [tv, rsiOnly]);
ok('short file name + pasted description is enough', r.used.length === 1 && r.used[0].name === 'SMC' && r.missing.length === 0, r.notice);
ok('description reaches the AI', r.block.includes('premium & discount zones'));
r = lookupLibrary('use SMC and add liquidity sweeps', [tv]);
ok('equal highs & lows in description covers liquidity', r.used[0]?.name === 'SMC' && r.missing.length === 0, r.notice);
r = lookupLibrary('draw fibonacci with the SMC', [tv]);
ok('named SMC used, fibonacci reported missing', r.used[0]?.name === 'SMC' && r.missing.join() === 'Fibonacci', r.notice);

r = lookupLibrary('build me an indicator that mark choch bos and ob', [smc, sr, rsiOnly]);
ok('SMC chosen for choch/bos/ob', r.used.length === 1 && r.used[0].name.includes('LuxAlgo'), JSON.stringify(r.used));
ok('nothing missing', r.missing.length === 0, r.missing.join());
ok('block carries real SMC code', r.block.includes('f_swing(len)') && r.block.includes('bullCHoCH'));
ok('notice names script', /LuxAlgo/.test(r.notice) && !/Not in Explore/.test(r.notice), r.notice);
ok('index lists the others', r.block.includes('"Support Resistance Pro"') && !r.block.includes('supportLevel = ta.pivotlow'));

r = lookupLibrary('mark choch bos order blocks and support and resistance', [smc, sr]);
ok('two scripts for SMC + SR', r.used.length === 2, JSON.stringify(r.used));

r = lookupLibrary('build an indicator with liquidity sweeps and choch', [smc, sr]);
ok('liquidity reported missing', r.missing.length === 1 && /Liquidity/.test(r.missing[0]), JSON.stringify(r.missing));
ok('notice says not in explore', /Not in Explore: Liquidity/.test(r.notice), r.notice);
ok('block tells model what is not found', /NOT FOUND in the library: Liquidity/.test(r.block));

r = lookupLibrary('make a fibonacci and divergence indicator', [smc, sr]);
ok('nothing matched path', r.used.length === 0 && r.missing.length === 2 && /Explore has 2 saved scripts, but none matched/.test(r.notice), r.notice);

r = lookupLibrary('build an EMA 50 cross strategy', [smc, sr]);
ok('native maths is never reported missing', r.missing.length === 0, JSON.stringify(r.missing));

r = lookupLibrary('use the luxalgo one and add an alert', [smc, sr]);
ok('named script forced in', r.used[0]?.name.includes('LuxAlgo'), JSON.stringify(r.used));

r = lookupLibrary('why is the plot all NA?', [smc, sr]);
ok('a question is left alone', r.block === '' && r.notice === '');

r = lookupLibrary('build choch and bos', []);
ok('empty library says so', /Explore is empty/.test(r.notice) && /empty/.test(r.block));

r = lookupLibrary('build choch', [{ ...smc }], { currentCode: smc.code });
ok('open script is not offered back', r.used.length === 0);

// stray single word in a comment must not count
const stray: LibraryScript = { id: 'd', name: 'Plain MA', code: `//@version=6\nindicator("x")\n// no support for this\nplot(ta.sma(close,9))` };
r = lookupLibrary('build support and resistance', [stray]);
ok('one stray word is not a match', r.used.length === 0 && r.missing.length === 1);

// trimming
const filler = Array.from({ length: 300 }, (_, i) => `helper${i}(x) =>\n    x * ${i}\n`).join('\n');
const big = `//@version=5\nindicator("Big", overlay=true)\n\nfoo(x) =>\n    x + 1\n\n${filler}\nbullCHoCH = foo(close) > 1\nplot(bullCHoCH ? 1 : 0)\n`;
const t = trimToRelevant(big, [/choch/i], 4000);
ok('big script trimmed under budget', t.trimmed && t.text.length < 4600, String(t.text.length));
ok('trim keeps header, relevant block and what it calls', t.text.includes('indicator("Big"') && t.text.includes('bullCHoCH') && t.text.includes('foo(x)'));
ok('trim drops unrelated helpers and says so', !t.text.includes('helper150(x)') && /left out by ApexChart/.test(t.text));
const small = trimToRelevant(smc.code, [/choch/i], 40000);
ok('small script is sent whole', !small.trimmed && small.text === smc.code);
const rb = lookupLibrary('build choch', [{ ...smc, code: big, id: 'big', name: 'Big SMC', description: 'CHoCH' }], { budgetChars: 8000 });
ok('lookup marks trimmed', rb.used[0]?.trimmed === true && /\[trimmed\]/.test(rb.notice) && rb.block.length < 12000, String(rb.block.length));

ok('budget scales with model context', libraryBudget(8000) === 20000 && libraryBudget(1_000_000) === 140000 && libraryBudget(undefined) === 40000);
ok('concept recognition', recognise('CHoCH, BOS and OB please').map((c) => c.id).join() === 'choch,bos,ob', recognise('CHoCH, BOS and OB please').map((c) => c.id).join());

// --- round 28: saved scripts are found even when no known concept / exact name is in the request ---
{
  const mk = (id: string, name: string, description: string, code: string): LibraryScript => ({ id, name, kind: 'indicator', code, description });
  const htf = mk('a', 'HTF MSS LTF OB', 'Higher timeframe market structure shift with lower timeframe order block retest', '//@version=6\nindicator("HTF MSS LTF OB")\nplot(close)');
  const pc = mk('b', 'Price Continuation', 'LuxAlgo based continuation entries', '//@version=6\nindicator("Price Continuation")\nplot(open)');
  let r = lookupLibrary('build the HTF MSS LTF OB retest indicator on gold', [pc, htf]);
  ok('request without a known concept still finds the saved script by its words', r.used.some((u) => u.name === 'HTF MSS LTF OB'));
  ok('never says Explore is empty when scripts exist', !/empty|no saved/i.test(r.notice) && !/EXPLORE LIBRARY: empty/.test(r.block));
  r = lookupLibrary('build something with kumo twist signals', [pc, htf]);
  ok('nothing matches: tells how many are saved and still lists names to the AI', /2 saved scripts/.test(r.notice) && r.block.includes('"HTF MSS LTF OB"') && r.block.includes('NEVER say Explore is empty'));
  r = lookupLibrary('use my saved indicators and build a new one', [pc, htf]);
  ok('"use my saved indicators" picks the newest saved scripts', r.used.length > 0);
  ok('MSS is a recognised concept', recognise('mark MSS and OB').map((c) => c.id).join() === 'mss,ob');
  ok('overview lists names for the chart AI', libraryOverview([pc, htf]).includes('"Price Continuation"') && libraryOverview([]) === '');
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

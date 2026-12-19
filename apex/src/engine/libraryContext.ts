/**
 * Explore library lookup for the AI builders (indicator builder and strategy backtester).
 *
 * The trader saves trusted scripts (LuxAlgo SMC, support/resistance, ...) in Explore. Before every AI turn the app
 * searches that library for the concepts the request asks for (CHoCH, BOS, order blocks, support/resistance, ...),
 * puts the matching scripts' real code into the AI's instructions, and works out which concepts are NOT in the library
 * so the trader is told. The lookup is plain code, so it does not depend on how smart the model is.
 */

export interface LibraryScript {
  id: string;
  name: string;
  kind?: 'indicator' | 'strategy';
  code: string;
  description?: string;
}

interface Concept {
  id: string;
  label: string;
  /** Words in the trader's request that ask for this concept. */
  ask: RegExp;
  /** Ways a saved script shows that it contains this concept (name, description or code). Case rules are per regex. */
  have: RegExp[];
  /** Plain maths that Pine has built in (ta.rsi ...): searched for, but never reported as missing from the library. */
  native?: boolean;
}

export const CONCEPTS: Concept[] = [
  { id: 'choch', label: 'CHoCH (change of character)', ask: /choch|change\s+(of|in)\s+character/i, have: [/choch|change[\s_]*(of|in)[\s_]*character/i] },
  { id: 'mss', label: 'MSS (market structure shift)', ask: /\bmss\b|market\s+structure\s+shift|structure\s+shift/i, have: [/\bmss\b|[a-z]MSS|MSS[A-Za-z_]/, /market[\s_]*structure[\s_]*shift|structure[\s_]*shift/i, /choch|change[\s_]*(of|in)[\s_]*character/i] },
  { id: 'bos', label: 'BOS (break of structure)', ask: /\bbos\b|break\s+(of|in)\s+structure|structure\s+break/i, have: [/\bbos\b/i, /[a-z]BOS|BOS[A-Za-z_]/, /break[\s_]*(of|in)[\s_]*structure/i] },
  { id: 'ob', label: 'Order blocks', ask: /order\s*-?\s*blocks?|\bobs?\b/i, have: [/order[\s_]*blocks?/i, /\bobs?\b/i, /[a-z]OB\b|\bOB[A-Z_]/] },
  { id: 'fvg', label: 'Fair value gaps / imbalance', ask: /\bfvgs?\b|fair\s+value\s+gaps?|imbalances?/i, have: [/fvg|fair[\s_]*value[\s_]*gap|imbalance/i] },
  { id: 'mtf', label: 'Higher / lower timeframe logic (HTF, LTF)', ask: /\b(htf|ltf|mtf)\b|higher\s+time\s*-?\s*frames?|lower\s+time\s*-?\s*frames?|multi\s*-?\s*time\s*-?\s*frames?/i, have: [/request\.security|\bhtf\b|\bltf\b|higher[\s_]*time[\s_]*frame/i], native: true },
  { id: 'breaker', label: 'Breaker / mitigation blocks', ask: /breaker|mitigation/i, have: [/breaker|mitigat/i] },
  { id: 'liquidity', label: 'Liquidity (equal highs/lows, sweeps)', ask: /liquidity|equal\s+(highs?|lows?)|\beq[hl]s?\b|sweeps?|stop\s*hunts?/i, have: [/liquidity|equal[\s_]*(highs?|lows?)|\beq[hl]\b|sweep/i] },
  { id: 'sr', label: 'Support / resistance', ask: /support|resistance|\bs\s*\/\s*r\b|\bs&r\b|key\s+levels?/i, have: [/support|resistance|\bs\/r\b/i] },
  { id: 'sd', label: 'Supply / demand zones', ask: /supply|demand/i, have: [/supply|demand/i] },
  { id: 'pd', label: 'Premium / discount zones', ask: /premium|discount|equilibrium/i, have: [/premium|discount|equilibrium/i] },
  { id: 'structure', label: 'Market structure (swings, HH/HL)', ask: /market\s+structure|swing\s+(highs?|lows?|points?|structure)|higher\s+highs?|lower\s+lows?|\b(hh|hl|lh|ll)\b/i, have: [/swing|market[\s_]*structure|higher[\s_]*high|pivot(high|low)/i] },
  { id: 'trendline', label: 'Trend lines / channels', ask: /trend\s*-?\s*lines?|channels?/i, have: [/trend[\s_]*lines?|channel/i] },
  { id: 'fib', label: 'Fibonacci', ask: /fib(onacci)?|retracements?/i, have: [/fib|retracement/i] },
  { id: 'volprofile', label: 'Volume profile / POC', ask: /volume\s+profile|\bpoc\b|point\s+of\s+control/i, have: [/volume[\s_]*profile|\bpoc\b/i] },
  { id: 'session', label: 'Sessions / killzones', ask: /sessions?|kill\s*-?\s*zones?|asian\s+range|london\s+open|new\s+york\s+open/i, have: [/session|kill[\s_]*zone|asian|london/i] },
  { id: 'candles', label: 'Candlestick patterns', ask: /engulfing|pin\s*bar|doji|hammer|inside\s+bar|candlestick\s+patterns?|morning\s+star|shooting\s+star/i, have: [/engulf|doji|hammer|pin[\s_]*bar|inside[\s_]*bar/i] },
  { id: 'divergence', label: 'Divergence', ask: /divergen/i, have: [/diverge/i] },
  { id: 'retest', label: 'Breakout / retest', ask: /retests?|break\s*-?\s*out|break\s*&\s*retest/i, have: [/retest|breakout/i] },
  { id: 'prevlevels', label: 'Previous day/week/month levels', ask: /previous\s+(day|week|month)|\bp[dwm][hl]\b|daily\s+(high|low)|weekly\s+(high|low)/i, have: [/prev(ious)?[\s_]*(day|week|month)|\bp[dwm][hl]\b/i] },
  // Pine's own maths: searched for (a saved script may already hold a tuned version) but never reported as missing.
  { id: 'ma', label: 'Moving averages', ask: /\b(ema|sma|wma|hma|moving\s+average)s?\b/i, have: [/ta\.(ema|sma|wma|hma)|moving[\s_]*average/i], native: true },
  { id: 'rsi', label: 'RSI', ask: /\brsi\b/i, have: [/ta\.rsi|\brsi\b/i], native: true },
  { id: 'macd', label: 'MACD', ask: /\bmacd\b/i, have: [/ta\.macd|\bmacd\b/i], native: true },
  { id: 'bb', label: 'Bollinger Bands', ask: /bollinger|\bbb\b/i, have: [/ta\.bb|bollinger/i], native: true },
  { id: 'atr', label: 'ATR', ask: /\batr\b/i, have: [/ta\.atr|\batr\b/i], native: true },
  { id: 'supertrend', label: 'Supertrend', ask: /super\s*-?\s*trend/i, have: [/supertrend/i], native: true },
  { id: 'stoch', label: 'Stochastic', ask: /stochastic|\bstoch\b/i, have: [/ta\.stoch|stochastic/i], native: true },
];

const BUILD_WORDS = /\b(build|make|create|write|code|add|mark|draw|detect|convert|combine|merge|improve|upgrade|backtest)\b/i;
const NAME_STOP = new Set(['indicator', 'indicators', 'strategy', 'script', 'pine', 'the', 'and', 'for', 'with', 'pro', 'v1', 'v2', 'v3', 'v4', 'v5', 'v6']);

const count = (text: string, re: RegExp): number => {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let n = 0;
  while (g.exec(text)) { if (++n >= 40) break; }
  return n;
};

/** How strongly a saved script contains a concept. 0 = not at all. */
export function conceptScore(script: LibraryScript, c: Concept): number {
  const head = `${script.name}\n${script.description || ''}`;
  let nameHits = 0, codeHits = 0;
  for (const re of c.have) { nameHits += count(head, re); codeHits += count(script.code, re); }
  // one stray word in a comment is not enough: the name/description, or at least 2 hits in the code
  if (nameHits === 0 && codeHits < 2) return 0;
  return nameHits * 10 + Math.min(codeHits, 30);
}

export function recognise(request: string): Concept[] {
  return CONCEPTS.filter((c) => c.ask.test(request));
}

const FUZZY_STOP = new Set(['build', 'make', 'create', 'write', 'code', 'draw', 'mark', 'show', 'with', 'that', 'this', 'from', 'into', 'have', 'want', 'please', 'indicator', 'indicators', 'strategy', 'script', 'scripts', 'chart', 'using', 'based', 'pine', 'also', 'then', 'when', 'will', 'your', 'them', 'they', 'need', 'like', 'just', 'give', 'same', 'saved', 'explore', 'library', 'combine', 'merge', 'together', 'both', 'each', 'more', 'some', 'every', 'convert', 'upgrade', 'improve', 'version', 'new']);
const ASKS_FOR_SAVED = /\b(my|saved|existing|explore|library)\b[^.\n]{0,40}\b(indicators?|scripts?|strateg(y|ies)|codes?)\b|\b(explore|library)\b/i;

/** Saved scripts whose name or description shares real words with the request, best first. */
export function fuzzyScripts(request: string, library: LibraryScript[]): LibraryScript[] {
  const words = [...new Set((request.toLowerCase().match(/[a-z][a-z0-9]{3,}/g) || []).filter((w) => !FUZZY_STOP.has(w)))];
  if (!words.length) return [];
  const scored = library.map((s) => {
    const head = `${s.name} ${s.description || ''}`.toLowerCase();
    const top = s.code.slice(0, 2500).toLowerCase();
    let sc = 0;
    for (const w of words) { if (head.includes(w)) sc += 10; else if (top.includes(w)) sc += 1; }
    return { s, sc };
  }).filter((x) => x.sc >= 10).sort((a, b) => b.sc - a.sc);
  return scored.map((x) => x.s);
}

/** Library scripts the trader named in the request ("use the LuxAlgo one"). */
export function namedScripts(request: string, library: LibraryScript[]): LibraryScript[] {
  const q = request.toLowerCase();
  return library.filter((s) => {
    const name = s.name.toLowerCase().trim();
    if (name.length >= 3 && q.includes(name)) return true;
    const tokens = name.split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !NAME_STOP.has(t));
    if (!tokens.length) return false;
    const hit = tokens.filter((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(q));
    return hit.length >= Math.min(2, tokens.length) || (hit.length === 1 && hit[0].length >= 6);
  });
}

/* ------------------------------------------------------------------ trimming big scripts */

interface Chunk { text: string; defs: Set<string>; header: boolean }

const IDENT = /[A-Za-z_][A-Za-z0-9_]*/g;

function chunkify(code: string): Chunk[] {
  const lines = code.split('\n');
  const parts: string[][] = [[]];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const prevBlank = i > 0 && lines[i - 1].trim() === '';
    if (parts[parts.length - 1].length && prevBlank && l.trim() !== '' && !/^\s/.test(l)) parts.push([]);
    parts[parts.length - 1].push(l);
  }
  return parts.map((p) => {
    const text = p.join('\n');
    const defs = new Set<string>();
    for (const l of p) {
      if (/^\s/.test(l)) continue;
      const m = /^(?:export\s+)?(?:(?:method|type)\s+)?([A-Za-z_]\w*)\s*(?:\(|=(?!=)|$)/.exec(l) || /^(?:var|varip)\s+(?:[\w.<>\[\]]+\s+)?([A-Za-z_]\w*)\s*=/.exec(l);
      if (m) defs.add(m[1]);
      const t = /^\[([^\]]+)\]\s*=/.exec(l); // tuple assignment
      if (t) t[1].split(',').forEach((n) => defs.add(n.trim()));
    }
    return { text, defs, header: /\/\/\s*@version|^\s*(indicator|strategy)\s*\(/m.test(text) };
  });
}

/**
 * Cuts a script that is too big down to the parts that matter for the requested concepts: the header, every block
 * that mentions the concept, and every block that defines something those blocks use.
 */
export function trimToRelevant(code: string, evidence: RegExp[], budget: number): { text: string; trimmed: boolean } {
  if (code.length <= budget) return { text: code, trimmed: false };
  const chunks = chunkify(code);
  const keep = chunks.map((c) => c.header || evidence.some((re) => re.test(c.text)));
  for (let pass = 0; pass < 8; pass++) {
    const used = new Set<string>();
    chunks.forEach((c, i) => { if (keep[i]) (c.text.match(IDENT) || []).forEach((w) => used.add(w)); });
    let grew = false;
    chunks.forEach((c, i) => {
      if (!keep[i] && [...c.defs].some((d) => used.has(d))) { keep[i] = true; grew = true; }
    });
    if (!grew) break;
  }
  const out: string[] = [];
  let omitted = 0, size = 0;
  chunks.forEach((c, i) => {
    if (keep[i] && size + c.text.length <= budget) {
      if (omitted) { out.push(`// [... ${omitted} lines of unrelated code left out by ApexChart to save space ...]`); omitted = 0; }
      out.push(c.text);
      size += c.text.length;
    } else omitted += c.text.split('\n').length;
  });
  if (omitted) out.push(`// [... ${omitted} lines of unrelated code left out by ApexChart to save space ...]`);
  return { text: out.join('\n\n'), trimmed: true };
}

/* ------------------------------------------------------------------ the lookup */

export interface LibraryLookup {
  /** Added to the AI's instructions. Empty when the request does not look like a build request. */
  block: string;
  /** One short message for the trader, or '' when there is nothing to say. */
  notice: string;
  used: { name: string; covers: string[]; trimmed: boolean }[];
  /** Labels of the concepts that were asked for and are not in the library. */
  missing: string[];
}

const EMPTY: LibraryLookup = { block: '', notice: '', used: [], missing: [] };

export function lookupLibrary(
  request: string,
  library: LibraryScript[],
  opts: { budgetChars?: number; /** The script open in the editor is not offered back as library code. */ currentCode?: string } = {},
): LibraryLookup {
  const budget = opts.budgetChars ?? 40000;
  const cur = (opts.currentCode || '').trim();
  const lib = library.filter((s) => s.code && s.code.trim() && s.code.trim() !== cur);
  const wanted = recognise(request);
  const forced = namedScripts(request, lib);
  const isBuild = wanted.length > 0 || forced.length > 0 || BUILD_WORDS.test(request);
  if (!isBuild) return EMPTY;

  if (!lib.length) {
    const said = wanted.filter((c) => !c.native).map((c) => c.label);
    return {
      block: 'EXPLORE LIBRARY: empty. The trader has not saved any scripts in Explore yet, so build from scratch. In the first line of your reply say: "Library check: Explore has no saved scripts, so this is built from scratch."',
      notice: `Library check: Explore is empty, so the AI builds this from scratch${said.length ? ` (${said.join(', ')})` : ''}. Save your indicators in Explore and it will reuse them.`,
      used: [], missing: said,
    };
  }

  // greedy cover: the saved script that holds the most of the requested concepts goes first
  const scores = new Map<string, Map<string, number>>();
  lib.forEach((s) => scores.set(s.id, new Map(wanted.map((c) => [c.id, conceptScore(s, c)]))));
  const covers = (s: LibraryScript) => wanted.filter((c) => (scores.get(s.id)!.get(c.id) || 0) > 0);
  const total = (s: LibraryScript) => [...scores.get(s.id)!.values()].reduce((a, b) => a + b, 0);

  const chosen: LibraryScript[] = [];
  const covered = new Set<string>();
  const take = (s: LibraryScript) => { chosen.push(s); covers(s).forEach((c) => covered.add(c.id)); };
  forced.slice(0, 3).forEach(take);
  while (chosen.length < 4) {
    let best: LibraryScript | null = null, bestGain = 0, bestScore = 0;
    for (const s of lib) {
      if (chosen.includes(s)) continue;
      const gain = covers(s).filter((c) => !covered.has(c.id)).length;
      if (gain > bestGain || (gain === bestGain && gain > 0 && total(s) > bestScore)) { best = s; bestGain = gain; bestScore = total(s); }
    }
    if (!best || bestGain === 0) break;
    take(best);
  }

  // Nothing matched by concept or exact name: fall back to shared words ("HTF OB retest" vs a script called "HTF MSS LTF OB"),
  // and to the newest scripts when the trader just says "use my saved indicators".
  let byWords = false;
  if (chosen.length === 0) {
    const near = fuzzyScripts(request, lib).slice(0, 3);
    const generic = near.length === 0 && ASKS_FOR_SAVED.test(request) ? lib.slice(0, 2) : [];
    [...near, ...generic].forEach((s) => { chosen.push(s); covers(s).forEach((c) => covered.add(c.id)); byWords = true; });
  }
  const missing = wanted.filter((c) => !c.native && !covered.has(c.id)).map((c) => c.label);
  const nothingMatched = chosen.length === 0;

  const index = lib.filter((s) => !chosen.includes(s)).slice(0, 80)
    .map((s) => `- "${s.name}" (${s.kind || 'indicator'})${s.description ? `: ${s.description.replace(/\s+/g, ' ').slice(0, 110)}` : ''}`);

  const evidenceFor = (s: LibraryScript) => covers(s).flatMap((c) => c.have);
  const used: LibraryLookup['used'] = [];
  const sections: string[] = [];
  let remaining = budget;
  chosen.forEach((s, i) => {
    const left = chosen.length - i;
    const share = Math.max(6000, Math.floor((remaining - 800 * left) / left));
    const ev = evidenceFor(s);
    const cut = trimToRelevant(s.code.trim(), ev.length ? ev : [/./], share);
    remaining -= cut.text.length;
    const cv = covers(s).map((c) => c.label);
    used.push({ name: s.name, covers: cv, trimmed: cut.trimmed });
    sections.push(
      `--- LIBRARY SCRIPT ${i + 1}: "${s.name}" (${s.kind || 'indicator'})${cv.length ? ` - holds: ${cv.join(', ')}` : ''}${cut.trimmed ? ' - TRIMMED to the relevant parts' : ''} ---\n` +
      `${s.description ? `About (the trader's own description of this script): ${s.description.replace(/\s+/g, ' ').slice(0, 1500)}\n` : ''}\`\`\`pine\n${cut.text}\n\`\`\``,
    );
  });

  const rules = [
    'EXPLORE LIBRARY - the trader\'s own saved scripts. They are trusted and are the SOURCE for what you build.',
    'Rules:',
    '1. Do NOT write a feature from scratch when a library script below already has it. Open that script and copy its real code (functions, types, inputs, drawing logic). Keep its algorithm and default settings. Only adapt what is needed: merge into ONE script, rename names that clash, drop what the trader did not ask for, and make it valid Pine v6.',
    '2. Start your reply with a "Library check:" line that says which library script you used for which part, and which requested parts are NOT in the library.',
    '3. A part that is not in the library may be written by you. Say so in the Library check line. Never claim it came from the library.',
    '4. If copied code uses something this app cannot draw or run (table, polyline, linefill, import of Pine libraries), say so in the Library check instead of quietly dropping it.',
    '5. Reply with the complete script in one ```pine block, as always.',
  ];
  const parts = [rules.join('\n')];
  if (nothingMatched) parts.push(`The trader HAS ${lib.length} saved script${lib.length === 1 ? '' : 's'} in Explore (listed below), but none clearly matched this request${wanted.length ? ` (looked for: ${wanted.map((c) => c.label).join(', ')})` : ''}. NEVER say Explore is empty. If one of the listed scripts is plausibly what they mean, say its name and ask them to confirm; otherwise build it yourself and say in the Library check line that no saved script matched.`);
  else if (byWords) parts.push('These scripts were picked because their name or description shares words with the request, not because a known concept matched. Check that they fit; if not, say so in the Library check line.');
  else if (missing.length) parts.push(`NOT FOUND in the library: ${missing.join(', ')}. Write these yourself and list them in the Library check line.`);
  parts.push(...sections);
  if (index.length) parts.push(`Other scripts saved in Explore (code not included here):\n${index.join('\n')}`);

  const usedText = used.map((u) => `${u.name}${u.covers.length ? ` (${u.covers.join(', ')})` : ''}${u.trimmed ? ' [trimmed]' : ''}`).join('; ');
  const notice = nothingMatched
    ? `Library check: Explore has ${lib.length} saved script${lib.length === 1 ? '' : 's'}, but none matched this request${wanted.filter((c) => !c.native).length ? ` (${missing.join(', ')})` : ''}. The AI can see their names; say which one to use (e.g. "use my ${lib[0].name}").`
    : `Library check: using ${usedText}.${missing.length ? ` Not in Explore: ${missing.join(', ')}. The AI writes ${missing.length > 1 ? 'those parts' : 'that part'} itself.` : ''}`;

  return { block: parts.join('\n\n'), notice, used, missing };
}

/** How much library code to send, from the model's context window (tokens). Unknown models get a modest default. */
export function libraryBudget(contextTokens?: number): number {
  if (!contextTokens || !isFinite(contextTokens)) return 40000;
  return Math.max(20000, Math.min(140000, Math.floor(contextTokens * 4 * 0.3)));
}


/** A short "what is saved in Explore" text for AI chats that do not build scripts (the chart analyst). */
export function libraryOverview(library: LibraryScript[], max = 60): string {
  const lib = library.filter((s) => s.code && s.code.trim());
  if (!lib.length) return '';
  const lines = lib.slice(0, max).map((s) => `- "${s.name}" (${s.kind || 'indicator'})${s.description ? `: ${s.description.replace(/\s+/g, ' ').slice(0, 100)}` : ''}`);
  return `The trader has ${lib.length} saved script${lib.length === 1 ? '' : 's'} in Explore (their personal indicator library):\n${lines.join('\n')}\nNever say Explore is empty. You cannot edit these scripts from this chat: to build or change an indicator from them, tell the trader to open the Pine editor and use its AI button (it reads these scripts' real code).`;
}

/**
 * Pine Script v1-v4 -> v5 source converter.
 * TradingView still hosts a huge number of v4 scripts; PineTS only runs v5/v6, so old scripts are
 * upgraded here first. The conversion never adds or removes lines, so error line numbers stay correct.
 */

export function pineVersion(code: string): number | null {
  const m = /^\s*\/\/\s*@version\s*=\s*(\d+)/m.exec(code);
  return m ? Number(m[1]) : null;
}

/** True for scripts that need the upgrade (v1-v4, or no tag but the v4 header `study(`). */
export function isLegacyPine(code: string): boolean {
  const v = pineVersion(code);
  if (v !== null) return v < 5;
  return /^\s*study\s*\(/m.test(code);
}

const TA = [
  'sma', 'ema', 'rma', 'wma', 'vwma', 'swma', 'alma', 'hma', 'linreg', 'rsi', 'macd', 'stoch', 'atr', 'bb', 'bbw', 'cci',
  'cmo', 'cog', 'mfi', 'mom', 'roc', 'sar', 'supertrend', 'tsi', 'wpr', 'crossover', 'crossunder', 'cross', 'change',
  'highest', 'lowest', 'highestbars', 'lowestbars', 'pivothigh', 'pivotlow', 'valuewhen', 'barssince', 'cum', 'falling',
  'rising', 'stdev', 'variance', 'dev', 'correlation', 'median', 'mode', 'range', 'kc', 'kcw', 'dmi', 'percentile_nearest_rank',
  'percentile_linear_interpolation', 'percentrank',
];
const MATH = ['abs', 'max', 'min', 'sqrt', 'pow', 'log', 'log10', 'exp', 'round', 'ceil', 'floor', 'sign', 'avg', 'sum', 'random',
  'round_to_mintick', 'todegrees', 'toradians', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan'];
const COLORS = ['aqua', 'black', 'blue', 'fuchsia', 'gray', 'green', 'lime', 'maroon', 'navy', 'olive', 'orange', 'purple', 'red', 'silver', 'teal', 'white', 'yellow'];
const TA_VARS: Record<string, string> = { tr: 'ta.tr', vwap: 'ta.vwap', obv: 'ta.obv', accdist: 'ta.accdist', iii: 'ta.iii', nvi: 'ta.nvi', pvi: 'ta.pvi', pvt: 'ta.pvt', wad: 'ta.wad', wvad: 'ta.wvad' };
const SYMINFO: Record<string, string> = {
  tickerid: 'syminfo.tickerid', mintick: 'syminfo.mintick', period: 'timeframe.period', isintraday: 'timeframe.isintraday',
  isdaily: 'timeframe.isdaily', isweekly: 'timeframe.isweekly', ismonthly: 'timeframe.ismonthly', isdwm: 'timeframe.isdwm',
  isminutes: 'timeframe.isminutes', isseconds: 'timeframe.isseconds', interval: 'timeframe.multiplier',
};
const INPUT_TYPES: Record<string, string> = {
  integer: 'int', float: 'float', bool: 'bool', string: 'string', source: 'source', session: 'session', symbol: 'symbol',
  resolution: 'timeframe', color: 'color', time: 'time', timeframe: 'timeframe', int: 'int',
};

const OPEN = '', CLOSE = '';

/** Hides strings and comments so the rewrites cannot touch them. */
function mask(code: string): { text: string; parts: string[] } {
  const parts: string[] = [];
  const keep = (s: string) => { parts.push(s); return `${OPEN}${parts.length - 1}${CLOSE}`; };
  let out = '';
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < code.length && code[j] !== c && code[j] !== '\n') { if (code[j] === '\\') j++; j++; }
      out += keep(code.slice(i, Math.min(j + 1, code.length)));
      i = j;
    } else if (c === '/' && code[i + 1] === '/') {
      let j = i;
      while (j < code.length && code[j] !== '\n') j++;
      out += keep(code.slice(i, j));
      i = j - 1;
    } else out += c;
  }
  return { text: out, parts };
}
const unmask = (t: string, parts: string[]) => t.replace(new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g'), (_, n) => parts[Number(n)]);

function closeParen(s: string, open: number): number {
  let d = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(') d++;
    else if (s[i] === ')') { d--; if (d === 0) return i; }
  }
  return -1;
}
function splitTop(body: string): string[] {
  const out: string[] = []; let d = 0, cur = '';
  for (const c of body) {
    if (c === '(' || c === '[') d++;
    if (c === ')' || c === ']') d--;
    if (c === ',' && d === 0) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

/** Rewrites every call `name(args)` with fn(args) -> new call text, innermost calls included. */
function rewriteCalls(text: string, name: RegExp, fn: (args: string[], whole: string) => string): string {
  const re = new RegExp(`(?<![\\w.])(${name.source})\\s*\\(`, 'g');
  let out = '', last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const open = m.index + m[0].length - 1;
    const end = closeParen(text, open);
    if (end < 0) continue;
    const inner = rewriteCalls(text.slice(open + 1, end), name, fn);
    const args = splitTop(inner);
    out += text.slice(last, m.index) + fn(args, m[1]);
    last = end + 1;
    re.lastIndex = end + 1;
  }
  return out + text.slice(last);
}

export function upgradePineToV5(code: string): string {
  if (!isLegacyPine(code)) return code;
  const { text: masked, parts } = mask(code);
  let t = masked;

  t = t.replace(/(\/\/\s*@version\s*=\s*)\d+/, '$15'); // (comment is masked, fixed after unmask below)
  t = t.replace(/(^|\n)(\s*)study\s*\(/g, '$1$2indicator(');
  t = t.replace(/\bresolution\s*=/g, 'timeframe=');

  // input(..., type=input.integer) -> input.int(...)
  t = rewriteCalls(t, /input/, (args) => {
    const ti = args.findIndex((a) => /^\s*type\s*=/.test(a));
    if (ti < 0) {
      // v5's generic input() takes no minval/maxval/options: pick the typed form from the default value
      const di = args.findIndex((a) => /^\s*defval\s*=/.test(a));
      const dv = (di >= 0 ? args[di].replace(/^\s*defval\s*=\s*/, '') : args[0] ?? '').trim();
      let kind = '';
      if (/^(true|false)$/.test(dv)) kind = 'bool';
      else if (/^-?\d+$/.test(dv)) kind = 'int';
      else if (/^-?\d*\.\d+$|^-?\d+\.\d*$/.test(dv)) kind = 'float';
      else if (dv.startsWith(OPEN)) kind = 'string';
      else if (/^(open|high|low|close|hl2|hlc3|ohlc4|hlcc4|volume)$/.test(dv)) kind = 'source';
      else if (/^(#|color\.|color\b)/.test(dv)) kind = 'color';
      return kind ? `input.${kind}(${args.join(',')})` : `input(${args.join(',')})`;
    }
    const typ = /input\.(\w+)/.exec(args[ti])?.[1] ?? '';
    const kind = INPUT_TYPES[typ];
    const rest = args.filter((_, i) => i !== ti);
    return kind ? `input.${kind}(${rest.join(',')})` : `input(${rest.join(',')})`;
  });

  // iff(c, a, b) -> (c ? a : b)
  t = rewriteCalls(t, /iff/, (a) => (a.length === 3 ? `((${a[0].trim()}) ? (${a[1].trim()}) : (${a[2].trim()}))` : `iff(${a.join(',')})`));

  // transp=N next to color=X -> color=color.new(X, N)
  t = t.replace(/\b(plot|plotshape|plotchar|plotarrow|plotcandle|plotbar|bgcolor|barcolor|fill|hline)\s*\(/g, '$1(');
  t = rewriteCalls(t, /plot|plotshape|plotchar|plotarrow|plotcandle|plotbar|bgcolor|barcolor|fill|hline/, (args, name) => {
    const ti = args.findIndex((a) => /^\s*transp\s*=/.test(a));
    if (ti < 0) return `${name}(${args.join(',')})`;
    const tv = args[ti].replace(/^\s*transp\s*=\s*/, '').trim();
    const rest = args.filter((_, i) => i !== ti);
    const ci = rest.findIndex((a) => /^\s*color\s*=/.test(a));
    if (ci >= 0) rest[ci] = rest[ci].replace(/^(\s*color\s*=\s*)(.*?)(\s*)$/s, (_, p, v, s) => `${p}color.new(${v}, ${tv})${s}`);
    else if (name === 'bgcolor' && rest[0] && !/=/.test(rest[0].split('(')[0])) rest[0] = ` color.new(${rest[0].trim()}, ${tv})`;
    return `${name}(${rest.join(',')})`;
  });

  // strategy.entry("L", true) -> strategy.long
  t = rewriteCalls(t, /strategy\.(?:entry|order)/, (args, name) => {
    if (args.length >= 2) {
      const d = args[1].trim();
      if (d === 'true') args[1] = ' strategy.long';
      else if (d === 'false') args[1] = ' strategy.short';
    }
    return `${name}(${args.join(',')})`;
  });

  // function / series renames
  const alt = (l: string[]) => l.join('|');
  t = t.replace(new RegExp(`(?<![\\w.])(${alt(TA)})(?=\\s*\\()`, 'g'), 'ta.$1');
  t = t.replace(new RegExp(`(?<![\\w.])(${alt(MATH)})(?=\\s*\\()`, 'g'), 'math.$1');
  t = t.replace(/(?<![\w.])tostring(?=\s*\()/g, 'str.tostring').replace(/(?<![\w.])tonumber(?=\s*\()/g, 'str.tonumber');
  t = t.replace(/(?<![\w.])security(?=\s*\()/g, 'request.security').replace(/(?<![\w.])heikinashi(?=\s*\()/g, 'ticker.heikinashi');
  for (const [k, v] of Object.entries(TA_VARS)) t = t.replace(new RegExp(`(?<![\\w.])${k}(?![\\w(])(?!\\s*=[^=])`, 'g'), v);
  for (const [k, v] of Object.entries(SYMINFO)) t = t.replace(new RegExp(`(?<![\\w.])${k}(?![\\w(])(?!\\s*=[^=])`, 'g'), v);
  // colour constants (skipped when the script defines a variable with that name)
  for (const c of COLORS) {
    if (new RegExp(`(^|\\n)\\s*(var\\s+)?${c}\\s*:?=[^=]`).test(masked)) continue;
    t = t.replace(new RegExp(`(?<![\\w.])${c}(?![\\w(.])(?!\\s*=[^=])`, 'g'), `color.${c}`);
  }
  t = t.replace(/color\.color\./g, 'color.');

  let out = unmask(t, parts);
  out = out.replace(/\/\/\s*@version\s*=\s*\d+/, '//@version=5');
  if (!/^\s*\/\/\s*@version/m.test(out)) out = '//@version=5\n' + out;
  return out;
}

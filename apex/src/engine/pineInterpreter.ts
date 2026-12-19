/**
 * ApexChart Pine interpreter — runs a practical subset of real Pine Script (v5/v6 syntax)
 * bar by bar, the same way TradingView does. Unsupported features raise a clear error
 * with a line number instead of failing silently.
 *
 * Supported: variables (var / := / += …), if / else if / else, for, while, user functions (=> ),
 * history indexing x[n], ternary, tuples, input.*, ta.* (sma ema rma wma hma vwma rsi atr tr macd bb stoch cci
 * highest lowest change mom roc stdev sum cum crossover crossunder cross barssince valuewhen pivothigh pivotlow),
 * math.*, str.* basics, color.*, plot / plotshape / plotchar / hline / bgcolor / alertcondition / alert,
 * strategy.entry / exit / close / close_all / position_size.
 * Drawing objects (line/box/label/table) and request.* are accepted but ignored with a warning.
 */
import type { Bar } from '../types/trading';

// ───────────────────────── Lexer ─────────────────────────

type Tok = { t: 'num' | 'str' | 'id' | 'op' | 'color' | 'eof'; v: string; line: number };

const OPS3 = ['>>>'];
const OPS2 = [':=', '==', '!=', '<=', '>=', '=>', '+=', '-=', '*=', '/=', '%=', '&&', '||'];

export class PineError extends Error {
  line: number;
  constructor(msg: string, line: number) {
    super(`Line ${line}: ${msg}`);
    this.line = line;
  }
}

function tokenize(src: string, line: number): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) {
          const n = src[j + 1];
          s += n === 'n' ? '\n' : n === 't' ? '\t' : n;
          j += 2;
        } else s += src[j++];
      }
      if (j >= src.length) throw new PineError('Unterminated string', line);
      out.push({ t: 'str', v: s, line });
      i = j + 1;
      continue;
    }
    if (c === '#') {
      const m = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?/.exec(src.slice(i));
      if (!m) throw new PineError('Invalid color literal', line);
      out.push({ t: 'color', v: m[0], line });
      i += m[0].length;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(\d[\d_]*\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i))!;
      out.push({ t: 'num', v: m[0].replace(/_/g, ''), line });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      out.push({ t: 'id', v: src.slice(i, j), line });
      i = j;
      continue;
    }
    const three = src.slice(i, i + 3);
    if (OPS3.includes(three)) {
      out.push({ t: 'op', v: three, line });
      i += 3;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (OPS2.includes(two)) {
      out.push({ t: 'op', v: two, line });
      i += 2;
      continue;
    }
    if ('+-*/%<>=?:()[],.'.includes(c)) {
      out.push({ t: 'op', v: c, line });
      i++;
      continue;
    }
    throw new PineError(`Unexpected character "${c}"`, line);
  }
  return out;
}

// ───────────────────────── Logical lines ─────────────────────────

type LLine = { indent: number; text: string; line: number };

function stripComment(s: string): string {
  let q: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '\\') i++;
      else if (c === q) q = null;
    } else if (c === '"' || c === "'") q = c;
    else if (c === '/' && s[i + 1] === '/') return s.slice(0, i);
  }
  return s;
}

function depthOf(s: string): number {
  let d = 0;
  let q: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '\\') i++;
      else if (c === q) q = null;
    } else if (c === '"' || c === "'") q = c;
    else if (c === '(' || c === '[') d++;
    else if (c === ')' || c === ']') d--;
  }
  return d;
}

function logicalLines(code: string): LLine[] {
  const raw = code.replace(/\r/g, '').split('\n');
  const out: LLine[] = [];
  for (let n = 0; n < raw.length; n++) {
    const noComment = stripComment(raw[n]).replace(/\s+$/, '');
    if (!noComment.trim()) continue;
    const expanded = noComment.replace(/^\t+/, (m) => '    '.repeat(m.length));
    const indent = expanded.length - expanded.trimStart().length;
    const text = expanded.trim().replace(/\b([A-Za-z_]\w*)\.new<[A-Za-z_,\s]*>\(/g, '$1.new(');
    const prev = out[out.length - 1];
    if (prev) {
      const open = depthOf(prev.text) > 0;
      const trailing = /(,|[+\-*/%<>=?:]|\band|\bor|=>)$/.test(prev.text) && !/^(if|for|while|else)\b/.test(prev.text.trim()) && !/=>$/.test(prev.text);
      const wrapped = indent % 4 !== 0 && indent > prev.indent;
      if (open || trailing || wrapped) {
        prev.text += ' ' + text;
        continue;
      }
    }
    out.push({ indent, text, line: n + 1 });
  }
  return out;
}

// ───────────────────────── AST ─────────────────────────

type Expr =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'na' }
  | { k: 'color'; v: string }
  | { k: 'id'; name: string; line: number }
  | { k: 'member'; obj: Expr; prop: string; line: number }
  | { k: 'index'; obj: Expr; idx: Expr; id: number; line: number }
  | { k: 'call'; callee: Expr; args: { name?: string; e: Expr }[]; id: number; line: number }
  | { k: 'un'; op: string; e: Expr }
  | { k: 'bin'; op: string; l: Expr; r: Expr }
  | { k: 'tern'; c: Expr; a: Expr; b: Expr }
  | { k: 'tuple'; items: Expr[] }
  | { k: 'ifx'; stmt: Stmt };

type Stmt =
  | { k: 'decl'; name: string; e: Expr; isVar: boolean; line: number; inited?: boolean }
  | { k: 'tdecl'; names: string[]; e: Expr; line: number }
  | { k: 'assign'; name: string; op: string; e: Expr; line: number }
  | { k: 'if'; c: Expr; body: Stmt[]; orelse: Stmt[] | null; line: number }
  | { k: 'for'; v: string; from: Expr; to: Expr; by: Expr | null; body: Stmt[]; line: number }
  | { k: 'while'; c: Expr; body: Stmt[]; line: number }
  | { k: 'fn'; name: string; params: string[]; body: Stmt[]; line: number }
  | { k: 'expr'; e: Expr; line: number }
  | { k: 'break' }
  | { k: 'continue' };

let NODE_ID = 1;

class Parser {
  toks: Tok[] = [];
  p = 0;
  line = 0;

  setTokens(toks: Tok[], line: number) {
    this.toks = toks;
    this.p = 0;
    this.line = line;
  }
  peek(o = 0): Tok {
    return this.toks[this.p + o] || { t: 'eof', v: '', line: this.line };
  }
  next(): Tok {
    return this.toks[this.p++] || { t: 'eof', v: '', line: this.line };
  }
  isOp(v: string, o = 0) {
    const t = this.peek(o);
    return t.t === 'op' && t.v === v;
  }
  isId(v: string, o = 0) {
    const t = this.peek(o);
    return t.t === 'id' && t.v === v;
  }
  expectOp(v: string) {
    const t = this.next();
    if (t.t !== 'op' || t.v !== v) throw new PineError(`Expected "${v}"${t.v ? ` but found "${t.v}"` : ''}`, this.line);
  }
  atEnd() {
    return this.p >= this.toks.length;
  }

  // Pratt expression parser
  expr(minPrec = 0): Expr {
    let left = this.unary();
    for (;;) {
      const t = this.peek();
      if (t.t === 'op' && t.v === '?' && minPrec <= 1) {
        this.next();
        const a = this.expr(0);
        this.expectOp(':');
        const b = this.expr(1);
        left = { k: 'tern', c: left, a, b };
        continue;
      }
      const op = t.t === 'op' ? t.v : t.t === 'id' && (t.v === 'and' || t.v === 'or') ? t.v : null;
      if (!op) break;
      const prec = BIN_PREC[op];
      if (prec === undefined || prec < minPrec) break;
      this.next();
      const right = this.expr(prec + 1);
      left = { k: 'bin', op: op === '&&' ? 'and' : op === '||' ? 'or' : op, l: left, r: right };
    }
    return left;
  }

  unary(): Expr {
    const t = this.peek();
    if (t.t === 'op' && (t.v === '-' || t.v === '+')) {
      this.next();
      return { k: 'un', op: t.v, e: this.expr(9) };
    }
    if (t.t === 'id' && t.v === 'not') {
      this.next();
      return { k: 'un', op: 'not', e: this.expr(4) };
    }
    return this.postfix();
  }

  postfix(): Expr {
    let e = this.primary();
    for (;;) {
      if (this.isOp('(')) {
        this.next();
        const args: { name?: string; e: Expr }[] = [];
        while (!this.isOp(')')) {
          if (this.atEnd()) throw new PineError('Missing ")"', this.line);
          let name: string | undefined;
          if (this.peek().t === 'id' && this.isOp('=', 1)) {
            name = this.next().v;
            this.next();
          }
          args.push({ name, e: this.expr(0) });
          if (this.isOp(',')) this.next();
          else break;
        }
        this.expectOp(')');
        e = { k: 'call', callee: e, args, id: NODE_ID++, line: this.line };
      } else if (this.isOp('[')) {
        this.next();
        const idx = this.expr(0);
        this.expectOp(']');
        e = { k: 'index', obj: e, idx, id: NODE_ID++, line: this.line };
      } else if (this.isOp('.') && this.peek(1).t === 'id') {
        this.next();
        e = { k: 'member', obj: e, prop: this.next().v, line: this.line };
      } else break;
    }
    return e;
  }

  primary(): Expr {
    const t = this.next();
    if (t.t === 'num') return { k: 'num', v: Number(t.v) };
    if (t.t === 'str') return { k: 'str', v: t.v };
    if (t.t === 'color') return { k: 'color', v: t.v };
    if (t.t === 'id') {
      if (t.v === 'true') return { k: 'bool', v: true };
      if (t.v === 'false') return { k: 'bool', v: false };
      if (t.v === 'na' && !this.isOp('(')) return { k: 'na' };
      return { k: 'id', name: t.v, line: t.line };
    }
    if (t.t === 'op' && t.v === '(') {
      const e = this.expr(0);
      this.expectOp(')');
      return e;
    }
    if (t.t === 'op' && t.v === '[') {
      const items: Expr[] = [];
      while (!this.isOp(']')) {
        if (this.atEnd()) throw new PineError('Missing "]"', this.line);
        items.push(this.expr(0));
        if (this.isOp(',')) this.next();
        else break;
      }
      this.expectOp(']');
      return { k: 'tuple', items };
    }
    throw new PineError(`Unexpected ${t.t === 'eof' ? 'end of line' : `"${t.v}"`}`, this.line);
  }
}

const BIN_PREC: Record<string, number> = {
  or: 2, '||': 2, and: 3, '&&': 3,
  '==': 5, '!=': 5,
  '<': 6, '>': 6, '<=': 6, '>=': 6,
  '+': 7, '-': 7,
  '*': 8, '/': 8, '%': 8,
};

const UNSUPPORTED_KW = ['import', 'export', 'type', 'method', 'switch', 'enum'];

function parseProgram(code: string): { body: Stmt[]; meta: { title: string; overlay: boolean; isStrategy: boolean; kind: string } } {
  const lines = logicalLines(code);
  const ps = new Parser();
  let pos = 0;
  const meta = { title: 'Script', overlay: true, isStrategy: false, kind: 'indicator' };

  const parseBlock = (indent: number): Stmt[] => {
    const out: Stmt[] = [];
    while (pos < lines.length && lines[pos].indent >= indent) {
      if (lines[pos].indent > indent) throw new PineError('Unexpected indentation', lines[pos].line);
      const s = parseStmt(indent);
      if (s) out.push(s);
    }
    return out;
  };

  const bodyAfter = (indent: number): Stmt[] => {
    if (pos < lines.length && lines[pos].indent > indent) return parseBlock(lines[pos].indent);
    return [];
  };

  const parseIf = (indent: number, ln: LLine, afterIf: Tok[]): Stmt => {
    ps.setTokens(afterIf, ln.line);
    const c = ps.expr(0);
    if (!ps.atEnd()) throw new PineError(`Unexpected "${ps.peek().v}" after condition`, ln.line);
    const body = bodyAfter(indent);
    let orelse: Stmt[] | null = null;
    if (pos < lines.length && lines[pos].indent === indent && /^else\b/.test(lines[pos].text)) {
      const el = lines[pos++];
      const rest = tokenize(el.text.replace(/^else\s*/, ''), el.line);
      if (rest.length && rest[0].t === 'id' && rest[0].v === 'if') {
        orelse = [parseIf(indent, el, rest.slice(1))];
      } else {
        orelse = bodyAfter(indent);
      }
    }
    return { k: 'if', c, body, orelse, line: ln.line };
  };

  const parseStmt = (indent: number): Stmt | null => {
    const ln = lines[pos++];
    const toks = tokenize(ln.text, ln.line);
    if (!toks.length) return null;
    const first = toks[0];

    if (first.t === 'id' && UNSUPPORTED_KW.includes(first.v) && !(toks[1] && toks[1].t === 'op' && (toks[1].v === '=' || toks[1].v === ':='))) {
      throw new PineError(`"${first.v}" is not supported by the ApexChart Pine engine yet`, ln.line);
    }
    if (first.t === 'id' && first.v === 'if') return parseIf(indent, ln, toks.slice(1));
    if (first.t === 'id' && first.v === 'break') return { k: 'break' };
    if (first.t === 'id' && first.v === 'continue') return { k: 'continue' };

    if (first.t === 'id' && first.v === 'while') {
      ps.setTokens(toks.slice(1), ln.line);
      const c = ps.expr(0);
      return { k: 'while', c, body: bodyAfter(indent), line: ln.line };
    }

    if (first.t === 'id' && first.v === 'for') {
      if (toks.some((t) => t.t === 'id' && t.v === 'in')) throw new PineError('"for … in" loops are not supported yet — use "for i = 0 to n"', ln.line);
      ps.setTokens(toks.slice(1), ln.line);
      const v = ps.next().v;
      ps.expectOp('=');
      const from = ps.expr(0);
      if (!ps.isId('to')) throw new PineError('Expected "to" in for loop', ln.line);
      ps.next();
      const to = ps.expr(0);
      let by: Expr | null = null;
      if (ps.isId('by')) {
        ps.next();
        by = ps.expr(0);
      }
      return { k: 'for', v, from, to, by, body: bodyAfter(indent), line: ln.line };
    }

    // function definition: name(params) =>
    if (first.t === 'id' && toks[1] && toks[1].v === '(') {
      let d = 0;
      let close = -1;
      for (let i = 1; i < toks.length; i++) {
        if (toks[i].t === 'op' && toks[i].v === '(') d++;
        if (toks[i].t === 'op' && toks[i].v === ')') {
          d--;
          if (d === 0) {
            close = i;
            break;
          }
        }
      }
      if (close > 0 && toks[close + 1] && toks[close + 1].v === '=>') {
        const params = toks
          .slice(2, close)
          .filter((t) => t.t === 'id')
          .map((t) => t.v);
        // drop type keywords from params (e.g. "float x") — keep last identifier of each comma group
        const groups: string[] = [];
        let cur: string[] = [];
        for (const t of toks.slice(2, close)) {
          if (t.t === 'op' && t.v === ',') {
            if (cur.length) groups.push(cur[cur.length - 1]);
            cur = [];
          } else if (t.t === 'id') cur.push(t.v);
          else if (t.t === 'op' && t.v === '=') cur = [cur[cur.length - 1]]; // default value: ignore
        }
        if (cur.length) groups.push(cur[cur.length - 1]);
        const rest = toks.slice(close + 2);
        let body: Stmt[];
        if (rest.length) {
          ps.setTokens(rest, ln.line);
          body = [{ k: 'expr', e: ps.expr(0), line: ln.line }];
        } else body = bodyAfter(indent);
        return { k: 'fn', name: first.v, params: groups.length ? groups : params, body, line: ln.line };
      }
    }

    // tuple declaration [a, b] = expr
    if (first.t === 'op' && first.v === '[') {
      let d = 0;
      let close = -1;
      for (let i = 0; i < toks.length; i++) {
        if (toks[i].v === '[') d++;
        if (toks[i].v === ']') {
          d--;
          if (d === 0) {
            close = i;
            break;
          }
        }
      }
      if (close > 0 && toks[close + 1] && toks[close + 1].v === '=') {
        const names = toks.slice(1, close).filter((t) => t.t === 'id').map((t) => t.v);
        ps.setTokens(toks.slice(close + 2), ln.line);
        const e = ps.expr(0);
        return { k: 'tdecl', names, e, line: ln.line };
      }
    }

    // declarations / assignments
    let i = 0;
    let isVar = false;
    if (toks[i] && toks[i].t === 'id' && (toks[i].v === 'var' || toks[i].v === 'varip')) {
      isVar = true;
      i++;
    }
    // skip type annotation(s)
    for (;;) {
      const a = toks[i];
      const b = toks[i + 1];
      if (a && a.t === 'id' && b && b.t === 'id' && !['and', 'or', 'not'].includes(b.v)) i++;
      else if (a && a.t === 'id' && b && b.v === '<') {
        let d = 0;
        let j = i + 1;
        for (; j < toks.length; j++) {
          if (toks[j].v === '<') d++;
          if (toks[j].v === '>') {
            d--;
            if (d === 0) break;
          }
        }
        i = j + 1;
      } else break;
    }
    const nameTok = toks[i];
    const opTok = toks[i + 1];
    if (nameTok && nameTok.t === 'id' && opTok && opTok.t === 'op') {
      const rest = toks.slice(i + 2);
      const parseRhs = (): Expr => {
        if (rest.length && rest[0].t === 'id' && rest[0].v === 'if') {
          const ifStmt = parseIf(indent, ln, rest.slice(1));
          return { k: 'ifx', stmt: ifStmt };
        }
        if (!rest.length) throw new PineError('Missing value after "="', ln.line);
        ps.setTokens(rest, ln.line);
        const e = ps.expr(0);
        if (!ps.atEnd()) throw new PineError(`Unexpected "${ps.peek().v}"`, ln.line);
        return e;
      };
      if (opTok.v === '=') return { k: 'decl', name: nameTok.v, e: parseRhs(), isVar, line: ln.line };
      if ([':=', '+=', '-=', '*=', '/=', '%='].includes(opTok.v)) return { k: 'assign', name: nameTok.v, op: opTok.v, e: parseRhs(), line: ln.line };
    }

    // expression statement
    ps.setTokens(toks, ln.line);
    const e = ps.expr(0);
    if (!ps.atEnd()) throw new PineError(`Unexpected "${ps.peek().v}"`, ln.line);
    return { k: 'expr', e, line: ln.line };
  };

  const body = parseBlock(lines.length ? lines[0].indent : 0);

  // pull indicator()/strategy() declaration out of the body
  const kept: Stmt[] = [];
  for (const s of body) {
    if (s.k === 'expr' && s.e.k === 'call' && s.e.callee.k === 'id' && ['indicator', 'strategy', 'library'].includes(s.e.callee.name)) {
      meta.kind = s.e.callee.name;
      meta.isStrategy = s.e.callee.name === 'strategy';
      for (const a of s.e.args) {
        if ((a.name === 'title' || (!a.name && a === s.e.args[0])) && a.e.k === 'str') meta.title = a.e.v;
        if (a.name === 'overlay' && a.e.k === 'bool') meta.overlay = a.e.v;
        if (a.name === 'shorttitle' && a.e.k === 'str' && meta.title === 'Script') meta.title = a.e.v;
      }
      if (s.e.callee.name === 'strategy' || s.e.callee.name === 'indicator') {
        // overlay defaults to false in Pine when omitted
        if (!s.e.args.some((a) => a.name === 'overlay')) meta.overlay = false;
      }
    } else kept.push(s);
  }
  return { body: kept, meta };
}

// ───────────────────────── Runtime ─────────────────────────

type Val = any;
const isNa = (v: Val) => v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v));

const TV_COLORS: Record<string, string> = {
  red: '#F23645', green: '#089981', blue: '#2962FF', orange: '#FF9800', yellow: '#FDD835', purple: '#9C27B0',
  aqua: '#00BCD4', lime: '#00E676', teal: '#089981', fuchsia: '#E040FB', maroon: '#880E4F', navy: '#311B92',
  olive: '#808000', silver: '#B2B5BE', gray: '#787B86', white: '#FFFFFF', black: '#363A45',
};

function toRgba(c: string, transp: number): string {
  let r = 0, g = 0, b = 0, a = 1;
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c);
  if (m) {
    r = parseInt(m[1].slice(0, 2), 16);
    g = parseInt(m[1].slice(2, 4), 16);
    b = parseInt(m[1].slice(4, 6), 16);
    if (m[2]) a = parseInt(m[2], 16) / 255;
  } else {
    const rg = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(c);
    if (rg) {
      r = +rg[1]; g = +rg[2]; b = +rg[3]; a = rg[4] !== undefined ? +rg[4] : 1;
    }
  }
  const alpha = Math.max(0, Math.min(1, a * (1 - (isNa(transp) ? 0 : transp) / 100)));
  return `rgba(${r},${g},${b},${+alpha.toFixed(3)})`;
}

export interface PineHooks {
  strategy: {
    entry: (id: string, dir: 'long' | 'short', comment?: string) => void;
    close: (id: string, comment?: string) => void;
    exit: (id: string, opts?: { stop?: number; limit?: number }) => void;
    position: () => { size: number; avgPrice: number };
  };
  marker: (time: number, price: number, side: 'buy' | 'sell', text: string) => void;
  alert: (time: number, msg: string) => void;
  bgcolor: (i: number, color: string) => void;
}

export interface PineRunOutput {
  plots: { name: string; color: string; lineWidth: number; style: 'line' | 'histogram' | 'circles'; values: (number | null)[] }[];
  hlines: { price: number; title: string; color: string }[];
  logs: { level: 'info' | 'warn' | 'error'; text: string }[];
}

class BreakSig {}
class ContinueSig {}

type Scope = { vars: Map<string, Val>; parent: Scope | null };

export class PineProgram {
  body: Stmt[];
  meta: { title: string; overlay: boolean; isStrategy: boolean; kind: string };
  constructor(code: string) {
    const p = parseProgram(code);
    this.body = p.body;
    this.meta = p.meta;
  }
}

export class PineRunner {
  prog: PineProgram;
  bars: Bar[];
  hooks: PineHooks;
  i = 0;
  globals: Scope = { vars: new Map(), parent: null };
  fns = new Map<string, Extract<Stmt, { k: 'fn' }>>();
  series = new Map<string, Val[]>();
  nodeHist = new Map<number, Val[]>();
  state = new Map<string, any>();
  callStack: number[] = [];
  plots = new Map<string, { name: string; color: string; lineWidth: number; style: 'line' | 'histogram' | 'circles'; values: (number | null)[] }>();
  hlines: { price: number; title: string; color: string }[] = [];
  logs: { level: 'info' | 'warn' | 'error'; text: string }[] = [];
  warned = new Set<string>();
  depth = 0;
  seriesNames: Set<string>;
  inputs: Record<string, Val> = {};

  constructor(prog: PineProgram, bars: Bar[], hooks: PineHooks) {
    this.prog = prog;
    this.bars = bars;
    this.hooks = hooks;
    this.seriesNames = new Set();
    for (const s of prog.body) if (s.k === 'decl') this.seriesNames.add(s.name);
    for (const s of prog.body) if (s.k === 'fn') this.fns.set(s.name, s);
  }

  warn(key: string, text: string) {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.logs.push({ level: 'warn', text });
  }

  runBar(i: number) {
    this.i = i;
    this.callStack = [];
    this.execBlock(this.prog.body, this.globals);
    // snapshot globals as history series
    for (const name of this.seriesNames) {
      let arr = this.series.get(name);
      if (!arr) {
        arr = [];
        this.series.set(name, arr);
      }
      arr[i] = this.globals.vars.has(name) ? this.globals.vars.get(name) : null;
    }
  }

  // ── statements ──
  execBlock(stmts: Stmt[], scope: Scope): Val {
    let last: Val = null;
    for (const s of stmts) last = this.exec(s, scope);
    return last;
  }

  lookup(scope: Scope, name: string): Scope | null {
    let s: Scope | null = scope;
    while (s) {
      if (s.vars.has(name)) return s;
      s = s.parent;
    }
    return null;
  }

  exec(s: Stmt, scope: Scope): Val {
    switch (s.k) {
      case 'decl': {
        if (s.isVar) {
          if (s.inited) {
            return null;
          }
          s.inited = true;
        }
        const v = this.eval(s.e, scope);
        scope.vars.set(s.name, Array.isArray(v) && s.e.k !== 'tuple' ? v : v);
        return null;
      }
      case 'tdecl': {
        const v = this.eval(s.e, scope);
        const arr = Array.isArray(v) ? v : [v];
        s.names.forEach((n, idx) => scope.vars.set(n, arr[idx] ?? null));
        return null;
      }
      case 'assign': {
        const owner = this.lookup(scope, s.name);
        if (!owner) throw new PineError(`Cannot assign to undeclared variable "${s.name}"`, s.line);
        let v = this.eval(s.e, scope);
        if (s.op !== ':=') {
          const cur = owner.vars.get(s.name);
          v = this.binop(s.op[0], cur, v);
        }
        owner.vars.set(s.name, v);
        return null;
      }
      case 'if': {
        const c = this.eval(s.c, scope);
        const child: Scope = { vars: new Map(), parent: scope };
        if (c === true || (typeof c === 'number' && c !== 0 && !Number.isNaN(c))) return this.execBlock(s.body, child);
        if (s.orelse) return this.execBlock(s.orelse, { vars: new Map(), parent: scope });
        return null;
      }
      case 'for': {
        const from = Number(this.eval(s.from, scope));
        const to = Number(this.eval(s.to, scope));
        const by = s.by ? Number(this.eval(s.by, scope)) : from <= to ? 1 : -1;
        if (!by) throw new PineError('"by" step cannot be zero', s.line);
        let guard = 0;
        for (let x = from; by > 0 ? x <= to : x >= to; x += by) {
          if (++guard > 100000) throw new PineError('Loop exceeded 100000 iterations', s.line);
          const child: Scope = { vars: new Map([[s.v, x]]), parent: scope };
          try {
            this.execBlock(s.body, child);
          } catch (e) {
            if (e instanceof BreakSig) break;
            if (e instanceof ContinueSig) continue;
            throw e;
          }
        }
        return null;
      }
      case 'while': {
        let guard = 0;
        while (this.truthy(this.eval(s.c, scope))) {
          if (++guard > 100000) throw new PineError('Loop exceeded 100000 iterations', s.line);
          try {
            this.execBlock(s.body, { vars: new Map(), parent: scope });
          } catch (e) {
            if (e instanceof BreakSig) break;
            if (e instanceof ContinueSig) continue;
            throw e;
          }
        }
        return null;
      }
      case 'fn':
        this.fns.set(s.name, s);
        return null;
      case 'break':
        throw new BreakSig();
      case 'continue':
        throw new ContinueSig();
      case 'expr':
        return this.eval(s.e, scope);
    }
  }

  truthy(v: Val): boolean {
    return v === true || (typeof v === 'number' && v !== 0 && !Number.isNaN(v));
  }

  // ── expressions ──
  binop(op: string, a: Val, b: Val): Val {
    if (op === 'and') return this.truthy(a) && this.truthy(b);
    if (op === 'or') return this.truthy(a) || this.truthy(b);
    if (op === '==') return isNa(a) || isNa(b) ? isNa(a) && isNa(b) : a === b;
    if (op === '!=') return isNa(a) || isNa(b) ? !(isNa(a) && isNa(b)) : a !== b;
    if (op === '+' && (typeof a === 'string' || typeof b === 'string')) return String(a ?? 'NaN') + String(b ?? 'NaN');
    if (isNa(a) || isNa(b)) return ['<', '>', '<=', '>='].includes(op) ? false : null;
    const x = Number(a);
    const y = Number(b);
    switch (op) {
      case '+': return x + y;
      case '-': return x - y;
      case '*': return x * y;
      case '/': return y === 0 ? null : x / y;
      case '%': return y === 0 ? null : x % y;
      case '<': return x < y;
      case '>': return x > y;
      case '<=': return x <= y;
      case '>=': return x >= y;
    }
    return null;
  }

  builtinSeries(name: string, back = 0): Val {
    const j = this.i - back;
    if (j < 0 || j >= this.bars.length) return null;
    const b = this.bars[j];
    switch (name) {
      case 'open': return b.open;
      case 'high': return b.high;
      case 'low': return b.low;
      case 'close': return b.close;
      case 'volume': return b.volume;
      case 'hl2': return (b.high + b.low) / 2;
      case 'hlc3': return (b.high + b.low + b.close) / 3;
      case 'ohlc4': return (b.open + b.high + b.low + b.close) / 4;
      case 'hlcc4': return (b.high + b.low + 2 * b.close) / 4;
      case 'time': return b.time;
      case 'bar_index': return j;
      case 'time_close': return b.time;
    }
    return undefined;
  }

  dotted(e: Expr): string | null {
    if (e.k === 'id') return e.name;
    if (e.k === 'member') {
      const base = this.dotted(e.obj);
      return base ? `${base}.${e.prop}` : null;
    }
    return null;
  }

  eval(e: Expr, scope: Scope): Val {
    switch (e.k) {
      case 'num': return e.v;
      case 'str': return e.v;
      case 'bool': return e.v;
      case 'na': return null;
      case 'color': return e.v;
      case 'tuple': return e.items.map((x) => this.eval(x, scope));
      case 'ifx': return this.exec(e.stmt, scope);
      case 'tern': return this.truthy(this.eval(e.c, scope)) ? this.eval(e.a, scope) : this.eval(e.b, scope);
      case 'un': {
        const v = this.eval(e.e, scope);
        if (e.op === 'not') return !this.truthy(v);
        if (isNa(v)) return null;
        return e.op === '-' ? -Number(v) : Number(v);
      }
      case 'bin': {
        if (e.op === 'and') {
          const l = this.eval(e.l, scope);
          return this.truthy(l) ? this.truthy(this.eval(e.r, scope)) : false;
        }
        if (e.op === 'or') {
          const l = this.eval(e.l, scope);
          return this.truthy(l) ? true : this.truthy(this.eval(e.r, scope));
        }
        return this.binop(e.op, this.eval(e.l, scope), this.eval(e.r, scope));
      }
      case 'id': {
        const owner = this.lookup(scope, e.name);
        if (owner) return owner.vars.get(e.name);
        const bs = this.builtinSeries(e.name);
        if (bs !== undefined) return bs;
        const c = this.constant(e.name);
        if (c !== undefined) return c;
        throw new PineError(`Undeclared identifier "${e.name}"`, e.line);
      }
      case 'member': {
        const name = this.dotted(e);
        if (name) {
          const root = name.split('.')[0];
          if (!this.lookup(scope, root)) {
            const c = this.constant(name);
            if (c !== undefined) return c;
            if (name === 'ta.tr') return this.trueRange(this.i);
            if (name === 'ta.vwap') {
              let st = this.state.get('ta.vwap.var');
              if (!st) { st = {}; this.state.set('ta.vwap.var', st); }
              const b = this.bars[this.i];
              const day = Math.floor(b.time / 86_400_000);
              if (st.day !== day) { st.day = day; st.pv = 0; st.vv = 0; }
              st.pv += ((b.high + b.low + b.close) / 3) * b.volume;
              st.vv += b.volume;
              return st.vv === 0 ? null : st.pv / st.vv;
            }
            throw new PineError(`Unknown variable "${name}"`, e.line);
          }
        }
        throw new PineError(`Property access ".${e.prop}" is not supported`, e.line);
      }
      case 'index': {
        const n = Number(this.eval(e.idx, scope));
        if (Number.isNaN(n)) return null;
        if (e.obj.k === 'id') {
          const name = e.obj.name;
          const owner = this.lookup(scope, name);
          if (owner && owner === this.globals) {
            if (n === 0) return owner.vars.get(name);
            const arr = this.series.get(name);
            const j = this.i - n;
            return arr && j >= 0 ? (arr[j] ?? null) : null;
          }
          if (!owner) {
            const bs = this.builtinSeries(name, n);
            if (bs !== undefined) return bs;
          }
          if (owner) {
            // local variable history is not tracked
            return n === 0 ? owner.vars.get(name) : null;
          }
        }
        // expression history: remember the base value each bar
        const base = this.eval(e.obj, scope);
        let hist = this.nodeHist.get(e.id);
        if (!hist) {
          hist = [];
          this.nodeHist.set(e.id, hist);
        }
        hist[this.i] = base;
        const j = this.i - n;
        return j >= 0 ? (hist[j] ?? null) : null;
      }
      case 'call':
        return this.call(e, scope);
    }
  }

  constant(name: string): Val {
    if (name.startsWith('color.')) {
      const c = name.slice(6);
      if (TV_COLORS[c]) return TV_COLORS[c];
    }
    switch (name) {
      case 'strategy.long': return 'long';
      case 'strategy.short': return 'short';
      case 'strategy.position_size': return this.hooks.strategy.position().size;
      case 'strategy.position_avg_price': {
        const p = this.hooks.strategy.position();
        return p.size === 0 ? null : p.avgPrice;
      }
      case 'barstate.islast': return this.i === this.bars.length - 1;
      case 'barstate.isfirst': return this.i === 0;
      case 'barstate.isconfirmed': return this.bars[this.i].closed || this.i < this.bars.length - 1;
      case 'barstate.ishistory': return this.i < this.bars.length - 1;
      case 'barstate.isrealtime': return this.i === this.bars.length - 1 && !this.bars[this.i].closed;
      case 'barstate.isnew': return true;
      case 'timeframe.period': return '';
      case 'timeframe.isintraday': return true;
      case 'timeframe.isdaily': return false;
      case 'syminfo.tickerid': return 'SYMBOL';
      case 'syminfo.ticker': return 'SYMBOL';
      case 'syminfo.mintick': return 0.01;
      case 'math.pi': return Math.PI;
      case 'math.e': return Math.E;
      case 'dayofweek': return new Date(this.bars[this.i].time).getUTCDay() + 1;
      case 'hour': return new Date(this.bars[this.i].time).getUTCHours();
      case 'minute': return new Date(this.bars[this.i].time).getUTCMinutes();
      case 'month': return new Date(this.bars[this.i].time).getUTCMonth() + 1;
      case 'year': return new Date(this.bars[this.i].time).getUTCFullYear();
      case 'dayofmonth': return new Date(this.bars[this.i].time).getUTCDate();
      case 'last_bar_index': return this.bars.length - 1;
    }
    if (/^(plot|shape|location|size|display|line|label|hline|position|extend|xloc|yloc|text|font|format|barmerge|currency|session|scale|alert)\./.test(name)) return name;
    return undefined;
  }

  trueRange(i: number): number {
    const b = this.bars[i];
    if (i === 0) return b.high - b.low;
    const pc = this.bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
  }

  stateFor(node: number): any {
    const key = this.callStack.join('>') + '#' + node;
    let st = this.state.get(key);
    if (!st) {
      st = {};
      this.state.set(key, st);
    }
    return st;
  }

  call(e: Extract<Expr, { k: 'call' }>, scope: Scope): Val {
    const name = this.dotted(e.callee);
    if (!name) throw new PineError('Unsupported call target', e.line);
    const pos: Val[] = [];
    const named: Record<string, Val> = {};
    // evaluate arguments (strategy.exit etc. need nothing lazy)
    for (const a of e.args) {
      const v = this.eval(a.e, scope);
      if (a.name) named[a.name] = v;
      else pos.push(v);
    }
    const args = {
      pos,
      named,
      get: (idx: number, key?: string, def?: Val) => {
        if (key && key in named) return named[key];
        return idx >= 0 && idx < pos.length ? pos[idx] : def;
      },
    };

    // array methods: arr.push(x), arr.size() …
    if (name.includes('.')) {
      const root = name.split('.')[0];
      const owner = this.lookup(scope, root);
      if (owner) {
        const recv = owner.vars.get(root);
        if (Array.isArray(recv)) return this.arrayOp(name.slice(root.length + 1), [recv, ...pos], e.line);
        throw new PineError(`"${name}()" is not supported (only array methods are)`, e.line);
      }
    }

    // user functions first
    const fn = this.fns.get(name);
    if (fn && !this.lookup(scope, name.split('.')[0])) {
      if (++this.depth > 50) throw new PineError('Function call depth exceeded', e.line);
      const child: Scope = { vars: new Map(), parent: this.globals };
      fn.params.forEach((p, idx) => child.vars.set(p, p in named ? named[p] : pos[idx] ?? null));
      this.callStack.push(e.id);
      try {
        return this.execBlock(fn.body, child);
      } finally {
        this.callStack.pop();
        this.depth--;
      }
    }
    return this.builtin(name, args, e);
  }

  // ── ta helpers with per-call-site state ──
  private sma(st: any, v: Val, len: number): Val {
    const buf: Val[] = (st.buf ||= []);
    buf.push(v);
    if (buf.length > len) buf.shift();
    if (buf.length < len) return null;
    let s = 0;
    for (const x of buf) {
      if (isNa(x)) return null;
      s += x;
    }
    return s / len;
  }
  private ema(st: any, v: Val, len: number, alpha: number): Val {
    if (isNa(v)) return st.prev ?? null;
    if (st.prev === undefined || st.prev === null) {
      st.n = (st.n || 0) + 1;
      st.sum = (st.sum || 0) + v;
      if (st.n < len) return null;
      st.prev = st.sum / len;
      return st.prev;
    }
    st.prev = alpha * v + (1 - alpha) * st.prev;
    return st.prev;
  }
  private wma(st: any, v: Val, len: number): Val {
    const buf: Val[] = (st.buf ||= []);
    buf.push(v);
    if (buf.length > len) buf.shift();
    if (buf.length < len) return null;
    let num = 0;
    let den = 0;
    for (let k = 0; k < len; k++) {
      if (isNa(buf[k])) return null;
      num += buf[k] * (k + 1);
      den += k + 1;
    }
    return num / den;
  }

  builtin(name: string, a: { pos: Val[]; named: Record<string, Val>; get: (i: number, k?: string, d?: Val) => Val }, e: Extract<Expr, { k: 'call' }>): Val {
    const line = e.line;
    const i = this.i;
    const bars = this.bars;
    const st = () => this.stateFor(e.id);
    const num = (idx: number, key?: string, def?: number) => {
      const v = a.get(idx, key, def);
      return isNa(v) ? NaN : Number(v);
    };

    // ── declarations & inputs ──
    if (name === 'indicator' || name === 'strategy' || name === 'library') return null;
    if (name.startsWith('input')) {
      const sub = name === 'input' ? 'any' : name.slice(6);
      if (sub === 'source') return a.get(0, 'defval', this.builtinSeries('close'));
      const def = a.get(0, 'defval', sub === 'bool' ? false : sub === 'string' ? '' : 0);
      return def;
    }

    // ── plotting ──
    if (name === 'plot' || name === 'plotchar' && false) {
      const v = a.get(0, 'series');
      const title = String(a.get(1, 'title', 'Plot'));
      const colorArg = a.get(-1, 'color', '#2962FF');
      const styleArg = String(a.get(-1, 'style', 'plot.style_line'));
      const lw = Number(a.get(-1, 'linewidth', 2)) || 2;
      const key = `${e.id}`;
      let p = this.plots.get(key);
      if (!p) {
        p = {
          name: title,
          color: typeof colorArg === 'string' ? colorArg : '#2962FF',
          lineWidth: lw,
          style: /histogram|columns/.test(styleArg) ? 'histogram' : /circles|cross|stepline_diamond/.test(styleArg) ? 'circles' : 'line',
          values: new Array(bars.length).fill(null),
        };
        this.plots.set(key, p);
      }
      if (typeof colorArg === 'string' && !isNa(v)) p.color = colorArg;
      p.values[i] = isNa(v) ? null : Number(v);
      return null;
    }
    if (name === 'plotshape' || name === 'plotchar' || name === 'plotarrow') {
      const cond = name === 'plotarrow' ? !isNa(a.get(0, 'series')) && Number(a.get(0, 'series')) !== 0 : this.truthy(a.get(0, 'series'));
      if (!cond) return null;
      const style = String(a.get(-1, 'style', ''));
      const loc = String(a.get(-1, 'location', 'location.abovebar'));
      const text = String(a.get(-1, 'text', a.get(1, 'title', '')) ?? '');
      let side: 'buy' | 'sell' = /down|above/.test(style + loc) && !/up/.test(style) ? 'sell' : 'buy';
      if (/triangleup|arrowup|labelup|diamond|circle|cross|xcross|square|flag/.test(style) && !/down/.test(style)) side = loc.includes('abovebar') && !/up/.test(style) ? 'sell' : 'buy';
      if (/down/.test(style)) side = 'sell';
      if (/up/.test(style)) side = 'buy';
      const b = bars[i];
      const price = loc.includes('belowbar') ? b.low : loc.includes('abovebar') ? b.high : b.close;
      this.hooks.marker(b.time, price, side, text);
      return null;
    }
    if (name === 'hline') {
      const price = num(0, 'price');
      const key = `h${e.id}`;
      if (!this.state.has(key)) {
        this.state.set(key, true);
        const col = a.get(2, 'color', '#787B86');
        this.hlines.push({ price, title: String(a.get(1, 'title', 'Level')), color: typeof col === 'string' ? col : '#787B86' });
      }
      return null;
    }
    if (name === 'bgcolor') {
      const c = a.get(0, 'color');
      if (typeof c === 'string') this.hooks.bgcolor(i, c);
      return null;
    }
    if (name === 'alertcondition') {
      if (this.truthy(a.get(0, 'condition'))) this.hooks.alert(bars[i].time, String(a.get(2, 'message', a.get(1, 'title', 'Alert'))));
      return null;
    }
    if (name === 'alert') {
      this.hooks.alert(bars[i].time, String(a.get(0, 'message', 'Alert')));
      return null;
    }
    if (name === 'log.info' || name === 'log.warning' || name === 'log.error') {
      if (i === bars.length - 1) this.logs.push({ level: name === 'log.info' ? 'info' : name === 'log.warning' ? 'warn' : 'error', text: String(a.get(0, 'message', '')) });
      return null;
    }
    if (name === 'runtime.error') throw new PineError(String(a.get(0, 'message', 'runtime error')), line);

    // ── strategy ──
    if (name === 'strategy.entry') {
      if (a.get(1, 'direction') === undefined) throw new PineError('strategy.entry needs a direction (strategy.long / strategy.short)', line);
      const cond = a.named.when === undefined || this.truthy(a.named.when);
      if (cond) this.hooks.strategy.entry(String(a.get(0, 'id')), a.get(1, 'direction') === 'short' ? 'short' : 'long', a.named.comment ? String(a.named.comment) : undefined);
      return null;
    }
    if (name === 'strategy.order') {
      this.hooks.strategy.entry(String(a.get(0, 'id')), a.get(1, 'direction') === 'short' ? 'short' : 'long');
      return null;
    }
    if (name === 'strategy.close') {
      this.hooks.strategy.close(String(a.get(0, 'id')), a.named.comment ? String(a.named.comment) : undefined);
      return null;
    }
    if (name === 'strategy.close_all') {
      this.hooks.strategy.close('', a.named.comment ? String(a.named.comment) : 'Close all');
      return null;
    }
    if (name === 'strategy.exit') {
      const id = String(a.get(1, 'from_entry', a.get(0, 'id')));
      const stop = isNa(a.named.stop) ? undefined : Number(a.named.stop);
      const limit = isNa(a.named.limit) ? undefined : Number(a.named.limit);
      if (stop !== undefined || limit !== undefined) this.hooks.strategy.exit(id, { stop, limit });
      return null;
    }
    if (name === 'strategy.cancel' || name === 'strategy.cancel_all') return null;

    // ── ta.* ──
    if (name.startsWith('ta.')) return this.ta(name.slice(3), a, st, e);

    // ── math / misc ──
    switch (name) {
      case 'nz': return isNa(a.get(0)) ? (a.get(1, 'replacement', 0) as Val) : a.get(0);
      case 'na': return isNa(a.get(0));
      case 'fixnan': {
        const s = st();
        if (!isNa(a.get(0))) s.last = a.get(0);
        return s.last ?? null;
      }
      case 'math.abs': return isNa(a.get(0)) ? null : Math.abs(num(0));
      case 'math.max': { const vals = a.pos.filter((v) => !isNa(v)); return vals.length === a.pos.length ? Math.max(...vals.map(Number)) : null; }
      case 'math.min': { const vals = a.pos.filter((v) => !isNa(v)); return vals.length === a.pos.length ? Math.min(...vals.map(Number)) : null; }
      case 'math.round': {
        if (isNa(a.get(0))) return null;
        const p = a.get(1) !== undefined ? Number(a.get(1)) : 0;
        const f = Math.pow(10, p);
        return Math.round(num(0) * f) / f;
      }
      case 'math.floor': return isNa(a.get(0)) ? null : Math.floor(num(0));
      case 'math.ceil': return isNa(a.get(0)) ? null : Math.ceil(num(0));
      case 'math.sqrt': return isNa(a.get(0)) ? null : Math.sqrt(num(0));
      case 'math.pow': return isNa(a.get(0)) || isNa(a.get(1)) ? null : Math.pow(num(0), num(1));
      case 'math.log': return isNa(a.get(0)) ? null : Math.log(num(0));
      case 'math.log10': return isNa(a.get(0)) ? null : Math.log10(num(0));
      case 'math.exp': return isNa(a.get(0)) ? null : Math.exp(num(0));
      case 'math.sign': return isNa(a.get(0)) ? null : Math.sign(num(0));
      case 'math.avg': { const vals = a.pos.filter((v) => !isNa(v)); return vals.length === a.pos.length ? vals.reduce((x, y) => x + Number(y), 0) / vals.length : null; }
      case 'math.sin': return Math.sin(num(0));
      case 'math.cos': return Math.cos(num(0));
      case 'math.tan': return Math.tan(num(0));
      case 'math.random': return Math.random();
      case 'int': return isNa(a.get(0)) ? null : Math.trunc(num(0));
      case 'float': return isNa(a.get(0)) ? null : num(0);
      case 'bool': return this.truthy(a.get(0));
      case 'color.new': return toRgba(String(a.get(0)), num(1, 'transp', 0));
      case 'color.rgb': return toRgba(`rgb(${num(0)},${num(1)},${num(2)})`.replace('rgb', 'rgba').replace(')', ',1)'), num(3, 'transp', 0));
      case 'str.tostring': return isNa(a.get(0)) ? 'NaN' : typeof a.get(0) === 'number' ? String(+Number(a.get(0)).toFixed(8)) : String(a.get(0));
      case 'str.length': return String(a.get(0) ?? '').length;
      case 'str.contains': return String(a.get(0) ?? '').includes(String(a.get(1) ?? ''));
      case 'str.format': {
        let s = String(a.get(0) ?? '');
        a.pos.slice(1).forEach((v, k) => (s = s.replace(new RegExp(`\\{${k}[^}]*\\}`, 'g'), String(v))));
        return s;
      }
      case 'timestamp': {
        const nums = a.pos.map(Number);
        return Date.UTC(nums[0], (nums[1] || 1) - 1, nums[2] || 1, nums[3] || 0, nums[4] || 0, nums[5] || 0);
      }
      case 'request.security':
      case 'request.security_lower_tf': {
        this.warn('rs', 'request.security() runs on the chart timeframe only — higher-timeframe values are approximated, not fetched.');
        return a.get(2, 'expression');
      }
      case 'timeframe.in_seconds': return 60;
      case 'timeframe.change': return false;
    }
    if (/^(line|box|label|table|polyline|linefill|chart)\./.test(name)) {
      this.warn('draw:' + name.split('.')[0], `Drawing objects (${name.split('.')[0]}.*) are not rendered yet — calls are ignored so the rest of the script still runs.`);
      return name.endsWith('.new') ? {} : null;
    }
    if (name.startsWith('array.')) return this.arrayOp(name.slice(6), a.pos, line);
    if (/^map\./.test(name) || /^matrix\./.test(name)) {
      throw new PineError(`${name}() — maps/matrices are not supported yet`, line);
    }
    throw new PineError(`Unsupported function "${name}()"`, line);
  }

  arrayOp(op: string, p: Val[], line: number): Val {
    if (op === 'new' || op.startsWith('new_')) {
      const size = Math.max(0, Math.round(Number(p[0] ?? 0)));
      return new Array(size).fill(p[1] ?? null);
    }
    if (op === 'from') return [...p];
    const arr = p[0] as Val[];
    if (!Array.isArray(arr)) throw new PineError(`array.${op}() needs an array`, line);
    const nums = () => arr.filter((x) => !isNa(x)).map(Number);
    switch (op) {
      case 'push': arr.push(p[1]); return null;
      case 'pop': return arr.length ? arr.pop() : null;
      case 'shift': return arr.length ? arr.shift() : null;
      case 'unshift': arr.unshift(p[1]); return null;
      case 'get': { const k = Math.round(Number(p[1])); return k >= 0 && k < arr.length ? arr[k] : null; }
      case 'set': { const k = Math.round(Number(p[1])); if (k >= 0 && k < arr.length) arr[k] = p[2]; return null; }
      case 'size': return arr.length;
      case 'clear': arr.length = 0; return null;
      case 'first': return arr.length ? arr[0] : null;
      case 'last': return arr.length ? arr[arr.length - 1] : null;
      case 'includes': return arr.includes(p[1]);
      case 'indexof': return arr.indexOf(p[1]);
      case 'remove': { const k = Math.round(Number(p[1])); return k >= 0 && k < arr.length ? arr.splice(k, 1)[0] : null; }
      case 'insert': arr.splice(Math.round(Number(p[1])), 0, p[2]); return null;
      case 'reverse': arr.reverse(); return null;
      case 'copy': return [...arr];
      case 'slice': return arr.slice(Math.round(Number(p[1])), Math.round(Number(p[2])));
      case 'sum': return nums().reduce((x, y) => x + y, 0);
      case 'avg': { const n = nums(); return n.length ? n.reduce((x, y) => x + y, 0) / n.length : null; }
      case 'min': { const n = nums(); return n.length ? Math.min(...n) : null; }
      case 'max': { const n = nums(); return n.length ? Math.max(...n) : null; }
      case 'sort': arr.sort((x, y) => Number(x) - Number(y)); return null;
    }
    throw new PineError(`array.${op}() is not supported yet`, line);
  }

  ta(fname: string, a: { pos: Val[]; named: Record<string, Val>; get: (i: number, k?: string, d?: Val) => Val }, st: () => any, e: Extract<Expr, { k: 'call' }>): Val {
    const i = this.i;
    const bars = this.bars;
    const S = st();
    const len = (idx: number, key = 'length') => {
      const v = a.get(idx, key);
      return Math.max(1, Math.round(Number(v)));
    };
    const src = (idx = 0, key = 'source') => {
      const v = a.get(idx, key);
      return v;
    };
    switch (fname) {
      case 'sma': return this.sma(S, src(), len(1));
      case 'ema': { const L = len(1); return this.ema(S, src(), L, 2 / (L + 1)); }
      case 'rma': { const L = len(1); return this.ema(S, src(), L, 1 / L); }
      case 'wma': return this.wma(S, src(), len(1));
      case 'vwma': {
        const L = len(1);
        const v = src();
        const vol = bars[i].volume;
        const buf: Val[] = (S.b ||= []);
        buf.push([v, vol]);
        if (buf.length > L) buf.shift();
        if (buf.length < L) return null;
        let n = 0, d = 0;
        for (const [x, w] of buf) {
          if (isNa(x)) return null;
          n += x * w;
          d += w;
        }
        return d === 0 ? null : n / d;
      }
      case 'hma': {
        const L = len(1);
        const v = src();
        const w1 = this.wma((S.w1 ||= {}), v, Math.max(1, Math.floor(L / 2)));
        const w2 = this.wma((S.w2 ||= {}), v, L);
        const diff = isNa(w1) || isNa(w2) ? null : 2 * w1 - w2;
        return this.wma((S.w3 ||= {}), diff, Math.max(1, Math.round(Math.sqrt(L))));
      }
      case 'rsi': {
        const L = len(1);
        const v = src();
        const prev = S.pv;
        S.pv = v;
        if (isNa(v) || isNa(prev)) return null;
        const ch = v - prev;
        const up = this.ema((S.u ||= {}), Math.max(ch, 0), L, 1 / L);
        const dn = this.ema((S.d ||= {}), Math.max(-ch, 0), L, 1 / L);
        if (isNa(up) || isNa(dn)) return null;
        return dn === 0 ? 100 : up === 0 ? 0 : 100 - 100 / (1 + up / dn);
      }
      case 'tr': return this.trueRange(i);
      case 'atr': { const L = len(0); return this.ema(S, this.trueRange(i), L, 1 / L); }
      case 'highest':
      case 'lowest': {
        const one = a.pos.length === 1 && a.named.source === undefined;
        const L = one ? len(0) : len(1);
        const v = one ? (fname === 'highest' ? bars[i].high : bars[i].low) : src();
        const buf: Val[] = (S.b ||= []);
        buf.push(v);
        if (buf.length > L) buf.shift();
        if (buf.length < L) return null;
        let m = fname === 'highest' ? -Infinity : Infinity;
        for (const x of buf) {
          if (isNa(x)) return null;
          m = fname === 'highest' ? Math.max(m, x) : Math.min(m, x);
        }
        return m;
      }
      case 'change': {
        const L = a.get(1, 'length') !== undefined ? len(1) : 1;
        const v = src();
        const buf: Val[] = (S.b ||= []);
        buf.push(v);
        if (buf.length > L + 1) buf.shift();
        if (buf.length <= L) return null;
        return isNa(v) || isNa(buf[0]) ? null : v - buf[0];
      }
      case 'mom':
      case 'roc': {
        const L = len(1);
        const v = src();
        const buf: Val[] = (S.b ||= []);
        buf.push(v);
        if (buf.length > L + 1) buf.shift();
        if (buf.length <= L || isNa(v) || isNa(buf[0])) return null;
        return fname === 'mom' ? v - buf[0] : buf[0] === 0 ? null : (100 * (v - buf[0])) / buf[0];
      }
      case 'stdev': {
        const L = len(1);
        const v = src();
        const buf: Val[] = (S.b ||= []);
        buf.push(v);
        if (buf.length > L) buf.shift();
        if (buf.length < L || buf.some(isNa)) return null;
        const mean = buf.reduce((x: number, y: number) => x + y, 0) / L;
        return Math.sqrt(buf.reduce((x: number, y: number) => x + (y - mean) ** 2, 0) / L);
      }
      case 'sum': {
        const L = len(1);
        const v = src();
        const buf: Val[] = (S.b ||= []);
        buf.push(v);
        if (buf.length > L) buf.shift();
        if (buf.length < L || buf.some(isNa)) return null;
        return buf.reduce((x: number, y: number) => x + y, 0);
      }
      case 'cum': {
        const v = src();
        S.t = (S.t || 0) + (isNa(v) ? 0 : v);
        return S.t;
      }
      case 'cci': {
        const L = len(1);
        const v = src();
        const buf: Val[] = (S.b ||= []);
        buf.push(v);
        if (buf.length > L) buf.shift();
        if (buf.length < L || buf.some(isNa)) return null;
        const mean = buf.reduce((x: number, y: number) => x + y, 0) / L;
        const dev = buf.reduce((x: number, y: number) => x + Math.abs(y - mean), 0) / L;
        return dev === 0 ? 0 : (v - mean) / (0.015 * dev);
      }
      case 'stoch': {
        const L = len(3);
        const c = a.get(0, 'source');
        const hb: Val[] = (S.h ||= []);
        const lb: Val[] = (S.l ||= []);
        hb.push(a.get(1, 'high'));
        lb.push(a.get(2, 'low'));
        if (hb.length > L) hb.shift();
        if (lb.length > L) lb.shift();
        if (hb.length < L || hb.some(isNa) || lb.some(isNa) || isNa(c)) return null;
        const hh = Math.max(...hb);
        const ll = Math.min(...lb);
        return hh === ll ? 0 : (100 * (c - ll)) / (hh - ll);
      }
      case 'bb': {
        const L = len(1);
        const mult = Number(a.get(2, 'mult', 2));
        const v = src();
        const buf: Val[] = (S.b ||= []);
        buf.push(v);
        if (buf.length > L) buf.shift();
        if (buf.length < L || buf.some(isNa)) return [null, null, null];
        const mean = buf.reduce((x: number, y: number) => x + y, 0) / L;
        const sd = Math.sqrt(buf.reduce((x: number, y: number) => x + (y - mean) ** 2, 0) / L);
        return [mean, mean + mult * sd, mean - mult * sd];
      }
      case 'macd': {
        const f = Number(a.get(1, 'fastlen', 12));
        const s = Number(a.get(2, 'slowlen', 26));
        const g = Number(a.get(3, 'siglen', 9));
        const v = src();
        const ef = this.ema((S.f ||= {}), v, f, 2 / (f + 1));
        const es = this.ema((S.s ||= {}), v, s, 2 / (s + 1));
        const m = isNa(ef) || isNa(es) ? null : ef - es;
        const sig = this.ema((S.g ||= {}), m, g, 2 / (g + 1));
        return [m, sig, isNa(m) || isNa(sig) ? null : (m as number) - (sig as number)];
      }
      case 'crossover':
      case 'crossunder':
      case 'cross': {
        const x = a.get(0);
        const y = a.get(1);
        const px = S.px;
        const py = S.py;
        S.px = x;
        S.py = y;
        if ([x, y, px, py].some(isNa)) return false;
        const over = px <= py && x > y;
        const under = px >= py && x < y;
        return fname === 'crossover' ? over : fname === 'crossunder' ? under : over || under;
      }
      case 'barssince': {
        if (this.truthy(a.get(0))) S.n = 0;
        else if (S.n !== undefined) S.n++;
        return S.n === undefined ? null : S.n;
      }
      case 'valuewhen': {
        const occ = Number(a.get(2, 'occurrence', 0));
        const list: Val[] = (S.l ||= []);
        if (this.truthy(a.get(0))) list.unshift(a.get(1));
        return list[occ] ?? null;
      }
      case 'pivothigh':
      case 'pivotlow': {
        const two = a.pos.length <= 2 && a.named.source === undefined;
        const left = Math.round(Number(two ? a.get(0, 'leftbars') : a.get(1, 'leftbars')));
        const right = Math.round(Number(two ? a.get(1, 'rightbars') : a.get(2, 'rightbars')));
        const v = two ? (fname === 'pivothigh' ? bars[i].high : bars[i].low) : a.get(0, 'source');
        const buf: Val[] = (S.b ||= []);
        buf.push(v);
        const need = left + right + 1;
        if (buf.length > need) buf.shift();
        if (buf.length < need) return null;
        const mid = buf[left];
        if (isNa(mid)) return null;
        for (let k = 0; k < need; k++) {
          if (k === left) continue;
          if (isNa(buf[k])) return null;
          if (fname === 'pivothigh' ? buf[k] > mid : buf[k] < mid) return null;
          if (k < left && (fname === 'pivothigh' ? buf[k] === mid : buf[k] === mid) && false) return null;
        }
        return mid;
      }
      case 'supertrend': {
        const f = Number(a.get(0, 'factor'));
        const L = len(1, 'atrPeriod');
        const b = bars[i];
        const atr = this.ema((S.atr ||= {}), this.trueRange(i), L, 1 / L);
        if (isNa(atr)) {
          S.pc = b.close;
          return [null, null];
        }
        const src = (b.high + b.low) / 2;
        let upper = src + f * atr;
        let lower = src - f * atr;
        const pl = S.pl, pu = S.pu, pc = S.pc;
        lower = pl === undefined || lower > pl || pc < pl ? lower : pl;
        upper = pu === undefined || upper < pu || pc > pu ? upper : pu;
        let dir: number;
        if (S.pst === undefined) dir = 1;
        else if (S.pst === pu) dir = b.close > upper ? -1 : 1;
        else dir = b.close < lower ? 1 : -1;
        const stv = dir === -1 ? lower : upper;
        S.pl = lower; S.pu = upper; S.pst = stv; S.pc = b.close;
        return [stv, dir];
      }
      case 'vwap': {
        const b = bars[i];
        const v = a.pos.length ? a.get(0, 'source') : (b.high + b.low + b.close) / 3;
        const day = Math.floor(b.time / 86_400_000);
        if (S.day !== day) { S.day = day; S.pv = 0; S.vv = 0; }
        S.pv += (isNa(v) ? 0 : v) * b.volume;
        S.vv += b.volume;
        return S.vv === 0 ? null : S.pv / S.vv;
      }
      case 'median': {
        const L = len(1);
        const buf: Val[] = (S.b ||= []);
        buf.push(src());
        if (buf.length > L) buf.shift();
        if (buf.length < L || buf.some(isNa)) return null;
        const srt = [...buf].sort((x: number, y: number) => x - y);
        return srt[Math.floor(L / 2)];
      }
      case 'rising':
      case 'falling': {
        const L = len(1);
        const v = src();
        const buf: Val[] = (S.b ||= []);
        buf.push(v);
        if (buf.length > L + 1) buf.shift();
        if (buf.length <= L || buf.some(isNa)) return false;
        for (let k = 1; k < buf.length; k++) if (fname === 'rising' ? buf[k] <= buf[k - 1] : buf[k] >= buf[k - 1]) return false;
        return true;
      }
    }
    throw new PineError(`Unsupported function "ta.${fname}()" — supported: sma, ema, rma, wma, vwma, hma, rsi, atr, tr, macd, bb, stoch, cci, supertrend, vwap, median, highest, lowest, change, mom, roc, stdev, sum, cum, crossover, crossunder, cross, barssince, valuewhen, pivothigh, pivotlow, rising, falling`, e.line);
  }
}

/** Heuristic: is this real Pine (vs. the legacy JS-flavoured scripts the app shipped with)? */
export function looksLikeRealPine(code: string): boolean {
  if (/\b(const|let)\s+[A-Za-z_]\w*\s*=/.test(code)) return false;
  if (/^\s*if\s*\(.*\)\s*\{/m.test(code) || /\)\s*\{\s*$/m.test(code)) return false;
  if (/;\s*$/m.test(code)) return false;
  if (/\bplot\s*\([^)]*,\s*['"]#[0-9a-fA-F]{6}['"]/.test(code)) return false; // legacy positional plot colors
  return true;
}

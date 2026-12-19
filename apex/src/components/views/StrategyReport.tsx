/**
 * Explore -> Strategies: the professional report for a saved backtest.
 *  - StrategyListCard: compact card in the list (tap to open the report).
 *  - StrategyDetail: full report page with Overview / Performance / Trades / How it works.
 * Everything is drawn from the saved StrategyReportEntry; nothing is re-run here.
 */
import { maxOf, minOf } from '../../utils/format';
import React, { useId, useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Code2, Copy, FlaskConical, Sparkles, Trash2 } from 'lucide-react';
import type { StrategyReportEntry, StrategyReportExtra } from '../../types/trading';
import { fmtNum, fmtSigned } from '../ui/BacktestStats';
import { StoredImage } from '../ui/StoredImage';

const UP = '#089981', DOWN = '#F23645', ACCENT = '#2962FF';
const day = (t: number) => (t ? new Date(t).toLocaleDateString(undefined, { year: '2-digit', month: 'short', day: 'numeric' }) : '?');
const dayShort = (t: number) => (t ? new Date(t).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }) : '');
const when = (t: number) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const compact = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(0)}k`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return Number(n.toFixed(a >= 100 ? 0 : 1)).toString();
};
const ddText = (n: number, d = 1) => (n < 0.05 ? '0%' : `-${fmtNum(n, d)}%`);
const tone = (n: number) => (n > 0 ? UP : n < 0 ? DOWN : undefined);
const hold = (ms: number) => {
  if (!ms) return '–';
  const m = ms / 60000;
  if (m < 90) return `${Math.round(m)} min`;
  const h = m / 60;
  if (h < 48) return `${h.toFixed(1)} h`;
  return `${(h / 24).toFixed(1)} days`;
};

/* ------------------------------------------------------------------ the AI's write-up -> sections */

export interface StrategyBrief {
  type?: string; idea?: string; entryLong?: string; entryShort?: string; exit?: string;
  stopLoss?: string; takeProfit?: string; size?: string; filters?: string; bestFor?: string;
  summary?: string; strengths: string[]; watchOut: string[];
  /** The write-up could not be split into labelled parts (older saves): shown as plain notes. */
  raw?: string;
}

const LABELS: [RegExp, keyof Omit<StrategyBrief, 'strengths' | 'watchOut' | 'raw'> | 'strengths' | 'watchOut'][] = [
  [/^type\b/i, 'type'], [/^(idea|concept)\b/i, 'idea'],
  [/^entry\s*long\b/i, 'entryLong'], [/^entry\s*short\b/i, 'entryShort'],
  [/^(entry|rules?:?\s*-?\s*entry)\b/i, 'entryLong'],
  [/^exit\b/i, 'exit'], [/^stop(\s*loss)?\b/i, 'stopLoss'], [/^(take\s*profit|target)\b/i, 'takeProfit'],
  [/^(position\s*size|size)\b/i, 'size'], [/^filters?\b/i, 'filters'], [/^best\s*for\b/i, 'bestFor'],
  [/^(summary|result)\b/i, 'summary'], [/^strengths?\b/i, 'strengths'], [/^watch\s*out\b/i, 'watchOut'],
];

export function parseStrategyBrief(text: string): StrategyBrief {
  const out: StrategyBrief = { strengths: [], watchOut: [] };
  let list: 'strengths' | 'watchOut' | null = null;
  let seen = 0;
  const lines = (text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  lines.forEach((line, idx) => {
    const bullet = /^[-•·]\s*/.test(line);
    const body = line.replace(/^[-•·]\s*/, '');
    const m = /^([A-Za-z][A-Za-z ]{1,22}):\s*(.*)$/.exec(body);
    if (m) {
      const hit = LABELS.find(([re]) => re.test(m[1]));
      if (hit) {
        seen++;
        const key = hit[1];
        const val = m[2].trim();
        if (key === 'strengths' || key === 'watchOut') { list = key; if (val) out[key].push(val); }
        else {
          list = null;
          // Old format: "Risk: stop, target, size" lands in the stop-loss box.
          (out as any)[key] = (out as any)[key] ? `${(out as any)[key]} ${val}` : val;
        }
        return;
      }
      if (/^risk$/i.test(m[1])) { seen++; list = null; out.stopLoss = m[2].trim(); return; }
    }
    if (list && bullet) { out[list].push(body); return; }
    if (list && !bullet && /^[-•·]/.test(line) === false && out[list].length) { out[list][out[list].length - 1] += ` ${body}`; return; }
    if (idx === 0 && !m) { out.idea = body; seen++; return; }
    if (out.summary && !bullet) out.summary += ` ${body}`;
  });
  if (!seen || (!out.idea && !out.entryLong && !out.summary)) out.raw = (text || '').trim();
  return out;
}

/** Inputs declared in the Pine source, e.g. `len = input.int(14, "RSI length")` -> { label: "RSI length", value: "14" }. */
export function parseInputs(code: string): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const re = /^\s*(\w+)\s*=\s*input(?:\.\w+)?\s*\(([^\n]*)\)/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    const args = m[2];
    const first = /^\s*(?:defval\s*=\s*)?("[^"]*"|'[^']*'|[^,]+)/.exec(args)?.[1]?.trim() ?? '';
    const title = /title\s*=\s*"([^"]*)"/.exec(args)?.[1] ?? /,\s*"([^"]*)"/.exec(args)?.[1];
    const label = title || m[1].replace(/_/g, ' ');
    out.push({ label, value: first.replace(/^["']|["']$/g, '') });
    if (out.length >= 14) break;
  }
  return out;
}

/* ------------------------------------------------------------------ numbers derived from the report */

function getExtra(e: StrategyReportEntry): StrategyReportExtra {
  if (e.extra) return e.extra;
  // Older saves: rebuild what we can from the (thinned) trade list.
  const t = e.trades.map((r) => ({ side: r[0], pnl: r[5], hold: Math.max(0, r[3] - r[1]) }));
  const wins = t.filter((x) => x.pnl >= 0), losses = t.filter((x) => x.pnl < 0);
  const avg = (a: { pnl: number }[]) => (a.length ? a.reduce((s, x) => s + x.pnl, 0) / a.length : 0);
  let ws = 0, ls = 0, mw = 0, ml = 0;
  for (const x of t) { if (x.pnl >= 0) { ws++; ls = 0; } else { ls++; ws = 0; } mw = Math.max(mw, ws); ml = Math.max(ml, ls); }
  const L = t.filter((x) => x.side === 1), S = t.filter((x) => x.side === -1);
  const wr = (a: typeof t) => (a.length ? (a.filter((x) => x.pnl >= 0).length / a.length) * 100 : 0);
  const avgWin = avg(wins), avgLoss = avg(losses);
  return {
    avgWin, avgLoss,
    largestWin: wins.length ? maxOf(wins.map((x) => x.pnl)) : 0,
    largestLoss: losses.length ? minOf(losses.map((x) => x.pnl)) : 0,
    maxWinStreak: mw, maxLossStreak: ml,
    longTrades: L.length, shortTrades: S.length,
    longNet: L.reduce((s, x) => s + x.pnl, 0), shortNet: S.reduce((s, x) => s + x.pnl, 0),
    longWinRate: wr(L), shortWinRate: wr(S),
    payoff: avgLoss ? Math.abs(avgWin / avgLoss) : 0,
    expectancy: e.metrics.avgTrade ?? avg(t),
    avgHoldMs: t.length ? t.reduce((s, x) => s + x.hold, 0) / t.length : 0,
    initialCapital: e.settings.initialCapital ?? (e.equity[0] ? e.equity[0][1] - (e.trades[0]?.[5] ?? 0) : 0),
  };
}

type CheckState = 'ok' | 'warn' | 'bad';
interface Check { state: CheckState; title: string; note: string }

export function assess(e: StrategyReportEntry): { checks: Check[]; verdict: string; color: string } {
  const m = e.metrics;
  const x = getExtra(e);
  const checks: Check[] = [];
  const n = m.totalTrades;
  checks.push(n >= 30
    ? { state: 'ok', title: 'Sample size', note: `${n} trades, enough to take the statistics seriously.` }
    : n >= 10
      ? { state: 'warn', title: 'Sample size', note: `Only ${n} trades. Results can change a lot with more data.` }
      : { state: 'bad', title: 'Sample size', note: `Only ${n} trades. Far too few to judge the strategy.` });
  checks.push(m.profitFactor >= 1.3
    ? (n < 30 && m.profitFactor > 3
      ? { state: 'warn', title: 'Profit factor', note: `${m.profitFactor >= 999 ? '∞' : fmtNum(m.profitFactor, 2)} on few trades often means luck or overfitting.` }
      : { state: 'ok', title: 'Profit factor', note: `${m.profitFactor >= 999 ? '∞ (no losing trades)' : fmtNum(m.profitFactor, 2)}: winners earn clearly more than losers lose.` })
    : m.profitFactor >= 1
      ? { state: 'warn', title: 'Profit factor', note: `${fmtNum(m.profitFactor, 2)}: barely above break-even, fees can erase it.` }
      : { state: 'bad', title: 'Profit factor', note: `${fmtNum(m.profitFactor, 2)}: the strategy loses more than it wins.` });
  checks.push(m.maxDrawdownPercent <= 15
    ? { state: 'ok', title: 'Drawdown', note: `Worst fall from a peak was ${fmtNum(m.maxDrawdownPercent, 1)}%, easy to live with.` }
    : m.maxDrawdownPercent <= 30
      ? { state: 'warn', title: 'Drawdown', note: `Worst fall from a peak was ${fmtNum(m.maxDrawdownPercent, 1)}%. Expect it to be uncomfortable.` }
      : { state: 'bad', title: 'Drawdown', note: `Worst fall from a peak was ${fmtNum(m.maxDrawdownPercent, 1)}%. Very hard to hold through.` });
  checks.push(m.netProfitPercent >= m.buyHoldReturnPercent
    ? { state: 'ok', title: 'Versus buy & hold', note: `Beat simply holding (${fmtSigned(m.buyHoldReturnPercent, 1, '%')}) over the same candles.` }
    : { state: 'warn', title: 'Versus buy & hold', note: `Holding the market made ${fmtSigned(m.buyHoldReturnPercent, 1, '%')}, more than the strategy.` });
  if (m.grossProfit > 0) {
    const share = (m.commissionsPaid / m.grossProfit) * 100;
    checks.push(share <= 15
      ? { state: 'ok', title: 'Fees', note: `Fees took ${fmtNum(share, 0)}% of gross profit.` }
      : { state: 'warn', title: 'Fees', note: `Fees took ${fmtNum(share, 0)}% of gross profit, a high share.` });
  }
  if (x.maxLossStreak >= 8) checks.push({ state: 'warn', title: 'Losing streak', note: `Lost ${x.maxLossStreak} trades in a row at worst.` });

  const pts = checks.reduce((s, c) => s + (c.state === 'ok' ? 2 : c.state === 'warn' ? 1 : 0), 0) / (checks.length * 2);
  let verdict = pts >= 0.8 ? 'Strong' : pts >= 0.55 ? 'Promising' : pts >= 0.35 ? 'Mixed' : 'Weak';
  if (m.netProfit <= 0 && verdict !== 'Weak') verdict = 'Mixed';
  if (n === 0) verdict = 'No trades';
  else if (n < 10) verdict = 'Too few trades';
  const color = verdict === 'Strong' || verdict === 'Promising' ? UP : verdict === 'Weak' ? DOWN : '#F5A524';
  return { checks, verdict, color };
}

/** [time, equity] with the starting capital in front, so charts start at the base line. */
function curveOf(e: StrategyReportEntry, initial: number): [number, number][] {
  const pts = e.equity.filter((p) => Number.isFinite(p[1]));
  if (initial && pts.length && pts[0][0] > e.from && e.from) return [[e.from, initial], ...pts];
  return pts;
}

/* ------------------------------------------------------------------ charts */

const W = 360;

/** Equity curve with date + value axes and the starting-capital line. */
const EquityChart: React.FC<{ pts: [number, number][]; base: number; height?: number }> = ({ pts, base, height = 190 }) => {
  const gid = useId();
  if (pts.length < 2) {
    return <div className="flex items-center justify-center rounded-xl bg-fill text-[12px] text-ink-3" style={{ height: 120 }}>Not enough trades to draw equity</div>;
  }
  const H = height, pl = 46, pr = 10, pt = 10, pb = 22;
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0] || t0 + 1;
  const ys = pts.map((p) => p[1]).concat(base || pts[0][1]);
  let lo = minOf(ys), hi = maxOf(ys);
  const padY = (hi - lo || 1) * 0.08; if (lo >= 0) lo = Math.max(0, lo - padY); else lo -= padY; hi += padY;
  const X = (t: number) => pl + ((t - t0) / (t1 - t0 || 1)) * (W - pl - pr);
  const Y = (v: number) => pt + (1 - (v - lo) / (hi - lo)) * (H - pt - pb);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1][1];
  const up = last >= (base || pts[0][1]);
  const c = up ? UP : DOWN;
  const by = Y(base || pts[0][1]);
  const yTicks = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * i) / 3);
  const xTicks = [0, 1, 2, 3].map((i) => t0 + ((t1 - t0) * i) / 3);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none" role="img" aria-label="Equity curve">
      <defs>
        <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={c} stopOpacity="0.28" /><stop offset="1" stopColor={c} stopOpacity="0" />
        </linearGradient>
      </defs>
      {yTicks.map((v, i) => (
        <g key={i}>
          <line x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} stroke="currentColor" strokeOpacity="0.09" />
          <text x={pl - 6} y={Y(v) + 3} textAnchor="end" fontSize="9.5" fill="currentColor" fillOpacity="0.55">{compact(v)}</text>
        </g>
      ))}
      {xTicks.map((t, i) => (
        <text key={i} x={Math.min(W - pr - 12, Math.max(pl + 12, X(t)))} y={H - 6} textAnchor="middle" fontSize="9.5" fill="currentColor" fillOpacity="0.55">{dayShort(t)}</text>
      ))}
      <line x1={pl} x2={W - pr} y1={by} y2={by} stroke="currentColor" strokeOpacity="0.4" strokeDasharray="3 3" />
      <path d={`${line} L${X(t1).toFixed(1)} ${H - pb} L${X(t0).toFixed(1)} ${H - pb} Z`} fill={`url(#${gid})`} />
      <path d={line} fill="none" stroke={c} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={X(t1)} cy={Y(last)} r="3.2" fill={c} />
    </svg>
  );
};

/** Drawdown (percent below the running peak). */
const DrawdownChart: React.FC<{ pts: [number, number][] }> = ({ pts }) => {
  if (pts.length < 2) return null;
  const H = 110, pl = 46, pr = 10, pt = 6, pb = 18;
  let peak = -Infinity;
  const dd = pts.map((p) => { peak = Math.max(peak, p[1]); return peak > 0 ? ((p[1] - peak) / peak) * 100 : 0; });
  const min = minOf(dd, -0.5);
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0] || t0 + 1;
  const X = (t: number) => pl + ((t - t0) / (t1 - t0 || 1)) * (W - pl - pr);
  const Y = (v: number) => pt + (v / min) * (H - pt - pb);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(dd[i]).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full select-none" role="img" aria-label="Drawdown">
      {[0, min / 2, min].map((v, i) => (
        <g key={i}>
          <line x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} stroke="currentColor" strokeOpacity="0.09" />
          <text x={pl - 6} y={Y(v) + 3} textAnchor="end" fontSize="9.5" fill="currentColor" fillOpacity="0.55">{v === 0 ? '0%' : `${v.toFixed(Math.abs(min) < 5 ? 1 : 0)}%`}</text>
        </g>
      ))}
      <path d={`M${X(t0)} ${Y(0)} ${line.replace(/^M/, 'L')} L${X(t1)} ${Y(0)} Z`} fill={DOWN} fillOpacity="0.2" />
      <path d={line} fill="none" stroke={DOWN} strokeWidth="1.4" strokeLinejoin="round" />
      <text x={pl} y={H - 4} fontSize="9.5" fill="currentColor" fillOpacity="0.55">{dayShort(t0)}</text>
      <text x={W - pr} y={H - 4} textAnchor="end" fontSize="9.5" fill="currentColor" fillOpacity="0.55">{dayShort(t1)}</text>
    </svg>
  );
};

/** One bar per trade, green above zero and red below. */
const TradeBars: React.FC<{ trades: StrategyReportEntry['trades'] }> = ({ trades }) => {
  if (!trades.length) return null;
  const H = 120, pl = 46, pr = 10, pt = 8, pb = 8;
  const v = trades.map((t) => t[5]);
  const hi = maxOf(v, 0), lo = minOf(v, 0);
  const Y = (n: number) => pt + (1 - (n - lo) / (hi - lo || 1)) * (H - pt - pb);
  const bw = (W - pl - pr) / v.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Profit and loss of each trade">
      {[hi, 0, lo].map((n, i) => (
        <g key={i}>
          <line x1={pl} x2={W - pr} y1={Y(n)} y2={Y(n)} stroke="currentColor" strokeOpacity={n === 0 ? 0.35 : 0.09} />
          <text x={pl - 6} y={Y(n) + 3} textAnchor="end" fontSize="9.5" fill="currentColor" fillOpacity="0.55">{compact(n)}</text>
        </g>
      ))}
      {v.map((n, i) => (
        <rect key={i} x={pl + i * bw + bw * 0.12} width={Math.max(0.8, bw * 0.76)} y={Math.min(Y(n), Y(0))} height={Math.max(0.6, Math.abs(Y(n) - Y(0)))} fill={n >= 0 ? UP : DOWN} rx="0.6" />
      ))}
    </svg>
  );
};

const Donut: React.FC<{ pct: number; label: string }> = ({ pct, label }) => {
  const r = 34, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct));
  return (
    <svg viewBox="0 0 90 90" className="h-[92px] w-[92px] shrink-0" role="img" aria-label={`${label} ${fmtNum(p, 1)}%`}>
      <circle cx="45" cy="45" r={r} fill="none" stroke={DOWN} strokeOpacity="0.85" strokeWidth="11" />
      <circle cx="45" cy="45" r={r} fill="none" stroke={UP} strokeWidth="11" strokeDasharray={`${(p / 100) * c} ${c}`} transform="rotate(-90 45 45)" strokeLinecap="butt" />
      <text x="45" y="44" textAnchor="middle" fontSize="15" fontWeight="800" fill="currentColor">{fmtNum(p, 0)}%</text>
      <text x="45" y="58" textAnchor="middle" fontSize="8.5" fill="currentColor" fillOpacity="0.6">{label}</text>
    </svg>
  );
};

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MonthlyGrid: React.FC<{ rows: [number, number, number][] }> = ({ rows }) => {
  if (!rows.length) return null;
  const years = [...new Set(rows.map((r) => r[0]))].sort();
  const max = Math.max(1, ...rows.map((r) => Math.abs(r[2])));
  const get = (y: number, m: number) => rows.find((r) => r[0] === y && r[1] === m)?.[2];
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-[34px_repeat(12,minmax(0,1fr))] gap-[3px] text-center text-[9.5px] text-ink-3">
        <span />{MONTHS.map((m, i) => <span key={i}>{m}</span>)}
      </div>
      {years.map((y) => (
        <div key={y} className="grid grid-cols-[34px_repeat(12,minmax(0,1fr))] gap-[3px]">
          <span className="self-center text-[10.5px] font-semibold text-ink-3">{y}</span>
          {Array.from({ length: 12 }, (_, i) => {
            const v = get(y, i + 1);
            if (v === undefined) return <span key={i} className="h-[26px] rounded-[5px] bg-fill" />;
            const a = Math.round(18 + (Math.min(1, Math.abs(v) / max)) * 72);
            return (
              <span key={i} className="flex h-[26px] items-center justify-center rounded-[5px] text-[8.5px] font-semibold text-ink"
                style={{ background: `color-mix(in srgb, ${v >= 0 ? UP : DOWN} ${a}%, transparent)` }}>
                {Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1)}
              </span>
            );
          })}
        </div>
      ))}
      <div className="pt-1 text-[10.5px] text-ink-3">Monthly return in % of equity.</div>
    </div>
  );
};

/* ------------------------------------------------------------------ small building blocks */

const Section: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({ title, hint, children }) => (
  <section className="ui-card px-4 py-3.5">
    <div className="mb-2.5 flex items-baseline justify-between gap-2">
      <h3 className="text-[11px] font-bold uppercase tracking-[0.09em] text-ink-3">{title}</h3>
      {hint && <span className="text-[10.5px] text-ink-3">{hint}</span>}
    </div>
    {children}
  </section>
);

const Kpi: React.FC<{ label: string; value: string; sub?: string; color?: string }> = ({ label, value, sub, color }) => (
  <div className="min-w-0 rounded-xl bg-fill px-3 py-2.5">
    <div className="truncate text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-3">{label}</div>
    <div className="truncate text-[18px] font-extrabold leading-6" style={{ color }}>{value}</div>
    {sub && <div className="truncate text-[10.5px] text-ink-3">{sub}</div>}
  </div>
);

const Rows: React.FC<{ rows: [string, string, string?][] }> = ({ rows }) => (
  <div className="divide-y divide-line">
    {rows.map(([k, v, c]) => (
      <div key={k} className="flex items-center justify-between gap-3 py-2 text-[13px]">
        <span className="text-ink-2">{k}</span>
        <span className="font-semibold tabular-nums" style={{ color: c }}>{v}</span>
      </div>
    ))}
  </div>
);

const Chip: React.FC<{ color: string; children: React.ReactNode }> = ({ color, children }) => (
  <span className="inline-flex items-center rounded-full px-2.5 py-[3px] text-[11px] font-bold" style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>{children}</span>
);

const StateDot: React.FC<{ s: CheckState }> = ({ s }) => (
  <span className="mt-[5px] h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s === 'ok' ? UP : s === 'warn' ? '#F5A524' : DOWN }} />
);

/* ------------------------------------------------------------------ list card */

export const StrategyListCard: React.FC<{ entry: StrategyReportEntry; onOpen: () => void }> = ({ entry, onOpen }) => {
  const m = entry.metrics;
  const { verdict, color } = useMemo(() => assess(entry), [entry]);
  const base = entry.settings.initialCapital ?? getExtra(entry).initialCapital;
  const pts = useMemo(() => curveOf(entry, base), [entry, base]);
  const up = m.netProfitPercent >= 0;
  return (
    <button type="button" onClick={onOpen} className="ui-card block w-full overflow-hidden text-left active:scale-[0.99]">
      <div className="flex items-start justify-between gap-3 px-4 pt-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.09em] text-[#089981]"><FlaskConical className="h-3.5 w-3.5" /> Strategy</div>
          <h2 className="mt-0.5 break-words text-[18px] font-extrabold leading-tight tracking-tight text-ink">{entry.name}</h2>
          <div className="mt-0.5 text-[11.5px] text-ink-3">{entry.symbol} · {entry.timeframe} · {m.totalTrades} trades · {day(entry.from)} – {day(entry.to)}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[22px] font-extrabold leading-7 tabular-nums" style={{ color: up ? UP : DOWN }}>{fmtSigned(m.netProfitPercent, 1, '%')}</div>
          <Chip color={color}>{verdict}</Chip>
        </div>
      </div>
      <div className="px-4 pt-2 text-ink"><EquityChart pts={pts} base={base} height={92} /></div>
      <div className="grid grid-cols-4 gap-1.5 px-4 pb-3.5 pt-1">
        {([['Win rate', `${fmtNum(m.winRate, 0)}%`], ['PF', m.profitFactor >= 999 ? '∞' : fmtNum(m.profitFactor, 2)], ['Max DD', ddText(m.maxDrawdownPercent)], ['Buy & hold', fmtSigned(m.buyHoldReturnPercent, 1, '%')]] as const).map(([k, v]) => (
          <div key={k} className="min-w-0">
            <div className="truncate text-[9.5px] font-semibold uppercase tracking-[0.05em] text-ink-3">{k}</div>
            <div className="truncate text-[13.5px] font-bold">{v}</div>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-line px-4 py-2 text-[12px] font-semibold text-accent">
        <span>Open full report</span><ChevronRight className="h-4 w-4" />
      </div>
    </button>
  );
};

/* ------------------------------------------------------------------ detail page */

type Tab = 'overview' | 'performance' | 'trades' | 'logic';
const TABS: [Tab, string][] = [['overview', 'Overview'], ['performance', 'Performance'], ['trades', 'Trades'], ['logic', 'How it works']];

export const StrategyDetail: React.FC<{
  entry: StrategyReportEntry;
  onBack: () => void;
  onOpenStrategy: (entry: StrategyReportEntry, test: boolean) => void;
  onDelete: (id: string) => void;
}> = ({ entry, onBack, onOpenStrategy, onDelete }) => {
  const [tab, setTab] = useState<Tab>('overview');
  const [copied, setCopied] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const m = entry.metrics;
  const x = useMemo(() => getExtra(entry), [entry]);
  const base = entry.settings.initialCapital ?? x.initialCapital;
  const pts = useMemo(() => curveOf(entry, base), [entry, base]);
  const { checks, verdict, color } = useMemo(() => assess(entry), [entry]);
  const brief = useMemo(() => parseStrategyBrief(entry.description), [entry.description]);
  const inputs = useMemo(() => parseInputs(entry.code), [entry.code]);
  const st = entry.settings;
  const up = m.netProfit >= 0;
  const recovery = m.maxDrawdown ? m.netProfit / m.maxDrawdown : 0;
  const decided = m.winningTrades + m.losingTrades || 1;

  const rule = (label: string, text?: string) => text && !/^(not used|none|n\/a)\.?$/i.test(text) ? (
    <div className="flex gap-3" key={label}>
      <div className="w-[88px] shrink-0 pt-0.5 text-[10.5px] font-bold uppercase tracking-[0.07em] text-ink-3">{label}</div>
      <p className="min-w-0 flex-1 text-[14px] leading-[21px] text-ink">{text}</p>
    </div>
  ) : null;

  return (
    <div className="ui-screen flex min-h-0 flex-1 flex-col overflow-hidden bg-page">
      <header className="shrink-0 px-3 pb-2 pt-[max(0.625rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Back to strategies" onClick={onBack} className="flex h-9 items-center gap-1 rounded-full pl-1 pr-3 text-[14px] font-semibold text-accent active:opacity-60">
            <ArrowLeft className="h-5 w-5" /> Strategies
          </button>
        </div>
        <div className="px-2 pt-1">
          <h1 className="break-words text-[24px] font-extrabold leading-[28px] tracking-tight text-ink">{entry.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-3">
            <span className="font-semibold text-ink-2">{entry.symbol}</span><span>·</span><span>{entry.timeframe}</span><span>·</span>
            <span>{day(entry.from)} – {day(entry.to)}</span><span>·</span><span>{entry.barsTested} candles</span>
          </div>
        </div>
        <div className="mt-2.5 flex gap-1 rounded-xl bg-fill p-1">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={`flex-1 whitespace-nowrap rounded-lg py-1.5 text-[12px] font-semibold ${tab === id ? 'bg-surface text-ink shadow-sm' : 'text-ink-2'}`}>{label}</button>
          ))}
        </div>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-8 pt-2">
        {/* ------------------------------ OVERVIEW */}
        {tab === 'overview' && (
          <>
            <section className="ui-card px-4 pb-3 pt-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.09em] text-ink-3">Net profit</div>
                  <div className="text-[34px] font-extrabold leading-[38px] tracking-tight tabular-nums" style={{ color: up ? UP : DOWN }}>{fmtSigned(m.netProfitPercent, 2, '%')}</div>
                  <div className="text-[13px] font-semibold tabular-nums" style={{ color: up ? UP : DOWN }}>{fmtSigned(m.netProfit, 2)} <span className="font-normal text-ink-3">on {fmtNum(base, 0)} start</span></div>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <Chip color={color}>{verdict}</Chip>
                  <span className="text-[11px] text-ink-3">Buy & hold <b className="text-ink-2">{fmtSigned(m.buyHoldReturnPercent, 1, '%')}</b></span>
                </div>
              </div>
              <div className="mt-3 text-ink"><EquityChart pts={pts} base={base} /></div>
              <div className="mt-1 text-[10.5px] text-ink-3">Equity after each closed trade. Dashed line = starting capital.</div>
            </section>

            <div className="grid grid-cols-2 gap-2">
              <Kpi label="Win rate" value={`${fmtNum(m.winRate, 1)}%`} sub={`${m.winningTrades} won · ${m.losingTrades} lost`} />
              <Kpi label="Profit factor" value={m.profitFactor >= 999 ? '∞' : fmtNum(m.profitFactor, 2)} sub="gross profit ÷ gross loss" color={m.profitFactor >= 1 ? UP : DOWN} />
              <Kpi label="Max drawdown" value={ddText(m.maxDrawdownPercent)} sub={`${fmtNum(m.maxDrawdown, 2)} from peak`} color={DOWN} />
              <Kpi label="Total trades" value={String(m.totalTrades)} sub={`${x.longTrades} long · ${x.shortTrades} short`} />
              <Kpi label="Avg trade" value={fmtSigned(m.avgTrade, 2)} sub={`${fmtSigned(m.avgTradePercent, 2, '%')} per trade`} color={tone(m.avgTrade)} />
              <Kpi label="Sharpe-like" value={fmtNum(m.sharpeRatio, 2)} sub="return versus its swings" />
            </div>

            <Section title="Drawdown" hint="fall from the equity peak">
              <div className="text-ink"><DrawdownChart pts={pts} /></div>
            </Section>

            {entry.imageId && (
              <Section title="Chart with signals" hint={`${entry.symbol} · ${entry.timeframe}`}>
                <StoredImage id={entry.imageId} alt={`${entry.name} on the chart`} className="w-full rounded-xl" />
              </Section>
            )}

            <Section title="Scorecard" hint={verdict}>
              <div className="space-y-2.5">
                {checks.map((c) => (
                  <div key={c.title} className="flex gap-2.5">
                    <StateDot s={c.state} />
                    <div className="min-w-0 text-[13px] leading-5"><b className="text-ink">{c.title}.</b> <span className="text-ink-2">{c.note}</span></div>
                  </div>
                ))}
              </div>
            </Section>

            {(brief.summary || brief.raw) && (
              <Section title="Summary">
                <p className="whitespace-pre-wrap text-[14px] leading-6 text-ink">{brief.summary || brief.raw}</p>
              </Section>
            )}
            <p className="px-1 text-[11px] leading-4 text-ink-3">Past results on these {entry.barsTested} candles only. They do not predict future performance. Tested {when(entry.updatedAt)}.</p>
          </>
        )}

        {/* ------------------------------ PERFORMANCE */}
        {tab === 'performance' && (
          <>
            <Section title="Returns">
              <Rows rows={[
                ['Net profit', `${fmtSigned(m.netProfit, 2)}  (${fmtSigned(m.netProfitPercent, 2, '%')})`, tone(m.netProfit)],
                ['Gross profit', fmtSigned(m.grossProfit, 2), UP],
                ['Gross loss', fmtSigned(m.grossLoss > 0 ? -m.grossLoss : m.grossLoss, 2), DOWN],
                ['Fees and commission', fmtNum(m.commissionsPaid, 2)],
                ['Buy & hold return', fmtSigned(m.buyHoldReturnPercent, 2, '%'), tone(m.buyHoldReturnPercent)],
                ['Expectancy per trade', fmtSigned(x.expectancy, 2), tone(x.expectancy)],
              ]} />
            </Section>

            <Section title="Win and loss">
              <div className="flex items-center gap-4">
                <div className="text-ink"><Donut pct={m.winRate} label="win rate" /></div>
                <div className="min-w-0 flex-1 space-y-2 text-[13px]">
                  <div className="flex justify-between"><span className="text-ink-2">Winning trades</span><b style={{ color: UP }}>{m.winningTrades}</b></div>
                  <div className="flex justify-between"><span className="text-ink-2">Losing trades</span><b style={{ color: DOWN }}>{m.losingTrades}</b></div>
                  <div className="flex justify-between"><span className="text-ink-2">Avg win / avg loss</span><b>{x.payoff ? fmtNum(x.payoff, 2) : '–'}</b></div>
                </div>
              </div>
              <div className="mt-3"><Rows rows={[
                ['Average win', fmtSigned(x.avgWin, 2), UP],
                ['Average loss', fmtSigned(x.avgLoss, 2), DOWN],
                ['Largest win', fmtSigned(x.largestWin, 2), UP],
                ['Largest loss', fmtSigned(x.largestLoss, 2), DOWN],
                ['Longest winning streak', `${x.maxWinStreak} trades`],
                ['Longest losing streak', `${x.maxLossStreak} trades`],
                ['Average time in a trade', hold(x.avgHoldMs)],
              ]} /></div>
            </Section>

            <Section title="Long versus short">
              {(() => {
                const tot = x.longTrades + x.shortTrades || 1;
                return (
                  <>
                    <div className="mb-2 flex h-2.5 overflow-hidden rounded-full bg-fill">
                      <span style={{ width: `${(x.longTrades / tot) * 100}%`, background: UP }} />
                      <span style={{ width: `${(x.shortTrades / tot) * 100}%`, background: DOWN }} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {([['Long', x.longTrades, x.longNet, x.longWinRate, UP], ['Short', x.shortTrades, x.shortNet, x.shortWinRate, DOWN]] as const).map(([k, n, net, wr, c]) => (
                        <div key={k} className="rounded-xl bg-fill px-3 py-2.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.07em]" style={{ color: c }}>{k}</div>
                          <div className="text-[16px] font-extrabold tabular-nums" style={{ color: tone(net) }}>{n ? fmtSigned(net, 2) : '–'}</div>
                          <div className="text-[11px] text-ink-3">{n} trades{n ? ` · ${fmtNum(wr, 0)}% won` : ''}</div>
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
            </Section>

            <Section title="Risk">
              <Rows rows={[
                ['Max drawdown', `${ddText(m.maxDrawdownPercent, 2)}  (${fmtNum(m.maxDrawdown, 2)})`, DOWN],
                ['Recovery factor', recovery ? fmtNum(recovery, 2) : '–', tone(recovery)],
                ['Profit factor', m.profitFactor >= 999 ? '∞' : fmtNum(m.profitFactor, 2), m.profitFactor >= 1 ? UP : DOWN],
                ['Sharpe-like ratio', fmtNum(m.sharpeRatio, 2)],
              ]} />
              <p className="mt-2 text-[11px] leading-4 text-ink-3">Recovery factor = net profit ÷ max drawdown. Above 1 means the strategy earned back more than its worst fall.</p>
            </Section>

            <Section title="Profit and loss of each trade" hint={`last ${entry.trades.length}`}>
              <div className="text-ink"><TradeBars trades={entry.trades} /></div>
            </Section>

            {!!entry.monthly?.length && (
              <Section title="Monthly returns"><MonthlyGrid rows={entry.monthly} /></Section>
            )}
          </>
        )}

        {/* ------------------------------ TRADES */}
        {tab === 'trades' && (
          <section className="ui-card overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3">
              <div>
                <div className="text-[15px] font-bold text-ink">{m.totalTrades} closed trades</div>
                <div className="text-[11.5px] text-ink-3">{m.totalTrades > entry.trades.length ? `Newest ${entry.trades.length} shown` : 'All trades shown'}, newest first</div>
              </div>
              <div className="text-right text-[13px] font-bold tabular-nums" style={{ color: up ? UP : DOWN }}>{fmtSigned(m.netProfit, 2)}</div>
            </div>
            <div className="grid grid-cols-[34px_1fr_auto_64px] gap-x-2 bg-fill px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.06em] text-ink-3">
              <span>#</span><span>Side · date</span><span className="text-right">Entry → exit</span><span className="text-right">P/L</span>
            </div>
            {[...entry.trades].reverse().map((t, i) => (
              <div key={i} className="grid grid-cols-[34px_1fr_auto_64px] items-center gap-x-2 border-t border-line px-4 py-2 text-[12.5px]">
                <span className="text-ink-3 tabular-nums">{m.totalTrades - i}</span>
                <span className="min-w-0 truncate text-ink-2"><b style={{ color: t[0] === 1 ? UP : DOWN }}>{t[0] === 1 ? 'Long' : 'Short'}</b> {day(t[1])}</span>
                <span className="text-right text-[11.5px] tabular-nums text-ink-3">{fmtNum(t[2], 4)} → {fmtNum(t[4], 4)}</span>
                <span className="text-right font-semibold tabular-nums" style={{ color: t[5] >= 0 ? UP : DOWN }}>{fmtSigned(t[5], 2)}</span>
              </div>
            ))}
            {!entry.trades.length && <div className="px-4 py-8 text-center text-[13px] text-ink-3">No closed trades.</div>}
          </section>
        )}

        {/* ------------------------------ HOW IT WORKS */}
        {tab === 'logic' && (
          <>
            {brief.raw ? (
              <Section title="Explanation"><p className="whitespace-pre-wrap text-[14px] leading-6 text-ink">{brief.raw}</p></Section>
            ) : (
              <>
                <section className="ui-card px-4 py-3.5">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-accent" />
                    <h3 className="text-[11px] font-bold uppercase tracking-[0.09em] text-ink-3">The idea</h3>
                    {brief.type && <span className="ml-auto"><Chip color={ACCENT}>{brief.type}</Chip></span>}
                  </div>
                  <p className="mt-2 text-[15px] leading-6 text-ink">{brief.idea || 'No description was generated.'}</p>
                </section>
                <Section title="Trading rules">
                  <div className="space-y-3.5">
                    {rule('Buy when', brief.entryLong)}
                    {rule('Sell short when', brief.entryShort)}
                    {rule('Exit', brief.exit)}
                    {rule('Stop loss', brief.stopLoss)}
                    {rule('Take profit', brief.takeProfit)}
                    {rule('Position size', brief.size)}
                    {rule('Filters', brief.filters)}
                    {rule('Best for', brief.bestFor)}
                  </div>
                </Section>
              </>
            )}

            {inputs.length > 0 && (
              <Section title="Settings in the script" hint="change them in the editor">
                <div className="divide-y divide-line">
                  {inputs.map((p, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                      <span className="min-w-0 truncate text-ink-2">{p.label}</span>
                      <span className="shrink-0 rounded-md bg-fill px-2 py-0.5 font-mono text-[12px] font-semibold text-ink">{p.value}</span>
                    </div>
                  ))}
                </div>
              </Section>
            )}

            <Section title="Test setup">
              <Rows rows={([
                ['Market', `${entry.symbol} · ${entry.timeframe}`],
                ['Period', `${day(entry.from)} – ${day(entry.to)}`],
                ['Candles tested', String(entry.barsTested)],
                st.initialCapital !== undefined && ['Starting capital', fmtNum(st.initialCapital, 0)],
                st.orderSizeValue !== undefined && ['Order size', `${st.orderSizeValue}${st.orderSizeType === 'percent_equity' ? '% of equity' : st.orderSizeType === 'qty' ? ' units' : ' cash'}`],
                st.commissionValue !== undefined && ['Commission', `${st.commissionValue}${st.commissionType === 'percent' ? '%' : st.commissionType === 'per_unit' ? ' per unit' : ' per order'}`],
                st.slippageTicks !== undefined && ['Slippage', `${st.slippageTicks} tick${st.slippageTicks === 1 ? "" : "s"}`],
              ].filter(Boolean)) as [string, string][]} />
            </Section>

            {(brief.strengths.length > 0 || brief.watchOut.length > 0) && (
              <div className="grid gap-3">
                {brief.strengths.length > 0 && (
                  <Section title="Strengths">
                    <ul className="space-y-2">{brief.strengths.map((s, i) => (
                      <li key={i} className="flex gap-2.5 text-[13.5px] leading-5 text-ink"><Check className="mt-0.5 h-4 w-4 shrink-0" style={{ color: UP }} />{s}</li>
                    ))}</ul>
                  </Section>
                )}
                {brief.watchOut.length > 0 && (
                  <Section title="Watch out">
                    <ul className="space-y-2">{brief.watchOut.map((s, i) => (
                      <li key={i} className="flex gap-2.5 text-[13.5px] leading-5 text-ink"><span className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-[#F5A524]" />{s}</li>
                    ))}</ul>
                  </Section>
                )}
              </div>
            )}

            <section className="ui-card overflow-hidden">
              <button type="button" onClick={() => setShowCode((v) => !v)} className="flex w-full items-center justify-between px-4 py-3 text-left">
                <span className="flex items-center gap-2 text-[14px] font-semibold text-ink"><Code2 className="h-4 w-4" /> Pine script · {entry.code.trimEnd().split('\n').length} lines</span>
                <ChevronRight className={`h-4 w-4 text-ink-3 transition-transform ${showCode ? 'rotate-90' : ''}`} />
              </button>
              {showCode && (
                <div className="border-t border-line">
                  <div className="flex justify-end px-3 py-1">
                    <button type="button" aria-label="Copy code" className="flex items-center gap-1 rounded-lg p-1.5 text-[12px] font-semibold text-ink-2" onClick={() => { navigator.clipboard?.writeText(entry.code); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>
                      {copied ? <Check className="h-4 w-4" style={{ color: UP }} /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <pre className="max-h-80 overflow-auto px-4 pb-3 font-mono text-[12px] leading-5 text-ink">{entry.code}</pre>
                </div>
              )}
            </section>
          </>
        )}

        {/* ------------------------------ actions */}
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => onOpenStrategy(entry, true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#089981]/12 py-3 text-[13.5px] font-semibold text-[#089981] active:scale-[0.98]">
            <FlaskConical className="h-4 w-4" /> Test again
          </button>
          <button type="button" onClick={() => onOpenStrategy(entry, false)} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent/10 py-3 text-[13.5px] font-semibold text-accent active:scale-[0.98]">
            <Sparkles className="h-4 w-4" /> Edit in editor
          </button>
        </div>
        <div className="flex justify-center pt-1">
          {confirmDel ? (
            <div className="flex items-center gap-2 text-[12.5px]">
              <span className="text-ink-2">Remove this report?</span>
              <button type="button" className="rounded-lg bg-[#F23645] px-2.5 py-1 font-semibold text-white" onClick={() => onDelete(entry.id)}>Remove</button>
              <button type="button" className="rounded-lg bg-fill px-2.5 py-1 font-semibold text-ink-2" onClick={() => setConfirmDel(false)}>Cancel</button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDel(true)} className="flex items-center gap-1.5 p-2 text-[12.5px] text-ink-3 active:text-[#F23645]"><Trash2 className="h-4 w-4" /> Delete report</button>
          )}
        </div>
      </div>
    </div>
  );
};

import React from 'react';

const UP = '#089981', DOWN = '#F23645';

export const fmtNum = (n: number | null | undefined, d = 2) =>
  n == null || !Number.isFinite(n) ? '–' : Math.abs(n) >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : Number(n.toFixed(d)).toString();
export const fmtSigned = (n: number | null | undefined, d = 2, suffix = '') =>
  n == null || !Number.isFinite(n) ? '–' : `${n > 0 ? '+' : ''}${fmtNum(n, d)}${suffix}`;

/** Equity line. Points are [time, equity] pairs or {time, equity} objects. */
export const EquitySpark: React.FC<{
  points: ([number, number] | { time: number; equity: number })[];
  start?: number;
  height?: number;
  className?: string;
}> = ({ points, start, height = 56, className }) => {
  const ys = points.map((p) => (Array.isArray(p) ? p[1] : p.equity)).filter((v) => Number.isFinite(v));
  if (ys.length < 2) {
    return <div className={`flex items-center justify-center rounded-xl bg-fill text-[12px] text-ink-3 ${className || ''}`} style={{ height }}>Not enough trades to draw equity</div>;
  }
  const base = start ?? ys[0];
  const all = [...ys, base];
  const lo = Math.min(...all), hi = Math.max(...all);
  const span = hi - lo || 1;
  const x = (i: number) => (i / (ys.length - 1)) * 100;
  const y = (v: number) => 30 - ((v - lo) / span) * 28 - 1;
  const d = ys.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)} ${y(v).toFixed(2)}`).join(' ');
  const up = ys[ys.length - 1] >= base;
  const color = up ? UP : DOWN;
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={`w-full rounded-xl bg-fill ${className || ''}`} style={{ height }} role="img" aria-label="Equity curve">
      <line x1="0" x2="100" y1={y(base)} y2={y(base)} stroke="currentColor" strokeOpacity="0.25" strokeDasharray="2 2" strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
      <path d={`${d} L100 30 L0 30 Z`} fill={color} fillOpacity="0.12" />
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
};

interface M {
  netProfit: number; netProfitPercent: number; winRate: number; profitFactor: number;
  maxDrawdownPercent: number; totalTrades: number; buyHoldReturnPercent: number; sharpeRatio?: number; avgTrade?: number;
}

const Tile: React.FC<{ label: string; value: string; tone?: 'up' | 'down' }> = ({ label, value, tone }) => (
  <div className="min-w-0 rounded-xl bg-fill px-2.5 py-2">
    <div className="truncate text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-3">{label}</div>
    <div className="truncate text-[15px] font-bold" style={{ color: tone === 'up' ? UP : tone === 'down' ? DOWN : undefined }}>{value}</div>
  </div>
);

export const StatGrid: React.FC<{ m: M; full?: boolean }> = ({ m, full }) => (
  <div className="grid grid-cols-3 gap-1.5">
    <Tile label="Net profit" value={fmtSigned(m.netProfitPercent, 2, '%')} tone={m.netProfitPercent >= 0 ? 'up' : 'down'} />
    <Tile label="Win rate" value={`${fmtNum(m.winRate, 1)}%`} />
    <Tile label="Profit factor" value={m.profitFactor >= 999 ? '∞' : fmtNum(m.profitFactor, 2)} tone={m.profitFactor >= 1 ? 'up' : 'down'} />
    <Tile label="Max drawdown" value={`-${fmtNum(m.maxDrawdownPercent, 1)}%`} tone="down" />
    <Tile label="Trades" value={String(m.totalTrades)} />
    <Tile label="Buy & hold" value={fmtSigned(m.buyHoldReturnPercent, 1, '%')} />
    {full && <Tile label="Net (money)" value={fmtSigned(m.netProfit, 2)} tone={m.netProfit >= 0 ? 'up' : 'down'} />}
    {full && m.avgTrade !== undefined && <Tile label="Avg trade" value={fmtSigned(m.avgTrade, 2)} tone={m.avgTrade >= 0 ? 'up' : 'down'} />}
    {full && m.sharpeRatio !== undefined && <Tile label="Sharpe-like" value={fmtNum(m.sharpeRatio, 2)} />}
  </div>
);

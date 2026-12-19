import type { ChartTimezone, Timeframe } from '../types/trading';

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();
const priceFormatters = new Map<number, Intl.NumberFormat>();

export function formatPrice(price: number, precision = 2): string {
  if (!Number.isFinite(price)) return '—';
  const abs = Math.abs(price);
  let p = precision;
  if (precision <= 2 && abs > 0 && abs < 1) {
    p = abs < 0.01 ? 6 : 4;
  }
  let formatter = priceFormatters.get(p);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: p,
      maximumFractionDigits: p,
    });
    priceFormatters.set(p, formatter);
  }
  return formatter.format(price);
}

export function formatCompactNumber(num: number): string {
  if (!Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(num / 1_000).toFixed(2)}K`;
  if (abs >= 1) return num.toFixed(2);
  return num.toFixed(4);
}

export function formatCurrency(num: number): string {
  if (!Number.isFinite(num)) return '$0.00';
  const sign = num < 0 ? '-' : '';
  return `${sign}$${Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatSignedPercent(pct: number): string {
  if (!Number.isFinite(pct)) return '0.00%';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

function getDatePartsInTz(unixMs: number, tz: ChartTimezone = 'local') {
  const d = new Date(unixMs);
  if (tz === 'UTC') {
    return {
      year: d.getUTCFullYear(),
      monthIdx: d.getUTCMonth(),
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
    };
  }
  if (tz === 'local') {
    return {
      year: d.getFullYear(),
      monthIdx: d.getMonth(),
      day: d.getDate(),
      hour: d.getHours(),
      minute: d.getMinutes(),
      second: d.getSeconds(),
    };
  }
  // Building an Intl formatter is slow and this runs many times per frame, so keep one per zone.
  let formatter = zoneFormatters.get(tz);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    zoneFormatters.set(tz, formatter);
  }
  const parts = formatter.formatToParts(d);
  const pick = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  return {
    year: pick('year'),
    monthIdx: Math.max(0, pick('month') - 1),
    day: pick('day'),
    hour: pick('hour') % 24,
    minute: pick('minute'),
    second: pick('second'),
  };
}

export function formatAxisTime(
  unixMs: number,
  timeframe: Timeframe,
  showDate = false,
  timezone: ChartTimezone = 'local'
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const effectiveTz: ChartTimezone = timeframe === '1d' || timeframe === '3d' || timeframe === '1w' || timeframe === '1M' ? 'UTC' : timezone;
  const p = getDatePartsInTz(unixMs, effectiveTz);

  if (timeframe === '1d' || timeframe === '3d' || timeframe === '1w' || timeframe === '1M') {
    return `${months[p.monthIdx]} ${p.day}`;
  }
  if (timeframe === '1s') {
    return `${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
  }
  if (showDate) {
    return `${months[p.monthIdx]} ${p.day} ${pad(p.hour)}:${pad(p.minute)}`;
  }
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function formatFullTimestamp(unixMs: number, timezone: ChartTimezone = 'local'): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p = getDatePartsInTz(unixMs, timezone);
  return `${months[p.monthIdx]} ${p.day}, ${p.year} ${pad(p.hour)}:${pad(p.minute)}`;
}

/** Milliseconds to add to a UTC timestamp to get wall-clock time in the chart's zone. */
export function timezoneOffsetMs(unixMs: number, timezone: ChartTimezone = 'local'): number {
  const p = getDatePartsInTz(unixMs, timezone);
  const wall = Date.UTC(p.year, p.monthIdx, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(unixMs / 1000) * 1000;
}

/** Label for the crosshair and selected-drawing tags, e.g. "Sat 28 Nov '26  18:45". */
export function formatCrosshairTime(
  unixMs: number,
  timeframe: Timeframe,
  timezone: ChartTimezone = 'local'
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const daily = timeframeToSeconds(timeframe) >= 86400;
  const p = getDatePartsInTz(unixMs, daily ? 'UTC' : timezone);
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const weekday = weekdays[new Date(Date.UTC(p.year, p.monthIdx, p.day)).getUTCDay()];
  const date = `${weekday} ${pad(p.day)} ${months[p.monthIdx]} '${pad(p.year % 100)}`;
  if (daily) return date;
  const clock = `${pad(p.hour)}:${pad(p.minute)}`;
  return timeframeToSeconds(timeframe) < 60 ? `${date}  ${clock}:${pad(p.second)}` : `${date}  ${clock}`;
}

export function timeframeToSeconds(tf: Timeframe): number {
  switch (tf) {
    case '1s': return 1;
    case '1m': return 60;
    case '3m': return 180;
    case '5m': return 300;
    case '15m': return 900;
    case '30m': return 1800;
    case '45m': return 2700;
    case '1h': return 3600;
    case '2h': return 7200;
    case '4h': return 14400;
    case '6h': return 21600;
    case '8h': return 28800;
    case '12h': return 43200;
    case '1d': return 86400;
    case '3d': return 259200;
    case '1w': return 604800;
    case '1M': return 2592000;
  }
  const m = String(tf).match(/^(\d+)(s|m|h|d|w|M)$/);
  if (m) {
    const val = parseInt(m[1], 10);
    const unit = m[2];
    if (unit === 's') return val;
    if (unit === 'm') return val * 60;
    if (unit === 'h') return val * 3600;
    if (unit === 'd') return val * 86400;
    if (unit === 'w') return val * 604800;
    if (unit === 'M') return val * 2592000;
  }
  return 900;
}

export function timeframeToMs(tf: Timeframe): number {
  return timeframeToSeconds(tf) * 1000;
}

export function formatCountdown(secondsLeft: number): string {
  if (secondsLeft <= 0) return '00:00';
  const hrs = Math.floor(secondsLeft / 3600);
  const mins = Math.floor((secondsLeft % 3600) / 60);
  const secs = Math.floor(secondsLeft % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

/** Largest / smallest of a list of any length. Math.max(...list) throws on lists of ~120,000+ items (years of candles). */
export function maxOf(values: ArrayLike<number>, floor = -Infinity): number {
  let m = floor;
  for (let i = 0; i < values.length; i++) if (values[i] > m) m = values[i];
  return m;
}
export function minOf(values: ArrayLike<number>, ceil = Infinity): number {
  let m = ceil;
  for (let i = 0; i < values.length; i++) if (values[i] < m) m = values[i];
  return m;
}

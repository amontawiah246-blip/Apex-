/**
 * "Keep straightening" memory. Tapping the straighten (angle) button on a drawing also switches it
 * on for every NEW drawing of the same tool (trendline, ray, rectangle ...) until the button is
 * tapped off again. Kept outside React so the chart controller can read it while a drawing is
 * being finished, and saved so it survives a reload.
 */
const KEY = 'apexchart.straightenTools';

const on = new Set<string>();
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '[]');
  if (Array.isArray(saved)) saved.forEach((t) => typeof t === 'string' && on.add(t));
} catch { /* private mode or bad data */ }

export function isStraightenOn(type: string): boolean {
  return on.has(type);
}

export function setStraightenOn(type: string, next: boolean): void {
  if (next) on.add(type); else on.delete(type);
  try { localStorage.setItem(KEY, JSON.stringify([...on])); } catch { /* ignore */ }
}

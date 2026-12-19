import type { WatchlistItem } from '../types/trading';

export const watchKey = (w: Pick<WatchlistItem, 'provider' | 'symbol'>) => `${w.provider}:${w.symbol}`;

/**
 * The item takes the section of the row it was dropped onto (the row it swapped places with), so dragging a
 * pair into another group's area moves it into that group, and section headings stay tidy.
 */
function adoptNeighbourSection(list: WatchlistItem[], index: number, from: number): WatchlistItem[] {
  const neighbour = from < index ? (list[index - 1] ?? list[index + 1]) : (list[index + 1] ?? list[index - 1]);
  if (!neighbour || (neighbour.section ?? '') === (list[index].section ?? '')) return list;
  const next = list.slice();
  next[index] = { ...list[index], section: neighbour.section };
  return next;
}

/** Moves one symbol so that it ends up at `toIndex` of the resulting list. */
export function moveWatchlistItem(items: WatchlistItem[], fromKey: string, toIndex: number): WatchlistItem[] {
  const from = items.findIndex((w) => watchKey(w) === fromKey);
  if (from < 0) return items;
  const to = Math.max(0, Math.min(items.length - 1, toIndex));
  if (to === from) return items;
  const next = items.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return adoptNeighbourSection(next, to, from);
}

/** Moves one symbol to just before another (or to the very end when `beforeKey` is null). */
export function moveWatchlistItemBefore(items: WatchlistItem[], fromKey: string, beforeKey: string | null): WatchlistItem[] {
  const without = items.filter((w) => watchKey(w) !== fromKey);
  const moved = items.find((w) => watchKey(w) === fromKey);
  if (!moved) return items;
  const fromIdx = items.findIndex((w) => watchKey(w) === fromKey);
  const at = beforeKey === null ? without.length : without.findIndex((w) => watchKey(w) === beforeKey);
  if (at < 0) return items;
  const next = without.slice();
  next.splice(at, 0, moved);
  const same = next.every((w, i) => w === items[i]);
  return same ? items : adoptNeighbourSection(next, at, fromIdx);
}

/**
 * Groups by section but only while neighbours share it, so the list stays exactly in the order the
 * user arranged it (a section heading repeats if its symbols are not next to each other).
 */
export function groupBySectionRuns(items: WatchlistItem[]): { section: string; items: WatchlistItem[] }[] {
  const out: { section: string; items: WatchlistItem[] }[] = [];
  for (const item of items) {
    const section = item.section || 'General';
    const last = out[out.length - 1];
    if (last && last.section === section) last.items.push(item);
    else out.push({ section, items: [item] });
  }
  return out;
}

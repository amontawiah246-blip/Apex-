/** Straighten a 2-point drawing onto the nearest 45-degree step as it appears on screen (ported unchanged in behaviour). */
import type { DrawingObject } from '../../../types/trading';
import type { CoordMapper } from '../drawingRenderer';
import { alignLine, isMostlyFlat } from '../drawingHandles';

export function alignHandleStraighten(
  d: DrawingObject, mapper: CoordMapper | null, priceAtY: (y: number) => number | null
): DrawingObject {
  if (!mapper || d.points.length !== 2) return d;
  const [a, b] = d.points.map((p) => ({ x: mapper.timeToX(p.time), y: mapper.priceToY(p.price) }));
  if (d.type !== 'rect') return alignLine(d, 1, isMostlyFlat(a, b));
  const width = Math.abs(b.x - a.x);
  const y = a.y + (b.y < a.y ? -width : width);
  const price = priceAtY(y);
  if (price === null) return d;
  return { ...d, points: [d.points[0], { ...d.points[1], price }] };
}

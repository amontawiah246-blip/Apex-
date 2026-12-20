/**
 * Pure, zero-React visual post-processor for Pine / Smart Money Concepts overlays.
 *
 * Operates strictly outside the protected chart renderer (`LightweightChartCanvas.tsx` / `lwc/*`).
 * Guarantees:
 *   - ZERO changes to indicator calculations, plot arrays, markers, trading signals, or bar data.
 *   - Removes harsh opaque filled boxes behind structural SMC labels (`BOS`, `CHoCH`, `MSS`, `EQH`, `EQL`,
 *     `Strong High/Low`, `Weak High/Low`, `BSL`/`SSL`, `OB`, `FVG`, etc.) so `overlayRenderer.ts` renders
 *     crisp TradingView-style inline text anchored directly to the market event.
 *   - Enforces strong WCAG-friendly contrast against both light and dark chart canvases.
 *   - Deduplicates identical labels, boxes, and lines produced on recalculation.
 *   - Resolves vertical label collisions near the same bar/price band without moving horizontal anchors.
 *   - Restrains Order Block / Supply / Demand / FVG fill & border opacity so candles remain dominant
 *     and overlapping zones remain distinguishable.
 *   - Adapts Pine tables to the active light/dark theme and scales them compactly on narrow viewports.
 */
import type { PineDrawings, PineExecutionResult, PineTable } from '../types/trading';

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface VisualPolishOptions {
  isDark: boolean;
  /** True on phone/narrow panes (<600px) so tables and stacked labels stay compact. */
  isCompact?: boolean;
  /** Optional visible price span for accurate vertical collision offsets. */
  priceSpan?: number;
}

const STRUCTURAL_LABEL_RE =
  /^(?:i?BOS|i?CHoCH|MSS|EQH|EQL|Strong\s*(?:High|Low)|Weak\s*(?:High|Low)|BSL|SSL|PDH|PDL|PWH|PWL|PMH|PML|OB|FVG|IFVG|BPR|IDM|Liq(?:uidity)?|Sweep|Premium|Discount|Equilibrium|EQ|SH|SL|HH|HL|LH|LL|Break|MSB|RTO|Mit(?:igated)?)\b/i;

const BULL_COLOR_LIGHT = '#087A68';
const BULL_COLOR_DARK = '#10B981';
const BEAR_COLOR_LIGHT = '#C81E32';
const BEAR_COLOR_DARK = '#F23645';
const NEUTRAL_TEXT_LIGHT = '#334155';
const NEUTRAL_TEXT_DARK = '#CBD5E1';
const COBALT_LIGHT = '#1D4ED8';
const COBALT_DARK = '#60A5FA';

export function parseRgba(input: string | undefined): Rgba | null {
  if (!input) return null;
  const s = input.trim();
  if (!s || s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };

  if (s.startsWith('#')) {
    const h = s.slice(1);
    if (h.length === 3) {
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
        a: 1,
      };
    }
    if (h.length === 4) {
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
        a: parseInt(h[3] + h[3], 16) / 255,
      };
    }
    if (h.length === 6) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: 1,
      };
    }
    if (h.length === 8) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: parseInt(h.slice(6, 8), 16) / 255,
      };
    }
    return null;
  }

  const m = s.match(/^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/i);
  if (!m) return null;
  return {
    r: Math.max(0, Math.min(255, Math.round(Number(m[1])))),
    g: Math.max(0, Math.min(255, Math.round(Number(m[2])))),
    b: Math.max(0, Math.min(255, Math.round(Number(m[3])))),
    a: m[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(m[4]))),
  };
}

export function formatRgba(c: Rgba): string {
  const a = Math.max(0, Math.min(1, Number(c.a.toFixed(3))));
  if (a >= 0.999) {
    return `#${c.r.toString(16).padStart(2, '0')}${c.g.toString(16).padStart(2, '0')}${c.b.toString(16).padStart(2, '0')}`;
  }
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`;
}

export function stripAlpha(input: string): string {
  const parsed = parseRgba(input);
  if (!parsed) return input;
  return formatRgba({ ...parsed, a: 1 });
}

export function relativeLuminance(c: Pick<Rgba, 'r' | 'g' | 'b'>): number {
  const chan = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
}

export function contrastRatio(fg: Pick<Rgba, 'r' | 'g' | 'b'>, bg: Pick<Rgba, 'r' | 'g' | 'b'>): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function isStructuralLabelText(text: string): boolean {
  const t = (text || '').trim();
  if (!t) return false;
  return STRUCTURAL_LABEL_RE.test(t);
}

/** Detect semantic hue of a color so bullish/bearish meaning is always preserved. */
function classifyHue(c: Rgba | null): 'bull' | 'bear' | 'cobalt' | 'neutral' {
  if (!c) return 'neutral';
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  if (max - min < 26) return 'neutral';
  if (c.g > c.r + 25 && c.g >= c.b - 10) return 'bull';
  if (c.r > c.g + 35 && c.r > c.b + 15) return 'bear';
  if (c.b > c.r + 35 && c.b >= c.g + 10) return 'cobalt';
  return 'neutral';
}

function resolveInlineTextColor(
  rawTextColor: string | undefined,
  rawBgColor: string | undefined,
  isDark: boolean,
  labelText: string
): string {
  const bgCanvas: Rgba = isDark ? { r: 12, g: 14, b: 18, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
  const parsedText = parseRgba(rawTextColor);
  const parsedBg = parseRgba(rawBgColor);

  // If the text already has high contrast (>= 4.2) on the canvas, keep user's chosen color verbatim.
  if (parsedText && parsedText.a > 0.5 && contrastRatio(parsedText, bgCanvas) >= 4.2) {
    return formatRgba({ ...parsedText, a: 1 });
  }

  // Infer semantic hue from text/bg color first, then concise structural cue.
  const hue = classifyHue(parsedText) !== 'neutral' ? classifyHue(parsedText) : classifyHue(parsedBg);
  if (hue === 'bull') return isDark ? BULL_COLOR_DARK : BULL_COLOR_LIGHT;
  if (hue === 'bear') return isDark ? BEAR_COLOR_DARK : BEAR_COLOR_LIGHT;
  if (hue === 'cobalt') return isDark ? COBALT_DARK : COBALT_LIGHT;

  if (/\b(?:Strong|Weak)\s+(?:High|Low)\b/i.test(labelText)) {
    return isDark ? '#94A3B8' : '#475569';
  }
  return isDark ? NEUTRAL_TEXT_DARK : NEUTRAL_TEXT_LIGHT;
}

/**
 * Restyles Pine labels:
 * - Structural SMC labels render as crisp, box-free inline typography (`style: 'style_none'`, `color: undefined`).
 * - Exact duplicate labels (same `x`, rounded `y`, trimmed `text`) are dropped.
 * - Nearby colliding labels on the same bar/price band are nudged slightly vertically while keeping exact `x`.
 */
export function polishLabels(
  labels: PineDrawings['labels'],
  opts: VisualPolishOptions
): PineDrawings['labels'] {
  if (!labels.length) return labels;
  const { isDark, priceSpan } = opts;
  const seen = new Set<string>();
  const placed: { x: number; xloc: string; y: number }[] = [];
  const yStep =
    priceSpan && Number.isFinite(priceSpan) && priceSpan > 0
      ? priceSpan * (opts.isCompact ? 0.032 : 0.024)
      : 0;

  const out: PineDrawings['labels'] = [];
  for (const raw of labels) {
    const text = (raw.text ?? '').trim();
    if (!text) continue;
    if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) continue;

    // Deduplicate identical recalculation outputs
    const dedupKey = `${raw.xloc}|${raw.x}|${Number(raw.y.toPrecision(6))}|${text}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const isStructural = isStructuralLabelText(text);
    const isTransparentBg = (() => {
      if (!raw.color) return true;
      const p = parseRgba(raw.color);
      return !p || p.a < 0.08;
    })();
    const useInline = isStructural || raw.style === 'style_none' || isTransparentBg;

    // Gentle vertical collision avoidance only when labels share the same bar/time & very close price.
    let adjY = raw.y;
    if (yStep > 0) {
      const pushDir = raw.style?.includes('label_up') ? -1 : 1;
      for (let attempt = 0; attempt < 4; attempt++) {
        const collides = placed.some(
          (p) => p.xloc === raw.xloc && Math.abs(p.x - raw.x) < (raw.xloc === 'bar' ? 3 : 60_000) && Math.abs(p.y - adjY) < yStep * 0.85
        );
        if (!collides) break;
        adjY = raw.y + pushDir * yStep * (attempt + 1);
      }
    }
    placed.push({ x: raw.x, xloc: raw.xloc, y: adjY });

    if (useInline) {
      const textColor = resolveInlineTextColor(raw.textColor, raw.color, isDark, text);
      out.push({
        ...raw,
        y: adjY,
        text,
        style: 'style_none',
        color: undefined,
        textColor,
      });
    } else {
      // Non-SMC custom pill label: soften opaque default cobalt/heavy fills and ensure readable text contrast.
      const bg = parseRgba(raw.color);
      const safeBg = bg ? formatRgba({ ...bg, a: Math.min(bg.a, isDark ? 0.82 : 0.88) }) : raw.color;
      const fg = parseRgba(raw.textColor);
      const bgForContrast: Rgba = bg ?? (isDark ? { r: 37, g: 99, b: 235, a: 1 } : { r: 29, g: 78, b: 216, a: 1 });
      const safeText =
        fg && contrastRatio(fg, bgForContrast) >= 4.2
          ? formatRgba({ ...fg, a: 1 })
          : relativeLuminance(bgForContrast) > 0.45
          ? '#0F172A'
          : '#FFFFFF';
      out.push({
        ...raw,
        y: adjY,
        text,
        color: safeBg,
        textColor: safeText,
      });
    }
  }
  return out;
}

/**
 * Restyles Order Blocks, Supply/Demand zones, and Fair Value Gaps:
 * - Restrained translucent fills so overlapping zones stay distinguishable and candles remain dominant.
 * - Soft thin borders (preserving `borderWidth: 0`).
 * - Exact duplicate boxes dropped.
 */
export function polishBoxes(
  boxes: PineDrawings['boxes'],
  opts: VisualPolishOptions
): PineDrawings['boxes'] {
  if (!boxes.length) return boxes;
  const { isDark } = opts;
  const maxBgAlpha = isDark ? 0.14 : 0.11;
  const borderAlpha = isDark ? 0.36 : 0.32;
  const seen = new Set<string>();
  const out: PineDrawings['boxes'] = [];

  for (const b of boxes) {
    if (
      !Number.isFinite(b.left) ||
      !Number.isFinite(b.right) ||
      !Number.isFinite(b.top) ||
      !Number.isFinite(b.bottom)
    ) {
      continue;
    }
    const key = `${b.xloc}|${b.left}|${b.right}|${Number(b.top.toPrecision(6))}|${Number(b.bottom.toPrecision(6))}|${b.extend ?? ''}|${b.text ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const parsedBg = parseRgba(b.bgColor);
    const hue = classifyHue(parsedBg ?? parseRgba(b.borderColor));
    let bgColor = b.bgColor;
    if (parsedBg && parsedBg.a > 0) {
      // Soften harsh bright-blue or saturated fills into restrained TradingView-style tints
      if (hue === 'cobalt' && parsedBg.r < 60 && parsedBg.b > 200) {
        bgColor = formatRgba({ r: 37, g: 99, b: 235, a: Math.min(parsedBg.a, maxBgAlpha) });
      } else if (hue === 'bear' && parsedBg.r > 200 && parsedBg.g < 90) {
        bgColor = formatRgba({ r: 225, g: 29, b: 72, a: Math.min(parsedBg.a, maxBgAlpha) });
      } else if (hue === 'bull' && parsedBg.g > 130 && parsedBg.r < 60) {
        bgColor = formatRgba({ r: 8, g: 153, b: 129, a: Math.min(parsedBg.a, maxBgAlpha) });
      } else {
        bgColor = formatRgba({ ...parsedBg, a: Math.min(parsedBg.a, maxBgAlpha) });
      }
    }

    const origBorderW = b.borderWidth ?? 1;
    const borderWidth = origBorderW > 0 ? Math.min(origBorderW, 1) : 0;
    const parsedBorder = parseRgba(b.borderColor);
    const borderColor =
      borderWidth === 0
        ? undefined
        : parsedBorder
        ? formatRgba({ ...parsedBorder, a: Math.min(parsedBorder.a, borderAlpha) })
        : formatRgba(
            hue === 'bear'
              ? { r: 225, g: 29, b: 72, a: borderAlpha }
              : hue === 'bull'
              ? { r: 8, g: 153, b: 129, a: borderAlpha }
              : hue === 'cobalt'
              ? { r: 37, g: 99, b: 235, a: borderAlpha }
              : isDark
              ? { r: 148, g: 163, b: 184, a: 0.28 }
              : { r: 100, g: 116, b: 139, a: 0.28 }
          );

    const textColor = b.text
      ? resolveInlineTextColor(b.textColor, b.bgColor, isDark, b.text)
      : b.textColor;

    out.push({
      ...b,
      bgColor,
      borderColor,
      borderWidth,
      textColor,
    });
  }
  return out;
}

/**
 * Restyles structural lines (`BOS`, `CHoCH`, `MSS`, liquidity):
 * - Drops exact duplicate lines.
 * - Keeps thickness restrained (`<= 1.25px`) and improves contrast on light/dark backgrounds.
 */
export function polishLines(
  lines: PineDrawings['lines'],
  opts: VisualPolishOptions
): PineDrawings['lines'] {
  if (!lines.length) return lines;
  const { isDark } = opts;
  const seen = new Set<string>();
  const out: PineDrawings['lines'] = [];

  for (const l of lines) {
    if (!Number.isFinite(l.x1) || !Number.isFinite(l.x2) || !Number.isFinite(l.y1) || !Number.isFinite(l.y2)) {
      continue;
    }
    const key = `${l.xloc}|${l.x1}|${l.x2}|${Number(l.y1.toPrecision(6))}|${Number(l.y2.toPrecision(6))}|${l.style ?? ''}|${l.extend ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const parsed = parseRgba(l.color);
    let color = l.color;
    if (parsed) {
      const alpha = Math.min(parsed.a, isDark ? 0.78 : 0.72);
      const hue = classifyHue(parsed);
      if (hue === 'cobalt' && parsed.r < 60 && parsed.b > 200) {
        color = formatRgba({ r: isDark ? 96 : 37, g: isDark ? 165 : 99, b: isDark ? 250 : 235, a: alpha });
      } else {
        color = formatRgba({ ...parsed, a: alpha });
      }
    }

    out.push({
      ...l,
      color,
      width: Math.max(1, Math.min(l.width ?? 1, 1.25)),
    });
  }
  return out;
}

/**
 * Restyles Pine tables so dark opaque strategy HUDs never clash on light theme
 * or overwhelm narrow mobile screens.
 */
export function polishTables(
  tables: PineTable[] | undefined,
  opts: VisualPolishOptions
): PineTable[] | undefined {
  if (!tables || tables.length === 0) return tables;
  const { isDark, isCompact } = opts;
  const surfaceBg = isDark ? 'rgba(24, 24, 28, 0.86)' : 'rgba(255, 255, 255, 0.90)';
  const hairline = isDark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(15, 23, 42, 0.12)';
  const canvasBg: Rgba = isDark ? { r: 24, g: 24, b: 28, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };

  const compactSize = (s?: string) => {
    if (!isCompact) return s === 'huge' ? 'large' : s === 'large' ? 'normal' : s || 'small';
    if (s === 'huge' || s === 'large' || s === 'normal' || !s) return 'small';
    return 'tiny';
  };

  return tables.map((t) => ({
    ...t,
    bgColor: surfaceBg,
    frameColor: hairline,
    frameWidth: 1,
    borderColor: hairline,
    borderWidth: (t.borderWidth ?? 0) > 0 ? 1 : 0,
    cells: t.cells.map((row) =>
      row.map((cell) => {
        if (!cell) return null;
        const parsedBg = parseRgba(cell.bgColor);
        const bgHue = classifyHue(parsedBg);
        let cellBg: string | undefined;
        if (parsedBg && parsedBg.a > 0.05) {
          if (bgHue === 'bull') cellBg = isDark ? 'rgba(8, 153, 129, 0.18)' : 'rgba(8, 153, 129, 0.12)';
          else if (bgHue === 'bear') cellBg = isDark ? 'rgba(242, 54, 69, 0.18)' : 'rgba(225, 29, 72, 0.10)';
          else if (bgHue === 'cobalt') cellBg = isDark ? 'rgba(37, 99, 235, 0.22)' : 'rgba(37, 99, 235, 0.10)';
          else cellBg = isDark ? 'rgba(51, 65, 85, 0.35)' : 'rgba(241, 245, 249, 0.72)';
        }

        const parsedFg = parseRgba(cell.textColor);
        let cellTextColor: string;
        if (parsedFg && parsedFg.a > 0.4 && contrastRatio(parsedFg, canvasBg) >= 4.0) {
          cellTextColor = formatRgba({ ...parsedFg, a: 1 });
        } else {
          const fgHue = classifyHue(parsedFg);
          if (fgHue === 'bull') cellTextColor = isDark ? BULL_COLOR_DARK : BULL_COLOR_LIGHT;
          else if (fgHue === 'bear') cellTextColor = isDark ? BEAR_COLOR_DARK : BEAR_COLOR_LIGHT;
          else if (fgHue === 'cobalt') cellTextColor = isDark ? COBALT_DARK : COBALT_LIGHT;
          else cellTextColor = isDark ? '#E2E8F0' : '#0F172A';
        }

        return {
          ...cell,
          bgColor: cellBg,
          textColor: cellTextColor,
          size: compactSize(cell.size),
        };
      })
    ),
  }));
}

/** Pure entry point called by ChartPane before passing Pine overlays to the protected renderer. */
export function polishPineResults(
  results: PineExecutionResult[],
  opts: VisualPolishOptions
): PineExecutionResult[] {
  if (!results.length) return results;
  return results.map((res) => {
    if (!res.drawings) return res;
    return {
      ...res,
      drawings: {
        ...res.drawings,
        labels: polishLabels(res.drawings.labels ?? [], opts),
        boxes: polishBoxes(res.drawings.boxes ?? [], opts),
        lines: polishLines(res.drawings.lines ?? [], opts),
        tables: polishTables(res.drawings.tables, opts),
      },
    };
  });
}

import type { ChartSettings } from '../../types/trading';

export const DEFAULT_BACKGROUND = {
  dark: { top: '#000000', bottom: '#1C1C1E' },
  light: { top: '#FFFFFF', bottom: '#DBDBDB' },
};

/** The chart's background for the current theme. Both colours are equal when it is solid. */
export function backgroundColors(settings: ChartSettings, isDark: boolean) {
  const defaults = isDark ? DEFAULT_BACKGROUND.dark : DEFAULT_BACKGROUND.light;
  const { canvas } = settings;
  const bgTop = (isDark ? canvas.customBgDark : canvas.customBgLight) || defaults.top;
  const bgBottom =
    canvas.backgroundType === 'gradient'
      ? (isDark ? canvas.customBg2Dark : canvas.customBg2Light) || defaults.bottom
      : bgTop;
  return { bgTop, bgBottom };
}

/** Blends two #RRGGBB colours; falls back to the first for other formats. */
export function mixHex(a: string, b: string, amount: number): string {
  const hex = /^#[0-9a-f]{6}/i;
  if (!hex.test(a) || !hex.test(b)) return a;
  const channel = (i: number) => {
    const from = parseInt(a.slice(1 + i * 2, 3 + i * 2), 16);
    const to = parseInt(b.slice(1 + i * 2, 3 + i * 2), 16);
    return Math.round(from + (to - from) * amount)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

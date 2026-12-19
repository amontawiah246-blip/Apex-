/**
 * Swipe-down-to-dismiss for every `.ui-sheet` on phones. The drag starts on the sheet's
 * header (`[data-sheet-handle]`) so lists inside the sheet keep scrolling normally. When
 * pulled far or fast enough, the sheet's own `[data-sheet-close]` button is clicked, so
 * each sheet keeps its normal close behaviour.
 */
export function installSheetGesture(): () => void {
  let sheet: HTMLElement | null = null;
  let startY = 0;
  let startT = 0;
  let dy = 0;

  const reset = () => {
    sheet = null;
    dy = 0;
  };

  const onStart = (e: TouchEvent) => {
    reset();
    if (window.innerWidth >= 600 || e.touches.length !== 1) return;
    const target = e.target as Element;
    const handle = target.closest('[data-sheet-handle]');
    if (!handle || target.closest('input, select, textarea')) return;
    sheet = handle.closest<HTMLElement>('.ui-sheet');
    startY = e.touches[0].clientY;
    startT = performance.now();
  };

  const onMove = (e: TouchEvent) => {
    if (!sheet) return;
    dy = Math.max(0, e.touches[0].clientY - startY);
    sheet.style.transition = 'none';
    sheet.style.translate = `0 ${dy}px`;
  };

  const onEnd = () => {
    if (!sheet) return;
    const el = sheet;
    const fast = dy > 40 && dy / Math.max(1, performance.now() - startT) > 0.6;
    el.style.transition = 'translate 0.28s cubic-bezier(0.32, 0.72, 0, 1)';
    if (dy > 120 || fast) {
      el.style.translate = '0 105%';
      window.setTimeout(() => {
        el.querySelector<HTMLElement>('[data-sheet-close]')?.click();
        // If closing only stepped back a level, bring the sheet back into view.
        window.setTimeout(() => {
          if (el.isConnected) el.style.translate = '';
        }, 260);
      }, 180);
    } else {
      el.style.translate = '';
    }
    reset();
  };

  document.addEventListener('touchstart', onStart, { passive: true });
  document.addEventListener('touchmove', onMove, { passive: true });
  document.addEventListener('touchend', onEnd);
  document.addEventListener('touchcancel', onEnd);
  return () => {
    document.removeEventListener('touchstart', onStart);
    document.removeEventListener('touchmove', onMove);
    document.removeEventListener('touchend', onEnd);
    document.removeEventListener('touchcancel', onEnd);
  };
}

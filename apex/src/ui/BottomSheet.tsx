/**
 * Apple-style sheet. Phones: slides from the bottom with a grabber, resting heights (detents)
 * and swipe-to-dismiss. Wider screens: a floating glass card.
 */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls, useReducedMotion, type PanInfo } from 'motion/react';

type Detent = 'medium' | 'large';

interface BottomSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  /** Called for backdrop tap, swipe down and Escape. */
  onClose: () => void;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  /** `fit` hugs the content; `resizable` rests at half height and can be pulled to full. */
  size?: 'fit' | 'resizable';
  /** Light dimming so the chart stays readable behind the sheet (live previews). */
  seeThrough?: boolean;
  children: React.ReactNode;
}

function usePhone(): boolean {
  const query = '(max-width: 599px)';
  const [phone, setPhone] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setPhone(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return phone;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open, title, subtitle, onClose, leading, trailing, size = 'fit', seeThrough = false, children,
}) => {
  const phone = usePhone();
  const reduce = useReducedMotion();
  const drag = useDragControls();
  const [detent, setDetent] = useState<Detent>('medium');
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setDetent('medium');
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      previous?.focus?.({ preventScroll: true });
    };
  }, [open]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    const down = info.offset.y > 90 || info.velocity.y > 550;
    const up = info.offset.y < -50 || info.velocity.y < -450;
    if (size === 'resizable' && up) setDetent('large');
    else if (down && size === 'resizable' && detent === 'large' && info.offset.y < 260) setDetent('medium');
    else if (down) onClose();
  };

  const height = phone && size === 'resizable' ? (detent === 'large' ? '92dvh' : '58dvh') : undefined;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center min-[600px]:items-center min-[600px]:p-4">
          <motion.div
            aria-hidden="true"
            className={`absolute inset-0 ${seeThrough ? 'bg-black/20' : 'bg-black/40'}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            className="relative flex max-h-[92dvh] w-full flex-col outline-none min-[600px]:max-w-[400px]"
            style={{ height, transition: 'height 0.4s var(--ease-apple)' }}
            initial={reduce ? { opacity: 0 } : phone ? { y: '100%' } : { opacity: 0, scale: 0.96, y: 10 }}
            animate={reduce ? { opacity: 1 } : phone ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : phone ? { y: '100%' } : { opacity: 0, scale: 0.97, y: 6 }}
            transition={{ type: 'spring', damping: 34, stiffness: 360, mass: 0.9 }}
            drag={phone ? 'y' : false}
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: size === 'resizable' ? 0.12 : 0.03, bottom: 0.9 }}
            onDragEnd={onDragEnd}
          >
            <div
              className="glass flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[30px] text-slate-900 min-[600px]:rounded-[26px] dark:text-white"
              style={{ '--glass-fill': 'var(--sheet-fill)' } as React.CSSProperties}
            >
              <div
                onPointerDown={(e) => {
                  if (phone && !(e.target as Element).closest('button')) drag.start(e);
                }}
                className="shrink-0 cursor-grab touch-none select-none active:cursor-grabbing min-[600px]:cursor-default"
              >
                <div className="flex h-5 items-center justify-center min-[600px]:hidden">
                  {size === 'resizable' ? (
                    <button
                      type="button"
                      aria-label={detent === 'large' ? 'Shrink sheet' : 'Expand sheet'}
                      onClick={() => setDetent(detent === 'large' ? 'medium' : 'large')}
                      className="flex h-5 w-20 items-center justify-center"
                    >
                      <span className="h-[5px] w-9 rounded-full bg-slate-400/60" />
                    </button>
                  ) : (
                    <span className="h-[5px] w-9 rounded-full bg-slate-400/60" />
                  )}
                </div>
                <div className="grid grid-cols-[minmax(64px,auto)_1fr_minmax(64px,auto)] items-center gap-2 px-4 pb-2 min-[600px]:pt-3.5">
                  <div className="justify-self-start">{leading}</div>
                  <div className="min-w-0 text-center">
                    <h2 className="truncate text-[17px] font-semibold leading-tight">{title}</h2>
                    {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
                  </div>
                  <div className="justify-self-end">{trailing}</div>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                {children}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

export const SheetButton: React.FC<{ prominent?: boolean; onClick: () => void; children: React.ReactNode }> = ({
  prominent, onClick, children,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`h-9 rounded-full px-3.5 text-[15px] font-semibold transition active:scale-95 ${
      prominent ? 'bg-[#0A84FF] text-white' : 'bg-[var(--control-fill)]'
    }`}
  >
    {children}
  </button>
);

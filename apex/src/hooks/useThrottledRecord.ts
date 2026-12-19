import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A keyed record fed by fast market streams. Updates are collected and applied
 * together, so the interface re-renders a few times a second instead of on every tick.
 */
export function useThrottledRecord<T>(intervalMs: number, isSame: (a: T, b: T) => boolean) {
  const [record, setRecord] = useState<Record<string, T>>({});
  const pendingRef = useRef<Record<string, T>>({});
  const timerRef = useRef(0);
  const sameRef = useRef(isSame);
  sameRef.current = isSame;

  const flush = useCallback(() => {
    timerRef.current = 0;
    const pending = pendingRef.current;
    pendingRef.current = {};
    setRecord((prev) => {
      const changed = Object.keys(pending).some(
        (key) => !(key in prev) || !sameRef.current(prev[key], pending[key])
      );
      return changed ? { ...prev, ...pending } : prev;
    });
  }, []);

  const push = useCallback(
    (key: string, value: T) => {
      pendingRef.current[key] = value;
      if (!timerRef.current) timerRef.current = window.setTimeout(flush, intervalMs);
    },
    [flush, intervalMs]
  );

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      timerRef.current = 0;
    },
    []
  );

  return [record, push] as const;
}

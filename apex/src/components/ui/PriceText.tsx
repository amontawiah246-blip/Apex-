import React, { useEffect, useRef, useState } from 'react';
import { formatPrice } from '../../utils/format';

/**
 * A price that reads cleanly: tabular figures in the interface font, the last digit (the pip on forex
 * and gold) set a touch lighter, and a quick green or red flash when the price ticks.
 */
export const PriceText: React.FC<{ price: number | null | undefined; precision: number; className?: string }> = ({ price, precision, className = '' }) => {
  const prev = useRef<number | null>(null);
  const [tick, setTick] = useState<'up' | 'down' | null>(null);
  useEffect(() => {
    if (price == null) return;
    if (prev.current !== null && price !== prev.current) {
      setTick(price > prev.current ? 'up' : 'down');
      const t = window.setTimeout(() => setTick(null), 650);
      prev.current = price;
      return () => window.clearTimeout(t);
    }
    prev.current = price;
  }, [price]);
  if (price == null) return <span className={`price-text ${className}`}>—</span>;
  const txt = formatPrice(price, precision);
  const pip = precision >= 2 && txt.includes('.') ? 1 : 0;
  return (
    <span className={`price-text ${tick ? `tick-${tick}` : ''} ${className}`}>
      {txt.slice(0, txt.length - pip)}
      {pip > 0 && <span className="price-pip">{txt.slice(-pip)}</span>}
    </span>
  );
};

/** Soft tinted change pill, e.g. +1.82%. */
export const ChangePill: React.FC<{ pct: number | null | undefined; text: string }> = ({ pct, text }) => (
  <span className={`change-pill ${!pct ? 'flat' : pct > 0 ? 'up' : 'down'}`}>{text}</span>
);

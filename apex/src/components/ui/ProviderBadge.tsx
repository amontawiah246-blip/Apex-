import React from 'react';
import type { ProviderId } from '../../types/trading';
import { PROVIDER_COLOR, providerLabel } from '../../services/brokerApi';

/**
 * The small label that says which broker or exchange a symbol's prices come from (Deriv, Capital.com, Binance ...),
 * so the same pair from two brokers (for example XAUUSD) can never be mixed up.
 */
export const ProviderBadge: React.FC<{ provider: ProviderId; className?: string }> = ({ provider, className = '' }) => {
  const color = PROVIDER_COLOR[provider] ?? '#64748B';
  const label = providerLabel(provider);
  return (
    <span
      title={`Prices from ${label}`}
      className={`inline-flex shrink-0 items-center rounded-[4px] px-[5px] py-[1px] text-[9px] font-semibold leading-[12px] whitespace-nowrap ${className}`}
      style={{ color, background: `color-mix(in srgb, ${color} 16%, transparent)` }}
    >
      {label}
    </span>
  );
};

/** App symbol -> Dukascopy instrument id, or null when Dukascopy does not have that market. Shared by server and browser. */
const FIXED: Record<string, string> = {
  // Deriv stock indices
  OTC_NDX: 'usatechidxusd',   // US Tech 100 (NQ / USTEC)
  OTC_SPC: 'usa500idxusd',    // US 500
  OTC_DJI: 'usa30idxusd',     // Wall Street 30
  OTC_FTSE: 'gbridxgbp',      // UK 100
  OTC_GDAXI: 'deuidxeur',     // Germany 40
  OTC_N225: 'jpnidxjpy',      // Japan 225
  OTC_FCHI: 'fraidxeur',      // France 40
  OTC_AEX: 'nldidxeur',       // Netherlands 25
  OTC_IBEX35: 'espidxeur',    // Spain 35
  OTC_HSI: 'hkgidxhkd',       // Hong Kong 50
  OTC_AS51: 'ausidxaud',      // Australia 200
  OTC_SSMI: 'cheidxchf',      // Swiss 20
  // Deriv commodities that Dukascopy lists under another id
  frxBROUSD: 'brentcmdusd',
  frxXPTUSD: 'xptcmdusd',
  frxXPDUSD: 'xpdcmdusd',
  frxWTIUSD: 'lightcmdusd',   // WTI crude (Dukascopy: Light Sweet Crude)
};

/** Dukascopy id -> the app's own symbol for it (the reverse of FIXED). */
export const fixedSymbolFor = (id: string): string | null => Object.entries(FIXED).find(([, v]) => v === id)?.[0] ?? null;

export function toDukascopyInstrument(symbol: string): string | null {
  const s = symbol.trim();
  if (FIXED[s]) return FIXED[s];
  const direct = /^DUKA:([A-Za-z0-9._-]+)$/.exec(s);                  // any other Dukascopy instrument picked in the market list
  if (direct) return direct[1].toLowerCase();
  if (/^frx[A-Z]{6}$/.test(s)) return s.slice(3).toLowerCase();   // frxXAUUSD -> xauusd
  if (/^[A-Z]{6}$/.test(s)) return s.toLowerCase();                // EURUSD
  const crypto = /^([A-Z]{3,5})USDT$/.exec(s);                     // BTCUSDT -> btcusd
  if (crypto) return `${crypto[1].toLowerCase()}usd`;
  return null;                                                      // R_100, 1HZ100V ... are Deriv-only
}

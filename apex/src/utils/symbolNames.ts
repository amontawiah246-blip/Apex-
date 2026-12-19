/**
 * Names the way TradingView shows them. The feeds use their own ids (Deriv: frxXAUUSD, OTC_NDX,
 * R_100) and those ids must stay as they are for the data requests. Everything the user READS goes
 * through tvTicker() / tvDescription(). To rename an instrument, edit the two tables below.
 */

const TICKERS: Record<string, string> = {
  OTC_NDX: 'NAS100',
  OTC_SPC: 'US500',
  OTC_DJI: 'US30',
  OTC_FTSE: 'UK100',
  OTC_GDAXI: 'GER40',
  OTC_N225: 'JP225',
  OTC_FCHI: 'FRA40',
  OTC_AEX: 'NLD25',
  OTC_AS51: 'AUS200',
  OTC_HSI: 'HK50',
  OTC_SX5E: 'EU50',
  frxBROUSD: 'UKOIL',
  frxWTIUSD: 'USOIL',
  R_10: 'VOL10',
  R_25: 'VOL25',
  R_50: 'VOL50',
  R_75: 'VOL75',
  R_100: 'VOL100',
  '1HZ10V': 'VOL10(1s)',
  '1HZ25V': 'VOL25(1s)',
  '1HZ50V': 'VOL50(1s)',
  '1HZ75V': 'VOL75(1s)',
  '1HZ100V': 'VOL100(1s)',
};

const DESCRIPTIONS: Record<string, string> = {
  frxXAUUSD: 'Gold Spot / U.S. Dollar',
  frxXAGUSD: 'Silver Spot / U.S. Dollar',
  frxXPTUSD: 'Platinum Spot / U.S. Dollar',
  frxXPDUSD: 'Palladium Spot / U.S. Dollar',
  frxBROUSD: 'Brent Crude Oil',
  frxWTIUSD: 'WTI Crude Oil',
  OTC_NDX: 'US Tech 100 (Nasdaq-100)',
  OTC_SPC: 'US 500 (S&P 500)',
  OTC_DJI: 'Wall Street 30 (Dow Jones)',
  OTC_FTSE: 'UK 100 (FTSE 100)',
  OTC_GDAXI: 'Germany 40 (DAX)',
  OTC_N225: 'Japan 225 (Nikkei)',
};

const CURRENCIES: Record<string, string> = {
  EUR: 'Euro', GBP: 'British Pound', USD: 'U.S. Dollar', JPY: 'Japanese Yen', AUD: 'Australian Dollar',
  CAD: 'Canadian Dollar', CHF: 'Swiss Franc', NZD: 'New Zealand Dollar',
};

/** The short name: XAUUSD, EURUSD, NAS100, BTCUSDT. */
export function tvTicker(symbol: string): string {
  if (TICKERS[symbol]) return TICKERS[symbol];
  if (/^frx/i.test(symbol)) return symbol.slice(3).toUpperCase();
  if (/^OTC_/i.test(symbol)) return symbol.slice(4).toUpperCase();
  return symbol;
}

/** The long name under it: "Gold Spot / U.S. Dollar", "Euro / U.S. Dollar". */
export function tvDescription(symbol: string, fallback = ''): string {
  if (DESCRIPTIONS[symbol]) return DESCRIPTIONS[symbol];
  const m = /^frx([A-Z]{3})([A-Z]{3})$/.exec(symbol);
  if (m && CURRENCIES[m[1]] && CURRENCIES[m[2]]) return `${CURRENCIES[m[1]]} / ${CURRENCIES[m[2]]}`;
  return fallback;
}

/** Search text so "XAUUSD", "NAS100", "EURUSD" always find the instrument. */
export const tvSearchText = (symbol: string) => `${tvTicker(symbol)} ${tvDescription(symbol)}`.toLowerCase();

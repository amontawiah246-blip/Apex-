# Round 31 – live prices for Bybit, Bybit TradFi and Binance TradFi watchlist rows
- Watchlist rows for Bybit, Bybit TradFi and Binance TradFi now show live price, 24h change %, high/low and volume (before, only Binance and Deriv rows did).
- Binance TradFi: uses the Binance Futures all-market mini ticker stream (subscribeBinanceMiniTickers now takes a market argument; default stays spot).
- Bybit + Bybit TradFi: new subscribeBybitTickers() in bybitApi.ts polls Bybit's public tickers every 3 s (one request per market, or per symbol when 3 or fewer are listed), with the existing same-origin proxy fallback.
- Streams only run while the watchlist panel is visible.
- Not tested against the live exchanges here (no dependencies installed, no network to Bybit/Binance): check one row of each type.

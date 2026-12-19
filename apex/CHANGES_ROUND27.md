# Round 27 – Binance TradFi (gold, silver, oil, US ETFs/stocks), no API key
- New provider `binancefx` ("Binance TradFi") using public Binance Futures data (fapi.binance.com / fstream.binance.com).
- Symbol search has a "Binance TradFi" tab. The list is read live from Binance (contracts tagged TRADFI, plus known names like XAU, XAG, CL, SPY, QQQ).
- Charts, replay, timeframes, zoom persistence all use the same path as other sources.
- Not done: watchlist live prices for these symbols, order book. Binance's TradFi contracts trade 24/7, weekend candles are Binance's own market.
- Test: `npm run test:tradfi` (mocked; not run against real Binance from the build machine, which cannot reach it).

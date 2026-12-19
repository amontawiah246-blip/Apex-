# Round 28 – Bybit + Bybit TradFi (public API, no key)
- New providers `bybit` ("Bybit") and `bybittf` ("Bybit TradFi") in src/services/bybitApi.ts. Bybit's market data is public: no API key needed or stored.
- Symbol search has two new tabs. **Bybit**: every Spot pair, every USDT/USDC perpetual + dated future, every Inverse contract. **Bybit TradFi**: all contracts Bybit's V5 API lists for traditional assets, with group chips: Stocks, ETF, Commodities (gold, silver, oil...), Forex, Pre-IPO, xStocks (tokenized stocks), Tokenized Gold (XAUT, PAXG). Lists are read live from Bybit, nothing is hard-coded, so new listings appear by themselves.
- Symbol naming (Bybit reuses names across products): `BTCUSDT` = spot, `BTCUSDT.P` = perpetual, `BTCUSD.I` = inverse.
- Charts, live candles (WebSocket with ping + auto-reconnect + gap fill), replay, custom timeframes (45m, 8h, 3d...) use the same path as other sources. 1s is shown as 1m (Bybit has no sub-minute candles).
- Requests try api.bybit.com, api.bytick.com, then the new same-origin proxy `/api/bybit/*` (server/bybit.ts, read-only market endpoints only).
- NOT possible: Bybit's MT5 CFDs (forex pairs ending "+", indices, 150+ US stock CFDs on the TradFi → CFD tab) are not in Bybit's V5 API, so they cannot be listed here. Use the perpetual versions above, or Dukascopy for forex/indices history.
- Not done: watchlist live prices and order book for Bybit symbols.
- Test: `npm run test:bybit` (mocked; the build machine cannot reach Bybit, so run it live on your side).

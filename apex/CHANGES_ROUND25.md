# Round 25: live broker charts (Pepperstone, IC Markets, FXCM)

* New providers `pepperstone`, `icmarkets`, `fxcm`. Symbol search has a tab for each; picking a symbol opens a chart on that broker's prices (history + live).
* `server/ctrader.ts`: cTrader Open API client (JSON over WebSocket, port 5036): app auth, account auth (account found from the token by broker name if no id is set), symbol list, history (trend bars, queued to the 5/s limit), live spots with automatic reconnect and resubscribe. `server/brokers.ts`: routes `/api/broker/status|symbols|candles|stream`, credentials from environment variables only.
* `src/services/brokerApi.ts`: browser side. Live bid is folded into candles; the last candles are re-read every minute so volume and open times stay exact.
* FXCM: the server relays to `bridge/fxcm_bridge.py` (ForexConnect) running on your own computer. Experimental, untested.
* Chart data path: every provider except Deriv uses the generic history + subscribe path (Binance unchanged).
* Setup: `BROKERS_SETUP.md`. Test: `npm run test:broker` (25 checks against a mock cTrader server and a mock FXCM bridge).

NOT verified: a real Pepperstone / IC Markets / FXCM login. Message numbers for symbol list (2114), symbol-by-id (2116) and trend bars (2137) follow Spotware's numbering sequence but were not re-confirmed on a live demo. A real phone, watchlist prices for broker symbols, token renewal.

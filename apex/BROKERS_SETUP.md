# Live broker charts: Capital.com, Pepperstone, IC Markets, FXCM

In the symbol search there are extra tabs: **Capital.com**, **Pepperstone**, **IC Markets**, **FXCM**. Pick a symbol on a tab and the chart uses that broker's prices (history and live). Credentials stay on the server (AI Studio Secrets); the browser never sees them.

## Pepperstone and IC Markets (cTrader Open API)
1. Have a **cTrader account** at the broker (demo is fine) and a cTrader ID (cTID) that owns it.
2. Register an application on the cTrader **Open API portal** (openapi.ctrader.com). You get a **Client ID** and **Client Secret**. One app works for both brokers.
3. In the portal's Playground (or with the OAuth flow) authorise your cTID and copy the **access token**. If your Pepperstone and IC Markets accounts sit under the same cTID, one token serves both; otherwise get one per cTID. Tokens expire: when the feed starts to fail with an access-token error, paste a new token.
4. Add the secrets (exact names):
   - `CTRADER_CLIENT_ID`, `CTRADER_CLIENT_SECRET`
   - `PEPPERSTONE_ACCESS_TOKEN` and/or `ICMARKETS_ACCESS_TOKEN`
   - optional: `PEPPERSTONE_ACCOUNT_ID` / `ICMARKETS_ACCOUNT_ID` (the cTrader account number). If missing, the app finds the account in the token by broker name.
   - `PEPPERSTONE_ACCOUNT_TYPE` / `ICMARKETS_ACCOUNT_TYPE` = `demo` (default) or `live`. A live account needs `live`.
5. Restart the app. Open symbol search, tap **Pepperstone** or **IC Markets**.

If something is wrong, the tab says what: missing secret names, or the broker's own error text.

Notes
- Candles come from the broker: 1m 3m 5m 15m 30m 1h 4h 12h 1d 1w 1M directly; 45m, 2h, 6h, 8h are built from smaller ones. No 1-second candles.
- Live candles are built from the broker's **bid** price. Volume is tick volume.
- cTrader allows 5 history requests per second per connection; the server queues them.

## Capital.com (every market on your account, live ticks)
Capital.com needs **three** secrets, not only the API key. Add them in AI Studio → Secrets (exact names):
- `CAPITAL_API_KEY`: the API key (Capital.com → Settings → API integrations → generate).
- `CAPITAL_IDENTIFIER`: your Capital.com **login e-mail**.
- `CAPITAL_PASSWORD`: the **custom password you typed when you created the API key** (this is not always your account password).
- optional `CAPITAL_ACCOUNT_TYPE` = `demo` or `live`. A key made on a demo account only works on demo, a live key only on live. If you leave it out, the app tries live first and then demo.

Restart the app, open symbol search and tap **Capital.com**. If something is wrong the tab says what (missing secret names, or "login rejected" with the three things to check).

What you get
- **Every market Capital.com lists** for your account (forex, metals, energy, indices, shares, crypto, ...). Type in the search box and the app also searches Capital.com itself, so a market missing from the downloaded list can still be found and added. There is a **Stocks** filter too.
- **Live ticks** (bid/ask over Capital.com's streaming connection) on the chart and in the **watchlist** (price and day change %, desktop and phone). Closed markets show their last price.
- **History** for the chart: 1m 5m 15m 30m 1h 4h 1d 1w directly; 3m, 45m, 2h, 6h, 8h, 12h and 1M are built from smaller candles. Candles are built from the **bid** price (same as the live price). Volume is tick volume.
- **Broker label in the watchlist**: every row has a small coloured label with the source (Deriv, Capital.com, Binance, ...), so the same pair from two brokers is never mixed up. Symbols you add from a broker go under a heading with that broker's name.

Limits (Capital.com's): 10 requests per second, one login per second, 40 live prices per streaming connection (the app opens up to 5 connections, so about 200 live symbols), 1000 candles per history request (the app asks several times when you scroll back).

## FXCM
FXCM offers no browser/server API for retail prices. Its ForexConnect SDK is a native library, so a small program runs on **a computer you control** (`bridge/fxcm_bridge.py`, instructions inside the file) and the app talks to it. Set `FXCM_BRIDGE_URL` and `FXCM_BRIDGE_KEY`. The bridge cannot run inside AI Studio itself. **The bridge is experimental and has not been tested against a real FXCM account.**

## Not done yet
- Trading through the brokers (this is prices only).
- Automatic access-token renewal.

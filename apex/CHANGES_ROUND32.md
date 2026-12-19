# Round 32 – watchlist columns no longer hide the last price
- Watchlist rows: Symbol, Last and Chg % now each get a third of the width (4/4/4 instead of 5/4/3), so 5- and 6-digit prices (e.g. 97,017.00) are no longer partly covered by the change badge. Prices never wrap.
- Trade-off: symbol names are truncated a little sooner in the narrow panel (full name still shows on hover/in the symbol card).
- Checked in Chromium (desktop 1500 px) with simulated exchange data: no overlap on any of the 7 test rows. Not checked on a phone.
- Includes round 31 (live prices for Bybit, Bybit TradFi, Binance TradFi rows).

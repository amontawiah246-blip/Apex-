# Round 29 – Watchlist drag, Explore library for the AI
- Watchlist (phone): hold any row for a moment (it vibrates), then drag it up or down anywhere, including into another group. The other rows slide out of the way, the list scrolls by itself near the edges, and letting go does not open the symbol. A pair dropped onto another group joins that group. The "Arrange" button with drag handles still works.
- Explore library and the AI: the AI used to find a saved script only when the request named a known concept (CHoCH, BOS, OB...) or the script's name, otherwise the chat said "nothing in Explore matched", which read like Explore was empty.
  - It now also matches by the words in the script's name/description (e.g. "HTF MSS LTF OB"), knows MSS, HTF/LTF and breaker blocks as concepts, and picks your newest scripts when you say "use my saved indicators".
  - When nothing matches it says how many scripts are saved, gives the AI every script's name, and tells it never to say Explore is empty.
  - The chart AI (the sparkle chat on the chart) could not see Explore at all. It now gets the list of saved scripts, and tells you to use the Pine editor's AI to build from them.
- Not done: live prices in the watchlist for Bybit / Bybit TradFi / Binance TradFi symbols (only Binance and Deriv rows show prices).
- Tests: npm run test:bybit, poc/library.test.mts, poc/watchlist-order.test.ts all pass; drag itself needs a check on a real phone.

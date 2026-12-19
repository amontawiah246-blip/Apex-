# ApexChart (Lightweight Charts renderer): how to verify this build

Run `npm install`, then `npm run dev` and open http://localhost:3000.

The interface has the new Apple-style light and dark design. It was built and checked with the real chart
library and mock market data in Chromium. To verify it yourself:

```
npm install
npm run notices:sync          # copies the Lightweight Charts LICENSE/NOTICE into public/third-party
npm run test:unit             # 126 pure-logic tests (pass)
npm run lint                  # tsc --noEmit
npm run build
npm run poc:serve             # leave running (http://localhost:3100)
pip install playwright pillow && playwright install chromium
npm run poc:browser-test      # 98 browser / pixel checks (84 pass, same as before the redesign)
```
Read `APEXCHART_DEVELOPMENT_STATE.md` for what is implemented, unsupported and blocked, and
`THIRD_PARTY_NOTICES.md` for the TradingView attribution requirements.

# Third-party notices

## TradingView Lightweight Charts™ 5.2.1

- Package: `lightweight-charts@5.2.1` (pinned in `package.json`), Copyright TradingView, Inc.
- Licence: Apache License, Version 2.0.
- Source: https://github.com/tradingview/lightweight-charts , product site https://www.tradingview.com/

### What the licence requires (as stated by the package README and the official docs page "Attribution Requirements")

1. TradingView must be named as the product creator, and the **attribution notice from the library's
   `NOTICE` file** plus **a link to https://www.tradingview.com/** must be put on a page of the
   website/app that is available to users.
2. The `attributionLogo` chart option shows the TradingView link on the chart itself. The official docs
   say this **satisfies the link requirement**.

### How ApexChart complies

| Requirement | Implementation | Verified |
|---|---|---|
| Link to tradingview.com on the chart | `createChart(..., { layout: { attributionLogo: true } })` in `LightweightChartCanvas.tsx`; never set to `false` | unit test (static source check) passes; rendering of the logo is checked by browser test `L1` (**not yet executed**) |
| NOTICE text available to users | `npm run notices:sync` copies `LICENSE` and `NOTICE` from the installed package to `public/third-party/lightweight-charts/` | **not yet run** (needs `npm install`); the exact NOTICE wording was not available offline, so it is deliberately **not** reproduced here |
| Version under review | dependency pinned to exactly 5.2.1 | n/a |

### Open item before release

Add a user-reachable page (for example Settings → About / Licences) that links to
`/third-party/lightweight-charts/NOTICE.txt` and `https://www.tradingview.com/`. Until that page exists the
chart-level logo satisfies only the link requirement, not the NOTICE-text requirement.


## PineTS (pinets 0.13.1)
Pine Script runtime for JavaScript, by LuxAlgo. https://github.com/LuxAlgo/PineTS
Licence: GNU AGPL-3.0-only, or a separate commercial licence. If the app (or a server running it) is offered to other
people, the AGPL requires offering them the complete source of the app; otherwise buy the commercial licence.

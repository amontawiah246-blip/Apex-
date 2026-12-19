/**
 * Same-origin proxy for Bybit's PUBLIC market data (no API key, nothing secret passes through here).
 * The browser tries Bybit directly first; this route is the fallback when the browser is blocked (CORS, network rules).
 * Only read-only /v5/market/* requests are forwarded.
 */
import type { Express, Request, Response } from 'express';

const HOSTS = ['https://api.bybit.com', 'https://api.bytick.com'];
const ALLOWED = /^\/v5\/market\/(kline|instruments-info|tickers|time|orderbook|index-price-kline|mark-price-kline)$/;

export function mountBybit(app: Express) {
  app.get('/api/bybit/*', async (req: Request, res: Response) => {
    const path = req.path.replace(/^\/api\/bybit/, '');
    if (!ALLOWED.test(path)) { res.status(404).json({ error: 'Not a public Bybit market endpoint.' }); return; }
    const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    let lastStatus = 502;
    for (const host of HOSTS) {
      try {
        const r = await fetch(`${host}${path}${qs}`);
        if (!r.ok) { lastStatus = r.status; continue; }
        res.status(200).type('application/json').send(await r.text());
        return;
      } catch { /* try the next host */ }
    }
    res.status(lastStatus).json({ error: 'Bybit could not be reached from the server.' });
  });
}

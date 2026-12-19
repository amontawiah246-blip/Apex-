#!/usr/bin/env python3
"""
FXCM bridge for ApexChart  --  EXPERIMENTAL, NOT TESTED against a real FXCM account.

FXCM's ForexConnect SDK is a native library, so it cannot run inside the ApexChart server. This small program
runs on a computer you control, logs in to FXCM and answers the same four routes the app expects:

    GET /symbols
    GET /candles?symbol=XAU/USD&tf=15m&end=<ms>&limit=1000
    GET /stream?symbol=XAU/USD            (server-sent events: {"t": ms, "bid": x, "ask": y})

Setup (a computer with Python 3.7-3.9 where the forexconnect wheel installs, usually Windows or Linux x64):
    pip install forexconnect numpy
    set FXCM_USER=...  FXCM_PASSWORD=...  FXCM_URL=http://www.fxcorporate.com/Hosts.jsp  FXCM_CONNECTION=Demo
    set FXCM_BRIDGE_KEY=choose-a-long-secret          (the same value goes into ApexChart's FXCM_BRIDGE_KEY)
    python fxcm_bridge.py                              (listens on port 8765)
Then put the address of this computer in ApexChart's FXCM_BRIDGE_URL (it must be reachable from the ApexChart server).

Names: FXCM writes pairs with a slash (XAU/USD). ApexChart sends and shows them as FXCM does.
Check FXCM's own ForexConnect Python samples if a call below does not match your SDK version.
"""
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import numpy as np
from forexconnect import ForexConnect

USER = os.environ["FXCM_USER"]
PASSWORD = os.environ["FXCM_PASSWORD"]
URL = os.environ.get("FXCM_URL", "http://www.fxcorporate.com/Hosts.jsp")
CONNECTION = os.environ.get("FXCM_CONNECTION", "Demo")
KEY = os.environ.get("FXCM_BRIDGE_KEY", "")
PORT = int(os.environ.get("FXCM_BRIDGE_PORT", "8765"))

# chart timeframe -> (ForexConnect timeframe, milliseconds)
TF = {
    "1m": ("m1", 60_000), "5m": ("m5", 300_000), "15m": ("m15", 900_000), "30m": ("m30", 1_800_000),
    "1h": ("H1", 3_600_000), "4h": ("H4", 14_400_000), "1d": ("D1", 86_400_000), "1w": ("W1", 604_800_000),
}

fx = ForexConnect()
lock = threading.Lock()  # ForexConnect is not thread safe


def login():
    fx.login(USER, PASSWORD, URL, CONNECTION)


def offers():
    with lock:
        table = fx.get_table(ForexConnect.OFFERS)
        return {row.instrument: (float(row.bid), float(row.ask)) for row in table}


def candles(symbol, tf, end_ms, limit):
    if tf not in TF:
        raise ValueError("FXCM history supports 1m, 5m, 15m, 30m, 1h, 4h, 1d and 1w here.")
    code, ms = TF[tf]
    end = np.datetime64(int(end_ms), "ms").astype("datetime64[us]").astype(object)
    start = end - __import__("datetime").timedelta(milliseconds=ms * limit * 2)
    with lock:
        h = fx.get_history(symbol, code, start, end, limit)
    out = []
    for r in h[-limit:]:
        t = int(np.datetime64(r["Date"], "ms").astype("int64"))
        out.append({"time": t, "open": float(r["BidOpen"]), "high": float(r["BidHigh"]), "low": float(r["BidLow"]),
                    "close": float(r["BidClose"]), "volume": float(r["Volume"]), "closed": True, "isTickVolume": True})
    return out


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send_json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if KEY and self.headers.get("x-bridge-key") != KEY:
            return self.send_json(401, {"error": "bad key"})
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/symbols":
                return self.send_json(200, {"symbols": [
                    {"id": i, "name": name, "description": name, "enabled": True} for i, name in enumerate(sorted(offers()))]})
            if u.path == "/candles":
                return self.send_json(200, {"candles": candles(q["symbol"], q.get("tf", "15m"), q.get("end") or int(time.time() * 1000), int(q.get("limit", 1000)))})
            if u.path == "/stream":
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                last = None
                while True:  # FXCM sends up to 2-3 updates per second per symbol: poll the offers table
                    px = offers().get(q["symbol"])
                    if px and px != last:
                        last = px
                        self.wfile.write(f'data: {json.dumps({"t": int(time.time() * 1000), "bid": px[0], "ask": px[1]})}\n\n'.encode())
                        self.wfile.flush()
                    time.sleep(0.4)
            return self.send_json(404, {"error": "not found"})
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as e:  # report the real reason to the app
            try:
                return self.send_json(502, {"error": str(e)})
            except Exception:
                return


if __name__ == "__main__":
    login()
    print(f"FXCM bridge logged in ({CONNECTION}). Listening on port {PORT}.")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
